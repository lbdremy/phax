import {
  architectureReportFormat,
  architectureRequestFormat,
  type ArchitectureReportShapes,
  type ArchitectureRequestShapes,
} from "./formats/architecture.js";
import {
  artifactStatusFormat,
  findingListFormat,
  planLintFormat,
  planOverviewFormat,
  type ArtifactStatusShapes,
  type FindingListShapes,
  type PlanLintShapes,
  type PlanOverviewShapes,
} from "./formats/commandAnswers.js";
import {
  firstReadingFormat,
  interactiveHandoffFormat,
  interactiveSessionFormat,
  reviewStopFormat,
  runListFormat,
  type FirstReadingShapes,
  type InteractiveHandoffShapes,
  type InteractiveSessionShapes,
  type ReviewStopShapes,
  type RunListShapes,
} from "./formats/interactive.js";
import {
  handoffFindingsFormat,
  phaseHandoffFormat,
  type HandoffFindingsShapes,
  type PhaseHandoffShapes,
} from "./formats/phaseHandoff.js";
import {
  doRequestFormat,
  doTaskFormat,
  type DoRequestShapes,
  type DoTaskShapes,
} from "./formats/doTask.js";
import {
  planAuditReportFormat,
  planAuditRequestFormat,
  type PlanAuditReportShapes,
  type PlanAuditRequestShapes,
} from "./formats/planAudit.js";
import { messageLineFormat, type MessageLineShapes } from "./formats/messageLine.js";
import {
  acceptanceRequestFormat,
  oracleRequestFormat,
  type AcceptanceRequestShapes,
  type OracleRequestShapes,
} from "./formats/acceptanceRequest.js";
import {
  briefRecordFormat,
  briefRequestFormat,
  type BriefRecordShapes,
  type BriefRequestShapes,
} from "./formats/brief.js";
import {
  planApprovalRecordFormat,
  planApprovalsFormat,
  planDocumentFormat,
  specApprovalRecordFormat,
  specApprovalsFormat,
  specDocumentFormat,
  type PlanApprovalRecordShapes,
  type PlanApprovalsShapes,
  type PlanDocumentShapes,
  type SpecApprovalRecordShapes,
  type SpecApprovalsShapes,
  type SpecDocumentShapes,
} from "./formats/repository.js";
import {
  briefReportFormat,
  gateReportFormat,
  type BriefReportShapes,
  type GateReportShapes,
} from "./formats/reports.js";
import {
  codeReviewAnswerFormat,
  complianceReviewAnswerFormat,
  decideVerdictsFormat,
  handDecisionAnswerFormat,
  phaxPlanExtractionFormat,
  planHandDecisionAnswerFormat,
  specHandDecisionAnswerFormat,
  type CodeReviewAnswerShapes,
  type ComplianceReviewAnswerShapes,
  type DecideVerdictsShapes,
  type HandDecisionAnswerShapes,
  type PhaxPlanExtractionShapes,
  type PlanHandDecisionAnswerShapes,
  type SpecHandDecisionAnswerShapes,
} from "./formats/answers.js";
import {
  authoringRecordManifestFormat,
  decisionRecordManifestFormat,
  findingFateRecordManifestFormat,
  phaseRecordManifestFormat,
  reviewRecordManifestFormat,
  revisionRecordManifestFormat,
  type AuthoringRecordManifestShapes,
  type DecisionRecordManifestShapes,
  type FindingFateRecordManifestShapes,
  type PhaseRecordManifestShapes,
  type ReviewRecordManifestShapes,
  type RevisionRecordManifestShapes,
} from "./formats/recordManifests.js";
import {
  gateAttributionFormat,
  gateRequestFormat,
  phaseFileReconciliationFormat,
  type GateAttributionShapes,
  type GateRequestShapes,
  type PhaseFileReconciliationShapes,
} from "./formats/recordTimeline.js";
import {
  codeReviewFormat,
  complianceReviewFormat,
  costLedgerFormat,
  phaseStatusFormat,
  phaxPlanFormat,
  registryFormat,
  runStatusFormat,
  type CodeReviewShapes,
  type ComplianceReviewShapes,
  type CostLedgerShapes,
  type PhaseStatusShapes,
  type PhaxPlanShapes,
  type RegistryShapes,
  type RunStatusShapes,
} from "./formats/runDirectory.js";
import {
  codeReviewSessionFormat,
  publicationFormat,
  agentBindingFormat,
  modelResolutionFormat,
  globalFileReconciliationFormat,
  configSnapshotFormat,
  securityPostureFormat,
  adjustPlanSessionFormat,
  type AdjustPlanSessionShapes,
  type CodeReviewSessionShapes,
  type PublicationShapes,
  type AgentBindingShapes,
  type ModelResolutionShapes,
  type GlobalFileReconciliationShapes,
  type ConfigSnapshotShapes,
  type SecurityPostureShapes,
} from "./formats/runFiles.js";
import {
  phaxConfigFormat,
  phaxUserOverlayFormat,
  type PhaxConfigShapes,
  type PhaxUserOverlayShapes,
} from "./formats/configLayers.js";
import type { FormatId } from "../../../src/schemas/schemaUrl.js";
import { makeDocumentParser } from "./document.js";
import type { IdentifiedDocument, Parsed, ParsedDocument, ParsedShape } from "./parsed.js";
import { UNKNOWN, isUnknown, type Unknown } from "./shapes.js";

export type { Parsed, ParsedDocument, ParsedShape, Unknown };
export { UNKNOWN, isUnknown };

// The files of a run directory. Each schema and type is phax's own; a format
// that writes $schema exports its file schema and type.
export {
  CodeReviewFileSchema as CodeReviewSchema,
  type CodeReviewFile as CodeReview,
} from "../../../src/schemas/codeReview.js";
export {
  ComplianceReviewFileSchema as ComplianceReviewSchema,
  type ComplianceReviewFile as ComplianceReview,
} from "../../../src/schemas/complianceReview.js";
export {
  CostLedgerFileSchema as CostLedgerSchema,
  type CostLedgerFile as CostLedger,
} from "../../../src/schemas/costLedger.js";
export {
  PhaxPlanFileSchema as PhaxPlanSchema,
  type PhaxPlanFile as PhaxPlan,
} from "../../../src/schemas/phaxPlan.js";
export {
  RegistryFileSchema as RegistrySchema,
  type RegistryFile as Registry,
} from "../../../src/schemas/registry.js";
export {
  PhaseStatusFileSchema as PhaseStatusSchema,
  RunStatusFileSchema as RunStatusSchema,
  type PhaseStatusFile as PhaseStatus,
  type RunStatusFile as RunStatus,
} from "../../../src/schemas/status.js";
export {
  parseCodeReview,
  parseComplianceReview,
  parseCostLedger,
  parsePhaseStatus,
  parsePhaxPlan,
  parseRegistry,
  parseRunStatus,
  toLatestCodeReview,
  toLatestComplianceReview,
  toLatestCostLedger,
  toLatestPhaseStatus,
  toLatestPhaxPlan,
  toLatestRegistry,
  toLatestRunStatus,
  type CodeReviewShape,
  type ComplianceReviewShape,
  type CostLedgerShape,
  type LatestCodeReview,
  type LatestComplianceReview,
  type LatestCostLedger,
  type LatestPhaseStatus,
  type LatestPhaxPlan,
  type LatestPhaxPlanPhase,
  type LiftedPhaxPlan,
  type LatestRegistry,
  type LatestRunStatus,
  type PhaseStatusShape,
  type PhaxPlanShape,
  type RegistryShape,
  type RunStatusShape,
} from "./formats/runDirectory.js";

