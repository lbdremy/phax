import { Effect, Layer, Result } from "effect";
import { join } from "node:path/posix";
import { describe, expect, it } from "vitest";
import {
  checkRestart,
  type RestartCheckInput,
  type RestartEntry,
} from "../../src/app/restartCheck.js";
import {
  AcceptanceCommitMissingError,
  RoutingRefusedError,
  SecurityEnforcementError,
} from "../../src/domain/errors.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import type { SecurityPolicy } from "../../src/domain/security/types.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import type { AgentRunOptions } from "../../src/ports/backend.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";

// The restart check against fake ports: each refusal kind answers its typed error, and nothing
// it does reaches the FileSystem fake as a write.

const RUN = "/state/runs/example.refunds";
const WORKTREE = "/state/worktrees/example.refunds/phase-03";
const AT = "2026-12-08T09:00:00.000Z";
const BASE = "1".repeat(40);
const COMMIT = "2".repeat(40);

/** phase-02 is passed by phase-03. */
const PHASES = [
  { id: "phase-01", acceptance: null },
  { id: "phase-02", acceptance: { passedBy: "phase-03", files: ["tests/refunds.test.ts"] } },
  { id: "phase-03", acceptance: null },
] as const;

const PAIR = {
  acceptancePhase: "phase-02",
  passingPhase: "phase-03",
  files: ["tests/refunds.test.ts"],
};

const POLICY: SecurityPolicy = {
  mode: "secure",
  filesystem: { allowRead: [WORKTREE], allowWrite: [WORKTREE] },
  network: { profile: "provider-only" },
  mcp: { mode: "disabled", allow: [] },
  agentCommands: [],
  failClosed: true,
};

/** The options of a session of `provider`, as executePlan's builder would give them. */
function sessionOf(assignment: {
  readonly provider: AgentRunOptions["provider"];
  readonly model: string;
  readonly effort: string;
}): AgentRunOptions {
  return {
    ...assignment,
    cwd: WORKTREE,
    security: POLICY,
    agentCommands: ["pnpm test"],
    outputJsonlPath: join(RUN, "phase-03", "output.jsonl"),
    phaseFolderPath: join(RUN, "phase-03"),
  };
}

const allDisabled = (config: ProviderConfig): ProviderConfig => ({
  providers: Object.fromEntries(
    Object.entries(config.providers).map(([id, entry]) => [id, { ...entry, enabled: false }]),
  ),
});

function routed(
  providerConfig: ProviderConfig = DEFAULT_PROVIDER_CONFIG,
  sessionFor: ((a: Parameters<typeof sessionOf>[0]) => AgentRunOptions) | null = sessionOf,
): RestartEntry {
  return {
    kind: "routed",
    route: {
      request: { model: "claude-opus-5-5", effort: "high" },
      routing: DEFAULT_MODEL_ROUTING,
      providerConfig,
      providersPath: "/home/.phax/providers.json",
      policy: POLICY,
    },
    sessionFor,
  };
}

/** A re-entered phase's session, under the Vibe assignment its binding locked. */
const BOUND_SESSION = sessionOf({
  provider: "mistral-vibe",
  model: "mistral-large-4-0",
  effort: "high",
});
const BOUND: RestartEntry = { kind: "bound", session: BOUND_SESSION };

/** The fake ports: phase-02's status, with its commit noted or not. */
function setup(phase02Commit: string | undefined) {
  const fs = makeFakeFileSystem();
  const backend = makeFakeBackend();
  const status = phaseStatusFile({
    phaseId: "phase-02",
    phaseIndex: 1,
    state: phase02Commit === undefined ? "skipped" : "cleaned_up",
    model: "claude-opus-5-5",
    effort: "high",
    branchName: "phax/refunds--phase-02",
    base: BASE,
    worktreePath: "/state/worktrees/example.refunds/phase-02",
    createdAt: AT,
    updatedAt: AT,
    ...(phase02Commit === undefined ? {} : { commitHash: phase02Commit }),
  });
  fs.impl.setFile(join(RUN, "phase-02", "status.json"), JSON.stringify(status, null, 2));
  const snapshot = () => ({
    files: new Map(fs.impl.files),
    dirs: new Set(fs.impl.dirs),
    modified: new Map(fs.impl.modified),
  });
  const before = snapshot();
  const run = (input: Omit<RestartCheckInput, "runPath" | "shortName" | "phases">) =>
    Effect.runSync(
      Effect.result(
        checkRestart({ runPath: RUN, shortName: "refunds", phases: PHASES, ...input }).pipe(
          Effect.provide(Layer.mergeAll(fs.layer, backend.layer)),
        ),
      ),
    );
  const expectNoWrite = () => expect(snapshot()).toEqual(before);
  return { backend: backend.impl, run, expectNoWrite };
}

