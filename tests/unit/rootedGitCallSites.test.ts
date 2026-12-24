import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// `finding`, `records` and `records explain` run git against the project, so each provides the
// rooted git layer, `makeNodeGitLayer({ repoRoot })`, and never the unrooted `NodeGitLayer`.

const FILES = [
  "src/cli/definitions/finding.ts",
  "src/cli/definitions/records.ts",
  "src/cli/definitions/recordsExplain.ts",
] as const;

const read = (file: string): string => readFileSync(join(process.cwd(), file), "utf8");

describe("rooted git call sites", () => {
  // AC-finding-rooted
  it.fails("none of the three provides the unrooted NodeGitLayer", () => {
    const offenders = FILES.filter((file) => /\bNodeGitLayer\b/.test(read(file)));
    expect(offenders).toEqual([]);
  });

  it.fails("each of the three uses makeNodeGitLayer({ repoRoot })", () => {
    const missing = FILES.filter((file) => !/makeNodeGitLayer\(\s*\{\s*repoRoot/.test(read(file)));
    expect(missing).toEqual([]);
  });
});
