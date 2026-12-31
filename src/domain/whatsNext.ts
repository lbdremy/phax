// The one owner of what a run suggests next, by the state it is in: a pause, a stop, a run in
// review. Every surface renders these steps (the answers, the text a person reads,
// resume-instructions.md), and none adds a command of its own.
import type { GateAttribution } from "../schemas/gateAttribution.js";
import type { NextStep } from "../schemas/nextStep.js";
import type { LastClose } from "../schemas/reviewStop.js";
import type { LeftOutReview } from "./finish/resolveFinish.js";
import {
  publishPrStep,
  type ReviewFindings,
  reviewFindingSteps,
  reviewWords,
} from "./nextSteps/findingSteps.js";
import { commandLine, shellWord, stepList } from "./nextSteps/render.js";
import { namingRunAs } from "./nextSteps/runRef.js";
import {
  phaxStep,
  type RunnableStep,
  stepRunFrom,
  type TemplateWord,
  unwrittenStep,
} from "./nextSteps/step.js";
import { describeProtectedChange, type ProtectedChange } from "./security/protectedPaths.js";

export interface WhatsNext {
  readonly headline: string;
  /** What a person needs to know before the steps, none of it a step. */
  readonly notes: readonly string[];
  /** The shell line that waits for a limit to clear, then resumes; null when phax knows no time to
   *  wait for. It is no phax command, so it is never a step. */
  readonly wait: string | null;
  readonly steps: readonly NextStep[];
}

export type KeepAwakePlatform = "darwin" | "linux" | "other";

/** Map a raw `process.platform` string to the keep-awake platform the builder understands. */
export function toKeepAwakePlatform(platform: string): KeepAwakePlatform {
  if (platform === "darwin" || platform === "linux") return platform;
  return "other";
}

/** A phase of a run; its id is undefined when phax could not read it. */
interface RunPhase {
  readonly shortName: string;
  readonly phaseId?: string | undefined;
}

/** The phax commands of a review-stop document. */
interface StopCommands {
  readonly close: { readonly argv: readonly string[] };
  readonly enterPhase: { readonly argv: readonly string[] };
  readonly reset: { readonly argv: readonly string[] };
}

/** A plan that lives in a process repository, not with the code. */
export interface ProcessPlan {
  /** Absolute: the process repository's top level. */
  readonly root: string;
  /** The plan's path relative to `root`. */
  readonly path: string;
}

/** What a resume does again after a failure that is neither a session's nor a gate's. */
export type OwedWork =
  | "commit"
  | "cleanup"
  | "dirty-worktree"
  | "artifact-completion"
  | "stop"
  | "record";

type WhatsNextScenario =
  | (RunPhase & {
      readonly kind: "limit";
      readonly resetAt?: string | undefined;
      readonly platform: KeepAwakePlatform;
    })
  | (RunPhase & { readonly kind: "network" })
  /** The phase committed, but its handoff turn did not finish. */
  | (RunPhase & { readonly kind: "handoff_turn" })
  /** The phase committed, but its handoff was refused. */
  | (RunPhase & { readonly kind: "handoff_refused" })
  | (RunPhase & {
      readonly kind: "gates_exhausted";
      readonly failedStep: "configured" | "acceptance" | "protected-paths";
      /** The protected paths still changed, possibly none. */
      readonly protectedChanges: readonly ProtectedChange[];
      /** The phase's last fix transcript, or null when no fix was made. */
      readonly lastFixTranscript: string | null;
    })
  | (RunPhase & {
      readonly kind: "gate_refused";
      /** `before-gate`: phax refused a before-gate step, whose id `command` holds. */
      readonly failedStep: "configured" | "acceptance" | "before-gate";
      readonly command: string;
      readonly reason: string;
      readonly remedy: string;
      /** The protected paths the same attempt found changed, possibly none. */
      readonly protectedChanges: readonly ProtectedChange[];
    })
  | (RunPhase & {
      readonly kind: "protected_paths_changed";
      /** The protected paths that differ from the phase commit. */
      readonly protectedChanges: readonly ProtectedChange[];
    })
  | (RunPhase & { readonly kind: "phase_no_changes" })
  | (RunPhase & {
      readonly kind: "phase_planned_no_changes";
      /** The phase's planned file changes, none of which it made. */
      readonly plannedFiles: readonly string[];
    })
  /** The run waits for a person at a phase. */
  | { readonly kind: "stopped"; readonly commands: StopCommands }
  | (RunPhase & { readonly kind: "close_refused" })
  | (RunPhase & { readonly kind: "interrupted"; readonly owed: OwedWork })
  | {
      readonly kind: "review_open";
      readonly shortName: string;
      readonly prUrl?: string | undefined;
      readonly phaseCount: number;
      /** What the code review at the run's end reported. */
      readonly findings?: ReviewFindings | undefined;
      /** The plan of a linked run, in its process repository. */
      readonly processPlan?: ProcessPlan | undefined;
      /** The reviews the run's finish left out, none when it has no finish. */
      readonly leftOutReviews?: readonly LeftOutReview[] | undefined;
    };