// The files of a repository. Each schema and type is phax's own file schema
// and type, under the name the spec gives it. PlanApprovals and SpecApprovals
// are the old ledgers, read to migrate to approval record files.
export {
  ApprovalRecordFileSchema as PlanApprovalsSchema,
  PlanRecordFileSchema as PlanApprovalRecordSchema,
  type ApprovalRecordFile as PlanApprovals,
  type CodeBaseline,
  type PlanRecordFile as PlanApprovalRecord,
} from "../../../src/schemas/approvalRecord.js";
export {
  SpecApprovalRecordFileSchema as SpecApprovalsSchema,
  SpecRecordFileSchema as SpecApprovalRecordSchema,
  type SpecApprovalRecordFile as SpecApprovals,
  type SpecRecordFile as SpecApprovalRecord,
} from "../../../src/schemas/specApprovalRecord.js";
export {
  SpecDocumentFileSchema as SpecDocumentSchema,
  type SpecDocumentFile as SpecDocument,
} from "../../../src/schemas/specDocument.js";
export {
  PlanDocumentFileSchema as PlanDocumentSchema,
  type PlanDocumentFile as PlanDocument,
} from "../../../src/schemas/planDocument.js";
export {
  parsePlanApprovalRecord,
  parsePlanApprovals,
  parsePlanDocument,
  parseSpecApprovalRecord,
  parseSpecApprovals,
  parseSpecDocument,
  toLatestPlanApprovalRecord,
  toLatestPlanApprovals,
  toLatestPlanDocument,
  toLatestSpecApprovalRecord,
  toLatestSpecApprovals,
  toLatestSpecDocument,
  type LatestPlanApprovalRecord,
  type LatestPlanApprovals,
  type LatestPlanDocument,
  type LatestPlanPhase,
  type LiftedPlanDocument,
  type LatestSpecApprovalRecord,
  type LatestSpecApprovals,
  type LatestSpecDocument,
  type PlanApprovalRecordShape,
  type PlanApprovalsShape,
  type PlanDocumentShape,
  type SpecApprovalRecordShape,
  type SpecApprovalsShape,
  type SpecDocumentShape,
} from "./formats/repository.js";

// The manifests on phax/records/v1. Each schema and type is phax's own file
// schema and type, under the name the spec gives it; the union has no format
// id, so parseDocument does not read it.
export {
  AuthoringRecordManifestFileSchema as AuthoringRecordManifestSchema,
  RecordManifestFileSchema as RecordManifestSchema,
  type AuthoringRecordManifestFile as AuthoringRecordManifest,
  type RecordManifestFile as RecordManifest,
} from "../../../src/schemas/authoringRecord.js";
export {
  DecisionRecordManifestFileSchema as DecisionRecordManifestSchema,
  type DecisionRecordManifestFile as DecisionRecordManifest,
} from "../../../src/schemas/decisionRecord.js";
export {
  ReviewRecordManifestFileSchema as ReviewRecordManifestSchema,
  type ReviewRecordManifestFile as ReviewRecordManifest,
} from "../../../src/schemas/reviewRecord.js";
export {
  FindingFateEntrySchema,
  FindingFateRecordManifestFileSchema as FindingFateRecordManifestSchema,
  type FindingFateEntry,
  type FindingFateRecordManifestFile as FindingFateRecordManifest,
} from "../../../src/schemas/findingFateRecord.js";
export {
  RevisionRecordManifestFileSchema as RevisionRecordManifestSchema,
  type RevisionRecordManifestFile as RevisionRecordManifest,
} from "../../../src/schemas/revisionRecord.js";
export {
  PhaseRecordManifestSchema,
  parseAuthoringRecordManifest,
  parseDecisionRecordManifest,
  parseFindingFateRecordManifest,
  parsePhaseRecordManifest,
  parseRecordManifest,
  parseReviewRecordManifest,
  parseRevisionRecordManifest,
  toLatestAuthoringRecordManifest,
  toLatestDecisionRecordManifest,
  toLatestFindingFateRecordManifest,
  toLatestPhaseRecordManifest,
  toLatestReviewRecordManifest,
  toLatestRevisionRecordManifest,
  type AuthoringRecordManifestShape,
  type DecisionRecordManifestShape,
  type FindingFateRecordManifestShape,
  type LatestAuthoringRecordManifest,
  type LatestDecisionRecordManifest,
  type LatestFindingFateRecordManifest,
  type LatestPhaseRecordManifest,
  type LatestReviewRecordManifest,
  type LatestRevisionRecordManifest,
  type PhaseRecordManifest,
  type PhaseRecordManifestShape,
  type RecordManifestFormat,
  type ReviewRecordManifestShape,
  type RevisionRecordManifestShape,
} from "./formats/recordManifests.js";

// A phase record's timeline files. Each schema and type is phax's own file
// schema and type, under the name the spec gives it.
export {
  GateAttributionFileSchema as GateAttributionSchema,
  type GateAttributionFile as GateAttribution,
} from "../../../src/schemas/gateAttribution.js";
export {
  PhaseFileReconciliationFileSchema as PhaseFileReconciliationSchema,
  type PhaseFileReconciliationFile as PhaseFileReconciliation,
} from "../../../src/schemas/reconciliation.js";
export {
  GateRequestFileSchema as GateRequestSchema,
  type GateRequestFile as GateRequest,
} from "../../../src/schemas/gateRequest.js";
export {
  parseGateAttribution,
  parseGateRequest,
  parsePhaseFileReconciliation,
  toLatestGateAttribution,
  toLatestGateRequest,
  toLatestPhaseFileReconciliation,
  type GateAttributionShape,
  type GateRequestShape,
  type LatestGateAttribution,
  type LatestGateRequest,
  type LatestPhaseFileReconciliation,
  type PhaseFileReconciliationShape,
} from "./formats/recordTimeline.js";

// The documents of a brief phax writes: the request on a brief provider's
// stdin and the record of one brief call. Each schema and type is phax's own
// file schema and type, under the name the spec gives it.
export {
  BriefRecordFileSchema as BriefRecordSchema,
  BriefRequestFileSchema as BriefRequestSchema,
  type BriefRecordFile as BriefRecord,
  type BriefRequestFile as BriefRequest,
} from "../../../src/schemas/brief.js";
export {
  parseBriefRecord,
  parseBriefRequest,
  toLatestBriefRecord,
  toLatestBriefRequest,
  type BriefRecordShape,
  type BriefRequestShape,
  type LatestBriefRecord,
  type LatestBriefRequest,
} from "./formats/brief.js";

