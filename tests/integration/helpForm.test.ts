// Every command's help, judged against the help type of write-docs: the summary and each option
// line are fragments that open with an imperative verb, never with 'This option' or the option's
// own name, and an option with a default names it. One `it` for the whole catalogue.
//
// What is read where:
//   - the summary, each option's description and its declared default come from the command's
//     definition (the command of `phaxProgram` that the catalogue names; flagShapes reads a flag's
//     help, default and default note from its schema, as the usage spec does). phax.usage.kdl is
//     never read, because it is generated from the same definitions;
//   - the printed help (`phax <words> --help`, in process) is read for what the catalogue lacks:
//     the printed block of each option, to check that the default shows in it.
//
// Out of the judgement, on purpose:
//   - the root program's summary: it is AGENT_PITCH, held word for word by the positioning test;
//   - the options the command library adds to every command (`--json`, `--json-schema`, `--out`,
//     `-h, --help`): their wording is the library's, not a command's;
//   - the description's sentence count and the examples, which review checks.
//
// The imperative check is a heuristic. A noun opener that no list below names passes the gate, and
// only review catches it.
import { describe, expect, it } from "vitest";
import {
  catalogue,
  flagShapes,
  fullName,
  stdinFlagHelp,
} from "../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../src/cli/definitions/program.js";
import { phaxCall } from "../helpers/runnerCall.js";

// The rules' constants, frozen with the test.

/** Rule 2: words a line must not open with: an article, a pronoun, a conjunction or a verb form
 *  that says what the thing is or does instead of what to do. */
const FORBIDDEN_OPENERS: ReadonlySet<string> = new Set([
  "This",
  "The",
  "A",
  "An",
  "It",
  "Its",
  "Whether",
  "If",
  "When",
  "Only",
  "Is",
  "Was",
  "Has",
  "Does",
]);

/** Rule 3: a phrase a line must not open with. */
const FORBIDDEN_PHRASE = "This option";

/** Rule 5: a third-person form, 'Extracts'; 'Pass', 'Process' and 'Focus' do not match. */
const THIRD_PERSON = /^[A-Za-z]+[^su]s$/;

/** Rule 6: an -ing form is refused, except these words. */
const ING_EXCEPTIONS: ReadonlySet<string> = new Set(["Bring"]);

const RULES = {
  1: "the first character is an uppercase letter",
  2: `the first word is none of ${[...FORBIDDEN_OPENERS].join(", ")}`,
  3: `the text does not open with '${FORBIDDEN_PHRASE}'`,
  4: "the first word is not the option's own name or flag",
  5: "the first word is not a third-person form such as 'Extracts'",
  6: "the first word does not end in 'ing' (except 'Bring')",
  7: "the printed help line of an option with a default names the default",
} as const;

/** The first word: the letters, digits and hyphens it opens with, so that 'Effort/thinking' opens
 *  with 'Effort'. */
const firstWordOf = (text: string): string => /^[\p{L}\p{N}-]+/u.exec(text)?.[0] ?? "";

/** Rule 4: the text opens with the option's name, dashes dropped (`dryrun`) or hyphens read as
 *  spaces (`dry run`), or with the flag itself (`--dry-run`, `-n`). */
function opensWithOwnName(text: string, option: string, alias: string | undefined): boolean {
  const lower = text.toLowerCase();
  const first = firstWordOf(lower);
  const spaced = option.toLowerCase().replaceAll("-", " ");
  return (
    first.replaceAll("-", "") === option.toLowerCase().replaceAll("-", "") ||
    first === `--${option.toLowerCase()}` ||
    (alias !== undefined && first === `-${alias.toLowerCase()}`) ||
    lower === spaced ||
    lower.startsWith(`${spaced} `)
  );
}

/** The rules a line of help breaks, as `rule N: …` lines naming the line. */
function breaks(
  text: string,
  own: { readonly option: string; readonly alias: string | undefined } | undefined,
) {
  const broken: Array<keyof typeof RULES> = [];
  const first = firstWordOf(text);
  if (!/^\p{Lu}/u.test(text)) broken.push(1);
  if (FORBIDDEN_OPENERS.has(first)) broken.push(2);
  if (text.startsWith(FORBIDDEN_PHRASE)) broken.push(3);
  if (own !== undefined && opensWithOwnName(text, own.option, own.alias)) broken.push(4);
  if (THIRD_PERSON.test(first)) broken.push(5);
  if (first.endsWith("ing") && !ING_EXCEPTIONS.has(first)) broken.push(6);
  return broken;
}

