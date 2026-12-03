import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NodeGitLayer } from "../../src/infra/git.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { Git, type GitError, type GitOps } from "../../src/ports/git.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";

// The Git port's worktree trees, as the before-gate runner reads them: the
// whole worktree as a tree, the paths two trees differ in, a restore from one
// tree to another and the blob ids a tree holds. One suite, run against the
// real adapter and the fake's modelled worktree.

const BASE_TOTALS = "export const total = 0;\n";

/** The files every world starts with, committed at its base. */
const BASE: Readonly<Record<string, string>> = {
  ".gitignore": ".phax-context/\nignored/\n",
  "debt-baseline.json": '{"debt":["src/legacy.ts"]}\n',
  "src/totals.ts": BASE_TOTALS,
  "src/legacy.ts": "export const legacy = 1;\n",
};

/** One adapter under test over a worktree holding `BASE`. */
interface World {
  readonly worktree: string;
  run<A>(effect: (git: GitOps) => Effect.Effect<A, GitError>): Promise<A>;
  /** Writes a file git sees. */
  write(path: string, content: string): void;
  /** Writes a file git ignores. */
  writeIgnored(path: string, content: string): void;
  remove(path: string): void;
  /** A file's content, or null when there is none. */
  read(path: string): string | null;
  teardown(): void;
}

/** The id git gives a blob of `content` (`git hash-object`). */
function blobIdOf(content: string): string {
  const bytes = Buffer.from(content, "utf8");
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

function realWorld(): World {
  const restoreGit = isolateGit();
  const worktree = realpathSync(mkdtempSync(join(tmpdir(), "phax-git-worktree-tree-")));
  const git = (...args: string[]) =>
    boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: worktree });
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(worktree, path)), { recursive: true });
    writeFileSync(join(worktree, path), content);
  };
  git("init", "--initial-branch=main");
  disableGitAutoMaintenance(worktree);
  git("config", "--local", "user.email", "ada@example.test");
  git("config", "--local", "user.name", "Ada Example");
  for (const [path, content] of Object.entries(BASE)) write(path, content);
  git("add", "-A");
  git("commit", "-m", "base");
  return {
    worktree,
    run: (effect) => Effect.runPromise(Effect.provide(Effect.flatMap(Git, effect), NodeGitLayer)),
    write,
    writeIgnored: write,
    remove: (path) => rmSync(join(worktree, path), { force: true }),
    read: (path) =>
      existsSync(join(worktree, path)) ? readFileSync(join(worktree, path), "utf8") : null,
    teardown: () => {
      removeTempDir(worktree);
      restoreGit();
    },
  };
}

function fakeWorld(): World {
  const fake = makeFakeGit();
  const worktree = "/fake/worktree";
  for (const [path, content] of Object.entries(BASE)) {
    fake.impl.setWorktreeFile(worktree, path, content);
  }
  return {
    worktree,
    run: (effect) => Effect.runPromise(effect(fake.impl)),
    write: (path, content) => fake.impl.setWorktreeFile(worktree, path, content),
    writeIgnored: (path, content) => fake.impl.setIgnoredWorktreeFile(worktree, path, content),
    remove: (path) => fake.impl.setWorktreeFile(worktree, path, null),
    read: (path) => fake.impl.worktreeFile(worktree, path),
    teardown: () => undefined,
  };
}