// The reports a provider prints: a report step's gate report and a brief
// provider's brief report. Each schema and type is phax's own file schema and
// type, under the name the spec gives it. Both share one location, guide and
// finding definition, exported as types only.
export {
  GateReportFileSchema as GateReportSchema,
  type GateReportFile as GateReport,
} from "../../../src/schemas/gateReport.js";
export {
  BriefReportFileSchema as BriefReportSchema,
  type BriefReportFile as BriefReport,
} from "../../../src/schemas/briefReport.js";
export type { ReportFinding, ReportGuide, ReportLocation } from "../../../src/schemas/report.js";
export {
  parseBriefReport,
  parseGateReport,
  toLatestBriefReport,
  toLatestGateReport,
  type BriefReportShape,
  type GateReportShape,
  type LatestBriefReport,
  type LatestGateReport,
} from "./formats/reports.js";

// The architecture request phax writes on an architecture provider's stdin and
// the architecture report the provider prints. Each schema and type is phax's
// own file schema and type, under the name the spec gives it.
export {
  ArchitectureRequestFileSchema as ArchitectureRequestSchema,
  ArchitectureReportFileSchema as ArchitectureReportSchema,
  type ArchitectureRequestFile as ArchitectureRequest,
  type ArchitectureReportFile as ArchitectureReport,
} from "../../../src/schemas/architecture.js";
export {
  parseArchitectureReport,
  parseArchitectureRequest,
  toLatestArchitectureReport,
  toLatestArchitectureRequest,
  type ArchitectureReportShape,
  type ArchitectureRequestShape,
  type LatestArchitectureReport,
  type LatestArchitectureRequest,
} from "./formats/architecture.js";

// The acceptance request phax writes on the acceptance provider's stdin, once
// per acceptance step. Its schema and type are phax's own file schema and type.
// The oracle request it replaced is frozen at 0.26.0: `parseAcceptanceRequest`
// reads both, and `toLatestAcceptanceRequest` lifts either.
export {
  AcceptanceRequestFileSchema as AcceptanceRequestSchema,
  type AcceptanceRequestFile as AcceptanceRequest,
} from "../../../src/schemas/acceptanceRequest.js";
export {
  parseAcceptanceRequest,
  toLatestAcceptanceRequest,
  type AcceptanceRequestShape,
  type LatestAcceptanceRequest,
} from "./formats/acceptanceRequest.js";

// The answers of the commands behind the Claude Code mod, born at 0.34.0: the
// artifact status, the plan overview and the plan lint that
// `phax artifact status --json`, `phax plans overview --json` and
// `phax plans lint --json` print. phax never saves one. Each schema and type
// is phax's own file schema and type.
export {
  ArtifactStatusFileSchema as ArtifactStatusSchema,
  type ArtifactStatusFile as ArtifactStatus,
} from "../../../src/schemas/artifactStatusDocument.js";
export {
  PlanOverviewFileSchema as PlanOverviewSchema,
  type PlanOverviewFile as PlanOverview,
} from "../../../src/schemas/planOverview.js";
export {
  PlanLintFileSchema as PlanLintSchema,
  type PlanLintFile as PlanLint,
} from "../../../src/schemas/planLint.js";
export {
  FindingListFileSchema as FindingListSchema,
  type FindingListFile as FindingList,
} from "../../../src/schemas/findingList.js";
export {
  parseArtifactStatus,
  parseFindingList,
  parsePlanLint,
  parsePlanOverview,
  toLatestArtifactStatus,
  toLatestFindingList,
  toLatestPlanLint,
  toLatestPlanOverview,
  type ArtifactStatusShape,
  type FindingListShape,
  type LatestArtifactStatus,
  type LatestFindingList,
  type LatestPlanLint,
  type LatestPlanOverview,
  type LiftedArtifactStatus,
  type LiftedFindingList,
  type LiftedPlanLint,
  type LiftedPlanOverview,
  type PlanLintShape,
  type PlanOverviewShape,
} from "./formats/commandAnswers.js";

// The documents of a declared interactive stop: the first reading and the
// interactive handoff a phase's turns answer, and the interactive session and
// review stop phax writes. Each schema and type is phax's own file schema and
// type.
export {
  FirstReadingFileSchema as FirstReadingSchema,
  type FirstReadingFile as FirstReading,
} from "../../../src/schemas/firstReading.js";
export {
  InteractiveHandoffFileSchema as InteractiveHandoffSchema,
  type InteractiveHandoffFile as InteractiveHandoff,
} from "../../../src/schemas/interactiveHandoff.js";
export {
  InteractiveSessionFileSchema as InteractiveSessionSchema,
  type InteractiveSessionFile as InteractiveSession,
} from "../../../src/schemas/interactiveSession.js";
export {
  ReviewStopFileSchema as ReviewStopSchema,
  type ReviewStopFile as ReviewStop,
} from "../../../src/schemas/reviewStop.js";
export {
  RunListFileSchema as RunListSchema,
  type RunListFile as RunList,
} from "../../../src/schemas/runList.js";
export {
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
  type FirstReadingShape,
  type InteractiveHandoffShape,
  type InteractiveSessionShape,
  type LatestFirstReading,
  type LatestInteractiveHandoff,
  type LatestInteractiveSession,
  type LatestReviewStop,
  type LatestRunList,
  type ReviewStopShape,
  type RunListShape,
} from "./formats/interactive.js";

// The phase handoff a headless phase hands back and the handoff findings its
// accepted handoff leaves, born at this release. Each schema and type is phax's
// own file schema and type.
export {
  PhaseHandoffFileSchema as PhaseHandoffSchema,
  type PhaseHandoffFile as PhaseHandoff,
} from "../../../src/schemas/phaseHandoff.js";
export {
  HandoffFindingsFileSchema as HandoffFindingsSchema,
  type HandoffFindingsFile as HandoffFindings,
} from "../../../src/schemas/handoffFindings.js";
export {
  parseHandoffFindings,
  parsePhaseHandoff,
  toLatestHandoffFindings,
  toLatestPhaseHandoff,
  type HandoffFindingsShape,
  type LatestHandoffFindings,
  type LatestPhaseHandoff,
  type PhaseHandoffShape,
} from "./formats/phaseHandoff.js";

// The task `phax do` runs and the request phax records beside it, born at this
// release. Each schema and type is phax's own file schema and type.
export {
  DoTaskFileSchema as DoTaskSchema,
  type DoTaskFile as DoTask,
} from "../../../src/schemas/doTask.js";
export {
  DoRequestFileSchema as DoRequestSchema,
  type DoRequestFile as DoRequest,
} from "../../../src/schemas/doRequest.js";
export {
  parseDoRequest,
  parseDoTask,
  toLatestDoRequest,
  toLatestDoTask,
  type DoRequestShape,
  type DoRequestShapes,
  type DoTaskShape,
  type DoTaskShapes,
  type LatestDoRequest,
  type LatestDoTask,
} from "./formats/doTask.js";

