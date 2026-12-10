// The frozen pre-schema shape of `model-resolution`: the resolution phax wrote
// in each phase folder as a bare `JSON.stringify`, with no schema, from 0.1.0
// until the release that stamps it with `$schema`. Two shapes, as git history
// reads them (src/domain/routing/types.ts):
// - with `route`, from 0.45.0 (7d6eb2fd, which also brought the mistral-large
//   family with a565c55a);
// - without `route`, before 0.45.0. Until 0.6.0 (6bb11bcc) it also held
//   `normalizedTier`, the retired tier scale's tier.
// A file phax wrote had no schema, so each shape names exactly the keys phax
// wrote and refuses any other. Never edit this module:
// packages/schemas/history.lock.json pins its bytes. In phax, only
// src/schemas/persisted.ts may import it. The schemas package re-exports its
// schema and type.
import { Schema } from "effect";

// The provider ids phax wrote in a model resolution without `$schema`.
const ProviderIdSchema = Schema.Union([
  Schema.Literal("claude-code"),
  Schema.Literal("codex-cli"),
  Schema.Literal("mistral-vibe"),
]);

// The model families phax wrote in a resolution without `route` (0.1.0 to 0.44).
const FamilyBeforeRouteSchema = Schema.Union([
  Schema.Literal("claude-haiku"),
  Schema.Literal("claude-sonnet"),
  Schema.Literal("claude-opus"),
  Schema.Literal("claude-fable"),
  Schema.Literal("mistral-medium"),
  Schema.Literal("openai-gpt"),
]);

// The model families phax wrote in a resolution with `route` (from 0.45.0).
const FamilySchema = Schema.Union([
  Schema.Literal("claude-haiku"),
  Schema.Literal("claude-sonnet"),
  Schema.Literal("claude-opus"),
  Schema.Literal("claude-fable"),
  Schema.Literal("mistral-large"),
  Schema.Literal("mistral-medium"),
  Schema.Literal("openai-gpt"),
]);

// The thinking levels phax wrote in a model resolution without `$schema`.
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

// The relationships phax wrote in a model resolution without `$schema`.
const RelationshipSchema = Schema.Union([
  Schema.Literal("exact"),
  Schema.Literal("equivalent"),
  Schema.Literal("upgrade"),
  Schema.Literal("fallback"),
  Schema.Literal("downgrade"),
  Schema.Literal("no_equivalent"),
]);

// The tiers of the retired tier scale, which phax wrote as `normalizedTier` before 0.6.0.
const TierSchema = Schema.Union([
  Schema.Literal("cheap"),
  Schema.Literal("fast"),
  Schema.Literal("standard"),
  Schema.Literal("strong"),
  Schema.Literal("very_strong"),
  Schema.Literal("frontier-low"),
  Schema.Literal("frontier-medium"),
  Schema.Literal("frontier-high"),
  Schema.Literal("frontier-xhigh"),
  Schema.Literal("frontier-max"),
  Schema.Literal("frontier-ultra"),
]);

const SkippedForSecuritySchema = Schema.Array(
  Schema.Struct({ provider: ProviderIdSchema, reason: Schema.String }),
);

const RouteSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("direct") }),
  Schema.Struct({
    kind: Schema.Literal("anchor"),
    anchor: Schema.Struct({ model: Schema.NonEmptyString, effort: ThinkingLevelSchema }),
    toAnchor: RelationshipSchema,
    fromAnchor: RelationshipSchema,
  }),
]);

// The resolution phax wrote from 0.45.0: the route it took to its selection.
const WithRouteSchema = Schema.Struct({
  requested: Schema.Struct({
    model: Schema.NonEmptyString,
    family: FamilySchema,
    effort: ThinkingLevelSchema,
  }),
  selected: Schema.Struct({
    provider: ProviderIdSchema,
    family: FamilySchema,
    thinking: Schema.optionalKey(ThinkingLevelSchema),
    concreteModel: Schema.NonEmptyString,
  }),
  relationship: RelationshipSchema,
  route: RouteSchema,
  reason: Schema.NonEmptyString,
  skippedForSecurity: Schema.optionalKey(SkippedForSecuritySchema),
});

// The resolution phax wrote before 0.45.0: no route, and before 0.6.0 a tier.
const BeforeRouteSchema = Schema.Struct({
  requested: Schema.Struct({
    model: Schema.NonEmptyString,
    family: FamilyBeforeRouteSchema,
    effort: ThinkingLevelSchema,
  }),
  normalizedTier: Schema.optionalKey(TierSchema),
  selected: Schema.Struct({
    provider: ProviderIdSchema,
    family: FamilyBeforeRouteSchema,
    thinking: Schema.optionalKey(ThinkingLevelSchema),
    concreteModel: Schema.NonEmptyString,
  }),
  relationship: RelationshipSchema,
  reason: Schema.NonEmptyString,
  skippedForSecurity: Schema.optionalKey(SkippedForSecuritySchema),
});

export const ModelResolutionPreSchemaSchema = Schema.Union([WithRouteSchema, BeforeRouteSchema]);

export type ModelResolutionPreSchema = Schema.Schema.Type<typeof ModelResolutionPreSchemaSchema>;

// A key phax never wrote is refused: the file had no schema, and the shapes
// above name every key phax wrote in it.
export const decodeModelResolutionPreSchema = Schema.decodeUnknownResult(
  ModelResolutionPreSchemaSchema,
  { onExcessProperty: "error", reportInput: true },
);
