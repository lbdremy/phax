// The steps that follow an answer or a refusal of the session, lifecycle and handoff commands.
import { phaxStep, unwrittenStep } from "./step.js";
import type { NextStep } from "../../schemas/nextStep.js";

/** The preview of a phase's reset: the reset itself. */
export const resetPreviewSteps = ({
  run,
  phaseId,
}: {
  readonly run: string;
  readonly phaseId: string;
}): readonly NextStep[] => [
  phaxStep(["reset-phase", run, phaseId, "--yes"], "Reset the phase.", "operator"),
];

/** A phase that was reset: resuming the run, which runs the phase again. */
export const phaseResetSteps = (run: string): readonly NextStep[] => [
  phaxStep(["resume", run, "--yes"], "Run the phase again.", "none"),
];

/** Removing a run's lock, which `phax unlock` does once its holder has ended. */
export const unlockStep = (run: string): NextStep =>
  phaxStep(["unlock", run], "Remove the lock once the process that holds it has ended.", "none");

/** Taking up the close of a stop again, when an earlier close did not finish. */
export const resumeCloseStep = (run: string): NextStep =>
  phaxStep(["resume", run, "--yes"], "Take up the close again, unless it still runs.", "operator");

/** Closing the stop of a run that has not landed, so that it finishes. */
export const closeStopStep = (run: string): NextStep =>
  phaxStep(["resume", run, "--yes"], "Close the stop and let the run finish first.", "operator");

/** Archiving a run that `phax prune` refuses because it is not archived. */
export const archiveFirstStep = (run: string): NextStep =>
  phaxStep(["archive", run], "Archive the run first, then prune it.", "none");

/** Listing what `phax handoff justify` accepts. */
export const HANDOFF_DEVIATIONS_STEP = phaxStep(
  ["handoff", "deviations"],
  "List the deviations of this phase.",
  "none",
);

/** The accepted ways to select runs after a refused selection. They keep what the call asked
 *  for: a deletion with `--yes`, else a preview. */
export function pruneSelectionSteps(call: {
  readonly names: readonly string[];
  readonly delete: boolean;
}): readonly NextStep[] {
  const mode = call.delete ? "--yes" : "--dry-run";
  const approval = call.delete ? "operator" : "none";
  const verb = call.delete ? "Delete" : "Preview the deletion of";
  const all = phaxStep(["prune", "--all", mode], `${verb} every archived run.`, approval);
  if (call.names.length > 0) {
    return [
      all,
      phaxStep(["prune", ...call.names, mode], `${verb} the named runs only.`, approval),
    ];
  }
  return [
    all,
    unwrittenStep(`${verb} the runs you name`, ["prune", [{ missing: "run" }], mode], approval),
  ];
}
