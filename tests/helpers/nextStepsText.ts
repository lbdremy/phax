// Reads back the commands a text gives a person as its next steps, in either of the two forms of
// src/domain/nextSteps/render.ts, so that a test holds an answer's text to its `next`.
import { expect } from "vitest";
import { commandLine } from "../../src/domain/nextSteps/render.js";

/** What a step of `next` holds, read from an answer or from its JSON. */
interface StepOfNext {
  readonly argv: readonly string[] | null;
}

const BULLET = /^ {2}• /;
const UNDER_BULLET = /^ {4}(\S.*)$/;
const HELP = /^help: (.*)$/;
const UNDER_HELP = /^ {6}\S/;

/** The commands of the steps a text renders, in order: the line indented under a `  • ` line, or
 *  the rest of a `help: ` line whose why is indented under it. A step without a command has no
 *  such line and gives none. */
function commandsOfStepsIn(text: string): readonly string[] {
  const lines = text.split("\n");
  return lines.flatMap((line, at) => {
    const under = lines[at + 1] ?? "";
    if (BULLET.test(line)) return UNDER_BULLET.exec(under)?.slice(1) ?? [];
    return UNDER_HELP.test(under) ? (HELP.exec(line)?.slice(1) ?? []) : [];
  });
}

/** Holds a text to the steps of the same answer: it gives exactly their commands, in order. */
export function expectTextNamesSteps(text: string, next: readonly StepOfNext[]): void {
  expect(commandsOfStepsIn(text)).toEqual(
    next.flatMap(({ argv }) => (argv === null ? [] : [commandLine(argv)])),
  );
}
