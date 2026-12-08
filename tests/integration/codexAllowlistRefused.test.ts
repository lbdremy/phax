/**
 * An allowlist entry Codex cannot take is refused before any phase starts (spec run-state-truth,
 * ac-codex-allowlist-refused): a phase still to run routes to codex-cli under `mcp.mode:
 * "allowlist"`, and an `mcp.allow` file declares a remote server, which is not a local command
 * Codex can be given. `phax run` exits 11 naming the file and the server, with no worktree and no
 * run folder; `phax resume --reload-config` of a run paused before that phase, the allowlist added
 * to its configuration, exits 11 naming both, and changes no file of the run. Acceptance tests of
 * phase-08, which passes them.
 *
 * Each run is made by `phax run` in process (phax's whole program through the runner) from a
 * temporary git repository, with a temporary PHAX_HOME (priority claude-code then codex-cli, the
 * recording fake of tests/helpers/recordingProviders.ts as codex), temporary CODEX_HOME and
 * VIBE_HOME. phase-01 names a Claude model, played by the fake backend; phase-02 names a model only
 * Codex serves.
 *
 * Today nothing reads the servers of an `mcp.allow` file for Codex: the run and the resume go on,
 * and phase-02 runs on Codex without them.
 *
 * Nothing reads ~/.phax, ~/.claude, ~/.codex, ~/.vibe or the global git config.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseJsonObject } from "../helpers/legacyRunFixture.js";
import {
  createProviderWorld,
  pausing,
  type ProviderWorld,
  stateEntries,
} from "../helpers/recordingProviders.js";
import { git } from "./helpers/preflightRepo.js";

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// Claude Code sessions are played by the fake backend; Codex sessions reach the recording fake
// through the real backend.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const { Effect, Layer } = await import("effect");
  const { Backend } = await import("../../src/ports/backend.js");
  const { recordingBackend } = await import("../helpers/recordingProviders.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn((...args: Parameters<typeof actual.makeNodeBackendLayer>) =>
      Layer.effect(Backend, Effect.map(Backend, recordingBackend)).pipe(
        Layer.provide(actual.makeNodeBackendLayer(...args)),
      ),
    ),
  };
});

const PHASES = [
  { model: "claude-opus-5-5", effort: "medium" },
  { model: "gpt-6.2-sol", effort: "high" },
] as const;

/** An mcp.allow file declaring one remote server, `remote`. */
const REMOTE_FILE = { mcpServers: { remote: { type: "http", url: "https://mcp.example/" } } };

let world: ProviderWorld | undefined;

afterEach(() => {
  world?.cleanup();
  world = undefined;
});

/** The mcp.allow file declaring `remote`, written in the world's scratch folder. */
function writeRemoteFile(scratch: string): string {
  const path = join(scratch, "servers.mcp.json");
  writeFileSync(path, JSON.stringify(REMOTE_FILE));
  return path;
}

const allowlist = (path: string): Record<string, unknown> => ({
  profile: "secure",
  mcp: { mode: "allowlist", allow: [path] },
});

/** The text of run-status.json and of every phase's status.json and security.json, by path. */
function runFiles(runPath: string): ReadonlyMap<string, string> {
  const files = new Map<string, string>();
  files.set("run-status.json", readFileSync(join(runPath, "run-status.json"), "utf8"));
  for (const entry of readdirSync(runPath, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const name of ["status.json", "security.json"]) {
      const path = join(runPath, entry.name, name);
      if (existsSync(path)) files.set(`${entry.name}/${name}`, readFileSync(path, "utf8"));
    }
  }
  return files;
}

describe("an allowlist entry Codex cannot take is refused", { timeout: 120_000 }, () => {
  // ac-codex-allowlist-refused: run
  it.fails("refuses phax run with exit 11 naming the file and the server, before any worktree or run folder", async () => {
    let allowPath = "";
    const w = createProviderWorld({
      security: (scratch) => allowlist((allowPath = writeRemoteFile(scratch))),
      priority: ["claude-code", "codex-cli"],
      phases: PHASES,
    });
    world = w;

    const refused = await w.call(["run", "--plan", "plan.md"]);

    expect(refused.code, refused.err).toBe(11);
    expect(refused.err).toContain(allowPath);
    expect(refused.err).toContain('"remote"');
    expect(stateEntries(w.stateRoot)).toEqual({ runs: [], worktrees: [] });
    expect(git(["branch", "--list", "phax/*"], w.repo)).toBe("");
    expect(w.providers.invocations()).toEqual([]);
  });

  // ac-codex-allowlist-refused: resume
  it.fails("refuses phax resume --reload-config of a run paused before the Codex phase with exit 11 naming both, changing no file", async () => {
    let allowPath = "";
    const w = createProviderWorld({
      security: (scratch) => {
        allowPath = writeRemoteFile(scratch);
        return { profile: "secure", mcp: { mode: "disabled" } };
      },
      priority: ["claude-code", "codex-cli"],
      phases: PHASES,
    });
    world = w;
    pausing.add("phase-02");
    const paused = await w.call(["run", "--plan", "plan.md"]);
    const runStatusPath = join(w.runPath, "run-status.json");
    const state = existsSync(runStatusPath)
      ? parseJsonObject(readFileSync(runStatusPath, "utf8"))["state"]
      : undefined;
    if (paused.code === 0 || state !== "rate_limited") {
      throw new Error(
        `the run did not pause before phase-02 (exit ${paused.code}, ${String(state)}):\n${paused.err}`,
      );
    }
    w.setSecurity(allowlist(allowPath));
    const before = runFiles(w.runPath);

    const refused = await w.call(["resume", w.runRef, "--yes", "--reload-config"]);

    expect(refused.code, refused.err).toBe(11);
    expect(refused.err).toContain(allowPath);
    expect(refused.err).toContain('"remote"');
    const after = runFiles(w.runPath);
    expect([...after.keys()].toSorted()).toEqual([...before.keys()].toSorted());
    for (const [path, text] of before) expect(after.get(path), path).toBe(text);
    expect(w.providers.codexTurns()).toEqual([]);
  });
});
