import { Effect, Schema } from "effect";
import { editorJsonSchema } from "./schemaUrl.js";
import { SecurityConfigSchema, type ResolvedSecurityConfig } from "./securityConfig.js";
import { RecordsConfigSchema, type ResolvedRecordsConfig } from "./recordsConfig.js";
import { SurfaceSchema } from "./surface.js";
import { AssignmentsSchema, type Assignments } from "./assignments.js";
import { ArchitectureGlobSchema, GLOB_DIALECT } from "./architecture.js";
import type { Protection } from "../domain/security/protectedPaths.js";

export const PublishConfigSchema = Schema.Struct({
  auto: Schema.Boolean,
  remote: Schema.optional(Schema.NonEmptyString),
  provider: Schema.optional(Schema.Literal("github")),
  pushBranch: Schema.optional(Schema.Boolean),
  createPullRequest: Schema.optional(Schema.Boolean),
  baseBranch: Schema.optional(Schema.NonEmptyString),
  title: Schema.optional(Schema.NonEmptyString),
});

export type PublishConfig = Schema.Schema.Type<typeof PublishConfigSchema>;

const BriefPushSchema = Schema.Literals(["findings", "findings-and-rules"]);
export type BriefPush = Schema.Schema.Type<typeof BriefPushSchema>;

export const BriefConfigSchema = Schema.Struct({
  command: Schema.NonEmptyString.annotate({
    description:
      'The brief provider command, split on whitespace with no shell. phax writes a brief request on its stdin and reads a brief report {"$schema": "https://docs.phax.run/schemas/brief-report/<release>.json", "rules", "findings"} on stdout: the rules over the requested paths, and the findings there with their due. A provider that declines to run exits non-zero. A brief informs and never blocks. Full contract: `phax --usage`, cmd brief.',
  }),
  push: BriefPushSchema.annotateKey({
    description:
      'What the phase\'s first prompt lists from the phase\'s brief, at most 50 lines. "findings": the findings due in this phase. "findings-and-rules": those findings, then the rules over the phase\'s planned files, with their files and guides. Required, with no default, in every layer that declares brief.',
  }),
});

export type BriefConfig = Schema.Schema.Type<typeof BriefConfigSchema>;

export const PlanAuditorConfigSchema = Schema.Struct({
  command: Schema.NonEmptyString.annotate({
    description:
      'The plan auditor command. The string is split on whitespace with no shell — use a wrapper script for paths with spaces or pipelines. phax writes the plan projection ({"phases": [{"id", "files"}]}) to the provider\'s stdin from `phax plans lint` whenever the plan\'s deterministic extraction succeeds, and expects exit 0 with {"findings": [{"message", "phases": [...]}]} on stdout. Every finding is a warning on the lint\'s advisory check, one per phase it names; a failing auditor is one warning, and the command is capped at 30s; findings never set the exit code. `phax run` never queries it. Full contract: `phax --usage`, cmd plans lint.',
  }),
});

export type PlanAuditorConfig = Schema.Schema.Type<typeof PlanAuditorConfigSchema>;

const ArchitectureConfigSchema = Schema.Struct({
  command: Schema.NonEmptyString.annotate({
    description:
      'The architecture provider command. The string is split on whitespace with no shell — use a wrapper script for paths with spaces or pipelines. phax writes an architecture request {"$schema": "https://docs.phax.run/schemas/architecture-request/<release>.json", "files"} to its stdin and reads an architecture report {"$schema": "https://docs.phax.run/schemas/architecture-report/<release>.json", "body", "parts"} on stdout, which phax renders to Markdown; a provider that declines exits non-zero. Full contract: `phax --usage`, cmd architecture.',
  }),
});

type ArchitectureConfig = Schema.Schema.Type<typeof ArchitectureConfigSchema>;

const AcceptanceConfigSchema = Schema.Struct({
  command: Schema.NonEmptyString.annotate({
    description:
      'The acceptance provider command. The string is split on whitespace with no shell — use a wrapper script for paths with spaces or pipelines. At the gate of an acceptance phase or its passing phase only, phax writes an acceptance request {"$schema": "https://docs.phax.run/schemas/acceptance-request/<release>.json", "verdict", "phase", "acceptancePhase", "base", "files"} (plus "acceptanceCommit" on a "passed" request) to its stdin, and judges the gate report the provider prints on stdout exactly like an `output: "gate-report"` step, with a fixed 120 s limit. `phax plans lint`, `phax validate`, the run preflight and authoring never run it. Full contract: `phax --usage`, cmd run.',
  }),
});

