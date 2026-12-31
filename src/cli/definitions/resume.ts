// `phax resume <short-name>` as the runner reads it. With --dry-run it writes where it would resume
// (said: stdout at once, note lines under --json) and answers its preview, taking no lock. With
// neither --dry-run nor --yes, a call that would resume is refused with exit 15 and a sentence
// naming both flags, before anything is said: it never waits on a person, so it declares no
// `prompts`. With --yes (or -y) it runs the run from its next pending phase as `phax run` does,
// the stop-closed lines said as they happen, and answers the outcome runOutcome.ts describes: a
// run in review, a stop (13) or a pause, whose code a verdict reads from it. A run already in
// review answers with an empty render and today's stderr lines as notes, whatever the flags, except
// a fix run, whose landing is owed: with --yes, resume retries only that landing under the run's
// lock (resumeLanding: no agent phase, no review, never held again) and answers it as `phax do`
// does, and without --yes or --dry-run it exits 15. A fix run whose resumed phase reaches review
// lands as `phax do` lands it. The retired --skip-oracle is refused by the runner with its
// sentence, before anything is read.
// `--verbose` and `--trace` are the program's options (q-local-trace-flags: drop-local).
//
// Where the run resumes, and whether it may, is the app's to decide (checkResume: the resume
// preflight, then the plan cleared again from its next phase), whatever the flags and before any
// lock: an unconfirmed call is refused with 15, and a preview answered, only once every check the
// resume would make has passed, each refusal keeping its code. The definition then prints the
// decision and with --yes hands the cleared plan to executePlan. It reads none of the run's files
// itself. The cleared resume also answers what the resume runs with (the recorded mode and
// priority, or the priority --provider-priority replaces it with): the definition prints, after the
// confirmation check, the unsafe banner for a run that recorded `unsafe` (stderr), its drift
// warnings (stderr) and a `security:` and a `provider priority:` line naming each source, answers
// both in the preview, and hands the mode and the priority owed to run-status.json to executePlan.
// Every resume command it names is the plain `phax resume <run> --yes`: the run keeps its priority.
import { join } from "node:path";
import { Data, Effect, Match, Result, type Layer } from "effect";
import * as Schema from "effect/Schema";
import { executePlan, type ExecutePlanResult } from "../../app/executePlan.js";
import { configSnapshotPath, writeConfigSnapshot } from "../../app/configSnapshot.js";
import {
  type DoHandoffAnswer,
  type DoHandoffUnreadableError,
  isDoRunFolder,
  readDoHandoffAnswer,
} from "../../app/doRun.js";
import { resumeLanding } from "../../app/landFixRun.js";
import { loadConfigFromMainCheckout } from "../../app/loadConfig.js";
import {
  recordResumedFinish,
  type ResumeConfigSource,
  resumeConfiguration,
} from "../../app/resume.js";
import { loadTelemetryConfig } from "../../app/loadTelemetryConfig.js";
import type { UsableHome } from "../../app/phaxHome.js";
import { finishSettingLines } from "../../app/dryRun.js";
import { withRunLock } from "../../app/lock.js";
import { leftOutReviewsToRun } from "../../app/reviewResult.js";
import { readOpenFindings, readProcessPlan } from "../../app/reviewWaits.js";
import { checkResume, isResumePreflightRefusal } from "../../app/resumeCheck.js";
import type { LocatedRun, ResumePreflightRefusal } from "../../app/resumePreflight.js";
import { decodeRunId, type RunId } from "../../domain/branded.js";
import { type Confirmation, confirmationOf } from "../../domain/confirmation.js";
import {
  AwaitingReviewStopError,
  ConfigSnapshotUnreadableError,
  ConfigValidationError,
  InvalidRunIdError,
  LegacyRunRefusedError,
  OlderConfigLayersError,
  RunsFromMissingError,
  PlanMdUnreadableError,
  StopCloseRefusedError,
} from "../../domain/errors.js";
import {
  type NonEmptyArray,
  parseProviderPriority,
} from "../../domain/routing/priorityOverride.js";
import type { ResumeRecorded } from "../../domain/resumeRecorded.js";
import type { ProviderId } from "../../domain/routing/types.js";
import type { ReviewFindings } from "../../domain/nextSteps/findingSteps.js";
import { stepRef } from "../../domain/nextSteps/runRef.js";
import { runKey } from "../../domain/runRef.js";
import {
  closeRefusedSteps,
  leftOutReviewSteps,
  noPullRequestSteps,
  openFindingsSteps,
  type ProcessPlan,
  processPlanSteps,
  pullRequestSteps,
  resumePreviewSteps,
  stoppedSteps,
} from "../../domain/whatsNext.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { NodeGitHubLayer } from "../../infra/github.js";
import { makeNodeLockLayer } from "../../infra/lock.js";
import { NodeShellLayer } from "../../infra/shell.js";
import type { Backend } from "../../ports/backend.js";
import type { FileSystem } from "../../ports/fs.js";
import type { GitHub } from "../../ports/github.js";
import type { Shell } from "../../ports/shell.js";
import { NoopSystemTelemetryLayer } from "../../ports/systemTelemetry.js";
import { ProviderVariables, type ProviderVariablesValue } from "../../schemas/providerVariables.js";
import type { ResolvedConfig } from "../../schemas/phaxConfig.js";
import {
  AliasAnnotationId,
  type NextFor,
  noSteps,
  reject,
  strip,
  withSteps,
} from "../commandLibrary/contract/index.js";
import { readReviewInstructionsForRun } from "../commands/bundledInstructions.js";
import {
  buildSystemTelemetryLayer,
  makeRepoRootedFileSystemLayer,
  provideRunLayers,
} from "../commands/runLayers.js";
import { retryStep, splitFollowUps } from "../commands/sessionFailureOutput.js";
import { renderStopClosed } from "../commands/stopOutput.js";
import { readPackageVersion } from "../commands/usage.js";
import { clearRunInterruptContext, setRunInterruptContext } from "../interruptHandler.js";
import { UNSAFE_BANNER } from "../unsafeBanner.js";
import {
  alreadyInReviewOutcome,
  causeRefusal,
  closeRefusedPause,
  completionsValue,
  configRefusal,
  fixLandingAnswer,
  fixLandingStates,
  outcomeNotes,
  outputPortOf,
  pausedStates,
  pauseOf,
  plannedNoChangeFailure,
  renderOutcome,
  reviewOutcome,
  leftOutState,
  reviewStates,
  routingRefusal,
  RunAnswer,
  type RunCommandError,
  runError,
  runErrors,
  runExits,
  runFailure,
  runNext,
  runTexts,
  runVerdicts,
  stoppedOutcome,
} from "./runOutcome.js";
import {
  type ConfirmationRequiredError,
  confirmationErrors,
  confirmationExits,
  confirmationNext,
  confirmationRequired,
  confirmationTexts,
  exposeMessage,
  legacyRunErrors,
  legacyRunExits,
  legacyRunNext,
  legacyRunTexts,
  usableHomeOf,
  ShortNameArg,
  defineHomeCommand,
} from "./shared.js";