describe.each([
  ["real git adapter", realWorld],
  ["fake git", fakeWorld],
] as const)("worktree trees Git port contract: %s", (_name, makeWorld) => {
  let world: World;

  beforeEach(() => {
    world = makeWorld();
  });

  afterEach(() => {
    world.teardown();
  });

  const tree = () => world.run((git) => git.worktreeTree(world.worktree));
  const changed = (a: string, b: string) =>
    world.run((git) => git.changedPathsBetween(world.worktree, a, b));

  it("answers one tree for an unchanged worktree and another once a file changes", async () => {
    const first = await tree();
    expect(await tree()).toBe(first);

    world.write("src/totals.ts", "export const total = 42;\n");
    const second = await tree();

    expect(second).not.toBe(first);
    expect(await changed(first, second)).toEqual([{ status: "M", path: "src/totals.ts" }]);
  });

  it("holds an untracked file git does not ignore, and never an ignored one", async () => {
    const base = await tree();

    world.write("src/generated.ts", "// generated\n");
    const withUntracked = await tree();
    world.writeIgnored("ignored/build.log", "built\n");
    world.write(".phax-context/phase-handoff.md", "## What was delivered\n");

    expect(await changed(base, withUntracked)).toEqual([{ status: "A", path: "src/generated.ts" }]);
    expect(await tree()).toBe(withUntracked);
  });

  it("lists every path two trees differ in, with its status, sorted by path", async () => {
    const base = await tree();

    world.write("src/totals.ts", "export const total = 42;\n");
    world.remove("src/legacy.ts");
    world.write("debt-baseline.json", '{"debt":[]}\n');
    world.write("src/added.ts", "export const added = true;\n");
    const after = await tree();

    expect(await changed(base, after)).toEqual([
      { status: "M", path: "debt-baseline.json" },
      { status: "A", path: "src/added.ts" },
      { status: "D", path: "src/legacy.ts" },
      { status: "M", path: "src/totals.ts" },
    ]);
    expect(await changed(after, base)).toEqual([
      { status: "M", path: "debt-baseline.json" },
      { status: "D", path: "src/added.ts" },
      { status: "A", path: "src/legacy.ts" },
      { status: "M", path: "src/totals.ts" },
    ]);
  });

  it("puts the worktree back to a tree, leaving ignored files alone", async () => {
    const base = await tree();
    world.writeIgnored("ignored/build.log", "built\n");

    world.write("debt-baseline.json", '{"debt":[]}\n');
    world.remove("src/legacy.ts");
    world.write("src/added.ts", "export const added = true;\n");
    const after = await tree();
    await world.run((git) => git.restoreWorktreeToTree(world.worktree, after, base));

    expect(world.read("debt-baseline.json")).toBe(BASE["debt-baseline.json"]);
    expect(world.read("src/legacy.ts")).toBe(BASE["src/legacy.ts"]);
    expect(world.read("src/added.ts")).toBeNull();
    expect(world.read("ignored/build.log")).toBe("built\n");
    expect(await tree()).toBe(base);
  });

  it("restores only the paths the two trees differ in", async () => {
    const base = await tree();
    world.write("debt-baseline.json", '{"debt":[]}\n');
    const pruned = await tree();
    // Written after the tree restored from was taken: not one of its paths.
    world.write("src/totals.ts", "export const total = 42;\n");

    await world.run((git) => git.restoreWorktreeToTree(world.worktree, pruned, base));

    expect(world.read("debt-baseline.json")).toBe(BASE["debt-baseline.json"]);
    expect(world.read("src/totals.ts")).toBe("export const total = 42;\n");
  });

  it("does nothing when restoring a tree to itself", async () => {
    world.write("src/totals.ts", "export const total = 42;\n");
    const current = await tree();

    await world.run((git) => git.restoreWorktreeToTree(world.worktree, current, current));

    expect(world.read("src/totals.ts")).toBe("export const total = 42;\n");
  });

  it("answers each path's blob id in a tree, and no key for a path it does not hold", async () => {
    world.write("debt-baseline.json", '{"debt":[]}\n');
    const after = await tree();

    const ids = await world.run((git) =>
      git.blobIds(world.worktree, after, ["debt-baseline.json", "src/totals.ts", "missing.ts"]),
    );

    expect(ids).toEqual({
      "debt-baseline.json": blobIdOf('{"debt":[]}\n'),
      "src/totals.ts": blobIdOf(BASE_TOTALS),
    });
    expect(await world.run((git) => git.blobIds(world.worktree, after, []))).toEqual({});
  });

  it("commits a given tree onto HEAD, leaving the worktree as it stands", async () => {
    world.write("src/totals.ts", "export const total = 42;\n");
    const phaseTree = await tree();
    world.write("debt-baseline.json", '{"debt":[]}\n');
    const after = await tree();
    const headTree = () => world.run((git) => git.headTree(world.worktree));
    const message = (sha: string) =>
      world.run((git) => git.commitMessage(world.worktree, sha)).then((text) => text.trim());

    const phaseCommit = await world.run((git) =>
      git.commitTree(
        world.worktree,
        phaseTree,
        "feat(totals): print order totals",
        "Made-up body.",
      ),
    );

    expect(await world.run((git) => git.headCommit(world.worktree))).toBe(phaseCommit);
    expect(await headTree()).toBe(phaseTree);
    expect(world.read("debt-baseline.json")).toBe('{"debt":[]}\n');
    expect(world.read("src/totals.ts")).toBe("export const total = 42;\n");
    expect(await tree()).toBe(after);

    const stepCommit = await world.run((git) =>
      git.commitTree(
        world.worktree,
        after,
        "chore(phax): prune-debt after phase-01",
        "Phax-Before-Gate: prune-debt",
      ),
    );

    expect(stepCommit).not.toBe(phaseCommit);
    expect(await headTree()).toBe(after);
    expect(await message(stepCommit)).toBe(
      "chore(phax): prune-debt after phase-01\n\nPhax-Before-Gate: prune-debt",
    );
    expect(await message(phaseCommit)).toBe("feat(totals): print order totals\n\nMade-up body.");
  });
});

