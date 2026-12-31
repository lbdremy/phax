import { Result } from "effect";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  decodeBranchName,
  decodeClaudeSessionId,
  decodePhaseId,
  decodeRunId,
  decodeWorktreePath,
} from "../../src/domain/branded.js";
import type { DispositionKind } from "../../src/domain/disposition.js";
import type { PhaxCommand } from "../../src/domain/effects.js";
import { AgentSessionFailedError, RateLimitError } from "../../src/domain/errors.js";
import type { PhaxEvent, PhaxEventType } from "../../src/domain/events.js";
import { phaxDispositionMatrix } from "../../src/domain/matrix.js";
import { interpret } from "../../src/domain/reducer.js";
import type { RunReviewInfo } from "../../src/domain/runReviewInfo.js";
import type { PhaxState, PhaxStateName } from "../../src/domain/state.js";
import type { FixRecord, RunStatus } from "../../src/schemas/status.js";
import { reviewStop } from "../helpers/phaseStatusFixture.js";
import { runStatus } from "../helpers/runStatusFixture.js";

function unwrap<T>(e: Result.Result<T, unknown>): T {
  if (Result.isFailure(e)) throw new Error("decode failed");
  return e.success;
}

const runId = unwrap(decodeRunId("run-1"));
const phaseId = unwrap(decodePhaseId("phase-01"));
const sessionId = unwrap(decodeClaudeSessionId("session-1"));
const worktreePath = unwrap(decodeWorktreePath("/tmp/wt"));
const finalPhaseBranch = unwrap(decodeBranchName("ai/run-1--phase-01"));

const base = {
  eventId: "evt-1",
  occurredAt: "2026-05-20T12:00:00Z",
  run: runId,
} as const;

const rateLimitError = new RateLimitError({
  message: "rate limited",
  rawMessage: "rate limited",
});

const networkFailureError = new AgentSessionFailedError({
  message: "claude-code session failed (network): API Error: getaddrinfo ENOTFOUND",
  failure: {
    provider: "claude-code",
    kind: "network",
    message: "API Error: getaddrinfo ENOTFOUND",
    sessionId: "session-9",
    resetAt: null,
  },
  agentErrorLog: null,
  transcript: null,
});

const sampleReviewInfo: RunReviewInfo = {
  namespace: "test-project",
  shortName: "run-1",
  runId: "run-1",
  runState: "running",
  runTitle: undefined,
  branch: "ai/run-1",
  finalPhaseBranch,
  stateRoot: "/tmp/state",
  runPath: "/tmp/state/runs/run-1",
  finalPhaseId: "phase-01",
  finalPhaseTitle: "Final",
  worktreePath: "/tmp/wt",
  claudeSessionId: undefined,
  gateProfileId: undefined,
  phaseStatuses: [],
  planPhases: [],
  updatedAt: "2026-05-20T12:00:00Z",
  stoppedReason: undefined,
  lastError: undefined,
};

const SHA_FROM = "a".repeat(40);
const SHA_TO = "b".repeat(40);

/** A fix run's `fix`, its landing held on a bug or landed. */
function sampleFix(status: "held" | "landed"): FixRecord {
  const root = { qualifiedName: "acme.gate-retry", shortName: "gate-retry", runId: "gate-retry-1" };
  return {
    reviewed: root,
    root,
    findings: ["F2"],
    startTip: SHA_FROM,
    onto: SHA_FROM,
    gates: [{ tree: "c".repeat(40), outcome: "green", log: null }],
    landing:
      status === "held"
        ? { status: "held", cause: "bug", findings: ["F1"] }
        : {
            status: "landed",
            from: SHA_FROM,
            to: SHA_TO,
            commit: SHA_TO,
            posted: ["F2"],
            unposted: [],
          },
  };
}

