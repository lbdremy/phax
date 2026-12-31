// What `phax run` and `phax resume` answer on the runner, and what they share. The answer is
// `{ qualifiedName, crossProject, outcome }`, the outcome tagged by `kind`: a dry run (run only),
// a do dry run (`phax do` only), a preview (resume without --yes), a run already in review (resume), a run that reached review,
// a stop (13) and a pause, whose code a verdict reads from it (q-run-pauses: pause-verdicts). The
// render writes today's stdout lines of each outcome and the notes today's stderr lines, so that
// without --json every line stays on today's stream. A failure before the run starts or outside a
// pause is a declared error, one tag per exit code, its text today's lines; a held run lock is a
// `LockConflictError` whose fields are exactly the run's short name and the holder's pid.
import { join } from "node:path";
import { Data, Effect, absurd } from "effect";
import * as Schema from "effect/Schema";
import { finishSettingLines, formatDryRunReport, type DryRunReport } from "../../app/dryRun.js";
import type { RunCompletionReport } from "../../app/completeRunArtifacts.js";
import {
  AgentInvocationError,
  type AwaitingReviewStopError,
  GateAttemptsExhaustedError,
  GateStepRefusedError,
  LockConflictError as DomainLockConflictError,
  PhaseHadNoChangesError,
  PhaseMadeNoPlannedChangesError,
  RateLimitError,
  type StopCloseRefusedError,
  type StopReport,
  UsageLimitError,
  type ConfigValidationError,
  AgentSessionFailedError,
  ObsoleteProviderFileError,
  PlanNotApprovedError,
  PlanStaleError,
  PlanValidationError,
  problemTextOf,
  stepsOf,
  withProblemText,
} from "../../domain/errors.js";
import { boundSource } from "../../domain/doTask/footprint.js";
import {
  type AppliedFinish,
  LEFT_OUT_LABELS,
  type LeftOutReview,
  leftOutReviews,
} from "../../domain/finish/resolveFinish.js";
import { approveSteps, planLintStep } from "../../domain/nextSteps/artifactSteps.js";
import { SETUP_PROVIDERS_STEP } from "../../domain/nextSteps/configSteps.js";
import type { ReviewFindings } from "../../domain/nextSteps/findingSteps.js";
import { commandLine, stepList } from "../../domain/nextSteps/render.js";
import { namingRunAs } from "../../domain/nextSteps/runRef.js";
import { type RunnableStep, stepRunFrom } from "../../domain/nextSteps/step.js";
import {
  acceptanceExhaustedSteps,
  type AnsweredScenario,
  beforeGateRefusedSteps,
  buildWhatsNext,
  gateRefusedSteps,
  gatesExhaustedSteps,
  handoffRefusedSteps,
  handoffTurnSteps,
  leftOutReviewSteps,
  limitSteps,
  networkSteps,
  noChangesSteps,
  noPullRequestSteps,
  openFindingsSteps,
  type ProcessPlan,
  protectedPathsSteps,
  pullRequestSteps,
  renderWhatsNext,
  type RunStates,
  runStatesOf,
  toKeepAwakePlatform,
  type WhatsNext,
} from "../../domain/whatsNext.js";
import type { OutputPort } from "../../ports/output.js";
import { DoRequestFileSchema } from "../../schemas/doRequest.js";
import { HandoffFindingsFileSchema } from "../../schemas/handoffFindings.js";
import { InteractiveSessionFileSchema } from "../../schemas/interactiveSession.js";
import { NextStep } from "../../schemas/nextStep.js";
import { PhaseHandoffFileSchema } from "../../schemas/phaseHandoff.js";
import { ProviderIdSchema } from "../../schemas/providerId.js";
import { AppliedFinishSchema } from "../../schemas/status.js";
import {
  DeclaredReviewStopFileSchema,
  HeldReviewStopFileSchema,
} from "../../schemas/reviewStop.js";
import { exitCodeForError, renderAgentInvocationError } from "../commands/runLayers.js";
import {
  handoffRefusedLines,
  handoffTurnPauseLines,
  isSessionFailureError,
  networkPauseLines,
  pausedHandoffFailure,
  pausedHandoffRefusal,
  pausedNetworkFailure,
  renderSessionFailure,
  type splitFollowUps,
} from "../commands/sessionFailureOutput.js";
import {
  configErrorSteps,
  configErrorText,
  configProblemText,
} from "../commands/reportConfigError.js";
import { renderStop, renderStopCloseRefusal } from "../commands/stopOutput.js";
import { noSteps, type RunContext } from "../commandLibrary/contract/index.js";
import { exposeMessage, problemText } from "./shared.js";

// ── Progress ────────────────────────────────────────────────────────────────────

/** The OutputPort a run's use cases write through as the run goes: a log is said (stdout at once,
 *  a note line under --json), a warning and an error are progress (stderr at once, a note line
 *  under --json). Handed to the telemetry layer, the bundled review skill's read and the
 *  stop-closed callback. */
export function outputPortOf(context: Pick<RunContext<never>, "say" | "progress">): OutputPort {
  return {
    log: (text) => Effect.runSync(context.say(text)),
    warn: (text) => Effect.runSync(context.progress(text)),
    error: (text) => Effect.runSync(context.progress(text)),
  };
}

// ── The outcome ─────────────────────────────────────────────────────────────────

const DryRunReportSchema = Schema.Struct({
  shortName: Schema.String,
  qualifiedName: Schema.String,
  branch: Schema.String,
  projectName: Schema.String,
  stateRoot: Schema.String,
  gateProfileId: Schema.String,
  securityMode: Schema.Literals(["secure", "unsafe", "isolated"]),
  setupCommands: Schema.Array(Schema.String),
  cleanupCommands: Schema.Array(Schema.String),
  gateCommands: Schema.Array(Schema.String),
  agentCommands: Schema.Array(Schema.String),
  partialPrefixes: Schema.Array(Schema.String),
  requiredCommands: Schema.Array(Schema.String),
  uncoveredRequiredCommands: Schema.Array(Schema.String),
  phases: Schema.Array(
    Schema.Struct({
      index: Schema.Number,
      id: Schema.String,
      title: Schema.String,
      model: Schema.String,
      effort: Schema.String,
      worktreePath: Schema.String,
      skillEditGrants: Schema.Array(Schema.String),
    }),
  ),
  skillEditConsentMissing: Schema.Boolean,
  runPath: Schema.String,
  providerPriorityOverride: Schema.NullOr(Schema.Array(Schema.String)),
  holdLine: Schema.String,
  holdFindings: Schema.Array(
    Schema.Struct({ phase: Schema.NullOr(Schema.String), message: Schema.String }),
  ),
  finish: AppliedFinishSchema,
});

