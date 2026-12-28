// The errors of the review and publication commands whose steps come from the failure they are built
// from.
import { Data } from "effect";
import {
  AgentSessionFailedError,
  type ConfigValidationError,
  helpWith,
  ObsoleteProviderFileError,
  problemTextOf,
  withProblemText,
} from "../../domain/errors.js";
import { SETUP_PROVIDERS_STEP } from "../../domain/nextSteps/configSteps.js";
import { commandLine } from "../../domain/nextSteps/render.js";
import type { RunnableStep } from "../../domain/nextSteps/step.js";
import type { NextStep } from "../../schemas/nextStep.js";
import {
  configErrorSteps,
  configErrorText,
  configProblemText,
} from "../commands/reportConfigError.js";
import {
  renderSessionFailure,
  retryStep,
  type SessionFailureError,
} from "../commands/sessionFailureOutput.js";

/** The run a failure concerns, as every error raised after it was resolved carries it. */
interface ReviewTarget {
  readonly qualifiedName: string;
  readonly crossProject: boolean;
}

/** The configuration did not load. */
class ReviewConfigError extends Data.TaggedError("ReviewConfigError")<{
  readonly message: string;
  readonly next: ReadonlyArray<NextStep>;
}> {}

/** The command failed after the run was resolved: its sentence, and the steps of its remedy. */
class ReviewFailedError extends Data.TaggedError("ReviewFailedError")<
  ReviewTarget & { readonly message: string; readonly next: ReadonlyArray<NextStep> }
> {}

/** A review session's failure: the lines a person reads on stderr, the first one its message. */
interface SessionFailedFields extends ReviewTarget {
  readonly message: string;
  readonly lines: ReadonlyArray<string>;
}

/** Exit 1: the review's agent session failed. */
class ReviewSessionFailedError extends Data.TaggedError(
  "ReviewSessionFailedError",
)<SessionFailedFields> {}

/** Exit 14: the provider was unreachable (a network failure). */
class ReviewProviderUnreachableError extends Data.TaggedError("ReviewProviderUnreachableError")<
  SessionFailedFields & { readonly next: ReadonlyArray<NextStep> }
> {}

export type {
  ReviewConfigError,
  ReviewFailedError,
  ReviewProviderUnreachableError,
  ReviewSessionFailedError,
};

/** A configuration that does not load, with the steps of its remedy. */
export function reviewConfigRefused(error: ConfigValidationError): ReviewConfigError {
  return withProblemText(
    new ReviewConfigError({ message: configErrorText(error), next: configErrorSteps(error) }),
    configProblemText(error),
  );
}

/** A failure on a resolved run: `problem`, then the help line of the step to retry with, when
 *  running the command again can succeed. */
export function reviewFailed(
  target: ReviewTarget,
  problem: string,
  again?: RunnableStep,
): ReviewFailedError {
  const message =
    again === undefined ? problem : `${problem}\n${helpWith("to retry, run ", again)}`;
  const next = again === undefined ? [] : [again];
  return withProblemText(new ReviewFailedError({ message, ...target, next }), problem);
}

/** A routing file that did not load, with the step that rewrites a providers.json an older phax
 *  wrote. */
export function routingUnread(
  target: ReviewTarget,
  error: { readonly message: string },
): ReviewFailedError {
  const failed = "Failed to load routing config: ";
  const next = error instanceof ObsoleteProviderFileError ? [SETUP_PROVIDERS_STEP] : [];
  return withProblemText(
    new ReviewFailedError({ message: failed + error.message, ...target, next }),
    failed + problemTextOf(error),
  );
}

/** The error of a review whose session failed: 14 for a network failure, with the step that runs
 *  `words` again, else 1. `kept` are the lines that follow the failure's own. */
export function reviewSessionFailed(
  target: ReviewTarget,
  failure: SessionFailureError,
  words: readonly string[],
  kept: readonly string[] = [],
): ReviewSessionFailedError | ReviewProviderUnreachableError {
  const again = retryStep(words);
  const lines = [...renderSessionFailure(failure, commandLine(again.argv)), ...kept];
  const fields = { message: lines[0] ?? "", lines, ...target };
  return failure instanceof AgentSessionFailedError && failure.failure.kind === "network"
    ? withProblemText(
        new ReviewProviderUnreachableError({ ...fields, next: [again] }),
        [...renderSessionFailure(failure, null), ...kept].join("\n"),
      )
    : new ReviewSessionFailedError(fields);
}