type ScenarioOf<Kind extends WhatsNextScenario["kind"]> = Extract<
  WhatsNextScenario,
  { readonly kind: Kind }
>;

export const RESUME_BUFFER_SECONDS = 60;

export function secondsUntil(resetAt: string, now: Date): number | undefined {
  const reset = Date.parse(resetAt);
  if (isNaN(reset)) return undefined;
  const diff = reset - now.getTime();
  if (diff <= 0) return undefined;
  return Math.ceil(diff / 1000);
}

/** The shell line that keeps the machine awake until the limit resets, then runs the resume step;
 *  undefined when there is no time to wait for. */
export function resumeWhenClearCommand(
  resume: RunnableStep,
  resetAt: string | undefined,
  now: Date,
  platform: KeepAwakePlatform,
): string | undefined {
  if (resetAt === undefined) return undefined;
  const secs = secondsUntil(resetAt, now);
  if (secs === undefined) return undefined;
  const wait = `sh -c ${shellWord(`sleep ${secs + RESUME_BUFFER_SECONDS}; ${commandLine(resume.argv)}`)}`;
  switch (platform) {
    case "darwin":
      return `caffeinate -i ${wait}`;
    case "linux":
      return `systemd-inhibit --what=idle:sleep --why="phax: waiting for limit reset" ${wait}`;
    case "other":
      return wait;
  }
}

/** The plain resume: the run records its provider priority and every resume keeps it. */
const resumeStep = (shortName: string, why: string): RunnableStep =>
  phaxStep(["resume", shortName, "--yes"], why, "none");

/** Entering the phase, or naming the phase as the missing value when phax does not know it. */
const enterPhaseStep = ({ shortName, phaseId }: RunPhase, lead: string): NextStep =>
  phaseId === undefined
    ? unwrittenStep(lead, ["enter-phase", shortName, [{ missing: "phase" }]], "none")
    : phaxStep(["enter-phase", shortName, phaseId], `${lead}.`, "none");

/** Resetting the phase, or naming the phase as the missing value when phax does not know it. */
const resetPhaseStep = ({ shortName, phaseId }: RunPhase, lead: string): NextStep =>
  phaseId === undefined
    ? unwrittenStep(lead, ["reset-phase", shortName, [{ missing: "phase" }], "--yes"], "operator")
    : phaxStep(["reset-phase", shortName, phaseId, "--yes"], `${lead}.`, "operator");

const LOST_SESSION = "Or start the phase over when its session is lost";

/** Resuming without the acceptance step, for an acceptance test that is itself wrong. */
const skipAcceptanceStep = (shortName: string): NextStep =>
  phaxStep(
    ["resume", shortName, "--yes", "--skip-acceptance"],
    "Then resume without the acceptance step.",
    "operator",
  );

const SKIP_ACCEPTANCE_NOTE =
  "A resume without the acceptance step still runs the configured gate, with the usual fix loop.";

/** Said where the step that enters the phase gives another reason to enter it. */
const WRONG_TEST_NOTE =
  "If the acceptance test itself is wrong, correct it in the phase worktree, then resume without the acceptance step.";

/**
 * Each protected path still changed with its kind, and why it cannot stay:
 * no phase of the run may change it. Indented under a headline.
 */
function protectedHeadlineLines(changes: readonly ProtectedChange[]): string[] {
  return [
    ...changes.map((change) => `  - ${describeProtectedChange(change)}`),
    "  No phase of this run may change these paths: they are the operator's decision.",
  ];
}

const PUT_BACK = "Put each protected file back in the phase worktree";

const START_A_NEW_RUN: NextStep = {
  argv: null,
  why: "Or, when the protected change is wanted, make it on the base branch and start a new run.",
  approval: "none",
};

// ── One builder per state of a run ─────────────────────────────────────────

/** A command's words after `phax`. */
const words = ({ argv }: { readonly argv: readonly string[] }): readonly string[] => argv.slice(1);

const resumeAfterLimitStep = ({ shortName }: RunPhase): RunnableStep =>
  resumeStep(shortName, "Resume once the limit has cleared.");

export const limitSteps = (phase: RunPhase): readonly NextStep[] => [
  resumeAfterLimitStep(phase),
  enterPhaseStep(phase, "Or look at the phase in the meantime"),
];

export const networkSteps = ({ shortName }: RunPhase): readonly NextStep[] => [
  resumeStep(shortName, "Resume once the network is back."),
];

export const handoffTurnSteps = ({ shortName }: RunPhase): readonly NextStep[] => [
  resumeStep(shortName, "Run the handoff turn again."),
];