type DryRunReportValue = typeof DryRunReportSchema.Type;

/** The dry-run report as the answer carries it: every key present, null for no override. */
export function dryRunReportValue(report: DryRunReport): DryRunReportValue {
  return {
    shortName: report.shortName,
    qualifiedName: report.qualifiedName,
    branch: report.branch,
    projectName: report.projectName,
    stateRoot: report.stateRoot,
    gateProfileId: report.gateProfileId,
    securityMode: report.securityMode,
    setupCommands: report.setupCommands,
    cleanupCommands: report.cleanupCommands,
    gateCommands: report.gateCommands,
    agentCommands: report.agentCommands,
    partialPrefixes: report.partialPrefixes,
    requiredCommands: report.requiredCommands,
    uncoveredRequiredCommands: report.uncoveredRequiredCommands,
    phases: report.phases.map((phase) => ({
      index: phase.index,
      id: phase.id,
      title: phase.title,
      model: phase.model,
      effort: phase.effort,
      worktreePath: phase.worktreePath,
      skillEditGrants: phase.skillEditGrants,
    })),
    skillEditConsentMissing: report.skillEditConsentMissing,
    runPath: report.runPath,
    providerPriorityOverride: report.providerPriorityOverride ?? null,
    holdLine: report.holdLine,
    holdFindings: report.holdFindings.map((finding) => ({
      phase: finding.phase,
      message: finding.message,
    })),
    finish: report.finish,
  };
}

function dryRunReportOf(value: DryRunReportValue): DryRunReport {
  const { providerPriorityOverride, ...rest } = value;
  return providerPriorityOverride === null ? rest : { ...rest, providerPriorityOverride };
}

const CompletionsSchema = Schema.Struct({
  transitions: Schema.Array(
    Schema.Struct({
      kind: Schema.Literals(["plan", "spec"]),
      path: Schema.String,
      commit: Schema.NullOr(Schema.Struct({ hash: Schema.String, subject: Schema.String })),
      alreadyComplete: Schema.Boolean,
    }),
  ),
  keptSpec: Schema.NullOr(
    Schema.Union([
      Schema.Struct({
        reason: Schema.Literal("blocked"),
        path: Schema.String,
        blockedBy: Schema.Array(Schema.Struct({ path: Schema.String, status: Schema.String })),
      }),
      Schema.Struct({ reason: Schema.Literal("not-completing"), path: Schema.String }),
    ]),
  ),
});

type Completions = typeof CompletionsSchema.Type;

/** The run-completion report as the answer carries it: null for an absent commit or kept spec. */
export function completionsValue(report: RunCompletionReport | undefined): Completions | null {
  if (report === undefined) return null;
  const kept = report.keptSpec;
  return {
    transitions: report.transitions.map((t) => ({
      kind: t.kind,
      path: t.path,
      commit: t.commit === undefined ? null : { hash: t.commit.hash, subject: t.commit.subject },
      alreadyComplete: t.alreadyComplete,
    })),
    keptSpec:
      kept === undefined
        ? null
        : kept.reason === "blocked"
          ? {
              reason: "blocked",
              path: kept.path,
              blockedBy: kept.blockedBy.map((b) => ({ path: b.path, status: b.status })),
            }
          : { reason: "not-completing", path: kept.path },
  };
}

// Render the run-completion report (spec 27 §6) as output lines: one line per
// completed artifact carrying its short commit hash, and — when the source spec
// stayed live — a kept line: naming the blocking plans when the chain gate kept
// it, or saying the plan does not complete it (completes-spec: false). Pure
// formatting; presence of the per-artifact commit-hash lines is normative, the
// wording is not.
function renderArtifactCompletions(report: Completions): string[] {
  const lines: string[] = [];
  for (const t of report.transitions) {
    if (t.commit !== null) {
      lines.push(`✓ completed ${t.path} — ${t.commit.hash.slice(0, 7)} (on run branch)`);
    } else if (t.alreadyComplete) {
      lines.push(`✓ completed ${t.path} — already complete`);
    }
  }
  const kept = report.keptSpec;
  if (kept?.reason === "blocked") {
    lines.push(`○ spec ${kept.path} kept: non-terminal dependent plans remain`);
    for (const blocker of kept.blockedBy) {
      lines.push(`    ${blocker.path}    ${blocker.status}`);
    }
  } else if (kept?.reason === "not-completing") {
    lines.push(`○ spec ${kept.path} kept: this plan does not complete it (completes-spec: false)`);
  }
  return lines;
}

/** A review stop as the stop report carries it: the review-stop document without `$schema`. */
const { $schema: _declaredStamp, ...declaredReviewStopFields } =
  DeclaredReviewStopFileSchema.fields;
const { $schema: _heldStamp, ...heldReviewStopFields } = HeldReviewStopFileSchema.fields;