interface Declared {
  readonly summary: string;
  readonly options: ReadonlyArray<{
    readonly option: string;
    readonly alias: string | undefined;
    readonly help: string | undefined;
    readonly defaults: ReadonlyArray<string>;
  }>;
}

/** The command of the program that the catalogue names, as its definition declares it. */
function declaredOf(words: ReadonlyArray<string>): Declared {
  const name = words.join(" ");
  const command = phaxProgram.commands.find((each) => fullName(each).join(" ") === name);
  if (command === undefined) throw new Error(`phax ${name} is in the catalogue, not the program`);
  const flags = command.input.flags === undefined ? [] : flagShapes(command.input.flags.contract);
  const options = flags.map((flag) => ({
    option: flag.option,
    alias: flag.alias,
    help: flag.help,
    defaults: [flag.default, flag.defaultNote].filter((value) => value !== undefined),
  }));
  const stdin = command.input.stdin;
  if (stdin?.flag !== undefined) {
    options.push({
      option: stdin.flag,
      alias: undefined,
      help: stdinFlagHelp(stdin.contract),
      defaults: [],
    });
  }
  return { summary: command.summary, options };
}

/** The printed block of every option of a help: the line that starts it and the lines that wrap
 *  under it, joined by single spaces. Read from the `Options:` section. */
function printedOptions(help: string): ReadonlyArray<string> {
  const lines = help.split("\n");
  const start = lines.indexOf("Options:");
  if (start === -1) return [];
  const blocks: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === "") break;
    if (/^ {2}-/.test(line)) blocks.push(line.trim());
    else if (blocks.length > 0) blocks[blocks.length - 1] += ` ${line.trim()}`;
  }
  return blocks.map((block) => block.replace(/\s+/g, " "));
}

const printedBlockOf = (blocks: ReadonlyArray<string>, option: string): string | undefined =>
  blocks.find((block) => new RegExp(`(^|[ ,])--${option}( |$)`).test(block));

const commands = catalogue(phaxProgram).commands.map((command) => command.name);

async function violationsOf(words: ReadonlyArray<string>): Promise<ReadonlyArray<string>> {
  const name = `phax ${words.join(" ")}`;
  const declared = declaredOf(words);
  const printed = await phaxCall([...words, "--help"]);
  expect(printed.code, `${name} --help exits`).toBe(0);
  const blocks = printedOptions(printed.out);
  const found: string[] = [];
  const report = (line: string, rule: keyof typeof RULES): void => {
    found.push(`${name}: "${line}" breaks rule ${rule}, ${RULES[rule]}`);
  };
  for (const rule of breaks(declared.summary, undefined)) report(declared.summary, rule);
  for (const each of declared.options) {
    const line = `--${each.option}: ${each.help ?? ""}`;
    if (each.help === undefined) {
      found.push(`${name}: "--${each.option}" has no description to judge`);
      continue;
    }
    for (const rule of breaks(each.help, each)) report(line, rule);
    if (each.defaults.length > 0) {
      const block = printedBlockOf(blocks, each.option);
      for (const value of each.defaults) {
        if (block === undefined || !block.includes(value)) {
          report(`--${each.option} (default ${value}): ${block ?? "not printed"}`, 7);
        }
      }
    }
  }
  return found;
}

/** Every command is judged in turn, so the budget covers the whole catalogue. */
const ALL_COMMANDS_TIMEOUT_MS = 120_000;

describe("every command's help follows the help type", () => {
  // One test for the whole catalogue: the acceptance provider wants every new test of this file
  // marked as expected to fail, and some commands' help already follows the rules. Phase-12 drops
  // the marker once every command's help follows them. The failure lists each broken line.
  it.fails(
    "every command's summary and option lines follow the help type",
    async () => {
      const found: string[] = [];
      for (const words of commands) found.push(...(await violationsOf(words)));
      expect(found).toEqual([]);
    },
    ALL_COMMANDS_TIMEOUT_MS,
  );
});
