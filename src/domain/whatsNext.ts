import { describeProtectedChange, type ProtectedChange } from "./security/protectedPaths.js";

export interface NextStep {
  readonly title: string;
  readonly detail?: readonly string[];
  readonly command?: string;
}

export interface WhatsNext {
  readonly headline: string;
  readonly steps: readonly NextStep[];
}

export type KeepAwakePlatform = "darwin" | "linux" | "other";

/** Map a raw `process.platform` string to the keep-awake platform the builder understands. */
export function toKeepAwakePlatform(platform: string): KeepAwakePlatform {
  if (platform === "darwin" || platform === "linux") return platform;
  return "other";
}

export type WhatsNextScenario =
  | {
      readonly kind: "limit";
      readonly shortName: string;
      readonly resetAt?: string | undefined;
      readonly phaseId?: string | undefined;
      readonly platform: KeepAwakePlatform;
    }
  | {
      readonly kind: "network";
      readonly shortName: string;
      readonly phaseId?: string | undefined;
    }
  | {
      readonly kind: "gates_exhausted";
      readonly shortName: string;
      readonly phaseId?: string | undefined;
      readonly failedStep: "configured" | "acceptance" | "protected-paths";
      /** The protected paths still changed, possibly none. */
      readonly protectedChanges: readonly ProtectedChange[];
      /** The phase's last fix transcript, or null when no fix was made. */
      readonly lastFixTranscript: string | null;
    }
  | {
      readonly kind: "gate_refused";
      readonly shortName: string;
      readonly phaseId: string;
      /** `before-gate`: phax refused a before-gate step, whose id `command` holds. */
      readonly failedStep: "configured" | "acceptance" | "before-gate";
      readonly command: string;
      readonly reason: string;
      readonly remedy: string;
      /** The protected paths the same attempt found changed, possibly none. */
      readonly protectedChanges: readonly ProtectedChange[];
    }
  | {
      readonly kind: "protected_paths_changed";
      readonly shortName: string;
      readonly phaseId?: string | undefined;
      /** The protected paths that differ from the phase commit. */
      readonly protectedChanges: readonly ProtectedChange[];
    }
  | {
      readonly kind: "phase_no_changes";
      readonly shortName: string;
      readonly phaseId: string;
    }
  | {
      readonly kind: "phase_planned_no_changes";
      readonly shortName: string;
      readonly phaseId: string;
      /** The phase's planned file changes, none of which it made. */
      readonly plannedFiles: readonly string[];
    }
  | {
      readonly kind: "review_open";
      readonly shortName: string;
      readonly prUrl?: string | undefined;
      readonly phaseCount: number;
    };

export const RESUME_BUFFER_SECONDS = 60;

export function secondsUntil(resetAt: string, now: Date): number | undefined {
  const reset = Date.parse(resetAt);
  if (isNaN(reset)) return undefined;
  const diff = reset - now.getTime();
  if (diff <= 0) return undefined;
  return Math.ceil(diff / 1000);
}

export function resumeWhenClearCommand(
  shortName: string,
  resetAt: string | undefined,
  now: Date,
  platform: KeepAwakePlatform,
): string | undefined {
  if (resetAt === undefined) return undefined;
  const secs = secondsUntil(resetAt, now);
  if (secs === undefined) return undefined;
  const payload = `sleep ${secs + RESUME_BUFFER_SECONDS}; phax resume ${shortName} --yes --verbose`;
  switch (platform) {
    case "darwin":
      return `caffeinate -i sh -c '${payload}'`;
    case "linux":
      return `systemd-inhibit --what=idle:sleep --why="phax: waiting for limit reset" sh -c '${payload}'`;
    case "other":
      return `sh -c '${payload}'`;
  }
}

/** The recovery for a wrong acceptance test: correct it in the phase worktree,
 *  resume without its step. `correctionDetail` is said under the correction. */
