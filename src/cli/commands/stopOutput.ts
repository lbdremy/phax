// The view of a stop for `phax run` and `phax resume`: the stop a run
// reached (declared or held), a close that committed, and a close that was
// refused. Pure formatting over the reports the use cases return; nothing
// here reads stdin.
import type { ClosedStop } from "../../app/executePlan.js";
import type { HandoffSource } from "../../app/closeStop.js";
import type {
  DeclaredStopReport,
  HeldStopReport,
  RefusedClose,
  StopCloseRefusedError,
  StopReport,
} from "../../domain/errors.js";
import { displayStepCommand } from "../../domain/gate/stepCommand.js";
import { renderCommandLine } from "../../domain/interactive/commandLine.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { namingRunAs } from "../../domain/nextSteps/runRef.js";
import { buildWhatsNext } from "../../domain/whatsNext.js";
import type { NextStep } from "../../schemas/nextStep.js";
import type { ReviewStopCommand } from "../../schemas/reviewStop.js";
import { renderSessionFailure } from "./sessionFailureOutput.js";

const TRUST_NOTE =
  "(the first time codex opens the worktree, it asks you to trust the directory, then to review its hooks)";

const indent = (text: string, by: string): string[] =>
  text
    .trimEnd()
    .split("\n")
    .map((line) => (line.length === 0 ? "" : `${by}${line}`));

const commandLine = (command: ReviewStopCommand): string => renderCommandLine(command);

/** The steps of a stop, from its review-stop document's commands, naming the run `runRef` as the
 *  call did: the document's commands carry the run's own directory, and a step carries none. */
export function stopSteps(report: StopReport, runRef: string): readonly NextStep[] {
  const scenario = { kind: "stopped", commands: report.reviewStop.commands } as const;
  const { steps } = buildWhatsNext(scenario, new Date());
  return namingRunAs(runRef, { message: "", steps }).steps;
}

const isCodex = (command: ReviewStopCommand): boolean => command.argv[0] === "codex";

function firstReadingLines(report: DeclaredStopReport): string[] {
  const { reviewStop, firstTurnProblem } = report;
  if (report.firstReading !== null) {
    const session = reviewStop.session;
    const header =
      session === null
        ? "First reading:"
        : `First reading (${session.provider}, session ${session.sessionId}):`;
    return [`  ${header}`, ...indent(report.firstReading, "    ")];
  }
  if (firstTurnProblem === null) return ["  First reading: none"];
  if (firstTurnProblem.outcome === "refused-change") {
    return [
      `  First reading: none, because the first turn changed ${firstTurnProblem.changedPaths.join(", ")}`,
      `    phax restored the worktree and kept the turn's versions in ${firstTurnProblem.keptAt}`,
    ];
  }
  const resets = firstTurnProblem.resetAt !== null ? ` (resets ${firstTurnProblem.resetAt})` : "";
  return [
    `  First reading: none, because the first turn failed (${firstTurnProblem.reason}): ${firstTurnProblem.detail}${resets}`,
  ];
}

// The session command a stop offers, the stop document, then the stop's steps:
// the tail both causes print.
function sessionAndStepLines(
  report: StopReport,
  continueHeading: string,
  notes: readonly string[],
  steps: readonly NextStep[],
): string[] {
  const { commands } = report.reviewStop;
  const sessionCommand = commands.continue ?? commands.freshStart;
  const lines: string[] = [
    commands.continue !== null ? `  ${continueHeading}` : "  Start a session:",
    `    ${commandLine(sessionCommand)}`,
  ];
  if (isCodex(sessionCommand)) lines.push(`    ${TRUST_NOTE}`);
  if (commands.continue === null && report.freshStartNote !== null) {
    lines.push(`    ${report.freshStartNote}`);
  }
  if (commands.continue === null && report.unverifiedProvider) {
    lines.push(
      "    (this provider's interactive resume is unverified: this session's transcript will not be captured)",
    );
  }
  lines.push(
    "  Or work by hand or with any agent in the worktree.",
    ...notes.map((note) => `  ${note}`),
    `  Stop: ${report.reviewStopPath}`,
    "",
    "Next steps, from the main checkout:",
    stepList(steps),
  );
  return lines;
}

/** The lines `phax run` and `phax resume` print when a run stops at a declared phase. */
function renderDeclaredStop(report: DeclaredStopReport, steps: readonly NextStep[]): string[] {
  const { reviewStop } = report;
  return [
    `◐ ${reviewStop.phase.id}  ${reviewStop.phase.title} — awaiting review (declared: interactive phase)`,
    "",
    ...firstReadingLines(report),
    "",
    `  Worktree:  ${reviewStop.worktree}`,
    `  Seed:      ${reviewStop.seed}`,
    ...sessionAndStepLines(report, "Continue the session phax started:", [], steps),
  ];
}

/** The lines `phax run` and `phax resume` print when a run stops at a held phase. */
function renderHeldStop(report: HeldStopReport, steps: readonly NextStep[]): string[] {
  const { reviewStop } = report;
  return [
    `◐ ${reviewStop.phase.id}  ${reviewStop.phase.title} — awaiting review (held: --hold)`,
    "",
    `  Phase commit: ${report.phaseCommit.slice(0, 7)} ${report.phaseCommitSubject}`,
    `  Handoff:   ${report.handoffPath}`,
    `  Worktree:  ${reviewStop.worktree}`,
    `  Seed:      ${reviewStop.seed}`,
    ...sessionAndStepLines(
      report,
      `Continue the session that built ${reviewStop.phase.id}:`,
      ["For a fresh read-only look, open the phase with --new-session."],
      steps,
    ),
  ];
}