export const handoffRefusedSteps = (phase: RunPhase): readonly NextStep[] => [
  resumeStep(phase.shortName, "Validate the handoff again, once it is corrected."),
  enterPhaseStep(phase, "Correct the handoff in the phase worktree"),
];

export const gatesExhaustedSteps = (phase: RunPhase): readonly NextStep[] => [
  resumeStep(phase.shortName, "Run the gate again, once it is fixed."),
  enterPhaseStep(phase, "Fix the gate in the phase worktree"),
  resetPhaseStep(phase, LOST_SESSION),
];

export const acceptanceExhaustedSteps = (phase: RunPhase): readonly NextStep[] => [
  resumeStep(phase.shortName, "Let the fix loop try again."),
  enterPhaseStep(phase, "Or correct the acceptance test when the test itself is wrong"),
  skipAcceptanceStep(phase.shortName),
];

/** A phase whose gate failed or refused, and whether its acceptance step is what did. */
interface GatedPhase extends RunPhase {
  readonly acceptance: boolean;
}

/** The ways on from a protected change at the gate, whatever else failed beside it. They already
 *  resume the run and enter the phase, so a configured step adds none and the acceptance step adds
 *  only its skip. A phase reset is never offered. */
export const protectedPathsSteps = (phase: GatedPhase): readonly NextStep[] => [
  resumeStep(phase.shortName, "Run the gate again, once each protected file is back."),
  enterPhaseStep(phase, PUT_BACK),
  START_A_NEW_RUN,
  ...(phase.acceptance ? [skipAcceptanceStep(phase.shortName)] : []),
];

/** A gate step that refused to run; the acceptance step can also be skipped. */
export const gateRefusedSteps = (phase: GatedPhase): readonly NextStep[] => [
  resumeStep(phase.shortName, "Run the gate again, once its cause is fixed."),
  enterPhaseStep(phase, "Apply the remedy in the phase worktree"),
  ...(phase.acceptance ? [skipAcceptanceStep(phase.shortName)] : []),
];

export const beforeGateRefusedSteps = ({ shortName }: RunPhase): readonly NextStep[] => [
  phaxStep(
    ["resume", shortName, "--yes", "--reload-config"],
    "Run the step again with the corrected phax.json.",
    "none",
  ),
];

export const noChangesSteps = (phase: RunPhase): readonly NextStep[] => [
  resumeStep(phase.shortName, "Continue with the next phase."),
  enterPhaseStep(phase, "Or look at why the phase changed nothing"),
];

export const closeRefusedSteps = (phase: RunPhase): readonly NextStep[] => [
  phaxStep(
    ["resume", phase.shortName, "--yes"],
    "Close the stop again, once its cause is fixed.",
    "operator",
  ),
  enterPhaseStep(phase, "Correct the phase in its worktree"),
];

/** A stop's steps, from its review-stop document's commands, naming the run `runRef` when the call
 *  named it so. The document's reset has no `--yes`: the step adds it, so that it runs as is once a
 *  person has agreed. */
export function stoppedSteps({
  commands,
  runRef,
}: {
  readonly commands: StopCommands;
  readonly runRef?: string;
}): readonly NextStep[] {
  const steps = [
    phaxStep(
      words(commands.close),
      "Close the stop: the gate runs, then the run goes on.",
      "operator",
    ),
    phaxStep(words(commands.enterPhase), "Open the stopped phase.", "none"),
    phaxStep([...words(commands.reset), "--yes"], "Or start the phase over.", "operator"),
  ];
  return runRef === undefined ? steps : namingRunAs(runRef, { message: "", steps }).steps;
}

/** Looking at the run in review `run`, then archiving it: what every run in review has. */
export const pullRequestSteps = (run: string): readonly NextStep[] => [
  phaxStep(["open", run], "Open the review worktree in your editor.", "none"),
  phaxStep(["shell", run], "Open a shell in the review worktree.", "none"),
  phaxStep(["enter", run], "Resume the agent's session on the last phase.", "none"),
  phaxStep(["archive", run], "Archive the run once its work is merged.", "none"),
];

export const noPullRequestSteps = (run: string): readonly NextStep[] => [
  publishPrStep(run),
  ...pullRequestSteps(run),
];

/** A run in review with open findings: fixing them, then what its pull request leaves to do. */
export const openFindingsSteps = ({
  run,
  findings,
  pullRequest,
}: {
  readonly run: string;
  readonly findings: ReviewFindings;
  /** Whether the run has a pull request. */
  readonly pullRequest: boolean;
}): readonly NextStep[] => [
  ...reviewFindingSteps(run, findings.ids, findings.session),
  ...(pullRequest ? pullRequestSteps(run) : noPullRequestSteps(run)),
];

