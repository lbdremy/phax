// The one renderer of a command for a shell, a word quoted only where a shell needs it, and of the
// steps a person reads after a refusal.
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
const OPERATOR_MARK = "A person must agree first.";

/** The indent that puts a step's why under its command, past `help: `. */
const WHY_INDENT = " ".repeat("help: ".length);

/** The steps as `help:` lines, joined by newlines: a step's command then its why on the next line,
 *  or its why alone when it has no command. An operator step's why ends with `OPERATOR_MARK`. */
export function helpLines(steps: readonly NextStep[]): string {
  return steps
    .map((step) => {
      const why = step.approval === "operator" ? `${step.why} ${OPERATOR_MARK}` : step.why;
      return step.argv === null
        ? `help: ${why}`
        : `help: ${commandLine(step.argv)}\n${WHY_INDENT}${why}`;
    })
    .join("\n");
}
