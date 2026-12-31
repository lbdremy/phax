// The only source of test documents for the schemas package (spec §5.11).
// Every document is a made-up value typed as a format's frozen pre-schema
// type, or, for a format born with $schema, as phax's in-memory type. `preSchemaDocuments` encodes it through the frozen module, so it
// survives phax's later shape changes; `validDocuments` encodes it through
// phax's own schema, so a schema change breaks the build rather than silently
// staling a fixture. Nothing here comes from a phax home, a records branch or
// another repository.
import { Schema } from "effect";
import { FIRST_SUPPORTED_RELEASE } from "../../../packages/schemas/src/generated/index.js";
import { UNKNOWN } from "../../../packages/schemas/src/shapes.js";
import {
  developmentBuildMessage,
  preSchemaUnsupportedMessage,
} from "../../../packages/schemas/src/shapes.js";
import { BranchNameSchema } from "../../../src/domain/branded.js";
import {
  ApprovalRecordFileSchema,
  PlanRecordFileSchema,
  type PlanRecord,
} from "../../../src/schemas/approvalRecord.js";
import {
  ArchitectureReportFileSchema,
  ArchitectureRequestFileSchema,
} from "../../../src/schemas/architecture.js";
import { AuthoringRecordManifestFileSchema } from "../../../src/schemas/authoringRecord.js";
import {
  BriefRecordFileSchema,
  BriefRequestFileSchema,
  type BriefRecord,
  type PhaseBriefRequest,
} from "../../../src/schemas/brief.js";
import { BriefReportFileSchema, type BriefReport } from "../../../src/schemas/briefReport.js";
import {
  CodeReviewAnswerSchema,
  CodeReviewFileSchema,
  type CodeReview,
} from "../../../src/schemas/codeReview.js";
import {
  ComplianceReviewAnswerSchema,
  ComplianceReviewFileSchema,
} from "../../../src/schemas/complianceReview.js";
import { CostLedgerFileSchema, type CostLedger } from "../../../src/schemas/costLedger.js";
import {
  DecisionRecordManifestFileSchema,
  type DecisionRecordManifest,
} from "../../../src/schemas/decisionRecord.js";
import {
  ReviewRecordManifestFileSchema,
  type ReviewRecordManifestFile,
} from "../../../src/schemas/reviewRecord.js";
import {
  RevisionRecordManifestFileSchema,
  type WrittenRevisionRecordManifest,
} from "../../../src/schemas/revisionRecord.js";
import type { SessionDoctrineSource } from "../../../src/schemas/doctrineSource.js";
import type { RoutingRecord } from "../../../src/schemas/routeRecord.js";
import {
  DecideVerdictsFileSchema,
  type DecideVerdicts,
} from "../../../src/schemas/decideVerdicts.js";
import { GateAttributionFileSchema } from "../../../src/schemas/gateAttribution.js";
import { GateReportFileSchema, type GateReport } from "../../../src/schemas/gateReport.js";
import { GateRequestFileSchema, type GateRequest } from "../../../src/schemas/gateRequest.js";
import {
  PlanHandDecisionAnswerFileSchema,
  SpecHandDecisionAnswerFileSchema,
  type PlanHandDecisionAnswer,
  type SpecHandDecisionAnswer,
} from "../../../src/schemas/handDecisionAnswer.js";
import { HandDecisionAnswerV0_25_0Schema } from "../../../src/schemas/history/hand-decision-answer/0.25.0.js";
import {
  AuthoringRecordManifestPreSchemaSchema,
  type AuthoringRecordManifestPreSchema,
} from "../../../src/schemas/history/authoring-record-manifest/pre-schema.js";
import { ComplianceReviewV0_17_0Schema } from "../../../src/schemas/history/compliance-review/0.17.0.js";
import { ComplianceReviewV0_32_0Schema } from "../../../src/schemas/history/compliance-review/0.32.0.js";
import { CodeReviewV0_29_0Schema } from "../../../src/schemas/history/code-review/0.29.0.js";
import { CodeReviewV0_32_0Schema } from "../../../src/schemas/history/code-review/0.32.0.js";
import {
  ComplianceReviewPreSchemaSchema,
  type ComplianceReviewPreSchema,
} from "../../../src/schemas/history/compliance-review/pre-schema.js";
import {
  GateAttributionPreSchemaSchema,
  type GateAttributionPreSchema,
} from "../../../src/schemas/history/gate-attribution/pre-schema.js";
import {
  PhaseFileReconciliationPreSchemaSchema,
  type PhaseFileReconciliationPreSchema,
} from "../../../src/schemas/history/phase-file-reconciliation/pre-schema.js";
import {
  PhaseRecordManifestPreSchemaSchema,
  type PhaseRecordManifestPreSchema,
} from "../../../src/schemas/history/phase-record-manifest/pre-schema.js";
import {
  PhaseStatusPreSchemaSchema,
  type PhaseStatusPreSchema,
} from "../../../src/schemas/history/phase-status/pre-schema.js";
import {
  PhaxPlanPreSchemaSchema,
  type PhaxPlanPreSchema,
} from "../../../src/schemas/history/phax-plan/pre-schema.js";
import {
  PlanApprovalsPreSchemaSchema,
  type PlanApprovalsPreSchema,
} from "../../../src/schemas/history/plan-approvals/pre-schema.js";
import {
  PlanDocumentPreSchemaSchema,
  type PlanDocumentPreSchema,
} from "../../../src/schemas/history/plan-document/pre-schema.js";
import {
  RegistryPreSchemaSchema,
  type RegistryPreSchema,
} from "../../../src/schemas/history/registry/pre-schema.js";
import {
  CodeReviewSessionPreSchemaSchema,
  type CodeReviewSessionPreSchema,
} from "../../../src/schemas/history/code-review-session/pre-schema.js";
import { CodeReviewSessionFileSchema } from "../../../src/schemas/codeReviewSession.js";
import {
  PublicationPreSchemaSchema,
  type PublicationPreSchema,
} from "../../../src/schemas/history/publication/pre-schema.js";
import { PublicationFileSchema } from "../../../src/schemas/publication.js";
import {
  AgentBindingPreSchemaSchema,
  type AgentBindingPreSchema,
} from "../../../src/schemas/history/agent-binding/pre-schema.js";
import { AgentBindingFileSchema } from "../../../src/schemas/phaseAgentBinding.js";
import {
  ModelResolutionPreSchemaSchema,
  type ModelResolutionPreSchema,
} from "../../../src/schemas/history/model-resolution/pre-schema.js";
import {
  ModelResolutionFileSchema,
  type ModelResolution,
} from "../../../src/schemas/modelResolution.js";
import { GlobalFileReconciliationPreSchemaSchema } from "../../../src/schemas/history/global-file-reconciliation/pre-schema.js";
import {
  GlobalFileReconciliationFileSchema,
  type GlobalFileReconciliation,
} from "../../../src/schemas/globalReconciliation.js";
import {
  ConfigSnapshotPreSchemaSchema,
  type ConfigSnapshotPreSchema,
} from "../../../src/schemas/history/config-snapshot/pre-schema.js";
import { ConfigSnapshotFileSchema } from "../../../src/schemas/configSnapshot.js";
import {
  SecurityPosturePreSchemaSchema,
  type SecurityPosturePreSchema,
} from "../../../src/schemas/history/security-posture/pre-schema.js";
import { SecurityPostureFileSchema } from "../../../src/schemas/securityPosture.js";
import {
  AdjustPlanSessionPreSchemaSchema,
  type AdjustPlanSessionPreSchema,
} from "../../../src/schemas/history/adjust-plan-session/pre-schema.js";
import { AdjustPlanSessionFileSchema } from "../../../src/schemas/adjustPlanSession.js";
import {
  PhaxConfigPreSchemaSchema,
  type PhaxConfigPreSchema,
} from "../../../src/schemas/history/phax-config/pre-schema.js";
import {
  PhaxConfigFileSchema,
  PhaxUserOverlayFileSchema,
} from "../../../src/schemas/phaxConfigFormat.js";
import {
  PhaxUserOverlayPreSchemaSchema,
  type PhaxUserOverlayPreSchema,
} from "../../../src/schemas/history/phax-user-overlay/pre-schema.js";
import {
  RunStatusPreSchemaSchema,
  type RunStatusPreSchema,
} from "../../../src/schemas/history/run-status/pre-schema.js";
import {
  SpecApprovalsPreSchemaSchema,
  type SpecApprovalsPreSchema,
} from "../../../src/schemas/history/spec-approvals/pre-schema.js";
import {
  SpecDocumentPreSchemaSchema,
  type SpecDocumentPreSchema,
} from "../../../src/schemas/history/spec-document/pre-schema.js";
import { FirstReadingFileSchema } from "../../../src/schemas/firstReading.js";
import { InteractiveHandoffFileSchema } from "../../../src/schemas/interactiveHandoff.js";
import { InteractiveSessionFileSchema } from "../../../src/schemas/interactiveSession.js";
import { AcceptanceRequestFileSchema } from "../../../src/schemas/acceptanceRequest.js";
import { OracleRequestV0_26_0Schema } from "../../../src/schemas/history/oracle-request/0.26.0.js";
import { PlanExtractionAnswerSchema } from "../../../src/schemas/planExtraction.js";
import { ReviewStopFileSchema } from "../../../src/schemas/reviewStop.js";
import { RunListFileSchema } from "../../../src/schemas/runList.js";
import { ArtifactStatusFileSchema } from "../../../src/schemas/artifactStatusDocument.js";
import { FindingFateRecordManifestFileSchema } from "../../../src/schemas/findingFateRecord.js";
import { HandoffFindingsFileSchema } from "../../../src/schemas/handoffFindings.js";
import { PhaseHandoffFileSchema } from "../../../src/schemas/phaseHandoff.js";
import { DoTaskFileSchema } from "../../../src/schemas/doTask.js";
import { DoRequestFileSchema } from "../../../src/schemas/doRequest.js";
import {
  PlanAuditReportFileSchema,
  PlanAuditRequestFileSchema,
} from "../../../src/schemas/planAudit.js";
import { MessageLineFileSchema } from "../../../src/schemas/messageLine.js";
import { FindingListFileSchema } from "../../../src/schemas/findingList.js";
import { PlanLintFileSchema } from "../../../src/schemas/planLint.js";
import { PlanOverviewFileSchema } from "../../../src/schemas/planOverview.js";
import { PhaxPlanFileSchema } from "../../../src/schemas/phaxPlan.js";
import { PlanDocumentFileSchema } from "../../../src/schemas/planDocument.js";
import type { TestLine } from "../../../src/schemas/testLine.js";
import { renderTestLine } from "../../../src/domain/plan/testLineGrammar.js";
import { PhaseFileReconciliationFileSchema } from "../../../src/schemas/reconciliation.js";
import { withSchemaUrl } from "../../../src/schemas/persisted.js";
import { RegistryFileSchema } from "../../../src/schemas/registry.js";
import {
  RunRecordManifestFileSchema,
  liftFrozenTokenUsage,
} from "../../../src/schemas/runRecord.js";
import {
  compareReleases,
  schemaUrl,
  type FormatId,
  type PreSchemaFormatId,
} from "../../../src/schemas/schemaUrl.js";
import {
  SpecApprovalRecordFileSchema,
  SpecRecordFileSchema,
  type SpecRecord,
} from "../../../src/schemas/specApprovalRecord.js";
import {
  SURFACE_SUMMARY_PLACEHOLDER,
  SpecDocumentFileSchema,
} from "../../../src/schemas/specDocument.js";
import {
  PhaseStatusFileSchema,
  RunStatusFileSchema,
  type PhaseStop,
} from "../../../src/schemas/status.js";