const LEFT_OUT_WHY: Readonly<Record<LeftOutReview, string>> = {
  "compliance-review": "Run the compliance review, which the run's finish left out.",
  "code-review": "Run the code review, which the run's finish left out.",
};

/** A run in review whose finish left reviews out: running each of them. */
export const leftOutReviewSteps = ({
  run,
  reviews,
}: {
  readonly run: string;
  readonly reviews: readonly LeftOutReview[];
}): readonly NextStep[] =>
  reviews.map((review) => phaxStep(reviewWords(review, run), LEFT_OUT_WHY[review], "none"));

/** Completing the plan of a linked run: `artifact complete` runs only in the plan's repository. */
export const processPlanSteps = ({ root, path }: ProcessPlan): readonly NextStep[] => [
  stepRunFrom(
    phaxStep(
      ["artifact", "complete", path],
      "Complete the plan in its own repository, once the work is merged.",
      "none",
    ),
    root,
  ),
];

/** The dry run of a plan that shows no problem: the run it previews, with the options of the call. */
export const runPreviewSteps = ({
  plan,
  shortName,
  options,
}: {
  /** The plan's path as the call gave it. */
  readonly plan: string;
  readonly shortName?: string | undefined;
  /** The call's other options, which shape the run it previews. */
  readonly options: readonly string[];
}): readonly NextStep[] => [
  phaxStep(
    ["run", ...(shortName === undefined ? [] : [shortName]), "--plan", plan, ...options],
    "Start the run.",
    "none",
  ),
];

/** The dry run of a task: the task it previews, with the options of the call. A task read from
 *  stdin or from a file is a value the step leaves out, as is a requester the call did not name
 *  where phax could not ask for it. A fix's findings are named by `--fixes` among the options, so a
 *  fix with no `--task` document adds no task word. */
export function taskPreviewSteps({
  task,
  options,
  requester,
}: {
  readonly task:
    | { readonly kind: "given"; readonly intent: string }
    /** `intent`: read from stdin as `-`; `document`: the `--task` document. */
    | { readonly kind: "read"; readonly as: "intent" | "document" }
    /** The findings `--fixes` names, written in the options. */
    | { readonly kind: "fixes" };
  readonly options: readonly string[];
  readonly requester: "known" | "missing";
}): readonly NextStep[] {
  if (task.kind === "fixes") {
    return requester === "known"
      ? [phaxStep(["do", ...options], "Start the fix run.", "none")]
      : [
          unwrittenStep(
            "Start the fix run",
            ["do", ...options, "--by", [{ missing: "requester" }]],
            "none",
          ),
        ];
  }
  // Words that start with `-` would read as an option, so they come last, after `--`.
  const dashed = task.kind === "given" && task.intent.startsWith("-");
  if (task.kind === "given" && requester === "known") {
    const call = dashed ? [...options, "--", task.intent] : [task.intent, ...options];
    return [phaxStep(["do", ...call], "Start the task.", "none")];
  }
  const missingTask: TemplateWord = [{ missing: "task" }];
  const given: readonly TemplateWord[] =
    task.kind === "given"
      ? [task.intent]
      : task.as === "intent"
        ? [missingTask]
        : ["--task", missingTask];
  const by: readonly TemplateWord[] =
    requester === "known" ? [] : ["--by", [{ missing: "requester" }]];
  const template = dashed ? [...options, ...by, "--", ...given] : [...given, ...options, ...by];
  return [unwrittenStep("Start the task", ["do", ...template], "none")];
}

/** The preview of a resume: the resume it previews, with the options of the call. One that closes a
 *  stop, or that skips the acceptance step, is the operator's. */
export const resumePreviewSteps = ({
  run,
  options,
  closesStop,
}: {
  readonly run: string;
  readonly options: readonly string[];
  readonly closesStop: boolean;
}): readonly NextStep[] => [
  phaxStep(
    ["resume", run, "--yes", ...options],
    "Resume the run.",
    closesStop || options.includes("--skip-acceptance") ? "operator" : "none",
  ),
];

/** A run phax is working on. */
export const runningSteps = (_running: true): readonly NextStep[] => [];

/** A run completed or archived. */
export const finishedSteps = (_finished: true): readonly NextStep[] => [];

/** A run cut short, with no cause recorded that has steps of its own. */
export const interruptedSteps = (run: string): readonly NextStep[] => [
  resumeStep(run, "Resume the run where it was cut."),
];

/** A run that failed at a phase, which a resume alone refuses: its phase is reset first. */
export const failedSteps = (phase: RunPhase): readonly NextStep[] => [
  resetPhaseStep(phase, "Start the failed phase over"),
  resumeStep(phase.shortName, "Then resume the run."),
  enterPhaseStep(phase, "Or look at the phase first"),
];