/** Representative event of every variant — used by the consistency walker. */
const sampleEvents: { readonly [K in PhaxEventType]: PhaxEvent & { type: K } } = {
  RunStarted: { ...base, type: "RunStarted" },
  RunResumeRequested: { ...base, type: "RunResumeRequested" },
  ProviderPriorityRecorded: {
    ...base,
    type: "ProviderPriorityRecorded",
    providers: ["codex-cli", "claude-code"],
  },
  RunInterruptRequested: { ...base, type: "RunInterruptRequested" },
  RunArchiveRequested: {
    ...base,
    type: "RunArchiveRequested",
    force: false,
    from: "/tmp/state/runs/run-1",
    to: "/tmp/state/archive/run-1",
  },
  RunFailed: { ...base, type: "RunFailed", cause: new Error("boom") },
  FinalReviewOpened: { ...base, type: "FinalReviewOpened", info: sampleReviewInfo },
  RunCompleted: { ...base, type: "RunCompleted" },
  PhaseStartRequested: { ...base, type: "PhaseStartRequested", phaseId },
  WorktreeCreated: { ...base, type: "WorktreeCreated", phase: phaseId, path: worktreePath },
  AgentInvocationStarted: { ...base, type: "AgentInvocationStarted", phase: phaseId },
  AgentInvocationCompleted: {
    ...base,
    type: "AgentInvocationCompleted",
    phase: phaseId,
    sessionId,
  },
  GateStarted: { ...base, type: "GateStarted", phase: phaseId, attempt: 0 },
  GatePassed: { ...base, type: "GatePassed", phase: phaseId, attempt: 0 },
  GateFailed: {
    ...base,
    type: "GateFailed",
    phase: phaseId,
    failedStep: "configured",
    command: "pnpm test",
    exitCode: 1,
    protectedChanges: [],
    logPath: "/tmp/gate.log",
    attempt: 0,
  },
  FixStarted: { ...base, type: "FixStarted", phase: phaseId, attempt: 1 },
  FixCompleted: { ...base, type: "FixCompleted", phase: phaseId, sessionId },
  FixAttemptsExhausted: {
    ...base,
    type: "FixAttemptsExhausted",
    phase: phaseId,
    phaseId,
    attempt: 3,
    worktreePath,
    sessionId,
    command: "pnpm test",
    failedStep: "configured",
    protectedChanges: [],
    lastFixTranscript: null,
  },
  GateStepRefused: {
    ...base,
    type: "GateStepRefused",
    phaseId,
    attempt: 1,
    worktreePath,
    sessionId,
    command: "node ./audit.mjs",
    reason: "the checks need hw-rules 2, and 1 is installed",
    remedy: "pnpm add -D hw-rules@2",
    failedStep: "configured",
    protectedChanges: [],
  },
  HandoffRequested: { ...base, type: "HandoffRequested", phase: phaseId },
  HandoffValidated: { ...base, type: "HandoffValidated", phase: phaseId, gaps: 0 },
  HandoffMissing: {
    ...base,
    type: "HandoffMissing",
    phase: phaseId,
    findings: ["delivered: expected at least 1 entry"],
  },
  CommitCreated: { ...base, type: "CommitCreated", phase: phaseId, hash: "abc123" },
  CommitFailed: {
    ...base,
    type: "CommitFailed",
    phase: phaseId,
    phaseId,
    worktreePath,
    sessionId,
    reason: "commit failed",
  },
  CleanupStarted: { ...base, type: "CleanupStarted", phase: phaseId },
  CleanupFailed: {
    ...base,
    type: "CleanupFailed",
    phase: phaseId,
    phaseId,
    worktreePath,
    reason: "cleanup failed",
    dirtyPaths: [],
  },
  CleanupCompleted: { ...base, type: "CleanupCompleted", phase: phaseId },
  PhaseHadNoChanges: {
    ...base,
    type: "PhaseHadNoChanges",
    phase: phaseId,
    phaseId,
    worktreePath,
    sessionId,
    reason: "Phase phase-01 produced no changes",
  },
  PhaseMadeNoPlannedChanges: {
    ...base,
    type: "PhaseMadeNoPlannedChanges",
    phase: phaseId,
    phaseId,
    worktreePath,
    sessionId,
    plannedFiles: ["src/b.ts", "src/a.ts"],
    reason: "phase `phase-01` planned file changes and made none",
  },
  ArtifactCompletionFailed: {
    ...base,
    type: "ArtifactCompletionFailed",
    phase: phaseId,
    phaseId,
    worktreePath,
    reason: "artifact completion failed",
  },
  RateLimitDetected: {
    ...base,
    type: "RateLimitDetected",
    phase: phaseId,
    kind: "rate_limit",
    cause: rateLimitError,
  },
  NetworkFailureDetected: {
    ...base,
    type: "NetworkFailureDetected",
    phase: phaseId,
    cause: networkFailureError,
    worktreePath,
    sessionId,
  },
  HandoffTurnFailed: {
    ...base,
    type: "HandoffTurnFailed",
    phase: phaseId,
    cause: networkFailureError,
  },
  HandoffProtectedPathsChanged: {
    ...base,
    type: "HandoffProtectedPathsChanged",
    phase: phaseId,
    changes: [
      { path: "a/steme.baseline.json", kind: "edited", entry: "protectedPaths[0]", glob: "**/x" },
    ],
    worktreePath,
  },
  PhaseResetRequested: {
    ...base,
    type: "PhaseResetRequested",
    phase: phaseId,
    phaseId,
  },
  ReviewStopReached: {
    ...base,
    type: "ReviewStopReached",
    phase: phaseId,
    phaseId,
    cause: "declared",
    worktreePath,
    reviewStop: reviewStop(),
  },
  StopCloseRefused: {
    ...base,
    type: "StopCloseRefused",
    phase: phaseId,
    phaseId,
    lastClose: { result: "gate-failed", at: base.occurredAt, exitCode: 4, log: "/tmp/gate.log" },
  },
  StopCommitted: {
    ...base,
    type: "StopCommitted",
    phase: phaseId,
    phaseId,
    hash: "abc123",
    closure: {
      outcome: "corrected",
      acceptanceStep: "none",
      closedBy: { name: "Ada Example", email: "ada@example.com" },
    },
  },
  HeldStopClosed: {
    ...base,
    type: "HeldStopClosed",
    phase: phaseId,
    phaseId,
    phaseCommit: "abc123",
    closure: {
      outcome: "corrected",
      reviewCommit: "def456",
      acceptanceStep: "none",
      closedBy: { name: "Ada Example", email: "ada@example.com" },
    },
  },
  HoldPointFailed: {
    ...base,
    type: "HoldPointFailed",
    phase: phaseId,
    phaseId,
    phaseCommit: "abc123",
    worktreePath,
    reason: "the seed could not be written",
  },
  StopRecordRefused: {
    ...base,
    type: "StopRecordRefused",
    phase: phaseId,
    phaseId,
    cause: "held",
    phaseCommit: "abc123",
    worktreePath,
    reason: "records destination refused",
  },
  FixLandingRecorded: { ...base, type: "FixLandingRecorded", fix: sampleFix("held") },
  FixRunLanded: { ...base, type: "FixRunLanded", fix: sampleFix("landed") },
};

/** Canonical PhaxState per run-state name — used by the matrix consistency walker. */
const representativeState: { readonly [K in PhaxStateName]: PhaxState } = {
  created: { run: "created" },
  running: { run: "running", phase: { state: "running" } },
  rate_limited: { run: "rate_limited", phase: { state: "rate_limited" } },
  interrupted: { run: "interrupted", phase: { state: "running" } },
  review_open: { run: "review_open", phase: { state: "review_open" } },
  failed: { run: "failed", cause: "boom" },
  completed: { run: "completed" },
  stopped: { run: "stopped" },
  archived: { run: "archived" },
  awaiting_review: {
    run: "awaiting_review",
    phase: { state: "awaiting_review", cause: "declared" },
  },
};

/** Events a running run handles only from one phase substate — walked from that substate. */
const runningStateFor: Partial<Record<PhaxEventType, PhaxState>> = {
  CommitFailed: { run: "running", phase: { state: "passed" } },
  CleanupFailed: { run: "running", phase: { state: "committed", hash: "abc123" } },
  ArtifactCompletionFailed: { run: "running", phase: { state: "committed", hash: "abc123" } },
  // A close of the stop runs with the phase still awaiting_review.
  StopCloseRefused: { run: "running", phase: { state: "awaiting_review", cause: "declared" } },
  StopCommitted: { run: "running", phase: { state: "awaiting_review", cause: "declared" } },
  HeldStopClosed: { run: "running", phase: { state: "awaiting_review", cause: "held" } },
  HoldPointFailed: { run: "running", phase: { state: "committed", hash: "abc123" } },
  StopRecordRefused: { run: "running", phase: { state: "committed", hash: "abc123" } },
};

const runStateNames = Object.keys(representativeState) as readonly PhaxStateName[];
const eventTypeNames = Object.keys(sampleEvents) as readonly PhaxEventType[];

describe("phaxDispositionMatrix", () => {
  it("covers every (run-state, event-type) cell", () => {
    for (const r of runStateNames) {
      for (const e of eventTypeNames) {
        expect(phaxDispositionMatrix[r][e]).toBeDefined();
      }
    }
  });

  it("agrees with the reducer on canonical (state, event) pairs", () => {
    for (const r of runStateNames) {
      for (const e of eventTypeNames) {
        const state = (r === "running" ? runningStateFor[e] : undefined) ?? representativeState[r];
        const disposition = interpret(state, sampleEvents[e]);
        const expected: DispositionKind = phaxDispositionMatrix[r][e];
        expect(
          disposition.kind,
          `${r} × ${e} — reducer returned ${disposition.kind} (reason: ${
            "reason" in disposition ? disposition.reason : "—"
          }), matrix says ${expected}`,
        ).toBe(expected);
      }
    }
  });
});

