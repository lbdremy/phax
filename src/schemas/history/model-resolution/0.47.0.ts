// The frozen 0.47.0 shape of `model-resolution`: the model-resolution.json
// phax 0.47.0 up to the release before the one that admits the mistral-flash
// and mistral-nano families wrote, `$schema` first, with seven model families.
// Any key it does not name is refused. Never edit this module:
// packages/schemas/history.lock.json pins its bytes. In phax, only
// src/schemas/persisted.ts may import it; the schemas package re-exports its
// schema and type and lists it as the format's 0.47.0 release.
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
    /^https:\/\/docs\.phax\.run\/schemas\/model-resolution\/(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\.json$/,
  ),
).pipe(
  Schema.annotate({
    description:
      "The model-resolution format's shape, named by the phax release that last changed it (not necessarily the release that wrote this file): https://docs.phax.run/schemas/model-resolution/<X.Y.Z>.json",
  }),
);

// The provider ids phax 0.47.0 wrote in a model resolution.
const ProviderIdSchema = Schema.Union([
  Schema.Literal("claude-code"),
  Schema.Literal("codex-cli"),
  Schema.Literal("mistral-vibe"),
]);

// The seven model families phax 0.47.0 wrote.
const ModelFamilySchema = Schema.Union([
  Schema.Literal("claude-haiku"),
  Schema.Literal("claude-sonnet"),
  Schema.Literal("claude-opus"),
  Schema.Literal("claude-fable"),
  Schema.Literal("mistral-large"),
  Schema.Literal("mistral-medium"),
  Schema.Literal("openai-gpt"),
]);

const ThinkingLevelSchema = Schema.Union([
  Schema.Literal("none"),
  Schema.Literal("off"),
  Schema.Literal("low"),
  Schema.Literal("medium"),
  Schema.Literal("high"),
  Schema.Literal("xhigh"),
  Schema.Literal("max"),
  Schema.Literal("ultracode"),
  Schema.Literal("ultra"),
]);

const RelationshipSchema = Schema.Union([
  Schema.Literal("exact"),
  Schema.Literal("equivalent"),
  Schema.Literal("upgrade"),
  Schema.Literal("fallback"),
  Schema.Literal("downgrade"),
  Schema.Literal("no_equivalent"),
]);

// How the resolution reached its selection: directly, or through a spoke's Claude anchor.
const RouteSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("direct") }),
  Schema.Struct({
    kind: Schema.Literal("anchor"),
    anchor: Schema.Struct({ model: Schema.NonEmptyString, effort: ThinkingLevelSchema }),
    toAnchor: RelationshipSchema,
    fromAnchor: RelationshipSchema,
  }),
]);

export const ModelResolutionV0_47_0Schema = Schema.Struct({
  $schema: SchemaUrlSchema,
  requested: Schema.Struct({
    model: Schema.NonEmptyString,
    family: ModelFamilySchema,
    effort: ThinkingLevelSchema,
  }),
  selected: Schema.Struct({
    provider: ProviderIdSchema,
    family: ModelFamilySchema,
    thinking: Schema.optionalKey(ThinkingLevelSchema),
    concreteModel: Schema.NonEmptyString,
  }),
  relationship: RelationshipSchema,
  route: RouteSchema,
  reason: Schema.NonEmptyString,
  skippedForSecurity: Schema.optionalKey(
    Schema.Array(Schema.Struct({ provider: ProviderIdSchema, reason: Schema.String })),
  ),
});

export type ModelResolutionV0_47_0 = Schema.Schema.Type<typeof ModelResolutionV0_47_0Schema>;

export const decodeModelResolutionV0_47_0 = Schema.decodeUnknownResult(
  ModelResolutionV0_47_0Schema,
  { onExcessProperty: "error", reportInput: true },
);