/** A session on a phase of a paused run that ended. */
export const phaseLeftSteps = (run: string): readonly NextStep[] => [
  resumeStep(run, "Resume the run, once the phase is ready."),
];

/** The states an answer about a run reports, by their id, each with the input of its builder. The
 *  ids are those a command declares (`answers`). */
export interface RunStates {
  readonly "paused:limit"?: RunPhase;
  readonly "paused:network"?: RunPhase;
  readonly "paused:handoff-turn"?: RunPhase;
  readonly "paused:handoff-refused"?: RunPhase;
  readonly "paused:gates-exhausted/configured"?: RunPhase;
  readonly "paused:gates-exhausted/acceptance"?: RunPhase;
  readonly "paused:gates-exhausted/protected-paths"?: GatedPhase;
  readonly "paused:gate-refused/configured"?: GatedPhase;
  readonly "paused:gate-refused/before-gate"?: RunPhase;
  readonly "paused:no-changes"?: RunPhase;
  readonly "paused:close-refused"?: RunPhase;
  readonly "review_open/findings"?: Parameters<typeof openFindingsSteps>[0];
  readonly "review_open/no-pull-request"?: string;
  readonly "review_open/pull-request"?: string;
  readonly "review_open/left-out"?: Parameters<typeof leftOutReviewSteps>[0];
  readonly "review_open/process-plan"?: ProcessPlan;
}

/** A pause or a run in review, as an answer reports it. The other scenarios are a stop, whose
 *  answer has its own document, and those that no answer reports: only an error or
 *  resume-instructions.md does. */
export type AnsweredScenario = Exclude<
  WhatsNextScenario,
  {
    readonly kind:
      | "stopped"
      | "phase_planned_no_changes"
      | "protected_paths_changed"
      | "interrupted";
  }
>;

const reviewStatesOf = ({
  shortName,
  prUrl,
  findings,
  processPlan,
  leftOutReviews = [],
}: ScenarioOf<"review_open">): RunStates => {
  const pullRequest = prUrl !== undefined;
  const plan = processPlan === undefined ? {} : { "review_open/process-plan": processPlan };
  // Beside the run's other state: a run with no pull request still gets `publish-pr`.
  const leftOut =
    leftOutReviews.length === 0
      ? {}
      : { "review_open/left-out": { run: shortName, reviews: leftOutReviews } };
  if (findings !== undefined && findings.ids.length > 0) {
    return {
      "review_open/findings": { run: shortName, findings, pullRequest },
      ...leftOut,
      ...plan,
    };
  }
  return pullRequest
    ? { "review_open/pull-request": shortName, ...leftOut, ...plan }
    : { "review_open/no-pull-request": shortName, ...leftOut, ...plan };
};

/** Whether protected paths changed at the gate: they decide the steps, whatever else failed. */
const changedProtected = ({
  failedStep,
  protectedChanges,
}: Pick<ScenarioOf<"gates_exhausted" | "gate_refused">, "failedStep" | "protectedChanges">) =>
  failedStep === "protected-paths" || (failedStep !== "before-gate" && protectedChanges.length > 0);

/** The states of a pause or of a run in review: which builders give its steps. */
export function runStatesOf(scenario: AnsweredScenario): RunStates {
  if (scenario.kind === "review_open") return reviewStatesOf(scenario);
  const { shortName, phaseId } = scenario;
  const phase: RunPhase = { shortName, phaseId };
  switch (scenario.kind) {
    case "limit":
      return { "paused:limit": phase };
    case "network":
      return { "paused:network": phase };
    case "handoff_turn":
      return { "paused:handoff-turn": phase };
    case "handoff_refused":
      return { "paused:handoff-refused": phase };
    case "phase_no_changes":
      return { "paused:no-changes": phase };
    case "close_refused":
      return { "paused:close-refused": phase };
    case "gates_exhausted":
    case "gate_refused":
      break;
  }
  // The gate failed after every fix attempt, or a step of it refused to run.
  const acceptance = scenario.failedStep === "acceptance";
  if (changedProtected(scenario)) {
    return { "paused:gates-exhausted/protected-paths": { ...phase, acceptance } };
  }
  if (scenario.kind === "gates_exhausted") {
    return acceptance
      ? { "paused:gates-exhausted/acceptance": phase }
      : { "paused:gates-exhausted/configured": phase };
  }
  return scenario.failedStep === "before-gate"
    ? { "paused:gate-refused/before-gate": phase }
    : { "paused:gate-refused/configured": { ...phase, acceptance } };
}

