// The errors of the session, lifecycle and handoff commands that carry steps. Each keeps its full
// sentence in `message`, gives its steps in `next`, and has as `problemText` the sentence without
// the commands that the steps hold.
import { Data, Predicate } from "effect";
import {
  type ConfigValidationError,
  type LockConflictError,
  problemTextOf,
  withProblemText,
} from "../../domain/errors.js";
import {
  archiveFirstStep,
  archiveFixRunFirstStep,
  closeStopStep,
  HANDOFF_DEVIATIONS_STEP,
  resumeCloseStep,
  unlockStep,
} from "../../domain/nextSteps/lifecycleSteps.js";
import {
  describePruneRefusal,
  pruneRefusalProblem,
  pruneSelectionProblem,
  type PruneRefusal,
} from "../../domain/prune.js";
import type { NextStep } from "../../schemas/nextStep.js";
import {
  configErrorSteps,
  configErrorText,
  configProblemText,
} from "../commands/reportConfigError.js";
import { routingFileSteps } from "./shared.js";

// ── The commands that hand over the terminal ────────────────────────────────────

/** The run reference was refused, or the call failed before a run was resolved. */
export class HandoverRefusedError extends Data.TaggedError("HandoverRefusedError")<{
  readonly message: string;
  readonly next: ReadonlyArray<NextStep>;
}> {}

/** The command failed after the run was resolved and before it said anything: its sentence. */
export class HandoverFailedError extends Data.TaggedError("HandoverFailedError")<{
  readonly message: string;
  readonly qualifiedName: string;
  readonly crossProject: boolean;
  readonly next: ReadonlyArray<NextStep>;
}> {}

interface Resolved {
  readonly qualifiedName: string;
  readonly crossProject: boolean;
}

/** The failure of a resolved run's command, before anything was said. */
export const failedFor = (
  target: Resolved,
  message: string,
  next: ReadonlyArray<NextStep> = [],
  problem: string = message,
): HandoverFailedError =>
  withProblemText(
    new HandoverFailedError({
      message,
      qualifiedName: target.qualifiedName,
      crossProject: target.crossProject,
      next,
    }),
    problem,
  );

/** The refusal of a configuration that a hand-over could not load. */
export function handoverConfigRefused(error: ConfigValidationError): HandoverRefusedError {
  return withProblemText(
    new HandoverRefusedError({ message: configErrorText(error), next: configErrorSteps(error) }),
    configProblemText(error),
  );
}

/** A providers.json that `phax enter-phase` could not load. */
export const providersUnread = (
  target: Resolved,
  error: ConfigValidationError,
): HandoverFailedError =>
  failedFor(target, error.message, routingFileSteps(error), problemTextOf(error));

/** The phase's stop is being closed: `message` names the resume that takes the close up again,
 *  and `problem` does not. `runRef` is the run as the caller gave it. */
export const closeInProgressRefused = (
  target: Resolved,
  runRef: string,
  message: string,
  problem: string,
): HandoverFailedError => failedFor(target, message, [resumeCloseStep(runRef)], problem);

/** The landed run of `phax adjust-plan` is stopped, so it has not landed. */
export const notLandedRefused = (
  target: Resolved,
  runRef: string,
  message: string,
  problem: string,
): HandoverFailedError => failedFor(target, message, [closeStopStep(runRef)], problem);

// ── archive ─────────────────────────────────────────────────────────────────────

/** The configuration did not load. */
class ArchiveConfigError extends Data.TaggedError("ArchiveConfigError")<{
  readonly message: string;
  readonly next: ReadonlyArray<NextStep>;
}> {}

export function archiveConfigRefused(error: ConfigValidationError): ArchiveConfigError {
  return withProblemText(
    new ArchiveConfigError({ message: configErrorText(error), next: configErrorSteps(error) }),
    configProblemText(error),
  );
}

/** The run may not be archived now: the use case's refusal. */
export class ArchiveRefused extends Data.TaggedError("ArchiveRefused")<{
  readonly message: string;
  readonly qualifiedName: string;
  readonly crossProject: boolean;
  readonly next: ReadonlyArray<NextStep>;
}> {}

/** The use case's refusal as the command's error. A run that fix runs still target has, for each
 *  one in review, the step that archives it first; one that is not finished needs `--force`, which
 *  no step carries, so its help line stays in the problem text. */
export function archiveRefused(
  target: Resolved,
  error: {
    readonly message: string;
    readonly fixRuns?: ReadonlyArray<{
      readonly qualifiedName: string;
      readonly shortName: string;
      readonly finished: boolean;
    }>;
  },
): ArchiveRefused {
  const finished = (error.fixRuns ?? []).filter((fixRun) => fixRun.finished);
  const message = `archive refused: ${error.message}`;
  const stepped = new Set(finished.map(({ shortName }) => `\`phax archive ${shortName}\``));
  const problem = message
    .split("\n")
    .filter((line) => !(line.startsWith("help: ") && [...stepped].some((c) => line.endsWith(c))))
    .join("\n");
  return withProblemText(
    new ArchiveRefused({
      message,
      qualifiedName: target.qualifiedName,
      crossProject: target.crossProject,
      // A fix run is of its root's project: another project's is named by its qualified name.
      next: finished.map((fixRun) =>
        archiveFixRunFirstStep(target.crossProject ? fixRun.qualifiedName : fixRun.shortName),
      ),
    }),
    problem,
  );
}

