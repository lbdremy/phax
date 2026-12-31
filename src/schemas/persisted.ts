// The bridge between a persisted file and phax's in-memory value: the only
// src/ module that imports the frozen decoders under src/schemas/history/,
// and, with each declaring module, the only one that
// names a file decoder. It is pure: callers read the bytes and parse the JSON,
// and pass the file path only so it appears in messages. It never imports
// packages/.
//
// A `$schema` stamp names a format's shape, not the build that wrote it. First,
// it refuses a document whose stamp is newer than the running version
// (`PHAX_RELEASE`): reading it would drop the fields that shape added, and the
// next write would lose them. Releases compare as semver, through the
// `compareReleases` the schemas package also uses.
//
// Otherwise it resolves a document the way the schemas package's
// `defineFormat` does: a document with `$schema` is read only by phax's
// current file decoder; a
// document without `$schema` is read only by the frozen pre-schema decoder,
// then stepped to the current shape. Six formats also read an older
// `$schema` shape: a phax-plan stamped below its current stamp is read by the
// frozen 0.38.0 decoder when stamped 0.38.0 or later (its run naming no gate
// profile, and none invented), by the frozen 0.33.0 decoder when stamped
// 0.33.0 or later (its file lists as written), by the frozen 0.32.0 decoder when stamped 0.32.0 or later, by the frozen 0.28.0
// decoder when stamped 0.28.0 or later, by the frozen 0.26.0 decoder when
// stamped 0.26.0 or later, and below that by the
// frozen 0.17.0 decoder (the last two lifted with `mode: "headless"` and
// `oracle: null` on every phase), never given `testLines`, and
// `readPhaxPlanFile` reports the shape it read; an
// authoring record manifest stamped below its current
// stamp is read by the frozen 0.17.0 decoder, then stepped to the current
// shape, so the records already on phax/records/v1 stay listed; a spec or plan
// approval record stamped below its current stamp is read by its frozen 0.19.0
// decoder and lifted to an unattributed approval; a spec document stamped
// below its current stamp is read by the frozen 0.25.0 decoder when stamped
// 0.25.0 or later, by the frozen 0.17.0 decoder below that, and one written
// before `$schema` by the pre-schema decoder; each lifts every surface element
// with the summary placeholder, the two oldest also by the author's rationale
// marker (`liftMarkedQuestions`); a plan document stamped below its current
// stamp is read by the frozen 0.33.0, 0.32.0 or 0.28.0 decoder when stamped at
// or above that release, and its lift refused at its first plan path that is
// not canonical; one stamped lower by the frozen 0.26.0 decoder when stamped
// 0.26.0 or later, by the frozen 0.25.0 decoder when stamped 0.25.0 or later
// (its `modelReason` carried over as `assignmentReason`), and by the frozen
// 0.20.0 decoder below that (empty preamble questions and
// `assignmentReason: null`); each then lifts every phase's `testStrategy`
// string through the test line grammar, or records the first departing line
// as a refused lift, which still reads. A run status or registry stamped
// below its current stamp is read by its frozen 0.17.0 decoder, and a phase
// status by its frozen 0.20.0 decoder, lifted with `mode: "headless"` and
// `stop: null`. A compliance review stamped 0.32.0 or later, below its current
// stamp, is read by its frozen 0.32.0 decoder; one stamped lower by its frozen
// 0.17.0 decoder, and one written before `$schema` by the pre-schema decoder;
// none gains a finding id, and the two oldest no ledger (`unplannedChanges`,
// `unmetPromises`). A code review stamped 0.32.0 or later, below its current
// stamp, is read by its frozen 0.32.0 decoder, and one stamped lower by its
// frozen 0.29.0 decoder; neither gains a finding id. `readComplianceReviewFile`
// and `readCodeReviewFile` report the shape they read, and a read never
// rewrites a file. A phase, authoring or
// decision record manifest or an interactive session stamped below its current stamp is read by the frozen
// decoder of the release that wrote its shape, and every Vibe usage it carries
// lifts to unavailable (`liftFrozenTokenUsage`). `readDocumentSidecar`
// also reports the shape a spec or plan sidecar is stamped at. A format born with `$schema`
// has no pre-schema decoder, so a document of it without `$schema` is refused. On the
// way out, `withSchemaUrl` stamps the `$schema` a writer puts first with the
// format's current stamp (`currentSchemaUrl`, from `CURRENT_STAMPS`).
//
// It also reads the reports providers print: the `gate-report` a report step
// prints (`readGateReport`) and the `brief-report` a brief provider prints
// (`readBriefReport`), the `architecture-report` an architecture provider
// prints (`readArchitectureReport`) and the `plan-audit-report` a plan auditor
// prints (`readPlanAuditReport`). Each reads only stamps from its format's current stamp
// up to the running version, refuses an older shape and any other format by
// name, and names the URL it reads.
//
// A run file — one of the files of a run folder phax wrote before `$schema`
// and stamps since the stamped-run-files spec (code-review-session.json first, then publication.json, agent-binding.json, model-resolution.json, global-file-reconciliation.json, config-snapshot.json and security.json, then
// adjust-plan-sessions/<plan>/session.json of spec stamped-run-files-follow-up)
// — is read through `readRunFile`, on `readPersisted`, and its reader answers a
// `RunFileRead`: the value tagged with the shape it was read in, `current` (a
// stamped document, its `$schema` dropped) or `pre-schema` (an unstamped one,
// read by the frozen module and given to the reader's `fromPreSchema`). A
// caller that must refuse a pre-schema file tells it by that tag; a newer
// stamp is refused as `readPersisted` refuses it, and a failure's message
// starts with the file. Every caller of a run-file reader answers three cases
// apart: an absent file keeps its "no record" outcome; a failure whose
// `reason` is `newer-release` is refused with the reader's message (it names
// the file and says to upgrade phax), and the file is never rewritten; any
// other failure (`unreadable`, or a file that is not JSON) keeps the outcome
// that caller gave an unreadable file before `$schema`.
//
// The live-run pattern: a run file whose live readers take only the current
// shape (config-snapshot.json and security.json) is read by its
// `read<Format>File` reader, which still answers a pre-schema file in its
// frozen type, never lifted (a record reader may show it), and is then passed
// through `currentShapeOnly`. That turns a `pre-schema` read into a
// `PersistedReadError` naming the file, the pre-schema shape and the version it
// records, and tells the operator to finish the run with the phax that started
// it: a live run never goes on from a file lifted out of an older shape.
//
// A configuration layer — phax.json, the `phax-config` format of spec
// stamped-phax-json — is read as a run file is, through `readRunFile`, and its
// reader answers the layer in the shape it was read: `current`, or
// `pre-schema` in its frozen type, never lifted. Its stamp is classified
// before any decode: a layer without `$schema`, or whose `$schema` is a string
// outside https://docs.phax.run/schemas/ (the relative path of the local editor
// schema phax 0.47 wrote beside phax.json), is pre-schema; any other `$schema` goes
// through `readPersisted`'s checks (a newer stamp is refused naming the file
// and saying to upgrade phax, another format is refused by the current
// decoder). Either decoder's refusal lists every issue, as phax prints a
// configuration refusal (`formatConfigParseError`). `readPhaxConfigCode` reads
// the `code` key alone after the same classification, so no other
// configuration problem blocks a plan's approval. A user overlay
// (phax.local.json, the phax home's config.json), the `phax-user-overlay`
// format, is read the same way, except that only an overlay without `$schema`
// is pre-schema: phax 0.47 refused an overlay carrying any `$schema`.
import { Array as Arr, Result, type Schema, absurd } from "effect";
import { describePlanPathProblem, readPlanPath } from "../domain/plan/planPath.js";
import {
  departureMessage,
  readTestStrategyText,
  renderTestLine,
  type TestLineDeparture,
} from "../domain/plan/testLineGrammar.js";
import {
  liftGateStep,
  liftHoldSelection,
  liftPhaseKey,
  liftPhaxPlanWithoutTestLines,
  liftPlanDocument,
  liftRecordRole,
  liftStopStep,
  liftVerifiedSurfaces,
  newlyReservedCriterionAt,
  type PhaxPlanRunWithoutGateProfile,
  type PlanDocumentToLift,
} from "./acceptanceLift.js";
import {
  decodeApprovalRecordFile,
  decodePlanRecordFile,
  type PlanApprovals,
  type PlanRecord,
} from "./approvalRecord.js";
import {
  decodeAuthoringRecordManifestFile,
  decodeRecordManifestFile,
  withUnrecordedAuthoringDoctrine,
  withUnrecordedAuthoringRouting,
  type RecordManifest,
  type RecordManifestFile,
} from "./authoringRecord.js";
import {
  decodeBriefRecordFile,
  decodeBriefRequestFile,
  type BriefRecord,
  type BriefRequest,
} from "./brief.js";
import { decodeArchitectureReportFile, type ArchitectureReportFile } from "./architecture.js";
import { decodePlanAuditReportFile, type PlanAuditReportFile } from "./planAudit.js";
import { decodeBriefReportFile, type BriefReportFile } from "./briefReport.js";
import { decodeCodeReviewSessionFile, type CodeReviewSession } from "./codeReviewSession.js";
import { decodeAdjustPlanSessionFile, type AdjustPlanSession } from "./adjustPlanSession.js";
import { decodeAdjustPlanSessionPreSchema } from "./history/adjust-plan-session/pre-schema.js";
import { decodeConfigSnapshotFile, type ConfigSnapshot } from "./configSnapshot.js";
import {
  decodeSecurityPosturePreSchema,
  type SecurityPosturePreSchema,
} from "./history/security-posture/pre-schema.js";
import { decodeSecurityPostureFile, type SecurityPosture } from "./securityPosture.js";
import {
  decodeConfigSnapshotPreSchema,
  type ConfigSnapshotPreSchema,
} from "./history/config-snapshot/pre-schema.js";
import { decodeCodeReviewSessionPreSchema } from "./history/code-review-session/pre-schema.js";
import { decodePublicationPreSchema } from "./history/publication/pre-schema.js";
import { decodePublicationFile, type Publication } from "./publication.js";
import { decodeAgentBindingPreSchema } from "./history/agent-binding/pre-schema.js";
import { decodeAgentBindingFile, type PhaseAgentBinding } from "./phaseAgentBinding.js";
import {
  decodeModelResolutionPreSchema,
  type ModelResolutionPreSchema,
} from "./history/model-resolution/pre-schema.js";
import { decodeModelResolutionV0_47_0 } from "./history/model-resolution/0.47.0.js";
import { decodeModelResolutionFile, type ModelResolution } from "./modelResolution.js";
import {
  decodeGlobalFileReconciliationPreSchema,
  type GlobalFileReconciliationPreSchema,
} from "./history/global-file-reconciliation/pre-schema.js";
import {
  decodeGlobalFileReconciliationFile,
  type GlobalFileEntry,
  type GlobalFileReconciliation,
} from "./globalReconciliation.js";
import {
  decodeCodeReviewFile,
  type CodeReview,
  type CodeReviewFile,
  type PersistedCodeReview,
} from "./codeReview.js";
import {
  decodeComplianceReviewFile,
  type AnyShapeComplianceReview,
  type ComplianceReview,
  type ComplianceReviewFile,
  type PersistedComplianceReview,
} from "./complianceReview.js";
import { decodeCostLedgerFile, type CostLedger } from "./costLedger.js";
import {
  decodeDecisionRecordManifestFile,
  liftFrozenDecisionDoctrine,
  liftFrozenDecisionManifest,
} from "./decisionRecord.js";
import { decodeReviewRecordManifestFile, withUnrecordedReviewDoctrine } from "./reviewRecord.js";
import { decodeReviewRecordManifestV0_29_0 } from "./history/review-record-manifest/0.29.0.js";
import { decodeReviewRecordManifestV0_45_0 } from "./history/review-record-manifest/0.45.0.js";
import { decodeRevisionRecordManifestV0_38_0 } from "./history/revision-record-manifest/0.38.0.js";
import { decodeRevisionRecordManifestV0_45_0 } from "./history/revision-record-manifest/0.45.0.js";
import {
  decodeFindingFateRecordManifestFile,
  type FindingFateRecordManifest,
} from "./findingFateRecord.js";
import {
  decodeRevisionRecordManifestFile,
  withUnrecordedRevisionDoctrine,
  withUnrecordedRevisionRouting,
} from "./revisionRecord.js";
import { decodeFirstReadingFile, type FirstReadingFile } from "./firstReading.js";
import {
  formatConfigParseError,
  formatFirstViolation,
  formatPlanDocumentViolation,
} from "./formatError.js";
import { decodeGateAttributionFile, type GateAttribution } from "./gateAttribution.js";
import { decodeGateReportFile, type GateReportFile } from "./gateReport.js";
import { decodeDecideVerdictsFile, type DecideVerdicts } from "./decideVerdicts.js";
import {
  decodePlanHandDecisionAnswerFile,
  decodeSpecHandDecisionAnswerFile,
  type HandDecisionAnswer,
} from "./handDecisionAnswer.js";
import { decodeAuthoringRecordManifestV0_17_0 } from "./history/authoring-record-manifest/0.17.0.js";
import { decodeAuthoringRecordManifestV0_23_0 } from "./history/authoring-record-manifest/0.23.0.js";
import { decodeAuthoringRecordManifestV0_30_0 } from "./history/authoring-record-manifest/0.30.0.js";
import { decodeAuthoringRecordManifestV0_45_0 } from "./history/authoring-record-manifest/0.45.0.js";
import { decodeAuthoringRecordManifestPreSchema } from "./history/authoring-record-manifest/pre-schema.js";
import { decodeComplianceReviewV0_17_0 } from "./history/compliance-review/0.17.0.js";
import { decodeComplianceReviewV0_32_0 } from "./history/compliance-review/0.32.0.js";
import {
  decodeComplianceReviewPreSchema,
  type ComplianceReviewPreSchema,
} from "./history/compliance-review/pre-schema.js";
import { decodeCostLedgerV0_25_0 } from "./history/cost-ledger/0.25.0.js";
import { decodeCostLedgerV0_26_0 } from "./history/cost-ledger/0.26.0.js";
import { decodeDecisionRecordManifestV0_25_0 } from "./history/decision-record-manifest/0.25.0.js";
import { decodeDecisionRecordManifestV0_28_0 } from "./history/decision-record-manifest/0.28.0.js";
import { decodeDecisionRecordManifestV0_30_0 } from "./history/decision-record-manifest/0.30.0.js";
import { decodeDecisionRecordManifestV0_34_0 } from "./history/decision-record-manifest/0.34.0.js";
import { decodeGateAttributionV0_26_0 } from "./history/gate-attribution/0.26.0.js";
import { decodeGateAttributionV0_31_0 } from "./history/gate-attribution/0.31.0.js";
import { decodeGateAttributionV0_33_0 } from "./history/gate-attribution/0.33.0.js";
import { decodeGateAttributionV0_43_0 } from "./history/gate-attribution/0.43.0.js";
import { decodeGateAttributionV0_45_0 } from "./history/gate-attribution/0.45.0.js";
import { liftBeforeGatelessAttribution, liftUntimedGateAttribution } from "./gateTimeLift.js";
import { decodeGateAttributionPreSchema } from "./history/gate-attribution/pre-schema.js";
import { decodePhaseFileReconciliationV0_17_0 } from "./history/phase-file-reconciliation/0.17.0.js";
import { decodePhaseFileReconciliationV0_26_0 } from "./history/phase-file-reconciliation/0.26.0.js";
import { liftMovedPlannedFiles } from "./deviation.js";
import { decodePhaseFileReconciliationPreSchema } from "./history/phase-file-reconciliation/pre-schema.js";
import { decodeInteractiveSessionV0_26_0 } from "./history/interactive-session/0.26.0.js";
import { decodePhaseRecordManifestV0_17_0 } from "./history/phase-record-manifest/0.17.0.js";
import { decodePhaseRecordManifestV0_26_0 } from "./history/phase-record-manifest/0.26.0.js";
import {
  decodePhaseRecordManifestV0_30_0,
  type PhaseRecordManifestV0_30_0,
} from "./history/phase-record-manifest/0.30.0.js";
import { decodePhaseRecordManifestV0_33_0 } from "./history/phase-record-manifest/0.33.0.js";
import { decodePhaseRecordManifestV0_34_0 } from "./history/phase-record-manifest/0.34.0.js";
import { decodePhaseRecordManifestV0_43_0 } from "./history/phase-record-manifest/0.43.0.js";
import { decodePhaseRecordManifestPreSchema } from "./history/phase-record-manifest/pre-schema.js";
import { decodePhaseStatusV0_20_0 } from "./history/phase-status/0.20.0.js";
import { decodePhaseStatusV0_26_0 } from "./history/phase-status/0.26.0.js";
import { decodePhaseStatusPreSchema } from "./history/phase-status/pre-schema.js";
import { decodePhaxPlanV0_17_0, type PhaxPlanV0_17_0 } from "./history/phax-plan/0.17.0.js";
import { decodePhaxPlanV0_26_0 } from "./history/phax-plan/0.26.0.js";
import { decodePhaxPlanV0_28_0 } from "./history/phax-plan/0.28.0.js";
import { decodePhaxPlanV0_32_0, type PhaxPlanV0_32_0 } from "./history/phax-plan/0.32.0.js";
import { decodePhaxPlanV0_33_0, type PhaxPlanV0_33_0 } from "./history/phax-plan/0.33.0.js";
import { decodePhaxPlanV0_38_0, type PhaxPlanV0_38_0 } from "./history/phax-plan/0.38.0.js";
import { decodePhaxPlanPreSchema, type PhaxPlanPreSchema } from "./history/phax-plan/pre-schema.js";
import { decodePlanApprovalRecordV0_19_0 } from "./history/plan-approval-record/0.19.0.js";
import { decodePlanApprovalRecordV0_25_0 } from "./history/plan-approval-record/0.25.0.js";
import { decodePlanApprovalsPreSchema } from "./history/plan-approvals/pre-schema.js";
import {
  decodePlanDocumentV0_20_0,
  type PlanDocumentV0_20_0,
} from "./history/plan-document/0.20.0.js";
import {
  decodePlanDocumentV0_25_0,
  type PlanDocumentV0_25_0,
} from "./history/plan-document/0.25.0.js";
import {
  decodePlanDocumentV0_26_0,
  type PlanDocumentV0_26_0,
} from "./history/plan-document/0.26.0.js";
import {
  decodePlanDocumentV0_28_0,
  type PlanDocumentV0_28_0,
} from "./history/plan-document/0.28.0.js";
import {
  decodePlanDocumentV0_32_0,
  type PlanDocumentV0_32_0,
} from "./history/plan-document/0.32.0.js";
import {
  decodePlanDocumentV0_33_0,
  type PlanDocumentV0_33_0,
} from "./history/plan-document/0.33.0.js";
import {
  decodePlanDocumentV0_38_0,
  type PlanDocumentV0_38_0,
} from "./history/plan-document/0.38.0.js";
import {
  decodePlanDocumentPreSchema,
  type PlanDocumentPreSchema,
} from "./history/plan-document/pre-schema.js";
import { decodeRegistryV0_17_0 } from "./history/registry/0.17.0.js";
import { decodeRegistryPreSchema } from "./history/registry/pre-schema.js";
import { decodeRunStatusV0_17_0, type RunStatusV0_17_0 } from "./history/run-status/0.17.0.js";
import { decodeRunStatusV0_26_0, type RunStatusV0_26_0 } from "./history/run-status/0.26.0.js";
import { decodeRunStatusV0_33_0, type RunStatusV0_33_0 } from "./history/run-status/0.33.0.js";
import { decodeRunStatusV0_47_0, type RunStatusV0_47_0 } from "./history/run-status/0.47.0.js";
import {
  decodeRunStatusPreSchema,
  type RunStatusPreSchema,
} from "./history/run-status/pre-schema.js";
import { decodeSpecApprovalRecordV0_19_0 } from "./history/spec-approval-record/0.19.0.js";
import { decodeSpecApprovalsPreSchema } from "./history/spec-approvals/pre-schema.js";
import {
  decodeSpecDocumentV0_17_0,
  type SpecDocumentV0_17_0,
} from "./history/spec-document/0.17.0.js";
import {
  decodeSpecDocumentV0_25_0,
  type SpecDocumentV0_25_0,
} from "./history/spec-document/0.25.0.js";
import {
  decodeSpecDocumentV0_27_0,
  type SpecDocumentV0_27_0,
} from "./history/spec-document/0.27.0.js";
import {
  decodeSpecDocumentPreSchema,
  type SpecDocumentPreSchema,
} from "./history/spec-document/pre-schema.js";
import { decodeAcceptanceRequestFile, type AcceptanceRequest } from "./acceptanceRequest.js";
import { decodeInteractiveHandoffFile, type InteractiveHandoffFile } from "./interactiveHandoff.js";
import { decodeInteractiveSessionFile, type InteractiveSession } from "./interactiveSession.js";
import {
  decodePhaxPlanFile,
  type PhaxPlan,
  type PhaxPlanFile,
  type PhaxPlanPhase,
} from "./phaxPlan.js";
import {
  decodePlanDocumentFile,
  type PlanDocument,
  type PlanDocumentFile,
  type PlanDocumentWithoutGateProfile,
} from "./planDocument.js";
import {
  decodePhaseHandoffFile,
  type PhaseHandoff,
  type PhaseHandoffFile,
} from "./phaseHandoff.js";
import { decodeHandoffFindingsFile, type HandoffFindings } from "./handoffFindings.js";
import { decodeDoTaskFile, type DoTaskFile } from "./doTask.js";
import { decodeDoRequestFile, type DoRequestFile } from "./doRequest.js";
import { decodeDoRequestV0_51_0 } from "./history/do-request/0.51.0.js";
import { liftMarkedQuestions } from "./questions.js";
import {
  decodePhaseFileReconciliationFile,
  type PhaseFileReconciliation,
} from "./reconciliation.js";
import { decodeRegistryFile, type Registry } from "./registry.js";
import { describeReportIssue } from "./report.js";
import { CURRENT_STAMPS, PHAX_RELEASE } from "./release.js";
import { decodeCodeReviewV0_29_0 } from "./history/code-review/0.29.0.js";
import { decodeCodeReviewV0_32_0 } from "./history/code-review/0.32.0.js";
import { decodeReviewStopV0_26_0 } from "./history/review-stop/0.26.0.js";
import { decodeReviewStopFile, type ReviewStop } from "./reviewStop.js";
import {
  liftFrozenTokenUsage,
  withLoadedUserConfig,
  withUnrecordedFinish,
  withUnrecordedGateProfile,
  type RunRecordManifest,
  type TokenUsage,
} from "./runRecord.js";
import {
  decodePhaxConfigFile,
  decodePhaxUserOverlayFile,
  type PhaxConfig,
  type PhaxUserOverlay,
} from "./phaxConfigFormat.js";
import {
  decodePhaxConfigPreSchema,
  type PhaxConfigPreSchema,
} from "./history/phax-config/pre-schema.js";
import { decodePhaxConfigV0_48_0 } from "./history/phax-config/0.48.0.js";
import { decodePhaxConfigV0_51_0 } from "./history/phax-config/0.51.0.js";
import {
  decodePhaxUserOverlayPreSchema,
  type PhaxUserOverlayPreSchema,
} from "./history/phax-user-overlay/pre-schema.js";
import { decodeCodeLinkDeclaration } from "./phaxConfig.js";
import {
  SCHEMA_URL_BASE,
  compareReleases,
  parseSchemaUrl,
  schemaUrl,
  type FormatId,
  type PreSchemaFormatId,
  type SchemaBornFormatId,
} from "./schemaUrl.js";
import {
  decodeSpecApprovalRecordFile,
  decodeSpecRecordFile,
  type SpecApprovals,
  type SpecRecord,
} from "./specApprovalRecord.js";
import {
  decodeSpecDocumentFile,
  SURFACE_SUMMARY_PLACEHOLDER,
  type SpecDocument,
  type SpecDocumentFile,
} from "./specDocument.js";
import {
  decodePhaseStatusFile,
  decodeRunStatusFile,
  type PhaseStatus,
  type RunHold,
  type RunStatus,
  type RunStatusFile,
} from "./status.js";

