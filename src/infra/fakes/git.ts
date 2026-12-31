import { Effect, Layer } from "effect";
import { createHash } from "node:crypto";
import type { BranchName, WorktreePath } from "../../domain/branded.js";
import {
  Git,
  type GitOps,
  GitError,
  type GitTreeEntry,
  type GitWorktreeEntry,
  type WriteTreeCommitInput,
  type CommitDiff,
  type CommitFiles,
  type RangeCommit,
} from "../../ports/git.js";
import type { ChangedPath } from "../../domain/interactive/worktreeChange.js";
import type { NameStatusEntry } from "../../domain/reconciliation/types.js";
import type { ProtectedObservation } from "../../domain/security/protectedPaths.js";
import type { StatusEntry } from "../../domain/workingTree.js";

// Deterministic 40-hex object id derived from bytes, so the fake round-trips
// blobs and trees without a real hash. Not git-compatible; collision-free enough
// for tests.
function fakeOidFromBytes(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (const byte of bytes) {
    h ^= byte;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0").repeat(5).slice(0, 40);
}

function fakeOidFromString(input: string): string {
  return fakeOidFromBytes(new TextEncoder().encode(input));
}

// The id git gives a blob of `bytes` (`git hash-object`), so a modelled
// worktree's blob ids match the real adapter's.
function gitBlobId(bytes: Uint8Array): string {
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

export interface FakeAuthor {
  readonly name: string;
  readonly email: string;
  readonly date: string;
}

const DEFAULT_FAKE_AUTHOR: FakeAuthor = {
  name: "Fake Author",
  email: "fake@example.com",
  date: "1700000000 +0000",
};

export type GitCall =
  | { method: "mergeBase"; repo: string; a: string; b: string }
  | { method: "listCommitFiles"; repo: string; tip: string; exclude: string | null }
  | { method: "recommit"; repo: string; commit: string; parent: string }
  | { method: "updateRef"; repo: string; ref: string; newSha: string; expectedOld: string | null }
  | { method: "fetchBranch"; repo: string; remote: string; branch: string }
  | { method: "workingTreeStatus"; repo: string }
  | { method: "currentBranch"; repo: string }
  | { method: "createBranch"; branch: string; from: string; repo: string }
  | { method: "branchExists"; branch: string; repo: string }
  | { method: "repoTopLevel"; path: string }
  | { method: "isIgnored"; repo: string; path: string }
  | { method: "isTracked"; repo: string; path: string }
  | { method: "ensureInfoExclude"; repo: string; line: string }
  | { method: "deleteBranch"; name: string; force: boolean; repo: string }
  | { method: "addWorktree"; branch: string; path: string; repo: string }
  | { method: "removeWorktree"; path: string; force: boolean; repo: string }
  | { method: "commit"; repo: string; subject: string; body: string }
  | { method: "dirtyPaths"; repo: string; paths: readonly string[] }
  | {
      method: "commitPaths";
      repo: string;
      paths: readonly string[];
      subject: string;
      body: string;
    }
  | { method: "diffNoIndex"; repo: string; beforePath: string; afterPath: string; label: string }
  | { method: "worktreeIsClean"; path: string }
  | { method: "pruneWorktrees"; repo: string }
  | { method: "diffNameStatus"; path: string }
  | { method: "remoteExists"; remote: string; repo: string }
  | { method: "pushBranch"; branch: string; remote: string; repo: string }
  | { method: "headCommit"; repo: string }
  | { method: "commitDiff"; repo: string; commit: string }
  | { method: "commitMessage"; repo: string; commit: string }
  | { method: "commitExists"; commit: string; repo: string }
  | { method: "changedFilesSince"; baseline: string; repo: string }
  | {
      method: "writeTreeCommit";
      repo: string;
      branch: string;
      message: string;
      paths: readonly string[];
    }
  | { method: "resolveRef"; repo: string; ref: string }
  | { method: "readTree"; repo: string; treeish: string }
  | { method: "readBlob"; repo: string; oid: string }
  | { method: "cloneRepo"; remote: string; path: string }
  | { method: "fetchRemote"; remote: string; repo: string }
  | { method: "remoteUrl"; remote: string; repo: string }
  | { method: "committerName"; repo: string }
  | { method: "authorIdentity"; repo: string }
  | { method: "listRefs"; repo: string; prefix: string }
  | {
      method: "countUnpreservedCommits";
      repo: string;
      branch: string;
      deleting: readonly string[];
    }
  | { method: "listWorktrees"; repo: string }
  | { method: "commitBefore"; repo: string; instant: string }
  | { method: "blobSizes"; repo: string; commit: string; paths: readonly string[] }
  | { method: "headTree"; path: string }
  | { method: "snapshotWorktree"; path: string }
  | { method: "commitChangedPaths"; repo: string; commit: string }
  | { method: "commitsSince"; repo: string; tip: string; since: string }
  | { method: "patchIds"; repo: string; commits: readonly string[] }
  | { method: "changedPathsBetween"; path: string; fromTree: string; toTree: string }
  | { method: "worktreeTree"; path: string }
  | { method: "restoreWorktreeToTree"; path: string; from: string; to: string }
  | { method: "blobIds"; path: string; tree: string; paths: readonly string[] }
  | { method: "observeWorktree"; path: string; base: string }
  | { method: "restorePaths"; path: string; tree: string; paths: readonly string[] }
  | { method: "diffTrees"; repo: string; fromTree: string; toTree: string }
  | { method: "commitTree"; worktree: string; tree: string; subject: string; body: string }
  | { method: "rebaseOnto"; worktree: string; upstream: string; onto: string }
  | { method: "fastForward"; worktree: string; branch: string; from: string; to: string };

type RebaseOntoAnswer = Effect.Success<ReturnType<GitOps["rebaseOnto"]>>;
type FastForwardAnswer = Effect.Success<ReturnType<GitOps["fastForward"]>>;

export class FakeGitImpl implements GitOps {
  readonly calls: GitCall[] = [];
  readonly cleanWorktrees = new Set<string>();
  readonly worktreeIsCleanQueue = new Map<string, boolean[]>();
  readonly diffNameStatusQueue = new Map<string, NameStatusEntry[]>();
  /** What `workingTreeStatus` answers: no entry while the repository is clean. */
  repoStatus: readonly StatusEntry[] = [];
  activeBranch: BranchName = "main" as BranchName;
  readonly existingBranches = new Set<string>();
  readonly deletedBranches: { name: string; force: boolean; repo: string }[] = [];
  /** Tracks which branches are currently checked out in a worktree.
   * Maps branch → worktree path; used to simulate git's "already checked out" error. */
  readonly checkedOutBranches = new Map<string, string>();

  setCleanWorktree(path: string, clean: boolean): void {
    if (clean) {
      this.cleanWorktrees.add(path);
    } else {
      this.cleanWorktrees.delete(path);
    }
  }

  /** A dirty repository holds one modified file. */
  setRepoIsClean(clean: boolean): void {
    this.repoStatus = clean ? [] : [{ status: " M", path: "dirty.txt" }];
  }

  setActiveBranch(branch: BranchName): void {
    this.activeBranch = branch;
  }

  addExistingBranch(branch: string): void {
    this.existingBranches.add(branch);
  }

  enqueueWorktreeIsClean(path: string, ...values: boolean[]): void {
    const queue = this.worktreeIsCleanQueue.get(path) ?? [];
    queue.push(...values);
    this.worktreeIsCleanQueue.set(path, queue);
  }

  enqueueDiffNameStatus(path: string, entries: NameStatusEntry[]): void {
    this.diffNameStatusQueue.set(path, entries);
  }

  readonly existingRemotes = new Set<string>();
  readonly pushedBranches = new Set<string>();
  private nextAddWorktreeError: string | undefined;
  private nextPushBranchError: string | undefined;

  headCommitValue = "0".repeat(40);
  readonly existingCommits = new Set<string>([this.headCommitValue]);
  readonly changedFilesSinceResults = new Map<string, string[]>();

  setHeadCommit(sha: string): void {
    this.headCommitValue = sha;
    this.existingCommits.add(sha);
  }

  setChangedFilesSince(baseline: string, files: string[]): void {
    this.changedFilesSinceResults.set(baseline, files);
  }

  addExistingRemote(remote: string): void {
    this.existingRemotes.add(remote);
  }

  failNextPushBranch(stderr: string): void {
    this.nextPushBranchError = stderr;
  }

  failNextWorktreeAdd(stderr: string): void {
    this.nextAddWorktreeError = stderr;
  }

  workingTreeStatus(repo: string): Effect.Effect<readonly StatusEntry[], GitError> {
    this.calls.push({ method: "workingTreeStatus", repo });
    return Effect.succeed(this.repoStatus);
  }

  currentBranch(repo: string): Effect.Effect<BranchName, GitError> {
    this.calls.push({ method: "currentBranch", repo });
    return Effect.succeed(this.activeBranch);
  }

  createBranch(branch: BranchName, from: BranchName, repo: string): Effect.Effect<void, GitError> {
    this.calls.push({ method: "createBranch", branch, from, repo });
    this.existingBranches.add(branch);
    // The new branch points where `from` does: its recorded ref, else a
    // deterministic sha derived from its name, so `resolveRef` answers a full
    // sha for every branch phax creates.
    this.fakeRefs.set(
      `refs/heads/${branch}`,
      this.fakeRefs.get(`refs/heads/${from}`) ?? fakeOidFromString(`branch:${from}`),
    );
    return Effect.void;
  }

  branchExists(branch: BranchName, repo: string): Effect.Effect<boolean, GitError> {
    this.calls.push({ method: "branchExists", branch, repo });
    return Effect.succeed(this.existingBranches.has(branch));
  }

  private readonly repoTopLevels = new Map<string, string | null>();
  private readonly ignoredPaths = new Map<string, boolean>();

  setRepoTopLevel(path: string, top: string | null): void {
    this.repoTopLevels.set(path, top);
  }

  setIgnored(repo: string, path: string, ignored: boolean): void {
    this.ignoredPaths.set(`${repo}\0${path}`, ignored);
  }

  repoTopLevel(path: string): Effect.Effect<string | null, GitError> {
    this.calls.push({ method: "repoTopLevel", path });
    return Effect.succeed(this.repoTopLevels.get(path) ?? null);
  }

  isIgnored(repo: string, path: string): Effect.Effect<boolean, GitError> {
    this.calls.push({ method: "isIgnored", repo, path });
    return Effect.succeed(
      this.ignoredPaths.get(`${repo}\0${path}`) ?? this.excludedByInfo(repo, path),
    );
  }

  private readonly trackedPaths = new Set<string>();

  /** Marks `path` as held in `repo`'s index (a tracked file, directory or gitlink). */
  setTracked(repo: string, path: string): void {
    this.trackedPaths.add(`${repo}\0${path}`);
  }

  isTracked(repo: string, path: string): Effect.Effect<boolean, GitError> {
    this.calls.push({ method: "isTracked", repo, path });
    return Effect.succeed(this.trackedPaths.has(`${repo}\0${path}`));
  }

  private nextDeleteBranchError: string | undefined;

  failNextDeleteBranch(stderr: string): void {
    this.nextDeleteBranchError = stderr;
  }

  deleteBranch(name: BranchName, force: boolean, repo: string): Effect.Effect<void, GitError> {
    this.calls.push({ method: "deleteBranch", name, force, repo });
    if (this.nextDeleteBranchError !== undefined) {
      const stderr = this.nextDeleteBranchError;
      this.nextDeleteBranchError = undefined;
      return Effect.fail(
        new GitError({
          message: `git branch delete failed: ${stderr}`,
          command: `git branch ${force ? "-D" : "-d"} -- ${name}`,
          args: ["branch", force ? "-D" : "-d", "--", name],
          stderr,
          stderrExcerpt: stderr,
          exitCode: 1,
        }),
      );
    }
    this.deletedBranches.push({ name, force, repo });
    this.existingBranches.delete(name);
    this.checkedOutBranches.delete(name);
    this.fakeRefs.delete(`refs/heads/${name}`);
    return Effect.void;
  }

  addWorktree(branch: BranchName, path: WorktreePath, repo: string): Effect.Effect<void, GitError> {
    this.calls.push({ method: "addWorktree", branch, path, repo });
    if (this.nextAddWorktreeError !== undefined) {
      const stderr = this.nextAddWorktreeError;
      this.nextAddWorktreeError = undefined;
      return Effect.fail(
        new GitError({
          message: `git worktree add failed: ${stderr}`,
          command: `git worktree add ${path} ${branch}`,
          args: ["worktree", "add", path, branch],
          stderr,
          stderrExcerpt: stderr,
          exitCode: 128,
        }),
      );
    }
    const existingPath = this.checkedOutBranches.get(branch);
    if (existingPath !== undefined) {
      return Effect.fail(
        new GitError({
          message: `'${branch}' is already checked out at '${existingPath}'`,
          command: `git worktree add ${path} ${branch}`,
        }),
      );
    }
    this.checkedOutBranches.set(branch, path);
    this.worktreeRepos.set(path, repo);
    return Effect.void;
  }

  /** The repository each worktree added through `addWorktree` belongs to. */
  private readonly worktreeRepos = new Map<string, string>();
  /** The lines of each repository's `info/exclude`, keyed by its main checkout. */
  readonly infoExcludes = new Map<string, string[]>();

  ensureInfoExclude(repo: string, line: string): Effect.Effect<boolean, GitError> {
    this.calls.push({ method: "ensureInfoExclude", repo, line });
    const main = this.worktreeRepos.get(repo) ?? repo;
    const lines = this.infoExcludes.get(main) ?? [];
    if (lines.includes(line)) return Effect.succeed(false);
    this.infoExcludes.set(main, [...lines, line]);
    return Effect.succeed(true);
  }

  // Whether an info/exclude line of the repository `repo` belongs to ignores
  // the top-level `path`: only the anchored `/<path>` form is modelled.
  private excludedByInfo(repo: string, path: string): boolean {
    const main = this.worktreeRepos.get(repo) ?? repo;
    return (this.infoExcludes.get(main) ?? []).includes(`/${path}`);
  }

  removeWorktree(path: WorktreePath, force: boolean, repo: string): Effect.Effect<void, GitError> {
    this.calls.push({ method: "removeWorktree", path, force, repo });
    const index = this.worktreeEntries.findIndex((entry) => entry.path === (path as string));
    if (index !== -1) this.worktreeEntries.splice(index, 1);
    return Effect.void;
  }

  commit(repo: string, subject: string, body: string): Effect.Effect<void, GitError> {
    this.calls.push({ method: "commit", repo, subject, body });
    return Effect.void;
  }

  readonly dirtyPathsSet = new Set<string>();

  /** Marks exactly these paths as dirty; `dirtyPaths(repo, paths)` returns
   * the intersection of its `paths` argument with this set. */
  setDirtyPaths(paths: readonly string[]): void {
    this.dirtyPathsSet.clear();
    for (const path of paths) this.dirtyPathsSet.add(path);
  }

  private readonly dirtyPathsQueue: (readonly string[])[] = [];

  /** Queues the exact result of the next `dirtyPaths` call (FIFO), bypassing the
   * `dirtyPathsSet` intersection. Use this to distinguish a caller's pre-write and
   * post-write `dirtyPaths` calls within one use case invocation — `setDirtyPaths`
   * alone can't, since it answers every call identically. */
  enqueueDirtyPaths(paths: readonly string[]): void {
    this.dirtyPathsQueue.push(paths);
  }

  dirtyPaths(repo: string, paths: readonly string[]): Effect.Effect<readonly string[], GitError> {
    this.calls.push({ method: "dirtyPaths", repo, paths });
    const queued = this.dirtyPathsQueue.shift();
    if (queued !== undefined) return Effect.succeed(queued);
    return Effect.succeed(paths.filter((path) => this.dirtyPathsSet.has(path)));
  }

  private nextCommitPathsError: string | undefined;

  failNextCommitPaths(stderr: string): void {
    this.nextCommitPathsError = stderr;
  }

  commitPaths(
    repo: string,
    paths: readonly string[],
    subject: string,
    body: string,
  ): Effect.Effect<void, GitError> {
    this.calls.push({ method: "commitPaths", repo, paths, subject, body });
    if (this.nextCommitPathsError !== undefined) {
      const stderr = this.nextCommitPathsError;
      this.nextCommitPathsError = undefined;
      return Effect.fail(
        new GitError({
          message: `git commit failed: ${stderr}`,
          command: `git commit -m ${subject}`,
          stderr,
          stderrExcerpt: stderr,
          exitCode: 1,
        }),
      );
    }
    return Effect.void;
  }

  /** What `diffNoIndex` returns: a scripted diff text, empty by default. */
  diffNoIndexValue = "";

  diffNoIndex(
    repo: string,
    beforePath: string,
    afterPath: string,
    label: string,
  ): Effect.Effect<string, GitError> {
    this.calls.push({ method: "diffNoIndex", repo, beforePath, afterPath, label });
    return Effect.succeed(this.diffNoIndexValue);
  }

  worktreeIsClean(path: WorktreePath): Effect.Effect<boolean, GitError> {
    this.calls.push({ method: "worktreeIsClean", path });
    const queue = this.worktreeIsCleanQueue.get(path);
    if (queue !== undefined && queue.length > 0) {
      return Effect.succeed(queue.shift()!);
    }
    return Effect.succeed(this.cleanWorktrees.has(path as string));
  }

  pruneWorktrees(repo: string): Effect.Effect<void, GitError> {
    this.calls.push({ method: "pruneWorktrees", repo });
    const kept = this.worktreeEntries.filter((entry) => !entry.prunable);
    this.worktreeEntries.splice(0, this.worktreeEntries.length, ...kept);
    return Effect.void;
  }

  diffNameStatus(path: WorktreePath): Effect.Effect<readonly NameStatusEntry[], GitError> {
    this.calls.push({ method: "diffNameStatus", path });
    return Effect.succeed(this.diffNameStatusQueue.get(path as string) ?? []);
  }

  remoteExists(remote: string, repo: string): Effect.Effect<boolean, GitError> {
    this.calls.push({ method: "remoteExists", remote, repo });
    return Effect.succeed(this.existingRemotes.has(remote));
  }

  pushBranch(branch: BranchName, remote: string, repo: string): Effect.Effect<void, GitError> {
    this.calls.push({ method: "pushBranch", branch, remote, repo });
    if (this.nextPushBranchError !== undefined) {
      const stderr = this.nextPushBranchError;
      this.nextPushBranchError = undefined;
      return Effect.fail(
        new GitError({
          message: `git push failed: ${stderr}`,
          command: `git push --set-upstream ${remote} ${branch}`,
          args: ["push", "--set-upstream", remote, branch],
          stderr,
          stderrExcerpt: stderr,
          exitCode: 1,
        }),
      );
    }
    this.pushedBranches.add(branch);
    return Effect.void;
  }

  headCommit(repo: string): Effect.Effect<string, GitError> {
    this.calls.push({ method: "headCommit", repo });
    return Effect.succeed(this.headCommitValue);
  }

  /** Patches by commit; a commit with none set has an empty patch. */
  readonly commitPatches = new Map<string, string>();

  /** The patch from `commitPatches`, the changes from the repo's `diffNameStatusQueue`. */
  commitDiff(repo: string, commit: string): Effect.Effect<CommitDiff, GitError> {
    this.calls.push({ method: "commitDiff", repo, commit });
    return Effect.succeed({
      patch: this.commitPatches.get(commit) ?? "",
      changes: this.diffNameStatusQueue.get(repo) ?? [],
    });
  }

  /** Messages by commit; a commit with none set has an empty message. */
  readonly commitMessages = new Map<string, string>();

  commitMessage(repo: string, commit: string): Effect.Effect<string, GitError> {
    this.calls.push({ method: "commitMessage", repo, commit });
    return Effect.succeed(this.commitMessages.get(commit) ?? "");
  }

  commitExists(commit: string, repo: string): Effect.Effect<boolean, GitError> {
    this.calls.push({ method: "commitExists", commit, repo });
    return Effect.succeed(this.existingCommits.has(commit));
  }

  changedFilesSince(baseline: string, repo: string): Effect.Effect<readonly string[], GitError> {
    this.calls.push({ method: "changedFilesSince", baseline, repo });
    return Effect.succeed(this.changedFilesSinceResults.get(baseline) ?? []);
  }

  // In-memory git object store backing the records plumbing. Refs map to commit
  // shas; commits carry their tree and parent; trees list blob entries; blobs
  // hold raw bytes.
  readonly fakeBlobs = new Map<string, Uint8Array>();
  readonly fakeTrees = new Map<string, GitTreeEntry[]>();
  readonly fakeCommits = new Map<
    string,
    { tree: string; parent: string | null; message: string; author: FakeAuthor }
  >();
  /** The branches each remote holds, `remote` → `branch` → tip sha. */
  readonly fakeRemoteBranches = new Map<string, Map<string, string>>();

  /** Sets (or, with null, removes) the tip of `branch` on `remote`, as a push from elsewhere would. */
  setRemoteBranch(remote: string, branch: string, sha: string | null): void {
    const branches = this.fakeRemoteBranches.get(remote) ?? new Map<string, string>();
    if (sha === null) branches.delete(branch);
    else branches.set(branch, sha);
    this.fakeRemoteBranches.set(remote, branches);
  }

  /** Sets a remote-tracking ref (`refs/remotes/<remote>/<branch>`) without a fetch. */
  setRemoteTrackingRef(remote: string, branch: string, sha: string): void {
    this.fakeRefs.set(`refs/remotes/${remote}/${branch}`, sha);
  }

  /** Adds a commit to the graph without moving a ref; returns its sha. */
  addFakeCommit(input: {
    parent: string | null;
    paths: readonly string[];
    message?: string;
    author?: FakeAuthor;
  }): string {
    const entries: GitTreeEntry[] = input.paths
      .map((path) => {
        const content = new TextEncoder().encode(`${path}\n`);
        const oid = fakeOidFromBytes(content);
        this.fakeBlobs.set(oid, content);
        return { mode: "100644", type: "blob" as const, oid, path };
      })
      .toSorted((a, b) => a.path.localeCompare(b.path));
    const tree = fakeOidFromString(`tree:${entries.map((e) => `${e.oid} ${e.path}`).join("\n")}`);
    this.fakeTrees.set(tree, entries);
    const message = input.message ?? "fake commit";
    const sha = fakeOidFromString(
      `commit:${this.fakeWriteCounter++}:${tree}:${input.parent ?? ""}:${message}`,
    );
    this.fakeCommits.set(sha, {
      tree,
      parent: input.parent,
      message,
      author: input.author ?? DEFAULT_FAKE_AUTHOR,
    });
    return sha;
  }

  private staleTipError(ref: string, expected: string | null, actual: string | null): GitError {
    const command = `git update-ref --stdin ${ref}`;
    return new GitError({
      message: `${ref} is at ${actual ?? "nothing"}, expected ${expected ?? "no ref"}`,
      command,
      stderr: `cannot lock ref '${ref}': is at ${actual ?? "nothing"} but expected ${expected ?? "nothing"}`,
      exitCode: 128,
    });
  }

  /** `tip` and its ancestors, nearest first. */
  private ancestorsOf(tip: string): string[] {
    const chain: string[] = [];
    let cursor: string | null = tip;
    while (cursor !== null && this.fakeCommits.has(cursor)) {
      chain.push(cursor);
      cursor = this.fakeCommits.get(cursor)!.parent;
    }
    return chain;
  }

  mergeBase(repo: string, a: string, b: string): Effect.Effect<string | null, GitError> {
    this.calls.push({ method: "mergeBase", repo, a, b });
    const ofB = new Set(this.ancestorsOf(b));
    return Effect.succeed(this.ancestorsOf(a).find((sha) => ofB.has(sha)) ?? null);
  }

  listCommitFiles(
    repo: string,
    tip: string,
    exclude: string | null,
  ): Effect.Effect<readonly CommitFiles[], GitError> {
    this.calls.push({ method: "listCommitFiles", repo, tip, exclude });
    const excluded = new Set(exclude === null ? [] : this.ancestorsOf(exclude));
    return Effect.succeed(
      this.ancestorsOf(tip)
        .filter((sha) => !excluded.has(sha))
        .toReversed()
        .map((sha) => {
          const tree = this.fakeCommits.get(sha)!.tree;
          return { sha, tree, paths: (this.fakeTrees.get(tree) ?? []).map((e) => e.path) };
        }),
    );
  }

  recommit(repo: string, commit: string, parent: string): Effect.Effect<string, GitError> {
    this.calls.push({ method: "recommit", repo, commit, parent });
    const original = this.fakeCommits.get(commit);
    if (original === undefined || !this.fakeCommits.has(parent)) {
      return Effect.fail(
        new GitError({
          message: `unknown commit: ${original === undefined ? commit : parent}`,
          command: `git cat-file commit ${commit}`,
        }),
      );
    }
    const sha = fakeOidFromString(
      `recommit:${this.fakeWriteCounter++}:${original.tree}:${parent}:${original.message}`,
    );
    this.fakeCommits.set(sha, { ...original, parent });
    return Effect.succeed(sha);
  }

  updateRef(
    repo: string,
    ref: string,
    newSha: string,
    expectedOld: string | null,
  ): Effect.Effect<void, GitError> {
    this.calls.push({ method: "updateRef", repo, ref, newSha, expectedOld });
    const actual = this.fakeRefs.get(ref) ?? null;
    if (actual !== expectedOld) return Effect.fail(this.staleTipError(ref, expectedOld, actual));
    this.fakeRefs.set(ref, newSha);
    return Effect.void;
  }

  fetchBranch(
    repo: string,
    remote: string,
    branch: BranchName,
  ): Effect.Effect<"fetched" | "absent", GitError> {
    this.calls.push({ method: "fetchBranch", repo, remote, branch });
    const tip = this.fakeRemoteBranches.get(remote)?.get(branch);
    if (tip === undefined) return Effect.succeed("absent");
    this.fakeRefs.set(`refs/remotes/${remote}/${branch}`, tip);
    return Effect.succeed("fetched");
  }
  readonly fakeRefs = new Map<string, string>();
  private fakeWriteCounter = 0;

  private nextWriteTreeCommitError: string | undefined;

  /** The next `writeTreeCommit` fails and creates no commit; the attempt is still logged. */
  failNextWriteTreeCommit(stderr: string): void {
    this.nextWriteTreeCommitError = stderr;
  }

  writeTreeCommit(input: WriteTreeCommitInput): Effect.Effect<string, GitError> {
    this.calls.push({
      method: "writeTreeCommit",
      repo: input.repo,
      branch: input.branch,
      message: input.message,
      paths: input.files.map((f) => f.path),
    });
    if (this.nextWriteTreeCommitError !== undefined) {
      const stderr = this.nextWriteTreeCommitError;
      this.nextWriteTreeCommitError = undefined;
      return Effect.fail(
        new GitError({
          message: `git commit-tree failed: ${stderr}`,
          command: `git commit-tree ${input.branch}`,
          stderr,
          stderrExcerpt: stderr,
          exitCode: 1,
        }),
      );
    }
    const ref = `refs/heads/${input.branch}`;
    const entries: GitTreeEntry[] = input.files
      .map((file) => {
        const oid = fakeOidFromBytes(file.content);
        this.fakeBlobs.set(oid, file.content);
        return { mode: "100644", type: "blob" as const, oid, path: file.path };
      })
      .toSorted((a, b) => a.path.localeCompare(b.path));
    const treeOid = fakeOidFromString(
      `tree:${entries.map((e) => `${e.oid} ${e.path}`).join("\n")}`,
    );
    this.fakeTrees.set(treeOid, entries);
    const actual = this.fakeRefs.get(ref) ?? null;
    if (actual !== input.expectedTip) {
      return Effect.fail(this.staleTipError(ref, input.expectedTip, actual));
    }
    const commitOid = fakeOidFromString(
      `commit:${this.fakeWriteCounter++}:${treeOid}:${input.parent ?? ""}:${input.message}`,
    );
    this.fakeCommits.set(commitOid, {
      tree: treeOid,
      parent: input.parent,
      message: input.message,
      author: DEFAULT_FAKE_AUTHOR,
    });
    this.fakeRefs.set(ref, commitOid);
    return Effect.succeed(commitOid);
  }

  /** Moves a branch's tip, as a commit on it or a reset would. */
  setBranchRef(branch: string, sha: string): void {
    this.fakeRefs.set(`refs/heads/${branch}`, sha);
  }

  resolveRef(repo: string, ref: string): Effect.Effect<string | null, GitError> {
    this.calls.push({ method: "resolveRef", repo, ref });
    const direct = this.fakeRefs.get(ref) ?? this.fakeRefs.get(`refs/heads/${ref}`);
    if (direct !== undefined) return Effect.succeed(direct);
    if (this.fakeCommits.has(ref)) return Effect.succeed(ref);
    return Effect.succeed(null);
  }

  readTree(repo: string, treeish: string): Effect.Effect<readonly GitTreeEntry[], GitError> {
    this.calls.push({ method: "readTree", repo, treeish });
    return this.treeEntriesOf(treeish);
  }

  private treeEntriesOf(treeish: string): Effect.Effect<readonly GitTreeEntry[], GitError> {
    let treeOid: string | undefined;
    const commit = this.fakeCommits.get(treeish);
    if (commit !== undefined) {
      treeOid = commit.tree;
    } else if (this.fakeTrees.has(treeish)) {
      treeOid = treeish;
    } else {
      const resolved = this.fakeRefs.get(treeish) ?? this.fakeRefs.get(`refs/heads/${treeish}`);
      if (resolved !== undefined) treeOid = this.fakeCommits.get(resolved)?.tree;
    }
    if (treeOid === undefined) {
      return Effect.fail(
        new GitError({
          message: `unknown tree-ish: ${treeish}`,
          command: `git ls-tree -r ${treeish}`,
        }),
      );
    }
    return Effect.succeed(this.fakeTrees.get(treeOid) ?? []);
  }

  readBlob(repo: string, oid: string): Effect.Effect<Uint8Array, GitError> {
    this.calls.push({ method: "readBlob", repo, oid });
    const content = this.fakeBlobs.get(oid);
    if (content === undefined) {
      return Effect.fail(
        new GitError({ message: `unknown blob: ${oid}`, command: `git cat-file blob ${oid}` }),
      );
    }
    return Effect.succeed(content);
  }

  // Maps a cloned path to the "origin" URL it was cloned from, so remoteUrl
  // can answer without a second, separate remote registry.
  readonly clonedPaths = new Map<string, string>();
  readonly unreachableRemotes = new Set<string>();

  /** Makes the next `cloneRepo(remote, ...)` for this remote fail, simulating
   * an unreachable host. */
  setUnreachableRemote(remote: string): void {
    this.unreachableRemotes.add(remote);
  }

  cloneRepo(remote: string, path: string): Effect.Effect<void, GitError> {
    this.calls.push({ method: "cloneRepo", remote, path });
    if (this.unreachableRemotes.has(remote)) {
      return Effect.fail(
        new GitError({
          message: `could not resolve "${remote}"`,
          command: `git clone -- ${remote} ${path}`,
        }),
      );
    }
    this.clonedPaths.set(path, remote);
    return Effect.void;
  }

  fetchRemote(remote: string, repo: string): Effect.Effect<void, GitError> {
    this.calls.push({ method: "fetchRemote", remote, repo });
    return Effect.void;
  }

  remoteUrl(remote: string, repo: string): Effect.Effect<string | null, GitError> {
    this.calls.push({ method: "remoteUrl", remote, repo });
    if (remote !== "origin") return Effect.succeed(null);
    return Effect.succeed(this.clonedPaths.get(repo) ?? null);
  }

  /** What `committerName` returns: the name git commits under, or null when none is set. */
  committerNameValue: string | null = null;

  setCommitterName(name: string | null): void {
    this.committerNameValue = name;
  }

  committerName(repo: string): Effect.Effect<string | null, GitError> {
    this.calls.push({ method: "committerName", repo });
    return Effect.succeed(this.committerNameValue);
  }

  /** What `authorIdentity` returns: the identity git authors under, or null when none is set. */
  authorIdentityValue: { readonly name: string; readonly email: string } | null = {
    name: "Ada Example",
    email: "ada@example.com",
  };

  setAuthorIdentity(identity: { readonly name: string; readonly email: string } | null): void {
    this.authorIdentityValue = identity;
  }

  authorIdentity(
    repo: string,
  ): Effect.Effect<{ readonly name: string; readonly email: string } | null, GitError> {
    this.calls.push({ method: "authorIdentity", repo });
    return Effect.succeed(this.authorIdentityValue);
  }

  readonly addedRefs = new Set<string>();
  readonly unpreservedCounts = new Map<string, number>();
  /** Worktrees `listWorktrees` reports; `pruneWorktrees` drops the prunable ones
   * and `removeWorktree` drops the one at its path. */
  readonly worktreeEntries: GitWorktreeEntry[] = [];

  /** Adds a full ref name (e.g. `refs/remotes/origin/x`) that `listRefs` reports
   * alongside `refs/heads/<existingBranches>`. */
  addRef(fullRef: string): void {
    this.addedRefs.add(fullRef);
  }

  /** Sets what `countUnpreservedCommits` returns for `branch` (default 0). */
  setUnpreservedCount(branch: string, count: number): void {
    this.unpreservedCounts.set(branch, count);
  }

  addWorktreeEntry(entry: GitWorktreeEntry): void {
    this.worktreeEntries.push(entry);
  }

  listRefs(repo: string, prefix: string): Effect.Effect<readonly string[], GitError> {
    this.calls.push({ method: "listRefs", repo, prefix });
    const refs = new Set<string>(this.addedRefs);
    for (const branch of this.existingBranches) refs.add(`refs/heads/${branch}`);
    return Effect.succeed(
      Array.from(refs)
        .filter((ref) => ref.startsWith(prefix))
        .toSorted(),
    );
  }

  countUnpreservedCommits(
    repo: string,
    branch: BranchName,
    deleting: readonly BranchName[],
  ): Effect.Effect<number, GitError> {
    this.calls.push({ method: "countUnpreservedCommits", repo, branch, deleting: [...deleting] });
    return Effect.succeed(this.unpreservedCounts.get(branch) ?? 0);
  }

  listWorktrees(repo: string): Effect.Effect<readonly GitWorktreeEntry[], GitError> {
    this.calls.push({ method: "listWorktrees", repo });
    return Effect.succeed([...this.worktreeEntries]);
  }

  /** Commits `commitBefore` sees, with their committer instants (ISO-8601). */
  private readonly datedCommits: { sha: string; instant: string }[] = [];
  /** Blob sizes per commit, keyed by path; a path absent here counts 0. */
  private readonly blobSizesByCommit = new Map<string, Record<string, number>>();
  /** Commits whose `blobSizes` call fails with a GitError. */
  private readonly failingBlobSizeCommits = new Set<string>();

  addDatedCommit(sha: string, instant: string, sizes: Record<string, number> = {}): void {
    this.datedCommits.push({ sha, instant });
    this.blobSizesByCommit.set(sha, { ...sizes });
  }

  failBlobSizes(commit: string): void {
    this.failingBlobSizeCommits.add(commit);
  }

  commitBefore(repo: string, instant: string): Effect.Effect<string | null, GitError> {
    this.calls.push({ method: "commitBefore", repo, instant });
    const before = Date.parse(instant);
    const older = this.datedCommits
      .filter((c) => Date.parse(c.instant) < before)
      .toSorted((a, b) => Date.parse(b.instant) - Date.parse(a.instant));
    return Effect.succeed(older[0]?.sha ?? null);
  }

  blobSizes(
    repo: string,
    commit: string,
    paths: readonly string[],
  ): Effect.Effect<Readonly<Record<string, number>>, GitError> {
    this.calls.push({ method: "blobSizes", repo, commit, paths: [...paths] });
    if (this.failingBlobSizeCommits.has(commit)) {
      return Effect.fail(
        new GitError({
          message: `FakeGit: cat-file failed at ${commit}`,
          command: "git cat-file --batch-check=%(objectsize)",
        }),
      );
    }
    const known = this.blobSizesByCommit.get(commit) ?? {};
    return Effect.succeed(Object.fromEntries(paths.map((p) => [p, known[p] ?? 0])));
  }

  /** HEAD's tree id per worktree path; a path absent here answers `headTreeDefault`. */
  readonly headTrees = new Map<string, string>();
  headTreeDefault = "e".repeat(40);
  /** Queued snapshot tree ids per worktree path (FIFO); an empty queue answers HEAD's tree. */
  private readonly snapshotQueue = new Map<string, string[]>();
  /** The changed paths between two trees, keyed `<from>..<to>`; absent means none. */
  readonly treeChanges = new Map<string, readonly ChangedPath[]>();

  enqueueSnapshots(path: string, ...trees: string[]): void {
    const queue = this.snapshotQueue.get(path) ?? [];
    queue.push(...trees);
    this.snapshotQueue.set(path, queue);
  }

  setTreeChanges(fromTree: string, toTree: string, changes: readonly ChangedPath[]): void {
    this.treeChanges.set(`${fromTree}..${toTree}`, changes);
  }

  headTree(path: string): Effect.Effect<string, GitError> {
    this.calls.push({ method: "headTree", path });
    return Effect.succeed(this.headTrees.get(path) ?? this.headTreeDefault);
  }

  snapshotWorktree(path: string): Effect.Effect<string, GitError> {
    this.calls.push({ method: "snapshotWorktree", path });
    const queued = this.snapshotQueue.get(path)?.shift();
    return Effect.succeed(queued ?? this.headTrees.get(path) ?? this.headTreeDefault);
  }

  private readonly changedByCommit = new Map<string, readonly string[]>();

  /** Scripts the paths `commitChangedPaths` answers for `commit`, sorted and unique. */
  setCommitChangedPaths(commit: string, paths: readonly string[]): void {
    this.changedByCommit.set(commit, [...new Set(paths)].toSorted());
  }

  commitChangedPaths(repo: string, commit: string): Effect.Effect<readonly string[], GitError> {
    this.calls.push({ method: "commitChangedPaths", repo, commit });
    const paths = this.changedByCommit.get(commit);
    return paths === undefined
      ? Effect.fail(
          new GitError({
            message: `Unknown commit ${commit}`,
            command: `git diff-tree ${commit}`,
          }),
        )
      : Effect.succeed(paths);
  }

  /** The commits `commitsSince` lists per tip, oldest first. */
  private readonly rangeCommitsByTip = new Map<string, RangeCommit[]>();
  /** The patch id `patchIds` answers per full sha; a sha absent here has none. */
  private readonly patchIdBySha = new Map<string, string>();

  /** Appends `commits` (oldest first) to what `commitsSince` lists from `tip`. */
  addRangeCommits(tip: string, ...commits: RangeCommit[]): void {
    this.rangeCommitsByTip.set(tip, [...(this.rangeCommitsByTip.get(tip) ?? []), ...commits]);
  }

  /** Scripts the patch id `patchIds` answers for `sha`. */
  setPatchId(sha: string, patchId: string): void {
    this.patchIdBySha.set(sha, patchId);
  }

  /** The seeded commits of `tip` committed at or after `since`; an unseeded tip fails. */
  commitsSince(
    repo: string,
    tip: string,
    since: string,
  ): Effect.Effect<readonly RangeCommit[], GitError> {
    this.calls.push({ method: "commitsSince", repo, tip, since });
    const commits = this.rangeCommitsByTip.get(tip);
    if (commits === undefined) {
      return Effect.fail(
        new GitError({ message: `Unknown revision ${tip}`, command: `git log ${tip}` }),
      );
    }
    const from = Date.parse(since);
    return Effect.succeed(commits.filter((c) => Date.parse(c.committedAt) >= from));
  }

  patchIds(
    repo: string,
    commits: readonly string[],
  ): Effect.Effect<ReadonlyMap<string, string>, GitError> {
    this.calls.push({ method: "patchIds", repo, commits: [...commits] });
    const ids = new Map<string, string>();
    for (const sha of commits) {
      const id = this.patchIdBySha.get(sha);
      if (id !== undefined) ids.set(sha, id);
    }
    return Effect.succeed(ids);
  }

  changedPathsBetween(
    path: string,
    fromTree: string,
    toTree: string,
  ): Effect.Effect<readonly ChangedPath[], GitError> {
    this.calls.push({ method: "changedPathsBetween", path, fromTree, toTree });
    return Effect.succeed(this.changesBetween(fromTree, toTree));
  }

  /** Scripted changes for the pair, else the diff of two trees the fake holds, else none. */
  private changesBetween(fromTree: string, toTree: string): readonly ChangedPath[] {
    if (fromTree === toTree) return [];
    const scripted = this.treeChanges.get(`${fromTree}..${toTree}`);
    if (scripted !== undefined) return scripted;
    const from = this.fakeTrees.get(fromTree);
    const to = this.fakeTrees.get(toTree);
    if (from === undefined || to === undefined) return [];
    const before = new Map(from.map((entry) => [entry.path, entry]));
    const after = new Map(to.map((entry) => [entry.path, entry]));
    const changes: ChangedPath[] = [];
    for (const path of [...new Set([...before.keys(), ...after.keys()])].toSorted()) {
      const a = before.get(path);
      const b = after.get(path);
      if (a === undefined) changes.push({ status: "A", path });
      else if (b === undefined) changes.push({ status: "D", path });
      else if (a.mode !== b.mode) changes.push({ status: "T", path });
      else if (a.oid !== b.oid) changes.push({ status: "M", path });
    }
    return changes;
  }

  /**
   * The modelled worktrees: per worktree path, the files git sees (tracked or
   * untracked and not ignored) and, apart, the ignored ones. A worktree with no
   * model is empty.
   */
  private readonly worktreeFiles = new Map<string, Map<string, string>>();
  private readonly ignoredWorktreeFiles = new Map<string, Map<string, string>>();

  private filesOf(worktree: string, ignored = false): Map<string, string> {
    const models = ignored ? this.ignoredWorktreeFiles : this.worktreeFiles;
    const files = models.get(worktree) ?? new Map<string, string>();
    models.set(worktree, files);
    return files;
  }

  /** Writes (or, with null, deletes) a file git sees in the modelled worktree. */
  setWorktreeFile(worktree: string, path: string, content: string | null): void {
    if (content === null) this.filesOf(worktree).delete(path);
    else this.filesOf(worktree).set(path, content);
  }

  /** Writes a file git ignores in the modelled worktree: no tree holds it, no restore touches it. */
  setIgnoredWorktreeFile(worktree: string, path: string, content: string): void {
    this.filesOf(worktree, true).set(path, content);
  }

  /** A modelled worktree file's content, ignored or not, or null when there is none. */
  worktreeFile(worktree: string, path: string): string | null {
    return this.filesOf(worktree).get(path) ?? this.filesOf(worktree, true).get(path) ?? null;
  }

  /** The modelled worktree as a tree the fake holds, `.phax-context/` left out. */
  worktreeTree(path: string): Effect.Effect<string, GitError> {
    this.calls.push({ method: "worktreeTree", path });
    const entries: GitTreeEntry[] = [...this.filesOf(path)]
      .filter(([file]) => file !== ".phax-context" && !file.startsWith(".phax-context/"))
      .map(([file, content]) => {
        const bytes = new TextEncoder().encode(content);
        const oid = gitBlobId(bytes);
        this.fakeBlobs.set(oid, bytes);
        return { mode: "100644", type: "blob" as const, oid, path: file };
      })
      .toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const tree = fakeOidFromString(`tree:${entries.map((e) => `${e.oid} ${e.path}`).join("\n")}`);
    this.fakeTrees.set(tree, entries);
    return Effect.succeed(tree);
  }

  /** Brings `paths` of the modelled worktree to their content in `tree`, deleting the ones it lacks. */
  private restoreModelled(worktree: string, tree: string, paths: readonly string[]): void {
    const entries = new Map((this.fakeTrees.get(tree) ?? []).map((entry) => [entry.path, entry]));
    for (const path of paths) {
      if (path === ".phax-context" || path.startsWith(".phax-context/")) continue;
      const entry = entries.get(path);
      const bytes = entry === undefined ? undefined : this.fakeBlobs.get(entry.oid);
      this.setWorktreeFile(
        worktree,
        path,
        bytes === undefined ? null : new TextDecoder().decode(bytes),
      );
    }
  }

  restoreWorktreeToTree(path: string, from: string, to: string): Effect.Effect<void, GitError> {
    this.calls.push({ method: "restoreWorktreeToTree", path, from, to });
    if (!this.fakeTrees.has(to)) {
      return Effect.fail(
        new GitError({ message: `unknown tree: ${to}`, command: `git read-tree ${to}` }),
      );
    }
    this.restoreModelled(
      path,
      to,
      this.changesBetween(from, to).map((change) => change.path),
    );
    return Effect.void;
  }

  blobIds(
    path: string,
    tree: string,
    paths: readonly string[],
  ): Effect.Effect<Readonly<Record<string, string>>, GitError> {
    this.calls.push({ method: "blobIds", path, tree, paths: [...paths] });
    if (paths.length === 0) return Effect.succeed({});
    return this.treeEntriesOf(tree).pipe(
      Effect.map((entries) => {
        const wanted = new Set(paths);
        const ids: Record<string, string> = {};
        for (const entry of entries) {
          if (entry.mode !== "160000" && wanted.has(entry.path)) ids[entry.path] = entry.oid;
        }
        return ids;
      }),
    );
  }

  private readonly observations = new Map<string, ProtectedObservation>();

  /** Scripts what `observeWorktree` answers for the worktree at `path`, whatever base is asked. */
  setObservation(path: string, observation: ProtectedObservation): void {
    this.observations.set(path, observation);
  }

  /** The scripted observation, else a clean worktree: every protected file of
   *  `base`'s tree the same, nothing else. An unknown `base` fails as `readTree` does. */
  observeWorktree(
    path: string,
    base: string,
    isProtected: (path: string) => boolean,
  ): Effect.Effect<ProtectedObservation, GitError> {
    this.calls.push({ method: "observeWorktree", path, base });
    const scripted = this.observations.get(path);
    if (scripted !== undefined) return Effect.succeed(scripted);
    return this.treeEntriesOf(base).pipe(
      Effect.map((entries) => ({
        entries: [],
        tracked: entries
          .filter((entry) => entry.mode !== "160000" && isProtected(entry.path))
          .map((entry) => ({ path: entry.path, state: "same" as const })),
        untracked: [],
        links: [],
      })),
    );
  }

  restorePaths(
    path: string,
    tree: string,
    paths: readonly string[],
  ): Effect.Effect<void, GitError> {
    this.calls.push({ method: "restorePaths", path, tree, paths: [...paths] });
    if (this.worktreeFiles.has(path) && this.fakeTrees.has(tree)) {
      this.restoreModelled(path, tree, paths);
    }
    return Effect.void;
  }

  /** What `diffTrees` returns for two different trees: a scripted diff, empty by default. */
  diffTreesValue = "";

  diffTrees(repo: string, fromTree: string, toTree: string): Effect.Effect<string, GitError> {
    this.calls.push({ method: "diffTrees", repo, fromTree, toTree });
    return Effect.succeed(fromTree === toTree ? "" : this.diffTreesValue);
  }

  private nextCommitTreeError: string | undefined;

  failNextCommitTree(stderr: string): void {
    this.nextCommitTreeError = stderr;
  }

  /**
   * Commits `tree` onto the worktree's HEAD: HEAD moves to a derived sha whose
   * tree is `tree` and whose message `commitMessage` answers. The modelled
   * worktree is left as it is.
   */
  commitTree(
    worktree: string,
    tree: string,
    subject: string,
    body: string,
  ): Effect.Effect<string, GitError> {
    this.calls.push({ method: "commitTree", worktree, tree, subject, body });
    if (this.nextCommitTreeError !== undefined) {
      const stderr = this.nextCommitTreeError;
      this.nextCommitTreeError = undefined;
      return Effect.fail(
        new GitError({
          message: `git commit failed: ${stderr}`,
          command: `git commit --allow-empty -m ${subject}`,
          stderr,
          stderrExcerpt: stderr,
          exitCode: 1,
        }),
      );
    }
    const sha = fakeOidFromString(`commit-tree:${this.headCommitValue}:${tree}:${subject}`);
    this.setHeadCommit(sha);
    this.headTrees.set(worktree, tree);
    this.commitMessages.set(sha, `${subject}\n\n${body}\n`);
    return Effect.succeed(sha);
  }

  /** What `rebaseOnto` answers, first in first out; `{ kind: "rebased", tip: onto }` once empty. */
  readonly rebaseOntoAnswers: RebaseOntoAnswer[] = [];

  rebaseOnto(
    worktree: string,
    upstream: string,
    onto: string,
  ): Effect.Effect<RebaseOntoAnswer, GitError> {
    this.calls.push({ method: "rebaseOnto", worktree, upstream, onto });
    return Effect.succeed(this.rebaseOntoAnswers.shift() ?? { kind: "rebased", tip: onto });
  }

  /** What `fastForward` answers, first in first out; `{ kind: "moved" }` once empty. */
  readonly fastForwardAnswers: FastForwardAnswer[] = [];

  fastForward(
    worktree: string,
    branch: string,
    from: string,
    to: string,
  ): Effect.Effect<FastForwardAnswer, GitError> {
    this.calls.push({ method: "fastForward", worktree, branch, from, to });
    return Effect.succeed(this.fastForwardAnswers.shift() ?? { kind: "moved" });
  }
}

export const makeFakeGit = () => {
  const impl = new FakeGitImpl();
  const layer = Layer.succeed(Git, impl);
  return { impl, layer } as const;
};
