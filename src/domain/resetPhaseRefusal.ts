/**
 * The refusals of `phax reset-phase`, shared by the reset and its preview.
 * Pure: the caller passes the run's statuses, the plan's phases, the composed
 * state of the target and the `PhaseResetRequested` event to interpret.
 */
import type { NextStep } from "../schemas/nextStep.js";
import type { PhaxPlanPhase } from "../schemas/phaxPlan.js";
import type { PhaseStatus } from "../schemas/status.js";
import { helpWith, type Remedy } from "./errors.js";
import type { PhaseResetRequested } from "./events.js";
import { commandLine } from "./nextSteps/render.js";
import { phaxStep } from "./nextSteps/step.js";
import { acceptanceRoleOf, stopAcceptancePairs } from "./plan/acceptancePairs.js";
import { interpret } from "./reducer.js";
import type { PhaxState } from "./state.js";

export type ResetRefusalReason =
  | "phase_not_at_stop"
  | "phase_blocked_by_passing"
  | "phase_blocked_by_later_committed"
  | "phase_blocked_by_later_started"
  | "not_resettable";

export interface ResetRefusal extends Remedy {
  readonly reason: ResetRefusalReason;
  readonly message: string;
}

export const TERMINAL_COMMITTED_STATES = new Set<PhaseStatus["state"]>(["committed", "cleaned_up"]);

// A passing phase the next resume restarts at, so `--skip-acceptance` reaches its acceptance step.
const STOPPED_AT_GATE_STATES = new Set<PhaseStatus["state"]>([
  "gates_exhausted",
  "gates_failed",
  "failed",
]);

/** A refusal whose last line, its help line, is replaced by `steps`. */
function refusedWithHelp(
  reason: ResetRefusalReason,
  lines: readonly string[],
  help: string,
  steps: ReadonlyArray<NextStep>,
): ResetRefusal {
  const problemText = lines.join("\n");
  return { reason, message: `${problemText}\n${help}`, problemText, steps };
}

/** How to correct the acceptance test while `passingPhase` is the stopped phase: a resume skips
 *  the acceptance step of the phase it restarts at, and the configured gate still runs. */
function skipAcceptanceRefusal(
  lines: readonly string[],
  shortName: string,
  passingPhase: string,
): ResetRefusal {
  const enter = phaxStep(
    ["enter-phase", shortName, passingPhase],
    "Correct the acceptance test in the passing phase's worktree.",
    "none",
  );
  const resume = phaxStep(
    ["resume", shortName, "--yes", "--skip-acceptance"],
    "Then resume, which skips the acceptance step and still runs the configured gate.",
    "operator",
  );
  const help =
    `help: to correct the acceptance test, edit it in \`${passingPhase}\` with ` +
    `\`${commandLine(enter.argv)}\`, then run ` +
    `\`${commandLine(resume.argv)}\`, which still runs the configured gate`;
  return refusedWithHelp("phase_blocked_by_passing", lines, help, [enter, resume]);
}

/** A refusal whose remedy is to reset another phase first. */
function resetFirstRefusal(
  reason: ResetRefusalReason,
  lines: readonly string[],
  shortName: string,
  first: string,
): ResetRefusal {
  const reset = phaxStep(
    ["reset-phase", shortName, first, "--yes"],
    "Reset that phase first.",
    "operator",
  );
  return refusedWithHelp(reason, lines, helpWith(`reset \`${first}\` first with `, reset), [reset]);
}

/** The phase a run in `awaiting_review` waits at; undefined for any other run. */
export function stoppedPhaseOf(info: {
  readonly runState: string;
  readonly phaseStatuses: readonly PhaseStatus[];
}): PhaseStatus | undefined {
  if (info.runState !== "awaiting_review") return undefined;
  return info.phaseStatuses
    .filter((p) => p.state === "awaiting_review")
    .toSorted((a, b) => b.phaseIndex - a.phaseIndex)[0];
}

// While a run awaits review, only the stopped phase can be reset: an earlier
// phase is committed work the stop sits on, and a later one has not started.
function checkTargetAtStop(
  shortName: string,
  target: PhaseStatus,
  stopped: PhaseStatus | undefined,
): ResetRefusal | null {
  if (stopped === undefined || target.phaseId === stopped.phaseId) return null;
  const problem = `\`${target.phaseId}\` of run \`${shortName}\` cannot be reset while the run is awaiting review at \`${stopped.phaseId}\``;
  if (target.phaseIndex < stopped.phaseIndex) {
    return resetFirstRefusal("phase_not_at_stop", [problem], shortName, stopped.phaseId);
  }
  return {
    reason: "phase_not_at_stop",
    message: [problem, `  \`${target.phaseId}\` has not started`].join("\n"),
  };
}

