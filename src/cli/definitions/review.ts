// `phax review-handoff`, `review-compliance` and `review-code` as the runner reads them. Each takes
// a run's short name and answers one object; its text is today's, with the `Target:` line of
// another project's run first. A refusal or a failure after the run is resolved is a declared
// error whose text form puts that `Target:` line on stdout before the sentence on stderr, as it was
// printed before the work began. review-handoff and the two review commands list the files they
// wrote on this call. review-code opens an interactive session unless `--headless`: it prompts, so
// `--json` refuses it before anything is read, and the session's exit is the command's exit.
import { Data, Effect, Result, Layer } from "effect";
import * as Schema from "effect/Schema";
import { loadModelRouting, loadProviderConfig } from "../../app/loadRouting.js";
import { effectiveStateRoot } from "../../app/projectContext.js";
import { resolveRunRef } from "../../app/resolveRunRef.js";
import type { CodeReviewDoctrineFact } from "../../app/resolveSessionDoctrine.js";
import {
  prepareCodeReviewSession,
  reviewCodeAndRecord,
  type PrepareCodeReviewResult,
} from "../../app/reviewCode.js";
import { reviewComplianceAndRecord } from "../../app/reviewCompliance.js";
import {
  reviewEntryNotice,
  reviewEntryWarnings,
  reviewRecordTargetFor,
} from "../../app/reviewEntry.js";
import { generateReviewHandoff } from "../../app/reviewHandoff.js";
import {
  ReviewHandoffArtifactMissingError,
  RunFileNewerError,
  routingRefusedError,
} from "../../domain/errors.js";
import { phaxHomeFile } from "../../domain/phaxHome.js";
import type { RoutingRefusal } from "../../domain/routing/types.js";
import type { UsableHome } from "../../app/phaxHome.js";
import {
  COMPLIANCE_EARLIER_REVIEW_KEPT,
  complianceFailureReason,
} from "../../domain/review/complianceRetry.js";
import {
  complianceWithoutFindingSteps,
  findingsOpenSteps,
  reviewAgainStep,
  reviewedWithFindingsSteps,
  reviewedWithoutFindingSteps,
  reviewWords,
} from "../../domain/nextSteps/findingSteps.js";
import { commandLine, helpLines, stepList } from "../../domain/nextSteps/render.js";
import type { RunnableStep } from "../../domain/nextSteps/step.js";
import { NextStep } from "../../schemas/nextStep.js";
import { describeFindingCounts } from "../../domain/review/codeReviewFindings.js";
import { securityFilterFor } from "../../domain/security/capabilities.js";
import { resolveReviewSecurityPolicy } from "../../domain/security/resolveReviewPolicy.js";
import { resolveModel } from "../../domain/routing/resolve.js";
import { runKey } from "../../domain/runRef.js";
import type { RunReviewInfo } from "../../domain/runReviewInfo.js";
import { sessionFailureError } from "../../domain/session/failureError.js";
import { projectDoctrinePath } from "../../domain/doctrine/kinds.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { NodeGitHubLayer } from "../../infra/github.js";
import { makeNodeSessionLayer } from "../../infra/session.js";
import type { Backend } from "../../ports/backend.js";
import type { Git } from "../../ports/git.js";
import type { GitHub } from "../../ports/github.js";
import { Session } from "../../ports/session.js";
import { NoopSystemTelemetryLayer } from "../../ports/systemTelemetry.js";
import type { ResolvedCodeReviewConfig, ResolvedConfig } from "../../schemas/phaxConfig.js";
import { ProviderVariables, type ProviderVariablesValue } from "../../schemas/providerVariables.js";
import {
  type NextFor,
  noSteps,
  reject,
  strip,
  withoutSteps,
  withSteps,
  Written,
} from "../commandLibrary/contract/index.js";
import {
  makeGlobalTelemetryJournalLayerOrNoop,
  makeProviderBackendLayer,
  makeRepoRootedFileSystemLayer,
} from "../commands/runLayers.js";
import { isSessionFailureError } from "../commands/sessionFailureOutput.js";
import { readReviewInstructions } from "../commands/bundledInstructions.js";
import {
  configured,
  exposeMessage,
  MessageFields,
  ownNext,
  problemText,
  usableHomeOf,
  ShortNameArg,
  writtenRecords,
  defineHomeCommand,
} from "./shared.js";
import {
  type ReviewConfigError,
  reviewConfigRefused,
  reviewFailed,
  type ReviewFailedError,
  type ReviewProviderUnreachableError,
  reviewSessionFailed,
  type ReviewSessionFailedError,
  routingUnread,
} from "./reviewErrors.js";

// ── What the review and publication commands share ──────────────────────────────

/** The run reference was refused: the resolver's sentence. */
export class ReviewRunRefError extends Data.TaggedError("ReviewRunRefError")<{
  readonly message: string;
}> {}

/** The run is not in review_open. */
export class ReviewNotOpenError extends Data.TaggedError("ReviewNotOpenError")<{
  readonly message: string;
  readonly qualifiedName: string;
  readonly crossProject: boolean;
}> {}

/** The fields of an error raised after the run was resolved. */
const TargetedFields = Schema.Struct({
  message: Schema.String,
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
});