describe("interpret — run lifecycle", () => {
  it("RunStarted on created → running with pending phase", () => {
    const d = interpret(representativeState.created, sampleEvents.RunStarted);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "running", phase: { state: "pending" } });
    expect(d.effects).toEqual([]);
  });

  it("RunResumeRequested on rate_limited → running with phase=running", () => {
    const d = interpret(representativeState.rate_limited, sampleEvents.RunResumeRequested);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "running", phase: { state: "running" } });
  });

  it("RunResumeRequested on interrupted preserves the phase substate", () => {
    const state: PhaxState = {
      run: "interrupted",
      phase: { state: "gates_failed", attempt: 2 },
    };
    const d = interpret(state, sampleEvents.RunResumeRequested);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({
      run: "running",
      phase: { state: "gates_failed", attempt: 2 },
    });
  });

  it("RunInterruptRequested freezes the phase substate", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "fixing", attempt: 1 },
    };
    const d = interpret(state, sampleEvents.RunInterruptRequested);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({
      run: "interrupted",
      phase: { state: "fixing", attempt: 1 },
    });
  });

  it("RunFailed captures the error message on cause", () => {
    const d = interpret(representativeState.running, sampleEvents.RunFailed);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "failed", cause: "boom" });
  });

  it("RunFailed with a cause that has no string form (a null-prototype object) does not throw", () => {
    // A counter-example of the reducer-inputs property generators: String(cause) throws here.
    const cause = Object.create(null) as unknown;
    const d = interpret(representativeState.running, { ...sampleEvents.RunFailed, cause });
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "failed", cause: "[object Object]" });
  });

  it("RunFailed with a cause whose Symbol.toStringTag getter throws does not throw", () => {
    // No string form, and Object.prototype.toString throws reading the tag.
    const cause = Object.create(null, {
      [Symbol.toStringTag]: {
        get: () => {
          throw new Error("no tag");
        },
      },
    }) as unknown;
    const d = interpret(representativeState.running, { ...sampleEvents.RunFailed, cause });
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "failed", cause: "unknown cause" });
  });

  it("RunFailed with a revoked Proxy as its cause does not throw", () => {
    // `instanceof` throws on a revoked Proxy.
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    const d = interpret(representativeState.running, { ...sampleEvents.RunFailed, cause: proxy });
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "failed", cause: "unknown cause" });
  });

  it("RunArchiveRequested on completed → archived", () => {
    const d = interpret(representativeState.completed, sampleEvents.RunArchiveRequested);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "archived" });
  });

  it("RunArchiveRequested on archived is rejected (not ignored — explicit replay guard)", () => {
    const d = interpret(representativeState.archived, sampleEvents.RunArchiveRequested);
    expect(d.kind).toBe("Rejected");
  });

  it("RunArchiveRequested on review_open with force: false → Handled (unchanged behaviour)", () => {
    const d = interpret(representativeState.review_open, {
      ...sampleEvents.RunArchiveRequested,
      force: false,
    });
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "archived" });
  });

  it("RunArchiveRequested on completed with force: false → Handled (unchanged behaviour)", () => {
    const d = interpret(representativeState.completed, {
      ...sampleEvents.RunArchiveRequested,
      force: false,
    });
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "archived" });
  });
});

describe("interpret — ProviderPriorityRecorded (a resume's --provider-priority)", () => {
  const given = sampleEvents.ProviderPriorityRecorded;
  // The run's status as it stood before the record, and what was recorded at start.
  const before = runStatus({
    namespace: "test-project",
    shortName: "run-1",
    runId: "run-1",
    state: "rate_limited",
    createdAt: "2026-05-20T12:00:00Z",
    updatedAt: "2026-05-20T12:00:00Z",
    phasesCount: 3,
    providerPriority: { providers: ["claude-code", "mistral-vibe"], source: "model-routing" },
  });

  /** The run status the reducer's PersistState commands write over `before`, as the effect runner merges them. */
  function written(effects: ReadonlyArray<PhaxCommand>): RunStatus {
    return effects.reduce<RunStatus>(
      (status, effect) =>
        effect.type === "PersistState" && effect.patch.run !== undefined
          ? { ...status, ...effect.patch.run }
          : status,
      before,
    );
  }

  const states: ReadonlyArray<{
    readonly name: string;
    readonly state: PhaxState;
    readonly kind: DispositionKind;
  }> = [
    { name: "rate_limited", state: representativeState.rate_limited, kind: "Handled" },
    { name: "interrupted", state: representativeState.interrupted, kind: "Handled" },
    {
      name: "interrupted at gates_exhausted",
      state: { run: "interrupted", phase: { state: "gates_exhausted", attempt: 3 } },
      kind: "Handled",
    },
    { name: "awaiting_review", state: representativeState.awaiting_review, kind: "Handled" },
    { name: "running", state: representativeState.running, kind: "Handled" },
    { name: "created", state: representativeState.created, kind: "Rejected" },
    { name: "review_open", state: representativeState.review_open, kind: "Rejected" },
    { name: "failed", state: representativeState.failed, kind: "Rejected" },
    { name: "completed", state: representativeState.completed, kind: "Rejected" },
    { name: "stopped", state: representativeState.stopped, kind: "Rejected" },
    { name: "archived", state: representativeState.archived, kind: "Rejected" },
  ];

  it.each(states)("$name → $kind", ({ state, kind }) => {
    const d = interpret(state, given);
    expect(d.kind).toBe(kind);
    if (d.kind !== "Handled") return;
    // The run and its phase stay as they were: only the recorded priority is written.
    expect(d.nextState).toEqual(state);
    expect(d.effects).toEqual([
      {
        type: "PersistState",
        patch: {
          run: { providerPriority: { providers: ["codex-cli", "claude-code"], source: "flag" } },
        },
      },
    ]);
    expect(written(d.effects)).toEqual({
      ...before,
      providerPriority: { providers: ["codex-cli", "claude-code"], source: "flag" },
    });
  });
});

