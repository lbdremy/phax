// The review contract (the phax-review skill, as a headless review receives it) lists exactly
// the severity, lens and escape ids the code-review answer accepts, each with its meaning.
import { readFileSync } from "node:fs";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { headlessContract } from "../../../src/domain/doctrine/contract.js";
import {
  CODE_REVIEW_ESCAPES,
  CODE_REVIEW_LENSES,
  CODE_REVIEW_SEVERITIES,
} from "../../../src/schemas/codeReview.js";

const contract = (() => {
  const result = headlessContract(
    readFileSync(new URL("../../../.claude/skills/phax-review/SKILL.md", import.meta.url), "utf8"),
  );
  if (Result.isFailure(result)) throw new Error(result.failure);
  return result.success;
})();

/** The ids of the `- \`id\`: meaning` items of the contract's `## <heading>` section. */
function idsUnder(heading: string): string[] {
  const start = contract.indexOf(`\n## ${heading}\n`);
  if (start === -1) return [];
  const rest = contract.slice(start + `\n## ${heading}\n`.length);
  const end = rest.search(/\n## /);
  const section = end === -1 ? rest : rest.slice(0, end);
  return [...section.matchAll(/^- `([a-z-]+)`: \S/gm)].map((match) => match[1] ?? "");
}

describe("the review contract and the code-review answer", () => {
  it("lists the same severity ids, each with its meaning", () => {
    expect(idsUnder("Severity").length).toBeGreaterThan(0);
    expect(idsUnder("Severity").toSorted()).toEqual(CODE_REVIEW_SEVERITIES.toSorted());
  });

  it("lists the same lens ids, each with its meaning", () => {
    expect(idsUnder("Lens").length).toBeGreaterThan(0);
    expect(idsUnder("Lens").toSorted()).toEqual(CODE_REVIEW_LENSES.toSorted());
  });

  it("lists the same escape ids, each with its meaning", () => {
    expect(idsUnder("Escape").length).toBeGreaterThan(0);
    expect(idsUnder("Escape").toSorted()).toEqual(CODE_REVIEW_ESCAPES.toSorted());
  });
});
