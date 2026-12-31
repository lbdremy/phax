import type {
  AnyDocument,
  ArtifactStatus,
  ArtifactStatusShape,
  ArtifactStatusV0_34_0,
  LatestArtifactStatus,
  LiftedArtifactStatus,
  FindingList,
  FindingListShape,
  FindingListV0_40_0,
  FindingListV0_44_0,
  LatestFindingList,
  LiftedFindingList,
  LatestPlanLint,
  LiftedPlanLint,
  LatestPlanOverview,
  LiftedPlanOverview,
  PlanLint,
  PlanLintShape,
  PlanLintV0_34_0,
  PlanLintV0_43_0,
  PlanOverview,
  PlanOverviewShape,
  PlanOverviewV0_34_0,
  RunListV0_30_0,
  parseArtifactStatus,
  parseFindingList,
  parsePlanLint,
  parsePlanOverview,
  ArchitectureReport,
  ArchitectureReportShape,
  ArchitectureRequest,
  ArchitectureRequestShape,
  LatestArchitectureReport,
  LatestArchitectureRequest,
  parseArchitectureReport,
  parseArchitectureRequest,
  toLatestArchitectureReport,
  toLatestArchitectureRequest,
  AcceptanceRequest,
  AcceptanceRequestShape,
  LatestAcceptanceRequest,
  parseAcceptanceRequest,
  toLatestAcceptanceRequest,
  CodeReviewV0_29_0,
  CodeReviewV0_32_0,
  FirstReading,
  FirstReadingShape,
  FirstReadingV0_26_0,
  InteractiveHandoff,
  InteractiveHandoffShape,
  InteractiveHandoffV0_26_0,
  InteractiveSession,
  InteractiveSessionShape,
  InteractiveSessionV0_26_0,
  LatestPhaxPlanExtraction,
  PhaxPlanExtraction,
  PhaxPlanExtractionShape,
  parsePhaxPlanExtraction,
  toLatestPhaxPlanExtraction,
  LatestPlanHandDecisionAnswer,
  LatestSpecHandDecisionAnswer,
  PlanHandDecisionAnswer,
  PlanHandDecisionAnswerShape,
  SpecHandDecisionAnswer,
  SpecHandDecisionAnswerShape,
  parsePlanHandDecisionAnswer,
  parseSpecHandDecisionAnswer,
  toLatestPlanHandDecisionAnswer,
  toLatestSpecHandDecisionAnswer,
  LatestFirstReading,
  LatestInteractiveHandoff,
  LatestInteractiveSession,
  LatestReviewStop,
  LatestRunList,
  ReviewStop,
  ReviewStopShape,
  ReviewStopV0_26_0,
  RunList,
  RunListShape,
  RunListV0_26_0,
  parseFirstReading,
  parseInteractiveHandoff,
  parseInteractiveSession,
  parseReviewStop,
  parseRunList,
  toLatestFirstReading,
  toLatestInteractiveHandoff,
  toLatestInteractiveSession,
  toLatestReviewStop,
  toLatestRunList,
  CostLedgerV0_25_0,
  CostLedgerV0_26_0,
  CodeReview,
  CodeReviewAnswer,
  CodeReviewAnswerShape,
  ComplianceReviewAnswer,
  ComplianceReviewAnswerShape,
  LatestCodeReviewAnswer,
  LatestComplianceReviewAnswer,
  parseCodeReviewAnswer,
  parseComplianceReviewAnswer,
  toLatestCodeReviewAnswer,
  toLatestComplianceReviewAnswer,
  CodeReviewShape,
  LatestCodeReview,
  parseCodeReview,
  toLatestCodeReview,
  PhaseFileReconciliationV0_17_0,
  PhaseFileReconciliationV0_26_0,
  AuthoringRecordManifest,
  AuthoringRecordManifestShape,
  AuthoringRecordManifestV0_17_0,
  AuthoringRecordManifestV0_23_0,
  AuthoringRecordManifestV0_30_0,
  AuthoringRecordManifestV0_45_0,
  BriefRecord,
  BriefRecordShape,
  BriefRecordV0_20_0,
  BriefReport,
  BriefReportShape,
  BriefRequest,
  BriefRequestShape,
  ComplianceReview,
  ComplianceReviewShape,
  CostLedger,
  CostLedgerShape,
  DecideVerdicts,
  DecideVerdictsShape,
  DecisionRecordManifest,
  DecisionRecordManifestShape,
  ReviewRecordManifest,
  ReviewRecordManifestShape,
  ReviewRecordManifestV0_29_0,
  ReviewRecordManifestV0_45_0,
  RevisionRecordManifest,
  RevisionRecordManifestShape,
  RevisionRecordManifestV0_38_0,
  RevisionRecordManifestV0_45_0,
  FindingFateRecordManifest,
  FindingFateRecordManifestShape,
  PhaseHandoff,
  PhaseHandoffShape,
  LatestPhaseHandoff,
  parsePhaseHandoff,
  toLatestPhaseHandoff,
  HandoffFindings,
  HandoffFindingsShape,
  LatestHandoffFindings,
  parseHandoffFindings,
  toLatestHandoffFindings,
  CodeReviewSession,
  CodeReviewSessionPreSchema,
  CodeReviewSessionShape,
  LatestCodeReviewSession,
  parseCodeReviewSession,
  toLatestCodeReviewSession,
  Publication,
  PublicationPreSchema,
  PublicationShape,
  LatestPublication,
  parsePublication,
  toLatestPublication,
  AgentBinding,
  AgentBindingPreSchema,
  AgentBindingShape,
  LatestAgentBinding,
  parseAgentBinding,
  toLatestAgentBinding,
  ModelResolution,
  ModelResolutionPreSchema,
  ModelResolutionV0_47_0,
  ModelResolutionShape,
  LatestModelResolution,
  parseModelResolution,
  toLatestModelResolution,
  GlobalFileReconciliation,
  GlobalFileReconciliationPreSchema,
  GlobalFileReconciliationShape,
  LatestGlobalFileReconciliation,
  parseGlobalFileReconciliation,
  toLatestGlobalFileReconciliation,
  ConfigSnapshot,
  ConfigSnapshotPreSchema,
  ConfigSnapshotShape,
  LatestConfigSnapshot,
  parseConfigSnapshot,
  toLatestConfigSnapshot,
  SecurityPosture,
  SecurityPosturePreSchema,
  SecurityPostureShape,
  LatestSecurityPosture,
  parseSecurityPosture,
  toLatestSecurityPosture,
  AdjustPlanSession,
  AdjustPlanSessionPreSchema,
  AdjustPlanSessionShape,
  LatestAdjustPlanSession,
  parseAdjustPlanSession,
  toLatestAdjustPlanSession,
  PhaxConfig,
  PhaxConfigPreSchema,
  PhaxConfigV0_48_0,
  PhaxConfigV0_51_0,
  PhaxConfigShape,
  LatestPhaxConfig,
  parsePhaxConfig,
  toLatestPhaxConfig,
  PhaxUserOverlay,
  PhaxUserOverlayPreSchema,
  PhaxUserOverlayShape,
  LatestPhaxUserOverlay,
  parsePhaxUserOverlay,
  toLatestPhaxUserOverlay,
  DoTask,
  DoTaskShape,
  LatestDoTask,
  parseDoTask,
  toLatestDoTask,
  DoRequest,
  DoRequestV0_51_0,
  DoRequestShape,
  LatestDoRequest,
  parseDoRequest,
  toLatestDoRequest,
  MessageLine,
  MessageLineShape,
  LatestMessageLine,
  parseMessageLine,
  toLatestMessageLine,
  PlanAuditReport,
  PlanAuditReportShape,
  PlanAuditRequest,
  PlanAuditRequestShape,
  LatestPlanAuditReport,
  LatestPlanAuditRequest,
  parsePlanAuditReport,
  parsePlanAuditRequest,
  toLatestPlanAuditReport,
  toLatestPlanAuditRequest,
  DecisionRecordManifestV0_25_0,
  DecisionRecordManifestV0_28_0,
  DecisionRecordManifestV0_30_0,
  DecisionRecordManifestV0_34_0,
  DocumentFormatId,
  GateAttribution,
  GateAttributionShape,
  GateReport,
  GateReportShape,
  GateRequest,
  GateRequestShape,
  HandDecisionAnswer,
  HandDecisionAnswerShape,
  LatestAuthoringRecordManifest,
  LatestBriefRecord,
  LatestBriefReport,
  LatestBriefRequest,
  LatestComplianceReview,
  LatestCostLedger,
  LatestDecideVerdicts,
  LatestDecisionRecordManifest,
  LatestReviewRecordManifest,
  LatestRevisionRecordManifest,
  LatestFindingFateRecordManifest,
  LatestGateAttribution,
  LatestGateReport,
  LatestGateRequest,
  LatestHandDecisionAnswer,
  LatestPhaseFileReconciliation,
  LatestPhaseRecordManifest,
  LatestPhaseStatus,
  LatestPhaxPlan,
  LatestRegistry,
  LatestPlanApprovalRecord,
  LatestPlanApprovals,
  LatestPlanDocument,
  LiftedPlanDocument,
  LiftedPhaxPlan,
  LatestRunStatus,
  LatestSpecApprovalRecord,
  LatestSpecApprovals,
  LatestSpecDocument,
  Parsed,
  ParsedDocument,
  ParsedShape,
  PhaseFileReconciliation,
  PhaseFileReconciliationShape,
  PhaseRecordManifest,
  PhaseRecordManifestShape,
  PhaseStatus,
  PhaseStatusShape,
  PhaseStatusV0_17_0,
  PhaseStatusV0_20_0,
  PhaxPlan,
  PhaxPlanShape,
  PhaxPlanV0_17_0,
  PhaxPlanV0_26_0,
  PhaxPlanV0_32_0,
  PhaxPlanV0_33_0,
  PhaxPlanV0_38_0,
  PhaxPlanExtractionV0_32_0,
  PhaxPlanExtractionV0_33_0,
  PlanApprovalRecord,
  PlanApprovalRecordShape,
  PlanApprovalRecordV0_19_0,
  PlanApprovals,
  PlanApprovalsShape,
  PlanDocument,
  PlanDocumentShape,
  PlanDocumentV0_17_0,
  PlanDocumentV0_20_0,
  PlanDocumentV0_25_0,
  PlanDocumentV0_26_0,
  PlanDocumentV0_32_0,
  PlanDocumentV0_33_0,
  PlanDocumentV0_38_0,
  GateAttributionV0_17_0,
  GateAttributionV0_20_0,
  GateAttributionV0_21_0,
  GateAttributionV0_26_0,
  GateAttributionV0_33_0,
  GateAttributionV0_43_0,
  GateAttributionV0_45_0,
  PhaseRecordManifestV0_17_0,
  PhaseRecordManifestV0_26_0,
  PhaseRecordManifestV0_33_0,
  PhaseRecordManifestV0_34_0,
  PhaseRecordManifestV0_43_0,
  RecordManifest,
  RecordManifestFormat,
  Registry,
  ReportFinding,
  ReportGuide,
  ReportLocation,
  RegistryShape,
  RegistryV0_17_0,
  RunStatus,
  RunStatusShape,
  RunStatusV0_17_0,
  RunStatusV0_33_0,
  RunStatusV0_47_0,
  SpecApprovalRecord,
  SpecApprovalRecordShape,
  SpecApprovalRecordV0_19_0,
  SpecApprovals,
  SpecApprovalsShape,
  SpecDocument,
  SpecDocumentShape,
  SpecDocumentV0_17_0,
  Unknown,
  AuthoringRecordManifestPreSchema,
  ComplianceReviewPreSchema,
  GateAttributionPreSchema,
  PhaseFileReconciliationPreSchema,
  PhaseRecordManifestPreSchema,
  PhaseStatusPreSchema,
  PhaxPlanPreSchema,
  PlanApprovalsPreSchema,
  PlanDocumentPreSchema,
  RegistryPreSchema,
  RunStatusPreSchema,
  SpecApprovalsPreSchema,
  SpecDocumentPreSchema,
} from "../../packages/schemas/src/index.js";
import {
  parseAuthoringRecordManifest,
  parseBriefRecord,
  parseBriefReport,
  parseBriefRequest,
  parseComplianceReview,
  parseCostLedger,
  parseDecideVerdicts,
  parseDecisionRecordManifest,
  parseReviewRecordManifest,
  parseRevisionRecordManifest,
  parseFindingFateRecordManifest,
  parseDocument,
  parseGateAttribution,
  parseGateReport,
  parseGateRequest,
  parseHandDecisionAnswer,
  parsePhaseFileReconciliation,
  parsePhaseRecordManifest,
  parsePhaseStatus,
  parsePhaxPlan,
  parsePlanApprovalRecord,
  parsePlanApprovals,
  parsePlanDocument,
  parseRecordManifest,
  parseRegistry,
  parseRunStatus,
  parseSpecApprovalRecord,
  parseSpecApprovals,
  parseSpecDocument,
  toLatestAuthoringRecordManifest,
  toLatestBriefRecord,
  toLatestBriefReport,
  toLatestBriefRequest,
  toLatestComplianceReview,
  toLatestCostLedger,
  toLatestDecideVerdicts,
  toLatestDecisionRecordManifest,
  toLatestReviewRecordManifest,
  toLatestRevisionRecordManifest,
  toLatestFindingFateRecordManifest,
  toLatestArtifactStatus,
  toLatestFindingList,
  toLatestPlanLint,
  toLatestPlanOverview,
  toLatestGateAttribution,
  toLatestGateReport,
  toLatestGateRequest,
  toLatestHandDecisionAnswer,
  toLatestPhaseFileReconciliation,
  toLatestPhaseRecordManifest,
  toLatestPhaseStatus,
  toLatestPhaxPlan,
  toLatestPlanApprovalRecord,
  toLatestPlanApprovals,
  toLatestPlanDocument,
  toLatestRegistry,
  toLatestRunStatus,
  toLatestSpecApprovalRecord,
  toLatestSpecApprovals,
  toLatestSpecDocument,
} from "../../packages/schemas/src/index.js";
import { CURRENT_SHAPES } from "../../packages/schemas/src/generated/index.js";
import type { CurrentShapeName, FormatSpec, Shape } from "../../packages/schemas/src/shapes.js";
import type {
  CodeReviewDoctrineSource,
  SessionDoctrineSource,
} from "../../src/schemas/doctrineSource.js";
import type { RoutingRecord } from "../../src/schemas/routeRecord.js";
import type {
  ApprovalRecordFile,
  PlanApprovals as PhaxPlanApprovals,
  PlanRecord as PhaxPlanRecord,
  PlanRecordFile as PhaxPlanRecordFile,
} from "../../src/schemas/approvalRecord.js";
import type {
  AuthoringRecordManifest as PhaxAuthoringRecordManifest,
  AuthoringRecordManifestFile as PhaxAuthoringRecordManifestFile,
  RecordManifestFile as PhaxRecordManifestFile,
} from "../../src/schemas/authoringRecord.js";
import type {
  ComplianceReview as PhaxComplianceReview,
  ComplianceReviewAnswer as PhaxComplianceReviewAnswer,
  ComplianceReviewFile as PhaxComplianceReviewFile,
  PersistedComplianceReview as PhaxPersistedComplianceReview,
} from "../../src/schemas/complianceReview.js";
import type {
  ArchitectureReportFile as PhaxArchitectureReportFile,
  ArchitectureRequestFile as PhaxArchitectureRequestFile,
} from "../../src/schemas/architecture.js";
import type {
  AcceptanceRequest as PhaxAcceptanceRequest,
  AcceptanceRequestFile as PhaxAcceptanceRequestFile,
} from "../../src/schemas/acceptanceRequest.js";
import type { OracleRequestV0_26_0 as FrozenOracleRequestV0_26_0 } from "../../src/schemas/history/oracle-request/0.26.0.js";
import type {
  FirstReading as PhaxFirstReading,
  FirstReadingFile as PhaxFirstReadingFile,
} from "../../src/schemas/firstReading.js";
import type {
  InteractiveHandoff as PhaxInteractiveHandoff,
  InteractiveHandoffFile as PhaxInteractiveHandoffFile,
} from "../../src/schemas/interactiveHandoff.js";
import type {
  InteractiveSession as PhaxInteractiveSession,
  InteractiveSessionFile as PhaxInteractiveSessionFile,
} from "../../src/schemas/interactiveSession.js";
import type {
  ReviewStop as PhaxReviewStop,
  ReviewStopFile as PhaxReviewStopFile,
} from "../../src/schemas/reviewStop.js";
import type {
  ArtifactStatusDocument as PhaxArtifactStatusDocument,
  ArtifactStatusFile as PhaxArtifactStatusFile,
} from "../../src/schemas/artifactStatusDocument.js";
import type {
  PlanOverviewDocument as PhaxPlanOverviewDocument,
  PlanOverviewFile as PhaxPlanOverviewFile,
} from "../../src/schemas/planOverview.js";
import type {
  PlanLintDocument as PhaxPlanLintDocument,
  PlanLintFile as PhaxPlanLintFile,
} from "../../src/schemas/planLint.js";
import type {
  FindingListDocument as PhaxFindingListDocument,
  FindingListFile as PhaxFindingListFile,
} from "../../src/schemas/findingList.js";
import type { PlanOverview as PhaxPlanOverview } from "../../src/domain/plan/overview.js";
import type { LintReport as PhaxLintReport } from "../../src/app/lintPlan.js";
import type { RunListV0_30_0 as FrozenRunListV0_30_0 } from "../../src/schemas/history/run-list/0.30.0.js";
import type { PlanLintV0_34_0 as FrozenPlanLintV0_34_0 } from "../../src/schemas/history/plan-lint/0.34.0.js";
import type { PlanLintV0_43_0 as FrozenPlanLintV0_43_0 } from "../../src/schemas/history/plan-lint/0.43.0.js";
import type { FindingListV0_40_0 as FrozenFindingListV0_40_0 } from "../../src/schemas/history/finding-list/0.40.0.js";
import type { FindingListV0_44_0 as FrozenFindingListV0_44_0 } from "../../src/schemas/history/finding-list/0.44.0.js";
import type { ArtifactStatusV0_34_0 as FrozenArtifactStatusV0_34_0 } from "../../src/schemas/history/artifact-status/0.34.0.js";
import type { PlanOverviewV0_34_0 as FrozenPlanOverviewV0_34_0 } from "../../src/schemas/history/plan-overview/0.34.0.js";
import type {
  RunList as PhaxRunList,
  RunListFile as PhaxRunListFile,
} from "../../src/schemas/runList.js";
import type {
  CodeReview as PhaxCodeReview,
  CodeReviewAnswer as PhaxCodeReviewAnswer,
  CodeReviewFile as PhaxCodeReviewFile,
  PersistedCodeReview as PhaxPersistedCodeReview,
} from "../../src/schemas/codeReview.js";
import type {
  CostLedger as PhaxCostLedger,
  CostLedgerFile as PhaxCostLedgerFile,
} from "../../src/schemas/costLedger.js";
import type {
  GateAttribution as PhaxGateAttribution,
  GateAttributionFile as PhaxGateAttributionFile,
} from "../../src/schemas/gateAttribution.js";
import type {
  BriefRecord as PhaxBriefRecord,
  BriefRecordFile as PhaxBriefRecordFile,
  BriefRequest as PhaxBriefRequest,
  BriefRequestFile as PhaxBriefRequestFile,
} from "../../src/schemas/brief.js";
import type {
  GateRequest as PhaxGateRequest,
  GateRequestFile as PhaxGateRequestFile,
} from "../../src/schemas/gateRequest.js";
import type {
  PlanHandDecisionAnswer as PhaxPlanHandDecisionAnswer,
  PlanHandDecisionAnswerFile as PhaxPlanHandDecisionAnswerFile,
  SpecHandDecisionAnswer as PhaxSpecHandDecisionAnswer,
  SpecHandDecisionAnswerFile as PhaxSpecHandDecisionAnswerFile,
} from "../../src/schemas/handDecisionAnswer.js";
import type { HandDecisionAnswerV0_25_0 as FrozenHandDecisionAnswerV0_25_0 } from "../../src/schemas/history/hand-decision-answer/0.25.0.js";
import type {
  DecideVerdicts as PhaxDecideVerdicts,
  DecideVerdictsFile as PhaxDecideVerdictsFile,
} from "../../src/schemas/decideVerdicts.js";
import type { DecisionRecordManifestV0_25_0 as FrozenDecisionRecordManifestV0_25_0 } from "../../src/schemas/history/decision-record-manifest/0.25.0.js";
import type { DecisionRecordManifestV0_28_0 as FrozenDecisionRecordManifestV0_28_0 } from "../../src/schemas/history/decision-record-manifest/0.28.0.js";
import type { DecisionRecordManifestV0_30_0 as FrozenDecisionRecordManifestV0_30_0 } from "../../src/schemas/history/decision-record-manifest/0.30.0.js";
import type { DecisionRecordManifestV0_34_0 as FrozenDecisionRecordManifestV0_34_0 } from "../../src/schemas/history/decision-record-manifest/0.34.0.js";
import type { CodeReviewV0_29_0 as FrozenCodeReviewV0_29_0 } from "../../src/schemas/history/code-review/0.29.0.js";
import type { CodeReviewV0_32_0 as FrozenCodeReviewV0_32_0 } from "../../src/schemas/history/code-review/0.32.0.js";
import type { ComplianceReviewV0_32_0 as FrozenComplianceReviewV0_32_0 } from "../../src/schemas/history/compliance-review/0.32.0.js";
import type { FirstReadingV0_26_0 as FrozenFirstReadingV0_26_0 } from "../../src/schemas/history/first-reading/0.26.0.js";
import type { InteractiveHandoffV0_26_0 as FrozenInteractiveHandoffV0_26_0 } from "../../src/schemas/history/interactive-handoff/0.26.0.js";
import type { PlanExtractionAnswer as PhaxPlanExtractionFile } from "../../src/schemas/planExtraction.js";
import type { InteractiveSessionV0_26_0 as FrozenInteractiveSessionV0_26_0 } from "../../src/schemas/history/interactive-session/0.26.0.js";
import type { ReviewStopV0_26_0 as FrozenReviewStopV0_26_0 } from "../../src/schemas/history/review-stop/0.26.0.js";
import type { RunListV0_26_0 as FrozenRunListV0_26_0 } from "../../src/schemas/history/run-list/0.26.0.js";
import type {
  ReviewRecordManifest as PhaxReviewRecordManifest,
  ReviewRecordManifestFile as PhaxReviewRecordManifestFile,
} from "../../src/schemas/reviewRecord.js";
import type {
  RevisionRecordManifest as PhaxRevisionRecordManifest,
  RevisionRecordManifestFile as PhaxRevisionRecordManifestFile,
} from "../../src/schemas/revisionRecord.js";
import type {
  FindingFateRecordManifest as PhaxFindingFateRecordManifest,
  FindingFateRecordManifestFile as PhaxFindingFateRecordManifestFile,
} from "../../src/schemas/findingFateRecord.js";
import type {
  PhaseHandoff as PhaxPhaseHandoff,
  PhaseHandoffFile as PhaxPhaseHandoffFile,
} from "../../src/schemas/phaseHandoff.js";
import type {
  HandoffFindings as PhaxHandoffFindings,
  HandoffFindingsFile as PhaxHandoffFindingsFile,
} from "../../src/schemas/handoffFindings.js";
import type {
  CodeReviewSession as PhaxCodeReviewSession,
  CodeReviewSessionFile as PhaxCodeReviewSessionFile,
} from "../../src/schemas/codeReviewSession.js";
import type { CodeReviewSessionPreSchema as FrozenCodeReviewSession } from "../../src/schemas/history/code-review-session/pre-schema.js";
import type {
  Publication as PhaxPublication,
  PublicationFile as PhaxPublicationFile,
} from "../../src/schemas/publication.js";
import type { PublicationPreSchema as FrozenPublication } from "../../src/schemas/history/publication/pre-schema.js";
import type {
  PhaseAgentBinding as PhaxAgentBinding,
  AgentBindingFile as PhaxAgentBindingFile,
} from "../../src/schemas/phaseAgentBinding.js";
import type { AgentBindingPreSchema as FrozenAgentBinding } from "../../src/schemas/history/agent-binding/pre-schema.js";
import type {
  ModelResolution as PhaxModelResolution,
  ModelResolutionFile as PhaxModelResolutionFile,
} from "../../src/schemas/modelResolution.js";
import type { ModelResolutionPreSchema as FrozenModelResolution } from "../../src/schemas/history/model-resolution/pre-schema.js";
import type { ModelResolutionV0_47_0 as FrozenModelResolutionV0_47_0 } from "../../src/schemas/history/model-resolution/0.47.0.js";
import type {
  GlobalFileReconciliation as PhaxGlobalFileReconciliation,
  GlobalFileReconciliationFile as PhaxGlobalFileReconciliationFile,
} from "../../src/schemas/globalReconciliation.js";
import type { GlobalFileReconciliationPreSchema as FrozenGlobalFileReconciliation } from "../../src/schemas/history/global-file-reconciliation/pre-schema.js";
import type {
  ConfigSnapshot as PhaxConfigSnapshot,
  ConfigSnapshotFile as PhaxConfigSnapshotFile,
} from "../../src/schemas/configSnapshot.js";
import type { ConfigSnapshotPreSchema as FrozenConfigSnapshot } from "../../src/schemas/history/config-snapshot/pre-schema.js";
import type {
  SecurityPostureFile as PhaxSecurityPostureFile,
  SecurityPosture as PhaxSecurityPostureValue,
} from "../../src/schemas/securityPosture.js";
import type { SecurityPosturePreSchema as FrozenSecurityPosture } from "../../src/schemas/history/security-posture/pre-schema.js";
import type {
  AdjustPlanSession as PhaxAdjustPlanSession,
  AdjustPlanSessionFile as PhaxAdjustPlanSessionFile,
} from "../../src/schemas/adjustPlanSession.js";
import type { AdjustPlanSessionPreSchema as FrozenAdjustPlanSession } from "../../src/schemas/history/adjust-plan-session/pre-schema.js";
import type {
  PhaxConfig as PhaxConfigValue,
  PhaxConfigFile as PhaxConfigFileValue,
} from "../../src/schemas/phaxConfigFormat.js";
import type { PhaxConfigPreSchema as FrozenPhaxConfig } from "../../src/schemas/history/phax-config/pre-schema.js";
import type { PhaxConfigV0_48_0 as FrozenPhaxConfigV0_48_0 } from "../../src/schemas/history/phax-config/0.48.0.js";
import type { PhaxConfigV0_51_0 as FrozenPhaxConfigV0_51_0 } from "../../src/schemas/history/phax-config/0.51.0.js";
import type {
  PhaxUserOverlay as PhaxUserOverlayValue,
  PhaxUserOverlayFile as PhaxUserOverlayFileValue,
} from "../../src/schemas/phaxConfigFormat.js";
import type { PhaxUserOverlayPreSchema as FrozenPhaxUserOverlay } from "../../src/schemas/history/phax-user-overlay/pre-schema.js";
import type { DoTaskFile as PhaxDoTaskFile } from "../../src/schemas/doTask.js";
import type { DoRequestFile as PhaxDoRequestFile } from "../../src/schemas/doRequest.js";
import type { DoRequestV0_51_0 as FrozenDoRequestV0_51_0 } from "../../src/schemas/history/do-request/0.51.0.js";
import type {
  PlanAuditReportFile as PhaxPlanAuditReportFile,
  PlanAuditRequestFile as PhaxPlanAuditRequestFile,
} from "../../src/schemas/planAudit.js";
import type { MessageLineFile as PhaxMessageLineFile } from "../../src/schemas/messageLine.js";
import type {
  DecisionRecordManifest as PhaxDecisionRecordManifest,
  DecisionRecordManifestFile as PhaxDecisionRecordManifestFile,
} from "../../src/schemas/decisionRecord.js";
import type {
  BriefFinding as PhaxBriefFinding,
  BriefReport as PhaxBriefReport,
  BriefReportFile as PhaxBriefReportFile,
} from "../../src/schemas/briefReport.js";
import type {
  GateFinding as PhaxGateFinding,
  GateReport as PhaxGateReport,
  GateReportFile as PhaxGateReportFile,
} from "../../src/schemas/gateReport.js";
import type {
  ReportGuide as PhaxReportGuide,
  ReportLocation as PhaxReportLocation,
} from "../../src/schemas/report.js";
import type {
  PhaseFileReconciliation as PhaxPhaseFileReconciliation,
  PhaseFileReconciliationFile as PhaxPhaseFileReconciliationFile,
} from "../../src/schemas/reconciliation.js";
import type {
  PhaxPlan as PhaxPhaxPlan,
  PhaxPlanFile as PhaxPhaxPlanFile,
} from "../../src/schemas/phaxPlan.js";
import type {
  PlanDocument as PhaxPlanDocument,
  PlanDocumentFile as PhaxPlanDocumentFile,
} from "../../src/schemas/planDocument.js";
import type {
  SpecApprovalRecordFile,
  SpecApprovals as PhaxSpecApprovals,
  SpecRecord as PhaxSpecRecord,
  SpecRecordFile as PhaxSpecRecordFile,
} from "../../src/schemas/specApprovalRecord.js";
import type {
  SpecDocument as PhaxSpecDocument,
  SpecDocumentFile as PhaxSpecDocumentFile,
} from "../../src/schemas/specDocument.js";
import type {
  Registry as PhaxRegistry,
  RegistryFile as PhaxRegistryFile,
} from "../../src/schemas/registry.js";
import type {
  RunRecordManifest as PhaxRunRecordManifest,
  RunRecordManifestFile,
} from "../../src/schemas/runRecord.js";
import type { AuthoringRecordManifestPreSchema as FrozenAuthoringRecordManifest } from "../../src/schemas/history/authoring-record-manifest/pre-schema.js";
import type { AuthoringRecordManifestV0_17_0 as FrozenAuthoringRecordManifestV0_17_0 } from "../../src/schemas/history/authoring-record-manifest/0.17.0.js";
import type { AuthoringRecordManifestV0_23_0 as FrozenAuthoringRecordManifestV0_23_0 } from "../../src/schemas/history/authoring-record-manifest/0.23.0.js";
import type { AuthoringRecordManifestV0_30_0 as FrozenAuthoringRecordManifestV0_30_0 } from "../../src/schemas/history/authoring-record-manifest/0.30.0.js";
import type { AuthoringRecordManifestV0_45_0 as FrozenAuthoringRecordManifestV0_45_0 } from "../../src/schemas/history/authoring-record-manifest/0.45.0.js";
import type { ReviewRecordManifestV0_29_0 as FrozenReviewRecordManifestV0_29_0 } from "../../src/schemas/history/review-record-manifest/0.29.0.js";
import type { ReviewRecordManifestV0_45_0 as FrozenReviewRecordManifestV0_45_0 } from "../../src/schemas/history/review-record-manifest/0.45.0.js";
import type { RevisionRecordManifestV0_38_0 as FrozenRevisionRecordManifestV0_38_0 } from "../../src/schemas/history/revision-record-manifest/0.38.0.js";
import type { RevisionRecordManifestV0_45_0 as FrozenRevisionRecordManifestV0_45_0 } from "../../src/schemas/history/revision-record-manifest/0.45.0.js";
import type { BriefRecordV0_20_0 as FrozenBriefRecordV0_20_0 } from "../../src/schemas/history/brief-record/0.20.0.js";
import type { ComplianceReviewV0_17_0 as FrozenComplianceReviewV0_17_0 } from "../../src/schemas/history/compliance-review/0.17.0.js";
import type { ComplianceReviewPreSchema as FrozenComplianceReview } from "../../src/schemas/history/compliance-review/pre-schema.js";
import type { GateAttributionV0_17_0 as FrozenGateAttributionV0_17_0 } from "../../src/schemas/history/gate-attribution/0.17.0.js";
import type { GateAttributionV0_20_0 as FrozenGateAttributionV0_20_0 } from "../../src/schemas/history/gate-attribution/0.20.0.js";
import type { GateAttributionPreSchema as FrozenGateAttribution } from "../../src/schemas/history/gate-attribution/pre-schema.js";
import type { PhaseFileReconciliationPreSchema as FrozenPhaseFileReconciliation } from "../../src/schemas/history/phase-file-reconciliation/pre-schema.js";
import type { PhaseFileReconciliationV0_17_0 as FrozenPhaseFileReconciliationV0_17_0 } from "../../src/schemas/history/phase-file-reconciliation/0.17.0.js";
import type { PhaseFileReconciliationV0_26_0 as FrozenPhaseFileReconciliationV0_26_0 } from "../../src/schemas/history/phase-file-reconciliation/0.26.0.js";
import type { CostLedgerV0_25_0 as FrozenCostLedgerV0_25_0 } from "../../src/schemas/history/cost-ledger/0.25.0.js";
import type { CostLedgerV0_26_0 as FrozenCostLedgerV0_26_0 } from "../../src/schemas/history/cost-ledger/0.26.0.js";
import type { GateAttributionV0_21_0 as FrozenGateAttributionV0_21_0 } from "../../src/schemas/history/gate-attribution/0.21.0.js";
import type { GateAttributionV0_26_0 as FrozenGateAttributionV0_26_0 } from "../../src/schemas/history/gate-attribution/0.26.0.js";
import type { GateAttributionV0_31_0 as FrozenGateAttributionV0_31_0 } from "../../src/schemas/history/gate-attribution/0.31.0.js";
import type { GateAttributionV0_43_0 as FrozenGateAttributionV0_43_0 } from "../../src/schemas/history/gate-attribution/0.43.0.js";
import type { GateAttributionV0_45_0 as FrozenGateAttributionV0_45_0 } from "../../src/schemas/history/gate-attribution/0.45.0.js";
import type { GateAttributionV0_33_0 as FrozenGateAttributionV0_33_0 } from "../../src/schemas/history/gate-attribution/0.33.0.js";
import type { PhaseRecordManifestV0_17_0 as FrozenPhaseRecordManifestV0_17_0 } from "../../src/schemas/history/phase-record-manifest/0.17.0.js";
import type { PhaseRecordManifestV0_26_0 as FrozenPhaseRecordManifestV0_26_0 } from "../../src/schemas/history/phase-record-manifest/0.26.0.js";
import type { PhaseRecordManifestV0_30_0 as FrozenPhaseRecordManifestV0_30_0 } from "../../src/schemas/history/phase-record-manifest/0.30.0.js";
import type { PhaseRecordManifestV0_33_0 as FrozenPhaseRecordManifestV0_33_0 } from "../../src/schemas/history/phase-record-manifest/0.33.0.js";
import type { PhaseRecordManifestV0_34_0 as FrozenPhaseRecordManifestV0_34_0 } from "../../src/schemas/history/phase-record-manifest/0.34.0.js";
import type { PhaseRecordManifestV0_43_0 as FrozenPhaseRecordManifestV0_43_0 } from "../../src/schemas/history/phase-record-manifest/0.43.0.js";
import type { PhaseRecordManifestPreSchema as FrozenPhaseRecordManifest } from "../../src/schemas/history/phase-record-manifest/pre-schema.js";
import type { PhaseStatusV0_17_0 as FrozenPhaseStatusV0_17_0 } from "../../src/schemas/history/phase-status/0.17.0.js";
import type { PhaseStatusV0_20_0 as FrozenPhaseStatusV0_20_0 } from "../../src/schemas/history/phase-status/0.20.0.js";
import type { PhaseStatusV0_26_0 as FrozenPhaseStatusV0_26_0 } from "../../src/schemas/history/phase-status/0.26.0.js";
import type { PhaseStatusPreSchema as FrozenPhaseStatus } from "../../src/schemas/history/phase-status/pre-schema.js";
import type { PhaxPlanV0_17_0 as FrozenPhaxPlanV0_17_0 } from "../../src/schemas/history/phax-plan/0.17.0.js";
import type { PhaxPlanV0_26_0 as FrozenPhaxPlanV0_26_0 } from "../../src/schemas/history/phax-plan/0.26.0.js";
import type { PhaxPlanV0_32_0 as FrozenPhaxPlanV0_32_0 } from "../../src/schemas/history/phax-plan/0.32.0.js";
import type { PhaxPlanV0_33_0 as FrozenPhaxPlanV0_33_0 } from "../../src/schemas/history/phax-plan/0.33.0.js";
import type { PhaxPlanV0_38_0 as FrozenPhaxPlanV0_38_0 } from "../../src/schemas/history/phax-plan/0.38.0.js";
import type { PhaxPlanExtractionV0_32_0 as FrozenPhaxPlanExtractionV0_32_0 } from "../../src/schemas/history/phax-plan-extraction/0.32.0.js";
import type { PhaxPlanExtractionV0_33_0 as FrozenPhaxPlanExtractionV0_33_0 } from "../../src/schemas/history/phax-plan-extraction/0.33.0.js";
import type { PhaxPlanPreSchema as FrozenPhaxPlan } from "../../src/schemas/history/phax-plan/pre-schema.js";
import type { PlanApprovalRecordV0_19_0 as FrozenPlanApprovalRecordV0_19_0 } from "../../src/schemas/history/plan-approval-record/0.19.0.js";
import type { PlanApprovalRecordV0_25_0 as FrozenPlanApprovalRecordV0_25_0 } from "../../src/schemas/history/plan-approval-record/0.25.0.js";
import type { PlanApprovalsPreSchema as FrozenPlanApprovals } from "../../src/schemas/history/plan-approvals/pre-schema.js";
import type { SpecApprovalRecordV0_19_0 as FrozenSpecApprovalRecordV0_19_0 } from "../../src/schemas/history/spec-approval-record/0.19.0.js";
import type { PlanDocumentV0_17_0 as FrozenPlanDocumentV0_17_0 } from "../../src/schemas/history/plan-document/0.17.0.js";
import type { PlanDocumentV0_20_0 as FrozenPlanDocumentV0_20_0 } from "../../src/schemas/history/plan-document/0.20.0.js";
import type { PlanDocumentV0_25_0 as FrozenPlanDocumentV0_25_0 } from "../../src/schemas/history/plan-document/0.25.0.js";
import type { PlanDocumentV0_26_0 as FrozenPlanDocumentV0_26_0 } from "../../src/schemas/history/plan-document/0.26.0.js";
import type { PlanDocumentV0_28_0 as FrozenPlanDocumentV0_28_0 } from "../../src/schemas/history/plan-document/0.28.0.js";
import type { PlanDocumentV0_32_0 as FrozenPlanDocumentV0_32_0 } from "../../src/schemas/history/plan-document/0.32.0.js";
import type { PlanDocumentV0_33_0 as FrozenPlanDocumentV0_33_0 } from "../../src/schemas/history/plan-document/0.33.0.js";
import type { PlanDocumentV0_38_0 as FrozenPlanDocumentV0_38_0 } from "../../src/schemas/history/plan-document/0.38.0.js";
import type { SpecDocumentV0_17_0 as FrozenSpecDocumentV0_17_0 } from "../../src/schemas/history/spec-document/0.17.0.js";
import type { SpecDocumentV0_25_0 as FrozenSpecDocumentV0_25_0 } from "../../src/schemas/history/spec-document/0.25.0.js";
import type { PlanDocumentPreSchema as FrozenPlanDocument } from "../../src/schemas/history/plan-document/pre-schema.js";
import type { RegistryV0_17_0 as FrozenRegistryV0_17_0 } from "../../src/schemas/history/registry/0.17.0.js";
import type { RegistryPreSchema as FrozenRegistry } from "../../src/schemas/history/registry/pre-schema.js";
import type { RunStatusV0_17_0 as FrozenRunStatusV0_17_0 } from "../../src/schemas/history/run-status/0.17.0.js";
import type { RunStatusV0_26_0 as FrozenRunStatusV0_26_0 } from "../../src/schemas/history/run-status/0.26.0.js";
import type { RunStatusV0_33_0 as FrozenRunStatusV0_33_0 } from "../../src/schemas/history/run-status/0.33.0.js";
import type { RunStatusV0_47_0 as FrozenRunStatusV0_47_0 } from "../../src/schemas/history/run-status/0.47.0.js";
import type { RunStatusPreSchema as FrozenRunStatus } from "../../src/schemas/history/run-status/pre-schema.js";
import type { SpecApprovalsPreSchema as FrozenSpecApprovals } from "../../src/schemas/history/spec-approvals/pre-schema.js";
import type { SpecDocumentPreSchema as FrozenSpecDocument } from "../../src/schemas/history/spec-document/pre-schema.js";
import type { FormatId } from "../../src/schemas/schemaUrl.js";
import type {
  PhaseStatus as PhaxPhaseStatus,
  PhaseStatusFile as PhaxPhaseStatusFile,
  RunStatus as PhaxRunStatus,
  RunStatusFile as PhaxRunStatusFile,
} from "../../src/schemas/status.js";

