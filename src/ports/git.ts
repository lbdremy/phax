import { Context, Data, Effect } from "effect";
import type { BranchName, WorktreePath } from "../domain/branded.js";
import type { ChangedPath } from "../domain/interactive/worktreeChange.js";
import type { NameStatusEntry } from "../domain/reconciliation/types.js";
import type { ProtectedObservation } from "../domain/security/protectedPaths.js";
import type { StatusEntry } from "../domain/workingTree.js";

export class GitError extends Data.TaggedError("GitError")<{
  message: string;
  command: string;
  stderr?: string | undefined;
  exitCode?: number | undefined;
  args?: readonly string[];
  stderrExcerpt?: string;
  expected?: string;
  /**
   * Set when the adapter ran no git at all because a phase worktree's `.git`
   * no longer names the gitdir phax created: the run fails rather than pauses.
   */
  refusal?: "gitdir-pointer";
}> {}

/** A file to write into a records tree: a repo-relative path and its raw bytes. */
interface GitFileEntry {
  readonly path: string;
  readonly content: Uint8Array;
}

/** One blob entry of a git tree, as produced by `git ls-tree -r`. */
export interface GitTreeEntry {
  readonly mode: string;
  readonly type: "blob" | "tree";
  readonly oid: string;
  readonly path: string;
}

/** One entry of `git worktree list --porcelain`. */
export interface GitWorktreeEntry {
  readonly path: string;
  /** Short branch name (no `refs/heads/`), or null for a detached or bare entry. */
  readonly branch: string | null;
  readonly prunable: boolean;
}

/** Inputs for writing a tree-only commit onto a branch. */
export interface WriteTreeCommitInput {
  readonly repo: string;
  readonly branch: BranchName;
  /** The full commit message (subject and body already joined). */
  readonly message: string;
  readonly files: readonly GitFileEntry[];
  /** The commit the new one is parented on; an orphan root when null. */
  readonly parent: string | null;
  /**
   * The value `refs/heads/<branch>` must hold for the branch to move: the
   * branch is created when this is null (and fails if it exists), and updated
   * only when it is still at this sha otherwise. A stale value is a GitError.
   */
  readonly expectedTip: string | null;
}

/** A commit, its tree, and every path its tree holds. */
export interface CommitFiles {
  readonly sha: string;
  readonly tree: string;
  readonly paths: readonly string[];
}

/** One commit of a branch's history, as `commitsSince` lists it. */
export interface RangeCommit {
  /** The full 40-hex commit sha. */
  readonly sha: string;
  /**
   * The committer date, strict ISO-8601 (`%cI`), e.g. `2026-11-26T10:00:00+01:00`. Read it as
   * an instant: git spells UTC `Z` or `+00:00` depending on its version.
   */
  readonly committedAt: string;
  /**
   * The full raw message as git stores it (`%B`), byte for byte: blank lines,
   * every paragraph and non-ASCII text kept. It is `commitMessage`'s answer for
   * the same commit without the one newline `git log --format=%B` appends.
   */
  readonly message: string;
}

/** What a commit brings over its first parent. */
export interface CommitDiff {
  /**
   * What `git diff <commit>^ <commit>` prints, with no external diff command
   * and no textconv driver: config in the repository runs nothing.
   */
  readonly patch: string;
  /** The name-status with renames, as `diffNameStatus` returns it for the same commit. */
  readonly changes: readonly NameStatusEntry[];
}

/** How a commit takes its message. */
interface CommitOptions {
  /**
   * Keep the message byte for byte (`git commit --cleanup=verbatim`): no
   * collapsed blank lines, no stripped trailing whitespace, no dropped `#`
   * lines, whatever `commit.cleanup` says. Without it git's default cleanup
   * applies.
   */
  readonly verbatim: boolean;
}

/** What `rebaseOnto` answers: the rebased branch's new tip, or the paths a conflict stopped on. */
type RebaseOutcome =
  | { readonly kind: "rebased"; readonly tip: string }
  | { readonly kind: "conflict"; readonly paths: readonly string[] };

/**
 * What `fastForward` answers: the branch and files moved, the uncommitted paths
 * a move would overwrite, the commit the branch stands at when it is not
 * `from`, or what the worktree has checked out when it is not the branch (null
 * for a detached HEAD).
 */