export type Doc = Readonly<Record<string, unknown>>;

function encoded<A, I>(schema: Schema.Codec<A, I>, value: A): Doc {
  return Schema.encodeSync(schema)(value) as Doc;
}

/** A copy of `doc` with `key` set to `value`. */
export function withKey(doc: Doc, key: string, value: unknown): Doc {
  return { ...doc, [key]: value };
}

/** Every key and string in `value`, depth first. */
export function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, entry]) => [key, ...strings(entry)]);
  }
  return [];
}

/** The keys and strings in `value` that name a home directory or a phax home. */
export function homePaths(value: unknown): string[] {
  return strings(value).filter((text) => /\/Users\/|\/home\/|~\/\.phax/.test(text));
}

/** A copy of `doc` without `key`. */
export function withoutKey(doc: Doc, key: string): Doc {
  const { [key]: _removed, ...rest } = doc;
  return rest;
}

const RUN_ID = "run-0001";
const CREATED_AT = "2026-01-01T09:00:00.000Z";
const UPDATED_AT = "2026-01-01T09:30:00.000Z";
const BASELINE = "0123456789abcdef0123456789abcdef01234567";

const registry: RegistryPreSchema = {
  version: 1,
  runs: [
    {
      namespace: "example",
      shortName: "example-run",
      runId: RUN_ID,
      state: "running",
      branch: "phax/example-run",
      projectName: "example-repo",
      phasesCount: 2,
      createdAt: CREATED_AT,
      updatedAt: UPDATED_AT,
    },
  ],
};

const runStatus: RunStatusPreSchema = {
  version: 1,
  namespace: "example",
  shortName: "example-run",
  runId: RUN_ID,
  state: "running",
  createdAt: CREATED_AT,
  updatedAt: UPDATED_AT,
  phasesCount: 2,
  currentPhaseIndex: 0,
  gateProfileId: "standard",
};

/** A made-up full commit sha: the base a phase status written today notes. */
export const EXAMPLE_BASE = "0123456789abcdef0123456789abcdef01234567";

const phaseStatus: PhaseStatusPreSchema = {
  version: 1,
  phaseId: "phase-01",
  phaseIndex: 0,
  state: "running",
  model: "example-model",
  effort: "high",
  createdAt: CREATED_AT,
  updatedAt: UPDATED_AT,
  branchName: Schema.decodeSync(BranchNameSchema)("phax/example-run--phase-01"),
  worktreePath: "/work/example-repo/worktrees/phase-01",
};

const phaxPlan: PhaxPlanPreSchema = {
  version: 1,
  run: {
    shortName: "example-run",
    title: "Example run",
    branch: "phax/example-run",
    requiredCommands: ["pnpm test"],
  },
  phases: [
    {
      id: "phase-01",
      title: "Add the example module",
      model: "example-model",
      effort: "high",
      planMarkdownAnchor: "#phase-01-example",
      plannedFilesToCreate: ["src/example.ts"],
      plannedFilesToEdit: ["src/index.ts"],
      optionalFilesToEdit: ["README.md"],
      commit: { subject: "feat: add the example module", body: "Adds the example module." },
    },
  ],
};

const complianceReview: ComplianceReviewPreSchema = {
  version: 1,
  verdict: "conformant-with-deviations",
  summary: "The run delivers the plan, with one deviation.",
  perPhase: [
    {
      phaseId: "phase-01",
      verdict: "conformant-with-deviations",
      findings: [{ dimension: "files", severity: "deviation", message: "README.md was touched" }],
    },
  ],
  attentionPoints: ["README.md changed"],
  pointers: ["src/example.ts"],
};

const planApprovals: PlanApprovalsPreSchema = {
  version: 1,
  records: {
    "docs/plans/example.md": {
      planFingerprint: "plan-fingerprint-0001",
      approvedAt: CREATED_AT,
      baseline: BASELINE,
      sourceSpec: { path: "docs/specs/example.md", fingerprint: "spec-fingerprint-0001" },
    },
  },
};

const specApprovals: SpecApprovalsPreSchema = {
  version: 1,
  records: {
    "docs/specs/example.md": {
      specFingerprint: "spec-fingerprint-0001",
      approvedAt: CREATED_AT,
      baseline: BASELINE,
    },
  },
};

// A format born with $schema has no pre-schema type: its current record is
// typed as phax's in-memory value.
const planRecord: PlanRecord = {
  artifact: "docs/plans/example.md",
  planFingerprint: "plan-fingerprint-0001",
  approvedAt: CREATED_AT,
  baseline: BASELINE,
  code: null,
  sourceSpec: { path: "docs/specs/example.md", fingerprint: "spec-fingerprint-0001" },
  approvedBy: { kind: "machine", grant: "roadmap-loop" },
};

const specRecord: SpecRecord = {
  artifact: "docs/specs/example.md",
  specFingerprint: "spec-fingerprint-0001",
  approvedAt: CREATED_AT,
  baseline: BASELINE,
  approvedBy: { kind: "operator", name: "Ada Lovelace" },
};

const phaseRecordManifest: PhaseRecordManifestPreSchema = {
  version: 2,
  runId: RUN_ID,
  phaseId: "phase-01",
  shape: "full",
  sourceSha: "abc1234",
  model: "example-model",
  effort: "high",
  provider: "claude-code",
  outcome: "committed",
  usage: {
    available: true,
    usage: {
      provider: "claude-code",
      inputTokens: 1000,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 200,
      outputTokens: 300,
      totalCostUsd: 0.01,
    },
  },
  verifiedSurfaces: ["local", "structural"],
};

const authoringRecordManifest: AuthoringRecordManifestPreSchema = {
  version: 1,
  kind: "authoring",
  authoringId: "authoring-0001",
  artifact: "docs/specs/example.md",
  artifactKind: "spec",
  shape: "skeleton",
  sourceSha: "def5678",
  provider: "codex-cli",
  model: "example-model",
  effort: "medium",
  outcome: "committed",
  usage: {
    available: true,
    usage: {
      provider: "codex-cli",
      inputTokens: 500,
      cachedInputTokens: 100,
      outputTokens: 50,
      reasoningOutputTokens: 10,
    },
  },
};

/** A gate attribution's time no one recorded. */
const UNKNOWN_TIME = { kind: "unknown" } as const;

const gateAttribution = {
  phase: "phase-01",
  steps: [
    { command: "pnpm typecheck", surface: "structural", result: "pass" },
    { command: "pnpm test", surface: "local", result: "fail" },
  ],
} satisfies GateAttributionPreSchema;

const publication: PublicationPreSchema = {
  version: 1,
  enabled: true,
  provider: "github",
  remote: "origin",
  branch: "phax/example-run",
  baseBranch: "main",
  pushStatus: "pushed",
  prStatus: "created",
  pullRequestUrl: "https://example.com/garden/pull/7",
  createdAt: CREATED_AT,
};

const agentBinding: AgentBindingPreSchema = {
  version: 1,
  shortName: "example-run",
  runId: RUN_ID,
  phaseId: "phase-01",
  phaseIndex: 0,
  phaseName: "Sow the garden beds",
  provider: "claude-code",
  adapter: "claude",
  model: "claude-opus-5-5",
  effort: "medium",
  sessionId: "session-0001",
  sessionHandle: null,
  worktreePath: "/work/example/.phax/worktrees/example-run/phase-01",
  cwd: "/work/example/.phax/worktrees/example-run/phase-01",
  launchedAt: CREATED_AT,
  status: "completed",
};

// A resolution as phax wrote it from 0.45.0, with its route: the latest pre-schema shape,
// with every key phax writes. model-resolution.json never held `version`. Its
// families are among those both shapes name, so it is either shape's document.
const modelResolution: ModelResolution & ModelResolutionPreSchema = {
  requested: { model: "mistral-large-3", family: "mistral-large", effort: "high" },
  selected: {
    provider: "claude-code",
    family: "claude-opus",
    thinking: "medium",
    concreteModel: "claude-opus-5-5",
  },
  relationship: "equivalent",
  route: {
    kind: "anchor",
    anchor: { model: "claude-opus-5-5", effort: "medium" },
    toAnchor: "equivalent",
    fromAnchor: "exact",
  },
  reason: "mistral-vibe is disabled; routed through the Claude anchor claude-opus-5-5/medium.",
  skippedForSecurity: [{ provider: "mistral-vibe", reason: "network profile offline" }],
};

// A reconciliation as phax wrote it after review corrections: the latest pre-schema shape,
// with every key phax writes. global-file-reconciliation.json never held `version`.
const globalFileEntry: GlobalFileReconciliation["files"][number] = {
  path: "src/garden/watering.ts",
  plannedInPhases: ["phase-01"],
  touchedInPhases: ["phase-01"],
  optionalInPhases: ["phase-02"],
  expectedActions: ["edit"],
  actualActions: ["modified"],
  planned: true,
  unplanned: false,
  missing: false,
  extraTouch: false,
  attention: "review",
  reviewCorrectedInPhases: ["phase-02"],
  status: "review-corrected",
};
const globalFileReconciliation: GlobalFileReconciliation = {
  files: [globalFileEntry],
  unplanned: [],
  missing: [],
  attentionPoints: [globalFileEntry],
};

