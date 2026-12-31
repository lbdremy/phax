import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NodeGitLayer } from "../../src/infra/git.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { Git, GitError, type GitOps } from "../../src/ports/git.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

// The Git port's landing operations against the real adapter: a rebase of a
// worktree's branch onto a new commit, and a fast-forward of a worktree's
// branch and files that keeps every unrelated uncommitted change. Each case
// builds its own repository, with a final worktree beside the main checkout as
// a run's final worktree stands.

const BASE: Readonly<Record<string, string>> = {
  ".gitignore": "ignored/\n",
  "src/a.ts": "export const a = 1;\n",
  "src/b.ts": "export const b = 1;\n",
};

interface Repo {
  readonly root: string;
  readonly main: string;
  readonly base: string;
  git(cwd: string, ...args: string[]): string;
  /** Write `files` in `cwd`, stage everything and commit with `message` kept verbatim. */
  commit(cwd: string, message: string, files: Readonly<Record<string, string>>): string;
  /** A new worktree at `<root>/<name>` holding the new branch `name`, created at `at`. */
  worktree(name: string, at: string): string;
  write(cwd: string, path: string, content: string): void;
  read(cwd: string, path: string): string | null;
  run<A>(effect: (git: GitOps) => Effect.Effect<A, GitError>): Promise<A>;
  /** The GitError the call fails with; a call that succeeds fails the test. */
  failure<A>(effect: (git: GitOps) => Effect.Effect<A, GitError>): Promise<GitError>;
  teardown(): void;
}

function makeRepo(): Repo {
  const restoreGit = isolateGit();
  const root = realpathSync(mkdtempSync(join(tmpdir(), "phax-git-landing-")));
  const main = join(root, "main");
  const git = (cwd: string, ...args: string[]) =>
    boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd });
  const write = (cwd: string, path: string, content: string) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), content);
  };
  let messageFiles = 0;
  const commit = (cwd: string, message: string, files: Readonly<Record<string, string>>) => {
    for (const [path, content] of Object.entries(files)) write(cwd, path, content);
    git(cwd, "add", "-A");
    const file = join(root, `message-${messageFiles++}.txt`);
    writeFileSync(file, message);
    git(cwd, "commit", "-q", "--cleanup=verbatim", "-F", file);
    return git(cwd, "rev-parse", "HEAD").trim();
  };
  initTestRepo(main, {
    initialBranch: "main",
    identity: { name: "Ada Example", email: "ada@example.test" },
  });
  disableGitAutoMaintenance(main);
  const base = commit(main, "base\n", BASE);
  return {
    root,
    main,
    base,
    git,
    commit,
    worktree: (name, at) => {
      const path = join(root, name);
      git(main, "worktree", "add", "-q", "-b", name, path, at);
      return path;
    },
    write,
    read: (cwd, path) =>
      existsSync(join(cwd, path)) ? readFileSync(join(cwd, path), "utf8") : null,
    run: (effect) => Effect.runPromise(Effect.provide(Effect.flatMap(Git, effect), NodeGitLayer)),
    failure: (effect) =>
      Effect.runPromise(Effect.provide(Effect.flip(Effect.flatMap(Git, effect)), NodeGitLayer)),
    teardown: () => {
      removeTempDir(root);
      restoreGit();
    },
  };
}

/** Each commit's raw message in `range`, oldest first. */
function messages(repo: Repo, cwd: string, range: string): string[] {
  const out = repo.git(cwd, "log", "--reverse", "--format=%B%x00", range);
  return out
    .split("\0")
    .map((m) => m.replace(/^\n/, ""))
    .filter((m) => m.length > 0);
}

/** What a worktree's state is: its branch, HEAD, porcelain status and index tree. */
function snapshot(repo: Repo, cwd: string) {
  return {
    branch: repo.git(cwd, "symbolic-ref", "HEAD").trim(),
    head: repo.git(cwd, "rev-parse", "HEAD").trim(),
    status: repo.git(cwd, "status", "--porcelain", "--untracked-files=all"),
    index: repo.git(cwd, "write-tree").trim(),
  };
}

