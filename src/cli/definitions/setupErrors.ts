// The errors of the plans, records, setup and agent commands whose text or steps are built from a
// use case's failure. Each keeps its full sentence in `message`, gives its steps, and has as
// `problemText` the sentence without the commands that the steps hold.
import { Data } from "effect";
import type { PlanOverviewFailure } from "../../app/planOverview.js";
import {
  ConfigValidationError,
  helpWith,
  problemTextOf,
  withProblemText,
} from "../../domain/errors.js";
import { INIT_STEP } from "../../domain/nextSteps/configSteps.js";
import { RECORDS_REPLAY_STEP } from "../../domain/nextSteps/recordSteps.js";
import { recordsBranchPhrase } from "../../domain/records/branchState.js";
import type { NextStep } from "../../schemas/nextStep.js";
import {
  configErrorSteps,
  configErrorText,
  configProblemText,
} from "../commands/reportConfigError.js";
import { routingFileSteps } from "./shared.js";

const shortSha = (sha: string): string => sha.slice(0, 7);

// ── plans ───────────────────────────────────────────────────────────────────────

/** The configuration of the invocation directory's repository cannot be read: exit 1 with
 *  the configuration error's lines (`configErrorText`). An invalid model-routing.json or
 *  providers.json read later is the estimate's own ConfigValidationError, exit 2. */
class EstimateConfigError extends Data.TaggedError("EstimateConfigError")<{
  readonly message: string;
  readonly next: ReadonlyArray<NextStep>;
}> {}

/** The refusal of a configuration the estimate could not load, with the step that follows it. */
export function estimateConfigRefused(error: ConfigValidationError): EstimateConfigError {
  return withProblemText(
    new EstimateConfigError({ message: configErrorText(error), next: configErrorSteps(error) }),
    configProblemText(error),
  );
}

/** A plan the overview cannot lay out: unreadable, unparsable or an invalid artifact, with the
 *  one line that says so. */
class PlanOverviewFailedError extends Data.TaggedError("PlanOverviewFailedError")<{
  readonly kind: PlanOverviewFailure["kind"];
  readonly line: string;
}> {}

/** The failure as the command's error, its text without the lint command that its step holds. */
export function overviewFailed(failure: PlanOverviewFailure): PlanOverviewFailedError {
  const error = new PlanOverviewFailedError({ kind: failure.kind, line: failure.line });
  return failure.kind === "unparsable" ? withProblemText(error, failure.problem) : error;
}

/** What the failure's text prints: its line, or the problem alone when a step holds the rest. */
export const overviewText = (error: PlanOverviewFailedError): string => {
  const problem: unknown = Reflect.get(error, "problemText");
  return typeof problem === "string" ? problem : error.line;
};

// ── records ─────────────────────────────────────────────────────────────────────

/** `phax.json` is nowhere between the invocation directory and the repository root. */
class ConfigNotFoundError extends Data.TaggedError("ConfigNotFoundError")<{
  readonly message: string;
}> {}

export function configNotFound(): ConfigNotFoundError {
  const problem = "`phax.json` is missing";
  return withProblemText(
    new ConfigNotFoundError({ message: `${problem}\n${helpWith("run ", INIT_STEP, " first")}` }),
    problem,
  );
}

/** The records clone is not this project's records history: phax leaves it as it is. */
class RecordsSyncRefusedError extends Data.TaggedError("RecordsSyncRefusedError")<{
  readonly message: string;
  readonly remedy: string;
  readonly reason: "origin-mismatch" | "local-only-history";
  readonly path: string;
  readonly remote: string;
}> {}

/** A clone that the sync leaves alone. The text keeps what only a person can do, and the step
 *  holds the sync to run after it. */
export function recordsSyncRefused(refused: {
  readonly message: string;
  readonly manual: string;
  readonly remedy: string;
  readonly reason: "origin-mismatch" | "local-only-history";
  readonly path: string;
  readonly remote: string;
}): RecordsSyncRefusedError {
  const { message, manual, remedy, reason, path, remote } = refused;
  return withProblemText(
    new RecordsSyncRefusedError({ message, remedy, reason, path, remote }),
    `${message}\n${manual}`,
  );
}

/** The records branch has split from the remote's: sync moves nothing without `--replay`. */
class RecordsBranchDivergedError extends Data.TaggedError("RecordsBranchDivergedError")<{
  readonly message: string;
  readonly reason: "diverged" | "unrelated";
  readonly localTip: string;
  readonly remoteTip: string;
  readonly localOnly: number;
  readonly remedy: "phax records sync --replay";
}> {}

/** The refusal of a records branch that has split from its remote's. */
export function recordsDiverged(
  split: {
    readonly reason: "diverged" | "unrelated";
    readonly localTip: string;
    readonly remoteTip: string;
    readonly localOnly: number;
    readonly remedy: "phax records sync --replay";
  },
  remoteName: string,
): RecordsBranchDivergedError {
  const { reason, localTip, remoteTip, localOnly, remedy } = split;
  const problem = [
    `the records branch is ${recordsBranchPhrase(reason, remoteName)}`,
    `  local tip ${shortSha(localTip)}, ${remoteName} tip ${shortSha(remoteTip)}, ${localOnly} local-only record(s)`,
  ].join("\n");
  const help = helpWith(`replay them onto ${remoteName}'s tip with `, RECORDS_REPLAY_STEP);
  return withProblemText(
    new RecordsBranchDivergedError({
      message: `${problem}\n${help}`,
      reason,
      localTip,
      remoteTip,
      localOnly,
      remedy,
    }),
    problem,
  );
}

// ── validate, report, agent ─────────────────────────────────────────────────────

/** The configuration did not decode: `error: …` (`configProblemLines`), with the file it names. */
class ConfigInvalidError extends Data.TaggedError("ConfigInvalidError")<{
  readonly message: string;
  readonly path?: string | undefined;
  readonly next: ReadonlyArray<NextStep>;
}> {}

/** The refusal of a configuration that did not decode, or whose code link does not resolve: the
 *  text without the command that the step holds. A failure that is no configuration error has no
 *  step. */
export function configInvalid(failure: Error): ConfigInvalidError {
  if (!(failure instanceof ConfigValidationError)) {
    return new ConfigInvalidError({ message: failure.message, next: [] });
  }
  const { message, path } = failure;
  return withProblemText(
    new ConfigInvalidError({ message, path, next: configErrorSteps(failure) }),
    problemTextOf(failure),
  );
}

/** The configuration did not decode, so the run's state root is unknown. */
class ReportConfigError extends Data.TaggedError("ReportConfigError")<{
  readonly message: string;
  readonly next: ReadonlyArray<NextStep>;
}> {}

/** The refusal of a configuration the report could not load, with the step that follows it. */
export function reportConfigRefused(error: ConfigValidationError): ReportConfigError {
  return withProblemText(
    new ReportConfigError({ message: configErrorText(error), next: configErrorSteps(error) }),
    configProblemText(error),
  );
}

/** The routing configuration (model-routing.json or providers.json) did not load. */
class RoutingConfigError extends Data.TaggedError("RoutingConfigError")<{
  readonly message: string;
  readonly next: ReadonlyArray<NextStep>;
}> {}

/** The refusal of a routing file that did not load, with the step that follows it. */
export function routingRefused(error: ConfigValidationError): RoutingConfigError {
  const failed = "Failed to load routing config: ";
  return withProblemText(
    new RoutingConfigError({ message: `${failed}${error.message}`, next: routingFileSteps(error) }),
    failed + problemTextOf(error),
  );
}
