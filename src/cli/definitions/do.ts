// `phax do --task <file|->` and its shorthand `phax do "<intent>" --files <paths> --gate <profile>`
// as the runner reads them: one task, run as a one-phase run in its own worktree under the named
// gate profile, answered as `phax run` answers (runOutcome.ts), with a do dry run of its own. The
// do-task document on `--task` is read by the runner from the file named or from stdin and decoded
// before anything runs; the shorthand's `-` intent is read by the run through the Terminal port, as
// `phax handoff check -` reads its document. Every refusal before the run is named is a declared
// error: a refused call exits 64, an unknown gate profile or finish or an invalid security mode or
// priority 2, and the bound, a protected path or a run preflight refusal 11.
//
// The checks and the dry run are prepareDoTask's (src/app/prepareDoTask.ts); the run, named once
// every check passed, is doRun's (src/app/doRun.ts), which runs `phax run`'s path. Its pauses and
// stops are answered as `phax run` answers them, and its review with the phase's accepted handoff
// and its gaps.
import { join, resolve } from "node:path";
import { Data, Effect, Layer, Result } from "effect";
import * as Schema from "effect/Schema";
import { doRun } from "../../app/doRun.js";
import { loadConfigFromMainCheckout } from "../../app/loadConfig.js";
import { loadTelemetryConfig } from "../../app/loadTelemetryConfig.js";
import type { UsableHome } from "../../app/phaxHome.js";
import {
  DoConfigRefusedError,
  doPreflightHelp,
  DoPreflightRefusedError,
  type DoPrepareError,
  DoTaskRefusedError,
  type PreparedTask,
  prepareDoTask,
} from "../../app/prepareDoTask.js";
import {
  AwaitingReviewStopError,
  ConfigValidationError,
  FinishUndefinedError,
  problemTextOf,
  RecordsSyncRequiredError,
} from "../../domain/errors.js";
import { taskPreviewSteps } from "../../domain/whatsNext.js";
import { makeRootedNodeFileSystemLayer } from "../../infra/fs.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { makeNodeGitHubLayer } from "../../infra/github.js";
import { NodeShellLayer } from "../../infra/shell.js";
import { makeNodeTerminalLayer } from "../../infra/terminal.js";
import { NoopSystemTelemetryLayer } from "../../ports/systemTelemetry.js";
import { type DoTaskFile, DoTaskFileSchema } from "../../schemas/doTask.js";
import { ProviderVariables, type ProviderVariablesValue } from "../../schemas/providerVariables.js";
import {
  type NextFor,
  noSteps,
  reject,
  type StdinDocument,
  strip,
  withSteps,
} from "../commandLibrary/contract/index.js";
import { readReviewInstructionsForRun } from "../commands/bundledInstructions.js";
import {
  buildSystemTelemetryLayer,
  exitCodeForError,
  provideRunLayers,
} from "../commands/runLayers.js";
import { retryStep, splitFollowUps } from "../commands/sessionFailureOutput.js";
import { stopSteps } from "../commands/stopOutput.js";
import { readPackageVersion } from "../commands/usage.js";
import { clearRunInterruptContext, setRunInterruptContext } from "../interruptHandler.js";
import { UNSAFE_BANNER } from "../unsafeBanner.js";
import type { RunDeps } from "./run.js";
import {
  causeRefusal,
  completionsValue,
  configRefusal,
  fixLandedLines,
  fixLandingOutcome,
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
import { defineHomeCommand, exposeMessage, usableHomeOf } from "./shared.js";

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(schema);

/** The shorthand's intent: the task in one line, or `-` to read it on stdin. */
const IntentArg = Schema.NonEmptyString.annotate({
  identifier: "intent",
  description: "Give the task in words, or - for stdin",
});

/** `--task <file|->`: a do-task document, read by the runner from the file named or from stdin,
 *  and decoded before anything runs. */
const TaskStdin = reject(
  DoTaskFileSchema.annotate({
    identifier: "do-task",
    description: "Read the do-task document from this file, or - for stdin",
  }),
  { flag: "task", valueRequired: true },
);

const DoFlags = reject(
  Schema.Struct({
    files: optional(
      Schema.String.annotate({
        identifier: "paths",
        description: "Plan these comma-separated paths, edited if committed, else created",
      }),
    ),
    gate: optional(
      Schema.String.annotate({
        identifier: "profile",
        description: "Check the task with this profile of phax.json",
      }),
    ),
    model: optional(
      Schema.String.annotate({
        identifier: "model",
        description: "Run the task on this model, else the catalog default",
      }),
    ),
    effort: optional(
      Schema.String.annotate({
        identifier: "effort",
        description: "Run the task at this effort, else the catalog default",
      }),
    ),
    name: optional(
      Schema.String.annotate({
        identifier: "short-name",
        description: "Call the run this, else the title's first four words",
      }),
    ),
    by: optional(
      Schema.String.annotate({
        identifier: "requester",
        description: "Record who asks: operator or machine:<grant>",
      }),
    ),
    security: optional(
      Schema.String.annotate({
        identifier: "mode",
        description: "Override the configured security mode: secure, unsafe or isolated",
      }),
    ),
    providerPriority: optional(
      Schema.String.annotate({
        identifier: "list",
        description: "Override the comma-separated provider priority",
      }),
    ),
    allowDirty: optional(
      Schema.Boolean.annotate({ description: "Start even with a dirty working tree" }),
    ),
    finish: optional(
      Schema.String.annotate({
        identifier: "id",
        // As `--security` overrides the configured mode; the short help holds 300 words at most.
        description: "Override reviews and publication with this phax.json finish",
      }),
    ),
    dryRun: optional(
      Schema.Boolean.annotate({
        description: "Preview the run, creating nothing",
      }),
    ),
  }),
);

/** Exit 64: the call is refused before anything is read or checked against the project. */
class DoCallRefusedError extends Data.TaggedError("DoCallRefusedError")<{
  readonly message: string;
}> {}

type DoCommandError = RunCommandError | DoCallRefusedError;

type DoFlagValues = typeof DoFlags.contract.Type;

/** The states a do run's answer ends in, each with the function that builds its steps. */
const doAnswers = withSteps([
  ["dry-run", taskPreviewSteps],
  ...pausedStates,
  ...reviewStates,
  leftOutState,
  ...fixLandingStates,
]);

/** What the run reads of a call. */
interface DoInvocation {
  /** The steps as the caller can run them. */
  readonly nextFor: NextFor;
  readonly intent: string | undefined;
  readonly flags: DoFlagValues;
  /** `--task`'s document, decoded, and as read. */
  readonly task: DoTaskFile | undefined;
  readonly document: StdinDocument | undefined;
  readonly say: (text: string) => Effect.Effect<void>;
  readonly progress: (text: string) => Effect.Effect<void>;
  readonly home: UsableHome;
  readonly verbose: boolean;
  readonly trace: boolean;
  /** The provider variables the command decoded, for the backend's store roots. */
  readonly providerVariables: ProviderVariablesValue;
}

/** A refusal before the run is named, as the command declares it. */
function doError(err: DoPrepareError): DoCommandError {
  if (err instanceof DoTaskRefusedError) {
    return err.code === 64
      ? exposeMessage(new DoCallRefusedError({ message: err.lines.join("\n") }))
      : runError(err.code, err.lines, err.steps, err.problem);
  }
  if (err instanceof DoConfigRefusedError) return configRefusal(2, err.cause);
  if (err instanceof FinishUndefinedError) return causeRefusal(err, {}, "phax do refused: ");
  if (err instanceof DoPreflightRefusedError) {
    const { cause } = err;
    if (cause instanceof ConfigValidationError) return routingRefusal(cause);
    // A records clone that is missing is a task's remedy too; a lint of the plan is not.
    if (cause instanceof RecordsSyncRequiredError) return causeRefusal(cause, {});
    return runError(exitCodeForError(cause), doPreflightHelp(cause.message));
  }
  return runError(exitCodeForError(err), `phax do failed: ${err.message}`);
}

/** The words of a call's options, all but `--task` and `--dry-run`. */
const doOptions = (flags: DoFlagValues): ReadonlyArray<string> => [
  ...(flags.files === undefined ? [] : ["--files", flags.files]),
  ...(flags.gate === undefined ? [] : ["--gate", flags.gate]),
  ...(flags.model === undefined ? [] : ["--model", flags.model]),
  ...(flags.effort === undefined ? [] : ["--effort", flags.effort]),
  ...(flags.name === undefined ? [] : ["--name", flags.name]),
  ...(flags.by === undefined ? [] : ["--by", flags.by]),
  ...(flags.security === undefined ? [] : ["--security", flags.security]),
  ...(flags.providerPriority === undefined ? [] : ["--provider-priority", flags.providerPriority]),
  ...(flags.allowDirty === true ? ["--allow-dirty"] : []),
  ...(flags.finish === undefined ? [] : ["--finish", flags.finish]),
];

/** The do dry run's answer. */
const dryRunAnswer = (prepared: PreparedTask, call: DoInvocation): RunAnswer => ({
  qualifiedName: prepared.dryRun.qualifiedName,
  crossProject: false,
  outcome: {
    kind: "do-dry-run",
    report: prepared.dryRun,
    next: doAnswers.steps(
      {
        "dry-run": {
          task:
            call.intent === undefined
              ? { kind: "read", as: "document" }
              : call.intent === "-"
                ? { kind: "read", as: "intent" }
                : { kind: "given", intent: call.intent },
          options: doOptions(call.flags),
          requester: prepared.dryRun.requester.kind === "unresolved" ? "missing" : "known",
        },
      },
      call.nextFor,
    ),
  },
});

function runDo(call: DoInvocation, deps: RunDeps): Effect.Effect<RunAnswer, DoCommandError> {
  return Effect.gen(function* () {
    const cwd = process.cwd();
    const config = loadConfigFromMainCheckout(cwd, call.home);
    const root = Result.isSuccess(config) ? config.success.config.repoRoot : cwd;
    const prepared = yield* prepareDoTask({
      task:
        call.task === undefined || call.document === undefined
          ? undefined
          : {
              document: call.task,
              text: call.document.text,
              input: call.document.origin.kind === "stdin" ? "task-stdin" : "task-file",
              file:
                call.document.origin.kind === "file"
                  ? resolve(cwd, call.document.origin.path)
                  : null,
            },
      intent: call.intent,
      fixes: null,
      flags: call.flags,
      config,
      home: call.home,
      announceUnsafe: call.progress(UNSAFE_BANNER),
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          makeRootedNodeFileSystemLayer(root),
          makeNodeGitLayer(),
          deps.githubLayer ?? makeNodeGitHubLayer(),
          deps.shellLayer ?? NodeShellLayer,
          makeNodeTerminalLayer(process.stdin),
        ),
      ),
      Effect.mapError(doError),
    );
    if (call.flags.dryRun === true) return dryRunAnswer(prepared, call);

    const runConfig = prepared.loaded.config;
    const telemetryConfig = loadTelemetryConfig(call.home);
    if (Result.isFailure(telemetryConfig)) {
      return yield* Effect.fail(configRefusal(2, telemetryConfig.failure));
    }
    const telemetryEnabled = telemetryConfig.success.enabled;
    const out = outputPortOf(call);
    const program = Effect.flatMap(
      readReviewInstructionsForRun(prepared.finish.codeReview.value, out),
      (reviewInstructions) =>
        doRun(prepared, {
          home: call.home,
          output: out,
          reviewInstructions,
          phaxVersion: readPackageVersion(),
          verbose: call.verbose,
          telemetryFor: (runFolder, runId) =>
            telemetryEnabled
              ? buildSystemTelemetryLayer(
                  { verbose: call.verbose, trace: call.trace },
                  join(runFolder, "semantic.jsonl"),
                  out,
                  runId,
                )
              : NoopSystemTelemetryLayer,
          onNamed: ({ shortName }) =>
            Effect.sync(() =>
              setRunInterruptContext(shortName, runConfig.namespace, runConfig.stateRoot, (text) =>
                out.warn(text),
              ),
            ),
        }),
    );
    const { named, outcome, landing } = yield* provideRunLayers(
      program,
      runConfig,
      NoopSystemTelemetryLayer,
      prepared.clearance.cleared.providerConfig,
      call.providerVariables,
      deps,
      (line) => Effect.runSync(call.progress(line)),
    ).pipe(Effect.ensuring(Effect.sync(clearRunInterruptContext)));
    const { qualifiedName, shortName, runFolder } = named;
    const steps = (states: Parameters<typeof doAnswers.steps>[0]) =>
      doAnswers.steps(states, call.nextFor);

    if (Result.isFailure(outcome)) {
      const ridden = splitFollowUps(outcome.failure);
      const err = ridden.cause;
      if (err instanceof AwaitingReviewStopError) {
        // A do run holds no phase and has one headless phase, so no answer of it is declared to end
        // here: were a stop to reach it, its steps are still a stop's.
        const next = call.nextFor(stopSteps(err.report, shortName));
        return { qualifiedName, crossProject: false, outcome: stoppedOutcome(err, next) };
      }
      const pause = pauseOf(err, {
        qualifiedName,
        runRef: shortName,
        runFolder,
        limitVerb: "paused",
        steps,
      });
      if (pause !== null) return { qualifiedName, crossProject: false, outcome: pause };
      const plannedNoChange = plannedNoChangeFailure(
        err,
        { qualifiedName, runRef: shortName, runFolder },
        ridden,
      );
      if (plannedNoChange !== null) return yield* Effect.fail(plannedNoChange);
      // The run is named: a failure outside a pause is retried by resuming it.
      return yield* Effect.fail(
        runFailure(err, ridden, {
          prefix: "phax do failed",
          retry: retryStep(["resume", shortName, "--yes"]),
          shortName,
        }),
      );
    }

    if (landing !== null) {
      // A fix run answers how its landing ended, not its review.
      const landed = fixLandingOutcome(landing, { fixRun: shortName, runFolder }, steps);
      if (landing.kind === "landed" && landing.failure !== null && landed.kind === "fix-landed") {
        // The landing and the fates stay: its lines are said, then the push or the comment that
        // failed exits 1 with the `phax finding post` retry.
        yield* call.say(fixLandedLines(landed).join("\n"));
        return yield* Effect.fail(
          runError(1, landing.failure.message, landed.next, problemTextOf(landing.failure)),
        );
      }
      return { qualifiedName, crossProject: false, outcome: landed };
    }

    const { result, answer } = outcome.success;
    const done: RunAnswer = {
      qualifiedName,
      crossProject: false,
      outcome: reviewOutcome(
        shortName,
        {
          phaseCount: result.completedPhaseCount,
          pullRequest: result.prUrl ?? null,
          completions: completionsValue(result.artifactCompletions),
          finalReport: join(runFolder, "final-report.md"),
          handoff: answer.handoff,
          handoffGaps: answer.handoffGaps,
          finish: prepared.finish,
        },
        { findings: result.endReviewFindings },
        steps,
      ),
    };
    return done;
  });
}

