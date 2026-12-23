import { describe, expect, it } from "vitest";
import {
  dirtyPathKind,
  dirtyWorktreeLines,
  repositoryPath,
  treeIsClean,
  type DirtyPath,
} from "../../src/domain/workingTree.js";

describe("dirtyPathKind", () => {
  it.each([
    ["??", "untracked"],
    [" D", "deleted"],
    ["AD", "deleted"],
    ["MD", "deleted"],
    [" M", "modified"],
    ["MM", "modified"],
    ["AM", "modified"],
    [" T", "modified"],
    ["A ", "staged"],
    ["M ", "staged"],
    ["D ", "staged"],
    ["R ", "staged"],
    ["T ", "staged"],
  ] as const)("maps %j to %s", (status, kind) => {
    expect(dirtyPathKind(status)).toBe(kind);
  });
});

describe("dirtyWorktreeLines", () => {
  const input = (dirtyPaths: ReadonlyArray<DirtyPath>) => ({
    worktreePath: "/wt/phase-01",
    shortName: "my-run",
    dirtyPaths,
  });
  const RESET = "  git -C '/wt/phase-01' reset --hard HEAD";
  const CLEAN = "  git -C '/wt/phase-01' clean -fd";
  const RESUME = "  phax resume my-run --yes";
  const HELP = "help: put the worktree back to the phase commit, then resume:";

  it("restores with reset --hard HEAD alone when only tracked paths are dirty", () => {
    expect(
      dirtyWorktreeLines(
        input([
          { kind: "deleted", path: "a.ts" },
          { kind: "modified", path: "b.ts" },
        ]),
      ),
    ).toEqual([
      "  at: /wt/phase-01",
      "  deleted:   a.ts",
      "  modified:  b.ts",
      HELP,
      RESET,
      RESUME,
    ]);
  });

  it("restores with clean -fd alone when only untracked paths are dirty", () => {
    expect(dirtyWorktreeLines(input([{ kind: "untracked", path: "notes.txt" }]))).toEqual([
      "  at: /wt/phase-01",
      "  untracked:  notes.txt",
      HELP,
      CLEAN,
      RESUME,
    ]);
  });

  it("restores with both, reset first, when tracked and untracked paths are dirty", () => {
    expect(
      dirtyWorktreeLines(
        input([
          { kind: "deleted", path: "src/app/codeReview.ts-E" },
          { kind: "untracked", path: "notes.txt" },
        ]),
      ),
    ).toEqual([
      "  at: /wt/phase-01",
      "  deleted:    src/app/codeReview.ts-E",
      "  untracked:  notes.txt",
      HELP,
      RESET,
      CLEAN,
      RESUME,
    ]);
  });

  it("resets a new file staged after the phase commit, and never checks out", () => {
    const lines = dirtyWorktreeLines(input([{ kind: "staged", path: "new.ts" }]));
    expect(lines).toEqual(["  at: /wt/phase-01", "  staged:  new.ts", HELP, RESET, RESUME]);
    expect(lines.join("\n")).not.toContain("checkout");
  });
});

describe("repositoryPath", () => {
  it("names a file inside the repository by its path from the root", () => {
    expect(repositoryPath("/work/acme", "/work/acme/task.json")).toBe("task.json");
    expect(repositoryPath("/work/acme", "/work/acme/tasks/next.json")).toBe("tasks/next.json");
  });

  it("is null for a file outside the repository, or the repository itself", () => {
    expect(repositoryPath("/work/acme", "/work/task.json")).toBeNull();
    expect(repositoryPath("/work/acme", "/work/acme-other/task.json")).toBeNull();
    expect(repositoryPath("/work/acme", "/work/acme")).toBeNull();
  });
});

describe("treeIsClean", () => {
  it("is clean with no entry, and dirty with any entry when no input is left out", () => {
    expect(treeIsClean([], null)).toBe(true);
    expect(treeIsClean([{ status: "??", path: "task.json" }], null)).toBe(false);
  });

  it("leaves out the input file when it is untracked, and nothing else", () => {
    expect(treeIsClean([{ status: "??", path: "task.json" }], "task.json")).toBe(true);
    expect(
      treeIsClean(
        [
          { status: "??", path: "task.json" },
          { status: "??", path: "notes.txt" },
        ],
        "task.json",
      ),
    ).toBe(false);
  });

  it("counts the input file when it is tracked and modified, staged or not", () => {
    expect(treeIsClean([{ status: " M", path: "task.json" }], "task.json")).toBe(false);
    expect(treeIsClean([{ status: "A ", path: "task.json" }], "task.json")).toBe(false);
  });
});
