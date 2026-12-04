import type { GateStep } from "../../schemas/phaxConfig.js";
import { displayStepCommand, type StepCommand } from "./stepCommand.js";

/** A before-gate step of the run order as the gate section shows it. */
interface ShownBeforeGateStep {
  readonly id: string;
  readonly command: StepCommand | readonly StepCommand[];
  readonly protectedWrites?: readonly string[] | undefined;
  readonly runsFrom?: readonly string[] | undefined;
}

const isWriter = (step: ShownBeforeGateStep): boolean =>
  (step.protectedWrites?.length ?? 0) > 0 || (step.runsFrom?.length ?? 0) > 0;

/**
 * The before-gate steps, in run order: a plain step by its commands, which the
 * agent may run too; a protected writer by its id, run by phax alone, with the
 * files it writes. None when the run order holds no step.
 */
function beforeGateLines(steps: readonly ShownBeforeGateStep[]): string[] {
  if (steps.length === 0) return [];
  const stepLines = steps.map((step) => {
    if (isWriter(step)) {
      const writes = (step.protectedWrites ?? []).join(", ");
      return `- ${step.id}: run by phax alone; writes ${writes}`;
    }
    const commands: readonly StepCommand[] = Array.isArray(step.command)
      ? step.command
      : [step.command];
    return `- ${step.id}: ${commands.map((command) => displayStepCommand(command)).join(", then ")}`;
  });
  const writerNote = steps.some(isWriter)
    ? [
        "A step run by phax alone is a protected writer: only it may change the files it writes. Never change them, and never run its command.",
      ]
    : [];
  return [
    "After each of your turns and before the gate, phax runs these before-gate steps, in order:",
    "",
    ...stepLines,
    "",
    "You may run a step's commands yourself, except those of a step run by phax alone.",
    ...writerNote,
    "",
  ];
}

/**
 * The phase prompt's `## Gate` section: the run order's before-gate steps,
 * when it holds any, then the steps the gate will run for this phase, in run
 * order, one `- <surface>: <command>` line each, then the gate contract. With
 * no gate step, it says so and promises no fix loop: nothing will judge the
 * phase before its commit. The fixed wording names no tool or package manager.
 */
export function renderGateSection(
  steps: readonly GateStep[],
  beforeGate: readonly ShownBeforeGateStep[] = [],
): string[] {
  const before = beforeGateLines(beforeGate);
  if (steps.length === 0) {
    return [
      "## Gate",
      "",
      ...before,
      "No gate step runs after this session: phax commits the phase as you leave it.",
      "Check each change with the narrowest command that covers it.",
      "",
    ];
  }
  const stepLines = steps.flatMap((s) => [
    `- ${s.surface}: ${displayStepCommand(s.command)}`,
    ...(s.partial?.files !== undefined ? [`  - on some files: ${s.partial.files}`] : []),
    ...(s.partial?.diff !== undefined ? [`  - on your changes: ${s.partial.diff}`] : []),
  ]);
  const explainPartials = steps.some((s) => s.partial !== undefined)
    ? [
        `A step's "on some files" and "on your changes" commands check part of what the step checks.`,
        "Replace a placeholder such as <files> with the files you choose. phax does not run these commands.",
      ]
    : [];
  return [
    "## Gate",
    "",
    ...before,
    "After this session ends, phax runs these gate steps, in order:",
    "",
    ...stepLines,
    "",
    "If a step fails, phax resumes this same session with its output and you fix it here.",
    "While you work, check each change with the narrowest command that covers it.",
    ...explainPartials,
    "You need not run a whole gate step before finishing: the gate runs it.",
    "",
  ];
}