/** Layers a test swaps for fakes; each defaults to the real adapter. */
export interface ResumeDeps {
  readonly backendLayer?: Layer.Layer<Backend>;
  readonly githubLayer?: Layer.Layer<GitHub>;
  readonly shellLayer?: Layer.Layer<Shell>;
}

const SKIP_ORACLE_RETIRED = "--skip-oracle is no longer read: write --skip-acceptance";

const ResumeFlags = reject(
  Schema.Struct({
    dryRun: Schema.optionalKey(Schema.Boolean).annotateKey({
      description: "Print where the run would resume, and change nothing",
    }),
    yes: Schema.optionalKey(Schema.Boolean).annotateKey({
      description: "Resume the run. Without --yes or --dry-run, a call that would resume exits 15",
      [AliasAnnotationId]: "y",
    }),
    providerPriority: Schema.optionalKey(
      Schema.String.annotate({
        identifier: "list",
        description:
          "Override the comma-separated provider priority, such as mistral-vibe,claude-code",
      }),
    ),
    skipAcceptance: Schema.optionalKey(
      Schema.Boolean.annotate({
        description:
          "Skip the acceptance step of the phase this resume restarts at, but still run its configured gate",
      }),
    ),
    reloadConfig: Schema.optionalKey(
      Schema.Boolean.annotate({
        description:
          "Read phax.json and phax.local.json from the main checkout again and replace the run's configuration snapshot",
      }),
    ),
  }),
);

/** The states a resume's answer ends in, each with the function that builds its steps. */
const resumeAnswers = withSteps([
  ["dry-run", resumePreviewSteps],
  ["already-in-review/findings", openFindingsSteps],
  ["already-in-review/no-pull-request", noPullRequestSteps],
  ["already-in-review/pull-request", pullRequestSteps],
  ["already-in-review/left-out", leftOutReviewSteps],
  ["already-in-review/process-plan", processPlanSteps],
  ...pausedStates,
  ["paused:close-refused", closeRefusedSteps],
  ["stopped", stoppedSteps],
  ...reviewStates,
  leftOutState,
  ["review_open/process-plan", processPlanSteps],
  ...fixLandingStates,
]);

interface ResumeCall {
  /** The steps as the caller can run them. */
  readonly nextFor: NextFor;
  readonly runRefArg: string;
  /** What the call does once the run is resumable: preview, resume, or refuse (exit 15). */
  readonly confirmation: Confirmation;
  readonly providerPriority: string | undefined;
  readonly skipAcceptance: boolean;
  readonly reloadConfig: boolean;
  readonly verbose: boolean;
  readonly trace: boolean;
  readonly say: (text: string) => Effect.Effect<void>;
  readonly progress: (text: string) => Effect.Effect<void>;
  /** The call's phax home, as the program preflight checked it. */
  readonly home: UsableHome;
  /** The provider variables the command decoded, for the backend's store roots. */
  readonly providerVariables: ProviderVariablesValue;
}

/** A refusal before the run starts: its code and its lines. */
const refuse = (code: number, lines: string | ReadonlyArray<string>) =>
  Effect.fail(runError(code, lines));

/** The snapshot or the finish a cleared resume writes under the run lock could not be written:
 *  what the command answers. */
class ClearedWriteRefused extends Data.TaggedError("ClearedWriteRefused")<{
  readonly refusal: RunCommandError | LegacyRunRefusedError;
}> {}

/** The line naming the configuration the resume runs with. */
function configurationLine(source: ResumeConfigSource): string {
  if (source.kind === "snapshot") return `configuration: the run's snapshot of ${source.takenAt}`;
  if (source.kind === "taken-now") {
    return "configuration: the run had no snapshot; taken now from the main checkout";
  }
  const files =
    source.localOverlay === null ? source.project : `${source.project} and ${source.localOverlay}`;
  return `configuration reloaded from ${files} (${source.changed ? "changed" : "unchanged"})`;
}

/** A provider priority as the resume's lines write it. */
const providerList = (providers: ReadonlyArray<ProviderId>): string => providers.join(" → ");

/** The warnings (stderr) a resume prints about drift: the recorded value is kept. The mode's
 *  names the file that now sets the profile, or the configuration when none does (the default). */