type AcceptanceConfig = Schema.Schema.Type<typeof AcceptanceConfigSchema>;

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

const NonEmptyCommandArray = Schema.NonEmptyArray(Schema.NonEmptyString);

const FiringSchema = Schema.Literals(["every-phase", "terminal"]);

const GateOutputSchema = Schema.Literals(["log", "gate-report"]);

const GATE_OUTPUT_DESCRIPTION =
  '"log" (default) streams raw command output. "gate-report": phax reads a gate report {"$schema": "https://docs.phax.run/schemas/gate-report/<release>.json", "outcome": "checked", "findings", "review"} on stdout, judges the step from it and saves it as printed as checks-attempt-NN.report-SS.json, SS being the step\'s position among the steps the attempt runs. Any finding fails the step whatever the exit code; an empty list passes on exit 0; anything else is a broken step that fails with the raw log. A report step does not have to declare input.';

const GATE_INPUT_DESCRIPTION =
  "Absent: the step's stdin is not connected. \"gate-request\": phax writes the gate request {$schema, phase, base, terminal, phases} on the step's stdin and saves it as checks-attempt-NN.request.json.";

const PARTIAL_DESCRIPTION =
  "Commands that check part of what this step checks. phax shows them in the phase prompt under the step and allows them in secure mode like the step, and never runs them.";

const PARTIAL_FILES_DESCRIPTION =
  "Checks the files the agent chooses. Holds a <name> placeholder (a lowercase word in angle brackets, for example <files>) that the agent replaces with those files. Commands are joined with | only.";

const PARTIAL_DIFF_DESCRIPTION =
  "Checks the phase's current, uncommitted changes. Holds no placeholder. Commands are joined with | only.";

// The loader refuses a malformed partial with the step's path before this
// decode; the schema declares the structure for the type and the editor schema.
// The editor schema states the at-least-one rule on the object itself: the
// struct's `anyOf` annotation (a key `draft07Document` copies), so the filter
// adds no JSON Schema of its own.
const PartialSchema = Schema.Struct({
  files: Schema.optionalKey(
    Schema.NonEmptyString.annotate({ description: PARTIAL_FILES_DESCRIPTION }),
  ),
  diff: Schema.optionalKey(
    Schema.NonEmptyString.annotate({ description: PARTIAL_DIFF_DESCRIPTION }),
  ),
})
  .annotate({
    description: PARTIAL_DESCRIPTION,
    anyOf: [{ required: ["files"] }, { required: ["diff"] }],
  })
  .check(
    Schema.makeFilter((value) => value.files !== undefined || value.diff !== undefined, {
      message: 'declare "files", "diff" or both',
      toJsonSchema: () => ({}),
    }),
  );

const PIPE_DESCRIPTION =
  "A pipe: phax spawns both commands with no shell, each split on whitespace, and connects the producer's stdout to the consumer's stdin; the producer's stdin is not connected. Exactly the keys pipe and exit, both required. A pipe takes no gate request.";

// The loader refuses a malformed pipe, shell syntax and a placeholder word in
// it with the step's name before this decode (src/domain/gate/pipeRefusals.ts);
// the schema declares the structure for the type and the editor schema.
const PipeCommandSchema = Schema.Struct({
  pipe: Schema.Tuple([Schema.NonEmptyString, Schema.NonEmptyString]).annotate({
    description:
      "The producer, then the consumer: two command strings, each split on whitespace with no shell. No shell operator word (|, ||, &&, ;, &, <, >, >>, 2>, 2>&1) and no <name> placeholder word.",
  }),
  exit: Schema.Literals(["last", "first-failure"]).annotate({
    description:
      'Which command gives the step its exit, with no default. "last": the consumer\'s exit decides, whatever the producer\'s. "first-failure": the first command in pipe order to exit non-zero decides, 0 when both exit 0. A producer ended by SIGPIPE is no failure under either rule.',
  }),
}).annotate({ description: PIPE_DESCRIPTION });