const DO_HELP = "phax do runs one task in its own Git worktree, kept open for review.";

const DO_TOPICS = [
  {
    name: "task",
    text: "The do-task document is JSON with these keys, every one required: $schema (the do-task format of this release), title, intent, gateProfile, model and effort (null for the routing catalog's default), plannedFilesToCreate, plannedFilesToEdit, optionalFilesToEdit and commit { subject, body }. `phax do --json-schema` prints its JSON Schema as the task input. A document that does not decode is refused with exit 64, naming the file or the field, and nothing is created. --task is exclusive with an intent, --files, --gate, --model and --effort.",
  },
  {
    name: "refusals",
    text: "Before a run is named, phax do refuses with exit 64 a call it cannot read: no task, two inputs, a shorthand without --gate or --files, a malformed --files value, a blank intent, a malformed --model, --effort or --name, and no --by without a terminal. It refuses with exit 2 an unknown gate profile, an invalid security mode or provider priority, and a --finish that phax.json does not define. It refuses with exit 11 a task listing more files than the bound (phax.json do.maxFiles, 8 by default), a protected file, and a run preflight refusal, assignment bounds included. A refused call creates nothing.",
  },
];

/** `phax do`, its layers swapped for fakes by a test. */
export function makeDoCommand(deps: RunDeps = {}) {
  return defineHomeCommand({
    name: "do",
    summary: "Run one task as a gated one-phase run, without a spec or a plan",
    help: DO_HELP,
    topics: DO_TOPICS,
    examples: [
      "phax do --task task.json --by machine:orchestrator",
      'phax do "Fix the typo in the export docs" --files docs/export.md --gate docs',
    ],
    input: {
      args: reject(Schema.Tuple([Schema.optionalKey(IntentArg)])),
      flags: DoFlags,
      stdin: TaskStdin,
      env: strip(ProviderVariables),
    },
    output: reject(RunAnswer),
    answers: doAnswers,
    run: ({ input, program, document, nextFor, say, progress, preflight }) =>
      Effect.flatMap(usableHomeOf(preflight, "do"), (home) =>
        runDo(
          {
            nextFor,
            intent: input.args[0],
            flags: input.flags,
            task: input.stdin,
            document,
            say,
            progress,
            home,
            verbose: program["verbose"] === true,
            trace: program["trace"] === true,
            providerVariables: input.env,
          },
          deps,
        ),
      ),
    exits: { ...runExits, DoCallRefusedError: 64 },
    errors: { ...runErrors, DoCallRefusedError: Schema.Struct({ message: Schema.String }) },
    // do has no plan and no artifact, so no refusal of its own lifts one.
    next: { ...runNext, ArtifactRefusedError: noSteps, DoCallRefusedError: noSteps },
    texts: { ...runTexts, DoCallRefusedError: (error) => error.message },
    verdicts: runVerdicts,
    render: renderOutcome(true),
    notes: outcomeNotes,
  });
}