export interface ResetRefusalInput {
  readonly shortName: string;
  readonly runState: string;
  readonly target: PhaseStatus;
  readonly phaseStatuses: readonly PhaseStatus[];
  /**
   * The plan's phases in any shape, so without test lines; undefined when
   * `phax-plan.json` is unreadable.
   */
  readonly planPhases: readonly Omit<PhaxPlanPhase, "testLines">[] | undefined;
  /**
   * The composed state of the run with `target` as its phase. Read last, so an
   * earlier refusal never composes a state the caller could not (a phase at
   * review with no stop recorded).
   */
  readonly state: () => PhaxState;
  /** The `PhaseResetRequested` event the reducer interprets for `target`. */
  readonly event: PhaseResetRequested;
}

/** Why the target cannot be reset, or null when the reset may go on. */
export function resetPhaseRefusal(input: ResetRefusalInput): ResetRefusal | null {
  const { shortName, target, phaseStatuses, planPhases } = input;

  const notAtStop = checkTargetAtStop(
    shortName,
    target,
    stoppedPhaseOf({ runState: input.runState, phaseStatuses }),
  );
  if (notAtStop !== null) return notAtStop;

  // An acceptance phase is not reset once its passing phase has started: the
  // passing phase judges this phase's commit, which a reset would discard. A
  // committed acceptance phase is never resettable anyway.
  const role = planPhases === undefined ? null : acceptanceRoleOf(planPhases, target.phaseId);
  const passing = role?.role === "acceptance" ? role.pair.passingPhase : undefined;
  const passingStatus = phaseStatuses.find((p) => p.phaseId === passing);
  if (passingStatus !== undefined && passingStatus.state !== "pending") {
    const lines = [
      `\`${target.phaseId}\` of run \`${shortName}\` cannot be reset`,
      `  its passing phase \`${passingStatus.phaseId}\` is ${passingStatus.state}, and a committed acceptance phase is not reset`,
    ];
    // The skip recovery applies only while the passing phase is the stopped
    // phase: a resume skips the acceptance step of the phase it restarts at.
    return STOPPED_AT_GATE_STATES.has(passingStatus.state)
      ? skipAcceptanceRefusal(lines, shortName, passingStatus.phaseId)
      : { reason: "phase_blocked_by_passing", message: lines.join("\n") };
  }

  // Nor is a phase whose closed stop ran the `authored` step once its
  // pair's passing phase has started: the passing phase judges this phase's
  // commit.
  const authoredStop =
    target.stop !== null &&
    target.stop.status === "closed" &&
    target.stop.outcome === "corrected" &&
    target.stop.acceptanceStep === "authored";
  if (authoredStop && planPhases !== undefined) {
    for (const pair of stopAcceptancePairs(planPhases, target.phaseId)) {
      const status = phaseStatuses.find((p) => p.phaseId === pair.passingPhase);
      if (status === undefined || status.state === "pending") continue;
      const lines = [
        `\`${target.phaseId}\` of run \`${shortName}\` cannot be reset`,
        `  its passing phase \`${status.phaseId}\` is ${status.state}, and the passing phase judges this phase's commit`,
      ];
      // The same recovery as for the acceptance phase (§5.36), while the
      // passing phase is the stopped phase.
      return STOPPED_AT_GATE_STATES.has(status.state)
        ? skipAcceptanceRefusal(lines, shortName, status.phaseId)
        : { reason: "phase_blocked_by_passing", message: lines.join("\n") };
    }
  }

  const laterCommitted = phaseStatuses.find(
    (p) => p.phaseIndex > target.phaseIndex && TERMINAL_COMMITTED_STATES.has(p.state),
  );
  if (laterCommitted !== undefined) {
    return {
      reason: "phase_blocked_by_later_committed",
      message: [
        `\`${target.phaseId}\` of run \`${shortName}\` cannot be reset`,
        `  the later phase \`${laterCommitted.phaseId}\` is already ${laterCommitted.state}`,
      ].join("\n"),
    };
  }

  if (target.state === "skipped") {
    const laterStarted = phaseStatuses
      .filter(
        (p) =>
          p.phaseIndex > target.phaseIndex &&
          p.state !== "pending" &&
          !TERMINAL_COMMITTED_STATES.has(p.state),
      )
      .toSorted((a, b) => a.phaseIndex - b.phaseIndex)[0];
    if (laterStarted !== undefined) {
      const lines = [
        `\`${target.phaseId}\` of run \`${shortName}\` cannot be reset`,
        `  the later phase \`${laterStarted.phaseId}\` is ${laterStarted.state}`,
      ];
      return resetFirstRefusal(
        "phase_blocked_by_later_started",
        lines,
        shortName,
        laterStarted.phaseId,
      );
    }
  }

  const disposition = interpret(input.state(), input.event);
  if (disposition.kind !== "Handled") {
    return {
      reason: "not_resettable",
      message: [
        `phase \`${target.phaseId}\` of run \`${shortName}\` cannot be reset`,
        `  ${disposition.reason ?? "its current state does not allow a reset"}`,
      ].join("\n"),
    };
  }
  return null;
}