// A config snapshot as phax wrote it before `$schema`, with both overlays, a project layer key
// no phax.json defines and a reload, so every key phax writes is set.
const configSnapshot: ConfigSnapshotPreSchema = {
  version: 1,
  takenAt: CREATED_AT,
  sources: {
    project: "phax.json",
    localOverlay: "phax.local.json",
    globalOverlay: "/work/example/phax-home/config.json",
  },
  layers: {
    project: { version: 1, protectedPaths: ["phax.json"], exampleExtension: { beds: 4 } },
    localOverlay: { agent: { maxFixAttempts: 2 } },
    globalOverlay: { telemetry: { enabled: false } },
  },
  reloads: [{ at: UPDATED_AT, changed: true }],
};

// A version 5 security posture, the last phax wrote before `$schema`: a closed stop, a
// beforeGate origin and the handoff source, so every key phax writes is set.
const securityPosture: Extract<SecurityPosturePreSchema, { readonly version: 5 }> = {
  version: 5,
  mode: "secure",
  provider: "claude-code",
  sandboxEnabled: true,
  filesystem: { allowRead: ["/work/example"], allowWrite: ["/work/example/worktree"] },
  network: { profile: "provider-only" },
  mcp: { mode: "allowlist", allow: ["example-docs"] },
  downgraded: false,
  marks: ["mcp-narrowed"],
  agentCommands: [
    {
      command: "phax handoff draft",
      source: "handoff",
      explicit: true,
      requiredByPlan: false,
      enforcement: "prefix",
      degraded: false,
    },
  ],
  skillEditGrants: [".claude/skills/example/SKILL.md"],
  protectedPaths: {
    globs: [
      { glob: "phax.json", origin: "config" },
      { glob: "lint-baseline.json", origin: "beforeGate:prune-lint" },
    ],
    enforcement: "enforced",
  },
  providerSkippedForSecurity: [{ provider: "codex-cli", reason: "no MCP allowlist" }],
  stop: {
    cause: "declared",
    personWork: "outside-phax-enforcement",
    turns: [
      { turn: "turn-01", kind: "first-turn", narrowing: "read-only-tools", agentCommands: [] },
    ],
  },
};

const codeReviewSession: CodeReviewSessionPreSchema = {
  version: 1,
  shortName: "example-run",
  runId: RUN_ID,
  provider: "claude-code",
  sessionId: "session-0001",
  worktreePath: "/work/example/.phax/worktrees/example-run/review",
  createdAt: CREATED_AT,
  updatedAt: UPDATED_AT,
};

const adjustPlanSession: AdjustPlanSessionPreSchema = {
  version: 1,
  planPath: "/work/example/docs/plans/example-plan.md",
  landedRunKey: "example.example-run",
  provider: "claude-code",
  sessionId: "session-0002",
  cwd: "/work/example",
  createdAt: CREATED_AT,
  updatedAt: UPDATED_AT,
};

// The phax.json of a made-up garden repository, as phax 0.47 read it.
const phaxConfig: PhaxConfigPreSchema = {
  version: 1,
  name: "garden",
  beforeGate: [],
  gateProfiles: {
    standard: {
      protectedPaths: [],
      beforeGate: [],
      steps: [{ command: "pnpm test", surface: "local", firing: "every-phase", output: "log" }],
    },
  },
};

// The phax.local.json of a gardener, as phax 0.47 read it: the spec's §6 overlay.
const phaxUserOverlay: PhaxUserOverlayPreSchema = {
  publish: { auto: true },
  security: { agentCommands: ["pnpm vitest run"] },
};

const phaseFileReconciliation: PhaseFileReconciliationPreSchema = {
  phaseId: "phase-01",
  createdAsPlanned: ["src/example.ts"],
  editedAsPlanned: ["src/index.ts"],
  missingPlannedCreate: [],
  missingPlannedEdit: [],
  createdButPlannedEdit: [],
  editedButPlannedCreate: [],
  unplannedCreated: [],
  unplannedEdited: [],
  optionalTouched: ["README.md"],
  deletions: [],
  renames: [{ from: "src/old.ts", to: "src/new.ts" }],
  hasDeviations: false,
};

/**
 * The reconciliation above under the current rules: its rename into an
 * unplanned path is one `renamed` deviation, so it has deviations.
 */
const phaseFileReconciliationDeviations = {
  deviations: [{ kind: "renamed" as const, path: "src/new.ts", from: "src/old.ts" }],
  hasDeviations: true,
};

const gateRequest: GateRequest = {
  phase: "phase-02",
  base: EXAMPLE_BASE,
  terminal: false,
  phases: [
    { id: "phase-01", files: ["src/example.ts", "tests/example.test.ts"] },
    { id: "phase-02", files: ["src/other.ts"] },
  ],
};

const briefRequest: PhaseBriefRequest = {
  ...gateRequest,
  files: ["src/example.ts", "src/missing.ts"],
};

const gateReport: GateReport = {
  outcome: "checked",
  findings: [
    {
      id: "example-no-io src/example.ts node:fs",
      rule: "a module under src/ imports no node: module",
      location: { file: "src/example.ts", lines: [3, 3] },
      message: "imports node:fs",
      related: [{ file: "src/other.ts", lines: [1, 4], why: "the caller, where the read belongs" }],
      guide: { summary: "keep I/O in the caller", read: "guides/example.md" },
    },
  ],
  review: [{ owner: "example-team", note: "whether the greeting reads well" }],
};

const briefReport: BriefReport = {
  rules: [
    {
      rule: "a module under src/ imports no node: module",
      files: ["src/example.ts", "src/missing.ts"],
      guide: { summary: "keep I/O in the caller", read: "guides/example.md" },
    },
  ],
  findings: [
    {
      id: "example-no-io src/example.ts node:fs",
      rule: "a module under src/ imports no node: module",
      location: { file: "src/example.ts", lines: null },
      message: "imports node:fs",
      related: [],
      guide: null,
      due: "this-phase",
    },
  ],
};

const handDecisionAnswer: SpecHandDecisionAnswer = {
  kind: "spec",
  decisions: [
    {
      id: "q-retention",
      verdict: {
        kind: "decided",
        chosen: "keep-30",
        abandoned: ["keep-7"],
        why: "a month covers a release cycle",
        advocate: "a week keeps the disk small",
        principles: ["S1"],
        reversibility: "cheap",
        by: { kind: "operator", name: "Example Operator" },
        at: "2026-10-16T09:30:00Z",
        revised: [],
      },
    },
  ],
  markdown: "---\nstatus: Draft\n---\n# Example spec\n",
};

const planHandDecisionAnswer: PlanHandDecisionAnswer = {
  kind: "plan",
  decisions: [
    {
      id: "q-owner",
      verdict: {
        ...handDecisionAnswer.decisions[0]!.verdict,
        chosen: "p2",
        abandoned: ["p1"],
        phase: "phase-02",
      },
    },
  ],
  markdown: "---\nstatus: Draft\n---\n# Example plan\n",
};

const decideVerdicts: DecideVerdicts = {
  artifact: "docs/specs/2610250900-example-spec.md",
  verdicts: [
    { question: "q-retention", chosen: "keep-30", note: null },
    { question: "q-format", chosen: "other", note: "Newline-delimited JSON, one record a line." },
  ],
};

// A spoke whose provider is disabled, reached through its Claude anchor.
const anchorRouting: RoutingRecord = {
  requested: { model: "mistral-large-4-0", effort: "high" },
  route: {
    kind: "anchor",
    anchor: { model: "claude-haiku-5-5", effort: "high" },
    toAnchor: "upgrade",
    fromAnchor: "exact",
  },
  selected: { provider: "claude-code", model: "claude-haiku-5-5", effort: "high" },
  relationship: "upgrade",
};

const directRouting: RoutingRecord = {
  requested: { model: "example-model", effort: "medium" },
  route: { kind: "direct" },
  selected: { provider: "claude-code", model: "example-model", effort: "medium" },
  relationship: "exact",
};

const defaultDoctrine: readonly SessionDoctrineSource[] = [
  { kind: "default", name: "phax-spec-doctrine", sha256: "c".repeat(64) },
];

const reviewRecordManifest: Omit<ReviewRecordManifestFile, "$schema"> = {
  kind: "review",
  runId: "2610270900-example",
  review: "compliance-review",
  routing: anchorRouting,
};

const decisionRecordManifest: DecisionRecordManifest = {
  kind: "decision",
  decisionId: "2610160930-example/01",
  artifact: "docs/specs/2610160930-example.md",
  artifactKind: "spec",
  mode: "interactive",
  session: "new",
  doctrine: [
    { kind: "default", name: "phax-decide-spec", sha256: "a".repeat(64) },
    { kind: "file", path: "docs/doctrine/spec.md", sha256: "b".repeat(64) },
  ],
  questions: ["q-retention", "q-scope"],
  arbitrated: 2,
  departed: 1,
  sourceSha: "abc1234",
  shape: "skeleton",
  provider: "claude-code",
  model: "example-model",
  effort: "high",
  outcome: "committed",
  commit: "def5678",
  usage: { available: false },
};

const revisionRecordManifest: WrittenRevisionRecordManifest = {
  kind: "revision",
  revisionId: "2610160930-example/01",
  artifact: "docs/specs/2610160930-example.md",
  artifactKind: "spec",
  session: "new",
  requester: { kind: "operator", name: "Ada Example" },
  newQuestions: ["q-scope"],
  sourceSha: "abc1234",
  shape: "skeleton",
  provider: "claude-code",
  model: "example-model",
  requestedModel: "example-model",
  effort: "medium",
  routing: directRouting,
  doctrine: defaultDoctrine,
  usage: { available: false },
  outcome: "committed",
  commit: "def5678",
};