function acceptanceCorrectionSteps(
  shortName: string,
  phaseArg: string,
  correctionDetail: readonly string[] = [],
): NextStep[] {
  return [
    {
      title: "Or, if the acceptance test itself is wrong, correct it in the phase worktree",
      ...(correctionDetail.length === 0 ? {} : { detail: correctionDetail }),
      command: `phax enter-phase ${shortName} ${phaseArg}`,
    },
    {
      title:
        "Then resume without the acceptance step — the configured gate still runs, with the usual fix loop",
      command: `phax resume ${shortName} --yes --skip-acceptance`,
    },
  ];
}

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

/**
 * The two ways on from a protected change, never a phase reset: put each file
 * back to its content at the phase base and resume, or make the change on the
 * base branch and start a new run.
 */
function protectedWaysOn(shortName: string, phaseArg: string): NextStep[] {
  return [
    {
      title: "Put each protected file back to its content at the phase base",
      command: `phax enter-phase ${shortName} ${phaseArg}`,
    },
    {
      title: "Then resume — the gate is re-run first; if it passes the phase commits",
      command: `phax resume ${shortName} --yes`,
    },
    {
      title: "Or, if the change is wanted, make it on the base branch yourself and start a new run",
    },
  ];
}

/**
 * The ways on from an exhausted gate that also left protected paths changed.
 * The check alone failing gets the two protected ways on. A failed step keeps
 * its own steps, never a phase reset, with the protected file put back in the
 * same pass through the worktree and the base-branch way added: fixing the
 * gate in the worktree for a configured step, the acceptance correction with
 * `--skip-acceptance` for the acceptance step, where the check still runs.
 */
function protectedExhaustionSteps(
  shortName: string,
  phaseArg: string,
  failedStep: "configured" | "acceptance" | "protected-paths",
): NextStep[] {
  if (failedStep === "protected-paths") return protectedWaysOn(shortName, phaseArg);
  const baseBranchWay: NextStep = {
    title:
      "Or, if the protected change is wanted, make it on the base branch yourself and start a new run",
  };
  const putBack = "Put each protected file back to its content at the phase base.";
  if (failedStep === "acceptance") {
    return [
      {
        title: "Put each protected file back to its content at the phase base",
        command: `phax enter-phase ${shortName} ${phaseArg}`,
      },
      {
        title:
          "Then let the fix loop try again — the gate, acceptance step and protected-path check included, is re-run first",
        command: `phax resume ${shortName} --yes`,
      },
      baseBranchWay,
      ...acceptanceCorrectionSteps(shortName, phaseArg, [
        `${putBack} The protected-path check still runs without the acceptance step.`,
      ]),
    ];
  }
  return [
    {
      title: "Fix the gate in the phase worktree",
      detail: [putBack],
      command: `phax enter-phase ${shortName} ${phaseArg}`,
    },
    {
      title: "Resume — the gate is re-run first; if it passes the phase commits",
      command: `phax resume ${shortName} --yes`,
    },
    baseBranchWay,
  ];
}