type FastForwardOutcome =
  | { readonly kind: "moved" }
  | { readonly kind: "blocked"; readonly paths: readonly string[] }
  | { readonly kind: "not-at"; readonly head: string }
  | { readonly kind: "off-branch"; readonly checkedOut: string | null };

export interface GitOps {
  /**
   * The working tree's changes, one entry per path (`git status --porcelain -z
   * --untracked-files=all`): every untracked file is listed by its own path,
   * never folded into its directory, and a rename by its new path. Empty when
   * the tree is clean.
   */
  workingTreeStatus(repo: string): Effect.Effect<readonly StatusEntry[], GitError>;
  currentBranch(repo: string): Effect.Effect<BranchName, GitError>;
  createBranch(branch: BranchName, from: BranchName, repo: string): Effect.Effect<void, GitError>;
  branchExists(branch: BranchName, repo: string): Effect.Effect<boolean, GitError>;
  /**
   * The top level of the working tree that holds the existing directory `path`
   * (`git rev-parse --show-toplevel` run there), or null when `path` does not
   * exist or is in no repository.
   */
  repoTopLevel(path: string): Effect.Effect<string | null, GitError>;
  /**
   * Whether `repo` ignores the directory `path`, given relative to `repo`
   * (`git check-ignore -q --no-index -- <path>/`; exit 1 means not ignored).
   */
  isIgnored(repo: string, path: string): Effect.Effect<boolean, GitError>;
  /**
   * Whether `repo`'s index holds `path`, given relative to `repo`, or any file under it: a
   * tracked file, a tracked directory's files, or a gitlink (an embedded repository added with
   * `git add`). `git ls-files --cached` on the literal path; an ignore rule does not hide it.
   */
  isTracked(repo: string, path: string): Effect.Effect<boolean, GitError>;
  /**
   * Appends `line` to the repository's `info/exclude`, which every worktree of
   * the repository reads, unless a line of it already equals `line` exactly.
   * The file is found through the common git dir, resolved in `repo` (the
   * main checkout: `git rev-parse --path-format=absolute --git-common-dir`),
   * created with its `info/` folder when missing, and rewritten atomically.
   * Says whether it appended.
   */
  ensureInfoExclude(repo: string, line: string): Effect.Effect<boolean, GitError>;
  deleteBranch(name: BranchName, force: boolean, repo: string): Effect.Effect<void, GitError>;
  addWorktree(branch: BranchName, path: WorktreePath, repo: string): Effect.Effect<void, GitError>;
  removeWorktree(path: WorktreePath, force: boolean, repo: string): Effect.Effect<void, GitError>;
  commit(repo: string, subject: string, body: string): Effect.Effect<void, GitError>;
  dirtyPaths(repo: string, paths: readonly string[]): Effect.Effect<readonly string[], GitError>;
  commitPaths(
    repo: string,
    paths: readonly string[],
    subject: string,
    body: string,
    options?: CommitOptions,
  ): Effect.Effect<void, GitError>;
  /**
   * The unified diff of two files outside any index (`git diff --no-index`),
   * run from `repo`: empty when they are identical. Differences are not an
   * error. The header names `label` (a repo-relative path) on both sides, not
   * the two files compared.
   */
  diffNoIndex(
    repo: string,
    beforePath: string,
    afterPath: string,
    label: string,
  ): Effect.Effect<string, GitError>;
  worktreeIsClean(path: WorktreePath): Effect.Effect<boolean, GitError>;
  pruneWorktrees(repo: string): Effect.Effect<void, GitError>;
  /**
   * The name-status, with renames, of `commit` (HEAD by default) against its
   * first parent (`git diff <commit>^ <commit>`).
   */
  diffNameStatus(
    path: WorktreePath,
    commit?: string,
  ): Effect.Effect<readonly NameStatusEntry[], GitError>;
  remoteExists(remote: string, repo: string): Effect.Effect<boolean, GitError>;
  pushBranch(branch: BranchName, remote: string, repo: string): Effect.Effect<void, GitError>;
  headCommit(repo: string): Effect.Effect<string, GitError>;
  /** The patch and the changed paths of `commit` against its first parent, from one git process. */
  commitDiff(repo: string, commit: string): Effect.Effect<CommitDiff, GitError>;
  /** The full message of `commit` (`git log -1 --format=%B`). */
  commitMessage(repo: string, commit: string): Effect.Effect<string, GitError>;
  commitExists(commit: string, repo: string): Effect.Effect<boolean, GitError>;
  changedFilesSince(baseline: string, repo: string): Effect.Effect<readonly string[], GitError>;

