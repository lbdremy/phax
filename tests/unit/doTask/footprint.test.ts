import { describe, expect, it } from "vitest";
import {
  boundRefusal,
  boundSource,
  protectedRefusal,
  taskBound,
  taskFiles,
} from "../../../src/domain/doTask/footprint.js";
import type { ProtectedList } from "../../../src/domain/security/protectedPaths.js";

/** A task listing `n` files, spread over the three lists. */
function listing(n: number) {
  const paths = Array.from({ length: n }, (_, i) => `src/f${i}.ts`);
  return {
    plannedFilesToCreate: paths.filter((_, i) => i % 3 === 0),
    plannedFilesToEdit: paths.filter((_, i) => i % 3 === 1),
    optionalFilesToEdit: paths.filter((_, i) => i % 3 === 2),
  };
}

describe("the task bound", () => {
  it("is 8 by default and phax.json's do.maxFiles when set", () => {
    expect(taskBound({})).toEqual({ max: 8, source: "default" });
    expect(taskBound({ do: { maxFiles: 3 } })).toEqual({
      max: 3,
      source: "phax.json do.maxFiles",
    });
  });

  it("counts the three lists together", () => {
    expect(taskFiles(listing(7))).toHaveLength(7);
  });

  it.each([
    [8, { max: 8, source: "default" } as const, false],
    [9, { max: 8, source: "default" } as const, true],
    [3, { max: 3, source: "phax.json do.maxFiles" } as const, false],
    [4, { max: 3, source: "phax.json do.maxFiles" } as const, true],
  ])("at %i files against %j refuses: %s", (n, bound, refused) => {
    const refusal = boundRefusal(listing(n), bound);
    expect(refusal !== undefined).toBe(refused);
    if (refusal !== undefined) {
      expect(refusal[0]).toContain(`${n} files`);
      expect(refusal[0]).toContain(`${bound.max} allowed`);
      // Where the bound is set, the default included.
      expect(refusal[0]).toContain("phax.json do.maxFiles");
      expect(refusal.some((line) => line.includes("phax artifact new plan"))).toBe(true);
    }
  });
});

describe("where the bound is set", () => {
  it("names phax.json do.maxFiles, for the default bound too", () => {
    expect(boundSource({ max: 3, source: "phax.json do.maxFiles" })).toBe("phax.json do.maxFiles");
    expect(boundSource({ max: 8, source: "default" })).toBe(
      "the default bound, as phax.json do.maxFiles is unset",
    );
  });
});

describe("protected files", () => {
  const list: ProtectedList = [
    { glob: "pnpm-lock.yaml", entry: "protectedPaths[0]", origin: "global" },
    { glob: ".github/workflows/**", entry: "protectedPaths[1]", origin: "global" },
    { glob: "phax.json", entry: "phax.json", origin: "config" },
  ];

  it("names every listed file a glob protects, ignoring case, wherever it is listed", () => {
    const refusal = protectedRefusal(
      {
        plannedFilesToCreate: [".GitHub/Workflows/ci.yml"],
        plannedFilesToEdit: ["src/a.ts"],
        optionalFilesToEdit: ["PNPM-lock.yaml"],
      },
      list,
    );
    expect(refusal).toBeDefined();
    expect(refusal?.some((l) => l.includes(".GitHub/Workflows/ci.yml"))).toBe(true);
    expect(
      refusal?.some((l) => l.includes("PNPM-lock.yaml (protected by protectedPaths[0])")),
    ).toBe(true);
    expect(refusal?.some((l) => l.includes("src/a.ts"))).toBe(false);
  });

  it("refuses nothing when no file is protected or nothing is declared", () => {
    const task = {
      plannedFilesToCreate: ["src/a.ts"],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
    };
    expect(protectedRefusal(task, list)).toBeUndefined();
    expect(protectedRefusal({ ...task, plannedFilesToEdit: ["phax.json"] }, null)).toBeUndefined();
  });
});