/** An error's text: its sentence, after the `Target:` line of another project's run. */
function targeted(
  error: { readonly qualifiedName: string; readonly crossProject: boolean },
  sentence: string,
) {
  return error.crossProject ? { out: `Target: ${error.qualifiedName}`, err: sentence } : sentence;
}

/** The configuration of the invocation directory, its overlay read from `home`, or
 *  `ReviewConfigError`. */
export function reviewConfigured(
  home: UsableHome,
): Effect.Effect<ResolvedConfig, ReviewConfigError> {
  return configured(home).pipe(Effect.mapError(reviewConfigRefused));
}

/** A run reference resolved, or `ReviewRunRefError` with the resolver's sentence. */
export function reviewResolved(ref: string, config: ResolvedConfig, stateRoot: string) {
  const resolved = resolveRunRef(ref, config, stateRoot);
  return Result.isFailure(resolved)
    ? Effect.fail(new ReviewRunRefError({ message: resolved.failure.message }))
    : Effect.succeed(resolved.success);
}

/** The refusal of a run that is not in review_open, naming the command. */
export function notOpenSentence(
  name: string,
  command: string,
  info: { readonly runState: string },
): string {
  return (
    `Run "${name}" is in state "${info.runState}", not "review_open". ` +
    `The ${command} command only operates on runs in review_open state.`
  );
}

/** A review routing refused, before any session: `✗ <review> refused: <request> cannot run…`,
 *  then the refusal's lines, naming the providers.json of `home`. */
function reviewRefusal(review: string, refusal: RoutingRefusal, home: UsableHome): string {
  const { message } = routingRefusedError(refusal, phaxHomeFile(home, "providers.json"));
  return message.replace(/^✗ /, `✗ ${review} refused: `);
}

/** The fields and sentences of the errors every one of these commands declares. */
export const reviewBaseExits = {
  ReviewConfigError: 1,
  ReviewRunRefError: 1,
  ReviewNotOpenError: 1,
  ReviewFailedError: 1,
} as const;

export const reviewBaseErrors = {
  ReviewConfigError: MessageFields,
  ReviewRunRefError: MessageFields,
  ReviewNotOpenError: TargetedFields,
  ReviewFailedError: TargetedFields,
} as const;

export const reviewBaseTexts = {
  ReviewConfigError: problemText,
  ReviewRunRefError: (error: ReviewRunRefError) => error.message,
  ReviewNotOpenError: (error: ReviewNotOpenError) => targeted(error, error.message),
  ReviewFailedError: (error: ReviewFailedError) => targeted(error, problemText(error)),
} as const;

export const reviewBaseNext = {
  ReviewConfigError: ownNext,
  ReviewRunRefError: noSteps,
  ReviewNotOpenError: noSteps,
  ReviewFailedError: ownNext,
} as const;

/** A review session that failed: the lines a person reads on stderr (the failure, the session, the
 *  files to read, the retry), and the run it concerns. */
const SessionFailureFields = Schema.Struct({
  message: Schema.String,
  lines: Schema.Array(Schema.String),
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
});

const sessionExits = { ReviewSessionFailedError: 1, ReviewProviderUnreachableError: 14 } as const;

const sessionErrors = {
  ReviewSessionFailedError: SessionFailureFields,
  ReviewProviderUnreachableError: SessionFailureFields,
} as const;

const sessionTexts = {
  ReviewSessionFailedError: (error: ReviewSessionFailedError) =>
    targeted(error, error.lines.join("\n")),
  ReviewProviderUnreachableError: (error: ReviewProviderUnreachableError) =>
    targeted(error, problemText(error)),
} as const;

const sessionNext = {
  ReviewSessionFailedError: noSteps,
  ReviewProviderUnreachableError: ownNext,
} as const;

/** The lines of text a render writes: the `Target:` line of another project's run, then these. */
const withTarget = (
  value: { readonly qualifiedName: string; readonly crossProject: boolean },
  lines: ReadonlyArray<string>,
): string => (value.crossProject ? [`Target: ${value.qualifiedName}`, ...lines] : lines).join("\n");

const nullable = <S extends Schema.Top>(schema: S) => Schema.NullOr(schema);

// ── review-handoff ──────────────────────────────────────────────────────────────

const ReviewHandoffOutput = Schema.Struct({
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
  reviewHandoff: Schema.String,
  written: Schema.Array(Written),
});

