import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { decodePhaseId, decodeRunId, decodeWorktreePath } from "../../src/domain/branded.js";
import { interpret } from "../../src/domain/reducer.js";
import type { HandoffMissing, PhaxEvent } from "../../src/domain/events.js";
import type { PhaxState } from "../../src/domain/state.js";
import { recordedStatesOf } from "../../src/domain/whatsNext.js";
import { AgentSessionFailedError } from "../../src/domain/errors.js";

function unwrap<T>(e: Result.Result<T, unknown>): T {
  if (Result.isFailure(e)) throw new Error("decode failed");
  return e.success;
}

const runId = unwrap(decodeRunId("run-1"));
const phaseId = unwrap(decodePhaseId("phase-01"));

const base = {
  eventId: "evt-1",
  occurredAt: "2026-05-20T12:00:00Z",
  run: runId,
  phase: phaseId,
} as const;

const handoffMissingEmpty: HandoffMissing = {
  ...base,
  type: "HandoffMissing",
  findings: [],
};

const handoffMissingWithFindings: HandoffMissing = {
  ...base,
  type: "HandoffMissing",
  findings: ["delivered: expected at least 1 entry", "mustKnow: expected an array"],
};

describe("HandoffMissing reducer — post-commit handoff pause", () => {
  it("running + committed → interrupted + handoff_failed (transient failure, no findings)", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "committed", hash: "abc123def456" },
    };
    const result = interpret(state, handoffMissingEmpty);
    expect(result.kind).toBe("Handled");
    if (result.kind !== "Handled") return;
    expect(result.nextState).toEqual({
      run: "interrupted",
      phase: { state: "handoff_failed", missing: [] },
    });
  });

  it("running + committed → interrupted + handoff_failed (undecodable draft, findings captured)", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "committed", hash: "deadbeef" },
    };
    const result = interpret(state, handoffMissingWithFindings);
    expect(result.kind).toBe("Handled");
    if (result.kind !== "Handled") return;
    expect(result.nextState).toEqual({
      run: "interrupted",
      phase: {
        state: "handoff_failed",
        missing: ["delivered: expected at least 1 entry", "mustKnow: expected an array"],
      },
    });
  });

  it("running + handoff_failed × HandoffValidated → unchanged (a resume's accepted handoff)", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "handoff_failed", missing: ["delivered: expected at least 1 entry"] },
    };
    const result = interpret(state, { ...base, type: "HandoffValidated", gaps: 1 });
    expect(result).toEqual({ kind: "Handled", nextState: state, effects: [] });
  });

  it("running + passed → running + handoff_failed (existing pre-commit path is unchanged)", () => {
    const state: PhaxState = { run: "running", phase: { state: "passed" } };
    const result = interpret(state, handoffMissingEmpty);
    expect(result.kind).toBe("Handled");
    if (result.kind !== "Handled") return;
    expect(result.nextState).toEqual({
      run: "running",
      phase: { state: "handoff_failed", missing: [] },
    });
  });

  it("running + running → Unexpected (handoff while phase not in handoff-eligible state)", () => {
    const state: PhaxState = { run: "running", phase: { state: "running" } };
    const result = interpret(state, handoffMissingEmpty);
    expect(result.kind).toBe("Unexpected");
  });

  it("running + gates_failed → Unexpected", () => {
    const state: PhaxState = {
      run: "running",
      phase: { state: "gates_failed", attempt: 1 },
    };
    const result = interpret(state, handoffMissingEmpty);
    expect(result.kind).toBe("Unexpected");
  });

  it("interrupted + handoff_failed → Stale (event arrives on already-paused run)", () => {
    const state: PhaxState = {
      run: "interrupted",
      phase: { state: "handoff_failed", missing: [] },
    };
    const result = interpret(state, handoffMissingEmpty);
    expect(result.kind).toBe("Stale");
  });
});

describe("the reason of a handoff pause that follows a failed handoff turn", () => {
  const turnFailed: PhaxEvent = {
    ...base,
    type: "HandoffTurnFailed",
    cause: new AgentSessionFailedError({
      message: "claude-code session failed (network): API Error",
      failure: {
        provider: "claude-code",
        kind: "network",
        message: "API Error",
        sessionId: null,
        resetAt: null,
      },
      agentErrorLog: null,
      transcript: null,
      phaseId,
    }),
  };
  const protectedPathsChanged: PhaxEvent = {
    ...base,
    type: "HandoffProtectedPathsChanged",
    changes: [
      { path: "a/steme.baseline.json", kind: "edited", entry: "protectedPaths[0]", glob: "**/x" },
    ],
    worktreePath: unwrap(decodeWorktreePath("/tmp/wt")),
  };

  /** What a run's files say after the events, each reaching the phase again as a resume does. */
  function recordedAfter(...events: readonly PhaxEvent[]) {
    let stoppedReason: string | undefined;
    let state: PhaxState = { run: "running", phase: { state: "committed", hash: "abc123" } };
    for (const event of events) {
      const from: PhaxState = "phase" in state ? { run: "running", phase: state.phase } : state;
      const result = interpret(from, event);
      if (result.kind !== "Handled") throw new Error(`${event.type} was not handled`);
      state = result.nextState;
      for (const effect of result.effects) {
        if (effect.type === "PersistState") {
          stoppedReason = effect.patch.run?.stoppedReason ?? stoppedReason;
        }
      }
    }
    return recordedStatesOf({
      runRef: "gate-retry",
      state: state.run,
      stoppedReason,
      lastPhase: { id: phaseId, state: "phase" in state ? state.phase.state : "" },
      gate: undefined,
      stop: null,
      review: null,
    });
  }

  it.each<readonly [string, PhaxEvent, string]>([
    ["a refused draft", handoffMissingWithFindings, "paused:handoff-refused"],
    ["an agent that could not start", handoffMissingEmpty, "interrupted"],
    ["protected paths changed after the commit", protectedPathsChanged, "interrupted"],
    ["a turn that fails again", turnFailed, "paused:handoff-turn"],
  ])("is its own: %s", (_name, event, state) => {
    expect(Object.keys(recordedAfter(turnFailed, event))).toEqual([state]);
  });
});