/** The lines `phax run` and `phax resume` print when a run stops, by its cause, with the steps the
 *  answer carries. */
export function renderStop(report: StopReport, steps: readonly NextStep[]): string[] {
  switch (report.cause) {
    case "declared":
      return renderDeclaredStop(report, steps);
    case "held":
      return renderHeldStop(report, steps);
  }
}

function handoffLine(source: HandoffSource): string {
  switch (source) {
    case "person":
      return "your .phax-context/correction-handoff.md";
    case "closing-turn-resumed":
      return "closing turn: resumed the current session";
    case "closing-turn-new":
      return "closing turn: a new read-only session";
    case "unchanged":
      return "reviewed without change";
    case "earlier-close":
      return "written by an earlier close";
  }
}

const short = (sha: string): string => sha.slice(0, 7);

const changedByReview = (count: number): string =>
  count === 0 ? "no file changed by review" : `${count} file(s) changed by review`;

// The heading, the gate and handoff lines and the closing line, by cause and outcome.
function closedLines(closed: ClosedStop): {
  readonly heading: string;
  readonly handoffFile: string;
  readonly done: string;
} {
  const { report } = closed;
  const done = `✓ ${closed.phaseId}  ${closed.phaseTitle}`;
  switch (report.cause) {
    case "declared":
      return {
        heading: `${closed.phaseId} (declared): ${changedByReview(report.changedPaths.length)}`,
        handoffFile: "",
        done: `${done}   committed  ${short(report.commit)}  (${report.outcome})`,
      };
    case "held":
      switch (report.outcome) {
        case "corrected":
          return {
            heading: `${closed.phaseId} (held): ${changedByReview(report.changedPaths.length)}, on ${short(report.phaseCommit)}`,
            handoffFile: " → correction-handoff.md",
            done: `${done}   review commit  ${short(report.reviewCommit)}  on ${short(report.phaseCommit)}  (corrected)`,
          };
        case "unchanged":
          return {
            heading: `${closed.phaseId} (held): no change`,
            handoffFile: " → correction-handoff.md",
            done: `${done}   ${short(report.phaseCommit)}  (unchanged, no commit)`,
          };
      }
  }
}

/** The lines printed once a stop's close has finished, declared or held. */
export function renderStopClosed(closed: ClosedStop): string[] {
  const { report } = closed;
  const { heading, handoffFile, done } = closedLines(closed);
  const lines: string[] = [heading];
  for (const step of report.gateSteps) {
    lines.push(`  gate  ${displayStepCommand(step.command)}   ${step.result}`);
  }
  lines.push(`  handoff     ${handoffLine(report.handoffSource)}${handoffFile}`);
  if (report.cause === "held" && report.outcome === "corrected") {
    for (const file of report.unjudgedAcceptanceTestFiles) {
      lines.push(unjudgedAcceptanceTestWarning(file));
    }
  }
  lines.push(done);
  return lines;
}

/** The warning for an acceptance test file a held passing phase's corrections changed. */
function unjudgedAcceptanceTestWarning(file: string): string {
  return `  warning: ${file}: an acceptance test file changed at the passing phase; the passing phase's acceptance step ran before the stop, so the acceptance provider does not see this change`;
}

const pathList = (paths: readonly string[]): string =>
  paths.map((path) => `\`${path}\``).join(", ");

/** Why a close was refused, then where and why, then the remedy, as lines. */
function refusalLines(lastClose: RefusedClose): readonly [string, ...string[]] {
  switch (lastClose.result) {
    case "gate-failed":
      return [
        "the gate failed",
        `  log: ${lastClose.log}`,
        "help: fix the worktree, then resume again",
      ];
    case "worktree-changed":
      return [
        `the worktree changed after the gate: ${pathList(lastClose.paths)}`,
        "help: resume again",
      ];
    case "closing-turn-edited":
      return [
        `the closing turn changed ${pathList(lastClose.paths)}`,
        "help: review the change, then resume again",
      ];
    case "handoff-invalid":
      return [
        "`.phax-context/correction-handoff.md` is not a valid handoff",
        ...lastClose.defects.map((defect) => `  ${defect}`),
        "help: fix it, then resume again",
      ];
    case "closing-answer-invalid":
      return [
        `the closing turn gave no valid handoff: ${lastClose.reason}`,
        "help: write `.phax-context/correction-handoff.md`, then resume again",
      ];
    case "limit":
      return [
        `the closing turn hit a limit${lastClose.resetAt !== null ? `, which resets at ${lastClose.resetAt}` : ""}`,
        "help: resume again later",
      ];
    case "network":
      return [
        `the closing turn could not reach the provider: ${lastClose.detail}`,
        "help: resume again once the network is back",
      ];
    case "close-error":
      return [`the ${lastClose.step} step failed: ${lastClose.detail}`];
  }
}

/** The lines printed when a close of the stop at `phaseId` was refused. */
export function renderStopCloseRefused(phaseId: string, lastClose: RefusedClose): string {
  const [problem, ...rest] = refusalLines(lastClose);
  return [`✗ ${phaseId} stays awaiting review, because ${problem}`, ...rest].join("\n");
}

/**
 * The lines printed for a refused close, before its steps. A closing turn that
 * lost the network first prints its failed session as any failed session
 * prints (provider, kind, message, session, files).
 */
export function renderStopCloseRefusal(err: StopCloseRefusedError): string[] {
  const refused = renderStopCloseRefused(err.phase, err.lastClose);
  return err.sessionFailure === null
    ? [refused]
    : [...renderSessionFailure(err.sessionFailure, null), refused];
}