// The plan auditor's request phax writes on its stdin and the report it prints,
// born at 0.52.0. Each schema and type is phax's own file schema and type.
export {
  PlanAuditRequestFileSchema as PlanAuditRequestSchema,
  PlanAuditReportFileSchema as PlanAuditReportSchema,
  type PlanAuditRequestFile as PlanAuditRequest,
  type PlanAuditReportFile as PlanAuditReport,
} from "../../../src/schemas/planAudit.js";
export {
  parsePlanAuditReport,
  parsePlanAuditRequest,
  toLatestPlanAuditReport,
  toLatestPlanAuditRequest,
  type LatestPlanAuditReport,
  type LatestPlanAuditRequest,
  type PlanAuditReportShape,
  type PlanAuditReportShapes,
  type PlanAuditRequestShape,
  type PlanAuditRequestShapes,
} from "./formats/planAudit.js";

// The lines a command writes on stderr under `--json`, born at 0.53.0: one
// union told apart by `kind`. The schema and type are phax's own.
export {
  MessageLineFileSchema as MessageLineSchema,
  type MessageLineFile as MessageLine,
} from "../../../src/schemas/messageLine.js";
export {
  parseMessageLine,
  toLatestMessageLine,
  type LatestMessageLine,
  type MessageLineShape,
  type MessageLineShapes,
} from "./formats/messageLine.js";

// The run-folder files phax wrote before $schema and stamps since the
// stamped-run-files spec. Each schema and type is phax's own file schema and
// type; each pre-schema schema is exported with the others below.
export {
  CodeReviewSessionFileSchema as CodeReviewSessionSchema,
  type CodeReviewSessionFile as CodeReviewSession,
} from "../../../src/schemas/codeReviewSession.js";
export {
  parseCodeReviewSession,
  toLatestCodeReviewSession,
  type CodeReviewSessionShape,
  type LatestCodeReviewSession,
} from "./formats/runFiles.js";
export {
  PublicationFileSchema as PublicationSchema,
  type PublicationFile as Publication,
} from "../../../src/schemas/publication.js";
export {
  parsePublication,
  toLatestPublication,
  type LatestPublication,
  type PublicationShape,
} from "./formats/runFiles.js";
export {
  AgentBindingFileSchema as AgentBindingSchema,
  type AgentBindingFile as AgentBinding,
} from "../../../src/schemas/phaseAgentBinding.js";
export {
  parseAgentBinding,
  toLatestAgentBinding,
  type AgentBindingShape,
  type LatestAgentBinding,
} from "./formats/runFiles.js";
export {
  ModelResolutionFileSchema as ModelResolutionSchema,
  type ModelResolutionFile as ModelResolution,
} from "../../../src/schemas/modelResolution.js";
export {
  parseModelResolution,
  toLatestModelResolution,
  type LatestModelResolution,
  type ModelResolutionShape,
} from "./formats/runFiles.js";
export {
  GlobalFileReconciliationFileSchema as GlobalFileReconciliationSchema,
  type GlobalFileReconciliationFile as GlobalFileReconciliation,
} from "../../../src/schemas/globalReconciliation.js";
export {
  parseGlobalFileReconciliation,
  toLatestGlobalFileReconciliation,
  type GlobalFileReconciliationShape,
  type LatestGlobalFileReconciliation,
} from "./formats/runFiles.js";
export {
  ConfigSnapshotFileSchema as ConfigSnapshotSchema,
  type ConfigSnapshotFile as ConfigSnapshot,
} from "../../../src/schemas/configSnapshot.js";
export {
  parseConfigSnapshot,
  toLatestConfigSnapshot,
  type ConfigSnapshotShape,
  type LatestConfigSnapshot,
} from "./formats/runFiles.js";
export {
  SecurityPostureFileSchema as SecurityPostureSchema,
  type SecurityPostureFile as SecurityPosture,
} from "../../../src/schemas/securityPosture.js";
export {
  parseSecurityPosture,
  toLatestSecurityPosture,
  type SecurityPostureShape,
  type LatestSecurityPosture,
} from "./formats/runFiles.js";
export {
  AdjustPlanSessionFileSchema as AdjustPlanSessionSchema,
  type AdjustPlanSessionFile as AdjustPlanSession,
} from "../../../src/schemas/adjustPlanSession.js";
export {
  parseAdjustPlanSession,
  toLatestAdjustPlanSession,
  type AdjustPlanSessionShape,
  type LatestAdjustPlanSession,
} from "./formats/runFiles.js";
export {
  PhaxConfigFileSchema as PhaxConfigSchema,
  type PhaxConfigFile as PhaxConfig,
  PhaxUserOverlayFileSchema as PhaxUserOverlaySchema,
  type PhaxUserOverlayFile as PhaxUserOverlay,
} from "../../../src/schemas/phaxConfigFormat.js";
export {
  parsePhaxConfig,
  toLatestPhaxConfig,
  type LatestPhaxConfig,
  type PhaxConfigShape,
  type PhaxConfigShapes,
  parsePhaxUserOverlay,
  toLatestPhaxUserOverlay,
  type LatestPhaxUserOverlay,
  type PhaxUserOverlayShape,
  type PhaxUserOverlayShapes,
} from "./formats/configLayers.js";

// The answer a decide session returns for a hand-authored spec or plan: since
// 0.32.0 one format per kind, whose schema and type are phax's own file schema
// and type. The retired hand decision answer, their 0.25.0 root union, is its
// frozen module's schema and type.
export {
  HandDecisionAnswerV0_25_0Schema as HandDecisionAnswerSchema,
  type HandDecisionAnswerV0_25_0 as HandDecisionAnswer,
} from "../../../src/schemas/history/hand-decision-answer/0.25.0.js";
export {
  parseHandDecisionAnswer,
  toLatestHandDecisionAnswer,
  type HandDecisionAnswerShape,
  type LatestHandDecisionAnswer,
} from "./formats/answers.js";
export {
  PlanHandDecisionAnswerFileSchema as PlanHandDecisionAnswerSchema,
  SpecHandDecisionAnswerFileSchema as SpecHandDecisionAnswerSchema,
  type PlanHandDecisionAnswerFile as PlanHandDecisionAnswer,
  type SpecHandDecisionAnswerFile as SpecHandDecisionAnswer,
} from "../../../src/schemas/handDecisionAnswer.js";
export {
  parsePlanHandDecisionAnswer,
  parseSpecHandDecisionAnswer,
  toLatestPlanHandDecisionAnswer,
  toLatestSpecHandDecisionAnswer,
  type LatestPlanHandDecisionAnswer,
  type LatestSpecHandDecisionAnswer,
  type PlanHandDecisionAnswerShape,
  type SpecHandDecisionAnswerShape,
} from "./formats/answers.js";

