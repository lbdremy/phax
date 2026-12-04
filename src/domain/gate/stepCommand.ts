/**
 * A step's command as phax.json and gate-attribution.json write it: one
 * command string, or a pipe of two that phax connects without a shell.
 * src/schemas/gateAttribution.ts declares the same shape as a schema.
 */

/** Which command gives a pipe's step its exit. */
export type PipeExit = "last" | "first-failure";

/** The producer's standard output streamed into the consumer's standard input. */
export interface PipeCommand {
  readonly pipe: readonly [string, string];
  readonly exit: PipeExit;
}

export type StepCommand = string | PipeCommand;

export function isPipe(command: StepCommand): command is PipeCommand {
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

/**
 * The command strings phax spawns for a step command, in order: a string gives
 * itself, a pipe its producer then its consumer, a list its elements' strings.
 * What the agent is granted and what plan lint checks a required command against.
 */
export function stepCommandStrings(
  command: StepCommand | readonly StepCommand[],
): readonly string[] {
  const one = (single: StepCommand): readonly string[] => (isPipe(single) ? single.pipe : [single]);
  return isList(command) ? command.flatMap(one) : one(command);
}

function isList(command: StepCommand | readonly StepCommand[]): command is readonly StepCommand[] {
  return Array.isArray(command);
}
