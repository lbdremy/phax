// The `do-request` document: what phax adds to a `phax do` task. How the task
// came in, who asked for it, and the model and effort it runs with, resolved,
// each with where it came from. phax writes it as do-request.json beside
// do-task.json in the run folder and the phase record. It also records the
// findings a fix run was asked to fix and the regression test files asked for
// first, each null when the call named none. Born with `$schema`; every key is
// required and any other key is refused at any level. Imports only effect,
// ./schemaUrl.js, ./strictString.js, ./approvedBy.js, ./phaxPlan.js and
// ./status.js, so the schemas package can carry it.
import { Schema } from "effect";
import { GRANT_PATTERN } from "./approvedBy.js";
import { PlanEffortSchema } from "./phaxPlan.js";
import { schemaUrlField } from "./schemaUrl.js";
import { FullCommitShaSchema } from "./status.js";
import { NonEmptyString, isExportedPattern } from "./strictString.js";

const RequesterSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("operator"),
    name: NonEmptyString.annotate({ description: "The operator's git user.name." }),
    email: NonEmptyString.annotate({ description: "The operator's git user.email." }),
  }),
  Schema.Struct({
    kind: Schema.Literal("machine"),
    grant: Schema.String.check(isExportedPattern(GRANT_PATTERN)).annotate({
      description: "The grant the machine declared with `--by machine:<grant>`, in kebab case.",
    }),
  }),
]);

/**
 * The findings a fix run fixes, as `--fixes` named them: the reviewed run by
 * its qualified name and its run id, its findings in the order named, and the
 * tip of the final branch the fix run started from. Closed by the decoder.
 */
const FixesSchema = Schema.Struct({
  run: NonEmptyString.annotate({
    description: "The qualified name of the reviewed run whose findings are fixed.",
  }),
  runId: NonEmptyString.annotate({ description: "The run id of the reviewed run." }),
  findings: Schema.NonEmptyArray(
    Schema.String.check(isExportedPattern(/^F[1-9][0-9]*$/)).annotate({
      description: "A code review finding's id, F<n>.",
    }),
  ).annotate({ description: "The findings to fix, in the order `--fixes` named them." }),
  startTip: FullCommitShaSchema.annotate({
    description: "The tip of the reviewed run's final branch the fix run started from.",
  }),
}).annotate({
  description:
    "The findings named by `--fixes`: the reviewed run, its run id, the findings and the start tip.",
});

/** A `do-request` document: exactly these nine keys, `$schema` first; any other key is refused. */
export const DoRequestFileSchema = Schema.Struct({
  $schema: schemaUrlField("do-request"),
  input: Schema.Literals(["task-file", "task-stdin", "arguments", "fixes"]).annotate({
    description:
      "How the task came in: a file named by `--task`, stdin through `--task -`, the shorthand's arguments, or the findings named by `--fixes` with no task document.",
  }),
  requester: RequesterSchema.annotate({
    description: "Who asked for the task: the operator, or a machine by its grant.",
  }),
  model: NonEmptyString.annotate({ description: "The model the task ran with, resolved." }),
  effort: PlanEffortSchema.annotate({ description: "The effort the task ran with, resolved." }),
  modelSource: Schema.Literals(["task", "catalog"]).annotate({
    description:
      "Where the model came from: the task document named it, or it was null and the routing catalog's default was taken.",
  }),
  effortSource: Schema.Literals(["task", "catalog"]).annotate({
    description:
      "Where the effort came from: the task document named it, or it was null and the routing catalog's default was taken.",
  }),
  fixes: Schema.NullOr(FixesSchema).annotate({
    description: "The findings a fix run fixes, named by `--fixes`; null for an ordinary task.",
  }),
  testFirst: Schema.NullOr(Schema.NonEmptyArray(NonEmptyString)).annotate({
    description:
      "The regression test files asked for first, repo-relative; null when the call asked for none.",
  }),
});

export type DoRequestFile = Schema.Schema.Type<typeof DoRequestFileSchema>;

/** A do-request document as phax writes it: `$schema` first, then the other keys in order. */
export const encodeDoRequestFile = Schema.encodeSync(DoRequestFileSchema);

export const decodeDoRequestFile = Schema.decodeUnknownResult(DoRequestFileSchema, {
  errors: "all",
  onExcessProperty: "error",
  reportInput: true,
});
