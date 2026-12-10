// The frozen pre-schema shape of `global-file-reconciliation`: the run's files
// across every phase, as phax wrote `global-file-reconciliation.json` without
// `$schema` or `version` until the release that stamps it. Two unversioned
// shapes, as git history reads them (src/domain/reconciliation/global.ts):
// - after review corrections, from 0.26.0 (8efd259b): every entry carries
//   `reviewCorrectedInPhases`, and its status may be `review-corrected`;
// - before them, from 0.8.3 (396687da, which brought `optionalInPhases`): no
//   `reviewCorrectedInPhases`, and no `review-corrected` status.
// The newer shape is tried first. Extra keys are ignored, as phax's reader
// before `$schema` ignored them. Never edit this module:
// packages/schemas/history.lock.json pins its bytes. In phax, only
// src/schemas/persisted.ts may import it. The schemas package re-exports its
// schema and type.
import { Schema } from "effect";

// The actions phax wrote as a file's actual actions without `$schema`.
const ActualActionSchema = Schema.Union([
  Schema.Literal("added"),
  Schema.Literal("modified"),
  Schema.Literal("deleted"),
  Schema.Literal("renamed"),
]);

// The actions phax wrote as a file's expected actions without `$schema`.
const ExpectedActionSchema = Schema.Union([Schema.Literal("create"), Schema.Literal("edit")]);

// The attention marks phax wrote without `$schema`.
const AttentionSchema = Schema.Union([Schema.Literal("ok"), Schema.Literal("review")]);

// The statuses phax wrote before review corrections.
const StatusBeforeReviewCorrectionsSchema = Schema.Union([
  Schema.Literal("matched"),
  Schema.Literal("missing"),
  Schema.Literal("unplanned"),
  Schema.Literal("optional-touched"),
  Schema.Literal("extra-touch"),
  Schema.Literal("partially-matched"),
  Schema.Literal("action-mismatch"),
  Schema.Literal("deleted"),
  Schema.Literal("renamed"),
  Schema.Literal("unknown"),
]);

// The statuses phax wrote after review corrections.
const StatusSchema = Schema.Union([
  Schema.Literal("matched"),
  Schema.Literal("missing"),
  Schema.Literal("unplanned"),
  Schema.Literal("optional-touched"),
  Schema.Literal("extra-touch"),
  Schema.Literal("partially-matched"),
  Schema.Literal("action-mismatch"),
  Schema.Literal("deleted"),
  Schema.Literal("renamed"),
  Schema.Literal("unknown"),
  Schema.Literal("review-corrected"),
]);

const EntrySchema = Schema.Struct({
  path: Schema.String,
  plannedInPhases: Schema.Array(Schema.String),
  touchedInPhases: Schema.Array(Schema.String),
  optionalInPhases: Schema.Array(Schema.String),
  expectedActions: Schema.Array(ExpectedActionSchema),
  actualActions: Schema.Array(ActualActionSchema),
  planned: Schema.Boolean,
  unplanned: Schema.Boolean,
  missing: Schema.Boolean,
  extraTouch: Schema.Boolean,
  attention: AttentionSchema,
  reviewCorrectedInPhases: Schema.Array(Schema.String),
  status: StatusSchema,
});

const EntryBeforeReviewCorrectionsSchema = Schema.Struct({
  path: Schema.String,
  plannedInPhases: Schema.Array(Schema.String),
  touchedInPhases: Schema.Array(Schema.String),
  optionalInPhases: Schema.Array(Schema.String),
  expectedActions: Schema.Array(ExpectedActionSchema),
  actualActions: Schema.Array(ActualActionSchema),
  planned: Schema.Boolean,
  unplanned: Schema.Boolean,
  missing: Schema.Boolean,
  extraTouch: Schema.Boolean,
  attention: AttentionSchema,
  status: StatusBeforeReviewCorrectionsSchema,
});

const AfterReviewCorrectionsSchema = Schema.Struct({
  files: Schema.Array(EntrySchema),
  unplanned: Schema.Array(EntrySchema),
  missing: Schema.Array(EntrySchema),
  attentionPoints: Schema.Array(EntrySchema),
});

const BeforeReviewCorrectionsSchema = Schema.Struct({
  files: Schema.Array(EntryBeforeReviewCorrectionsSchema),
  unplanned: Schema.Array(EntryBeforeReviewCorrectionsSchema),
  missing: Schema.Array(EntryBeforeReviewCorrectionsSchema),
  attentionPoints: Schema.Array(EntryBeforeReviewCorrectionsSchema),
});

export const GlobalFileReconciliationPreSchemaSchema = Schema.Union([
  AfterReviewCorrectionsSchema,
  BeforeReviewCorrectionsSchema,
]);

export type GlobalFileReconciliationPreSchema = Schema.Schema.Type<
  typeof GlobalFileReconciliationPreSchemaSchema
>;

// Extra keys are ignored, as phax's reader before `$schema` ignored them.
export const decodeGlobalFileReconciliationPreSchema = Schema.decodeUnknownResult(
  GlobalFileReconciliationPreSchemaSchema,
  { reportInput: true },
);