describe("NodeGitLayer.worktreeTree and restoreWorktreeToTree beside the real index", () => {
  let world: World;
  const git = (...args: string[]) =>
    boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: world.worktree });
  // The real index, as `ls-files --stage` lists it with its flag bits, and what
  // `diff --cached` stages: neither may change.
  const realIndex = () =>
    `${git("ls-files", "--stage", "-v")}\n${git("diff", "--cached", "--name-status")}`;

  beforeEach(() => {
    world = realWorld();
  });

  afterEach(() => {
    world.teardown();
  });

  it("never touches the real index", async () => {
    world.write("src/totals.ts", "export const total = 42;\n");
    git("add", "src/totals.ts");
    world.write("src/added.ts", "export const added = true;\n");
    const before = realIndex();

    const after = await world.run((g) => g.worktreeTree(world.worktree));
    const head = git("rev-parse", "HEAD^{tree}").trim();
    await world.run((g) => g.restoreWorktreeToTree(world.worktree, after, head));

    expect(realIndex()).toBe(before);
  });

  it("takes a file staged in the real index and ignored, as a commit of the worktree would", async () => {
    world.writeIgnored("ignored/kept.txt", "forced in\n");
    git("add", "-f", "ignored/kept.txt");
    const head = git("rev-parse", "HEAD^{tree}").trim();

    const after = await world.run((g) => g.worktreeTree(world.worktree));

    expect(await world.run((g) => g.changedPathsBetween(world.worktree, head, after))).toEqual([
      { status: "A", path: "ignored/kept.txt" },
    ]);
  });

  it("sees a change to a file the real index marks assume-unchanged or skip-worktree", async () => {
    const head = git("rev-parse", "HEAD^{tree}").trim();
    git("update-index", "--assume-unchanged", "debt-baseline.json");
    git("update-index", "--skip-worktree", "src/totals.ts");
    world.write("debt-baseline.json", '{"debt":[]}\n');
    world.write("src/totals.ts", "export const total = 42;\n");

    const after = await world.run((g) => g.worktreeTree(world.worktree));

    expect(await world.run((g) => g.changedPathsBetween(world.worktree, head, after))).toEqual([
      { status: "M", path: "debt-baseline.json" },
      { status: "M", path: "src/totals.ts" },
    ]);
  });

  it("leaves the index equal to the worktree once the worktree's own tree is committed", async () => {
    world.write("src/totals.ts", "export const total = 42;\n");
    const phaseTree = await world.run((g) => g.worktreeTree(world.worktree));
    world.write("debt-baseline.json", '{"debt":[]}\n');
    world.write("src/added.ts", "export const added = true;\n");
    const after = await world.run((g) => g.worktreeTree(world.worktree));

    await world.run((g) => g.commitTree(world.worktree, phaseTree, "phase", "body"));
    expect(git("status", "--porcelain")).not.toBe("");
    await world.run((g) => g.commitTree(world.worktree, after, "step", "body"));

    expect(git("status", "--porcelain")).toBe("");
    expect(git("log", "--format=%s")).toBe("step\nphase\nbase\n");
  });

  it("leaves out an untracked nested repository rather than failing", async () => {
    const head = git("rev-parse", "HEAD^{tree}").trim();
    mkdirSync(join(world.worktree, "vendor/lib"), { recursive: true });
    boundedOutput("git", ["init"], {
      boundMs: GIT_BOUND_MS,
      cwd: join(world.worktree, "vendor/lib"),
    });
    world.write("vendor/lib/x.ts", "x\n");

    const after = await world.run((g) => g.worktreeTree(world.worktree));

    expect(after).toBe(head);
  });
});
