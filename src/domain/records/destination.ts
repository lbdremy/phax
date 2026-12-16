import type { RecordsDestination } from "../../schemas/recordsConfig.js";
import { classifyGhFailure } from "./ghFailure.js";

/** The source repo's detected visibility, as reported by the host. */
export type RepoVisibility = "public" | "private" | "unknown";

/**
 * What the host answered about the source repo's visibility: the visibility,
 * and gh's own first stderr line when the query failed (else null).
 */
export interface VisibilityReading {
  readonly visibility: RepoVisibility;
  readonly ghError: string | null;
}

export type RecordsDestinationRefusalReason =
  | "public-source-in-repo"
  | "unacknowledged-unknown-visibility";

export interface RecordsDestinationInput {
  readonly transcript: boolean;
  readonly destination: RecordsDestination;
  readonly visibility: VisibilityReading;
}

interface RecordsDestinationAllowed {
  readonly kind: "allowed";
  readonly destination: RecordsDestination;
}

interface RecordsDestinationRefused {
  readonly kind: "refused";
  readonly reason: RecordsDestinationRefusalReason;
  readonly destination: RecordsDestination;
  readonly message: string;
  readonly remedy: string;
}

export type RecordsDestinationDecision = RecordsDestinationAllowed | RecordsDestinationRefused;

/**
 * Decide whether the configured destination may be written to, from the
 * source repo's detected visibility (spec §5.4). Detection guards the
 * configured choice, it never picks one: every branch below either allows
 * the destination the config already names, or refuses it with a named
 * reason and remedy — there is no third outcome that substitutes a
 * different destination.
 */
export function decideRecordsDestination(
  input: RecordsDestinationInput,
): RecordsDestinationDecision {
  const { transcript, destination } = input;
  const { visibility, ghError } = input.visibility;

  // A dedicated records repo serves exactly one project and carries no
  // source code, so it is allowed whatever the source repo's visibility.
  if (destination.kind === "repo") {
    return { kind: "allowed", destination };
  }

  // A skeleton record carries no transcript, so an in-repo destination is
  // safe whatever the visibility.
  if (!transcript) {
    return { kind: "allowed", destination };
  }

  if (visibility === "public") {
    return {
      kind: "refused",
      reason: "public-source-in-repo",
      destination,
      message:
        "this repo is public, and transcripts are enabled with records in-repo, so records would be published with the code",
      remedy: "set a records repo, or disable transcripts",
    };
  }

  if (visibility === "unknown" && destination.acknowledgedUnknownVisibility !== true) {
    const failureClass = classifyGhFailure(ghError);
    const cause = ghError === null ? "" : ` — gh: ${ghError}`;
    return {
      kind: "refused",
      reason: "unacknowledged-unknown-visibility",
      destination,
      message: `this repo's visibility could not be determined${cause}, and transcripts are enabled with an in-repo destination`,
      remedy:
        failureClass === "network"
          ? "retry once the network is back"
          : failureClass === "auth"
            ? "run `gh auth login`, then retry"
            : "set `records.destination.acknowledgedUnknownVisibility` to `true` once you have confirmed this repo is private, or disable transcripts",
    };
  }

  return { kind: "allowed", destination };
}
