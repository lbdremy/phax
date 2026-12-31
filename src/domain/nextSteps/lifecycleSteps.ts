// The steps that follow an answer or a refusal of the session, lifecycle and handoff commands.
import { phaxStep, stepRunFrom, unwrittenStep } from "./step.js";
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

/** A removed lock: looking at where the run stands. */
export const lockRemovedSteps = (run: string): readonly NextStep[] => [
  phaxStep(["session-info", run], "See where the run stands.", "none"),
];

/** There was no lock: nothing changed. */
export const noLockSteps = (_answered: true): readonly NextStep[] => [];

/** Every run of a preview is kept: phax never suggests losing commits. */
export const keptRunsSteps = (_answered: true): readonly NextStep[] => [];

/** The runs were deleted: they are gone. */
export const prunedRunsSteps = (_answered: true): readonly NextStep[] => [];

/** The handoff is accepted: the agent's turn can end. */
export const acceptedHandoffSteps = (_answered: true): readonly NextStep[] => [];

/** An archived run: the preview of its deletion. `prune` deletes only the runs of the current
 *  project, so for a run of another one, `elsewhere`, the step says where to run it. */
export const archivedSteps = ({
  run,
  elsewhere,
}: {
  readonly run: string;
  readonly elsewhere?: string | undefined;
}): readonly NextStep[] => {
  const step = phaxStep(
    ["prune", run, "--dry-run"],
    "See what deleting the run would free.",
    "none",
  );
  return [
    elsewhere === undefined ? step : stepRunFrom(step, `a checkout of project \`${elsewhere}\``),
  ];
};

/** A preview of a prune with runs to delete: deleting exactly those runs. Never `--force`. */
export const pruneDeletableSteps = (runs: readonly string[]): readonly NextStep[] => [
  phaxStep(["prune", ...runs, "--yes"], "Delete these runs for good.", "operator"),
];

/** Justifying the deviations that no justification covers: the reason is the caller's to give. A
 *  path is written as the reconciliation lists it, which is how `justify` accepts it. When one
 *  would read as an option, the paths go after `--`. */
export const uncoveredDeviationSteps = (paths: readonly string[]): readonly NextStep[] => {
  const reason = [{ missing: "reason" }] as const;
  return [
    unwrittenStep(
      "Say why these files differ from the plan",
      paths.some((path) => path.startsWith("-"))
        ? ["handoff", "justify", "--why", reason, "--", ...paths]
        : ["handoff", "justify", ...paths, "--why", reason],
      "none",
    ),
  ];
};

/** A handoff draft with nothing left to justify or add: checking it. */
export const checkHandoffSteps = (_draft: true): readonly NextStep[] => [
  phaxStep(["handoff", "check"], "Check the handoff.", "none"),
];

/** A required section the draft leaves empty: adding to it. `delivered` is the only section the
 *  format requires to hold a value. */
export const missingFieldSteps = (field: "delivered"): readonly NextStep[] => [
  unwrittenStep("Fill the field", ["handoff", "add", field, [{ missing: "value" }]], "none"),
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

/** Giving up a fix run in review that blocks the archive of the run it targets: its findings stay
 *  open, and a person decides. */
export const archiveFixRunFirstStep = (fixRun: string): NextStep =>
  phaxStep(
    ["archive", fixRun],
    "Give the fix run up first, unless it can still land; its findings stay open.",
    "operator",
  );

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
