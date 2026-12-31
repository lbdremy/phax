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

/** A commit's full object name: 40 hex digits (SHA-1) or 64 (SHA-256). */
export const FullCommitShaSchema = Schema.String.check(
  isExportedPattern(/^[0-9a-f]{40}([0-9a-f]{24})?$/, refusalLabel("CommitSha")),
).pipe(
  Schema.annotate({
    description: "A commit's full object name: 40 lowercase hex digits (SHA-1) or 64 (SHA-256).",
  }),
);

/** A tree's full object name: 40 hex digits (SHA-1) or 64 (SHA-256). */
const FullTreeShaSchema = Schema.String.check(
  isExportedPattern(/^[0-9a-f]{40}([0-9a-f]{24})?$/),
).pipe(
  Schema.annotate({
    description: "A tree's full object name: 40 lowercase hex digits (SHA-1) or 64 (SHA-256).",
  }),
);

const FindingIdSchema = Schema.String.check(isExportedPattern(/^F[1-9][0-9]*$/)).annotate({
  description: "A code review finding's id, F<n>.",
});

const RepoPathsSchema = Schema.NonEmptyArray(Schema.NonEmptyString).annotate({
  description: "Repo-relative paths.",
});

/** A run a fix run names: its qualified name, its short name and its run id. */
const FixRunRefSchema = closed(
  Schema.Struct({
    qualifiedName: Schema.NonEmptyString,
    shortName: Schema.NonEmptyString,
    runId: Schema.NonEmptyString,
  }).annotate({ description: "A run named by its qualified name, short name and run id." }),
);

/** One gate a fix run's tree went through before its landing. */
const FixGateSchema = closed(
  Schema.Struct({
    tree: FullTreeShaSchema,
    outcome: Schema.Literals(["green", "red"]),
    log: Schema.NullOr(Schema.NonEmptyString).annotate({
      description: "The gate's log, relative to the run folder; null when none was kept.",
    }),
  }).annotate({ description: "A tree the fix run gated, with its outcome and its log." }),
);

/**
 * Where a fix run's landing on its root run stands: one closed struct per
 * status, and per cause or reason. `from` is the root tip before the move,
 * `to` the fix branch tip landed, and `commit` the landed commit carrying the
 * fate key. `status` is the one tag: a `cause` or a `reason` is a
 * one-literal `Literals`, which the refusal adapter's tag search does not
 * register, so a landing that declares neither is never refused for missing
 * one, and a refusal names the key at fault.
 */
