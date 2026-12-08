/**
 * `phax security status --json` reports each provider's MCP support per mode (spec run-state-truth,
 * ac-codex-capability, status part): `providers[].mcp` holds `disabled`, `local-only` and
 * `allowlist`, each `enforced`, `narrowed` (none loaded) or `unsupported`, as the spec's §6 table
 * gives them for secure sessions. Acceptance tests of phase-08, which passes them.
 *
 * The command runs in process (phax's whole program through the runner) with a temporary
 * PHAX_HOME whose providers.json points codex-cli and mistral-vibe at the recording fakes of
 * tests/helpers/recordingProviders.ts and claude-code at a path where nothing is, so the
 * availability probe runs no real provider CLI.
 *
 * Today a provider's entry carries one `mcpAllowlist` word and no `mcp` field.
 *
 * Nothing reads ~/.phax, ~/.claude, ~/.codex, ~/.vibe or the global git config.
 */
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PROVIDER_CONFIG } from "../../src/domain/routing/defaults.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { parseJsonObject } from "../helpers/legacyRunFixture.js";
import { writeRecordingProviders } from "../helpers/recordingProviders.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});

/** The spec's §6 capability table, for secure sessions. */
const MCP_SUPPORT = {
  "claude-code": { disabled: "enforced", "local-only": "narrowed", allowlist: "enforced" },
  "codex-cli": { disabled: "enforced", "local-only": "narrowed", allowlist: "enforced" },
  "mistral-vibe": { disabled: "enforced", "local-only": "narrowed", allowlist: "narrowed" },
} as const;

let root: string;
let env: Readonly<Record<string, string>>;
let restore: () => void;

beforeEach(() => {
  const isolation = isolatePhaxHome();
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-security-status-mcp-")));
  const phaxHome = join(root, "phax");
  mkdirSync(phaxHome, { recursive: true });
  const fakes = writeRecordingProviders(join(root, "providers"));
  const executables: Record<string, string> = {
    "claude-code": join(root, "no-claude-here"),
    "codex-cli": fakes.codexPath,
    "mistral-vibe": fakes.vibePath,
  };
  const config: ProviderConfig = {
    ...DEFAULT_PROVIDER_CONFIG,
    providers: Object.fromEntries(
      Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([id, entry]) => [
        id,
        { ...entry, enabled: true, executable: executables[id] ?? entry.executable },
      ]),
    ),
  };
  writeFileSync(join(phaxHome, "providers.json"), JSON.stringify(config, null, 2) + "\n");
  env = { PHAX_HOME: phaxHome, CODEX_HOME: fakes.codexHome, VIBE_HOME: fakes.vibeHome };
  restore = () => {
    removeTempDir(root);
    isolation.restore();
  };
});

afterEach(() => {
  restore();
});

/** `providers` of `phax security status --json`. */
async function statusProviders(): Promise<ReadonlyArray<Record<string, unknown>>> {
  const result = await phaxCall(["security", "status", "--json"], { env });
  if (result.code !== 0) {
    throw new Error(`phax security status --json exited ${result.code}:\n${result.err}`);
  }
  const providers = parseJsonObject(result.out)["providers"];
  if (!Array.isArray(providers)) throw new Error(`no providers in:\n${result.out}`);
  return providers.map((entry: unknown) => parseJsonObject(JSON.stringify(entry)));
}

describe("phax security status --json reports MCP support per mode", { timeout: 60_000 }, () => {
  for (const [provider, support] of Object.entries(MCP_SUPPORT)) {
    // ac-codex-capability: status
    it.fails(`gives ${provider} ${support.disabled} under disabled, ${support["local-only"]} under local-only and ${support.allowlist} under allowlist`, async () => {
      const providers = await statusProviders();
      const entry = providers.find((candidate) => candidate["provider"] === provider);
      if (entry === undefined) throw new Error(`no status entry for ${provider}`);

      expect(entry["mcp"]).toEqual(support);
    });
  }
});
