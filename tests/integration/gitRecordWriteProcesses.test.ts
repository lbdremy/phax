import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Effect, Layer, Result } from "effect";
import { commitRecordTree } from "../../src/app/recordPlumbing.js";
import { decodeBranchName } from "../../src/domain/branded.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { Git, GitError, type WriteTreeCommitInput } from "../../src/ports/git.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { traceGitProcesses } from "../helpers/gitProcessTrace.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";

// The record write's git processes: as many for twenty files as for one, the
// branch still moved by compare-and-swap, and its tip read again by each command.

const BRANCH = Result.getOrThrow(decodeBranchName("phax/records/v1"));
const REF = "refs/heads/phax/records/v1";
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

type RecordFiles = WriteTreeCommitInput["files"];

let root: string;
let repo: string;
let restoreGit: () => void;

const git = (...args: string[]): string =>
  boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repo }).trim();

const writeTree = (
  files: RecordFiles,
  parent: string | null,
  expectedTip: string | null,
): Effect.Effect<string, GitError> =>
  Effect.flatMap(Git, (ops) =>
    ops.writeTreeCommit({ repo, branch: BRANCH, message: "record", files, parent, expectedTip }),
  ).pipe(Effect.provide(NodeGitLayer));

/** `count` files over nested directories, each with its own content. */
const filesOf = (count: number): RecordFiles =>
  Array.from({ length: count }, (_, i) => ({
    path: `key/dir-${i % 3}/deep/file-${i}.md`,
    content: Buffer.from(`content ${i}\n`),
  }));

/** A commit holding the base commit's (empty) tree, made by plain git; no ref moves. */
const plainCommit = (message: string): string => git("commit-tree", "HEAD^{tree}", "-m", message);

beforeEach(() => {
  restoreGit = isolateGit();
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-record-processes-")));
  repo = join(root, "repo");
  mkdirSync(repo);
  git("init", "--initial-branch=main");
  disableGitAutoMaintenance(repo);
  git("config", "--local", "user.email", "ada@example.test");
  git("config", "--local", "user.name", "Ada Example");
  git("config", "--local", "commit.gpgsign", "false");
  git("commit", "--allow-empty", "-m", "chore: base");
});

afterEach(() => {
  removeTempDir(root);
  restoreGit();
});

describe("the record write's git processes", () => {
  it("starts the same five processes for twenty files as for one", async () => {
    const one = await traceGitProcesses(() => Effect.runPromise(writeTree(filesOf(1), null, null)));
    const twenty = await traceGitProcesses(() =>
      Effect.runPromise(writeTree(filesOf(20), one.result, one.result)),
    );

    const expected = [
      "hash-object -w --no-filters --stdin-paths",
      "update-index --index-info",
      "write-tree",
      "commit-tree",
      "update-ref --stdin",
    ];
    expect(one.processes.map((p) => p.signature)).toEqual(expected);
    expect(twenty.processes.map((p) => p.signature)).toEqual(expected);

    // The tree holds every path, each with its own content and not a neighbour's.
    expect(git("ls-tree", "-r", "--name-only", twenty.result).split("\n").toSorted()).toEqual(
      filesOf(20)
        .map((file) => file.path)
        .toSorted(),
    );
    for (const i of [0, 9, 10, 19]) {
      expect(git("show", `${twenty.result}:key/dir-${i % 3}/deep/file-${i}.md`)).toBe(
        `content ${i}`,
      );
    }
  });

  it("gives a record without files the empty tree", async () => {
    const { result, processes } = await traceGitProcesses(() =>
      Effect.runPromise(writeTree([], null, null)),
    );

    expect(git("rev-parse", `${result}^{tree}`)).toBe(EMPTY_TREE);
    expect(git("rev-parse", REF)).toBe(result);
    expect(processes.map((p) => p.signature)).toEqual([
      "write-tree",
      "commit-tree",
      "update-ref --stdin",
    ]);
  });
});

describe("the record write against a moved branch", () => {
  it("refuses a tip that is no longer the branch's, and leaves the branch where it is", async () => {
    const tipA = plainCommit("a");
    const tipB = plainCommit("b");
    git("update-ref", REF, tipA);
    git("update-ref", REF, tipB);

    const error = await Effect.runPromise(Effect.flip(writeTree(filesOf(2), tipA, tipA)));

    expect(error).toBeInstanceOf(GitError);
    expect(error.command).toMatch(/^git update-ref/);
    expect(git("rev-parse", REF)).toBe(tipB);
  });

  it("parents a second command's record on the tip plain git moved the branch to", async () => {
    const folder = join(root, "artifacts");
    mkdirSync(folder);
    writeFileSync(join(folder, "a.md"), "artifact\n");
    const writeRecord = async (key: string): Promise<string> => {
      const { commitSha } = await Effect.runPromise(
        commitRecordTree({
          repo,
          remote: "origin",
          folder,
          key,
          artifactPaths: ["a.md"],
          manifest: { key },
          message: `records: ${key}`,
        }).pipe(Effect.provide(Layer.mergeAll(NodeFileSystemLayer, NodeGitLayer))),
      );
      return commitSha;
    };

    const first = await writeRecord("k1");
    const moved = git("commit-tree", "HEAD^{tree}", "-p", first, "-m", "moved by plain git");
    git("update-ref", REF, moved);
    const second = await writeRecord("k2");

    expect(git("rev-parse", `${second}^`)).toBe(moved);
    expect(git("rev-parse", REF)).toBe(second);
  });
});