export function buildWhatsNext(scenario: WhatsNextScenario, now: Date): WhatsNext {
  switch (scenario.kind) {
    case "limit": {
      const steps: NextStep[] = [];
      const autoCmd = resumeWhenClearCommand(
        scenario.shortName,
        scenario.resetAt,
        now,
        scenario.platform,
      );
      if (autoCmd !== undefined) {
        const autoStep: NextStep = {
          title: "Wait for the limit to clear, then resume automatically",
          command: autoCmd,
          ...(scenario.resetAt ? { detail: [`Limit resets at ${scenario.resetAt}.`] } : {}),
        };
        steps.push(autoStep);
      } else {
        const detail: string[] = scenario.resetAt
          ? [`Limit resets at ${scenario.resetAt}.`]
          : ["Reset time was not reported — retry later."];
        steps.push({
          title: "Resume when the limit clears",
          detail,
          command: `phax resume ${scenario.shortName} --yes --verbose`,
        });
      }
      if (scenario.phaseId !== undefined) {
        steps.push({
          title: "Or inspect the in-flight phase interactively",
          command: `phax enter-phase ${scenario.shortName} ${scenario.phaseId}`,
        });
      }
      return {
        headline: "The run is paused — a provider limit was reached.",
        steps,
      };
    }
    case "network": {
      const at = scenario.phaseId !== undefined ? ` at ${scenario.phaseId}` : "";
      // The plain resume: the run records its provider priority and every resume keeps it.
      return {
        headline: `Run ${scenario.shortName} is paused${at}.`,
        steps: [
          {
            title: "Retry once the network is back — no reset time to wait for",
            command: `phax resume ${scenario.shortName} --yes`,
          },
        ],
      };
    }
    case "gates_exhausted": {
      const phaseArg = scenario.phaseId ?? "<phase-id>";
      if (scenario.protectedChanges.length > 0) {
        return {
          headline: [
            scenario.failedStep === "protected-paths"
              ? "Gates failed after all fix attempts: protected paths changed."
              : scenario.failedStep === "acceptance"
                ? "The acceptance step failed after all fix attempts, and protected paths changed."
                : "Gates failed after all fix attempts, and protected paths changed.",
            ...protectedHeadlineLines(scenario.protectedChanges),
            scenario.lastFixTranscript === null
              ? "  No fix attempt was made."
              : `  Last fix transcript: ${scenario.lastFixTranscript}`,
          ].join("\n"),
          steps: protectedExhaustionSteps(scenario.shortName, phaseArg, scenario.failedStep),
        };
      }
      if (scenario.failedStep === "acceptance") {
        return {
          headline: "The acceptance step failed after all fix attempts.",
          steps: [
            {
              title:
                "Let the fix loop try again — the gate, acceptance step included, is re-run first",
              command: `phax resume ${scenario.shortName} --yes`,
            },
            ...acceptanceCorrectionSteps(scenario.shortName, phaseArg),
          ],
        };
      }
      return {
        headline: "Gates failed after all fix attempts.",
        steps: [
          {
            title: "Fix the gate in the phase worktree",
            command: `phax enter-phase ${scenario.shortName} ${phaseArg}`,
          },
          {
            title: "Resume — the gate is re-run first; if it passes the phase commits",
            command: `phax resume ${scenario.shortName} --yes`,
          },
          {
            title: "If the session was lost, reset the phase instead",
            command: `phax reset-phase ${scenario.shortName} ${phaseArg} --yes`,
          },
        ],
      };
    }
    case "gate_refused": {
      if (scenario.failedStep === "before-gate") {
        return {
          headline: [
            `${scenario.phaseId}: before-gate step "${scenario.command}" refused: ${scenario.reason}`,
            "  the worktree is back as it was before the step; no fix attempt was counted",
            `  after a fix to phax.json: phax resume ${scenario.shortName} --yes --reload-config runs the agent check, the before-gate steps and the gate again`,
          ].join("\n"),
          steps: [
            {
              title: "Fix the step or its declaration",
              detail: [
                scenario.remedy,
                "A plain resume reads the run's configuration snapshot, never phax.json: a fix to the step's declaration in the main checkout's phax.json takes effect only with --reload-config.",
                `A fix to the step's own script (a runsFrom path) must reach the run's base, or be followed by phax reset-phase ${scenario.shortName} ${scenario.phaseId} --yes: made in the phase worktree, the next agent check takes it for a protected change.`,
              ],
            },
            {
              title:
                "Resume with the fixed phax.json — the agent check, the before-gate steps and the gate run again, with the full fix budget",
              command: `phax resume ${scenario.shortName} --yes --reload-config`,
            },
          ],
        };
      }
      return {
        headline: [
          `${scenario.phaseId} gate: \`${scenario.command}\` refused to run: ${scenario.reason}`,
          `  remedy: ${scenario.remedy}`,
          `  No fix attempt was made. Fix the cause, then: phax resume ${scenario.shortName} --yes`,
          ...(scenario.protectedChanges.length === 0
            ? []
            : [
                "  Protected paths also changed in the same attempt:",
                ...protectedHeadlineLines(scenario.protectedChanges),
              ]),
        ].join("\n"),
        steps: [
          {
            title: "Apply the remedy in the phase worktree",
            detail: [
              scenario.remedy,
              ...(scenario.protectedChanges.length === 0
                ? []
                : ["Put each protected file back to its content at the phase base."]),
            ],
            command: `phax enter-phase ${scenario.shortName} ${scenario.phaseId}`,
          },
          {
            title: "Resume — the gate is re-run first, with the full fix budget",
            command: `phax resume ${scenario.shortName} --yes`,
          },
          ...(scenario.protectedChanges.length === 0
            ? []
            : [
                {
                  title:
                    "Or, if the protected change is wanted, make it on the base branch yourself and start a new run",
                },
              ]),
          ...(scenario.failedStep === "acceptance"
            ? acceptanceCorrectionSteps(scenario.shortName, scenario.phaseId)
            : []),
        ],
      };
    }
    case "phase_no_changes": {
      return {
        headline: "The phase produced no changes.",
        steps: [
          {
            title: "Continue with the next phase",
            command: `phax resume ${scenario.shortName} --yes`,
          },
          {
            title: "Inspect the phase",
            command: `phax enter-phase ${scenario.shortName} ${scenario.phaseId}`,
          },
        ],
      };
    }
    // The run failed, so it never offers to continue with the next phase: the
    // phase is reset, then the run resumed at it.
    case "phase_planned_no_changes": {
      return {
        headline:
          "The agent may have stopped on a command it was not granted; its transcript is in the phase folder.",
        steps: [
          {
            title: "Inspect the phase",
            command: `phax enter-phase ${scenario.shortName} ${scenario.phaseId}`,
          },
          {
            title: "Restart the phase",
            command: `phax reset-phase ${scenario.shortName} ${scenario.phaseId} --yes`,
          },
          {
            title: "Then resume",
            command: `phax resume ${scenario.shortName} --yes`,
          },
        ],
      };
    }
    case "protected_paths_changed": {
      const phaseArg = scenario.phaseId ?? "<phase-id>";
      return {
        headline: [
          "Protected paths changed after the phase committed.",
          ...protectedHeadlineLines(scenario.protectedChanges),
        ].join("\n"),
        steps: [
          {
            title: "Put each protected file back to its content in the phase commit",
            command: `phax enter-phase ${scenario.shortName} ${phaseArg}`,
          },
          {
            title: "Then resume — the paths are checked again before the handoff is validated",
            command: `phax resume ${scenario.shortName} --yes`,
          },
          {
            title:
              "Or, if the change is wanted, make it on the base branch yourself and start a new run",
          },
        ],
      };
    }
    case "review_open": {
      const headline = `The run reached review — ${scenario.phaseCount} phase(s) complete.`;
      const prStep: NextStep =
        scenario.prUrl !== undefined
          ? { title: "View the pull request", detail: [scenario.prUrl] }
          : { title: "Publish a pull request", command: `phax publish-pr ${scenario.shortName}` };
      return {
        headline,
        steps: [
          prStep,
          {
            title: "Open the review worktree in your editor",
            command: `phax open ${scenario.shortName}`,
          },
          {
            title: "Open a shell in the review worktree",
            command: `phax shell ${scenario.shortName}`,
          },
          {
            title: "Resume the agent session on the final phase",
            command: `phax enter ${scenario.shortName}`,
          },
          { title: "Archive the run", command: `phax archive ${scenario.shortName}` },
        ],
      };
    }
  }
}

export function renderWhatsNext(wn: WhatsNext): string {
  const lines: string[] = ["", wn.headline, "", "Next steps:"];
  for (const step of wn.steps) {
    lines.push(`  • ${step.title}`);
    if (step.detail) {
      for (const d of step.detail) {
        lines.push(`    ${d}`);
      }
    }
    if (step.command !== undefined) {
      lines.push(`    ${step.command}`);
    }
  }
  return lines.join("\n");
}
