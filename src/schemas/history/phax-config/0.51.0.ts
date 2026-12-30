// The frozen 0.51.0 shape of `phax-config`: the phax.json phax 0.51.0 up to
// the release before the one that admits `finishes` wrote, `$schema` first
// naming the phax-config shape and no `version`, every issue reported and any
// other key refused. Every sub-schema is inlined, so it never follows a later
// edit to phax's config schemas. Never edit this module:
// packages/schemas/history.lock.json pins its bytes. In phax, only
// src/schemas/persisted.ts may import it; the schemas package re-exports its
// schema and type and lists it as the format's 0.51.0 release.
import { Effect, Schema } from "effect";

// `Schema.isPattern` whose JSON Schema is the RegExp's source, whatever its
// flags: Effect 4 exports a pattern only for a RegExp with the `u` flag.
function isExportedPattern(regExp: RegExp, annotations?: Schema.Annotations.Filter) {
  return Schema.isPattern(regExp, {
    toJsonSchema: () => ({ pattern: regExp.source }),
    ...annotations,
  });
}

const SchemaUrlSchema = Schema.String.check(
  isExportedPattern(
    /^https:\/\/docs\.phax\.run\/schemas\/phax-config\/(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\.json$/,
  ),
).pipe(
  Schema.annotate({
    description:
      "The phax-config format's shape, named by the phax release that last changed it (not necessarily the release that wrote this file): https://docs.phax.run/schemas/phax-config/<X.Y.Z>.json",
  }),
);

// ── literal sets

const SURFACES = ["local", "structural", "product"] as const;
const FIRINGS = ["every-phase", "terminal"] as const;
const GATE_OUTPUTS = ["log", "gate-report"] as const;
const PIPE_EXITS = ["last", "first-failure"] as const;
const BRIEF_PUSHES = ["findings", "findings-and-rules"] as const;
const EFFORTS = ["low", "medium", "high"] as const;
const PLAN_EFFORTS = [
  "none",
  "off",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultracode",
  "ultra",
] as const;
const FILE_RECONCILIATION_MODES = ["report_only", "warn"] as const;
const SECURITY_PROFILES = ["secure", "unsafe", "isolated"] as const;
const NETWORK_PROFILES = ["provider-only", "dev-allowlist", "open"] as const;
const MCP_MODES = ["disabled", "local-only", "allowlist", "provider-default"] as const;

// ── globs

function globProblem(glob: string): string | undefined {
  const quoted = JSON.stringify(glob);
  if (glob.startsWith("/")) return `${quoted} starts with /`;
  if (glob.includes("\\")) return `${quoted} contains a backslash`;
  if (glob.includes("{") || glob.includes("}")) return `${quoted} uses braces`;
  if (glob.includes("`")) return `${quoted} contains a backtick`;
  if (Array.from(glob).some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) {
    return `${quoted} contains a control character`;
  }
  for (const segment of glob.split("/")) {
    if (segment === "") return `${quoted} has an empty segment`;
    if (segment === "." || segment === "..") return `${quoted} has a ${segment} segment`;
    if (segment.includes("**") && segment !== "**") return `${quoted} uses ** inside a segment`;
  }
  return undefined;
}

const GLOB_DIALECT =
  "working-tree-root-relative POSIX paths, matched case-sensitively and the same on every host. `**` as a whole segment matches zero or more segments, `*` matches zero or more characters within a segment, `?` matches one character other than `/`. A leading dot is not special. Every other character is literal, `[`, `]` and `!` included. Braces are refused. A glob covers files: write `src/core/**` to cover a directory.";

const GlobSchema = Schema.NonEmptyString.check(
  Schema.makeFilter((glob) => globProblem(glob), {
    description:
      "Checked by phax's parser: no leading /, backslash, brace, backtick or control character, no empty, . or .. segment, and ** only as a whole segment.",
    toJsonSchema: () => ({}),
  }),
);

// ── security

const SecurityConfigSchema = Schema.Struct({
  profile: Schema.optional(Schema.Literals(SECURITY_PROFILES)),
  filesystem: Schema.optional(
    Schema.Struct({
      allowRead: Schema.optional(Schema.Array(Schema.NonEmptyString)),
      allowWrite: Schema.optional(Schema.Array(Schema.NonEmptyString)),
    }),
  ),
  network: Schema.optional(
    Schema.Struct({
      profile: Schema.optional(Schema.Literals(NETWORK_PROFILES)),
    }),
  ),
  mcp: Schema.optional(
    Schema.Struct({
      mode: Schema.optional(Schema.Literals(MCP_MODES)),
      allow: Schema.optional(Schema.Array(Schema.NonEmptyString)),
    }),
  ),
  agentCommands: Schema.optional(Schema.Array(Schema.NonEmptyString)),
});

// ── records

function isSafeRecordsRemote(remote: string): boolean {
  if (remote.startsWith("https://")) return true;
  if (remote.startsWith("ssh://")) return true;
  return /^git@[^\s:/]+:\S+$/.test(remote);
}

const RecordsConfigSchema = Schema.Struct({
  transcript: Schema.Boolean,
  destination: Schema.Union([
    Schema.Struct({
      kind: Schema.Literal("in-repo"),
      acknowledgedUnknownVisibility: Schema.optional(Schema.Boolean),
    }),
    Schema.Struct({
      kind: Schema.Literal("repo"),
      remote: Schema.NonEmptyString.check(
        Schema.makeFilter(isSafeRecordsRemote, {
          message:
            "`records.destination.remote` is not an `https://`, `ssh://` or `git@host:path` URL",
          toJsonSchema: () => ({ pattern: String.raw`^(?:https://|ssh://|git@[^\s:/]+:\S+$)` }),
        }),
      ),
    }),
  ]),
  autoPush: Schema.Boolean,
});

// ── assignments

const PlanEffortSchema = Schema.Literals(PLAN_EFFORTS);

const EffortRangeSchema = Schema.Struct({
  min: PlanEffortSchema,
  max: PlanEffortSchema,
}).annotate({
  description:
    "The efforts a phase may take, inclusive, in the order of the bound model's catalog `efforts` list. `min` equal to `max` admits one effort.",
});

const BOUND_MODEL_DESCRIPTION =
  "The model a governed phase takes: a catalog model id, never ranked against another.";

const PartIdSchema = Schema.NonEmptyString.check(
  isExportedPattern(/^[a-z0-9]+(-[a-z0-9]+)*$/, {
    message: "a kebab-case slug: lowercase letters and digits, single hyphens between",
  }),
);

const AssignmentsSchema = Schema.NonEmptyArray(
  Schema.Union([
    Schema.Struct({
      kind: Schema.Literal("part"),
      part: PartIdSchema.annotate({
        description:
          "The id of an architecture-report part: the bound covers the files of the part whose id this is, read from the architecture provider.",
      }),
      model: Schema.NonEmptyString.annotate({ description: BOUND_MODEL_DESCRIPTION }),
      effort: EffortRangeSchema,
    }),
    Schema.Struct({
      kind: Schema.Literal("globs"),
      globs: Schema.NonEmptyArray(GlobSchema).annotate({
        description: `The files the bound covers, as globs: ${GLOB_DIALECT}`,
      }),
      model: Schema.NonEmptyString.annotate({ description: BOUND_MODEL_DESCRIPTION }),
      effort: EffortRangeSchema,
    }),
  ]),
).annotate({
  description:
    "The repository owner's assignment bounds, ordered from most to least demanding: the first bound that matches any of a phase's planned files governs it. A phase conforms when it takes the bound's model at an effort within the range; a departure needs an **Assignment reason:** line. Accepted in phax.json only.",
});

// ── providers

const PublishConfigSchema = Schema.Struct({
  auto: Schema.Boolean,
  remote: Schema.optional(Schema.NonEmptyString),
  provider: Schema.optional(Schema.Literal("github")),
  pushBranch: Schema.optional(Schema.Boolean),
  createPullRequest: Schema.optional(Schema.Boolean),
  baseBranch: Schema.optional(Schema.NonEmptyString),
  title: Schema.optional(Schema.NonEmptyString),
});

const BriefConfigSchema = Schema.Struct({
  command: Schema.NonEmptyString.annotate({
    description:
      'The brief provider command, split on whitespace with no shell. phax writes a brief request on its stdin and reads a brief report {"$schema": "https://docs.phax.run/schemas/brief-report/<release>.json", "rules", "findings"} on stdout: the rules over the requested paths, and the findings there with their due. A provider that declines to run exits non-zero. A brief informs and never blocks. Full contract: `phax --usage`, cmd brief.',
  }),
  push: Schema.Literals(BRIEF_PUSHES).annotateKey({
    description:
      'What the phase\'s first prompt lists from the phase\'s brief, at most 50 lines. "findings": the findings due in this phase. "findings-and-rules": those findings, then the rules over the phase\'s planned files, with their files and guides. Required, with no default, in every layer that declares brief.',
  }),
});

const PlanAuditorConfigSchema = Schema.Struct({
  command: Schema.NonEmptyString.annotate({
    description:
      'The plan auditor command. The string is split on whitespace with no shell — use a wrapper script for paths with spaces or pipelines. phax writes the plan projection ({"phases": [{"id", "files"}]}) to the provider\'s stdin from `phax plans lint` whenever the plan\'s deterministic extraction succeeds, and expects exit 0 with {"findings": [{"message", "phases": [...]}]} on stdout. Every finding is a warning on the lint\'s advisory check, one per phase it names; a failing auditor is one warning, and the command is capped at 30s; findings never set the exit code. `phax run` never queries it. Full contract: `phax --usage`, cmd plans lint.',
  }),
});

const ArchitectureConfigSchema = Schema.Struct({
  command: Schema.NonEmptyString.annotate({
    description:
      'The architecture provider command. The string is split on whitespace with no shell — use a wrapper script for paths with spaces or pipelines. phax writes an architecture request {"$schema": "https://docs.phax.run/schemas/architecture-request/<release>.json", "files"} to its stdin and reads an architecture report {"$schema": "https://docs.phax.run/schemas/architecture-report/<release>.json", "body", "parts"} on stdout, which phax renders to Markdown; a provider that declines exits non-zero. Full contract: `phax --usage`, cmd architecture.',
  }),
});

const AcceptanceConfigSchema = Schema.Struct({
  command: Schema.NonEmptyString.annotate({
    description:
      'The acceptance provider command. The string is split on whitespace with no shell — use a wrapper script for paths with spaces or pipelines. At the gate of an acceptance phase or its passing phase only, phax writes an acceptance request {"$schema": "https://docs.phax.run/schemas/acceptance-request/<release>.json", "verdict", "phase", "acceptancePhase", "base", "files"} (plus "acceptanceCommit" on a "passed" request) to its stdin, and judges the gate report the provider prints on stdout exactly like an `output: "gate-report"` step, with a fixed 120 s limit. `phax plans lint`, `phax validate`, the run preflight and authoring never run it. Full contract: `phax --usage`, cmd run.',
  }),
});

// ── gate steps and profiles

const NonEmptyCommandArray = Schema.NonEmptyArray(Schema.NonEmptyString);

const GATE_OUTPUT_DESCRIPTION =
  '"log" (default) streams raw command output. "gate-report": phax reads a gate report {"$schema": "https://docs.phax.run/schemas/gate-report/<release>.json", "outcome": "checked", "findings", "review"} on stdout, judges the step from it and saves it as printed as checks-attempt-NN.report-SS.json, SS being the step\'s position among the steps the attempt runs. Any finding fails the step whatever the exit code; an empty list passes on exit 0; anything else is a broken step that fails with the raw log. A report step does not have to declare input.';

const GATE_INPUT_DESCRIPTION =
  "Absent: the step's stdin is not connected. \"gate-request\": phax writes the gate request {$schema, phase, base, terminal, phases} on the step's stdin and saves it as checks-attempt-NN.request.json.";

const PartialSchema = Schema.Struct({
  files: Schema.optionalKey(
    Schema.NonEmptyString.annotate({
      description:
        "Checks the files the agent chooses. Holds a <name> placeholder (a lowercase word in angle brackets, for example <files>) that the agent replaces with those files. Commands are joined with | only.",
    }),
  ),
  diff: Schema.optionalKey(
    Schema.NonEmptyString.annotate({
      description:
        "Checks the phase's current, uncommitted changes. Holds no placeholder. Commands are joined with | only.",
    }),
  ),
})
  .annotate({
    description:
      "Commands that check part of what this step checks. phax shows them in the phase prompt under the step and allows them in secure mode like the step, and never runs them.",
    anyOf: [{ required: ["files"] }, { required: ["diff"] }],
  })
  .check(
    Schema.makeFilter((value) => value.files !== undefined || value.diff !== undefined, {
      message: 'declare "files", "diff" or both',
      toJsonSchema: () => ({}),
    }),
  );

const PipeCommandSchema = Schema.Struct({
  pipe: Schema.Tuple([Schema.NonEmptyString, Schema.NonEmptyString]).annotate({
    description:
      "The producer, then the consumer: two command strings, each split on whitespace with no shell. No shell operator word (|, ||, &&, ;, &, <, >, >>, 2>, 2>&1) and no <name> placeholder word.",
  }),
  exit: Schema.Literals(PIPE_EXITS).annotate({
    description:
      'Which command gives the step its exit, with no default. "last": the consumer\'s exit decides, whatever the producer\'s. "first-failure": the first command in pipe order to exit non-zero decides, 0 when both exit 0. A producer ended by SIGPIPE is no failure under either rule.',
  }),
}).annotate({
  description:
    "A pipe: phax spawns both commands with no shell, each split on whitespace, and connects the producer's stdout to the consumer's stdin; the producer's stdin is not connected. Exactly the keys pipe and exit, both required. A pipe takes no gate request.",
});

const StepCommandSchema = Schema.Union([Schema.NonEmptyString, PipeCommandSchema]);

const GateStepSchema = Schema.Struct({
  command: StepCommandSchema.annotate({
    description:
      "The command, run from the phase worktree's root: a string split on whitespace with no shell, or a pipe of two such commands.",
  }),
  surface: Schema.Literals(SURFACES),
  firing: Schema.Literals(FIRINGS),
  output: Schema.Literals(GATE_OUTPUTS)
    .annotate({ description: GATE_OUTPUT_DESCRIPTION })
    .pipe(Schema.withDecodingDefaultType(Effect.succeed("log" as const))),
  input: Schema.optionalKey(
    Schema.Literal("gate-request").annotate({ description: GATE_INPUT_DESCRIPTION }),
  ),
  partial: Schema.optionalKey(PartialSchema),
});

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
    Schema.NonEmptyArray(GlobSchema).annotate({
      description: `The files the writer's command runs from, which join the run's protected list so no phase changes the code that writes protected files. Declared together with protectedWrites. ${GLOB_DIALECT}`,
    }),
  ),
}).annotate({
  description:
    "A step phax runs after each agent turn and before the gate. A plain step (no protectedWrites, no runsFrom) may change any file the agent may change. A protected writer declares both protectedWrites and runsFrom, and is the only thing in a run allowed to change the files it writes.",
});

