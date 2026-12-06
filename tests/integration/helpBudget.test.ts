// Every command's short help, as `phax <words> --help` and `phax help <words>` print it in process:
// the two print the same text, of at most 300 whitespace-separated words. The commands still over
// budget are listed in PENDING_SPLIT, exactly: one that comes within budget must leave the list.
// The help-split phases empty it, and the last one removes it.
import { describe, expect, it } from "vitest";
import { catalogue } from "../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../src/cli/definitions/program.js";
import { phaxCall } from "../helpers/runnerCall.js";

const BUDGET = 300;

/** The commands whose help is still over budget, by their words, until their help is split. */
const PENDING_SPLIT: ReadonlySet<string> = new Set([
  // The artifact, plans and review families.
  "artifact status",
  "artifact approve",
  "artifact reopen",
  "artifact decide",
  "artifact revise",
  "artifact new spec",
  "artifact new plan",
  "artifact migrate-documents",
  "plans overlap",
  "plans lint",
  "plans overview",
  "plans estimate",
  "review-compliance",
  "review-code",
  // Every remaining command.
  "validate",
  "enter-phase",
  "ls",
  "prune",
  "finding list",
  "finding fix",
  "finding dismiss",
  "finding defer",
  "finding post",
  "brief",
  "architecture",
  "records explain",
]);

const wordsOf = (text: string): number => text.split(/\s+/).filter((word) => word !== "").length;

const commands = catalogue(phaxProgram).commands.map((command) => command.name.join(" "));

describe("every command's short help", () => {
  it("lists in PENDING_SPLIT only commands of the program", () => {
    expect([...PENDING_SPLIT].filter((words) => !commands.includes(words))).toEqual([]);
  });

  for (const words of commands) {
    const pending = PENDING_SPLIT.has(words);
    it(`phax ${words}: --help and phax help agree, ${pending ? "over budget until split" : `within ${BUDGET} words`}`, async () => {
      const flag = await phaxCall([...words.split(" "), "--help"]);
      const word = await phaxCall(["help", ...words.split(" ")]);
      expect(flag.code).toBe(0);
      expect(word.code).toBe(0);
      expect(word.out).toBe(flag.out);
      if (pending) {
        expect(wordsOf(flag.out), "within budget: remove it from PENDING_SPLIT").toBeGreaterThan(
          BUDGET,
        );
      } else {
        expect(wordsOf(flag.out)).toBeLessThanOrEqual(BUDGET);
      }
    });
  }
});
