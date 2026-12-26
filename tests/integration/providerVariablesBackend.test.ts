/**
 * The provider variables through phax's whole program (ac-provider-vars): `phax run` decodes
 * VIBE_HOME from the runner's environment and hands it to the real backend, which refuses a Vibe
 * phase beside agents/accept-edits.toml with exit 11 before any session starts. providerVariables.test.ts
 * checks only a synthetic command; here nothing is mocked but HOME and telemetry.
 *
 * No real provider can be reached, even if the refusal regresses: providers.json names only the
 * fake `vibe` of tests/helpers/vibe3Fixtures.ts, and stubs named claude, codex and vibe stand first
 * on PATH, each writing a marker file and exiting 1.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { VIBE3_EXPORT_SHORT, vibe3ExportText, writeFakeVibe } from "../helpers/vibe3Fixtures.js";
import { createPreflightRepo, removePreflightRepo } from "./helpers/preflightRepo.js";

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});

/** The model only Vibe serves natively. */
const VIBE_MODEL = "mistral-large-4-0";

/** The built-in providers.json with only Vibe enabled, its executable the fake one. */
function providersJson(vibeExecutable: string): string {
  const config: ProviderConfig = {
    ...DEFAULT_PROVIDER_CONFIG,
    providers: Object.fromEntries(
      Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([id, entry]) => [
        id,
        id === "mistral-vibe"
          ? { ...entry, enabled: true, executable: vibeExecutable }
          : { ...entry, enabled: false },
      ]),
    ),
  };
  return JSON.stringify(config, null, 2) + "\n";
}

/** A directory of executables named claude, codex and vibe, each writing a marker and failing. */
function writeStubs(dir: string, markers: string): void {
  mkdirSync(dir, { recursive: true });
  for (const name of ["claude", "codex", "vibe"]) {
    const path = join(dir, name);
    writeFileSync(path, `#!/bin/sh\n: > "${join(markers, name)}"\nexit 1\n`);
    chmodSync(path, 0o755);
  }
}

let cleanups: Array<() => void> = [];

afterEach(() => {
  for (const cleanup of cleanups.toReversed()) cleanup();
  cleanups = [];
  vi.unstubAllEnvs();
});

describe("ac-provider-vars: phax run decodes VIBE_HOME and hands it to the real backend", () => {
  it("refuses a Vibe phase beside a user accept-edits agent with exit 11 before any session starts", async () => {
    const restoreGit = isolateGit();
    const isolation = isolatePhaxHome();
    const origCwd = process.cwd();
    const homes = realpathSync(mkdtempSync(join(tmpdir(), "phax-vars-backend-")));
    cleanups.push(() => {
      process.chdir(origCwd);
      removeTempDir(homes);
      isolation.restore();
      restoreGit();
    });

    const phaxHome = join(homes, "phax");
    const codexHome = join(homes, "codex");
    const vibeHome = join(homes, "vibe");
    const markers = join(homes, "markers");
    for (const dir of [phaxHome, codexHome, vibeHome, markers]) mkdirSync(dir, { recursive: true });
    const vibe = writeFakeVibe(join(homes, "vibe-bin"), {
      exportText: vibe3ExportText(VIBE3_EXPORT_SHORT),
    });
    writeFileSync(
      join(phaxHome, "model-routing.json"),
      JSON.stringify({ ...DEFAULT_MODEL_ROUTING, providerPriority: ["mistral-vibe"] }, null, 2) +
        "\n",
    );
    writeFileSync(join(phaxHome, "providers.json"), providersJson(vibe.executable));
    const override = join(vibeHome, "agents", "accept-edits.toml");
    mkdirSync(join(vibeHome, "agents"), { recursive: true });
    writeFileSync(override, 'name = "accept-edits"\n');

    // Stubs first on PATH: a regression of the refusal reaches a stub, never a real provider.
    const stubs = join(homes, "stubs");
    writeStubs(stubs, markers);
    vi.stubEnv("PATH", `${stubs}${delimiter}${process.env["PATH"] ?? ""}`);

    const repo = createPreflightRepo({
      config: { security: { profile: "secure" } },
      plan: { phases: [{ model: VIBE_MODEL, effort: "high" }] },
      files: { ".gitignore": ".phax-context/\n" },
    });
    cleanups.push(() => removePreflightRepo(repo));
    process.chdir(repo.repo);

    const refused = await phaxCall(["run", "--plan", "plan.md"], {
      env: { PHAX_HOME: phaxHome, CODEX_HOME: codexHome, VIBE_HOME: vibeHome },
    });

    expect(refused.code, refused.err).toBe(11);
    expect(refused.err).toContain(`${override} replaces Vibe's built-in accept-edits agent`);
    // Only the version read of the preflight reached the fake: no session turn.
    expect(vibe.turns()).toBe(0);
    expect(vibe.invocations().filter((line) => line !== "--version")).toEqual([]);
    expect(readdirSync(markers)).toEqual([]);
    expect(existsSync(join(markers, "vibe"))).toBe(false);
  });
});
