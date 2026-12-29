// The steps that repair a record phax could not write or push, and that follow a records answer.
import { absurd } from "effect";
import type { NextStep } from "../../schemas/nextStep.js";
import type { RecordsBranchState } from "../records/branchState.js";
import { phaxStep } from "./step.js";

/** Making the dedicated records clone that does not exist yet. */
export const RECORDS_SYNC_STEP = phaxStep(
  ["records", "sync"],
  "Set up the records clone, so that the next records are written.",
  "none",
);

/** Bringing a records branch that is behind its remote up to date. */
export const RECORDS_SYNC_THEN_PUSH_STEP = phaxStep(
  ["records", "sync"],
  "Bring the records branch up to date, then push it.",
  "none",
);

/** Replaying the local records on a remote branch that holds others. */
export const RECORDS_REPLAY_STEP = phaxStep(
  ["records", "sync", "--replay"],
  "Replay the local records on the remote branch, then push it.",
  "none",
);

/** Listing the records a failed push left pending. */
export const RECORDS_STATUS_STEP = phaxStep(
  ["records", "status"],
  "List the records that stay pending.",
  "none",
);

// ── After a records answer ─────────────────────────────────────────────────

/** Records are not configured: configuring them. */
export const recordsDisabledSteps = (_answered: true): readonly NextStep[] => [
  phaxStep(["records", "init"], "Configure the records of this project.", "none"),
];

/** Records were configured, and the first sync was refused. */
export const recordsSyncRefusedSteps = (_answered: true): readonly NextStep[] => [
  phaxStep(["records", "sync"], "Sync again, once its cause is fixed.", "none"),
];

export const recordsConfiguredSteps = (_answered: true): readonly NextStep[] => [];

/** Records that are not pushed: only git pushes the records branch. */
export const recordsAheadSteps = (_answered: true): readonly NextStep[] => [
  {
    argv: null,
    why: "Push the records branch with git: no phax command pushes it.",
    approval: "none",
  },
];

export const recordsLevelSteps = (_answered: true): readonly NextStep[] => [];

/** The local records branch lacks what the remote holds: fetching it. */
export const recordsNotFetchedSteps = (_answered: true): readonly NextStep[] => [
  phaxStep(["records", "sync"], "Fetch the records branch.", "none"),
];

export const recordsDivergedSteps = (_answered: true): readonly NextStep[] => [
  phaxStep(["records", "sync", "--replay"], "Replay the local records onto the remote.", "none"),
];

export const recordsListedSteps = (_answered: true): readonly NextStep[] => [];

export const recordsExplainedSteps = (_answered: true): readonly NextStep[] => [];

/** The state of a `records status` answer, by how the local records branch stands to the remote's.
 *  Before anything is written or fetched, there is no local branch either. A branch behind its
 *  remote is brought level by the same sync as a missing one. */
export function recordsStatusStateOf(branch: {
  readonly state: RecordsBranchState;
  readonly localTip: string | null;
}): "not-fetched" | "diverged" | "ahead" | "level" {
  if (branch.localTip === null) return "not-fetched";
  switch (branch.state) {
    case "no-local-branch":
    case "behind":
      return "not-fetched";
    case "diverged":
    case "unrelated":
      return "diverged";
    case "ahead":
    case "no-remote-branch":
      return "ahead";
    case "in-sync":
      return "level";
    default:
      return absurd(branch.state);
  }
}
