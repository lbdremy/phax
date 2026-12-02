import { Schema, type Types } from "effect";
import { DecisionRecordManifestFileSchema, type DecisionRecordManifest } from "./decisionRecord.js";
import { ReviewRecordManifestFileSchema, type ReviewRecordManifest } from "./reviewRecord.js";
import { RevisionRecordManifestFileSchema, type RevisionRecordManifest } from "./revisionRecord.js";
import { ProviderIdSchema } from "./providerId.js";
import { RoutingRecordSchema, type RoutingRecord } from "./routeRecord.js";
import {
  RecordShapeSchema,
  RunRecordManifestFileSchema,
  TokenUsageSchema,
  type RunRecordManifest,
} from "./runRecord.js";
import { schemaUrlField } from "./schemaUrl.js";

/**
 * An authoring session ends in one of two ways: its artifact commit landed, or
 * it did not (the agent failed, its document was rejected, or the commit
 * failed). There is no pause: a headless session is resumed at most once, to
 * retry a refused document, and never waits on a person.
 */
export const AuthoringRecordOutcomeSchema = Schema.Literals(["committed", "failed"]);

export type AuthoringRecordOutcome = Schema.Schema.Type<typeof AuthoringRecordOutcomeSchema>;

/**
 * Whether the session was resumed to retry a refused document: `none` when
 * its first answer was the only one, `retried` once the resume was attempted
 * (even when the resume itself failed).
 */
const AuthoringRecordRetrySchema = Schema.Literals(["none", "retried"]);

export type AuthoringRecordRetry = Schema.Schema.Type<typeof AuthoringRecordRetrySchema>;

/**
 * The manifest (`record.json`) of one headless authoring session, keyed
 * `authoring/<authoringId>` on `phax/records/v1`. A distinct kind beside the
 * phase manifest (`RunRecordManifestFileSchema`). Like the phase manifest,
 * `sourceSha` is a back-reference to the artifact commit and is absent when
 * the session did not commit; the record's address is the `Authoring-Id`.
 */
const authoringRecordManifestFields = {
  kind: Schema.Literal("authoring"),
  authoringId: Schema.NonEmptyString,
  /** Repo-relative path of the artifact the session authored (or would have). */
  artifact: Schema.NonEmptyString,
  artifactKind: Schema.Literals(["spec", "plan"]),
  shape: RecordShapeSchema,
  sourceSha: Schema.optional(Schema.NonEmptyString),
  provider: ProviderIdSchema,
  model: Schema.NonEmptyString,
  effort: Schema.NonEmptyString,
  /** The routing the session ran on: the model asked for, the route, and the relationship. */
  routing: RoutingRecordSchema,
  outcome: AuthoringRecordOutcomeSchema,
  retry: AuthoringRecordRetrySchema,
  /** Every turn of the session: the first answer and, when retried, the retry. */
  usage: TokenUsageSchema,
};

/** An authoring record manifest as phax writes it, without `$schema`: its routing recorded. */
export type WrittenAuthoringRecordManifest = Types.Simplify<
  Schema.Struct.Type<typeof authoringRecordManifestFields>
>;

/**
 * An authoring record manifest in memory: never a `version`, never a
 * `$schema`. `routing` is null (not recorded) for a manifest of a shape older
 * than the field: phax never guesses the route an older session ran on, and
 * always writes one.
 */
export type AuthoringRecordManifest = Types.Simplify<
  Omit<WrittenAuthoringRecordManifest, "routing"> & { readonly routing: RoutingRecord | null }
>;

/**
 * An authoring manifest of a frozen shape, which recorded no routing, with
 * `routing: null` (not recorded) right after `effort`.
 */
export function withUnrecordedAuthoringRouting(
  manifest: Omit<AuthoringRecordManifest, "routing">,
): AuthoringRecordManifest {
  const {
    kind,
    authoringId,
    artifact,
    artifactKind,
    shape,
    sourceSha,
    provider,
    model,
    effort,
    ...tail
  } = manifest;
  return {
    kind,
    authoringId,
    artifact,
    artifactKind,
    shape,
    ...(sourceSha !== undefined ? { sourceSha } : {}),
    provider,
    model,
    effort,
    routing: null,
    ...tail,
  };
}

/**
 * An authoring record's `record.json` as phax writes it: `$schema` first, then
 * the manifest's fields. Unknown keys are rejected.
 */
export const AuthoringRecordManifestFileSchema = Schema.Struct({
  $schema: schemaUrlField("authoring-record-manifest"),
  ...authoringRecordManifestFields,
});

export type AuthoringRecordManifestFile = Schema.Schema.Type<
  typeof AuthoringRecordManifestFileSchema
>;

export const decodeAuthoringRecordManifestFile = Schema.decodeUnknownResult(
  AuthoringRecordManifestFileSchema,
  { onExcessProperty: "error", reportInput: true },
);

export const encodeAuthoringRecordManifest = Schema.encodeSync(AuthoringRecordManifestFileSchema);

/**
 * Any `record.json` on the records branch, in memory: a phase record, an
 * authoring record, a decision record, a review record or a revision record.
 */
export type RecordManifest =
  | RunRecordManifest
  | AuthoringRecordManifest
  | DecisionRecordManifest
  | ReviewRecordManifest
  | RevisionRecordManifest;

/** Any `record.json` as phax writes it: the union of the five file schemas. */
export const RecordManifestFileSchema = Schema.Union([
  RunRecordManifestFileSchema,
  AuthoringRecordManifestFileSchema,
  DecisionRecordManifestFileSchema,
  ReviewRecordManifestFileSchema,
  RevisionRecordManifestFileSchema,
]);

export type RecordManifestFile = Schema.Schema.Type<typeof RecordManifestFileSchema>;

/**
 * The `record-manifest` union the schemas package renders: the file union.
 * @alias
 */
export const RecordManifestSchema = RecordManifestFileSchema;

export const decodeRecordManifestFile = Schema.decodeUnknownResult(RecordManifestFileSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

export function isAuthoringRecordManifest(
  manifest: RecordManifest,
): manifest is AuthoringRecordManifest {
  return "kind" in manifest && manifest.kind === "authoring";
}
