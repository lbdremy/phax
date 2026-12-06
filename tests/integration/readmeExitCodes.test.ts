// The README's exit-code table against the program: it has the confirmation-required row (15),
// naming both flags that lift it, and a row for every code the program labels in short help.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { phaxProgram } from "../../src/cli/definitions/program.js";

const README = readFileSync(new URL("../../README.md", import.meta.url), "utf8");

/** The rows of the table under `## Exit codes`, code to meaning. */
const exitCodeRows = (readme: string): ReadonlyMap<number, string> => {
  const start = readme.indexOf("\n## Exit codes\n");
  if (start === -1) throw new Error("README.md has no '## Exit codes' section");
  const rows = new Map<number, string>();
  for (const line of readme.slice(start).split("\n").slice(2)) {
    if (line.startsWith("## ")) break;
    const match = /^\|\s*(\d+)\s*\|\s*(.*?)\s*\|$/.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined) rows.set(Number(match[1]), match[2]);
  }
  return rows;
};

describe("the README exit-code table", () => {
  const rows = exitCodeRows(README);

  it("has a row for 15 that names --yes and --dry-run", () => {
    const meaning = rows.get(15);
    expect(meaning).toBeDefined();
    expect(meaning).toMatch(/^Confirmation required/);
    expect(meaning).toContain("--yes");
    expect(meaning).toContain("--dry-run");
  });

  const labels = Object.entries(phaxProgram.exitLabels ?? {});

  it("the program declares exit labels", () => {
    expect(labels.length).toBeGreaterThan(0);
  });

  it.each(labels)("has a row for exit %s (%s)", (code, label) => {
    const meaning = rows.get(Number(code));
    expect(meaning).toBeDefined();
    expect(
      meaning?.toLowerCase().startsWith(label.toLowerCase().replace(/ \(resumable\)$/, "")),
    ).toBe(true);
  });
});