describe("interpret — a fix run's landing (FixLandingRecorded, FixRunLanded)", () => {
  const fixRunStatus = runStatus({
    namespace: "acme",
    shortName: "fix-gate-retry-f2",
    runId: "fix-gate-retry-f2-1",
    state: "review_open",
    createdAt: "2026-12-30T10:00:00Z",
    updatedAt: "2026-12-30T10:00:00Z",
    phasesCount: 1,
  });

  /** The run status the reducer's PersistState commands write, as the effect runner merges them. */
  function written(effects: ReadonlyArray<PhaxCommand>): RunStatus {
    return effects.reduce<RunStatus>(
      (status, effect) =>
        effect.type === "PersistState" && effect.patch.run !== undefined
          ? { ...status, ...effect.patch.run }
          : status,
      fixRunStatus,
    );
  }

  const others = runStateNames.filter((name) => name !== "review_open" && name !== "completed");

  it.each([
    { name: "review_open", kind: "Handled" },
    { name: "completed", kind: "Rejected" },
    ...others.map((name) => ({ name, kind: "Rejected" as const })),
  ] satisfies ReadonlyArray<{ name: PhaxStateName; kind: DispositionKind }>)(
    "FixLandingRecorded on $name → $kind",
    ({ name, kind }) => {
      const state = representativeState[name];
      const d = interpret(state, sampleEvents.FixLandingRecorded);
      expect(d.kind).toBe(kind);
      if (d.kind !== "Handled") return;
      // The run stays in review: only its `fix` is written.
      expect(d.nextState).toEqual(state);
      expect(d.effects).toEqual([
        { type: "PersistState", patch: { run: { fix: sampleFix("held") } } },
      ]);
      expect(written(d.effects)).toEqual({ ...fixRunStatus, fix: sampleFix("held") });
    },
  );

  it.each([
    { name: "review_open", kind: "Handled" },
    { name: "completed", kind: "Ignored" },
    ...others.map((name) => ({ name, kind: "Rejected" as const })),
  ] satisfies ReadonlyArray<{ name: PhaxStateName; kind: DispositionKind }>)(
    "FixRunLanded on $name → $kind",
    ({ name, kind }) => {
      const d = interpret(representativeState[name], sampleEvents.FixRunLanded);
      expect(d.kind).toBe(kind);
      if (d.kind !== "Handled") return;
      // The fix run completes, its landing written as landed.
      expect(d.nextState).toEqual({ run: "completed" });
      expect(d.effects).toEqual([
        { type: "PersistState", patch: { run: { fix: sampleFix("landed") } } },
      ]);
    },
  );
});

describe("interpret — RunArchiveRequested with force consent", () => {
  const archiveEvent = {
    ...sampleEvents.RunArchiveRequested,
    from: "/tmp/state/runs/run-1",
    to: "/tmp/state/archive/run-1/runs",
    worktreesFrom: "/tmp/state/worktrees/run-1",
    worktreesTo: "/tmp/state/archive/run-1/worktrees",
  };

  const unfinishedStates = ["created", "failed", "interrupted", "rate_limited", "stopped"] as const;

  for (const runState of unfinishedStates) {
    it(`${runState} × force:false → Rejected with state name and --force in reason`, () => {
      const state = representativeState[runState];
      const d = interpret(state, { ...archiveEvent, force: false });
      expect(d.kind).toBe("Rejected");
      if (d.kind !== "Rejected") return;
      expect(d.reason).toContain(runState);
      expect(d.reason).toContain("--force");
    });

    it(`${runState} × force:true → Handled with run:archived (no worktrees)`, () => {
      const state = representativeState[runState];
      const d = interpret(state, {
        ...archiveEvent,
        force: true,
        worktreesFrom: undefined,
        worktreesTo: undefined,
      });
      expect(d.kind).toBe("Handled");
      if (d.kind !== "Handled") return;
      expect(d.nextState).toEqual({ run: "archived" });
      const moveEffects = d.effects.filter((e) => e.type === "MoveRunToArchive");
      expect(moveEffects).toHaveLength(1);
    });

    it(`${runState} × force:true → Handled with two MoveRunToArchive effects (with worktrees)`, () => {
      const state = representativeState[runState];
      const d = interpret(state, { ...archiveEvent, force: true });
      expect(d.kind).toBe("Handled");
      if (d.kind !== "Handled") return;
      expect(d.nextState).toEqual({ run: "archived" });
      const moveEffects = d.effects.filter((e) => e.type === "MoveRunToArchive");
      expect(moveEffects).toHaveLength(2);
    });
  }

  it("running × force:true → Rejected (running cannot be archived regardless of force)", () => {
    const d = interpret(representativeState.running, { ...archiveEvent, force: true });
    expect(d.kind).toBe("Rejected");
    if (d.kind !== "Rejected") return;
    expect(d.reason).toContain("running");
  });

  it("archived × force:true → Rejected (already archived)", () => {
    const d = interpret(representativeState.archived, { ...archiveEvent, force: true });
    expect(d.kind).toBe("Rejected");
    if (d.kind !== "Rejected") return;
    expect(d.reason).toContain("already archived");
  });
});