// The answers of the code review and compliance review sessions, born at this
// release. Their schemas and types are phax's own answer schemas and types.
export { CodeReviewAnswerSchema, type CodeReviewAnswer } from "../../../src/schemas/codeReview.js";
export {
  ComplianceReviewAnswerSchema,
  type ComplianceReviewAnswer,
} from "../../../src/schemas/complianceReview.js";
export {
  parseCodeReviewAnswer,
  parseComplianceReviewAnswer,
  toLatestCodeReviewAnswer,
  toLatestComplianceReviewAnswer,
  type CodeReviewAnswerShape,
  type ComplianceReviewAnswerShape,
  type LatestCodeReviewAnswer,
  type LatestComplianceReviewAnswer,
} from "./formats/answers.js";

// The verdicts file a person writes for `phax artifact decide --verdicts`.
// Its schema and type are phax's own file schema and type.
export {
  DecideVerdictsFileSchema as DecideVerdictsSchema,
  type DecideVerdictsFile as DecideVerdicts,
} from "../../../src/schemas/decideVerdicts.js";
export {
  parseDecideVerdicts,
  toLatestDecideVerdicts,
  type DecideVerdictsShape,
  type LatestDecideVerdicts,
} from "./formats/answers.js";

// The answer the fallback extraction model gives for a plan.md: the extracted
// plan, or why the plan is incomplete. Its schema and type are phax's own
// file schema and type.
export {
  PlanExtractionAnswerSchema as PhaxPlanExtractionSchema,
  type PlanExtractionAnswer as PhaxPlanExtraction,
} from "../../../src/schemas/planExtraction.js";
export {
  parsePhaxPlanExtraction,
  toLatestPhaxPlanExtraction,
  type LatestPhaxPlanExtraction,
  type PhaxPlanExtractionShape,
} from "./formats/answers.js";

// Each format's pre-schema shape, exactly what phax wrote before it wrote
// $schema: the schema and type of phax's frozen module under
// src/schemas/history/. Their decoders stay private; the parse functions
// read them. A format born with $schema has none.
export {
  RegistryPreSchemaSchema,
  type RegistryPreSchema,
} from "../../../src/schemas/history/registry/pre-schema.js";
export {
  RunStatusPreSchemaSchema,
  type RunStatusPreSchema,
} from "../../../src/schemas/history/run-status/pre-schema.js";
export {
  PhaseStatusPreSchemaSchema,
  type PhaseStatusPreSchema,
} from "../../../src/schemas/history/phase-status/pre-schema.js";
export {
  PhaxPlanPreSchemaSchema,
  type PhaxPlanPreSchema,
} from "../../../src/schemas/history/phax-plan/pre-schema.js";
export {
  ComplianceReviewPreSchemaSchema,
  type ComplianceReviewPreSchema,
} from "../../../src/schemas/history/compliance-review/pre-schema.js";
export {
  ComplianceReviewV0_17_0Schema,
  type ComplianceReviewV0_17_0,
} from "../../../src/schemas/history/compliance-review/0.17.0.js";
export {
  PlanApprovalsPreSchemaSchema,
  type PlanApprovalsPreSchema,
} from "../../../src/schemas/history/plan-approvals/pre-schema.js";
export {
  SpecApprovalsPreSchemaSchema,
  type SpecApprovalsPreSchema,
} from "../../../src/schemas/history/spec-approvals/pre-schema.js";
export {
  SpecDocumentPreSchemaSchema,
  type SpecDocumentPreSchema,
} from "../../../src/schemas/history/spec-document/pre-schema.js";
export {
  PlanDocumentPreSchemaSchema,
  type PlanDocumentPreSchema,
} from "../../../src/schemas/history/plan-document/pre-schema.js";

