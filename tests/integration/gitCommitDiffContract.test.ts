import { chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Effect, Result } from "effect";
import { decodeWorktreePath } from "../../src/domain/branded.js";
import type { NameStatusEntry } from "../../src/domain/reconciliation/types.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { Git, type GitError, type GitOps } from "../../src/ports/git.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { traceGitProcesses } from "../helpers/gitProcessTrace.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";

// commitDiff reads a commit's patch and its changed paths in one git process;
// both must be what two separate git processes answer for the same commit.

/** The expected answer, its patch read without commitDiff. */
interface Expected {
  readonly commit: string;
  readonly patch: string;
  readonly changes: readonly NameStatusEntry[];
}

/** One backend under test. */
interface World {
  readonly repo: string;
  run<A>(effect: (git: GitOps) => Effect.Effect<A, GitError>): Promise<A>;
  /** A commit with every kind of change the reconciliation meets. */
  commitEveryKind(): Expected;
  /** A commit with its parent's tree. */
  commitNothing(): Expected;
  teardown(): void;
}

// In git's order (the new path's bytes), a non-ASCII path quoted as git prints it.
const EVERY_KIND: readonly NameStatusEntry[] = [
  { status: "added", path: "assets/logo.bin" },
  { status: "modified", path: "scripts/run.sh" },
  { status: "added", path: "src/added.ts" },
  { status: "added", path: '"src/cl\\303\\251.ts"' },
  { status: "deleted", path: "src/deleted.ts" },
  { status: "modified", path: "src/modified.ts" },
  { status: "renamed", path: "src/new name.ts", oldPath: "src/old-name.ts" },
];

function realWorld(): World {
  const restoreGit = isolateGit();
  const root = mkdtempSync(join(tmpdir(), "phax-git-commit-diff-"));
  const repo = join(root, "repo");
  mkdirSync(repo);
  const git = (...args: string[]): string =>
    boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repo });
  const put = (path: string, content: string | Uint8Array): void => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  };
  git("init", "--initial-branch=main");
  disableGitAutoMaintenance(repo);
  git("config", "--local", "user.name", "Rita Replayer");
  git("config", "--local", "user.email", "rita@replay.test");
  git("config", "--local", "commit.gpgsign", "false");
  git("config", "--local", "core.quotePath", "true");
  git("config", "--local", "core.fileMode", "true");
  put("scripts/run.sh", "#!/bin/sh\necho run\n");
  put("src/deleted.ts", "export const gone = 0;\n");
  put("src/modified.ts", "export const modified = 1;\n");
  put("src/old-name.ts", "export const one = 1;\nexport const two = 2;\nexport const three = 3;\n");
  git("add", "-A");
  git("commit", "-m", "chore: base");

  const committed = (changes: readonly NameStatusEntry[]): Expected => {
    const commit = git("rev-parse", "HEAD").trim();
    const patch = git("diff", "--no-ext-diff", "--no-textconv", `${commit}^`, commit, "--");
    return { commit, patch, changes };
  };
  return {
    repo,
    run: (effect) => Effect.runPromise(Effect.provide(Effect.flatMap(Git, effect), NodeGitLayer)),
    commitEveryKind: () => {
      put("assets/logo.bin", Uint8Array.from([0, 1, 2, 0xff, 0xfe, 0, 7, 0x80]));
      chmodSync(join(repo, "scripts/run.sh"), 0o755);
      put("src/added.ts", "export const added = 1;\n\n:100644 not a raw line\n");
      put("src/clé.ts", "export const accent = 'é';\n");
      rmSync(join(repo, "src/deleted.ts"));
      put("src/modified.ts", "export const modified = 2;\n");
      renameSync(join(repo, "src/old-name.ts"), join(repo, "src/new name.ts"));
      git("add", "-A");
      git("commit", "-m", "feat: every kind");
      return committed(EVERY_KIND);
    },
    commitNothing: () => {
      git("commit", "--allow-empty", "-m", "chore: nothing");
      return committed([]);
    },
    teardown: () => {
      removeTempDir(root);
      restoreGit();
    },
  };
}

function fakeWorld(): World {
  const fake = makeFakeGit();
  const repo = "/fake/repo";
  return {
    repo,
    run: (effect) => Effect.runPromise(effect(fake.impl)),
    commitEveryKind: () => {
      const commit = fake.impl.addFakeCommit({ parent: null, paths: ["src/added.ts"] });
      const patch = "diff --git a/src/added.ts b/src/added.ts\n";
      fake.impl.commitPatches.set(commit, patch);
      fake.impl.enqueueDiffNameStatus(repo, [...EVERY_KIND]);
      return { commit, patch, changes: EVERY_KIND };
    },
    commitNothing: () => ({
      commit: fake.impl.addFakeCommit({ parent: null, paths: [] }),
      patch: "",
      changes: [],
    }),
    teardown: () => undefined,
  };
}

const worktreeOf = (repo: string) => Result.getOrThrow(decodeWorktreePath(repo));

let world: World;

describe.each([
  ["real git adapter", realWorld],
  ["fake git", fakeWorld],
] as const)("commitDiff Git port contract: %s", (_name, makeWorld) => {
  beforeEach(() => {
    world = makeWorld();
  });

  afterEach(() => {
    world.teardown();
  });

  it("answers the commit's patch and its changes, as diffNameStatus lists them", async () => {
    const { commit, patch, changes } = world.commitEveryKind();

    expect(patch).not.toBe("");
    expect(await world.run((git) => git.commitDiff(world.repo, commit))).toEqual({
      patch,
      changes,
    });
    expect(await world.run((git) => git.diffNameStatus(worktreeOf(world.repo), commit))).toEqual(
      changes,
    );
  });

  it("answers an empty patch and no changes for a commit that changes nothing", async () => {
    const { commit } = world.commitNothing();

    expect(await world.run((git) => git.commitDiff(world.repo, commit))).toEqual({
      patch: "",
      changes: [],
    });
  });
});

describe("commitDiff's git processes", () => {
  beforeEach(() => {
    world = realWorld();
  });

  afterEach(() => {
    world.teardown();
  });

  it("is one process, whatever the commit changes", async () => {
    const { commit } = world.commitEveryKind();

    const { processes } = await traceGitProcesses(() =>
      world.run((git) => git.commitDiff(world.repo, commit)),
    );

    expect(processes.map((each) => each.signature)).toEqual([
      "diff --no-ext-diff --no-textconv --patch-with-raw",
    ]);
  });
});