describe("interpret — phase lifecycle within running", () => {
  it("PhaseStartRequested when current phase is cleaned_up → setting_up_worktree", () => {
    const state: PhaxState = { run: "running", phase: { state: "cleaned_up" } };
    const d = interpret(state, sampleEvents.PhaseStartRequested);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({
      run: "running",
      phase: { state: "setting_up_worktree" },
    });
  });

  it("WorktreeCreated transitions setting_up_worktree → running", () => {
    const state: PhaxState = { run: "running", phase: { state: "setting_up_worktree" } };
    const d = interpret(state, sampleEvents.WorktreeCreated);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "running", phase: { state: "running" } });
  });

  it("GatePassed transitions running → passed", () => {
    const state: PhaxState = { run: "running", phase: { state: "running" } };
    const d = interpret(state, sampleEvents.GatePassed);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "running", phase: { state: "passed" } });
  });

  it("GateFailed transitions running → gates_failed and records attempt", () => {
    const state: PhaxState = { run: "running", phase: { state: "running" } };
    const event: PhaxEvent = { ...sampleEvents.GateFailed, attempt: 2 };
    const d = interpret(state, event);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({
      run: "running",
      phase: { state: "gates_failed", attempt: 2 },
    });
  });

  it("FixStarted only from gates_failed; from running it is Unexpected", () => {
    const handledState: PhaxState = {
      run: "running",
      phase: { state: "gates_failed", attempt: 0 },
    };
    const d1 = interpret(handledState, { ...sampleEvents.FixStarted, attempt: 1 });
    expect(d1.kind).toBe("Handled");
    if (d1.kind === "Handled") {
      expect(d1.nextState).toEqual({
        run: "running",
        phase: { state: "fixing", attempt: 1 },
      });
    }
    const d2 = interpret(representativeState.running, sampleEvents.FixStarted);
    expect(d2.kind).toBe("Unexpected");
  });

  it("FixCompleted from fixing → running; from running it is Unexpected", () => {
    const fixingState: PhaxState = {
      run: "running",
      phase: { state: "fixing", attempt: 1 },
    };
    const d = interpret(fixingState, sampleEvents.FixCompleted);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "running", phase: { state: "running" } });
  });

  it("FixAttemptsExhausted from gates_failed pauses the run as interrupted/gates_exhausted", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "gates_failed", attempt: 3 },
    };
    const d = interpret(state, sampleEvents.FixAttemptsExhausted);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({
      run: "interrupted",
      phase: { state: "gates_exhausted", attempt: 3 },
    });
  });

  it("FixAttemptsExhausted from fixing pauses the run as interrupted/gates_exhausted", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "fixing", attempt: 3 },
    };
    const d = interpret(state, sampleEvents.FixAttemptsExhausted);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({
      run: "interrupted",
      phase: { state: "gates_exhausted", attempt: 3 },
    });
  });

  it("FixAttemptsExhausted emits PersistState with stoppedReason=gates_exhausted", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "gates_failed", attempt: 3 },
    };
    const d = interpret(state, sampleEvents.FixAttemptsExhausted);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    const persistEffect = d.effects.find((e) => e.type === "PersistState");
    expect(persistEffect).toBeDefined();
    if (persistEffect?.type === "PersistState") {
      expect(persistEffect.patch.run?.stoppedReason).toBe("gates_exhausted");
      expect(persistEffect.patch.run?.lastError).toBe("Gate failed: pnpm test");
    }
  });

  it("a protected-paths FixAttemptsExhausted names the paths in lastError and carries them to the resume instructions", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "gates_failed", attempt: 3 },
    };
    const changes = [
      { path: "a/steme.baseline.json", kind: "edited", entry: "protectedPaths[0]", glob: "**/x" },
      { path: "phax.json", kind: "deleted", entry: "phax.json", glob: "phax.json" },
    ] as const;
    const exhausted = {
      ...sampleEvents.FixAttemptsExhausted,
      failedStep: "protected-paths" as const,
      protectedChanges: changes,
      lastFixTranscript: "/runs/x/phase-01/fix-attempt-02.jsonl",
    };
    const { command: _command, ...withoutCommand } = exhausted as typeof exhausted & {
      command?: string;
    };
    const d = interpret(state, withoutCommand);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    const persist = d.effects.find((e) => e.type === "PersistState");
    if (persist?.type !== "PersistState") throw new Error("no PersistState");
    expect(persist.patch.run?.lastError).toBe(
      "Gate failed: protected paths changed (a/steme.baseline.json, phax.json)",
    );
    const resume = d.effects.find((e) => e.type === "WriteResumeInstructions");
    if (resume?.type !== "WriteResumeInstructions") throw new Error("no WriteResumeInstructions");
    expect(resume.ctx).toMatchObject({
      failedStep: "protected-paths",
      protectedChanges: changes,
      lastFixTranscript: "/runs/x/phase-01/fix-attempt-02.jsonl",
    });
  });

  it("FixAttemptsExhausted emits WriteResumeInstructions with kind=gates_exhausted", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "gates_failed", attempt: 3 },
    };
    const d = interpret(state, sampleEvents.FixAttemptsExhausted);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    const resumeEffect = d.effects.find((e) => e.type === "WriteResumeInstructions");
    expect(resumeEffect).toBeDefined();
    if (resumeEffect?.type === "WriteResumeInstructions") {
      expect(resumeEffect.ctx.kind).toBe("gates_exhausted");
      expect(resumeEffect.ctx.reason).toBe("Gate checks failed");
      expect(resumeEffect.ctx.phaseId).toBe(phaseId);
      expect(resumeEffect.ctx.worktreePath).toBe(worktreePath);
      expect(resumeEffect.ctx.sessionId).toBe(sessionId);
    }
  });

  it("FixAttemptsExhausted emits gate.attempts_exhausted and resume.available traces", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "gates_failed", attempt: 3 },
    };
    const d = interpret(state, sampleEvents.FixAttemptsExhausted);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    const traceNames = d.effects
      .filter((e) => e.type === "EmitTrace")
      .map((e) => (e.type === "EmitTrace" ? e.name : ""));
    expect(traceNames).toContain("gate.attempts_exhausted");
    expect(traceNames).toContain("resume.available");
  });

  it("RunResumeRequested on interrupted/gates_exhausted lifts to running/running", () => {
    const state: PhaxState = {
      run: "interrupted",
      phase: { state: "gates_exhausted", attempt: 3 },
    };
    const d = interpret(state, sampleEvents.RunResumeRequested);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "running", phase: { state: "running" } });
  });

  it("CommitCreated transitions passed → committed and records hash", () => {
    const state: PhaxState = { run: "running", phase: { state: "passed" } };
    const event: PhaxEvent = { ...sampleEvents.CommitCreated, hash: "deadbeef" };
    const d = interpret(state, event);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({
      run: "running",
      phase: { state: "committed", hash: "deadbeef" },
    });
  });

  it("CleanupStarted transitions committed → cleaning_up", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "committed", hash: "abc123" },
    };
    const d = interpret(state, sampleEvents.CleanupStarted);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "running", phase: { state: "cleaning_up" } });
  });

  it("CleanupCompleted transitions cleaning_up → cleaned_up", () => {
    const state: PhaxState = { run: "running", phase: { state: "cleaning_up" } };
    const d = interpret(state, sampleEvents.CleanupCompleted);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "running", phase: { state: "cleaned_up" } });
  });

  it("HandoffMissing from passed → handoff_failed with its findings", () => {
    const state: PhaxState = { run: "running", phase: { state: "passed" } };
    const event: PhaxEvent = {
      ...sampleEvents.HandoffMissing,
      findings: ["delivered: expected at least 1 entry", "decisions[0].why: empty"],
    };
    const d = interpret(state, event);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({
      run: "running",
      phase: {
        state: "handoff_failed",
        missing: ["delivered: expected at least 1 entry", "decisions[0].why: empty"],
      },
    });
  });

  it("HandoffValidated from passed is Handled with no state change", () => {
    const state: PhaxState = { run: "running", phase: { state: "passed" } };
    const d = interpret(state, sampleEvents.HandoffValidated);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual(state);
  });
});

