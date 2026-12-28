// What a session's record owes its reader when it was not written or not pushed, for the three
// sessions that write one: headless authoring, decide and revise. Each is a sentence, with the
// step of the phax command it names.
import { absurd } from "effect";
import type { FollowUp } from "../domain/errors.js";
import { commandLine } from "../domain/nextSteps/render.js";
import { RECORDS_REPLAY_STEP, RECORDS_SYNC_STEP } from "../domain/nextSteps/recordSteps.js";
import type { RecordWriteResult } from "./recordPlumbing.js";
import { recordsPushFollowUp } from "./recordsBranch.js";
import type { RecordsPushResult } from "./recordsSync.js";

/** The session a record is of, as its sentences name it. */
type RecordedSession = "authoring" | "decision" | "revision";

type SessionRecordStatus =
  | RecordWriteResult
  | { readonly kind: "write-failed"; readonly message: string };

/** What a record's outcome owes, or undefined when there is nothing to say (written, or records
 *  off). A refused destination names its remedy, as phase records do. */
export function sessionRecordFollowUp(
  session: RecordedSession,
  record: SessionRecordStatus,
  followingFailedSession = false,
): FollowUp | undefined {
  switch (record.kind) {
    case "written":
      // Kept on a diverged or unrelated records branch: the note names the replay.
      return record.branchNote === null
        ? undefined
        : { text: `${session} ${record.branchNote}`, next: [RECORDS_REPLAY_STEP] };
    case "records-off":
      return undefined;
    case "deferred-destination": {
      const problem = `${session} record not written — the dedicated records clone is not configured`;
      const next = [RECORDS_SYNC_STEP];
      return {
        text: `${problem} (run \`${commandLine(RECORDS_SYNC_STEP.argv)}\`)`,
        problem,
        next,
      };
    }
    case "refused": {
      const after = followingFailedSession ? ", following the failed session" : "";
      return {
        text: `${session} record refused${after}: ${record.message} (remedy: ${record.remedy})`,
        next: [],
      };
    }
    case "write-failed":
      return {
        text: `failed to write the ${session} record (${record.message})`,
        next: [],
      };
    default:
      return absurd(record);
  }
}

/** What a record's push owes, or undefined unless it failed: the record stays pending. */
export function sessionRecordPushFollowUp(
  session: RecordedSession,
  push: RecordsPushResult | { readonly kind: "no-record" },
): FollowUp | undefined {
  return push.kind === "failed" ? recordsPushFollowUp(push, `${session} record`) : undefined;
}
