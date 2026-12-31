// One case per situation of each refusals.json entry that has steps: the error a command fails
// with in that situation, a situation without steps included, the decoded input of its call, and
// the value of each slot of the file's steps. tests/unit/nextSteps/refusalsFile.test.ts builds the
// steps of each case and compares them with the file's.
import { Effect, Result } from "effect";
import {
  ConfigSnapshotOlderLayersError,
  olderSnapshotRefusal,
} from "../../../src/app/configSnapshot.js";
import { ResetPhaseError } from "../../../src/app/resetPhase.js";
import { phaxContextRefusedAt } from "../../../src/app/phaxContext.js";
import { inspectResumeFromInfo } from "../../../src/app/resume.js";
import {
  sessionRecordFollowUp,
  sessionRecordPushFollowUp,
} from "../../../src/app/recordFollowUps.js";
import {
  retryStep,
  sessionCauseReport,
  splitFollowUps,
} from "../../../src/cli/commands/sessionFailureOutput.js";
import {
  archiveConfigRefused,
  archiveFailed,
  archiveRefused,
  closeInProgressRefused,
  failedFor,
  handoverConfigRefused,
  HandoverRefusedError,
  justifyRefused,
  notLandedRefused,
  providersUnread,
  pruneConfigRefused,
  pruneLocked,
  pruneRefused,
  pruneSelectionRefused,
  unlockConfigRefused,
} from "../../../src/cli/definitions/lifecycleErrors.js";
import { resetConfigRefused, resetFailed } from "../../../src/cli/definitions/resetPhaseErrors.js";
import {
  causeRefusal,
  configRefusal,
  plannedNoChangeFailure,
  routingRefusal,
  runError,
  runFailure,
} from "../../../src/cli/definitions/runOutcome.js";
import { makeArtifactDecideCommand } from "../../../src/cli/definitions/artifactDecide.js";
import {
  configInvalid,
  configNotFound,
  estimateConfigRefused,
  overviewFailed,
  recordsDiverged,
  recordsSyncRefused,
  reportConfigRefused,
  routingRefused,
} from "../../../src/cli/definitions/setupErrors.js";
import {
  makeArtifactNewPlanCommand,
  makeArtifactNewSpecCommand,
} from "../../../src/cli/definitions/artifactNew.js";
import { makeArtifactReviseCommand } from "../../../src/cli/definitions/artifactRevise.js";
import {
  exposeOlderConfig,
  sessionConfigRefusal,
  sessionFailure,
  sessionRoutingRefusal,
} from "../../../src/cli/definitions/shared.js";
import {
  AgentSessionFailedError,
  AgentSessionIdMissingError,
  ApprovalLedgerMigrationRequiredError,
  ArtifactArbiterRefusedError,
  ArtifactDirtyWriteSetError,
  ArtifactOpenQuestionsError,
  ConfigSnapshotUnreadableError,
  ConfigValidationError,
  DecideRefusedError,
  FinishDroppedOnReloadError,
  FinishUndefinedError,
  PhaseMadeNoPlannedChangesError,
  PhaxContextRefusedError,
  PlanNotApprovedError,
  PlanSectionsPreflightError,
  PlanStaleError,
  PlanValidationError,
  RecordsSyncRequiredError,
  ResumeRefusedError,
  DocumentMigrationRefusedError,
  DocumentMigrationRequiredError,
  failWithFollowUps,
  type FollowUp,
  ObsoleteProviderFileError,
  OlderConfigLayersError,
  OlderStampConfigError,
  PlanLintRefusedError,
  PlanUnparseableError,
  RateLimitError,
  ReviseRefusedError,
  SecurityEnforcementError,
  SpecApprovalUnrecordedError,
  SpecEditedSinceApprovalError,
  SpecNotApprovedError,
} from "../../../src/domain/errors.js";
import type {
  SessionCall,
  SessionRemedy,
  SessionRerun,
} from "../../../src/domain/nextSteps/artifactSteps.js";
import { WRITE_PLAN_STEP } from "../../../src/domain/doTask/footprint.js";
import { planLintStep } from "../../../src/domain/nextSteps/artifactSteps.js";
import { RECORDS_SYNC_STEP } from "../../../src/domain/nextSteps/recordSteps.js";
import {
  phaxStep,
  type RunnableStep,
  type TemplateWord,
} from "../../../src/domain/nextSteps/step.js";
import { fateRecordDestination } from "../../../src/app/findingFateRecords.js";
import { FindingPullRequestNotUpdatedError } from "../../../src/app/findingPullRequest.js";
import {
  fatesNotRecorded,
  fixRefused,
  NO_FINDING_NAMED,
  postRefused,
  settleRefused,
  unknownFindings,
} from "../../../src/app/findingRefusals.js";
import {
  reviewConfigRefused,
  reviewFailed,
  reviewSessionFailed,
  routingUnread,
} from "../../../src/cli/definitions/reviewErrors.js";
import {
  findingPostStep,
  fixAgainStep,
  fixCommitStep,
  NAME_THE_COMMIT,
  publishAgainStep,
  reviewAgainStep,
  reviewWords,
  settleAgainStep,
} from "../../../src/domain/nextSteps/findingSteps.js";
import {
  resetPhaseRefusal,
  type ResetRefusalInput,
} from "../../../src/domain/resetPhaseRefusal.js";
import { decodeBranchName, decodePhaseId, decodeRunId } from "../../../src/domain/branded.js";
import { makeFakeFileSystem } from "../../../src/infra/fakes/fs.js";
import type { NextStep } from "../../../src/schemas/nextStep.js";
import type { PhaxPlanPhase } from "../../../src/schemas/phaxPlan.js";
import type { PhaseStatus } from "../../../src/schemas/status.js";
import { phaseStatus } from "../../helpers/phaseStatusFixture.js";
import type { RecordsBranchState } from "../../../src/domain/records/branchState.js";
import type { FailureKind } from "../../../src/domain/session/outcome.js";
import { FsError } from "../../../src/ports/fs.js";
import { testHome } from "../../helpers/testHome.js";

interface RefusalCase {
  /** `shared#<id>`, or the command's words and the error's tag, as `artifact approve FsError`. */
  readonly entry: string;
  readonly situation: string;
  readonly error: object;
  /** The call as decoded. */
  readonly input: {
    readonly args?: readonly string[];
    readonly flags?: Readonly<Record<string, string | boolean>>;
  };
  /** The value of each `{slot}` that phax knows. */
  readonly values: Readonly<Record<string, string>>;
}

const PATH = "docs/plans/2609091413-plan-prune-plan.md";
const SPEC = "docs/specs/2609091412-plan-prune.md";
const FILE = "answers/given.txt";
const onPath = { args: [PATH] } as const;