const costLedger: CostLedger = {
  entries: [
    {
      role: "phase",
      phase: "phase-01",
      completeness: "complete",
      provider: "claude-code",
      sessionId: "00000000-0000-4000-8000-000000000001",
      models: {
        "example-model": {
          inputTokens: 12,
          outputTokens: 340,
          cacheReadTokens: 5600,
          cacheWriteTokens: 780,
          costUsd: 0.125,
        },
      },
      costUsd: 0.125,
      agentMs: 4200,
      endedAt: "2026-10-16T09:30:00Z",
      rateLimitSamples: [
        {
          window: "five-hour",
          utilization: 12.5,
          resetsAt: "2026-10-16T12:00:00Z",
          runCostUsd: 0.1,
        },
      ],
    },
    {
      role: "compliance",
      phase: null,
      completeness: "partial",
      provider: "claude-code",
      sessionId: "00000000-0000-4000-8000-000000000002",
      models: {},
      costUsd: 0,
      agentMs: 0,
      endedAt: "2026-10-16T09:45:00Z",
      rateLimitSamples: [],
    },
    {
      role: "code-review",
      phase: null,
      completeness: "partial",
      provider: "claude-code",
      sessionId: "00000000-0000-4000-8000-000000000003",
      models: {},
      costUsd: 0,
      agentMs: 0,
      endedAt: "2026-10-16T09:50:00Z",
      rateLimitSamples: [],
    },
  ],
};

const codeReview: CodeReview = {
  findings: [
    {
      severity: "bug",
      file: "src/example.ts",
      line: 12,
      message: "An empty name is accepted.",
      lens: "edge",
      escape: "unexplored-input",
      criterion: null,
      suggestion: "Refuse an empty name.",
    },
  ],
};

const briefRecord: BriefRecord = {
  moment: "pulled",
  request: withSchemaUrl("brief-request", briefRequest),
  outcome: { kind: "answered", answer: withSchemaUrl("brief-report", briefReport) },
};

const specDocument: SpecDocumentPreSchema = {
  version: 1,
  kind: "spec",
  title: "Example spec",
  ground: [{ path: "src/example.ts", note: "the module the spec changes" }],
  context: "An example context.",
  problem: "An example problem.",
  productGoal: { statement: "An example goal.", guidingRule: "Keep it small." },
  terminology: [{ term: "example", definition: "a made-up thing" }],
  requirements: [
    { id: "req-one", title: "One", pattern: "ubiquitous", statement: "The tool shall work." },
  ],
  surface: [
    { surface: "cli: example", binding: "normative", before: null, after: "example --flag" },
  ],
  nonGoals: ["Anything else."],
  acceptanceCriteria: [
    {
      id: "ac-one",
      name: "It works",
      given: "a repository",
      when: "the tool runs",
      // The criterion's given/when/then is data, never awaited.
      // eslint-disable-next-line unicorn/no-thenable
      then: "it works",
      refs: ["req-one"],
    },
  ],
  openQuestions: [
    {
      id: "q-one",
      question: "Which option?",
      options: [
        { id: "a", label: "Option A", abandons: "option B's speed" },
        { id: "b", label: "Option B", abandons: "option A's safety" },
      ],
      recommendation: "a",
      rationale: "Safety first.",
    },
  ],
  planningNote: { settled: ["One phase."], open: [], constraints: [] },
  docsPage: { kind: "none", why: "Nothing user-facing." },
};

/** A made-up test strategy in the line format, as an older plan document's string carried it. */
const EXAMPLE_TEST_STRATEGY =
  "- The example module returns its value — small · example · the module's output · in-phase";

/** The test lines `EXAMPLE_TEST_STRATEGY` reads as. */
export const EXAMPLE_TEST_LINES = [
  {
    guarantee: "The example module returns its value",
    size: "small",
    technique: "example",
    oracle: "the module's output",
    loop: "in-phase",
    criterion: null,
  },
] as const;

// Spec-less, so that phax's bridge and the package step it alike: a pre-schema
// sidecar never recorded `completesSpec`, which only null may stand for. Its
// test strategy follows the line format, so both lift it to test lines.
const planDocument: PlanDocumentPreSchema = {
  version: 1,
  kind: "plan",
  sourceSpec: null,
  run: { shortName: "example-run", title: "Example run", requiredCommands: [] },
  preamble: {
    summary: "An example plan.",
    requiredCommandsNote: "No command beyond the gate.",
    technicalArbitrations: [],
  },
  phases: [
    {
      id: "phase-01",
      title: "Add the example module",
      model: "example-model",
      effort: "medium",
      planMarkdownAnchor: "#phase-01-example",
      plannedFilesToCreate: ["src/example.ts"],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
      commit: { subject: "feat: add the example module", body: "Adds the example module." },
      objective: "The example module exists.",
      detailedInstructions: ["Create src/example.ts."],
      boundaryContracts: null,
      testStrategy: EXAMPLE_TEST_STRATEGY,
      implementationOrder: ["Write the test.", "Write the module."],
      excludedScope: ["Everything else."],
      verification: "The standard gate.",
      expectedHandoff: "The module's exports.",
    },
  ],
};

/**
 * One minimal document per format id with a pre-schema shape, without
 * `$schema`, encoded through the format's frozen module. A format born with
 * `$schema` has none.
 */
export const preSchemaDocuments: { readonly [F in PreSchemaFormatId]: Doc } = {
  registry: encoded(RegistryPreSchemaSchema, registry),
  "run-status": encoded(RunStatusPreSchemaSchema, runStatus),
  "phase-status": encoded(PhaseStatusPreSchemaSchema, phaseStatus),
  "phax-plan": encoded(PhaxPlanPreSchemaSchema, phaxPlan),
  "compliance-review": encoded(ComplianceReviewPreSchemaSchema, complianceReview),
  "plan-approvals": encoded(PlanApprovalsPreSchemaSchema, planApprovals),
  "spec-approvals": encoded(SpecApprovalsPreSchemaSchema, specApprovals),
  "phase-record-manifest": encoded(PhaseRecordManifestPreSchemaSchema, phaseRecordManifest),
  "authoring-record-manifest": encoded(
    AuthoringRecordManifestPreSchemaSchema,
    authoringRecordManifest,
  ),
  "gate-attribution": encoded(GateAttributionPreSchemaSchema, gateAttribution),
  "phase-file-reconciliation": encoded(
    PhaseFileReconciliationPreSchemaSchema,
    phaseFileReconciliation,
  ),
  "spec-document": encoded(SpecDocumentPreSchemaSchema, specDocument),
  "plan-document": encoded(PlanDocumentPreSchemaSchema, planDocument),
  "code-review-session": encoded(CodeReviewSessionPreSchemaSchema, codeReviewSession),
  publication: encoded(PublicationPreSchemaSchema, publication),
  "agent-binding": encoded(AgentBindingPreSchemaSchema, agentBinding),
  "model-resolution": encoded(ModelResolutionPreSchemaSchema, modelResolution),
  "global-file-reconciliation": encoded(
    GlobalFileReconciliationPreSchemaSchema,
    globalFileReconciliation,
  ),
  "config-snapshot": encoded(ConfigSnapshotPreSchemaSchema, configSnapshot),
  "security-posture": encoded(SecurityPosturePreSchemaSchema, securityPosture),
  "adjust-plan-session": encoded(AdjustPlanSessionPreSchemaSchema, adjustPlanSession),
  "phax-config": encoded(PhaxConfigPreSchemaSchema, phaxConfig),
  "phax-user-overlay": encoded(PhaxUserOverlayPreSchemaSchema, phaxUserOverlay),
};

/** A pre-schema value as phax holds it in memory: the same fields, without `version`. */
function stepped<T extends { readonly version: number }>(value: T): Omit<T, "version"> {
  const { version: _version, ...rest } = value;
  return rest;
}

/**
 * A current plan document as every shape before the gate profile (0.38.0 and
 * earlier) wrote its run: without `gateProfile`. A document whose run has none
 * is returned as it is.
 */
export function withoutGateProfile(doc: Doc): Doc {
  const run = doc["run"];
  if (typeof run !== "object" || run === null) return doc;
  return {
    ...doc,
    run: Object.fromEntries(Object.entries(run).filter(([key]) => key !== "gateProfile")),
  };
}

/**
 * A plan document as every shape before the preamble's question arrays and
 * each phase's reason (the frozen 0.20.0 shape): without both, and without
 * each phase's `mode` and `oracle`, its test lines as a string, its run
 * without a gate profile. The reason is `assignmentReason` in the current shape.
 */
export function withoutPreambleQuestions(doc: Doc): Doc {
  const {
    openQuestions: _open,
    arbitratedQuestions: _arbitrated,
    ...preamble
  } = doc["preamble"] as Doc;
  const phases = (doc["phases"] as Doc[]).map(
    ({ assignmentReason: _reason, mode: _mode, acceptance: _acceptance, ...phase }) =>
      withTestStrategyText(phase),
  );
  return { ...withoutGateProfile(doc), preamble, phases };
}

/** A phase with its test lines as the string an older shape carried: one `- ` line each. */
function withTestStrategyText(phase: Doc): Doc {
  const lines = phase["testStrategy"] as TestLine[];
  const text =
    lines.length === 0 ? "- (none)" : lines.map((line) => `- ${renderTestLine(line)}`).join("\n");
  return { ...phase, testStrategy: text };
}

/**
 * A phase with the key an older shape wrote it under: `acceptance: { passedBy,
 * files }` as `oracle: { dischargedBy, files }`, in the key's own position.
 */
export function withOracleKey(phase: Doc): Doc {
  return Object.fromEntries(
    Object.entries(phase).map(([key, value]) => {
      if (key !== "acceptance") return [key, value];
      if (value === null) return ["oracle", null];
      const { passedBy, ...rest } = value as Doc;
      return ["oracle", { dischargedBy: passedBy, ...rest }];
    }),
  );
}

/**
 * A current plan document or phax-plan as every shape before 0.33.0 wrote its
 * phases: each phase's `acceptance` under the `oracle` key, its run without a
 * gate profile.
 */
export function withOracleKeys(doc: Doc): Doc {
  return { ...withoutGateProfile(doc), phases: (doc["phases"] as Doc[]).map(withOracleKey) };
}

/**
 * A current phase record manifest as the 0.26.0 and 0.30.0 shapes wrote it:
 * its role under the `oracle` key, in the key's own position (`acceptance` +
 * `passedBy` as `oracle` + `dischargedBy`, `passing` + `acceptancePhase` as
 * `discharging` + `oraclePhase`), and its `acceptance` verified surface as
 * `oracle`.
 */
