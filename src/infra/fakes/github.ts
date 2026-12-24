import { Effect, Layer } from "effect";
import type { BranchName } from "../../domain/branded.js";
import type { RepoVisibility, VisibilityReading } from "../../domain/records/destination.js";
import {
  GitHub,
  type GitHubOps,
  GitHubError,
  type PullRequestCandidate,
  type PullRequestState,
} from "../../ports/github.js";

export type { PullRequestCandidate };

export type GitHubCall =
  | { method: "isAvailable" }
  | { method: "isAuthenticated"; repo: string }
  | { method: "repoRecognized"; repo: string }
  | { method: "visibility"; repo: string }
  | { method: "defaultBaseBranch"; repo: string }
  | { method: "repoWebUrl"; repo: string }
  | { method: "findPullRequestForBranch"; branch: string; repo: string }
  | {
      method: "createPullRequest";
      branch: string;
      base: string;
      title: string;
      bodyFile: string;
      repo: string;
    }
  | { method: "commentOnPullRequest"; pullRequest: string; body: string; repo: string }
  | { method: "pullRequestState"; pullRequest: string; repo: string }
  | { method: "createIssue"; repo: string; title: string; bodyFile: string }
  | { method: "createGist"; description: string; file: string; public: boolean };

export class FakeGitHubImpl implements GitHubOps {
  readonly calls: GitHubCall[] = [];

  available = true;
  authenticated = true;
  recognized = true;
  // Defaults to "private" — the common happy-path case — so existing tests
  // that never call setVisibility() keep an in-repo destination allowed.
  configuredVisibility: RepoVisibility = "private";
  private visibilityError: string | null = null;
  configuredDefaultBranch = "main";
  configuredWebUrl = "https://github.com/example/repo";
  private nextRepoWebUrlError: string | undefined;
  readonly existingPrs = new Map<string, string>();
  /** The head commit of a pull request seeded through `seedExistingPr`. */
  existingPrHead = "0".repeat(40);
  private readonly seededPullRequests = new Map<string, readonly PullRequestCandidate[]>();
  createdPrUrl = "https://github.com/owner/repo/pull/1";
  createdIssueUrl = "https://github.com/owner/repo/issues/1";
  createdGistUrl = "https://gist.github.com/owner/abc123";
  private nextCreatePrError: string | undefined;
  private nextCommentError: string | undefined;
  private commentsPosted = 0;
  /** Every pull request reads as open unless `setPullRequestState` says otherwise. */
  configuredPullRequestState: PullRequestState = "open";
  private nextPullRequestStateError: string | undefined;
  private nextCreateIssueError: string | undefined;
  private nextCreateGistError: string | undefined;

  setAvailable(value: boolean): void {
    this.available = value;
  }

  setAuthenticated(value: boolean): void {
    this.authenticated = value;
  }

  setRepoRecognized(value: boolean): void {
    this.recognized = value;
  }

  setVisibility(value: RepoVisibility): void {
    this.configuredVisibility = value;
    this.visibilityError = null;
  }

  /** Make `visibility` read as unknown, carrying gh's first stderr line. */
  failVisibility(firstLine: string): void {
    this.configuredVisibility = "unknown";
    this.visibilityError = firstLine;
  }

  setDefaultBranch(branch: string): void {
    this.configuredDefaultBranch = branch;
  }

  setWebUrl(url: string): void {
    this.configuredWebUrl = url;
  }

  failNextRepoWebUrl(stderr: string): void {
    this.nextRepoWebUrlError = stderr;
  }

  /** An open, same-repository pull request at `existingPrHead` (set it to the branch's tip to be adopted). */
  seedExistingPr(branch: string, url: string): void {
    this.existingPrs.set(branch, url);
  }

  /** The candidates the host reports for the pull requests whose head branch is `branch`. */
  seedPullRequests(branch: string, candidates: readonly PullRequestCandidate[]): void {
    this.seededPullRequests.set(branch, candidates);
  }

  setCreatedPrUrl(url: string): void {
    this.createdPrUrl = url;
  }

  failNextCreatePr(stderr: string): void {
    this.nextCreatePrError = stderr;
  }

  failNextComment(stderr: string): void {
    this.nextCommentError = stderr;
  }

  setPullRequestState(state: PullRequestState): void {
    this.configuredPullRequestState = state;
  }

  failNextPullRequestState(stderr: string): void {
    this.nextPullRequestStateError = stderr;
  }

  setCreatedIssueUrl(url: string): void {
    this.createdIssueUrl = url;
  }

  setCreatedGistUrl(url: string): void {
    this.createdGistUrl = url;
  }

  failNextCreateIssue(stderr: string): void {
    this.nextCreateIssueError = stderr;
  }

  failNextCreateGist(stderr: string): void {
    this.nextCreateGistError = stderr;
  }

  isAvailable(): Effect.Effect<boolean, GitHubError> {
    this.calls.push({ method: "isAvailable" });
    return Effect.succeed(this.available);
  }

  isAuthenticated(repo: string): Effect.Effect<boolean, GitHubError> {
    this.calls.push({ method: "isAuthenticated", repo });
    return Effect.succeed(this.authenticated);
  }

  repoRecognized(repo: string): Effect.Effect<boolean, GitHubError> {
    this.calls.push({ method: "repoRecognized", repo });
    return Effect.succeed(this.recognized);
  }

