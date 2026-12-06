// The confirmation convention of a command that acts (spec agent-cli-ergonomics): `--dry-run`
// previews and changes nothing, `--yes` acts, and a call that would act with neither is refused
// with exit 15 and a sentence naming both flags. `--dry-run` wins over `--yes`. Pure: the
// definitions read the decision and choose preview, refuse or act.

/** What a confirming call does: preview only, act, or refuse for want of a confirmation. */
export type Confirmation = "dry-run" | "yes" | "required";

/** The exit of a call refused for want of a confirmation. */
export const CONFIRMATION_REQUIRED_EXIT = 15;

/** The confirmation of a call from its two flags: `--dry-run` wins over `--yes`, and neither
 *  means the call must be confirmed. */
export function confirmationOf(flags: {
  readonly dryRun: boolean;
  readonly yes: boolean;
}): Confirmation {
  if (flags.dryRun) return "dry-run";
  if (flags.yes) return "yes";
  return "required";
}

/** The sentence of a refused call: the command, what it would do, and the two flags that settle
 *  it. */
export function confirmationRequiredMessage(command: string, action: string): string {
  return `${command} refused: it would ${action}; pass --yes to proceed or --dry-run to preview only`;
}