const BeforeGateListSchema = Schema.Array(BeforeGateStepSchema);

const GateProfilesSchema = Schema.Record(
  Schema.NonEmptyString,
  Schema.Struct({
    protectedPaths: Schema.Array(GlobSchema).annotateKey({
      description: `The files whose change is the operator's decision in a run gated by this profile, added to phax.json's top-level protectedPaths. ${GLOB_DIALECT}`,
    }),
    beforeGate: BeforeGateListSchema.annotateKey({
      description:
        "The profile's before-gate steps, run in order after phax.json's top-level beforeGate steps, after each agent turn and before the gate.",
    }),
    steps: Schema.NonEmptyArray(GateStepSchema).annotateKey({
      description: "The gate's steps, run in order after the before-gate steps.",
    }),
  }),
);

// ── models and efforts

const EffortSchema = Schema.Literals(EFFORTS);

const ModelEffortSchema = Schema.Struct({
  model: Schema.optional(Schema.NonEmptyString),
  effort: Schema.optional(EffortSchema),
});

// ── do

const DoConfigSchema = Schema.Struct({
  maxFiles: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).annotate({
    description: "A positive integer: 1 or more.",
  }),
});

const DO_DESCRIPTION =
  "`maxFiles` is the largest number of files a `phax do` task may list, planned and optional together, before phax refuses it and asks for a plan. It is 8 when `do` is absent. Accepted in phax.json only: a user overlay that carries it is refused.";

