import { Schema, type Types } from "effect";
import { CodeReviewDoctrineSourceSchema, type CodeReviewDoctrineSource } from "./doctrineSource.js";
import { RoutingRecordSchema, type RoutingRecord } from "./routeRecord.js";
import { schemaUrlField } from "./schemaUrl.js";

/**
 * The run-level reviews a review entry can carry. `code-review` joins the set
 * with the headless code review; nothing writes it before then.
 */
export const ReviewRecordKindSchema = Schema.Literals(["compliance-review", "code-review"]);

export type ReviewRecordKind = Schema.Schema.Type<typeof ReviewRecordKindSchema>;

export const isReviewRecordKind = Schema.is(ReviewRecordKindSchema);

/** The review's own file, named by its kind: the one artifact a review entry carries. */
export const REVIEW_RECORD_FILES: { readonly [K in ReviewRecordKind]: string } = {
  "compliance-review": "compliance-review.json",
  "code-review": "code-review.json",
};

/**
 * The manifest (`record.json`) of one review entry, keyed `<runId>/<review>` on
 * `phax/records/v1` beside the run's phase records. A distinct kind beside the
 * phase, authoring and decision manifests. It records no shape, usage or source
 * sha: the review's own file is the entry's only other file. `routing` names
 * the routing the review's session ran on.
 */
const reviewRecordManifestFields = {
  kind: Schema.Literal("review"),
  runId: Schema.NonEmptyString,
  /** The routing the review ran on: the model asked for, the route, and the relationship. */
  routing: RoutingRecordSchema,
};

// The code review follows a doctrine and names it; the compliance review follows
// none, so its member has no `doctrine` and refuses one.
const codeReviewFields = {
  kind: reviewRecordManifestFields.kind,
  runId: reviewRecordManifestFields.runId,
  review: Schema.Literal("code-review"),
  routing: reviewRecordManifestFields.routing,
  /**
   * Each doctrine the review followed: the default review skill, or the
   * project's doctrine at the run base, with the sha256 of the exact text sent.
   */
  doctrine: Schema.Array(CodeReviewDoctrineSourceSchema),
};

const complianceReviewFields = {
  kind: reviewRecordManifestFields.kind,
  runId: reviewRecordManifestFields.runId,
  review: Schema.Literal("compliance-review"),
  routing: reviewRecordManifestFields.routing,
};

/**
 * A review record manifest as phax writes it, without `$schema`: its routing
 * recorded, and for a code review its doctrine.
 */
export type WrittenReviewRecordManifest =
  | Types.Simplify<Schema.Struct.Type<typeof codeReviewFields>>
  | Types.Simplify<Schema.Struct.Type<typeof complianceReviewFields>>;

/**
 * A review record manifest in memory: never a `$schema`. `routing` is null
 * (not recorded) for a manifest of a shape older than the field, and a
 * code-review member's `doctrine` is null (not recorded) for one older than
 * that field: phax never guesses the route or the doctrine an older review
 * ran on, and always writes both. A compliance review has no doctrine.
 */
export type ReviewRecordManifest =
  | {
      readonly kind: "review";
      readonly runId: string;
      readonly review: "code-review";
      readonly routing: RoutingRecord | null;
      readonly doctrine: readonly CodeReviewDoctrineSource[] | null;
    }
  | {
      readonly kind: "review";
      readonly runId: string;
      readonly review: "compliance-review";
      readonly routing: RoutingRecord | null;
    };

/**
 * A review manifest of a frozen shape, which recorded no doctrine: the
 * in-memory manifest, a code review's `doctrine` set to null (not recorded)
 * after `routing`. A compliance review follows none and gets none.
 */
export function withUnrecordedReviewDoctrine(manifest: {
  readonly kind: "review";
  readonly runId: string;
  readonly review: ReviewRecordKind;
  readonly routing: RoutingRecord | null;
}): ReviewRecordManifest {
  const { kind, runId, review, routing } = manifest;
  return review === "code-review"
    ? { kind, runId, review, routing, doctrine: null }
    : { kind, runId, review, routing };
}

/**
 * A review record's `record.json` as phax writes it: `$schema` first, then the
 * manifest's fields. Born with `$schema`. Every key is required and unknown
 * keys are rejected: `review` selects the member, and only the code review's
 * carries `doctrine`.
 */
export const ReviewRecordManifestFileSchema = Schema.Union([
  Schema.Struct({
    $schema: schemaUrlField("review-record-manifest"),
    ...codeReviewFields,
  }),
  Schema.Struct({
    $schema: schemaUrlField("review-record-manifest"),
    ...complianceReviewFields,
  }),
]);

export type ReviewRecordManifestFile = Schema.Schema.Type<typeof ReviewRecordManifestFileSchema>;

export const decodeReviewRecordManifestFile = Schema.decodeUnknownResult(
  ReviewRecordManifestFileSchema,
  { onExcessProperty: "error", reportInput: true },
);

export const encodeReviewRecordManifest = Schema.encodeSync(ReviewRecordManifestFileSchema);

export function isReviewRecordManifest(manifest: object): manifest is ReviewRecordManifest {
  return "kind" in manifest && manifest.kind === "review";
}