type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** A format's current shape name, as its snapshots record it: `next` until a release renames it. */
type Current<F extends FormatId> = (typeof CURRENT_SHAPES)[F];

// The current shape name is the generated one, never a literal of its own
const currentShapeNames: Equals<Current<"registry">, CurrentShapeName<"registry">> = true;
void currentShapeNames;

// The package's PhaseRecordManifest is phax's RunRecordManifestFile, both ways (§5.20)
declare const fromPackage: PhaseRecordManifest;
declare const fromPhax: RunRecordManifestFile;
const packageToPhax: RunRecordManifestFile = fromPackage;
const phaxToPackage: PhaseRecordManifest = fromPhax;
void packageToPhax;
void phaxToPackage;

// parsePhaseRecordManifest is a union over shapes, assignable to Parsed over their values
const parsed = parsePhaseRecordManifest({});
const asParsed: Parsed<
  | FrozenPhaseRecordManifest
  | FrozenPhaseRecordManifestV0_17_0
  | FrozenPhaseRecordManifestV0_26_0
  | FrozenPhaseRecordManifestV0_30_0
  | FrozenPhaseRecordManifestV0_33_0
  | FrozenPhaseRecordManifestV0_34_0
  | FrozenPhaseRecordManifestV0_43_0
  | PhaseRecordManifest
