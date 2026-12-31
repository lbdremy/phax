import { Context, Effect, Layer, Predicate, absurd } from "effect";
import { execFile as nodeExecFile } from "node:child_process";
import { createHash } from "node:crypto";
import type { Stats } from "node:fs";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve as resolvePath, sep } from "node:path";
import {
  Git,
  GitError,
  type GitOps,
  type GitTreeEntry,
  type CommitDiff,
  type CommitFiles,
  type RangeCommit,
} from "../ports/git.js";
import {
  WORKTREE_HARDENING_ARGS,
  makeWorktreeGuard,
  type WorktreeGuard,
} from "./gitWorktreeGuard.js";
import type {
  ObservedEntry,
  ObservedLink,
  ProtectedObservation,
  TrackedState,
} from "../domain/security/protectedPaths.js";
import type { ChangedPath } from "../domain/interactive/worktreeChange.js";
import { decodeBranchName } from "../domain/branded.js";
import { Result } from "effect";
import {
  isPortcelainClean,
  parseBranchOutput,
  parseBranchExistsOutput,
  parseHeadCommitOutput,
  parseChangedFilesOutput,
  parseDirtyPaths,
  parseLsTreeZ,
  parseRefList,
  parseRevListCount,
  parseStatusZ,
  parseWorktreeListPorcelain,
} from "../schemas/git.js";
import { parseNameStatus } from "../domain/reconciliation/parseNameStatus.js";

// Blob reads (`cat-file blob`) can return a full transcript, so a git run must
// not be capped at execFile's 1 MB default.
const MAX_BUFFER = 256 * 1024 * 1024;

interface GitRunOptions {
  /** Extra environment variables merged over `process.env` (e.g. GIT_INDEX_FILE). */
  readonly env?: Record<string, string>;
  /** Bytes written to the child's stdin (e.g. blob content for `hash-object`). */
  readonly input?: Uint8Array | string;
}

function toGitError(err: unknown, command: string, args: readonly string[]): GitError {
  // A refusal of the worktree guard is already the error to report.
  if (err instanceof GitError) return err;
  const e = err as NodeJS.ErrnoException & { stdout?: string; stderr?: string };
  const stderrStr = e.stderr !== undefined ? e.stderr : undefined;
  const exitCode = typeof e.code === "number" ? e.code : undefined;
  return new GitError({
    message: e.message,
    command,
    ...(stderrStr !== undefined ? { stderr: stderrStr, stderrExcerpt: stderrStr } : {}),
    ...(exitCode !== undefined ? { exitCode } : {}),
    args: [...args],
  });
}

/**
 * The worktree guard of a layer built with the main checkout's root
 * (`makeNodeGitLayer({ repoRoot })`), provided around each of that layer's
 * port calls; null in the repository-less layer, whose calls run as given.
 */
const CurrentWorktreeGuard = Context.Reference<WorktreeGuard | null>(
  "phax/infra/git/CurrentWorktreeGuard",
  { defaultValue: () => null },
);

// Every git process of a port call starts here. With a guard, a call whose
// cwd lies in a registered phase worktree first has the worktree's `.git`
// pointer checked (a changed pointer rejects with the refusal, and no git
// process starts), then runs with hooks and fsmonitor off on its command line.
// The output's type follows the encoding asked for.
function runGitProcess(
  args: readonly string[],
  cwd: string,
  encoding: "utf8",
  opts: GitRunOptions,
  guard: WorktreeGuard | null,
): Promise<{ stdout: string; stderr: string }>;
function runGitProcess(
  args: readonly string[],
  cwd: string,
  encoding: "buffer",
  opts: GitRunOptions,
  guard: WorktreeGuard | null,
): Promise<{ stdout: Buffer; stderr: string }>;
async function runGitProcess(
  args: readonly string[],
  cwd: string,
  encoding: "utf8" | "buffer",
  opts: GitRunOptions,
  guard: WorktreeGuard | null,
): Promise<{ stdout: string | Buffer; stderr: string }> {
  const decision = guard === null ? null : await guard.decide(cwd);
  if (decision?.kind === "refused") {
    throw new GitError({
      message: decision.message,
      command: `git ${args.join(" ")}`,
      args: [...args],
      refusal: "gitdir-pointer",
    });
  }
  const finalArgs = decision?.kind === "hardened" ? [...WORKTREE_HARDENING_ARGS, ...args] : args;
  return spawnGit(finalArgs, cwd, encoding, opts);
}

function spawnGit(
  args: readonly string[],
  cwd: string,
  encoding: "utf8" | "buffer",
  opts: GitRunOptions,
): Promise<{ stdout: string | Buffer; stderr: string }> {
  const env = opts.env !== undefined ? { ...process.env, ...opts.env } : undefined;
  return new Promise((resolve, reject) => {
    const child = nodeExecFile(
      "git",
      [...args],
      { cwd, encoding, maxBuffer: MAX_BUFFER, ...(env !== undefined ? { env } : {}) },
      (err, stdout, stderr) => {
        const stderrStr = Buffer.isBuffer(stderr) ? stderr.toString("utf8") : stderr;
        if (err) {
          reject(Object.assign(err, { stdout, stderr: stderrStr }));
        } else {
          resolve({ stdout, stderr: stderrStr });
        }
      },
    );
    if (opts.input !== undefined && child.stdin) {
      child.stdin.write(opts.input);
      child.stdin.end();
    }
  });
}

function gitRun(
  args: readonly string[],
  cwd: string,
  opts: GitRunOptions = {},
): Effect.Effect<{ stdout: string; stderr: string }, GitError> {
  const command = `git ${args.join(" ")}`;
  return Effect.flatMap(CurrentWorktreeGuard, (guard) =>
    Effect.tryPromise({
      try: () => runGitProcess(args, cwd, "utf8", opts, guard),
      catch: (err) => toGitError(err, command, args),
    }),
  );
}

function gitRunBuffer(
  args: readonly string[],
  cwd: string,
  opts: GitRunOptions = {},
): Effect.Effect<{ stdout: Buffer; stderr: string }, GitError> {
  const command = `git ${args.join(" ")}`;
  return Effect.flatMap(CurrentWorktreeGuard, (guard) =>
    Effect.tryPromise({
      try: () => runGitProcess(args, cwd, "buffer", opts, guard),
      catch: (err) => toGitError(err, command, args),
    }),
  );
}

// Resolve a ref to its commit sha, or null when it does not exist. Shared by
// the `resolveRef` port method and the parent lookup in `writeTreeCommit`.
function resolveRefEffect(repo: string, ref: string): Effect.Effect<string | null, GitError> {
  return gitRunAllowFail(["rev-parse", "--verify", "--quiet", "--end-of-options", ref], repo).pipe(
    Effect.map(({ stdout, exitCode }) => (exitCode === 0 ? parseHeadCommitOutput(stdout) : null)),
  );
}

// Compare-and-swap a ref through `update-ref --stdin`: `create` fails when the
// ref exists, `update` fails when it is not at the old value. No zero-oid
// literal, no --force.
function updateRefEffect(
  repo: string,
  ref: string,
  newSha: string,
  expectedOld: string | null,
): Effect.Effect<void, GitError> {
  const line =
    expectedOld === null ? `create ${ref} ${newSha}\n` : `update ${ref} ${newSha} ${expectedOld}\n`;
  return gitRun(["update-ref", "--stdin"], repo, { input: line }).pipe(Effect.asVoid);
}

// Split a `git cat-file commit` body into its header and raw message
// (everything after the first blank line, bytes untouched).
function parseCommitObject(
  raw: string,
  commit: string,
): Effect.Effect<
  { tree: string; author: { name: string; email: string; date: string }; message: string },
  GitError
> {
  const split = raw.indexOf("\n\n");
  const header = split === -1 ? raw : raw.slice(0, split);
  const message = split === -1 ? "" : raw.slice(split + 2);
  const tree = /^tree ([0-9a-f]+)$/m.exec(header)?.[1];
  const author = /^author (.*) <([^>]*)> (\d+ [+-]\d{4})$/m.exec(header);
  if (tree === undefined || author === null) {
    return Effect.fail(
      new GitError({
        message: `commit \`${commit}\` could not be parsed`,
        command: `git cat-file commit ${commit}`,
      }),
    );
  }
  return Effect.succeed({
    tree,
    author: { name: author[1]!, email: author[2]!, date: author[3]! },
    message,
  });
}