const StopReportSchema = Schema.Union([
  Schema.Struct({
    cause: Schema.Literal("declared"),
    reviewStop: Schema.Struct(declaredReviewStopFields),
    reviewStopPath: Schema.String,
    firstReading: Schema.NullOr(Schema.String),
    firstTurnProblem: Schema.NullOr(InteractiveSessionFileSchema.fields.firstTurns.value),
    unverifiedProvider: Schema.Boolean,
    freshStartNote: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({
    cause: Schema.Literal("held"),
    reviewStop: Schema.Struct(heldReviewStopFields),
    reviewStopPath: Schema.String,
    phaseCommit: Schema.String,
    phaseCommitSubject: Schema.String,
    handoffPath: Schema.String,
    unverifiedProvider: Schema.Boolean,
    freshStartNote: Schema.NullOr(Schema.String),
  }),
]);

/** The steps an outcome suggests, the recommended one first. */
const Next = Schema.Array(NextStep);

/** Why a run paused: each a resumable state with its next steps. */
const PauseReason = Schema.Literals([
  "limit",
  "network",
  "handoff-turn",
  "handoff-refused",
  "gates-exhausted",
  "gate-refused",
  "no-changes",
  "close-refused",
]);

/** The security mode a resume preview names: a run records only `secure` or `unsafe`. */
const PreviewSecurity = Schema.Struct({
  mode: Schema.Literals(["secure", "unsafe"]),
  source: Schema.Literals(["flag", "config"]),
});

/** The provider priority a resume preview names. */
const PreviewPriority = Schema.Struct({
  providers: Schema.NonEmptyArray(ProviderIdSchema),
  source: Schema.Literals(["flag", "model-routing"]),
});

/** What `phax do --dry-run` reports: the run a task would be, resolved, with nothing created. */
const DoDryRunReportSchema = Schema.Struct({
  qualifiedName: Schema.String,
  input: DoRequestFileSchema.fields.input,
  title: Schema.String,
  gateProfile: Schema.Struct({
    id: Schema.String,
    steps: Schema.Array(
      Schema.Struct({
        command: Schema.String,
        firing: Schema.Literals(["every-phase", "terminal"]),
      }),
    ),
  }),
  files: Schema.Struct({
    create: Schema.Array(Schema.String),
    edit: Schema.Array(Schema.String),
    optional: Schema.Array(Schema.String),
  }),
  /** The task's file count against the bound, and where the bound is set. */
  bound: Schema.Struct({
    count: Schema.Number,
    max: Schema.Number,
    source: Schema.Literals(["phax.json do.maxFiles", "default"]),
  }),
  model: DoRequestFileSchema.fields.model,
  effort: DoRequestFileSchema.fields.effort,
  modelSource: DoRequestFileSchema.fields.modelSource,
  effortSource: DoRequestFileSchema.fields.effortSource,
  security: PreviewSecurity,
  providerPriority: PreviewPriority,
  /** Who asks: the do-request requester, or unresolved when a dry run has no terminal and no
   *  `--by`. */
  requester: Schema.Union([
    DoRequestFileSchema.fields.requester,
    Schema.Struct({ kind: Schema.Literal("unresolved") }),
  ]),
  /** The reviews and the publication the run would apply after the gate, each with its source. */
  finish: AppliedFinishSchema,
});

type DoDryRunReport = typeof DoDryRunReportSchema.Type;

const Outcome = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("dry-run"), report: DryRunReportSchema, next: Next }),
  Schema.Struct({ kind: Schema.Literal("do-dry-run"), report: DoDryRunReportSchema, next: Next }),
  Schema.Struct({
    kind: Schema.Literal("preview"),
    fromState: Schema.String,
    nextPhaseId: Schema.String,
    nextPhaseIndex: Schema.Number,
    skippedPhaseIds: Schema.Array(Schema.String),
    owedStep: Schema.Literals(["none", "handoff", "post-handoff"]),
    skipAcceptance: Schema.Boolean,
    /** The security mode the resume runs with: the one the run recorded, with its source. */
    security: PreviewSecurity,
    /** The provider priority the resume routes by: the recorded one, or the one its
     *  `--provider-priority` replaces it with (source `flag`). */
    providerPriority: PreviewPriority,
    next: Next,
  }),
  Schema.Struct({
    kind: Schema.Literal("already-in-review"),
    /** The resume's refusal, as a person reads it. */
    message: Schema.String,
    phaseCount: Schema.Number,
    pullRequest: Schema.NullOr(Schema.String),
    next: Next,
  }),
  Schema.Struct({
    kind: Schema.Literal("review_open"),
    phaseCount: Schema.Number,
    pullRequest: Schema.NullOr(Schema.String),
    completions: Schema.NullOr(CompletionsSchema),
    finalReport: Schema.String,
    /** The reviews and the publication the run applied after the gate, each with its source, and
     *  the steps its finish left out. */
    finish: AppliedFinishSchema,
    next: Next,
    /** The plan's path in its process repository, present only for a linked run: completing it
     *  stays the operator's, from there. */
    processPlanPath: Schema.optionalKey(Schema.String),
    /** The phase's accepted handoff document, present exactly for a do run. */
    handoff: Schema.optionalKey(PhaseHandoffFileSchema),
    /** The gaps that handoff left, `[]` when none, present exactly for a do run. */
    handoffGaps: Schema.optionalKey(Schema.Array(HandoffFindingsFileSchema.fields.findings.value)),
  }),
  Schema.Struct({ kind: Schema.Literal("stopped"), report: StopReportSchema, next: Next }),
  Schema.Struct({
    kind: Schema.Literal("paused"),
    reason: PauseReason,
    phase: Schema.NullOr(Schema.String),
    next: Next,
    resumeInstructions: Schema.NullOr(Schema.String),
    resetAt: Schema.NullOr(Schema.String),
    /** The code the call exits with: a verdict read from the pause. */
    exit: Schema.Number,
    /** The lines a person reads on stderr, today's text of the pause. */
    lines: Schema.Array(Schema.String),
  }),
]);

/** What run and resume answer. */
export const RunAnswer = Schema.Struct({
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
  outcome: Outcome,
});

export type RunAnswer = typeof RunAnswer.Type;
type Outcome = RunAnswer["outcome"];
export type PausedOutcome = Extract<Outcome, { readonly kind: "paused" }>;

// ── The states of the answers ───────────────────────────────────────────────────

/** The pauses run, resume and do all answer, as each declares them, in the coverage file's order. */
export const pausedStates = [
  ["paused:limit", limitSteps],
  ["paused:network", networkSteps],
  ["paused:handoff-turn", handoffTurnSteps],
  ["paused:handoff-refused", handoffRefusedSteps],
  ["paused:gates-exhausted/configured", gatesExhaustedSteps],
  ["paused:gates-exhausted/acceptance", acceptanceExhaustedSteps],
  ["paused:gates-exhausted/protected-paths", protectedPathsSteps],
  ["paused:gate-refused/configured", gateRefusedSteps],
  ["paused:gate-refused/before-gate", beforeGateRefusedSteps],
  ["paused:no-changes", noChangesSteps],
] as const;

/** The run in review that run, resume and do all answer, as each declares it. */
export const reviewStates = [
  ["review_open/findings", openFindingsSteps],
  ["review_open/no-pull-request", noPullRequestSteps],
  ["review_open/pull-request", pullRequestSteps],
] as const;

/** The reviews a run's finish left out, which run, resume and do declare after `reviewStates`. */
export const leftOutState = ["review_open/left-out", leftOutReviewSteps] as const;

/** The steps of the states an answer reports, built through the command's own `answers`. */
type StepsOf<States> = (states: States) => ReadonlyArray<NextStep>;

