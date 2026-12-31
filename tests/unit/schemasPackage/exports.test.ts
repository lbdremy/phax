import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FORMAT_DEFINITIONS } from "../../../packages/schemas/build/jsonSchemas.js";
import * as entry from "../../../packages/schemas/src/index.js";
import * as authoringRecordManifestV0_17_0 from "../../../src/schemas/history/authoring-record-manifest/0.17.0.js";
import * as authoringRecordManifestV0_30_0 from "../../../src/schemas/history/authoring-record-manifest/0.30.0.js";
import * as authoringRecordManifestV0_45_0 from "../../../src/schemas/history/authoring-record-manifest/0.45.0.js";
import * as briefRecordV0_20_0 from "../../../src/schemas/history/brief-record/0.20.0.js";
import * as reviewRecordManifestV0_29_0 from "../../../src/schemas/history/review-record-manifest/0.29.0.js";
import * as revisionRecordManifestV0_38_0 from "../../../src/schemas/history/revision-record-manifest/0.38.0.js";
import * as revisionRecordManifestV0_45_0 from "../../../src/schemas/history/revision-record-manifest/0.45.0.js";
import * as planDocumentV0_17_0 from "../../../src/schemas/history/plan-document/0.17.0.js";
import * as planDocumentV0_20_0 from "../../../src/schemas/history/plan-document/0.20.0.js";
import * as planDocumentV0_25_0 from "../../../src/schemas/history/plan-document/0.25.0.js";
import * as planDocumentV0_26_0 from "../../../src/schemas/history/plan-document/0.26.0.js";
import * as specDocumentV0_17_0 from "../../../src/schemas/history/spec-document/0.17.0.js";
import * as specDocumentV0_25_0 from "../../../src/schemas/history/spec-document/0.25.0.js";
import * as phaseStatusV0_17_0 from "../../../src/schemas/history/phase-status/0.17.0.js";
import * as phaxPlanV0_17_0 from "../../../src/schemas/history/phax-plan/0.17.0.js";
import * as costLedgerV0_26_0 from "../../../src/schemas/history/cost-ledger/0.26.0.js";
import * as reviewStopV0_26_0 from "../../../src/schemas/history/review-stop/0.26.0.js";
import * as runListV0_26_0 from "../../../src/schemas/history/run-list/0.26.0.js";
import * as runListV0_30_0 from "../../../src/schemas/history/run-list/0.30.0.js";
import * as phaxPlanV0_26_0 from "../../../src/schemas/history/phax-plan/0.26.0.js";
import * as planApprovalRecordV0_19_0 from "../../../src/schemas/history/plan-approval-record/0.19.0.js";
import * as specApprovalRecordV0_19_0 from "../../../src/schemas/history/spec-approval-record/0.19.0.js";
import * as authoringRecordManifest from "../../../src/schemas/history/authoring-record-manifest/pre-schema.js";
import * as codeReviewSession from "../../../src/schemas/history/code-review-session/pre-schema.js";
import * as publication from "../../../src/schemas/history/publication/pre-schema.js";
import * as agentBinding from "../../../src/schemas/history/agent-binding/pre-schema.js";
import * as modelResolution from "../../../src/schemas/history/model-resolution/pre-schema.js";
import * as globalFileReconciliation from "../../../src/schemas/history/global-file-reconciliation/pre-schema.js";
import * as configSnapshot from "../../../src/schemas/history/config-snapshot/pre-schema.js";
import * as securityPosture from "../../../src/schemas/history/security-posture/pre-schema.js";
import * as adjustPlanSession from "../../../src/schemas/history/adjust-plan-session/pre-schema.js";
import * as phaxConfig from "../../../src/schemas/history/phax-config/pre-schema.js";
import * as phaxUserOverlay from "../../../src/schemas/history/phax-user-overlay/pre-schema.js";
import * as complianceReview from "../../../src/schemas/history/compliance-review/pre-schema.js";
import * as gateAttribution from "../../../src/schemas/history/gate-attribution/pre-schema.js";
import * as phaseFileReconciliation from "../../../src/schemas/history/phase-file-reconciliation/pre-schema.js";
import * as phaseRecordManifest from "../../../src/schemas/history/phase-record-manifest/pre-schema.js";
import * as phaseStatus from "../../../src/schemas/history/phase-status/pre-schema.js";
import * as phaxPlan from "../../../src/schemas/history/phax-plan/pre-schema.js";
import * as planApprovals from "../../../src/schemas/history/plan-approvals/pre-schema.js";
import * as planDocument from "../../../src/schemas/history/plan-document/pre-schema.js";
import * as registry from "../../../src/schemas/history/registry/pre-schema.js";
import * as runStatus from "../../../src/schemas/history/run-status/pre-schema.js";
import * as specApprovals from "../../../src/schemas/history/spec-approvals/pre-schema.js";
import * as specDocument from "../../../src/schemas/history/spec-document/pre-schema.js";
import {
  FORMAT_IDS,
  PRE_SCHEMA_FORMAT_IDS,
  type FormatId,
  type PreSchemaFormatId,
} from "../../../src/schemas/schemaUrl.js";

