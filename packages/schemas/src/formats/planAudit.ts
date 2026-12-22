// The two documents of a plan audit: the request phax writes on a plan
// auditor's stdin and the report the auditor prints. Both are born with
// `$schema`: no pre-schema shape, and a document without `$schema` is
// unreadable. Both refuse a key they do not name. Each current shape, named by
// `CURRENT_SHAPES`, is phax's own file schema and decoder.
import {
  PlanAuditReportFileSchema,
  PlanAuditRequestFileSchema,
  decodePlanAuditReportFile,
  decodePlanAuditRequestFile,
  type PlanAuditReportFile,
  type PlanAuditRequestFile,
} from "../../../../src/schemas/planAudit.js";
import { CURRENT_SHAPES } from "../generated/index.js";
import type { ParsedShape } from "../parsed.js";
import { defineFormat, type CurrentShapeName } from "../shapes.js";

// ── plan audit request

export type PlanAuditRequestShapes = {
  [K in CurrentShapeName<"plan-audit-request">]: PlanAuditRequestFile;
};

/** The id of every plan audit request shape the package reads. */
export type PlanAuditRequestShape = keyof PlanAuditRequestShapes;

export const planAuditRequestFormat = defineFormat<PlanAuditRequestShapes>({
  id: "plan-audit-request",
  label: "plan audit request",
  preSchema: null,
  releases: [],
  current: {
    name: CURRENT_SHAPES["plan-audit-request"],
    shape: { schema: PlanAuditRequestFileSchema, decode: decodePlanAuditRequestFile },
  },
});

/** Reads a plan audit request: what phax writes on an auditor's stdin. Never throws. */
export const parsePlanAuditRequest: (input: unknown) => ParsedShape<PlanAuditRequestShapes> =
  planAuditRequestFormat.parse;

/** The latest plan audit request: phax's in-memory value, with no `$schema`. */
export type LatestPlanAuditRequest = Omit<PlanAuditRequestFile, "$schema">;

/** Upgrades a parsed plan audit request in memory: drops `$schema`. */
export function toLatestPlanAuditRequest(value: PlanAuditRequestFile): LatestPlanAuditRequest {
  const { $schema: _schema, ...requested } = value;
  return requested;
}

// ── plan audit report

export type PlanAuditReportShapes = {
  [K in CurrentShapeName<"plan-audit-report">]: PlanAuditReportFile;
};

/** The id of every plan audit report shape the package reads. */
export type PlanAuditReportShape = keyof PlanAuditReportShapes;

export const planAuditReportFormat = defineFormat<PlanAuditReportShapes>({
  id: "plan-audit-report",
  label: "plan audit report",
  preSchema: null,
  releases: [],
  current: {
    name: CURRENT_SHAPES["plan-audit-report"],
    shape: { schema: PlanAuditReportFileSchema, decode: decodePlanAuditReportFile },
  },
});

/** Reads a plan audit report: what an auditor prints on stdout. Never throws. */
export const parsePlanAuditReport: (input: unknown) => ParsedShape<PlanAuditReportShapes> =
  planAuditReportFormat.parse;

/** The latest plan audit report: phax's in-memory value, with no `$schema`. */
export type LatestPlanAuditReport = Omit<PlanAuditReportFile, "$schema">;

/** Upgrades a parsed plan audit report in memory: drops `$schema`. */
export function toLatestPlanAuditReport(value: PlanAuditReportFile): LatestPlanAuditReport {
  const { $schema: _schema, ...reported } = value;
  return reported;
}
