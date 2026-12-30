import { Schema, SchemaTransformation, type Types } from "effect";
import { BranchNameSchema } from "../domain/branded.js";
import { PhaseModeSchema } from "./phaxPlan.js";
import { ProviderIdSchema } from "./providerId.js";
import { refusalLabel, refusalOverride } from "./refusal/adapter.js";
import { schemaUrlField } from "./schemaUrl.js";
import { isExportedPattern } from "./strictString.js";

export const RunStateSchema = Schema.Union([
  Schema.Literal("created"),
  Schema.Literal("running"),
  Schema.Literal("failed"),
  Schema.Literal("review_open"),
  Schema.Literal("completed"),
  Schema.Literal("stopped"),
  Schema.Literal("archived"),
  Schema.Literal("interrupted"),
  Schema.Literal("rate_limited"),
  Schema.Literal("awaiting_review"),
]);

const PhaseStateSchema = Schema.Union([
  Schema.Literal("pending"),
  Schema.Literal("setting_up_worktree"),
  Schema.Literal("running"),
  Schema.Literal("gates_failed"),
  Schema.Literal("gates_exhausted"),
  Schema.Literal("fixing"),
  Schema.Literal("failed"),
  Schema.Literal("passed"),
  Schema.Literal("committed"),
  Schema.Literal("cleaning_up"),
  Schema.Literal("cleaned_up"),
  Schema.Literal("review_open"),
  Schema.Literal("handoff_failed"),
  Schema.Literal("skipped"),
  Schema.Literal("rate_limited"),
  Schema.Literal("awaiting_review"),
]);

const EffortSchema = Schema.Union([
  Schema.Literal("none"),
  Schema.Literal("off"),
  Schema.Literal("low"),
  Schema.Literal("medium"),
  Schema.Literal("high"),
  Schema.Literal("xhigh"),
  Schema.Literal("max"),
  Schema.Literal("ultracode"),
  Schema.Literal("ultra"),
]);

const HoldPhasesSchema = Schema.NonEmptyArray(
  Schema.String.check(isExportedPattern(/^phase-\d{2}$/, refusalLabel("PhaseId"))),
);

/**
 * The hold resolved when the run was named, one struct per selection: `none`
 * holds nothing; the others list the held phases in plan order.
 */
const RunHoldSchema = Schema.Union([
  Schema.Struct({ selection: Schema.Literal("none") }),
  Schema.Struct({ selection: Schema.Literal("all"), phases: HoldPhasesSchema }),
  Schema.Struct({ selection: Schema.Literal("listed"), phases: HoldPhasesSchema }),
  Schema.Struct({ selection: Schema.Literal("acceptance"), phases: HoldPhasesSchema }),
]);

export type RunHold = Schema.Schema.Type<typeof RunHoldSchema>;

/**
 * The security mode a run records: only the two a run can start with. A
 * configuration's `isolated` is refused before a run starts, so it is never
 * recorded. Declared here, not taken from the security configuration's
 * schema, which the schemas package does not carry.
 */
const RecordedSecurityModeSchema = Schema.Literals(["secure", "unsafe"]);

/**
 * The security mode the run started with, and where it came from: `flag` for
 * `phax run --security`, `config` for the configuration's `security.profile`.
 */
const RecordedSecuritySchema = Schema.Struct({
  mode: RecordedSecurityModeSchema,
  source: Schema.Literals(["flag", "config"]),
});

export type RecordedSecurity = Schema.Schema.Type<typeof RecordedSecuritySchema>;

/**
 * The provider priority the run started with, and where it came from: `flag`
 * for `phax run --provider-priority`, `model-routing` for the phax home's
 * model-routing.json.
 */
const RecordedPrioritySchema = Schema.Struct({
  providers: Schema.NonEmptyArray(ProviderIdSchema),
  source: Schema.Literals(["flag", "model-routing"]),
});

export type RecordedPriority = Schema.Schema.Type<typeof RecordedPrioritySchema>;

/** An applied setting: its value, and whether phax.json (`project`) or the call's finish gives it. */
const appliedSetting = <S extends Schema.Top>(value: S) =>
  Schema.Struct({ value, source: Schema.Literals(["project", "finish"]) });

/**
 * The settings a run applies after the gate, recorded when it starts: the
 * finish's id (null for a run without `--finish`), the compliance review, the
 * code review and the publication level each with its source, and the steps
 * the project turns on that the finish left out. Closed: any other key is
 * refused.
 */
