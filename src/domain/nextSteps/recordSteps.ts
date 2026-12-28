// The steps that repair a record phax could not write or push.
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