/**
 * A persisted file phax could not read. `message` starts with the file.
 * `reason` tells a caller what it may do with the file: `newer-release`, a
 * document stamped at a release newer than this phax, is never treated as
 * absent nor rewritten (the message says to upgrade phax); `unreadable` is
 * every other failure, which each caller answers as it always has.
 */
export interface PersistedReadError {
  readonly _tag: "PersistedReadError";
  readonly file: string;
  readonly format: FormatId;
  readonly reason: "newer-release" | "unreadable";
  readonly message: string;
}

/** A fact phax needs that a document written before `$schema` never recorded. */
export interface MissingFact {
  readonly fact: string;
}

type Decode<T> = (input: unknown) => Result.Result<T, Schema.SchemaError>;

/** How one persisted format is read: its two decoders and their steps to the in-memory value. */
export interface PersistedSpec<Current, PreSchema, InMemory> {
  readonly format: PreSchemaFormatId;
  readonly label: string;
  readonly file: string;
  readonly decodeCurrent: Decode<Current>;
  readonly decodePreSchema: Decode<PreSchema>;
  readonly fromCurrent: (value: Current) => InMemory;
  readonly fromPreSchema: (value: PreSchema) => Result.Result<InMemory, MissingFact>;
  /** How the current decoder's first violation reads; `formatFirstViolation` when absent. */
  readonly formatViolation?: ViolationFormatter;
  /**
   * How the pre-schema decoder's refusal reads, after the file; when absent, the
   * pre-schema refusal names the shape and the decoder's first violation.
   */
  readonly formatPreSchemaViolation?: ViolationFormatter;
  /**
   * Whether a document with its own `$schema` key is still read as pre-schema:
   * a format whose older shape allowed a `$schema` of its own. Absent, only a
   * document without `$schema` is.
   */
  readonly readsAsPreSchema?: (document: Readonly<Record<string, unknown>>) => boolean;
}

type ViolationFormatter = (input: unknown, err: Schema.SchemaError) => string;

function isDocumentObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readError(file: string, format: FormatId, message: string): PersistedReadError {
  return {
    _tag: "PersistedReadError",
    file,
    format,
    reason: "unreadable",
    message: `${file}: ${message}`,
  };
}

/**
 * Reads one parsed JSON document as a persisted format. Never throws. In order:
 * 1. a non-object fails;
 * 2. a document whose `$schema` names this format at a release newer than
 *    `PHAX_RELEASE` is refused with reason `newer-release`, so it is never
 *    rewritten without the fields that release added;
 * 3. any other document with its own `$schema` key is read only by
 *    `decodeCurrent`, unless the spec's `readsAsPreSchema` claims it;
 * 4. a document without `$schema` is read only by `decodePreSchema`, then
 *    `fromPreSchema`, which refuses when a fact phax needs is missing.
 */
export function readPersisted<Current, PreSchema, InMemory>(
  input: unknown,
  spec: PersistedSpec<Current, PreSchema, InMemory>,
): Result.Result<InMemory, PersistedReadError> {
  const { file, format, label } = spec;
  if (!isDocumentObject(input)) {
    return Result.fail(readError(file, format, `a ${label} is a JSON object`));
  }
  if (Object.hasOwn(input, "$schema") && spec.readsAsPreSchema?.(input) !== true) {
    return readCurrent(input, spec);
  }
  const preSchema = spec.decodePreSchema(input);
  if (Result.isFailure(preSchema)) {
    return Result.fail(
      readError(
        file,
        format,
        spec.formatPreSchemaViolation === undefined
          ? `${label} without $schema is not in the pre-schema shape — older than the first release that writes $schema, or damaged (${formatFirstViolation(preSchema.failure)})`
          : spec.formatPreSchemaViolation(input, preSchema.failure),
      ),
    );
  }
  const stepped = spec.fromPreSchema(preSchema.success);
  if (Result.isFailure(stepped)) {
    return Result.fail(
      readError(
        file,
        format,
        `${label} written before $schema lacks ${stepped.failure.fact}, which phax needs — not supported`,
      ),
    );
  }
  return Result.succeed(stepped.success);
}

/**
 * Step 2 of `readPersisted`: the `newer-release` refusal of a document whose
 * `$schema` names `format` at a release newer than `PHAX_RELEASE`, or undefined.
 */