export function makeReviewHandoffCommand() {
  return defineHomeCommand({
    name: "review-handoff",
    summary: "Regenerate review-handoff.md and global file reconciliation for a review_open run",
    input: {
      args: reject(Schema.Tuple([ShortNameArg])),
      flags: reject(
        Schema.Struct({
          allowPartial: Schema.optionalKey(
            Schema.Boolean.annotate({
              description: "Generate a partial document when some phase artifacts are missing",
            }),
          ),
        }),
      ),
    },
    output: reject(ReviewHandoffOutput),
    answers: withoutSteps("It rewrites a file."),
    run: ({ input, preflight }) =>
      Effect.gen(function* () {
        const home = yield* usableHomeOf(preflight, "review-handoff");
        const config = yield* reviewConfigured(home);
        const { namespace, shortName, info, crossProject } = yield* reviewResolved(
          input.args[0],
          config,
          config.stateRoot,
        );
        const qualifiedName = runKey(namespace, shortName);
        if (info.runState !== "review_open") {
          return yield* Effect.fail(
            new ReviewNotOpenError({
              message: notOpenSentence(qualifiedName, "review-handoff", info),
              qualifiedName,
              crossProject,
            }),
          );
        }
        const layer = Layer.mergeAll(
          makeRepoRootedFileSystemLayer(config),
          makeGlobalTelemetryJournalLayerOrNoop(home),
        );
        const generated = yield* generateReviewHandoff(info, {
          allowPartial: input.flags.allowPartial ?? false,
        }).pipe(
          Effect.provide(layer),
          Effect.mapError((error) =>
            reviewFailed(
              { qualifiedName, crossProject },
              error instanceof RunFileNewerError
                ? error.message
                : error instanceof ReviewHandoffArtifactMissingError
                  ? `artifacts are missing for phases ${error.missingPhases.join(", ")}\n` +
                    "help: pass `--allow-partial` to generate a partial document"
                  : `the review handoff could not be generated: ${error.message}`,
            ),
          ),
        );
        return {
          qualifiedName,
          crossProject,
          reviewHandoff: `${info.runPath}/review-handoff.md`,
          written: yield* writtenRecords(generated.written, config.repoRoot),
        };
      }).pipe(Effect.mapError(exposeMessage)),
    exits: reviewBaseExits,
    errors: reviewBaseErrors,
    texts: reviewBaseTexts,
    // The one remedy of its failures is an option of the same command, `--allow-partial`.
    next: { ...reviewBaseNext, ReviewFailedError: noSteps },
    render: (value) =>
      withTarget(value, [
        `Review handoff regenerated for run "${value.qualifiedName}". See ${value.reviewHandoff}`,
      ]),
  });
}

// ── review-compliance ───────────────────────────────────────────────────────────

/** Layers a test swaps for fakes; each defaults to the real adapter. */
export interface ReviewDeps {
  readonly backendLayer?: Layer.Layer<Backend>;
  readonly sessionLayer?: Layer.Layer<Session>;
  readonly gitLayer?: Layer.Layer<Git>;
  readonly githubLayer?: Layer.Layer<GitHub>;
}

/** The compliance review is off in phax.json, and the run's finish does not turn it on. */
class ReviewDisabledError extends Data.TaggedError("ReviewDisabledError")<{
  readonly message: string;
}> {}

const COMPLIANCE_DISABLED =
  "`review.compliance` is not enabled in `phax.json`\n" +
  'help: add a `"review": { "compliance": { "enabled": true } }` block to `phax.json` to use this command';

const ReviewComplianceOutput = Schema.Struct({
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
  verdict: Schema.String,
  review: Schema.String,
  notice: nullable(Schema.String),
  warnings: Schema.Array(Schema.String),
  written: Schema.Array(Written),
  next: Schema.Array(NextStep),
});

/** The states a compliance review ends in, each with the function that builds its steps. */
const reviewComplianceAnswers = withSteps([
  ["findings", findingsOpenSteps],
  ["no-finding", complianceWithoutFindingSteps],
]);

/** Where the project's review doctrine lives, from the repository root. */
const REVIEW_DOCTRINE_PATH = projectDoctrinePath("review");

/** The line that says which review doctrine a code review follows: information, never a warning. */
function reviewDoctrineLine(fact: CodeReviewDoctrineFact): string {
  if (fact.source === "project") {
    return `review doctrine: project, as of base ${fact.baseShort ?? "unknown"} (${REVIEW_DOCTRINE_PATH})`;
  }
  return fact.baseShort === null
    ? "review doctrine: default (the run base is unknown)"
    : "review doctrine: default";
}

/** The warnings about the review doctrine: the run changed it, or the base could not be read. */
function reviewDoctrineWarnings(fact: CodeReviewDoctrineFact): string[] {
  const warnings: string[] = [];
  if (!fact.baseReadable) {
    warnings.push(
      `! could not read ${REVIEW_DOCTRINE_PATH} at the run base ${fact.baseShort ?? "unknown"}; the review follows the default doctrine`,
    );
  }
  if (fact.changedByRun) {
    warnings.push(
      `! this run changed ${REVIEW_DOCTRINE_PATH}; the review follows ${
        fact.source === "project" ? "the base copy" : "the default doctrine"
      }`,
    );
  }
  return warnings;
}

/** The output port a review's use case writes through: its lines on stdout (said), its warnings
 *  on stderr (progress), as they happen. */
function outputOf(call: {
  readonly say: (text: string) => Effect.Effect<void>;
  readonly progress: (text: string) => Effect.Effect<void>;
}) {
  return {
    log: (text: string): void => Effect.runSync(call.say(text)),
    warn: (text: string): void => Effect.runSync(call.progress(text)),
    error: (text: string): void => Effect.runSync(call.progress(text)),
  };
}