// ── A session command's error ──────────────────────────────────────────────

const optionWords = (name: string, value: TemplateWord | undefined): readonly TemplateWord[] =>
  value === undefined ? [] : [name, value];

/** `artifact decide|revise <path> <option> <source>`, by `by` when the call named someone. */
function callOn(command: "decide" | "revise", source: TemplateWord, givenBy?: string): SessionCall {
  const option = command === "decide" ? "--verdicts" : "--amendment";
  return {
    command,
    path: PATH,
    by: null,
    words: (by: TemplateWord | undefined = givenBy) => [
      "artifact",
      command,
      PATH,
      option,
      source,
      ...optionWords("--by", by),
    ],
  };
}

const decideCall = callOn("decide", FILE, "operator");
const reviseCall = callOn("revise", FILE);

const newCall = (kind: "spec" | "plan"): SessionRerun => ({
  command: "new",
  words: () => ["artifact", "new", kind, "plan-prune", "--headless", "--brief", FILE],
});

/** The error a session command fails with for `cause`, with the follow-ups that ride on it. */
const sessionError = (
  cause: unknown,
  call: SessionCall | SessionRerun,
  followUps: readonly (FollowUp | undefined)[] = [],
): object =>
  Effect.runSync(
    sessionFailure(
      failWithFollowUps(cause, followUps),
      (each) => sessionCauseReport(each, call),
      "/repo",
    ),
  );

const failedSession = (kind: FailureKind) =>
  new AgentSessionFailedError({
    message: "the session failed",
    failure: {
      provider: "claude-code",
      kind,
      message: "the session failed",
      sessionId: null,
      resetAt: null,
    },
    agentErrorLog: null,
    transcript: null,
  });

const limit = new RateLimitError({ message: "rate limited", rawMessage: "rate limited" });

const refusedByPolicy = new SecurityEnforcementError({
  message: "refused by the policy",
  provider: "claude-code",
  mode: "secure",
});

/** A refusal whose remedy is no phax command. */
const dirtyPath = new ArtifactDirtyWriteSetError({ paths: [PATH] });

const refusedDecide = (remedy: SessionRemedy) =>
  new DecideRefusedError({
    reason: "changed",
    message: "Decide refused: a reason",
    remedied: { remedy, problem: "Decide refused: a reason" },
  });

const refusedRevise = (remedy: SessionRemedy) =>
  new ReviseRefusedError({
    reason: "changed",
    message: "Revise refused: a reason",
    remedied: { remedy, problem: "Revise refused: a reason" },
  });

const noClone = sessionRecordFollowUp("authoring", {
  kind: "deferred-destination",
  destination: "repo",
});

const notPushed = (state: RecordsBranchState | null) =>
  sessionRecordPushFollowUp("authoring", {
    kind: "failed",
    remote: "origin",
    path: "/state/records/acme",
    message: "rejected",
    branch: state === null ? null : { state, localTip: "a1b2c3d", remoteTip: "d4e5f6a" },
  });

// ── A refusal of the flags, which the command itself raises before it reads anything ──────

const call = {
  document: undefined,
  progress: () => Effect.void,
  say: () => Effect.void,
  program: {},
  programEnv: {},
  nextFor: (steps: readonly NextStep[]) => steps,
  preflight: testHome("/home/ada/.phax"),
};

function decideByWithoutVerdicts(): object {
  const input = { args: [PATH], flags: { by: "operator" }, stdin: undefined, env: {} } as const;
  return Effect.runSync(Effect.flip(makeArtifactDecideCommand().run({ ...call, input })));
}

function reviseWithoutAmendment(): object {
  const input = { args: [PATH], flags: {}, stdin: undefined, env: {} } as const;
  return Effect.runSync(Effect.flip(makeArtifactReviseCommand().run({ ...call, input })));
}

function newSpecRefused(flags: {
  readonly headless?: boolean;
  readonly doctrine?: string;
}): object {
  const input = { args: ["plan-prune"], flags, stdin: undefined, env: {} } as const;
  return Effect.runSync(Effect.flip(makeArtifactNewSpecCommand().run({ ...call, input })));
}

function newPlanRefused(flags: {
  readonly headless?: boolean;
  readonly doctrine?: string;
  readonly spec?: string;
  readonly last?: boolean;
}): object {
  const input = { args: ["plan-prune"], flags, stdin: undefined, env: {} } as const;
  return Effect.runSync(Effect.flip(makeArtifactNewPlanCommand().run({ ...call, input })));
}

// ── The cases ──────────────────────────────────────────────────────────────

const olderConfig = new OlderConfigLayersError([
  { path: "/repo/phax.json", reason: "it holds an integer `version`" },
]);

const invalidConfig = new ConfigValidationError({
  message: "`name` is missing",
  path: "/repo/phax.json",
});