const FixLandingSchema = Schema.Union([
  closed(
    Schema.Struct({ status: Schema.Literal("waiting") }).annotate({
      description:
        "The landing waits: nothing recorded yet says that the fix run's own code review was asked.",
    }),
  ),
  closed(
    Schema.Struct({
      status: Schema.Literal("held"),
      cause: Schema.Literals(["bug"]),
      findings: Schema.NonEmptyArray(FindingIdSchema),
    }).annotate({
      description: "The landing is held: the fix run's own code review reported these bugs.",
    }),
  ),
  closed(
    Schema.Struct({
      status: Schema.Literal("held"),
      cause: Schema.Literals(["review-failed"]),
    }).annotate({
      description: "The landing is held: the fix run's own code review failed or answered nothing.",
    }),
  ),
  closed(
    Schema.Struct({
      status: Schema.Literal("stopped"),
      reason: Schema.Literals(["conflict"]),
      tip: FullCommitShaSchema,
      paths: RepoPathsSchema,
    }).annotate({
      description: "The landing stopped: rebasing onto the root tip conflicted at these paths.",
    }),
  ),
  closed(
    Schema.Struct({
      status: Schema.Literal("stopped"),
      reason: Schema.Literals(["red-gate"]),
      tip: FullCommitShaSchema,
      log: Schema.NonEmptyString,
    }).annotate({
      description: "The landing stopped: the gate of the tree to land was red, its log named.",
    }),
  ),
  closed(
    Schema.Struct({
      status: Schema.Literal("stopped"),
      reason: Schema.Literals(["uncommitted"]),
      paths: RepoPathsSchema,
    }).annotate({
      description:
        "The landing stopped: the fix run's own worktree holds changes at these paths that no commit holds.",
    }),
  ),
  closed(
    Schema.Struct({
      status: Schema.Literal("stopped"),
      reason: Schema.Literals(["dirty"]),
      paths: RepoPathsSchema,
    }).annotate({
      description:
        "The landing stopped: uncommitted changes in the root's final worktree block these paths.",
    }),
  ),
  closed(
    Schema.Struct({
      status: Schema.Literal("stopped"),
      reason: Schema.Literals(["off-branch"]),
      branch: Schema.NonEmptyString,
      checkedOut: Schema.NullOr(Schema.NonEmptyString).annotate({
        description: "The branch the worktree is on instead; null for none, a detached HEAD.",
      }),
    }).annotate({
      description:
        "The landing stopped: the root's final worktree does not have its final branch checked out.",
    }),
  ),
  closed(
    Schema.Struct({
      status: Schema.Literal("stopped"),
      reason: Schema.Literals(["pull-request"]),
      url: Schema.NonEmptyString,
      state: Schema.Literals(["merged", "closed"]),
    }).annotate({
      description: "The landing stopped: the root's pull request is merged or closed.",
    }),
  ),
  closed(
    Schema.Struct({
      status: Schema.Literal("landing"),
      from: FullCommitShaSchema,
      to: FullCommitShaSchema,
    }).annotate({
      description: "The root's final branch is being fast-forwarded from one tip to the other.",
    }),
  ),
  closed(
    Schema.Struct({
      status: Schema.Literal("recorded"),
      from: FullCommitShaSchema,
      to: FullCommitShaSchema,
      commit: FullCommitShaSchema,
    }).annotate({
      description: "The fix landed and each finding's fate is recorded; nothing is published yet.",
    }),
  ),
  closed(
    Schema.Struct({
      status: Schema.Literal("publishing"),
      from: FullCommitShaSchema,
      to: FullCommitShaSchema,
      commit: FullCommitShaSchema,
      pushed: Schema.Boolean,
      posted: Schema.Array(FindingIdSchema),
      current: Schema.NullOr(FindingIdSchema),
    }).annotate({
      description:
        "The landing is publishing: whether the branch was pushed, the findings posted, and the one being posted.",
    }),
  ),
  closed(
    Schema.Struct({
      status: Schema.Literal("landed"),
      from: FullCommitShaSchema,
      to: FullCommitShaSchema,
      commit: FullCommitShaSchema,
      posted: Schema.Array(FindingIdSchema),
      unposted: Schema.Array(FindingIdSchema),
    }).annotate({
      description:
        "The fix landed: the findings whose comment was posted, and those left unposted.",
    }),
  ),
]);

/**
 * What a fix run records: the run whose findings it fixes, the root run whose
 * final branch receives its commits, the findings, the root tip it started
 * from and the one it sits on now, the gates of its trees, and its landing.
 */
const FixRecordSchema = closed(
  Schema.Struct({
    reviewed: FixRunRefSchema,
    root: FixRunRefSchema,
    findings: Schema.NonEmptyArray(FindingIdSchema),
    startTip: FullCommitShaSchema,
    onto: FullCommitShaSchema,
    gates: Schema.Array(FixGateSchema),
    landing: FixLandingSchema,
  }).annotate({
    description:
      "A fix run's reviewed and root runs, its findings, start tip, current base, gates and landing.",
  }),
);

/** What a fix run records in its run-status.json, as `FixRecordSchema` decodes it. */
export type FixRecord = Schema.Schema.Type<typeof FixRecordSchema>;

/** Where a fix run's landing stands, one struct per status. */
export type Landing = FixRecord["landing"];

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
  // What a fix run fixes and where its landing stands, null for every run
  // that is not a fix run. Required: an older shape is read by its own frozen
  // decoder, and lifts with `fix: null`, since no fix run predates it.
  fix: Schema.NullOr(FixRecordSchema),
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
