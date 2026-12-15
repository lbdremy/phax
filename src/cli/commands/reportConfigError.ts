import type { OutputPort } from "../../ports/output.js";
import { type ConfigValidationError, OlderConfigLayersError } from "../../domain/errors.js";

/** The lines an invalid configuration is reported with: the error, the file it names (when it
 *  names one), and how to fix it: the field, then `phax validate`; the editor checks a layer
 *  against the published schema its `$schema` names, so no command refreshes it. A
 *  configuration with layers in the 0.47 shape is reported by its message alone, under an
 *  `error: ` label: the message names each such layer and the command that upgrades them. */
function configErrorLines(err: ConfigValidationError): ReadonlyArray<string> {
  if (err instanceof OlderConfigLayersError) return [`error: ${err.message}`];
  return [
    `Config error: ${err.message}`,
    ...(err.path ? [`  at: ${err.path}`] : []),
    `Fix the reported field(s) in phax.json, or in the overlay the error names (phax.local.json or the phax home's config.json), then run \`phax validate\` to recheck. ` +
      `Your editor validates each layer against the published schema its \`$schema\` names.`,
  ];
}

/** The same lines as one text, for a declared error's sentence. */
export function configErrorText(err: ConfigValidationError): string {
  return configErrorLines(err).join("\n");
}

export function reportConfigError(err: ConfigValidationError, out: OutputPort): void {
  for (const line of configErrorLines(err)) out.error(line);
}
