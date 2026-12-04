import { displayStepCommand, isPipe, type StepCommand } from "./stepCommand.js";

/**
 * The words of a gate step's command, split the way phax runs it: on runs of
 * whitespace, with leading and trailing whitespace ignored (`pnpm  test` →
 * `["pnpm", "test"]`).
 */
export function commandWords(raw: string): readonly string[] {
  return raw.trim().split(/\s+/).filter(Boolean);
}

/**
 * What makes two step commands the same: the words of a string, or a pipe's
 * producer's and consumer's words in a form no string gives, whatever its exit
 * rule. phax spawns two commands with the same key alike, so a string holding
 * `|` never has a pipe's key.
 */
export function stepCommandKey(command: StepCommand): string {
  return JSON.stringify(
    isPipe(command)
      ? ["pipe", commandWords(command.pipe[0]), commandWords(command.pipe[1])]
      : ["command", commandWords(command)],
  );
}

/** Whether two step commands have the same key (`stepCommandKey`), so phax runs them alike. */
function sameCommand(a: StepCommand, b: StepCommand): boolean {
  return stepCommandKey(a) === stepCommandKey(b);
}

const joinWords = (raw: string): string => commandWords(raw).join(" ");

/** A step command with each command string's words joined by single spaces. */
function normalised(command: StepCommand): StepCommand {
  return isPipe(command)
    ? { pipe: [joinWords(command.pipe[0]), joinWords(command.pipe[1])], exit: command.exit }
    : joinWords(command);
}

/** Two steps of one gate profile that run the same command. */
export interface DuplicateCommand {
  /** The first occurrence, printed (`displayStepCommand`) with its words
   *  joined by single spaces (`pnpm test`, `oxlint -f json . | holdline check`). */
  readonly command: string;
  /** 1-based position of the first step. */
  readonly first: number;
  /** 1-based position of the later step with the same command. */
  readonly second: number;
}

/**
 * The first pair of steps whose commands are the same (`sameCommand`), with
 * 1-based positions, or undefined when every command is distinct.
 */
export function findDuplicateCommand(
  steps: readonly { readonly command: StepCommand }[],
): DuplicateCommand | undefined {
  for (let second = 1; second < steps.length; second++) {
    for (let first = 0; first < second; first++) {
      if (sameCommand(steps[first]!.command, steps[second]!.command)) {
        return {
          command: displayStepCommand(normalised(steps[first]!.command)),
          first: first + 1,
          second: second + 1,
        };
      }
    }
  }
  return undefined;
}