export function makeReviewComplianceCommand(deps: ReviewDeps = {}) {
  return defineHomeCommand({
    name: "review-compliance",
    summary: "Run a plan-compliance review for a review_open run and record its result",
    help: REVIEW_COMPLIANCE_HELP,
    topics: REVIEW_COMPLIANCE_TOPICS,
    examples: ["phax review-compliance usage-cli"],
    input: { args: reject(Schema.Tuple([ShortNameArg])), env: strip(ProviderVariables) },
    output: reject(ReviewComplianceOutput),
    answers: reviewComplianceAnswers,
    run: ({ input, program, say, progress, preflight, nextFor }) =>
      Effect.gen(function* () {
        const home = yield* usableHomeOf(preflight, "review-compliance");
        const config = yield* reviewConfigured(home);
        const { namespace, shortName, info, crossProject } = yield* reviewResolved(
          input.args[0],
          config,
          effectiveStateRoot(config, home),
        );
        // On for the project, or for this run by its finish: a review the finish turned on that
        // failed at the run's end is run again here.
        const complianceReview = {
          ...config.complianceReview,
          enabled: config.complianceReview.enabled || info.finish?.complianceReview.value === true,
        };
        if (!complianceReview.enabled) {
          return yield* Effect.fail(new ReviewDisabledError({ message: COMPLIANCE_DISABLED }));
        }
        const qualifiedName = runKey(namespace, shortName);
        const target = { qualifiedName, crossProject };
        const fail = (problem: string, again?: RunnableStep) =>
          Effect.fail(reviewFailed(target, problem, again));
        if (info.runState !== "review_open") {
          return yield* Effect.fail(
            new ReviewNotOpenError({
              message: notOpenSentence(shortName, "review-compliance", info),
              qualifiedName,
              crossProject,
            }),
          );
        }

        const routingResult = yield* Effect.result(
          Effect.all({
            routing: loadModelRouting(home),
            providerConfig: loadProviderConfig(home),
          }).pipe(Effect.provide(makeRepoRootedFileSystemLayer(config))),
        );
        if (Result.isFailure(routingResult)) {
          return yield* Effect.fail(routingUnread(target, routingResult.failure));
        }
        const { routing, providerConfig } = routingResult.success;
        const routed = resolveModel(
          { model: complianceReview.model, effort: complianceReview.effort },
          routing,
          providerConfig,
          securityFilterFor(
            resolveReviewSecurityPolicy({
              mode: config.security.profile,
              worktreePath: info.worktreePath,
              config: config.security,
            }),
          ),
        );
        if (routed.kind === "refused") {
          return yield* fail(reviewRefusal("compliance review", routed.refusal, home));
        }
        const resolution = routed.resolution;

        const layer = Layer.mergeAll(
          deps.backendLayer ?? makeProviderBackendLayer(providerConfig, input.env),
          makeRepoRootedFileSystemLayer(config),
          NoopSystemTelemetryLayer,
          deps.gitLayer ?? makeNodeGitLayer({ repoRoot: config.repoRoot }),
          deps.githubLayer ?? NodeGitHubLayer,
        );
        const verbose = program["verbose"];
        const result = yield* Effect.result(
          reviewComplianceAndRecord(
            info,
            complianceReview,
            resolution,
            { mode: config.security.profile, config: config.security },
            reviewRecordTargetFor({ config, namespace, info, crossProject, home }),
            {
              ...(typeof verbose === "boolean" ? { verbose } : {}),
              output: outputOf({ say, progress }),
            },
          ).pipe(Effect.provide(layer)),
        );
        if (Result.isFailure(result)) {
          return yield* fail(
            `the compliance review failed with an unexpected error: ${result.failure.message}`,
          );
        }

        const outcome = result.success;
        const review = outcome.review;
        // The run as the operator typed it: the run key when it belongs to another project. The
        // failure's step and the records warnings both name it.
        const retryRef = crossProject ? qualifiedName : shortName;
        const again = reviewAgainStep("compliance-review", retryRef);

        if (review.kind === "disabled") {
          return yield* Effect.fail(new ReviewDisabledError({ message: COMPLIANCE_DISABLED }));
        }
        if (review.kind === "failed") {
          if (review.sessionFailure != null) {
            const err = sessionFailureError(
              review.sessionFailure,
              review.sessionFailureFiles ?? { agentErrorLog: null, transcript: null },
            );
            if (isSessionFailureError(err)) {
              return yield* Effect.fail(
                reviewSessionFailed(
                  target,
                  err,
                  reviewWords("compliance-review", retryRef),
                  review.earlierReviewKept ? [`  ${COMPLIANCE_EARLIER_REVIEW_KEPT}`] : [],
                ),
              );
            }
          }
          return yield* fail(
            `the compliance review failed: ${complianceFailureReason(review.failureReason, review.earlierReviewKept)}`,
            again,
          );
        }

        return {
          qualifiedName,
          crossProject,
          verdict: String(review.review.verdict),
          review: review.mdArtifactPath,
          notice: reviewEntryNotice(outcome) ?? null,
          warnings: [...reviewEntryWarnings(outcome, "compliance-review", commandLine(again.argv))],
          written: yield* writtenRecords(
            [review.mdArtifactPath, review.jsonArtifactPath],
            config.repoRoot,
          ),
          next: reviewComplianceAnswers.steps(
            review.review.perPhase.some((phase) => phase.findings.length > 0)
              ? { findings: retryRef }
              : { "no-finding": retryRef },
            nextFor,
          ),
        };
      }).pipe(Effect.mapError(exposeMessage)),
    exits: { ...reviewBaseExits, ReviewDisabledError: 1, ...sessionExits },
    errors: { ...reviewBaseErrors, ReviewDisabledError: MessageFields, ...sessionErrors },
    texts: {
      ...reviewBaseTexts,
      ReviewDisabledError: (error: ReviewDisabledError) => error.message,
      ...sessionTexts,
    },
    next: { ...reviewBaseNext, ReviewDisabledError: noSteps, ...sessionNext },
    render: (value) =>
      withTarget(value, [
        `Verdict: ${value.verdict}`,
        `Compliance review: ${value.review}`,
        ...(value.notice === null ? [] : [value.notice]),
        ...(value.next.length === 0 ? [] : [stepList(value.next)]),
      ]),
    notes: (value) => value.warnings.join("\n"),
  });
}

