// phax's resolution of its configuration layers: the defaults, the resolved
// configuration a command runs with, and the editor schemas. The layers'
// shapes are the phax-config and phax-user-overlay formats, in
// phaxConfigFormat.ts; their types keep
// their names here, so an importer reads them from either module.
import { Schema } from "effect";
import { editorJsonSchema } from "./schemaUrl.js";
import type { ResolvedSecurityConfig } from "./securityConfig.js";
import type { ResolvedRecordsConfig } from "./recordsConfig.js";
import type { Assignments } from "./assignments.js";
import {
  BriefConfigSchema as BriefConfigShape,
  CodeLinkConfigSchema,
  ComplianceReviewConfigSchema as ComplianceReviewConfigShape,
  PhaxConfigFileSchema,
  PlanAuditorConfigSchema as PlanAuditorConfigShape,
  PublishConfigSchema as PublishConfigShape,
  PhaxUserOverlayFileSchema,
  type AcceptanceConfig,
  type ArchitectureConfig,
  type AuthoringConfig,
  type BeforeGateStep,
  type BriefConfig,
  type CodeReviewConfig,
  type ComplianceReviewConfig,
  type Effort,
  type PhaxConfig,
  type PlanAuditorConfig,
  type PublishConfig,
} from "./phaxConfigFormat.js";
import type { Protection } from "../domain/security/protectedPaths.js";

export type {
  AuthoringConfig,
  AuthoringKindConfig,
  BeforeGateStep,
  BriefConfig,
  BriefPush,
  CodeReviewConfig,
  ComplianceReviewConfig,
  Effort,
  GateProfile,
  GateStep,
  PhaxConfig,
  PhaxUserOverlay,
  PlanAuditorConfig,
  PublishConfig,
} from "./phaxConfigFormat.js";

// The blocks a caller decodes on their own keep their names here.
export const BriefConfigSchema = BriefConfigShape;
export const ComplianceReviewConfigSchema = ComplianceReviewConfigShape;
export const PlanAuditorConfigSchema = PlanAuditorConfigShape;
export const PublishConfigSchema = PublishConfigShape;

export interface ResolvedPublishConfig {
  readonly auto: boolean;
  readonly remote: string;
  readonly provider: "github";
  readonly pushBranch: boolean;
  readonly createPullRequest: boolean;
  readonly baseBranch?: string;
  readonly title?: string;
}

export function resolvePublishConfig(raw: PublishConfig | undefined): ResolvedPublishConfig {
  return {
    auto: raw?.auto ?? false,
    remote: raw?.remote ?? "origin",
    provider: raw?.provider ?? "github",
    pushBranch: raw?.pushBranch ?? true,
    createPullRequest: raw?.createPullRequest ?? true,
    ...(raw?.baseBranch !== undefined ? { baseBranch: raw.baseBranch } : {}),
    ...(raw?.title !== undefined ? { title: raw.title } : {}),
  };
}

export const DEFAULT_AUTHORING_MODEL = "claude-opus-5-5";
export const DEFAULT_AUTHORING_EFFORT: Effort = "high";

// The other interactive judgment session beside plan adjustment, on the same
// basis (docs/model-catalog.md §4, 2026-12-01 read). `--model`/`--effort`
// override it; no phax.json key.
export const DEFAULT_DECIDE_MODEL = "claude-opus-5-5";
export const DEFAULT_DECIDE_EFFORT: Effort = "high";

// `phax artifact decide --verdicts` only transcribes decisions a person already
// made: it needs less judgment than authoring, so it takes the tier compliance
// review defaults to. `--model`/`--effort` override it; no phax.json key.
export const DEFAULT_VERDICTS_MODEL = "claude-sonnet-5-5";
export const DEFAULT_VERDICTS_EFFORT: Effort = "medium";

export interface ResolvedAuthoringConfig {
  readonly spec: { readonly model: string; readonly effort: Effort };
  readonly plan: { readonly model: string; readonly effort: Effort };
}

export function resolveAuthoringConfig(raw: AuthoringConfig | undefined): ResolvedAuthoringConfig {
  return {
    spec: {
      model: raw?.spec?.model ?? DEFAULT_AUTHORING_MODEL,
      effort: raw?.spec?.effort ?? DEFAULT_AUTHORING_EFFORT,
    },
    plan: {
      model: raw?.plan?.model ?? DEFAULT_AUTHORING_MODEL,
      effort: raw?.plan?.effort ?? DEFAULT_AUTHORING_EFFORT,
    },
  };
}