// Every commit of `tip` not reachable from `exclude`, oldest first, with every
// path of its own tree. Two git processes, whatever the history's length: `log`
// lists the commits and their trees, then one `diff-tree --stdin` compares each
// tree with the empty tree, so a commit lists its whole tree rather than its
// diff against its parent (a record identical to its parent's would list
// nothing). The config that could change the parsed output is pinned.
function listCommitFilesEffect(
  repo: string,
  tip: string,
  exclude: string | null,
): Effect.Effect<readonly CommitFiles[], GitError> {
  return Effect.gen(function* () {
    const { stdout: listed } = yield* gitRun(
      [
        "log",
        "--no-show-signature",
        "--reverse",
        "--format=%H %T",
        ...(exclude === null ? [tip] : [tip, `^${exclude}`]),
        "--",
      ],
      repo,
    );
    const commits = listed
      .split("\n")
      .filter((line) => line.length > 0)
      .map((line) => {
        const [sha = "", tree = ""] = line.split(" ");
        return { sha, tree };
      });
    if (commits.length === 0) return [];
    const { stdout: emptyTree } = yield* gitRun(["hash-object", "-t", "tree", "--stdin"], repo, {
      input: "",
    });
    const empty = emptyTree.trim();
    const { stdout: diffed } = yield* gitRun(
      ["-c", "core.quotePath=false", "diff-tree", "--stdin", "-r", "--name-only", "--no-renames"],
      repo,
      { input: `${commits.map((c) => `${empty} ${c.tree}`).join("\n")}\n` },
    );
    // diff-tree echoes each input pair, then that tree's paths, in input order.
    const paths: string[][] = [];
    for (const line of diffed.split("\n")) {
      if (line.length === 0) continue;
      if (line.startsWith(`${empty} `)) paths.push([]);
      else paths[paths.length - 1]?.push(line);
    }
    return commits.map((c, i) => ({ sha: c.sha, tree: c.tree, paths: paths[i] ?? [] }));
  });
}

// `git log -z --format=%H%x00%cI%x00%B`: each record ends with a NUL, and
// its three fields are NUL-separated. A message never holds a NUL (git cuts
// it there), so the split is exact. With `-z` git ends the record with the
// NUL instead of a newline, so the message is the stored bytes as they are.
function parseRangeLog(stdout: string, command: string): Effect.Effect<RangeCommit[], GitError> {
  const fields = stdout.split("\0");
  if (fields.length % 3 === 1 && fields.at(-1) === "") fields.pop();
  if (fields.length % 3 !== 0) {
    return Effect.fail(
      new GitError({ message: "the commit list of `git log` could not be parsed", command }),
    );
  }
  const commits: RangeCommit[] = [];
  for (let i = 0; i < fields.length; i += 3) {
    const sha = fields[i]!;
    const committedAt = fields[i + 1]!;
    if (!/^[0-9a-f]{40,64}$/.test(sha) || committedAt.length === 0) {
      return Effect.fail(
        new GitError({ message: `the \`git log\` record "${sha}" could not be parsed`, command }),
      );
    }
    commits.push({ sha, committedAt, message: fields[i + 2]! });
  }
  return Effect.succeed(commits);
}

function commitsSinceEffect(
  repo: string,
  tip: string,
  since: string,
): Effect.Effect<readonly RangeCommit[], GitError> {
  const args = [
    "-c",
    "log.showSignature=false",
    "log",
    "--no-color",
    "--date-order",
    "--reverse",
    // `--since` stops the walk at the first commit older than the instant, so a
    // newer commit behind an older-dated one (clock skew, a rebase with
    // `--committer-date-is-author-date`) would be missed; `--since-as-filter`
    // (git 2.37 or later) visits the whole range and only filters.
    `--since-as-filter=${since}`,
    "-z",
    "--format=%H%x00%cI%x00%B",
    "--end-of-options",
    tip,
    "--",
  ];
  return gitRun(args, repo).pipe(
    Effect.flatMap(({ stdout }) => parseRangeLog(stdout, `git ${args.join(" ")}`)),
  );
}

// Shas per diff-tree/patch-id pair, so no single output nears MAX_BUFFER.
const PATCH_ID_BATCH = 200;

// `diff-tree --stdin` prints, per commit with a non-empty diff, its sha on a
// line of its own and then its patch against the first parent
// (`--diff-merges=first-parent` for a merge, git 2.31 or later: `-m` would print
// a merge's diff against every parent; `--root` for a root commit); `patch-id
// --stable` reads that stream back as `<patch-id> <sha>` lines. The diff is
// kept as bytes so a non-UTF-8 file hashes as git would hash it.
function patchIdsEffect(
  repo: string,
  commits: readonly string[],
): Effect.Effect<ReadonlyMap<string, string>, GitError> {
  return Effect.gen(function* () {
    const ids = new Map<string, string>();
    for (let start = 0; start < commits.length; start += PATCH_ID_BATCH) {
      const batch = commits.slice(start, start + PATCH_ID_BATCH);
      const { stdout: diff } = yield* gitRunBuffer(
        [
          "diff-tree",
          "--stdin",
          "-p",
          "--root",
          "--diff-merges=first-parent",
          "--no-color",
          "--no-ext-diff",
          "--no-textconv",
          "--no-renames",
        ],
        repo,
        { input: `${batch.join("\n")}\n` },
      );
      if (diff.length === 0) continue;
      const { stdout } = yield* gitRun(["patch-id", "--stable"], repo, { input: diff });
      for (const line of stdout.split("\n")) {
        const match = /^([0-9a-f]+) ([0-9a-f]+)$/.exec(line.trim());
        if (match !== null) ids.set(match[2]!, match[1]!);
      }
    }
    return ids;
  });
}

// Store every content as a blob with one `git hash-object`, and answer the ids
// in input order. Each content first goes to a file of its own in the new
// directory `dir`, numbered so that no record path reaches the filesystem.
// --no-filters keeps the bytes as given: without it, --stdin-paths applies
// .gitattributes and core.autocrlf, which would change the blob ids.
function writeBlobsEffect(
  repo: string,
  dir: string,
  contents: readonly Uint8Array[],
): Effect.Effect<readonly string[], GitError> {
  return Effect.gen(function* () {
    const paths = contents.map((_, i) => join(dir, String(i)));
    yield* Effect.tryPromise({
      try: async () => {
        await mkdir(dir);
        for (const [i, content] of contents.entries()) await writeFile(paths[i]!, content);
      },
      catch: (err) =>
        new GitError({
          message: `the scratch files of the commit could not be written: ${String(err)}`,
          command: "writeFile",
        }),
    });
    const args = ["hash-object", "-w", "--no-filters", "--stdin-paths"];
    const { stdout } = yield* gitRun(args, repo, {
      input: paths.map((path) => `${stdinPathLine(path)}\n`).join(""),
    });
    const ids = stdout.split("\n").filter((line) => line !== "");
    if (ids.length !== contents.length) {
      const command = `git ${args.join(" ")}`;
      return yield* Effect.fail(
        new GitError({
          message: `\`${command}\` gave ${ids.length} ids for ${contents.length} files`,
          command,
        }),
      );
    }
    return ids;
  });
}

// Write `files` as one commit on `branch`, driving a throwaway index through
// GIT_INDEX_FILE so the repo's own index and working tree are never touched.
// Five git processes, whatever the number of files: hash-object stores every
// blob, update-index --index-info creates the scratch index and fills it,
// write-tree captures it, commit-tree parents onto `parent` (an orphan when
// null), and update-ref advances the branch by compare-and-swap — no add,
// checkout or stash. Without files the first two are skipped, and write-tree
// reads the absent index as the empty tree.
function writeTreeCommitEffect(
  repo: string,
  branch: string,
  message: string,
  files: readonly { path: string; content: Uint8Array }[],
  parent: string | null,
  expectedTip: string | null,
): Effect.Effect<string, GitError> {
  const ref = `refs/heads/${branch}`;
  return Effect.acquireUseRelease(
    Effect.tryPromise({
      try: () => mkdtemp(join(tmpdir(), "phax-records-index-")),
      catch: (err) =>
        new GitError({
          message: `the scratch index directory could not be created: ${String(err)}`,
          command: "mkdtemp",
        }),
    }),
    (scratchDir) =>
      Effect.gen(function* () {
        const env = { GIT_INDEX_FILE: join(scratchDir, "index") };

        if (files.length > 0) {
          const ids = yield* writeBlobsEffect(
            repo,
            join(scratchDir, "blobs"),
            files.map((file) => file.content),
          );
          yield* gitRun(["update-index", "--index-info"], repo, {
            env,
            input: files.map((file, i) => `100644 ${ids[i]!}\t${file.path}\n`).join(""),
          });
        }
        const { stdout: treeOut } = yield* gitRun(["write-tree"], repo, { env });
        const tree = treeOut.trim();

        const commitArgs =
          parent !== null
            ? ["commit-tree", tree, "-p", parent, "-m", message]
            : ["commit-tree", tree, "-m", message];
        const { stdout: commitOut } = yield* gitRun(commitArgs, repo);
        const commit = commitOut.trim();

        yield* updateRefEffect(repo, ref, commit, expectedTip);
        return commit;
      }),
    (scratchDir) => Effect.promise(() => rm(scratchDir, { recursive: true, force: true })),
  );
}