/** What a run's files record of where it stands. */
export interface RecordedRun {
  /** The run as its steps name it. */
  readonly runRef: string;
  readonly state: string;
  /** The last reason a pause recorded. No resume clears it, so it says why the run waits only
   *  beside the states it was recorded with. */
  readonly stoppedReason: string | undefined;
  /** The last phase the run started; null before it started one. */
  readonly lastPhase: { readonly id: string; readonly state: string } | null;
  /** The last gate attempt of that phase; undefined when it has none, or when it cannot be read. */
  readonly gate: GateAttribution | undefined;
  /** The review stop the run waits at; null for a run at none, or whose document cannot be read. */
  readonly stop: { readonly commands: StopCommands; readonly lastClose: LastClose | null } | null;
  /** What a run in review waits for; null for any other run. */
  readonly review: {
    readonly prUrl: string | undefined;
    readonly findings: ReviewFindings | undefined;
    readonly processPlan: ProcessPlan | undefined;
  } | null;
}

/** The states of a run read from its files, by their id. */
interface RecordedStates extends RunStates {
  readonly running?: true;
  readonly stopped?: Parameters<typeof stoppedSteps>[0];
  readonly interrupted?: string;
  readonly failed?: RunPhase;
  readonly finished?: true;
}

/** A phase whose gate failed after every fix attempt, or refused to run, from its last attempt.
 *  A gate stops at its first failure, so its last step is the one that failed. */
function gateStatesOf(phase: RunPhase, refused: boolean, gate: GateAttribution): RecordedStates {
  const before = gate.beforeGate.at(-1)?.outcome;
  if (refused && before === "refused") return { "paused:gate-refused/before-gate": phase };
  const step = gate.steps.at(-1);
  // A step recorded as failed because it changed the worktree is no failure of its own.
  const acceptance =
    gate.gateWrites?.result !== "fail" &&
    step?.surface === "acceptance" &&
    (step.result === "fail" || step.result === "refused");
  if (gate.protectedPaths?.result === "fail" || before === "protected") {
    return { "paused:gates-exhausted/protected-paths": { ...phase, acceptance } };
  }
  if (refused) return { "paused:gate-refused/configured": { ...phase, acceptance } };
  return acceptance
    ? { "paused:gates-exhausted/acceptance": phase }
    : { "paused:gates-exhausted/configured": phase };
}

/** A pause that a resume takes up. One whose cause has no steps of its own, or that its files do
 *  not tell, is an interrupted run. */
function interruptedStatesOf(run: RecordedRun, phase: RunPhase): RecordedStates {
  const { stoppedReason, lastPhase, gate } = run;
  switch (lastPhase?.state) {
    case "gates_exhausted":
      if (gate === undefined) break;
      return gateStatesOf(phase, stoppedReason === "gate_refused", gate);
    case "handoff_failed":
      if (stoppedReason === "handoff_turn_failed") return { "paused:handoff-turn": phase };
      if (stoppedReason === "handoff_refused") return { "paused:handoff-refused": phase };
      break;
    case "skipped":
      if (stoppedReason !== "no_changes") break;
      return { "paused:no-changes": phase };
  }
  return { interrupted: run.runRef };
}

/** The states of a run by what its files record, never by a sentence of theirs: which builders
 *  give its steps. None when they do not say what the run waits for. */
export function recordedStatesOf(run: RecordedRun): RecordedStates {
  const { runRef, stop, review } = run;
  const phase: RunPhase = { shortName: runRef, phaseId: run.lastPhase?.id };
  switch (run.state) {
    case "created":
    case "running":
      return { running: true };
    case "completed":
    case "archived":
      return { finished: true };
    case "failed":
      return { failed: phase };
    case "rate_limited":
      return run.stoppedReason === "network_failure"
        ? { "paused:network": phase }
        : { "paused:limit": phase };
    case "interrupted":
      return interruptedStatesOf(run, phase);
    case "awaiting_review":
      if (stop === null) return {};
      // An interrupted close was not refused: the stop is as it was before it.
      return stop.lastClose === null || stop.lastClose.result === "interrupted"
        ? { stopped: { commands: stop.commands, runRef } }
        : { "paused:close-refused": phase };
    case "review_open":
      return review === null
        ? {}
        : reviewStatesOf({ kind: "review_open", shortName: runRef, phaseCount: 0, ...review });
    // `stopped`, which no resume takes up.
    default:
      return {};
  }
}

/** The states of a run once a session on one of its phases ended: at its stop, or paused. None for
 *  any other run, which waits for nothing that session was opened for. */
export function phaseLeftStatesOf({
  runRef,
  state,
  stop,
}: Pick<RecordedRun, "runRef" | "state" | "stop">) {
  if (state === "awaiting_review") {
    return stop === null ? {} : { stopped: { commands: stop.commands, runRef } };
  }
  return state === "interrupted" || state === "rate_limited" ? { paused: runRef } : {};
}

// ── What each scenario says ────────────────────────────────────────────────