describe("checkRestart refuses each late refusal with its typed error and writes nothing", () => {
  it("refuses a passing phase whose acceptance phase noted no commit, before asking the provider", () => {
    const { backend, run, expectNoWrite } = setup(undefined);

    const result = run({ acceptancePair: PAIR, entry: routed() });

    if (Result.isSuccess(result)) throw new Error("expected a refusal");
    expect(result.failure).toBeInstanceOf(AcceptanceCommitMissingError);
    expect(result.failure).toMatchObject({ acceptancePhase: "phase-02", passingPhase: "phase-03" });
    expect(result.failure.message).toContain(
      'Cannot run passing phase "phase-03" of run "refunds": its acceptance phase "phase-02" is skipped and noted no commit',
    );
    expect(backend.confinementCalls).toEqual([]);
    expectNoWrite();
  });

  it("refuses a fresh phase no enabled provider serves, naming providers.json", () => {
    const { backend, run, expectNoWrite } = setup(COMMIT);

    const result = run({
      acceptancePair: PAIR,
      entry: routed(allDisabled(DEFAULT_PROVIDER_CONFIG)),
    });

    if (Result.isSuccess(result)) throw new Error("expected a refusal");
    expect(result.failure).toBeInstanceOf(RoutingRefusedError);
    expect(result.failure.message).toContain("/home/.phax/providers.json");
    expect(backend.confinementCalls).toEqual([]);
    expectNoWrite();
  });

  it("refuses a routed session the provider will not confine, with the provider's message", () => {
    const { backend, run, expectNoWrite } = setup(COMMIT);
    backend.refuseConfinement("the provider refuses this session's confinement");

    const result = run({ acceptancePair: PAIR, entry: routed() });

    if (Result.isSuccess(result)) throw new Error("expected a refusal");
    expect(result.failure).toBeInstanceOf(SecurityEnforcementError);
    expect(result.failure).toMatchObject({
      message: "the provider refuses this session's confinement",
      provider: "claude-code",
      mode: "secure",
    });
    expectNoWrite();
  });

  it("refuses a re-entered session beside a user accept-edits profile, as the Vibe adapter would", () => {
    const { backend, run, expectNoWrite } = setup(COMMIT);
    backend.setVibeAcceptEditsOverride("/home/.vibe/agents/accept-edits.toml");

    const result = run({ acceptancePair: null, entry: BOUND });

    if (Result.isSuccess(result)) throw new Error("expected a refusal");
    expect(result.failure).toBeInstanceOf(SecurityEnforcementError);
    expect(result.failure).toMatchObject({ provider: "mistral-vibe", mode: "secure" });
    expect(result.failure.message).toContain(
      "/home/.vibe/agents/accept-edits.toml replaces Vibe's built-in accept-edits agent",
    );
    expect(backend.confinementCalls).toEqual([BOUND_SESSION]);
    expectNoWrite();
  });
});

describe("checkRestart lets a restartable phase through", () => {
  it("asks the provider about the routed session's options once, and writes nothing", () => {
    const { backend, run, expectNoWrite } = setup(COMMIT);

    const result = run({ acceptancePair: PAIR, entry: routed() });

    expect(Result.isSuccess(result)).toBe(true);
    expect(backend.confinementCalls).toEqual([
      sessionOf({ provider: "claude-code", model: "claude-opus-5-5", effort: "high" }),
    ]);
    expectNoWrite();
  });

  it("routes an interactive phase without asking about a session", () => {
    const { backend, run } = setup(COMMIT);
    backend.refuseConfinement("never asked");

    const result = run({ acceptancePair: null, entry: routed(DEFAULT_PROVIDER_CONFIG, null) });

    expect(Result.isSuccess(result)).toBe(true);
    expect(backend.confinementCalls).toEqual([]);
  });

  it("checks nothing for a re-entry that starts no session", () => {
    const { backend, run } = setup(undefined);
    backend.refuseConfinement("never asked");

    expect(Result.isSuccess(run({ acceptancePair: null, entry: { kind: "none" } }))).toBe(true);
    expect(backend.confinementCalls).toEqual([]);
  });
});
