// The one renderer of a command for a shell, a word quoted only where a shell needs it, and of the
// steps a person reads, after a refusal or in a list.
import type { NextStep } from "../../schemas/nextStep.js";

const SAFE_WORD = /^[A-Za-z0-9_@%+=:,./-]+$/;

/** The word as a POSIX shell reads it back: unchanged when safe, else in single quotes. */
export function shellWord(word: string): string {
  if (SAFE_WORD.test(word)) return word;
  return `'${word.replaceAll("'", "'\\''")}'`;
}

/** An argv as one shell command line. */
export function commandLine(argv: readonly string[]): string {
  return argv.map(shellWord).join(" ");
}

/** What follows the why of a step marked `operator`. */
export const OPERATOR_MARK = "A person must agree first.";

/** A step's why, followed by `OPERATOR_MARK` when the step is the operator's. */
const markedWhy = (step: NextStep): string =>
  step.approval === "operator" ? `${step.why} ${OPERATOR_MARK}` : step.why;

/** The indent that puts a step's why under its command, past `help: `. */
const WHY_INDENT = " ".repeat("help: ".length);

/** The steps as `help:` lines, joined by newlines: a step's command then its why on the next line,
 *  or its why alone when it has no command. An operator step's why ends with `OPERATOR_MARK`. */
export function helpLines(steps: readonly NextStep[]): string {
  return steps
    .map((step) =>
      step.argv === null
        ? `help: ${markedWhy(step)}`
        : `help: ${commandLine(step.argv)}\n${WHY_INDENT}${markedWhy(step)}`,
    )
    .join("\n");
}

/** An answer's text, then its steps as a bulleted list after an empty line; the text alone when no
 *  step follows. */
export const textWithSteps = (text: string, next: readonly NextStep[]): string =>
  next.length === 0 ? text : `${text}\n\n${stepList(next)}`;

/** The steps as a bulleted list, joined by newlines: a step's why, with the operator's mark, then
 *  its command on the next line when it has one. */
export function stepList(steps: readonly NextStep[]): string {
  return steps
    .map((step) =>
      step.argv === null
        ? `  • ${markedWhy(step)}`
        : `  • ${markedWhy(step)}\n    ${commandLine(step.argv)}`,
    )
    .join("\n");
}
