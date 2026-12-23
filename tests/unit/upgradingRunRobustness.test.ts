/**
 * The 0.52.0 entry of docs/upgrading.md names the three behaviour changes of the run-robustness
 * run (spec run-robustness §11, ac-upgrading-note).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const GUIDE = new URL("../../docs/upgrading.md", import.meta.url);

/** The `### 0.52.0` entry of the upgrading guide, up to the next `### ` heading. */
function entry(): string {
  const lines = readFileSync(GUIDE, "utf8").split("\n");
  const start = lines.indexOf("### 0.52.0");
  expect(start).toBeGreaterThanOrEqual(0);
  const next = lines.findIndex((line, index) => index > start && line.startsWith("### "));
  return lines.slice(start, next === -1 ? lines.length : next).join("\n");
}

/** The bullet of the entry whose bold lead contains `lead`. */
function bullet(lead: string): string {
  const found = entry()
    .split("\n")
    .find((line) => line.startsWith("- **") && line.slice(0, line.indexOf("**", 4)).includes(lead));
  expect(found, `no 0.52.0 bullet leads with "${lead}"`).toBeDefined();
  return found!;
}

describe("the 0.52.0 upgrading entry (ac-upgrading-note)", () => {
  it("names the planned-no-change failure and its reset-phase then resume recovery", () => {
    const text = bullet("plans file changes and makes none");
    expect(text).toContain("fails the run instead of pausing it");
    expect(text).toContain("`phax resume` refuses the failed run");
    const reset = text.indexOf("`phax reset-phase <run> <phase> --yes`");
    const resume = text.indexOf("`phax resume <run> --yes`");
    expect(reset).toBeGreaterThanOrEqual(0);
    expect(resume).toBeGreaterThan(reset);
    expect(text).toContain("lists no file change still pauses");
  });

  it("names reset-phase taking a skipped phase", () => {
    expect(bullet("reset-phase")).toContain("now takes a skipped phase");
  });

  it("names approve refusing a plan with a plan-intrinsic lint error", () => {
    const text = bullet("artifact approve");
    expect(text).toContain("structure, tests, interactive or acceptance error");
    expect(text).toContain("run the lint before you approve");
    expect(text).toContain("exits 12");
  });
});
