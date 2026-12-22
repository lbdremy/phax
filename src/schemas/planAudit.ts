// The two documents of a plan audit: the request phax writes on a plan
// auditor's stdin and the report the auditor prints. Both are born with
// `$schema`, every key required and any other key refused. phax writes the
// request and never reads it back; it reads the report by its own `$schema`.
import { Schema } from "effect";
import { schemaUrlField } from "./schemaUrl.js";

const PlanAuditFindingSchema = Schema.Struct({
  message: Schema.NonEmptyString,
  phases: Schema.Array(Schema.NonEmptyString),
});

// ── plan audit request

/**
 * A `plan-audit-request` document: what phax writes on a plan auditor's
 * stdin. Exactly these two keys; any other key is refused.
 */
export const PlanAuditRequestFileSchema = Schema.Struct({
  $schema: schemaUrlField("plan-audit-request"),
  phases: Schema.Array(
    Schema.Struct({
      id: Schema.NonEmptyString,
      files: Schema.Array(Schema.NonEmptyString),
    }),
  ),
});

export type PlanAuditRequestFile = Schema.Schema.Type<typeof PlanAuditRequestFileSchema>;

export const decodePlanAuditRequestFile = Schema.decodeUnknownResult(PlanAuditRequestFileSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

// ── plan audit report

/**
 * A `plan-audit-report` document: what a plan auditor prints on stdout.
 * Exactly these two keys; any other key is refused.
 */
export const PlanAuditReportFileSchema = Schema.Struct({
  $schema: schemaUrlField("plan-audit-report"),
  findings: Schema.Array(PlanAuditFindingSchema),
});

export type PlanAuditReportFile = Schema.Schema.Type<typeof PlanAuditReportFileSchema>;

export const decodePlanAuditReportFile = Schema.decodeUnknownResult(PlanAuditReportFileSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

// ── unversioned answer (removed when the lint reads the report above)

const PlanAuditResponseSchema = Schema.Struct({
  findings: Schema.Array(PlanAuditFindingSchema),
});

export type PlanAuditResponse = Schema.Schema.Type<typeof PlanAuditResponseSchema>;

export const decodePlanAuditResponse = Schema.decodeUnknownResult(PlanAuditResponseSchema, {
  reportInput: true,
});