function driftWarnings(recorded: ResumeRecorded): ReadonlyArray<string> {
  const { modeDrift, priorityDrift } = recorded;
  return [
    ...(modeDrift === null
      ? []
      : [
          `Warning: ${modeDrift.file ?? "the configuration"} now says security.profile "${modeDrift.current}"; this run keeps "${modeDrift.recorded}", the mode it started with. Start a new run to change it.`,
        ]),
    ...(priorityDrift === null
      ? []
      : [
          `Warning: model-routing.json now says providerPriority ${providerList(priorityDrift.current)}; this run keeps ${providerList(priorityDrift.recorded)}, the priority it started with. Start a new run to change it.`,
        ]),
  ];
}

/** Where a recorded value came from, as the resume's lines name it. */
const SECURITY_SOURCE_TEXT = {
  flag: "--security",
  config: "phax.json security.profile",
} as const;
const PRIORITY_SOURCE_TEXT = {
  flag: "--provider-priority",
  "model-routing": "model-routing.json",
} as const;

/**
 * The lines naming the mode and priority the resume runs with, each with its source. The mode is
 * recorded at start and never changes; the priority is the one recorded for this run, at start or
 * by an earlier resume's --provider-priority. A priority the resume's --provider-priority replaces
 * is named by its own line, which says what it replaces.
 */
function recordedLines(recorded: ResumeRecorded): ReadonlyArray<string> {
  const { security, providerPriority, priorityReplaced } = recorded;
  return [
    `security: ${security.mode} (recorded at start, from ${SECURITY_SOURCE_TEXT[security.source]})`,
    priorityReplaced === null
      ? `provider priority: ${providerList(providerPriority.providers)} (recorded for this run, from ${PRIORITY_SOURCE_TEXT[providerPriority.source]})`
      : `provider priority: ${providerList(priorityReplaced.given)} (from --provider-priority, replaces ${providerList(priorityReplaced.replaced)} recorded for this run)`,
  ];
}

/** The exit of each resume preflight refusal, as `phax resume` refused it before the move: 1 for
 *  a run that cannot be resumed as asked, 2 for a run whose files or recorded profile are invalid. */
function resumeRefusalExit(refusal: ResumePreflightRefusal): 1 | 2 {
  return Match.valueTags(refusal, {
    RunRefUnresolvedError: () => 1 as const,
    RunStatusUnreadableError: () => 2 as const,
    // A run an earlier phax started: answered as its own tagged refusal before this is read.
    LegacyRunRefusedError: () => 2 as const,
    RunPhasesUnreadableError: () => 2 as const,
    ResumeRefusedError: () => 1 as const,
    RunPlanUnloadableError: () => 2 as const,
    RecordedGateProfileMissingError: () => 2 as const,
    RecordedGateProfileUndefinedError: () => 2 as const,
    FinishDroppedOnReloadError: () => 2 as const,
    SkipAcceptanceRefusedError: () => 1 as const,
  });
}

/** Where the plan of a linked run lives, read from the repository of `config`. */
const processPlanOfRun = (
  call: Pick<ResumeCall, "progress">,
  config: ResolvedConfig,
  planRepoRelPath: string | undefined,
): Effect.Effect<ProcessPlan | undefined> =>
  readProcessPlan(config.repoRoot, planRepoRelPath, call.progress).pipe(
    Effect.provide(makeRepoRootedFileSystemLayer(config)),
    Effect.provide(makeNodeGitLayer()),
  );

/** The open code-review findings of a run in review, read with `config`. */
const openFindingsOfRun = (
  call: Pick<ResumeCall, "progress" | "runRefArg" | "home">,
  config: ResolvedConfig,
  runPath: string,
): Effect.Effect<ReviewFindings | undefined> =>
  readOpenFindings({ ref: call.runRefArg, runPath, config, home: call.home }, call.progress).pipe(
    Effect.provide(makeRepoRootedFileSystemLayer(config)),
    Effect.provide(makeNodeGitLayer()),
  );

/** The steps of the resume's answers, as `resumeAnswers` builds them. */
type ResumeSteps = (
  states: Parameters<typeof resumeAnswers.steps>[0],
) => ReturnType<typeof resumeAnswers.steps>;

/**
 * The landing of a fix run in review, retried under its run lock: the answer of its landing, or
 * null when the run, read again under the lock, owes none (it resumes as any run in review). Its
 * layers are the run's, without a backend: no agent runs.
 */
function landOnResume(
  call: ResumeCall,
  deps: ResumeDeps,
  run: {
    readonly config: ResolvedConfig;
    readonly located: LocatedRun;
    readonly retry: ReturnType<typeof retryStep>;
    readonly telemetryEnabled: boolean;
    readonly steps: ResumeSteps;
  },
): Effect.Effect<RunAnswer | null, RunCommandError> {
  return Effect.gen(function* () {
    const { config, located } = run;
    const { namespace, shortName, qualifiedName, crossProject, runPath } = located;
    const out = outputPortOf(call);
    const runRef = stepRef(located);
    // The run's spans carry its short name as the run id, as the resumed phase's do.
    const telemetryRun = decodeRunId(shortName);
    const telemetryLayer =
      run.telemetryEnabled && Result.isSuccess(telemetryRun)
        ? buildSystemTelemetryLayer(
            { verbose: call.verbose, trace: call.trace },
            join(runPath, "semantic.jsonl"),
            out,
            telemetryRun.success,
          )
        : NoopSystemTelemetryLayer;
    const resumed = yield* Effect.result(
      withRunLock(
        runKey(namespace, shortName),
        resumeLanding({
          runFolder: runPath,
          config,
          home: call.home,
          reachedReview: null,
          output: out,
        }),
      ).pipe(
        Effect.provide(makeRepoRootedFileSystemLayer(config)),
        Effect.provide(makeNodeGitLayer({ repoRoot: config.repoRoot })),
        Effect.provide(deps.githubLayer ?? NodeGitHubLayer),
        Effect.provide(deps.shellLayer ?? NodeShellLayer),
        Effect.provide(makeNodeLockLayer(config.stateRoot)),
        Effect.provide(telemetryLayer),
      ),
    );
    if (Result.isFailure(resumed)) {
      const ridden = splitFollowUps(resumed.failure);
      return yield* Effect.fail(
        runFailure(ridden.cause, ridden, {
          prefix: "phax resume failed",
          retry: run.retry,
          shortName,
          caller: { runRef },
        }),
      );
    }
    if (resumed.success.kind === "not-a-landing") return null;
    const outcome = yield* fixLandingAnswer(
      resumed.success.landing,
      { fixRun: runRef, runFolder: runPath, say: call.say },
      run.steps,
    );
    const answer: RunAnswer = { qualifiedName, crossProject, outcome };
    return answer;
  });
}