/** The frozen module under src/schemas/history/ of each format with a pre-schema shape. */
const FROZEN_MODULES: { readonly [F in PreSchemaFormatId]: object } = {
  registry,
  "run-status": runStatus,
  "phase-status": phaseStatus,
  "phax-plan": phaxPlan,
  "compliance-review": complianceReview,
  "plan-approvals": planApprovals,
  "spec-approvals": specApprovals,
  "phase-record-manifest": phaseRecordManifest,
  "authoring-record-manifest": authoringRecordManifest,
  "gate-attribution": gateAttribution,
  "phase-file-reconciliation": phaseFileReconciliation,
  "spec-document": specDocument,
  "plan-document": planDocument,
  "code-review-session": codeReviewSession,
  publication,
  "agent-binding": agentBinding,
  "model-resolution": modelResolution,
  "global-file-reconciliation": globalFileReconciliation,
  "config-snapshot": configSnapshot,
  "security-posture": securityPosture,
  "adjust-plan-session": adjustPlanSession,
  "phax-config": phaxConfig,
  "phax-user-overlay": phaxUserOverlay,
};

function pascal(id: FormatId): string {
  return id
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
}

const packageRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "packages",
  "schemas",
);

describe("schemas package entry", () => {
  it("exports exactly parseDocument, each format's schema, pre-schema schema, parse and upgrade, and the unknown marker at runtime", () => {
    expect(Object.keys(entry).toSorted()).toEqual([
      "AcceptanceRequestSchema",
      "AdjustPlanSessionPreSchemaSchema",
      "AdjustPlanSessionSchema",
      "AgentBindingPreSchemaSchema",
      "AgentBindingSchema",
      "ArchitectureReportSchema",
      "ArchitectureRequestSchema",
      "ArtifactStatusSchema",
      "ArtifactStatusV0_34_0Schema",
      "AuthoringRecordManifestPreSchemaSchema",
      "AuthoringRecordManifestSchema",
      "AuthoringRecordManifestV0_17_0Schema",
      "AuthoringRecordManifestV0_23_0Schema",
      "AuthoringRecordManifestV0_30_0Schema",
      "AuthoringRecordManifestV0_45_0Schema",
      "BriefRecordSchema",
      "BriefRecordV0_20_0Schema",
      "BriefReportSchema",
      "BriefRequestSchema",
      "CodeReviewAnswerSchema",
      "CodeReviewSchema",
      "CodeReviewSessionPreSchemaSchema",
      "CodeReviewSessionSchema",
      "CodeReviewV0_29_0Schema",
      "CodeReviewV0_32_0Schema",
      "ComplianceReviewAnswerSchema",
      "ComplianceReviewPreSchemaSchema",
      "ComplianceReviewSchema",
      "ComplianceReviewV0_17_0Schema",
      "ComplianceReviewV0_32_0Schema",
      "ConfigSnapshotPreSchemaSchema",
      "ConfigSnapshotSchema",
      "CostLedgerSchema",
      "CostLedgerV0_25_0Schema",
      "CostLedgerV0_26_0Schema",
      "DecideVerdictsSchema",
      "DecisionRecordManifestSchema",
      "DecisionRecordManifestV0_25_0Schema",
      "DecisionRecordManifestV0_28_0Schema",
      "DecisionRecordManifestV0_30_0Schema",
      "DecisionRecordManifestV0_34_0Schema",
      "DoRequestSchema",
      "DoRequestV0_51_0Schema",
      "DoTaskSchema",
      "FindingFateEntrySchema",
      "FindingFateRecordManifestSchema",
      "FindingListSchema",
      "FindingListV0_40_0Schema",
      "FindingListV0_44_0Schema",
      "FirstReadingSchema",
      "FirstReadingV0_26_0Schema",
      "GateAttributionPreSchemaSchema",
      "GateAttributionSchema",
      "GateAttributionV0_17_0Schema",
      "GateAttributionV0_20_0Schema",
      "GateAttributionV0_21_0Schema",
      "GateAttributionV0_26_0Schema",
      "GateAttributionV0_31_0Schema",
      "GateAttributionV0_33_0Schema",
      "GateAttributionV0_43_0Schema",
      "GateAttributionV0_45_0Schema",
      "GateReportSchema",
      "GateRequestSchema",
      "GlobalFileReconciliationPreSchemaSchema",
      "GlobalFileReconciliationSchema",
      "HandDecisionAnswerSchema",
      "HandDecisionAnswerV0_25_0Schema",
      "HandoffFindingsSchema",
      "InteractiveHandoffSchema",
      "InteractiveHandoffV0_26_0Schema",
      "InteractiveSessionSchema",
      "InteractiveSessionV0_26_0Schema",
      "MessageLineSchema",
      "ModelResolutionPreSchemaSchema",
      "ModelResolutionSchema",
      "ModelResolutionV0_47_0Schema",
      "OracleRequestV0_26_0Schema",
      "PhaseFileReconciliationPreSchemaSchema",
      "PhaseFileReconciliationSchema",
      "PhaseFileReconciliationV0_17_0Schema",
      "PhaseFileReconciliationV0_26_0Schema",
      "PhaseHandoffSchema",
      "PhaseRecordManifestPreSchemaSchema",
      "PhaseRecordManifestSchema",
      "PhaseRecordManifestV0_17_0Schema",
      "PhaseRecordManifestV0_26_0Schema",
      "PhaseRecordManifestV0_30_0Schema",
      "PhaseRecordManifestV0_33_0Schema",
      "PhaseRecordManifestV0_34_0Schema",
      "PhaseRecordManifestV0_43_0Schema",
      "PhaseStatusPreSchemaSchema",
      "PhaseStatusSchema",
      "PhaseStatusV0_17_0Schema",
      "PhaseStatusV0_20_0Schema",
      "PhaseStatusV0_26_0Schema",
      "PhaxConfigPreSchemaSchema",
      "PhaxConfigSchema",
      "PhaxConfigV0_48_0Schema",
      "PhaxConfigV0_51_0Schema",
      "PhaxPlanExtractionSchema",
      "PhaxPlanExtractionV0_32_0Schema",
      "PhaxPlanExtractionV0_33_0Schema",
      "PhaxPlanPreSchemaSchema",
      "PhaxPlanSchema",
      "PhaxPlanV0_17_0Schema",
      "PhaxPlanV0_26_0Schema",
      "PhaxPlanV0_28_0Schema",
      "PhaxPlanV0_32_0Schema",
      "PhaxPlanV0_33_0Schema",
      "PhaxPlanV0_38_0Schema",
      "PhaxUserOverlayPreSchemaSchema",
      "PhaxUserOverlaySchema",
      "PlanApprovalRecordSchema",
      "PlanApprovalRecordV0_19_0Schema",
      "PlanApprovalRecordV0_25_0Schema",
      "PlanApprovalsPreSchemaSchema",
      "PlanApprovalsSchema",
      "PlanAuditReportSchema",
      "PlanAuditRequestSchema",
      "PlanDocumentPreSchemaSchema",
      "PlanDocumentSchema",
      "PlanDocumentV0_17_0Schema",
      "PlanDocumentV0_20_0Schema",
      "PlanDocumentV0_25_0Schema",
      "PlanDocumentV0_26_0Schema",
      "PlanDocumentV0_28_0Schema",
      "PlanDocumentV0_32_0Schema",
      "PlanDocumentV0_33_0Schema",
      "PlanDocumentV0_38_0Schema",
      "PlanHandDecisionAnswerSchema",
      "PlanLintSchema",
      "PlanLintV0_34_0Schema",
      "PlanLintV0_43_0Schema",
      "PlanOverviewSchema",
      "PlanOverviewV0_34_0Schema",
      "PublicationPreSchemaSchema",
      "PublicationSchema",
      "RecordManifestSchema",
      "RegistryPreSchemaSchema",
      "RegistrySchema",
      "RegistryV0_17_0Schema",
      "ReviewRecordManifestSchema",
      "ReviewRecordManifestV0_29_0Schema",
      "ReviewRecordManifestV0_45_0Schema",
      "ReviewStopSchema",
      "ReviewStopV0_26_0Schema",
      "RevisionRecordManifestSchema",
      "RevisionRecordManifestV0_38_0Schema",
      "RevisionRecordManifestV0_45_0Schema",
      "RunListSchema",
      "RunListV0_26_0Schema",
      "RunListV0_30_0Schema",
      "RunStatusPreSchemaSchema",
      "RunStatusSchema",
      "RunStatusV0_17_0Schema",
      "RunStatusV0_26_0Schema",
      "RunStatusV0_33_0Schema",
      "RunStatusV0_47_0Schema",
      "SecurityPosturePreSchemaSchema",
      "SecurityPostureSchema",
      "SpecApprovalRecordSchema",
      "SpecApprovalRecordV0_19_0Schema",
      "SpecApprovalsPreSchemaSchema",
      "SpecApprovalsSchema",
      "SpecDocumentPreSchemaSchema",
      "SpecDocumentSchema",
      "SpecDocumentV0_17_0Schema",
      "SpecDocumentV0_25_0Schema",
      "SpecDocumentV0_27_0Schema",
      "SpecHandDecisionAnswerSchema",
      "UNKNOWN",
      "isUnknown",
      "parseAcceptanceRequest",
      "parseAdjustPlanSession",
      "parseAgentBinding",
      "parseArchitectureReport",
      "parseArchitectureRequest",
      "parseArtifactStatus",
      "parseAuthoringRecordManifest",
      "parseBriefRecord",
      "parseBriefReport",
      "parseBriefRequest",
      "parseCodeReview",
      "parseCodeReviewAnswer",
      "parseCodeReviewSession",
      "parseComplianceReview",
      "parseComplianceReviewAnswer",
      "parseConfigSnapshot",
      "parseCostLedger",
      "parseDecideVerdicts",
      "parseDecisionRecordManifest",
      "parseDoRequest",
      "parseDoTask",
      "parseDocument",
      "parseFindingFateRecordManifest",
      "parseFindingList",
      "parseFirstReading",
      "parseGateAttribution",
      "parseGateReport",
      "parseGateRequest",
      "parseGlobalFileReconciliation",
      "parseHandDecisionAnswer",
      "parseHandoffFindings",
      "parseInteractiveHandoff",
      "parseInteractiveSession",
      "parseMessageLine",
      "parseModelResolution",
      "parsePhaseFileReconciliation",
      "parsePhaseHandoff",
      "parsePhaseRecordManifest",
      "parsePhaseStatus",
      "parsePhaxConfig",
      "parsePhaxPlan",
      "parsePhaxPlanExtraction",
      "parsePhaxUserOverlay",
      "parsePlanApprovalRecord",
      "parsePlanApprovals",
      "parsePlanAuditReport",
      "parsePlanAuditRequest",
      "parsePlanDocument",
      "parsePlanHandDecisionAnswer",
      "parsePlanLint",
      "parsePlanOverview",
      "parsePublication",
      "parseRecordManifest",
      "parseRegistry",
      "parseReviewRecordManifest",
      "parseReviewStop",
      "parseRevisionRecordManifest",
      "parseRunList",
      "parseRunStatus",
      "parseSecurityPosture",
      "parseSpecApprovalRecord",
      "parseSpecApprovals",
      "parseSpecDocument",
      "parseSpecHandDecisionAnswer",
      "toLatestAcceptanceRequest",
      "toLatestAdjustPlanSession",
      "toLatestAgentBinding",
      "toLatestArchitectureReport",
      "toLatestArchitectureRequest",
      "toLatestArtifactStatus",
      "toLatestAuthoringRecordManifest",
      "toLatestBriefRecord",
      "toLatestBriefReport",
      "toLatestBriefRequest",
      "toLatestCodeReview",
      "toLatestCodeReviewAnswer",
      "toLatestCodeReviewSession",
      "toLatestComplianceReview",
      "toLatestComplianceReviewAnswer",
      "toLatestConfigSnapshot",
      "toLatestCostLedger",
      "toLatestDecideVerdicts",
      "toLatestDecisionRecordManifest",
      "toLatestDoRequest",
      "toLatestDoTask",
      "toLatestFindingFateRecordManifest",
      "toLatestFindingList",
      "toLatestFirstReading",
      "toLatestGateAttribution",
      "toLatestGateReport",
      "toLatestGateRequest",
      "toLatestGlobalFileReconciliation",
      "toLatestHandDecisionAnswer",
      "toLatestHandoffFindings",
      "toLatestInteractiveHandoff",
      "toLatestInteractiveSession",
      "toLatestMessageLine",
      "toLatestModelResolution",
      "toLatestPhaseFileReconciliation",
      "toLatestPhaseHandoff",
      "toLatestPhaseRecordManifest",
      "toLatestPhaseStatus",
      "toLatestPhaxConfig",
      "toLatestPhaxPlan",
      "toLatestPhaxPlanExtraction",
      "toLatestPhaxUserOverlay",
      "toLatestPlanApprovalRecord",
      "toLatestPlanApprovals",
      "toLatestPlanAuditReport",
      "toLatestPlanAuditRequest",
      "toLatestPlanDocument",
      "toLatestPlanHandDecisionAnswer",
      "toLatestPlanLint",
      "toLatestPlanOverview",
      "toLatestPublication",
      "toLatestRegistry",
      "toLatestReviewRecordManifest",
      "toLatestReviewStop",
      "toLatestRevisionRecordManifest",
      "toLatestRunList",
      "toLatestRunStatus",
      "toLatestSecurityPosture",
      "toLatestSpecApprovalRecord",
      "toLatestSpecApprovals",
      "toLatestSpecDocument",
      "toLatestSpecHandDecisionAnswer",
    ]);
  });

  it("exports a schema, a parse function and an upgrade for every format id, a pre-schema schema for every format with a pre-schema shape, a schema for every released shape that is no longer current, plus the union, parseDocument and the unknown marker", () => {
    expect(Object.keys(entry).toSorted()).toEqual(
      [
        // oracle-request has no schema, parse or upgrade of its own since 0.33.0:
        // `parseAcceptanceRequest` and `toLatestAcceptanceRequest` read and lift it,
        // and its frozen 0.26.0 module is exported with the released shapes below.
        ...FORMAT_IDS.filter((id) => id !== "oracle-request")
          .map(pascal)
          .flatMap((name) => [`${name}Schema`, `parse${name}`, `toLatest${name}`]),
        ...PRE_SCHEMA_FORMAT_IDS.map((id) => `${pascal(id)}PreSchemaSchema`),
        ...FORMAT_IDS.flatMap((id) =>
          FORMAT_DEFINITIONS[id].releases.map(
            ([release]) => `${pascal(id)}V${release.replaceAll(".", "_")}Schema`,
          ),
        ),
        // The fate entry, the item of finding-list's history, beside its record's schema.
        "FindingFateEntrySchema",
        "RecordManifestSchema",
        "parseRecordManifest",
        "parseDocument",
        "UNKNOWN",
        "isUnknown",
      ].toSorted(),
    );
  });

  it("re-exports phax's own schemas, never a copy", async () => {
    const { ComplianceReviewFileSchema } = await import("../../../src/schemas/complianceReview.js");
    const { CodeReviewFileSchema } = await import("../../../src/schemas/codeReview.js");
    const { CostLedgerFileSchema } = await import("../../../src/schemas/costLedger.js");
    const { PhaxPlanFileSchema } = await import("../../../src/schemas/phaxPlan.js");
    const { RegistryFileSchema } = await import("../../../src/schemas/registry.js");
    const { PhaseStatusFileSchema, RunStatusFileSchema } =
      await import("../../../src/schemas/status.js");
    expect(entry.ComplianceReviewSchema).toBe(ComplianceReviewFileSchema);
    expect(entry.CodeReviewSchema).toBe(CodeReviewFileSchema);
    expect(entry.CostLedgerSchema).toBe(CostLedgerFileSchema);
    expect(entry.PhaxPlanSchema).toBe(PhaxPlanFileSchema);
    expect(entry.RegistrySchema).toBe(RegistryFileSchema);
    expect(entry.PhaseStatusSchema).toBe(PhaseStatusFileSchema);
    expect(entry.RunStatusSchema).toBe(RunStatusFileSchema);
  });

  it("re-exports phax's repository schemas under the spec's names, never a copy", async () => {
    const { ApprovalRecordFileSchema, PlanRecordFileSchema } =
      await import("../../../src/schemas/approvalRecord.js");
    const { SpecApprovalRecordFileSchema, SpecRecordFileSchema } =
      await import("../../../src/schemas/specApprovalRecord.js");
    const { SpecDocumentFileSchema } = await import("../../../src/schemas/specDocument.js");
    const { PlanDocumentFileSchema } = await import("../../../src/schemas/planDocument.js");
    expect(entry.PlanApprovalRecordSchema).toBe(PlanRecordFileSchema);
    expect(entry.SpecApprovalRecordSchema).toBe(SpecRecordFileSchema);
    expect(entry.PlanApprovalsSchema).toBe(ApprovalRecordFileSchema);
    expect(entry.SpecApprovalsSchema).toBe(SpecApprovalRecordFileSchema);
    expect(entry.SpecDocumentSchema).toBe(SpecDocumentFileSchema);
    expect(entry.PlanDocumentSchema).toBe(PlanDocumentFileSchema);
  });

  it("re-exports phax's record manifest file schemas under the spec's names, never a copy", async () => {
    const { AuthoringRecordManifestFileSchema, RecordManifestFileSchema } =
      await import("../../../src/schemas/authoringRecord.js");
    const { RunRecordManifestFileSchema } = await import("../../../src/schemas/runRecord.js");
    const { DecisionRecordManifestFileSchema } =
      await import("../../../src/schemas/decisionRecord.js");
    const { ReviewRecordManifestFileSchema } = await import("../../../src/schemas/reviewRecord.js");
    expect(entry.AuthoringRecordManifestSchema).toBe(AuthoringRecordManifestFileSchema);
    expect(entry.DecisionRecordManifestSchema).toBe(DecisionRecordManifestFileSchema);
    expect(entry.ReviewRecordManifestSchema).toBe(ReviewRecordManifestFileSchema);
    const { RevisionRecordManifestFileSchema } =
      await import("../../../src/schemas/revisionRecord.js");
    expect(entry.RevisionRecordManifestSchema).toBe(RevisionRecordManifestFileSchema);
    expect(entry.RecordManifestSchema).toBe(RecordManifestFileSchema);
    expect(entry.PhaseRecordManifestSchema).toBe(RunRecordManifestFileSchema);
  });

  it("re-exports phax's timeline file schemas under the spec's names, never a copy", async () => {
    const { GateAttributionFileSchema } = await import("../../../src/schemas/gateAttribution.js");
    const { PhaseFileReconciliationFileSchema } =
      await import("../../../src/schemas/reconciliation.js");
    const { GateRequestFileSchema } = await import("../../../src/schemas/gateRequest.js");
    expect(entry.GateAttributionSchema).toBe(GateAttributionFileSchema);
    expect(entry.PhaseFileReconciliationSchema).toBe(PhaseFileReconciliationFileSchema);
    expect(entry.GateRequestSchema).toBe(GateRequestFileSchema);
  });

  it("re-exports phax's brief file schemas under the spec's names, never a copy", async () => {
    const { BriefRecordFileSchema, BriefRequestFileSchema } =
      await import("../../../src/schemas/brief.js");
    expect(entry.BriefRequestSchema).toBe(BriefRequestFileSchema);
    expect(entry.BriefRecordSchema).toBe(BriefRecordFileSchema);
  });

  it("re-exports phax's report file schemas under the spec's names, never a copy", async () => {
    const { GateReportFileSchema } = await import("../../../src/schemas/gateReport.js");
    const { BriefReportFileSchema } = await import("../../../src/schemas/briefReport.js");
    expect(entry.GateReportSchema).toBe(GateReportFileSchema);
    expect(entry.BriefReportSchema).toBe(BriefReportFileSchema);
  });

  it("re-exports phax's hand decision answer file schemas under the spec's names, never a copy", async () => {
    const { PlanHandDecisionAnswerFileSchema, SpecHandDecisionAnswerFileSchema } =
      await import("../../../src/schemas/handDecisionAnswer.js");
    const { HandDecisionAnswerV0_25_0Schema } =
      await import("../../../src/schemas/history/hand-decision-answer/0.25.0.js");
    expect(entry.SpecHandDecisionAnswerSchema).toBe(SpecHandDecisionAnswerFileSchema);
    expect(entry.PlanHandDecisionAnswerSchema).toBe(PlanHandDecisionAnswerFileSchema);
    // The retired format's current shape is its frozen 0.25.0 module.
    expect(entry.HandDecisionAnswerSchema).toBe(HandDecisionAnswerV0_25_0Schema);
  });

  it.each(PRE_SCHEMA_FORMAT_IDS)(
    "re-exports the %s frozen module's schema, never a copy, and never its decoder",
    (id) => {
      const frozen = FROZEN_MODULES[id] as Readonly<Record<string, unknown>>;
      const name = `${pascal(id)}PreSchemaSchema`;
      expect(frozen[name]).toBeDefined();
      expect((entry as Readonly<Record<string, unknown>>)[name]).toBe(frozen[name]);
      expect(frozen[`decode${pascal(id)}PreSchema`]).toBeDefined();
      expect(Object.keys(entry)).not.toContain(`decode${pascal(id)}PreSchema`);
    },
  );

  it("re-exports the plan-document 0.17.0 frozen module's schema, never a copy, and never its decoder", () => {
    expect(entry.PlanDocumentV0_17_0Schema).toBe(planDocumentV0_17_0.PlanDocumentV0_17_0Schema);
    expect(planDocumentV0_17_0.decodePlanDocumentV0_17_0).toBeDefined();
    expect(Object.keys(entry)).not.toContain("decodePlanDocumentV0_17_0");
  });

  it("re-exports the phase-status 0.17.0 frozen module's schema, never a copy, and never its decoder", () => {
    expect(entry.PhaseStatusV0_17_0Schema).toBe(phaseStatusV0_17_0.PhaseStatusV0_17_0Schema);
    expect(phaseStatusV0_17_0.decodePhaseStatusV0_17_0).toBeDefined();
    expect(Object.keys(entry)).not.toContain("decodePhaseStatusV0_17_0");
  });

  it("re-exports the phax-plan 0.17.0 frozen module's schema, never a copy, and never its decoder", () => {
    expect(entry.PhaxPlanV0_17_0Schema).toBe(phaxPlanV0_17_0.PhaxPlanV0_17_0Schema);
    expect(phaxPlanV0_17_0.decodePhaxPlanV0_17_0).toBeDefined();
    expect(Object.keys(entry)).not.toContain("decodePhaxPlanV0_17_0");
  });

  it("re-exports the phax-plan 0.26.0 frozen module's schema, never a copy, and never its decoder", () => {
    expect(entry.PhaxPlanV0_26_0Schema).toBe(phaxPlanV0_26_0.PhaxPlanV0_26_0Schema);
    expect(phaxPlanV0_26_0.decodePhaxPlanV0_26_0).toBeDefined();
    expect(Object.keys(entry)).not.toContain("decodePhaxPlanV0_26_0");
  });

  it("re-exports the cost-ledger 0.26.0 frozen module's schema, never a copy, and never its decoder", () => {
    expect(entry.CostLedgerV0_26_0Schema).toBe(costLedgerV0_26_0.CostLedgerV0_26_0Schema);
    expect(costLedgerV0_26_0.decodeCostLedgerV0_26_0).toBeDefined();
    expect(Object.keys(entry)).not.toContain("decodeCostLedgerV0_26_0");
  });

  it("re-exports the run-list 0.30.0 frozen module's schema, never a copy, and never its decoder", () => {
    expect(entry.RunListV0_30_0Schema).toBe(runListV0_30_0.RunListV0_30_0Schema);
    expect(runListV0_30_0.decodeRunListV0_30_0).toBeDefined();
    expect(Object.keys(entry)).not.toContain("decodeRunListV0_30_0");
  });

  it("re-exports the review-stop and run-list 0.26.0 frozen modules' schemas, never a copy, and never their decoders", () => {
    expect(entry.ReviewStopV0_26_0Schema).toBe(reviewStopV0_26_0.ReviewStopV0_26_0Schema);
    expect(reviewStopV0_26_0.decodeReviewStopV0_26_0).toBeDefined();
    expect(Object.keys(entry)).not.toContain("decodeReviewStopV0_26_0");
    expect(entry.RunListV0_26_0Schema).toBe(runListV0_26_0.RunListV0_26_0Schema);
    expect(runListV0_26_0.decodeRunListV0_26_0).toBeDefined();
    expect(Object.keys(entry)).not.toContain("decodeRunListV0_26_0");
  });

  it("re-exports the record manifests' unrouted frozen modules' schemas, never a copy, and never their decoders", () => {
    expect(entry.AuthoringRecordManifestV0_30_0Schema).toBe(
      authoringRecordManifestV0_30_0.AuthoringRecordManifestV0_30_0Schema,
    );
    expect(entry.ReviewRecordManifestV0_29_0Schema).toBe(
      reviewRecordManifestV0_29_0.ReviewRecordManifestV0_29_0Schema,
    );
    expect(entry.RevisionRecordManifestV0_38_0Schema).toBe(
      revisionRecordManifestV0_38_0.RevisionRecordManifestV0_38_0Schema,
    );
    expect(entry.AuthoringRecordManifestV0_45_0Schema).toBe(
      authoringRecordManifestV0_45_0.AuthoringRecordManifestV0_45_0Schema,
    );
    expect(entry.RevisionRecordManifestV0_45_0Schema).toBe(
      revisionRecordManifestV0_45_0.RevisionRecordManifestV0_45_0Schema,
    );
    expect(Object.keys(entry)).not.toContain("decodeAuthoringRecordManifestV0_30_0");
    expect(Object.keys(entry)).not.toContain("decodeAuthoringRecordManifestV0_45_0");
    expect(Object.keys(entry)).not.toContain("decodeRevisionRecordManifestV0_45_0");
    expect(Object.keys(entry)).not.toContain("decodeReviewRecordManifestV0_29_0");
    expect(Object.keys(entry)).not.toContain("decodeRevisionRecordManifestV0_38_0");
  });

  it("re-exports the brief-record 0.20.0 frozen module's schema, never a copy, and never its decoder", () => {
    expect(entry.BriefRecordV0_20_0Schema).toBe(briefRecordV0_20_0.BriefRecordV0_20_0Schema);
    expect(briefRecordV0_20_0.decodeBriefRecordV0_20_0).toBeDefined();
    expect(Object.keys(entry)).not.toContain("decodeBriefRecordV0_20_0");
  });

  it("re-exports the authoring-record-manifest 0.17.0 frozen module's schema, never a copy, and never its decoder", () => {
    expect(entry.AuthoringRecordManifestV0_17_0Schema).toBe(
      authoringRecordManifestV0_17_0.AuthoringRecordManifestV0_17_0Schema,
    );
    expect(authoringRecordManifestV0_17_0.decodeAuthoringRecordManifestV0_17_0).toBeDefined();
    expect(Object.keys(entry)).not.toContain("decodeAuthoringRecordManifestV0_17_0");
  });

  it("re-exports the approval record 0.19.0 frozen modules' schemas, never a copy, and never their decoders", () => {
    expect(entry.PlanApprovalRecordV0_19_0Schema).toBe(
      planApprovalRecordV0_19_0.PlanApprovalRecordV0_19_0Schema,
    );
    expect(entry.SpecApprovalRecordV0_19_0Schema).toBe(
      specApprovalRecordV0_19_0.SpecApprovalRecordV0_19_0Schema,
    );
    expect(planApprovalRecordV0_19_0.decodePlanApprovalRecordV0_19_0).toBeDefined();
    expect(specApprovalRecordV0_19_0.decodeSpecApprovalRecordV0_19_0).toBeDefined();
    expect(Object.keys(entry)).not.toContain("decodePlanApprovalRecordV0_19_0");
    expect(Object.keys(entry)).not.toContain("decodeSpecApprovalRecordV0_19_0");
  });

  it("re-exports the spec-document 0.17.0 and plan-document 0.20.0, 0.25.0 and 0.26.0 frozen modules' schemas, never a copy, and never their decoders", () => {
    expect(entry.PlanDocumentV0_26_0Schema).toBe(planDocumentV0_26_0.PlanDocumentV0_26_0Schema);
    expect(planDocumentV0_26_0.decodePlanDocumentV0_26_0).toBeDefined();
    expect(Object.keys(entry)).not.toContain("decodePlanDocumentV0_26_0");
    expect(entry.SpecDocumentV0_17_0Schema).toBe(specDocumentV0_17_0.SpecDocumentV0_17_0Schema);
    expect(entry.PlanDocumentV0_20_0Schema).toBe(planDocumentV0_20_0.PlanDocumentV0_20_0Schema);
    expect(specDocumentV0_17_0.decodeSpecDocumentV0_17_0).toBeDefined();
    expect(entry.SpecDocumentV0_25_0Schema).toBe(specDocumentV0_25_0.SpecDocumentV0_25_0Schema);
    expect(specDocumentV0_25_0.decodeSpecDocumentV0_25_0).toBeDefined();
    expect(Object.keys(entry)).not.toContain("decodeSpecDocumentV0_25_0");
    expect(entry.PlanDocumentV0_25_0Schema).toBe(planDocumentV0_25_0.PlanDocumentV0_25_0Schema);
    expect(planDocumentV0_20_0.decodePlanDocumentV0_20_0).toBeDefined();
    expect(planDocumentV0_25_0.decodePlanDocumentV0_25_0).toBeDefined();
    expect(Object.keys(entry)).not.toContain("decodeSpecDocumentV0_17_0");
    expect(Object.keys(entry)).not.toContain("decodePlanDocumentV0_20_0");
    expect(Object.keys(entry)).not.toContain("decodePlanDocumentV0_25_0");
  });

  it("is the only code subpath in the package manifest's exports; ./json/* holds data", () => {
    const manifest = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")) as {
      exports: Record<string, unknown>;
    };
    expect(Object.keys(manifest.exports)).toEqual([".", "./json/*"]);
  });
});