/** The notes and steps of a protected change at the gate, by the step that failed beside it. */
function protectedWaysOn(
  phase: RunPhase,
  failedStep: "configured" | "acceptance" | "protected-paths",
): Pick<WhatsNext, "notes" | "steps"> {
  const acceptance = failedStep === "acceptance";
  const steps = protectedPathsSteps({ ...phase, acceptance });
  if (acceptance) {
    return {
      notes: [
        WRONG_TEST_NOTE,
        SKIP_ACCEPTANCE_NOTE,
        "The protected-path check still runs without the acceptance step.",
      ],
      steps,
    };
  }
  return {
    notes:
      failedStep === "configured"
        ? ["Correct the failed gate step in the phase worktree too."]
        : [],
    steps,
  };
}

function limit(scenario: ScenarioOf<"limit">, now: Date): WhatsNext {
  const { resetAt, platform } = scenario;
  return {
    headline: "The run is paused — a provider limit was reached.",
    notes: [
      resetAt === undefined
        ? "Reset time was not reported — retry later."
        : `Limit resets at ${resetAt}.`,
    ],
    wait: resumeWhenClearCommand(resumeAfterLimitStep(scenario), resetAt, now, platform) ?? null,
    steps: limitSteps(scenario),
  };
}

const EXHAUSTED_WITH_PROTECTED = {
  "protected-paths": "Gates failed after all fix attempts: protected paths changed.",
  acceptance: "The acceptance step failed after all fix attempts, and protected paths changed.",
  configured: "Gates failed after all fix attempts, and protected paths changed.",
} as const;

function gatesExhausted(scenario: ScenarioOf<"gates_exhausted">): WhatsNext {
  const { failedStep, protectedChanges, lastFixTranscript } = scenario;
  if (changedProtected(scenario)) {
    return {
      headline: [
        EXHAUSTED_WITH_PROTECTED[failedStep],
        ...protectedHeadlineLines(protectedChanges),
        lastFixTranscript === null
          ? "  No fix attempt was made."
          : `  Last fix transcript: ${lastFixTranscript}`,
      ].join("\n"),
      wait: null,
      ...protectedWaysOn(scenario, failedStep),
    };
  }
  if (failedStep === "acceptance") {
    return {
      headline: "The acceptance step failed after all fix attempts.",
      notes: [SKIP_ACCEPTANCE_NOTE],
      wait: null,
      steps: acceptanceExhaustedSteps(scenario),
    };
  }
  return {
    headline: "Gates failed after all fix attempts.",
    notes: ["A resume runs the gate first: if it passes, the phase commits."],
    wait: null,
    steps: gatesExhaustedSteps(scenario),
  };
}

function gateRefused(scenario: ScenarioOf<"gate_refused">): WhatsNext {
  const { failedStep, protectedChanges } = scenario;
  const phase = scenario.phaseId ?? "the phase";
  if (failedStep === "before-gate") {
    return {
      headline: [
        `${phase}: before-gate step "${scenario.command}" refused: ${scenario.reason}`,
        `  remedy: ${scenario.remedy}`,
        "  the worktree is back as it was before the step; no fix attempt was counted",
      ].join("\n"),
      notes: [
        "A plain resume reads the run's configuration snapshot, never phax.json: a fix to the step's declaration in the main checkout's phax.json takes effect only with --reload-config.",
        "The agent check, the before-gate steps and the gate then run again, with the full fix budget.",
        "A fix to the step's own script (a runsFrom path) must reach the run's base, or be followed by a reset of the phase: made in the phase worktree, the next agent check takes it for a protected change.",
      ],
      wait: null,
      steps: beforeGateRefusedSteps(scenario),
    };
  }
  const refused = [
    `${phase} gate: \`${scenario.command}\` refused to run: ${scenario.reason}`,
    `  remedy: ${scenario.remedy}`,
    "  No fix attempt was made. A resume runs the gate first, with the full fix budget.",
  ];
  if (changedProtected(scenario)) {
    return {
      headline: [
        ...refused,
        "  Protected paths also changed in the same attempt:",
        ...protectedHeadlineLines(protectedChanges),
      ].join("\n"),
      wait: null,
      ...protectedWaysOn(scenario, failedStep),
    };
  }
  const acceptance = failedStep === "acceptance";
  return {
    headline: refused.join("\n"),
    notes: acceptance ? [WRONG_TEST_NOTE, SKIP_ACCEPTANCE_NOTE] : [],
    wait: null,
    steps: gateRefusedSteps({ ...scenario, acceptance }),
  };
}

const OWED_WHY: Readonly<Record<OwedWork, string>> = {
  commit: "Commit the phase again, once the cause is fixed.",
  cleanup: "Run the cleanup again, once its cause is fixed.",
  "dirty-worktree": "Resume once the worktree is back to the phase commit.",
  "artifact-completion": "Complete the artifacts again, once the cause is fixed.",
  stop: "Reach the stop again, once the cause is fixed.",
  record: "Write the phase's record and go on, once the remedy is applied.",
};