> = parsed;
void asParsed;

// Narrowing on success yields the frozen pre-schema type or phax's own type
if (parsed.ok) {
  const shape: Equals<
    typeof parsed.shape,
    | "pre-schema"
    | "0.17.0"
    | "0.26.0"
    | "0.30.0"
    | "0.33.0"
    | "0.34.0"
    | "0.43.0"
    | Current<"phase-record-manifest">
  > = true;
  const exact: Equals<
    typeof parsed.value,
    | FrozenPhaseRecordManifest
    | FrozenPhaseRecordManifestV0_17_0
    | FrozenPhaseRecordManifestV0_26_0
    | FrozenPhaseRecordManifestV0_30_0
    | FrozenPhaseRecordManifestV0_33_0
    | FrozenPhaseRecordManifestV0_34_0
    | FrozenPhaseRecordManifestV0_43_0
    | RunRecordManifestFile
  > = true;
  void shape;
  void exact;
  if (parsed.shape === "pre-schema") {
    const frozen: Equals<typeof parsed.value, FrozenPhaseRecordManifest> = true;
    void frozen;
  }
  // @ts-expect-error: a success carries no error
  void parsed.error;
} else {
  const path: string = parsed.error.path;
  const message: string = parsed.error.message;
  void path;
  void message;
  // @ts-expect-error: a failure carries no value
  void parsed.value;
  // @ts-expect-error: a failure carries no shape
  void parsed.shape;
}

// ParsedShape over any map is assignable to Parsed over its values
type Toy = { "pre-schema": { a: 1 }; "0.10.0": { b: 2 }; next: { c: 3 } };
declare const toy: ParsedShape<Toy>;
const toyAsParsed: Parsed<Toy[keyof Toy]> = toy;
void toyAsParsed;

// Parsed is readonly throughout
declare const failure: Extract<Parsed<PhaseRecordManifest>, { ok: false }>;
// @ts-expect-error: path is readonly
failure.error.path = "outcome";

// FormatSpec's two variants are mutually exclusive
declare const toyShapes: { readonly [K in keyof Toy]: Shape<Toy[K]> };
const unfilled: FormatSpec<{ "pre-schema": { a: 1 } }> = {
  id: "gate-attribution",
  label: "toy",
  releases: [],
  current: { name: "pre-schema", shape: toyShapes["pre-schema"] },
};
const filled: FormatSpec<Toy> = {
  id: "gate-attribution",
  label: "toy",
  preSchema: toyShapes["pre-schema"],
  releases: [["0.10.0", toyShapes["0.10.0"]]],
  current: { name: "next", shape: toyShapes.next },
};
void unfilled;
void filled;
// @ts-expect-error: a filled pre-schema slot never names pre-schema as the current shape
const filledWithPreSchemaCurrent: FormatSpec<Toy> = {
  id: "gate-attribution",
  label: "toy",
  preSchema: toyShapes["pre-schema"],
  releases: [],
  current: { name: "pre-schema", shape: toyShapes["pre-schema"] },
};
void filledWithPreSchemaCurrent;
const unfilledWithReleases: FormatSpec<Toy> = {
  id: "gate-attribution",
  label: "toy",
  // @ts-expect-error: an unfilled pre-schema slot has no releases
  releases: [["0.10.0", toyShapes["0.10.0"]]],
  current: { name: "pre-schema", shape: toyShapes["pre-schema"] },
};
void unfilledWithReleases;
// @ts-expect-error: a current shape named next needs a frozen pre-schema module
const nextWithoutPreSchema: FormatSpec<Toy> = {
  id: "gate-attribution",
  label: "toy",
  releases: [],
  current: { name: "next", shape: toyShapes.next },
};
void nextWithoutPreSchema;

// A format born with $schema: preSchema null, no pre-schema shape, and only a
// format id born with $schema
type BornToy = { "0.10.0": { b: 2 }; next: { c: 3 } };
declare const bornShapes: { readonly [K in keyof BornToy]: Shape<BornToy[K]> };
const born: FormatSpec<BornToy> = {
  id: "plan-approval-record",
  label: "toy",
  preSchema: null,
  releases: [["0.10.0", bornShapes["0.10.0"]]],
  current: { name: "next", shape: bornShapes.next },
};
void born;
// @ts-expect-error: a format phax wrote before $schema is never born with it
const bornPreSchemaFormat: FormatSpec<BornToy> = {
  id: "gate-attribution",
  label: "toy",
  preSchema: null,
  releases: [],
  current: { name: "next", shape: bornShapes.next },
};
void bornPreSchemaFormat;
// @ts-expect-error: a format born with $schema has no frozen pre-schema module
const bornWithPreSchema: FormatSpec<Toy> = {
  id: "plan-approval-record",
  label: "toy",
  preSchema: toyShapes["pre-schema"],
  releases: [],
  current: { name: "next", shape: toyShapes.next },
};
void bornWithPreSchema;

// parseDocument names the format and the shape, and narrows to the exact type
const document = parseDocument({});
const documentAsParsed: Parsed<AnyDocument["value"]> = document;
void documentAsParsed;
const formats: Equals<
  DocumentFormatId,
  | "phase-record-manifest"
  | "authoring-record-manifest"
  | "registry"
  | "run-status"
  | "phase-status"
  | "phax-plan"
  | "compliance-review"
  | "plan-approvals"
  | "spec-approvals"
  | "spec-document"
  | "plan-document"
  | "gate-attribution"
  | "phase-file-reconciliation"
  | "plan-approval-record"
  | "spec-approval-record"
  | "gate-request"
  | "brief-request"
  | "brief-record"
  | "gate-report"
  | "brief-report"
  | "hand-decision-answer"
  | "spec-hand-decision-answer"
  | "plan-hand-decision-answer"
  | "decision-record-manifest"
  | "review-record-manifest"
  | "revision-record-manifest"
  | "cost-ledger"
  | "code-review"
  | "code-review-answer"
  | "compliance-review-answer"
  | "finding-list"
  | "finding-fate-record-manifest"
  | "phase-handoff"
  | "handoff-findings"
  | "code-review-session"
  | "publication"
  | "agent-binding"
  | "model-resolution"
  | "global-file-reconciliation"
  | "config-snapshot"
  | "security-posture"
  | "adjust-plan-session"
  | "phax-config"
  | "phax-user-overlay"
  | "architecture-request"
  | "architecture-report"
  | "oracle-request"
  | "acceptance-request"
  | "artifact-status"
  | "plan-overview"
  | "plan-lint"
  | "first-reading"
  | "interactive-handoff"
  | "interactive-session"
  | "review-stop"
  | "run-list"
  | "decide-verdicts"
  | "phax-plan-extraction"
  | "do-task"
  | "do-request"
  | "plan-audit-request"
  | "plan-audit-report"
  | "message-line"
> = true;
void formats;
// parseDocument is complete: it reads every persisted format id, and no other
const complete: Equals<DocumentFormatId, FormatId> = true;
void complete;
if (document.ok) {
  const format: DocumentFormatId = document.format;
  const shape: Equals<
    typeof document.shape,
    | "pre-schema"
    | "0.19.0"
    | "0.23.0"
    | "0.27.0"
    | "0.31.0"
    | "0.44.0"
    | "0.45.0"
    | Current<FormatId>
  > = true;
  void format;
  void shape;
  if (
    document.format === "phase-record-manifest" &&
    document.shape === CURRENT_SHAPES["phase-record-manifest"]
  ) {
    const exact: Equals<typeof document.value, RunRecordManifestFile> = true;
    void exact;
  }
  if (document.format === "phax-plan" && document.shape === CURRENT_SHAPES["phax-plan"]) {
    const exact: Equals<typeof document.value, PhaxPhaxPlanFile> = true;
    void exact;
  }
  if (document.format === "spec-approvals" && document.shape === "pre-schema") {
    const exact: Equals<typeof document.value, FrozenSpecApprovals> = true;
    void exact;
  }
  if (document.format === "plan-approval-record") {
    const exact: Equals<
      typeof document.value,
      FrozenPlanApprovalRecordV0_19_0 | FrozenPlanApprovalRecordV0_25_0 | PhaxPlanRecordFile
    > = true;
    const recordShape: Equals<
      typeof document.shape,
      "0.19.0" | "0.25.0" | Current<"plan-approval-record">
    > = true;
    void exact;
    void recordShape;
  }
  if (document.format === "spec-document" && document.shape === CURRENT_SHAPES["spec-document"]) {
    const exact: Equals<typeof document.value, PhaxSpecDocumentFile> = true;
    void exact;
  }
  if (
    document.format === "phase-file-reconciliation" &&
    document.shape === CURRENT_SHAPES["phase-file-reconciliation"]
  ) {
    const exact: Equals<typeof document.value, PhaxPhaseFileReconciliationFile> = true;
    void exact;
  }
}
const oneParameter: Equals<Parameters<typeof parseDocument>, [input: unknown]> = true;
void oneParameter;
declare const parsedDocument: ParsedDocument<{
  "gate-attribution": { "pre-schema": { a: string }; "0.12.0": { b: string } };
}>;
if (parsedDocument.ok && parsedDocument.shape === "0.12.0") {
  const toyValue: Equals<typeof parsedDocument.value, { b: string }> = true;
  void toyValue;
}

// Every format reads its current shape, named by CURRENT_SHAPES; a format
// phax wrote before $schema also reads its frozen pre-schema shape; the
// approval record files also read their frozen 0.19.0 shape
const shapeIds: Equals<
  | RegistryShape
  | RunStatusShape
  | PhaseStatusShape
  | PhaxPlanShape
  | ComplianceReviewShape
  | PlanApprovalsShape
  | SpecApprovalsShape
  | SpecDocumentShape
  | PlanDocumentShape
  | PhaseRecordManifestShape
  | AuthoringRecordManifestShape
  | GateAttributionShape
  | PhaseFileReconciliationShape
  | PlanApprovalRecordShape
  | SpecApprovalRecordShape
  | GateRequestShape
  | BriefRequestShape
  | BriefRecordShape
  | GateReportShape
  | BriefReportShape
  | HandDecisionAnswerShape
  | SpecHandDecisionAnswerShape
  | PlanHandDecisionAnswerShape
  | DecisionRecordManifestShape
  | ReviewRecordManifestShape
  | RevisionRecordManifestShape
  | CostLedgerShape
  | CodeReviewShape
  | CodeReviewAnswerShape
  | ComplianceReviewAnswerShape
  | ArchitectureRequestShape
  | ArchitectureReportShape
  | PlanAuditRequestShape
  | MessageLineShape
  | AcceptanceRequestShape
  | ArtifactStatusShape
  | PlanOverviewShape
  | PlanLintShape
  | FindingListShape
  | FirstReadingShape
  | InteractiveHandoffShape
  | InteractiveSessionShape
  | ReviewStopShape
  | RunListShape
  | DecideVerdictsShape
  | PhaxPlanExtractionShape
  | PhaxConfigShape
  | ModelResolutionShape,
  "pre-schema" | "0.19.0" | "0.23.0" | "0.27.0" | "0.31.0" | "0.44.0" | "0.45.0" | Current<FormatId>
> = true;
void shapeIds;
const eachShapeId: [
  Equals<RegistryShape, "pre-schema" | "0.17.0" | Current<"registry">>,
  Equals<
    RunStatusShape,
    "pre-schema" | "0.17.0" | "0.26.0" | "0.33.0" | "0.47.0" | Current<"run-status">
  >,
  Equals<PhaseStatusShape, "pre-schema" | "0.17.0" | "0.20.0" | "0.26.0" | Current<"phase-status">>,
  Equals<
    PhaxPlanShape,
    | "pre-schema"
    | "0.17.0"
    | "0.26.0"
    | "0.28.0"
    | "0.32.0"
    | "0.33.0"
    | "0.38.0"
    | Current<"phax-plan">
  >,
  Equals<ComplianceReviewShape, "pre-schema" | "0.17.0" | "0.32.0" | Current<"compliance-review">>,
  Equals<PlanApprovalsShape, "pre-schema" | Current<"plan-approvals">>,
  Equals<SpecApprovalsShape, "pre-schema" | Current<"spec-approvals">>,
  Equals<
    SpecDocumentShape,
    "pre-schema" | "0.17.0" | "0.25.0" | "0.27.0" | Current<"spec-document">
  >,
  Equals<
    PlanDocumentShape,
    | "pre-schema"
    | "0.17.0"
    | "0.20.0"
    | "0.25.0"
    | "0.26.0"
    | "0.28.0"
    | "0.32.0"
    | "0.33.0"
    | "0.38.0"
    | Current<"plan-document">
  >,
  Equals<
    PhaseRecordManifestShape,
    | "pre-schema"
    | "0.17.0"
    | "0.26.0"
    | "0.30.0"
    | "0.33.0"
    | "0.34.0"
    | "0.43.0"
    | Current<"phase-record-manifest">
  >,
  Equals<
    AuthoringRecordManifestShape,
    "pre-schema" | "0.17.0" | "0.23.0" | "0.30.0" | "0.45.0" | Current<"authoring-record-manifest">
  >,
  Equals<
    GateAttributionShape,
    | "pre-schema"
    | "0.17.0"
    | "0.20.0"
    | "0.21.0"
    | "0.26.0"
    | "0.31.0"
    | "0.33.0"
    | "0.43.0"
    | "0.45.0"
    | Current<"gate-attribution">
  >,
  Equals<
    PhaseFileReconciliationShape,
    "pre-schema" | "0.17.0" | "0.26.0" | Current<"phase-file-reconciliation">
  >,
  Equals<PlanApprovalRecordShape, "0.19.0" | "0.25.0" | Current<"plan-approval-record">>,
  Equals<SpecApprovalRecordShape, "0.19.0" | Current<"spec-approval-record">>,
  Equals<GateRequestShape, Current<"gate-request">>,
] = [
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
];
void eachShapeId;

/** The value a parse function's success carries. */
type Value<P extends (input: unknown) => unknown> =
  ReturnType<P> extends infer R ? (R extends { ok: true; value: infer V } ? V : never) : never;

/** The value a parse function's success carries for one shape. */
type ShapeValue<P extends (input: unknown) => unknown, S extends string> =
  ReturnType<P> extends infer R
    ? R extends { ok: true; shape: S; value: infer V }
      ? V
      : never
    : never;

// Each parse function's success value is the frozen type or phax's type
const parseValues: [
  Equals<Value<typeof parseRegistry>, FrozenRegistry | FrozenRegistryV0_17_0 | PhaxRegistryFile>,
  Equals<
    Value<typeof parseRunStatus>,
    | FrozenRunStatus
    | FrozenRunStatusV0_17_0
    | FrozenRunStatusV0_26_0
    | FrozenRunStatusV0_33_0
    | FrozenRunStatusV0_47_0
    | PhaxRunStatusFile
  >,
  Equals<
    Value<typeof parsePhaseStatus>,
    | FrozenPhaseStatus
    | FrozenPhaseStatusV0_17_0
    | FrozenPhaseStatusV0_20_0
    | FrozenPhaseStatusV0_26_0
    | PhaxPhaseStatusFile
  >,
  Equals<
    Value<typeof parsePhaxPlan>,
    | FrozenPhaxPlan
    | FrozenPhaxPlanV0_17_0
    | FrozenPhaxPlanV0_26_0
    | FrozenPhaxPlanV0_32_0
    | FrozenPhaxPlanV0_33_0
    | FrozenPhaxPlanV0_38_0
    | PhaxPhaxPlanFile
  >,
  Equals<
    Value<typeof parseComplianceReview>,
    | FrozenComplianceReview
    | FrozenComplianceReviewV0_17_0
    | FrozenComplianceReviewV0_32_0
    | PhaxComplianceReviewFile
  >,
  Equals<Value<typeof parsePlanApprovals>, FrozenPlanApprovals | ApprovalRecordFile>,
  Equals<Value<typeof parseSpecApprovals>, FrozenSpecApprovals | SpecApprovalRecordFile>,
  Equals<
    Value<typeof parseSpecDocument>,
    | FrozenSpecDocument
    | FrozenSpecDocumentV0_17_0
    | FrozenSpecDocumentV0_25_0
    | PhaxSpecDocumentFile
  >,
  Equals<
    Value<typeof parsePlanDocument>,
    | FrozenPlanDocument
    | FrozenPlanDocumentV0_17_0
    | FrozenPlanDocumentV0_20_0
    | FrozenPlanDocumentV0_25_0
    | FrozenPlanDocumentV0_26_0
    | FrozenPlanDocumentV0_28_0
    | FrozenPlanDocumentV0_32_0
    | FrozenPlanDocumentV0_33_0
    | FrozenPlanDocumentV0_38_0
    | PhaxPlanDocumentFile
  >,
  Equals<
    Value<typeof parsePhaseRecordManifest>,
    | FrozenPhaseRecordManifest
    | FrozenPhaseRecordManifestV0_17_0
    | FrozenPhaseRecordManifestV0_26_0
    | FrozenPhaseRecordManifestV0_30_0
    | FrozenPhaseRecordManifestV0_33_0
    | FrozenPhaseRecordManifestV0_34_0
    | FrozenPhaseRecordManifestV0_43_0
    | RunRecordManifestFile
  >,
  Equals<
    Value<typeof parseAuthoringRecordManifest>,
    | FrozenAuthoringRecordManifest
    | FrozenAuthoringRecordManifestV0_17_0
    | FrozenAuthoringRecordManifestV0_23_0
    | FrozenAuthoringRecordManifestV0_30_0
    | FrozenAuthoringRecordManifestV0_45_0
    | PhaxAuthoringRecordManifestFile
  >,
  Equals<
    Value<typeof parseGateAttribution>,
    | FrozenGateAttribution
    | FrozenGateAttributionV0_17_0
    | FrozenGateAttributionV0_20_0
    | FrozenGateAttributionV0_21_0
    | FrozenGateAttributionV0_26_0
    | FrozenGateAttributionV0_31_0
    | FrozenGateAttributionV0_33_0
    | FrozenGateAttributionV0_43_0
    | FrozenGateAttributionV0_45_0
    | PhaxGateAttributionFile
  >,
  Equals<
    Value<typeof parsePhaseFileReconciliation>,
    | FrozenPhaseFileReconciliation
    | FrozenPhaseFileReconciliationV0_17_0
    | FrozenPhaseFileReconciliationV0_26_0
    | PhaxPhaseFileReconciliationFile
  >,
  Equals<
    Value<typeof parsePlanApprovalRecord>,
    FrozenPlanApprovalRecordV0_19_0 | FrozenPlanApprovalRecordV0_25_0 | PhaxPlanRecordFile
  >,
  Equals<
    Value<typeof parseSpecApprovalRecord>,
    FrozenSpecApprovalRecordV0_19_0 | PhaxSpecRecordFile
  >,
  Equals<Value<typeof parseGateRequest>, PhaxGateRequestFile>,
] = [
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
];
void parseValues;

