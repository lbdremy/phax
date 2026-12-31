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
import { defineHomeCommand, exposeMessage, usableHomeOf } from "./shared.js";

const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(schema);

/** The shorthand's intent (the task in one line, or `-` to read it on stdin), or with `--fixes`
 *  the ids of the findings to fix. */
const OperandArg = Schema.NonEmptyString.annotate({
  identifier: "intent-or-id",
  description: "The task in words, or - for stdin",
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
    fixes: optional(
      Schema.String.annotate({
        identifier: "run",
        // The short help holds 300 words at most: the operands, the finding ids, are named here.
        description: "Fix this run's findings, named as operands",
      }),
    ),
    files: optional(
      Schema.String.annotate({
        identifier: "paths",
        description: "Plan these comma-separated paths, created if not committed",
      }),
    ),
    gate: optional(
      Schema.String.annotate({
        identifier: "profile",
        description: "Check the task with this phax.json profile",
      }),
    ),
    model: optional(
      Schema.String.annotate({
        identifier: "model",
        description: "Use this model, else the catalog default",
      }),
    ),
    effort: optional(
      Schema.String.annotate({
        identifier: "effort",
        description: "Use this effort, else the catalog default",
      }),
    ),
    name: optional(
      Schema.String.annotate({
        identifier: "short-name",
        description: "Call the run this, else from the title",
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
        description: "Override the security mode: secure, unsafe or isolated",
      }),
    ),
    providerPriority: optional(
      Schema.String.annotate({
        identifier: "list",
        description: "Override the provider priority",
      }),
    ),
    allowDirty: optional(Schema.Boolean.annotate({ description: "Start on a dirty tree" })),
    finish: optional(
      Schema.String.annotate({
        identifier: "id",
        // As `--security` overrides the configured mode; the short help holds 300 words at most.
        description: "Apply this phax.json finish's reviews and publication",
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

/** A finding id as `--fixes` takes it: a code-review `F<n>` or a compliance `C<n>`. */
const FINDING_ID = /^[FC][1-9][0-9]*$/;

/**
 * The operands of a call, read: without `--fixes`, one intent at most; with it, one finding id at
 * least and no intent. A call that cannot be read is refused (exit 64) before anything else.
 */
function readOperands(
  operands: ReadonlyArray<string>,
  fixes: string | undefined,
): Result.Result<
  { readonly intent: string | undefined; readonly fixes: { ref: string; ids: string[] } | null },
  DoCallRefusedError
> {
  const refused = (message: string) =>
    Result.fail(exposeMessage(new DoCallRefusedError({ message: `phax do refused: ${message}` })));
  if (fixes === undefined) {
    if (operands.length > 1) {
      return refused(
        `phax do takes one intent, and was given ${operands.length} operands: quote the intent, or name the findings of a run with --fixes <run>`,
      );
    }
    return Result.succeed({ intent: operands[0], fixes: null });
  }
  if (operands.length === 0) {
    return refused(
      `--fixes ${fixes} names no finding: add the ids of its code-review findings, such as F2`,
    );
  }
  const intent = operands.find((operand) => /\s/.test(operand.trim()) || operand === "-");
  if (intent !== undefined) {
    return refused(
      "--fixes and an intent are two inputs: name the findings with --fixes, and add intent with --task",
    );
  }
  const malformed = operands.filter((operand) => !FINDING_ID.test(operand));
  if (malformed.length > 0) {
    return refused(
      `${malformed.map((operand) => JSON.stringify(operand)).join(", ")} ${malformed.length === 1 ? "is not a finding id" : "are not finding ids"}: --fixes takes ids such as F2, as phax finding list shows them`,
    );
  }
  return Result.succeed({ intent: undefined, fixes: { ref: fixes, ids: [...operands] } });
}

/** What the run reads of a call. */
interface DoInvocation {
  /** The steps as the caller can run them. */
  readonly nextFor: NextFor;
  readonly intent: string | undefined;
  /** The run and finding ids `--fixes` names, or null. */
  readonly fixes: { readonly ref: string; readonly ids: readonly string[] } | null;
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

/** The words of a call's options, all but `--task` and `--dry-run`: `--fixes <run>` and its ids
 *  first. */
const doOptions = (call: Pick<DoInvocation, "flags" | "fixes">): ReadonlyArray<string> => [
  ...(call.fixes === null ? [] : ["--fixes", call.fixes.ref, ...call.fixes.ids]),
  ...flagOptions(call.flags),
];

const flagOptions = (flags: DoFlagValues): ReadonlyArray<string> => [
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
              ? call.fixes !== null && call.task === undefined
                ? { kind: "fixes" }
                : { kind: "read", as: "document" }
              : call.intent === "-"
                ? { kind: "read", as: "intent" }
                : { kind: "given", intent: call.intent },
          options: doOptions(call),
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
      fixes: call.fixes,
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
      // A fix run answers how its landing ended, not its review: a push or a comment that failed
      // after it landed exits 1 with the `phax finding post` retry, once its lines are said.
      const landed = yield* fixLandingAnswer(
        landing,
        { fixRun: shortName, runFolder, say: call.say },
        steps,
      );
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

const DO_HELP =
  "phax do runs one task in its own Git worktree, kept open for review. With --fixes, it fixes code-review findings of a run in review.";

const DO_TOPICS = [
  {
    name: "task",
    text: "The do-task document is JSON with these keys, every one required: $schema (the do-task format of this release), title, intent, gateProfile, model and effort (null for the routing catalog's default), plannedFilesToCreate, plannedFilesToEdit, optionalFilesToEdit and commit { subject, body }. `phax do --json-schema` prints its JSON Schema as the task input. A document that does not decode is refused with exit 64, naming the file or the field, and nothing is created. --task is exclusive with an intent, --files, --gate, --model and --effort. With --fixes, a --task document adds its intent, its files and its commit text to the fix.",
  },
  {
    name: "refusals",
    text: "Before a run is named, phax do refuses with exit 64 a call it cannot read: no task, two inputs, a shorthand without --gate or --files, a malformed --files value, a blank intent, a malformed --model, --effort or --name, and no --by without a terminal. It refuses with exit 2 an unknown gate profile, an invalid security mode or provider priority, and a --finish that phax.json does not define. It refuses with exit 11 a task listing more files than the bound (phax.json do.maxFiles, 8 by default), a protected file, and a run preflight refusal, assignment bounds included. With --fixes, it refuses with exit 64 a call that names no finding id, that gives an intent, or whose operand is not an id such as F2 or C1. It refuses with exit 11 a fix that cannot be made, which is a run that is neither in review nor a completed fix run, an unknown id, a compliance id, a finding about an acceptance test file of the run's plan, or a pull request that is merged or closed. A refused call creates nothing.",
  },
];

/** `phax do`, its layers swapped for fakes by a test. */
export function makeDoCommand(deps: RunDeps = {}) {
  return defineHomeCommand({
    name: "do",
    // The short help holds 300 words at most, so the summary and the examples stay short.
    summary: "Run one task as a gated one-phase run, without a plan",
    help: DO_HELP,
    topics: DO_TOPICS,
    examples: [
      'phax do "Fix the docs typo" --files docs/export.md --gate docs',
      "phax do --fixes gate-retry F2 F5 --by machine:orchestrator",
    ],
    input: {
      args: reject(Schema.Array(OperandArg)),
      flags: DoFlags,
      stdin: TaskStdin,
      env: strip(ProviderVariables),
    },
    output: reject(RunAnswer),
    answers: doAnswers,
    run: ({ input, program, document, nextFor, say, progress, preflight }) => {
      // The operands are read before anything else: a call phax cannot read exits 64.
      const operands = readOperands(input.args, input.flags.fixes);
      if (Result.isFailure(operands)) return Effect.fail(operands.failure);
      return Effect.flatMap(usableHomeOf(preflight, "do"), (home) =>
        runDo(
          {
            nextFor,
            intent: operands.success.intent,
            fixes: operands.success.fixes,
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
      );
    },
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