// A temporary index file for `use`, in its own temporary directory that is
// removed afterwards whatever the outcome. Every git run inside `use` that
// passes the returned env reads and writes that index, never the real one.
function withTempIndex<A>(
  prefix: string,
  use: (env: Record<string, string>) => Effect.Effect<A, GitError>,
): Effect.Effect<A, GitError> {
  return Effect.acquireUseRelease(
    Effect.tryPromise({
      try: () => mkdtemp(join(tmpdir(), prefix)),
      catch: (err) =>
        new GitError({
          message: `a temporary index directory could not be created: ${String(err)}`,
          command: "mkdtemp",
        }),
    }),
    (dir) => use({ GIT_INDEX_FILE: join(dir, "index") }),
    (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
  );
}

const PHAX_CONTEXT_DIR = ".phax-context";

// Append `line` to the exclude file at `path` unless a line equals it exactly,
// creating `info/` and the file when missing. The new content goes through a
// temporary sibling renamed into place, so a reader never sees half a file.
function appendInfoExclude(path: string, line: string): Effect.Effect<boolean, GitError> {
  return Effect.tryPromise({
    try: async () => {
      let existing = "";
      try {
        existing = await readFile(path, "utf8");
      } catch (err) {
        if (!Predicate.hasProperty(err, "code") || err.code !== "ENOENT") throw err;
      }
      if (existing.split(/\r?\n/).some((each) => each === line)) return false;
      const separator = existing === "" || existing.endsWith("\n") ? "" : "\n";
      await mkdir(dirname(path), { recursive: true });
      const tmp = `${path}.tmp.${process.pid}.${Date.now()}`;
      await writeFile(tmp, `${existing}${separator}${line}\n`, "utf8");
      await rename(tmp, path);
      return true;
    },
    catch: (err) =>
      new GitError({
        message: `"${line}" could not be added to \`${path}\`: ${String(err)}`,
        command: "info/exclude",
      }),
  });
}

function parseTreeId(stdout: string, command: string): Effect.Effect<string, GitError> {
  const tree = stdout.trim();
  return /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(tree)
    ? Effect.succeed(tree)
    : Effect.fail(new GitError({ message: `"${tree}" could not be parsed as a tree id`, command }));
}

// `git diff-tree -r -z --name-status` prints `<status>\0<path>\0` per entry.
// Without rename or copy detection, a status is one of A, M, D or T; any other
// is refused rather than guessed at.
function parseDiffTreeNameStatusZ(
  stdout: string,
  command: string,
): Effect.Effect<readonly ChangedPath[], GitError> {
  const fields = stdout.split("\0");
  if (fields.at(-1) === "") fields.pop();
  const entries: ChangedPath[] = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const status = fields[i]!;
    const path = fields[i + 1]!;
    if (status !== "A" && status !== "M" && status !== "D" && status !== "T") {
      return Effect.fail(
        new GitError({
          message: `\`git diff-tree\` gave the status "${status}" for \`${path}\`, which phax does not expect`,
          command,
        }),
      );
    }
    entries.push({ status, path });
  }
  if (fields.length % 2 !== 0) {
    return Effect.fail(
      new GitError({ message: "the output of `git diff-tree` is truncated", command }),
    );
  }
  return Effect.succeed(entries);
}

// One row of `git diff-tree -r -z -M --raw`: its status letter (a rename's
// score dropped), the mode on the new side, and its path; a rename keeps its
// old path too.
interface RawDiffRow {
  readonly status: "A" | "M" | "D" | "T" | "R";
  readonly newMode: string;
  readonly path: string;
  readonly oldPath: string | null;
}

const PLAIN_DIFF_STATUSES = ["A", "M", "D", "T"] as const;

// `git diff-tree -r -z -M --raw` prints, per entry,
// `:<old mode> <new mode> <old id> <new id> <status>\0<path>\0`, and an
// `R<score>` status is followed by two paths, the old then the new. Any other
// status, or a malformed header, is refused rather than guessed at.
function parseDiffTreeRawZ(
  stdout: string,
  command: string,
): Effect.Effect<readonly RawDiffRow[], GitError> {
  const fields = stdout.split("\0");
  if (fields.at(-1) === "") fields.pop();
  const truncated = Effect.fail(
    new GitError({ message: "the output of `git diff-tree` is truncated", command }),
  );
  const rows: RawDiffRow[] = [];
  let i = 0;
  while (i < fields.length) {
    const header = /^:\d{6} (\d{6}) [0-9a-f]+ [0-9a-f]+ ([AMDT]|R\d*)$/.exec(fields[i]!);
    if (header === null) {
      return Effect.fail(
        new GitError({
          message: `\`git diff-tree\` gave the row "${fields[i]!}", which phax does not expect`,
          command,
        }),
      );
    }
    const newMode = header[1]!;
    const status = header[2]!;
    const path = fields[i + 1];
    if (path === undefined) return truncated;
    if (status.startsWith("R")) {
      const newPath = fields[i + 2];
      if (newPath === undefined) return truncated;
      rows.push({ status: "R", newMode, path: newPath, oldPath: path });
      i += 3;
      continue;
    }
    // The header's pattern leaves A, M, D or T here.
    const plain = PLAIN_DIFF_STATUSES.find((each) => each === status);
    if (plain === undefined) {
      return Effect.fail(
        new GitError({
          message: `\`git diff-tree\` gave the row "${fields[i]!}", which phax does not expect`,
          command,
        }),
      );
    }
    rows.push({ status: plain, newMode, path, oldPath: null });
    i += 2;
  }
  return Effect.succeed(rows);
}

// `git diff --patch-with-raw` prints one raw line per changed path,
// `:<old mode> <new mode> <old id> <new id> <status>\t<path>[\t<new path>]`,
// then an empty line, then the patch as `git diff` alone prints it. From its
// status on, a raw line is a `--name-status` line, its paths quoted alike. An
// empty diff prints nothing.
function parsePatchWithRaw(stdout: string): CommitDiff {
  const nameStatus: string[] = [];
  let at = 0;
  while (stdout.startsWith(":", at)) {
    const newline = stdout.indexOf("\n", at);
    const end = newline === -1 ? stdout.length : newline;
    const line = stdout.slice(at, end);
    nameStatus.push(line.slice(line.lastIndexOf(" ", line.indexOf("\t")) + 1));
    at = end + 1;
  }
  const patchStart = nameStatus.length > 0 && stdout.startsWith("\n", at) ? at + 1 : at;
  return { patch: stdout.slice(patchStart), changes: parseNameStatus(nameStatus.join("\n")) };
}

function isInsidePhaxContext(path: string): boolean {
  return path === PHAX_CONTEXT_DIR || path.startsWith(`${PHAX_CONTEXT_DIR}/`);
}

// Delete a path the restored tree does not hold, then each parent directory
// it leaves empty, up to (never including) the worktree root. A path that
// would leave the worktree is refused.
function deleteFromWorktree(worktree: string, path: string): Effect.Effect<void, GitError> {
  const root = resolvePath(worktree);
  const target = resolvePath(root, path);
  if (!target.startsWith(`${root}${sep}`)) {
    return Effect.fail(
      new GitError({
        message: `phax refuses to delete \`${path}\`, because it is outside the worktree`,
        command: "rm",
      }),
    );
  }
  return Effect.tryPromise({
    try: async () => {
      await rm(target, { force: true });
      for (let dir = dirname(target); dir !== root && dir.startsWith(root); dir = dirname(dir)) {
        try {
          await rmdir(dir);
        } catch {
          break;
        }
      }
    },
    catch: (err) =>
      new GitError({ message: `\`${path}\` could not be deleted: ${String(err)}`, command: "rm" }),
  });
}

// Stage the worktree into the index `env` names, already seeded from HEAD so
// a tracked file matching an ignore pattern keeps its entry, and write it as
// a tree. `add -A` records every change, but for the paths of `nested`, which
// it leaves out (an untracked repository with no commit fails `add`), given
// on stdin so no argument list grows with them. `.phax-context/` is put back
// to HEAD's entries afterwards rather than excluded by a pathspec: `add`
// exits 1 on an exclude naming an ignored directory, which `.phax-context/`
// is in every phase worktree.
function stageSeededIndex(
  worktree: string,
  env: Record<string, string>,
  nested: readonly string[],
): Effect.Effect<string, GitError> {
  return Effect.gen(function* () {
    yield* gitRun(["add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"], worktree, {
      env,
      input: [".", ...nested.map((path) => `:(exclude,literal)${path}`)]
        .map((spec) => `${spec}\0`)
        .join(""),
    });
    yield* gitRun(["reset", "-q", "HEAD", "--", PHAX_CONTEXT_DIR], worktree, { env });
    const { stdout } = yield* gitRun(["write-tree"], worktree, { env });
    return yield* parseTreeId(stdout, "git write-tree");
  });
}

function snapshotWorktreeEffect(worktree: string): Effect.Effect<string, GitError> {
  return withTempIndex("phax-snapshot-index-", (env) =>
    gitRun(["read-tree", "HEAD"], worktree, { env }).pipe(
      Effect.andThen(stageSeededIndex(worktree, env, [])),
    ),
  );
}

