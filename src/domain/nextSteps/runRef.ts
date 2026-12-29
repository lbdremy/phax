// How a step names a run, so that the caller can run its command: the run's short name, which from
// another project finds no run, or another run of the same short name, and there its qualified name.
import { Result } from "effect";
import type { NextStep } from "../../schemas/nextStep.js";
import { parseRunRef } from "../runRef.js";
import { commandLine } from "./render.js";

/** The run as the steps of an answer name it: its short name, as resume-instructions.md does, or
 *  its qualified name for a run of another project, which its short name does not find from here. */
export const stepRef = (run: {
  readonly shortName: string;
  readonly qualifiedName: string;
  readonly crossProject: boolean;
}): string => (run.crossProject ? run.qualifiedName : run.shortName);

/** The commands of a refusal whose first argument is the run. */
const RUN_COMMANDS: ReadonlySet<string> = new Set([
  "resume",
  "enter",
  "enter-phase",
  "reset-phase",
]);

/** A refusal's sentence and the steps of its remedy. */
interface Refused {
  readonly message: string;
  readonly steps: readonly NextStep[];
}

/** The refusal of a call that named the run `ref`: when `ref` is a qualified name, each command on
 *  the run names it so, in the steps and where the sentence writes the same command. */
export function namingRunAs(ref: string, refused: Refused): Refused {
  const parsed = parseRunRef(ref);
  if (Result.isFailure(parsed) || parsed.success.namespace === undefined) return refused;
  const { shortName } = parsed.success;
  let { message } = refused;
  const steps = refused.steps.map((step) => {
    if (step.argv === null) return step;
    const [phax, command = "", run, ...rest] = step.argv;
    if (run !== shortName || !RUN_COMMANDS.has(command)) return step;
    const argv = [phax, command, ref, ...rest] as const;
    message = message.replaceAll(commandLine(step.argv), commandLine(argv));
    return { ...step, argv };
  });
  return { message, steps };
}