/** The shared entries of the transitions, the migrations and the session commands. */
const sharedCases: readonly RefusalCase[] = [
  {
    entry: "shared#older-ledger",
    situation: "any",
    error: new ApprovalLedgerMigrationRequiredError({ ledgerPath: "docs/plans/approvals.json" }),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#older-documents",
    situation: "any",
    error: new DocumentMigrationRequiredError({
      gesture: "Approval refused",
      sidecars: [{ sidecarPath: PATH.replace(/\.md$/, ".json"), shape: "plan-document 0.38.0" }],
    }),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#spec-not-approved",
    situation: "draft",
    error: new SpecNotApprovedError({ planPath: PATH, specPath: SPEC, specStatus: "Draft" }),
    input: onPath,
    values: { spec: SPEC },
  },
  {
    entry: "shared#spec-not-approved",
    situation: "finished",
    error: new SpecNotApprovedError({ planPath: PATH, specPath: SPEC, specStatus: "Completed" }),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#spec-approval-unrecorded",
    situation: "any",
    error: new SpecApprovalUnrecordedError({ planPath: PATH, specPath: SPEC }),
    input: onPath,
    values: { spec: SPEC },
  },
  {
    entry: "shared#spec-edited",
    situation: "any",
    error: new SpecEditedSinceApprovalError({
      planPath: PATH,
      specPath: SPEC,
      baseline: "a1b2c3d4e5f6",
    }),
    input: onPath,
    values: { spec: SPEC },
  },
  {
    entry: "shared#open-questions",
    situation: "any",
    error: new ArtifactOpenQuestionsError({ path: PATH, open: ["q-keep"] }),
    input: onPath,
    values: { path: PATH },
  },
  {
    entry: "shared#plan-lint",
    situation: "any",
    error: new PlanLintRefusedError({ path: PATH, findings: [], rows: [] }),
    input: onPath,
    values: { path: PATH },
  },
  {
    entry: "shared#older-config",
    situation: "any",
    error: exposeOlderConfig(olderConfig),
    input: { flags: {} },
    values: {},
  },
  {
    entry: "shared#invalid-config",
    situation: "any",
    error: invalidConfig,
    input: { flags: {} },
    values: {},
  },
  {
    entry: "shared#session-command-failed",
    situation: "older-config",
    error: sessionConfigRefusal(olderConfig),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#session-command-failed",
    situation: "invalid-config",
    error: sessionConfigRefusal(invalidConfig),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#session-command-failed",
    situation: "obsolete-providers",
    error: sessionRoutingRefusal(
      new ObsoleteProviderFileError({
        problem: "providers.json holds a field phax no longer reads",
        path: "/home/ada/.phax/providers.json",
      }),
    ),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#session-command-failed",
    situation: "other",
    error: sessionError(new FsError({ message: "the file does not read" }), decideCall),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#session-failed",
    situation: "session",
    error: sessionError(failedSession("provider-error"), newCall("spec")),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#session-failed",
    situation: "records-clone-missing",
    error: sessionError(failedSession("provider-error"), newCall("spec"), [noClone]),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#session-failed",
    situation: "records-behind",
    error: sessionError(failedSession("provider-error"), newCall("spec"), [notPushed("behind")]),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#session-failed",
    situation: "records-diverged",
    error: sessionError(failedSession("provider-error"), newCall("spec"), [notPushed("diverged")]),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#session-failed",
    situation: "records-push-failed",
    error: sessionError(failedSession("provider-error"), newCall("spec"), [notPushed(null)]),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#session-limit",
    situation: "limit",
    error: sessionError(limit, newCall("spec")),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#session-limit",
    situation: "records-clone-missing",
    error: sessionError(limit, newCall("spec"), [noClone]),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#session-security",
    situation: "policy",
    error: sessionError(refusedByPolicy, newCall("spec")),
    input: onPath,
    values: {},
  },
  {
    entry: "shared#session-security",
    situation: "records-clone-missing",
    error: sessionError(refusedByPolicy, newCall("spec"), [noClone]),
    input: onPath,
    values: {},
  },
];

const arbiterRefused = (reason: "no-by" | "identity") =>
  new ArtifactArbiterRefusedError({ message: "Approval refused: a reason", reason });

const transitionCases: readonly RefusalCase[] = ["approve", "reopen"].flatMap((gesture) =>
  [
    { situation: "by", error: arbiterRefused("no-by") },
    { situation: "identity", error: arbiterRefused("identity") },
  ].map((each) => ({
    ...each,
    entry: `artifact ${gesture} ArtifactArbiterRefusedError`,
    input: onPath,
    values: { path: PATH },
  })),
);

const migrationRefused = (needsGateProfile: boolean) =>
  new DocumentMigrationRefusedError({
    message: "migrate refused: a reason",
    refusals: [{ path: PATH, problem: "a reason", remedy: "Fix it." }],
    needsGateProfile,
  });

const migrationCases: readonly RefusalCase[] = [
  { situation: "refused", error: migrationRefused(false) },
  { situation: "gate-profile", error: migrationRefused(true) },
].map((each) => ({
  ...each,
  entry: "artifact migrate-documents DocumentMigrationRefusedError",
  input: { flags: {} },
  values: {},
}));

const decideCases: readonly RefusalCase[] = [
  { situation: "by-without-verdicts", error: decideByWithoutVerdicts(), values: { path: PATH } },
  {
    situation: "no-terminal",
    error: sessionError(refusedDecide("verdicts"), decideCall),
    values: { path: PATH },
  },
  {
    situation: "by",
    error: sessionError(refusedDecide("by"), callOn("decide", FILE, "machine:roadmap-loop")),
    values: { path: PATH, file: FILE },
  },
  {
    situation: "not-draft",
    error: sessionError(refusedDecide("reopen"), decideCall),
    values: { path: PATH },
  },
  {
    situation: "older-shape",
    error: sessionError(refusedDecide("migrate-documents"), decideCall),
    values: {},
  },
  {
    situation: "changed",
    error: sessionError(refusedDecide("rerun"), decideCall),
    values: { path: PATH, file: FILE },
  },
  {
    situation: "changed/records-clone-missing",
    error: sessionError(refusedDecide("rerun"), decideCall, [noClone]),
    values: { path: PATH, file: FILE },
  },
  { situation: "other", error: sessionError(dirtyPath, decideCall), values: {} },
].map((each) => ({ ...each, entry: "artifact decide ArtifactRefusedError", input: onPath }));

const reviseCases: readonly RefusalCase[] = [
  { situation: "no-amendment", error: reviseWithoutAmendment(), values: { path: PATH } },
  {
    situation: "by",
    error: sessionError(refusedRevise("by"), reviseCall),
    values: { path: PATH, file: FILE },
  },
  {
    situation: "not-draft",
    error: sessionError(refusedRevise("reopen"), reviseCall),
    values: { path: PATH },
  },
  {
    situation: "older-shape",
    error: sessionError(refusedRevise("migrate-documents"), reviseCall),
    values: {},
  },
  {
    situation: "changed",
    error: sessionError(refusedRevise("rerun"), reviseCall),
    values: { path: PATH, file: FILE },
  },
  { situation: "other", error: sessionError(dirtyPath, reviseCall), values: {} },
].map((each) => ({ ...each, entry: "artifact revise ArtifactRefusedError", input: onPath }));

const DOCTRINE = "docs/doctrine/garden.md";

const newCases: readonly RefusalCase[] = [
  {
    entry: "artifact new spec ArtifactRefusedError",
    situation: "no-brief",
    error: newSpecRefused({ headless: true }),
    values: { slug: "plan-prune" },
  },
  {
    entry: "artifact new spec ArtifactRefusedError",
    situation: "doctrine-without-headless",
    error: newSpecRefused({ doctrine: DOCTRINE }),
    values: { slug: "plan-prune", doctrine: DOCTRINE },
  },
  {
    entry: "artifact new plan ArtifactRefusedError",
    situation: "no-brief",
    error: newPlanRefused({ headless: true, spec: SPEC, last: true }),
    values: { slug: "plan-prune", spec: SPEC },
  },
  {
    entry: "artifact new plan ArtifactRefusedError",
    situation: "doctrine-without-headless",
    error: newPlanRefused({ doctrine: DOCTRINE }),
    values: { slug: "plan-prune", doctrine: DOCTRINE },
  },
  {
    entry: "artifact new spec ArtifactRefusedError",
    situation: "other",
    error: sessionError(dirtyPath, newCall("spec")),
    values: {},
  },
  {
    entry: "artifact new plan ArtifactRefusedError",
    situation: "other",
    error: sessionError(dirtyPath, newCall("plan")),
    values: {},
  },
].map((each) => ({ ...each, input: { args: ["plan-prune"] } }));

