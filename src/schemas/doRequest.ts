// The `do-request` document: what phax adds to a `phax do` task. How the task
// came in, who asked for it, and the model and effort it runs with, resolved,
// each with where it came from. phax writes it as do-request.json beside
// do-task.json in the run folder and the phase record. Born with `$schema`;
// every key is required and any other key is refused at any level. Imports
// only effect, ./schemaUrl.js, ./strictString.js, ./approvedBy.js and
// ./phaxPlan.js, so the schemas package can carry it.
import { Schema } from "effect";
import { GRANT_PATTERN } from "./approvedBy.js";
import { PlanEffortSchema } from "./phaxPlan.js";
import { schemaUrlField } from "./schemaUrl.js";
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

/** A `do-request` document: exactly these seven keys, `$schema` first; any other key is refused. */
export const DoRequestFileSchema = Schema.Struct({
  $schema: schemaUrlField("do-request"),
  input: Schema.Literals(["task-file", "task-stdin", "arguments"]).annotate({
    description:
      "How the task came in: a file named by `--task`, stdin through `--task -`, or the shorthand's arguments.",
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
});

export type DoRequestFile = Schema.Schema.Type<typeof DoRequestFileSchema>;

/** A do-request document as phax writes it: `$schema` first, then the other keys in order. */
export const encodeDoRequestFile = Schema.encodeSync(DoRequestFileSchema);

export const decodeDoRequestFile = Schema.decodeUnknownResult(DoRequestFileSchema, {
  errors: "all",
  onExcessProperty: "error",
  reportInput: true,
});
