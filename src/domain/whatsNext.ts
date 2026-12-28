// The one owner of what a run suggests next, by the state it is in: a pause, a stop, a run in
// review. Every surface renders these steps (the answers, the text a person reads,
// resume-instructions.md), and none adds a command of its own.
import type { NextStep } from "../schemas/nextStep.js";
import {
  publishPrStep,
  type ReviewFindings,
  reviewFindingSteps,
} from "./nextSteps/findingSteps.js";
import { commandLine, shellWord, stepList } from "./nextSteps/render.js";
import { phaxStep, type RunnableStep, stepRunFrom, unwrittenStep } from "./nextSteps/step.js";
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

export type WhatsNextScenario =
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

/**
 * The ways on from a protected change at the gate, then what the step that failed beside it adds.
 * The protected steps already resume the run and enter the phase, so a configured step adds none
 * and the acceptance step adds only its skip. A phase reset is never offered.
 */
function protectedWaysOn(
  phase: RunPhase,
  failedStep: "configured" | "acceptance" | "protected-paths",
): Pick<WhatsNext, "notes" | "steps"> {
  const steps = [
    resumeStep(phase.shortName, "Run the gate again, once each protected file is back."),
    enterPhaseStep(phase, PUT_BACK),
    START_A_NEW_RUN,
  ];
  if (failedStep === "acceptance") {
    return {
      notes: [
        WRONG_TEST_NOTE,
        SKIP_ACCEPTANCE_NOTE,
        "The protected-path check still runs without the acceptance step.",
      ],
      steps: [...steps, skipAcceptanceStep(phase.shortName)],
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
  const { shortName, resetAt, platform } = scenario;
  const resume = resumeStep(shortName, "Resume once the limit has cleared.");
  return {
    headline: "The run is paused — a provider limit was reached.",
    notes: [
      resetAt === undefined
        ? "Reset time was not reported — retry later."
        : `Limit resets at ${resetAt}.`,
    ],
    wait: resumeWhenClearCommand(resume, resetAt, now, platform) ?? null,
    steps: [resume, enterPhaseStep(scenario, "Or look at the phase in the meantime")],
  };
}

const EXHAUSTED_WITH_PROTECTED = {
  "protected-paths": "Gates failed after all fix attempts: protected paths changed.",
  acceptance: "The acceptance step failed after all fix attempts, and protected paths changed.",
  configured: "Gates failed after all fix attempts, and protected paths changed.",
} as const;

function gatesExhausted(scenario: ScenarioOf<"gates_exhausted">): WhatsNext {
  const { shortName, failedStep, protectedChanges, lastFixTranscript } = scenario;
  if (protectedChanges.length > 0 || failedStep === "protected-paths") {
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
      steps: [
        resumeStep(shortName, "Let the fix loop try again."),
        enterPhaseStep(scenario, "Or correct the acceptance test when the test itself is wrong"),
        skipAcceptanceStep(shortName),
      ],
    };
  }
  return {
    headline: "Gates failed after all fix attempts.",
    notes: ["A resume runs the gate first: if it passes, the phase commits."],
    wait: null,
    steps: [
      resumeStep(shortName, "Run the gate again, once it is fixed."),
      enterPhaseStep(scenario, "Fix the gate in the phase worktree"),
      resetPhaseStep(scenario, LOST_SESSION),
    ],
  };
}

function gateRefused(scenario: ScenarioOf<"gate_refused">): WhatsNext {
  const { shortName, failedStep, protectedChanges } = scenario;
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
      steps: [
        phaxStep(
          ["resume", shortName, "--yes", "--reload-config"],
          "Run the step again with the corrected phax.json.",
          "none",
        ),
      ],
    };
  }
  const refused = [
    `${phase} gate: \`${scenario.command}\` refused to run: ${scenario.reason}`,
    `  remedy: ${scenario.remedy}`,
    "  No fix attempt was made. A resume runs the gate first, with the full fix budget.",
  ];
  if (protectedChanges.length > 0) {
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
    steps: [
      resumeStep(shortName, "Run the gate again, once its cause is fixed."),
      enterPhaseStep(scenario, "Apply the remedy in the phase worktree"),
      ...(acceptance ? [skipAcceptanceStep(shortName)] : []),
    ],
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

/** A command's words after `phax`. */
const words = ({ argv }: { readonly argv: readonly string[] }): readonly string[] => argv.slice(1);

/** A stop's steps, from its review-stop document's commands. The document's reset has no `--yes`:
 *  the step adds it, so that it runs as is once a person has agreed. */
function stopped({ commands }: ScenarioOf<"stopped">): WhatsNext {
  return {
    headline: "The run waits for a person.",
    notes: [],
    wait: null,
    steps: [
      phaxStep(
        words(commands.close),
        "Close the stop: the gate runs, then the run goes on.",
        "operator",
      ),
      phaxStep(words(commands.enterPhase), "Open the stopped phase.", "none"),
      phaxStep([...words(commands.reset), "--yes"], "Or start the phase over.", "operator"),
    ],
  };
}

/** Completing the plan of a linked run: `artifact complete` runs only in the plan's repository. */
const completeProcessPlanStep = ({ root, path }: ProcessPlan): NextStep =>
  stepRunFrom(
    phaxStep(
      ["artifact", "complete", path],
      "Complete the plan in its own repository, once the work is merged.",
      "none",
    ),
    root,
  );

function reviewOpen(scenario: ScenarioOf<"review_open">): WhatsNext {
  const { shortName, prUrl, processPlan, findings } = scenario;
  return {
    headline: `The run reached review — ${scenario.phaseCount} phase(s) complete.`,
    notes: prUrl === undefined ? [] : [`Pull request: ${prUrl}`],
    wait: null,
    steps: [
      ...(findings === undefined
        ? []
        : reviewFindingSteps(shortName, findings.ids, findings.session)),
      ...(prUrl === undefined ? [publishPrStep(shortName)] : []),
      phaxStep(["open", shortName], "Open the review worktree in your editor.", "none"),
      phaxStep(["shell", shortName], "Open a shell in the review worktree.", "none"),
      phaxStep(["enter", shortName], "Resume the agent's session on the last phase.", "none"),
      phaxStep(["archive", shortName], "Archive the run once its work is merged.", "none"),
      ...(processPlan === undefined ? [] : [completeProcessPlanStep(processPlan)]),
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
        steps: [resumeStep(scenario.shortName, "Resume once the network is back.")],
      };
    case "handoff_turn":
      return {
        headline: "The phase committed, but its handoff turn did not finish.",
        notes: ["A resume runs only the handoff turn of this phase, then goes on."],
        wait: null,
        steps: [resumeStep(scenario.shortName, "Run the handoff turn again.")],
      };
    case "handoff_refused":
      return {
        headline: "The phase committed, but its handoff was refused.",
        notes: ["A resume runs the handoff turn again, and keeps a draft that validates."],
        wait: null,
        steps: [
          resumeStep(scenario.shortName, "Validate the handoff again, once it is corrected."),
          enterPhaseStep(scenario, "Correct the handoff in the phase worktree"),
        ],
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
        steps: [
          resumeStep(scenario.shortName, "Continue with the next phase."),
          enterPhaseStep(scenario, "Or look at why the phase changed nothing"),
        ],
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
      return stopped(scenario);
    case "close_refused":
      return {
        headline: "The stop is still open: the run waits for a person.",
        notes: [],
        wait: null,
        steps: [
          phaxStep(
            ["resume", scenario.shortName, "--yes"],
            "Close the stop again, once its cause is fixed.",
            "operator",
          ),
          enterPhaseStep(scenario, "Correct the phase in its worktree"),
        ],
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
