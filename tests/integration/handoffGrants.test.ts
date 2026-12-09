/**
 * The handoff turn, and only it, is granted the `phax handoff` commands (ac-granted): on Claude
 * Code, Codex and Mistral Vibe, the handoff turn's session is given `phax handoff justify`, `add`,
 * `check` and `deviations` as that provider receives grants, the phase turn is not, and the
 * phase's security.json lists the four with source `handoff` while the turn runs. Once the turn
 * ends, security.json says the phase's posture again, so a later session of the phase
 * (`phax enter-phase`) and the final report carry none of the four.
 *
 * Each case runs `phax run --plan plan.md` in process (phax's whole program through the runner) in
 * secure mode on a one-phase plan from a temporary git repository, with a temporary PHAX_HOME whose
 * priority names the one provider enabled, and temporary CODEX_HOME and VIBE_HOME. Claude Code
 * sessions are played by the fake backend of tests/helpers/recordingProviders.ts, which records
 * the argv the Claude Code adapter builds for each; Codex and Vibe sessions reach its recording
 * `codex` and `vibe` through the real backend, which record each invocation's argv and
 * environment. The phase turn is the first session, the handoff turn the resume after it.
 *
 * Nothing reads ~/.phax, ~/.claude, ~/.codex, ~/.vibe or the global git config.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Result } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { planEnterPhase } from "../../src/app/enterPhase.js";
import { resolveRun } from "../../src/app/resolveRunInfo.js";
import { decodeShortName } from "../../src/domain/branded.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { DEFAULT_PROVIDER_CONFIG } from "../../src/domain/routing/defaults.js";
import { HANDOFF_AGENT_COMMANDS } from "../../src/domain/security/agentCommands.js";
import type { ProviderId } from "../../src/domain/routing/types.js";
import {
  claudeArgvs,
  claudeSessions,
  createProviderWorld,
  type ProviderWorld,
  resumedPostures,
  silentHandoffs,
  type WorldPhase,
} from "../helpers/recordingProviders.js";
import { parseJsonObject } from "../helpers/legacyRunFixture.js";

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// Claude Code sessions are played by the fake backend; Codex and Vibe sessions reach the
// recording fakes through the real backend.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const effect = await import("effect");
  const { Layer } = effect;
  const { Backend } = await import("../../src/ports/backend.js");
  const { recordingBackend } = await import("../helpers/recordingProviders.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn((...args: Parameters<typeof actual.makeNodeBackendLayer>) =>
      Layer.effect(Backend, effect.Effect.map(Backend, recordingBackend)).pipe(
        Layer.provide(actual.makeNodeBackendLayer(...args)),
      ),
    ),
  };
});

const PHASES: Readonly<Record<ProviderId, WorldPhase>> = {
  "claude-code": { model: "claude-opus-5-5", effort: "medium" },
  "codex-cli": { model: "gpt-6.2-sol", effort: "high" },
  "mistral-vibe": { model: "mistral-large-4-0", effort: "high" },
};

/** The preflight repository's one gate step, which every session of the phase is granted. */
const GATE_COMMAND = "true";

let world: ProviderWorld | undefined;

afterEach(() => {
  world?.cleanup();
  world = undefined;
});

/** The two sessions of the phase, each as the commands its provider was told it may run. */
interface GrantedTurns {
  /** The phase turn's granted commands; null when the provider is told no command list. */
  readonly phaseTurn: readonly string[] | null;
  /** The handoff turn's granted commands; null when the provider is told no command list. */
  readonly handoffTurn: readonly string[] | null;
  /** The two invocations' whole argv and recorded environment, as text. */
  readonly phaseText: string;
  readonly handoffText: string;
}

/** `phax run` in secure mode on a one-phase plan routed to `provider`. */
async function runSecure(provider: ProviderId): Promise<ProviderWorld> {
  const w = createProviderWorld({
    security: () => ({ profile: "secure", mcp: { mode: "disabled" } }),
    priority: [provider],
    phases: [PHASES[provider]],
  });
  world = w;
  const result = await w.call(["run", "--plan", "plan.md"]);
  if (result.code !== 0) {
    throw new Error(`phax run on ${provider} exited ${result.code}:\n${result.err}`);
  }
  return w;
}

/** The value given to `flag` in `argv`. */
function valueOf(argv: readonly string[], flag: string): string {
  const at = argv.indexOf(flag);
  const value = at === -1 ? undefined : argv[at + 1];
  if (value === undefined) throw new Error(`no ${flag} in ${JSON.stringify(argv)}`);
  return value;
}