// Each shape carries its own type: the frozen module's for pre-schema, phax's
// for the current shape
const shapeValues: [
  Equals<ShapeValue<typeof parseRegistry, "pre-schema">, FrozenRegistry>,
  Equals<ShapeValue<typeof parseRegistry, Current<"registry">>, PhaxRegistryFile>,
] = [true, true];
void shapeValues;

// The package re-exports each frozen module's type under its own name
const frozenTypes: [
  Equals<RegistryPreSchema, FrozenRegistry>,
  Equals<RunStatusPreSchema, FrozenRunStatus>,
  Equals<PhaseStatusPreSchema, FrozenPhaseStatus>,
  Equals<PhaxPlanPreSchema, FrozenPhaxPlan>,
  Equals<ComplianceReviewPreSchema, FrozenComplianceReview>,
  Equals<PlanApprovalsPreSchema, FrozenPlanApprovals>,
  Equals<SpecApprovalsPreSchema, FrozenSpecApprovals>,
  Equals<SpecDocumentPreSchema, FrozenSpecDocument>,
  Equals<PlanDocumentPreSchema, FrozenPlanDocument>,
  Equals<PhaseRecordManifestPreSchema, FrozenPhaseRecordManifest>,
  Equals<AuthoringRecordManifestPreSchema, FrozenAuthoringRecordManifest>,
  Equals<GateAttributionPreSchema, FrozenGateAttribution>,
  Equals<PhaseFileReconciliationPreSchema, FrozenPhaseFileReconciliation>,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true];
void frozenTypes;

// A document older than the surface summary lifts each element's summary as
// Unknown: the package never invents one.
type PhaxSpecDocumentWithUnknownSummary = Omit<PhaxSpecDocument, "surface"> & {
  readonly surface: ReadonlyArray<
    Omit<PhaxSpecDocument["surface"][number], "summary"> & { readonly summary: string | Unknown }
  >;
};

// A phase an older phax extracted holds `Unknown` test lines, and an older
// plan's run names no gate profile.
type PhaxPlanPhaseWithUnknownLines = Omit<PhaxPhaxPlan["phases"][number], "testLines"> & {
  readonly testLines: PhaxPhaxPlan["phases"][number]["testLines"] | Unknown;
};
interface PhaxPlanLiftedWithUnknownLines {
  readonly run: Omit<PhaxPhaxPlan["run"], "gateProfile">;
  readonly phases: readonly [PhaxPlanPhaseWithUnknownLines, ...PhaxPlanPhaseWithUnknownLines[]];
}

// A review an older phax wrote holds `Unknown` ledgers, and one before 0.40.0
// an `Unknown` id on each finding.
type PhaxComplianceFindingWithUnknownId = Omit<
  PhaxPersistedComplianceReview["perPhase"][number]["findings"][number],
  "id"
> & {
  readonly id:
    | PhaxPersistedComplianceReview["perPhase"][number]["findings"][number]["id"]
    | Unknown;
};
type PhaxComplianceReviewWithUnknownLedgers = Omit<
  PhaxPersistedComplianceReview,
  "unplannedChanges" | "unmetPromises" | "perPhase"
> & {
  readonly unplannedChanges: PhaxPersistedComplianceReview["unplannedChanges"] | Unknown;
  readonly unmetPromises: PhaxPersistedComplianceReview["unmetPromises"] | Unknown;
  readonly perPhase: readonly (Omit<
    PhaxPersistedComplianceReview["perPhase"][number],
    "findings"
  > & { readonly findings: readonly PhaxComplianceFindingWithUnknownId[] })[];
};
type PhaxCodeFindingWithUnknownId = Omit<PhaxPersistedCodeReview["findings"][number], "id"> & {
  readonly id: PhaxPersistedCodeReview["findings"][number]["id"] | Unknown;
};

// Each Latest type is phax's in-memory type: no version, no $schema
const latestTypes: [
  Equals<LatestRegistry, PhaxRegistry>,
  // A run status older than the recorded finish has an `Unknown` one, and one older than the
  // recorded mode and priority has `Unknown` ones too.
  Equals<
    LatestRunStatus,
    | PhaxRunStatus
    | (Omit<PhaxRunStatus, "finish"> & { readonly finish: Unknown })
    | (Omit<PhaxRunStatus, "security" | "providerPriority" | "finish"> & {
        readonly security: Unknown;
        readonly providerPriority: Unknown;
        readonly finish: Unknown;
      })
  >,
  Equals<
    LatestPhaseStatus,
    PhaxPhaseStatus | (Omit<PhaxPhaseStatus, "base"> & { readonly base: Unknown })
  >,
  // An older phax-plan is never mapped onto the latest: none recorded a gate profile.
  Equals<LatestPhaxPlan, PhaxPhaxPlan>,
  Equals<LiftedPhaxPlan, PhaxPlanLiftedWithUnknownLines>,
  Equals<LatestComplianceReview, PhaxComplianceReviewWithUnknownLedgers>,
  Equals<LatestPlanApprovals, PhaxPlanApprovals>,
  Equals<LatestSpecApprovals, PhaxSpecApprovals>,
  Equals<LatestSpecDocument, PhaxSpecDocumentWithUnknownSummary>,
  // An older plan document is never mapped onto the latest: none recorded a gate profile.
  Equals<LatestPlanDocument, PhaxPlanDocument>,
  Equals<LatestPhaseRecordManifest, PhaxRunRecordManifest>,
  Equals<LatestAuthoringRecordManifest, PhaxAuthoringRecordManifest>,
  Equals<LatestGateAttribution, PhaxGateAttribution>,
  Equals<LatestPhaseFileReconciliation, PhaxPhaseFileReconciliation>,
  Equals<LatestPlanApprovalRecord, PhaxPlanRecord>,
  Equals<LatestSpecApprovalRecord, PhaxSpecRecord>,
  Equals<LatestGateRequest, PhaxGateRequest>,
] = [
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
];
void latestTypes;

// A format born with $schema: its record is phax's own type, both ways, and
// its in-memory value carries no $schema
declare const packagePlanRecord: PlanApprovalRecord;
declare const packageSpecRecord: SpecApprovalRecord;
const planRecordToPhax: PhaxPlanRecordFile = packagePlanRecord;
const specRecordToPhax: PhaxSpecRecordFile = packageSpecRecord;
void planRecordToPhax;
void specRecordToPhax;
const recordUpgrades: [
  Equals<
    Parameters<typeof toLatestPlanApprovalRecord>,
    [value: FrozenPlanApprovalRecordV0_19_0 | FrozenPlanApprovalRecordV0_25_0 | PhaxPlanRecordFile]
  >,
  Equals<
    Parameters<typeof toLatestSpecApprovalRecord>,
    [value: FrozenSpecApprovalRecordV0_19_0 | PhaxSpecRecordFile]
  >,
] = [true, true];
void recordUpgrades;
// A 0.19.0 record is its frozen module's type, and always upgrades with an approver
const approvalRecordsV0_19_0AreFrozen: [
  Equals<PlanApprovalRecordV0_19_0, FrozenPlanApprovalRecordV0_19_0>,
  Equals<SpecApprovalRecordV0_19_0, FrozenSpecApprovalRecordV0_19_0>,
] = [true, true];
void approvalRecordsV0_19_0AreFrozen;
declare const planRecordV0_19_0: PlanApprovalRecordV0_19_0;
declare const specRecordV0_19_0: SpecApprovalRecordV0_19_0;
const approverAlwaysPresent: [
  Equals<ReturnType<typeof toLatestPlanApprovalRecord>["approvedBy"], PhaxPlanRecord["approvedBy"]>,
  Equals<ReturnType<typeof toLatestSpecApprovalRecord>["approvedBy"], PhaxSpecRecord["approvedBy"]>,
] = [true, true];
void approverAlwaysPresent;
void toLatestPlanApprovalRecord(planRecordV0_19_0).approvedBy;
void toLatestSpecApprovalRecord(specRecordV0_19_0).approvedBy;
declare const latestPlanRecord: LatestPlanApprovalRecord;
// @ts-expect-error: the in-memory plan approval record carries no $schema
void latestPlanRecord.$schema;
declare const latestSpecRecord: LatestSpecApprovalRecord;
// @ts-expect-error: the in-memory spec approval record carries no $schema
void latestSpecRecord.$schema;

// The gate request is born with $schema too: phax's own type, both ways, and
// its in-memory value carries no $schema
const gateRequestIsPhax: Equals<GateRequest, PhaxGateRequestFile> = true;
void gateRequestIsPhax;
const gateRequestUpgrade: Equals<
  Parameters<typeof toLatestGateRequest>,
  [value: PhaxGateRequestFile]
> = true;
void gateRequestUpgrade;
declare const latestGateRequest: LatestGateRequest;
// @ts-expect-error: the in-memory gate request carries no $schema
void latestGateRequest.$schema;
if (document.ok && document.format === "gate-request") {
  const exact: Equals<typeof document.value, PhaxGateRequestFile> = true;
  const requestShape: Equals<typeof document.shape, Current<"gate-request">> = true;
  void exact;
  void requestShape;
}

// The two brief formats phax writes are born with $schema: phax's own types,
// both ways, and in-memory values without a top-level $schema. The request has
// one current shape; the record also reads its frozen 0.20.0 shape
const briefTypes: [
  Equals<BriefRequest, PhaxBriefRequestFile>,
  Equals<BriefRecord, PhaxBriefRecordFile>,
  Equals<BriefRequestShape, Current<"brief-request">>,
  Equals<BriefRecordShape, "0.20.0" | Current<"brief-record">>,
  Equals<Value<typeof parseBriefRequest>, PhaxBriefRequestFile>,
  Equals<Value<typeof parseBriefRecord>, FrozenBriefRecordV0_20_0 | PhaxBriefRecordFile>,
  Equals<LatestBriefRequest, PhaxBriefRequest>,
  Equals<LatestBriefRecord, PhaxBriefRecord>,
  Equals<Parameters<typeof toLatestBriefRequest>, [value: PhaxBriefRequestFile]>,
  Equals<
    Parameters<typeof toLatestBriefRecord>,
    [value: FrozenBriefRecordV0_20_0 | PhaxBriefRecordFile]
  >,
  Equals<BriefRecordV0_20_0, FrozenBriefRecordV0_20_0>,
] = [true, true, true, true, true, true, true, true, true, true, true];
void briefTypes;
declare const latestBriefRequest: LatestBriefRequest;
// @ts-expect-error: the in-memory brief request carries no $schema
void latestBriefRequest.$schema;
declare const latestBriefRecord: LatestBriefRecord;
// @ts-expect-error: the in-memory brief record carries no top-level $schema
void latestBriefRecord.$schema;
// The current brief record upgrades to the latest value.
declare const phaxBriefRecord: PhaxBriefRecordFile;
const upgradedBriefRecord: LatestBriefRecord = toLatestBriefRecord(phaxBriefRecord);
void upgradedBriefRecord;
if (document.ok && document.format === "brief-record") {
  const recordShape: Equals<typeof document.shape, "0.20.0" | Current<"brief-record">> = true;
  void recordShape;
  if (document.shape === CURRENT_SHAPES["brief-record"]) {
    const exact: Equals<typeof document.value, PhaxBriefRecordFile> = true;
    void exact;
  }
}

// The two reports are born with $schema: phax's own types, both ways, one
// current shape each, and in-memory values without $schema. The location,
// guide and finding they share are phax's own types too
const reportTypes: [
  Equals<GateReport, PhaxGateReportFile>,
  Equals<BriefReport, PhaxBriefReportFile>,
  Equals<GateReportShape, Current<"gate-report">>,
  Equals<BriefReportShape, Current<"brief-report">>,
  Equals<Value<typeof parseGateReport>, PhaxGateReportFile>,
  Equals<Value<typeof parseBriefReport>, PhaxBriefReportFile>,
  Equals<LatestGateReport, PhaxGateReport>,
  Equals<LatestBriefReport, PhaxBriefReport>,
  Equals<Parameters<typeof toLatestGateReport>, [value: PhaxGateReportFile]>,
  Equals<Parameters<typeof toLatestBriefReport>, [value: PhaxBriefReportFile]>,
  Equals<ReportLocation, PhaxReportLocation>,
  Equals<ReportGuide, PhaxReportGuide>,
  Equals<ReportFinding, PhaxGateFinding>,
  Equals<Exclude<keyof PhaxBriefFinding, "due">, keyof ReportFinding>,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true, true];
void reportTypes;
declare const briefFinding: PhaxBriefFinding;
// A brief finding is a report finding plus `due`
const briefFindingIsReportFinding: ReportFinding = briefFinding;
void briefFindingIsReportFinding;
declare const latestGateReport: LatestGateReport;
// @ts-expect-error: the in-memory gate report carries no $schema
void latestGateReport.$schema;
declare const latestBriefReport: LatestBriefReport;
// @ts-expect-error: the in-memory brief report carries no $schema
void latestBriefReport.$schema;
// The retired hand decision answer is frozen at 0.25.0: its frozen root union
// is its one current shape, and its in-memory value is that union without
// $schema. The two answers that replace it are born at 0.32.0 with $schema:
// phax's own types, one current shape each, in-memory values without $schema
const handAnswerTypes: [
  Equals<HandDecisionAnswer, FrozenHandDecisionAnswerV0_25_0>,
  Equals<HandDecisionAnswerShape, Current<"hand-decision-answer">>,
  Equals<Value<typeof parseHandDecisionAnswer>, FrozenHandDecisionAnswerV0_25_0>,
  Equals<LatestHandDecisionAnswer, PhaxSpecHandDecisionAnswer | PhaxPlanHandDecisionAnswer>,
  Equals<Parameters<typeof toLatestHandDecisionAnswer>, [value: FrozenHandDecisionAnswerV0_25_0]>,
  Equals<SpecHandDecisionAnswer, PhaxSpecHandDecisionAnswerFile>,
  Equals<PlanHandDecisionAnswer, PhaxPlanHandDecisionAnswerFile>,
  Equals<SpecHandDecisionAnswerShape, Current<"spec-hand-decision-answer">>,
  Equals<PlanHandDecisionAnswerShape, Current<"plan-hand-decision-answer">>,
  Equals<Value<typeof parseSpecHandDecisionAnswer>, PhaxSpecHandDecisionAnswerFile>,
  Equals<Value<typeof parsePlanHandDecisionAnswer>, PhaxPlanHandDecisionAnswerFile>,
  Equals<LatestSpecHandDecisionAnswer, PhaxSpecHandDecisionAnswer>,
  Equals<LatestPlanHandDecisionAnswer, PhaxPlanHandDecisionAnswer>,
  Equals<
    Parameters<typeof toLatestSpecHandDecisionAnswer>,
    [value: PhaxSpecHandDecisionAnswerFile]
  >,
  Equals<
    Parameters<typeof toLatestPlanHandDecisionAnswer>,
    [value: PhaxPlanHandDecisionAnswerFile]
  >,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true];
void handAnswerTypes;
declare const latestSpecHandAnswer: LatestSpecHandDecisionAnswer;
// @ts-expect-error: the in-memory spec hand decision answer carries no $schema
void latestSpecHandAnswer.$schema;
declare const latestHandAnswer: LatestHandDecisionAnswer;
// @ts-expect-error: the in-memory hand decision answer carries no $schema
void latestHandAnswer.$schema;
if (document.ok && document.format === "hand-decision-answer") {
  const exact: Equals<typeof document.value, FrozenHandDecisionAnswerV0_25_0> = true;
  const answerShape: Equals<typeof document.shape, Current<"hand-decision-answer">> = true;
  void exact;
  void answerShape;
}
// The decision record manifest is born with $schema too: phax's own types,
// one current shape, and an in-memory value without $schema
const decisionManifestTypes: [
  Equals<DecisionRecordManifest, PhaxDecisionRecordManifestFile>,
  Equals<
    DecisionRecordManifestShape,
    "0.25.0" | "0.28.0" | "0.30.0" | "0.34.0" | Current<"decision-record-manifest">
  >,
  Equals<
    Value<typeof parseDecisionRecordManifest>,
    | FrozenDecisionRecordManifestV0_25_0
    | FrozenDecisionRecordManifestV0_28_0
    | FrozenDecisionRecordManifestV0_30_0
    | FrozenDecisionRecordManifestV0_34_0
    | PhaxDecisionRecordManifestFile
  >,
  Equals<LatestDecisionRecordManifest, PhaxDecisionRecordManifest>,
  Equals<
    Parameters<typeof toLatestDecisionRecordManifest>,
    [
      value:
        | PhaxDecisionRecordManifestFile
        | FrozenDecisionRecordManifestV0_25_0
        | FrozenDecisionRecordManifestV0_28_0
        | FrozenDecisionRecordManifestV0_30_0
        | FrozenDecisionRecordManifestV0_34_0,
    ]
  >,
  Equals<DecisionRecordManifestV0_25_0, FrozenDecisionRecordManifestV0_25_0>,
  Equals<DecisionRecordManifestV0_28_0, FrozenDecisionRecordManifestV0_28_0>,
  Equals<DecisionRecordManifestV0_30_0, FrozenDecisionRecordManifestV0_30_0>,
  Equals<DecisionRecordManifestV0_34_0, FrozenDecisionRecordManifestV0_34_0>,
] = [true, true, true, true, true, true, true, true, true];
void decisionManifestTypes;
declare const latestDecisionManifest: LatestDecisionRecordManifest;
// @ts-expect-error: the in-memory decision record manifest carries no $schema
void latestDecisionManifest.$schema;
if (document.ok && document.format === "decision-record-manifest") {
  const exact: Equals<
    typeof document.value,
    | FrozenDecisionRecordManifestV0_25_0
    | FrozenDecisionRecordManifestV0_28_0
    | FrozenDecisionRecordManifestV0_30_0
    | FrozenDecisionRecordManifestV0_34_0
    | PhaxDecisionRecordManifestFile
  > = true;
  void exact;
}
// The review record manifest is born with $schema too: phax's own types, the
// frozen 0.29.0 shape it was born with, the current shape, and an in-memory
// value without $schema whose routing is null when not recorded
const reviewManifestTypes: [
  Equals<ReviewRecordManifest, PhaxReviewRecordManifestFile>,
  Equals<ReviewRecordManifestShape, "0.29.0" | "0.45.0" | Current<"review-record-manifest">>,
  Equals<
    Value<typeof parseReviewRecordManifest>,
    | FrozenReviewRecordManifestV0_29_0
    | FrozenReviewRecordManifestV0_45_0
    | PhaxReviewRecordManifestFile
  >,
  Equals<LatestReviewRecordManifest, PhaxReviewRecordManifest>,
  Equals<
    Parameters<typeof toLatestReviewRecordManifest>,
    [
      value:
        | FrozenReviewRecordManifestV0_29_0
        | FrozenReviewRecordManifestV0_45_0
        | PhaxReviewRecordManifestFile,
    ]
  >,
  Equals<ReviewRecordManifestV0_29_0, FrozenReviewRecordManifestV0_29_0>,
  Equals<ReviewRecordManifestV0_45_0, FrozenReviewRecordManifestV0_45_0>,
] = [true, true, true, true, true, true, true];
void reviewManifestTypes;
declare const latestReviewManifest: LatestReviewRecordManifest;
// @ts-expect-error: the in-memory review record manifest carries no $schema
void latestReviewManifest.$schema;
declare const reviewV0_29_0: ReviewRecordManifestV0_29_0;
const upgradedReviewV0_29_0 = toLatestReviewRecordManifest(reviewV0_29_0);
const reviewRoutingMayBeUnrecorded: Equals<
  typeof upgradedReviewV0_29_0.routing,
  RoutingRecord | null
> = true;
void reviewRoutingMayBeUnrecorded;
// …a code-review entry of a shape older than the doctrine reads as not recorded, never a guessed
// source, and a compliance-review entry, which follows no doctrine, has no such field
const codeReviewDoctrineMayBeUnrecorded: Equals<
  Extract<LatestReviewRecordManifest, { readonly review: "code-review" }>["doctrine"],
  readonly CodeReviewDoctrineSource[] | null
