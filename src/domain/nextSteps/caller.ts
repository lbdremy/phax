// A step as the caller can run it: a step's command runs as is from the directory of the call, so
// inside a phase worktree a command the phase guard refuses there is no longer a command to run.
import type { NextStep } from "../../schemas/nextStep.js";
import { phaseGuardAllows } from "../security/phaseGuard.js";
import { commandLine } from "./render.js";

/** The steps for a call made inside a phase worktree or outside one. Outside, they are unchanged.
 *  Inside, a step whose command the phase guard refuses there has a null argv, and its why names
 *  the command to run from the main checkout. */
export function forCaller(
  steps: readonly NextStep[],
  inPhaseWorktree: boolean,
): readonly NextStep[] {
  if (!inPhaseWorktree) return steps;
  return steps.map((step) =>
    step.argv === null || phaseGuardAllows(step.argv.slice(1))
      ? step
      : {
          argv: null,
          why: `${step.why} Run it from the main checkout: \`${commandLine(step.argv)}\`.`,
          approval: step.approval,
        },
  );
}
