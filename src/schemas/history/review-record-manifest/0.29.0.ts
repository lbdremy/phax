// The frozen 0.29.0 shape of `review-record-manifest`: the `record.json`
// phax 0.29.0 through 0.45.x wrote for a run-level review entry, `$schema`
// first. The format was born with it: the review's kind and run, and no
// routing. Never edit this module: packages/schemas/history.lock.json pins its
// bytes. In phax, only src/schemas/persisted.ts may import it. The schemas
// package lists it as the format's 0.29.0 release.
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

export const ReviewRecordManifestV0_29_0Schema = Schema.Struct({
  $schema: SchemaUrlSchema,
  kind: Schema.Literal("review"),
  runId: Schema.NonEmptyString,
  review: Schema.Literals(["compliance-review", "code-review"]),
});

export type ReviewRecordManifestV0_29_0 = Schema.Schema.Type<
  typeof ReviewRecordManifestV0_29_0Schema
>;

export const decodeReviewRecordManifestV0_29_0 = Schema.decodeUnknownResult(
  ReviewRecordManifestV0_29_0Schema,
  { onExcessProperty: "error", reportInput: true },
);