function runResumeCommand(
  call: ResumeCall,
  deps: ResumeDeps,
): Effect.Effect<RunAnswer, RunCommandError | ConfirmationRequiredError | LegacyRunRefusedError> {
  return Effect.gen(function* () {
    const out = outputPortOf(call);
    const { home } = call;
    // The main checkout's configuration only locates the run (its state root and namespace),
    // and is what --reload-config takes; the run's configuration is its snapshot's.
    const mainResult = loadConfigFromMainCheckout(process.cwd(), home);
    if (Result.isFailure(mainResult)) {
      // A main checkout in the 0.47 shape exits 2, as every configuration-loading command does.
      const refusedConfig = mainResult.failure;
      const exit = refusedConfig instanceof OlderConfigLayersError ? 2 : 1;
      return yield* Effect.fail(configRefusal(exit, refusedConfig));
    }
    const main = mainResult.success;
    const { stateRoot } = main.config;

    const telemetryConfigResult = loadTelemetryConfig(home);
    if (Result.isFailure(telemetryConfigResult)) {
      return yield* Effect.fail(configRefusal(1, telemetryConfigResult.failure));
    }
    const telemetryEnabled = telemetryConfigResult.success.enabled;

    let priorityOverride: NonEmptyArray<ProviderId> | undefined;
    if (call.providerPriority !== undefined) {
      const parsed = parseProviderPriority(call.providerPriority);
      if (!parsed.ok) return yield* refuse(1, parsed.error);
      priorityOverride = parsed.value;
    }

    // The run's files are read under the state root, an absolute path the repo-rooted view
    // passes through unchanged.
    const fileSystemLayer = makeRepoRootedFileSystemLayer(main.config);
    const configurationResult = yield* Effect.result(
      resumeConfiguration({
        runRef: call.runRefArg,
        main,
        home,
        reload: call.reloadConfig,
        now: new Date().toISOString(),
      }).pipe(Effect.provide(fileSystemLayer)),
    );
    if (Result.isFailure(configurationResult)) {
      const err = configurationResult.failure;
      if (err instanceof ConfigSnapshotUnreadableError) {
        return yield* Effect.fail(causeRefusal(err, { runRef: call.runRefArg }, "", 2));
      }
      if (err instanceof ConfigValidationError) return yield* Effect.fail(configRefusal(1, err));
      return yield* refuse(1, err.message);
    }
    const configuration = configurationResult.success;
    const { config } = configuration;

    // The invoked command, as a failure outside a pause names it for a retry. It never repeats
    // --provider-priority: the run remembers its priority, so the plain resume keeps it.
    const retry = retryStep(
      [
        "resume",
        call.runRefArg,
        "--yes",
        ...(call.skipAcceptance ? ["--skip-acceptance"] : []),
        ...(call.reloadConfig ? ["--reload-config"] : []),
      ],
      call.skipAcceptance ? "operator" : "none",
    );

    // Every check the resume makes, before the confirmation is read and before any lock: the
    // configuration may have changed since the run started. A routing configuration that does
    // not load is refused as `phax run` refuses it; every other refusal reads as it did when
    // executePlan ran the shared set itself.
    const checkedResult = yield* Effect.result(
      checkResume(
        {
          runRef: call.runRefArg,
          config: main.config,
          runConfig: config,
          reloaded: call.reloadConfig,
          stateRoot,
          skipAcceptance: call.skipAcceptance,
        },
        {
          home,
          config,
          configProfile: configuration.profile,
          priorityOverride,
          workspaceId: undefined,
        },
      ).pipe(
        Effect.provide(fileSystemLayer),
        Effect.provide(deps.shellLayer ?? NodeShellLayer),
        Effect.provide(makeNodeGitLayer()),
      ),
    );
    if (Result.isFailure(checkedResult)) {
      const err = checkedResult.failure;
      // A run an earlier phax started keeps its own refusal, as reset-phase and archive answer
      // it: exit 2, its sentence, and under --json its run, stamp and release.
      if (err instanceof LegacyRunRefusedError) return yield* Effect.fail(exposeMessage(err));
      if (isResumePreflightRefusal(err)) {
        return yield* Effect.fail(
          causeRefusal(err, { runRef: call.runRefArg }, "", resumeRefusalExit(err)),
        );
      }
      if (err instanceof ConfigValidationError) return yield* Effect.fail(routingRefusal(err));
      if (
        err instanceof PlanMdUnreadableError ||
        err instanceof InvalidRunIdError ||
        err instanceof RunsFromMissingError
      ) {
        return yield* refuse(2, err.message);
      }
      return yield* Effect.fail(
        // No lock is held yet, so no refusal here names a lock holder.
        runFailure(
          err,
          { followUps: [], problems: [], next: [] },
          { prefix: "phax resume failed", retry, shortName: call.runRefArg },
        ),
      );
    }
    const checked = checkedResult.success;
    const steps = (states: Parameters<typeof resumeAnswers.steps>[0]) =>
      resumeAnswers.steps(states, call.nextFor);

    if (checked.kind === "in-review") {
      const { located, runStatus } = checked;
      // A fix run in review owes its landing: resume retries only that, under the run's lock, with
      // no agent phase and no review. Any other run in review answers as it always has.
      if (runStatus.fix !== null && call.confirmation !== "dry-run") {
        if (call.confirmation === "required") {
          return yield* Effect.fail(
            confirmationRequired(
              "resume",
              `land the fix run "${located.qualifiedName}" on ${runStatus.fix.root.qualifiedName}`,
            ),
          );
        }
        const landed = yield* landOnResume(call, deps, {
          config,
          located,
          retry,
          telemetryEnabled,
          steps,
        });
        if (landed !== null) return landed;
      }
      const answer: RunAnswer = {
        qualifiedName: located.qualifiedName,
        crossProject: located.crossProject,
        outcome: alreadyInReviewOutcome(
          stepRef(located),
          {
            message: checked.message,
            phaseCount: checked.completedPhaseCount,
            pullRequest: checked.pullRequestUrl,
          },
          {
            findings: yield* openFindingsOfRun(call, main.config, located.runPath),
            processPlan: yield* processPlanOfRun(call, config, runStatus.planRepoRelPath),
            leftOutReviews: yield* leftOutReviewsToRun(located.runPath, runStatus.finish).pipe(
              Effect.provide(fileSystemLayer),
            ),
          },
          steps,
        ),
      };
      return answer;
    }

    const { resumable } = checked;
    const { cleared, runId, recorded } = checked.cleared;
    const { namespace, shortName, crossProject, qualifiedName, runPath } = resumable.located;
    const { runStatus, decision, plan } = resumable;
    const runRef = stepRef(resumable.located);

    // An unconfirmed call that would resume is refused before anything is said, so stdout stays
    // empty and `--json` writes the one error line.
    if (call.confirmation === "required") {
      return yield* Effect.fail(
        confirmationRequired(
          "resume",
          `resume "${qualifiedName}" from phase ${decision.nextPhaseIndex + 1}: ${decision.nextPhaseId}`,
        ),
      );
    }
    // A resume that runs unsafe says so as `phax run` does, before anything else it prints.
    if (recorded.security.mode === "unsafe") yield* call.progress(UNSAFE_BANNER);
    for (const skippedId of decision.skippedPhaseIds) {
      yield* call.say(`  Skipping ${skippedId} (produced no changes).`);
    }
    yield* call.say(
      `Run "${qualifiedName}" (state: ${decision.fromState}) — would resume from phase ${decision.nextPhaseIndex + 1}: ${decision.nextPhaseId}`,
    );
    if (decision.owedStep === "handoff") {
      yield* call.say(
        `  Writing the missing handoff of ${decision.nextPhaseId} first (its handoff turn did not finish).`,
      );
    } else if (decision.owedStep === "post-handoff") {
      yield* call.say(
        `  Finishing ${decision.nextPhaseId} first: its handoff is in place, its record and cleanup did not run.`,
      );
    }
    if (call.skipAcceptance) {
      yield* call.say(
        `  Skipping the acceptance step of ${decision.nextPhaseId} (--skip-acceptance); its configured gate still runs.`,
      );
    }
    yield* call.say(configurationLine(configuration.source));
    // The resume runs with the recorded mode and priority: drift is warned, never followed.
    for (const warning of driftWarnings(recorded)) yield* call.progress(warning);
    for (const line of recordedLines(recorded)) yield* call.say(line);
    // A run under a finish names it; a run without one says nothing more. After a reload, only its
    // id was recorded at start: its settings are the reloaded ones, so each is shown.
    if (resumable.finish.id !== null) {
      if (resumable.finishToRecord === null) {
        yield* call.say(`finish: ${resumable.finish.id} (recorded at start)`);
      } else {
        yield* call.say(`finish: ${resumable.finish.id} (as the reloaded phax.json defines it)`);
        for (const line of finishSettingLines(resumable.finish)) yield* call.say(`  ${line}`);
      }
    }

    if (call.confirmation === "dry-run") {
      const answer: RunAnswer = {
        qualifiedName,
        crossProject,
        outcome: {
          kind: "preview",
          fromState: decision.fromState,
          nextPhaseId: decision.nextPhaseId,
          nextPhaseIndex: decision.nextPhaseIndex,
          skippedPhaseIds: [...decision.skippedPhaseIds],
          owedStep: decision.owedStep,
          skipAcceptance: call.skipAcceptance,
          security: { ...recorded.security },
          providerPriority: { ...recorded.providerPriority },
          // The options of the call: a reload and a priority shape the resume it previews.
          next: steps({
            "dry-run": {
              run: runRef,
              closesStop: decision.fromState === "awaiting_review",
              options: [
                ...(call.providerPriority === undefined
                  ? []
                  : ["--provider-priority", call.providerPriority]),
                ...(call.skipAcceptance ? ["--skip-acceptance"] : []),
                ...(call.reloadConfig ? ["--reload-config"] : []),
              ],
            },
          }),
        },
      };
      return answer;
    }

    // The resume is cleared: a snapshot taken now or reloaded replaces the run's, and the finish
    // a reload re-applied replaces the recorded one. Both are written under the run lock, so a
    // resume of a run another process holds writes neither.
    const writeCleared = Effect.gen(function* () {
      if (configuration.save !== null) {
        yield* writeConfigSnapshot(runPath, configuration.save).pipe(
          Effect.mapError(
            (err) =>
              new ClearedWriteRefused({
                refusal: runError(2, `Cannot write ${configSnapshotPath(runPath)}: ${err.message}`),
              }),
          ),
        );
      }
      if (resumable.finishToRecord !== null) {
        yield* recordResumedFinish(runPath, resumable.finishToRecord).pipe(
          Effect.mapError(
            (err) =>
              new ClearedWriteRefused({
                refusal:
                  err instanceof LegacyRunRefusedError
                    ? exposeMessage(err)
                    : runError(
                        2,
                        `Cannot write ${join(runPath, "run-status.json")}: ${err.message}`,
                      ),
              }),
          ),
        );
      }
    }).pipe(Effect.provide(fileSystemLayer));

    const telemetryLayer = telemetryEnabled
      ? buildSystemTelemetryLayer(
          { verbose: call.verbose, trace: call.trace },
          join(runPath, "semantic.jsonl"),
          out,
          shortName as unknown as RunId,
        )
      : NoopSystemTelemetryLayer;

    // A run folder holding do-task.json is a `phax do` run's: its commits keep the Run-Kind
    // trailer and its review answers the handoff. Any other is a plan's run.
    const isDoRun = yield* isDoRunFolder(runPath).pipe(Effect.provide(fileSystemLayer));

    const program = withRunLock(
      runKey(namespace, shortName),
      Effect.flatMap(
        // The code review of the finish the resume cleared with: recorded, or re-applied after a
        // reload, so a finish that turned the review on keeps it.
        Effect.andThen(
          writeCleared,
          readReviewInstructionsForRun(cleared.finish.codeReview.value, out),
        ),
        (reviewInstructions) =>
          executePlan({
            reviewInstructions,
            cleared,
            shortName,
            branch: plan.run.branch,
            namespace,
            config,
            home,
            runPath,
            runId,
            skipAcceptance: call.skipAcceptance,
            phaxVersion: readPackageVersion(),
            output: out,
            // Every session, fix turn, handoff turn and run-end review runs with the recorded
            // mode; `cleared.routing` already routes by the effective priority.
            securityMode: recorded.security.mode,
            priorityToRecord: recorded.priorityToRecord ?? undefined,
            // Skill edit consent is given only at `phax run`; resume inherits it.
            allowSkillEdits: runStatus.allowSkillEdits === true,
            verbose: call.verbose,
            // Re-supply the plan's repo-relative path recorded at run creation so the
            // final phase carries artifact completion on resume too (spec 27). Runs
            // created before this field, and loose plans, resume with completion
            // skipped (the field is absent).
            ...(runStatus.planRepoRelPath !== undefined
              ? { planRepoRelPath: runStatus.planRepoRelPath }
              : {}),
            ...(isDoRun ? { runKind: "do" as const } : {}),
            onStopClosed: (closed) => {
              for (const line of renderStopClosed(closed)) out.log(line);
            },
          }),
      ).pipe(
        Effect.flatMap(
          (
            execResult,
          ): Effect.Effect<
            { execResult: ExecutePlanResult; handoff: DoHandoffAnswer | undefined },
            DoHandoffUnreadableError,
            FileSystem
          > =>
            isDoRun
              ? Effect.map(readDoHandoffAnswer(runPath, execResult.finalPhaseId), (handoff) => ({
                  execResult,
                  handoff,
                }))
              : Effect.succeed({ execResult, handoff: undefined }),
        ),
        // A fix run the resume brought to review lands, under its lock still, as `phax do` lands
        // it: held on a bug of its own code review.
        Effect.flatMap((reviewed) =>
          isDoRun
            ? Effect.map(
                resumeLanding({
                  runFolder: runPath,
                  config,
                  home,
                  reachedReview: { finalPhaseId: reviewed.execResult.finalPhaseId },
                  output: out,
                }),
                (resumed) => ({
                  ...reviewed,
                  landing: resumed.kind === "landing" ? resumed.landing : null,
                }),
              )
            : Effect.succeed({ ...reviewed, landing: null }),
        ),
      ),
    );

    setRunInterruptContext(shortName, namespace, stateRoot, (text) => out.warn(text));
    const result = yield* Effect.result(
      provideRunLayers(
        program,
        config,
        telemetryLayer,
        cleared.providerConfig,
        call.providerVariables,
        deps,
        (line) => Effect.runSync(call.progress(line)),
      ),
    ).pipe(Effect.ensuring(Effect.sync(clearRunInterruptContext)));

    if (Result.isFailure(result)) {
      const ridden = splitFollowUps(result.failure);
      const err = ridden.cause;
      if (err instanceof ClearedWriteRefused) return yield* Effect.fail(err.refusal);
      if (err instanceof AwaitingReviewStopError) {
        const answer: RunAnswer = {
          qualifiedName,
          crossProject,
          outcome: stoppedOutcome(
            err,
            steps({ stopped: { commands: err.report.reviewStop.commands, runRef } }),
          ),
        };
        return answer;
      }
      const pauseContext = {
        qualifiedName,
        runRef,
        runFolder: runPath,
        limitVerb: "paused again",
        steps,
      };
      if (err instanceof StopCloseRefusedError) {
        const answer: RunAnswer = {
          qualifiedName,
          crossProject,
          outcome: closeRefusedPause(err, pauseContext),
        };
        return answer;
      }
      const pause = pauseOf(err, pauseContext);
      if (pause !== null) {
        const answer: RunAnswer = { qualifiedName, crossProject, outcome: pause };
        return answer;
      }
      const plannedNoChange = plannedNoChangeFailure(err, pauseContext, ridden);
      if (plannedNoChange !== null) return yield* Effect.fail(plannedNoChange);
      // A failure outside a pause (a stop's close, for one) keeps the
      // invoked command as its retry hint.
      return yield* Effect.fail(
        runFailure(err, ridden, {
          prefix: "phax resume failed",
          retry,
          shortName,
          caller: { runRef },
        }),
      );
    }

    const { execResult, handoff, landing } = result.success;
    if (landing !== null) {
      // A fix run answers how its landing ended, not its review.
      const outcome = yield* fixLandingAnswer(
        landing,
        { fixRun: runRef, runFolder: runPath, say: call.say },
        steps,
      );
      const answer: RunAnswer = { qualifiedName, crossProject, outcome };
      return answer;
    }
    const processPlan = yield* processPlanOfRun(call, config, runStatus.planRepoRelPath);
    const answer: RunAnswer = {
      qualifiedName,
      crossProject,
      outcome: reviewOutcome(
        runRef,
        {
          phaseCount: execResult.completedPhaseCount,
          pullRequest: execResult.prUrl ?? null,
          completions: completionsValue(execResult.artifactCompletions),
          finalReport: join(runPath, "final-report.md"),
          finish: cleared.finish,
          ...(handoff === undefined
            ? {}
            : { handoff: handoff.handoff, handoffGaps: handoff.handoffGaps }),
        },
        { findings: execResult.endReviewFindings, processPlan },
        steps,
      ),
    };
    return answer;
  });
}

