// The steps of an answer, built through the states its command declares in phax's program.
import { fullName } from "../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../src/cli/definitions/program.js";
import type { NextStep } from "../../src/schemas/nextStep.js";

/** The commands of phax's program that declare the states of their answers, by their words. */
export const declaredAnswers = new Map(
  phaxProgram.commands.flatMap((command) => {
    const { answers } = command;
    return answers?.kind === "with-steps" ? [[fullName(command).join(" "), answers] as const] : [];
  }),
);

/** The `next` of an answer of `command` in the states of `calls`, for a caller outside a phase
 *  worktree. */
export function declaredSteps(command: string, calls: object): readonly NextStep[] {
  const answers = declaredAnswers.get(command);
  if (answers === undefined) throw new Error(`phax ${command} declares no answer state`);
  return answers.steps(calls, (steps) => steps);
}