export function withOracleRole(manifest: Doc): Doc {
  const role = (value: unknown): unknown => {
    if (value === null) return null;
    const recorded = value as Doc;
    return recorded["role"] === "acceptance"
      ? { role: "oracle", dischargedBy: recorded["passedBy"] }
      : { role: "discharging", oraclePhase: recorded["acceptancePhase"] };
  };
  return Object.fromEntries(
    Object.entries(manifest).map(([key, value]) => {
      if (key === "acceptance") return ["oracle", role(value)];
      if (key === "verifiedSurfaces") {
        return [key, (value as string[]).map((s) => (s === "acceptance" ? "oracle" : s))];
      }
      return [key, value];
    }),
  );
}

/**
 * A current plan document as the frozen 0.26.0 shape wrote it: each phase's
 * test lines are the string the line format renders, its acceptance tests
 * sit under the `oracle` key, and its run declares no gate profile.
 */
export function withTestStrategyStrings(doc: Doc): Doc {
  return {
    ...withoutGateProfile(doc),
    phases: (doc["phases"] as Doc[]).map((phase) => withOracleKey(withTestStrategyText(phase))),
  };
}

/**
 * A current plan document as the frozen 0.25.0 shape wrote it: each phase's
 * `assignmentReason` is a `modelReason`, in the same place before model and
 * effort, no phase carries `mode` or `oracle`, its test lines are a string,
 * and its run declares no gate profile.
 */
export function withModelReasons(doc: Doc): Doc {
  const phases = (doc["phases"] as Doc[]).map(
    ({ assignmentReason, model, effort, mode: _mode, acceptance: _acceptance, ...phase }) => ({
      ...withTestStrategyText(phase),
      modelReason: assignmentReason,
      model,
      effort,
    }),
  );
  return { ...withoutGateProfile(doc), phases };
}

/**
 * A current phax-plan as the frozen 0.17.0 shape wrote it: no phase carries
 * `mode`, `oracle` or `testLines`, and its run names no gate profile.
 */
export function withoutPhaseKinds(doc: Doc): Doc {
  const phases = (withoutTestLines(doc)["phases"] as Doc[]).map(
    ({ mode: _mode, acceptance: _acceptance, ...phase }) => phase,
  );
  return { ...withoutGateProfile(doc), phases };
}

/**
 * A cost ledger as the frozen 0.26.0 shape wrote it: stamped 0.26.0, holding
 * a first-turn and a closing-turn entry and no code-review entry.
 */
export function costLedgerV0_26_0Document(): Doc {
  const [phaseEntry, complianceEntry] = validDocuments["cost-ledger"]["entries"] as [Doc, Doc];
  return {
    $schema: "https://docs.phax.run/schemas/cost-ledger/0.26.0.json",
    entries: [
      { ...phaseEntry, role: "first-turn" },
      { ...phaseEntry, role: "closing-turn" },
      complianceEntry,
    ],
  };
}

/**
 * A current phax-plan as the frozen 0.26.0 shape wrote it: no phase carries
 * `testLines`, and its run names no gate profile.
 */
export function withoutTestLines(doc: Doc): Doc {
  const phases = (doc["phases"] as Doc[]).map(({ testLines: _lines, ...phase }) => phase);
  return { ...withoutGateProfile(doc), phases };
}

/**
 * A plan document with what an older shape lifts to: the preamble's question
 * arrays both empty, and `mode: "headless"`, `acceptance: null` and a null
 * `assignmentReason` on every phase.
 */
function withEmptyQuestions(doc: Doc): Doc {
  const preamble = doc["preamble"] as Doc;
  const phases = (doc["phases"] as Doc[]).map((phase) => ({
    ...phase,
    testStrategy: EXAMPLE_TEST_LINES,
    mode: "headless",
    acceptance: null,
    assignmentReason: null,
  }));
  return {
    ...doc,
    preamble: { ...preamble, openQuestions: [], arbitratedQuestions: [] },
    phases,
  };
}

/**
 * A format's pre-schema document as phax's bridge and the package's
 * `toLatest*` both read it: without `version`, and with each fact a later
 * shape added set to the only value the document allows — a spec-less plan
 * document's `completesSpec` is null and its preamble questions empty, and a
 * spec document whose questions carry no author's marker has no arbitrated
 * question. A plan document's run declares no gate profile: none older than
 * the gate profile recorded one.
 */
export function latestPreSchema(id: PreSchemaFormatId): Doc {
  const lifted = liftPreSchema(id, UNKNOWN);
  if (id !== "phax-plan") return lifted;
  // The package's lift states no test line: each phase's `testLines` is `Unknown`.
  const phases = (lifted["phases"] as Doc[]).map((phase) => ({ ...phase, testLines: UNKNOWN }));
  return { ...lifted, phases };
}

/** The made-up summary `validDocuments["spec-document"]` gives its surface element. */
export const EXAMPLE_SURFACE_SUMMARY = "An operator can run the example.";

/**
 * The same value as phax's reader lifts it: a spec document's surface elements,
 * which recorded no summary, hold the placeholder where the package's
 * `toLatest*` holds `Unknown` (`latestPreSchema`).
 */
export function phaxLatestPreSchema(id: PreSchemaFormatId): Doc {
  const lifted = liftPreSchema(id, SURFACE_SUMMARY_PLACEHOLDER);
  // A pre-schema attribution ran no protected-paths check, no before-gate
  // step and recorded no time: phax's reader lifts it with `null`, no
  // before-gate entry, no gate-write check and every time `unknown`; the
  // package keeps the recorded value as it is.
  if (id !== "gate-attribution") return lifted;
  return {
    phase: gateAttribution.phase,
    time: UNKNOWN_TIME,
    beforeGate: [],
    steps: gateAttribution.steps.map((step) => ({ ...step, time: UNKNOWN_TIME })),
    gateWrites: null,
    protectedPaths: null,
  };
}

/** A latest spec document's surface elements, each with `summary` replaced. */
export function withSurfaceSummary(doc: Doc, summary: unknown): Doc {
  const lifted = (doc["surface"] as Doc[]).map((element) => ({
    surface: element["surface"],
    summary,
    binding: element["binding"],
    before: element["before"],
    after: element["after"],
  }));
  return { ...doc, surface: lifted };
}

/** A spec document as a sidecar older than the surface summary carried it: no `summary` on any element. */
export function withoutSurfaceSummary(doc: Doc): Doc {
  const surface = (doc["surface"] as Doc[]).map(({ summary: _summary, ...element }) => element);
  return { ...doc, surface };
}

function liftPreSchema(id: PreSchemaFormatId, summary: unknown): Doc {
  const { version: _version, ...rest } = preSchemaDocuments[id];
  if (id === "plan-document") return withEmptyQuestions({ ...rest, completesSpec: null });
  if (id === "spec-document") {
    return withSurfaceSummary({ ...rest, arbitratedQuestions: [] }, summary);
  }
  if (id === "phax-plan") {
    const phases = (rest["phases"] as Doc[]).map((phase) => ({
      ...phase,
      mode: "headless",
      acceptance: null,
    }));
    return { ...rest, phases };
  }
  if (id === "phase-file-reconciliation") {
    return { ...rest, reviewCorrections: [], ...phaseFileReconciliationDeviations };
  }
  return rest;
}

/**
 * One minimal document per format id, in the shape phax writes today:
 * `$schema` first, stamped by `withSchemaUrl`.
 */
