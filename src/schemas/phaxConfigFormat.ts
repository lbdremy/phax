// The `phax-config` format: phax.json, the project's configuration layer. A
// published format of the schemas package since the stamped-phax-json spec,
// written with `$schema` first and no `version`; any key it does not name is
// refused, `version` included. Its 0.47 shape (`version: 1`, any `$schema`) is
// read by the frozen pre-schema module, through the bridge
// (src/schemas/persisted.ts) only. Every schema value the layer shapes are
// built from lives here with its description, so the editor schema and the
// published JSON Schema carry the same hover help. The `phax-user-overlay`
// format (phax.local.json and the phax home's config.json) lives here too:
// `$schema` required and every other key optional. Its 0.47 shape (no
// `$schema`) is read by its own frozen pre-schema module, through the bridge.
//
// In the schemas package closure: it imports only effect and src/schemas/
// modules, never phaxConfig.ts (phax's resolution of the layers) nor a domain
// module.
import { Effect, Schema } from "effect";
import { ArchitectureGlobSchema, GLOB_DIALECT } from "./architecture.js";
import { AssignmentsSchema } from "./assignments.js";
import { RecordsConfigSchema } from "./recordsConfig.js";
import { schemaUrlField } from "./schemaUrl.js";
import { SecurityConfigSchema } from "./securityConfig.js";
import { SurfaceSchema } from "./surface.js";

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

export type ArchitectureConfig = Schema.Schema.Type<typeof ArchitectureConfigSchema>;

const AcceptanceConfigSchema = Schema.Struct({
  command: Schema.NonEmptyString.annotate({
    description:
      'The acceptance provider command. The string is split on whitespace with no shell — use a wrapper script for paths with spaces or pipelines. At the gate of an acceptance phase or its passing phase only, phax writes an acceptance request {"$schema": "https://docs.phax.run/schemas/acceptance-request/<release>.json", "verdict", "phase", "acceptancePhase", "base", "files"} (plus "acceptanceCommit" on a "passed" request) to its stdin, and judges the gate report the provider prints on stdout exactly like an `output: "gate-report"` step, with a fixed 120 s limit. `phax plans lint`, `phax validate`, the run preflight and authoring never run it. Full contract: `phax --usage`, cmd run.',
  }),
});

export type AcceptanceConfig = Schema.Schema.Type<typeof AcceptanceConfigSchema>;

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

const FileReconciliationConfigSchema = Schema.Struct({
  mode: Schema.Literals(["report_only", "warn"]),
});

/** The code link's declaration, `code` in phax.json: the checkout's root, relative to the repository. */
export const CodeLinkConfigSchema = Schema.Struct({ root: Schema.NonEmptyString });

/** `do` in phax.json: how `phax do` bounds a task. */
const DoConfigSchema = Schema.Struct({
  maxFiles: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).annotate({
    description: "A positive integer: 1 or more.",
  }),
});

const DO_DESCRIPTION =
  "`maxFiles` is the largest number of files a `phax do` task may list, planned and optional together, before phax refuses it and asks for a plan. It is 8 when `do` is absent. Accepted in phax.json only: a user overlay that carries it is refused.";

/** How far a finish publishes the run: nothing, the branch, or the branch and a pull request. */
const PublicationLevelSchema = Schema.Literals(["none", "push", "pull-request"]);

// The loader refuses a finish holding another key or none, naming the finish and
// the key, before this decode; the schema declares the structure for the type
// and the editor schema. The editor schema states the at-least-one rule on the
// object itself (the struct's `anyOf` annotation), as a partial's does.
const FinishSchema = Schema.Struct({
  complianceReview: Schema.optionalKey(
    Schema.Boolean.annotate({
      description: "Run the compliance review for this call (true) or skip it (false).",
    }),
  ),
  codeReview: Schema.optionalKey(
    Schema.Boolean.annotate({
      description: "Run the code review for this call (true) or skip it (false).",
    }),
  ),
  publish: Schema.optionalKey(
    PublicationLevelSchema.annotate({
      description:
        'How far this call publishes the run: "none" publishes nothing, "push" pushes the branch, "pull-request" pushes the branch and opens a pull request. The remote, provider, base branch and title stay those of `publish`.',
    }),
  ),
})
  .annotate({
    description:
      "A finish: the post-gate steps one call turns on or off over the project's settings. Each key absent keeps the project's setting.",
    anyOf: [
      { required: ["complianceReview"] },
      { required: ["codeReview"] },
      { required: ["publish"] },
    ],
  })
  .check(
    Schema.makeFilter(
      (value) =>
        value.complianceReview !== undefined ||
        value.codeReview !== undefined ||
        value.publish !== undefined,
      {
        message: 'declare "complianceReview", "codeReview" or "publish"',
        toJsonSchema: () => ({}),
      },
    ),
  );

/** A finish in phax.json: the post-gate steps one call turns on or off. */
export type Finish = Schema.Schema.Type<typeof FinishSchema>;

const FINISHES_DESCRIPTION =
  'The project\'s finishes, by id. A finish names the post-gate steps one call (`phax run --finish <id>`, `phax do --finish <id>`) turns on or off over the project\'s settings: `complianceReview` and `codeReview` (true or false), and `publish` ("none", "push" or "pull-request"). A finish sets at least one of them and nothing else. Accepted in phax.json only: a user overlay that carries it is refused.';

/** phax.json as written: `$schema` first, naming the phax-config shape, and no `version`. */
export const PhaxConfigFileSchema = Schema.Struct({
  $schema: schemaUrlField("phax-config"),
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
  do: Schema.optional(DoConfigSchema).annotateKey({ description: DO_DESCRIPTION }),
  finishes: Schema.optional(Schema.Record(Schema.NonEmptyString, FinishSchema)).annotateKey({
    description: FINISHES_DESCRIPTION,
  }),
});

export type PhaxConfigFile = Schema.Schema.Type<typeof PhaxConfigFileSchema>;

/** phax.json in memory: the file without its `$schema`. */
export type PhaxConfig = Omit<PhaxConfigFile, "$schema">;

/**
 * Reads phax.json in its current shape. Every issue is reported, so a refusal
 * lists them all; a key it does not name, `version` included, is refused.
 */
export const decodePhaxConfigFile = Schema.decodeUnknownResult(PhaxConfigFileSchema, {
  onExcessProperty: "error",
  errors: "all",
  reportInput: true,
});

/**
 * Writes phax.json in its current shape: `$schema` first, as the value carries it
 * (`withSchemaUrl`), and no `version`.
 */
export const encodePhaxConfigFile = Schema.encodeSync(PhaxConfigFileSchema);

/**
 * A user overlay as written: phax.local.json beside phax.json, or config.json in
 * the phax home. `$schema` first, naming the phax-user-overlay shape; every other
 * key optional. Any key it does not name is refused, `version` included.
 */
export const PhaxUserOverlayFileSchema = Schema.Struct({
  $schema: schemaUrlField("phax-user-overlay"),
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

export type PhaxUserOverlayFile = Schema.Schema.Type<typeof PhaxUserOverlayFileSchema>;

/** A user overlay in memory: the file without its `$schema`. */
export type PhaxUserOverlay = Omit<PhaxUserOverlayFile, "$schema">;

/**
 * Reads a user overlay in its current shape. Every issue is reported, so a
 * refusal lists them all; a key it does not name, `version` included, is refused.
 */
export const decodePhaxUserOverlayFile = Schema.decodeUnknownResult(PhaxUserOverlayFileSchema, {
  onExcessProperty: "error",
  errors: "all",
  reportInput: true,
});