  /**
   * Write `files` as a single commit on `branch` without touching the working
   * tree or the index. The commit is parented on `parent` (an orphan when
   * null) and the branch moves only when it is still at `expectedTip`, in one
   * compare-and-swap. Returns the new commit sha.
   */
  writeTreeCommit(input: WriteTreeCommitInput): Effect.Effect<string, GitError>;
  /**
   * Resolve a ref (branch, remote-tracking ref, or object id) to a commit sha,
   * or `null` when it does not exist.
   */
  resolveRef(repo: string, ref: string): Effect.Effect<string | null, GitError>;
  /** The best common ancestor of commits `a` and `b`, or `null` when they share none. */
  mergeBase(repo: string, a: string, b: string): Effect.Effect<string | null, GitError>;
  /**
   * Every commit reachable from `tip` and not from `exclude` (all of `tip`'s
   * history when `exclude` is null), oldest first, each with its tree id and
   * every path of its tree (not its diff against its parent). A commit with an
   * empty tree has no paths.
   */
  listCommitFiles(
    repo: string,
    tip: string,
    exclude: string | null,
  ): Effect.Effect<readonly CommitFiles[], GitError>;
  /**
   * A new commit with `commit`'s tree, message bytes and author name, email and
   * date, parented on `parent`. Only the parent, the committer and the sha
   * differ. No ref moves. Returns the new commit sha.
   */
  recommit(repo: string, commit: string, parent: string): Effect.Effect<string, GitError>;
  /**
   * Compare-and-swap of `ref` to `newSha`: fails when the ref is not at
   * `expectedOld`, or when it already exists and `expectedOld` is null. Never
   * forces.
   */
  updateRef(
    repo: string,
    ref: string,
    newSha: string,
    expectedOld: string | null,
  ): Effect.Effect<void, GitError>;
  /**
   * Fetch the one branch `branch` of `remote` into `refs/remotes/<remote>/<branch>`
   * (no `+`, no other ref). `absent` when the remote has no such branch.
   */
  fetchBranch(
    repo: string,
    remote: string,
    branch: BranchName,
  ): Effect.Effect<"fetched" | "absent", GitError>;
  /** Recursively list the blob entries of a commit-or-tree. */
  readTree(repo: string, treeish: string): Effect.Effect<readonly GitTreeEntry[], GitError>;
  /** Read a blob's raw bytes by object id. */
  readBlob(repo: string, oid: string): Effect.Effect<Uint8Array, GitError>;

  /**
   * Fully clone `remote` into `path`, which must not yet exist (its parent
   * must). No `--filter`: a blobless partial clone would defeat the offline
   * read the records design exists to guarantee.
   */
  cloneRepo(remote: string, path: string): Effect.Effect<void, GitError>;
  /** Fetch `remote`'s refs into `repo`'s remote-tracking refs. */
  fetchRemote(remote: string, repo: string): Effect.Effect<void, GitError>;
  /** The URL configured for `remote` in `repo`, or `null` when no such remote exists. */
  remoteUrl(remote: string, repo: string): Effect.Effect<string | null, GitError>;
  /**
   * The name git commits under in `repo`, as git answers it in its own order:
   * `GIT_COMMITTER_NAME` / `GIT_COMMITTER_EMAIL`, else `committer.name` /
   * `committer.email`, else `user.name` / `user.email`. git needs a full
   * committer identity to name it, so a name without an email is `null`, as
   * is no identity at all — never a name guessed from the host. A name git
   * refuses (empty or made only of characters git strips) fails with a
   * GitError carrying git's refusal, never falling back to a configured name.
   */
  committerName(repo: string): Effect.Effect<string | null, GitError>;
  /**
   * The identity git authors a commit under in `repo`, as git answers it in
   * its own order: `GIT_AUTHOR_NAME` / `GIT_AUTHOR_EMAIL`, else `author.name`
   * / `author.email`, else `user.name` / `user.email`. `null` when git has no
   * name or no email (or an empty one) — never a guessed identity (no
   * host-name fallback). A name git refuses (empty or made only of characters
   * git strips) fails with a GitError carrying git's refusal, never falling
   * back to a configured name.
   */
  authorIdentity(
    repo: string,
  ): Effect.Effect<{ readonly name: string; readonly email: string } | null, GitError>;

