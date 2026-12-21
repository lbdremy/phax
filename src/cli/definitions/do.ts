// `phax do --task <file|->` and its shorthand `phax do "<intent>" --files <paths> --gate <profile>`
// as the runner reads them: one task, run as a one-phase run in its own worktree under the named
// gate profile, answered as `phax run` answers (runOutcome.ts), with a do dry run of its own. The
// do-task document on `--task` is read by the runner from the file named or from stdin and decoded
// before anything runs; the shorthand's `-` intent is read by the run through the Terminal port, as
// `phax handoff check -` reads its document. Every refusal before the run is named is a declared
// error: a refused call exits 64, an unknown gate profile or an invalid security mode or priority
// 2, and the bound, a protected path or a run preflight refusal 11.
//
// The checks and the dry run are prepareDoTask's (src/app/prepareDoTask.ts); the run itself lands
// with phase-06.
import { Data, Effect, Layer, Result } from "effect";
import * as Schema from "effect/Schema";
import { loadConfigFromMainCheckout } from "../../app/loadConfig.js";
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
import { ConfigValidationError } from "../../domain/errors.js";
import { makeRootedNodeFileSystemLayer } from "../../infra/fs.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { NodeShellLayer } from "../../infra/shell.js";
import { makeNodeTerminalLayer } from "../../infra/terminal.js";
import { type DoTaskFile, DoTaskFileSchema } from "../../schemas/doTask.js";
import { ProviderVariables } from "../../schemas/providerVariables.js";
import { reject, type StdinDocument, strip } from "../commandLibrary/contract/index.js";
import { configErrorText } from "../commands/reportConfigError.js";
import { exitCodeForError } from "../commands/runLayers.js";
import { UNSAFE_BANNER } from "../unsafeBanner.js";
import type { RunDeps } from "./run.js";
import {
  outcomeNotes,
  renderOutcome,
  RunAnswer,
  type RunCommandError,
  runError,
  runErrors,
  runExits,
  runTexts,
  runVerdicts,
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

/** What the run reads of a call. */
interface DoInvocation {
  readonly intent: string | undefined;
  readonly flags: DoFlagValues;
  /** `--task`'s document, decoded, and as read. */
  readonly task: DoTaskFile | undefined;
  readonly document: StdinDocument | undefined;
  readonly progress: (text: string) => Effect.Effect<void>;
  readonly home: UsableHome;
}

/** A refusal before the run is named, as the command declares it. */
function doError(err: DoPrepareError): DoCommandError {
  if (err instanceof DoTaskRefusedError) {
    return err.code === 64
      ? exposeMessage(new DoCallRefusedError({ message: err.lines.join("\n") }))
      : runError(err.code, err.lines);
  }
  if (err instanceof DoConfigRefusedError) return runError(2, configErrorText(err.cause));
  if (err instanceof DoPreflightRefusedError) {
    const { cause } = err;
    if (cause instanceof ConfigValidationError) {
      return runError(2, `Failed to load routing config: ${cause.message}`);
    }
    return runError(exitCodeForError(cause), doPreflightHelp(cause.message));
  }
  return runError(exitCodeForError(err), `phax do failed: ${err.message}`);
}

/** The do dry run's answer. */
const dryRunAnswer = (prepared: PreparedTask): RunAnswer => ({
  qualifiedName: prepared.dryRun.qualifiedName,
  crossProject: false,
  outcome: { kind: "do-dry-run", report: prepared.dryRun },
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
            },
      intent: call.intent,
      flags: call.flags,
      config,
      home: call.home,
      announceUnsafe: call.progress(UNSAFE_BANNER),
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          makeRootedNodeFileSystemLayer(root),
          makeNodeGitLayer(),
          deps.shellLayer ?? NodeShellLayer,
          makeNodeTerminalLayer(process.stdin),
        ),
      ),
      Effect.mapError(doError),
    );
    if (call.flags.dryRun === true) return dryRunAnswer(prepared);
    return yield* Effect.die(new Error("not implemented: phax do run (phase-06)"));
  });
}

const DO_HELP =
  "phax do runs one task as a gated one-phase run in its own Git worktree, and keeps it open for review.";

const DO_TOPICS = [
  {
    name: "task",
    text: "The do-task document is JSON with these keys, every one required: $schema (the do-task format of this release), title, intent, gateProfile, model and effort (null for the routing catalog's default), plannedFilesToCreate, plannedFilesToEdit, optionalFilesToEdit and commit { subject, body }. `phax do --json-schema` prints its JSON Schema as the task input. A document that does not decode is refused with exit 64, naming the file or the field, and nothing is created. --task is exclusive with an intent, --files, --gate, --model and --effort.",
  },
  {
    name: "refusals",
    text: "Before a run is named, phax do refuses with exit 64 a call it cannot read: no task, two inputs, a shorthand without --gate or --files, a malformed --files value, a blank intent, a malformed --model, --effort or --name, and no --by without a terminal. It refuses with exit 2 an unknown gate profile and an invalid security mode or provider priority. It refuses with exit 11 a task listing more files than the bound (phax.json do.maxFiles, 8 by default), a protected file, and a run preflight refusal, assignment bounds included. A refused call creates nothing.",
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
    run: ({ input, document, progress, preflight }) =>
      Effect.flatMap(usableHomeOf(preflight, "do"), (home) =>
        runDo(
          {
            intent: input.args[0],
            flags: input.flags,
            task: input.stdin,
            document,
            progress,
            home,
          },
          deps,
        ),
      ),
    exits: { ...runExits, DoCallRefusedError: 64 },
    errors: { ...runErrors, DoCallRefusedError: Schema.Struct({ message: Schema.String }) },
    texts: { ...runTexts, DoCallRefusedError: (error) => error.message },
    verdicts: runVerdicts,
    render: renderOutcome(true),
    notes: outcomeNotes,
  });
}