export const PhaxConfigV0_51_0Schema = Schema.Struct({
  $schema: SchemaUrlSchema,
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
      extractPlan: Schema.optional(ModelEffortSchema),
    }),
  ),
  commands: Schema.optional(
    Schema.Struct({
      setup: Schema.optional(NonEmptyCommandArray),
      cleanup: Schema.optional(NonEmptyCommandArray),
    }),
  ),
  fileReconciliation: Schema.optional(
    Schema.Struct({
      mode: Schema.Literals(FILE_RECONCILIATION_MODES),
    }),
  ),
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
      compliance: Schema.optional(
        Schema.Struct({
          enabled: Schema.Boolean,
          model: Schema.optional(Schema.NonEmptyString),
          effort: Schema.optional(EffortSchema),
        }),
      ),
      code: Schema.optional(
        Schema.Struct({
          enabled: Schema.optional(Schema.Boolean).annotateKey({
            description:
              "Run the headless code review when a run reaches review, after the compliance review and before the pull request. False when absent.",
          }),
          model: Schema.optional(Schema.NonEmptyString),
          effort: Schema.optional(EffortSchema),
        }),
      ),
    }),
  ),
  authoring: Schema.optional(
    Schema.Struct({
      spec: Schema.optional(ModelEffortSchema),
      plan: Schema.optional(ModelEffortSchema),
    }),
  ),
  beforeGate: BeforeGateListSchema.annotateKey({
    description:
      "The before-gate steps every run executes, after each agent turn and before the gate, ahead of the run's gate profile's own beforeGate steps. Accepted in phax.json only.",
  }),
  gateProfiles: GateProfilesSchema,
  workspaces: Schema.optional(
    Schema.Array(
      Schema.Struct({
        id: Schema.NonEmptyString,
        name: Schema.NonEmptyString,
        path: Schema.NonEmptyString,
        gateProfiles: Schema.optional(GateProfilesSchema),
      }),
    ),
  ),
  records: Schema.optional(RecordsConfigSchema),
  assignments: Schema.optional(AssignmentsSchema).annotateKey({
    description:
      "The repository owner's assignment bounds: an ordered, non-empty list of part and globs bounds, each with a model and an effort range, from most to least demanding. The first bound that matches any of a phase's planned files governs it; `phax plans lint` and the `phax run` / `phax resume` start preflight hold every phase to it. Accepted in phax.json only: a user overlay that carries it is refused.",
  }),
  code: Schema.optional(Schema.Struct({ root: Schema.NonEmptyString })).annotateKey({
    description:
      "The code repository this process repository links: `root` is the directory, relative to this repository's root, where the code repository is checked out and ignored. phax judges every plan of this project against it. Accepted in phax.json only: a user overlay that carries it is refused.",
  }),
  protectedPaths: Schema.optional(Schema.NonEmptyArray(GlobSchema)).annotateKey({
    description: `The files whose change is the operator's decision, which no phase of a run may create, change, delete or rename. The phax.json phax loads is protected too, by its repo-relative path. Accepted in phax.json only: a user overlay that carries it is refused. Globs are written in phax's glob dialect but matched ignoring letter case: ${GLOB_DIALECT}`,
  }),
  do: Schema.optional(DoConfigSchema).annotateKey({ description: DO_DESCRIPTION }),
});

export type PhaxConfigV0_51_0 = Schema.Schema.Type<typeof PhaxConfigV0_51_0Schema>;

export const decodePhaxConfigV0_51_0 = Schema.decodeUnknownResult(PhaxConfigV0_51_0Schema, {
  onExcessProperty: "error",
  errors: "all",
  reportInput: true,
});
