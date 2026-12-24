import { Context, Data, Effect } from "effect";
import type { BranchName } from "../domain/branded.js";
import type { VisibilityReading } from "../domain/records/destination.js";

export class GitHubError extends Data.TaggedError("GitHubError")<{
  message: string;
  command: string;
  stderr?: string | undefined;
  exitCode?: number | undefined;
  args?: readonly string[];
}> {}

/** A pull request's state as the host reports it: open, merged, or closed without a merge. */
export type PullRequestState = "open" | "merged" | "closed";

/**
 * One pull request whose head branch carries the name asked about, as the host reports it:
 * its state, whether its head lives in a fork, the head repository's owner and the head commit.
 */
export interface PullRequestCandidate {
  readonly url: string;
  readonly state: "OPEN" | "CLOSED" | "MERGED";
  readonly isCrossRepository: boolean;
  readonly headRepositoryOwner: string;
  readonly headRefOid: string;
}

export interface GitHubOps {
  isAvailable(): Effect.Effect<boolean, GitHubError>;
  isAuthenticated(repo: string): Effect.Effect<boolean, GitHubError>;
  repoRecognized(repo: string): Effect.Effect<boolean, GitHubError>;
  /**
   * The source repo's visibility, as the host reports it. `"unknown"` covers
   * every case where the host cannot be asked authoritatively — the CLI is
   * unavailable, the repo is on a non-GitHub host, or the query fails —
   * never guessed as `"private"` (spec §5.4 requires an explicit
   * acknowledgement before an unknown visibility is treated as safe).
   * `ghError` is the host's own first stderr line when the query failed,
   * never a guess; null otherwise.
   */
  visibility(repo: string): Effect.Effect<VisibilityReading, GitHubError>;
  defaultBaseBranch(repo: string): Effect.Effect<string, GitHubError>;
  /**
   * The repository's `https://` web URL, as the host reports it. Never
   * rebuilt from a git remote: a remote URL's shape says nothing reliable
   * about where the host serves the repository's pages.
   */
  repoWebUrl(repo: string): Effect.Effect<string, GitHubError>;
  /** Every pull request on the head branch, in any state, as the host reports it. */
  findPullRequestForBranch(
    branch: BranchName,
    repo: string,
  ): Effect.Effect<ReadonlyArray<PullRequestCandidate>, GitHubError>;
  createPullRequest(input: {
    branch: BranchName;
    base: string;
    title: string;
    bodyFile: string;
    repo: string;
  }): Effect.Effect<string, GitHubError>;
  /**
   * Posts one comment whose text is `body` on the pull request named by its
   * URL. Answers the comment's URL (gh's trimmed stdout), or the pull
   * request's URL when gh prints nothing. Fails with a GitHubError when gh
   * fails or cannot run, carrying gh's stderr.
   */
  commentOnPullRequest(input: {
    pullRequest: string;
    body: string;
    repo: string;
  }): Effect.Effect<string, GitHubError>;
  /**
   * The state of the pull request named by its URL, as the host reports it.
   * Fails with a GitHubError when gh fails or cannot run, carrying gh's
   * stderr, or when its answer is not a state phax knows: never guessed.
   */
  pullRequestState(input: {
    pullRequest: string;
    repo: string;
  }): Effect.Effect<PullRequestState, GitHubError>;
  createIssue(input: {
    repo: string;
    title: string;
    bodyFile: string;
  }): Effect.Effect<string, GitHubError>;
  createGist(input: {
    description: string;
    file: string;
    public: boolean;
  }): Effect.Effect<string, GitHubError>;
}

export class GitHub extends Context.Service<GitHub, GitHubOps>()("phax/GitHub") {}
