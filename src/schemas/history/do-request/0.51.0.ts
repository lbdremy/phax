// The frozen 0.51.0 shape of `do-request`: the do-request.json phax 0.51.0 up
// to 0.53.0 wrote, `$schema` first, then how the task came in, who asked for
// it, and the model and effort it ran with, each with its source. It has no
// `fixes` and no `testFirst`. Every key is required and any other key is
// refused at any level. Every sub-schema is inlined, so it never follows a
// later edit to phax's schemas. Never edit this module:
// packages/schemas/history.lock.json pins its bytes. In phax, only
// src/schemas/persisted.ts may import it; the schemas package re-exports its
// schema and type and lists it as the format's 0.51.0 release.
import { Schema } from "effect";

// `Schema.isPattern` whose JSON Schema is the RegExp's source, whatever its
// flags: Effect 4 exports a pattern only for a RegExp with the `u` flag.
function isExportedPattern(regExp: RegExp, annotations?: Schema.Annotations.Filter) {
  return Schema.isPattern(regExp, {
    toJsonSchema: () => ({ pattern: regExp.source }),
    ...annotations,
  });
}

const SchemaUrlSchema = Schema.String.check(
  isExportedPattern(
    /^https:\/\/docs\.phax\.run\/schemas\/do-request\/(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\.json$/,
  ),
).pipe(
  Schema.annotate({
    description:
      "The do-request format's shape, named by the phax release that last changed it (not necessarily the release that wrote this file): https://docs.phax.run/schemas/do-request/<X.Y.Z>.json",
  }),
);

const NonEmptyString = Schema.String.check(
  isExportedPattern(/^[\s\S]+$/, {
    identifier: "NonEmptyString",
    message: 'Expected a non empty string, actual ""',
  }),
);

const GRANT_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const PlanEffortSchema = Schema.Literals([
  "none",
  "off",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultracode",
  "ultra",
]);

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

/** A 0.51.0 `do-request` document: exactly these seven keys, `$schema` first. */
export const DoRequestV0_51_0Schema = Schema.Struct({
  $schema: SchemaUrlSchema,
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

export type DoRequestV0_51_0 = Schema.Schema.Type<typeof DoRequestV0_51_0Schema>;

export const decodeDoRequestV0_51_0 = Schema.decodeUnknownResult(DoRequestV0_51_0Schema, {
  errors: "all",
  onExcessProperty: "error",
  reportInput: true,
});
