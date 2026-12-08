/**
 * What a Codex phase session is told about MCP servers and settings (spec run-state-truth,
 * ac-codex-mcp-off, ac-codex-allowlist, ac-codex-own-settings). Acceptance tests of phase-08,
 * which passes them.
 *
 * Each case runs `phax run --plan plan.md` in process (phax's whole program through the runner) on
 * a one-phase plan routed to codex-cli, secure, from a temporary git repository, with a temporary
 * PHAX_HOME (codex-cli alone enabled, its executable the recording fake of
 * tests/helpers/recordingProviders.ts), and a temporary CODEX_HOME whose config.toml is a user's
 * own: an MCP server `fake_user`, a profile and a model provider. The fake records the argument
 * vector and the environment of every invocation. A phase session is an invocation under the
 * `workspace-write` sandbox: the phase's first session and its handoff turn.
 *
 * Today no Codex session is told `--ignore-user-config` nor any `mcp_servers` entry, so the user's
 * servers load whatever `mcp.mode` says, and no MCP mark follows from what the session was told.
 *
 * Nothing reads ~/.phax, ~/.claude, ~/.codex, ~/.vibe or the global git config.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  configValues,
  createProviderWorld,
  type ProviderWorld,
  type RecordedInvocation,
  USER_CODEX_MCP_SERVER,
  USER_CODEX_MODEL_PROVIDER,
  USER_CODEX_PROFILE,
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
// Codex sessions reach the recording fake through the real backend.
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

/** A model only Codex serves, at an effort its catalog entry lists. */
const CODEX_MODEL = "gpt-6.2-sol";
const CODEX_PHASE = { model: CODEX_MODEL, effort: "high" } as const;

/** The allowlisted local server, as its mcp.allow file declares it. */
const NX_FILE = { mcpServers: { nx: { command: "npx", args: ["-y", "nx-mcp"], env: {} } } };
/** The one `-c` value a Codex session under that allowlist is told. */
const NX_SERVER = 'mcp_servers.nx={command="npx",args=["-y","nx-mcp"],env={}}';

let world: ProviderWorld | undefined;

afterEach(() => {
  world?.cleanup();
  world = undefined;
});

interface CodexRun {
  readonly world: ProviderWorld;
  /** The phase's sessions: every invocation under the workspace-write sandbox. */
  readonly phaseTurns: readonly RecordedInvocation[];
  /** security.json's `marks` of phase-01. */
  readonly marks: readonly unknown[];
}

/** `phax run` on the one-phase codex plan, under phax.json's `security` block. */
async function runCodex(security: (scratch: string) => Record<string, unknown>): Promise<CodexRun> {
  const w = createProviderWorld({ security, priority: ["codex-cli"], phases: [CODEX_PHASE] });
  world = w;
  const result = await w.call(["run", "--plan", "plan.md"]);
  const phaseTurns = w.providers
    .codexTurns()
    .filter((turn) => configValues(turn.argv).includes('sandbox_mode="workspace-write"'));
  if (phaseTurns.length === 0) {
    throw new Error(`no Codex phase session was recorded (exit ${result.code}):\n${result.err}`);
  }
  const marks = w.readSecurityJson("phase-01")["marks"];
  if (!Array.isArray(marks)) throw new Error("phase-01's security.json has no marks");
  return { world: w, phaseTurns, marks };
}

/** Every argument naming something of the user's config.toml. */
const userConfigArgs = (argv: readonly string[]): readonly string[] =>
  argv.filter((arg) =>
    [USER_CODEX_MCP_SERVER, USER_CODEX_PROFILE, USER_CODEX_MODEL_PROVIDER].some((name) =>
      arg.includes(name),
    ),
  );

describe(
  "a Codex session is told phax's MCP servers and settings only",
  { timeout: 120_000 },
  () => {
    // ac-codex-mcp-off
    it.fails("under mcp.mode disabled, tells every phase session --ignore-user-config and no MCP server, and marks nothing for MCP", async () => {
      const run = await runCodex(() => ({ profile: "secure", mcp: { mode: "disabled" } }));

      for (const turn of run.phaseTurns) {
        expect(turn.argv, turn.argv.join(" ")).toContain("--ignore-user-config");
        expect(turn.argv.filter((arg) => arg.startsWith("mcp_servers"))).toEqual([]);
      }
      expect(run.marks).not.toContain("mcp-unenforced");
      expect(run.marks).not.toContain("mcp-narrowed");
    });

    // ac-codex-mcp-off
    it.fails("under mcp.mode local-only, tells every phase session --ignore-user-config and no MCP server, and marks it mcp-narrowed", async () => {
      const run = await runCodex(() => ({ profile: "secure", mcp: { mode: "local-only" } }));

      for (const turn of run.phaseTurns) {
        expect(turn.argv, turn.argv.join(" ")).toContain("--ignore-user-config");
        expect(turn.argv.filter((arg) => arg.startsWith("mcp_servers"))).toEqual([]);
      }
      expect(run.marks).not.toContain("mcp-unenforced");
      expect(run.marks).toContain("mcp-narrowed");
    });

    // ac-codex-allowlist
    it.fails("under mcp.mode allowlist, tells every phase session exactly the allowlisted server, translated from its file, and nothing of the user's config", async () => {
      const run = await runCodex((scratch) => {
        const allow = join(scratch, "nx.mcp.json");
        writeFileSync(allow, JSON.stringify(NX_FILE));
        return { profile: "secure", mcp: { mode: "allowlist", allow: [allow] } };
      });

      for (const turn of run.phaseTurns) {
        expect(turn.argv, turn.argv.join(" ")).toContain("--ignore-user-config");
        expect(configValues(turn.argv).filter((value) => value.startsWith("mcp_servers."))).toEqual(
          [NX_SERVER],
        );
        expect(turn.argv.filter((arg) => arg.startsWith("mcp_servers"))).toEqual([NX_SERVER]);
        expect(userConfigArgs(turn.argv)).toEqual([]);
      }
      expect(run.marks).not.toContain("mcp-unenforced");
      expect(run.marks).not.toContain("mcp-narrowed");
    });

    // ac-codex-own-settings
    it.fails("tells a phase session phax's model, effort, sandbox, approval, writable roots and network, nothing of the user's config.toml, under the CODEX_HOME it was given", async () => {
      const run = await runCodex(() => ({ profile: "secure", mcp: { mode: "disabled" } }));

      for (const turn of run.phaseTurns) {
        expect(turn.argv, turn.argv.join(" ")).toContain("--ignore-user-config");
        expect(turn.argv[turn.argv.indexOf("-m") + 1]).toBe(CODEX_MODEL);
        const values = configValues(turn.argv);
        for (const key of [
          "model_reasoning_effort=",
          "sandbox_mode=",
          "approval_policy=",
          "sandbox_workspace_write.writable_roots=",
          "sandbox_workspace_write.network_access=",
        ]) {
          expect(
            values.filter((value) => value.startsWith(key)),
            key,
          ).toHaveLength(1);
        }
        expect(userConfigArgs(turn.argv)).toEqual([]);
      }
      for (const turn of run.world.providers.codexTurns()) {
        expect(turn.env["CODEX_HOME"]).toBe(run.world.providers.codexHome);
      }
    });
  },
);