export function resolveAuthoringSelection(input: {
  readonly flagModel?: string;
  readonly flagEffort?: Effort;
  readonly configured: { readonly model: string; readonly effort: Effort };
}): { readonly model: string; readonly effort: Effort } {
  return {
    model: input.flagModel ?? input.configured.model,
    effort: input.flagEffort ?? input.configured.effort,
  };
}

export interface ResolvedComplianceReviewConfig {
  readonly enabled: boolean;
  readonly model: string;
  readonly effort: Effort;
}

// docs/model-catalog.md §4, 2026-12-01 read: 30.87 at medium on AA v5.0.2 at $2/$10;
// Haiku 5.5 matches it only at xhigh and answers codebase questions at about half its level
export const DEFAULT_COMPLIANCE_REVIEW_MODEL = "claude-sonnet-5-5";

export function resolveComplianceReviewConfig(
  raw: ComplianceReviewConfig | undefined,
): ResolvedComplianceReviewConfig {
  return {
    enabled: raw?.enabled ?? false,
    model: raw?.model ?? DEFAULT_COMPLIANCE_REVIEW_MODEL,
    effort: raw?.effort ?? "medium",
  };
}

/**
 * The `code` key of a phax.json read alone, so a command that needs only the link reads none of
 * the file's other keys. Decoded as `{ code }`, so a failure names `code.root`.
 */
export const decodeCodeLinkDeclaration = Schema.decodeUnknownResult(
  Schema.Struct({ code: CodeLinkConfigSchema }),
  { onExcessProperty: "error", errors: "all", reportInput: true },
);

// docs/model-catalog.md §4, 2026-12-01 read: the cheapest Claude entry per token ($0.10/$0.50);
// 18.62 at low on AA v5.0.2
export const DEFAULT_EXTRACT_MODEL = "claude-haiku-5-5";

export interface ResolvedCodeReviewConfig {
  readonly enabled: boolean;
  readonly model: string;
  readonly effort: Effort;
}

// docs/model-catalog.md §4, 2026-12-01 read: 51.79 at high on AA v5.0.2;
// Sonnet 5.5 matches it only at max, Fable 5.2 costs 2× per token
export const DEFAULT_CODE_REVIEW_MODEL = "claude-opus-5-5";

export function resolveCodeReviewConfig(
  raw: CodeReviewConfig | undefined,
): ResolvedCodeReviewConfig {
  return {
    enabled: raw?.enabled ?? false,
    model: raw?.model ?? DEFAULT_CODE_REVIEW_MODEL,
    effort: raw?.effort ?? "high",
  };
}

export interface ResolvedConfig {
  /** The merged layers, without `$schema` and `version`. */
  readonly raw: PhaxConfig;
  readonly namespace: string;
  readonly stateRoot: string;
  readonly repoRoot: string;
  readonly maxFixAttempts: number;
  readonly extractPlanModel: string;
  readonly extractPlanEffort: Effort;
  readonly fileReconciliationMode: "report_only" | "warn";
  readonly security: ResolvedSecurityConfig;
  readonly publish: ResolvedPublishConfig;
  readonly brief?: BriefConfig;
  readonly planAuditor?: PlanAuditorConfig;
  readonly architecture?: ArchitectureConfig;
  readonly acceptance?: AcceptanceConfig;
  readonly complianceReview: ResolvedComplianceReviewConfig;
  readonly codeReview: ResolvedCodeReviewConfig;
  readonly authoring: ResolvedAuthoringConfig;
  readonly records: ResolvedRecordsConfig;
  /** From phax.json alone: no user overlay carries it. */
  readonly assignments?: Assignments;
  /** What phax.json declares protected, from phax.json alone: no user overlay
   *  carries any of it. A run's list is `effectiveProtectedList(protection, profileId)`.
   *  loadConfig always sets it; absent, as `protectedPaths` was, the config
   *  declares nothing protected. */
  readonly protection?: Protection;
  /** phax.json's global before-gate steps, which every run order starts with.
   *  loadConfig always sets it; absent, the config declares none. */
  readonly beforeGate?: readonly BeforeGateStep[];
  /** From phax.json alone: no user overlay carries it. Absent when phax.json declares no code link. */
  readonly code?: {
    readonly root: string;
    /** Absolute: the phax.json that declares the link, which a refusal of the link names. */
    readonly configPath: string;
  };
}

/** The editor schema of phax.json: its current file shape, `$schema` first. */
export function getPhaxConfigJsonSchema(): object {
  return editorJsonSchema(PhaxConfigFileSchema);
}

/** The editor schema of a user overlay: its current file shape, `$schema` first. */
export function getPhaxUserOverlayJsonSchema(): object {
  return editorJsonSchema(PhaxUserOverlayFileSchema);
}
