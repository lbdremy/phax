// The `global-file-reconciliation` document:
// `<run folder>/global-file-reconciliation.json`, the run's files across every
// phase. `phax review-handoff` and run completion write it with `$schema` first
// and no `version`; any key it does not name is refused. A file written before
// `$schema` (either of its two unversioned shapes) is read by the frozen
// pre-schema module, through the bridge (src/schemas/persisted.ts) only, which
// lifts an entry written before review corrections with
// `reviewCorrectedInPhases: []`. `plans overlap --landed`, adjust-plan and
// review-code read it from live and archived runs.
import { Schema } from "effect";
import { schemaUrlField } from "./schemaUrl.js";

const ActualActionSchema = Schema.Union([
  Schema.Literal("added"),
  Schema.Literal("modified"),
  Schema.Literal("deleted"),
  Schema.Literal("renamed"),
]);

const ExpectedActionSchema = Schema.Union([Schema.Literal("create"), Schema.Literal("edit")]);

const GlobalFileStatusSchema = Schema.Union([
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

const GlobalFileEntrySchema = Schema.Struct({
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
  attention: Schema.Union([Schema.Literal("ok"), Schema.Literal("review")]),
  reviewCorrectedInPhases: Schema.Array(Schema.String),
  status: GlobalFileStatusSchema,
});

export const GlobalFileReconciliationFileSchema = Schema.Struct({
  $schema: schemaUrlField("global-file-reconciliation"),
  files: Schema.Array(GlobalFileEntrySchema),
  unplanned: Schema.Array(GlobalFileEntrySchema),
  missing: Schema.Array(GlobalFileEntrySchema),
  attentionPoints: Schema.Array(GlobalFileEntrySchema),
});

export type GlobalFileReconciliationFile = Schema.Schema.Type<
  typeof GlobalFileReconciliationFileSchema
>;

/** The global file reconciliation in memory: the file without its `$schema`. */
export type GlobalFileReconciliation = Omit<GlobalFileReconciliationFile, "$schema">;

export type GlobalFileEntry = Schema.Schema.Type<typeof GlobalFileEntrySchema>;

export const decodeGlobalFileReconciliationFile = Schema.decodeUnknownResult(
  GlobalFileReconciliationFileSchema,
  { onExcessProperty: "error", reportInput: true },
);

export const encodeGlobalFileReconciliationFile = Schema.encodeSync(
  GlobalFileReconciliationFileSchema,
);