/** The stop as the answer carries it, with its steps. */
export function stoppedOutcome(
  err: AwaitingReviewStopError,
  next: ReadonlyArray<NextStep>,
): Outcome {
  return { kind: "stopped", report: err.report as typeof StopReportSchema.Type, next };
}

/** A run in review as every surface reads it. */
const inReview = (run: {
  readonly shortName: string;
  readonly phaseCount: number;
  readonly pullRequest: string | null;
  readonly processPlan?: ProcessPlan | undefined;
  readonly findings?: ReviewFindings | undefined;
  readonly leftOutReviews?: readonly LeftOutReview[] | undefined;
}) =>
  ({
    kind: "review_open",
    shortName: run.shortName,
    phaseCount: run.phaseCount,
    findings: run.findings,
    prUrl: run.pullRequest ?? undefined,
    processPlan: run.processPlan,
    leftOutReviews: run.leftOutReviews,
  }) satisfies AnsweredScenario;

type ReviewOutcome = Extract<Outcome, { readonly kind: "review_open" }>;
type AlreadyInReviewOutcome = Extract<Outcome, { readonly kind: "already-in-review" }>;

/** What a run in review waits for, besides its pull request. */
interface ReviewWaits {
  /** The code-review findings that are open, whose steps come first. */
  readonly findings?: ReviewFindings | undefined;
  /** The plan of a linked run, still to complete in its own repository. */
  readonly processPlan?: ProcessPlan | undefined;
  /** The reviews the finish left out that have not run since, for a run already in review; a run
   *  that reaches review reads them from the finish of its outcome. */
  readonly leftOutReviews?: readonly LeftOutReview[] | undefined;
}

/** The outcome of the run that reached review, with its steps, which name it `runRef`. */
export const reviewOutcome = (
  runRef: string,
  fields: Omit<ReviewOutcome, "kind" | "next" | "processPlanPath">,
  waits: ReviewWaits,
  steps: StepsOf<RunStates>,
): ReviewOutcome => ({
  kind: "review_open",
  ...fields,
  ...(waits.processPlan === undefined ? {} : { processPlanPath: waits.processPlan.path }),
  next: steps(
    runStatesOf(
      inReview({
        shortName: runRef,
        ...fields,
        ...waits,
        leftOutReviews: leftOutReviews(fields.finish.leftOut),
      }),
    ),
  ),
});

/** The states of a run in review under the ids of a resume that finds it already there. */
const alreadyInReview = (states: RunStates) => ({
  "already-in-review/findings": states["review_open/findings"],
  "already-in-review/no-pull-request": states["review_open/no-pull-request"],
  "already-in-review/pull-request": states["review_open/pull-request"],
  "already-in-review/left-out": states["review_open/left-out"],
  "already-in-review/process-plan": states["review_open/process-plan"],
});

/** The outcome of a resume of the run `runRef` when it is already in review, with its steps. */
export const alreadyInReviewOutcome = (
  runRef: string,
  fields: Omit<AlreadyInReviewOutcome, "kind" | "next">,
  waits: ReviewWaits,
  steps: StepsOf<ReturnType<typeof alreadyInReview>>,
): AlreadyInReviewOutcome => ({
  kind: "already-in-review",
  ...fields,
  next: steps(alreadyInReview(runStatesOf(inReview({ shortName: runRef, ...fields, ...waits })))),
});

// ── Render, notes, verdicts ─────────────────────────────────────────────────────

/** The run's short name: a qualified name is `<namespace>.<short-name>`, and a short name holds
 *  no dot. */
const shortNameOf = (qualifiedName: string): string =>
  qualifiedName.slice(qualifiedName.lastIndexOf(".") + 1);

/** What a linked run prints at review: the plan lives in the process repository, where the
 *  operator completes it. */
function processPlanLines(processPlanPath: string): ReadonlyArray<string> {
  return [
    "The plan lives in the process repository: once merged, run there",
    `  ${commandLine(["phax", "artifact", "complete", processPlanPath])}`,
  ];
}

const DO_INPUT_LABELS: Readonly<Record<DoDryRunReport["input"], string>> = {
  "task-file": "from a task file",
  "task-stdin": "from stdin",
  arguments: "from the arguments",
  fixes: "from the findings named by --fixes",
};

const listOrNone = (paths: ReadonlyArray<string>): string =>
  paths.length === 0 ? "none" : paths.join(", ");

/** The requester as a do dry run names it. */
function requesterLine(requester: DoDryRunReport["requester"]): string {
  switch (requester.kind) {
    case "operator":
      return `operator (${requester.name})`;
    case "machine":
      return `machine:${requester.grant}`;
    case "unresolved":
      return "unresolved: --by operator or --by machine:<grant> is required without a terminal";
    default:
      return absurd(requester);
  }
}

/** Where a do dry run's model or effort came from, as its line says it. */
const sourceOf = (source: "task" | "catalog"): string =>
  source === "task" ? "from the task" : "routing catalog default";

/** The do dry run's lines: the run it would be, its gate, its finish and the settings it applies,
 *  its files against the bound, its model and effort, its security mode, its provider priority and
 *  its requester. */
function doDryRunLines(report: DoDryRunReport): ReadonlyArray<string> {
  const firing = (kind: "every-phase" | "terminal", label: string): string[] => {
    const commands = report.gateProfile.steps
      .filter((step) => step.firing === kind)
      .map((step) => step.command);
    return commands.length === 0 ? [] : [`${commands.join(", ")} (${label})`];
  };
  const steps = [...firing("every-phase", "every phase"), ...firing("terminal", "terminal")];
  const { files, bound } = report;
  const securitySource =
    report.security.source === "flag" ? "from --security" : "from phax.json security.profile";
  const prioritySource =
    report.providerPriority.source === "flag"
      ? "from --provider-priority"
      : "from model-routing.json";
  return [
    `Would run: ${report.qualifiedName} (phax do, 1 phase, ${DO_INPUT_LABELS[report.input]})`,
    `task: ${report.title}`,
    `gate ${report.gateProfile.id}: ${steps.length === 0 ? "no steps" : steps.join(" · ")}`,
    `finish: ${report.finish.id ?? "none"}`,
    ...finishSettingLines(report.finish).map((line) => `  ${line}`),
    `files: create ${listOrNone(files.create)} · edit ${listOrNone(files.edit)} · optional ${listOrNone(files.optional)} (${bound.count} of ${bound.max} allowed, ${boundSource(bound)})`,
    `model: ${report.model} (${sourceOf(report.modelSource)}) · effort: ${report.effort} (${sourceOf(report.effortSource)})`,
    `security: ${report.security.mode} (${securitySource})`,
    `provider priority: ${report.providerPriority.providers.join(" → ")} (${prioritySource})`,
    `requester: ${requesterLine(report.requester)}`,
  ];
}

