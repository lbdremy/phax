// Moved, not cut: before a help split moves a command's long help into topics, the long help is
// frozen in a fixture under tests/fixtures/helpTopics/ (`{ "<command words>": "<long help>" }`).
// Every sentence of every fixture must appear verbatim, whitespace aside, in the command's short
// help or in one of its topics.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vitest";
import { fullName } from "../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../src/cli/definitions/program.js";

const FIXTURES = join(fileURLToPath(import.meta.url), "../../fixtures/helpTopics");

/** A fixture: each command's words to its long help as it stood before the split. */
const Frozen = Schema.Record(Schema.String, Schema.String);

const normalized = (text: string): string => text.replace(/\s+/g, " ").trim();

/** A long help's sentences: split on `. `, `.\n` and paragraph breaks, whitespace normalized. */
const sentencesOf = (text: string): ReadonlyArray<string> =>
  text
    .split(/\n\n|\.\n|\. /)
    .map(normalized)
    .filter((sentence) => sentence !== "");

/** Every fixture file, with each command it freezes. */
function fixtures(): ReadonlyArray<readonly [string, string, string]> {
  return readdirSync(FIXTURES)
    .filter((file) => file.endsWith(".json"))
    .toSorted()
    .flatMap((file) => {
      const frozen = Schema.decodeUnknownSync(Frozen)(
        JSON.parse(readFileSync(join(FIXTURES, file), "utf8")),
      );
      return Object.entries(frozen).map(([command, help]) => [file, command, help] as const);
    });
}

describe("every sentence of a frozen long help survives the help split", () => {
  it("finds at least one fixture", () => {
    expect(fixtures().length).toBeGreaterThan(0);
  });

  for (const [file, words, frozen] of fixtures()) {
    it(`${file}: phax ${words}`, () => {
      const command = phaxProgram.commands.find((each) => fullName(each).join(" ") === words);
      expect(command, `no command phax ${words}`).toBeDefined();
      const places = [
        command?.summary ?? "",
        command?.help ?? "",
        ...(command?.topics ?? []).map((topic) => topic.text),
      ].map(normalized);
      const missing = sentencesOf(frozen).filter(
        (sentence) => !places.some((place) => place.includes(sentence)),
      );
      expect(missing).toEqual([]);
    });
  }
});
