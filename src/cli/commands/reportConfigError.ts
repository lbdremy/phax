import type { OutputPort } from "../../ports/output.js";
import {
  type ConfigValidationError,
  OlderConfigLayersError,
  OlderStampConfigError,
  isOlderConfigLayersMessage,
} from "../../domain/errors.js";
import { UPGRADE_CONFIG_STEP, VALIDATE_CONFIG_STEP } from "../../domain/nextSteps/configSteps.js";
import type { NextStep } from "../../schemas/nextStep.js";

/** How to check the fix: `phax validate`; the editor checks a layer against the published schema
 *  its `$schema` names, so no command refreshes it. */
const CONFIG_RECHECK =
  "run `phax validate` to check it again. " +
  "Your editor checks each layer against the published schema that its `$schema` names.";

/** The remedy of a configuration error whose message states none: the field, then the recheck. */
const CONFIG_FIX =
  "help: fix the reported field in `phax.json`, or in the overlay that the error names " +
  "(`phax.local.json` or the phax home's `config.json`)";

const CONFIG_HELP = `${CONFIG_FIX}, then ${CONFIG_RECHECK}`;

/** A message's own help line, followed by the recheck: after `, then` when the line is one clause,
 *  or as a sentence of its own when the line already ends with one. */
function withRecheck(help: string): string {
  return help.endsWith(".") ? `${help} Then ${CONFIG_RECHECK}` : `${help}, then ${CONFIG_RECHECK}`;
}

const isRemedyLine = (line: string): boolean =>
  line.startsWith("help: ") || line.startsWith("more: ");

/**
 * The lines of a configuration problem in the error type's order: the problem under an `error: `
 * label, then the place it names (`  at: <path>`, when it names one that no line of the problem
 * opens with already, as each line of the 0.47-shape refusal does), then the remedy and where
 * to read more. With `genericHelp`, a message that states no remedy gets the generic one before
 * its `more: ` line, and a message that states its own remedy (a `help: ` line) has the recheck
 * through `phax validate` and the editor's `$schema` appended to its last help line, so the
 * refusal still has a single help line.
 */
export function configProblemLines(
  problem: { readonly message: string; readonly path?: string | undefined },
  genericHelp: boolean,
): ReadonlyArray<string> {
  const lines = problem.message.split("\n");
  const remedyAt = lines.findIndex(isRemedyLine);
  const body = remedyAt === -1 ? lines : lines.slice(0, remedyAt);
  const stated = remedyAt === -1 ? [] : lines.slice(remedyAt);
  const lastHelp = stated.findLastIndex((line) => line.startsWith("help: "));
  const remedy =
    lastHelp === -1 || !genericHelp
      ? stated
      : stated.map((line, at) => (at === lastHelp ? withRecheck(line) : line));
  const { path } = problem;
  const namesPath =
    path !== undefined &&
    body.some((line) => line.startsWith(`${path}: `) || line.startsWith(`  ${path}: `));
  return [
    `error: ${body.join("\n")}`,
    ...(path && !namesPath ? [`  at: ${path}`] : []),
    ...(lastHelp !== -1 || !genericHelp ? [] : [CONFIG_HELP]),
    ...remedy,
  ];
}

/** The lines a configuration phax does not read is reported with: the problem, the file it
 *  names (when it names one), and how to fix it. A configuration with layers in the 0.47 shape
 *  is reported by its message alone, under an `error: ` label: the message names each such layer
 *  and the command that upgrades them. A command that spread the error into a plain record has
 *  lost its class, so the refusal is also known by its message. */
function configErrorLines(err: ConfigValidationError): ReadonlyArray<string> {
  if (err instanceof OlderConfigLayersError || isOlderConfigLayersMessage(err.message)) {
    return [`error: ${err.message}`];
  }
  return configProblemLines(err, true);
}

/** The same lines as one text, for a declared error's sentence. */
export function configErrorText(err: ConfigValidationError): string {
  return configErrorLines(err).join("\n");
}

/** The same text without the commands `configErrorSteps` holds as steps: a remedy the message
 *  states is kept as it is, and the generic one keeps the edit it asks for. */
export function configProblemText(err: ConfigValidationError): string {
  if (err instanceof OlderConfigLayersError) return `error: ${err.problemText}`;
  if (err instanceof OlderStampConfigError) {
    return configProblemLines({ message: err.problemText, path: err.path }, false).join("\n");
  }
  const lines = configProblemLines(err, false);
  const stated = err.message.split("\n").some((line) => line.startsWith("help: "));
  if (stated) return lines.join("\n");
  const moreAt = lines.findIndex((line) => line.startsWith("more: "));
  const at = moreAt === -1 ? lines.length : moreAt;
  return [...lines.slice(0, at), CONFIG_FIX, ...lines.slice(at)].join("\n");
}

/** The step that follows a configuration phax does not read: the upgrade of its older layers, or
 *  the check to run once it is fixed. */
export function configErrorSteps(err: ConfigValidationError): ReadonlyArray<NextStep> {
  const older = err instanceof OlderConfigLayersError || err instanceof OlderStampConfigError;
  return [older ? UPGRADE_CONFIG_STEP : VALIDATE_CONFIG_STEP];
}

export function reportConfigError(err: ConfigValidationError, out: OutputPort): void {
  for (const line of configErrorLines(err)) out.error(line);
}