export const validDocuments: { readonly [F in FormatId]: Doc } = {
  // Built on access: the embedded stop is `heldReviewStopDocument`, declared below.
  get "run-list"(): Doc {
    return runListDocument();
  },
  registry: encoded(RegistryFileSchema, withSchemaUrl("registry", { runs: registry.runs })),
  "run-status": encoded(
    RunStatusFileSchema,
    withSchemaUrl("run-status", {
      ...stepped(runStatus),
      hold: { selection: "none" as const },
      security: { mode: "secure" as const, source: "config" as const },
      providerPriority: {
        providers: ["claude-code" as const] as const,
        source: "model-routing" as const,
      },
      finish: {
        id: null,
        complianceReview: { value: true, source: "project" as const },
        codeReview: { value: true, source: "project" as const },
        publish: { value: "pull-request" as const, source: "project" as const },
        leftOut: [],
      },
      fix: null,
    }),
  ),
  "phase-status": encoded(
    PhaseStatusFileSchema,
    withSchemaUrl("phase-status", {
      ...stepped(phaseStatus),
      base: EXAMPLE_BASE,
      mode: "headless" as const,
      stop: null,
    }),
  ),
  "phax-plan": encoded(
    PhaxPlanFileSchema,
    withSchemaUrl("phax-plan", {
      run: { ...phaxPlan.run, gateProfile: "standard" },
      phases: [
        { ...phaxPlan.phases[0], mode: "headless" as const, acceptance: null, testLines: [] },
        ...phaxPlan.phases.slice(1).map((phase) => ({
          ...phase,
          mode: "headless" as const,
          acceptance: null,
          testLines: [],
        })),
      ],
    }),
  ),
  "compliance-review": encoded(
    ComplianceReviewFileSchema,
    withSchemaUrl("compliance-review", {
      ...stepped(complianceReview),
      perPhase: complianceReview.perPhase.map((phase) => ({
        ...phase,
        findings: phase.findings.map((finding, index) => ({ id: `C${index + 1}`, ...finding })),
      })),
      unplannedChanges: [
        { phaseId: "phase-01", path: "README.md", note: "The plan did not list it" },
      ],
      unmetPromises: [
        { phaseId: "phase-01", promise: "A test for the example", note: "No such test exists" },
      ],
    }),
  ),
  "plan-approvals": encoded(
    ApprovalRecordFileSchema,
    withSchemaUrl("plan-approvals", stepped(planApprovals)),
  ),
  "spec-approvals": encoded(
    SpecApprovalRecordFileSchema,
    withSchemaUrl("spec-approvals", stepped(specApprovals)),
  ),
  "phase-record-manifest": encoded(
    RunRecordManifestFileSchema,
    withSchemaUrl("phase-record-manifest", {
      ...stepped(phaseRecordManifest),
      userConfig: "loaded",
      gateProfile: "standard",
      finish: { id: null },
      usage: liftFrozenTokenUsage(phaseRecordManifest.usage),
      acceptance: null,
      mode: "headless",
      stop: null,
    }),
  ),
  "authoring-record-manifest": encoded(
    AuthoringRecordManifestFileSchema,
    withSchemaUrl("authoring-record-manifest", {
      ...stepped(authoringRecordManifest),
      usage: liftFrozenTokenUsage(authoringRecordManifest.usage),
      retry: "none",
      routing: directRouting,
      doctrine: defaultDoctrine,
    }),
  ),
  "gate-attribution": encoded(
    GateAttributionFileSchema,
    // Its times `unknown`, which the current shape allows: the same value as
    // the pre-schema document lifted (`phaxLatestPreSchema`).
    withSchemaUrl("gate-attribution", {
      phase: gateAttribution.phase,
      time: UNKNOWN_TIME,
      beforeGate: [],
      steps: gateAttribution.steps.map((step) => ({ ...step, time: UNKNOWN_TIME })),
      gateWrites: null,
      protectedPaths: null,
    }),
  ),
  "phase-file-reconciliation": encoded(
    PhaseFileReconciliationFileSchema,
    withSchemaUrl("phase-file-reconciliation", {
      ...phaseFileReconciliation,
      reviewCorrections: [],
      ...phaseFileReconciliationDeviations,
    }),
  ),
  "spec-document": encoded(
    SpecDocumentFileSchema,
    withSchemaUrl("spec-document", {
      ...stepped(specDocument),
      surface: specDocument.surface.map(({ surface, binding, before, after }) => ({
        surface,
        summary: EXAMPLE_SURFACE_SUMMARY,
        binding,
        before,
        after,
      })),
      arbitratedQuestions: [],
    }),
  ),
  "plan-document": encoded(
    PlanDocumentFileSchema,
    withSchemaUrl("plan-document", {
      ...stepped(planDocument),
      sourceSpec: null,
      completesSpec: null,
      run: { ...planDocument.run, gateProfile: "standard" },
      preamble: { ...planDocument.preamble, openQuestions: [], arbitratedQuestions: [] },
      phases: [
        {
          ...planDocument.phases[0],
          testStrategy: EXAMPLE_TEST_LINES,
          mode: "headless",
          acceptance: null,
          assignmentReason: null,
        },
        ...planDocument.phases.slice(1).map((phase) => ({
          ...phase,
          testStrategy: EXAMPLE_TEST_LINES,
          mode: "headless" as const,
          acceptance: null,
          assignmentReason: null,
        })),
      ],
    }),
  ),
  "plan-approval-record": encoded(
    PlanRecordFileSchema,
    withSchemaUrl("plan-approval-record", planRecord),
  ),
  "spec-approval-record": encoded(
    SpecRecordFileSchema,
    withSchemaUrl("spec-approval-record", specRecord),
  ),
  "gate-request": encoded(GateRequestFileSchema, withSchemaUrl("gate-request", gateRequest)),
  "brief-request": encoded(BriefRequestFileSchema, withSchemaUrl("brief-request", briefRequest)),
  "brief-record": encoded(BriefRecordFileSchema, withSchemaUrl("brief-record", briefRecord)),
  "gate-report": encoded(GateReportFileSchema, withSchemaUrl("gate-report", gateReport)),
  "brief-report": encoded(BriefReportFileSchema, withSchemaUrl("brief-report", briefReport)),
  // Retired at 0.25.0: its frozen root union, never written by phax.
  "hand-decision-answer": encoded(
    HandDecisionAnswerV0_25_0Schema,
    withSchemaUrl("hand-decision-answer", handDecisionAnswer),
  ),
  "spec-hand-decision-answer": encoded(
    SpecHandDecisionAnswerFileSchema,
    withSchemaUrl("spec-hand-decision-answer", handDecisionAnswer),
  ),
  "plan-hand-decision-answer": encoded(
    PlanHandDecisionAnswerFileSchema,
    withSchemaUrl("plan-hand-decision-answer", planHandDecisionAnswer),
  ),
  "decide-verdicts": encoded(
    DecideVerdictsFileSchema,
    withSchemaUrl("decide-verdicts", decideVerdicts),
  ),
  "decision-record-manifest": encoded(
    DecisionRecordManifestFileSchema,
    withSchemaUrl("decision-record-manifest", decisionRecordManifest),
  ),
  "review-record-manifest": encoded(
    ReviewRecordManifestFileSchema,
    withSchemaUrl("review-record-manifest", reviewRecordManifest),
  ),
  "revision-record-manifest": encoded(
    RevisionRecordManifestFileSchema,
    withSchemaUrl("revision-record-manifest", revisionRecordManifest),
  ),
  "cost-ledger": encoded(CostLedgerFileSchema, withSchemaUrl("cost-ledger", costLedger)),
  "code-review": encoded(
    CodeReviewFileSchema,
    withSchemaUrl("code-review", {
      findings: codeReview.findings.map((finding, index) => ({ id: `F${index + 1}`, ...finding })),
    }),
  ),
  "code-review-answer": encoded(
    CodeReviewAnswerSchema,
    withSchemaUrl("code-review-answer", codeReview),
  ),
  "compliance-review-answer": encoded(
    ComplianceReviewAnswerSchema,
    withSchemaUrl("compliance-review-answer", {
      ...stepped(complianceReview),
      unplannedChanges: [
        { phaseId: "phase-01", path: "README.md", note: "The plan did not list it" },
      ],
      unmetPromises: [
        { phaseId: "phase-01", promise: "A test for the example", note: "No such test exists" },
      ],
    }),
  ),
  "phax-plan-extraction": encoded(
    PlanExtractionAnswerSchema,
    withSchemaUrl("phax-plan-extraction", {
      plan: {
        run: {
          shortName: "invoice-export",
          title: "Invoice export",
          requiredCommands: ["pnpm check"],
        },
        phases: [
          {
            id: "phase-01",
            model: "claude-sonnet-5-5",
            effort: "medium",
            planMarkdownAnchor: "#phase-01-export-rows",
            plannedFilesToCreate: ["src/exportRows.ts"],
            plannedFilesToEdit: [],
            optionalFilesToEdit: [],
            testLines: [],
            commit: { subject: "feat: export rows", body: "Builds the export rows." },
          },
        ],
      },
      incomplete: null,
    }),
  ),
  "architecture-request": encoded(
    ArchitectureRequestFileSchema,
    withSchemaUrl("architecture-request", { files: ["src/example.ts", "src/missing.ts"] }),
  ),
  "architecture-report": encoded(
    ArchitectureReportFileSchema,
    withSchemaUrl("architecture-report", {
      body: "# Architecture — example",
      parts: [
        {
          id: "core-decide",
          name: "core · decide",
          description: "The pure decision logic.",
          globs: ["src/core/decide/**"],
        },
      ],
    }),
  ),
  // Frozen at 0.26.0: the request phax 0.32.0 and below wrote.
  "oracle-request": encoded(
    OracleRequestV0_26_0Schema,
    withSchemaUrl("oracle-request", {
      verdict: "authored",
      phase: "phase-02",
      oraclePhase: "phase-02",
      base: EXAMPLE_BASE,
      files: ["tests/prune.test.ts"],
    }),
  ),
  "acceptance-request": encoded(
    AcceptanceRequestFileSchema,
    withSchemaUrl("acceptance-request", {
      verdict: "authored",
      phase: "phase-02",
      acceptancePhase: "phase-02",
      base: EXAMPLE_BASE,
      files: ["tests/prune.test.ts"],
    }),
  ),
  "artifact-status": encoded(
    ArtifactStatusFileSchema,
    withSchemaUrl("artifact-status", {
      path: "docs/specs/2611011200-garden-sync.md",
      kind: "spec",
      status: "Draft",
      legalTransitions: ["Approved", "Abandoned"],
      approval: { kind: "none" },
      authoring: {
        kind: "headless",
        sidecar: "docs/specs/2611011200-garden-sync.json",
        agreement: "in-sync",
      },
      questions: { kind: "parsed", open: ["q-cadence"], arbitrated: ["q-store"], lifted: [] },
      next: [
        {
          argv: ["phax", "artifact", "decide", "docs/specs/2611011200-garden-sync.md"],
          why: "Answer the open questions with the operator.",
          approval: "operator",
        },
        {
          argv: null,
          why: "Or, once the operator has answered, record their answers with `phax artifact decide docs/specs/2611011200-garden-sync.md --verdicts <verdicts> --by operator`: the verdicts.",
          approval: "operator",
        },
      ],
    }),
  ),
  "plan-overview": encoded(
    PlanOverviewFileSchema,
    withSchemaUrl("plan-overview", {
      plan: "docs/plans/2611011300-garden-sync-plan.md",
      name: "garden-sync",
      title: "Garden sync",
      frontmatter: { kind: "decoded", status: "Draft" },
      sourceSpec: null,
      architecture: { kind: "none" },
      phases: [
        {
          id: "phase-01",
          title: "Sync the garden",
          model: "claude-sonnet-5-5",
          effort: "medium",
          mode: "headless",
          acceptanceRole: { kind: "none" },
          placement: [{ part: null, files: ["src/garden.ts"] }],
          testLines: [
            {
              guarantee: "the garden is synced",
              size: "small",
              technique: "example",
              oracle: "the synced rows",
              loop: "in-phase",
              criterion: null,
            },
          ],
        },
      ],
      coverage: { kind: "no-source-spec" },
      next: [
        {
          argv: [
            "phax",
            "artifact",
            "approve",
            "docs/plans/2611011300-garden-sync-plan.md",
            "--by",
            "operator",
          ],
          why: "Approve it, once the operator has read it and agrees.",
          approval: "operator",
        },
      ],
    }),
  ),
  "plan-lint": encoded(
    PlanLintFileSchema,
    withSchemaUrl("plan-lint", {
      plan: "docs/plans/2611011300-garden-sync-plan.md",
      findings: [
        {
          severity: "error",
          check: "structure",
          phase: "phase-02",
          message: "phase-02 has no gate",
        },
      ],
      next: [
        {
          argv: null,
          why: "Revise it from an amendment with `phax artifact revise docs/plans/2611011300-garden-sync-plan.md --amendment <amendment>`: the amendment.",
          approval: "none",
        },
      ],
    }),
  ),
  "finding-fate-record-manifest": encoded(
    FindingFateRecordManifestFileSchema,
    withSchemaUrl("finding-fate-record-manifest", {
      kind: "finding-fate",
      runId: "2611011300-garden-sync",
      finding: "F1",
      fate: "fixed",
      commit: "0123456789abcdef0123456789abcdef01234567",
      pathClasses: ["code", "tests"],
      by: { kind: "operator", name: "Ada Example" },
      at: "2026-11-01T13:30:00Z",
    }),
  ),
  "finding-list": encoded(
    FindingListFileSchema,
    withSchemaUrl("finding-list", {
      run: {
        namespace: "garden",
        shortName: "garden-sync",
        runId: "2611011300-garden-sync",
        state: "completed",
        baseBranch: "main",
      },
      records: "read",
      findings: [
        {
          id: "F1",
          source: "code-review",
          severity: "bug",
          file: "src/example.ts",
          line: 12,
          message: "An empty name is accepted.",
          lens: "edge",
          escape: "unexplored-input",
          criterion: null,
          suggestion: "Refuse an empty name.",
          fate: "open",
          history: [],
          landed: null,
        },
        {
          id: "C1",
          source: "compliance-review",
          severity: "deviation",
          phaseId: "phase-02",
          dimension: "files",
          message: "A planned file was not touched.",
          fate: "unrecorded",
          history: [],
          landed: null,
        },
      ],
      next: [
        {
          argv: null,
          why: "Fix F1, then commit and record it with `phax finding fix garden-sync F1 --by <who> -- <paths>`: who fixes it and the paths.",
          approval: "none",
        },
      ],
    }),
  ),
  "first-reading": encoded(
    FirstReadingFileSchema,
    withSchemaUrl("first-reading", {
      pattern: ["Each export row is built by one pure function over the invoice."],
      copiedBy: [{ phase: "phase-02", what: "the credit-note rows copy the row builder" }],
      toCheck: ["Whether the credit-note rows should round per line or per invoice."],
    }),
  ),
  "interactive-handoff": encoded(
    InteractiveHandoffFileSchema,
    withSchemaUrl("interactive-handoff", {
      corrections: [
        {
          what: "Rounded per line, not per invoice.",
          guard: { kind: "test", ref: "tests/unit/exportRows.test.ts" },
        },
        {
          what: "Renamed the row builder.",
          guard: { kind: "none", reason: "A rename the typechecker already guards." },
        },
      ],
      patternFromNowOn: ["Round each line, then sum."],
      nextPhasesNeedToKnow: ["The credit-note rows follow the per-line rounding."],
    }),
  ),
  "phase-handoff": encoded(
    PhaseHandoffFileSchema,
    withSchemaUrl("phase-handoff", {
      delivered: ["src/app/exportInvoices.ts: the CSV export use case"],
      decisions: [{ decision: "Amounts in minor units", why: "the ledger stores cents" }],
      locations: [{ path: "src/app/exportInvoices.ts", names: ["exportInvoices", "ExportError"] }],
      mustKnow: ["An export reads at most 10 000 invoices per call"],
      deviations: [
        { kind: "renamed", path: "src/app/csv.ts", from: "src/legacy/csv.ts" },
        { kind: "unplanned-created", path: "tests/fixtures/invoices/a.csv" },
      ],
      deviationJustifications: [
        { paths: ["tests/fixtures/invoices/a.csv"], why: "a fixture the plan named by folder" },
        { paths: ["src/app/csv.ts"], why: "moved from src/legacy/ so the export owns it" },
      ],
    }),
  ),
  "code-review-session": encoded(
    CodeReviewSessionFileSchema,
    withSchemaUrl("code-review-session", stepped(codeReviewSession)),
  ),
  publication: encoded(PublicationFileSchema, withSchemaUrl("publication", stepped(publication))),
  "agent-binding": encoded(
    AgentBindingFileSchema,
    withSchemaUrl("agent-binding", stepped(agentBinding)),
  ),
  "model-resolution": encoded(
    ModelResolutionFileSchema,
    withSchemaUrl("model-resolution", modelResolution),
  ),
  "global-file-reconciliation": encoded(
    GlobalFileReconciliationFileSchema,
    withSchemaUrl("global-file-reconciliation", globalFileReconciliation),
  ),
  "config-snapshot": encoded(
    ConfigSnapshotFileSchema,
    withSchemaUrl("config-snapshot", stepped(configSnapshot)),
  ),
  "security-posture": encoded(
    SecurityPostureFileSchema,
    withSchemaUrl("security-posture", stepped(securityPosture)),
  ),
  "adjust-plan-session": encoded(
    AdjustPlanSessionFileSchema,
    withSchemaUrl("adjust-plan-session", stepped(adjustPlanSession)),
  ),
  "phax-config": encoded(PhaxConfigFileSchema, withSchemaUrl("phax-config", stepped(phaxConfig))),
  "phax-user-overlay": encoded(
    PhaxUserOverlayFileSchema,
    withSchemaUrl("phax-user-overlay", phaxUserOverlay),
  ),
  "do-task": encoded(
    DoTaskFileSchema,
    withSchemaUrl("do-task", {
      title: "Export invoices as CSV from the billing page",
      intent: "Add a CSV export of invoices to the billing page.\nUse the ledger's minor units.",
      gateProfile: "standard",
      model: null,
      effort: null,
      plannedFilesToCreate: ["src/app/exportInvoices.ts", "src/app/exportInvoices.test.ts"],
      plannedFilesToEdit: ["docs/export.md"],
      optionalFilesToEdit: ["src/app/index.ts"],
      commit: {
        subject: "feat(billing): export invoices as CSV",
        body: "Adds the CSV export use case and documents it.",
      },
    }),
  ),
  "do-request": encoded(
    DoRequestFileSchema,
    withSchemaUrl("do-request", {
      input: "task-file",
      requester: { kind: "machine", grant: "orchestrator" },
      model: "claude-sonnet-5-5",
      effort: "medium",
      modelSource: "catalog",
      effortSource: "catalog",
      fixes: null,
      testFirst: null,
    }),
  ),
  "plan-audit-request": encoded(
    PlanAuditRequestFileSchema,
    withSchemaUrl("plan-audit-request", {
      phases: [
        { id: "phase-01", files: ["src/app/export.ts", "tests/unit/export.test.ts"] },
        { id: "phase-02", files: ["docs/export.md"] },
      ],
    }),
  ),
  "plan-audit-report": encoded(
    PlanAuditReportFileSchema,
    withSchemaUrl("plan-audit-report", {
      findings: [{ message: "phase-02 documents a command no phase adds", phases: ["phase-02"] }],
    }),
  ),
  "message-line": encoded(
    MessageLineFileSchema,
    withSchemaUrl("message-line", {
      kind: "error",
      error: "RunLockedError",
      exit: 1,
      fields: { message: "the run is locked" },
      next: [
        {
          argv: ["phax", "unlock", "export"],
          why: "Remove the lock a dead process left.",
          approval: "operator",
        },
      ],
      written: [{ path: "out.json", format: null, digest: "sha256:00" }],
    }),
  ),
  "handoff-findings": encoded(
    HandoffFindingsFileSchema,
    withSchemaUrl("handoff-findings", {
      phaseId: "phase-02",
      findings: [
        {
          kind: "uncovered",
          path: "docs/export.md",
          deviation: "missing-edit",
          message: "covered by no justification",
        },
        {
          kind: "unknown",
          path: "src/legacy/csv.ts",
          deviation: null,
          message: "old path of the rename to src/app/csv.ts",
        },
      ],
    }),
  ),
  "interactive-session": encoded(
    InteractiveSessionFileSchema,
    withSchemaUrl("interactive-session", {
      phaseId: "phase-03",
      provider: "claude-code",
      interactiveResume: "verified",
      current: {
        provider: "claude-code",
        model: "claude-sonnet-5-5",
        effort: "medium",
        sessionId: "4f6c1a52-0000-4000-8000-000000000001",
        startedAt: "2026-01-01T09:10:00.000Z",
        origin: "first-turn",
      },
      history: [],
      firstTurns: [
        {
          outcome: "answered",
          origin: "first-turn",
          startedAt: "2026-01-01T09:10:00.000Z",
          endedAt: "2026-01-01T09:12:00.000Z",
          sessionId: "4f6c1a52-0000-4000-8000-000000000001",
        },
      ],
      turnInProgress: null,
      transcripts: [
        {
          sessionId: "4f6c1a52-0000-4000-8000-000000000001",
          status: "captured",
          sha256: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        },
      ],
      builderUsage: null,
    }),
  ),
  "review-stop": encoded(
    ReviewStopFileSchema,
    withSchemaUrl("review-stop", {
      run: "example.invoice-export",
      state: "awaiting_review",
      cause: "declared",
      phase: {
        id: "phase-03",
        title: "Export the credit notes",
        mode: "interactive",
        position: 3,
        of: 4,
      },
      firstReading: "/example/runs/invoice-export/phase-03/first-reading.md",
      worktree: "/example/worktrees/invoice-export/phase-03",
      seed: "/example/worktrees/invoice-export/phase-03/.phax-context/review-seed.md",
      session: {
        provider: "claude-code",
        sessionId: "4f6c1a52-0000-4000-8000-000000000001",
        origin: "first-turn",
        interactiveResume: "verified",
      },
      commands: {
        continue: {
          cwd: "/example/worktrees/invoice-export/phase-03",
          argv: ["claude", "--resume", "4f6c1a52-0000-4000-8000-000000000001"],
          env: {},
        },
        freshStart: {
          cwd: "/example/worktrees/invoice-export/phase-03",
          argv: ["claude"],
          env: {},
        },
        enterPhase: {
          cwd: "/example/repo",
          argv: ["phax", "enter-phase", "invoice-export", "phase-03"],
          env: {},
        },
        close: { cwd: "/example/repo", argv: ["phax", "resume", "invoice-export"], env: {} },
        reset: {
          cwd: "/example/repo",
          argv: ["phax", "reset-phase", "invoice-export", "phase-03"],
          env: {},
        },
      },
      lastClose: null,
      closeBase: null,
    }),
  ),
};