> = true;
void codeReviewDoctrineMayBeUnrecorded;
const complianceReviewNamesNoDoctrine: Equals<
  "doctrine" extends keyof Extract<
    LatestReviewRecordManifest,
    { readonly review: "compliance-review" }
  >
    ? true
    : false,
  false
> = true;
void complianceReviewNamesNoDoctrine;
// A decision record names its sources as the other sessions' records do, and a frozen shape lifts to them
const decisionDoctrineIsSessionDoctrine: Equals<
  DecisionRecordManifest["doctrine"],
  readonly SessionDoctrineSource[]
> = true;
void decisionDoctrineIsSessionDoctrine;
if (document.ok && document.format === "review-record-manifest") {
  const exact: Equals<
    typeof document.value,
    | FrozenReviewRecordManifestV0_29_0
    | FrozenReviewRecordManifestV0_45_0
    | PhaxReviewRecordManifestFile
  > = true;
  void exact;
}
// The revision record manifest is born with $schema too: the frozen 0.38.0
// shape it was born with, the frozen 0.45.0 shape, the current shape, and an in-memory
// value without $schema whose routing and doctrine are null when not recorded
const revisionManifestTypes: [
  Equals<RevisionRecordManifest, PhaxRevisionRecordManifestFile>,
  Equals<RevisionRecordManifestShape, "0.38.0" | "0.45.0" | Current<"revision-record-manifest">>,
  Equals<
    Value<typeof parseRevisionRecordManifest>,
    | FrozenRevisionRecordManifestV0_38_0
    | FrozenRevisionRecordManifestV0_45_0
    | PhaxRevisionRecordManifestFile
  >,
  Equals<LatestRevisionRecordManifest, PhaxRevisionRecordManifest>,
  Equals<
    Parameters<typeof toLatestRevisionRecordManifest>,
    [
      value:
        | FrozenRevisionRecordManifestV0_38_0
        | FrozenRevisionRecordManifestV0_45_0
        | PhaxRevisionRecordManifestFile,
    ]
  >,
  Equals<RevisionRecordManifestV0_38_0, FrozenRevisionRecordManifestV0_38_0>,
  Equals<RevisionRecordManifestV0_45_0, FrozenRevisionRecordManifestV0_45_0>,
] = [true, true, true, true, true, true, true];
void revisionManifestTypes;
declare const latestRevisionManifest: LatestRevisionRecordManifest;
// @ts-expect-error: the in-memory revision record manifest carries no $schema
void latestRevisionManifest.$schema;
declare const revisionV0_38_0: RevisionRecordManifestV0_38_0;
const upgradedRevisionV0_38_0 = toLatestRevisionRecordManifest(revisionV0_38_0);
const revisionRoutingMayBeUnrecorded: Equals<
  typeof upgradedRevisionV0_38_0.routing,
  RoutingRecord | null
> = true;
void revisionRoutingMayBeUnrecorded;
const revisionDoctrineMayBeUnrecorded: Equals<
  typeof upgradedRevisionV0_38_0.doctrine,
  readonly SessionDoctrineSource[] | null
> = true;
void revisionDoctrineMayBeUnrecorded;
if (document.ok && document.format === "revision-record-manifest") {
  const exact: Equals<
    typeof document.value,
    | FrozenRevisionRecordManifestV0_38_0
    | FrozenRevisionRecordManifestV0_45_0
    | PhaxRevisionRecordManifestFile
  > = true;
  void exact;
}
// The finding fate record manifest is born with $schema too, and sits outside the
// record manifest union: one current shape, and an in-memory value without $schema.
const findingFateManifestTypes: [
  Equals<FindingFateRecordManifest, PhaxFindingFateRecordManifestFile>,
  Equals<FindingFateRecordManifestShape, Current<"finding-fate-record-manifest">>,
  Equals<Value<typeof parseFindingFateRecordManifest>, PhaxFindingFateRecordManifestFile>,
  Equals<LatestFindingFateRecordManifest, PhaxFindingFateRecordManifest>,
  Equals<
    Parameters<typeof toLatestFindingFateRecordManifest>,
    [value: PhaxFindingFateRecordManifestFile]
  >,
] = [true, true, true, true, true];
void findingFateManifestTypes;
declare const latestFindingFateManifest: LatestFindingFateRecordManifest;
// @ts-expect-error: the in-memory finding fate record manifest carries no $schema
void latestFindingFateManifest.$schema;
if (document.ok && document.format === "finding-fate-record-manifest") {
  const exact: Equals<typeof document.value, PhaxFindingFateRecordManifestFile> = true;
  void exact;
}
// The phase handoff and the handoff findings are born with $schema at the opened
// release: phax's own file types, one current shape each, in-memory values
// without $schema.
const phaseHandoffTypes: [
  Equals<PhaseHandoff, PhaxPhaseHandoffFile>,
  Equals<PhaseHandoffShape, Current<"phase-handoff">>,
  Equals<Value<typeof parsePhaseHandoff>, PhaxPhaseHandoffFile>,
  Equals<LatestPhaseHandoff, PhaxPhaseHandoff>,
  Equals<Parameters<typeof toLatestPhaseHandoff>, [value: PhaxPhaseHandoffFile]>,
  Equals<HandoffFindings, PhaxHandoffFindingsFile>,
  Equals<HandoffFindingsShape, Current<"handoff-findings">>,
  Equals<Value<typeof parseHandoffFindings>, PhaxHandoffFindingsFile>,
  Equals<LatestHandoffFindings, PhaxHandoffFindings>,
  Equals<Parameters<typeof toLatestHandoffFindings>, [value: PhaxHandoffFindingsFile]>,
] = [true, true, true, true, true, true, true, true, true, true];
void phaseHandoffTypes;
declare const latestPhaseHandoff: LatestPhaseHandoff;
// @ts-expect-error: the in-memory phase handoff carries no $schema
void latestPhaseHandoff.$schema;
declare const latestHandoffFindings: LatestHandoffFindings;
// @ts-expect-error: the in-memory handoff findings carry no $schema
void latestHandoffFindings.$schema;
if (document.ok && document.format === "phase-handoff") {
  const exact: Equals<typeof document.value, PhaxPhaseHandoffFile> = true;
  void exact;
}
if (document.ok && document.format === "handoff-findings") {
  const exact: Equals<typeof document.value, PhaxHandoffFindingsFile> = true;
  void exact;
}
// The code review session phax wrote before $schema: its frozen module's type
// as the pre-schema shape, phax's own file type as the current one, and an
// in-memory value with neither $schema nor version.
const codeReviewSessionTypes: [
  Equals<CodeReviewSession, PhaxCodeReviewSessionFile>,
  Equals<CodeReviewSessionPreSchema, FrozenCodeReviewSession>,
  Equals<CodeReviewSessionShape, "pre-schema" | Current<"code-review-session">>,
  Equals<ShapeValue<typeof parseCodeReviewSession, "pre-schema">, FrozenCodeReviewSession>,
  Equals<
    ShapeValue<typeof parseCodeReviewSession, Current<"code-review-session">>,
    PhaxCodeReviewSessionFile
  >,
  Equals<LatestCodeReviewSession, PhaxCodeReviewSession>,
  Equals<
    Parameters<typeof toLatestCodeReviewSession>,
    [value: FrozenCodeReviewSession | PhaxCodeReviewSessionFile]
  >,
] = [true, true, true, true, true, true, true];
void codeReviewSessionTypes;
declare const latestCodeReviewSession: LatestCodeReviewSession;
// @ts-expect-error: the in-memory code review session carries no $schema
void latestCodeReviewSession.$schema;
// @ts-expect-error: the in-memory code review session carries no version
void latestCodeReviewSession.version;
if (document.ok && document.format === "code-review-session") {
  const exact: Equals<typeof document.value, FrozenCodeReviewSession | PhaxCodeReviewSessionFile> =
    true;
  void exact;
}
// The publication record phax wrote before $schema: its frozen module's type
// as the pre-schema shape, phax's own file type as the current one, and an
// in-memory value with neither $schema nor version.
const publicationTypes: [
  Equals<Publication, PhaxPublicationFile>,
  Equals<PublicationPreSchema, FrozenPublication>,
  Equals<PublicationShape, "pre-schema" | Current<"publication">>,
  Equals<ShapeValue<typeof parsePublication, "pre-schema">, FrozenPublication>,
  Equals<ShapeValue<typeof parsePublication, Current<"publication">>, PhaxPublicationFile>,
  Equals<LatestPublication, PhaxPublication>,
  Equals<Parameters<typeof toLatestPublication>, [value: FrozenPublication | PhaxPublicationFile]>,
] = [true, true, true, true, true, true, true];
void publicationTypes;
declare const latestPublication: LatestPublication;
// @ts-expect-error: the in-memory publication record carries no $schema
void latestPublication.$schema;
// @ts-expect-error: the in-memory publication record carries no version
void latestPublication.version;
if (document.ok && document.format === "publication") {
  const exact: Equals<typeof document.value, FrozenPublication | PhaxPublicationFile> = true;
  void exact;
}
// The agent binding phax wrote before $schema: its frozen module's type as the
// pre-schema shape, phax's own file type as the current one, and an in-memory
// value with neither $schema nor version.
const agentBindingTypes: [
  Equals<AgentBinding, PhaxAgentBindingFile>,
  Equals<AgentBindingPreSchema, FrozenAgentBinding>,
  Equals<AgentBindingShape, "pre-schema" | Current<"agent-binding">>,
  Equals<ShapeValue<typeof parseAgentBinding, "pre-schema">, FrozenAgentBinding>,
  Equals<ShapeValue<typeof parseAgentBinding, Current<"agent-binding">>, PhaxAgentBindingFile>,
  Equals<LatestAgentBinding, PhaxAgentBinding>,
  Equals<
    Parameters<typeof toLatestAgentBinding>,
    [value: FrozenAgentBinding | PhaxAgentBindingFile]
  >,
] = [true, true, true, true, true, true, true];
void agentBindingTypes;
declare const latestAgentBinding: LatestAgentBinding;
// @ts-expect-error: the in-memory agent binding carries no $schema
void latestAgentBinding.$schema;
// @ts-expect-error: the in-memory agent binding carries no version
void latestAgentBinding.version;
if (document.ok && document.format === "agent-binding") {
  const exact: Equals<typeof document.value, FrozenAgentBinding | PhaxAgentBindingFile> = true;
  void exact;
}
// The model resolution phax wrote with no schema: its frozen module's type (with and
// without route) as the pre-schema shape, the frozen 0.47.0 module's type as its released
// shape, phax's own file type as the current one, and an in-memory value without $schema
// whose route is Unknown where none was recorded.
const modelResolutionTypes: [
  Equals<ModelResolution, PhaxModelResolutionFile>,
  Equals<ModelResolutionPreSchema, FrozenModelResolution>,
  Equals<ModelResolutionV0_47_0, FrozenModelResolutionV0_47_0>,
  Equals<ModelResolutionShape, "pre-schema" | "0.47.0" | Current<"model-resolution">>,
  Equals<ShapeValue<typeof parseModelResolution, "pre-schema">, FrozenModelResolution>,
  Equals<ShapeValue<typeof parseModelResolution, "0.47.0">, FrozenModelResolutionV0_47_0>,
  Equals<
    ShapeValue<typeof parseModelResolution, Current<"model-resolution">>,
    PhaxModelResolutionFile
  >,
  Equals<LatestModelResolution["route"], PhaxModelResolution["route"] | Unknown>,
  Equals<Omit<LatestModelResolution, "route">, Omit<PhaxModelResolution, "route">>,
  Equals<
    Parameters<typeof toLatestModelResolution>,
    [value: FrozenModelResolution | FrozenModelResolutionV0_47_0 | PhaxModelResolutionFile]
  >,
] = [true, true, true, true, true, true, true, true, true, true];
void modelResolutionTypes;
declare const latestModelResolution: LatestModelResolution;
// @ts-expect-error: the in-memory model resolution carries no $schema
void latestModelResolution.$schema;
// @ts-expect-error: the latest model resolution keeps no tier of the retired tier scale
void latestModelResolution.normalizedTier;
if (document.ok && document.format === "model-resolution") {
  const exact: Equals<
    typeof document.value,
    FrozenModelResolution | FrozenModelResolutionV0_47_0 | PhaxModelResolutionFile
  > = true;
  void exact;
}
// The global file reconciliation phax wrote with no version: its frozen module's type (both
// unversioned shapes) as the pre-schema shape, phax's own file type as the current one, and
// an in-memory value without $schema in which every entry carries reviewCorrectedInPhases.
const globalFileReconciliationTypes: [
  Equals<GlobalFileReconciliation, PhaxGlobalFileReconciliationFile>,
  Equals<GlobalFileReconciliationPreSchema, FrozenGlobalFileReconciliation>,
  Equals<GlobalFileReconciliationShape, "pre-schema" | Current<"global-file-reconciliation">>,
  Equals<
    ShapeValue<typeof parseGlobalFileReconciliation, "pre-schema">,
    FrozenGlobalFileReconciliation
  >,
  Equals<
    ShapeValue<typeof parseGlobalFileReconciliation, Current<"global-file-reconciliation">>,
    PhaxGlobalFileReconciliationFile
  >,
  Equals<LatestGlobalFileReconciliation, PhaxGlobalFileReconciliation>,
  Equals<
    LatestGlobalFileReconciliation["files"][number]["reviewCorrectedInPhases"],
    ReadonlyArray<string>
  >,
  Equals<
    Parameters<typeof toLatestGlobalFileReconciliation>,
    [value: FrozenGlobalFileReconciliation | PhaxGlobalFileReconciliationFile]
  >,
] = [true, true, true, true, true, true, true, true];
void globalFileReconciliationTypes;
declare const latestGlobalFileReconciliation: LatestGlobalFileReconciliation;
// @ts-expect-error: the in-memory global file reconciliation carries no $schema
void latestGlobalFileReconciliation.$schema;
if (document.ok && document.format === "global-file-reconciliation") {
  const exact: Equals<
    typeof document.value,
    FrozenGlobalFileReconciliation | PhaxGlobalFileReconciliationFile
  > = true;
  void exact;
}
// The config snapshot phax wrote before $schema: its frozen module's type as
// the pre-schema shape, phax's own file type as the current one, and an
// in-memory value with neither $schema nor version, its layers any JSON.
const configSnapshotTypes: [
  Equals<ConfigSnapshot, PhaxConfigSnapshotFile>,
  Equals<ConfigSnapshotPreSchema, FrozenConfigSnapshot>,
  Equals<ConfigSnapshotShape, "pre-schema" | Current<"config-snapshot">>,
  Equals<ShapeValue<typeof parseConfigSnapshot, "pre-schema">, FrozenConfigSnapshot>,
  Equals<
    ShapeValue<typeof parseConfigSnapshot, Current<"config-snapshot">>,
    PhaxConfigSnapshotFile
  >,
  Equals<LatestConfigSnapshot, PhaxConfigSnapshot>,
  Equals<
    Parameters<typeof toLatestConfigSnapshot>,
    [value: FrozenConfigSnapshot | PhaxConfigSnapshotFile]
  >,
] = [true, true, true, true, true, true, true];
void configSnapshotTypes;
declare const latestConfigSnapshot: LatestConfigSnapshot;
// @ts-expect-error: the in-memory config snapshot carries no $schema
void latestConfigSnapshot.$schema;
// @ts-expect-error: the in-memory config snapshot carries no version
void latestConfigSnapshot.version;
if (document.ok && document.format === "config-snapshot") {
  const exact: Equals<typeof document.value, FrozenConfigSnapshot | PhaxConfigSnapshotFile> = true;
  void exact;
}
// The security posture phax wrote before $schema: its frozen module's union of
// versions 1 to 5 as the pre-schema shape, phax's own file type as the current
// one, and a latest value with neither $schema nor version, where each fact an
// older version did not record may be Unknown.
const securityPostureTypes: [
  Equals<SecurityPosture, PhaxSecurityPostureFile>,
  Equals<SecurityPosturePreSchema, FrozenSecurityPosture>,
  Equals<SecurityPostureShape, "pre-schema" | Current<"security-posture">>,
  Equals<ShapeValue<typeof parseSecurityPosture, "pre-schema">, FrozenSecurityPosture>,
  Equals<
    ShapeValue<typeof parseSecurityPosture, Current<"security-posture">>,
    PhaxSecurityPostureFile
  >,
  Equals<FrozenSecurityPosture["version"], 1 | 2 | 3 | 4 | 5>,
  Equals<
    Parameters<typeof toLatestSecurityPosture>,
    [value: FrozenSecurityPosture | PhaxSecurityPostureFile]
  >,
  Equals<LatestSecurityPosture["stop"], PhaxSecurityPostureValue["stop"] | Unknown>,
  Equals<LatestSecurityPosture["mode"], PhaxSecurityPostureValue["mode"]>,
] = [true, true, true, true, true, true, true, true, true];
void securityPostureTypes;
// A current posture's value is a latest posture: the upgrade only widens.
declare const currentSecurityPosture: PhaxSecurityPostureValue;
const currentAsLatest: LatestSecurityPosture = currentSecurityPosture;
void currentAsLatest;
declare const latestSecurityPosture: LatestSecurityPosture;
// @ts-expect-error: the latest security posture carries no $schema
void latestSecurityPosture.$schema;
// @ts-expect-error: the latest security posture carries no version
void latestSecurityPosture.version;
if (document.ok && document.format === "security-posture") {
  const exact: Equals<typeof document.value, FrozenSecurityPosture | PhaxSecurityPostureFile> =
    true;
  void exact;
}
// The adjust-plan session phax wrote before $schema: its frozen module's type
// as the pre-schema shape, phax's own file type as the current one, and an
// in-memory value with neither $schema nor version.
const adjustPlanSessionTypes: [
  Equals<AdjustPlanSession, PhaxAdjustPlanSessionFile>,
  Equals<AdjustPlanSessionPreSchema, FrozenAdjustPlanSession>,
  Equals<AdjustPlanSessionShape, "pre-schema" | Current<"adjust-plan-session">>,
  Equals<ShapeValue<typeof parseAdjustPlanSession, "pre-schema">, FrozenAdjustPlanSession>,
  Equals<
    ShapeValue<typeof parseAdjustPlanSession, Current<"adjust-plan-session">>,
    PhaxAdjustPlanSessionFile
  >,
  Equals<LatestAdjustPlanSession, PhaxAdjustPlanSession>,
  Equals<
    Parameters<typeof toLatestAdjustPlanSession>,
    [value: FrozenAdjustPlanSession | PhaxAdjustPlanSessionFile]
  >,
] = [true, true, true, true, true, true, true];
void adjustPlanSessionTypes;
declare const latestAdjustPlanSession: LatestAdjustPlanSession;
// @ts-expect-error: the in-memory adjust-plan session carries no $schema
void latestAdjustPlanSession.$schema;
// @ts-expect-error: the in-memory adjust-plan session carries no version
void latestAdjustPlanSession.version;
if (document.ok && document.format === "adjust-plan-session") {
  const exact: Equals<typeof document.value, FrozenAdjustPlanSession | PhaxAdjustPlanSessionFile> =
    true;
  void exact;
}
// The phax.json phax 0.47 read before $schema: its frozen module's type as the
// pre-schema shape, the frozen 0.48.0 and 0.51.0 modules' types as the 0.48.0
// and 0.51.0 shapes, phax's own file type as the current one, and the
// configuration value with neither $schema nor version.
const phaxConfigTypes: [
  Equals<PhaxConfig, PhaxConfigFileValue>,
  Equals<PhaxConfigPreSchema, FrozenPhaxConfig>,
  Equals<PhaxConfigV0_48_0, FrozenPhaxConfigV0_48_0>,
  Equals<PhaxConfigV0_51_0, FrozenPhaxConfigV0_51_0>,
  Equals<PhaxConfigShape, "pre-schema" | "0.48.0" | "0.51.0" | Current<"phax-config">>,
  Equals<ShapeValue<typeof parsePhaxConfig, "pre-schema">, FrozenPhaxConfig>,
  Equals<ShapeValue<typeof parsePhaxConfig, "0.48.0">, FrozenPhaxConfigV0_48_0>,
  Equals<ShapeValue<typeof parsePhaxConfig, "0.51.0">, FrozenPhaxConfigV0_51_0>,
  Equals<ShapeValue<typeof parsePhaxConfig, Current<"phax-config">>, PhaxConfigFileValue>,
  Equals<LatestPhaxConfig, PhaxConfigValue>,
  Equals<
    Parameters<typeof toLatestPhaxConfig>,
    [
      value:
        | FrozenPhaxConfig
        | FrozenPhaxConfigV0_48_0
        | FrozenPhaxConfigV0_51_0
        | PhaxConfigFileValue,
    ]
  >,
  // The configuration value carries neither $schema nor version
  Equals<"$schema" extends keyof LatestPhaxConfig ? true : false, false>,
  Equals<"version" extends keyof LatestPhaxConfig ? true : false, false>,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true];
