/**
 * What a resume runs with: the security mode and provider priority the run recorded, whatever its
 * configuration or the home's model-routing.json now say (spec run-state-truth §5.3, §5.5, §5.6,
 * §5.9). Pure: the resume use case reads the recorded values, the configuration's profile,
 * model-routing.json's list and the resume's `--provider-priority`, and this answers what the
 * resume runs with, what it owes run-status.json and what it reports.
 *
 * - The recorded mode always wins. Drift is reported when the configuration's `security.profile`
 *   now differs from what it said when the run started (the run's snapshot as it stood before this
 *   resume; for a run with no snapshot, the recorded mode when it came from the configuration),
 *   and from the recorded mode, `isolated` included. A run started with `--security` over another
 *   profile is not drift until the configuration changes. A run records only `secure` or
 *   `unsafe`, so the effective mode is never `isolated`.
 * - Without a flag the recorded priority wins. Drift is reported only for a `model-routing`
 *   source whose list model-routing.json no longer holds.
 * - A flag equal to the recorded list changes nothing: the answer is the one without it.
 * - A flag that differs becomes the priority, with source `flag`, and is owed to run-status.json
 *   before the restarted phase starts. The priority it replaces is reported; model-routing.json's
 *   list is then not what the resume would otherwise read, so no priority drift is reported.
 */
import type { RecordedPriority, RecordedSecurity } from "../schemas/status.js";
import type { NonEmptyArray } from "./routing/priorityOverride.js";
import type { ProviderId } from "./routing/types.js";
import type { SecurityMode } from "./security/types.js";

export interface ResumeRecordedInput {
  /** The security mode the run recorded, with its source. */
  readonly recordedSecurity: RecordedSecurity;
  /** The provider priority the run recorded (at start, or by a resume's flag), with its source. */
  readonly recordedPriority: RecordedPriority;
  /** The run's configuration's `security.profile`: its snapshot's, or the reloaded one. */
  readonly configProfile: SecurityMode;
  /** The file that sets `configProfile`, as the snapshot names it; null when it is the default. */
  readonly configProfileFile: string | null;
  /**
   * The `security.profile` the run's configuration snapshot gave before this resume (what the
   * configuration said when the run started, or at its last reload), or null when the run had no
   * snapshot.
   */
  readonly snapshotProfile: SecurityMode | null;
  /** model-routing.json's `providerPriority` in the home now (the built-in one when absent). */
  readonly routingPriority: NonEmptyArray<ProviderId>;
  /** The resume's `--provider-priority`, or undefined when it was not given. */
  readonly flagPriority: NonEmptyArray<ProviderId> | undefined;
}

/** The configuration now says another `security.profile` than it did when the run started. */
interface ModeDrift {
  readonly recorded: RecordedSecurity["mode"];
  readonly current: SecurityMode;
  /** The file that now sets the profile; null when it is the default. */
  readonly file: string | null;
}

/** model-routing.json lists another priority than the `model-routing`-sourced recorded one. */
interface PriorityDrift {
  readonly recorded: NonEmptyArray<ProviderId>;
  readonly current: NonEmptyArray<ProviderId>;
}

/** The resume's `--provider-priority` replaces the recorded priority. */
interface PriorityReplaced {
  readonly given: NonEmptyArray<ProviderId>;
  readonly replaced: NonEmptyArray<ProviderId>;
}

export interface ResumeRecorded {
  /** The mode every session of the resume runs with: the recorded one, never `isolated`. */
  readonly security: RecordedSecurity;
  /** The priority the resume routes by, with its source. */
  readonly providerPriority: RecordedPriority;
  /**
   * The list owed to run-status.json, recorded with source `flag` before the restarted phase
   * starts (a flag that differs from the recorded list), or null when the recorded one stands.
   */
  readonly priorityToRecord: NonEmptyArray<ProviderId> | null;
  /** The configuration's profile changed since the run started, or null. */
  readonly modeDrift: ModeDrift | null;
  /** model-routing.json's list differs from a `model-routing`-sourced recorded one, or null. */
  readonly priorityDrift: PriorityDrift | null;
  /** The resume's flag replaces the recorded priority, or null. */
  readonly priorityReplaced: PriorityReplaced | null;
}

function sameList(a: ReadonlyArray<ProviderId>, b: ReadonlyArray<ProviderId>): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** What a resume runs with, owes run-status.json and reports. */
export function resumeRecorded(input: ResumeRecordedInput): ResumeRecorded {
  const { recordedSecurity, recordedPriority, configProfile, routingPriority, flagPriority } =
    input;
  // What the configuration said when the run started: its snapshot's profile, or, for a run with
  // no snapshot, the recorded mode when the configuration gave it (unknown after a flag).
  const startProfile =
    input.snapshotProfile ?? (recordedSecurity.source === "config" ? recordedSecurity.mode : null);
  const modeDrift: ModeDrift | null =
    startProfile === null ||
    configProfile === startProfile ||
    configProfile === recordedSecurity.mode
      ? null
      : { recorded: recordedSecurity.mode, current: configProfile, file: input.configProfileFile };

  if (flagPriority !== undefined && !sameList(flagPriority, recordedPriority.providers)) {
    return {
      security: recordedSecurity,
      providerPriority: { providers: flagPriority, source: "flag" },
      priorityToRecord: flagPriority,
      modeDrift,
      priorityDrift: null,
      priorityReplaced: { given: flagPriority, replaced: recordedPriority.providers },
    };
  }

  const priorityDrift: PriorityDrift | null =
    recordedPriority.source === "model-routing" &&
    !sameList(routingPriority, recordedPriority.providers)
      ? { recorded: recordedPriority.providers, current: routingPriority }
      : null;
  return {
    security: recordedSecurity,
    providerPriority: recordedPriority,
    priorityToRecord: null,
    modeDrift,
    priorityDrift,
    priorityReplaced: null,
  };
}