// ── review-code ─────────────────────────────────────────────────────────────────

const VALID_EFFORT_VALUES = ["low", "medium", "high"] as const;
type ValidEffort = (typeof VALID_EFFORT_VALUES)[number];

function isValidEffort(value: string): value is ValidEffort {
  return (VALID_EFFORT_VALUES as readonly string[]).includes(value);
}

/** `--effort` is not one of the allowed values. */
class ReviewEffortError extends Data.TaggedError("ReviewEffortError")<{
  readonly message: string;
}> {}

/** The project's review doctrine was refused at the run base, before any session: its sentence. */
class ReviewDoctrineRefusedError extends Data.TaggedError("ReviewDoctrineRefusedError")<{
  readonly message: string;
  readonly qualifiedName: string;
  readonly crossProject: boolean;
}> {}

/** The review session's process could not be started. */
class ReviewLaunchError extends Data.TaggedError("ReviewLaunchError")<{
  readonly message: string;
  readonly qualifiedName: string;
  readonly crossProject: boolean;
}> {}

const HeadlessOutput = Schema.Struct({
  kind: Schema.Literal("headless"),
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
  findings: Schema.Struct({ count: Schema.Number, summary: Schema.String }),
  findingsPath: Schema.String,
  notice: nullable(Schema.String),
  warnings: Schema.Array(Schema.String),
  written: Schema.Array(Written),
  next: Schema.Array(NextStep),
});

/** The process a handed-over session ran: what was started, where, and how it ended. */
const HandedOverOutput = Schema.Struct({
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
  executable: Schema.String,
  cwd: Schema.String,
  exit: Schema.Number,
});

const ReviewCodeOutput = Schema.Union([HeadlessOutput, HandedOverOutput]);
type ReviewCodeOutput = typeof ReviewCodeOutput.Type;

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(schema);

const ReviewCodeFlags = reject(
  Schema.Struct({
    newSession: optional(
      Schema.Boolean.annotate({
        description: "Start a fresh review session instead of resuming the existing one",
      }),
    ),
    model: optional(
      Schema.String.annotate({
        identifier: "model",
        description:
          "Override the model, including on resume (default: review.code.model, else claude-opus-5-6)",
      }),
    ),
    effort: optional(
      Schema.String.annotate({
        identifier: "effort",
        description:
          "Override the effort with low, medium or high, including on resume (default: review.code.effort, else high)",
      }),
    ),
    headless: optional(
      Schema.Boolean.annotate({
        description:
          "Run the review without a person, whether or not review.code.enabled is set, writing code-review.json and recording the session for review-code to resume",
      }),
    ),
  }),
);

/** The states a headless review ends in, each with the function that builds its steps. The
 *  interactive review reports none: phax does not read what its session found. */
const reviewCodeAnswers = withSteps([
  ["findings", reviewedWithFindingsSteps],
  ["no-finding", reviewedWithoutFindingSteps],
]);

interface HeadlessCall {
  /** The steps as the caller can run them. */
  readonly nextFor: NextFor;
  readonly config: ResolvedConfig;
  /** The call's phax home. */
  readonly home: UsableHome;
  readonly effectiveConfig: ResolvedCodeReviewConfig;
  readonly namespace: string;
  readonly info: RunReviewInfo;
  readonly qualifiedName: string;
  readonly retryRef: string;
  readonly crossProject: boolean;
  readonly say: (text: string) => Effect.Effect<void>;
  readonly progress: (text: string) => Effect.Effect<void>;
  /** The provider variables the command decoded, for the backend's store roots. */
  readonly providerVariables: ProviderVariablesValue;
}

