// `phax do --task <file|->` and its shorthand `phax do "<intent>" --files <paths> --gate <profile>`
// as the runner reads them: one task, run as a one-phase run in its own worktree under the named
// gate profile, answered as `phax run` answers (runOutcome.ts), with a do dry run of its own. The
// do-task document on `--task` is read by the runner from the file named or from stdin and decoded
// before anything runs; the shorthand's `-` intent is read by the run through the Terminal port, as
// `phax handoff check -` reads its document. Every refusal before the run is named is a declared
// error: a refused call exits 64, an unknown gate profile or an invalid security mode or priority
// 2, and the bound, a protected path or a run preflight refusal 11.
//
// The run body lands with phase-04 (the checks and the dry run) and phase-06 (the run itself).
import { Data, Effect } from "effect";
import * as Schema from "effect/Schema";
import { DoTaskFileSchema } from "../../schemas/doTask.js";
import { ProviderVariables } from "../../schemas/providerVariables.js";
import { reject, strip } from "../commandLibrary/contract/index.js";
import type { RunDeps } from "./run.js";
import {
  outcomeNotes,
  renderOutcome,
  RunAnswer,
  type RunCommandError,
  runErrors,
  runExits,
  runTexts,
  runVerdicts,
} from "./runOutcome.js";
import { defineHomeCommand } from "./shared.js";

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

/** `phax do`, its layers swapped for fakes by a test (the stub runs none yet). */
export function makeDoCommand(_deps: RunDeps = {}) {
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
    run: (): Effect.Effect<RunAnswer, DoCommandError> =>
      Effect.die(new Error("not implemented: phax do (phase-04)")),
    exits: { ...runExits, DoCallRefusedError: 64 },
    errors: { ...runErrors, DoCallRefusedError: Schema.Struct({ message: Schema.String }) },
    texts: { ...runTexts, DoCallRefusedError: (error) => error.message },
    verdicts: runVerdicts,
    render: renderOutcome(true),
    notes: outcomeNotes,
  });
}