const offline = failedSession("network");

const networkCases: readonly RefusalCase[] = [
  {
    entry: "artifact decide ProviderUnreachableError",
    situation: "network",
    error: sessionError(offline, decideCall),
    values: { path: PATH, file: FILE },
  },
  {
    entry: "artifact decide ProviderUnreachableError",
    situation: "network/stdin",
    error: sessionError(offline, callOn("decide", [{ missing: "verdicts" }], "operator")),
    values: { path: PATH },
  },
  {
    entry: "artifact revise ProviderUnreachableError",
    situation: "network",
    error: sessionError(offline, reviseCall),
    values: { path: PATH, file: FILE },
  },
  {
    entry: "artifact revise ProviderUnreachableError",
    situation: "network/stdin",
    error: sessionError(offline, callOn("revise", [{ missing: "amendment" }])),
    values: { path: PATH },
  },
  {
    entry: "artifact new spec ProviderUnreachableError",
    situation: "network",
    error: sessionError(offline, newCall("spec")),
    values: { slug: "plan-prune", file: FILE },
  },
  {
    entry: "artifact new plan ProviderUnreachableError",
    situation: "network",
    error: sessionError(offline, newCall("plan")),
    values: { slug: "plan-prune", file: FILE },
  },
].map((each) => ({ ...each, input: onPath }));

// ── The run family: run, resume, do and reset-phase ─────────────────────────

const RUN = "refunds";
const PHASE = "phase-02";
const PLAN = "plan.md";

const noRiding = splitFollowUps(undefined);

/** `cause` with the records follow-up that rides on it, split as run does. */
const ridden = (cause: unknown) => splitFollowUps(failWithFollowUps(cause, [noClone]));

/** The error run, do or resume fails with for a failure outside a pause. */
function ran(cause: unknown, riding: typeof noRiding, retry: readonly string[]): object {
  return runFailure(cause, riding, {
    prefix: "phax run failed",
    retry: retryStep(retry),
    shortName: RUN,
  });
}

const RESUME_RETRY = ["resume", RUN, "--yes"];
const RUN_RETRY = ["run", "--plan", PLAN];

const plannedNoChange = plannedNoChangeFailure(
  new PhaseMadeNoPlannedChangesError({
    message: "phase `phase-02` planned file changes and made none",
    phaseId: PHASE,
    plannedFiles: ["src/a.ts"],
    worktreePath: "/state/worktrees/refunds",
    runPath: "/state/runs/acme.refunds",
  }),
  { qualifiedName: "acme.refunds", runRef: RUN, runFolder: "/state/runs/acme.refunds" },
  noRiding,
)!;

const phaxContextRefused = ran(
  phaxContextRefusedAt(
    new PhaxContextRefusedError({
      message: ".phax-context is a file, not a directory",
      path: "/state/worktrees/refunds/.phax-context",
      kind: "file",
      linkTarget: null,
    }),
    RUN,
    PHASE,
  ),
  noRiding,
  RESUME_RETRY,
);

const lintStep = planLintStep(PLAN, "Check the plan, once it is fixed.");

const recordsRefused = causeRefusal(
  new RecordsSyncRequiredError({
    message: "records destination has no local clone",
    path: "/state/records/acme",
    remote: "origin",
    steps: [RECORDS_SYNC_STEP],
  }),
  {},
);

const planRefused = causeRefusal(
  new PlanSectionsPreflightError({
    message: "Plan preflight failed",
    phases: [PHASE],
    planPath: PLAN,
    steps: [lintStep],
  }),
  { planPath: PLAN },
);

const draftPlan = causeRefusal(
  new PlanNotApprovedError({
    path: PATH,
    status: "Draft",
    message: "the plan is still in Draft status",
    problemText: "the plan is still in Draft status",
  }),
  { planPath: PATH },
);

const stalePlan = causeRefusal(
  new PlanStaleError({
    path: PATH,
    verdict: { kind: "missing-record", detail: "no approval record exists for this plan" },
  }),
  { planPath: PATH },
);

const sessionIdMissing = causeRefusal(
  new AgentSessionIdMissingError({
    message: "no session id is recorded",
    outputPath: "/state/runs/acme.refunds/phase-01/output.jsonl",
    steps: [
      phaxStep(["reset-phase", RUN, "--yes"], "Start a new session for this phase.", "operator"),
    ],
  }),
  {},
);

const runValues = { run: RUN, phase: PHASE };

/** The cases of the entries run, do and resume share. */
const runSharedCases: readonly RefusalCase[] = [
  { entry: "shared#run-failed", situation: "planned-no-change", error: plannedNoChange },
  { entry: "shared#run-failed", situation: "phax-context", error: phaxContextRefused },
  {
    entry: "shared#run-failed",
    situation: "other",
    error: runError(1, "phax run failed: a cause"),
  },
  { entry: "shared#run-agent-failed", situation: "no-session-id", error: sessionIdMissing },
  {
    entry: "shared#run-agent-failed",
    situation: "session",
    error: ran(failedSession("provider-error"), noRiding, RESUME_RETRY),
  },
  {
    entry: "shared#run-agent-failed",
    situation: "records-clone-missing",
    error: ran(
      failedSession("provider-error"),
      ridden(failedSession("provider-error")),
      RESUME_RETRY,
    ),
  },
  { entry: "shared#run-limit", situation: "limit", error: ran(limit, noRiding, RESUME_RETRY) },
  {
    entry: "shared#run-limit",
    situation: "records-clone-missing",
    error: ran(limit, ridden(limit), RESUME_RETRY),
  },
].map((each) => ({ ...each, input: {}, values: runValues }));

/** A run family command's refusals of its configuration. */
const configCases = (command: "run" | "do" | "resume"): readonly RefusalCase[] =>
  [
    { situation: "older-config", error: configRefusal(2, olderConfig) },
    {
      situation: "obsolete-providers",
      error: routingRefusal(
        new ObsoleteProviderFileError({
          problem: "providers.json holds a field phax no longer reads",
          path: "/home/ada/.phax/providers.json",
        }),
      ),
    },
    { situation: "other", error: runError(2, "the call is refused") },
  ].map((each) => ({ ...each, entry: `${command} RunInvalidError`, input: {}, values: {} }));

