// The frozen 0.45.0 shape of `review-record-manifest`: the `record.json` phax
// 0.45.0 through 0.52.x wrote for a run-level review entry, `$schema` first. It
// is the 0.29.0 shape with the review's `routing` (the model asked for, the
// route and the relationship) right after `review`, for both reviews. It records
// no doctrine: it does not name the doctrine a code review followed. Never edit
// this module: packages/schemas/history.lock.json pins its bytes. In phax, only
// src/schemas/persisted.ts may import it. The schemas package lists it as the
// format's 0.45.0 release.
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
    /^https:\/\/docs\.phax\.run\/schemas\/review-record-manifest\/(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\.json$/,
  ),
).pipe(
  Schema.annotate({
    description:
      "The review-record-manifest format's shape, named by the phax release that last changed it (not necessarily the release that wrote this file): https://docs.phax.run/schemas/review-record-manifest/<X.Y.Z>.json",
  }),
);

const RouteRelationshipSchema = Schema.Literals([
  "exact",
  "equivalent",
  "upgrade",
  "fallback",
  "downgrade",
  "no_equivalent",
]);

const ModelAtEffortSchema = Schema.Struct({
  model: Schema.NonEmptyString,
  effort: Schema.NonEmptyString,
});

const RouteSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("direct") }),
  Schema.Struct({
    kind: Schema.Literal("anchor"),
    anchor: ModelAtEffortSchema,
    toAnchor: RouteRelationshipSchema,
    fromAnchor: RouteRelationshipSchema,
  }),
]);

const SelectedSchema = Schema.Struct({
  provider: Schema.Literals(["claude-code", "codex-cli", "mistral-vibe"]),
  model: Schema.NonEmptyString,
  effort: Schema.NonEmptyString,
});

const RoutingRecordSchema = Schema.Struct({
  requested: ModelAtEffortSchema,
  route: RouteSchema,
  selected: SelectedSchema,
  relationship: RouteRelationshipSchema,
});

export const ReviewRecordManifestV0_45_0Schema = Schema.Struct({
  $schema: SchemaUrlSchema,
  kind: Schema.Literal("review"),
  runId: Schema.NonEmptyString,
  review: Schema.Literals(["compliance-review", "code-review"]),
  routing: RoutingRecordSchema,
});

export type ReviewRecordManifestV0_45_0 = Schema.Schema.Type<
  typeof ReviewRecordManifestV0_45_0Schema
>;

export const decodeReviewRecordManifestV0_45_0 = Schema.decodeUnknownResult(
  ReviewRecordManifestV0_45_0Schema,
  { onExcessProperty: "error", reportInput: true },
);