function runHeadless(call: HeadlessCall, deps: ReviewDeps) {
  return Effect.gen(function* () {
    const { config, home, effectiveConfig, namespace, info, qualifiedName, retryRef } = call;
    const { crossProject } = call;
    const target = { qualifiedName, crossProject };
    const again = reviewAgainStep("code-review", retryRef);
    const fail = (problem: string, step?: RunnableStep) =>
      Effect.fail(reviewFailed(target, problem, step));

    const routingResult = yield* Effect.result(
      Effect.all({
        routing: loadModelRouting(home),
        providerConfig: loadProviderConfig(home),
      }).pipe(Effect.provide(makeRepoRootedFileSystemLayer(config))),
    );
    if (Result.isFailure(routingResult)) {
      return yield* Effect.fail(routingUnread(target, routingResult.failure));
    }
    const { routing, providerConfig } = routingResult.success;
    const routed = resolveModel(
      { model: effectiveConfig.model, effort: effectiveConfig.effort },
      routing,
      providerConfig,
      securityFilterFor(
        resolveReviewSecurityPolicy({
          mode: config.security.profile,
          worktreePath: info.worktreePath,
          config: config.security,
        }),
      ),
    );
    if (routed.kind === "refused") {
      return yield* fail(reviewRefusal("code review", routed.refusal, home));
    }
    const resolution = routed.resolution;

    const reviewed = yield* Effect.result(
      Effect.gen(function* () {
        const read = yield* readReviewInstructions();
        if (Result.isFailure(read)) return Result.fail(read.failure);
        return Result.succeed(
          yield* reviewCodeAndRecord(
            info,
            effectiveConfig,
            resolution,
            { mode: config.security.profile, config: config.security },
            reviewRecordTargetFor({ config, namespace, info, crossProject, home }),
            {
              reviewInstructions: read.success,
              nowIso: new Date().toISOString(),
              output: outputOf(call),
            },
          ),
        );
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            deps.backendLayer ?? makeProviderBackendLayer(providerConfig, call.providerVariables),
            makeRepoRootedFileSystemLayer(config),
            NoopSystemTelemetryLayer,
            deps.gitLayer ?? makeNodeGitLayer({ repoRoot: config.repoRoot }),
            deps.githubLayer ?? NodeGitHubLayer,
          ),
        ),
      ),
    );
    if (Result.isFailure(reviewed)) {
      return yield* fail(
        `the code review failed with an unexpected error: ${reviewed.failure.message}`,
      );
    }
    if (Result.isFailure(reviewed.success)) {
      return yield* fail(`the code review failed: ${reviewed.success.failure}`, again);
    }
    const outcome = reviewed.success.success;
    const review = outcome.review;
    if (review.kind === "doctrine-refused") {
      return yield* Effect.fail(
        new ReviewDoctrineRefusedError({
          message: `the code review was refused: ${review.message}`,
          qualifiedName,
          crossProject,
        }),
      );
    }
    if (review.kind === "failed") {
      if (review.sessionFailure != null) {
        const err = sessionFailureError(
          review.sessionFailure,
          review.sessionFailureFiles ?? { agentErrorLog: null, transcript: null },
        );
        return yield* Effect.fail(
          reviewSessionFailed(target, err, reviewWords("code-review", retryRef)),
        );
      }
      return yield* fail(`the code review failed: ${review.reason}`, again);
    }

    yield* call.say(reviewDoctrineLine(review.doctrineFact));
    const findings = review.review.findings;
    const answer: ReviewCodeOutput = {
      kind: "headless",
      qualifiedName,
      crossProject,
      findings: { count: findings.length, summary: describeFindingCounts(findings) },
      findingsPath: review.reviewPath,
      notice: reviewEntryNotice(outcome) ?? null,
      warnings: [
        ...reviewDoctrineWarnings(review.doctrineFact),
        ...reviewEntryWarnings(outcome, "code-review", commandLine(again.argv)),
      ],
      written: yield* writtenRecords([review.reviewPath, review.sessionPath], config.repoRoot),
      next: reviewCodeAnswers.steps(
        findings.length === 0
          ? { "no-finding": retryRef }
          : {
              findings: {
                run: retryRef,
                ids: findings.map(({ id }) => id),
                session: review.session,
              },
            },
        call.nextFor,
      ),
    };
    return answer;
  });
}