// The worktree's whole state as a commit of it would take it. The real index
// is only read: `ls-files --stage` lists its entries, and `update-index
// --index-info` puts them in the temporary index with no stat data and no
// assume-unchanged or skip-worktree bit, so `add -A` compares every file's
// content and no flag of the real index can hide a change. Untracked nested
// repositories are left out, as `observeWorktree` leaves them out.
function worktreeTreeEffect(worktree: string): Effect.Effect<string, GitError> {
  return withTempIndex("phax-worktree-tree-index-", (env) =>
    Effect.gen(function* () {
      const { stdout: staged } = yield* gitRun(["ls-files", "--stage", "-z"], worktree);
      if (staged !== "") {
        yield* gitRun(["update-index", "-z", "--index-info"], worktree, { env, input: staged });
      }
      const { repositories: nested } = splitOthers(
        (yield* gitRun(["ls-files", "-z", "--others", "--exclude-standard"], worktree, { env }))
          .stdout,
      );
      return yield* stageSeededIndex(worktree, env, nested);
    }),
  );
}

function changedPathsBetweenEffect(
  worktree: string,
  fromTree: string,
  toTree: string,
): Effect.Effect<readonly ChangedPath[], GitError> {
  const args = ["diff-tree", "-r", "-z", "--name-status", "--no-renames", fromTree, toTree];
  return gitRun(args, worktree).pipe(
    Effect.flatMap(({ stdout }) => parseDiffTreeNameStatusZ(stdout, `git ${args.join(" ")}`)),
  );
}

// Each wanted path's blob id in `tree`, read from one `ls-tree -r` of it; a
// submodule's entry is a commit, not a blob, and is left out.
function blobIdsEffect(
  worktree: string,
  tree: string,
  paths: readonly string[],
): Effect.Effect<Readonly<Record<string, string>>, GitError> {
  if (paths.length === 0) return Effect.succeed({});
  return gitRun(["ls-tree", "-r", "-z", tree], worktree).pipe(
    Effect.map(({ stdout }) => {
      const wanted = new Set(paths);
      const ids: Record<string, string> = {};
      for (const entry of parseLsTreeZ(stdout)) {
        if (entry.mode !== MODE_SUBMODULE && wanted.has(entry.path)) ids[entry.path] = entry.oid;
      }
      return ids;
    }),
  );
}

function restorePathsEffect(
  worktree: string,
  tree: string,
  paths: readonly string[],
): Effect.Effect<void, GitError> {
  const wanted = [...new Set(paths)].filter((p) => !isInsidePhaxContext(p));
  if (wanted.length === 0) return Effect.void;
  return withTempIndex("phax-restore-index-", (indexEnv) =>
    Effect.gen(function* () {
      // Literal pathspecs: a path holding `*` or `:` names that file only.
      const env = { ...indexEnv, GIT_LITERAL_PATHSPECS: "1" };
      yield* gitRun(["read-tree", tree], worktree, { env });
      const { stdout } = yield* gitRun(["ls-files", "-z", "--cached", "--", ...wanted], worktree, {
        env,
      });
      const inTree = new Set(stdout.split("\0").filter((p) => p.length > 0));
      // Deletions first, so a directory a turn put where a file was is gone
      // before that file is checked out again.
      for (const path of wanted.filter((p) => !inTree.has(p))) {
        yield* deleteFromWorktree(worktree, path);
      }
      const present = wanted.filter((p) => inTree.has(p));
      if (present.length > 0) {
        yield* gitRun(["checkout-index", "-f", "--", ...present], worktree, { env });
      }
    }),
  );
}

// The tree is read into a temporary index and committed with `git commit`, so
// the hooks see exactly that tree staged (GIT_INDEX_FILE reaches them too) and
// signing applies. The real index is reset to the new HEAD only once the
// committed tree is known to be `tree`.
function commitTreeEffect(
  worktree: string,
  tree: string,
  subject: string,
  body: string,
): Effect.Effect<string, GitError> {
  return Effect.gen(function* () {
    const oldHead = yield* resolveRefEffect(worktree, "HEAD");
    if (oldHead === null) {
      return yield* Effect.fail(
        new GitError({
          message: `\`HEAD\` of \`${worktree}\` names no commit`,
          command: "git rev-parse HEAD",
        }),
      );
    }
    const newHead = yield* withTempIndex("phax-commit-index-", (env) =>
      Effect.gen(function* () {
        yield* gitRun(["read-tree", tree], worktree, { env });
        yield* gitRun(["commit", "--allow-empty", "-m", subject, "-m", body], worktree, { env });
        const head = yield* resolveRefEffect(worktree, "HEAD");
        if (head === null || head === oldHead) {
          return yield* Effect.fail(
            new GitError({
              message: "`git commit` left `HEAD` where it was",
              command: "git commit",
            }),
          );
        }
        return head;
      }),
    );
    const { stdout } = yield* gitRun(["rev-parse", "--verify", `${newHead}^{tree}`], worktree);
    const committed = yield* parseTreeId(stdout, `git rev-parse ${newHead}^{tree}`);
    if (committed !== tree) {
      const { stdout: names } = yield* gitRun(
        ["diff-tree", "-r", "-z", "--name-only", "--no-renames", tree, committed],
        worktree,
      );
      const paths = names.split("\0").filter((p) => p.length > 0);
      yield* gitRun(["update-ref", "HEAD", oldHead, newHead], worktree);
      return yield* Effect.fail(
        new GitError({
          message: `a commit hook changed the committed tree, so the commit was undone\n  changed: ${paths.map((path) => `\`${path}\``).join(", ") || "no path listed"}`,
          command: "git commit",
        }),
      );
    }
    yield* gitRun(["read-tree", "HEAD"], worktree);
    return newHead;
  });
}

// No editor ever opens during a rebase: git takes the todo list and each
// message as they are.
const REBASE_EDITOR_ENV = { GIT_EDITOR: "true", GIT_SEQUENCE_EDITOR: "true" };

function zList(stdout: string): string[] {
  return stdout.split("\0").filter((p) => p.length > 0);
}

// A rebase already under way in the worktree: aborting it would throw away the
// person's own rebase, so the call refuses before running git rebase.
function rebaseInProgress(worktree: string): Effect.Effect<boolean, GitError> {
  return Effect.gen(function* () {
    const { stdout } = yield* gitRun(
      [
        "rev-parse",
        "--path-format=absolute",
        "--git-path",
        "rebase-merge",
        "--git-path",
        "rebase-apply",
      ],
      worktree,
    );
    for (const dir of stdout.split("\n").filter((line) => line.length > 0)) {
      const exists = yield* Effect.promise(() =>
        lstat(dir).then(
          () => true,
          () => false,
        ),
      );
      if (exists) return true;
    }
    return false;
  });
}

function rebaseOntoEffect(
  worktree: string,
  upstream: string,
  onto: string,
): ReturnType<GitOps["rebaseOnto"]> {
  const args = [
    "-c",
    "rebase.autoStash=false",
    "-c",
    "rebase.updateRefs=false",
    "rebase",
    "--no-autosquash",
    "--empty=keep",
    "--onto",
    onto,
    "--end-of-options",
    upstream,
  ];
  return Effect.gen(function* () {
    if (yield* rebaseInProgress(worktree)) {
      return yield* Effect.fail(
        new GitError({
          message: `a rebase is already under way in \`${worktree}\``,
          command: `git ${args.join(" ")}`,
          args,
        }),
      );
    }
    const failure = yield* gitRun(args, worktree, { env: REBASE_EDITOR_ENV }).pipe(
      Effect.as(null),
      Effect.catch((err) => Effect.succeed(err)),
    );
    if (failure === null) {
      const tip = yield* resolveRefEffect(worktree, "HEAD");
      if (tip === null) {
        return yield* Effect.fail(
          new GitError({
            message: "`HEAD` names no commit after the rebase",
            command: "git rebase",
          }),
        );
      }
      return { kind: "rebased", tip } as const;
    }
    if (failure.refusal !== undefined || !(yield* rebaseInProgress(worktree))) {
      return yield* Effect.fail(failure);
    }
    // The rebase stopped part-way: read what conflicts, then put everything back.
    const { stdout } = yield* gitRun(["diff", "--name-only", "--diff-filter=U", "-z"], worktree);
    const paths = [...new Set(zList(stdout))].toSorted();
    yield* gitRun(["rebase", "--abort"], worktree, { env: REBASE_EDITOR_ENV });
    if (paths.length === 0) return yield* Effect.fail(failure);
    return { kind: "conflict", paths } as const;
  });
}

// Whether an uncommitted path and a path the move changes meet: the same path,
// or one a directory holding the other (git would refuse to replace either).
function pathsMeet(dirty: string, changed: string): boolean {
  return dirty === changed || changed.startsWith(`${dirty}/`) || dirty.startsWith(`${changed}/`);
}