function newerStampError(
  input: Readonly<Record<string, unknown>>,
  {
    file,
    format,
    label,
  }: { readonly file: string; readonly format: FormatId; readonly label: string },
): PersistedReadError | undefined {
  const named = parseSchemaUrl(input["$schema"]);
  if (
    named === undefined ||
    named.formatId !== format ||
    compareReleases(named.release, PHAX_RELEASE) <= 0
  ) {
    return undefined;
  }
  return {
    ...readError(
      file,
      format,
      `${label} ${named.release} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
    ),
    reason: "newer-release",
  };
}

/** Steps 2 and 3 of `readPersisted`, shared by both readers: a document with its own `$schema` key. */
function readCurrent<Current, InMemory>(
  input: Readonly<Record<string, unknown>>,
  spec: {
    readonly format: FormatId;
    readonly label: string;
    readonly file: string;
    readonly decodeCurrent: Decode<Current>;
    readonly fromCurrent: (value: Current) => InMemory;
    readonly formatViolation?: ViolationFormatter;
  },
): Result.Result<InMemory, PersistedReadError> {
  const { file, format } = spec;
  const newer = newerStampError(input, spec);
  if (newer !== undefined) return Result.fail(newer);
  const current = spec.decodeCurrent(input);
  if (Result.isFailure(current)) {
    const message =
      spec.formatViolation === undefined
        ? formatFirstViolation(current.failure)
        : spec.formatViolation(input, current.failure);
    return Result.fail(readError(file, format, message));
  }
  return Result.succeed(spec.fromCurrent(current.success));
}

/** How a format born with `$schema` is read: its one decoder and its step to the in-memory value. */
export interface SchemaBornPersistedSpec<Current, InMemory> {
  readonly format: SchemaBornFormatId;
  readonly label: string;
  readonly file: string;
  readonly decodeCurrent: Decode<Current>;
  readonly fromCurrent: (value: Current) => InMemory;
}

/**
 * Reads one parsed JSON document as a format born with `$schema`. Never
 * throws. A non-object fails, and a document with its own `$schema` key is
 * read exactly as `readPersisted` reads one. A document without `$schema`
 * fails: phax wrote every document of the format with one, so there is no
 * pre-schema decoder to try.
 */
export function readSchemaBornPersisted<Current, InMemory>(
  input: unknown,
  spec: SchemaBornPersistedSpec<Current, InMemory>,
): Result.Result<InMemory, PersistedReadError> {
  const { file, format, label } = spec;
  if (!isDocumentObject(input)) {
    return Result.fail(readError(file, format, `a ${label} is a JSON object`));
  }
  if (Object.hasOwn(input, "$schema")) return readCurrent(input, spec);
  return Result.fail(
    readError(file, format, `${label} has no $schema — every ${label} is written with one`),
  );
}

type Reader<T> = (file: string, input: unknown) => Result.Result<T, PersistedReadError>;

/**
 * A run file as read, tagged with the shape it was written in: `current` for a
 * document with `$schema` (its value without `$schema`), `pre-schema` for one
 * written before it (its value as the reader's `fromPreSchema` gives it).
 */
export type RunFileRead<Current, PreSchema = Current> =
  | { readonly shape: "current"; readonly value: Current }
  | { readonly shape: "pre-schema"; readonly value: PreSchema };

/** How one run file is read: its two decoders, and the pre-schema value's step to what its reader answers. */
interface RunFileSpec<CurrentFile extends { readonly $schema: string }, PreSchema, PreSchemaValue> {
  readonly format: PreSchemaFormatId;
  readonly label: string;
  readonly file: string;
  readonly decodeCurrent: Decode<CurrentFile>;
  readonly decodePreSchema: Decode<PreSchema>;
  readonly fromPreSchema: (value: PreSchema) => PreSchemaValue;
  /** How either decoder's refusal reads, after the file; `readPersisted`'s wording when absent. */
  readonly formatViolation?: ViolationFormatter;
  /** A document with `$schema` the format still reads as pre-schema (`PersistedSpec`). */
  readonly readsAsPreSchema?: (document: Readonly<Record<string, unknown>>) => boolean;
}

/**
 * Reads one parsed JSON document as a run file, through `readPersisted`: a
 * document with `$schema` is read by the current decoder and answered as
 * `current` without its `$schema`; one without (or one the spec's
 * `readsAsPreSchema` claims) is read by the frozen pre-schema decoder and
 * answered as `pre-schema`. Never throws.
 */
function readRunFile<CurrentFile extends { readonly $schema: string }, PreSchema, PreSchemaValue>(
  input: unknown,
  spec: RunFileSpec<CurrentFile, PreSchema, PreSchemaValue>,
): Result.Result<RunFileRead<Omit<CurrentFile, "$schema">, PreSchemaValue>, PersistedReadError> {
  return readPersisted<
    CurrentFile,
    PreSchema,
    RunFileRead<Omit<CurrentFile, "$schema">, PreSchemaValue>
  >(input, {
    format: spec.format,
    label: spec.label,
    file: spec.file,
    decodeCurrent: spec.decodeCurrent,
    decodePreSchema: spec.decodePreSchema,
    fromCurrent: ({ $schema: _schema, ...value }) => ({ shape: "current", value }),
    fromPreSchema: (value) =>
      Result.succeed({ shape: "pre-schema", value: spec.fromPreSchema(value) }),
    ...(spec.formatViolation === undefined
      ? {}
      : { formatViolation: spec.formatViolation, formatPreSchemaViolation: spec.formatViolation }),
    ...(spec.readsAsPreSchema === undefined ? {} : { readsAsPreSchema: spec.readsAsPreSchema }),
  });
}

/**
 * Reads a run's `code-review-session.json`. One written before `$schema`
 * (version 1) carries every fact the stamped one does, so its value is lifted
 * by dropping `version`.
 */
export const readCodeReviewSessionFile: Reader<RunFileRead<CodeReviewSession>> = (file, input) =>
  readRunFile(input, {
    format: "code-review-session",
    label: "code review session",
    file,
    decodeCurrent: decodeCodeReviewSessionFile,
    decodePreSchema: decodeCodeReviewSessionPreSchema,
    fromPreSchema: ({ version: _version, ...session }) => session,
  });

/**
 * Reads a run's `adjust-plan-sessions/<plan slug>/session.json`. One written
 * before `$schema` (version 1) carries every fact the stamped one does, so its
 * value is lifted by dropping `version`. A stamped one that still carries
 * `version` is refused.
 */
export const readAdjustPlanSessionFile: Reader<RunFileRead<AdjustPlanSession>> = (file, input) =>
  readRunFile(input, {
    format: "adjust-plan-session",
    label: "adjust-plan session",
    file,
    decodeCurrent: decodeAdjustPlanSessionFile,
    decodePreSchema: decodeAdjustPlanSessionPreSchema,
    fromPreSchema: ({ version: _version, ...session }) => session,
  });

/**
 * Reads a run's `publication.json`. One written before `$schema` (version 1)
 * carries every fact the stamped one does, so its value is lifted by dropping
 * `version`. A stamped one that still carries `version` is refused.
 */
export const readPublicationFile: Reader<RunFileRead<Publication>> = (file, input) =>
  readRunFile(input, {
    format: "publication",
    label: "publication record",
    file,
    decodeCurrent: decodePublicationFile,
    decodePreSchema: decodePublicationPreSchema,
    fromPreSchema: ({ version: _version, ...publication }) => publication,
  });

/**
 * Reads a phase's `agent-binding.json`. One written before `$schema`
 * (version 1) carries every fact the stamped one does, so its value is lifted
 * by dropping `version`. A stamped one that still carries `version` is refused.
 */
export const readAgentBindingFile: Reader<RunFileRead<PhaseAgentBinding>> = (file, input) =>
  readRunFile(input, {
    format: "agent-binding",
    label: "agent binding",
    file,
    decodeCurrent: decodeAgentBindingFile,
    decodePreSchema: decodeAgentBindingPreSchema,
    fromPreSchema: ({ version: _version, ...binding }) => binding,
  });

/**
 * Reads a phase's `model-resolution.json`. One written before `$schema` is
 * answered in its frozen shape, never lifted: one written before 0.45.0 has no
 * route, which the current shape requires. One stamped below the format's
 * current stamp is read by the frozen 0.47.0 decoder and answered as `current`
 * without its `$schema`, unchanged: its seven families are a subset of the
 * current ones. A caller that needs only the selection reads it from either
 * shape through `modelResolutionSelection`.
 */
export const readModelResolutionFile: Reader<
  RunFileRead<ModelResolution, ModelResolutionPreSchema>
> = (file, input) => {
  if (isDocumentObject(input) && isStampedBelowCurrent("model-resolution", input)) {
    const older = decodeModelResolutionV0_47_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "model-resolution", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...value } = older.success;
    return Result.succeed({ shape: "current", value });
  }
  return readRunFile(input, {
    format: "model-resolution",
    label: "model resolution",
    file,
    decodeCurrent: decodeModelResolutionFile,
    decodePreSchema: decodeModelResolutionPreSchema,
    fromPreSchema: (resolution) => resolution,
  });
};

/** What a phase resolved to, as every shape of `model-resolution.json` records it. */
type ModelResolutionSelection = ModelResolution["selected"] | ModelResolutionPreSchema["selected"];

/** The provider, model and thinking level a read model resolution selected, from any shape. */
export function modelResolutionSelection(
  read: RunFileRead<ModelResolution, ModelResolutionPreSchema>,
): ModelResolutionSelection {
  return read.value.selected;
}

type GlobalFileEntryPreSchema = GlobalFileReconciliationPreSchema["files"][number];

/** An entry as phax reads it: one written before review corrections gets `reviewCorrectedInPhases: []`. */
function liftGlobalFileEntry(entry: GlobalFileEntryPreSchema): GlobalFileEntry {
  return "reviewCorrectedInPhases" in entry ? entry : { ...entry, reviewCorrectedInPhases: [] };
}

/**
 * Reads a run's `global-file-reconciliation.json`. One written before `$schema`
 * is read in either of its two unversioned shapes, and every entry written
 * before review corrections is lifted with `reviewCorrectedInPhases: []`. A
 * stamped one that carries `version` is refused.
 */
export const readGlobalFileReconciliationFile: Reader<RunFileRead<GlobalFileReconciliation>> = (
  file,
  input,
) =>
  readRunFile(input, {
    format: "global-file-reconciliation",
    label: "global file reconciliation",
    file,
    decodeCurrent: decodeGlobalFileReconciliationFile,
    decodePreSchema: decodeGlobalFileReconciliationPreSchema,
    fromPreSchema: ({ files, unplanned, missing, attentionPoints }) => ({
      files: files.map(liftGlobalFileEntry),
      unplanned: unplanned.map(liftGlobalFileEntry),
      missing: missing.map(liftGlobalFileEntry),
      attentionPoints: attentionPoints.map(liftGlobalFileEntry),
    }),
  });

/**
 * Reads a run's `config-snapshot.json`. One written before `$schema`
 * (version 1) is answered in its frozen shape, never lifted: `phax resume`
 * takes only the current shape (`currentShapeOnly`), and a record reader may
 * show the older one as written. A stamped one that carries `version` is
 * refused.
 */
export const readConfigSnapshotFile: Reader<
  RunFileRead<ConfigSnapshot, ConfigSnapshotPreSchema>
> = (file, input) =>
  readRunFile(input, {
    format: "config-snapshot",
    label: "config snapshot",
    file,
    decodeCurrent: decodeConfigSnapshotFile,
    decodePreSchema: decodeConfigSnapshotPreSchema,
    fromPreSchema: (snapshot) => snapshot,
  });

/**
 * Reads a phase's `security.json`. One written before `$schema` (versions 1
 * to 5) is answered in its frozen shape, never lifted: every live reader takes
 * only the current shape (`currentShapeOnly`). A stamped one that carries
 * `version` is refused.
 */
export const readSecurityPostureFile: Reader<
  RunFileRead<SecurityPosture, SecurityPosturePreSchema>
> = (file, input) =>
  readRunFile(input, {
    format: "security-posture",
    label: "security posture",
    file,
    decodeCurrent: decodeSecurityPostureFile,
    decodePreSchema: decodeSecurityPosturePreSchema,
    fromPreSchema: (posture) => posture,
  });

/** The URLs that name a published format's shape: any other `$schema` names none. */
const PUBLISHED_SCHEMA_PREFIX = `${SCHEMA_URL_BASE}/`;

/**
 * Whether a phax.json with its own `$schema` key is still in the 0.47 shape: its
 * `$schema` is a string outside the published schema URLs, as the relative path
 * of the local editor schema phax 0.47 wrote is.
 */
function phaxConfigNamesNoPublishedShape(document: Readonly<Record<string, unknown>>): boolean {
  const url = document["$schema"];
  return typeof url === "string" && !url.startsWith(PUBLISHED_SCHEMA_PREFIX);
}

/**
 * The refusal of a phax.json that names no published shape (no `$schema`, or
 * one outside the published URLs) and carries no `version` either: the 0.47
 * shape requires `version`, so it is not in that shape, and `phax schema
 * upgrade` cannot stamp it. The refusal names the `$schema` to add by hand.
 * Undefined for any other phax.json.
 */
function unstampedPhaxConfigError(
  file: string,
  input: Readonly<Record<string, unknown>>,
): PersistedReadError | undefined {
  const named = Object.hasOwn(input, "$schema");
  if (named && !phaxConfigNamesNoPublishedShape(input)) return undefined;
  if (Object.hasOwn(input, "version")) return undefined;
  const missing = named
    ? `its "$schema" ${JSON.stringify(input["$schema"])} names no published shape`
    : `it has no "$schema"`;
  return readError(
    file,
    "phax-config",
    `phax.json names no published shape: ${missing}, and no "version" of the 0.47 shape — add "$schema": "${currentSchemaUrl("phax-config")}" as its first key`,
  );
}

/** phax.json as read: its current value, or its 0.47 value in the frozen type. */
export type PhaxConfigRead = RunFileRead<PhaxConfig, PhaxConfigPreSchema>;

/** How phax prints a phax.json refusal: every issue, one per line. */
const invalidPhaxConfig: ViolationFormatter = (input, err) =>
  `invalid phax.json:\n${formatConfigParseError(input, err)}`;

/**
 * Reads phax.json, the project's configuration layer. A stamped one is read in
 * its current shape, `$schema` dropped, and refused when it carries `version`
 * or a key it does not name. One in the 0.47 shape (no `$schema`, or a
 * `$schema` that names no published format, beside `version`) is read by the
 * frozen pre-schema module and answered in that frozen type, never lifted. One
 * with neither a published `$schema` nor `version` is refused naming the
 * `$schema` to add. A stamp newer than
 * this phax is refused naming the file and saying to upgrade phax. One stamped
 * at or after 0.48.0 and below 0.51.0 is read by the frozen 0.48.0 module, and
 * one stamped at or after 0.51.0 and below the format's current stamp by the
 * frozen 0.51.0 module; either is answered as `current`, its value unchanged:
 * the current shape only adds optional keys to them. One stamped below 0.48.0, where no shape
 * is known, is refused naming the `$schema` to write instead, as the schemas
 * package refuses it.
 */
export const readPhaxConfigFile: Reader<PhaxConfigRead> = (file, input) => {
  const refused = isDocumentObject(input)
    ? (unstampedPhaxConfigError(file, input) ??
      shapelessConfigStampError("phax-config", file, input))
    : undefined;
  if (refused !== undefined) return Result.fail(refused);
  const olderDecode = isDocumentObject(input) ? olderPhaxConfigDecoder(input) : undefined;
  if (isDocumentObject(input) && olderDecode !== undefined) {
    const older = olderDecode(input);
    if (Result.isFailure(older)) {
      return Result.fail(
        readError(
          file,
          "phax-config",
          olderStampKeyRefusal(input) ?? invalidPhaxConfig(input, older.failure),
        ),
      );
    }
    const { $schema: _schema, ...value } = older.success;
    return Result.succeed({ shape: "current", value });
  }
  return readRunFile(input, {
    format: "phax-config",
    label: "phax.json",
    file,
    decodeCurrent: decodePhaxConfigFile,
    decodePreSchema: decodePhaxConfigPreSchema,
    fromPreSchema: (config) => config,
    formatViolation: invalidPhaxConfig,
    readsAsPreSchema: phaxConfigNamesNoPublishedShape,
  });
};

/** A user overlay as read: its current value, or its 0.47 value in the frozen type. */
export type PhaxUserOverlayRead = RunFileRead<PhaxUserOverlay, PhaxUserOverlayPreSchema>;

/** How phax prints a user overlay's refusal: every issue, one per line. */
const invalidPhaxUserOverlay: ViolationFormatter = (input, err) =>
  `invalid configuration overlay:\n${formatConfigParseError(input, err)}`;

/**
 * Reads a user overlay, phax.local.json beside phax.json or config.json in the
 * phax home. A stamped one is read in its current shape, `$schema` dropped, and
 * refused when it carries `version` or a key it does not name. One without
 * `$schema` is in the 0.47 shape: read by the frozen pre-schema module and
 * answered in that frozen type, never lifted. Any `$schema` is a stamp: one
 * outside the published URLs is refused by the current decoder, one newer
 * than this phax is refused naming the file and saying to upgrade phax, and
 * one below the format's current stamp, where no shape is known, is refused
 * naming the `$schema` to write instead, as the schemas package refuses it.
 */
export const readPhaxUserOverlayFile: Reader<PhaxUserOverlayRead> = (file, input) => {
  const older = isDocumentObject(input)
    ? shapelessConfigStampError("phax-user-overlay", file, input)
    : undefined;
  if (older !== undefined) return Result.fail(older);
  return readRunFile(input, {
    format: "phax-user-overlay",
    label: "configuration overlay",
    file,
    decodeCurrent: decodePhaxUserOverlayFile,
    decodePreSchema: decodePhaxUserOverlayPreSchema,
    fromPreSchema: (overlay) => overlay,
    formatViolation: invalidPhaxUserOverlay,
  });
};

/** The two configuration layer formats: phax.json, and a user overlay. */
type ConfigLayerFormat = "phax-config" | "phax-user-overlay";

const CONFIG_LAYER_LABELS: Readonly<Record<ConfigLayerFormat, string>> = {
  "phax-config": "phax.json",
  "phax-user-overlay": "configuration overlay",
};

/**
 * The first release of each configuration layer format with a stamped shape:
 * phax-config's frozen 0.48.0 shape, and phax-user-overlay's current stamp (it
 * has no older stamped shape).
 */
const FIRST_STAMPED_CONFIG_RELEASE: Readonly<Record<ConfigLayerFormat, string>> = {
  "phax-config": "0.48.0",
  "phax-user-overlay": CURRENT_STAMPS["phax-user-overlay"],
};

/** The release of phax-config's frozen 0.51.0 shape, the first that takes `do`. */
const PHAX_CONFIG_DO_RELEASE = "0.51.0";

/**
 * The release phax.json's `$schema` names when it names phax-config at or after
 * 0.48.0 and below its current stamp (a layer in a frozen older shape, which
 * the schemas package reads by that shape too), else undefined.
 */
function olderPhaxConfigRelease(input: Readonly<Record<string, unknown>>): string | undefined {
  const named = parseSchemaUrl(input["$schema"]);
  return named !== undefined &&
    named.formatId === "phax-config" &&
    compareReleases(named.release, FIRST_STAMPED_CONFIG_RELEASE["phax-config"]) >= 0 &&
    compareReleases(named.release, CURRENT_STAMPS["phax-config"]) < 0
    ? named.release
    : undefined;
}

/** Whether phax.json's `$schema` names phax-config at an older stamped release. */
function isOlderPhaxConfigStamp(input: Readonly<Record<string, unknown>>): boolean {
  return olderPhaxConfigRelease(input) !== undefined;
}

/**
 * The frozen decoder of an older-stamped phax.json: the 0.48.0 module for a
 * stamp from 0.48.0 below 0.51.0, the 0.51.0 module for a stamp from 0.51.0
 * below the current one; undefined for any other stamp.
 */
function olderPhaxConfigDecoder(
  input: Readonly<Record<string, unknown>>,
): typeof decodePhaxConfigV0_48_0 | typeof decodePhaxConfigV0_51_0 | undefined {
  const release = olderPhaxConfigRelease(input);
  if (release === undefined) return undefined;
  return compareReleases(release, PHAX_CONFIG_DO_RELEASE) < 0
    ? decodePhaxConfigV0_48_0
    : decodePhaxConfigV0_51_0;
}

/** The keys only a later stamp takes than `release`: `finishes`, and `do` below 0.51.0. */
function keysNewerThan(release: string): readonly string[] {
  return compareReleases(release, PHAX_CONFIG_DO_RELEASE) < 0 ? ["do", "finishes"] : ["finishes"];
}

/** Whether a phax.json that did not read is refused only for a key that its older stamp does not
 *  take. */
export function isOlderStampRefusal(input: unknown): boolean {
  return (
    isDocumentObject(input) &&
    isOlderPhaxConfigStamp(input) &&
    olderStampKeyRefusal(input) !== undefined
  );
}

/**
 * The refusal of a phax.json stamped at an older release whose only problem is
 * keys that only a later stamp takes (`finishes` under any older stamp, `do`
 * under a stamp below 0.51.0), or undefined. It names the keys, the stamp the
 * file has and the current one, which takes them, and `phax schema upgrade`,
 * which restamps the file.
 */
function olderStampKeyRefusal(input: Readonly<Record<string, unknown>>): string | undefined {
  const release = olderPhaxConfigRelease(input);
  const decode = olderPhaxConfigDecoder(input);
  if (release === undefined || decode === undefined) return undefined;
  const newer = keysNewerThan(release).filter((key) => Object.hasOwn(input, key));
  if (newer.length === 0) return undefined;
  const rest = Object.fromEntries(Object.entries(input).filter(([key]) => !newer.includes(key)));
  if (Result.isFailure(decode(rest))) return undefined;
  const keys =
    newer.length === 1
      ? `a \`${newer[0]}\` key, which only phax.json`
      : `the keys ${newer.map((key) => `\`${key}\``).join(" and ")}, which only phax.json`;
  return [
    `phax.json stamped ${release} has ${keys} stamped "${currentSchemaUrl("phax-config")}" takes`,
    "help: run `phax schema upgrade` to restamp it, then commit `phax.json`",
  ].join("\n");
}

/**
 * The refusal of a configuration layer whose `$schema` names its own format at
 * a release below the format's first stamped shape, or undefined. No shape is
 * known at such a release (or a development build wrote it): the schemas
 * package refuses it too. The refusal names the `$schema` to write instead.
 */
function shapelessConfigStampError(
  format: ConfigLayerFormat,
  file: string,
  input: Readonly<Record<string, unknown>>,
): PersistedReadError | undefined {
  const named = parseSchemaUrl(input["$schema"]);
  if (
    named === undefined ||
    named.formatId !== format ||
    compareReleases(named.release, FIRST_STAMPED_CONFIG_RELEASE[format]) >= 0
  ) {
    return undefined;
  }
  return readError(
    file,
    format,
    `${CONFIG_LAYER_LABELS[format]} stamped ${named.release}: no ${format} shape is known at that release — set its "$schema" to "${currentSchemaUrl(format)}"`,
  );
}

/**
 * A configuration layer's shape as its bridge reader (`readPhaxConfigFile`,
 * `readPhaxUserOverlayFile`) tells it, from its stamp alone, before any
 * decode: `pre-schema` for a layer in the 0.47 shape (no `$schema`, or, for
 * phax.json, a `$schema` that names no published format; a phax.json also
 * carries `version`, and one without it is refused naming the `$schema` to
 * add), `older` for a phax.json stamped at or after 0.48.0 and below the
 * format's current stamp (read by the frozen 0.48.0 or 0.51.0 module, and restamped by
 * `phax schema upgrade`), else `current`. A
 * stamp that names another format, or no shape at all, is refused, a stamp of
 * the format below its first stamped shape (no shape is known there) is
 * refused, and a stamp newer than this phax is refused (`newer-release`)
 * naming the file and saying to upgrade phax. A `current` or `older` layer may
 * still be refused by its decoder, which this does not run.
 */
export function classifyConfigLayerStamp(
  format: ConfigLayerFormat,
  file: string,
  input: Readonly<Record<string, unknown>>,
): Result.Result<"current" | "older" | "pre-schema", PersistedReadError> {
  if (format === "phax-config") {
    const unstamped = unstampedPhaxConfigError(file, input);
    if (unstamped !== undefined) return Result.fail(unstamped);
    if (phaxConfigNamesNoPublishedShape(input)) return Result.succeed("pre-schema");
  }
  if (!Object.hasOwn(input, "$schema")) return Result.succeed("pre-schema");
  const named = parseSchemaUrl(input["$schema"]);
  if (named === undefined || named.formatId !== format) {
    return Result.fail(
      readError(
        file,
        format,
        `$schema ${JSON.stringify(input["$schema"])} names no ${format} shape`,
      ),
    );
  }
  const shapeless = shapelessConfigStampError(format, file, input);
  if (shapeless !== undefined) return Result.fail(shapeless);
  const newer = newerStampError(input, { file, format, label: CONFIG_LAYER_LABELS[format] });
  if (newer !== undefined) return Result.fail(newer);
  return Result.succeed(
    format === "phax-config" && isOlderPhaxConfigStamp(input) ? "older" : "current",
  );
}

/**
 * Reads the `code` key of phax.json alone, in either shape, so no other
 * configuration problem blocks what needs only the link (a plan's approval):
 * the checkout's root, relative to the repository. The stamp is classified as
 * `readPhaxConfigFile` classifies it (`classifyConfigLayerStamp`): a stamp
 * newer than this phax is refused (`newer-release`), and a published URL that
 * names another format, or no shape at all, is refused. Null when phax.json
 * declares no `code`.
 */
export function readPhaxConfigCode(
  file: string,
  input: unknown,
): Result.Result<{ readonly root: string } | null, PersistedReadError> {
  const spec = { file, format: "phax-config", label: "phax.json" } as const;
  if (!isDocumentObject(input)) {
    return Result.fail(readError(file, spec.format, `a ${spec.label} is a JSON object`));
  }
  const stamp = classifyConfigLayerStamp(spec.format, file, input);
  if (Result.isFailure(stamp)) return Result.fail(stamp.failure);
  if (!Object.hasOwn(input, "code")) return Result.succeed(null);
  const declaration = { code: input["code"] };
  const decoded = decodeCodeLinkDeclaration(declaration);
  if (Result.isFailure(decoded)) {
    return Result.fail(
      readError(
        file,
        spec.format,
        `invalid code link:\n${formatConfigParseError(declaration, decoded.failure)}`,
      ),
    );
  }
  return Result.succeed(decoded.success.code);
}

/** The file a live-run reader read, as its refusal of a pre-schema read names it. */
interface LiveRunFile {
  readonly file: string;
  readonly format: FormatId;
  readonly label: string;
}

/**
 * The live-run pattern: the current value of a run file a `read<Format>File`
 * reader read, or, for a file written before `$schema`, a `PersistedReadError`
 * (reason `unreadable`) whose message is `<file>: a <label> written before
 * $schema (pre-schema, version <n>) is read only as a record — finish this run
 * with the phax that started it`. The pre-schema value is never lifted.
 */
export function currentShapeOnly<Current, PreSchema extends { readonly version: number }>(
  read: RunFileRead<Current, PreSchema>,
  { file, format, label }: LiveRunFile,
): Result.Result<Current, PersistedReadError> {
  if (read.shape === "current") return Result.succeed(read.value);
  return Result.fail(
    readError(
      file,
      format,
      `a ${label} written before $schema (pre-schema, version ${String(read.value.version)}) is read only as a record — finish this run with the phax that started it`,
    ),
  );
}

/**
 * The `$schema` phax writes for `formatId`: its current stamp, which names the
 * format's current shape (the release that last changed it, or the running
 * version while it has a `next` snapshot), not the running version.
 */
export function currentSchemaUrl(formatId: FormatId): string {
  return schemaUrl(formatId, CURRENT_STAMPS[formatId]);
}

/**
 * `value` as the file phax writes: `$schema` first, naming `formatId`'s
 * current shape (`currentSchemaUrl`), then the value's own keys.
 */
export function withSchemaUrl<T extends object>(
  formatId: FormatId,
  value: T,
): { readonly $schema: string } & T {
  return { $schema: currentSchemaUrl(formatId), ...value };
}

/**
 * Reads `~/.phax/registry.json`. The pre-schema registry carries every fact
 * phax needs. One stamped below the format's current stamp is read by the
 * frozen 0.17.0 decoder and lifted unchanged: its run states are a subset of
 * the current ones.
 */
export const readRegistryFile: Reader<Registry> = (file, input) => {
  if (isDocumentObject(input) && isStampedBelowCurrent("registry", input)) {
    const older = decodeRegistryV0_17_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "registry", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...registry } = older.success;
    return Result.succeed(registry);
  }
  return readPersisted(input, {
    format: "registry",
    label: "run registry",
    file,
    decodeCurrent: decodeRegistryFile,
    decodePreSchema: decodeRegistryPreSchema,
    fromCurrent: ({ $schema: _schema, ...registry }) => registry,
    fromPreSchema: ({ version: _version, ...registry }) => Result.succeed(registry),
  });
};

/**
 * A run-status.json an earlier phax wrote, in its own frozen type and named by
 * the shape it was read in: the 0.47.0 shape (phax 0.47.0 through 0.53.x),
 * the 0.33.0 shape (phax 0.33.0 through 0.46.x), the 0.26.0 shape, the 0.17.0
 * shape, or the pre-schema shape. Never lifted into the current type: this
 * phax reads it and never writes it.
 */
type LegacyRunStatus =
  | { readonly stamp: "0.47.0"; readonly status: RunStatusV0_47_0 }
  | { readonly stamp: "0.33.0"; readonly status: RunStatusV0_33_0 }
  | { readonly stamp: "0.26.0"; readonly status: RunStatusV0_26_0 }
  | { readonly stamp: "0.17.0"; readonly status: RunStatusV0_17_0 }
  | { readonly stamp: "pre-schema"; readonly status: RunStatusPreSchema };

/** The shape a legacy run-status.json was read in. */
export type LegacyRunStatusStamp = LegacyRunStatus["stamp"];

/** A run's `run-status.json` as read: the current status, or a legacy file in its own type. */
export type RunStatusRead =
  | { readonly kind: "current"; readonly status: RunStatus }
  | ({ readonly kind: "legacy" } & LegacyRunStatus);

/**
 * The shape an earlier phax wrote a parsed `run-status.json` in, by its stamp
 * alone, or null for a document this phax writes or one that is not a JSON
 * object: a document without `$schema` is pre-schema; one whose `$schema`
 * names run-status below its current stamp is 0.47.0 when stamped 0.47.0 or
 * later, 0.33.0 when stamped 0.33.0 or later, 0.26.0 when stamped 0.26.0 or
 * later, else 0.17.0. A document whose stamp is legacy but whose shape is
 * damaged is still legacy: no phax of this release wrote it.
 */
export function legacyRunStatusStampOf(input: unknown): LegacyRunStatusStamp | null {
  if (!isDocumentObject(input)) return null;
  if (!Object.hasOwn(input, "$schema")) return "pre-schema";
  if (isStampedAtOrAbove("run-status", input, "0.47.0")) return "0.47.0";
  if (isStampedAtOrAbove("run-status", input, "0.33.0")) return "0.33.0";
  if (isStampedAtOrAbove("run-status", input, "0.26.0")) return "0.26.0";
  if (isStampedBelowCurrent("run-status", input)) return "0.17.0";
  return null;
}

function legacyRunStatus<T>(
  file: string,
  decoded: Result.Result<T, Schema.SchemaError>,
  read: (status: T) => RunStatusRead,
): Result.Result<RunStatusRead, PersistedReadError> {
  return Result.isFailure(decoded)
    ? Result.fail(readError(file, "run-status", formatFirstViolation(decoded.failure)))
    : Result.succeed(read(decoded.success));
}

/**
 * Reads a run's `run-status.json`: the current status, or a legacy file read
 * by its own frozen decoder. One stamped 0.47.0 or later, below the format's
 * current stamp, is read by the frozen 0.47.0 decoder; one stamped 0.33.0 or
 * later by the frozen 0.33.0 decoder; one stamped 0.26.0 or later by the
 * frozen 0.26.0 decoder; one stamped earlier by the frozen 0.17.0 decoder;
 * one without `$schema` by the frozen pre-schema decoder. None is lifted: a
 * writer refuses it (src/app/runStatusStore.ts), and a command that only
 * reads takes `runStatusView` of it. A current-stamp document without
 * `security`, `providerPriority`, `finish` or `fix` is refused.
 */
export const readRunStatusFile: Reader<RunStatusRead> = (file, input) => {
  const stamp = legacyRunStatusStampOf(input);
  if (stamp === "0.47.0") {
    return legacyRunStatus(file, decodeRunStatusV0_47_0(input), (status) => ({
      kind: "legacy",
      stamp,
      status,
    }));
  }
  if (stamp === "0.33.0") {
    return legacyRunStatus(file, decodeRunStatusV0_33_0(input), (status) => ({
      kind: "legacy",
      stamp,
      status,
    }));
  }
  if (stamp === "0.26.0") {
    return legacyRunStatus(file, decodeRunStatusV0_26_0(input), (status) => ({
      kind: "legacy",
      stamp,
      status,
    }));
  }
  if (stamp === "0.17.0") {
    return legacyRunStatus(file, decodeRunStatusV0_17_0(input), (status) => ({
      kind: "legacy",
      stamp,
      status,
    }));
  }
  return readPersisted<RunStatusFile, RunStatusPreSchema, RunStatusRead>(input, {
    format: "run-status",
    label: "run status",
    file,
    decodeCurrent: decodeRunStatusFile,
    decodePreSchema: decodeRunStatusPreSchema,
    fromCurrent: ({ $schema: _schema, ...status }) => ({ kind: "current", status }),
    fromPreSchema: (status) => Result.succeed({ kind: "legacy", stamp: "pre-schema", status }),
  });
};

/**
 * What a command that only reads takes from a run's status, whatever shape
 * it was read in: the facts every shape records, and the hold where the
 * shape has one (a 0.26.0 `oracle` selection shown as `acceptance`). Never
 * written back.
 */
export type RunStatusView = Omit<
  RunStatus,
  "hold" | "security" | "providerPriority" | "allowSkillEdits" | "finish" | "fix"
> & {
  readonly hold?: RunHold;
};

/** The read-only view of a run's status, current or legacy. */
export function runStatusView(read: RunStatusRead): RunStatusView {
  if (read.kind === "current") {
    const {
      security: _security,
      providerPriority: _providerPriority,
      allowSkillEdits: _allowSkillEdits,
      finish: _finish,
      fix: _fix,
      ...view
    } = read.status;
    return view;
  }
  switch (read.stamp) {
    case "0.47.0": {
      const {
        $schema: _schema,
        security: _security,
        providerPriority: _providerPriority,
        allowSkillEdits: _allowSkillEdits,
        ...view
      } = read.status;
      return view;
    }
    case "0.33.0": {
      const { $schema: _schema, allowSkillEdits: _allowSkillEdits, ...view } = read.status;
      return view;
    }
    case "0.26.0": {
      const { $schema: _schema, allowSkillEdits: _allowSkillEdits, hold, ...view } = read.status;
      return { ...view, hold: liftHoldSelection(hold) };
    }
    case "0.17.0": {
      const { $schema: _schema, allowSkillEdits: _allowSkillEdits, ...view } = read.status;
      return view;
    }
    case "pre-schema": {
      const { version: _version, allowSkillEdits: _allowSkillEdits, ...view } = read.status;
      return view;
    }
    default:
      return absurd(read);
  }
}

/**
 * Reads a phase's `status.json`. A pre-schema phase status never recorded
 * `base`, the commit its branch was created from, so it is refused rather than
 * given one re-derived from git. A status stamped below the format's current
 * stamp and 0.26.0 or later is read by the frozen 0.26.0 decoder and a closed
 * stop's `oracleStep` lifted to `acceptanceStep`. One stamped earlier is read
 * by the frozen 0.20.0 decoder, so one written by 0.17.0–0.19.x,
 * which lacks `base`, is refused too; one it reads is lifted with
 * `mode: "headless"` and `stop: null`, because no phax before it could run an
 * interactive phase or stop. A phase awaiting review enters that state only
 * with its waiting stop recorded, so one without it is refused.
 */
export const readPhaseStatusFile: Reader<PhaseStatus> = (file, input) =>
  Result.flatMap(readPhaseStatusShape(file, input), (status) =>
    status.state === "awaiting_review" && status.stop?.status !== "waiting"
      ? Result.fail(
          readError(file, "phase-status", "a phase awaiting review records no waiting stop"),
        )
      : Result.succeed(status),
  );

const readPhaseStatusShape: Reader<PhaseStatus> = (file, input) => {
  if (isDocumentObject(input) && isStampedAtOrAbove("phase-status", input, "0.26.0")) {
    const older = decodePhaseStatusV0_26_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "phase-status", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, stop, ...status } = older.success;
    return Result.succeed({ ...status, stop: liftStopStep(stop) });
  }
  if (isDocumentObject(input) && isStampedBelowCurrent("phase-status", input)) {
    const older = decodePhaseStatusV0_20_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "phase-status", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...status } = older.success;
    return Result.succeed({ ...status, mode: "headless", stop: null });
  }
  return readPersisted(input, {
    format: "phase-status",
    label: "phase status",
    file,
    decodeCurrent: decodePhaseStatusFile,
    decodePreSchema: decodePhaseStatusPreSchema,
    fromCurrent: ({ $schema: _schema, ...status }) => status,
    fromPreSchema: () => Result.fail({ fact: "base" }),
  });
};

/** The shape a run's `phax-plan.json` was read in. */
export type PhaxPlanShape =
  | "current"
  | "0.38.0"
  | "0.33.0"
  | "0.32.0"
  | "0.28.0"
  | "0.26.0"
  | "0.17.0"
  | "pre-schema";

/**
 * The plan every shape of `phax-plan.json` satisfies: its run names no gate
 * profile, because no shape before the current one recorded one and none is
 * invented, and its phases carry no `testLines`, because a plan an older phax
 * extracted never stated them. The display and sizing readers take it, so none
 * is told a past run tested nothing, or was gated by a profile it never named.
 */
export interface AnyShapePhaxPlan {
  readonly run: PhaxPlanRunWithoutGateProfile;
  readonly phases: Arr.NonEmptyReadonlyArray<Omit<PhaxPlanPhase, "testLines">>;
}

/** A run's `phax-plan.json` as read: the current plan, or an older one without `testLines`. */
export type PhaxPlanRead =
  | { readonly shape: "current"; readonly plan: PhaxPlan }
  | { readonly shape: Exclude<PhaxPlanShape, "current">; readonly plan: AnyShapePhaxPlan };

/**
 * Lifts the phases of a phax-plan older than `mode`: each gains
 * `mode: "headless"` and `acceptance: null` after `optionalFilesToEdit`. Every
 * phase an older phax ran was headless, and no acceptance phase existed. No
 * phase gains `testLines`.
 */
function liftPhaxPlanPhases(phases: PhaxPlanV0_17_0["phases"]): AnyShapePhaxPlan["phases"] {
  return Arr.map(phases, (phase) => ({
    id: phase.id,
    title: phase.title,
    model: phase.model,
    effort: phase.effort,
    planMarkdownAnchor: phase.planMarkdownAnchor,
    plannedFilesToCreate: phase.plannedFilesToCreate,
    plannedFilesToEdit: phase.plannedFilesToEdit,
    optionalFilesToEdit: phase.optionalFilesToEdit,
    mode: "headless",
    acceptance: null,
    commit: phase.commit,
  }));
}

// A phax-plan of the 0.28.0, 0.32.0, 0.33.0 or 0.38.0 shape without its
// `testLines`, its phases' `oracle` key lifted to `acceptance` (a 0.33.0 or
// 0.38.0 phase already has it) and its file lists as written: what a run
// started by an earlier release extracted, shown or sized, never resumed.
function withoutTestLines(
  plan:
    | Omit<PhaxPlanV0_32_0, "$schema">
    | Omit<PhaxPlanV0_33_0, "$schema">
    | Omit<PhaxPlanV0_38_0, "$schema">,
): AnyShapePhaxPlan {
  return liftPhaxPlanWithoutTestLines({
    run: plan.run,
    phases: Arr.map(plan.phases, ({ testLines: _testLines, ...phase }) => phase),
  });
}

/**
 * Reads a run's `phax-plan.json`, reporting the shape it read: a file at the
 * current stamp by the current decoder (`current`), its file lists canonical
 * and its run naming its gate profile; one stamped 0.38.0 or later, below the
 * current stamp, by the frozen 0.38.0 decoder (`0.38.0`), whose run names no
 * gate profile; one stamped 0.33.0 or later by the frozen 0.33.0
 * decoder (`0.33.0`), its file lists as written; one stamped 0.32.0 or later
 * by the frozen 0.32.0 decoder (`0.32.0`); one
 * stamped 0.28.0 or later by the frozen 0.28.0 decoder (`0.28.0`); one
 * stamped 0.26.0 or later by the frozen 0.26.0 decoder (`0.26.0`); one
 * stamped lower by the frozen 0.17.0 decoder (`0.17.0`); and one without
 * `$schema` by the pre-schema decoder (`pre-schema`). Every shape below
 * `current` is lifted to an `AnyShapePhaxPlan`: the two oldest with
 * `liftPhaxPlanPhases`, and none is given `testLines`, because the plan.md an
 * earlier release extracted it from holds the earlier test line words. A
 * caller that hands the plan to a run accepts only `current`, so a run started
 * by an earlier release is finished by that release or archived; one that only
 * displays or sizes it takes `.plan`, whatever the shape.
 */
export const readPhaxPlanFile: Reader<PhaxPlanRead> = (file, input) => {
  if (isDocumentObject(input) && isStampedBelowCurrent("phax-plan", input)) {
    // `isStampedBelowCurrent` has parsed the stamp, so the release is there.
    const release = parseSchemaUrl(input["$schema"])?.release ?? "0.0.0";
    if (compareReleases(release, "0.38.0") >= 0) {
      const v0_38_0 = decodePhaxPlanV0_38_0(input);
      if (Result.isFailure(v0_38_0)) {
        return Result.fail(readError(file, "phax-plan", formatFirstViolation(v0_38_0.failure)));
      }
      const { $schema: _schema, ...plan } = v0_38_0.success;
      return Result.succeed({ shape: "0.38.0", plan: withoutTestLines(plan) });
    }
    if (compareReleases(release, "0.33.0") >= 0) {
      const v0_33_0 = decodePhaxPlanV0_33_0(input);
      if (Result.isFailure(v0_33_0)) {
        return Result.fail(readError(file, "phax-plan", formatFirstViolation(v0_33_0.failure)));
      }
      const { $schema: _schema, ...plan } = v0_33_0.success;
      return Result.succeed({ shape: "0.33.0", plan: withoutTestLines(plan) });
    }
    if (compareReleases(release, "0.32.0") >= 0) {
      const v0_32_0 = decodePhaxPlanV0_32_0(input);
      if (Result.isFailure(v0_32_0)) {
        return Result.fail(readError(file, "phax-plan", formatFirstViolation(v0_32_0.failure)));
      }
      const { $schema: _schema, ...plan } = v0_32_0.success;
      return Result.succeed({ shape: "0.32.0", plan: withoutTestLines(plan) });
    }
    if (compareReleases(release, "0.28.0") >= 0) {
      const v0_28_0 = decodePhaxPlanV0_28_0(input);
      if (Result.isFailure(v0_28_0)) {
        return Result.fail(readError(file, "phax-plan", formatFirstViolation(v0_28_0.failure)));
      }
      const { $schema: _schema, ...plan } = v0_28_0.success;
      return Result.succeed({ shape: "0.28.0", plan: withoutTestLines(plan) });
    }
    if (compareReleases(release, "0.26.0") >= 0) {
      const v0_26_0 = decodePhaxPlanV0_26_0(input);
      if (Result.isFailure(v0_26_0)) {
        return Result.fail(readError(file, "phax-plan", formatFirstViolation(v0_26_0.failure)));
      }
      const { $schema: _schema, ...plan } = v0_26_0.success;
      return Result.succeed({ shape: "0.26.0", plan: liftPhaxPlanWithoutTestLines(plan) });
    }
    const older = decodePhaxPlanV0_17_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "phax-plan", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, run, phases } = older.success;
    return Result.succeed({
      shape: "0.17.0",
      plan: { run, phases: liftPhaxPlanPhases(phases) },
    });
  }
  return readPersisted<PhaxPlanFile, PhaxPlanPreSchema, PhaxPlanRead>(input, {
    format: "phax-plan",
    label: "phax-plan",
    file,
    decodeCurrent: decodePhaxPlanFile,
    decodePreSchema: decodePhaxPlanPreSchema,
    fromCurrent: ({ $schema: _schema, ...plan }) => ({ shape: "current", plan }),
    fromPreSchema: ({ run, phases }) =>
      Result.succeed({ shape: "pre-schema", plan: { run, phases: liftPhaxPlanPhases(phases) } }),
  });
};

/**
 * A compliance review as read, tagged with the shape it was written in. An
 * older shape has no ledger or no finding id: it is never lifted with empty
 * ledgers (that would invent the fact that its run had no unplanned change and
 * no unmet promise) nor given ids (a file alone cannot tell which ids the run's
 * other reviews hold: `numberRunFindings` lifts them across the run's
 * reviews). A reader that needs a ledger refuses the 0.17.0 and pre-schema
 * shapes by name.
 */
export type ComplianceReviewRead =
  | { readonly shape: "current"; readonly review: PersistedComplianceReview }
  | { readonly shape: "0.32.0"; readonly review: ComplianceReview }
  | { readonly shape: "0.17.0" | "pre-schema"; readonly review: AnyShapeComplianceReview };

/**
 * Reads a run's `compliance-review.json`. One stamped 0.32.0 or later, below
 * the format's current stamp, is read by the frozen 0.32.0 decoder (no finding
 * ids); one stamped lower by the frozen 0.17.0 decoder (no ledger either), and
 * one written before `$schema` by the pre-schema decoder. A current-stamp file
 * whose finding has no `id` is refused. The read reports the shape it found
 * and never rewrites the file.
 */
export const readComplianceReviewFile: Reader<ComplianceReviewRead> = (file, input) => {
  if (isDocumentObject(input) && isStampedAtOrAbove("compliance-review", input, "0.32.0")) {
    const older = decodeComplianceReviewV0_32_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "compliance-review", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...review } = older.success;
    return Result.succeed({ shape: "0.32.0", review });
  }
  if (isDocumentObject(input) && isStampedBelowCurrent("compliance-review", input)) {
    const older = decodeComplianceReviewV0_17_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "compliance-review", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...review } = older.success;
    return Result.succeed({ shape: "0.17.0", review });
  }
  return readPersisted<ComplianceReviewFile, ComplianceReviewPreSchema, ComplianceReviewRead>(
    input,
    {
      format: "compliance-review",
      label: "compliance review",
      file,
      decodeCurrent: decodeComplianceReviewFile,
      decodePreSchema: decodeComplianceReviewPreSchema,
      fromCurrent: ({ $schema: _schema, ...review }) => ({ shape: "current", review }),
      fromPreSchema: ({ version: _version, ...review }) =>
        Result.succeed({ shape: "pre-schema", review }),
    },
  );
};

/** Reads `docs/plans/approvals.json`. The pre-schema ledger carries every fact phax needs. */
export const readPlanApprovalsFile: Reader<PlanApprovals> = (file, input) =>
  readPersisted(input, {
    format: "plan-approvals",
    label: "plan approvals ledger",
    file,
    decodeCurrent: decodeApprovalRecordFile,
    decodePreSchema: decodePlanApprovalsPreSchema,
    fromCurrent: ({ $schema: _schema, ...ledger }) => ledger,
    fromPreSchema: ({ version: _version, ...ledger }) => Result.succeed(ledger),
  });

/** Reads `docs/specs/approvals.json`. The pre-schema ledger carries every fact phax needs. */
export const readSpecApprovalsFile: Reader<SpecApprovals> = (file, input) =>
  readPersisted(input, {
    format: "spec-approvals",
    label: "spec approvals ledger",
    file,
    decodeCurrent: decodeSpecApprovalRecordFile,
    decodePreSchema: decodeSpecApprovalsPreSchema,
    fromCurrent: ({ $schema: _schema, ...ledger }) => ledger,
    fromPreSchema: ({ version: _version, ...ledger }) => Result.succeed(ledger),
  });

// An approval record stamped below its format's current stamp was written
// before phax named the approver: it is read by the frozen 0.19.0 decoder and
// lifted to `approvedBy: { kind: "unattributed" }`, never to an operator. The
// file itself is never rewritten by a read.
//
// A plan approval record has a second frozen shape: stamped 0.25.0 or later and
// below the current stamp, it is read by the frozen 0.25.0 decoder (it names its
// approver but has no `code`). Every record below the current stamp lifts to
// `code: null`: none before the key had a code baseline. A current-stamp record
// without `code` is refused.

/** Reads one plan's `docs/plans/approvals/<plan>.json`. Born with `$schema`. */
export const readPlanRecordFile: Reader<PlanRecord> = (file, input) => {
  if (isDocumentObject(input) && isStampedAtOrAbove("plan-approval-record", input, "0.25.0")) {
    const older = decodePlanApprovalRecordV0_25_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(
        readError(file, "plan-approval-record", formatFirstViolation(older.failure)),
      );
    }
    const { $schema: _schema, baseline, sourceSpec, ...rest } = older.success;
    return Result.succeed({ ...rest, baseline, code: null, sourceSpec });
  }
  if (isDocumentObject(input) && isStampedBelowCurrent("plan-approval-record", input)) {
    const older = decodePlanApprovalRecordV0_19_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(
        readError(file, "plan-approval-record", formatFirstViolation(older.failure)),
      );
    }
    const { $schema: _schema, baseline, sourceSpec, ...rest } = older.success;
    return Result.succeed({
      ...rest,
      baseline,
      code: null,
      sourceSpec,
      approvedBy: { kind: "unattributed" },
    });
  }
  return readSchemaBornPersisted(input, {
    format: "plan-approval-record",
    label: "plan approval record",
    file,
    decodeCurrent: decodePlanRecordFile,
    fromCurrent: ({ $schema: _schema, ...record }) => record,
  });
};

/** Reads one spec's `docs/specs/approvals/<spec>.json`. Born with `$schema`. */
export const readSpecRecordFile: Reader<SpecRecord> = (file, input) => {
  if (isDocumentObject(input) && isStampedBelowCurrent("spec-approval-record", input)) {
    const older = decodeSpecApprovalRecordV0_19_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(
        readError(file, "spec-approval-record", formatFirstViolation(older.failure)),
      );
    }
    const { $schema: _schema, ...record } = older.success;
    return Result.succeed({ ...record, approvedBy: { kind: "unattributed" } });
  }
  return readSchemaBornPersisted(input, {
    format: "spec-approval-record",
    label: "spec approval record",
    file,
    decodeCurrent: decodeSpecRecordFile,
    fromCurrent: ({ $schema: _schema, ...record }) => record,
  });
};

// A spec or plan sidecar stamped below its format's current stamp, or written
// before `$schema`, is read by its frozen decoder and lifted to the current
// in-memory document; the file itself is never rewritten by a read.

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * A spec document in its 0.17.0 shape, as a 0.17.0 sidecar or one written
 * before `$schema` carried it: no `$schema`, no `version`.
 */
export type SpecDocumentV0_17_0Value = Omit<SpecDocumentV0_17_0, "$schema">;

/**
 * A spec document in its 0.25.0 shape, as a 0.25.0 sidecar carried it: surface
 * elements with no `summary`, no `$schema`.
 */
export type SpecDocumentV0_25_0Value = Omit<SpecDocumentV0_25_0, "$schema">;

/**
 * A spec document in its 0.27.0 shape, as a 0.27.0 sidecar carried it: the
 * current in-memory document under a release-pattern `$schema`, which is dropped.
 */
type SpecDocumentV0_27_0Value = Omit<SpecDocumentV0_27_0, "$schema">;

/**
 * A plan document in its 0.20.0 shape, as a 0.20.0 sidecar or one written
 * before `$schema` with `sourceSpec: null` carried it (its `completesSpec`
 * null): no `$schema`, no `version`.
 */
export type PlanDocumentV0_20_0Value = DistributiveOmit<PlanDocumentV0_20_0, "$schema">;

/**
 * A plan document in its 0.25.0 shape, as a 0.25.0 sidecar carried it: phases
 * with `modelReason`, no `$schema`, no `version`.
 */
export type PlanDocumentV0_25_0Value = DistributiveOmit<PlanDocumentV0_25_0, "$schema">;

/**
 * A plan document in its 0.26.0 shape, as a 0.26.0 sidecar carried it: each
 * phase's `testStrategy` a string, no `$schema`, no `version`.
 */
export type PlanDocumentV0_26_0Value = DistributiveOmit<PlanDocumentV0_26_0, "$schema">;

/**
 * A plan document in its 0.28.0 shape, as a 0.28.0 sidecar carried it: the
 * 0.32.0 document's shape under a release-pattern `$schema`, which is dropped.
 * Its test lines have the loop `oracle | in-phase`.
 */
type PlanDocumentV0_28_0Value = DistributiveOmit<PlanDocumentV0_28_0, "$schema">;

/**
 * A plan document in its 0.32.0 shape, as a 0.32.0 sidecar carried it: the
 * strict answer under a const `$schema`, which is dropped. Its test lines have
 * the loop `oracle | in-phase`.
 */
export type PlanDocumentV0_32_0Value = DistributiveOmit<PlanDocumentV0_32_0, "$schema">;

/**
 * A plan document in its 0.33.0 shape, as a 0.33.0 sidecar carried it: the
 * current in-memory document under its const `$schema`, which is dropped,
 * except that its file lists hold any string, canonical or not.
 */
type PlanDocumentV0_33_0Value = DistributiveOmit<PlanDocumentV0_33_0, "$schema">;

/**
 * A plan document in its 0.38.0 shape, as a 0.38.0 sidecar carried it: the
 * current in-memory document under its const `$schema`, which is dropped,
 * except that its run declares no gate profile.
 */
export type PlanDocumentV0_38_0Value = DistributiveOmit<PlanDocumentV0_38_0, "$schema">;

/** A phase's three file lists, in plan order. */
type PlanPathList = "plannedFilesToCreate" | "plannedFilesToEdit" | "optionalFilesToEdit";

const PLAN_PATH_LISTS: ReadonlyArray<PlanPathList> = [
  "plannedFilesToCreate",
  "plannedFilesToEdit",
  "optionalFilesToEdit",
];

/**
 * An older plan document lifted to the current in-memory shape but its gate
 * profile, or the reason it cannot be: every phase's `testStrategy` string is
 * read as test lines, and the first phase in plan order holding a departure
 * refuses the lift with its first departure (`refused`). A lift that passes
 * those checks then reads its plan paths: the first path in plan order
 * (phases, then create, edit, optional, then items) that is not canonical
 * refuses the lift (`refused-path`), naming the phase, the list, the path as
 * written and what is wrong with it (`describePlanPathProblem`); a path is
 * never rewritten. A lift that passes every check still declares no gate
 * profile (`missing-gate-profile`): no shape before the current one recorded
 * one, and phax never invents one, so it becomes current only once an operator
 * names the id (`withDeclaredGateProfile`). No lift is a read error: the
 * sidecar still reads.
 */
export type PlanDocumentLift =
  | { readonly kind: "missing-gate-profile"; readonly document: PlanDocumentWithoutGateProfile }
  | {
      readonly kind: "refused";
      readonly phase: string;
      readonly departure: TestLineDeparture;
    }
  | {
      readonly kind: "refused-path";
      readonly phase: string;
      readonly list: PlanPathList;
      readonly written: string;
      readonly problem: string;
    };

/** A path-refused lift's line: `<phase> <list> "<written>" <problem>`. */
export function planPathLiftMessage(
  lift: Extract<PlanDocumentLift, { readonly kind: "refused-path" }>,
): string {
  return `${lift.phase} ${lift.list} ${JSON.stringify(lift.written)} ${lift.problem}`;
}

/** The text a reader that needs a current document refuses a `missing-gate-profile` lift with. */
const MISSING_GATE_PROFILE_MESSAGE = "the plan declares no gate profile (run.gateProfile)";

/**
 * A `missing-gate-profile` lift completed with the gate profile an operator
 * names: the current document, `gateProfile` the run's last key. The id is
 * not checked against phax.json here; the caller checks it.
 */
export function withDeclaredGateProfile(
  lift: Extract<PlanDocumentLift, { readonly kind: "missing-gate-profile" }>,
  gateProfile: string,
): PlanDocument {
  const { document } = lift;
  return { ...document, run: { ...document.run, gateProfile } };
}

// A lifted document whose every plan path is canonical stays lifted; the first
// other path in plan order refuses it. A refused lift is kept: its own check ran first.
function withCanonicalPlanPaths(lift: PlanDocumentLift): PlanDocumentLift {
  if (lift.kind !== "missing-gate-profile") return lift;
  for (const phase of lift.document.phases) {
    for (const list of PLAN_PATH_LISTS) {
      for (const written of phase[list]) {
        const reading = readPlanPath(written);
        if (reading.kind !== "canonical") {
          return {
            kind: "refused-path",
            phase: phase.id,
            list,
            written,
            problem: describePlanPathProblem(reading),
          };
        }
      }
    }
  }
  return lift;
}

/**
 * A spec sidecar as read: the document at the current in-memory shape, and
 * the shape the file is stamped at. A sidecar below the current shape also
 * carries the value its frozen decoder read.
 */
export type SpecDocumentSidecar =
  | { readonly kind: "spec"; readonly shape: "current"; readonly document: SpecDocument }
  | {
      readonly kind: "spec";
      readonly shape: "0.27.0";
      readonly document: SpecDocument;
      readonly older: SpecDocumentV0_27_0Value;
    }
  | {
      readonly kind: "spec";
      readonly shape: "0.25.0";
      readonly document: SpecDocument;
      readonly older: SpecDocumentV0_25_0Value;
    }
  | {
      readonly kind: "spec";
      readonly shape: "0.17.0" | "pre-schema";
      readonly document: SpecDocument;
      readonly older: SpecDocumentV0_17_0Value;
    };

/**
 * A plan sidecar as read, and the shape the file is stamped at: the document
 * at the current shape, or, below it, the value its frozen decoder read and
 * its lift to the current in-memory shape.
 */
export type PlanDocumentSidecar =
  | { readonly kind: "plan"; readonly shape: "current"; readonly document: PlanDocument }
  | {
      readonly kind: "plan";
      readonly shape: "0.38.0";
      readonly lift: PlanDocumentLift;
      readonly older: PlanDocumentV0_38_0Value;
    }
  | {
      readonly kind: "plan";
      readonly shape: "0.33.0";
      readonly lift: PlanDocumentLift;
      readonly older: PlanDocumentV0_33_0Value;
    }
  | {
      readonly kind: "plan";
      readonly shape: "0.32.0";
      readonly lift: PlanDocumentLift;
      readonly older: PlanDocumentV0_32_0Value;
    }
  | {
      readonly kind: "plan";
      readonly shape: "0.28.0";
      readonly lift: PlanDocumentLift;
      readonly older: PlanDocumentV0_28_0Value;
    }
  | {
      readonly kind: "plan";
      readonly shape: "0.26.0";
      readonly lift: PlanDocumentLift;
      readonly older: PlanDocumentV0_26_0Value;
    }
  | {
      readonly kind: "plan";
      readonly shape: "0.25.0";
      readonly lift: PlanDocumentLift;
      readonly older: PlanDocumentV0_25_0Value;
    }
  | {
      readonly kind: "plan";
      readonly shape: "0.20.0" | "pre-schema";
      readonly lift: PlanDocumentLift;
      readonly older: PlanDocumentV0_20_0Value;
    };

export type DocumentSidecar = SpecDocumentSidecar | PlanDocumentSidecar;

// An older spec recorded no summary: each surface element is rebuilt in the
// current key order with the placeholder.
function liftSurface(surface: SpecDocumentV0_25_0Value["surface"]): SpecDocument["surface"] {
  return Arr.map(surface, (element) => ({
    surface: element.surface,
    summary: SURFACE_SUMMARY_PLACEHOLDER,
    binding: element.binding,
    before: element.before,
    after: element.after,
  }));
}

// The marker lift: a question whose rationale opens with the author's marker
// is arbitrated with a lifted verdict; every other question stays open.
function liftSpecDocument(older: SpecDocumentV0_17_0Value): SpecDocument {
  return {
    ...older,
    surface: liftSurface(older.surface),
    ...liftMarkedQuestions(older.openQuestions),
  };
}

// A 0.25.0 spec already carries its questions, kept as recorded.
function liftSpecDocumentV0_25_0(older: SpecDocumentV0_25_0Value): SpecDocument {
  return { ...older, surface: liftSurface(older.surface) };
}

/**
 * Steps a plan document older than `modelReason` to the 0.26.0 shape: each
 * phase gains `mode: "headless"`, `oracle: null` and `assignmentReason: null`,
 * rebuilt in the 0.26.0 key order, and the preamble, which carried no
 * questions, gets both arrays empty. This is the value phax 0.26.0 and 0.27.0
 * read such a sidecar as, and rendered.
 */
export function planDocumentV0_20_0AsV0_26_0(
  older: PlanDocumentV0_20_0Value,
): PlanDocumentV0_26_0Value {
  return {
    ...older,
    preamble: { ...older.preamble, openQuestions: [], arbitratedQuestions: [] },
    phases: Arr.map(older.phases, (phase) => ({
      id: phase.id,
      title: phase.title,
      objective: phase.objective,
      detailedInstructions: phase.detailedInstructions,
      planMarkdownAnchor: phase.planMarkdownAnchor,
      plannedFilesToCreate: phase.plannedFilesToCreate,
      plannedFilesToEdit: phase.plannedFilesToEdit,
      optionalFilesToEdit: phase.optionalFilesToEdit,
      mode: "headless",
      oracle: null,
      boundaryContracts: phase.boundaryContracts,
      testStrategy: phase.testStrategy,
      implementationOrder: phase.implementationOrder,
      excludedScope: phase.excludedScope,
      verification: phase.verification,
      expectedHandoff: phase.expectedHandoff,
      commit: phase.commit,
      assignmentReason: null,
      model: phase.model,
      effort: phase.effort,
    })),
  };
}

/**
 * Steps a 0.25.0 plan document to the 0.26.0 shape: `modelReason` becomes
 * `assignmentReason`, and each phase gains `mode: "headless"` and
 * `oracle: null`, rebuilt in the 0.26.0 key order. No phax before mode and
 * oracle ran an interactive or an oracle phase. Its preamble questions are
 * kept as recorded.
 */
function planDocumentV0_25_0AsV0_26_0(older: PlanDocumentV0_25_0Value): PlanDocumentV0_26_0Value {
  return {
    ...older,
    phases: Arr.map(older.phases, (phase) => ({
      id: phase.id,
      title: phase.title,
      objective: phase.objective,
      detailedInstructions: phase.detailedInstructions,
      planMarkdownAnchor: phase.planMarkdownAnchor,
      plannedFilesToCreate: phase.plannedFilesToCreate,
      plannedFilesToEdit: phase.plannedFilesToEdit,
      optionalFilesToEdit: phase.optionalFilesToEdit,
      mode: "headless",
      oracle: null,
      boundaryContracts: phase.boundaryContracts,
      testStrategy: phase.testStrategy,
      implementationOrder: phase.implementationOrder,
      excludedScope: phase.excludedScope,
      verification: phase.verification,
      expectedHandoff: phase.expectedHandoff,
      commit: phase.commit,
      assignmentReason: phase.modelReason,
      model: phase.model,
      effort: phase.effort,
    })),
  };
}

/**
 * Lifts a 0.28.0 or 0.32.0 plan document to the current in-memory shape
 * (`liftPlanDocument`). The first phase in plan order holding a line whose
 * criterion is `acceptance` (`newlyReservedCriterionAt`) refuses the lift,
 * naming that line as it was written: 0.33.0 reserves the word, and a rename
 * would invent a criterion the spec does not hold. Its plan paths are then
 * read (`withCanonicalPlanPaths`).
 */
function liftStructuredPlanDocument(older: PlanDocumentToLift): PlanDocumentLift {
  for (const phase of older.phases) {
    const at = newlyReservedCriterionAt(phase.testStrategy);
    const line = phase.testStrategy[at];
    if (line !== undefined) {
      return {
        kind: "refused",
        phase: phase.id,
        departure: { line: at + 1, text: renderTestLine(line), kind: "format" },
      };
    }
  }
  return withCanonicalPlanPaths({
    kind: "missing-gate-profile",
    document: liftPlanDocument(older),
  });
}

/**
 * Lifts a 0.26.0 plan document to the current in-memory shape: every phase's
 * `testStrategy` string is read as test lines (`readTestStrategyText`, a
 * section written before 0.33.0: its loop `oracle` reads as `acceptance`), in
 * its place. The first phase in plan order with a departure refuses the lift,
 * naming its first departure; nothing else changes. Its plan paths are then
 * read (`withCanonicalPlanPaths`).
 */
function liftPlanDocumentV0_26_0(older: PlanDocumentV0_26_0Value): PlanDocumentLift {
  const readings = Arr.map(older.phases, (phase) =>
    readTestStrategyText(phase.testStrategy, { beforeAcceptance: true }),
  );
  for (const [i, reading] of readings.entries()) {
    const [departure] = reading.departures;
    if (departure !== undefined) {
      return { kind: "refused", phase: older.phases[i]?.id ?? `phases[${String(i)}]`, departure };
    }
  }
  const phases = Arr.map(older.phases, (phase, i) =>
    liftPhaseKey({
      ...phase,
      testStrategy: (readings[i]?.lines ?? []).map(({ line }) => line),
    }),
  );
  return withCanonicalPlanPaths({ kind: "missing-gate-profile", document: { ...older, phases } });
}

function readSpecDocumentSidecar(
  file: string,
  input: unknown,
): Result.Result<SpecDocumentSidecar, PersistedReadError> {
  if (isDocumentObject(input) && isStampedBelowCurrent("spec-document", input)) {
    // `isStampedBelowCurrent` has parsed the stamp, so the release is there.
    const release = parseSchemaUrl(input["$schema"])?.release ?? "0.0.0";
    if (compareReleases(release, "0.27.0") >= 0) {
      const frozen = decodeSpecDocumentV0_27_0(input);
      if (Result.isFailure(frozen)) {
        return Result.fail(readError(file, "spec-document", formatFirstViolation(frozen.failure)));
      }
      // The 0.27.0 document is the current in-memory one: nothing to lift.
      const { $schema: _schema, ...value } = frozen.success;
      return Result.succeed({ kind: "spec", shape: "0.27.0", document: value, older: value });
    }
    if (compareReleases(release, "0.25.0") >= 0) {
      const frozen = decodeSpecDocumentV0_25_0(input);
      if (Result.isFailure(frozen)) {
        return Result.fail(readError(file, "spec-document", formatFirstViolation(frozen.failure)));
      }
      const { $schema: _schema, ...value } = frozen.success;
      return Result.succeed({
        kind: "spec",
        shape: "0.25.0",
        document: liftSpecDocumentV0_25_0(value),
        older: value,
      });
    }
    const older = decodeSpecDocumentV0_17_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "spec-document", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...value } = older.success;
    return Result.succeed({
      kind: "spec",
      shape: "0.17.0",
      document: liftSpecDocument(value),
      older: value,
    });
  }
  return readPersisted<SpecDocumentFile, SpecDocumentPreSchema, SpecDocumentSidecar>(input, {
    format: "spec-document",
    label: "spec document",
    file,
    decodeCurrent: decodeSpecDocumentFile,
    decodePreSchema: decodeSpecDocumentPreSchema,
    fromCurrent: ({ $schema: _schema, ...document }) => ({
      kind: "spec",
      shape: "current",
      document,
    }),
    fromPreSchema: ({ version: _version, ...value }) =>
      Result.succeed({
        kind: "spec",
        shape: "pre-schema",
        document: liftSpecDocument(value),
        older: value,
      }),
  });
}

function readPlanDocumentSidecar(
  file: string,
  input: unknown,
): Result.Result<PlanDocumentSidecar, PersistedReadError> {
  if (isDocumentObject(input) && isStampedBelowCurrent("plan-document", input)) {
    // `isStampedBelowCurrent` has parsed the stamp, so the release is there.
    const release = parseSchemaUrl(input["$schema"])?.release ?? "0.0.0";
    if (compareReleases(release, "0.38.0") >= 0) {
      const frozen = decodePlanDocumentV0_38_0(input);
      if (Result.isFailure(frozen)) {
        return Result.fail(
          readError(file, "plan-document", formatPlanDocumentViolation(input, frozen.failure)),
        );
      }
      // The 0.38.0 document is the current in-memory one but its gate profile,
      // and its plan paths are canonical by its own decoder: it lifts with
      // every recorded fact, and declares no gate profile.
      const { $schema: _schema, ...value } = frozen.success;
      return Result.succeed({
        kind: "plan",
        shape: "0.38.0",
        lift: withCanonicalPlanPaths({ kind: "missing-gate-profile", document: value }),
        older: value,
      });
    }
    if (compareReleases(release, "0.33.0") >= 0) {
      const frozen = decodePlanDocumentV0_33_0(input);
      if (Result.isFailure(frozen)) {
        return Result.fail(
          readError(file, "plan-document", formatPlanDocumentViolation(input, frozen.failure)),
        );
      }
      // The 0.33.0 document is the current in-memory one, its file lists and
      // its gate profile aside: it lifts unchanged when its paths are
      // canonical, and is refused at its first other path.
      const { $schema: _schema, ...value } = frozen.success;
      return Result.succeed({
        kind: "plan",
        shape: "0.33.0",
        lift: withCanonicalPlanPaths({ kind: "missing-gate-profile", document: value }),
        older: value,
      });
    }
    if (compareReleases(release, "0.32.0") >= 0) {
      const frozen = decodePlanDocumentV0_32_0(input);
      if (Result.isFailure(frozen)) {
        return Result.fail(
          readError(file, "plan-document", formatPlanDocumentViolation(input, frozen.failure)),
        );
      }
      // The 0.32.0 document differs from the current one by its test lines' loop
      // and its phases' `oracle` key.
      const { $schema: _schema, ...value } = frozen.success;
      return Result.succeed({
        kind: "plan",
        shape: "0.32.0",
        lift: liftStructuredPlanDocument(value),
        older: value,
      });
    }
    if (compareReleases(release, "0.28.0") >= 0) {
      const frozen = decodePlanDocumentV0_28_0(input);
      if (Result.isFailure(frozen)) {
        return Result.fail(
          readError(file, "plan-document", formatPlanDocumentViolation(input, frozen.failure)),
        );
      }
      // The 0.28.0 document is the 0.32.0 one under a release-pattern `$schema`.
      const { $schema: _schema, ...value } = frozen.success;
      return Result.succeed({
        kind: "plan",
        shape: "0.28.0",
        lift: liftStructuredPlanDocument(value),
        older: value,
      });
    }
    if (compareReleases(release, "0.26.0") >= 0) {
      const frozen = decodePlanDocumentV0_26_0(input);
      if (Result.isFailure(frozen)) {
        return Result.fail(readError(file, "plan-document", formatFirstViolation(frozen.failure)));
      }
      const { $schema: _schema, ...value } = frozen.success;
      return Result.succeed({
        kind: "plan",
        shape: "0.26.0",
        lift: liftPlanDocumentV0_26_0(value),
        older: value,
      });
    }
    if (compareReleases(release, "0.25.0") >= 0) {
      const frozen = decodePlanDocumentV0_25_0(input);
      if (Result.isFailure(frozen)) {
        return Result.fail(readError(file, "plan-document", formatFirstViolation(frozen.failure)));
      }
      const { $schema: _schema, ...value } = frozen.success;
      return Result.succeed({
        kind: "plan",
        shape: "0.25.0",
        lift: liftPlanDocumentV0_26_0(planDocumentV0_25_0AsV0_26_0(value)),
        older: value,
      });
    }
    const older = decodePlanDocumentV0_20_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "plan-document", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...value } = older.success;
    return Result.succeed({
      kind: "plan",
      shape: "0.20.0",
      lift: liftPlanDocumentV0_26_0(planDocumentV0_20_0AsV0_26_0(value)),
      older: value,
    });
  }
  return readPersisted<PlanDocumentFile, PlanDocumentPreSchema, PlanDocumentSidecar>(input, {
    format: "plan-document",
    label: "plan document",
    file,
    decodeCurrent: decodePlanDocumentFile,
    decodePreSchema: decodePlanDocumentPreSchema,
    fromCurrent: ({ $schema: _schema, ...document }) => ({
      kind: "plan",
      shape: "current",
      document,
    }),
    fromPreSchema: ({ version: _version, sourceSpec, ...doc }) => {
      if (sourceSpec !== null) return Result.fail({ fact: "completesSpec" });
      const value: PlanDocumentV0_20_0Value = { ...doc, sourceSpec, completesSpec: null };
      return Result.succeed({
        kind: "plan",
        shape: "pre-schema",
        lift: liftPlanDocumentV0_26_0(planDocumentV0_20_0AsV0_26_0(value)),
        older: value,
      });
    },
    formatViolation: formatPlanDocumentViolation,
  });
}

/**
 * Reads a spec's or plan's JSON sidecar, reporting the shape it is stamped
 * at. Never throws; never rewrites the file. In order:
 * - a spec stamped 0.27.0 or later, below its current stamp, is read by the
 *   frozen 0.27.0 decoder, its document the current in-memory one; one stamped
 *   0.25.0 or later by the frozen 0.25.0 decoder; one stamped below 0.25.0 by the frozen 0.17.0
 *   decoder, and one written before `$schema` by the pre-schema decoder, both
 *   lifted by `liftMarkedQuestions`. Every lift sets the summary placeholder
 *   on each surface element;
 * - a plan stamped 0.38.0 or later, below its current stamp, is read by the
 *   frozen 0.38.0 decoder, its document the current in-memory one but its gate
 *   profile; one stamped 0.33.0 or later by the frozen 0.33.0 decoder, its
 *   document the same whatever its file lists hold; one stamped 0.32.0 or later by the
 *   frozen 0.32.0 decoder, and one stamped 0.28.0 or later by the frozen 0.28.0
 *   decoder; each is lifted by `liftStructuredPlanDocument` (the test lines' loop `oracle`
 *   becomes `acceptance` and each phase's `oracle: { dischargedBy, files }`
 *   becomes `acceptance: { passedBy, files }`, every other fact kept), or
 *   refused at the first line whose criterion is `acceptance`; one stamped 0.26.0 or
 *   later by the frozen 0.26.0 decoder; one stamped 0.25.0 or later by the frozen 0.25.0
 *   decoder, stepped with each `modelReason` carried over as
 *   `assignmentReason`; one stamped below 0.25.0 by the frozen 0.20.0
 *   decoder, so one stamped 0.17.0–0.19.x, which lacks `completesSpec`, is
 *   refused naming it; a plan written before `$schema` steps to
 *   `completesSpec: null` beside `sourceSpec: null` and is refused, naming
 *   `completesSpec`, beside a spec path; the last two step with empty
 *   preamble question arrays and `assignmentReason: null` on every phase.
 *   Each then carries a `lift` (`liftPlanDocumentV0_26_0`): every phase's
 *   `testStrategy` string read as test lines, or refused at the first
 *   departing line. Every plan lift that passes those checks is then refused
 *   at its first plan path that is not canonical, never rewritten
 *   (`refused-path`). Every plan lift that passes those checks too declares
 *   no gate profile (`missing-gate-profile`). A refused lift still reads;
 * - any other sidecar is read by the current file decoder, shape `current`;
 *   a plan's violation under a test line names the phase and the line, and
 *   one at a plan path names the phase, the path and why
 *   (`formatPlanDocumentViolation`).
 */
export function readDocumentSidecar(
  kind: "spec",
  file: string,
  input: unknown,
): Result.Result<SpecDocumentSidecar, PersistedReadError>;
export function readDocumentSidecar(
  kind: "plan",
  file: string,
  input: unknown,
): Result.Result<PlanDocumentSidecar, PersistedReadError>;
export function readDocumentSidecar(
  kind: "spec" | "plan",
  file: string,
  input: unknown,
): Result.Result<DocumentSidecar, PersistedReadError> {
  return kind === "spec"
    ? readSpecDocumentSidecar(file, input)
    : readPlanDocumentSidecar(file, input);
}

/**
 * The shape a spec's or plan's parsed sidecar is stamped at when it is below
 * its format's current one: `pre-schema` for an object without `$schema`, or
 * the release its `$schema` names. Null for anything else — a current or
 * newer stamp, another format, or not an object. Reads the stamp only, so a
 * refused older shape (a plan stamped 0.19.0) is named too.
 */
export function olderDocumentStamp(kind: "spec" | "plan", input: unknown): string | null {
  if (!isDocumentObject(input)) return null;
  if (!Object.hasOwn(input, "$schema")) return "pre-schema";
  const format = kind === "spec" ? "spec-document" : "plan-document";
  if (!isStampedBelowCurrent(format, input)) return null;
  return parseSchemaUrl(input["$schema"])?.release ?? null;
}

/** A spec or plan document at the current in-memory shape, tagged with its kind. */
export type CurrentDocument =
  | { readonly kind: "spec"; readonly document: SpecDocument }
  | { readonly kind: "plan"; readonly document: PlanDocument };

/**
 * Decodes a parsed spec or plan sidecar with its kind's current file decoder
 * only — never an older shape, never lifted — and drops `$schema`. For an
 * answer whose stamp the caller has already checked: a decide session's
 * revised document. Unknown keys are refused; the decoder's question,
 * phase and traceability checks run.
 */
export function decodeCurrentDocumentSidecar(
  kind: "spec" | "plan",
  input: unknown,
): Result.Result<CurrentDocument, Schema.SchemaError> {
  if (kind === "spec") {
    return Result.map(decodeSpecDocumentFile(input), ({ $schema: _schema, ...document }) => ({
      kind: "spec" as const,
      document,
    }));
  }
  return Result.map(decodePlanDocumentFile(input), ({ $schema: _schema, ...document }) => ({
    kind: "plan" as const,
    document,
  }));
}

/**
 * Decodes a parsed hand decision answer with its kind's format only
 * (`spec-hand-decision-answer` or `plan-hand-decision-answer`, the current
 * file decoder) and drops `$schema`. For an answer whose stamp the caller has
 * already checked: a decide session's final message over a hand-authored
 * artifact. Unknown keys are refused, so a spec verdict's `phase` is named,
 * and so is a plan verdict without one.
 */
export function decodeCurrentHandDecisionAnswer(
  input: unknown,
  kind: "spec" | "plan",
): Result.Result<HandDecisionAnswer, Schema.SchemaError> {
  if (kind === "spec") {
    return Result.map(
      decodeSpecHandDecisionAnswerFile(input),
      ({ $schema: _schema, ...answer }): HandDecisionAnswer => answer,
    );
  }
  return Result.map(
    decodePlanHandDecisionAnswerFile(input),
    ({ $schema: _schema, ...answer }): HandDecisionAnswer => answer,
  );
}

/**
 * Decodes a parsed decide verdicts file with its current file decoder only
 * and drops `$schema`. For a file whose stamp the caller has already
 * checked: the file a person writes for `phax artifact decide --verdicts`.
 * Unknown keys are refused.
 */
export function decodeCurrentDecideVerdicts(
  input: unknown,
): Result.Result<DecideVerdicts, Schema.SchemaError> {
  return Result.map(decodeDecideVerdictsFile(input), ({ $schema: _schema, ...file }) => file);
}

/**
 * Decodes a parsed handoff document with its current file decoder only,
 * `$schema` kept. For the handoff judge, which reports every decoder issue of
 * the document an agent wrote: its draft or a hand-written phase-handoff.json.
 * Unknown keys are refused.
 */
export function decodeCurrentPhaseHandoff(
  input: unknown,
): Result.Result<PhaseHandoffFile, Schema.SchemaError> {
  return decodePhaseHandoffFile(input);
}

/** Reads a spec's JSON sidecar as the current in-memory document; see `readDocumentSidecar`. */
export const readSpecDocumentFile: Reader<SpecDocument> = (file, input) =>
  Result.map(readSpecDocumentSidecar(file, input), (sidecar) => sidecar.document);

/**
 * Reads a plan's JSON sidecar as the current in-memory document; see
 * `readDocumentSidecar`. Every older sidecar fails: one whose lift is refused
 * names the sidecar, the phase and the departing line, or the sidecar, the
 * phase, the list and the path as written with why it is not canonical
 * (`<file>: <phase> <list> "<written>" <problem>`); one whose lift passes
 * declares no gate profile (`<file>: the plan declares no gate profile
 * (run.gateProfile)`).
 */
export const readPlanDocumentFile: Reader<PlanDocument> = (file, input) =>
  Result.flatMap(readPlanDocumentSidecar(file, input), (sidecar) => {
    if (sidecar.shape === "current") return Result.succeed(sidecar.document);
    const { lift } = sidecar;
    if (lift.kind === "missing-gate-profile") {
      return Result.fail(readError(file, "plan-document", MISSING_GATE_PROFILE_MESSAGE));
    }
    if (lift.kind === "refused-path") {
      return Result.fail(readError(file, "plan-document", planPathLiftMessage(lift)));
    }
    return Result.fail(
      readError(
        file,
        "plan-document",
        `${lift.phase} testStrategy cannot be read as test lines: ${departureMessage(lift.departure)}`,
      ),
    );
  });

function isPassOrFail<S extends { readonly result: string }>(
  step: S,
): step is S & { readonly result: "pass" | "fail" } {
  return step.result === "pass" || step.result === "fail";
}

/**
 * Reads a phase's `gate-attribution.json` into the current shape. It never
 * carried a `version`. Every shape below 0.45.0 recorded no before-gate
 * step: it is lifted with `beforeGate: []` and `gateWrites: null`
 * (`liftBeforeGatelessAttribution`). The shapes below 0.43.0 were also
 * untimed and are lifted by `liftUntimedGateAttribution`: every time
 * `unknown`, a skipped acceptance step's `not-run`. In order:
 * - stamped 0.45.0 or later, below the current stamp: the frozen 0.45.0
 *   decoder, read as it is (its commands are strings, which the current
 *   shape still accepts);
 * - stamped 0.43.0 or later, below 0.45.0: the frozen 0.43.0 decoder, its
 *   times kept;
 * - stamped 0.33.0 or later, below 0.43.0: the frozen 0.33.0 decoder;
 * - stamped 0.31.0 or later, below 0.33.0: the frozen 0.31.0 decoder, its
 *   `oracle` step surface lifted to `acceptance`;
 * - stamped earlier: the frozen 0.26.0 decoder, which every earlier stamp's
 *   files also satisfy, its surfaces lifted, with `protectedPaths: null`;
 * - the current stamp: the current decoder, so a document missing a `time` is
 *   refused with the decoder's first violation, which names it;
 * - pre-schema: read when every step result is `pass` or `fail`, with
 *   `protectedPaths: null`; any other is refused.
 */
export const readGateAttributionFile: Reader<GateAttribution> = (file, input) => {
  if (isDocumentObject(input) && isStampedAtOrAbove("gate-attribution", input, "0.45.0")) {
    const older = decodeGateAttributionV0_45_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "gate-attribution", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...attribution } = older.success;
    return Result.succeed(attribution);
  }
  if (isDocumentObject(input) && isStampedAtOrAbove("gate-attribution", input, "0.43.0")) {
    const older = decodeGateAttributionV0_43_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "gate-attribution", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...attribution } = older.success;
    return Result.succeed(liftBeforeGatelessAttribution(attribution));
  }
  if (isDocumentObject(input) && isStampedAtOrAbove("gate-attribution", input, "0.33.0")) {
    const older = decodeGateAttributionV0_33_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "gate-attribution", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...attribution } = older.success;
    return Result.succeed(liftUntimedGateAttribution(attribution));
  }
  if (isDocumentObject(input) && isStampedAtOrAbove("gate-attribution", input, "0.31.0")) {
    const older = decodeGateAttributionV0_31_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "gate-attribution", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, steps, ...attribution } = older.success;
    return Result.succeed(
      liftUntimedGateAttribution({ ...attribution, steps: steps.map(liftGateStep) }),
    );
  }
  if (isDocumentObject(input) && isStampedBelowCurrent("gate-attribution", input)) {
    const older = decodeGateAttributionV0_26_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "gate-attribution", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, steps, ...attribution } = older.success;
    return Result.succeed(
      liftUntimedGateAttribution({
        ...attribution,
        steps: steps.map(liftGateStep),
        protectedPaths: null,
      }),
    );
  }
  return readPersisted(input, {
    format: "gate-attribution",
    label: "gate attribution",
    file,
    decodeCurrent: decodeGateAttributionFile,
    decodePreSchema: decodeGateAttributionPreSchema,
    fromCurrent: ({ $schema: _schema, ...attribution }) => attribution,
    fromPreSchema: ({ phase, steps }) =>
      steps.every(isPassOrFail)
        ? Result.succeed(liftUntimedGateAttribution({ phase, steps, protectedPaths: null }))
        : Result.fail({ fact: "a pass or fail result for every step" }),
  });
};

/**
 * The stamps an answer reader accepts: from the format's current stamp
 * (`current`) up to the running version (`running`), both included. Each
 * reader defaults to its format's `CURRENT_STAMPS` entry and `PHAX_RELEASE`;
 * tests inject both to play a development build.
 */
export interface AnswerBounds {
  readonly current: string;
  readonly running: string;
}

/**
 * The report and answer formats a provider prints, each read only under its
 * own `$schema`: the four reports, and the two answers of a declared
 * interactive phase's turns.
 */
type ReportFormatId =
  | "gate-report"
  | "brief-report"
  | "architecture-report"
  | "plan-audit-report"
  | "first-reading"
  | "interactive-handoff";

/**
 * Why a gate, brief, architecture or plan audit report was not read. `reads` is the `$schema`
 * URL the reader reads: the format at its current stamp.
 */
export type ReportError =
  | { readonly kind: "malformed"; readonly reads: string; readonly reason: string }
  | { readonly kind: "newer"; readonly reads: string; readonly message: string }
  | { readonly kind: "older"; readonly reads: string; readonly message: string };

/**
 * Reads the parsed document a report step, a brief provider, an architecture
 * provider or a plan auditor printed, as `format`. Never throws. In order:
 * 1. a non-object, or a document without its own `$schema` key, is
 *    malformed: there is no unversioned reading;
 * 2. a `$schema` that names any other format id, known or not, is malformed,
 *    naming that format and the URL this reader reads;
 * 3. a stamp above `bounds.running` is refused as `newer`, by name;
 * 4. a stamp below `bounds.current` is refused as `older`, naming the URL;
 * 5. a document the decoder rejects is malformed, with `describeReportIssue`'s
 *    line: the key path, the duplicate id or the file of a disordered pair.
 * The decoded document is returned whole, `$schema` included.
 */
function readReport<T>(
  format: ReportFormatId,
  decode: Decode<T>,
  input: unknown,
  bounds: AnswerBounds,
): Result.Result<T, ReportError> {
  const reads = schemaUrl(format, bounds.current);
  const malformedReport = (reason: string) =>
    Result.fail<ReportError>({ kind: "malformed", reads, reason });
  const article = /^[aeiou]/.test(format) ? "an" : "a";
  if (!isDocumentObject(input))
    return malformedReport(`${article} ${format} document is a JSON object`);
  if (!Object.hasOwn(input, "$schema")) {
    return malformedReport(`${article} ${format} document carries $schema`);
  }
  const named = parseSchemaUrl(input["$schema"]);
  if (named === undefined) {
    return malformedReport(`$schema ${JSON.stringify(input["$schema"])} is not a phax schema URL`);
  }
  if (named.formatId !== format) {
    return malformedReport(`${named.formatId} is not read by this phax — it reads ${reads}`);
  }
  const { release } = named;
  if (compareReleases(release, bounds.running) > 0) {
    return Result.fail({
      kind: "newer",
      reads,
      message: `${format} ${release} is newer than this phax (${bounds.running}) — upgrade phax to read it`,
    });
  }
  if (compareReleases(release, bounds.current) < 0) {
    return Result.fail({
      kind: "older",
      reads,
      message: `${format} ${release} is an older shape — this phax reads ${reads}`,
    });
  }
  const decoded = decode(input);
  if (Result.isFailure(decoded)) return malformedReport(describeReportIssue(decoded.failure));
  return Result.succeed(decoded.success);
}

/**
 * Reads the parsed document a report step printed as a `gate-report`. See
 * `readReport` for the checks, in order.
 */
export function readGateReport(
  input: unknown,
  bounds: AnswerBounds = { current: CURRENT_STAMPS["gate-report"], running: PHAX_RELEASE },
): Result.Result<GateReportFile, ReportError> {
  return readReport("gate-report", decodeGateReportFile, input, bounds);
}

/**
 * Reads the parsed document a brief provider printed as a `brief-report`. See
 * `readReport` for the checks, in order.
 */
export function readBriefReport(
  input: unknown,
  bounds: AnswerBounds = { current: CURRENT_STAMPS["brief-report"], running: PHAX_RELEASE },
): Result.Result<BriefReportFile, ReportError> {
  return readReport("brief-report", decodeBriefReportFile, input, bounds);
}

/**
 * Reads the parsed document an architecture provider printed as an
 * `architecture-report`. See `readReport` for the checks, in order.
 */
export function readArchitectureReport(
  input: unknown,
  bounds: AnswerBounds = { current: CURRENT_STAMPS["architecture-report"], running: PHAX_RELEASE },
): Result.Result<ArchitectureReportFile, ReportError> {
  return readReport("architecture-report", decodeArchitectureReportFile, input, bounds);
}

/**
 * Reads the parsed document a plan auditor printed as a `plan-audit-report`.
 * See `readReport` for the checks, in order.
 */
export function readPlanAuditReport(
  input: unknown,
  bounds: AnswerBounds = { current: CURRENT_STAMPS["plan-audit-report"], running: PHAX_RELEASE },
): Result.Result<PlanAuditReportFile, ReportError> {
  return readReport("plan-audit-report", decodePlanAuditReportFile, input, bounds);
}

/**
 * Reads the parsed document a declared interactive phase's first turn
 * answered as a `first-reading`. See `readReport` for the checks, in order.
 */
export function readFirstReadingAnswer(
  input: unknown,
  bounds: AnswerBounds = { current: CURRENT_STAMPS["first-reading"], running: PHAX_RELEASE },
): Result.Result<FirstReadingFile, ReportError> {
  return readReport("first-reading", decodeFirstReadingFile, input, bounds);
}

/**
 * Reads the parsed document a declared interactive phase's closing turn
 * answered as an `interactive-handoff`. See `readReport` for the checks, in
 * order.
 */
export function readInteractiveHandoffAnswer(
  input: unknown,
  bounds: AnswerBounds = { current: CURRENT_STAMPS["interactive-handoff"], running: PHAX_RELEASE },
): Result.Result<InteractiveHandoffFile, ReportError> {
  return readReport("interactive-handoff", decodeInteractiveHandoffFile, input, bounds);
}

/**
 * The one-line reason a report was not read. It always ends by naming the
 * URL the reader reads: a refused other format and an older shape already
 * do, and every other reason gets it appended.
 */
export function describeReportError(error: ReportError): string {
  const text = error.kind === "malformed" ? error.reason : error.message;
  return text.endsWith(error.reads) ? text : `${text}; this phax reads ${error.reads}`;
}

/** Reads a phase worktree's `.phax-context/brief-request.json`. Born with `$schema`. */
export const readBriefRequestFile: Reader<BriefRequest> = (file, input) =>
  readSchemaBornPersisted(input, {
    format: "brief-request",
    label: "brief request",
    file,
    decodeCurrent: decodeBriefRequestFile,
    fromCurrent: ({ $schema: _schema, ...request }) => request,
  });

/**
 * Reads a phase folder's `brief-NN.json`. Born with `$schema`. Only the
 * record's own `$schema` is dropped: its request and answer stay as recorded.
 */
export const readBriefRecordFile: Reader<BriefRecord> = (file, input) =>
  readSchemaBornPersisted(input, {
    format: "brief-record",
    label: "brief record",
    file,
    decodeCurrent: decodeBriefRecordFile,
    fromCurrent: ({ $schema: _schema, ...record }) => record,
  });

/**
 * Reads a phase folder's `phase-handoff.json`, the handoff document phax
 * recorded once it accepted the phase's draft. Born with `$schema`.
 */
export const readPhaseHandoffFile: Reader<PhaseHandoff> = (file, input) =>
  readSchemaBornPersisted(input, {
    format: "phase-handoff",
    label: "phase handoff",
    file,
    decodeCurrent: decodePhaseHandoffFile,
    fromCurrent: ({ $schema: _schema, ...handoff }) => handoff,
  });

/**
 * Reads a phase folder's `phase-handoff-findings.json`, the gaps an accepted
 * handoff was recorded with. Born with `$schema`.
 */
export const readHandoffFindingsFile: Reader<HandoffFindings> = (file, input) =>
  readSchemaBornPersisted(input, {
    format: "handoff-findings",
    label: "handoff findings",
    file,
    decodeCurrent: decodeHandoffFindingsFile,
    fromCurrent: ({ $schema: _schema, ...findings }) => findings,
  });

/** A `do-task` document as phax reads it from a record: its `$schema` dropped. */
type DoTask = Omit<DoTaskFile, "$schema">;

/** A `do-request` document as phax reads it from a record: its `$schema` dropped. */
export type DoRequest = Omit<DoRequestFile, "$schema">;

/**
 * Reads a phase record's `do-task.json`, the task a `phax do` run was given,
 * kept as received. Born with `$schema`, and read at its current stamp only:
 * another stamp is refused, never lifted.
 */
export const readDoTaskFile: Reader<DoTask> = (file, input) =>
  readCurrentStampOnly(input, {
    format: "do-task",
    label: "do task",
    file,
    decodeCurrent: decodeDoTaskFile,
    fromCurrent: ({ $schema: _schema, ...task }) => task,
  });

/**
 * Reads a run folder's or a phase record's `do-request.json`: how a `phax do`
 * task came in, who asked, what it ran with, the findings a fix run fixes and
 * the test files asked for first. Born with `$schema`. A document stamped from
 * 0.51.0 below the current stamp was written by phax 0.51.0 up to 0.53.0: the
 * frozen 0.51.0 decoder reads it, and it lifts to the current value with
 * `fixes` and `testFirst` null, since no call could name either then. A stamp
 * below 0.51.0 names no shape phax ever wrote and is refused. A document at
 * the current stamp is read by the current decoder, which refuses it without
 * `fixes` or `testFirst`, and a newer stamp is refused by release.
 */
export const readDoRequestFile: Reader<DoRequest> = (file, input) => {
  if (isDocumentObject(input) && isStampedBelowCurrent("do-request", input)) {
    if (!isStampedAtOrAbove("do-request", input, "0.51.0")) {
      return Result.fail(
        readError(
          file,
          "do-request",
          `do request is stamped below ${schemaUrl("do-request", "0.51.0")}, the oldest shape this phax reads`,
        ),
      );
    }
    const older = decodeDoRequestV0_51_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "do-request", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...request } = older.success;
    return Result.succeed({ ...request, fixes: null, testFirst: null });
  }
  return readSchemaBornPersisted(input, {
    format: "do-request",
    label: "do request",
    file,
    decodeCurrent: decodeDoRequestFile,
    fromCurrent: ({ $schema: _schema, ...request }) => request,
  });
};

/**
 * `readSchemaBornPersisted` for a format read at its current stamp only: a
 * document whose `$schema` names the format at an older release is refused,
 * naming the URL this phax reads (a newer one is refused by release, as
 * `readPersisted` refuses it).
 */
function readCurrentStampOnly<Current, InMemory>(
  input: unknown,
  spec: SchemaBornPersistedSpec<Current, InMemory>,
): Result.Result<InMemory, PersistedReadError> {
  if (isDocumentObject(input) && isStampedBelowCurrent(spec.format, input)) {
    return Result.fail(
      readError(
        spec.file,
        spec.format,
        `${spec.label} is stamped below ${currentSchemaUrl(spec.format)}, the only shape this phax reads`,
      ),
    );
  }
  return readSchemaBornPersisted(input, spec);
}

// A session stamped below the format's current stamp is read by the frozen
// 0.26.0 decoder; its builder usage, when it is a Vibe usage, lifts to
// unavailable.
/** Reads a declared interactive phase's `interactive-session.json`. Born with `$schema`. */
export const readInteractiveSessionFile: Reader<InteractiveSession> = (file, input) => {
  if (isDocumentObject(input) && isStampedBelowCurrent("interactive-session", input)) {
    const older = decodeInteractiveSessionV0_26_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(
        readError(file, "interactive-session", formatFirstViolation(older.failure)),
      );
    }
    const { $schema: _schema, builderUsage, ...session } = older.success;
    return Result.succeed({
      ...session,
      builderUsage: builderUsage === null ? null : liftFrozenTokenUsage(builderUsage),
    });
  }
  return readSchemaBornPersisted(input, {
    format: "interactive-session",
    label: "interactive session",
    file,
    decodeCurrent: decodeInteractiveSessionFile,
    fromCurrent: ({ $schema: _schema, ...session }) => session,
  });
};

/**
 * Reads a gate attempt's `checks-attempt-NN.acceptance-request.json`. Born
 * with `$schema` at 0.33.0. Read back only by a close finished from a commit
 * that already landed, to recover whether its gate ran the `authored` step. A
 * saved `oracle-request` is never read back: a run stopped under 0.32.0 can no
 * longer resume.
 */
export const readAcceptanceRequestFile: Reader<AcceptanceRequest> = (file, input) =>
  readSchemaBornPersisted(input, {
    format: "acceptance-request",
    label: "acceptance request",
    file,
    decodeCurrent: decodeAcceptanceRequestFile,
    fromCurrent: ({ $schema: _schema, ...request }) => request,
  });

// A review stop stamped below the format's current stamp is read by the frozen
// 0.26.0 decoder; its value is valid in the current shape as it is (the
// current `lastClose` only gains the `network` result).
/** Reads a run's `review-stop.json`. Born with `$schema`. */
export const readReviewStopFile: Reader<ReviewStop> = (file, input) => {
  if (isDocumentObject(input) && isStampedBelowCurrent("review-stop", input)) {
    const older = decodeReviewStopV0_26_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "review-stop", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...stop } = older.success;
    return Result.succeed(stop);
  }
  return readSchemaBornPersisted(input, {
    format: "review-stop",
    label: "review stop",
    file,
    decodeCurrent: decodeReviewStopFile,
    fromCurrent: ({ $schema: _schema, ...stop }) => stop,
  });
};

// A cost ledger stamped 0.26.0 or later, below the format's current stamp, is
// read by the frozen 0.26.0 decoder; one stamped lower by the frozen 0.25.0
// decoder (which refuses first-turn and closing-turn entries). Both are lifted
// unchanged: the roles they name are a subset of the current ones.
/** Reads a run's `cost-ledger.json`. Born with `$schema`. */
export const readCostLedgerFile: Reader<CostLedger> = (file, input) => {
  if (isDocumentObject(input) && isStampedBelowCurrent("cost-ledger", input)) {
    // `isStampedBelowCurrent` has parsed the stamp, so the release is there.
    const release = parseSchemaUrl(input["$schema"])?.release ?? "0.0.0";
    const older =
      compareReleases(release, "0.26.0") >= 0
        ? decodeCostLedgerV0_26_0(input)
        : decodeCostLedgerV0_25_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "cost-ledger", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...ledger } = older.success;
    return Result.succeed(ledger);
  }
  return readSchemaBornPersisted(input, {
    format: "cost-ledger",
    label: "cost ledger",
    file,
    decodeCurrent: decodeCostLedgerFile,
    fromCurrent: ({ $schema: _schema, ...ledger }) => ledger,
  });
};

/**
 * A code review as read, tagged with the shape it was written in. A file of an
 * older shape has no finding id: its reader never gives it ids (a file alone
 * cannot tell which ids the run's other reviews hold); `numberRunFindings`
 * lifts them across the run's reviews.
 */
export type CodeReviewRead =
  | { readonly shape: "current"; readonly review: PersistedCodeReview }
  | { readonly shape: "0.32.0" | "0.29.0"; readonly review: CodeReview };

// A code review stamped 0.32.0 or later, below the format's current stamp, is
// read by the frozen 0.32.0 decoder; one stamped lower is the 0.29.0 file of an
// older run folder, read by the frozen 0.29.0 decoder. Both have the same
// findings, without ids.
/**
 * Reads a run's `code-review.json`. Born with `$schema`. A current-stamp file
 * whose finding has no `id` is refused. The read reports the shape it found
 * and never rewrites the file.
 */
export const readCodeReviewFile: Reader<CodeReviewRead> = (file, input) => {
  if (isDocumentObject(input) && isStampedAtOrAbove("code-review", input, "0.32.0")) {
    const older = decodeCodeReviewV0_32_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "code-review", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...review } = older.success;
    return Result.succeed({ shape: "0.32.0", review });
  }
  if (isDocumentObject(input) && isStampedBelowCurrent("code-review", input)) {
    const older = decodeCodeReviewV0_29_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(readError(file, "code-review", formatFirstViolation(older.failure)));
    }
    const { $schema: _schema, ...review } = older.success;
    return Result.succeed({ shape: "0.29.0", review });
  }
  return readSchemaBornPersisted<CodeReviewFile, CodeReviewRead>(input, {
    format: "code-review",
    label: "code review",
    file,
    decodeCurrent: decodeCodeReviewFile,
    fromCurrent: ({ $schema: _schema, ...review }) => ({ shape: "current", review }),
  });
};

/**
 * Reads a phase's `file-reconciliation.json`. It never carried a `version`:
 * the pre-schema reconciliation is the in-memory value as it is. A file
 * stamped below the format's current stamp is read by the frozen 0.26.0
 * decoder when stamped 0.26.0 or later, else by the frozen 0.17.0 decoder.
 * One written before `reviewCorrections` (pre-schema, or read by the 0.17.0
 * decoder) is upgraded with `reviewCorrections: []`: no phax before it could
 * run an interactive stop. Every older file is lifted to the current rules by
 * `liftMovedPlannedFiles`, which derives its `deviations`.
 */
export const readPhaseFileReconciliationFile: Reader<PhaseFileReconciliation> = (file, input) => {
  if (isDocumentObject(input) && isStampedAtOrAbove("phase-file-reconciliation", input, "0.26.0")) {
    const older = decodePhaseFileReconciliationV0_26_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(
        readError(file, "phase-file-reconciliation", formatFirstViolation(older.failure)),
      );
    }
    const { $schema: _schema, ...reconciliation } = older.success;
    return Result.succeed(liftMovedPlannedFiles(reconciliation));
  }
  if (isDocumentObject(input) && isStampedBelowCurrent("phase-file-reconciliation", input)) {
    const older = decodePhaseFileReconciliationV0_17_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(
        readError(file, "phase-file-reconciliation", formatFirstViolation(older.failure)),
      );
    }
    const { $schema: _schema, ...reconciliation } = older.success;
    return Result.succeed(liftMovedPlannedFiles({ ...reconciliation, reviewCorrections: [] }));
  }
  return readPersisted(input, {
    format: "phase-file-reconciliation",
    label: "phase file reconciliation",
    file,
    decodeCurrent: decodePhaseFileReconciliationFile,
    decodePreSchema: decodePhaseFileReconciliationPreSchema,
    fromCurrent: ({ $schema: _schema, ...reconciliation }) => reconciliation,
    fromPreSchema: (reconciliation) =>
      Result.succeed(liftMovedPlannedFiles({ ...reconciliation, reviewCorrections: [] })),
  });
};

function fromRecordManifestFile({ $schema: _schema, ...manifest }: RecordManifestFile) {
  return manifest;
}

// An authoring manifest stamped below the format's current stamp is read by
// the frozen 0.45.0 decoder when stamped 0.45.0 or later, by the frozen 0.30.0
// decoder when stamped 0.30.0 or later, by the frozen 0.23.0 decoder when
// stamped 0.23.0 or later, else by the frozen 0.17.0 decoder. One written
// before `retry` (pre-schema, or read by the 0.17.0 decoder) is upgraded with
// `retry: "none"`: no phax before it ever resumed a headless session. No shape
// below 0.45.0 recorded the session's routing: every lift of one inserts
// `routing: null` (not recorded) after `effort`, never a guessed route. No
// frozen shape recorded the doctrine the session followed: every lift inserts
// `doctrine: null` (not recorded) after `routing`, never a guessed source.
// Every lift turns a frozen Vibe usage into unavailable. An absent `sourceSha`
// stays absent.
const readAuthoringRecordManifest: Reader<RecordManifest> = (file, input) => {
  if (isDocumentObject(input) && isStampedBelowCurrent("authoring-record-manifest", input)) {
    // `isStampedBelowCurrent` has parsed the stamp, so the release is there.
    const release = parseSchemaUrl(input["$schema"])?.release ?? "0.0.0";
    if (compareReleases(release, "0.45.0") >= 0) {
      const older = decodeAuthoringRecordManifestV0_45_0(input);
      if (Result.isFailure(older)) {
        return Result.fail(
          readError(file, "authoring-record-manifest", formatFirstViolation(older.failure)),
        );
      }
      const { $schema: _schema, ...manifest } = older.success;
      return Result.succeed(withUnrecordedAuthoringDoctrine(manifest));
    }
    if (compareReleases(release, "0.30.0") >= 0) {
      const older = decodeAuthoringRecordManifestV0_30_0(input);
      if (Result.isFailure(older)) {
        return Result.fail(
          readError(file, "authoring-record-manifest", formatFirstViolation(older.failure)),
        );
      }
      const { $schema: _schema, ...manifest } = older.success;
      return Result.succeed(withUnrecordedAuthoringRouting(manifest));
    }
    if (compareReleases(release, "0.23.0") >= 0) {
      const older = decodeAuthoringRecordManifestV0_23_0(input);
      if (Result.isFailure(older)) {
        return Result.fail(
          readError(file, "authoring-record-manifest", formatFirstViolation(older.failure)),
        );
      }
      const { $schema: _schema, usage, ...manifest } = older.success;
      return Result.succeed(
        withUnrecordedAuthoringRouting({ ...manifest, usage: liftFrozenTokenUsage(usage) }),
      );
    }
    const older = decodeAuthoringRecordManifestV0_17_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(
        readError(file, "authoring-record-manifest", formatFirstViolation(older.failure)),
      );
    }
    const { $schema: _schema, usage, ...manifest } = older.success;
    return Result.succeed(
      withUnrecordedAuthoringRouting({
        ...manifest,
        usage: liftFrozenTokenUsage(usage),
        retry: "none",
      }),
    );
  }
  return readPersisted(input, {
    format: "authoring-record-manifest",
    label: "authoring record manifest",
    file,
    // The input says `kind: "authoring"`, so the authoring member alone reads it: every
    // other member refuses its `kind`. Effect 4 reports a member's missing key before its
    // unexpected one, so the whole union would name the phase manifest's missing keys first.
    decodeCurrent: decodeAuthoringRecordManifestFile,
    decodePreSchema: decodeAuthoringRecordManifestPreSchema,
    fromCurrent: ({ $schema: _schema, ...manifest }) => manifest,
    fromPreSchema: ({ version: _version, usage, ...manifest }) =>
      Result.succeed(
        withUnrecordedAuthoringRouting({
          ...manifest,
          usage: liftFrozenTokenUsage(usage),
          retry: "none",
        }),
      ),
  });
};

/**
 * Whether `input`'s own `$schema` names `format` at `release` or later, and
 * below its current stamp: the range a frozen shape's decoder reads.
 */
function isStampedAtOrAbove(
  format: FormatId,
  input: Readonly<Record<string, unknown>>,
  release: string,
): boolean {
  if (!isStampedBelowCurrent(format, input)) return false;
  const named = parseSchemaUrl(input["$schema"]);
  return named !== undefined && compareReleases(named.release, release) >= 0;
}

/** Whether `input`'s own `$schema` names `format` at a release below its current stamp. */
function isStampedBelowCurrent(
  format: FormatId,
  input: Readonly<Record<string, unknown>>,
): boolean {
  if (!Object.hasOwn(input, "$schema")) return false;
  const named = parseSchemaUrl(input["$schema"]);
  return (
    named !== undefined &&
    named.formatId === format &&
    compareReleases(named.release, CURRENT_STAMPS[format]) < 0
  );
}

// A phase manifest stamped below the format's current stamp is read by the
// frozen 0.43.0 decoder when stamped 0.43.0 or later, by the frozen 0.34.0
// decoder when stamped 0.34.0 or later, by the frozen 0.33.0
// decoder when stamped 0.33.0 or later, by the frozen 0.30.0 decoder when
// stamped 0.30.0 or later, by the frozen 0.26.0 decoder when stamped 0.26.0 or
// later, else by the frozen 0.17.0 decoder. The 0.30.0 and 0.26.0 shapes'
// `oracle` role becomes the `acceptance` role and their `oracle` verified
// surface `acceptance`, sorted again. One written before the role (pre-schema,
// or read by the 0.17.0 decoder) is upgraded with `acceptance: null`,
// `mode: "headless"` and `stop: null`: no phax before it could run an oracle
// phase or stop a phase. Every shape below 0.34.0 recorded no `userConfig`:
// every lift of one inserts `userConfig: "loaded"` after `provider`, because
// every earlier phax loaded the user layer for every provider. No older shape
// recorded the run's gate profile: every lift inserts `gateProfile: null` (not
// recorded) after `userConfig`, never a guessed id; and no older shape
// recorded the run's finish: every lift inserts `finish: null` (not recorded)
// after `gateProfile`. The file is never rewritten. Every lift of a frozen usage turns a Vibe session cost into
// unavailable.
function readPhaseRecordManifestAs(label: string): Reader<RecordManifest> {
  return (file, input) => {
    if (isDocumentObject(input) && isStampedBelowCurrent("phase-record-manifest", input)) {
      // `isStampedBelowCurrent` has parsed the stamp, so the release is there.
      const release = parseSchemaUrl(input["$schema"])?.release ?? "0.0.0";
      if (compareReleases(release, "0.43.0") >= 0) {
        const older = decodePhaseRecordManifestV0_43_0(input);
        if (Result.isFailure(older)) {
          return Result.fail(
            readError(file, "phase-record-manifest", formatFirstViolation(older.failure)),
          );
        }
        const { $schema: _schema, ...manifest } = older.success;
        return Result.succeed(withUnrecordedFinish(manifest));
      }
      if (compareReleases(release, "0.34.0") >= 0) {
        const older = decodePhaseRecordManifestV0_34_0(input);
        if (Result.isFailure(older)) {
          return Result.fail(
            readError(file, "phase-record-manifest", formatFirstViolation(older.failure)),
          );
        }
        const { $schema: _schema, ...manifest } = older.success;
        return Result.succeed(withUnrecordedGateProfile(manifest));
      }
      if (compareReleases(release, "0.33.0") >= 0) {
        const older = decodePhaseRecordManifestV0_33_0(input);
        if (Result.isFailure(older)) {
          return Result.fail(
            readError(file, "phase-record-manifest", formatFirstViolation(older.failure)),
          );
        }
        const { $schema: _schema, ...manifest } = older.success;
        return Result.succeed(liftUnconfigured(manifest));
      }
      if (compareReleases(release, "0.30.0") >= 0) {
        const older = decodePhaseRecordManifestV0_30_0(input);
        if (Result.isFailure(older)) {
          return Result.fail(
            readError(file, "phase-record-manifest", formatFirstViolation(older.failure)),
          );
        }
        return Result.succeed(liftOracleRecordManifest(older.success));
      }
      if (compareReleases(release, "0.26.0") >= 0) {
        const older = decodePhaseRecordManifestV0_26_0(input);
        if (Result.isFailure(older)) {
          return Result.fail(
            readError(file, "phase-record-manifest", formatFirstViolation(older.failure)),
          );
        }
        const { usage, ...manifest } = older.success;
        return Result.succeed(
          liftOracleRecordManifest({ ...manifest, usage: liftFrozenTokenUsage(usage) }),
        );
      }
      const older = decodePhaseRecordManifestV0_17_0(input);
      if (Result.isFailure(older)) {
        return Result.fail(
          readError(file, "phase-record-manifest", formatFirstViolation(older.failure)),
        );
      }
      const { $schema: _schema, usage, ...manifest } = older.success;
      return Result.succeed(
        liftUnconfigured({
          ...manifest,
          usage: liftFrozenTokenUsage(usage),
          acceptance: null,
          mode: "headless",
          stop: null,
        }),
      );
    }
    return readPersisted(input, {
      format: "phase-record-manifest",
      label,
      file,
      decodeCurrent: decodeRecordManifestFile,
      decodePreSchema: decodePhaseRecordManifestPreSchema,
      fromCurrent: fromRecordManifestFile,
      fromPreSchema: ({ version: _version, usage, ...manifest }) =>
        Result.succeed(
          liftUnconfigured({
            ...manifest,
            usage: liftFrozenTokenUsage(usage),
            acceptance: null,
            mode: "headless",
            stop: null,
          }),
        ),
    });
  };
}

/**
 * A phase manifest of the 0.26.0 or 0.30.0 shape, its usage already current:
 * `$schema` dropped, the `oracle` role key renamed `acceptance` and its value
 * lifted (`liftRecordRole`), in the key's own position, the verified
 * surfaces lifted (`liftVerifiedSurfaces`), and `userConfig: "loaded"` then
 * `gateProfile: null` inserted after `provider`.
 */
function liftOracleRecordManifest(
  manifest: Omit<PhaseRecordManifestV0_30_0, "usage"> & { readonly usage: TokenUsage },
): RecordManifest {
  const { $schema: _schema, oracle, verifiedSurfaces, mode, stop, ...head } = manifest;
  return liftUnconfigured({
    ...head,
    verifiedSurfaces: liftVerifiedSurfaces(verifiedSurfaces),
    acceptance: liftRecordRole(oracle),
    mode,
    stop,
  });
}

/**
 * A phase manifest of a shape below 0.34.0, which recorded none of
 * `userConfig`, `gateProfile` and `finish`: `userConfig: "loaded"` after
 * `provider`, then `gateProfile: null` and `finish: null` after it.
 */
function liftUnconfigured(
  manifest: Omit<RunRecordManifest, "userConfig" | "gateProfile" | "finish">,
): RunRecordManifest {
  return withUnrecordedGateProfile(withLoadedUserConfig(manifest));
}

const readPhaseRecordManifest = readPhaseRecordManifestAs("phase record manifest");

// A non-object names no kind; it fails before either decoder runs.
const readAnyRecordManifest = readPhaseRecordManifestAs("record manifest");

// Born with `$schema`: a decision manifest without one is unreadable. One
// stamped below the format's current stamp is read by the frozen 0.34.0
// decoder when stamped 0.34.0 or later, by the frozen 0.30.0 decoder when
// stamped 0.30.0 or later (its failure kinds are a subset of the current ones),
// by the frozen 0.28.0 decoder when stamped 0.28.0 or later, else by the frozen
// 0.25.0 decoder; an 0.25.0 manifest is an interactive record. Every lift turns
// the doctrine sources a frozen shape recorded (a `skill`, bundled or project,
// or a `file`, each with a `fingerprint`) into `default`, `project` and `file`
// sources with the same text's `sha256`, as `liftFrozenDecisionDoctrine` says.
// Every lift of a shape below 0.30.0 turns a Vibe usage into unavailable, and a
// failed record, which named no failure before 0.30.0, gets `failure: null`.
const readDecisionRecordManifest: Reader<RecordManifest> = (file, input) => {
  if (isDocumentObject(input) && isStampedBelowCurrent("decision-record-manifest", input)) {
    // `isStampedBelowCurrent` has parsed the stamp, so the release is there.
    const release = parseSchemaUrl(input["$schema"])?.release ?? "0.0.0";
    if (compareReleases(release, "0.34.0") >= 0) {
      const frozen = decodeDecisionRecordManifestV0_34_0(input);
      if (Result.isFailure(frozen)) {
        return Result.fail(
          readError(file, "decision-record-manifest", formatFirstViolation(frozen.failure)),
        );
      }
      const { $schema: _schema, ...manifest } = frozen.success;
      return Result.succeed({
        ...manifest,
        doctrine: liftFrozenDecisionDoctrine(manifest.doctrine),
      });
    }
    if (compareReleases(release, "0.30.0") >= 0) {
      const frozen = decodeDecisionRecordManifestV0_30_0(input);
      if (Result.isFailure(frozen)) {
        return Result.fail(
          readError(file, "decision-record-manifest", formatFirstViolation(frozen.failure)),
        );
      }
      const { $schema: _schema, ...manifest } = frozen.success;
      return Result.succeed({
        ...manifest,
        doctrine: liftFrozenDecisionDoctrine(manifest.doctrine),
      });
    }
    const older =
      compareReleases(release, "0.28.0") >= 0
        ? decodeDecisionRecordManifestV0_28_0(input)
        : decodeDecisionRecordManifestV0_25_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(
        readError(file, "decision-record-manifest", formatFirstViolation(older.failure)),
      );
    }
    const { $schema: _schema, ...manifest } = older.success;
    return Result.succeed(liftFrozenDecisionManifest(manifest));
  }
  return readSchemaBornPersisted(input, {
    format: "decision-record-manifest",
    label: "decision record manifest",
    file,
    decodeCurrent: decodeDecisionRecordManifestFile,
    fromCurrent: ({ $schema: _schema, ...manifest }) => manifest,
  });
};

// Born with `$schema`: a review manifest without one is unreadable. One
// stamped below the format's current stamp is read by the frozen 0.45.0
// decoder when stamped 0.45.0 or later, else by the frozen 0.29.0 decoder, the
// shape the format was born with, which recorded no routing: its lift gets
// `routing: null` (not recorded), never a guessed route. Neither frozen shape
// recorded the doctrine a code review followed: a lifted code-review entry
// gets `doctrine: null` (not recorded), never a guessed source, and a
// compliance-review entry, which follows no doctrine, gets none.
const readReviewRecordManifest: Reader<RecordManifest> = (file, input) => {
  if (isDocumentObject(input) && isStampedBelowCurrent("review-record-manifest", input)) {
    if (isStampedAtOrAbove("review-record-manifest", input, "0.45.0")) {
      const frozen = decodeReviewRecordManifestV0_45_0(input);
      if (Result.isFailure(frozen)) {
        return Result.fail(
          readError(file, "review-record-manifest", formatFirstViolation(frozen.failure)),
        );
      }
      const { $schema: _schema, ...manifest } = frozen.success;
      return Result.succeed(withUnrecordedReviewDoctrine(manifest));
    }
    const older = decodeReviewRecordManifestV0_29_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(
        readError(file, "review-record-manifest", formatFirstViolation(older.failure)),
      );
    }
    const { $schema: _schema, ...manifest } = older.success;
    return Result.succeed(withUnrecordedReviewDoctrine({ ...manifest, routing: null }));
  }
  return readSchemaBornPersisted(input, {
    format: "review-record-manifest",
    label: "review record manifest",
    file,
    decodeCurrent: decodeReviewRecordManifestFile,
    fromCurrent: ({ $schema: _schema, ...manifest }) => manifest,
  });
};

// Born with `$schema`: a revision manifest without one is unreadable. One
// stamped below the format's current stamp is read by the frozen 0.45.0
// decoder when stamped 0.45.0 or later, else by the frozen 0.38.0 decoder, the
// shape the format was born with, which recorded no routing: its lift inserts
// `routing: null` (not recorded) after `effort`, never a guessed route. Neither
// frozen shape recorded the doctrine the session followed: every lift inserts
// `doctrine: null` (not recorded) after `routing`, never a guessed source.
const readRevisionRecordManifest: Reader<RecordManifest> = (file, input) => {
  if (isDocumentObject(input) && isStampedBelowCurrent("revision-record-manifest", input)) {
    if (isStampedAtOrAbove("revision-record-manifest", input, "0.45.0")) {
      const frozen = decodeRevisionRecordManifestV0_45_0(input);
      if (Result.isFailure(frozen)) {
        return Result.fail(
          readError(file, "revision-record-manifest", formatFirstViolation(frozen.failure)),
        );
      }
      const { $schema: _schema, ...manifest } = frozen.success;
      return Result.succeed(withUnrecordedRevisionDoctrine(manifest));
    }
    const older = decodeRevisionRecordManifestV0_38_0(input);
    if (Result.isFailure(older)) {
      return Result.fail(
        readError(file, "revision-record-manifest", formatFirstViolation(older.failure)),
      );
    }
    const { $schema: _schema, ...manifest } = older.success;
    return Result.succeed(withUnrecordedRevisionRouting(manifest));
  }
  return readSchemaBornPersisted(input, {
    format: "revision-record-manifest",
    label: "revision record manifest",
    file,
    decodeCurrent: decodeRevisionRecordManifestFile,
    fromCurrent: ({ $schema: _schema, ...manifest }) => manifest,
  });
};

/**
 * Reads a finding's fate record `record.json`. Born with `$schema`, so one
 * without it is unreadable. Not a member of the record-manifest union: fate
 * records stay outside `readRecordManifestFile`.
 */
export const readFindingFateRecordManifestFile: Reader<FindingFateRecordManifest> = (file, input) =>
  readSchemaBornPersisted(input, {
    format: "finding-fate-record-manifest",
    label: "finding fate record manifest",
    file,
    decodeCurrent: decodeFindingFateRecordManifestFile,
    fromCurrent: ({ $schema: _schema, ...manifest }) => manifest,
  });

const MANIFEST_READERS: Readonly<Record<string, Reader<RecordManifest>>> = {
  "phase-record-manifest": readPhaseRecordManifest,
  "authoring-record-manifest": readAuthoringRecordManifest,
  "decision-record-manifest": readDecisionRecordManifest,
  "review-record-manifest": readReviewRecordManifest,
  "revision-record-manifest": readRevisionRecordManifest,
};

// The reader of the record manifest format a document's `$schema` names at a release newer than
// PHAX_RELEASE, when it names one.
function newerManifestReader(
  input: Readonly<Record<string, unknown>>,
): Reader<RecordManifest> | undefined {
  const named = parseSchemaUrl(input["$schema"]);
  if (named === undefined || compareReleases(named.release, PHAX_RELEASE) <= 0) return undefined;
  return Object.hasOwn(MANIFEST_READERS, named.formatId)
    ? MANIFEST_READERS[named.formatId]
    : undefined;
}

/**
 * Reads any `record.json` on phax/records/v1, by its `kind`: "review" is read
 * as a review manifest, "decision" as a decision manifest and "revision" as a
 * revision manifest (all born with `$schema`), "authoring" as an
 * authoring manifest, anything else as a phase manifest. A `$schema` manifest
 * is read by the file union. A manifest without `$schema` is read by the
 * authoring pre-schema decoder when its `kind` is "authoring", and by the
 * phase pre-schema decoder otherwise, so a version-1 phase manifest is refused
 * as not in the pre-schema shape.
 */
export const readRecordManifestFile: Reader<RecordManifest> = (file, input) => {
  if (!isDocumentObject(input)) return readAnyRecordManifest(file, input);
  // A stamp newer than this phax is the first thing said, whatever the body's `kind` (a later
  // release may have changed it): the manifest format the stamp names refuses it by release.
  const newer = newerManifestReader(input);
  if (newer !== undefined) return newer(file, input);
  if (input["kind"] === "review") return readReviewRecordManifest(file, input);
  if (input["kind"] === "decision") return readDecisionRecordManifest(file, input);
  if (input["kind"] === "revision") return readRevisionRecordManifest(file, input);
  return input["kind"] === "authoring"
    ? readAuthoringRecordManifest(file, input)
    : readPhaseRecordManifest(file, input);
};