function runInteractive(
  call: HeadlessCall,
  flags: { readonly newSession?: boolean; readonly model?: string; readonly effort?: string },
  deps: ReviewDeps,
) {
  return Effect.gen(function* () {
    const { config, effectiveConfig, info, qualifiedName, crossProject } = call;
    const fail = (problem: string) =>
      Effect.fail(reviewFailed({ qualifiedName, crossProject }, problem));

    const prepared = yield* Effect.result(
      Effect.gen(function* () {
        const read = yield* readReviewInstructions();
        if (Result.isFailure(read)) {
          return { kind: "refused", message: read.failure } satisfies PrepareCodeReviewResult;
        }
        return yield* prepareCodeReviewSession(info, effectiveConfig, {
          newSession: flags.newSession ?? false,
          nowIso: new Date().toISOString(),
          ...(flags.model !== undefined ? { modelOverride: flags.model } : {}),
          ...(flags.effort !== undefined ? { effortOverride: flags.effort } : {}),
          reviewInstructions: read.success,
        });
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            makeRepoRootedFileSystemLayer(config),
            NoopSystemTelemetryLayer,
            deps.gitLayer ?? makeNodeGitLayer({ repoRoot: config.repoRoot }),
          ),
        ),
      ),
    );
    if (Result.isFailure(prepared)) {
      return yield* fail(
        `the review-code preparation failed with an unexpected error: ${prepared.failure.message}`,
      );
    }
    const result = prepared.success;
    if (result.kind === "doctrine-refused") {
      return yield* Effect.fail(
        new ReviewDoctrineRefusedError({
          message: `the code review was refused: ${result.message}`,
          qualifiedName,
          crossProject,
        }),
      );
    }
    if (result.kind === "unsupported" || result.kind === "refused") {
      return yield* fail(result.message);
    }

    const { invocation, mode } = result;
    // The render is empty: the lines of the session's start are said as it begins.
    if (crossProject) yield* call.say(`Target: ${qualifiedName}`);
    if (result.doctrine !== null) {
      yield* call.say(reviewDoctrineLine(result.doctrine));
      for (const line of reviewDoctrineWarnings(result.doctrine)) yield* call.say(line);
    } else {
      yield* call.say("review doctrine: the one this session started with");
    }
    yield* call.say(
      mode === "new"
        ? `Starting code review session in ${invocation.cwd}`
        : `Resuming code review session in ${invocation.cwd}`,
    );

    const exit = yield* Effect.result(
      Effect.gen(function* () {
        const session = yield* Session;
        return yield* session.resume({ ...invocation, env: {} });
      }).pipe(Effect.provide(deps.sessionLayer ?? makeNodeSessionLayer())),
    );
    if (Result.isFailure(exit)) {
      return yield* Effect.fail(
        new ReviewLaunchError({
          message: `${invocation.executable} could not be launched: ${exit.failure.message}`,
          qualifiedName,
          crossProject,
        }),
      );
    }
    const answer: ReviewCodeOutput = {
      qualifiedName,
      crossProject,
      executable: invocation.executable,
      cwd: invocation.cwd,
      exit: exit.success,
    };
    return answer;
  });
}

export function makeReviewCodeCommand(deps: ReviewDeps = {}) {
  return defineHomeCommand({
    name: "review-code",
    summary:
      "Open an interactive, pre-prompted code-review session for a review_open run, or run the review headless with --headless",
    help: REVIEW_CODE_HELP,
    topics: REVIEW_CODE_TOPICS,
    examples: ["phax review-code usage-cli", "phax review-code usage-cli --headless"],
    input: {
      args: reject(Schema.Tuple([ShortNameArg])),
      flags: ReviewCodeFlags,
      env: strip(ProviderVariables),
    },
    output: reject(ReviewCodeOutput),
    // The interactive review hands the terminal to a session; the headless one never waits.
    prompts: (input) => input.flags.headless !== true,
    unprompted: "pass --headless",
    answers: reviewCodeAnswers,
    run: ({ input, nextFor, say, progress, preflight }) =>
      Effect.gen(function* () {
        const home = yield* usableHomeOf(preflight, "review-code");
        const config = yield* reviewConfigured(home);
        const flags = input.flags;
        if (flags.effort !== undefined && !isValidEffort(flags.effort)) {
          return yield* Effect.fail(
            new ReviewEffortError({
              message: `\`--effort\` is \`${flags.effort}\`, but it takes one of ${VALID_EFFORT_VALUES.join(" | ")}`,
            }),
          );
        }
        const effectiveConfig: ResolvedCodeReviewConfig = {
          enabled: config.codeReview.enabled,
          model: flags.model ?? config.codeReview.model,
          effort:
            flags.effort !== undefined && isValidEffort(flags.effort)
              ? flags.effort
              : config.codeReview.effort,
        };
        const { namespace, shortName, info, crossProject } = yield* reviewResolved(
          input.args[0],
          config,
          effectiveStateRoot(config, home),
        );
        const qualifiedName = runKey(namespace, shortName);
        if (info.runState !== "review_open") {
          return yield* Effect.fail(
            new ReviewNotOpenError({
              message: notOpenSentence(shortName, "review-code", info),
              qualifiedName,
              crossProject,
            }),
          );
        }
        const call: HeadlessCall = {
          nextFor,
          config,
          home,
          effectiveConfig,
          namespace,
          info,
          qualifiedName,
          retryRef: crossProject ? qualifiedName : shortName,
          crossProject,
          say,
          progress,
          providerVariables: input.env,
        };
        return flags.headless === true
          ? yield* runHeadless(call, deps)
          : yield* runInteractive(call, flags, deps);
      }).pipe(Effect.mapError(exposeMessage)),
    exits: {
      ...reviewBaseExits,
      ReviewEffortError: 1,
      ReviewDoctrineRefusedError: 12,
      ReviewLaunchError: 1,
      ...sessionExits,
    },
    errors: {
      ...reviewBaseErrors,
      ReviewEffortError: MessageFields,
      ReviewDoctrineRefusedError: TargetedFields,
      ReviewLaunchError: TargetedFields,
      ...sessionErrors,
    },
    texts: {
      ...reviewBaseTexts,
      ReviewEffortError: (error: ReviewEffortError) => error.message,
      ReviewDoctrineRefusedError: (error: ReviewDoctrineRefusedError) =>
        targeted(error, error.message),
      ReviewLaunchError: (error: ReviewLaunchError) => targeted(error, error.message),
      ...sessionTexts,
    },
    next: {
      ...reviewBaseNext,
      ReviewEffortError: noSteps,
      ReviewDoctrineRefusedError: noSteps,
      ReviewLaunchError: noSteps,
      ...sessionNext,
    },
    render: (value) => {
      // The interactive review writes its lines as the session begins.
      if (!("kind" in value)) return "";
      return withTarget(value, [
        `Code review: ${value.findings.summary}`,
        `Findings: ${value.findingsPath}`,
        ...(value.notice === null ? [] : [value.notice]),
        ...(value.next.length === 0 ? [] : [helpLines(value.next)]),
      ]);
    },
    notes: (value) => ("kind" in value ? value.warnings.join("\n") : ""),
    // The session's exit is the command's; a headless review exits 0.
    handsOver: (value) => ("kind" in value ? 0 : value.exit),
  });
}

