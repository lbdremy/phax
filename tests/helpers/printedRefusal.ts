// What `phax run` and `phax resume` print for a refusal whose sentence ends in a help line that
// names a phax command: the sentence without that line, then the refusal's steps as help lines.
import { approveSteps, planLintStep } from "../../src/domain/nextSteps/artifactSteps.js";
import { RECORDS_SYNC_STEP } from "../../src/domain/nextSteps/recordSteps.js";
import { helpLines } from "../../src/domain/nextSteps/render.js";
import type { NextStep } from "../../src/schemas/nextStep.js";

const HELP_WITH_COMMAND = /\n\n?help: [^\n]*`phax ([^`]+)`[^\n`]*$/;

function stepsOfCommand(command: string): ReadonlyArray<NextStep> {
  const lint = /^plans lint (.+)$/.exec(command)?.[1];
  if (lint !== undefined) return [planLintStep(lint, "Check the plan, once it is fixed.")];
  const approved = /^artifact approve (.+) --by operator$/.exec(command)?.[1];
  if (approved !== undefined) return approveSteps(approved, null);
  return command === "records sync" ? [RECORDS_SYNC_STEP] : [];
}

/** The printed text of the refusal whose full sentence is `message`; a sentence whose help line
 *  names no step is printed as it is. */
export function printedRefusal(message: string): string {
  const command = HELP_WITH_COMMAND.exec(message)?.[1];
  const steps = command === undefined ? [] : stepsOfCommand(command);
  return steps.length === 0
    ? message
    : `${message.replace(HELP_WITH_COMMAND, "")}\n${helpLines(steps)}`;
}