const FIX_ONE =
  "fix(a): raise a\n\nThe first fix.\n\nShort-Name: gate-retry\nRun-Id: run-1\nRun-Kind: do\n";
const FIX_TWO =
  "fix(b): raise b\n\nThe second fix,\nover two lines.\n\nShort-Name: gate-retry\nRun-Id: run-1\nRun-Kind: do\nFinding-Run: run-0\nFinding: F2\nFinding: F5\n";

describe("landing operations Git port contract: real git adapter", () => {
  let repo: Repo;

  beforeEach(() => {
    repo = makeRepo();
  });

  afterEach(() => {
    repo.teardown();
  });

  describe("rebaseOnto", () => {
    it("moves the branch onto the new commit and keeps every message and trailer byte for byte", async () => {
      const finalWt = repo.worktree("final", repo.base);
      const fixWt = repo.worktree("fix", repo.base);
      repo.commit(fixWt, FIX_ONE, { "src/a.ts": "export const a = 2;\n" });
      const oldTip = repo.commit(fixWt, FIX_TWO, { "src/b.ts": "export const b = 2;\n" });
      const onto = repo.commit(finalWt, "docs: a note\n", { "NOTES.md": "a note\n" });

      const answer = await repo.run((git) => git.rebaseOnto(fixWt, repo.base, onto));

      const tip = repo.git(fixWt, "rev-parse", "HEAD").trim();
      expect(answer).toEqual({ kind: "rebased", tip });
      expect(tip).not.toBe(oldTip);
      expect(repo.git(repo.main, "rev-parse", "refs/heads/fix").trim()).toBe(tip);
      expect(repo.git(fixWt, "symbolic-ref", "HEAD").trim()).toBe("refs/heads/fix");
      expect(repo.git(fixWt, "rev-parse", `${tip}~2`).trim()).toBe(onto);
      expect(messages(repo, fixWt, `${onto}..${tip}`)).toEqual([FIX_ONE, FIX_TWO]);
      expect(repo.git(fixWt, "status", "--porcelain", "--untracked-files=all")).toBe("");
      expect(repo.read(fixWt, "NOTES.md")).toBe("a note\n");
      expect(repo.read(fixWt, "src/b.ts")).toBe("export const b = 2;\n");
    });

    it("answers the conflicted paths and leaves branch, HEAD, index and files as before", async () => {
      const finalWt = repo.worktree("final", repo.base);
      const fixWt = repo.worktree("fix", repo.base);
      repo.commit(fixWt, FIX_ONE, {
        "src/a.ts": "export const a = 2;\n",
        "src/b.ts": "export const b = 2;\n",
      });
      const onto = repo.commit(finalWt, "fix(a): a by hand\n", {
        "src/a.ts": "export const a = 3;\n",
        "src/b.ts": "export const b = 3;\n",
      });
      const before = snapshot(repo, fixWt);

      const answer = await repo.run((git) => git.rebaseOnto(fixWt, repo.base, onto));

      expect(answer).toEqual({ kind: "conflict", paths: ["src/a.ts", "src/b.ts"] });
      expect(snapshot(repo, fixWt)).toEqual(before);
      expect(repo.read(fixWt, "src/a.ts")).toBe("export const a = 2;\n");
      expect(repo.read(fixWt, "src/b.ts")).toBe("export const b = 2;\n");
      const rebaseDir = repo.git(
        fixWt,
        "rev-parse",
        "--path-format=absolute",
        "--git-path",
        "rebase-merge",
      );
      expect(existsSync(rebaseDir.trim())).toBe(false);
    });

    it("fails with git's stderr when git refuses to rebase a dirty worktree", async () => {
      const finalWt = repo.worktree("final", repo.base);
      const fixWt = repo.worktree("fix", repo.base);
      repo.commit(fixWt, FIX_ONE, { "src/a.ts": "export const a = 2;\n" });
      const onto = repo.commit(finalWt, "docs: a note\n", { "NOTES.md": "a note\n" });
      repo.write(fixWt, "src/b.ts", "uncommitted\n");
      const before = snapshot(repo, fixWt);

      const error = await repo.failure((git) => git.rebaseOnto(fixWt, repo.base, onto));

      expect(error).toBeInstanceOf(GitError);
      expect(error.stderr ?? "").not.toBe("");
      expect(snapshot(repo, fixWt)).toEqual(before);
    });
  });

  describe("fastForward", () => {
    // The final worktree at base; `to` on a branch from base changes src/a.ts and adds src/new.ts.
    const setup = () => {
      const finalWt = repo.worktree("final", repo.base);
      const fixWt = repo.worktree("fix", repo.base);
      const to = repo.commit(fixWt, FIX_ONE, {
        "src/a.ts": "export const a = 2;\n",
        "src/new.ts": "export const fresh = true;\n",
      });
      return { finalWt, to };
    };

    it("moves branch and worktree and keeps unrelated uncommitted changes and untracked files", async () => {
      const { finalWt, to } = setup();
      const tracked = "export const b = 1; // edited \r\n\u00e9\n";
      const untracked = "scratch\u0000bytes\n";
      repo.write(finalWt, "src/b.ts", tracked);
      repo.write(finalWt, "scratch/todo.txt", untracked);
      repo.write(finalWt, "ignored/cache.bin", "cache\n");

      const answer = await repo.run((git) => git.fastForward(finalWt, "final", repo.base, to));

      expect(answer).toEqual({ kind: "moved" });
      expect(repo.git(finalWt, "rev-parse", "HEAD").trim()).toBe(to);
      expect(repo.git(repo.main, "rev-parse", "refs/heads/final").trim()).toBe(to);
      expect(repo.git(finalWt, "symbolic-ref", "HEAD").trim()).toBe("refs/heads/final");
      expect(repo.read(finalWt, "src/a.ts")).toBe("export const a = 2;\n");
      expect(repo.read(finalWt, "src/new.ts")).toBe("export const fresh = true;\n");
      expect(readFileSync(join(finalWt, "src/b.ts"))).toEqual(Buffer.from(tracked));
      expect(readFileSync(join(finalWt, "scratch/todo.txt"))).toEqual(Buffer.from(untracked));
      expect(repo.read(finalWt, "ignored/cache.bin")).toBe("cache\n");
      expect(repo.git(finalWt, "status", "--porcelain", "--untracked-files=all")).toBe(
        " M src/b.ts\n?? scratch/todo.txt\n",
      );
    });

    it("keeps an unrelated staged change staged", async () => {
      const { finalWt, to } = setup();
      repo.write(finalWt, "src/b.ts", "export const b = 9;\n");
      repo.git(finalWt, "add", "src/b.ts");

      const answer = await repo.run((git) => git.fastForward(finalWt, "final", repo.base, to));

      expect(answer).toEqual({ kind: "moved" });
      expect(repo.git(finalWt, "rev-parse", "HEAD").trim()).toBe(to);
      expect(repo.git(finalWt, "status", "--porcelain", "--untracked-files=all")).toBe(
        "M  src/b.ts\n",
      );
    });

    it.each([
      {
        name: "a tracked change",
        path: "src/a.ts",
        prepare: (r: Repo, wt: string) => r.write(wt, "src/a.ts", "export const a = 7;\n"),
      },
      {
        name: "a staged change",
        path: "src/a.ts",
        prepare: (r: Repo, wt: string) => {
          r.write(wt, "src/a.ts", "export const a = 8;\n");
          r.git(wt, "add", "src/a.ts");
        },
      },
      {
        name: "an untracked file at a path to adds",
        path: "src/new.ts",
        prepare: (r: Repo, wt: string) => r.write(wt, "src/new.ts", "mine\n"),
      },
    ])("answers blocked over $name and moves nothing", async ({ path, prepare }) => {
      const { finalWt, to } = setup();
      prepare(repo, finalWt);
      repo.write(finalWt, "src/b.ts", "unrelated\n");
      const before = snapshot(repo, finalWt);
      const bytes = repo.read(finalWt, path);

      const answer = await repo.run((git) => git.fastForward(finalWt, "final", repo.base, to));

      expect(answer).toEqual({ kind: "blocked", paths: [path] });
      expect(snapshot(repo, finalWt)).toEqual(before);
      expect(repo.git(repo.main, "rev-parse", "refs/heads/final").trim()).toBe(repo.base);
      expect(repo.read(finalWt, path)).toBe(bytes);
      expect(repo.read(finalWt, "src/b.ts")).toBe("unrelated\n");
    });

    it("answers not-at with HEAD's full sha when HEAD is not from, and moves nothing", async () => {
      const { finalWt, to } = setup();
      const before = snapshot(repo, finalWt);

      const answer = await repo.run((git) => git.fastForward(finalWt, "final", to, to));

      expect(answer).toEqual({ kind: "not-at", head: repo.base });
      expect(snapshot(repo, finalWt)).toEqual(before);
    });

    it.each([
      ["a detached HEAD at the branch's tip", ["checkout", "-q", "--detach"], null],
      ["another branch at the same tip", ["checkout", "-q", "-b", "elsewhere"], "elsewhere"],
    ] as const)(
      "answers off-branch over %s, and moves nothing",
      async (_name, args, checkedOut) => {
        const { finalWt, to } = setup();
        repo.git(finalWt, ...args);

        const answer = await repo.run((git) => git.fastForward(finalWt, "final", repo.base, to));

        expect(answer).toEqual({ kind: "off-branch", checkedOut });
        expect(repo.git(finalWt, "rev-parse", "HEAD").trim()).toBe(repo.base);
        expect(repo.git(repo.main, "rev-parse", "refs/heads/final").trim()).toBe(repo.base);
        expect(repo.read(finalWt, "src/new.ts")).toBeNull();
      },
    );

    it("fails when to does not descend from from, with nothing moved", async () => {
      const { finalWt, to } = setup();
      const from = repo.commit(finalWt, "docs: a note\n", { "NOTES.md": "a note\n" });
      const before = snapshot(repo, finalWt);

      const error = await repo.failure((git) => git.fastForward(finalWt, "final", from, to));

      expect(error).toBeInstanceOf(GitError);
      expect(snapshot(repo, finalWt)).toEqual(before);
      expect(repo.git(repo.main, "rev-parse", "refs/heads/final").trim()).toBe(from);
      expect(repo.read(finalWt, "src/new.ts")).toBeNull();
    });
  });
});

