import { describe, expect, it } from "vitest";
import { repositoryPath, treeIsClean } from "../../src/domain/workingTree.js";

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
