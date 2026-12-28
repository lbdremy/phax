// The refusals `phax finding fix`, `dismiss`, `defer` and `post` share, and the fates they could not
// all record: each error carries its sentence, the sentence without the commands it names, and those
// commands as steps.
import { Data } from "effect";
import { helpWith, withProblemText } from "../domain/errors.js";
import { FIND_THE_IDS, findingListStep } from "../domain/nextSteps/findingSteps.js";
import { commandLine } from "../domain/nextSteps/render.js";
import type { RunnableStep } from "../domain/nextSteps/step.js";
import type { NextStep } from "../schemas/nextStep.js";

interface RefusalFields {
  readonly message: string;
  readonly next: readonly NextStep[];
}

/** A refusal of the call, made before anything is written. */
class FindingFixRefusedError extends Data.TaggedError("FindingFixRefusedError")<RefusalFields> {}

/** A refusal of the call, made before anything is written. */
class FindingSettleRefusedError extends Data.TaggedError(
  "FindingSettleRefusedError",
)<RefusalFields> {}

/** A refusal of the call, made before any push or comment. */
class FindingPostRefusedError extends Data.TaggedError("FindingPostRefusedError")<RefusalFields> {}

export type { FindingFixRefusedError, FindingPostRefusedError, FindingSettleRefusedError };

/** A refusal that has steps: its sentence, the sentence without their commands, and them. */
interface RemediedRefusal extends RefusalFields {
  readonly problem: string;
}

/** A refusal by its sentence alone when it has no step. */
type Refusal = string | RemediedRefusal;

const refusedAs =
  <E extends object>(build: (fields: RefusalFields) => E) =>
  (refusal: Refusal): E =>
    typeof refusal === "string"
      ? build({ message: refusal, next: [] })
      : withProblemText(build({ message: refusal.message, next: refusal.next }), refusal.problem);

export const fixRefused = refusedAs((fields) => new FindingFixRefusedError(fields));
export const settleRefused = refusedAs((fields) => new FindingSettleRefusedError(fields));
export const postRefused = refusedAs((fields) => new FindingPostRefusedError(fields));

/** The refusal of a fix, dismiss or defer call that names no finding. */
export const NO_FINDING_NAMED =
  "no finding is named\nhelp: give one or more finding ids (`F2`, `C1`) after the run";

/** The refusal of a call that names findings the run does not have, and where its ids are. `ref`
 *  is the run as the call names it. */
export function unknownFindings(
  ref: string,
  shortName: string,
  unknown: readonly string[],
): RemediedRefusal {
  const problem = `run \`${shortName}\` has no finding ${unknown.join(", ")}`;
  const list = findingListStep(ref, FIND_THE_IDS);
  return {
    message: `${problem}\n${helpWith("", list, " names its findings")}`,
    problem,
    next: [list],
  };
}

/** Some fate records could not be written: a commit that landed before them stays. */
class FindingFateNotRecordedError extends Data.TaggedError("FindingFateNotRecordedError")<{
  readonly message: string;
  readonly next: readonly NextStep[];
  /** The commit that stays, or null when the call made none (dismiss, defer). */
  readonly commit: string | null;
  readonly recorded: readonly string[];
  readonly unrecorded: readonly string[];
  readonly retry: string;
}> {}

export type { FindingFateNotRecordedError };

/** The error of fates that could not all be recorded: its lines, the command that records the
 *  rest, and the steps the recorded ones still call for. */
export function fatesNotRecorded(input: {
  readonly lines: readonly string[];
  readonly commit: string | null;
  readonly recorded: readonly string[];
  readonly unrecorded: readonly string[];
  readonly again: RunnableStep;
  readonly followUps: readonly NextStep[];
}): FindingFateNotRecordedError {
  const { commit, recorded, unrecorded, again } = input;
  const problem = input.lines.join("\n");
  return withProblemText(
    new FindingFateNotRecordedError({
      message: `${problem}\n${helpWith("retry with ", again)}`,
      next: [again, ...input.followUps],
      commit,
      recorded,
      unrecorded,
      retry: commandLine(again.argv),
    }),
    problem,
  );
}