/** One step command: a non-empty command string, or a pipe of two. */
const StepCommandSchema = Schema.Union([Schema.NonEmptyString, PipeCommandSchema]);

const GateStepSchema = Schema.Struct({
  command: StepCommandSchema.annotate({
    description:
      "The command, run from the phase worktree's root: a string split on whitespace with no shell, or a pipe of two such commands.",
  }),
  surface: SurfaceSchema,
  firing: FiringSchema,
  // The description rides the literal: the generator drops one on the key of a defaulted field.
  output: GateOutputSchema.annotate({ description: GATE_OUTPUT_DESCRIPTION }).pipe(
    Schema.withDecodingDefaultType(Effect.succeed("log" as const)),
  ),
  // phax's refusal never reads a description, so the literal carries it.
  input: Schema.optionalKey(
    Schema.Literal("gate-request").annotate({ description: GATE_INPUT_DESCRIPTION }),
  ),
  partial: Schema.optionalKey(PartialSchema),
});
export type GateStep = Schema.Schema.Type<typeof GateStepSchema>;

const BEFORE_GATE_STEP_DESCRIPTION =
  "A step phax runs after each agent turn and before the gate. A plain step (no protectedWrites, no runsFrom) may change any file the agent may change. A protected writer declares both protectedWrites and runsFrom, and is the only thing in a run allowed to change the files it writes.";

const BeforeGateStepSchema = Schema.Struct({
  id: Schema.NonEmptyString.annotate({
    description: "The step's id, unique in the run order it joins; named in its records and logs.",
  }),
  command: Schema.Union([StepCommandSchema, Schema.NonEmptyArray(StepCommandSchema)]).annotate({
    description:
      "The command, run from the phase worktree's root: a string split on whitespace with no shell, a pipe of two such commands, or a non-empty list of them run in order until the first that exits non-zero.",
  }),
  protectedWrites: Schema.optionalKey(
    Schema.NonEmptyArray(Schema.NonEmptyString).annotate({
      description:
        "The repo-relative files this writer alone may change in a run. They join the run's protected list. Declared together with runsFrom.",
    }),
  ),
  runsFrom: Schema.optionalKey(
    Schema.NonEmptyArray(ArchitectureGlobSchema).annotate({
      description: `The files the writer's command runs from, which join the run's protected list so no phase changes the code that writes protected files. Declared together with protectedWrites. ${GLOB_DIALECT}`,
    }),
  ),
}).annotate({ description: BEFORE_GATE_STEP_DESCRIPTION });
export type BeforeGateStep = Schema.Schema.Type<typeof BeforeGateStepSchema>;

const BeforeGateListSchema = Schema.Array(BeforeGateStepSchema);

const GateProfileSchema = Schema.Struct({
  protectedPaths: Schema.Array(ArchitectureGlobSchema).annotateKey({
    description: `The files whose change is the operator's decision in a run gated by this profile, added to phax.json's top-level protectedPaths. ${GLOB_DIALECT}`,
  }),
  beforeGate: BeforeGateListSchema.annotateKey({
    description:
      "The profile's before-gate steps, run in order after phax.json's top-level beforeGate steps, after each agent turn and before the gate.",
  }),
  steps: Schema.NonEmptyArray(GateStepSchema).annotateKey({
    description: "The gate's steps, run in order after the before-gate steps.",
  }),
});
export type GateProfile = Schema.Schema.Type<typeof GateProfileSchema>;

const GateProfilesSchema = Schema.Record(Schema.NonEmptyString, GateProfileSchema);

const WorkspaceSchema = Schema.Struct({
  id: Schema.NonEmptyString,
  name: Schema.NonEmptyString,
  path: Schema.NonEmptyString,
  gateProfiles: Schema.optional(GateProfilesSchema),
});

const EffortLiteral = Schema.Literals(["low", "medium", "high"]);
export type Effort = Schema.Schema.Type<typeof EffortLiteral>;

const ExtractPlanConfigSchema = Schema.Struct({
  model: Schema.optional(Schema.NonEmptyString),
  effort: Schema.optional(EffortLiteral),
});

