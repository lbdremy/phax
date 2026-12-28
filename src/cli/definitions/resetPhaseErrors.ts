// The errors of `phax reset-phase` whose steps come from the refusal they are built from.
import { Data } from "effect";
import {
  type ConfigValidationError,
  problemTextOf,
  stepsOf,
  withProblemText,
} from "../../domain/errors.js";
import { namingRunAs } from "../../domain/nextSteps/runRef.js";
import type { NextStep } from "../../schemas/nextStep.js";
import {
  configErrorSteps,
  configErrorText,
  configProblemText,
} from "../commands/reportConfigError.js";

/** The configuration did not load: its lines. */
class ResetPhaseConfigError extends Data.TaggedError("ResetPhaseConfigError")<{
  readonly message: string;
  readonly next: ReadonlyArray<NextStep>;
}> {}

/** The preview or the reset failed: `phax reset-phase failed: …`. */
export class ResetPhaseFailedError extends Data.TaggedError("ResetPhaseFailedError")<{
  readonly message: string;
  readonly qualifiedName: string;
  readonly crossProject: boolean;
  readonly next: ReadonlyArray<NextStep>;
}> {}

/** A configuration that does not load, with the steps of its remedy. */
export function resetConfigRefused(error: ConfigValidationError): ResetPhaseConfigError {
  return withProblemText(
    new ResetPhaseConfigError({ message: configErrorText(error), next: configErrorSteps(error) }),
    configProblemText(error),
  );
}

/** `phax reset-phase failed: …`, with the steps of the refusal's remedy, which name the run
 *  `runRef` as the call did. */
export function resetFailed(
  error: unknown,
  target: { readonly qualifiedName: string; readonly crossProject: boolean },
  runRef: string,
): ResetPhaseFailedError {
  const failed = "phax reset-phase failed: ";
  const { message, steps } = namingRunAs(runRef, {
    message: error instanceof Error ? error.message : String(error),
    steps: stepsOf(error),
  });
  const problem = error instanceof Error ? problemTextOf(error) : message;
  return withProblemText(
    new ResetPhaseFailedError({ ...target, message: failed + message, next: steps }),
    failed + problem,
  );
}