const EXAMPLE_REVIEW_COMMIT = "89abcdef0123456789abcdef0123456789abcdef";

function phaseStatusWithStop(
  state: "awaiting_review" | "committed",
  mode: "headless" | "interactive",
  stop: PhaseStop,
): Doc {
  return encoded(
    PhaseStatusFileSchema,
    withSchemaUrl("phase-status", {
      ...stepped(phaseStatus),
      state,
      base: EXAMPLE_BASE,
      mode,
      stop,
    }),
  );
}

/**
 * One current-shape phase status per variant of a phase's `stop`, keyed by a
 * label naming the cause, the status and the outcome.
 */
export const phaseStatusStopDocuments: Readonly<Record<string, Doc>> = {
  "declared waiting": phaseStatusWithStop("awaiting_review", "interactive", {
    cause: "declared",
    status: "waiting",
  }),
  "declared closed corrected": phaseStatusWithStop("committed", "interactive", {
    cause: "declared",
    status: "closed",
    outcome: "corrected",
    acceptanceStep: "authored",
    closedBy: { name: "Ada Example", email: "ada@example.com" },
  }),
  "declared closed unchanged": phaseStatusWithStop("committed", "interactive", {
    cause: "declared",
    status: "closed",
    outcome: "unchanged",
    closedBy: { name: "Ada Example", email: "ada@example.com" },
  }),
  "held waiting": phaseStatusWithStop("awaiting_review", "headless", {
    cause: "held",
    status: "waiting",
  }),
  "held closed corrected": phaseStatusWithStop("committed", "headless", {
    cause: "held",
    status: "closed",
    outcome: "corrected",
    reviewCommit: EXAMPLE_REVIEW_COMMIT,
    acceptanceStep: "none",
    closedBy: { name: "Ada Example", email: "ada@example.com" },
  }),
  "held closed unchanged": phaseStatusWithStop("committed", "headless", {
    cause: "held",
    status: "closed",
    outcome: "unchanged",
    closedBy: { name: "Ada Example", email: "ada@example.com" },
  }),
};