void phaxConfigTypes;
if (document.ok && document.format === "phax-config") {
  const exact: Equals<
    typeof document.value,
    FrozenPhaxConfig | FrozenPhaxConfigV0_48_0 | FrozenPhaxConfigV0_51_0 | PhaxConfigFileValue
  > = true;
  void exact;
}
// The user overlay phax 0.47 read before $schema: its frozen module's type as the
// pre-schema shape, phax's own file type as the current one, and the overlay value
// with neither $schema nor version.
const phaxUserOverlayTypes: [
  Equals<PhaxUserOverlay, PhaxUserOverlayFileValue>,
  Equals<PhaxUserOverlayPreSchema, FrozenPhaxUserOverlay>,
  Equals<PhaxUserOverlayShape, "pre-schema" | Current<"phax-user-overlay">>,
  Equals<ShapeValue<typeof parsePhaxUserOverlay, "pre-schema">, FrozenPhaxUserOverlay>,
  Equals<
    ShapeValue<typeof parsePhaxUserOverlay, Current<"phax-user-overlay">>,
    PhaxUserOverlayFileValue
  >,
  Equals<LatestPhaxUserOverlay, PhaxUserOverlayValue>,
  Equals<
    Parameters<typeof toLatestPhaxUserOverlay>,
    [value: FrozenPhaxUserOverlay | PhaxUserOverlayFileValue]
  >,
  // The overlay value carries neither $schema nor version
  Equals<"$schema" extends keyof LatestPhaxUserOverlay ? true : false, false>,
  Equals<"version" extends keyof LatestPhaxUserOverlay ? true : false, false>,
] = [true, true, true, true, true, true, true, true, true];
void phaxUserOverlayTypes;
if (document.ok && document.format === "phax-user-overlay") {
  const exact: Equals<typeof document.value, FrozenPhaxUserOverlay | PhaxUserOverlayFileValue> =
    true;
  void exact;
}
// The task phax do runs and the request phax records beside it are born with
// $schema: phax's own file types as their current shapes, the request's frozen
// 0.51.0 module's type as its one release, in-memory values without $schema.
const doTypes: [
  Equals<DoTask, PhaxDoTaskFile>,
  Equals<DoTaskShape, Current<"do-task">>,
  Equals<Value<typeof parseDoTask>, PhaxDoTaskFile>,
  Equals<LatestDoTask, Omit<PhaxDoTaskFile, "$schema">>,
  Equals<Parameters<typeof toLatestDoTask>, [value: PhaxDoTaskFile]>,
  Equals<DoRequest, PhaxDoRequestFile>,
  Equals<DoRequestV0_51_0, FrozenDoRequestV0_51_0>,
  Equals<DoRequestShape, "0.51.0" | Current<"do-request">>,
  Equals<ShapeValue<typeof parseDoRequest, "0.51.0">, FrozenDoRequestV0_51_0>,
  Equals<ShapeValue<typeof parseDoRequest, Current<"do-request">>, PhaxDoRequestFile>,
  Equals<LatestDoRequest, Omit<PhaxDoRequestFile, "$schema">>,
  Equals<Parameters<typeof toLatestDoRequest>, [value: FrozenDoRequestV0_51_0 | PhaxDoRequestFile]>,
  // The in-memory task and task request carry no $schema
  Equals<"$schema" extends keyof LatestDoTask ? true : false, false>,
  Equals<"$schema" extends keyof LatestDoRequest ? true : false, false>,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true, true];
void doTypes;
if (document.ok && document.format === "do-task") {
  const exact: Equals<typeof document.value, PhaxDoTaskFile> = true;
  void exact;
}
if (document.ok && document.format === "do-request") {
  const exact: Equals<typeof document.value, FrozenDoRequestV0_51_0 | PhaxDoRequestFile> = true;
  void exact;
}
// The decide verdicts file is born with $schema: phax's own types, both ways,
// one current shape, and an in-memory value without $schema
const decideVerdictsTypes: [
  Equals<DecideVerdicts, PhaxDecideVerdictsFile>,
  Equals<DecideVerdictsShape, Current<"decide-verdicts">>,
  Equals<Value<typeof parseDecideVerdicts>, PhaxDecideVerdictsFile>,
  Equals<LatestDecideVerdicts, PhaxDecideVerdicts>,
  Equals<Parameters<typeof toLatestDecideVerdicts>, [value: PhaxDecideVerdictsFile]>,
] = [true, true, true, true, true];
void decideVerdictsTypes;
declare const latestDecideVerdicts: LatestDecideVerdicts;
// @ts-expect-error: the in-memory decide verdicts carry no $schema
void latestDecideVerdicts.$schema;
if (document.ok && document.format === "decide-verdicts") {
  const exact: Equals<typeof document.value, PhaxDecideVerdictsFile> = true;
  void exact;
}
// The cost ledger is born with $schema too: phax's own types, one current
// shape, and an in-memory value without $schema
const costLedgerTypes: [
  Equals<CostLedger, PhaxCostLedgerFile>,
  Equals<CostLedgerShape, "0.25.0" | "0.26.0" | Current<"cost-ledger">>,
  Equals<
    Value<typeof parseCostLedger>,
    FrozenCostLedgerV0_25_0 | FrozenCostLedgerV0_26_0 | PhaxCostLedgerFile
  >,
  Equals<LatestCostLedger, PhaxCostLedger>,
  Equals<
    Parameters<typeof toLatestCostLedger>,
    [value: PhaxCostLedgerFile | FrozenCostLedgerV0_25_0 | FrozenCostLedgerV0_26_0]
  >,
  Equals<CostLedgerV0_25_0, FrozenCostLedgerV0_25_0>,
  Equals<CostLedgerV0_26_0, FrozenCostLedgerV0_26_0>,
] = [true, true, true, true, true, true, true];
void costLedgerTypes;
declare const latestCostLedger: LatestCostLedger;
// @ts-expect-error: the in-memory cost ledger carries no $schema
void latestCostLedger.$schema;
if (document.ok && document.format === "cost-ledger") {
  const exact: Equals<
    typeof document.value,
    FrozenCostLedgerV0_25_0 | FrozenCostLedgerV0_26_0 | PhaxCostLedgerFile
  > = true;
  const ledgerShape: Equals<typeof document.shape, "0.25.0" | "0.26.0" | Current<"cost-ledger">> =
    true;
  void exact;
  void ledgerShape;
}
// The code review is born with $schema too: phax's own types, a current shape
// whose findings carry an id, and an in-memory value without $schema, with an
// `Unknown` id on the findings of an older shape
const codeReviewTypes: [
  Equals<CodeReview, PhaxCodeReviewFile>,
  Equals<CodeReviewShape, "0.29.0" | "0.32.0" | Current<"code-review">>,
  Equals<
    Value<typeof parseCodeReview>,
    FrozenCodeReviewV0_29_0 | FrozenCodeReviewV0_32_0 | PhaxCodeReviewFile
  >,
  Equals<LatestCodeReview, { readonly findings: readonly PhaxCodeFindingWithUnknownId[] }>,
  Equals<
    Parameters<typeof toLatestCodeReview>,
    [value: PhaxCodeReviewFile | FrozenCodeReviewV0_32_0 | FrozenCodeReviewV0_29_0]
  >,
  Equals<CodeReviewV0_29_0, FrozenCodeReviewV0_29_0>,
  Equals<CodeReviewV0_32_0, FrozenCodeReviewV0_32_0>,
] = [true, true, true, true, true, true, true];
void codeReviewTypes;
declare const latestCodeReview: LatestCodeReview;
// @ts-expect-error: the in-memory code review carries no $schema
void latestCodeReview.$schema;
if (document.ok && document.format === "code-review") {
  const exact: Equals<
    typeof document.value,
    FrozenCodeReviewV0_29_0 | FrozenCodeReviewV0_32_0 | PhaxCodeReviewFile
  > = true;
  void exact;
}
// The code review and compliance review answers are born at the opened release
// with $schema: phax's own answer types, one current shape each, in-memory
// values without $schema
const reviewAnswerTypes: [
  Equals<CodeReviewAnswer, PhaxCodeReviewAnswer>,
  Equals<CodeReviewAnswerShape, Current<"code-review-answer">>,
  Equals<Value<typeof parseCodeReviewAnswer>, PhaxCodeReviewAnswer>,
  Equals<LatestCodeReviewAnswer, PhaxCodeReview>,
  Equals<Parameters<typeof toLatestCodeReviewAnswer>, [value: PhaxCodeReviewAnswer]>,
  Equals<ComplianceReviewAnswer, PhaxComplianceReviewAnswer>,
  Equals<ComplianceReviewAnswerShape, Current<"compliance-review-answer">>,
  Equals<Value<typeof parseComplianceReviewAnswer>, PhaxComplianceReviewAnswer>,
  Equals<LatestComplianceReviewAnswer, PhaxComplianceReview>,
  Equals<Parameters<typeof toLatestComplianceReviewAnswer>, [value: PhaxComplianceReviewAnswer]>,
] = [true, true, true, true, true, true, true, true, true, true];
void reviewAnswerTypes;
declare const latestCodeReviewAnswer: LatestCodeReviewAnswer;
// @ts-expect-error: the in-memory code review answer carries no $schema
void latestCodeReviewAnswer.$schema;
// The plan extraction answer is born at 0.32.0 with $schema: phax's own file
// type, one current shape, and an in-memory value without $schema
const planExtractionTypes: [
  Equals<PhaxPlanExtraction, PhaxPlanExtractionFile>,
  Equals<PhaxPlanExtractionShape, "0.32.0" | "0.33.0" | Current<"phax-plan-extraction">>,
  Equals<
    Value<typeof parsePhaxPlanExtraction>,
    FrozenPhaxPlanExtractionV0_32_0 | FrozenPhaxPlanExtractionV0_33_0 | PhaxPlanExtractionFile
  >,
  Equals<LatestPhaxPlanExtraction, Omit<PhaxPlanExtractionFile, "$schema">>,
  Equals<
    Parameters<typeof toLatestPhaxPlanExtraction>,
    [
      value:
        | FrozenPhaxPlanExtractionV0_32_0
        | FrozenPhaxPlanExtractionV0_33_0
        | PhaxPlanExtractionFile,
    ]
  >,
  Equals<PhaxPlanExtractionV0_32_0, FrozenPhaxPlanExtractionV0_32_0>,
  Equals<PhaxPlanExtractionV0_33_0, FrozenPhaxPlanExtractionV0_33_0>,
] = [true, true, true, true, true, true, true];
void planExtractionTypes;
declare const latestPhaxPlanExtraction: LatestPhaxPlanExtraction;
// @ts-expect-error: the in-memory plan extraction carries no $schema
void latestPhaxPlanExtraction.$schema;
// The architecture request and report are born with $schema: phax's own file
// types, one current shape each, and in-memory values without $schema
const architectureTypes: [
  Equals<ArchitectureRequest, PhaxArchitectureRequestFile>,
  Equals<ArchitectureReport, PhaxArchitectureReportFile>,
  Equals<ArchitectureRequestShape, Current<"architecture-request">>,
  Equals<ArchitectureReportShape, Current<"architecture-report">>,
  Equals<Value<typeof parseArchitectureRequest>, PhaxArchitectureRequestFile>,
  Equals<Value<typeof parseArchitectureReport>, PhaxArchitectureReportFile>,
  Equals<LatestArchitectureRequest, Omit<PhaxArchitectureRequestFile, "$schema">>,
  Equals<LatestArchitectureReport, Omit<PhaxArchitectureReportFile, "$schema">>,
  Equals<Parameters<typeof toLatestArchitectureRequest>, [value: PhaxArchitectureRequestFile]>,
  Equals<Parameters<typeof toLatestArchitectureReport>, [value: PhaxArchitectureReportFile]>,
] = [true, true, true, true, true, true, true, true, true, true];
void architectureTypes;
declare const latestArchitectureReport: LatestArchitectureReport;
// @ts-expect-error: the in-memory architecture report carries no $schema
void latestArchitectureReport.$schema;
// The plan audit request and report are born with $schema too: phax's own file
// types, one current shape each, and in-memory values without $schema
const planAuditTypes: [
  Equals<PlanAuditRequest, PhaxPlanAuditRequestFile>,
  Equals<PlanAuditReport, PhaxPlanAuditReportFile>,
  Equals<PlanAuditRequestShape, Current<"plan-audit-request">>,
  Equals<PlanAuditReportShape, Current<"plan-audit-report">>,
  Equals<Value<typeof parsePlanAuditRequest>, PhaxPlanAuditRequestFile>,
  Equals<Value<typeof parsePlanAuditReport>, PhaxPlanAuditReportFile>,
  Equals<LatestPlanAuditRequest, Omit<PhaxPlanAuditRequestFile, "$schema">>,
  Equals<LatestPlanAuditReport, Omit<PhaxPlanAuditReportFile, "$schema">>,
  Equals<Parameters<typeof toLatestPlanAuditRequest>, [value: PhaxPlanAuditRequestFile]>,
  Equals<Parameters<typeof toLatestPlanAuditReport>, [value: PhaxPlanAuditReportFile]>,
  // The in-memory request and report carry no $schema
  Equals<"$schema" extends keyof LatestPlanAuditRequest ? true : false, false>,
  Equals<"$schema" extends keyof LatestPlanAuditReport ? true : false, false>,
] = [true, true, true, true, true, true, true, true, true, true, true, true];
void planAuditTypes;
// The message line is born with $schema too: phax's own file type, one current
// shape, and an in-memory value without $schema that `kind` still tells apart
const messageLineTypes: [
  Equals<MessageLine, PhaxMessageLineFile>,
  Equals<MessageLineShape, Current<"message-line">>,
  Equals<Value<typeof parseMessageLine>, PhaxMessageLineFile>,
  Equals<Parameters<typeof toLatestMessageLine>, [value: PhaxMessageLineFile]>,
  Equals<"$schema" extends keyof LatestMessageLine ? true : false, false>,
  Equals<LatestMessageLine["kind"], "note" | "written" | "error" | "refused" | "defect">,
  Equals<
    keyof Extract<LatestMessageLine, { readonly kind: "error" }>,
    "kind" | "error" | "exit" | "fields" | "next" | "written"
  >,
] = [true, true, true, true, true, true, true];
void messageLineTypes;
// The acceptance request is born with $schema too: phax's own file type, an
// in-memory value without $schema, and one parse function that also reads the
// oracle request it replaced, frozen at 0.26.0
const acceptanceRequestTypes: [
  Equals<AcceptanceRequest, PhaxAcceptanceRequestFile>,
  Equals<AcceptanceRequestShape, Current<"acceptance-request"> | Current<"oracle-request">>,
  Equals<
    Value<typeof parseAcceptanceRequest>,
    PhaxAcceptanceRequestFile | FrozenOracleRequestV0_26_0
  >,
  Equals<ShapeValue<typeof parseAcceptanceRequest, "0.26.0">, FrozenOracleRequestV0_26_0>,
  Equals<
    ShapeValue<typeof parseAcceptanceRequest, Current<"acceptance-request">>,
    PhaxAcceptanceRequestFile
  >,
  Equals<LatestAcceptanceRequest, PhaxAcceptanceRequest>,
  Equals<
    Parameters<typeof toLatestAcceptanceRequest>,
    [value: PhaxAcceptanceRequestFile | FrozenOracleRequestV0_26_0]
  >,
] = [true, true, true, true, true, true, true];
void acceptanceRequestTypes;
declare const latestAcceptanceRequest: LatestAcceptanceRequest;
// @ts-expect-error: the in-memory acceptance request carries no $schema
void latestAcceptanceRequest.$schema;
// The four documents of a declared interactive stop are born with $schema
// too: phax's own file types, one current shape each, and an in-memory value
// without $schema
const interactiveTypes: [
  Equals<FirstReading, PhaxFirstReadingFile>,
  Equals<FirstReadingShape, "0.26.0" | Current<"first-reading">>,
  Equals<Value<typeof parseFirstReading>, FrozenFirstReadingV0_26_0 | PhaxFirstReadingFile>,
  Equals<LatestFirstReading, PhaxFirstReading>,
  Equals<
    Parameters<typeof toLatestFirstReading>,
    [value: PhaxFirstReadingFile | FrozenFirstReadingV0_26_0]
  >,
  Equals<FirstReadingV0_26_0, FrozenFirstReadingV0_26_0>,
  Equals<InteractiveHandoff, PhaxInteractiveHandoffFile>,
  Equals<InteractiveHandoffShape, "0.26.0" | Current<"interactive-handoff">>,
  Equals<
    Value<typeof parseInteractiveHandoff>,
    FrozenInteractiveHandoffV0_26_0 | PhaxInteractiveHandoffFile
  >,
  Equals<LatestInteractiveHandoff, PhaxInteractiveHandoff>,
  Equals<
    Parameters<typeof toLatestInteractiveHandoff>,
    [value: PhaxInteractiveHandoffFile | FrozenInteractiveHandoffV0_26_0]
  >,
  Equals<InteractiveHandoffV0_26_0, FrozenInteractiveHandoffV0_26_0>,
  Equals<InteractiveSession, PhaxInteractiveSessionFile>,
  Equals<InteractiveSessionShape, "0.26.0" | Current<"interactive-session">>,
  Equals<
    Value<typeof parseInteractiveSession>,
    FrozenInteractiveSessionV0_26_0 | PhaxInteractiveSessionFile
  >,
  Equals<LatestInteractiveSession, PhaxInteractiveSession>,
  Equals<
    Parameters<typeof toLatestInteractiveSession>,
    [value: PhaxInteractiveSessionFile | FrozenInteractiveSessionV0_26_0]
  >,
  Equals<InteractiveSessionV0_26_0, FrozenInteractiveSessionV0_26_0>,
  Equals<ReviewStop, PhaxReviewStopFile>,
  Equals<ReviewStopShape, "0.26.0" | Current<"review-stop">>,
  Equals<Value<typeof parseReviewStop>, FrozenReviewStopV0_26_0 | PhaxReviewStopFile>,
  Equals<LatestReviewStop, PhaxReviewStop>,
  Equals<
    Parameters<typeof toLatestReviewStop>,
    [value: PhaxReviewStopFile | FrozenReviewStopV0_26_0]
  >,
  Equals<ReviewStopV0_26_0, FrozenReviewStopV0_26_0>,
  Equals<RunList, PhaxRunListFile>,
  Equals<RunListShape, "0.26.0" | "0.30.0" | Current<"run-list">>,
  Equals<Value<typeof parseRunList>, FrozenRunListV0_26_0 | FrozenRunListV0_30_0 | PhaxRunListFile>,
  Equals<LatestRunList, PhaxRunList>,
  Equals<
    Parameters<typeof toLatestRunList>,
    [value: PhaxRunListFile | FrozenRunListV0_30_0 | FrozenRunListV0_26_0]
  >,
  Equals<RunListV0_26_0, FrozenRunListV0_26_0>,
  Equals<RunListV0_30_0, FrozenRunListV0_30_0>,
] = [
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
];
void interactiveTypes;
// The artifact status, plan overview and plan lint are born with $schema at
// 0.34.0, and the finding list at 0.40.0: phax's own file types, and an
// in-memory value without $schema. Each also reads its frozen releases, none
// of which carries `next`, and lifts them under a type of its own. The
// overview and the lint report are the types the use cases build, held equal
// to the published documents without the next steps the command adds.
const commandAnswerTypes: [
  Equals<ArtifactStatus, PhaxArtifactStatusFile>,
  Equals<ArtifactStatusShape, "0.34.0" | Current<"artifact-status">>,
  Equals<Value<typeof parseArtifactStatus>, FrozenArtifactStatusV0_34_0 | PhaxArtifactStatusFile>,
  Equals<LatestArtifactStatus, PhaxArtifactStatusDocument>,
  Equals<
    Parameters<typeof toLatestArtifactStatus>,
    [value: PhaxArtifactStatusFile | FrozenArtifactStatusV0_34_0]
  >,
  Equals<ArtifactStatusV0_34_0, FrozenArtifactStatusV0_34_0>,
  Equals<PlanOverview, PhaxPlanOverviewFile>,
  Equals<PlanOverviewShape, "0.34.0" | Current<"plan-overview">>,
  Equals<Value<typeof parsePlanOverview>, FrozenPlanOverviewV0_34_0 | PhaxPlanOverviewFile>,
  Equals<LatestPlanOverview, PhaxPlanOverviewDocument>,
  Equals<
    Parameters<typeof toLatestPlanOverview>,
    [value: PhaxPlanOverviewFile | FrozenPlanOverviewV0_34_0]
  >,
  Equals<PlanOverviewV0_34_0, FrozenPlanOverviewV0_34_0>,
  Equals<Omit<PhaxPlanOverviewDocument, "next">, PhaxPlanOverview>,
  Equals<PlanLint, PhaxPlanLintFile>,
  Equals<PlanLintShape, "0.34.0" | "0.43.0" | Current<"plan-lint">>,
  Equals<
    Value<typeof parsePlanLint>,
    FrozenPlanLintV0_34_0 | FrozenPlanLintV0_43_0 | PhaxPlanLintFile
  >,
  Equals<LatestPlanLint, PhaxPlanLintDocument>,
  Equals<
    Parameters<typeof toLatestPlanLint>,
    [value: PhaxPlanLintFile | FrozenPlanLintV0_34_0 | FrozenPlanLintV0_43_0]
  >,
  Equals<PlanLintV0_34_0, FrozenPlanLintV0_34_0>,
  Equals<PlanLintV0_43_0, FrozenPlanLintV0_43_0>,
  Equals<Omit<PhaxPlanLintDocument, "next">, PhaxLintReport>,
  Equals<FindingList, PhaxFindingListFile>,
  Equals<FindingListShape, "0.40.0" | "0.44.0" | Current<"finding-list">>,
  Equals<
    Value<typeof parseFindingList>,
    FrozenFindingListV0_40_0 | FrozenFindingListV0_44_0 | PhaxFindingListFile
  >,
  Equals<LatestFindingList, PhaxFindingListDocument>,
  Equals<
    Parameters<typeof toLatestFindingList>,
    [value: PhaxFindingListFile | FrozenFindingListV0_40_0 | FrozenFindingListV0_44_0]
  >,
  Equals<FindingListV0_40_0, FrozenFindingListV0_40_0>,
  Equals<FindingListV0_44_0, FrozenFindingListV0_44_0>,
] = [
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
];
void commandAnswerTypes;
declare const latestPlanLint: LatestPlanLint;
// @ts-expect-error: the in-memory plan lint carries no $schema
void latestPlanLint.$schema;

