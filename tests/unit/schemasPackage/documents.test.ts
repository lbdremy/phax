import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Result, type Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  decodeApprovalRecordFile,
  decodePlanRecordFile,
} from "../../../src/schemas/approvalRecord.js";
import {
  decodeArchitectureReportFile,
  decodeArchitectureRequestFile,
} from "../../../src/schemas/architecture.js";
import { decodeFirstReadingFile } from "../../../src/schemas/firstReading.js";
import { decodeInteractiveHandoffFile } from "../../../src/schemas/interactiveHandoff.js";
import { decodeInteractiveSessionFile } from "../../../src/schemas/interactiveSession.js";
import { decodeAcceptanceRequestFile } from "../../../src/schemas/acceptanceRequest.js";
import { decodeOracleRequestV0_26_0 } from "../../../src/schemas/history/oracle-request/0.26.0.js";
import { decodePlanExtractionAnswer } from "../../../src/schemas/planExtraction.js";
import { decodeReviewStopFile } from "../../../src/schemas/reviewStop.js";
import { decodeRunListFile } from "../../../src/schemas/runList.js";
import { decodeArtifactStatusFile } from "../../../src/schemas/artifactStatusDocument.js";
import { decodeFindingFateRecordManifestFile } from "../../../src/schemas/findingFateRecord.js";
import { decodeHandoffFindingsFile } from "../../../src/schemas/handoffFindings.js";
import { decodeDoTaskFile } from "../../../src/schemas/doTask.js";
import { decodeDoRequestFile } from "../../../src/schemas/doRequest.js";
import {
  decodePlanAuditReportFile,
  decodePlanAuditRequestFile,
} from "../../../src/schemas/planAudit.js";
import { decodeMessageLineFile } from "../../../src/schemas/messageLine.js";
import { decodeCodeReviewSessionFile } from "../../../src/schemas/codeReviewSession.js";
import { decodeCodeReviewSessionPreSchema } from "../../../src/schemas/history/code-review-session/pre-schema.js";
import { decodePublicationFile } from "../../../src/schemas/publication.js";
import { decodePublicationPreSchema } from "../../../src/schemas/history/publication/pre-schema.js";
import { decodeAgentBindingFile } from "../../../src/schemas/phaseAgentBinding.js";
import { decodeAgentBindingPreSchema } from "../../../src/schemas/history/agent-binding/pre-schema.js";
import { decodeModelResolutionFile } from "../../../src/schemas/modelResolution.js";
import { decodeModelResolutionPreSchema } from "../../../src/schemas/history/model-resolution/pre-schema.js";
import { decodeGlobalFileReconciliationFile } from "../../../src/schemas/globalReconciliation.js";
import { decodeGlobalFileReconciliationPreSchema } from "../../../src/schemas/history/global-file-reconciliation/pre-schema.js";
import { decodeConfigSnapshotFile } from "../../../src/schemas/configSnapshot.js";
import { decodeConfigSnapshotPreSchema } from "../../../src/schemas/history/config-snapshot/pre-schema.js";
import { decodeSecurityPostureFile } from "../../../src/schemas/securityPosture.js";
import { decodeSecurityPosturePreSchema } from "../../../src/schemas/history/security-posture/pre-schema.js";
import { decodeAdjustPlanSessionFile } from "../../../src/schemas/adjustPlanSession.js";
import { decodeAdjustPlanSessionPreSchema } from "../../../src/schemas/history/adjust-plan-session/pre-schema.js";
import { decodePhaxConfigPreSchema } from "../../../src/schemas/history/phax-config/pre-schema.js";
import { decodePhaxUserOverlayPreSchema } from "../../../src/schemas/history/phax-user-overlay/pre-schema.js";
import {
  decodePhaxConfigFile,
  decodePhaxUserOverlayFile,
} from "../../../src/schemas/phaxConfigFormat.js";
import { decodePhaseHandoffFile } from "../../../src/schemas/phaseHandoff.js";
import { decodeFindingListFile } from "../../../src/schemas/findingList.js";
import { decodePlanLintFile } from "../../../src/schemas/planLint.js";
import { decodePlanOverviewFile } from "../../../src/schemas/planOverview.js";
import { decodeAuthoringRecordManifestFile } from "../../../src/schemas/authoringRecord.js";
import { decodeBriefRecordFile, decodeBriefRequestFile } from "../../../src/schemas/brief.js";
import { decodeBriefReportFile } from "../../../src/schemas/briefReport.js";
import {
  decodeComplianceReviewAnswer,
  decodeComplianceReviewFile,
} from "../../../src/schemas/complianceReview.js";
import { decodeCodeReviewAnswer, decodeCodeReviewFile } from "../../../src/schemas/codeReview.js";
import { decodeCostLedgerFile } from "../../../src/schemas/costLedger.js";
import { decodeGateAttributionFile } from "../../../src/schemas/gateAttribution.js";
import { decodeGateReportFile } from "../../../src/schemas/gateReport.js";
import { decodeDecideVerdictsFile } from "../../../src/schemas/decideVerdicts.js";
import { decodeDecisionRecordManifestFile } from "../../../src/schemas/decisionRecord.js";
import { decodeReviewRecordManifestFile } from "../../../src/schemas/reviewRecord.js";
import { decodeRevisionRecordManifestFile } from "../../../src/schemas/revisionRecord.js";
import {
  decodePlanHandDecisionAnswerFile,
  decodeSpecHandDecisionAnswerFile,
} from "../../../src/schemas/handDecisionAnswer.js";
import { decodeHandDecisionAnswerV0_25_0 } from "../../../src/schemas/history/hand-decision-answer/0.25.0.js";
import { decodeGateRequestFile } from "../../../src/schemas/gateRequest.js";
import { decodeAuthoringRecordManifestPreSchema } from "../../../src/schemas/history/authoring-record-manifest/pre-schema.js";
import { decodeComplianceReviewPreSchema } from "../../../src/schemas/history/compliance-review/pre-schema.js";
import { decodeGateAttributionPreSchema } from "../../../src/schemas/history/gate-attribution/pre-schema.js";
import { decodePhaseFileReconciliationPreSchema } from "../../../src/schemas/history/phase-file-reconciliation/pre-schema.js";
import { decodePhaseRecordManifestPreSchema } from "../../../src/schemas/history/phase-record-manifest/pre-schema.js";
import { decodePhaseStatusPreSchema } from "../../../src/schemas/history/phase-status/pre-schema.js";
import { decodeCostLedgerV0_26_0 } from "../../../src/schemas/history/cost-ledger/0.26.0.js";
import { decodePhaxPlanPreSchema } from "../../../src/schemas/history/phax-plan/pre-schema.js";
import { decodePlanApprovalsPreSchema } from "../../../src/schemas/history/plan-approvals/pre-schema.js";
import { decodePlanDocumentPreSchema } from "../../../src/schemas/history/plan-document/pre-schema.js";
import { decodeRegistryPreSchema } from "../../../src/schemas/history/registry/pre-schema.js";
import { decodeRunStatusPreSchema } from "../../../src/schemas/history/run-status/pre-schema.js";
import { decodeSpecApprovalsPreSchema } from "../../../src/schemas/history/spec-approvals/pre-schema.js";
import { decodeSpecDocumentPreSchema } from "../../../src/schemas/history/spec-document/pre-schema.js";
import { decodePhaxPlanFile } from "../../../src/schemas/phaxPlan.js";
import { decodePlanDocumentFile } from "../../../src/schemas/planDocument.js";
import { decodePhaseFileReconciliationFile } from "../../../src/schemas/reconciliation.js";
import { decodeRegistryFile } from "../../../src/schemas/registry.js";
import { decodeRunRecordManifestFile } from "../../../src/schemas/runRecord.js";
import { CURRENT_STAMPS } from "../../../src/schemas/release.js";
import {
  FORMAT_IDS,
  PRE_SCHEMA_FORMAT_IDS,
  schemaUrl,
  type FormatId,
  type PreSchemaFormatId,
} from "../../../src/schemas/schemaUrl.js";
import {
  decodeSpecApprovalRecordFile,
  decodeSpecRecordFile,
} from "../../../src/schemas/specApprovalRecord.js";
import { decodeSpecDocumentFile } from "../../../src/schemas/specDocument.js";
import { decodePhaseStatusFile, decodeRunStatusFile } from "../../../src/schemas/status.js";
import {
  costLedgerV0_26_0Document,
  homePaths,
  preSchemaDocuments,
  strings,
  validDocuments,
  versionOnePhaseRecordManifest,
  withKey,
  withoutKey,
} from "./documents.js";