/** The steps of a preview, after a blank line; none for a preview that shows a problem. */
const previewSteps = (next: ReadonlyArray<NextStep>): ReadonlyArray<string> =>
  next.length === 0 ? [] : ["", stepList(next)];

/** Today's stdout lines of an outcome, each as the command logged it: the dry-run report whole,
 *  every other line one by one, a preview's steps last. `headline` writes run's `reached review`
 *  line. */
function outcomeSections(value: RunAnswer, headline: boolean): ReadonlyArray<string> {
  const { outcome } = value;
  switch (outcome.kind) {
    case "dry-run":
      return [formatDryRunReport(dryRunReportOf(outcome.report)), ...previewSteps(outcome.next)];
    case "do-dry-run":
      return [...doDryRunLines(outcome.report), ...previewSteps(outcome.next)];
    case "review_open":
      return [
        ...(headline
          ? [
              `Run "${value.qualifiedName}" reached review — ${outcome.phaseCount} phase(s) complete.`,
            ]
          : []),
        ...(outcome.completions === null ? [] : renderArtifactCompletions(outcome.completions)),
        ...(outcome.processPlanPath === undefined ? [] : processPlanLines(outcome.processPlanPath)),
        `See ${outcome.finalReport} for details.`,
      ];
    case "stopped":
      return renderStop(outcome.report as StopReport, outcome.next);
    // Its lines were said before the answer.
    case "preview":
      return previewSteps(outcome.next);
    case "already-in-review":
    case "paused":
      return [];
    default:
      return absurd(outcome);
  }
}

/** The render of run (`headline`) or resume: today's stdout lines, empty when there are none. */
export function renderOutcome(headline: boolean): (value: RunAnswer) => string {
  return (value) => outcomeSections(value, headline).join("\n");
}

/** The what's-next text of a run in review, its steps those the outcome carries. */
const reviewText = (value: RunAnswer, outcome: ReviewOutcome | AlreadyInReviewOutcome): string =>
  renderWhatsNext({
    ...buildWhatsNext(
      inReview({ shortName: shortNameOf(value.qualifiedName), ...outcome }),
      new Date(),
    ),
    steps: outcome.next,
  });

/** The finish of a run in review and the steps it left out, before its what's-next; none for a run
 *  without a finish. */
function inReviewFinishLines(run: string, finish: AppliedFinish): ReadonlyArray<string> {
  if (finish.id === null) return [];
  const labels = finish.leftOut.map((step) => LEFT_OUT_LABELS[step]);
  return [
    `In review: ${run} (finish ${finish.id})`,
    ...(labels.length === 0 ? [] : [`  left out by the finish: ${labels.join(" · ")}`]),
  ];
}

/** Today's stderr lines of an outcome: the what's-next of a run in review, the refusal of one
 *  already there, a pause's lines. */
export function outcomeNotes(value: RunAnswer): string {
  const { outcome } = value;
  switch (outcome.kind) {
    case "review_open":
      return [
        ...inReviewFinishLines(value.qualifiedName, outcome.finish),
        reviewText(value, outcome),
      ].join("\n");
    case "already-in-review":
      return [outcome.message, reviewText(value, outcome)].join("\n");
    case "paused":
      return outcome.lines.join("\n");
    case "dry-run":
    case "do-dry-run":
    case "preview":
    case "stopped":
      return "";
    default:
      return absurd(outcome);
  }
}

const pausedWith =
  (code: number) =>
  (value: RunAnswer): boolean =>
    value.outcome.kind === "paused" && value.outcome.exit === code;

/** The codes run and resume answer with: a stop's 13, and each pause's own. */
export const runVerdicts = {
  1: pausedWith(1),
  4: pausedWith(4),
  5: pausedWith(5),
  8: pausedWith(8),
  9: pausedWith(9),
  13: (value: RunAnswer): boolean => value.outcome.kind === "stopped",
  14: pausedWith(14),
} as const;

// ── Pauses ──────────────────────────────────────────────────────────────────────

interface PauseContext {
  readonly qualifiedName: string;
  /** The run as its steps name it: a qualified name finds a run of another project, where the short
   *  name alone does not. */
  readonly runRef: string;
  /** The run folder: resume-instructions.md is written there. */
  readonly runFolder: string;
  /** `paused again` on resume, `paused` on run. */
  readonly limitVerb: string;
  /** Builds the steps through the command's own `answers`. */
  readonly steps: StepsOf<RunStates>;
}

/** What follows a pause, its steps built through the command's own `answers`. */
const pauseNext = (ctx: PauseContext, scenario: AnsweredScenario): WhatsNext => ({
  ...buildWhatsNext(scenario, new Date()),
  steps: ctx.steps(runStatesOf(scenario)),
});

const instructionsPath = (ctx: Pick<PauseContext, "runFolder">): string =>
  join(ctx.runFolder, "resume-instructions.md");

function paused(
  err: unknown,
  fields: {
    readonly reason: PausedOutcome["reason"];
    readonly phase: string | undefined;
    readonly next: PausedOutcome["next"];
    readonly resetAt: string | null;
    readonly resumeInstructions: string | null;
    readonly lines: ReadonlyArray<string>;
  },
): PausedOutcome {
  return {
    kind: "paused",
    reason: fields.reason,
    phase: fields.phase ?? null,
    next: fields.next,
    resumeInstructions: fields.resumeInstructions,
    resetAt: fields.resetAt,
    exit: exitCodeForError(err),
    lines: [...fields.lines],
  };
}

/** A pause that wrote resume-instructions.md: `lines`, the scenario's steps, where the
 *  instructions are, then `more`. */