const REVIEW_COMPLIANCE_HELP =
  "phax review-compliance runs a plan-compliance review, which gives the AI agent the run's handoff artifacts and the original plan. The agent session is short-lived and read-only, so it writes no file, but it uses the network. On Claude Code its shell is limited to the read-only git prefixes log, diff, show, status, ls-files and blame, which run with your user's rights and without an OS sandbox. On Mistral Vibe, bash is allowlisted by prefix to the same commands, also without an OS sandbox. On Codex, the read-only OS sandbox blocks writes and the network but lets any reading command run.\n\nThe agent answers with a structured verdict in its final message, per phase, with two ledgers of unplanned changes and unmet promises. phax writes that answer as given to compliance-review.json in the run folder, and renders it to compliance-review.md beside it. When records are enabled, phax also commits the review entry to phax/records/v1 in the records of the run's own project, even when the run belongs to another project. It pushes the entry when records.autoPush is on.";

const REVIEW_COMPLIANCE_TOPICS = [
  {
    name: "retry",
    text: "A refused answer, one that does not match the schema or does not name every phase of the run exactly once, is asked once more in the same session (its transcript is compliance-review-retry.session.jsonl). A review refused twice, or whose session fails, writes neither file nor a records entry, leaves an earlier review as it was, and exits 1 (14 when the provider was unreachable: a network failure), naming the retry command.",
  },
];

const REVIEW_CODE_HELP =
  "phax review-code launches the AI agent in the run's worktree with the code-review prompt, and the developer takes over the session to investigate, discuss and apply fixes. The prompt carries the review contract and the review doctrine, which is .phax/doctrine/review.md as the run's base holds it, or phax's default doctrine. No phase can change it, because phax never reads it from the worktree, and the command warns when the run did. Running the command again resumes the existing session, while --new-session starts a fresh one.\n\nIt writes a code-review prompt file under the worktree's .phax-context/ and a session record under the run directory, and starts a long-lived interactive agent session. With --headless it starts a short-lived one, which writes code-review.json and code-review-session.json in the run folder, and may commit a code-review entry to phax/records/v1. Both use the network.";

const REVIEW_CODE_TOPICS = [
  {
    name: "headless",
    text: "--headless runs the review without a person, whether or not review.code.enabled is set, in a read-only session: its reading tools and read-only git (log, diff, show, status, ls-files, blame). The session answers with its final message; a session that changed the worktree has its changes put back and its answer refused. A refused answer, an empty one included, is asked once more in the same session (its transcript is code-review-retry.session.jsonl) before the review fails naming both refusals; a session that changed the worktree is never resumed. An accepted answer writes code-review.json and code-review-session.json in the run folder; when records are on, it commits the code-review entry, and pushes it when records.autoPush is on.\n\nIt prints the finding count, then the steps that fix the findings, which --json gives in next. There is one step per finding, and its phax finding fix command commits the fix and records it. The last step is phax review-code <run>, which reopens the review session. When phax cannot reopen a session of that provider, the step says how to resume it by hand instead. A review without findings has no step.\n\nWhen the review fails, the command exits 1 with the reason, and its next step runs the review again. It exits 14 when the failure is a network failure, because the provider could not be reached. In both cases code-review.json and code-review-session.json stay as they were.",
  },
  {
    name: "doctrine",
    text: "The review reads .phax/doctrine/review.md from the commit the run started from. When the file in that commit is empty, is not a regular file or cannot be read, phax refuses the review with exit 12 before any session starts, and it writes nothing. Changing the file in the working tree does not help that run, so commit a valid file, or delete it to follow phax's default doctrine, and start a new run from that commit. When phax cannot list the files of the commit at all, it cannot tell whether the project has a doctrine, so the review follows the default doctrine and the command warns.",
  },
  {
    name: "resuming",
    text: "It never touches a pull request. A later `phax review-code <run>` resumes that session on the provider that ran it. --new-session after a headless review starts a new interactive session that becomes the recorded review session and detaches it from code-review.json, which is left as it is.",
  },
];

/** The review commands as the program declares them: real adapters. */
export const reviewHandoffCommand = makeReviewHandoffCommand();
export const reviewComplianceCommand = makeReviewComplianceCommand();
export const reviewCodeCommand = makeReviewCodeCommand();
