import { describe, expect, it } from "vitest";
import { openRunsOf, overlappingRuns, overlapWarning } from "../../../src/domain/doTask/overlap.js";

const TASK = ["docs/export.md", "src/app/export.ts", "README.md"] as const;

const REGISTRY = [
  { namespace: "acme", shortName: "billing", state: "rate_limited" },
  { namespace: "acme", shortName: "old", state: "archived" },
  { namespace: "acme", shortName: "done", state: "completed" },
  { namespace: "other", shortName: "billing", state: "running" },
  { namespace: "acme", shortName: "review", state: "review_open" },
  { namespace: "acme", shortName: "unrelated", state: "running" },
] as const;

/** Every run of the registry plans what its name says. */
const PLANS: Readonly<Record<string, ReadonlyArray<string>>> = {
  billing: ["README.md", "docs/export.md"],
  old: ["docs/export.md"],
  done: ["src/app/export.ts"],
  review: ["src/app/export.ts", "src/app/other.ts"],
  unrelated: ["src/app/other.ts"],
};

describe("openRunsOf", () => {
  it("keeps only the namespace's runs neither archived nor completed", () => {
    expect(openRunsOf("acme", REGISTRY).map((run) => run.shortName)).toEqual([
      "billing",
      "review",
      "unrelated",
    ]);
  });
});

describe("overlappingRuns", () => {
  const open = openRunsOf("acme", REGISTRY).map((run) => ({
    qualifiedName: `${run.namespace}.${run.shortName}`,
    plannedPaths: PLANS[run.shortName] ?? [],
  }));

  it.each([
    {
      name: "open runs sharing paths, shared paths in task order",
      task: TASK,
      expected: [
        { qualifiedName: "acme.billing", sharedPaths: ["docs/export.md", "README.md"] },
        { qualifiedName: "acme.review", sharedPaths: ["src/app/export.ts"] },
      ],
    },
    { name: "no shared path", task: ["src/new.ts"], expected: [] },
    {
      name: "a path archived or completed runs plan only",
      task: ["src/app/export.ts"],
      expected: [{ qualifiedName: "acme.review", sharedPaths: ["src/app/export.ts"] }],
    },
    { name: "no task path", task: [], expected: [] },
  ])("$name", ({ task, expected }) => {
    expect(overlappingRuns(task, open)).toEqual(expected);
  });

  it("never warns about another project's run, archived or completed runs", () => {
    const warned = overlappingRuns(TASK, open).map((overlap) => overlap.qualifiedName);
    for (const name of ["acme.old", "acme.done", "other.billing"]) {
      expect(warned).not.toContain(name);
    }
  });

  it("names the run and the shared paths in its warning", () => {
    const line = overlapWarning({
      qualifiedName: "acme.billing",
      sharedPaths: ["docs/export.md", "README.md"],
    });
    expect(line).toContain("acme.billing");
    expect(line).toContain("docs/export.md, README.md");
  });
});