function pausedWithInstructions(
  err: unknown,
  ctx: PauseContext,
  pause: {
    readonly reason: PausedOutcome["reason"];
    readonly phase: string | undefined;
    readonly resetAt?: string | null | undefined;
    readonly scenario: AnsweredScenario;
    readonly lines: ReadonlyArray<string>;
    readonly more?: ReadonlyArray<string>;
  },
): PausedOutcome {
  const instructions = instructionsPath(ctx);
  const whatsNext = pauseNext(ctx, pause.scenario);
  return paused(err, {
    reason: pause.reason,
    phase: pause.phase,
    next: whatsNext.steps,
    resetAt: pause.resetAt ?? null,
    resumeInstructions: instructions,
    lines: [
      ...pause.lines,
      renderWhatsNext(whatsNext),
      `See ${instructions} for details.`,
      ...(pause.more ?? []),
    ],
  });
}

/** The pause a run's failure is, with its steps and its stderr lines, or null for a failure that
 *  is not one. */
export function pauseOf(err: unknown, ctx: PauseContext): PausedOutcome | null {
  const { qualifiedName, runRef } = ctx;
  if (err instanceof RateLimitError || err instanceof UsageLimitError) {
    return pausedWithInstructions(err, ctx, {
      reason: "limit",
      phase: err.phaseId,
      resetAt: err.resetAt,
      scenario: {
        kind: "limit",
        shortName: runRef,
        resetAt: err.resetAt,
        phaseId: err.phaseId,
        platform: toKeepAwakePlatform(process.platform),
      },
      lines: [`run \`${qualifiedName}\` ${ctx.limitVerb}: ${err.message}`],
      more: renderSessionFailure(err, null).slice(1),
    });
  }
  const offline = pausedNetworkFailure(err);
  if (offline !== null) {
    const instructions = instructionsPath(ctx);
    const { phaseId } = offline;
    const whatsNext = pauseNext(ctx, { kind: "network", shortName: runRef, phaseId });
    return paused(err, {
      reason: "network",
      phase: phaseId,
      next: whatsNext.steps,
      resetAt: null,
      resumeInstructions: instructions,
      lines: networkPauseLines(offline, whatsNext, instructions),
    });
  }
  const handoffTurn = pausedHandoffFailure(err);
  if (handoffTurn !== null) {
    const { phaseId } = handoffTurn;
    const whatsNext = pauseNext(ctx, { kind: "handoff_turn", shortName: runRef, phaseId });
    return paused(err, {
      reason: "handoff-turn",
      phase: phaseId,
      next: whatsNext.steps,
      resetAt: null,
      resumeInstructions: null,
      lines: handoffTurnPauseLines(handoffTurn, whatsNext),
    });
  }
  const handoffRefusal = pausedHandoffRefusal(err);
  if (handoffRefusal !== null) {
    const { phaseId } = handoffRefusal;
    const whatsNext = pauseNext(ctx, { kind: "handoff_refused", shortName: runRef, phaseId });
    return paused(err, {
      reason: "handoff-refused",
      phase: phaseId,
      next: whatsNext.steps,
      resetAt: null,
      resumeInstructions: null,
      lines: handoffRefusedLines(handoffRefusal, whatsNext),
    });
  }
  if (err instanceof GateAttemptsExhaustedError) {
    return pausedWithInstructions(err, ctx, {
      reason: "gates-exhausted",
      phase: err.phaseId,
      scenario: {
        kind: "gates_exhausted",
        shortName: runRef,
        phaseId: err.phaseId,
        failedStep: err.failure.failedStep,
        protectedChanges: err.failure.protectedChanges,
        lastFixTranscript: err.lastFixTranscript,
      },
      lines: [`run \`${qualifiedName}\` paused: ${err.message}`],
    });
  }
  if (err instanceof GateStepRefusedError) {
    return pausedWithInstructions(err, ctx, {
      reason: "gate-refused",
      phase: err.phaseId,
      scenario: {
        kind: "gate_refused",
        shortName: runRef,
        phaseId: err.phaseId,
        failedStep: err.failedStep,
        protectedChanges: err.protectedChanges,
        command: err.command,
        reason: err.reason,
        remedy: err.remedy,
      },
      lines: [
        err.failedStep === "before-gate"
          ? `run \`${qualifiedName}\` paused, because phax refused a before-gate step`
          : `run \`${qualifiedName}\` paused, because a gate step refused to run`,
      ],
    });
  }
  if (err instanceof PhaseHadNoChangesError) {
    return pausedWithInstructions(err, ctx, {
      reason: "no-changes",
      phase: err.phaseId,
      scenario: { kind: "phase_no_changes", shortName: runRef, phaseId: err.phaseId },
      lines: [
        `run \`${qualifiedName}\` paused, because phase \`${err.phaseId}\` produced no changes`,
      ],
    });
  }
  return null;
}

/** How many planned files the failure's `planned:` line names before it counts the rest. */
const PLANNED_FILES_SHOWN = 2;

/**
 * The error of a run failed because a phase planned file changes and made
 * none (exit 1), or null for any other failure: the failure, the first planned
 * files with a count of the rest, the reset-then-resume recovery and where the
 * resume instructions are, then the warnings that ride on it.
 */
export function plannedNoChangeFailure(
  err: unknown,
  ctx: Pick<PauseContext, "qualifiedName" | "runRef" | "runFolder">,
  ridden: FollowUps,
): RunCommandError | null {
  if (!(err instanceof PhaseMadeNoPlannedChangesError)) return null;
  const shown = err.plannedFiles.slice(0, PLANNED_FILES_SHOWN);
  const more = err.plannedFiles.length - shown.length;
  const head = [
    `run \`${ctx.qualifiedName}\` failed, because phase \`${err.phaseId}\` planned file changes and made none`,
    `  planned: ${shown.join(", ")}${more > 0 ? ` (${more} more)` : ""}`,
  ];
  const whatsNext = buildWhatsNext(
    {
      kind: "phase_planned_no_changes",
      shortName: ctx.runRef,
      phaseId: err.phaseId,
      plannedFiles: err.plannedFiles,
    },
    new Date(),
  );
  const see = `See ${instructionsPath(ctx)} for details.`;
  return runError(
    exitCodeForError(err),
    [...head, renderWhatsNext(whatsNext), see, ...ridden.followUps],
    [...whatsNext.steps, ...ridden.next],
    [...head, "", whatsNext.headline, see, ...ridden.problems],
  );
}

// ── A refusal's steps ───────────────────────────────────────────────────────────

/** The follow-up warnings of a failure, as splitFollowUps splits them. */
type FollowUps = Pick<ReturnType<typeof splitFollowUps>, "followUps" | "problems" | "next">;