describe("interpret — handoff events over (phase state, event)", () => {
  const findings = ["delivered: expected at least 1 entry"];
  const handoffPhases: readonly PhaxState[] = [
    { run: "running", phase: { state: "passed" } },
    { run: "running", phase: { state: "committed", hash: "abc123" } },
    { run: "running", phase: { state: "handoff_failed", missing: ["earlier"] } },
  ];
  const missingRun = (state: PhaxState): PhaxStateName =>
    state.run === "running" && state.phase.state === "passed" ? "running" : "interrupted";

  it.each(handoffPhases.flatMap((state) => [0, 3].map((gaps) => [state, gaps] as const)))(
    "HandoffValidated on %o with %i gaps is Handled without a state change",
    (state, gaps) => {
      const d = interpret(state, { ...sampleEvents.HandoffValidated, gaps });
      expect(d).toEqual({ kind: "Handled", nextState: state, effects: [] });
    },
  );

  it.each(handoffPhases)(
    "HandoffMissing on %o lands in handoff_failed with its findings",
    (state) => {
      const d = interpret(state, { ...sampleEvents.HandoffMissing, findings });
      expect(d.kind).toBe("Handled");
      if (d.kind !== "Handled") return;
      expect(d.nextState).toEqual({
        run: missingRun(state),
        phase: { state: "handoff_failed", missing: findings },
      });
      expect(d.effects).toEqual([
        {
          type: "PersistState",
          patch: {
            run: {
              stoppedReason: "handoff_refused",
              lastError: "The handoff draft was refused: delivered: expected at least 1 entry",
            },
          },
        },
      ]);
    },
  );

  it.each<PhaxState>([
    { run: "running", phase: { state: "running" } },
    { run: "running", phase: { state: "gates_failed", attempt: 1 } },
    { run: "running", phase: { state: "cleaning_up" } },
  ])("both events are Unexpected on %o", (state) => {
    expect(interpret(state, sampleEvents.HandoffValidated).kind).toBe("Unexpected");
    expect(interpret(state, sampleEvents.HandoffMissing).kind).toBe("Unexpected");
  });

  // A model of the handoff events on a fixed seed: the phase sits in handoff_failed only when
  // the last handled handoff event that moved it was a HandoffMissing.
  it("only HandoffMissing ever puts a phase in handoff_failed among handoff events", () => {
    const handoffEvent = fc.oneof(
      fc.nat({ max: 5 }).map((gaps): PhaxEvent => ({ ...sampleEvents.HandoffValidated, gaps })),
      fc
        .array(fc.string({ minLength: 1, maxLength: 12 }), { maxLength: 3 })
        .map((f): PhaxEvent => ({ ...sampleEvents.HandoffMissing, findings: f })),
      fc.constant<PhaxEvent>(sampleEvents.HandoffRequested),
    );
    fc.assert(
      fc.property(
        fc.constantFrom(...handoffPhases.slice(0, 2)),
        fc.array(handoffEvent, { maxLength: 12 }),
        (start, events) => {
          let state = start;
          let failedByMissing = false;
          for (const event of events) {
            const d = interpret(state, event);
            if (d.kind !== "Handled") continue;
            state = d.nextState;
            if (event.type === "HandoffMissing") failedByMissing = true;
            const inFailed = "phase" in state && state.phase.state === "handoff_failed";
            expect(inFailed).toBe(failedByMissing);
            if (inFailed && event.type === "HandoffMissing") {
              expect(state).toMatchObject({ phase: { missing: event.findings } });
            }
          }
        },
      ),
      { seed: 20_261_209, numRuns: 300 },
    );
  });

  it("FinalReviewOpened when last phase is cleaned_up → review_open", () => {
    const state: PhaxState = { run: "running", phase: { state: "cleaned_up" } };
    const d = interpret(state, sampleEvents.FinalReviewOpened);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({
      run: "review_open",
      phase: { state: "review_open" },
    });
  });
});

describe("interpret — resume.available", () => {
  it("every pausing transition names a command that resumes the run, not a preview", () => {
    const states: readonly PhaxState[] = [
      ...runStateNames.map((r) => representativeState[r]),
      ...Object.values(runningStateFor),
      { run: "running", phase: { state: "gates_failed", attempt: 3 } },
    ];
    const emitting = new Set<PhaxEventType>();
    for (const type of eventTypeNames) {
      const event = sampleEvents[type];
      for (const state of states) {
        const d = interpret(state, event);
        if (d.kind !== "Handled") continue;
        for (const effect of d.effects) {
          if (effect.type !== "EmitTrace" || effect.name !== "resume.available") continue;
          emitting.add(type);
          expect(effect.details, type).toEqual({
            resumeCommand: `phax resume ${"run" in event ? String(event.run) : ""} --yes`,
          });
        }
      }
    }
    expect([...emitting].toSorted()).toMatchInlineSnapshot(`
      [
        "ArtifactCompletionFailed",
        "CleanupFailed",
        "CommitFailed",
        "FixAttemptsExhausted",
        "GateStepRefused",
        "HoldPointFailed",
        "NetworkFailureDetected",
        "PhaseHadNoChanges",
        "RateLimitDetected",
        "StopRecordRefused",
      ]
    `);
  });
});

describe("interpret — rate limit handling", () => {
  it("running + phase=running × RateLimitDetected → rate_limited / rate_limited", () => {
    const d = interpret(representativeState.running, sampleEvents.RateLimitDetected);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({
      run: "rate_limited",
      phase: { state: "rate_limited" },
    });
  });

  it("running + phase=fixing × RateLimitDetected → rate_limited / rate_limited", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "fixing", attempt: 1 },
    };
    const d = interpret(state, sampleEvents.RateLimitDetected);
    expect(d.kind).toBe("Handled");
  });

  it("running + phase=committed × RateLimitDetected is Ignored (post-agent limit)", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "committed", hash: "abc" },
    };
    const d = interpret(state, sampleEvents.RateLimitDetected);
    expect(d.kind).toBe("Ignored");
  });

  it("rate_limited × RateLimitDetected is Ignored (already paused)", () => {
    const d = interpret(representativeState.rate_limited, sampleEvents.RateLimitDetected);
    expect(d.kind).toBe("Ignored");
  });
});

describe("interpret — network failure handling", () => {
  it.each([
    ["running", { run: "running", phase: { state: "running" } }],
    ["fixing", { run: "running", phase: { state: "fixing", attempt: 1 } }],
  ] satisfies ReadonlyArray<readonly [string, PhaxState]>)(
    "running + phase=%s × NetworkFailureDetected → rate_limited with the network pause effects",
    (_name, state) => {
      const d = interpret(state, sampleEvents.NetworkFailureDetected);
      expect(d.kind).toBe("Handled");
      if (d.kind !== "Handled") return;
      expect(d.nextState).toEqual({ run: "rate_limited", phase: { state: "rate_limited" } });
      expect(d.effects).toContainEqual({
        type: "PersistState",
        patch: {
          run: {
            stoppedReason: "network_failure",
            lastError: "claude-code session failed (network): API Error: getaddrinfo ENOTFOUND",
          },
        },
      });
      expect(d.effects).toContainEqual({
        type: "WriteResumeInstructions",
        ctx: {
          reason: "Network failure",
          kind: "network_failure",
          resetAt: undefined,
          phaseId,
          worktreePath,
          sessionId,
          rawMessage: "API Error: getaddrinfo ENOTFOUND",
        },
      });
      const traces = d.effects.flatMap((e) => (e.type === "EmitTrace" ? [e.name] : []));
      expect(traces).toEqual(["network_failure.detected", "resume.available"]);
    },
  );

  it("takes RateLimitDetected's disposition in every run state and phase state", () => {
    const phaseStates: readonly PhaxState[] = [
      ...runStateNames.map((r) => representativeState[r]),
      { run: "running", phase: { state: "fixing", attempt: 1 } },
      { run: "running", phase: { state: "committed", hash: "abc" } },
      { run: "running", phase: { state: "awaiting_review", cause: "held" } },
      { run: "interrupted", phase: { state: "gates_exhausted", attempt: 3 } },
    ];
    for (const state of phaseStates) {
      expect(interpret(state, sampleEvents.NetworkFailureDetected).kind).toBe(
        interpret(state, sampleEvents.RateLimitDetected).kind,
      );
    }
  });
});