// Each released shape that is no longer current: the schema and type of
// phax's frozen module under src/schemas/history/<id>/<release>.ts. Their
// decoders stay private; the parse functions read them.
export {
  PlanDocumentV0_17_0Schema,
  type PlanDocumentV0_17_0,
} from "../../../src/schemas/history/plan-document/0.17.0.js";
export {
  PlanDocumentV0_20_0Schema,
  type PlanDocumentV0_20_0,
} from "../../../src/schemas/history/plan-document/0.20.0.js";
export {
  PlanDocumentV0_25_0Schema,
  type PlanDocumentV0_25_0,
} from "../../../src/schemas/history/plan-document/0.25.0.js";
export {
  PlanDocumentV0_26_0Schema,
  type PlanDocumentV0_26_0,
} from "../../../src/schemas/history/plan-document/0.26.0.js";
export {
  SpecDocumentV0_17_0Schema,
  type SpecDocumentV0_17_0,
} from "../../../src/schemas/history/spec-document/0.17.0.js";
export {
  SpecDocumentV0_25_0Schema,
  type SpecDocumentV0_25_0,
} from "../../../src/schemas/history/spec-document/0.25.0.js";
export {
  SpecDocumentV0_27_0Schema,
  type SpecDocumentV0_27_0,
} from "../../../src/schemas/history/spec-document/0.27.0.js";
export {
  PlanDocumentV0_28_0Schema,
  type PlanDocumentV0_28_0,
} from "../../../src/schemas/history/plan-document/0.28.0.js";
export {
  PhaxPlanV0_28_0Schema,
  type PhaxPlanV0_28_0,
} from "../../../src/schemas/history/phax-plan/0.28.0.js";
export {
  PlanDocumentV0_32_0Schema,
  type PlanDocumentV0_32_0,
} from "../../../src/schemas/history/plan-document/0.32.0.js";
export {
  PhaxPlanV0_32_0Schema,
  type PhaxPlanV0_32_0,
} from "../../../src/schemas/history/phax-plan/0.32.0.js";
export {
  PhaxPlanExtractionV0_32_0Schema,
  type PhaxPlanExtractionV0_32_0,
} from "../../../src/schemas/history/phax-plan-extraction/0.32.0.js";
export {
  PlanDocumentV0_33_0Schema,
  type PlanDocumentV0_33_0,
} from "../../../src/schemas/history/plan-document/0.33.0.js";
export {
  PlanDocumentV0_38_0Schema,
  type PlanDocumentV0_38_0,
} from "../../../src/schemas/history/plan-document/0.38.0.js";
export {
  PhaxPlanV0_33_0Schema,
  type PhaxPlanV0_33_0,
} from "../../../src/schemas/history/phax-plan/0.33.0.js";
export {
  PhaxPlanV0_38_0Schema,
  type PhaxPlanV0_38_0,
} from "../../../src/schemas/history/phax-plan/0.38.0.js";
export {
  PhaxPlanExtractionV0_33_0Schema,
  type PhaxPlanExtractionV0_33_0,
} from "../../../src/schemas/history/phax-plan-extraction/0.33.0.js";
export {
  HandDecisionAnswerV0_25_0Schema,
  type HandDecisionAnswerV0_25_0,
} from "../../../src/schemas/history/hand-decision-answer/0.25.0.js";
export {
  OracleRequestV0_26_0Schema,
  type OracleRequestV0_26_0,
} from "../../../src/schemas/history/oracle-request/0.26.0.js";
export {
  PhaseFileReconciliationV0_17_0Schema,
  type PhaseFileReconciliationV0_17_0,
} from "../../../src/schemas/history/phase-file-reconciliation/0.17.0.js";
export {
  PhaseFileReconciliationV0_26_0Schema,
  type PhaseFileReconciliationV0_26_0,
} from "../../../src/schemas/history/phase-file-reconciliation/0.26.0.js";
export {
  CostLedgerV0_25_0Schema,
  type CostLedgerV0_25_0,
} from "../../../src/schemas/history/cost-ledger/0.25.0.js";
export {
  CostLedgerV0_26_0Schema,
  type CostLedgerV0_26_0,
} from "../../../src/schemas/history/cost-ledger/0.26.0.js";
export {
  DecisionRecordManifestV0_25_0Schema,
  type DecisionRecordManifestV0_25_0,
} from "../../../src/schemas/history/decision-record-manifest/0.25.0.js";
export {
  DecisionRecordManifestV0_28_0Schema,
  type DecisionRecordManifestV0_28_0,
} from "../../../src/schemas/history/decision-record-manifest/0.28.0.js";
export {
  DecisionRecordManifestV0_30_0Schema,
  type DecisionRecordManifestV0_30_0,
} from "../../../src/schemas/history/decision-record-manifest/0.30.0.js";
export {
  DecisionRecordManifestV0_34_0Schema,
  type DecisionRecordManifestV0_34_0,
} from "../../../src/schemas/history/decision-record-manifest/0.34.0.js";
export {
  FirstReadingV0_26_0Schema,
  type FirstReadingV0_26_0,
} from "../../../src/schemas/history/first-reading/0.26.0.js";
export {
  InteractiveHandoffV0_26_0Schema,
  type InteractiveHandoffV0_26_0,
} from "../../../src/schemas/history/interactive-handoff/0.26.0.js";
export {
  CodeReviewV0_29_0Schema,
  type CodeReviewV0_29_0,
} from "../../../src/schemas/history/code-review/0.29.0.js";
export {
  CodeReviewV0_32_0Schema,
  type CodeReviewV0_32_0,
} from "../../../src/schemas/history/code-review/0.32.0.js";
export {
  ComplianceReviewV0_32_0Schema,
  type ComplianceReviewV0_32_0,
} from "../../../src/schemas/history/compliance-review/0.32.0.js";
export {
  InteractiveSessionV0_26_0Schema,
  type InteractiveSessionV0_26_0,
} from "../../../src/schemas/history/interactive-session/0.26.0.js";
export {
  ReviewStopV0_26_0Schema,
  type ReviewStopV0_26_0,
} from "../../../src/schemas/history/review-stop/0.26.0.js";
export {
  RunListV0_26_0Schema,
  type RunListV0_26_0,
} from "../../../src/schemas/history/run-list/0.26.0.js";
export {
  RunListV0_30_0Schema,
  type RunListV0_30_0,
} from "../../../src/schemas/history/run-list/0.30.0.js";
export {
  PlanLintV0_34_0Schema,
  type PlanLintV0_34_0,
} from "../../../src/schemas/history/plan-lint/0.34.0.js";
export {
  PlanLintV0_43_0Schema,
  type PlanLintV0_43_0,
} from "../../../src/schemas/history/plan-lint/0.43.0.js";
export {
  ArtifactStatusV0_34_0Schema,
  type ArtifactStatusV0_34_0,
} from "../../../src/schemas/history/artifact-status/0.34.0.js";
export {
  PlanOverviewV0_34_0Schema,
  type PlanOverviewV0_34_0,
} from "../../../src/schemas/history/plan-overview/0.34.0.js";
export {
  FindingListV0_40_0Schema,
  type FindingListV0_40_0,
} from "../../../src/schemas/history/finding-list/0.40.0.js";
export {
  FindingListV0_44_0Schema,
  type FindingListV0_44_0,
} from "../../../src/schemas/history/finding-list/0.44.0.js";
export {
  PhaseStatusV0_17_0Schema,
  type PhaseStatusV0_17_0,
} from "../../../src/schemas/history/phase-status/0.17.0.js";
export {
  PhaseStatusV0_20_0Schema,
  type PhaseStatusV0_20_0,
} from "../../../src/schemas/history/phase-status/0.20.0.js";
export {
  PhaseStatusV0_26_0Schema,
  type PhaseStatusV0_26_0,
} from "../../../src/schemas/history/phase-status/0.26.0.js";
export {
  RunStatusV0_17_0Schema,
  type RunStatusV0_17_0,
} from "../../../src/schemas/history/run-status/0.17.0.js";
export {
  RunStatusV0_26_0Schema,
  type RunStatusV0_26_0,
} from "../../../src/schemas/history/run-status/0.26.0.js";
export {
  RunStatusV0_33_0Schema,
  type RunStatusV0_33_0,
} from "../../../src/schemas/history/run-status/0.33.0.js";
export {
  RunStatusV0_47_0Schema,
  type RunStatusV0_47_0,
} from "../../../src/schemas/history/run-status/0.47.0.js";
export {
  RegistryV0_17_0Schema,
  type RegistryV0_17_0,
} from "../../../src/schemas/history/registry/0.17.0.js";
export {
  PhaxPlanV0_17_0Schema,
  type PhaxPlanV0_17_0,
} from "../../../src/schemas/history/phax-plan/0.17.0.js";
export {
  PhaxPlanV0_26_0Schema,
  type PhaxPlanV0_26_0,
} from "../../../src/schemas/history/phax-plan/0.26.0.js";
export {
  GateAttributionV0_17_0Schema,
  type GateAttributionV0_17_0,
} from "../../../src/schemas/history/gate-attribution/0.17.0.js";
export {
  GateAttributionV0_20_0Schema,
  type GateAttributionV0_20_0,
} from "../../../src/schemas/history/gate-attribution/0.20.0.js";
export {
  GateAttributionV0_21_0Schema,
  type GateAttributionV0_21_0,
} from "../../../src/schemas/history/gate-attribution/0.21.0.js";
export {
  GateAttributionV0_26_0Schema,
  type GateAttributionV0_26_0,
} from "../../../src/schemas/history/gate-attribution/0.26.0.js";
export {
  GateAttributionV0_31_0Schema,
  type GateAttributionV0_31_0,
} from "../../../src/schemas/history/gate-attribution/0.31.0.js";
export {
  GateAttributionV0_33_0Schema,
  type GateAttributionV0_33_0,
} from "../../../src/schemas/history/gate-attribution/0.33.0.js";
export {
  GateAttributionV0_43_0Schema,
  type GateAttributionV0_43_0,
} from "../../../src/schemas/history/gate-attribution/0.43.0.js";
export {
  GateAttributionV0_45_0Schema,
  type GateAttributionV0_45_0,
} from "../../../src/schemas/history/gate-attribution/0.45.0.js";
export {
  PhaseRecordManifestV0_17_0Schema,
  type PhaseRecordManifestV0_17_0,
} from "../../../src/schemas/history/phase-record-manifest/0.17.0.js";
export {
  PhaseRecordManifestV0_26_0Schema,
  type PhaseRecordManifestV0_26_0,
} from "../../../src/schemas/history/phase-record-manifest/0.26.0.js";
export {
  PhaseRecordManifestV0_30_0Schema,
  type PhaseRecordManifestV0_30_0,
} from "../../../src/schemas/history/phase-record-manifest/0.30.0.js";
export {
  PhaseRecordManifestV0_33_0Schema,
  type PhaseRecordManifestV0_33_0,
} from "../../../src/schemas/history/phase-record-manifest/0.33.0.js";
export {
  PhaseRecordManifestV0_34_0Schema,
  type PhaseRecordManifestV0_34_0,
} from "../../../src/schemas/history/phase-record-manifest/0.34.0.js";
export {
  PhaseRecordManifestV0_43_0Schema,
  type PhaseRecordManifestV0_43_0,
} from "../../../src/schemas/history/phase-record-manifest/0.43.0.js";
export {
  BriefRecordV0_20_0Schema,
  type BriefRecordV0_20_0,
} from "../../../src/schemas/history/brief-record/0.20.0.js";
export {
  AuthoringRecordManifestV0_17_0Schema,
  type AuthoringRecordManifestV0_17_0,
} from "../../../src/schemas/history/authoring-record-manifest/0.17.0.js";
export {
  AuthoringRecordManifestV0_23_0Schema,
  type AuthoringRecordManifestV0_23_0,
} from "../../../src/schemas/history/authoring-record-manifest/0.23.0.js";
export {
  AuthoringRecordManifestV0_30_0Schema,
  type AuthoringRecordManifestV0_30_0,
} from "../../../src/schemas/history/authoring-record-manifest/0.30.0.js";
export {
  AuthoringRecordManifestV0_45_0Schema,
  type AuthoringRecordManifestV0_45_0,
} from "../../../src/schemas/history/authoring-record-manifest/0.45.0.js";
export {
  ReviewRecordManifestV0_29_0Schema,
  type ReviewRecordManifestV0_29_0,
} from "../../../src/schemas/history/review-record-manifest/0.29.0.js";
export {
  ReviewRecordManifestV0_45_0Schema,
  type ReviewRecordManifestV0_45_0,
} from "../../../src/schemas/history/review-record-manifest/0.45.0.js";
export {
  RevisionRecordManifestV0_38_0Schema,
  type RevisionRecordManifestV0_38_0,
} from "../../../src/schemas/history/revision-record-manifest/0.38.0.js";
export {
  RevisionRecordManifestV0_45_0Schema,
  type RevisionRecordManifestV0_45_0,
} from "../../../src/schemas/history/revision-record-manifest/0.45.0.js";
export {
  PlanApprovalRecordV0_19_0Schema,
  type PlanApprovalRecordV0_19_0,
} from "../../../src/schemas/history/plan-approval-record/0.19.0.js";
export {
  PlanApprovalRecordV0_25_0Schema,
  type PlanApprovalRecordV0_25_0,
} from "../../../src/schemas/history/plan-approval-record/0.25.0.js";
export {
  SpecApprovalRecordV0_19_0Schema,
  type SpecApprovalRecordV0_19_0,
} from "../../../src/schemas/history/spec-approval-record/0.19.0.js";
export {
  PhaseRecordManifestPreSchemaSchema,
  type PhaseRecordManifestPreSchema,
} from "../../../src/schemas/history/phase-record-manifest/pre-schema.js";
export {
  AuthoringRecordManifestPreSchemaSchema,
  type AuthoringRecordManifestPreSchema,
} from "../../../src/schemas/history/authoring-record-manifest/pre-schema.js";
export {
  GateAttributionPreSchemaSchema,
  type GateAttributionPreSchema,
} from "../../../src/schemas/history/gate-attribution/pre-schema.js";
export {
  PhaseFileReconciliationPreSchemaSchema,
  type PhaseFileReconciliationPreSchema,
} from "../../../src/schemas/history/phase-file-reconciliation/pre-schema.js";
export {
  CodeReviewSessionPreSchemaSchema,
  type CodeReviewSessionPreSchema,
} from "../../../src/schemas/history/code-review-session/pre-schema.js";
export {
  PublicationPreSchemaSchema,
  type PublicationPreSchema,
} from "../../../src/schemas/history/publication/pre-schema.js";
export {
  AgentBindingPreSchemaSchema,
  type AgentBindingPreSchema,
} from "../../../src/schemas/history/agent-binding/pre-schema.js";
export {
  ModelResolutionPreSchemaSchema,
  type ModelResolutionPreSchema,
} from "../../../src/schemas/history/model-resolution/pre-schema.js";
export {
  ModelResolutionV0_47_0Schema,
  type ModelResolutionV0_47_0,
} from "../../../src/schemas/history/model-resolution/0.47.0.js";
export {
  GlobalFileReconciliationPreSchemaSchema,
  type GlobalFileReconciliationPreSchema,
} from "../../../src/schemas/history/global-file-reconciliation/pre-schema.js";
export {
  ConfigSnapshotPreSchemaSchema,
  type ConfigSnapshotPreSchema,
} from "../../../src/schemas/history/config-snapshot/pre-schema.js";
export {
  SecurityPosturePreSchemaSchema,
  type SecurityPosturePreSchema,
} from "../../../src/schemas/history/security-posture/pre-schema.js";
export {
  AdjustPlanSessionPreSchemaSchema,
  type AdjustPlanSessionPreSchema,
} from "../../../src/schemas/history/adjust-plan-session/pre-schema.js";
export {
  PhaxConfigPreSchemaSchema,
  type PhaxConfigPreSchema,
} from "../../../src/schemas/history/phax-config/pre-schema.js";
export {
  PhaxConfigV0_48_0Schema,
  type PhaxConfigV0_48_0,
} from "../../../src/schemas/history/phax-config/0.48.0.js";
export {
  PhaxConfigV0_51_0Schema,
  type PhaxConfigV0_51_0,
} from "../../../src/schemas/history/phax-config/0.51.0.js";
export {
  DoRequestV0_51_0Schema,
  type DoRequestV0_51_0,
} from "../../../src/schemas/history/do-request/0.51.0.js";
export {
  PhaxUserOverlayPreSchemaSchema,
  type PhaxUserOverlayPreSchema,
} from "../../../src/schemas/history/phax-user-overlay/pre-schema.js";