type Decode = (input: unknown) => Result.Result<unknown, Schema.SchemaError>;

/** phax's own decoder for each format. */
const PHAX_DECODERS: { readonly [F in FormatId]: Decode } = {
  registry: decodeRegistryFile,
  "run-status": decodeRunStatusFile,
  "phase-status": decodePhaseStatusFile,
  "phax-plan": decodePhaxPlanFile,
  "compliance-review": decodeComplianceReviewFile,
  "plan-approvals": decodeApprovalRecordFile,
  "spec-approvals": decodeSpecApprovalRecordFile,
  "phase-record-manifest": decodeRunRecordManifestFile,
  "authoring-record-manifest": decodeAuthoringRecordManifestFile,
  "gate-attribution": decodeGateAttributionFile,
  "phase-file-reconciliation": decodePhaseFileReconciliationFile,
  "spec-document": decodeSpecDocumentFile,
  "plan-document": decodePlanDocumentFile,
  "plan-approval-record": decodePlanRecordFile,
  "spec-approval-record": decodeSpecRecordFile,
  "gate-request": decodeGateRequestFile,
  "brief-request": decodeBriefRequestFile,
  "brief-record": decodeBriefRecordFile,
  "gate-report": decodeGateReportFile,
  "brief-report": decodeBriefReportFile,
  "hand-decision-answer": decodeHandDecisionAnswerV0_25_0,
  "spec-hand-decision-answer": decodeSpecHandDecisionAnswerFile,
  "plan-hand-decision-answer": decodePlanHandDecisionAnswerFile,
  "decision-record-manifest": decodeDecisionRecordManifestFile,
  "review-record-manifest": decodeReviewRecordManifestFile,
  "revision-record-manifest": decodeRevisionRecordManifestFile,
  "cost-ledger": decodeCostLedgerFile,
  "code-review": decodeCodeReviewFile,
  "code-review-answer": decodeCodeReviewAnswer,
  "compliance-review-answer": decodeComplianceReviewAnswer,
  "architecture-request": decodeArchitectureRequestFile,
  "architecture-report": decodeArchitectureReportFile,
  "oracle-request": decodeOracleRequestV0_26_0,
  "acceptance-request": decodeAcceptanceRequestFile,
  "artifact-status": decodeArtifactStatusFile,
  "plan-overview": decodePlanOverviewFile,
  "plan-lint": decodePlanLintFile,
  "finding-list": decodeFindingListFile,
  "finding-fate-record-manifest": decodeFindingFateRecordManifestFile,
  "phase-handoff": decodePhaseHandoffFile,
  "handoff-findings": decodeHandoffFindingsFile,
  "code-review-session": decodeCodeReviewSessionFile,
  publication: decodePublicationFile,
  "agent-binding": decodeAgentBindingFile,
  "model-resolution": decodeModelResolutionFile,
  "global-file-reconciliation": decodeGlobalFileReconciliationFile,
  "config-snapshot": decodeConfigSnapshotFile,
  "security-posture": decodeSecurityPostureFile,
  "adjust-plan-session": decodeAdjustPlanSessionFile,
  "phax-config": decodePhaxConfigFile,
  "phax-user-overlay": decodePhaxUserOverlayFile,
  "do-task": decodeDoTaskFile,
  "do-request": decodeDoRequestFile,
  "plan-audit-request": decodePlanAuditRequestFile,
  "plan-audit-report": decodePlanAuditReportFile,
  "message-line": decodeMessageLineFile,
  "first-reading": decodeFirstReadingFile,
  "interactive-handoff": decodeInteractiveHandoffFile,
  "interactive-session": decodeInteractiveSessionFile,
  "review-stop": decodeReviewStopFile,
  "run-list": decodeRunListFile,
  "decide-verdicts": decodeDecideVerdictsFile,
  "phax-plan-extraction": decodePlanExtractionAnswer,
};

