// Every command's short help, as `phax <words> --help` and `phax help <words>` print it in process:
// the two print the same text, of at most 300 whitespace-separated words, with no exception.
import { describe, expect, it } from "vitest";
import { catalogue } from "../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../src/cli/definitions/program.js";
import { phaxCall } from "../helpers/runnerCall.js";

const BUDGET = 300;

const wordsOf = (text: string): number => text.split(/\s+/).filter((word) => word !== "").length;

const commands = catalogue(phaxProgram).commands.map((command) => command.name.join(" "));

describe("every command's short help", () => {
  for (const words of commands) {
    it(`phax ${words}: --help and phax help agree, within ${BUDGET} words`, async () => {
      const flag = await phaxCall([...words.split(" "), "--help"]);
      const word = await phaxCall(["help", ...words.split(" ")]);
      expect(flag.code).toBe(0);
      expect(word.code).toBe(0);
      expect(word.out).toBe(flag.out);
      expect(wordsOf(flag.out)).toBeLessThanOrEqual(BUDGET);
    });
  }
});