// Fails to compile when a format id has no entry: parseDocument reads every one.
type EveryFormat<M extends { readonly [F in FormatId]: unknown }> = M;

type DocumentShapes = EveryFormat<{
  "phase-record-manifest": PhaseRecordManifestShapes;
  "authoring-record-manifest": AuthoringRecordManifestShapes;
  "decision-record-manifest": DecisionRecordManifestShapes;
  "review-record-manifest": ReviewRecordManifestShapes;
  "revision-record-manifest": RevisionRecordManifestShapes;
  registry: RegistryShapes;
  "run-status": RunStatusShapes;
  "phase-status": PhaseStatusShapes;
  "phax-plan": PhaxPlanShapes;
  "compliance-review": ComplianceReviewShapes;
  "plan-approvals": PlanApprovalsShapes;
  "spec-approvals": SpecApprovalsShapes;
  "spec-document": SpecDocumentShapes;
  "plan-document": PlanDocumentShapes;
  "gate-attribution": GateAttributionShapes;
  "phase-file-reconciliation": PhaseFileReconciliationShapes;
  "plan-approval-record": PlanApprovalRecordShapes;
  "spec-approval-record": SpecApprovalRecordShapes;
  "gate-request": GateRequestShapes;
  "brief-request": BriefRequestShapes;
  "brief-record": BriefRecordShapes;
  "gate-report": GateReportShapes;
  "brief-report": BriefReportShapes;
  "architecture-request": ArchitectureRequestShapes;
  "architecture-report": ArchitectureReportShapes;
  "oracle-request": OracleRequestShapes;
  "first-reading": FirstReadingShapes;
  "interactive-handoff": InteractiveHandoffShapes;
  "interactive-session": InteractiveSessionShapes;
  "review-stop": ReviewStopShapes;
  "run-list": RunListShapes;
  "hand-decision-answer": HandDecisionAnswerShapes;
  "decide-verdicts": DecideVerdictsShapes;
  "cost-ledger": CostLedgerShapes;
  "code-review": CodeReviewShapes;
  "code-review-answer": CodeReviewAnswerShapes;
  "compliance-review-answer": ComplianceReviewAnswerShapes;
  "finding-list": FindingListShapes;
  "finding-fate-record-manifest": FindingFateRecordManifestShapes;
  "phase-handoff": PhaseHandoffShapes;
  "handoff-findings": HandoffFindingsShapes;
  "code-review-session": CodeReviewSessionShapes;
  publication: PublicationShapes;
  "agent-binding": AgentBindingShapes;
  "model-resolution": ModelResolutionShapes;
  "global-file-reconciliation": GlobalFileReconciliationShapes;
  "config-snapshot": ConfigSnapshotShapes;
  "security-posture": SecurityPostureShapes;
  "adjust-plan-session": AdjustPlanSessionShapes;
  "phax-config": PhaxConfigShapes;
  "phax-user-overlay": PhaxUserOverlayShapes;
  "phax-plan-extraction": PhaxPlanExtractionShapes;
  "spec-hand-decision-answer": SpecHandDecisionAnswerShapes;
  "plan-hand-decision-answer": PlanHandDecisionAnswerShapes;
  "acceptance-request": AcceptanceRequestShapes;
  "artifact-status": ArtifactStatusShapes;
  "plan-overview": PlanOverviewShapes;
  "plan-lint": PlanLintShapes;
  "do-task": DoTaskShapes;
  "do-request": DoRequestShapes;
  "plan-audit-request": PlanAuditRequestShapes;
  "plan-audit-report": PlanAuditReportShapes;
  "message-line": MessageLineShapes;
}>;