/** The archive failed: the use case's error. */
export class ArchiveFailed extends Data.TaggedError("ArchiveFailed")<{
  readonly message: string;
  readonly qualifiedName: string;
  readonly crossProject: boolean;
  readonly next: ReadonlyArray<NextStep>;
}> {}

/** The use case's failure as the command's error. A locked run has the step that removes its
 *  lock; `runRef` is the run as the caller gave it. */
export function archiveFailed(
  target: Resolved,
  runRef: string,
  error: { readonly message: string; readonly _tag: string },
): ArchiveFailed {
  const locked = Predicate.isTagged(error, "LockConflictError");
  const message = `archive failed: ${error.message}`;
  return withProblemText(
    new ArchiveFailed({
      message,
      qualifiedName: target.qualifiedName,
      crossProject: target.crossProject,
      next: locked ? [unlockStep(runRef)] : [],
    }),
    locked ? (message.split("\n", 1)[0] ?? message) : message,
  );
}

// ── prune ───────────────────────────────────────────────────────────────────────

/** The configuration did not load: the report's lines. */
class PruneConfigError extends Data.TaggedError("PruneConfigError")<{
  readonly message: string;
  readonly next: ReadonlyArray<NextStep>;
}> {}

export function pruneConfigRefused(error: ConfigValidationError): PruneConfigError {
  return withProblemText(
    new PruneConfigError({ message: configErrorText(error), next: configErrorSteps(error) }),
    configProblemText(error),
  );
}

/** The selection (names or `--all`) was refused. */
class PruneSelectionError extends Data.TaggedError("PruneSelectionError")<{
  readonly message: string;
}> {}

/** `failure` is the parser's sentence, which names the accepted selections. */
export function pruneSelectionRefused(
  failure: string,
  names: ReadonlyArray<string>,
): PruneSelectionError {
  return withProblemText(
    new PruneSelectionError({ message: `✗ prune refused: ${failure}` }),
    `✗ prune refused: ${pruneSelectionProblem(names)}`,
  );
}

const prefixed = (line: string): string => `✗ prune refused: ${line}`;

/** A selected run cannot be pruned: one refusal line each. */
class PruneRefused extends Data.TaggedError("PruneRefused")<{
  readonly message: string;
  readonly lines: ReadonlyArray<string>;
  readonly next: ReadonlyArray<NextStep>;
}> {}

export function pruneRefused(refusals: ReadonlyArray<PruneRefusal>): PruneRefused {
  const lines = refusals.map((refusal) => prefixed(describePruneRefusal(refusal)));
  const next = refusals.flatMap((refusal) =>
    refusal.kind === "not-archived" ? [archiveFirstStep(refusal.shortName)] : [],
  );
  return withProblemText(
    new PruneRefused({ message: lines.join("\n"), lines, next }),
    refusals.map((refusal) => prefixed(pruneRefusalProblem(refusal))).join("\n"),
  );
}

/** A selected run is locked (exit 7). */
class PruneLocked extends Data.TaggedError("PruneLocked")<{
  readonly message: string;
  readonly lines: ReadonlyArray<string>;
  readonly next: ReadonlyArray<NextStep>;
}> {}

/** The refusal of locked runs: each run that the use case names gets the step that removes its
 *  lock. */
export function pruneLocked(error: {
  readonly message: string;
  readonly lockedRuns?: LockConflictError["lockedRuns"];
}): PruneLocked {
  const lines = error.message.split("\n").map((line) => `✗ prune refused: ${line}`);
  const locked = error.lockedRuns ?? [];
  const problem = locked.map(
    (run) =>
      `✗ prune refused: Run "${run.key}" is locked by pid ${run.pid}; release the lock first`,
  );
  return withProblemText(
    new PruneLocked({
      message: lines.join("\n"),
      lines,
      next: locked.map((run) => unlockStep(run.shortName)),
    }),
    (problem.length > 0 ? problem : lines).join("\n"),
  );
}

// ── unlock ──────────────────────────────────────────────────────────────────────

/** The configuration did not load. */
class UnlockConfigError extends Data.TaggedError("UnlockConfigError")<{
  readonly message: string;
  readonly next: ReadonlyArray<NextStep>;
}> {}

export function unlockConfigRefused(error: ConfigValidationError): UnlockConfigError {
  return withProblemText(
    new UnlockConfigError({ message: configErrorText(error), next: configErrorSteps(error) }),
    configProblemText(error),
  );
}

// ── handoff ─────────────────────────────────────────────────────────────────────

/** A justify path that is not a deviation of the phase, or is already covered. */
export class JustifyRefusedError extends Data.TaggedError("JustifyRefusedError")<{
  readonly message: string;
  readonly next: ReadonlyArray<NextStep>;
}> {}

/** The refusal of a justify call. `problem` is the sentence without the deviations command, and
 *  is given when a named path is one that the command lists the right name of. */
export function justifyRefused(message: string, problem: string | undefined): JustifyRefusedError {
  return withProblemText(
    new JustifyRefusedError({
      message,
      next: problem === undefined ? [] : [HANDOFF_DEVIATIONS_STEP],
    }),
    problem ?? message,
  );
}