/** `--finish tiny` over a phax.json that defines `light` and `push-only`. */
const finishUndefined = new FinishUndefinedError({
  id: "tiny",
  defined: ["light", "push-only"],
  message:
    'finish "tiny" is not defined in phax.json (defined: light, push-only)\n  no worktree was created',
});

/** `phax resume refunds --yes --reload-config` of a run started under `light`, which the reloaded
 *  phax.json no longer defines. */
const resumeWithoutReload = phaxStep(
  ["resume", RUN, "--yes"],
  "Resume on the run's snapshot, without reloading the configuration.",
  "none",
);
const finishDroppedOnReload = new FinishDroppedOnReloadError({
  id: "light",
  defined: ["push-only"],
  message: [
    'the run was started under finish "light", which the reloaded phax.json no longer defines (defined: push-only)',
    "  the run's configuration snapshot is unchanged",
    'help: restore finish "light" in `phax.json`, or run `phax resume refunds --yes` to resume with the run\'s snapshot',
  ].join("\n"),
  problemText: [
    'the run was started under finish "light", which the reloaded phax.json no longer defines (defined: push-only)',
    "  the run's configuration snapshot is unchanged",
  ].join("\n"),
  steps: [resumeWithoutReload],
});

const runCases: readonly RefusalCase[] = [
  ...configCases("run"),
  {
    entry: "run RunInvalidError",
    situation: "finish-undefined",
    error: causeRefusal(finishUndefined, {}),
    input: {},
    values: {},
  },
  ...[
    { situation: "invalid-config", error: configRefusal(2, invalidConfig) },
    {
      situation: "plan-lint",
      error: causeRefusal(
        new PlanValidationError({
          message: "the plan declares no gate profile",
          problemText: "the plan declares no gate profile",
          steps: [lintStep],
        }),
        { planPath: PLAN },
      ),
    },
  ].map((each) => ({
    ...each,
    entry: "run RunInvalidError",
    input: {},
    values: { path: PLAN },
  })),
  ...[
    { situation: "records-clone-missing", error: recordsRefused },
    { situation: "plan-refused", error: planRefused },
    { situation: "other", error: runError(11, "Model preflight failed") },
  ].map((each) => ({
    ...each,
    entry: "run PreflightRefusedError",
    input: {},
    values: { path: PLAN },
  })),
  ...[
    { situation: "not-approved", error: draftPlan },
    { situation: "stale", error: stalePlan },
    { situation: "retired", error: runError(12, "a retired plan") },
  ].map((each) => ({
    ...each,
    entry: "run ArtifactRefusedError",
    input: {},
    values: { path: PATH },
  })),
  ...[
    { situation: "network", error: ran(offline, noRiding, RUN_RETRY) },
    { situation: "network/records-clone-missing", error: ran(offline, ridden(offline), RUN_RETRY) },
  ].map((each) => ({
    ...each,
    entry: "run ProviderUnreachableError",
    input: {},
    values: { path: PLAN },
  })),
];

const doCases: readonly RefusalCase[] = [
  ...configCases("do"),
  {
    entry: "do RunInvalidError",
    situation: "finish-undefined",
    error: causeRefusal(finishUndefined, {}, "phax do refused: "),
    input: {},
    values: {},
  },
  {
    entry: "do RunInvalidError",
    situation: "invalid-config",
    error: configRefusal(2, invalidConfig),
    input: {},
    values: {},
  },
  ...[
    { situation: "records-clone-missing", error: recordsRefused },
    { situation: "too-wide", error: runError(11, "the task is too wide", [WRITE_PLAN_STEP]) },
    { situation: "other", error: runError(11, "a preflight refused the task") },
  ].map((each) => ({ ...each, entry: "do PreflightRefusedError", input: {}, values: {} })),
  {
    entry: "do ProviderUnreachableError",
    situation: "network",
    error: ran(offline, noRiding, RESUME_RETRY),
    input: {},
    values: runValues,
  },
];

const statusOf = (index: number, state: PhaseStatus["state"]) =>
  phaseStatus({
    phaseId: `phase-0${index + 1}`,
    phaseIndex: index,
    state,
    model: "claude-sonnet-5-5",
    effort: "low",
    branchName: `ai/${RUN}--phase-0${index + 1}`,
    base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    createdAt: "2026-10-25T00:00:00.000Z",
    updatedAt: "2026-10-25T00:00:00.000Z",
  });

const failedRun = inspectResumeFromInfo(
  {
    namespace: "acme",
    shortName: RUN,
    runId: "refunds-2026-10-25",
    runState: "failed",
    branch: `ai/${RUN}`,
    runTitle: undefined,
    finalPhaseBranch: Result.getOrThrow(decodeBranchName(`ai/${RUN}--${PHASE}`)),
    stateRoot: "/state",
    runPath: "/state/runs/acme.refunds",
    finalPhaseId: PHASE,
    finalPhaseTitle: "Refunds",
    worktreePath: "/state/worktrees/refunds",
    claudeSessionId: undefined,
    gateProfileId: undefined,
    phaseStatuses: [statusOf(1, "failed")],
    planPhases: [],
    updatedAt: "2026-10-25T00:00:00.000Z",
    stoppedReason: undefined,
    lastError: "the run failed",
  },
  { hold: { selection: "none" }, owedHandoffs: new Set(), presentWorktrees: new Set() },
);

const resumeCases: readonly RefusalCase[] = [
  ...[
    { situation: "planned-no-change", error: plannedNoChange },
    { situation: "phax-context", error: phaxContextRefused },
    {
      situation: "run-failed",
      error: causeRefusal(new ResumeRefusedError(Result.getOrThrow(Result.flip(failedRun))), {}),
    },
    { situation: "invalid-config", error: configRefusal(1, invalidConfig) },
    { situation: "other", error: runError(1, "phax resume failed: a cause") },
  ].map((each) => ({ ...each, entry: "resume RunFailedError", input: {}, values: runValues })),
  ...configCases("resume"),
  {
    entry: "resume RunInvalidError",
    situation: "older-snapshot",
    error: causeRefusal(
      new ConfigSnapshotUnreadableError({
        path: "/state/runs/acme.refunds/config-snapshot.json",
        ...olderSnapshotRefusal(
          new ConfigSnapshotOlderLayersError({
            layers: [
              { kind: "project", source: "/repo/phax.json", reason: "an integer `version`" },
            ],
          }),
          "/state/runs/acme.refunds/config-snapshot.json",
          RUN,
        ),
      }),
      {},
      "",
      2,
    ),
    input: {},
    values: runValues,
  },
  {
    entry: "resume RunInvalidError",
    situation: "finish-dropped",
    error: causeRefusal(finishDroppedOnReload, {}, "", 2),
    input: {},
    values: runValues,
  },
  ...[
    { situation: "records-clone-missing", error: recordsRefused },
    { situation: "plan-refused", error: planRefused },
    { situation: "other", error: runError(11, "Model preflight failed") },
  ].map((each) => ({
    ...each,
    entry: "resume PreflightRefusedError",
    input: {},
    values: { path: PLAN },
  })),
  {
    entry: "resume ProviderUnreachableError",
    situation: "network",
    error: ran(offline, noRiding, RESUME_RETRY),
    input: {},
    values: runValues,
  },
];