/** Claude Code's grant: its `--allowedTools` Bash rules, as the commands they allow. */
function claudeGranted(argv: readonly string[]): readonly string[] {
  return valueOf(argv, "--allowedTools")
    .split(",")
    .map((rule) => {
      const command = /^Bash\((.+):\*\)$/.exec(rule)?.[1];
      if (command === undefined) throw new Error(`not a Bash rule: ${rule}`);
      return command;
    });
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Vibe's grant: the bash allowlist of its per-invocation VIBE_TOOLS. */
function vibeGranted(env: Readonly<Record<string, string>>): readonly string[] {
  const bash = parseJsonObject(env["VIBE_TOOLS"] ?? "null")["bash"];
  const allowlist = isObject(bash) ? bash["allowlist"] : undefined;
  if (!Array.isArray(allowlist) || !allowlist.every((entry) => typeof entry === "string")) {
    throw new Error(`no bash allowlist in VIBE_TOOLS: ${env["VIBE_TOOLS"]}`);
  }
  return allowlist;
}

function grantedTurns(provider: ProviderId, w: ProviderWorld): GrantedTurns {
  if (provider === "claude-code") {
    expect(claudeSessions).toEqual(["run phase-01", "resume phase-01"]);
    const [phase, handoff] = claudeArgvs;
    if (phase === undefined || handoff === undefined) throw new Error("two Claude sessions");
    expect(handoff).toContain("--resume");
    return {
      phaseTurn: claudeGranted(phase),
      handoffTurn: claudeGranted(handoff),
      phaseText: phase.join("\n"),
      handoffText: handoff.join("\n"),
    };
  }
  if (provider === "codex-cli") {
    const turns = w.providers.codexTurns();
    const phase = turns.find((turn) => turn.argv[1] !== "resume");
    const handoff = turns.find((turn) => turn.argv[1] === "resume");
    if (phase === undefined || handoff === undefined) throw new Error("two Codex sessions");
    return {
      phaseTurn: null,
      handoffTurn: null,
      phaseText: JSON.stringify(phase),
      handoffText: JSON.stringify(handoff),
    };
  }
  const turns = w.providers.vibeTurns();
  const phase = turns.find((turn) => !turn.argv.includes("--resume"));
  const handoff = turns.find((turn) => turn.argv.includes("--resume"));
  if (phase === undefined || handoff === undefined) throw new Error("two Vibe sessions");
  // Vibe takes its prompt in argv, after -p: the text compared is argv and
  // environment, as for the other providers, so the prompt is left out of it
  // (the phase prompt names `phax handoff` to say the handoff is a later turn).
  const withoutPrompt = (turn: typeof phase) => ({
    ...turn,
    argv: turn.argv.map((arg, i) => (turn.argv[i - 1] === "-p" ? "<prompt>" : arg)),
  });
  return {
    phaseTurn: vibeGranted(phase.env),
    handoffTurn: vibeGranted(handoff.env),
    phaseText: JSON.stringify(withoutPrompt(phase)),
    handoffText: JSON.stringify(withoutPrompt(handoff)),
  };
}

/** A security.json's agent-command records, as [command, source, enforcement, degraded]. */
function commandsOf(
  security: Record<string, unknown> | null | undefined,
): readonly (readonly unknown[])[] {
  const records = security?.["agentCommands"];
  if (!Array.isArray(records) || !records.every(isObject)) {
    throw new Error("phase-01's security.json has no agentCommands");
  }
  return records.map((record) => [
    record["command"],
    record["source"],
    record["explicit"],
    record["enforcement"],
    record["degraded"],
  ]);
}

/** phase-01's security.json as it is now, once the run is done with its sessions. */
const recordedCommands = (w: ProviderWorld) => commandsOf(w.readSecurityJson("phase-01"));

/** phase-01's security.json as the handoff turn (the last resumed session) found it. */
const handoffTurnCommands = () => commandsOf(resumedPostures.at(-1));

describe("the handoff turn is granted the phax handoff commands", { timeout: 120_000 }, () => {
  // ac-granted
  it.each([
    ["claude-code", "prefix", false],
    ["mistral-vibe", "prefix", false],
  ] as const)(
    "%s: the handoff turn is told the four commands, the phase turn is not",
    async (provider, enforcement, degraded) => {
      const w = await runSecure(provider);
      const turns = grantedTurns(provider, w);

      expect(turns.phaseTurn).toEqual([GATE_COMMAND]);
      expect(turns.handoffTurn).toEqual([GATE_COMMAND, ...HANDOFF_AGENT_COMMANDS]);
      expect(turns.phaseText).not.toContain("phax handoff");

      expect(handoffTurnCommands()).toEqual([
        [GATE_COMMAND, "gate", false, enforcement, false],
        ...HANDOFF_AGENT_COMMANDS.map((command) => [
          command,
          "handoff",
          false,
          enforcement,
          degraded,
        ]),
      ]);
      // Once the turn ends, the phase's posture again.
      expect(recordedCommands(w)).toEqual([[GATE_COMMAND, "gate", false, enforcement, false]]);
    },
  );

  // ac-granted: Codex enforces no command list, so neither turn is told one; security.json
  // records the four with enforcement none, degraded as any narrow entry is.
  it("codex-cli: no turn is told a command list, and security.json records the four degraded", async () => {
    const w = await runSecure("codex-cli");
    const turns = grantedTurns("codex-cli", w);

    expect(turns.phaseText).not.toContain("phax handoff");
    expect(turns.handoffText).not.toContain("phax handoff");

    expect(handoffTurnCommands()).toEqual([
      [GATE_COMMAND, "gate", false, "none", false],
      ...HANDOFF_AGENT_COMMANDS.map((command) => [command, "handoff", false, "none", true]),
    ]);
    expect(resumedPostures.at(-1)?.["marks"]).toContain("command-precision");
    expect(recordedCommands(w)).toEqual([[GATE_COMMAND, "gate", false, "none", false]]);
  });

  it("a resume into the handoff turn grants it the four commands, and security.json says so first", async () => {
    const w = createProviderWorld({
      security: () => ({ profile: "secure", mcp: { mode: "disabled" } }),
      priority: ["claude-code"],
      phases: [PHASES["claude-code"]],
    });
    world = w;
    // The first handoff turn writes nothing, so the run pauses with phase-01's handoff failed.
    silentHandoffs.add("phase-01");
    const paused = await w.call(["run", "--plan", "plan.md"]);
    expect(paused.code, paused.err).not.toBe(0);
    const statusPath = join(w.runPath, "phase-01", "status.json");
    const status = parseJsonObject(readFileSync(statusPath, "utf8"));
    expect(status).toMatchObject({ state: "handoff_failed" });
    // The real session writer records the session id on the phase status while the phase turn
    // streams; the fake backend does not, so record it as that writer would.
    writeFileSync(statusPath, JSON.stringify({ ...status, claudeSessionId: "S-01" }));
    // The phase's security.json as a stale writer left it: the phase turn's grant alone.
    const security = w.readSecurityJson("phase-01");
    const records = security["agentCommands"];
    if (!Array.isArray(records) || !records.every(isObject)) throw new Error("no agentCommands");
    writeFileSync(
      join(w.runPath, "phase-01", "security.json"),
      JSON.stringify({
        ...security,
        agentCommands: records.filter((record) => record["source"] !== "handoff"),
      }),
    );
    const before = claudeArgvs.length;

    const resumed = await w.call(["resume", w.runRef, "--yes"]);

    expect(resumed.code, resumed.err).toBe(0);
    const handoff = claudeArgvs[before];
    if (handoff === undefined) throw new Error(`no handoff turn resumed:\n${resumed.err}`);
    expect(handoff).toContain("--resume");
    expect(claudeGranted(handoff)).toEqual([GATE_COMMAND, ...HANDOFF_AGENT_COMMANDS]);
    expect(handoffTurnCommands()).toEqual([
      [GATE_COMMAND, "gate", false, "prefix", false],
      ...HANDOFF_AGENT_COMMANDS.map((command) => [command, "handoff", false, "prefix", false]),
    ]);
    expect(recordedCommands(w)).toEqual([[GATE_COMMAND, "gate", false, "prefix", false]]);
  });

  // `phax security status` reports the providers' capabilities and reads no run: the run's
  // final report is the reader of each phase's security.json.
  it("the final report reads the phase's security.json with the phase's grants, not the handoff turn's", async () => {
    const w = await runSecure("claude-code");
    const report = readFileSync(join(w.runPath, "final-report.md"), "utf8");

    expect(report).toContain(`| \`${GATE_COMMAND}\` | gate |`);
    for (const command of HANDOFF_AGENT_COMMANDS) expect(report).not.toContain(command);
  });

  it("a later phax enter-phase session of the phase is not granted the phax handoff commands", async () => {
    const w = await runSecure("claude-code");
    const namespace = w.runRef.slice(0, -".foo".length);
    const shortName = Result.getOrThrow(decodeShortName("foo"));
    const info = Result.getOrThrow(resolveRun(namespace, shortName, w.stateRoot));

    const planned = await Effect.runPromise(
      planEnterPhase({
        namespace,
        shortName: "foo",
        info,
        phaseId: "phase-01",
        newSession: false,
        stateRoot: w.stateRoot,
        providerConfig: DEFAULT_PROVIDER_CONFIG,
      }).pipe(Effect.provide(NodeFileSystemLayer)),
    );

    if (planned.kind !== "command") throw new Error(`enter-phase refused: ${planned.message}`);
    expect(claudeGranted(planned.command.args)).toEqual([GATE_COMMAND]);
    expect(planned.command.args.join("\n")).not.toContain("phax handoff");
  });
});