declare const latestReviewStop: LatestReviewStop;
// @ts-expect-error: the in-memory review stop carries no $schema
void latestReviewStop.$schema;
if (document.ok && document.format === "gate-report") {
  const exact: Equals<typeof document.value, PhaxGateReportFile> = true;
  const reportShape: Equals<typeof document.shape, Current<"gate-report">> = true;
  void exact;
  void reportShape;
}

declare const latestRegistry: LatestRegistry;
// @ts-expect-error: the latest registry carries no version
void latestRegistry.version;
// @ts-expect-error: the in-memory registry carries no $schema
void latestRegistry.$schema;
declare const latestRunStatus: LatestRunStatus;
// @ts-expect-error: the latest run status carries no version
void latestRunStatus.version;
// @ts-expect-error: the in-memory run status carries no $schema
void latestRunStatus.$schema;
declare const latestPhaseStatus: LatestPhaseStatus;
// @ts-expect-error: the latest phase status carries no version
void latestPhaseStatus.version;
// @ts-expect-error: the in-memory phase status carries no $schema
void latestPhaseStatus.$schema;
declare const latest: LatestPhaseRecordManifest;
// @ts-expect-error: the latest manifest carries no version
void latest.version;
// @ts-expect-error: the in-memory phase record manifest carries no $schema
void latest.$schema;
declare const latestAuthoring: LatestAuthoringRecordManifest;
// @ts-expect-error: the latest authoring manifest carries no version
void latestAuthoring.version;
// @ts-expect-error: the in-memory authoring record manifest carries no $schema
void latestAuthoring.$schema;
declare const latestPlan: LatestPhaxPlan;
// @ts-expect-error: the latest phax-plan carries no version
void latestPlan.version;
// @ts-expect-error: the in-memory phax-plan carries no $schema
void latestPlan.$schema;
// @ts-expect-error: the latest phax-plan has no place for run.backend
void latestPlan.run.backend;
declare const latestPlanApprovals: LatestPlanApprovals;
// @ts-expect-error: the latest plan approvals ledger carries no version
void latestPlanApprovals.version;
// @ts-expect-error: the in-memory plan approvals ledger carries no $schema
void latestPlanApprovals.$schema;
declare const latestSpecApprovals: LatestSpecApprovals;
// @ts-expect-error: the latest spec approvals ledger carries no version
void latestSpecApprovals.version;
// @ts-expect-error: the in-memory spec approvals ledger carries no $schema
void latestSpecApprovals.$schema;
declare const latestSpecDocument: LatestSpecDocument;
// @ts-expect-error: the latest spec document carries no version
void latestSpecDocument.version;
// @ts-expect-error: the in-memory spec document carries no $schema
void latestSpecDocument.$schema;
declare const latestPlanDocument: LatestPlanDocument;
// @ts-expect-error: the latest plan document carries no version
void latestPlanDocument.version;
// @ts-expect-error: the in-memory plan document carries no $schema
void latestPlanDocument.$schema;
declare const latestReview: LatestComplianceReview;
// @ts-expect-error: the latest compliance review carries no version
void latestReview.version;
// @ts-expect-error: the in-memory compliance review carries no $schema
void latestReview.$schema;
declare const latestAttribution: LatestGateAttribution;
// @ts-expect-error: the in-memory gate attribution carries no $schema
void latestAttribution.$schema;
declare const latestReconciliation: LatestPhaseFileReconciliation;
// @ts-expect-error: the in-memory file reconciliation carries no $schema
void latestReconciliation.$schema;

// Each toLatest takes phax's own type and the frozen pre-schema type
declare const phaxRunStatus: PhaxRunStatusFile;
declare const phaxPhaxPlan: PhaxPhaxPlanFile;
declare const phaxSpecDocument: PhaxSpecDocumentFile;
declare const phaxReconciliation: PhaxPhaseFileReconciliationFile;
const upgradedRunStatus: LatestRunStatus = toLatestRunStatus(phaxRunStatus);
const upgradedPhaxPlan: LatestPhaxPlan = toLatestPhaxPlan(phaxPhaxPlan);
const upgradedSpecDocument: LatestSpecDocument = toLatestSpecDocument(phaxSpecDocument);
const upgradedReconciliation: LatestPhaseFileReconciliation =
  toLatestPhaseFileReconciliation(phaxReconciliation);
void upgradedRunStatus;
void upgradedPhaxPlan;
void upgradedSpecDocument;
void upgradedReconciliation;
declare const frozenRunStatus: FrozenRunStatus;
declare const frozenPhaxPlan: FrozenPhaxPlan;
declare const frozenSpecDocument: FrozenSpecDocument;
declare const frozenReconciliation: FrozenPhaseFileReconciliation;
declare const frozenPhaseRecordManifest: FrozenPhaseRecordManifest;
const upgradedFrozenRunStatus: LatestRunStatus = toLatestRunStatus(frozenRunStatus);
const upgradedFrozenPhaxPlan: LiftedPhaxPlan = toLatestPhaxPlan(frozenPhaxPlan);
const upgradedFrozenSpecDocument: LatestSpecDocument = toLatestSpecDocument(frozenSpecDocument);
const upgradedFrozenReconciliation: LatestPhaseFileReconciliation =
  toLatestPhaseFileReconciliation(frozenReconciliation);
const upgradedFrozenManifest: LatestPhaseRecordManifest =
  toLatestPhaseRecordManifest(frozenPhaseRecordManifest);
void upgradedFrozenRunStatus;
void upgradedFrozenPhaxPlan;
void upgradedFrozenSpecDocument;
void upgradedFrozenReconciliation;
void upgradedFrozenManifest;
const toLatestParameters: [
  Equals<
    Parameters<typeof toLatestRegistry>,
    [value: FrozenRegistry | FrozenRegistryV0_17_0 | PhaxRegistryFile]
  >,
  Equals<
    Parameters<typeof toLatestRunStatus>,
    [
      value:
        | FrozenRunStatus
        | FrozenRunStatusV0_17_0
        | FrozenRunStatusV0_26_0
        | FrozenRunStatusV0_33_0
        | FrozenRunStatusV0_47_0
        | PhaxRunStatusFile,
    ]
  >,
  Equals<
    Parameters<typeof toLatestPhaseStatus>,
    [
      value:
        | FrozenPhaseStatus
        | FrozenPhaseStatusV0_17_0
        | FrozenPhaseStatusV0_20_0
        | FrozenPhaseStatusV0_26_0
        | PhaxPhaseStatusFile,
    ]
  >,
  Equals<
    Parameters<typeof toLatestPhaxPlan>,
    [
      value:
        | FrozenPhaxPlan
        | FrozenPhaxPlanV0_17_0
        | FrozenPhaxPlanV0_26_0
        | FrozenPhaxPlanV0_32_0
        | FrozenPhaxPlanV0_33_0
        | FrozenPhaxPlanV0_38_0
        | PhaxPhaxPlanFile,
    ]
  >,
  Equals<
    Parameters<typeof toLatestComplianceReview>,
    [
      value:
        | FrozenComplianceReview
        | FrozenComplianceReviewV0_17_0
        | FrozenComplianceReviewV0_32_0
        | PhaxComplianceReviewFile,
    ]
  >,
  Equals<
    Parameters<typeof toLatestPlanApprovals>,
    [value: FrozenPlanApprovals | ApprovalRecordFile]
  >,
  Equals<
    Parameters<typeof toLatestSpecApprovals>,
    [value: FrozenSpecApprovals | SpecApprovalRecordFile]
  >,
  Equals<
    Parameters<typeof toLatestSpecDocument>,
    [
      value:
        | FrozenSpecDocument
        | FrozenSpecDocumentV0_17_0
        | FrozenSpecDocumentV0_25_0
        | PhaxSpecDocumentFile,
    ]
  >,
  Equals<
    Parameters<typeof toLatestPlanDocument>,
    [
      value:
        | FrozenPlanDocument
        | FrozenPlanDocumentV0_17_0
        | FrozenPlanDocumentV0_20_0
        | FrozenPlanDocumentV0_25_0
        | FrozenPlanDocumentV0_26_0
        | FrozenPlanDocumentV0_28_0
        | FrozenPlanDocumentV0_32_0
        | FrozenPlanDocumentV0_33_0
        | FrozenPlanDocumentV0_38_0
        | PhaxPlanDocumentFile,
    ]
  >,
  Equals<
    Parameters<typeof toLatestPhaseRecordManifest>,
    [
      value:
        | FrozenPhaseRecordManifest
        | FrozenPhaseRecordManifestV0_17_0
        | FrozenPhaseRecordManifestV0_26_0
        | FrozenPhaseRecordManifestV0_30_0
        | FrozenPhaseRecordManifestV0_33_0
        | FrozenPhaseRecordManifestV0_34_0
        | FrozenPhaseRecordManifestV0_43_0
        | RunRecordManifestFile,
    ]
  >,
  Equals<
    Parameters<typeof toLatestAuthoringRecordManifest>,
    [
      value:
        | FrozenAuthoringRecordManifest
        | FrozenAuthoringRecordManifestV0_17_0
        | FrozenAuthoringRecordManifestV0_23_0
        | FrozenAuthoringRecordManifestV0_30_0
        | FrozenAuthoringRecordManifestV0_45_0
        | PhaxAuthoringRecordManifestFile,
    ]
  >,
  Equals<
    Parameters<typeof toLatestGateAttribution>,
    [
      value:
        | FrozenGateAttribution
        | FrozenGateAttributionV0_17_0
        | FrozenGateAttributionV0_20_0
        | FrozenGateAttributionV0_21_0
        | FrozenGateAttributionV0_26_0
        | FrozenGateAttributionV0_31_0
        | FrozenGateAttributionV0_33_0
        | FrozenGateAttributionV0_43_0
        | FrozenGateAttributionV0_45_0
        | PhaxGateAttributionFile,
    ]
  >,
  Equals<
    Parameters<typeof toLatestPhaseFileReconciliation>,
    [
      value:
        | FrozenPhaseFileReconciliation
        | FrozenPhaseFileReconciliationV0_17_0
        | FrozenPhaseFileReconciliationV0_26_0
        | PhaxPhaseFileReconciliationFile,
    ]
  >,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true];
void toLatestParameters;

// ── run-directory formats

// Each package type is phax's own type, both ways (§5.20); the registry's is
// phax's file type, as are the run status, phase status, phax-plan and
// compliance review types
const registryIsPhax: Equals<Registry, PhaxRegistryFile> = true;
const runStatusIsPhax: Equals<RunStatus, PhaxRunStatusFile> = true;
const phaseStatusIsPhax: Equals<PhaseStatus, PhaxPhaseStatusFile> = true;
// A released shape that is no longer current is its frozen module's type.
const phaseStatusV0_17_0IsFrozen: Equals<PhaseStatusV0_17_0, FrozenPhaseStatusV0_17_0> = true;
const phaseStatusV0_20_0IsFrozen: Equals<PhaseStatusV0_20_0, FrozenPhaseStatusV0_20_0> = true;
const runStatusV0_17_0IsFrozen: Equals<RunStatusV0_17_0, FrozenRunStatusV0_17_0> = true;
const runStatusV0_33_0IsFrozen: Equals<RunStatusV0_33_0, FrozenRunStatusV0_33_0> = true;
const runStatusV0_47_0IsFrozen: Equals<RunStatusV0_47_0, FrozenRunStatusV0_47_0> = true;
const registryV0_17_0IsFrozen: Equals<RegistryV0_17_0, FrozenRegistryV0_17_0> = true;
const phaxPlanIsPhax: Equals<PhaxPlan, PhaxPhaxPlanFile> = true;
const phaxPlanV0_17_0IsFrozen: Equals<PhaxPlanV0_17_0, FrozenPhaxPlanV0_17_0> = true;
const phaxPlanV0_26_0IsFrozen: Equals<PhaxPlanV0_26_0, FrozenPhaxPlanV0_26_0> = true;
const phaxPlanV0_32_0IsFrozen: Equals<PhaxPlanV0_32_0, FrozenPhaxPlanV0_32_0> = true;
const phaxPlanV0_33_0IsFrozen: Equals<PhaxPlanV0_33_0, FrozenPhaxPlanV0_33_0> = true;
const phaxPlanV0_38_0IsFrozen: Equals<PhaxPlanV0_38_0, FrozenPhaxPlanV0_38_0> = true;
const complianceReviewIsPhax: Equals<ComplianceReview, PhaxComplianceReviewFile> = true;
void registryIsPhax;
void runStatusIsPhax;
void phaseStatusIsPhax;
void phaseStatusV0_17_0IsFrozen;
void phaseStatusV0_20_0IsFrozen;
void runStatusV0_17_0IsFrozen;
void runStatusV0_33_0IsFrozen;
void runStatusV0_47_0IsFrozen;
void registryV0_17_0IsFrozen;
void phaxPlanIsPhax;
void phaxPlanV0_17_0IsFrozen;
void phaxPlanV0_26_0IsFrozen;
void phaxPlanV0_32_0IsFrozen;
void phaxPlanV0_33_0IsFrozen;
void phaxPlanV0_38_0IsFrozen;
// The current phax-plan upgrades to the latest, which names its gate profile;
// an older one recorded none, and lifts under a type of its own, `$schema`
// dropped.
declare const phaxPlanCurrent: PhaxPlan;
declare const phaxPlanV0_38_0: PhaxPlanV0_38_0;
declare const phaxPlanV0_17_0: PhaxPlanV0_17_0;
const upgradedPhaxPlanCurrent = toLatestPhaxPlan(phaxPlanCurrent);
const keptPhaxPlanV0_38_0 = toLatestPhaxPlan(phaxPlanV0_38_0);
const keptPhaxPlanV0_17_0 = toLatestPhaxPlan(phaxPlanV0_17_0);
const phaxPlanGateProfileNeverInvented: [
  Equals<typeof upgradedPhaxPlanCurrent, LatestPhaxPlan>,
  Equals<typeof keptPhaxPlanV0_38_0, LiftedPhaxPlan>,
  Equals<typeof keptPhaxPlanV0_17_0, LiftedPhaxPlan>,
  Equals<"gateProfile" extends keyof (typeof upgradedPhaxPlanCurrent)["run"] ? true : false, true>,
  Equals<"gateProfile" extends keyof (typeof keptPhaxPlanV0_38_0)["run"] ? true : false, false>,
  Equals<"$schema" extends keyof typeof upgradedPhaxPlanCurrent ? true : false, false>,
] = [true, true, true, true, true, true];
void phaxPlanGateProfileNeverInvented;
// The current finding list upgrades to the latest, whose findings say where a
// fix landed; an older one lifts under a type of its own. A 0.40.0 one
// recorded neither its resolutions nor its base branch, which a 0.44.0 one
// did: each is the recorded value or Unknown, never invented.
declare const findingListCurrent: PhaxFindingListFile;
declare const findingListV0_40_0: FrozenFindingListV0_40_0;
const upgradedFindingListCurrent = toLatestFindingList(findingListCurrent);
const liftedFindingListV0_40_0 = toLatestFindingList(findingListV0_40_0);
const liftFindingListV0_44_0 = (value: FrozenFindingListV0_44_0) => toLatestFindingList(value);
const findingListLandedNeverInvented: [
  Equals<typeof upgradedFindingListCurrent, LatestFindingList>,
  Equals<typeof liftedFindingListV0_40_0, LiftedFindingList>,
  Equals<ReturnType<typeof liftFindingListV0_44_0>, LiftedFindingList>,
  Equals<
    LiftedFindingList["findings"][number]["landed"],
    LatestFindingList["findings"][number]["landed"] | Unknown
  >,
  Equals<LiftedFindingList["run"]["baseBranch"], string | Unknown>,
  Equals<"$schema" extends keyof typeof upgradedFindingListCurrent ? true : false, false>,
] = [true, true, true, true, true, true];
void findingListLandedNeverInvented;
// No older command answer says what follows: its lifted `next` is Unknown, and
// only a current one upgrades to the latest type.
const upgradeArtifactStatusCurrent = (value: PhaxArtifactStatusFile) =>
  toLatestArtifactStatus(value);
const liftArtifactStatusV0_34_0 = (value: FrozenArtifactStatusV0_34_0) =>
  toLatestArtifactStatus(value);
const upgradePlanOverviewCurrent = (value: PhaxPlanOverviewFile) => toLatestPlanOverview(value);
const liftPlanOverviewV0_34_0 = (value: FrozenPlanOverviewV0_34_0) => toLatestPlanOverview(value);
const upgradePlanLintCurrent = (value: PhaxPlanLintFile) => toLatestPlanLint(value);
const liftPlanLintV0_34_0 = (value: FrozenPlanLintV0_34_0) => toLatestPlanLint(value);
const liftPlanLintV0_43_0 = (value: FrozenPlanLintV0_43_0) => toLatestPlanLint(value);
const nextNeverInvented: [
  Equals<ReturnType<typeof upgradeArtifactStatusCurrent>, LatestArtifactStatus>,
  Equals<ReturnType<typeof liftArtifactStatusV0_34_0>, LiftedArtifactStatus>,
  Equals<LiftedArtifactStatus["next"], Unknown>,
  Equals<ReturnType<typeof upgradePlanOverviewCurrent>, LatestPlanOverview>,
  Equals<ReturnType<typeof liftPlanOverviewV0_34_0>, LiftedPlanOverview>,
  Equals<LiftedPlanOverview["next"], Unknown>,
  Equals<ReturnType<typeof upgradePlanLintCurrent>, LatestPlanLint>,
  Equals<ReturnType<typeof liftPlanLintV0_34_0>, LiftedPlanLint>,
  Equals<ReturnType<typeof liftPlanLintV0_43_0>, LiftedPlanLint>,
  Equals<LiftedPlanLint["next"], Unknown>,
  Equals<LiftedFindingList["next"], Unknown>,
] = [true, true, true, true, true, true, true, true, true, true, true];
void nextNeverInvented;
void complianceReviewIsPhax;