const RESUME_HELP =
  "phax resume picks up a run at its next pending phase and re-enters the same execution loop as phax run. --dry-run prints where it would resume and exits 0 without changing anything, and --yes resumes. Without either flag, a call that would resume asks nothing, on a terminal or not, and exits 15 with a sentence that names both.\n\nIt creates worktrees, commits files and writes to ~/.phax/runs/.";

const RESUME_TOPICS = [
  {
    name: "handoff",
    text: "A committed phase whose handoff turn was cut short (a rate or usage limit) gets its handoff written first: resume runs that phase's handoff turn again, in its session and its worktree, then goes on. When that worktree is gone, or its session id, resume refuses with exit 1 and nothing changes; the message names the remedy: restore the worktree with git worktree prune then git worktree add <recorded worktree path> <phase branch> (git keeps a deleted worktree registered until it is pruned), or write <run folder>/<phase>/phase-handoff.json by hand as a phase-handoff document, then resume again. A handoff draft that still does not decode after its two corrective resumes pauses the run with exit 1 and reason handoff-refused, and prints the draft's findings: resume runs that phase's handoff turn again, with two corrective resumes again, keeping the draft when it still decodes and lists the phase's deviations. A run started by an earlier release keeps its Markdown handoffs: a committed phase whose phase-handoff.md holds the four sections that release asked for, and no phase-handoff.json, owes nothing, and the next phase's prompt carries that Markdown as written. After a handoff written by hand, resume finishes that phase with no agent turn: it collects its pulled briefs, writes its record and runs its cleanup, then goes on; when its worktree is gone too, the cleanup commands do not run (a warning names them: run them yourself if they free resources outside the worktree) and the phase is still cleaned up. The final message counts every phase of the run that committed, across resumes.",
  },
  {
    name: "preflight",
    text: 'A run whose phax-plan.json was written by an older phax, in an older shape, is refused with exit 2: finish it with the phax release that started it, or archive it with phax archive <run> --force and run its plan again.\n\nThe same preflight as phax run applies: a phase that departs from the owner\'s assignment bounds without an **Assignment reason:** line, or an invalid bound, refuses with exit 11 ("Assignment preflight failed"), and so does every error of the plan\'s acceptance phases: a malformed declaration, a broken pair, or an acceptance phase with no "acceptance" provider configured ("Acceptance preflight failed"). The preflight re-checks the current configuration, so a run whose "acceptance" block was removed since it started is refused too.',
  },
  {
    name: "acceptance",
    text: "A passing phase whose acceptance phase was skipped (it produced no changes, so it noted no commit) is refused before its agent runs, with exit 11: there are no acceptance tests to pass. When it is the phase the resume restarts at, it is refused before the resume changes anything, so the run is left as it was, still paused; reached later in the same invocation, it fails the run.\n\n--skip-acceptance applies only to the phase this resume restarts at, and only in this invocation. That phase's configured gate steps run and must pass, with the usual fix loop; its acceptance step does not run, and is recorded as skipped in its gate-attribution, so acceptance is then not among that phase's verified surfaces, nor the run's. At a phase that is neither an acceptance phase nor a passing phase, it is refused with exit 1 and nothing changes. On a run in awaiting_review it is refused with exit 1 too: at a stop in an acceptance pair because a close's authored step is never skipped (undo the acceptance-test-file correction or phax reset-phase the stop), and at a stop in no pair because that phase has no acceptance step. A committed acceptance phase is never reset, so a wrong acceptance test is corrected in the stopped phase (phax enter-phase <run> <phase>) and closed this way.",
  },
  {
    name: "review-close",
    text: "A run in awaiting_review (stopped at a declared interactive phase or a held one, exit 13) is closed by resume, which re-checks the preflight and then runs the gate first: a red gate returns the phase to the person (exit 4) and the run stays in awaiting_review. The handoff is the person's .phax-context/correction-handoff.md when it exists (four sections, checked before anything runs), otherwise the handoff a read-only closing turn writes from the diff of the corrections; a closing turn that edits the worktree exits 5, its edits set aside in the phase's refused-turn-NN/ folder and the worktree put back to the gated tree, and so does an answer still invalid after one corrective resume; a closing turn that could not reach the provider (a network failure) exits 14, its message recorded in review-stop.json, and the run stays in awaiting_review. At a declared stop phax then commits exactly the gated tree with an Interactive-Phase: trailer (an empty commit when nothing changed). At a held stop it leaves one review commit with a Held-Phase: trailer on top of the unchanged phase commit, or no commit when nothing changed, then writes the phase's record once, naming the phase commit. Either way it runs the cleanup and continues with the next phase in the same invocation, whose prompt carries the correction under ## Review corrections. A hold or a close interrupted before its cleanup is finished by the next resume: a held phase that committed but did not stop stops then, with no agent turn, and a close that landed its state but not its cleanup runs the cleanup (and writes the held phase's record, once). A close that changes an acceptance test file of the pair it sits in runs the acceptance provider's authored verdict as the last step of its gate, naming the stopped phase and judging the acceptance test files in the worktree's gated tree, before the close commits (the passing phase later judges the pair's latest commit that passed authored); a held passing phase is closed on its configured steps only and warns about each acceptance test file its corrections changed. A close reads the closer's identity from the main checkout's git configuration first (user.name and user.email); an unset identity refuses the close with exit 1 and the run stays in awaiting_review. It then copies the transcript of each recorded session (the builder, the first turns that answered and every --new-session session) into <run>/<phase>/interactive-transcripts/<session id>.jsonl, mode 0600, or records it as missing with a reason; a transcript never enters a commit or a record. It records the closer in the stop and writes the phase's record once, for a declared phase as well as a held one, naming the mode, cause, outcome, closer and sessions with their transcript digests; a record destination that refuses it pauses the run for a resume. A close also sets the stop section of the phase's security.json.\n\nA refused close puts the run back in awaiting_review with the reason in review-stop.json; an interrupt during a close does the same.",
  },
  {
    name: "configuration",
    text: "The run's configuration is the snapshot phax run saved in the run folder (config-snapshot.json): resume resolves it through the checks a phax.json gets and never reads a phax.json for it, so an edit to phax.json after the run started, in the main checkout or in any worktree, changes nothing for the run. The main checkout's phax.json is read only to find the state root and the run, and a main checkout whose configuration does not load is refused with exit 1. Resume prints `configuration: the run's snapshot of <time>`. A run started before the snapshot existed takes one from the main checkout, saved once the resume is cleared, and says so. --reload-config reads phax.json and phax.local.json from the main checkout again, prints `configuration reloaded from <phax.json> and <phax.local.json> (changed|unchanged)` (the local overlay named only when one was read), and once the resume is cleared replaces the snapshot, appending { at, changed } to its reloads. A reloaded configuration that no longer defines the run's gate profile is refused as resume refuses it (exit 2), and the snapshot stays.\n\nBefore it changes anything, resume checks the phase it restarts at against the configuration and the mode it runs with: a passing phase whose acceptance phase noted no commit, a phase entered fresh that no enabled provider serves, and a session its provider refuses to confine (a Vibe accept-edits.toml in VIBE_HOME, or Vibe config under a writable root security.filesystem.allowWrite adds) are each refused with the exit code the phase itself meets (11 for a confinement or a missing acceptance commit), and the run is left as it was: remove the cause, then resume again. A resumed fix session or handoff turn rewrites its phase's security.json with what it is given (a reloaded allowWrite path included), keeping the file's stop section.\n\nWith --yes, a phax home model-routing.json or providers.json that does not load is refused with exit 2 (Failed to load routing config: <reason>), as phax run refuses it, rather than resuming on the default routing.",
  },
];

