// The `do-task` document: the reference input of `phax do`. An agent gives it
// with `--task <file|->`; the shorthand `phax do "<intent>" --files … --gate …`
// builds the same document. phax keeps it byte for byte as do-task.json in the
// run folder and the phase record. Born with `$schema`, a strict input: its
// `$schema` is a const naming the current stamp (`answerSchemaUrlField`), so a
// document written for another release is refused, never lifted. Every key is
// required, any other key is refused at any level, and a path named twice, in
// one list or in two, is refused at its second mention. Imports only effect,
// ./answerStamp.js, ./planPath.js, ./phaxPlan.js and ./strictString.js, so the
// schemas package can carry it.
import { Schema } from "effect";
import { answerSchemaUrlField } from "./answerStamp.js";
import { PlanPath } from "./planPath.js";
import { PlanEffortSchema } from "./phaxPlan.js";
import { NonEmptyString, isExportedPattern } from "./strictString.js";

/** A string with a non-space character; it may span lines. */
const NonBlankString = Schema.String.check(
  isExportedPattern(/^[\s\S]*\S[\s\S]*$/, {
    message: "Expected a string with a non-space character",
  }),
);

/** One line with a non-space character: no line break. */
const NonBlankLine = Schema.String.check(
  isExportedPattern(/^[^\n\r]*\S[^\n\r]*$/, {
    message: "Expected a single line with a non-space character",
  }),
);

const FILE_LISTS = ["plannedFilesToCreate", "plannedFilesToEdit", "optionalFilesToEdit"] as const;

type FileLists = { readonly [K in (typeof FILE_LISTS)[number]]: ReadonlyArray<string> };

/** The first path named twice across the three lists, at its second mention; undefined when none. */
function firstRepeatedPath(task: FileLists): Schema.FilterIssue | undefined {
  const seen = new Map<string, (typeof FILE_LISTS)[number]>();
  for (const field of FILE_LISTS) {
    for (const [index, path] of task[field].entries()) {
      const first = seen.get(path);
      if (first !== undefined) {
        const where = first === field ? `twice in ${field}` : `in ${first} and ${field}`;
        return { path: [field, index], issue: `${path} is ${where}` };
      }
      seen.set(path, field);
    }
  }
  return undefined;
}

const DoTaskFileStruct = Schema.Struct({
  $schema: answerSchemaUrlField("do-task"),
  title: NonBlankLine.annotate({
    description:
      "The task's title, one line: the run's title, its phase's title, and the source of its default short name.",
  }),
  intent: NonBlankString.annotate({
    description:
      "What the task must do, in prose the agent reads as its instructions. It may span lines.",
  }),
  gateProfile: NonEmptyString.annotate({
    description: "The name of a gate profile defined in phax.json, run after the agent's turn.",
  }),
  model: Schema.NullOr(NonEmptyString).annotate({
    description:
      "The model the task runs with, as a plan phase names it, or null for the routing catalog's default.",
  }),
  effort: Schema.NullOr(PlanEffortSchema).annotate({
    description:
      "The effort the task runs with, as a plan phase names it, or null for the routing catalog's default.",
  }),
  plannedFilesToCreate: Schema.Array(PlanPath).annotate({
    description: "The files the task creates, each a canonical path relative to the repository.",
  }),
  plannedFilesToEdit: Schema.Array(PlanPath).annotate({
    description:
      "The existing files the task edits, each a canonical path relative to the repository.",
  }),
  optionalFilesToEdit: Schema.Array(PlanPath).annotate({
    description:
      "The files the task may edit without it being a deviation, each a canonical path relative to the repository.",
  }),
  commit: Schema.Struct({
    subject: NonBlankLine.annotate({ description: "The commit's subject, one line." }),
    body: NonBlankString.annotate({ description: "The commit's body." }),
  }).annotate({ description: "The commit phax makes once the gate passes." }),
});

/**
 * A `do-task` document: exactly these ten keys, `$schema` first; any other key
 * is refused, and so is a path named twice in one list or in two lists.
 */
export const DoTaskFileSchema = DoTaskFileStruct.check(
  Schema.makeFilter(firstRepeatedPath, { toJsonSchema: () => ({}) }),
).annotate({
  description:
    "A task for `phax do`: one phase run in its own worktree, gated and kept open for review. A path may be named once across plannedFilesToCreate, plannedFilesToEdit and optionalFilesToEdit, a check phax makes and this JSON Schema does not express.",
});

export type DoTaskFile = Schema.Schema.Type<typeof DoTaskFileSchema>;

export const decodeDoTaskFile = Schema.decodeUnknownResult(DoTaskFileSchema, {
  errors: "all",
  onExcessProperty: "error",
  reportInput: true,
});
