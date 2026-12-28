// One case per situation of each refusals.json entry that has steps: the error a command fails
// with in that situation, a situation without steps included, the decoded input of its call, and the value of each slot of the file's steps.
// tests/unit/nextSteps/refusalsFile.test.ts builds the steps of each case and compares them with
// the file's.
import { Effect } from "effect";
import {
  sessionRecordFollowUp,
  sessionRecordPushFollowUp,
} from "../../../src/app/recordFollowUps.js";
import { sessionCauseReport } from "../../../src/cli/commands/sessionFailureOutput.js";
import { makeArtifactDecideCommand } from "../../../src/cli/definitions/artifactDecide.js";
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
  ApprovalLedgerMigrationRequiredError,
  ArtifactArbiterRefusedError,
  ArtifactDirtyWriteSetError,
  ArtifactOpenQuestionsError,
  ConfigValidationError,
  DecideRefusedError,
  DocumentMigrationRefusedError,
  DocumentMigrationRequiredError,
  failWithFollowUps,
  type FollowUp,
  ObsoleteProviderFileError,
  OlderConfigLayersError,
  PlanLintRefusedError,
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
import type { TemplateWord } from "../../../src/domain/nextSteps/step.js";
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

export const REFUSAL_CASES: readonly RefusalCase[] = [
  ...sharedCases,
  ...transitionCases,
  ...migrationCases,
  ...decideCases,
  ...reviseCases,
  ...newCases,
  ...networkCases,
];
