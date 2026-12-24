import type { PullRequestCandidate } from "../../ports/github.js";

/**
 * The pull request publish may adopt as its own: the first candidate that is open, from this
 * repository and at the commit phax pushed. Null when none qualifies.
 */
export function adoptablePullRequest(
  candidates: ReadonlyArray<PullRequestCandidate>,
  pushedCommit: string,
): PullRequestCandidate | null {
  return (
    candidates.find(
      (candidate) =>
        candidate.state === "OPEN" &&
        !candidate.isCrossRepository &&
        candidate.headRefOid === pushedCommit,
    ) ?? null
  );
}