/** What a refusal's steps are built from, besides its error: the run the call named, and the
 *  plan it gave. */
export interface RunCaller {
  readonly runRef?: string | undefined;
  readonly planPath?: string | undefined;
  /** Set when the plan is linked: where it lives. */
  readonly processPlan?: ProcessPlan | undefined;
}

/** The two variants of approving the plan of the call. A linked plan is approved from its process
 *  repository, the only one where `artifact approve` finds it. */
function planApprovalSteps({ planPath, processPlan }: RunCaller): ReadonlyArray<NextStep> {
  if (processPlan !== undefined) {
    return approveSteps(processPlan.path, null).map((step) => stepRunFrom(step, processPlan.root));
  }
  return planPath === undefined ? [] : approveSteps(planPath, null);
}

/** The steps of a refusal's remedy: those its error was built with, except that a command on the
 *  plan names it by the path the call gave. */
function causeSteps(cause: unknown, caller: RunCaller): ReadonlyArray<NextStep> {
  if (cause instanceof PlanStaleError) {
    return cause.verdict.kind === "fresh" ? [] : planApprovalSteps(caller);
  }
  if (cause instanceof PlanNotApprovedError) {
    return cause.problemText === undefined ? [] : planApprovalSteps(caller);
  }
  if (cause instanceof PlanValidationError && cause.steps !== undefined) {
    return caller.planPath === undefined
      ? []
      : [planLintStep(caller.planPath, "Check the plan, once it is fixed.")];
  }
  return stepsOf(cause);
}

/** A refusal by the cause's sentence after `label`, with the steps of its remedy. */
export function causeRefusal(
  cause: unknown,
  caller: RunCaller,
  label = "",
  code: number = exitCodeForError(cause),
): RunCommandError {
  const { message, steps } = refusedFor(cause, caller);
  const problem = cause instanceof Error ? problemTextOf(cause) : message;
  return runError(code, label + message, steps, label + problem);
}

/** The cause's sentence and the steps of its remedy, naming the run as the call did. */
function refusedFor(cause: unknown, caller: RunCaller) {
  const message = cause instanceof Error ? cause.message : String(cause);
  const steps = causeSteps(cause, caller);
  return caller.runRef === undefined
    ? { message, steps }
    : namingRunAs(caller.runRef, { message, steps });
}

/** A refusal of a configuration phax does not read. */
export function configRefusal(code: number, error: ConfigValidationError): RunCommandError {
  return runError(code, configErrorText(error), configErrorSteps(error), configProblemText(error));
}

/** A refusal of a routing file that does not load. */
export function routingRefusal(error: ConfigValidationError): RunCommandError {
  const failed = "Failed to load routing config: ";
  const next = error instanceof ObsoleteProviderFileError ? [SETUP_PROVIDERS_STEP] : [];
  return runError(2, failed + error.message, next, failed + problemTextOf(error));
}

/** A refused close of a stop, on resume: the stop stays awaiting review, and its steps close it
 *  again. */
export function closeRefusedPause(err: StopCloseRefusedError, ctx: PauseContext): PausedOutcome {
  const lastClose = err.lastClose;
  return pausedWithInstructions(err, ctx, {
    reason: "close-refused",
    phase: err.phase,
    resetAt: lastClose.result === "limit" ? lastClose.resetAt : null,
    scenario: { kind: "close_refused", shortName: ctx.runRef, phaseId: err.phase },
    lines: renderStopCloseRefusal(err),
  });
}

// ── Errors ──────────────────────────────────────────────────────────────────────

/** The fields of a run error: its text, the lines a person reads on stderr, and the steps of its
 *  remedy. The runner owns `next`, which it writes beside the fields. */
interface RunErrorFields {
  readonly message: string;
  readonly next: ReadonlyArray<NextStep>;
}

/** Exit 1: a refusal, or a failure no other code names. */
class RunFailedError extends Data.TaggedError("RunFailedError")<RunErrorFields> {}
/** Exit 2: the configuration, the plan or a flag's value is invalid. */
class RunInvalidError extends Data.TaggedError("RunInvalidError")<RunErrorFields> {}
/** Exit 3: the git state is unsafe. */
class UnsafeGitStateError extends Data.TaggedError("UnsafeGitStateError")<RunErrorFields> {}
/** Exit 4: a gate failed outside a pause. */
class GateFailedError extends Data.TaggedError("GateFailedError")<RunErrorFields> {}
/** Exit 5: an agent invocation or session failed. */
class AgentFailedError extends Data.TaggedError("AgentFailedError")<RunErrorFields> {}
/** Exit 6: a dirty worktree blocked an archive. */
class ArchiveBlockedError extends Data.TaggedError("ArchiveBlockedError")<RunErrorFields> {}
/** Exit 7: another process holds the run's lock. Its fields are the run's short name and the
 *  holder's pid; its text is the message. */
class LockConflictError extends Data.TaggedError("LockConflictError")<{
  readonly message: string;
  readonly next: ReadonlyArray<NextStep>;
  readonly run: string;
  readonly pid: number;
}> {}
/** Exit 8: a provider rate or usage limit outside a pause (plan extraction). */
class ProviderLimitError extends Data.TaggedError("ProviderLimitError")<RunErrorFields> {}
/** Exit 9: a phase produced no changes outside a pause. */
class PhaseNoChangesError extends Data.TaggedError("PhaseNoChangesError")<RunErrorFields> {}
/** Exit 10: the registry is corrupt. */
class RegistryCorruptionError extends Data.TaggedError("RegistryCorruptionError")<RunErrorFields> {}
/** Exit 11: a security or preflight refusal. */
class PreflightRefusedError extends Data.TaggedError("PreflightRefusedError")<RunErrorFields> {}
/** Exit 12: the plan's lifecycle status or staleness refuses the run. */
class ArtifactRefusedError extends Data.TaggedError("ArtifactRefusedError")<RunErrorFields> {}
/** Exit 14: the provider was unreachable outside a pause. */
class ProviderUnreachableError extends Data.TaggedError(
  "ProviderUnreachableError",
)<RunErrorFields> {}

export type RunCommandError =
  | RunFailedError
  | RunInvalidError
  | UnsafeGitStateError
  | GateFailedError
  | AgentFailedError
  | ArchiveBlockedError
  | LockConflictError
  | ProviderLimitError
  | PhaseNoChangesError
  | RegistryCorruptionError
  | PreflightRefusedError
  | ArtifactRefusedError
  | ProviderUnreachableError;

