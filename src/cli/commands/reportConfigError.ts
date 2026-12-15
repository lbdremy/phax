import type { OutputPort } from "../../ports/output.js";
import { type ConfigValidationError, OlderConfigLayersError } from "../../domain/errors.js";

/** The remedy of a configuration error whose message states none: the field, then `phax
 *  validate`; the editor checks a layer against the published schema its `$schema` names, so no
 *  command refreshes it. */
const CONFIG_HELP =
  "help: fix the reported field in `phax.json`, or in the overlay that the error names " +
  "(`phax.local.json` or the phax home's `config.json`), then run `phax validate` to check it again. " +
  "Your editor checks each layer against the published schema that its `$schema` names.";

const isRemedyLine = (line: string): boolean =>
  line.startsWith("help: ") || line.startsWith("more: ");

/**
 * The lines of a configuration problem in the error type's order: the problem under an `error: `
 * label, then the place it names (`  at: <path>`, when it names one that no line of the problem
 * opens with already, as each line of the 0.47-shape refusal does), then the remedy and where
 * to read more. A message that states its own remedy (a `help: ` line) is printed with it, and
 * `genericHelp` adds the remedy of the generic configuration error only to a message that states
 * none, before its `more: ` line.
 */
export function configProblemLines(
  problem: { readonly message: string; readonly path?: string | undefined },
  genericHelp: boolean,
): ReadonlyArray<string> {
  const lines = problem.message.split("\n");
  const remedyAt = lines.findIndex(isRemedyLine);
  const body = remedyAt === -1 ? lines : lines.slice(0, remedyAt);
  const remedy = remedyAt === -1 ? [] : lines.slice(remedyAt);
  const statesHelp = remedy.some((line) => line.startsWith("help: "));
  const { path } = problem;
  const namesPath =
    path !== undefined &&
    body.some((line) => line.startsWith(`${path}: `) || line.startsWith(`  ${path}: `));
  return [
    `error: ${body.join("\n")}`,
    ...(path && !namesPath ? [`  at: ${path}`] : []),
    ...(statesHelp || !genericHelp ? [] : [CONFIG_HELP]),
    ...remedy,
  ];
}

/** The lines a configuration phax does not read is reported with: the problem, the file it
 *  names (when it names one), and how to fix it. A configuration with layers in the 0.47 shape
 *  is reported by its message alone, under an `error: ` label: the message names each such layer
 *  and the command that upgrades them. */
function configErrorLines(err: ConfigValidationError): ReadonlyArray<string> {
  if (err instanceof OlderConfigLayersError) return [`error: ${err.message}`];
  return configProblemLines(err, true);
}

/** The same lines as one text, for a declared error's sentence. */
export function configErrorText(err: ConfigValidationError): string {
  return configErrorLines(err).join("\n");
}

export function reportConfigError(err: ConfigValidationError, out: OutputPort): void {
  for (const line of configErrorLines(err)) out.error(line);
}