// ── reset-phase ─────────────────────────────────────────────────────────────

const target = { qualifiedName: "acme.refunds", crossProject: false };

const planPhase = (id: string, acceptance: PhaxPlanPhase["acceptance"]) => ({
  id,
  title: `Made-up ${id}`,
  model: "claude-opus-5-5",
  effort: "high" as const,
  planMarkdownAnchor: `#${id}`,
  plannedFilesToCreate: [],
  plannedFilesToEdit: [],
  optionalFilesToEdit: [],
  mode: "headless" as const,
  acceptance,
  commit: { subject: `feat: ${id}`, body: "Made up." },
});

const ACCEPTANCE_PAIR = [
  planPhase("phase-01", { passedBy: "phase-02", files: ["tests/refunds.test.ts"] }),
  planPhase("phase-02", null),
];

/** reset-phase's failure for the refusal of resetting the first of `statuses`. */
function resetRefused(
  statuses: readonly PhaseStatus[],
  rest: Partial<ResetRefusalInput> = {},
): object {
  const [first] = statuses;
  if (first === undefined) throw new Error("expected a phase");
  const refusal = resetPhaseRefusal({
    shortName: RUN,
    runState: "failed",
    target: first,
    phaseStatuses: statuses,
    planPhases: undefined,
    state: () => ({ run: "failed", cause: "unknown" }),
    event: {
      type: "PhaseResetRequested",
      eventId: "00000000-0000-4000-8000-000000000000",
      occurredAt: "2026-10-25T00:00:00.000Z",
      run: Result.getOrThrow(decodeRunId("refunds-2026-10-25")),
      phaseId: Result.getOrThrow(decodePhaseId(first.phaseId)),
    },
    ...rest,
  });
  if (refusal === null) throw new Error("expected a refusal");
  return resetFailed(new ResetPhaseError(refusal), target, RUN);
}

const resetCases: readonly RefusalCase[] = [
  ...[
    { situation: "older-config", error: resetConfigRefused(olderConfig) },
    { situation: "invalid-config", error: resetConfigRefused(invalidConfig) },
  ].map((each) => ({ ...each, entry: "reset-phase ResetPhaseConfigError", values: {} })),
  ...[
    {
      situation: "earlier-than-stop",
      error: resetRefused([statusOf(0, "committed"), statusOf(1, "awaiting_review")], {
        runState: "awaiting_review",
      }),
      values: { run: RUN, first: PHASE },
    },
    {
      situation: "skip-acceptance",
      error: resetRefused([statusOf(0, "committed"), statusOf(1, "failed")], {
        planPhases: ACCEPTANCE_PAIR,
      }),
      values: { run: RUN, passing: PHASE },
    },
    {
      situation: "later-started",
      error: resetRefused([statusOf(0, "skipped"), statusOf(1, "failed")]),
      values: { run: RUN, first: PHASE },
    },
    {
      situation: "other",
      error: resetFailed(
        new ResetPhaseError({ reason: "run_not_found", message: "the run is not found" }),
        target,
        RUN,
      ),
      values: {},
    },
  ].map((each) => ({ ...each, entry: "reset-phase ResetPhaseFailedError" })),
].map((each) => ({ ...each, input: {} }));

// ── The findings and the reviews ─────────────────────────────────────────────

const SHA = "9f8e7d6c5b4a39281706f5e4d3c2b1a098765432";
const REASON = "the second check guards it";
const TASK_FILE = "docs/briefs/refunds.md";

const findingValues = { run: RUN, finding: "F1", sha: SHA, reason: REASON, file: TASK_FILE };

const noFinding = unknownFindings(RUN, RUN, ["F9"]);

/** The refusal of a commit phax does not find, which asks for the one that carries the fix. */
const nameTheCommit = {
  message: "the commit is not found",
  problem: "the commit is not found",
  next: [fixCommitStep(RUN, ["F1"], NAME_THE_COMMIT)],
};

const notRecorded = (again: RunnableStep): object =>
  fatesNotRecorded({
    lines: ["✗ not recorded: F1"],
    commit: null,
    recorded: [],
    unrecorded: ["F1"],
    again,
    followUps: [],
  });

/** What `fate` commands meet when the records of the run's project cannot be reached. */
const recordsUnavailable = (records: Parameters<typeof fateRecordDestination>[0]): object =>
  Effect.runSync(
    fateRecordDestination(records).pipe(Effect.flip, Effect.provide(makeFakeFileSystem().layer)),
  );

const findingCases: readonly RefusalCase[] = [
  { entry: "shared#finding-config", situation: "older-config", error: olderConfig },
  { entry: "shared#finding-config", situation: "invalid-config", error: invalidConfig },
  {
    entry: "shared#finding-records-unavailable",
    situation: "clone-missing",
    error: recordsUnavailable({
      kind: "project",
      records: {
        enabled: true,
        transcript: false,
        autoPush: false,
        destination: { kind: "repo", remote: "git@example.com:acme/records.git" },
      },
      repoRoot: "/repo",
      recordsClonePath: "/state/records/acme",
      publishRemote: "origin",
      push: null,
    }),
  },
  {
    entry: "shared#finding-records-unavailable",
    situation: "project-unresolved",
    error: recordsUnavailable({ kind: "unresolved", reason: "the project is not found" }),
  },
  {
    entry: "shared#finding-settle-refused",
    situation: "unknown-finding",
    error: settleRefused(noFinding),
  },
  {
    entry: "shared#finding-settle-refused",
    situation: "other",
    error: settleRefused("only an operator dismisses a finding"),
  },
  {
    entry: "shared#finding-pull-request",
    situation: "any",
    error: new FindingPullRequestNotUpdatedError({
      message: "✗ pull request not updated",
      next: [findingPostStep(RUN, ["F1"])],
      pullRequest: "https://github.com/acme/refunds/pull/1",
      commit: null,
      recorded: ["F1"],
      pushed: false,
      posted: [],
      unposted: ["F1"],
      retry: `phax finding post ${RUN} F1`,
    }),
  },
  {
    entry: "finding fix FindingFixRefusedError",
    situation: "unknown-finding",
    error: fixRefused(noFinding),
  },
  {
    entry: "finding fix FindingFixRefusedError",
    situation: "commit-not-found",
    error: fixRefused(nameTheCommit),
  },
  {
    entry: "finding fix FindingFixRefusedError",
    situation: "other",
    error: fixRefused(NO_FINDING_NAMED),
  },
  {
    entry: "finding fix FindingFateNotRecordedError",
    situation: "any",
    error: notRecorded(fixAgainStep(RUN, ["F1"], SHA, "operator")),
  },
  {
    entry: "finding dismiss FindingFateNotRecordedError",
    situation: "any",
    error: notRecorded(
      settleAgainStep(RUN, ["F1"], { verb: "dismiss", why: REASON, by: "operator" }),
    ),
  },
  {
    entry: "finding defer FindingFateNotRecordedError",
    situation: "any",
    error: notRecorded(
      settleAgainStep(RUN, ["F1"], {
        verb: "defer",
        to: TASK_FILE,
        why: REASON,
        by: "operator",
      }),
    ),
  },
  {
    entry: "finding post FindingPostRefusedError",
    situation: "unknown-finding",
    error: postRefused(noFinding),
  },
  {
    entry: "finding post FindingPostRefusedError",
    situation: "fix-not-on-base",
    error: postRefused(nameTheCommit),
  },
  {
    entry: "finding post FindingPostRefusedError",
    situation: "other",
    error: postRefused("F1 is open: it has no fate to post"),
  },
].map((each) => ({ ...each, input: {}, values: findingValues }));

