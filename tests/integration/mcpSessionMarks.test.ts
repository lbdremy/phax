/**
 * A session's MCP marks follow what it was told (spec run-state-truth, ac-unsafe-mcp-marked,
 * ac-vibe-allowlist-narrowed, ac-vibe-local-only): an unsafe Claude Code session, whose flags
 * carry no MCP restriction, is marked `mcp-unenforced`; a secure Vibe session under `allowlist` or
 * `local-only` is told to load no MCP server and no connector, and is marked `mcp-narrowed`.
 * Acceptance tests of phase-08, which passes them.
 *
 * Each case runs `phax run --plan plan.md` in process (phax's whole program through the runner) on
 * a one-phase plan from a temporary git repository, with a temporary PHAX_HOME whose priority
 * names the one provider enabled, and temporary CODEX_HOME and VIBE_HOME. Claude Code sessions are
 * played by the fake backend of tests/helpers/recordingProviders.ts; Vibe sessions reach its
 * recording `vibe` through the real backend, which records each turn's environment.
 *
 * Today no session carries an MCP mark, and a Vibe session under `local-only` is told nothing
 * about MCP.
 *
 * Nothing reads ~/.phax, ~/.claude, ~/.codex, ~/.vibe or the global git config.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderId } from "../../src/domain/routing/types.js";
import {
  claudeSessions,
  createProviderWorld,
  type ProviderWorld,
  type RecordedInvocation,
  type WorldPhase,
} from "../helpers/recordingProviders.js";

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// Claude Code sessions are played by the fake backend; Vibe sessions reach the recording fake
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

const CLAUDE_PHASE: WorldPhase = { model: "claude-opus-5-5", effort: "medium" };
/** The model only Vibe serves, at an effort its catalog entry lists. */
const VIBE_PHASE: WorldPhase = { model: "mistral-large-4-0", effort: "high" };

let world: ProviderWorld | undefined;

afterEach(() => {
  world?.cleanup();
  world = undefined;
});

interface MarkedRun {
  readonly world: ProviderWorld;
  /** security.json's `marks` of phase-01. */
  readonly marks: readonly unknown[];
  /** Every Vibe `-p` turn of the run. */
  readonly vibeTurns: readonly RecordedInvocation[];
}

/** `phax run` on a one-phase plan routed to `provider`, under phax.json's `security` block. */
async function runOn(
  provider: ProviderId,
  phase: WorldPhase,
  security: (scratch: string) => Record<string, unknown>,
): Promise<MarkedRun> {
  const w = createProviderWorld({ security, priority: [provider], phases: [phase] });
  world = w;
  const result = await w.call(["run", "--plan", "plan.md"]);
  const vibeTurns = w.providers.vibeTurns();
  const started = provider === "mistral-vibe" ? vibeTurns.length > 0 : claudeSessions.length > 0;
  if (!started) {
    throw new Error(
      `no ${provider} phase session was started (exit ${result.code}):\n${result.err}`,
    );
  }
  const marks = w.readSecurityJson("phase-01")["marks"];
  if (!Array.isArray(marks)) throw new Error("phase-01's security.json has no marks");
  return { world: w, marks, vibeTurns };
}

/** An mcp.allow file declaring one local server, written in the scratch folder. */
function writeNxFile(scratch: string): string {
  const path = join(scratch, "nx.mcp.json");
  writeFileSync(
    path,
    JSON.stringify({ mcpServers: { nx: { command: "npx", args: ["-y", "nx-mcp"], env: {} } } }),
  );
  return path;
}

describe("a session's MCP marks follow what it was told", { timeout: 120_000 }, () => {
  // ac-unsafe-mcp-marked
  it.fails("marks an unsafe Claude Code session under mcp.mode disabled mcp-unenforced", async () => {
    const run = await runOn("claude-code", CLAUDE_PHASE, () => ({
      profile: "unsafe",
      mcp: { mode: "disabled" },
    }));

    expect(run.marks).toContain("mcp-unenforced");
  });

  // ac-vibe-allowlist-narrowed
  it.fails("turns MCP off for a secure Vibe session under mcp.mode allowlist and marks it mcp-narrowed", async () => {
    const run = await runOn("mistral-vibe", VIBE_PHASE, (scratch) => ({
      profile: "secure",
      mcp: { mode: "allowlist", allow: [writeNxFile(scratch)] },
    }));

    for (const turn of run.vibeTurns) {
      expect(turn.env["VIBE_ENABLE_MCP"]).toBe("false");
    }
    expect(run.marks).toContain("mcp-narrowed");
  });

  // ac-vibe-local-only
  it.fails("turns MCP and connectors off for a secure Vibe session under mcp.mode local-only and marks it mcp-narrowed", async () => {
    const run = await runOn("mistral-vibe", VIBE_PHASE, () => ({
      profile: "secure",
      mcp: { mode: "local-only" },
    }));

    for (const turn of run.vibeTurns) {
      expect(turn.env["VIBE_ENABLE_MCP"]).toBe("false");
      expect(turn.env["VIBE_ENABLE_CONNECTORS"]).toBe("false");
    }
    expect(run.marks).toContain("mcp-narrowed");
  });
});