/** The frozen pre-schema decoder of each format with a pre-schema shape. */
const FROZEN_DECODERS: { readonly [F in PreSchemaFormatId]: Decode } = {
  registry: decodeRegistryPreSchema,
  "run-status": decodeRunStatusPreSchema,
  "phase-status": decodePhaseStatusPreSchema,
  "phax-plan": decodePhaxPlanPreSchema,
  "compliance-review": decodeComplianceReviewPreSchema,
  "plan-approvals": decodePlanApprovalsPreSchema,
  "spec-approvals": decodeSpecApprovalsPreSchema,
  "phase-record-manifest": decodePhaseRecordManifestPreSchema,
  "authoring-record-manifest": decodeAuthoringRecordManifestPreSchema,
  "gate-attribution": decodeGateAttributionPreSchema,
  "phase-file-reconciliation": decodePhaseFileReconciliationPreSchema,
  "spec-document": decodeSpecDocumentPreSchema,
  "plan-document": decodePlanDocumentPreSchema,
  "code-review-session": decodeCodeReviewSessionPreSchema,
  publication: decodePublicationPreSchema,
  "agent-binding": decodeAgentBindingPreSchema,
  "model-resolution": decodeModelResolutionPreSchema,
  "global-file-reconciliation": decodeGlobalFileReconciliationPreSchema,
  "config-snapshot": decodeConfigSnapshotPreSchema,
  "security-posture": decodeSecurityPosturePreSchema,
  "adjust-plan-session": decodeAdjustPlanSessionPreSchema,
  "phax-config": decodePhaxConfigPreSchema,
  "phax-user-overlay": decodePhaxUserOverlayPreSchema,
};