export const ComplianceReviewConfigSchema = Schema.Struct({
  enabled: Schema.Boolean,
  model: Schema.optional(Schema.NonEmptyString),
  effort: Schema.optional(EffortLiteral),
});

const CodeReviewConfigSchema = Schema.Struct({
  enabled: Schema.optional(Schema.Boolean).annotateKey({
    description:
      "Run the headless code review when a run reaches review, after the compliance review and before the pull request. False when absent.",
  }),
  model: Schema.optional(Schema.NonEmptyString),
  effort: Schema.optional(EffortLiteral),
});

export type CodeReviewConfig = Schema.Schema.Type<typeof CodeReviewConfigSchema>;

export type ComplianceReviewConfig = Schema.Schema.Type<typeof ComplianceReviewConfigSchema>;

const AuthoringKindConfigSchema = Schema.Struct({
  model: Schema.optional(Schema.NonEmptyString),
  effort: Schema.optional(EffortLiteral),
});

export type AuthoringKindConfig = Schema.Schema.Type<typeof AuthoringKindConfigSchema>;

const AuthoringConfigSchema = Schema.Struct({
  spec: Schema.optional(AuthoringKindConfigSchema),
  plan: Schema.optional(AuthoringKindConfigSchema),
});

export type AuthoringConfig = Schema.Schema.Type<typeof AuthoringConfigSchema>;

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

const FileReconciliationConfigSchema = Schema.Struct({
  mode: Schema.Literals(["report_only", "warn"]),
});

const CodeLinkConfigSchema = Schema.Struct({ root: Schema.NonEmptyString });

/**
 * The `code` key of a phax.json read alone, so a command that needs only the link reads none of
 * the file's other keys. Decoded as `{ code }`, so a failure names `code.root`.
 */
export const decodeCodeLinkDeclaration = Schema.decodeUnknownResult(
  Schema.Struct({ code: CodeLinkConfigSchema }),
  { onExcessProperty: "error", errors: "all", reportInput: true },
);

const PhaxConfigSchema = Schema.Struct({
  $schema: Schema.optional(Schema.String),
  version: Schema.Literal(1),
  name: Schema.NonEmptyString,
  state: Schema.optional(
    Schema.Struct({
      root: Schema.NonEmptyString,
    }),
  ),
  agent: Schema.optional(
    Schema.Struct({
      maxFixAttempts: Schema.optional(
        Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10 })),
      ),
      extractPlan: Schema.optional(ExtractPlanConfigSchema),
    }),
  ),
  commands: Schema.optional(
    Schema.Struct({
      setup: Schema.optional(NonEmptyCommandArray),
      cleanup: Schema.optional(NonEmptyCommandArray),
    }),
  ),
  fileReconciliation: Schema.optional(FileReconciliationConfigSchema),
  security: Schema.optional(SecurityConfigSchema),
  publish: Schema.optional(PublishConfigSchema),
  brief: Schema.optional(BriefConfigSchema).annotateKey({
    description:
      "The brief provider: a command that answers, for any paths, the rules over them and what fails there. phax pushes the phase's brief into the phase's first prompt and serves `phax brief`.",
  }),
  planAuditor: Schema.optional(PlanAuditorConfigSchema),
  architecture: Schema.optional(ArchitectureConfigSchema).annotateKey({
    description:
      "The architecture provider: a command that answers, for the whole repository or for some paths, the repository's architecture as a report (a Markdown body, then the parts of the code with their globs), which phax renders to Markdown. Serves `phax architecture`.",
  }),
  acceptance: Schema.optional(AcceptanceConfigSchema).annotateKey({
    description:
      "The acceptance provider: a command that judges the acceptance tests an acceptance phase writes and its passing phase passes.",
  }),
  review: Schema.optional(
    Schema.Struct({
      compliance: Schema.optional(ComplianceReviewConfigSchema),
      code: Schema.optional(CodeReviewConfigSchema),
    }),
  ),
  authoring: Schema.optional(AuthoringConfigSchema),
  beforeGate: BeforeGateListSchema.annotateKey({
    description:
      "The before-gate steps every run executes, after each agent turn and before the gate, ahead of the run's gate profile's own beforeGate steps. Accepted in phax.json only.",
  }),
  gateProfiles: GateProfilesSchema,
  workspaces: Schema.optional(Schema.Array(WorkspaceSchema)),
  records: Schema.optional(RecordsConfigSchema),
  assignments: Schema.optional(AssignmentsSchema).annotateKey({
    description:
      "The repository owner's assignment bounds: an ordered, non-empty list of part and globs bounds, each with a model and an effort range, from most to least demanding. The first bound that matches any of a phase's planned files governs it; `phax plans lint` and the `phax run` / `phax resume` start preflight hold every phase to it. Accepted in phax.json only: a user overlay that carries it is refused.",
  }),
  code: Schema.optional(CodeLinkConfigSchema).annotateKey({
    description:
      "The code repository this process repository links: `root` is the directory, relative to this repository's root, where the code repository is checked out and ignored. phax judges every plan of this project against it. Accepted in phax.json only: a user overlay that carries it is refused.",
  }),
  protectedPaths: Schema.optional(Schema.NonEmptyArray(ArchitectureGlobSchema)).annotateKey({
    description: `The files whose change is the operator's decision, which no phase of a run may create, change, delete or rename. The phax.json phax loads is protected too, by its repo-relative path. Accepted in phax.json only: a user overlay that carries it is refused. Globs are written in phax's glob dialect but matched ignoring letter case: ${GLOB_DIALECT}`,
  }),
});