  visibility(repo: string): Effect.Effect<VisibilityReading, GitHubError> {
    this.calls.push({ method: "visibility", repo });
    return Effect.succeed({
      visibility: this.configuredVisibility,
      ghError: this.visibilityError,
    });
  }

  defaultBaseBranch(repo: string): Effect.Effect<string, GitHubError> {
    this.calls.push({ method: "defaultBaseBranch", repo });
    return Effect.succeed(this.configuredDefaultBranch);
  }

  repoWebUrl(repo: string): Effect.Effect<string, GitHubError> {
    this.calls.push({ method: "repoWebUrl", repo });
    if (this.nextRepoWebUrlError !== undefined) {
      const stderr = this.nextRepoWebUrlError;
      this.nextRepoWebUrlError = undefined;
      return Effect.fail(
        new GitHubError({
          message: `gh repo view failed: ${stderr}`,
          command: "gh repo view --json url",
          stderr,
          exitCode: 1,
        }),
      );
    }
    return Effect.succeed(this.configuredWebUrl);
  }

  findPullRequestForBranch(
    branch: BranchName,
    repo: string,
  ): Effect.Effect<ReadonlyArray<PullRequestCandidate>, GitHubError> {
    this.calls.push({ method: "findPullRequestForBranch", branch, repo });
    const seeded = this.seededPullRequests.get(branch);
    if (seeded !== undefined) return Effect.succeed(seeded);
    const url = this.existingPrs.get(branch);
    if (url === undefined) return Effect.succeed([]);
    return Effect.succeed([
      {
        url,
        state: "OPEN",
        isCrossRepository: false,
        headRepositoryOwner: "owner",
        headRefOid: this.existingPrHead,
      },
    ]);
  }

  createPullRequest(input: {
    branch: BranchName;
    base: string;
    title: string;
    bodyFile: string;
    repo: string;
  }): Effect.Effect<string, GitHubError> {
    this.calls.push({
      method: "createPullRequest",
      branch: input.branch as string,
      base: input.base,
      title: input.title,
      bodyFile: input.bodyFile,
      repo: input.repo,
    });
    if (this.nextCreatePrError !== undefined) {
      const stderr = this.nextCreatePrError;
      this.nextCreatePrError = undefined;
      return Effect.fail(
        new GitHubError({
          message: `gh pr create failed: ${stderr}`,
          command: "gh pr create",
          stderr,
          exitCode: 1,
        }),
      );
    }
    return Effect.succeed(this.createdPrUrl);
  }

  commentOnPullRequest(input: {
    pullRequest: string;
    body: string;
    repo: string;
  }): Effect.Effect<string, GitHubError> {
    this.calls.push({
      method: "commentOnPullRequest",
      pullRequest: input.pullRequest,
      body: input.body,
      repo: input.repo,
    });
    if (this.nextCommentError !== undefined) {
      const stderr = this.nextCommentError;
      this.nextCommentError = undefined;
      return Effect.fail(
        new GitHubError({
          message: `gh pr comment failed: ${stderr}`,
          command: "gh pr comment",
          stderr,
          exitCode: 1,
        }),
      );
    }
    this.commentsPosted += 1;
    return Effect.succeed(`${input.pullRequest}#issuecomment-${this.commentsPosted}`);
  }

  pullRequestState(input: {
    pullRequest: string;
    repo: string;
  }): Effect.Effect<PullRequestState, GitHubError> {
    this.calls.push({
      method: "pullRequestState",
      pullRequest: input.pullRequest,
      repo: input.repo,
    });
    if (this.nextPullRequestStateError !== undefined) {
      const stderr = this.nextPullRequestStateError;
      this.nextPullRequestStateError = undefined;
      return Effect.fail(
        new GitHubError({
          message: `gh pr view failed: ${stderr}`,
          command: "gh pr view",
          stderr,
          exitCode: 1,
        }),
      );
    }
    return Effect.succeed(this.configuredPullRequestState);
  }

  createIssue(input: {
    repo: string;
    title: string;
    bodyFile: string;
  }): Effect.Effect<string, GitHubError> {
    this.calls.push({
      method: "createIssue",
      repo: input.repo,
      title: input.title,
      bodyFile: input.bodyFile,
    });
    if (this.nextCreateIssueError !== undefined) {
      const stderr = this.nextCreateIssueError;
      this.nextCreateIssueError = undefined;
      return Effect.fail(
        new GitHubError({
          message: `gh issue create failed: ${stderr}`,
          command: "gh issue create",
          stderr,
          exitCode: 1,
        }),
      );
    }
    return Effect.succeed(this.createdIssueUrl);
  }

  createGist(input: {
    description: string;
    file: string;
    public: boolean;
  }): Effect.Effect<string, GitHubError> {
    this.calls.push({
      method: "createGist",
      description: input.description,
      file: input.file,
      public: input.public,
    });
    if (this.nextCreateGistError !== undefined) {
      const stderr = this.nextCreateGistError;
      this.nextCreateGistError = undefined;
      return Effect.fail(
        new GitHubError({
          message: `gh gist create failed: ${stderr}`,
          command: "gh gist create",
          stderr,
          exitCode: 1,
        }),
      );
    }
    return Effect.succeed(this.createdGistUrl);
  }
}

export const makeFakeGitHub = () => {
  const impl = new FakeGitHubImpl();
  const layer = Layer.succeed(GitHub, impl);
  return { impl, layer } as const;
};