/**
 * A current-shape `review-stop` in its held variant: a stop after the commit
 * of the headless phase-02 of the made-up invoice-export run, with the
 * builder session current.
 */
export const heldReviewStopDocument: Doc = encoded(
  ReviewStopFileSchema,
  withSchemaUrl("review-stop", {
    run: "example.invoice-export",
    state: "awaiting_review",
    cause: "held",
    phase: {
      id: "phase-02",
      title: "Write the credit-note rows",
      mode: "headless",
      position: 2,
      of: 4,
    },
    phaseCommit: EXAMPLE_BASE,
    worktree: "/example/worktrees/invoice-export/phase-02",
    seed: "/example/worktrees/invoice-export/phase-02/.phax-context/review-seed.md",
    session: {
      provider: "claude-code",
      sessionId: "4f6c1a52-0000-4000-8000-0000000000b1",
      origin: "builder",
      interactiveResume: "verified",
    },
    commands: {
      continue: {
        cwd: "/example/worktrees/invoice-export/phase-02",
        argv: ["claude", "--resume", "4f6c1a52-0000-4000-8000-0000000000b1"],
        env: {},
      },
      freshStart: {
        cwd: "/example/worktrees/invoice-export/phase-02",
        argv: ["claude"],
        env: {},
      },
      enterPhase: {
        cwd: "/example/repo",
        argv: ["phax", "enter-phase", "invoice-export", "phase-02"],
        env: {},
      },
      close: { cwd: "/example/repo", argv: ["phax", "resume", "invoice-export"], env: {} },
      reset: {
        cwd: "/example/repo",
        argv: ["phax", "reset-phase", "invoice-export", "phase-02"],
        env: {},
      },
    },
    lastClose: null,
    closeBase: null,
  }),
);

/**
 * A current-shape `run-list`: the made-up invoice-export run held at phase-02,
 * which embeds its review stop, and the payments-fix run that failed, which
 * has none.
 */
function runListDocument(): Doc {
  const stop = Schema.decodeUnknownSync(ReviewStopFileSchema)(heldReviewStopDocument);
  return encoded(
    RunListFileSchema,
    withSchemaUrl("run-list", {
      runs: [
        {
          qualifiedName: "example.invoice-export",
          namespace: "example",
          shortName: "invoice-export",
          state: "awaiting_review",
          branch: "phax/invoice-export",
          currentPhase: "2/4",
          gateProfile: "standard",
          updatedAt: "2026-10-24 09:30",
          lockState: "none",
          recordsPending: 1,
          archivePath: null,
          stop,
          pullRequest: "https://github.com/example/invoices/pull/12",
        },
        {
          qualifiedName: "example.payments-fix",
          namespace: "example",
          shortName: "payments-fix",
          state: "failed",
          branch: "phax/payments-fix",
          currentPhase: null,
          gateProfile: null,
          updatedAt: "2026-10-23 17:05",
          lockState: "none",
          recordsPending: null,
          archivePath: null,
          stop: null,
          pullRequest: null,
        },
      ],
    }),
  );
}

/**
 * A current-shape `interactive-session` for a held phase: the builder session
 * is current, and a read-only closing turn that resumed it is in progress.
 */
export const builderInteractiveSessionDocument: Doc = encoded(
  InteractiveSessionFileSchema,
  withSchemaUrl("interactive-session", {
    phaseId: "phase-02",
    provider: "claude-code",
    interactiveResume: "verified",
    current: {
      provider: "claude-code",
      model: "claude-sonnet-5-5",
      effort: "high",
      sessionId: "4f6c1a52-0000-4000-8000-0000000000b1",
      startedAt: "2026-01-01T09:10:00.000Z",
      origin: "builder",
    },
    history: [],
    firstTurns: [],
    turnInProgress: {
      kind: "closing-turn",
      turn: 1,
      origin: "builder",
      beforeTree: "0123456789abcdef0123456789abcdef01234567",
      personHandoffBefore: null,
      startedAt: "2026-01-01T09:20:00.000Z",
    },
    transcripts: null,
    builderUsage: {
      available: true,
      usage: {
        provider: "claude-code",
        inputTokens: 1200,
        cacheCreationInputTokens: 0,
        cacheReadInputTokens: 300,
        outputTokens: 400,
        totalCostUsd: 0.02,
      },
    },
  }),
);

/**
 * A current-shape phase record manifest of a held phase closed with
 * corrections: its stop names the review commit, its closer and the builder
 * session with its transcript's digest.
 */
export const heldPhaseRecordManifestDocument: Doc = encoded(
  RunRecordManifestFileSchema,
  withSchemaUrl("phase-record-manifest", {
    ...stepped(phaseRecordManifest),
    userConfig: "loaded",
    gateProfile: "standard",
    finish: { id: null },
    usage: liftFrozenTokenUsage(phaseRecordManifest.usage),
    acceptance: null,
    mode: "headless",
    stop: {
      cause: "held",
      outcome: "corrected",
      reviewCommit: "0123456789abcdef0123456789abcdef01234567",
      closedBy: { name: "Ada Example", email: "ada@example.test" },
      sessions: [
        {
          provider: "claude-code",
          model: "claude-sonnet-5-5",
          effort: "high",
          sessionId: "4f6c1a52-0000-4000-8000-0000000000b1",
          origin: "builder",
          transcript: {
            status: "captured",
            sha256: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
          },
        },
      ],
    },
  }),
);

/**
 * A phase record manifest older than the pre-schema shape: `version: 1` and
 * no `verifiedSurfaces` and no `$schema`, otherwise like the pre-schema one.
 */
export const versionOnePhaseRecordManifest: Doc = withKey(
  withoutKey(preSchemaDocuments["phase-record-manifest"], "verifiedSurfaces"),
  "version",
  1,
);

/**
 * A compliance review as the 0.17.0 shape: a release-pattern `$schema` at the
 * 0.17.0 stamp, then the review, with neither ledger.
 */
export const complianceReviewV0_17_0Document: Doc = encoded(ComplianceReviewV0_17_0Schema, {
  $schema: schemaUrl("compliance-review", "0.17.0"),
  ...stepped(complianceReview),
});

/**
 * A compliance review as the 0.32.0 shape: a const `$schema` at the 0.32.0
 * stamp, then the review with both ledgers and no finding id.
 */
export const complianceReviewV0_32_0Document: Doc = encoded(ComplianceReviewV0_32_0Schema, {
  // The frozen shape's `$schema` is a literal: the one stamp of its release.
  $schema: "https://docs.phax.run/schemas/compliance-review/0.32.0.json",
  ...stepped(complianceReview),
  unplannedChanges: [{ phaseId: "phase-01", path: "README.md", note: "The plan did not list it" }],
  unmetPromises: [
    { phaseId: "phase-01", promise: "A test for the example", note: "No such test exists" },
  ],
});

/** A code review as the 0.32.0 shape: a const `$schema` at the 0.32.0 stamp, findings without an id. */
export const codeReviewV0_32_0Document: Doc = encoded(CodeReviewV0_32_0Schema, {
  $schema: "https://docs.phax.run/schemas/code-review/0.32.0.json",
  ...codeReview,
});

/** A code review as the 0.29.0 shape: a release-pattern `$schema` at the 0.29.0 stamp, findings without an id. */
export const codeReviewV0_29_0Document: Doc = encoded(CodeReviewV0_29_0Schema, {
  $schema: schemaUrl("code-review", "0.29.0"),
  ...codeReview,
});

// The messages a test expects follow the package's generated values, so a
// release commit, which names the first supported release, leaves them green.

/**
 * How the package fails a `$schema` document at `release`, below its own
 * release: a development build once a first supported release is known,
 * else no shape at that release.
 */
export function belowOwnReleaseMessage(formatId: FormatId, release: string): string {
  return FIRST_SUPPORTED_RELEASE !== null && compareReleases(release, FIRST_SUPPORTED_RELEASE) < 0
    ? developmentBuildMessage(schemaUrl(formatId, release), FIRST_SUPPORTED_RELEASE)
    : `no ${formatId} shape is known at release ${release}`;
}

/** How the package fails a document its frozen pre-schema decoder rejects, up to the violation. */
export function preSchemaUnsupported(label: string): string {
  return preSchemaUnsupportedMessage(label, "", FIRST_SUPPORTED_RELEASE).slice(0, -" ()".length);
}