/** The id of every format `parseDocument` reads: every `FormatId`. */
export type DocumentFormatId = keyof DocumentShapes;

/** A document identified by its `$schema`: its format, its shape and its value. */
export type AnyDocument = IdentifiedDocument<DocumentShapes>;

/**
 * Identifies a document by its `$schema` URL alone and reads it. A pre-schema
 * document, without `$schema`, is read with its format's parse function.
 * Never throws.
 */
export const parseDocument: (input: unknown) => ParsedDocument<DocumentShapes> =
  makeDocumentParser<DocumentShapes>({
    "phase-record-manifest": phaseRecordManifestFormat,
    "authoring-record-manifest": authoringRecordManifestFormat,
    "decision-record-manifest": decisionRecordManifestFormat,
    "review-record-manifest": reviewRecordManifestFormat,
    "revision-record-manifest": revisionRecordManifestFormat,
    registry: registryFormat,
    "run-status": runStatusFormat,
    "phase-status": phaseStatusFormat,
    "phax-plan": phaxPlanFormat,
    "compliance-review": complianceReviewFormat,
    "plan-approvals": planApprovalsFormat,
    "spec-approvals": specApprovalsFormat,
    "spec-document": specDocumentFormat,
    "plan-document": planDocumentFormat,
    "gate-attribution": gateAttributionFormat,
    "phase-file-reconciliation": phaseFileReconciliationFormat,
    "plan-approval-record": planApprovalRecordFormat,
    "spec-approval-record": specApprovalRecordFormat,
    "gate-request": gateRequestFormat,
    "brief-request": briefRequestFormat,
    "brief-record": briefRecordFormat,
    "gate-report": gateReportFormat,
    "brief-report": briefReportFormat,
    "architecture-request": architectureRequestFormat,
    "architecture-report": architectureReportFormat,
    "oracle-request": oracleRequestFormat,
    "first-reading": firstReadingFormat,
    "interactive-handoff": interactiveHandoffFormat,
    "interactive-session": interactiveSessionFormat,
    "review-stop": reviewStopFormat,
    "run-list": runListFormat,
    "hand-decision-answer": handDecisionAnswerFormat,
    "decide-verdicts": decideVerdictsFormat,
    "cost-ledger": costLedgerFormat,
    "code-review": codeReviewFormat,
    "code-review-answer": codeReviewAnswerFormat,
    "compliance-review-answer": complianceReviewAnswerFormat,
    "finding-list": findingListFormat,
    "finding-fate-record-manifest": findingFateRecordManifestFormat,
    "phase-handoff": phaseHandoffFormat,
    "handoff-findings": handoffFindingsFormat,
    "code-review-session": codeReviewSessionFormat,
    publication: publicationFormat,
    "agent-binding": agentBindingFormat,
    "model-resolution": modelResolutionFormat,
    "global-file-reconciliation": globalFileReconciliationFormat,
    "config-snapshot": configSnapshotFormat,
    "security-posture": securityPostureFormat,
    "adjust-plan-session": adjustPlanSessionFormat,
    "phax-config": phaxConfigFormat,
    "phax-user-overlay": phaxUserOverlayFormat,
    "phax-plan-extraction": phaxPlanExtractionFormat,
    "spec-hand-decision-answer": specHandDecisionAnswerFormat,
    "plan-hand-decision-answer": planHandDecisionAnswerFormat,
    "acceptance-request": acceptanceRequestFormat,
    "artifact-status": artifactStatusFormat,
    "plan-overview": planOverviewFormat,
    "plan-lint": planLintFormat,
    "do-task": doTaskFormat,
    "do-request": doRequestFormat,
    "plan-audit-request": planAuditRequestFormat,
    "plan-audit-report": planAuditReportFormat,
    "message-line": messageLineFormat,
  });