  /** The full ref names under `prefix` (e.g. `refs/heads/`, `refs/remotes/`), sorted. */
  listRefs(repo: string, prefix: string): Effect.Effect<readonly string[], GitError>;
  /**
   * The number of commits reachable from `refs/heads/<branch>` that no local
   * branch outside `deleting`, no tag and no remote-tracking ref reaches.
   */
  countUnpreservedCommits(
    repo: string,
    branch: BranchName,
    deleting: readonly BranchName[],
  ): Effect.Effect<number, GitError>;
  /** The worktrees `repo` knows about, main worktree included. */
  listWorktrees(repo: string): Effect.Effect<readonly GitWorktreeEntry[], GitError>;

  /**
   * The last commit reachable from HEAD whose committer date is before
   * `instant` (ISO-8601), or `null` when there is none.
   */
  commitBefore(repo: string, instant: string): Effect.Effect<string | null, GitError>;
  /**
   * The byte size of each path's blob at `commit`, keyed by the path as given.
   * A path absent at that commit, or naming a tree or a submodule, counts 0.
   */
  blobSizes(
    repo: string,
    commit: string,
    paths: readonly string[],
  ): Effect.Effect<Readonly<Record<string, number>>, GitError>;

  /** The tree id of HEAD in the worktree at `path` (`git rev-parse HEAD^{tree}`). */
  headTree(path: string): Effect.Effect<string, GitError>;
  /**
   * The tree id of the worktree at `path` as it stands, `.phax-context/` left
   * out. Built in a temporary index seeded from HEAD, so a tracked file that
   * matches an ignore pattern keeps its HEAD entry; the real index is never
   * touched. An untracked ignored file is never seen.
   */
  snapshotWorktree(path: string): Effect.Effect<string, GitError>;
  /**
   * The repository-relative paths `commit` changes against its first parent:
   * every path of its tree for a root commit, a merge commit diffed against its
   * first parent only. Renames are not detected, so a rename lists both its
   * paths. Sorted, unique and never quoted. A GitError for a commit that does
   * not exist.
   */
  commitChangedPaths(repo: string, commit: string): Effect.Effect<readonly string[], GitError>;
  /**
   * Every commit reachable from `tip` (a ref or a sha) whose committer date is
   * at or after the ISO-8601 instant `since`, oldest first, each with its full
   * message. No ref moves and nothing is written. A `tip` that does not
   * resolve is a GitError (callers resolve the ref first).
   */
  commitsSince(
    repo: string,
    tip: string,
    since: string,
  ): Effect.Effect<readonly RangeCommit[], GitError>;
  /**
   * For each commit, `git patch-id --stable` of its diff against its first
   * parent (every path for a root commit), keyed by the full sha. A commit
   * whose diff is empty has no entry. No external diff command or textconv
   * driver runs. An empty input answers an empty map without running git.
   * Nothing is written. Callers pass commits the repository holds.
   */
  patchIds(
    repo: string,
    commits: readonly string[],
  ): Effect.Effect<ReadonlyMap<string, string>, GitError>;
  /** The paths that differ between two trees, with no rename detection. */
  changedPathsBetween(
    path: string,
    fromTree: string,
    toTree: string,
  ): Effect.Effect<readonly ChangedPath[], GitError>;
  /**
   * The tree id of the worktree at `path`'s whole state, as a commit of it
   * would take it: the real index's entries (path, mode and object only: no
   * stat data, no assume-unchanged or skip-worktree bit) copied into a
   * temporary index, then `git add -A` and `git write-tree` there. Every
   * tracked change and every untracked file git does not ignore is in it; an
   * untracked ignored file never is. `.phax-context/` keeps HEAD's entries,
   * and an untracked nested repository is left out. The real index is never
   * touched.
   */
  worktreeTree(path: string): Effect.Effect<string, GitError>;
  /**
   * Put the worktree at `path` back from tree `from` to tree `to`: every path
   * that differs between the two (`changedPathsBetween`) is written with its
   * content in `to`, or deleted when `to` lacks it. Other paths, ignored files,
   * `.phax-context/` and the real index are left alone.
   */
  restoreWorktreeToTree(path: string, from: string, to: string): Effect.Effect<void, GitError>;
  /**
   * The blob id of each of `paths` in `tree`, keyed by the path as given. A
   * path `tree` does not hold as a file (absent, a directory or a submodule)
   * has no key.
   */
  blobIds(
    path: string,
    tree: string,
    paths: readonly string[],
  ): Effect.Effect<Readonly<Record<string, string>>, GitError>;
  /**
   * The worktree at `path`, as it stands on disk, against commit `base`.
   * `entries` is the name-status, with renames, of `base` against a tree of
   * the worktree built in a temporary index seeded from HEAD, `.phax-context/`
   * left out. `tracked` holds, for each file of `base`'s tree whose path
   * `isProtected` accepts, in tree order, how the file on disk compares with
   * its blob there; a submodule is left out. `base`'s tree is read once, in
   * full, and the files are hashed by one process, so no argument list grows
   * with their number; a protected file of `base` the real index no longer
   * holds (`git rm --cached`) is `missing`. `untracked` holds the ignored
   * files the staged tree does not hold, listed against the same temporary
   * index, `.phax-context/` left out: a file forced into the real index and
   * never committed is listed. Every git run reads objects as stored
   * (GIT_NO_REPLACE_OBJECTS). The real index never clears a change, so
   * skip-worktree and assume-unchanged bits cannot hide an edit, and it is
   * never touched.
   */
  observeWorktree(
    path: string,
    base: string,
    isProtected: (path: string) => boolean,
  ): Effect.Effect<ProtectedObservation, GitError>;
  /**
   * Bring `paths` in the worktree at `path` back to their content in `tree`:
   * a path present in `tree` is checked out of it, a path absent from it is
   * deleted. Done through a temporary index; the real index, ignored files
   * and `.phax-context/` are never touched.
   */
  restorePaths(path: string, tree: string, paths: readonly string[]): Effect.Effect<void, GitError>;
  /**
   * The content diff between two trees (`git diff-tree -p -r --no-color
   * --no-ext-diff --no-textconv --no-renames`): empty when they are equal.
   */
  diffTrees(repo: string, fromTree: string, toTree: string): Effect.Effect<string, GitError>;
  /**
   * Commit exactly `tree` onto HEAD of the worktree at `worktree`, through
   * `git commit --allow-empty` from a temporary index holding `tree`, so the
   * repository's hooks and signing config run as for any commit. A hook that
   * changes the committed tree fails it, with the branch moved back to the old
   * HEAD and the changed paths named. On success the real index is reset to
   * the new HEAD. Returns the new commit sha.
   */
  commitTree(
    worktree: string,
    tree: string,
    subject: string,
    body: string,
  ): Effect.Effect<string, GitError>;
  /**
   * Rebase the branch checked out in `worktree` onto `onto`: the commits
   * reachable from HEAD and not from `upstream` are replayed, in order, on
   * `onto` (`git -c rebase.autoStash=false -c rebase.updateRefs=false rebase
   * --no-autosquash --empty=keep --onto <onto> <upstream>`, no editor opened).
   * Each message, its trailers included, is kept byte for byte. Answers the
   * branch's new tip. On a conflict, it reads the unmerged paths, runs `git
   * rebase --abort` and answers them sorted: branch, HEAD, index and files are
   * then as before the call. Any other failure, a dirty worktree git refuses
   * to rebase included, is a GitError carrying git's stderr.
   */
  rebaseOnto(
    worktree: string,
    upstream: string,
    onto: string,
  ): Effect.Effect<RebaseOutcome, GitError>;
  /**
   * Move the branch `branch`, checked out in `worktree`, with its files, from
   * `from` to its descendant `to` (`git -c merge.autoStash=false merge
   * --ff-only --no-edit --no-stat <to>`). Answers `off-branch` when `worktree`
   * has another branch or no branch checked out, as during a rebase, since the
   * merge would then move something else than `branch`. Answers `not-at` with
   * the branch's full sha when it is not `from`. Answers `blocked` with the paths, sorted, that both differ
   * between `from` and `to` (no rename detection) and hold an uncommitted
   * change: a tracked change, staged or not, or an untracked file git does not
   * ignore; nothing moves then. Otherwise every other uncommitted change and
   * untracked file is kept, and it answers `moved`. A `to` that does not
   * descend from `from` is a GitError, with nothing moved. Never forces.
   */
  fastForward(
    worktree: string,
    branch: string,
    from: string,
    to: string,
  ): Effect.Effect<FastForwardOutcome, GitError>;
}

export class Git extends Context.Service<Git, GitOps>()("phax/Git") {}