export const AppliedFinishSchema = closed(
  Schema.Struct({
    id: Schema.NullOr(Schema.NonEmptyString),
    complianceReview: appliedSetting(Schema.Boolean),
    codeReview: appliedSetting(Schema.Boolean),
    publish: appliedSetting(Schema.Literals(["none", "push", "pull-request"])),
    leftOut: Schema.Array(
      Schema.Literals(["compliance-review", "code-review", "push", "pull-request"]),
    ),
  }).annotate({
    description:
      "The settings the run applies after the gate, each with its source, and the steps the finish left out.",
  }),
);

const runStatusFields = {
  namespace: Schema.NonEmptyString,
  shortName: Schema.NonEmptyString,
  runId: Schema.NonEmptyString,
  state: RunStateSchema,
  createdAt: Schema.NonEmptyString,
  updatedAt: Schema.NonEmptyString,
  phasesCount: Schema.Number,
  currentPhaseIndex: Schema.optionalKey(Schema.Number),
  gateProfileId: Schema.optionalKey(Schema.NonEmptyString),
  // Why the run last stopped (e.g. "rate_limited"); surfaced by `session-info`.
  stoppedReason: Schema.optionalKey(Schema.NonEmptyString),
  // Human-readable description of the last error that stopped the run.
  lastError: Schema.optionalKey(Schema.NonEmptyString),
  // Repo-relative POSIX path of the plan that produced this run, recorded at run
  // creation so `phax resume` can re-supply it to the run-completion step (spec
  // 27) without re-deriving it. Optional: runs created before this field, and
  // loose plans with no lifecycle artifact, resume with completion skipped.
  planRepoRelPath: Schema.optionalKey(Schema.NonEmptyString),
  // Skill edit consent given at `phax run --allow-skill-edits`, recorded so
  // `phax resume` inherits it. Optional like `planRepoRelPath`: existing
  // run-status.json files must still decode, and absent means no consent.
  allowSkillEdits: Schema.optionalKey(Schema.Boolean),
  // The hold resolved when the run was named (`phax run --hold`; the CLI word
  // `acceptance` holds the acceptance phases) and never
  // changed, so every `phax resume` holds exactly these phases. Required: a
  // run written before it is read by its own frozen shape.
  hold: RunHoldSchema,
  // The security mode and the provider priority the run started with, each
  // with its source, written by `phax run`. Required: a run written before
  // them is read by its own frozen shape and never written by this phax.
  security: RecordedSecuritySchema,
  providerPriority: RecordedPrioritySchema,
  // The finish the run applies, written once when it starts and never
  // changed. Required: a run written before it is read by its own frozen
  // shape and never written by this phax.
  finish: AppliedFinishSchema,
};

/** A run's status in memory: never a `version`, never a `$schema`. */
export type RunStatus = Types.Simplify<Schema.Struct.Type<typeof runStatusFields>>;

/** `run-status.json` as phax writes it: `$schema` first, then the fields. Unknown keys are ignored. */
export const RunStatusFileSchema = Schema.Struct({
  $schema: schemaUrlField("run-status"),
  ...runStatusFields,
});

export type RunStatusFile = Schema.Schema.Type<typeof RunStatusFileSchema>;

export const decodeRunStatusFile = Schema.decodeUnknownResult(RunStatusFileSchema, {
  reportInput: true,
});
export const encodeRunStatus = Schema.encodeSync(RunStatusFileSchema);

/** A commit's full object name: 40 hex digits (SHA-1) or 64 (SHA-256). */
export const FullCommitShaSchema = Schema.String.check(
  isExportedPattern(/^[0-9a-f]{40}([0-9a-f]{24})?$/, refusalLabel("CommitSha")),
).pipe(
  Schema.annotate({
    description: "A commit's full object name: 40 lowercase hex digits (SHA-1) or 64 (SHA-256).",
  }),
);

// A stop refuses any key it does not name, although the rest of status.json
// allows unknown keys: every other name is a rest of `never`, refused as the
// unexpected key it is. The rest lives on the encoded side only, so the decoded
// type is the struct's own, and the JSON Schema closes the stop
// (`additionalProperties: false`).
function closed<S extends Schema.Struct<Schema.Struct.Fields>>(struct: S) {
  const keys = Object.keys(struct.fields);
  const expected = keys.map((key) => JSON.stringify(key)).join(" | ");
  const otherKey = Schema.String.check(
    Schema.makeFilter((key: string) => !keys.includes(key), {
      toJsonSchema: () => ({ not: { enum: keys } }),
    }),
  );
  const unexpected = Schema.Never.annotate(
    refusalOverride(() => `is unexpected, expected: ${expected}`),
  );
  // Its JSON Schema names the keys: a document rendered leaving unknown keys
  // open drops the rest, so a check that refuses nothing when decoding closes it.
  const namesItsKeys = Schema.makeFilter(() => true, {
    toJsonSchema: () => ({ propertyNames: { enum: keys } }),
  });
  return Schema.StructWithRest(struct, [Schema.Record(otherKey, unexpected)])
    .check(namesItsKeys)
    .pipe(
      // The value passes unchanged: the rest refused every other key, so what
      // decoded is exactly the struct (Effect cannot see that through the generic).
      Schema.decodeTo(struct, SchemaTransformation.passthrough({ strict: false })),
    );
}