/** The failures of a review command that `review` names. */
const reviewFailures = (
  command: "review-code" | "review-compliance",
  review: "code-review" | "compliance-review",
): readonly Pick<RefusalCase, "entry" | "situation" | "error">[] => [
  {
    entry: `${command} ReviewFailedError`,
    situation: "failed",
    error: reviewFailed(target, "the review failed", reviewAgainStep(review, RUN)),
  },
  {
    entry: `${command} ReviewFailedError`,
    situation: "obsolete-providers",
    error: routingUnread(
      target,
      new ObsoleteProviderFileError({
        problem: "providers.json holds a field phax no longer reads",
        path: "/home/ada/.phax/providers.json",
      }),
    ),
  },
  {
    entry: `${command} ReviewFailedError`,
    situation: "other",
    error: reviewFailed(target, "the review failed with an unexpected error"),
  },
  {
    entry: `${command} ReviewProviderUnreachableError`,
    situation: "network",
    error: reviewSessionFailed(target, failedSession("network"), reviewWords(review, RUN)),
  },
];

const reviewCases: readonly RefusalCase[] = [
  {
    entry: "shared#review-config",
    situation: "older-config",
    error: reviewConfigRefused(olderConfig),
  },
  {
    entry: "shared#review-config",
    situation: "invalid-config",
    error: reviewConfigRefused(invalidConfig),
  },
  ...reviewFailures("review-compliance", "compliance-review"),
  ...reviewFailures("review-code", "code-review"),
  {
    entry: "publish-pr ReviewFailedError",
    situation: "failed",
    error: reviewFailed(target, "the publication failed", publishAgainStep(RUN)),
  },
  {
    entry: "publish-pr ReviewFailedError",
    situation: "other",
    error: reviewFailed(target, "the publication failed with an unexpected error"),
  },
].map((each) => ({ ...each, input: {}, values: { run: RUN } }));

// ── The plans, records, setup and agent commands ───────────────────────────

const olderStamp = new OlderStampConfigError({
  message: "/repo/phax.json: phax.json stamped 0.48.0 has a `do` key\nhelp: restamp it",
  path: "/repo/phax.json",
});

const obsoleteProviders = new ObsoleteProviderFileError({
  problem: "providers.json holds a field phax no longer reads",
  path: "/home/ada/.phax/providers.json",
});

const badRouting = new ConfigValidationError({ message: "model-routing.json does not decode" });

const overview = (kind: "unreadable" | "unparsable" | "invalid-artifact"): object => {
  const line = `${PATH}: cannot be shown`;
  return overviewFailed(
    kind === "unparsable" ? { kind, line, problem: "it does not parse" } : { kind, line },
  );
};

/** Each configuration failure under its situation id, as one entry's cases. */
const configured = (
  entry: string,
  errorOf: (failure: ConfigValidationError) => object,
  situations: readonly (readonly [string, ConfigValidationError])[],
): readonly RefusalCase[] =>
  situations.map(([situation, failure]) => ({
    entry,
    situation,
    error: errorOf(failure),
    input: onPath,
    values: {},
  }));

const older = ["older-config", olderConfig] as const;
const stamped = ["older-stamp", olderStamp] as const;
const invalid = ["invalid-config", invalidConfig] as const;

const otherCommandCases: readonly RefusalCase[] = [
  {
    entry: "shared#invalid-config",
    situation: "older-stamp",
    error: olderStamp,
    input: onPath,
    values: {},
  },
  ...configured("shared#config-refused", (failure) => failure, [older, stamped, invalid]),
  ...configured("plans estimate EstimateConfigError", estimateConfigRefused, [older, invalid]),
  ...configured("report ReportConfigError", reportConfigRefused, [older, invalid]),
  ...configured("validate ConfigInvalidError", configInvalid, [older, stamped, invalid]),
  ...configured("shared#routing-file", (failure) => failure, [
    ["obsolete-providers", obsoleteProviders],
    ["other", badRouting],
  ]),
  ...configured("shared#agent-routing", routingRefused, [
    ["obsolete-providers", obsoleteProviders],
    ["other", badRouting],
  ]),
  ...(["unparsable", "unreadable", "invalid-artifact"] as const).map((kind): RefusalCase => ({
    entry: "plans overview PlanOverviewFailedError",
    situation: kind,
    error: overview(kind),
    input: onPath,
    values: kind === "unparsable" ? { path: PATH } : {},
  })),
  {
    entry: "plans estimate PlanUnparseableError",
    situation: "any",
    error: new PlanUnparseableError({ path: PATH, message: "the plan cannot be parsed" }),
    input: onPath,
    values: { path: PATH },
  },
  {
    entry: "records init ConfigNotFoundError",
    situation: "any",
    error: configNotFound(),
    input: { flags: {} },
    values: {},
  },
  {
    entry: "records sync RecordsSyncRefusedError",
    situation: "any",
    error: recordsSyncRefused({
      message: "the clone is not this project's",
      manual: "remove or relocate it",
      remedy: "remove or relocate it, then sync",
      reason: "local-only-history",
      path: "/state/records/acme",
      remote: "git@example.com:acme/records.git",
    }),
    input: { flags: {} },
    values: {},
  },
  {
    entry: "records sync RecordsBranchDivergedError",
    situation: "any",
    error: recordsDiverged(
      {
        reason: "diverged",
        localTip: "a1b2c3d4e5f6",
        remoteTip: "d4e5f6a1b2c3",
        localOnly: 2,
        remedy: "phax records sync --replay",
      },
      "origin",
    ),
    input: { flags: {} },
    values: {},
  },
];