export type PhaxConfig = Schema.Schema.Type<typeof PhaxConfigSchema>;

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

export const decodePhaxConfig = Schema.decodeUnknownResult(PhaxConfigSchema, {
  onExcessProperty: "error",
  errors: "all",
  reportInput: true,
});

export function getPhaxConfigJsonSchema(): object {
  return editorJsonSchema(PhaxConfigSchema);
}

const PhaxUserOverlaySchema = Schema.Struct({
  state: Schema.optional(
    Schema.Struct({
      root: Schema.NonEmptyString,
    }),
  ),
  agent: Schema.optional(
    Schema.Struct({
      maxFixAttempts: Schema.optional(
        Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10 })),
      ),
      extractPlan: Schema.optional(ExtractPlanConfigSchema),
    }),
  ),
  commands: Schema.optional(
    Schema.Struct({
      setup: Schema.optional(NonEmptyCommandArray),
      cleanup: Schema.optional(NonEmptyCommandArray),
    }),
  ),
  fileReconciliation: Schema.optional(FileReconciliationConfigSchema),
  security: Schema.optional(SecurityConfigSchema),
  publish: Schema.optional(PublishConfigSchema),
  brief: Schema.optional(BriefConfigSchema).annotateKey({
    description:
      "The brief provider: a command that answers, for any paths, the rules over them and what fails there. phax pushes the phase's brief into the phase's first prompt and serves `phax brief`.",
  }),
  planAuditor: Schema.optional(PlanAuditorConfigSchema),
  architecture: Schema.optional(ArchitectureConfigSchema).annotateKey({
    description:
      "The architecture provider: a command that answers, for the whole repository or for some paths, the repository's architecture as a report (a Markdown body, then the parts of the code with their globs), which phax renders to Markdown. Serves `phax architecture`.",
  }),
  acceptance: Schema.optional(AcceptanceConfigSchema).annotateKey({
    description:
      "The acceptance provider: a command that judges the acceptance tests an acceptance phase writes and its passing phase passes.",
  }),
  review: Schema.optional(
    Schema.Struct({
      compliance: Schema.optional(ComplianceReviewConfigSchema),
      code: Schema.optional(CodeReviewConfigSchema),
    }),
  ),
  authoring: Schema.optional(AuthoringConfigSchema),
  gateProfiles: Schema.optional(GateProfilesSchema),
  workspaces: Schema.optional(Schema.Array(WorkspaceSchema)),
});

export type PhaxUserOverlay = Schema.Schema.Type<typeof PhaxUserOverlaySchema>;

export const decodePhaxUserOverlay = Schema.decodeUnknownResult(PhaxUserOverlaySchema, {
  onExcessProperty: "error",
  errors: "all",
  reportInput: true,
});

export function getPhaxUserOverlayJsonSchema(): object {
  return editorJsonSchema(PhaxUserOverlaySchema);
}
