import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Effect, Result } from "effect";
import { decodeBranchName } from "../../src/domain/branded.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { Git } from "../../src/ports/git.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";

// Characterization of the record write: the blob, tree and commit ids a fixed
// set of files gets through `writeTreeCommit`, in a repository whose attributes
// and autocrlf would change the ids of any writer that applied filters. The
// literal ids below were captured from the writer as it stood before the
// process reductions; a later change to the writer must leave them as they are.

const BRANCH = Result.getOrThrow(decodeBranchName("phax/records/v1"));
const REF = "refs/heads/phax/records/v1";
const MESSAGE = "records: write the fixed record\n\nA body line.";

const FILES: readonly { path: string; content: Uint8Array }[] = [
  { path: "k1/record.json", content: Buffer.from('{"id":"k1","n":1}\n') },
  { path: "k1/prompts/deep/turn-1.md", content: Buffer.from("# Turn 1\n\nHello.\n") },
  { path: "k1/clé.md", content: Buffer.from("accent: é\n") },
  { path: "k1/empty.txt", content: new Uint8Array() },
  { path: "k1/crlf.txt", content: Buffer.from("one\r\ntwo\r\nthree\r\n") },
  { path: "k1/binary.bin", content: Uint8Array.from([0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28, 0x0a]) },
];

// The parent and the orphan hold the same files, so they share a tree: only the commit differs.
const TREE = "bfbb2d94e23b72aee2fb18cbe01cb2e750286a9b";

// `git ls-tree -r` as `blobsOf` shapes it: git quotes the non-ASCII path.
const BLOBS = [
  "100644 blob 2ab2af221c96b2b47b4b794afe665d8763ec2739 k1/binary.bin",
  "100644 blob 65fc0171bc3b018c407bcb9c49be85484e56101d k1/record.json",
  '100644 blob 8e881b7b39285997e6392da1db61d9f6fa6ba4b2 "k1/cl\\303\\251.md"',
  "100644 blob aa6dec69eb48dae5c4a07b6baac7b0d2174ddbda k1/prompts/deep/turn-1.md",
  "100644 blob e1587ff9ea6ced3af32e07e4b6b68d21374907ec k1/crlf.txt",
  "100644 blob e69de29bb2d1d6434b8b29ae775ad8c2e48c5391 k1/empty.txt",
];

let repo: string;
let restoreGit: () => void;

const git = (...args: string[]): string =>
  boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repo });

const writeRecord = (parent: string | null, expectedTip: string | null): Promise<string> =>
  Effect.runPromise(
    Effect.flatMap(Git, (ops) =>
      ops.writeTreeCommit({
        repo,
        branch: BRANCH,
        message: MESSAGE,
        files: FILES,
        parent,
        expectedTip,
      }),
    ).pipe(Effect.provide(NodeGitLayer)),
  );

const blobsOf = (commit: string): string[] =>
  git("ls-tree", "-r", commit)
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.replace("\t", " "))
    .toSorted();

beforeEach(() => {
  restoreGit = isolateGit();
  vi.stubEnv("GIT_AUTHOR_NAME", "Ada Example");
  vi.stubEnv("GIT_AUTHOR_EMAIL", "ada@example.test");
  vi.stubEnv("GIT_AUTHOR_DATE", "2026-01-02T03:04:05Z");
  vi.stubEnv("GIT_COMMITTER_NAME", "Ada Example");
  vi.stubEnv("GIT_COMMITTER_EMAIL", "ada@example.test");
  vi.stubEnv("GIT_COMMITTER_DATE", "2026-01-02T03:04:05Z");
  repo = realpathSync(mkdtempSync(join(tmpdir(), "phax-record-identity-")));
  git("init", "--initial-branch=main");
  disableGitAutoMaintenance(repo);
  git("config", "--local", "user.email", "ada@example.test");
  git("config", "--local", "user.name", "Ada Example");
  git("config", "--local", "commit.gpgsign", "false");
  git("config", "--local", "core.autocrlf", "true");
  writeFileSync(join(repo, ".gitattributes"), "* text=auto eol=crlf\n");
  writeFileSync(join(repo, "base.txt"), "base\n");
  git("add", "-A");
  git("commit", "-m", "chore: base");
});

afterEach(() => {
  vi.unstubAllEnvs();
  removeTempDir(repo);
  restoreGit();
});

describe("the record write's ids", () => {
  it("gives a record on a parent the blobs, tree and commit it always had", async () => {
    const parent = git("rev-parse", "HEAD").trim();

    const commit = await writeRecord(parent, null);

    expect(parent).toBe("7c72ec378b449c554f6b3d2d29545355e84ee8b1");
    expect(commit).toBe("c43450bbde637f0492e3dba15f5ddfd51eb584d0");
    expect(git("rev-parse", `${commit}^{tree}`).trim()).toBe(TREE);
    expect(blobsOf(commit)).toEqual(BLOBS);
    expect(git("rev-parse", REF).trim()).toBe(commit);
    expect(git("rev-parse", `${commit}^`).trim()).toBe(parent);
  });

  it("gives an orphan record on an absent branch its own ids", async () => {
    const commit = await writeRecord(null, null);

    expect(commit).toBe("fa01920655030f472ac2221a5445309bc50432aa");
    expect(git("rev-parse", `${commit}^{tree}`).trim()).toBe(TREE);
    expect(blobsOf(commit)).toEqual(BLOBS);
    expect(git("rev-parse", REF).trim()).toBe(commit);
    expect(git("rev-list", "--parents", "-n", "1", commit).trim()).toBe(commit);
  });
});