describe("interpret — handoff turn failure", () => {
  const persistFailure = {
    type: "PersistState",
    patch: {
      run: {
        stoppedReason: "handoff_turn_failed",
        lastError: "claude-code session failed (network): API Error: getaddrinfo ENOTFOUND",
      },
    },
  };

  it.each([
    ["passed", { run: "running", phase: { state: "passed" } }, "running"],
    ["committed", { run: "running", phase: { state: "committed", hash: "abc" } }, "interrupted"],
    [
      "handoff_failed",
      { run: "running", phase: { state: "handoff_failed", missing: ["## Summary"] } },
      "interrupted",
    ],
  ] satisfies ReadonlyArray<readonly [string, PhaxState, "running" | "interrupted"]>)(
    "running + phase=%s × HandoffTurnFailed lands where HandoffMissing does, with no missing section",
    (_name, state, run) => {
      const d = interpret(state, sampleEvents.HandoffTurnFailed);
      expect(d.kind).toBe("Handled");
      if (d.kind !== "Handled") return;
      expect(d.nextState).toEqual({ run, phase: { state: "handoff_failed", missing: [] } });
      expect(d.effects).toEqual([persistFailure]);
      const missing = interpret(state, sampleEvents.HandoffMissing);
      expect(missing.kind === "Handled" ? missing.nextState.run : null).toBe(run);
    },
  );

  it("takes HandoffMissing's disposition in every run state and phase state", () => {
    const states: readonly PhaxState[] = [
      ...runStateNames.map((r) => representativeState[r]),
      { run: "running", phase: { state: "passed" } },
      { run: "running", phase: { state: "committed", hash: "abc" } },
      { run: "running", phase: { state: "handoff_failed", missing: [] } },
      { run: "running", phase: { state: "awaiting_review", cause: "held" } },
    ];
    for (const state of states) {
      expect(interpret(state, sampleEvents.HandoffTurnFailed).kind).toBe(
        interpret(state, sampleEvents.HandoffMissing).kind,
      );
    }
  });
});

describe("interpret — protected paths changed after the commit", () => {
  const persistAndExplain = [
    {
      type: "PersistState",
      patch: {
        run: {
          stoppedReason: "protected_paths_changed",
          lastError: "Protected paths changed after the commit: a/steme.baseline.json",
        },
      },
    },
    {
      type: "WriteResumeInstructions",
      ctx: {
        reason: "Protected paths changed after the commit",
        kind: "protected_paths_changed",
        phaseId,
        worktreePath: "/tmp/wt",
        protectedChanges: sampleEvents.HandoffProtectedPathsChanged.changes,
      },
    },
  ];

  it.each([
    ["passed", { run: "running", phase: { state: "passed" } }, "running"],
    ["committed", { run: "running", phase: { state: "committed", hash: "abc" } }, "interrupted"],
    [
      "handoff_failed",
      { run: "running", phase: { state: "handoff_failed", missing: ["## Summary"] } },
      "interrupted",
    ],
  ] satisfies ReadonlyArray<readonly [string, PhaxState, "running" | "interrupted"]>)(
    "running + phase=%s × HandoffProtectedPathsChanged lands where HandoffMissing does, with no missing section",
    (_name, state, run) => {
      const d = interpret(state, sampleEvents.HandoffProtectedPathsChanged);
      expect(d.kind).toBe("Handled");
      if (d.kind !== "Handled") return;
      expect(d.nextState).toEqual({ run, phase: { state: "handoff_failed", missing: [] } });
      expect(d.effects).toEqual(persistAndExplain);
      const missing = interpret(state, sampleEvents.HandoffMissing);
      expect(missing.kind === "Handled" ? missing.nextState.run : null).toBe(run);
    },
  );

  it("takes HandoffMissing's disposition in every run state and phase state", () => {
    const states: readonly PhaxState[] = [
      ...runStateNames.map((r) => representativeState[r]),
      { run: "running", phase: { state: "passed" } },
      { run: "running", phase: { state: "committed", hash: "abc" } },
      { run: "running", phase: { state: "handoff_failed", missing: [] } },
      { run: "running", phase: { state: "awaiting_review", cause: "held" } },
    ];
    for (const state of states) {
      expect(interpret(state, sampleEvents.HandoffProtectedPathsChanged).kind).toBe(
        interpret(state, sampleEvents.HandoffMissing).kind,
      );
    }
  });
});

describe("interpret — no-changes handling", () => {
  it("running + phase=passed × PhaseHadNoChanges → interrupted / skipped", () => {
    const state: PhaxState = { run: "running", phase: { state: "passed" } };
    const d = interpret(state, sampleEvents.PhaseHadNoChanges);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "interrupted", phase: { state: "skipped" } });
  });

  it("running + phase=passed × PhaseHadNoChanges → emits WriteResumeInstructions effect", () => {
    const state: PhaxState = { run: "running", phase: { state: "passed" } };
    const d = interpret(state, sampleEvents.PhaseHadNoChanges);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    const resumeEffect = d.effects.find((e) => e.type === "WriteResumeInstructions");
    expect(resumeEffect).toBeDefined();
    if (resumeEffect?.type === "WriteResumeInstructions") {
      expect(resumeEffect.ctx.reason).toBe("No changes");
    }
  });

  it("running + phase=passed × PhaseHadNoChanges → emits PersistState with stoppedReason=no_changes", () => {
    const state: PhaxState = { run: "running", phase: { state: "passed" } };
    const d = interpret(state, sampleEvents.PhaseHadNoChanges);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    const persistEffect = d.effects.find((e) => e.type === "PersistState");
    expect(persistEffect).toBeDefined();
    if (persistEffect?.type === "PersistState") {
      expect(persistEffect.patch.run?.stoppedReason).toBe("no_changes");
    }
  });

  it("running + phase=running × PhaseHadNoChanges is Unexpected (wrong phase state)", () => {
    const d = interpret(representativeState.running, sampleEvents.PhaseHadNoChanges);
    expect(d.kind).toBe("Unexpected");
  });

  it("interrupted × PhaseHadNoChanges is Stale", () => {
    const d = interpret(representativeState.interrupted, sampleEvents.PhaseHadNoChanges);
    expect(d.kind).toBe("Stale");
  });
});