const joined = (lines: string | ReadonlyArray<string>): string =>
  typeof lines === "string" ? lines : lines.join("\n");

/** The error for an exit code, its text `lines` joined: one tag per code, the message among its
 *  fields. A code no tag names (none today) is the generic failure. `problem` is the text without
 *  the commands the steps `next` hold. */
export function runError(
  code: number,
  lines: string | ReadonlyArray<string>,
  next: ReadonlyArray<NextStep> = [],
  problem: string | ReadonlyArray<string> = lines,
): RunCommandError {
  return withProblemText(errorForCode(code, { message: joined(lines), next }), joined(problem));
}

function errorForCode(code: number, fields: RunErrorFields): RunCommandError {
  switch (code) {
    case 2:
      return exposeMessage(new RunInvalidError(fields));
    case 3:
      return exposeMessage(new UnsafeGitStateError(fields));
    case 4:
      return exposeMessage(new GateFailedError(fields));
    case 5:
      return exposeMessage(new AgentFailedError(fields));
    case 6:
      return exposeMessage(new ArchiveBlockedError(fields));
    case 8:
      return exposeMessage(new ProviderLimitError(fields));
    case 9:
      return exposeMessage(new PhaseNoChangesError(fields));
    case 10:
      return exposeMessage(new RegistryCorruptionError(fields));
    case 11:
      return exposeMessage(new PreflightRefusedError(fields));
    case 12:
      return exposeMessage(new ArtifactRefusedError(fields));
    case 14:
      return exposeMessage(new ProviderUnreachableError(fields));
    default:
      return exposeMessage(new RunFailedError(fields));
  }
}

/** A failure outside a pause, after run's or resume's `prefix` (`phax run failed`), with the code
 *  `exitCodeForError` gives it: a failed session with its retry and the warnings that ride on it,
 *  an agent invocation with its log hint, else the cause's sentence. A held lock is the lock's
 *  error, with the run's short name and the holder's pid. The cause's steps come before the
 *  follow-ups'. */
export function runFailure(
  err: unknown,
  ridden: FollowUps,
  call: {
    readonly prefix: string;
    /** The step that runs the command again after a lost network. */
    readonly retry: RunnableStep;
    readonly shortName: string;
    readonly caller?: RunCaller;
  },
): RunCommandError {
  const code = exitCodeForError(err);
  const { prefix } = call;
  if (isSessionFailureError(err)) {
    const offline = err instanceof AgentSessionFailedError && err.failure.kind === "network";
    return runError(
      code,
      [...renderSessionFailure(err, commandLine(call.retry.argv)), ...ridden.followUps],
      [...(offline ? [call.retry] : []), ...ridden.next],
      [...renderSessionFailure(err, null), ...ridden.problems],
    );
  }
  if (err instanceof AgentInvocationError) {
    const { message, logHint } = renderAgentInvocationError(err);
    const lines = [`${prefix}: ${message}`, ...(logHint === undefined ? [] : [logHint])];
    return runError(code, lines, ridden.next);
  }
  const refused = refusedFor(err, call.caller ?? { runRef: call.shortName });
  const message = `${prefix}: ${refused.message}`;
  if (code === 7 && err instanceof DomainLockConflictError) {
    return lockConflict(err, message, call.shortName);
  }
  return runError(
    code,
    message,
    [...refused.steps, ...ridden.next],
    err instanceof Error ? `${prefix}: ${problemTextOf(err)}` : message,
  );
}

/** A held run lock, its text `message`: the run's short name and the holder's pid. */
function lockConflict(
  err: DomainLockConflictError,
  message: string,
  shortName: string,
): LockConflictError {
  return new LockConflictError({ message, next: [], run: shortName, pid: err.lockingPid });
}

const MessageFields = Schema.Struct({ message: Schema.String });

export const runExits = {
  RunFailedError: 1,
  RunInvalidError: 2,
  UnsafeGitStateError: 3,
  GateFailedError: 4,
  AgentFailedError: 5,
  ArchiveBlockedError: 6,
  LockConflictError: 7,
  ProviderLimitError: 8,
  PhaseNoChangesError: 9,
  RegistryCorruptionError: 10,
  PreflightRefusedError: 11,
  ArtifactRefusedError: 12,
  ProviderUnreachableError: 14,
} as const;

export const runErrors = {
  RunFailedError: MessageFields,
  RunInvalidError: MessageFields,
  UnsafeGitStateError: MessageFields,
  GateFailedError: MessageFields,
  AgentFailedError: MessageFields,
  ArchiveBlockedError: MessageFields,
  LockConflictError: Schema.Struct({ run: Schema.String, pid: Schema.Number }),
  ProviderLimitError: MessageFields,
  PhaseNoChangesError: MessageFields,
  RegistryCorruptionError: MessageFields,
  PreflightRefusedError: MessageFields,
  ArtifactRefusedError: MessageFields,
  ProviderUnreachableError: MessageFields,
} as const;

/** The steps a run error was built with: its cause's, then its follow-ups'. */
const ownNext = (error: RunErrorFields): ReadonlyArray<NextStep> => error.next;

/** What run, resume and do declare of their errors' steps. A pause holds its own steps, so what
 *  reaches the other codes is refused or failed by a sentence that names no phax command. */
export const runNext = {
  RunFailedError: ownNext,
  RunInvalidError: ownNext,
  UnsafeGitStateError: noSteps,
  GateFailedError: noSteps,
  AgentFailedError: ownNext,
  ArchiveBlockedError: noSteps,
  LockConflictError: noSteps,
  ProviderLimitError: ownNext,
  PhaseNoChangesError: noSteps,
  RegistryCorruptionError: noSteps,
  PreflightRefusedError: ownNext,
  ArtifactRefusedError: ownNext,
  ProviderUnreachableError: ownNext,
} as const;

export const runTexts = {
  RunFailedError: problemText,
  RunInvalidError: problemText,
  UnsafeGitStateError: problemText,
  GateFailedError: problemText,
  AgentFailedError: problemText,
  ArchiveBlockedError: problemText,
  LockConflictError: problemText,
  ProviderLimitError: problemText,
  PhaseNoChangesError: problemText,
  RegistryCorruptionError: problemText,
  PreflightRefusedError: problemText,
  ArtifactRefusedError: problemText,
  ProviderUnreachableError: problemText,
} as const;