describe("landing operations Git port: fake git", () => {
  it("records each rebaseOnto call and answers its queue, then the default", async () => {
    const fake = makeFakeGit();
    fake.impl.rebaseOntoAnswers.push({ kind: "conflict", paths: ["src/a.ts"] });

    const first = await Effect.runPromise(fake.impl.rebaseOnto("/wt/fix", "start", "tip-1"));
    const second = await Effect.runPromise(fake.impl.rebaseOnto("/wt/fix", "tip-1", "tip-2"));

    expect(first).toEqual({ kind: "conflict", paths: ["src/a.ts"] });
    expect(second).toEqual({ kind: "rebased", tip: "tip-2" });
    expect(fake.impl.calls).toEqual([
      { method: "rebaseOnto", worktree: "/wt/fix", upstream: "start", onto: "tip-1" },
      { method: "rebaseOnto", worktree: "/wt/fix", upstream: "tip-1", onto: "tip-2" },
    ]);
  });

  it("records each fastForward call and answers its queue, then the default", async () => {
    const fake = makeFakeGit();
    fake.impl.fastForwardAnswers.push(
      { kind: "blocked", paths: ["src/a.ts"] },
      { kind: "not-at", head: "c".repeat(40) },
    );

    const answers = [];
    for (let i = 0; i < 3; i++) {
      answers.push(
        await Effect.runPromise(fake.impl.fastForward("/wt/final", "final", "from", "to")),
      );
    }

    expect(answers).toEqual([
      { kind: "blocked", paths: ["src/a.ts"] },
      { kind: "not-at", head: "c".repeat(40) },
      { kind: "moved" },
    ]);
    expect(fake.impl.calls).toEqual(
      Array.from({ length: 3 }, () => ({
        method: "fastForward",
        worktree: "/wt/final",
        branch: "final",
        from: "from",
        to: "to",
      })),
    );
  });
});