const here = dirname(fileURLToPath(import.meta.url));

function walk(dir: string): Array<{ readonly path: string; readonly directory: boolean }> {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory()
      ? [{ path, directory: true }, ...walk(path)]
      : [{ path, directory: false }];
  });
}

describe("the test documents", () => {
  it("have one document per format id, and a pre-schema one per format with a pre-schema shape", () => {
    expect(Object.keys(validDocuments).toSorted()).toEqual([...FORMAT_IDS].toSorted());
    expect(Object.keys(preSchemaDocuments).toSorted()).toEqual(
      [...PRE_SCHEMA_FORMAT_IDS].toSorted(),
    );
  });

  it.each(FORMAT_IDS)("%s: is accepted by phax's own decoder", (id) => {
    const decoded = PHAX_DECODERS[id](validDocuments[id]);
    expect(
      Result.isSuccess(decoded),
      JSON.stringify(Result.isFailure(decoded) && decoded.failure),
    ).toBe(true);
  });

  it.each(PRE_SCHEMA_FORMAT_IDS)(
    "%s: the pre-schema document is accepted by its frozen decoder",
    (id) => {
      const decoded = FROZEN_DECODERS[id](preSchemaDocuments[id]);
      expect(
        Result.isSuccess(decoded),
        JSON.stringify(Result.isFailure(decoded) && decoded.failure),
      ).toBe(true);
    },
  );

  it("pre-schema documents carry no $schema", () => {
    for (const document of Object.values(preSchemaDocuments)) {
      expect(Object.hasOwn(document, "$schema")).toBe(false);
    }
  });

  it.each(FORMAT_IDS)(
    "%s: the valid document carries $schema first, at its format's current stamp, and no version",
    (id) => {
      const document = validDocuments[id];
      expect(Object.keys(document)[0]).toBe("$schema");
      expect(document["$schema"]).toBe(schemaUrl(id, CURRENT_STAMPS[id]));
      expect(Object.hasOwn(document, "version")).toBe(false);
    },
  );

  it("include a version-1 phase record manifest that phax's decoder rejects", () => {
    expect(versionOnePhaseRecordManifest["version"]).toBe(1);
    expect(Object.hasOwn(versionOnePhaseRecordManifest, "verifiedSurfaces")).toBe(false);
    expect(Result.isFailure(decodeRunRecordManifestFile(versionOnePhaseRecordManifest))).toBe(true);
  });

  it("include a cost ledger stamped 0.26.0 that the frozen decoder accepts", () => {
    const older = costLedgerV0_26_0Document();
    expect(Result.isSuccess(decodeCostLedgerV0_26_0(older))).toBe(true);
    expect(older["$schema"]).toBe(schemaUrl("cost-ledger", "0.26.0"));
    const entries = older["entries"] as Array<{ role: string }>;
    expect(entries.map((entry) => entry.role)).toEqual([
      "first-turn",
      "closing-turn",
      "compliance",
    ]);
  });

  it("are edited by helpers that return new objects", () => {
    const original = validDocuments["run-status"];
    const changed = withKey(original, "state", "paused");
    const removed = withoutKey(original, "state");
    expect(changed).not.toBe(original);
    expect(changed["state"]).toBe("paused");
    expect(Object.hasOwn(removed, "state")).toBe(false);
    expect(original["state"]).toBe("running");
  });

  it("are never files: the test directory holds no .json file and no fixtures directory", () => {
    const entries = walk(here);
    expect(entries.filter(({ path }) => path.endsWith(".json")).map(({ path }) => path)).toEqual(
      [],
    );
    expect(entries.filter(({ path, directory }) => directory && path.endsWith("fixtures"))).toEqual(
      [],
    );
  });

  it("name no home directory and no phax home", () => {
    const all = [validDocuments, preSchemaDocuments, versionOnePhaseRecordManifest];
    expect(strings(all).length).toBeGreaterThan(0);
    expect(homePaths(all)).toEqual([]);
  });
});