// ── repository formats

// Each package type is phax's own type, both ways, under the spec's names (§5.20)
const planApprovalsIsPhax: Equals<PlanApprovals, ApprovalRecordFile> = true;
const specApprovalsIsPhax: Equals<SpecApprovals, SpecApprovalRecordFile> = true;
const specDocumentIsPhax: Equals<SpecDocument, PhaxSpecDocumentFile> = true;
const planDocumentIsPhax: Equals<PlanDocument, PhaxPlanDocumentFile> = true;
// A released shape that is no longer current is its frozen module's type.
const planDocumentV0_17_0IsFrozen: Equals<PlanDocumentV0_17_0, FrozenPlanDocumentV0_17_0> = true;
const planDocumentV0_20_0IsFrozen: Equals<PlanDocumentV0_20_0, FrozenPlanDocumentV0_20_0> = true;
const planDocumentV0_25_0IsFrozen: Equals<PlanDocumentV0_25_0, FrozenPlanDocumentV0_25_0> = true;
const planDocumentV0_26_0IsFrozen: Equals<PlanDocumentV0_26_0, FrozenPlanDocumentV0_26_0> = true;
const planDocumentV0_32_0IsFrozen: Equals<PlanDocumentV0_32_0, FrozenPlanDocumentV0_32_0> = true;
const planDocumentV0_33_0IsFrozen: Equals<PlanDocumentV0_33_0, FrozenPlanDocumentV0_33_0> = true;
const planDocumentV0_38_0IsFrozen: Equals<PlanDocumentV0_38_0, FrozenPlanDocumentV0_38_0> = true;
const specDocumentV0_17_0IsFrozen: Equals<SpecDocumentV0_17_0, FrozenSpecDocumentV0_17_0> = true;
void planApprovalsIsPhax;
void specApprovalsIsPhax;
void specDocumentIsPhax;
void planDocumentIsPhax;
void planDocumentV0_17_0IsFrozen;
void planDocumentV0_20_0IsFrozen;
void planDocumentV0_25_0IsFrozen;
void planDocumentV0_26_0IsFrozen;
void planDocumentV0_32_0IsFrozen;
void planDocumentV0_33_0IsFrozen;
void planDocumentV0_38_0IsFrozen;
void specDocumentV0_17_0IsFrozen;
// An older spec always upgrades with its arbitratedQuestions.
declare const specDocumentV0_17_0: SpecDocumentV0_17_0;
const questionsAlwaysPresent: [
  Equals<
    ReturnType<typeof toLatestSpecDocument>["arbitratedQuestions"],
    PhaxSpecDocument["arbitratedQuestions"]
  >,
] = [true];
void questionsAlwaysPresent;
void toLatestSpecDocument(specDocumentV0_17_0).arbitratedQuestions;
// The current plan document upgrades to the latest, which declares its gate
// profile; an older one recorded none, and lifts under a type of its own, with
// both preamble question arrays and no gate profile, `$schema` dropped.
declare const planDocumentCurrent: PlanDocument;
declare const planDocumentV0_20_0: PlanDocumentV0_20_0;
declare const planDocumentV0_38_0: PlanDocumentV0_38_0;
const upgradedPlan = toLatestPlanDocument(planDocumentCurrent);
const keptV0_20_0 = toLatestPlanDocument(planDocumentV0_20_0);
const keptV0_38_0 = toLatestPlanDocument(planDocumentV0_38_0);
type GateProfileKey<T extends { readonly run: object }> = "gateProfile" extends keyof T["run"]
  ? true
  : false;
const gateProfileNeverInvented: [
  Equals<typeof upgradedPlan, LatestPlanDocument>,
  Equals<typeof keptV0_38_0, LiftedPlanDocument>,
  Equals<typeof keptV0_20_0, LiftedPlanDocument>,
  Equals<GateProfileKey<typeof upgradedPlan>, true>,
  Equals<GateProfileKey<typeof keptV0_38_0>, false>,
  Equals<GateProfileKey<typeof keptV0_20_0>, false>,
  Equals<"$schema" extends keyof typeof keptV0_38_0 ? true : false, false>,
] = [true, true, true, true, true, true, true];
void gateProfileNeverInvented;
void keptV0_20_0.preamble.arbitratedQuestions;
declare const phaxPlanApprovals: ApprovalRecordFile;
declare const packagePlanApprovals: PlanApprovals;
const planApprovalsToPackage: PlanApprovals = phaxPlanApprovals;
const planApprovalsToPhax: ApprovalRecordFile = packagePlanApprovals;
void planApprovalsToPackage;
void planApprovalsToPhax;

// ── record manifests

// The authoring manifest and the union are phax's own types, both ways (§5.20)
const authoringIsPhax: Equals<AuthoringRecordManifest, PhaxAuthoringRecordManifestFile> = true;
const recordManifestIsPhax: Equals<RecordManifest, PhaxRecordManifestFile> = true;
void authoringIsPhax;
void recordManifestIsPhax;
declare const phaxAuthoring: PhaxAuthoringRecordManifestFile;
declare const packageAuthoring: AuthoringRecordManifest;
declare const phaxRecordManifest: PhaxRecordManifestFile;
declare const packageRecordManifest: RecordManifest;
const authoringToPackage: AuthoringRecordManifest = phaxAuthoring;
const authoringToPhax: PhaxAuthoringRecordManifestFile = packageAuthoring;
const recordManifestToPackage: RecordManifest = phaxRecordManifest;
const recordManifestToPhax: PhaxRecordManifestFile = packageRecordManifest;
void authoringToPackage;
void authoringToPhax;
void recordManifestToPackage;
void recordManifestToPhax;

// The latest authoring manifest keeps sourceSha optional
const upgradedAuthoring = toLatestAuthoringRecordManifest(packageAuthoring);
const sourceShaStaysOptional: Equals<typeof upgradedAuthoring.sourceSha, string | undefined> = true;
void sourceShaStaysOptional;
// …and always carries a retry, whatever shape it was read from
declare const authoringV0_17_0: AuthoringRecordManifestV0_17_0;
const upgradedV0_17_0 = toLatestAuthoringRecordManifest(authoringV0_17_0);
const retryAlwaysPresent: Equals<typeof upgradedV0_17_0.retry, "none" | "retried"> = true;
void retryAlwaysPresent;
// A released shape that is no longer current is its frozen module's type.
const authoringV0_17_0IsFrozen: Equals<
  AuthoringRecordManifestV0_17_0,
  FrozenAuthoringRecordManifestV0_17_0
> = true;
void authoringV0_17_0IsFrozen;
const authoringV0_23_0IsFrozen: Equals<
  AuthoringRecordManifestV0_23_0,
  FrozenAuthoringRecordManifestV0_23_0
> = true;
void authoringV0_23_0IsFrozen;
const authoringV0_30_0IsFrozen: Equals<
  AuthoringRecordManifestV0_30_0,
  FrozenAuthoringRecordManifestV0_30_0
> = true;
void authoringV0_30_0IsFrozen;
const authoringV0_45_0IsFrozen: Equals<
  AuthoringRecordManifestV0_45_0,
  FrozenAuthoringRecordManifestV0_45_0
> = true;
void authoringV0_45_0IsFrozen;
const revisionV0_45_0IsFrozen: Equals<
  RevisionRecordManifestV0_45_0,
  FrozenRevisionRecordManifestV0_45_0
> = true;
void revisionV0_45_0IsFrozen; // …and a manifest of a shape older than the routing reads as not recorded, never a guessed route
declare const authoringV0_30_0: AuthoringRecordManifestV0_30_0;
const upgradedAuthoringV0_30_0 = toLatestAuthoringRecordManifest(authoringV0_30_0);
const authoringRoutingMayBeUnrecorded: Equals<
  typeof upgradedAuthoringV0_30_0.routing,
  RoutingRecord | null
> = true;
void authoringRoutingMayBeUnrecorded;
// …and a manifest of any shape older than the doctrine reads as not recorded, never a guessed source
const upgradeAuthoringV0_45_0 = (value: AuthoringRecordManifestV0_45_0) =>
  toLatestAuthoringRecordManifest(value);
const authoringDoctrineMayBeUnrecorded: Equals<
  ReturnType<typeof upgradeAuthoringV0_45_0>["doctrine"],
  readonly SessionDoctrineSource[] | null
> = true;
void authoringDoctrineMayBeUnrecorded;

// parseRecordManifest names the format and the shape, and narrows to the exact type
const recordManifestFormats: Equals<
  RecordManifestFormat,
  | "phase-record-manifest"
  | "authoring-record-manifest"
  | "decision-record-manifest"
  | "review-record-manifest"
  | "revision-record-manifest"
> = true;
void recordManifestFormats;
const anyManifest = parseRecordManifest({});
const anyManifestAsParsed: Parsed<
  | FrozenPhaseRecordManifest
  | FrozenPhaseRecordManifestV0_17_0
  | FrozenPhaseRecordManifestV0_26_0
  | FrozenPhaseRecordManifestV0_30_0
  | FrozenPhaseRecordManifestV0_33_0
  | FrozenPhaseRecordManifestV0_34_0
  | FrozenPhaseRecordManifestV0_43_0
  | PhaseRecordManifest
  | FrozenAuthoringRecordManifest
  | AuthoringRecordManifestV0_17_0
  | FrozenAuthoringRecordManifestV0_23_0
  | FrozenAuthoringRecordManifestV0_30_0
  | FrozenAuthoringRecordManifestV0_45_0
  | AuthoringRecordManifest
  | DecisionRecordManifest
  | FrozenDecisionRecordManifestV0_25_0
  | FrozenDecisionRecordManifestV0_28_0
  | FrozenDecisionRecordManifestV0_30_0
  | FrozenDecisionRecordManifestV0_34_0
  | FrozenReviewRecordManifestV0_29_0
  | FrozenReviewRecordManifestV0_45_0
  | ReviewRecordManifest
  | FrozenRevisionRecordManifestV0_38_0
  | FrozenRevisionRecordManifestV0_45_0
  | RevisionRecordManifest
> = anyManifest;
void anyManifestAsParsed;
if (anyManifest.ok) {
  const format: RecordManifestFormat = anyManifest.format;
  const shape: Equals<
    typeof anyManifest.shape,
    | "pre-schema"
    | "0.17.0"
    | "0.23.0"
    | "0.25.0"
    | "0.26.0"
    | "0.28.0"
    | "0.29.0"
    | "0.30.0"
    | "0.33.0"
    | "0.34.0"
    | "0.38.0"
    | "0.43.0"
    | "0.45.0"
    | Current<"phase-record-manifest">
    | Current<"authoring-record-manifest">
    // The decision, review and revision manifests, which share a stamp, are one constituent.
    | Current<"decision-record-manifest" | "review-record-manifest" | "revision-record-manifest">
  > = true;
  void format;
  void shape;
  if (anyManifest.format === "revision-record-manifest") {
    const exact: Equals<
      typeof anyManifest.value,
      | FrozenRevisionRecordManifestV0_38_0
      | FrozenRevisionRecordManifestV0_45_0
      | PhaxRevisionRecordManifestFile
    > = true;
    void exact;
  } else if (anyManifest.format === "review-record-manifest") {
    const exact: Equals<
      typeof anyManifest.value,
      | FrozenReviewRecordManifestV0_29_0
      | FrozenReviewRecordManifestV0_45_0
      | PhaxReviewRecordManifestFile
    > = true;
    void exact;
  } else if (anyManifest.format === "decision-record-manifest") {
    const exact: Equals<
      typeof anyManifest.value,
      | FrozenDecisionRecordManifestV0_25_0
      | FrozenDecisionRecordManifestV0_28_0
      | FrozenDecisionRecordManifestV0_30_0
      | FrozenDecisionRecordManifestV0_34_0
      | PhaxDecisionRecordManifestFile
    > = true;
    void exact;
  } else if (anyManifest.format === "authoring-record-manifest") {
    const exact: Equals<
      typeof anyManifest.value,
      | FrozenAuthoringRecordManifest
      | FrozenAuthoringRecordManifestV0_17_0
      | FrozenAuthoringRecordManifestV0_23_0
      | FrozenAuthoringRecordManifestV0_30_0
      | FrozenAuthoringRecordManifestV0_45_0
      | PhaxAuthoringRecordManifestFile
    > = true;
    void exact;
  } else {
    const exact: Equals<
      typeof anyManifest.value,
      | FrozenPhaseRecordManifest
      | FrozenPhaseRecordManifestV0_17_0
      | FrozenPhaseRecordManifestV0_26_0
      | FrozenPhaseRecordManifestV0_30_0
      | FrozenPhaseRecordManifestV0_33_0
      | FrozenPhaseRecordManifestV0_34_0
      | FrozenPhaseRecordManifestV0_43_0
      | RunRecordManifestFile
    > = true;
    void exact;
  }
}

// ── record timeline files

// Each package type is phax's own file type, both ways, under the spec's names
// (§5.20); its Latest type is phax's in-memory type, which never had a version
const gateAttributionIsPhax: Equals<GateAttribution, PhaxGateAttributionFile> = true;
const reconciliationIsPhax: Equals<PhaseFileReconciliation, PhaxPhaseFileReconciliationFile> = true;
// A released shape that is no longer current is its frozen module's type.
const gateAttributionV0_17_0IsFrozen: Equals<GateAttributionV0_17_0, FrozenGateAttributionV0_17_0> =
  true;
const gateAttributionV0_20_0IsFrozen: Equals<GateAttributionV0_20_0, FrozenGateAttributionV0_20_0> =
  true;
void gateAttributionIsPhax;
void reconciliationIsPhax;
void gateAttributionV0_17_0IsFrozen;
void gateAttributionV0_20_0IsFrozen;
const gateAttributionV0_21_0IsFrozen: Equals<GateAttributionV0_21_0, FrozenGateAttributionV0_21_0> =
  true;
void gateAttributionV0_21_0IsFrozen;
const gateAttributionV0_26_0IsFrozen: Equals<GateAttributionV0_26_0, FrozenGateAttributionV0_26_0> =
  true;
void gateAttributionV0_26_0IsFrozen;
const gateAttributionV0_33_0IsFrozen: Equals<GateAttributionV0_33_0, FrozenGateAttributionV0_33_0> =
  true;
void gateAttributionV0_33_0IsFrozen;
const gateAttributionV0_43_0IsFrozen: Equals<GateAttributionV0_43_0, FrozenGateAttributionV0_43_0> =
  true;
void gateAttributionV0_43_0IsFrozen;
const gateAttributionV0_45_0IsFrozen: Equals<GateAttributionV0_45_0, FrozenGateAttributionV0_45_0> =
  true;
void gateAttributionV0_45_0IsFrozen;
const phaseFileReconciliationV0_17_0IsFrozen: Equals<
  PhaseFileReconciliationV0_17_0,
  FrozenPhaseFileReconciliationV0_17_0
> = true;
void phaseFileReconciliationV0_17_0IsFrozen;
const phaseFileReconciliationV0_26_0IsFrozen: Equals<
  PhaseFileReconciliationV0_26_0,
  FrozenPhaseFileReconciliationV0_26_0
> = true;
void phaseFileReconciliationV0_26_0IsFrozen;
// A 0.26.0 file reconciliation upgrades to the latest value: its deviations are derived.
declare const phaseFileReconciliationV0_26_0: PhaseFileReconciliationV0_26_0;
const upgradedPhaseFileReconciliationV0_26_0: LatestPhaseFileReconciliation =
  toLatestPhaseFileReconciliation(phaseFileReconciliationV0_26_0);
void upgradedPhaseFileReconciliationV0_26_0;
const phaseRecordManifestV0_17_0IsFrozen: Equals<
  PhaseRecordManifestV0_17_0,
  FrozenPhaseRecordManifestV0_17_0
> = true;
void phaseRecordManifestV0_17_0IsFrozen;
const phaseRecordManifestV0_26_0IsFrozen: Equals<
  PhaseRecordManifestV0_26_0,
  FrozenPhaseRecordManifestV0_26_0
> = true;
void phaseRecordManifestV0_26_0IsFrozen;
const phaseRecordManifestV0_33_0IsFrozen: Equals<
  PhaseRecordManifestV0_33_0,
  FrozenPhaseRecordManifestV0_33_0
> = true;
void phaseRecordManifestV0_33_0IsFrozen;
const phaseRecordManifestV0_34_0IsFrozen: Equals<
  PhaseRecordManifestV0_34_0,
  FrozenPhaseRecordManifestV0_34_0
> = true;
void phaseRecordManifestV0_34_0IsFrozen;
// A 0.34.0 phase record manifest upgrades to the latest value, its gate profile not recorded.
declare const phaseRecordManifestV0_34_0: PhaseRecordManifestV0_34_0;
const upgradedPhaseRecordManifestV0_34_0 = toLatestPhaseRecordManifest(phaseRecordManifestV0_34_0);
const upgradedPhaseRecordManifestV0_34_0IsLatest: Equals<
  typeof upgradedPhaseRecordManifestV0_34_0,
  LatestPhaseRecordManifest
> = true;
void upgradedPhaseRecordManifestV0_34_0IsLatest;
const phaseRecordManifestV0_43_0IsFrozen: Equals<
  PhaseRecordManifestV0_43_0,
  FrozenPhaseRecordManifestV0_43_0
> = true;
void phaseRecordManifestV0_43_0IsFrozen;
// A 0.43.0 phase record manifest upgrades to the latest value, its finish not recorded.
const liftPhaseRecordManifestV0_43_0 = (value: PhaseRecordManifestV0_43_0) =>
  toLatestPhaseRecordManifest(value);
const upgradedPhaseRecordManifestV0_43_0IsLatest: Equals<
  ReturnType<typeof liftPhaseRecordManifestV0_43_0>,
  LatestPhaseRecordManifest
> = true;
void upgradedPhaseRecordManifestV0_43_0IsLatest;
// The current gate attribution upgrades to the latest value.
declare const phaxGateAttribution: PhaxGateAttributionFile;
const upgradedGateAttribution: LatestGateAttribution = toLatestGateAttribution(phaxGateAttribution);
void upgradedGateAttribution;
// A 0.33.0 gate attribution upgrades to the latest value, its times unknown.
declare const gateAttributionV0_33_0: GateAttributionV0_33_0;
const upgradedGateAttributionV0_33_0 = toLatestGateAttribution(gateAttributionV0_33_0);
const upgradedGateAttributionV0_33_0IsLatest: Equals<
  typeof upgradedGateAttributionV0_33_0,
  LatestGateAttribution
> = true;
void upgradedGateAttributionV0_33_0;
void upgradedGateAttributionV0_33_0IsLatest;
// A 0.43.0 gate attribution upgrades to the latest value, with no before-gate step.
declare const gateAttributionV0_43_0: GateAttributionV0_43_0;
const upgradedGateAttributionV0_43_0 = toLatestGateAttribution(gateAttributionV0_43_0);
const upgradedGateAttributionV0_43_0IsLatest: Equals<
  typeof upgradedGateAttributionV0_43_0,
  LatestGateAttribution
> = true;
void upgradedGateAttributionV0_43_0;
void upgradedGateAttributionV0_43_0IsLatest;
// A 0.45.0 gate attribution upgrades to the latest value as it is: its commands are strings.
declare const gateAttributionV0_45_0: GateAttributionV0_45_0;
const upgradedGateAttributionV0_45_0 = toLatestGateAttribution(gateAttributionV0_45_0);
const upgradedGateAttributionV0_45_0IsLatest: Equals<
  typeof upgradedGateAttributionV0_45_0,
  LatestGateAttribution
> = true;
void upgradedGateAttributionV0_45_0;
void upgradedGateAttributionV0_45_0IsLatest;
