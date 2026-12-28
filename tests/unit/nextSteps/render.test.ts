import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { commandLine, helpLines } from "../../../src/domain/nextSteps/render.js";

/**
 * The words a POSIX shell reads from a line of bare words, single quotes and
 * `\'`. Throws on any character the shell would treat specially outside quotes.
 */
function shellWords(line: string): string[] {
  const words: string[] = [];
  let word: string | undefined;
  let at = 0;
  while (at < line.length) {
    const char = line.charAt(at);
    if (char === "'") {
      const end = line.indexOf("'", at + 1);
      if (end === -1) throw new Error(`unclosed quote in ${line}`);
      word = (word ?? "") + line.slice(at + 1, end);
      at = end + 1;
    } else if (char === "\\") {
      word = (word ?? "") + line.charAt(at + 1);
      at += 2;
    } else if (char === " ") {
      if (word !== undefined) words.push(word);
      word = undefined;
      at += 1;
    } else if (/[A-Za-z0-9_@%+=:,./-]/.test(char)) {
      word = (word ?? "") + char;
      at += 1;
    } else {
      throw new Error(`unquoted ${JSON.stringify(char)} in ${line}`);
    }
  }
  if (word !== undefined) words.push(word);
  return words;
}

const SPECIAL = ["'", '"', "\\", " ", "$", "*", "\n", "`", ";", "-", "a"];
const word = fc.oneof(
  fc.string(),
  fc.string({ unit: "binary" }),
  fc.string({ unit: fc.constantFrom(...SPECIAL) }),
);

describe("commandLine", () => {
  it("is read back by a shell as the same words", () => {
    fc.assert(
      fc.property(fc.array(word), (words) => {
        expect(shellWords(commandLine(words))).toEqual(words);
      }),
      { seed: 20261228, numRuns: 500 },
    );
  });

  it("never quotes a word made of safe characters only", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z0-9_@%+=:,./-]+$/), (safe) => {
        expect(commandLine([safe])).toBe(safe);
      }),
      { seed: 20261228, numRuns: 300 },
    );
  });

  it.each([
    ["the empty word", "", "''"],
    ["a quote", "it's", String.raw`'it'\''s'`],
    ["a space", "a b", "'a b'"],
    ["a dollar", "$HOME", "'$HOME'"],
    ["a glob", "*.md", "'*.md'"],
    ["a newline", "a\nb", "'a\nb'"],
    ["a trailing newline", "a\n", "'a\n'"],
    ["a leading dash", "--yes", "--yes"],
  ])("renders %s as one word", (_name, input, rendered) => {
    expect(commandLine(["phax", input, "end"])).toBe(`phax ${rendered} end`);
    expect(shellWords(`phax ${rendered} end`)).toEqual(["phax", input, "end"]);
  });
});

describe("helpLines", () => {
  it.each([
    [
      "a command and its why",
      { argv: ["phax", "path", "my run"], why: "See it.", approval: "none" },
      "help: phax path 'my run'\n      See it.",
    ],
    [
      "an operator command, marked after its why",
      { argv: ["phax", "resume", "r"], why: "Resume it.", approval: "operator" },
      "help: phax resume r\n      Resume it. A person must agree first.",
    ],
    ["a why alone", { argv: null, why: "Put it back.", approval: "none" }, "help: Put it back."],
    [
      "an operator's why alone",
      { argv: null, why: "Put it back.", approval: "operator" },
      "help: Put it back. A person must agree first.",
    ],
  ] as const)("writes %s", (_name, step, text) => {
    expect(helpLines([step])).toBe(text);
  });

  it("writes the steps in order, and nothing for none", () => {
    const step = { argv: null, why: "First.", approval: "none" } as const;

    expect(helpLines([step, { ...step, why: "Then." }])).toBe("help: First.\nhelp: Then.");
    expect(helpLines([])).toBe("");
  });
});
