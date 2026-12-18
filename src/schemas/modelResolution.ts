// The `model-resolution` document: `<run folder>/<phase-id>/model-resolution.json`,
// the routing layer's resolution of a phase's requested model and effort to the
// provider, model and thinking level the phase runs with, and the route it took
// there. Written when the phase is entered fresh, with `$schema` first; any key it
// does not name is refused. A file stamped 0.47.0, which knew seven families and
// not mistral-flash or mistral-nano, is read by the frozen 0.47.0 module
// (src/schemas/history/model-resolution/0.47.0.ts); a file written before
// `$schema` by the frozen pre-schema module. Both are read through the bridge
// (src/schemas/persisted.ts) only. Its literal sets are this module's own: their
// agreement with the routing domain's unions, and `RoutingResolution`'s with
// `ModelResolution`, is checked in tests/type/runFileShapes.ts.
import { Schema } from "effect";
import { ProviderIdSchema } from "./providerId.js";
import { schemaUrlField } from "./schemaUrl.js";

const ModelFamilySchema = Schema.Union([
  Schema.Literal("claude-haiku"),
  Schema.Literal("claude-sonnet"),
  Schema.Literal("claude-opus"),
  Schema.Literal("claude-fable"),
  Schema.Literal("mistral-flash"),
  Schema.Literal("mistral-nano"),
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

/** How the resolution reached its selection: directly, or through a spoke's Claude anchor. */
const RouteSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("direct") }),
  Schema.Struct({
    kind: Schema.Literal("anchor"),
    anchor: Schema.Struct({ model: Schema.NonEmptyString, effort: ThinkingLevelSchema }),
    toAnchor: RelationshipSchema,
    fromAnchor: RelationshipSchema,
  }),
]);

export const ModelResolutionFileSchema = Schema.Struct({
  $schema: schemaUrlField("model-resolution"),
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

export type ModelResolutionFile = Schema.Schema.Type<typeof ModelResolutionFileSchema>;

/** The resolution in memory: the file without its `$schema`. */
export type ModelResolution = Omit<ModelResolutionFile, "$schema">;

export const decodeModelResolutionFile = Schema.decodeUnknownResult(ModelResolutionFileSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

export const encodeModelResolutionFile = Schema.encodeSync(ModelResolutionFileSchema);
