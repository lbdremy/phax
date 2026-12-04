/**
 * A step's command as phax.json and gate-attribution.json write it: one
 * command string, or a pipe of two that phax connects without a shell.
 * src/schemas/gateAttribution.ts declares the same shape as a schema.
 *
 * `PipeExit`, `PipeCommand` and `isPipe` stay module-private until a reader
 * outside this module needs them: knip refuses an export nothing imports.
 */

/** Which command gives a pipe's step its exit. */
type PipeExit = "last" | "first-failure";

/** The producer's standard output streamed into the consumer's standard input. */
interface PipeCommand {
  readonly pipe: readonly [string, string];
  readonly exit: PipeExit;
}

export type StepCommand = string | PipeCommand;

function isPipe(command: StepCommand): command is PipeCommand {
  return typeof command !== "string";
}

function displayOne(command: StepCommand): string {
  return isPipe(command) ? `${command.pipe[0]} | ${command.pipe[1]}` : command;
}

/**
 * The one printed form of a step command: a string as written, a pipe as
 * `<producer> | <consumer>`, a list as its elements' forms joined by `; `.
 */
export function displayStepCommand(command: StepCommand | readonly StepCommand[]): string {
  return isList(command) ? command.map(displayOne).join("; ") : displayOne(command);
}

function isList(command: StepCommand | readonly StepCommand[]): command is readonly StepCommand[] {
  return Array.isArray(command);
}