const ClosedBySchema = closed(
  Schema.Struct({
    name: Schema.NonEmptyString,
    email: Schema.NonEmptyString,
  }).annotate({
    description:
      "The git identity of the checkout that closed the stop, read from its configuration and never from a commit.",
  }),
);

const AcceptanceStepSchema = Schema.Literals(["authored", "none"]).annotate({
  description:
    "Whether the close's gate ended with the `authored` acceptance step, which passed, since the close committed.",
});

/**
 * A phase's stop: null for a phase that never stopped; `waiting` while it
 * waits for a person or its close runs; `closed` once the close finished,
 * with whether the person changed anything. One struct per cause and
 * outcome: a held close that corrected something names its review commit,
 * and a declared one never does.
 */
const PhaseStopSchema = Schema.NullOr(
  Schema.Union([
    closed(
      Schema.Struct({
        cause: Schema.Literal("declared"),
        status: Schema.Literal("waiting"),
      }),
    ),
    closed(
      Schema.Struct({
        cause: Schema.Literal("declared"),
        status: Schema.Literal("closed"),
        outcome: Schema.Literal("corrected"),
        acceptanceStep: AcceptanceStepSchema,
        closedBy: ClosedBySchema,
      }),
    ),
    closed(
      Schema.Struct({
        cause: Schema.Literal("declared"),
        status: Schema.Literal("closed"),
        outcome: Schema.Literal("unchanged"),
        closedBy: ClosedBySchema,
      }),
    ),
    closed(
      Schema.Struct({
        cause: Schema.Literal("held"),
        status: Schema.Literal("waiting"),
      }),
    ),
    closed(
      Schema.Struct({
        cause: Schema.Literal("held"),
        status: Schema.Literal("closed"),
        outcome: Schema.Literal("corrected"),
        reviewCommit: FullCommitShaSchema,
        acceptanceStep: AcceptanceStepSchema,
        closedBy: ClosedBySchema,
      }),
    ),
    closed(
      Schema.Struct({
        cause: Schema.Literal("held"),
        status: Schema.Literal("closed"),
        outcome: Schema.Literal("unchanged"),
        closedBy: ClosedBySchema,
      }),
    ),
  ]),
);

export type PhaseStop = Schema.Schema.Type<typeof PhaseStopSchema>;

const phaseStatusFields = {
  phaseId: Schema.NonEmptyString,
  phaseIndex: Schema.Number,
  state: PhaseStateSchema,
  model: Schema.NonEmptyString,
  effort: EffortSchema,
  createdAt: Schema.NonEmptyString,
  updatedAt: Schema.NonEmptyString,
  branchName: BranchNameSchema,
  base: FullCommitShaSchema.annotate({
    description:
      "The full object name of the commit this phase's branch was created from, noted when phax created the branch.",
  }),
  worktreePath: Schema.optionalKey(Schema.NonEmptyString),
  claudeSessionId: Schema.optionalKey(Schema.NonEmptyString),
  commitHash: Schema.optionalKey(Schema.NonEmptyString),
  // Copied from the plan phase when the status is first written.
  mode: PhaseModeSchema,
  stop: PhaseStopSchema,
};

/** A phase's status in memory: never a `version`, never a `$schema`. */
export type PhaseStatus = Types.Simplify<Schema.Struct.Type<typeof phaseStatusFields>>;

/**
 * A phase's `status.json` as phax writes it: `$schema` first, then the fields.
 * Unknown keys are ignored.
 */
export const PhaseStatusFileSchema = Schema.Struct({
  $schema: schemaUrlField("phase-status"),
  ...phaseStatusFields,
});

export type PhaseStatusFile = Schema.Schema.Type<typeof PhaseStatusFileSchema>;

/** Decodes a `status.json`, ignoring unknown keys except on its stop, which names its own. */
export const decodePhaseStatusFile = Schema.decodeUnknownResult(PhaseStatusFileSchema, {
  reportInput: true,
});
export const encodePhaseStatus = Schema.encodeSync(PhaseStatusFileSchema);
