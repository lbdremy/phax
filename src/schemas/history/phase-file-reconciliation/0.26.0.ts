// The frozen 0.26.0 shape of `phase-file-reconciliation`: the
// file-reconciliation.json phax 0.26.0 through 0.46.x wrote, `$schema` first,
// with `reviewCorrections` and no `deviations`. A planned file renamed away or
// deleted was still listed as missing. Unknown keys are ignored. Never edit
// this module: packages/schemas/history.lock.json pins its bytes. In phax, only
// src/schemas/persisted.ts may import it; the schemas package lists it as the
// format's 0.26.0 release.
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
    /^https:\/\/docs\.phax\.run\/schemas\/phase-file-reconciliation\/(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\.json$/,
  ),
).pipe(
  Schema.annotate({
    description:
      "The phase-file-reconciliation format's shape, named by the phax release that last changed it (not necessarily the release that wrote this file): https://docs.phax.run/schemas/phase-file-reconciliation/<X.Y.Z>.json",
  }),
);

export const PhaseFileReconciliationV0_26_0Schema = Schema.Struct({
  $schema: SchemaUrlSchema,
  phaseId: Schema.NonEmptyString,
  createdAsPlanned: Schema.Array(Schema.String),
  editedAsPlanned: Schema.Array(Schema.String),
  missingPlannedCreate: Schema.Array(Schema.String),
  missingPlannedEdit: Schema.Array(Schema.String),
  createdButPlannedEdit: Schema.Array(Schema.String),
  editedButPlannedCreate: Schema.Array(Schema.String),
  unplannedCreated: Schema.Array(Schema.String),
  unplannedEdited: Schema.Array(Schema.String),
  optionalTouched: Schema.Array(Schema.String),
  deletions: Schema.Array(Schema.String),
  renames: Schema.Array(Schema.Struct({ from: Schema.String, to: Schema.String })),
  reviewCorrections: Schema.Array(Schema.String).annotate({
    description: "Paths a person changed at an interactive stop: never a deviation.",
  }),
  hasDeviations: Schema.Boolean,
});

export type PhaseFileReconciliationV0_26_0 = Schema.Schema.Type<
  typeof PhaseFileReconciliationV0_26_0Schema
>;

export const decodePhaseFileReconciliationV0_26_0 = Schema.decodeUnknownResult(
  PhaseFileReconciliationV0_26_0Schema,
  { reportInput: true },
);