describe("interpret — planned no-changes handling", () => {
  const passed: PhaxState = { run: "running", phase: { state: "passed" } };

  it("running + phase=passed × PhaseMadeNoPlannedChanges → failed run, failed phase, planned_no_changes instructions", () => {
    const d = interpret(passed, sampleEvents.PhaseMadeNoPlannedChanges);

    expect(d).toEqual({
      kind: "Handled",
      nextState: {
        run: "failed",
        cause: "phase `phase-01` planned file changes and made none",
      },
      effects: [
        {
          type: "PersistState",
          patch: {
            run: {
              stoppedReason: "planned_no_changes",
              lastError: "phase `phase-01` planned file changes and made none",
            },
            phase: { state: "failed" },
          },
        },
        {
          type: "WriteResumeInstructions",
          ctx: {
            reason: "Planned changes not made",
            kind: "planned_no_changes",
            phaseId: "phase-01",
            worktreePath: "/tmp/wt",
            sessionId: "session-1",
            plannedFiles: ["src/b.ts", "src/a.ts"],
          },
        },
        {
          type: "EmitTrace",
          name: "phase.planned_no_changes.detected",
          status: "failed",
          boundary: "commit",
          details: { phaseId: "phase-01", plannedFiles: ["src/b.ts", "src/a.ts"] },
        },
      ],
    });
  });

  it("never marks the phase skipped and offers no resume", () => {
    const d = interpret(passed, sampleEvents.PhaseMadeNoPlannedChanges);
    if (d.kind !== "Handled") throw new Error("expected Handled");
    expect(JSON.stringify(d)).not.toContain("skipped");
    expect(d.effects.some((e) => e.type === "EmitTrace" && e.name === "resume.available")).toBe(
      false,
    );
  });

  it("takes PhaseHadNoChanges's disposition kind in every other run state and phase state", () => {
    const states: readonly PhaxState[] = [
      ...runStateNames.map((r) => representativeState[r]),
      { run: "running", phase: { state: "committed", hash: "abc" } },
      { run: "running", phase: { state: "gates_failed", attempt: 1 } },
      { run: "interrupted", phase: { state: "passed" } },
      { run: "rate_limited", phase: { state: "passed" } },
    ];
    for (const state of states) {
      expect(
        interpret(state, sampleEvents.PhaseMadeNoPlannedChanges).kind,
        JSON.stringify(state),
      ).toBe(interpret(state, sampleEvents.PhaseHadNoChanges).kind);
    }
  });

  it("mirrors PhaseHadNoChanges in every row of the disposition matrix", () => {
    for (const r of runStateNames) {
      expect(phaxDispositionMatrix[r].PhaseMadeNoPlannedChanges, r).toBe(
        phaxDispositionMatrix[r].PhaseHadNoChanges,
      );
    }
  });
});

describe("interpret — stale signals on terminal runs", () => {
  it("cleaned_up × GateFailed is Stale (doctrine example)", () => {
    const state: PhaxState = { run: "running", phase: { state: "cleaned_up" } };
    const d = interpret(state, sampleEvents.GateFailed);
    expect(d.kind).toBe("Stale");
  });

  it("archived × RunResumeRequested is Rejected (doctrine example)", () => {
    const d = interpret(representativeState.archived, sampleEvents.RunResumeRequested);
    expect(d.kind).toBe("Rejected");
  });

  it("late-delivered phase events on a failed run are Stale, not Unexpected", () => {
    const d = interpret(representativeState.failed, sampleEvents.GatePassed);
    expect(d.kind).toBe("Stale");
  });
});

describe("interpret — PhaseResetRequested", () => {
  it("failed run × PhaseResetRequested → interrupted / pending", () => {
    const d = interpret(representativeState.failed, sampleEvents.PhaseResetRequested);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "interrupted", phase: { state: "pending" } });
  });

  it("failed run × PhaseResetRequested emits PersistState with stoppedReason=phase_reset", () => {
    const d = interpret(representativeState.failed, sampleEvents.PhaseResetRequested);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    const persistEffect = d.effects.find((e) => e.type === "PersistState");
    expect(persistEffect).toBeDefined();
    if (persistEffect?.type === "PersistState") {
      expect(persistEffect.patch.run?.stoppedReason).toBe("phase_reset");
    }
  });

  it("running + phase=gates_failed × PhaseResetRequested → interrupted / pending", () => {
    const state: PhaxState = { run: "running", phase: { state: "gates_failed", attempt: 2 } };
    const d = interpret(state, sampleEvents.PhaseResetRequested);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "interrupted", phase: { state: "pending" } });
  });

  it("running + phase=handoff_failed × PhaseResetRequested → interrupted / pending", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "handoff_failed", missing: ["## Summary"] },
    };
    const d = interpret(state, sampleEvents.PhaseResetRequested);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "interrupted", phase: { state: "pending" } });
  });

  it("interrupted + phase=gates_exhausted × PhaseResetRequested → interrupted / pending", () => {
    const state: PhaxState = {
      run: "interrupted",
      phase: { state: "gates_exhausted", attempt: 3 },
    };
    const d = interpret(state, sampleEvents.PhaseResetRequested);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "interrupted", phase: { state: "pending" } });
  });

  it("interrupted + phase=skipped × PhaseResetRequested → interrupted / pending, and persists pending", () => {
    const state: PhaxState = { run: "interrupted", phase: { state: "skipped" } };
    const d = interpret(state, sampleEvents.PhaseResetRequested);
    expect(d.kind).toBe("Handled");
    if (d.kind !== "Handled") return;
    expect(d.nextState).toEqual({ run: "interrupted", phase: { state: "pending" } });
    expect(d.effects).toContainEqual({
      type: "PersistState",
      patch: { run: { stoppedReason: "phase_reset" }, phase: { state: "pending" } },
    });
  });

  it.each<PhaxState>([
    { run: "interrupted", phase: { state: "pending" } },
    { run: "interrupted", phase: { state: "running" } },
    { run: "interrupted", phase: { state: "passed" } },
    { run: "interrupted", phase: { state: "committed", hash: "abc" } },
    { run: "interrupted", phase: { state: "handoff_failed", missing: ["## Summary"] } },
  ])("interrupted phase %o × PhaseResetRequested is Rejected", (state) => {
    expect(interpret(state, sampleEvents.PhaseResetRequested).kind).toBe("Rejected");
  });

  it("running + phase=committed × PhaseResetRequested is Rejected", () => {
    const state: PhaxState = { run: "running", phase: { state: "committed", hash: "abc" } };
    const d = interpret(state, sampleEvents.PhaseResetRequested);
    expect(d.kind).toBe("Rejected");
  });

  it("running + phase=passed × PhaseResetRequested is Rejected", () => {
    const state: PhaxState = { run: "running", phase: { state: "passed" } };
    const d = interpret(state, sampleEvents.PhaseResetRequested);
    expect(d.kind).toBe("Rejected");
  });

  it("running + phase=running × PhaseResetRequested is Rejected (in-flight)", () => {
    const d = interpret(representativeState.running, sampleEvents.PhaseResetRequested);
    expect(d.kind).toBe("Rejected");
  });

  it("completed × PhaseResetRequested is Rejected", () => {
    const d = interpret(representativeState.completed, sampleEvents.PhaseResetRequested);
    expect(d.kind).toBe("Rejected");
  });

  it("archived × PhaseResetRequested is Rejected", () => {
    const d = interpret(representativeState.archived, sampleEvents.PhaseResetRequested);
    expect(d.kind).toBe("Rejected");
  });

  it("interrupted + phase=running × PhaseResetRequested is Rejected", () => {
    const d = interpret(representativeState.interrupted, sampleEvents.PhaseResetRequested);
    expect(d.kind).toBe("Rejected");
  });
});