function interrupted(scenario: ScenarioOf<"interrupted">): WhatsNext {
  const { owed } = scenario;
  const fixedInWorktree = owed === "commit" || owed === "cleanup" || owed === "artifact-completion";
  return {
    headline: "The run was interrupted.",
    notes: [],
    wait: null,
    steps: [
      resumeStep(scenario.shortName, OWED_WHY[owed]),
      ...(fixedInWorktree
        ? [
            enterPhaseStep(scenario, "Fix the cause in the phase worktree"),
            resetPhaseStep(scenario, LOST_SESSION),
          ]
        : []),
    ],
  };
}

function reviewOpen(scenario: ScenarioOf<"review_open">): WhatsNext {
  const { shortName, prUrl } = scenario;
  const {
    "review_open/findings": found,
    "review_open/no-pull-request": unpublished,
    "review_open/left-out": leftOut,
    "review_open/process-plan": plan,
  } = reviewStatesOf(scenario);
  const steps =
    found !== undefined
      ? openFindingsSteps(found)
      : unpublished !== undefined
        ? noPullRequestSteps(unpublished)
        : pullRequestSteps(shortName);
  return {
    headline: `The run reached review — ${scenario.phaseCount} phase(s) complete.`,
    notes: prUrl === undefined ? [] : [`Pull request: ${prUrl}`],
    wait: null,
    steps: [
      ...steps,
      ...(leftOut === undefined ? [] : leftOutReviewSteps(leftOut)),
      ...(plan === undefined ? [] : processPlanSteps(plan)),
    ],
  };
}

export function buildWhatsNext(scenario: WhatsNextScenario, now: Date): WhatsNext {
  switch (scenario.kind) {
    case "limit":
      return limit(scenario, now);
    case "network":
      return {
        headline: `Run ${scenario.shortName} is paused${
          scenario.phaseId === undefined ? "" : ` at ${scenario.phaseId}`
        }.`,
        notes: ["There is no reset time to wait for."],
        wait: null,
        steps: networkSteps(scenario),
      };
    case "handoff_turn":
      return {
        headline: "The phase committed, but its handoff turn did not finish.",
        notes: ["A resume runs only the handoff turn of this phase, then goes on."],
        wait: null,
        steps: handoffTurnSteps(scenario),
      };
    case "handoff_refused":
      return {
        headline: "The phase committed, but its handoff was refused.",
        notes: ["A resume runs the handoff turn again, and keeps a draft that validates."],
        wait: null,
        steps: handoffRefusedSteps(scenario),
      };
    case "gates_exhausted":
      return gatesExhausted(scenario);
    case "gate_refused":
      return gateRefused(scenario);
    case "phase_no_changes":
      return {
        headline: "The phase produced no changes.",
        notes: [],
        wait: null,
        steps: noChangesSteps(scenario),
      };
    // The run failed, so it never offers to continue with the next phase: the
    // phase is reset, then the run resumed at it.
    case "phase_planned_no_changes":
      return {
        headline:
          "The agent may have stopped on a command it was not granted; its transcript is in the phase folder.",
        notes: [],
        wait: null,
        steps: [
          enterPhaseStep(scenario, "Inspect the phase"),
          resetPhaseStep(scenario, "Restart the phase"),
          resumeStep(scenario.shortName, "Then resume."),
        ],
      };
    case "protected_paths_changed":
      return {
        headline: [
          "Protected paths changed after the phase committed.",
          ...protectedHeadlineLines(scenario.protectedChanges),
        ].join("\n"),
        notes: [],
        wait: null,
        steps: [
          resumeStep(
            scenario.shortName,
            "Check the paths again, once each protected file is back as the phase committed it.",
          ),
          enterPhaseStep(scenario, PUT_BACK),
          START_A_NEW_RUN,
        ],
      };
    case "stopped":
      return {
        headline: "The run waits for a person.",
        notes: [],
        wait: null,
        steps: stoppedSteps({ commands: scenario.commands }),
      };
    case "close_refused":
      return {
        headline: "The stop is still open: the run waits for a person.",
        notes: [],
        wait: null,
        steps: closeRefusedSteps(scenario),
      };
    case "interrupted":
      return interrupted(scenario);
    case "review_open":
      return reviewOpen(scenario);
  }
}

/** The headline, its notes and the wait, then the steps, for a person. */
export function renderWhatsNext(wn: WhatsNext): string {
  return [
    "",
    wn.headline,
    ...wn.notes.map((note) => `  ${note}`),
    ...(wn.wait === null
      ? []
      : ["  To wait for the limit to clear and then resume:", `    ${wn.wait}`]),
    "",
    "Next steps:",
    stepList(wn.steps),
  ].join("\n");
}