export function makeResumeCommand(deps: ResumeDeps = {}) {
  return defineHomeCommand({
    name: "resume",
    summary: "Resume a run from its next pending phase",
    help: RESUME_HELP,
    topics: RESUME_TOPICS,
    examples: [
      "phax resume usage-cli --dry-run",
      "phax resume usage-cli --yes",
      "phax resume refunds --yes --skip-acceptance",
    ],
    input: {
      args: reject(Schema.Tuple([ShortNameArg])),
      flags: ResumeFlags,
      env: strip(ProviderVariables),
    },
    output: reject(RunAnswer),
    retiredOptions: { "skip-oracle": SKIP_ORACLE_RETIRED },
    answers: resumeAnswers,
    run: ({ input, program, nextFor, say, progress, preflight }) =>
      Effect.flatMap(usableHomeOf(preflight, "resume"), (home) =>
        runResumeCommand(
          {
            nextFor,
            runRefArg: input.args[0],
            confirmation: confirmationOf({
              dryRun: input.flags.dryRun === true,
              yes: input.flags.yes === true,
            }),
            providerPriority: input.flags.providerPriority,
            skipAcceptance: input.flags.skipAcceptance === true,
            reloadConfig: input.flags.reloadConfig === true,
            verbose: program["verbose"] === true,
            trace: program["trace"] === true,
            say,
            progress,
            home,
            providerVariables: input.env,
          },
          deps,
        ),
      ),
    exits: { ...runExits, ...confirmationExits, ...legacyRunExits },
    errors: { ...runErrors, ...confirmationErrors, ...legacyRunErrors },
    // resume checks no approval, so no refusal of its own lifts one.
    next: { ...runNext, ArtifactRefusedError: noSteps, ...confirmationNext, ...legacyRunNext },
    texts: { ...runTexts, ...confirmationTexts, ...legacyRunTexts },
    verdicts: runVerdicts,
    render: renderOutcome(false),
    notes: outcomeNotes,
  });
}

export const resumeRunCommand = makeResumeCommand();