// ── The session, lifecycle and handoff commands ────────────────────────────

/** The run as the caller named it, and as it resolved. */
const HELD_RUN = "plan-prune";
const resolvedRun = { qualifiedName: "acme/plan-prune", crossProject: false };

/** A configuration error of a command that declares its own tag for it, in each situation. */
const ownTagConfigCases = (
  entry: string,
  errorOf: (failure: ConfigValidationError) => object,
): readonly RefusalCase[] => configured(entry, errorOf, [older, stamped, invalid]);

const selection = (
  situation: string,
  names: readonly string[],
  flags: Readonly<Record<string, boolean>>,
): RefusalCase => ({
  entry: "prune PruneSelectionError",
  situation,
  error: pruneSelectionRefused("name runs or pass --all", names),
  input: { args: names, flags },
  values: names.length > 0 ? { run: HELD_RUN } : {},
});

const lifecycleCases: readonly RefusalCase[] = [
  {
    entry: "enter-phase HandoverFailedError",
    situation: "obsolete-providers",
    error: providersUnread(resolvedRun, obsoleteProviders),
    input: {},
    values: {},
  },
  {
    entry: "enter-phase HandoverFailedError",
    situation: "close-in-progress",
    error: closeInProgressRefused(
      resolvedRun,
      HELD_RUN,
      "a close is running",
      "a close is running",
    ),
    input: {},
    values: { run: HELD_RUN },
  },
  {
    entry: "enter-phase HandoverFailedError",
    situation: "other",
    error: failedFor(resolvedRun, "the phase is not found"),
    input: {},
    values: {},
  },
  ...ownTagConfigCases("adjust-plan HandoverRefusedError", handoverConfigRefused),
  {
    entry: "adjust-plan HandoverRefusedError",
    situation: "other",
    error: new HandoverRefusedError({ message: "Invalid --effort value", next: [] }),
    input: {},
    values: {},
  },
  {
    entry: "adjust-plan HandoverFailedError",
    situation: "not-landed",
    error: notLandedRefused(resolvedRun, HELD_RUN, "the run is stopped", "the run is stopped"),
    input: {},
    values: { run: HELD_RUN },
  },
  {
    entry: "adjust-plan HandoverFailedError",
    situation: "other",
    error: failedFor(resolvedRun, "the plan cannot be read"),
    input: {},
    values: {},
  },
  ...ownTagConfigCases("archive ArchiveConfigError", archiveConfigRefused),
  {
    entry: "archive ArchiveRefused",
    situation: "state",
    error: archiveRefused(resolvedRun, { message: "run `acme.plan-prune` is running" }),
    input: {},
    values: {},
  },
  {
    entry: "archive ArchiveRefused",
    situation: "live-fix-run",
    error: archiveRefused(resolvedRun, {
      message: "fix run `acme.fix-plan-prune-f2` targets `acme.plan-prune` and has not landed",
      fixRuns: [
        { qualifiedName: "acme.fix-plan-prune-f2", shortName: "fix-plan-prune-f2", finished: true },
      ],
    }),
    input: {},
    values: { fix: "fix-plan-prune-f2" },
  },
  {
    entry: "archive ArchiveRefused",
    situation: "unfinished-fix-run",
    error: archiveRefused(resolvedRun, {
      message: "fix run `acme.fix-plan-prune-f2` targets `acme.plan-prune` and has not landed",
      fixRuns: [
        {
          qualifiedName: "acme.fix-plan-prune-f2",
          shortName: "fix-plan-prune-f2",
          finished: false,
        },
      ],
    }),
    input: {},
    values: {},
  },
  {
    entry: "archive ArchiveFailed",
    situation: "locked",
    error: archiveFailed(resolvedRun, HELD_RUN, { _tag: "LockConflictError", message: "locked" }),
    input: {},
    values: { run: HELD_RUN },
  },
  {
    entry: "archive ArchiveFailed",
    situation: "other",
    error: archiveFailed(resolvedRun, HELD_RUN, { _tag: "GitError", message: "git failed" }),
    input: {},
    values: {},
  },
  ...ownTagConfigCases("prune PruneConfigError", pruneConfigRefused),
  selection("all-and-names", [HELD_RUN], { all: true, dryRun: true }),
  selection("all-and-names-yes", [HELD_RUN], { all: true, yes: true }),
  selection("nothing-selected", [], {}),
  selection("nothing-selected-yes", [], { yes: true }),
  {
    entry: "prune PruneRefused",
    situation: "not-archived",
    error: pruneRefused([
      {
        kind: "not-archived",
        ref: HELD_RUN,
        qualifiedName: resolvedRun.qualifiedName,
        shortName: HELD_RUN,
        state: "completed",
      },
    ]),
    input: {},
    values: { run: HELD_RUN },
  },
  {
    entry: "prune PruneRefused",
    situation: "other",
    error: pruneRefused([
      { kind: "not-found", ref: HELD_RUN, qualifiedName: resolvedRun.qualifiedName },
    ]),
    input: {},
    values: {},
  },
  {
    entry: "prune PruneLocked",
    situation: "locked",
    error: pruneLocked({
      message: "a run is locked",
      lockedRuns: [{ key: resolvedRun.qualifiedName, shortName: HELD_RUN, pid: 4242 }],
    }),
    input: {},
    values: { run: HELD_RUN },
  },
  ...ownTagConfigCases("unlock UnlockConfigError", unlockConfigRefused),
  {
    entry: "handoff justify JustifyRefusedError",
    situation: "unknown-path",
    error: justifyRefused("src/a.ts is no deviation", "src/a.ts is no deviation"),
    input: {},
    values: {},
  },
  {
    entry: "handoff justify JustifyRefusedError",
    situation: "other",
    error: justifyRefused("src/a.ts is already covered", undefined),
    input: {},
    values: {},
  },
];

export const REFUSAL_CASES: readonly RefusalCase[] = [
  ...lifecycleCases,
  ...otherCommandCases,
  ...findingCases,
  ...reviewCases,
  ...runSharedCases,
  ...runCases,
  ...doCases,
  ...resumeCases,
  ...resetCases,
  ...sharedCases,
  ...transitionCases,
  ...migrationCases,
  ...decideCases,
  ...reviseCases,
  ...newCases,
  ...networkCases,
];