function fastForwardEffect(
  worktree: string,
  branch: string,
  from: string,
  to: string,
): ReturnType<GitOps["fastForward"]> {
  return Effect.gen(function* () {
    // Exit 1 with nothing printed is a detached HEAD.
    const { stdout: headRef } = yield* gitRunAllowFail(
      ["symbolic-ref", "--quiet", "HEAD"],
      worktree,
    );
    const checkedOut = headRef.trim().replace(/^refs\/heads\//, "");
    if (checkedOut !== branch) {
      return { kind: "off-branch", checkedOut: checkedOut === "" ? null : checkedOut } as const;
    }
    const head = yield* resolveRefEffect(worktree, "HEAD");
    const fromSha = yield* resolveRefEffect(worktree, `${from}^{commit}`);
    if (head === null || fromSha === null) {
      return yield* Effect.fail(
        new GitError({
          message:
            head === null
              ? `\`HEAD\` of \`${worktree}\` names no commit`
              : `\`${from}\` names no commit in \`${worktree}\``,
          command: "git rev-parse --verify",
        }),
      );
    }
    if (head !== fromSha) return { kind: "not-at", head } as const;
    const changed = zList(
      (yield* gitRun(["diff-tree", "-r", "-z", "--name-only", "--no-renames", from, to], worktree))
        .stdout,
    );
    // Without rename detection a staged rename lists both its paths.
    const dirty = parseStatusZ(
      (yield* gitRun(
        ["status", "--porcelain", "-z", "--untracked-files=all", "--no-renames"],
        worktree,
      )).stdout,
    ).map((entry) => entry.path);
    const blocking = [
      ...new Set(dirty.filter((path) => changed.some((c) => pathsMeet(path, c)))),
    ].toSorted();
    if (blocking.length > 0) return { kind: "blocked", paths: blocking } as const;
    yield* gitRun(
      [
        "-c",
        "merge.autoStash=false",
        "merge",
        "--ff-only",
        "--no-edit",
        "--no-stat",
        "--end-of-options",
        to,
      ],
      worktree,
    );
    return { kind: "moved" } as const;
  });
}

// Rename both sides of a one-file diff's header (the `diff --git`, `---` and
// `+++` lines before the first hunk) to `label`, so the diff never names the
// scratch files it was computed from. Hunk lines are left as they are.
function relabelDiffHeader(diff: string, label: string): string {
  const lines = diff.split("\n");
  for (let i = 0; i < lines.length && !lines[i]!.startsWith("@@"); i++) {
    const line = lines[i]!;
    if (line.startsWith("diff --git ")) lines[i] = `diff --git a/${label} b/${label}`;
    else if (line.startsWith("--- ")) lines[i] = `--- a/${label}`;
    else if (line.startsWith("+++ ")) lines[i] = `+++ b/${label}`;
  }
  return lines.join("\n");
}

function gitRunAllowFail(
  args: readonly string[],
  cwd: string,
  opts: GitRunOptions = {},
): Effect.Effect<{ stdout: string; stderr: string; exitCode: number }> {
  return Effect.sync(() => ({ stdout: "", stderr: "", exitCode: 0 })).pipe(
    Effect.flatMap(() =>
      gitRun(args, cwd, opts).pipe(
        Effect.map((r) => ({ ...r, exitCode: 0 })),
        Effect.catch((err) =>
          Effect.succeed({ stdout: "", stderr: err.stderr ?? "", exitCode: err.exitCode ?? 1 }),
        ),
      ),
    ),
  );
}

// git's messages for an ident it refuses: an empty name, or one made only of
// characters git strips. Read under LC_ALL=C, so they are English.
const IDENT_REFUSED_MARKERS = ["empty ident name", "consists only of disallowed characters"];
// git's message when no name or email is configured and user.useConfigOnly
// forbids guessing one from the host.
const IDENT_ABSENT_MARKER = "auto-detection is disabled";

// `<name> <<email>> <seconds> <tz>`, as `git var GIT_*_IDENT` prints it.
const IDENT_LINE = /^(.*) <([^<>]*)> \d+ [+-]\d{4}$/;

/**
 * The identity git authors (`author`) or commits (`committer`) under in
 * `repo`, as git itself resolves it: the GIT_<ROLE>_NAME / _EMAIL variables,
 * then <role>.name / <role>.email, then user.name / user.email. phax reads
 * none of them; the git child inherits them. user.useConfigOnly forbids git's
 * host-name guess, so no identity is `null`; an empty email is no identity
 * too. git's refusal of the name it would use (an empty or all-stripped one)
 * is a GitError carrying git's line, never a fallback to a configured name.
 * LC_ALL=C keeps git's messages English (gettext ignores LANGUAGE under the C
 * locale), which the classification depends on.
 */
function gitIdent(
  repo: string,
  role: "author" | "committer",
): Effect.Effect<{ readonly name: string; readonly email: string } | null, GitError> {
  const variable = role === "author" ? "GIT_AUTHOR_IDENT" : "GIT_COMMITTER_IDENT";
  const args = ["-c", "user.useConfigOnly=true", "var", variable];
  const command = `git ${args.join(" ")}`;
  return gitRunAllowFail(args, repo, { env: { LC_ALL: "C" } }).pipe(
    Effect.flatMap(({ stdout, stderr, exitCode }) => {
      const failure = (message: string) =>
        Effect.fail(new GitError({ message, command, args, stderr, exitCode }));
      if (exitCode === 0) {
        const match = IDENT_LINE.exec(stdout.trim());
        if (match === null) return failure(`\`${command}\` printed no ident: ${stdout.trim()}`);
        const name = match[1] ?? "";
        const email = match[2] ?? "";
        return Effect.succeed(email.length > 0 ? { name, email } : null);
      }
      const fatal =
        stderr
          .split("\n")
          .find((line) => line.startsWith("fatal:"))
          ?.trim() ?? stderr.trim();
      if (exitCode === 128 && IDENT_REFUSED_MARKERS.some((marker) => stderr.includes(marker))) {
        return failure(`git refused the ${role} identity: ${fatal}`);
      }
      if (exitCode === 128 && stderr.includes(IDENT_ABSENT_MARKER)) return Effect.succeed(null);
      return failure(`\`${command}\` failed: ${fatal}`);
    }),
  );
}

const MODE_SYMLINK = "120000";
const MODE_EXECUTABLE = "100755";
const MODE_SUBMODULE = "160000";

// lstat that reads an absent path, or one under a file, as no file.
async function lstatOrNull(path: string): Promise<Stats | null> {
  try {
    return await lstat(path);
  } catch (err) {
    const code = Predicate.hasProperty(err, "code") ? err.code : undefined;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw err;
  }
}

function fsError(path: string, err: unknown): GitError {
  return new GitError({
    message: `\`${path}\` could not be read: ${String(err)}`,
    command: "lstat",
  });
}

// The blob id git gives `content`, in the object format of `like` (a 40- or
// 64-hex id of the same repository), computed here rather than by a process.
function blobId(content: Uint8Array, like: string): string {
  const hash = createHash(like.length === 64 ? "sha256" : "sha1");
  hash.update(`blob ${content.length}\0`);
  hash.update(content);
  return hash.digest("hex");
}

function isControl(code: number): boolean {
  return code < 0x20 || code === 0x7f;
}

// A path as one line of `git hash-object --stdin-paths`, which reads a line
// starting with `"` as C-quoted: a path holding a newline, ending with a
// carriage return, starting with `"` or holding a backslash or a control
// character is quoted, every other path is written as is.
function stdinPathLine(path: string): string {
  const plain =
    !path.startsWith('"') &&
    !Array.from(path).some((char) => char === "\\" || isControl(char.charCodeAt(0)));
  if (plain) return path;
  let quoted = "";
  for (const char of path) {
    const code = char.charCodeAt(0);
    if (char === "\\" || char === '"') quoted += `\\${char}`;
    else if (isControl(code)) quoted += `\\${code.toString(8).padStart(3, "0")}`;
    else quoted += char;
  }
  return `"${quoted}"`;
}

// How each file of `entries` on disk compares with its blob at base, whatever
// the real index says, in the order given. A file is hashed as `git add`
// would (clean filters included), all of them by one `git hash-object
// --stdin-paths`, so no argument list grows with their number; a symbolic
// link is hashed here, by its target.
function compareTrackedFiles(
  worktree: string,
  entries: readonly GitTreeEntry[],
  honourFileMode: boolean,
  env: Record<string, string>,
): Effect.Effect<readonly TrackedState[], GitError> {
  return Effect.gen(function* () {
    const stats = yield* Effect.forEach(
      entries,
      (entry) =>
        Effect.tryPromise({
          try: () => lstatOrNull(join(worktree, entry.path)),
          catch: (err) => fsError(entry.path, err),
        }),
      { concurrency: 8 },
    );
    const files = entries.filter((entry, i) => {
      const stat = stats[i];
      return stat?.isFile() === true && entry.mode !== MODE_SYMLINK;
    });
    const hashed = new Map<string, string>();
    if (files.length > 0) {
      const { stdout } = yield* gitRun(["hash-object", "--stdin-paths"], worktree, {
        env,
        input: files.map((entry) => `${stdinPathLine(entry.path)}\n`).join(""),
      });
      const ids = stdout.split("\n").filter((line) => line !== "");
      if (ids.length !== files.length) {
        return yield* Effect.fail(
          new GitError({
            message: `\`git hash-object --stdin-paths\` gave ${ids.length} ids for ${files.length} files`,
            command: "git hash-object --stdin-paths",
          }),
        );
      }
      files.forEach((entry, i) => hashed.set(entry.path, ids[i]!));
    }
    return yield* Effect.forEach(
      entries,
      (entry, i) =>
        Effect.gen(function* () {
          const stat = stats[i] ?? null;
          const baseIsLink = entry.mode === MODE_SYMLINK;
          if (stat === null || stat.isDirectory()) return "missing" as const;
          if (stat.isSymbolicLink()) {
            if (!baseIsLink) return "type" as const;
            const target = yield* Effect.tryPromise({
              try: () => readlink(join(worktree, entry.path), { encoding: "buffer" }),
              catch: (err) => fsError(entry.path, err),
            });
            return blobId(target, entry.oid) === entry.oid
              ? ("same" as const)
              : ("content" as const);
          }
          if (!stat.isFile() || baseIsLink) return "type" as const;
          if (hashed.get(entry.path) !== entry.oid) return "content" as const;
          // git reads the owner's execute bit only, and not at all under core.fileMode=false.
          const executable = (stat.mode & 0o100) !== 0;
          return honourFileMode && executable !== (entry.mode === MODE_EXECUTABLE)
            ? ("content" as const)
            : ("same" as const);
        }),
      { concurrency: 8 },
    );
  });
}

// Where an ignored symbolic link at `path` leads: `worktree` when its target
// resolves to a path inside the worktree other than its root and outside
// `.phax-context/`, else `elsewhere` (outside, there, or nowhere).
function linkTarget(root: string, path: string): Effect.Effect<"worktree" | "elsewhere"> {
  return Effect.promise(async () => {
    try {
      const target = await realpath(join(root, path));
      if (!target.startsWith(`${root}${sep}`)) return "elsewhere";
      const inside = target
        .slice(root.length + 1)
        .split(sep)
        .join("/");
      return isInsidePhaxContext(inside) ? "elsewhere" : "worktree";
    } catch {
      return "elsewhere";
    }
  });
}

// `ls-files -z --others` output split into its files and the directories it
// lists with a trailing slash, which are repositories; both outside
// `.phax-context/`.
function splitOthers(stdout: string): { files: string[]; repositories: string[] } {
  const files: string[] = [];
  const repositories: string[] = [];
  for (const entry of stdout.split("\0")) {
    if (entry === "") continue;
    const path = entry.endsWith("/") ? entry.slice(0, -1) : entry;
    if (isInsidePhaxContext(path)) continue;
    (entry.endsWith("/") ? repositories : files).push(path);
  }
  return { files, repositories };
}

function observeWorktreeEffect(
  worktree: string,
  base: string,
  isProtected: (path: string) => boolean,
): Effect.Effect<ProtectedObservation, GitError> {
  return withTempIndex("phax-observe-index-", (indexEnv) =>
    Effect.gen(function* () {
      // Every git run of the observation reads the objects as stored: a
      // replace ref (`git replace`) cannot stand a forged commit in for the
      // base, or for HEAD, and hide an edit.
      const stored = { GIT_NO_REPLACE_OBJECTS: "1" };
      // The temporary index the worktree is staged into, kept for the
      // listings below, so the diff and the listings agree.
      const env = { ...indexEnv, ...stored };
      yield* gitRun(["read-tree", "HEAD"], worktree, { env });
      // Untracked directories that are repositories are left out of the
      // staged tree and named as links instead.
      const { repositories: nested } = splitOthers(
        (yield* gitRun(["ls-files", "-z", "--others", "--exclude-standard"], worktree, { env }))
          .stdout,
      );
      const tree = yield* stageSeededIndex(worktree, env, nested);
      const diffArgs = ["diff-tree", "-z", "-r", "-M", "--raw", "--no-ext-diff", base, tree];
      const { stdout: diffOut } = yield* gitRun(diffArgs, worktree, { env });
      const rows = yield* parseDiffTreeRawZ(diffOut, `git ${diffArgs.join(" ")}`);
      const entries = rows.map((row): ObservedEntry => {
        switch (row.status) {
          case "R":
            return { status: "renamed", path: row.path, oldPath: row.oldPath! };
          case "A":
            return { status: "added", path: row.path };
          case "M":
            return { status: "modified", path: row.path };
          case "D":
            return { status: "deleted", path: row.path };
          case "T":
            return { status: "type-changed", path: row.path };
          default:
            return absurd(row.status);
        }
      });
      // A link the staged tree adds, retargets or puts in place of a file,
      // and a gitlink it adds.
      const links: ObservedLink[] = nested.map((path) => ({ type: "nested-repository", path }));
      for (const row of rows) {
        if (row.newMode === MODE_SYMLINK && row.status !== "D") {
          links.push({ type: "symlink", path: row.path, source: "tree" });
        } else if (row.newMode === MODE_SUBMODULE && (row.status === "A" || row.status === "T")) {
          links.push({ type: "nested-repository", path: row.path });
        }
      }

      // The whole base tree, read once: its protected files, submodules left out.
      const { stdout: treeOut } = yield* gitRun(["ls-tree", "-r", "-z", base], worktree, { env });
      const atBase = parseLsTreeZ(treeOut).filter(
        (entry) => entry.mode !== MODE_SUBMODULE && isProtected(entry.path),
      );
      const fileMode =
        atBase.length === 0
          ? true
          : (yield* gitRunAllowFail(["config", "--type=bool", "--get", "core.filemode"], worktree, {
              env,
            })).stdout.trim() !== "false";
      const states = yield* compareTrackedFiles(worktree, atBase, fileMode, env);
      // A protected file the real index no longer holds (`git rm --cached`)
      // is committed as deleted when git ignores it, whatever the disk holds:
      // read it as missing. The real index can only add a change here.
      const inRealIndex =
        atBase.length === 0
          ? new Set<string>()
          : new Set(
              (yield* gitRun(["ls-files", "-z", "--cached"], worktree, { env: stored })).stdout
                .split("\0")
                .filter((p) => p !== ""),
            );
      const tracked = atBase.map((entry, i) => {
        const state = states[i]!;
        return {
          path: entry.path,
          state: state === "same" && !inRealIndex.has(entry.path) ? ("missing" as const) : state,
        };
      });

      // Listed against the temporary index: every ignored file not in the
      // staged tree, so a file forced into the real index (`git add -f`) and
      // never committed is listed too. An ignored repository is a link, and
      // so is an ignored symbolic link, with where it leads.
      const ignored = splitOthers(
        (yield* gitRun(
          ["ls-files", "-z", "--others", "--ignored", "--exclude-standard"],
          worktree,
          { env },
        )).stdout,
      );
      for (const path of ignored.repositories) links.push({ type: "nested-repository", path });
      const root = yield* Effect.tryPromise({
        try: () => realpath(worktree),
        catch: (err) => fsError(worktree, err),
      });
      const ignoredLinks = yield* Effect.forEach(
        ignored.files,
        (path) =>
          Effect.tryPromise({
            try: () => lstatOrNull(join(root, path)),
            catch: (err) => fsError(path, err),
          }).pipe(
            Effect.flatMap((stat) =>
              stat?.isSymbolicLink() === true
                ? linkTarget(root, path).pipe(
                    Effect.map((into): ObservedLink => ({
                      type: "symlink",
                      path,
                      source: "ignored",
                      into,
                    })),
                  )
                : Effect.succeed(null),
            ),
          ),
        { concurrency: 32 },
      );
      for (const link of ignoredLinks) if (link !== null) links.push(link);

      return { entries, tracked, untracked: ignored.files, links };
    }),
  );
}

// The registrations a guard caches change when a worktree is added, removed
// or pruned.
const invalidateGuard = Effect.flatMap(CurrentWorktreeGuard, (guard) =>
  Effect.sync(() => guard?.invalidate()),
);

const nodeGitOps: GitOps = {
  workingTreeStatus: (repo) =>
    gitRun(["status", "--porcelain", "-z", "--untracked-files=all"], repo).pipe(
      Effect.map(({ stdout }) => parseStatusZ(stdout)),
    ),

  currentBranch: (repo) =>
    gitRun(["rev-parse", "--abbrev-ref", "HEAD"], repo).pipe(
      Effect.flatMap(({ stdout }) => {
        const name = parseBranchOutput(stdout);
        const result = decodeBranchName(name);
        if (Result.isFailure(result)) {
          return Effect.fail(
            new GitError({
              message: `the branch name "${name}" could not be parsed`,
              command: "git rev-parse --abbrev-ref HEAD",
            }),
          );
        }
        return Effect.succeed(result.success);
      }),
    ),

  createBranch: (branch, from, repo) =>
    gitRun(["branch", "--", branch, from], repo).pipe(Effect.asVoid),

  // No `--` here: for `git rev-parse`, `--` marks the start of pathspecs, so it
  // would make the branch be resolved as a file path and always fail --verify.
  // The BranchName schema (isSafeBranchName) already rejects leading-`-` inputs.
  branchExists: (branch, repo) =>
    gitRunAllowFail(["rev-parse", "--verify", "--quiet", branch], repo).pipe(
      Effect.map(({ stdout, exitCode }) => exitCode === 0 && parseBranchExistsOutput(stdout)),
    ),

  repoTopLevel: (path) =>
    gitRunAllowFail(["rev-parse", "--show-toplevel"], path).pipe(
      Effect.map(({ stdout, exitCode }) => {
        const top = stdout.trim();
        return exitCode === 0 && top !== "" ? top : null;
      }),
    ),

  isIgnored: (repo, path) =>
    gitRunAllowFail(["check-ignore", "-q", "--no-index", "--", `${path}/`], repo).pipe(
      Effect.flatMap(({ stderr, exitCode }) =>
        exitCode === 0
          ? Effect.succeed(true)
          : exitCode === 1
            ? Effect.succeed(false)
            : Effect.fail(
                new GitError({
                  message: `\`git check-ignore\` failed: ${stderr.trim()}`,
                  command: "git check-ignore",
                }),
              ),
      ),
    ),

  isTracked: (repo, path) =>
    gitRun(["--literal-pathspecs", "ls-files", "-z", "--cached", "--", path], repo).pipe(
      Effect.map(({ stdout }) => stdout !== ""),
    ),

  ensureInfoExclude: (repo, line) =>
    gitRun(["rev-parse", "--path-format=absolute", "--git-common-dir"], repo).pipe(
      Effect.flatMap(({ stdout }) =>
        appendInfoExclude(join(stdout.trim(), "info", "exclude"), line),
      ),
    ),

  deleteBranch: (name, force, repo) =>
    gitRun(["branch", force ? "-D" : "-d", "--", name], repo).pipe(Effect.asVoid),

  // Always hardened, whatever the layer: the checkout `worktree add` runs
  // would otherwise run a post-checkout hook the branch tracks.
  addWorktree: (branch, path, repo) =>
    gitRun([...WORKTREE_HARDENING_ARGS, "worktree", "add", "--", path, branch], repo).pipe(
      Effect.asVoid,
      Effect.ensuring(invalidateGuard),
    ),

  removeWorktree: (path, force, repo) => {
    const args: string[] = ["worktree", "remove"];
    if (force) args.push("--force");
    args.push("--", path);
    return gitRun(args, repo).pipe(Effect.asVoid, Effect.ensuring(invalidateGuard));
  },

  // Stage everything then commit; in a phase worktree of a rooted layer the
  // commit runs no hook. The repository's info/exclude holds `/.phax-context`
  // (phax metadata, a link of that name included), so this leaves
  // handoff/summary out of the commit while still capturing new and modified
  // source files.
  commit: (repo, subject, body) =>
    gitRun(["add", "-A"], repo).pipe(
      Effect.flatMap(() => gitRun(["commit", "-m", subject, "-m", body], repo)),
      Effect.asVoid,
    ),

  dirtyPaths: (repo, paths) =>
    paths.length === 0
      ? Effect.succeed([])
      : gitRun(["-c", "core.quotePath=false", "status", "--porcelain", "--", ...paths], repo).pipe(
          Effect.map(({ stdout }) => parseDirtyPaths(stdout)),
        ),

  // Scoped to `paths` on both `add` and `commit` so other staged or dirty
  // files in the worktree never enter this commit.
  // `options.verbatim` keeps the message as given, past git's cleanup.
  commitPaths: (repo, paths, subject, body, options) =>
    gitRun(["add", "-A", "--", ...paths], repo).pipe(
      Effect.flatMap(() =>
        gitRun(
          [
            "commit",
            ...(options?.verbatim === true ? ["--cleanup=verbatim"] : []),
            "-m",
            subject,
            "-m",
            body,
            "--",
            ...paths,
          ],
          repo,
        ),
      ),
      Effect.asVoid,
    ),

  // `git diff --no-index` exits 1 when the files differ: that is the diff, not
  // a failure. It also exits 1, printing nothing, on a file it cannot read, so
  // only an exit 1 with a diff on stdout succeeds. The user's external diff,
  // textconv and color config stay out of it; the header names `label`.
  diffNoIndex: (repo, beforePath, afterPath, label) => {
    const args = [
      "diff",
      "--no-index",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      "--",
      beforePath,
      afterPath,
    ];
    return Effect.flatMap(CurrentWorktreeGuard, (guard) =>
      Effect.tryPromise({
        try: () =>
          runGitProcess(args, repo, "utf8", {}, guard).then(
            ({ stdout }) => relabelDiffHeader(stdout, label),
            (err: unknown) => {
              if (
                Predicate.hasProperty(err, "code") &&
                err.code === 1 &&
                Predicate.hasProperty(err, "stdout") &&
                typeof err.stdout === "string" &&
                err.stdout.length > 0
              ) {
                return relabelDiffHeader(err.stdout, label);
              }
              throw err;
            },
          ),
        catch: (err) => toGitError(err, `git ${args.join(" ")}`, args),
      }),
    );
  },

  worktreeIsClean: (path) =>
    gitRun(["status", "--porcelain"], path as string).pipe(
      Effect.map(({ stdout }) => isPortcelainClean(stdout)),
    ),

  pruneWorktrees: (repo) =>
    gitRun(["worktree", "prune"], repo).pipe(Effect.asVoid, Effect.ensuring(invalidateGuard)),

  diffNameStatus: (path, commit = "HEAD") =>
    gitRun(["diff", "--name-status", `${commit}^`, commit, "--"], path as string).pipe(
      Effect.map(({ stdout }) => parseNameStatus(stdout)),
    ),

  remoteExists: (remote, repo) =>
    gitRunAllowFail(["remote", "get-url", remote], repo).pipe(
      Effect.map(({ exitCode }) => exitCode === 0),
    ),

  pushBranch: (branch, remote, repo) =>
    gitRun(["push", "--set-upstream", remote, "--", branch], repo).pipe(Effect.asVoid),

  commitDiff: (repo, commit) =>
    gitRun(
      ["diff", "--no-ext-diff", "--no-textconv", "--patch-with-raw", `${commit}^`, commit, "--"],
      repo,
    ).pipe(Effect.map(({ stdout }) => parsePatchWithRaw(stdout))),

  commitMessage: (repo, commit) =>
    gitRun(["log", "-1", "--format=%B", commit, "--"], repo).pipe(
      Effect.map(({ stdout }) => stdout),
    ),

  headCommit: (repo) =>
    gitRun(["rev-parse", "HEAD"], repo).pipe(
      Effect.flatMap(({ stdout }) => {
        const sha = parseHeadCommitOutput(stdout);
        if (sha === null) {
          return Effect.fail(
            new GitError({
              message: `the \`HEAD\` commit "${stdout.trim()}" could not be parsed`,
              command: "git rev-parse HEAD",
            }),
          );
        }
        return Effect.succeed(sha);
      }),
    ),

  commitExists: (commit, repo) =>
    gitRunAllowFail(["rev-parse", "--verify", "--quiet", `${commit}^{commit}`], repo).pipe(
      Effect.map(({ exitCode }) => exitCode === 0),
    ),

  // `--no-renames`: with rename detection, a deleted file paired with a
  // near-identical added one is listed only under the new path, so a footprint
  // naming the old path (a moved plan, a deleted record file) would miss it.
  changedFilesSince: (baseline, repo) =>
    gitRun(["diff", "--name-only", "--no-renames", baseline, "--"], repo).pipe(
      Effect.map(({ stdout }) => parseChangedFilesOutput(stdout)),
    ),

  writeTreeCommit: ({ repo, branch, message, files, parent, expectedTip }) =>
    writeTreeCommitEffect(repo, branch, message, files, parent, expectedTip),

  mergeBase: (repo, a, b) =>
    gitRunAllowFail(["merge-base", "--end-of-options", a, b], repo).pipe(
      Effect.flatMap(({ stdout, stderr, exitCode }) => {
        if (exitCode === 0) return Effect.succeed<string | null>(parseHeadCommitOutput(stdout));
        if (exitCode === 1) return Effect.succeed<string | null>(null);
        return Effect.fail(
          new GitError({
            message: `\`git merge-base\` failed: ${stderr.trim()}`,
            command: `git merge-base --end-of-options ${a} ${b}`,
            stderr,
            exitCode,
          }),
        );
      }),
    ),

  listCommitFiles: (repo, tip, exclude) => listCommitFilesEffect(repo, tip, exclude),

  recommit: (repo, commit, parent) =>
    Effect.gen(function* () {
      const { stdout } = yield* gitRun(["cat-file", "commit", commit], repo);
      const { tree, author, message } = yield* parseCommitObject(stdout, commit);
      const { stdout: out } = yield* gitRun(["commit-tree", tree, "-p", parent, "-F", "-"], repo, {
        input: message,
        env: {
          GIT_AUTHOR_NAME: author.name,
          GIT_AUTHOR_EMAIL: author.email,
          GIT_AUTHOR_DATE: author.date,
        },
      });
      return out.trim();
    }),

  updateRef: (repo, ref, newSha, expectedOld) => updateRefEffect(repo, ref, newSha, expectedOld),

  fetchBranch: (repo, remote, branch) =>
    Effect.gen(function* () {
      const probe = yield* gitRunAllowFail(
        ["ls-remote", "--exit-code", "--heads", "--", remote, `refs/heads/${branch}`],
        repo,
      );
      if (probe.exitCode === 2) return "absent" as const;
      if (probe.exitCode !== 0) {
        return yield* Effect.fail(
          new GitError({
            message: `\`git ls-remote\` failed: ${probe.stderr.trim()}`,
            command: `git ls-remote --exit-code --heads -- ${remote} refs/heads/${branch}`,
            stderr: probe.stderr,
            exitCode: probe.exitCode,
          }),
        );
      }
      yield* gitRun(
        ["fetch", "--", remote, `refs/heads/${branch}:refs/remotes/${remote}/${branch}`],
        repo,
      );
      return "fetched" as const;
    }),

  resolveRef: (repo, ref) => resolveRefEffect(repo, ref),

  readTree: (repo, treeish) =>
    gitRun(["ls-tree", "-r", "-z", treeish], repo).pipe(
      Effect.map(({ stdout }) => parseLsTreeZ(stdout)),
    ),

  readBlob: (repo, oid) =>
    gitRunBuffer(["cat-file", "blob", oid], repo).pipe(Effect.map(({ stdout }) => stdout)),

  // `path` does not exist yet, so the process cwd must be its (already-created)
  // parent — the caller is responsible for mkdirp'ing it first.
  cloneRepo: (remote, path) =>
    gitRun(["clone", "--", remote, path], dirname(path)).pipe(Effect.asVoid),

  fetchRemote: (remote, repo) => gitRun(["fetch", "--", remote], repo).pipe(Effect.asVoid),

  remoteUrl: (remote, repo) =>
    gitRunAllowFail(["remote", "get-url", remote], repo).pipe(
      Effect.map(({ stdout, exitCode }) => (exitCode === 0 ? stdout.trim() : null)),
    ),

  // The name git commits under, as git answers it (see gitIdent).
  committerName: (repo) =>
    gitIdent(repo, "committer").pipe(Effect.map((ident) => (ident === null ? null : ident.name))),

  // The identity git authors a commit under, as git answers it (see gitIdent).
  authorIdentity: (repo) => gitIdent(repo, "author"),

  listRefs: (repo, prefix) =>
    gitRun(["for-each-ref", "--format=%(refname)", prefix], repo).pipe(
      Effect.map(({ stdout }) => parseRefList(stdout).toSorted()),
    ),

  // Each `--exclude` applies only to the next `--branches`, and for `--branches`
  // git matches exclude patterns without the `refs/heads/` prefix, so short
  // names go here. Tags and remote-tracking refs are never excluded.
  countUnpreservedCommits: (repo, branch, deleting) => {
    const args = [
      "rev-list",
      "--count",
      `refs/heads/${branch}`,
      "--not",
      ...deleting.map((b) => `--exclude=${b}`),
      "--branches",
      "--tags",
      "--remotes",
    ];
    return gitRun(args, repo).pipe(
      Effect.flatMap(({ stdout }) => {
        const count = parseRevListCount(stdout);
        if (count === null) {
          return Effect.fail(
            new GitError({
              message: `the \`git rev-list\` count "${stdout.trim()}" could not be parsed`,
              command: `git ${args.join(" ")}`,
              args,
            }),
          );
        }
        return Effect.succeed(count);
      }),
    );
  },

  listWorktrees: (repo) =>
    gitRun(["worktree", "list", "--porcelain"], repo).pipe(
      Effect.map(({ stdout }) => parseWorktreeListPorcelain(stdout)),
    ),

  // `--before` compares committer dates; with nothing older, rev-list prints
  // nothing and exits 0.
  commitBefore: (repo, instant) =>
    gitRun(["rev-list", "-1", `--before=${instant}`, "HEAD"], repo).pipe(
      Effect.map(({ stdout }) => parseHeadCommitOutput(stdout)),
    ),

  // One batch-check answers every path: git prints one line per input line, in
  // order, either the size or `<object> missing`. A path holding a newline
  // cannot be asked in this protocol, so it counts as missing.
  blobSizes: (repo, commit, paths) => {
    const asked = paths.filter((path) => !path.includes("\n"));
    if (asked.length === 0) return Effect.succeed(Object.fromEntries(paths.map((p) => [p, 0])));
    return gitRun(["cat-file", "--batch-check=%(objecttype) %(objectsize)"], repo, {
      input: `${asked.map((path) => `${commit}:${path}`).join("\n")}\n`,
    }).pipe(
      Effect.map(({ stdout }) => {
        const answers = stdout.split("\n");
        const sizes: Record<string, number> = Object.fromEntries(paths.map((p) => [p, 0]));
        asked.forEach((path, i) => {
          // Only a blob counts: a tree's size is its listing, not its files.
          const blob = /^blob (\d+)$/.exec(answers[i]?.trim() ?? "");
          sizes[path] = blob === null ? 0 : Number(blob[1]);
        });
        return sizes;
      }),
    );
  },

  headTree: (path) =>
    gitRun(["rev-parse", "--verify", "HEAD^{tree}"], path).pipe(
      Effect.flatMap(({ stdout }) => parseTreeId(stdout, "git rev-parse HEAD^{tree}")),
    ),

  snapshotWorktree: (path) => snapshotWorktreeEffect(path),

  commitChangedPaths: (repo, commit) =>
    Effect.gen(function* () {
      const target = `${commit}^{commit}`;
      const { stdout: parents } = yield* gitRun(
        ["rev-list", "--parents", "-n", "1", target, "--"],
        repo,
      );
      const firstParent = parents.trim().split(" ")[1];
      const { stdout } = yield* gitRun(
        [
          "-c",
          "core.quotePath=false",
          "diff-tree",
          "-r",
          "--no-commit-id",
          "--name-only",
          "--no-renames",
          "-z",
          ...(firstParent === undefined ? ["--root", target] : [firstParent, target]),
        ],
        repo,
      );
      return [...new Set(stdout.split("\0").filter((p) => p.length > 0))].toSorted();
    }),

  commitsSince: (repo, tip, since) => commitsSinceEffect(repo, tip, since),

  patchIds: (repo, commits) =>
    commits.length === 0 ? Effect.succeed(new Map()) : patchIdsEffect(repo, commits),

  changedPathsBetween: (path, fromTree, toTree) =>
    changedPathsBetweenEffect(path, fromTree, toTree),

  worktreeTree: (path) => worktreeTreeEffect(path),

  restoreWorktreeToTree: (path, from, to) =>
    from === to
      ? Effect.void
      : changedPathsBetweenEffect(path, from, to).pipe(
          Effect.flatMap((changed) =>
            restorePathsEffect(
              path,
              to,
              changed.map((entry) => entry.path),
            ),
          ),
        ),

  blobIds: (path, tree, paths) => blobIdsEffect(path, tree, paths),

  observeWorktree: (path, base, isProtected) => observeWorktreeEffect(path, base, isProtected),

  restorePaths: (path, tree, paths) => restorePathsEffect(path, tree, paths),

  diffTrees: (repo, fromTree, toTree) =>
    gitRun(
      [
        "diff-tree",
        "-p",
        "-r",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "--no-renames",
        fromTree,
        toTree,
      ],
      repo,
    ).pipe(Effect.map(({ stdout }) => stdout)),

  commitTree: (worktree, tree, subject, body) => commitTreeEffect(worktree, tree, subject, body),

  rebaseOnto: (worktree, upstream, onto) => rebaseOntoEffect(worktree, upstream, onto),

  fastForward: (worktree, branch, from, to) => fastForwardEffect(worktree, branch, from, to),
};

/**
 * The repository-less git layer: every call runs as given, except
 * `addWorktree`, which always runs with hooks and fsmonitor off. For commands
 * that stay in the main checkout, and for tests.
 */
export const NodeGitLayer: Layer.Layer<Git> = Layer.succeed(Git, nodeGitOps);

const plainGitRunner = (args: readonly string[], cwd: string): Promise<string> =>
  spawnGit(args, cwd, "utf8", {}).then(({ stdout }) => stdout.toString());

/**
 * The git layer. Built with the main checkout's root, it hardens every call
 * whose cwd lies in a linked worktree registered in that repository, other
 * than the root itself: the worktree's `.git` must still name its registered
 * gitdir, or the call fails with a GitError and no git runs there; then it
 * runs with `-c core.hooksPath=/dev/null -c core.fsmonitor=false`. Calls in
 * the main checkout, a records clone or anywhere else run as given. Without a
 * root it is `NodeGitLayer`.
 *
 * The layer provides the guard next to the Git service, as the current
 * worktree guard of every effect it is provided to, so each port call reads it
 * where it runs.
 */
export function makeNodeGitLayer(options?: { readonly repoRoot: string }): Layer.Layer<Git> {
  if (options === undefined) return NodeGitLayer;
  const { repoRoot } = options;
  return Layer.merge(
    NodeGitLayer,
    Layer.sync(CurrentWorktreeGuard, () => makeWorktreeGuard(repoRoot, plainGitRunner)),
  );
}
