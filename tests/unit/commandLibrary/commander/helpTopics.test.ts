// Help topics and the exit codes of a command's help, against a small made-up program: a topic
// misdeclared stops the program, a command's help lists the codes it declares and its topic names,
// `help <command> <topic>` prints one topic or is refused, and the usage spec keeps every topic in
// full and offers the names to completion under `cmd help`.
import { Data, Effect } from "effect";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vitest";
import {
  defineCommand,
  defineGroup,
  defineProgram,
  noSteps,
  reject,
  usageSpec,
  withoutSteps,
  type Command,
  type Group,
} from "../../../../src/cli/commandLibrary/contract/index.js";
import { MESSAGE_FORMAT } from "../../../helpers/messageLines.js";
import { call } from "./support/memoryIo.js";

class Jammed extends Data.TaggedError("Jammed")<{ readonly message: string }> {}

type Topics = ReadonlyArray<{ readonly name: string; readonly text: string }>;

const TOPICS: Topics = [
  { name: "doors", text: "Every door is opened in order.\n\nA locked door stops the tour." },
  { name: "keys", text: "Keys are read from the key ring." },
];

function tour(topics: Topics = TOPICS) {
  return defineCommand({
    name: "tour",
    summary: "Walk the house",
    help: "Walks every room once.",
    examples: ["house tour --fast"],
    topics,
    input: {
      flags: reject(Schema.Struct({ fast: Schema.optionalKey(Schema.Boolean) })),
    },
    output: reject(Schema.String),
    run: (): Effect.Effect<string, Jammed> => Effect.succeed("walked"),
    exits: { Jammed: 4 },
    next: { Jammed: noSteps },
    answers: withoutSteps("Nothing follows."),
    verdicts: { 13: (value: string) => value === "held", 4: (value: string) => value === "x" },
    render: (value) => value,
  });
}

const sweep = defineCommand({
  name: "sweep",
  summary: "Sweep the floors",
  input: {},
  run: () => Effect.void,
  exits: {},
  next: {},
  answers: withoutSteps("Nothing follows."),
});

const LABELS = { 0: "success", 4: "gate failure", 13: "awaiting review", 64: "refused call" };

function houseOf(
  commands: ReadonlyArray<Command | Group>,
  options: { readonly exitLabels?: Readonly<Record<number, string>> } = {},
) {
  return defineProgram({
    name: "house",
    version: "1.0.0",
    messageFormat: MESSAGE_FORMAT,
    helpCommand: true,
    exits: { refused: 64, defect: 70 },
    ...(options.exitLabels === undefined ? {} : { exitLabels: options.exitLabels }),
    refusalHint: "Run `house --help` for usage.",
    commands,
  });
}

const textOf = (lines: ReadonlyArray<string>): string => lines.join("");

describe("a misdeclared topic stops the program", () => {
  const cases: ReadonlyArray<readonly [string, Topics, string]> = [
    [
      "a name that is not kebab-case",
      [{ name: "Doors", text: "text" }],
      "error: tour declares the topic 'Doors', which is not kebab-case\n",
    ],
    [
      "a name with a space",
      [{ name: "front door", text: "text" }],
      "error: tour declares the topic 'front door', which is not kebab-case\n",
    ],
    [
      "a name declared twice",
      [
        { name: "doors", text: "one" },
        { name: "doors", text: "two" },
      ],
      "error: tour declares the topic 'doors' twice\n",
    ],
    [
      "an empty text",
      [{ name: "doors", text: "  \n" }],
      "error: tour declares the topic 'doors' with no text\n",
    ],
  ];
  for (const [what, topics, expected] of cases) {
    it(`refuses ${what} as a defect, before anything runs`, async () => {
      const result = await call(houseOf([tour(topics)]), { argv: ["tour", "--help"] });
      expect(result.code).toBe(70);
      expect(result.out).toEqual([]);
      expect(textOf(result.err)).toBe(expected);
    });
  }

  it("refuses a code the program's exit labels do not name", async () => {
    const result = await call(houseOf([tour()], { exitLabels: { 0: "success", 4: "gate" } }), {
      argv: ["tour", "--help"],
    });
    expect(result.code).toBe(70);
    expect(textOf(result.err)).toBe(
      "error: tour answers 13, which the program's exit labels do not name\n",
    );
  });
});

describe("a command's short help", () => {
  it("lists 0 and every code the command declares, sorted once each, then examples, then topics", async () => {
    const result = await call(houseOf([tour(), sweep], { exitLabels: LABELS }), {
      argv: ["tour", "--help"],
    });
    expect(result.code).toBe(0);
    const text = textOf(result.out);
    expect(text).toContain(
      "\nExit codes:\n  0   success\n  4   gate failure\n  13  awaiting review\n\nExamples:\n  house tour --fast\n\nTopics (house help tour <topic>):\n  doors, keys\n",
    );
    expect(text.endsWith("Topics (house help tour <topic>):\n  doors, keys\n")).toBe(true);
    // The summary, then the short help paragraph, never a topic's text.
    expect(text).toContain("Walk the house\n\nWalks every room once.");
    expect(text).not.toContain("Every door is opened in order.");
  });

  it("lists 0 alone for a command that declares no code", async () => {
    const result = await call(houseOf([tour(), sweep], { exitLabels: LABELS }), {
      argv: ["sweep", "--help"],
    });
    expect(textOf(result.out)).toContain("\nExit codes:\n  0  success\n");
    expect(textOf(result.out)).not.toContain("Topics");
  });

  it("lists no exit code when the program labels none", async () => {
    const result = await call(houseOf([tour()]), { argv: ["tour", "--help"] });
    expect(textOf(result.out)).not.toContain("Exit codes");
    expect(textOf(result.out)).toContain("Topics (house help tour <topic>):");
  });

  it("is printed the same by the help command", async () => {
    const program = houseOf([tour(), sweep], { exitLabels: LABELS });
    const flag = await call(program, { argv: ["tour", "--help"] });
    const word = await call(program, { argv: ["help", "tour"] });
    expect(textOf(word.out)).toBe(textOf(flag.out));
  });
});

describe("the topic call", () => {
  it("prints the heading, a blank line and the topic's text, and exits 0", async () => {
    const result = await call(houseOf([tour()]), { argv: ["help", "tour", "doors"] });
    expect(result.code).toBe(0);
    expect(result.err).toEqual([]);
    expect(textOf(result.out)).toBe(
      "house tour — doors\n\nEvery door is opened in order.\n\nA locked door stops the tour.\n",
    );
  });

  it("prints a topic of a command in a group, named by its full words", async () => {
    const program = houseOf([
      defineGroup({ name: "rooms", summary: "The rooms", commands: [tour()] }),
    ]);
    const result = await call(program, { argv: ["help", "rooms", "tour", "keys"] });
    expect(result.code).toBe(0);
    expect(textOf(result.out)).toBe(
      "house rooms tour — keys\n\nKeys are read from the key ring.\n",
    );
  });

  it("refuses an unknown topic with the refused code, listing the topics", async () => {
    const result = await call(houseOf([tour()]), { argv: ["help", "tour", "door"] });
    expect(result.code).toBe(64);
    expect(result.out).toEqual([]);
    expect(textOf(result.err)).toBe(
      "error: house tour has no topic 'door'; topics: doors, keys\nRun `house --help` for usage.\n",
    );
  });

  it("refuses a topic of a command that declares none", async () => {
    const result = await call(houseOf([sweep]), { argv: ["help", "sweep", "doors"] });
    expect(result.code).toBe(64);
    expect(textOf(result.err)).toContain("error: house sweep has no topics\n");
  });

  it("refuses an unknown topic under --json as one refused line", async () => {
    const result = await call(houseOf([tour()]), { argv: ["help", "tour", "door", "--json"] });
    expect(result.code).toBe(64);
    const lines = textOf(result.err).trim().split("\n");
    expect(lines).toHaveLength(1);
    const refused: unknown = JSON.parse(lines[0] ?? "");
    expect(refused).toMatchObject({
      kind: "refused",
      source: "command",
      path: ["tour", "door"],
      expected: "one of doors, keys",
    });
  });

  it("leaves the command's own --help as it is when a word follows the command", async () => {
    const result = await call(houseOf([tour()]), { argv: ["tour", "doors", "--help"] });
    expect(result.code).toBe(0);
    expect(textOf(result.out)).toContain("Topics (house help tour <topic>):");
  });
});

describe("the usage spec", () => {
  it("writes the help then every topic in full, each under a heading of its name, as the command's long help", () => {
    const spec = usageSpec(houseOf([tour()]));
    expect(spec).toContain(
      `cmd tour help="Walk the house" long_help="Walks every room once.\\n\\n### doors\\n\\nEvery door is opened in order.\\n\\nA locked door stops the tour.\\n\\n### keys\\n\\nKeys are read from the key ring."`,
    );
  });

  it("writes the help, then the labelled exit codes, then the topics as the command's long help", () => {
    const spec = usageSpec(houseOf([tour(), sweep], { exitLabels: LABELS }));
    expect(spec).toContain(
      `cmd tour help="Walk the house" long_help="Walks every room once.\\n\\nExit codes:\\n\\n- \`0\` success\\n- \`4\` gate failure\\n- \`13\` awaiting review\\n\\n### doors\\n\\nEvery door is opened in order.\\n\\nA locked door stops the tour.\\n\\n### keys\\n\\nKeys are read from the key ring."`,
    );
    // A command with no help of its own opens its long help with its summary.
    expect(spec).toContain(
      `cmd sweep help="Sweep the floors" long_help="Sweep the floors\\n\\nExit codes:\\n\\n- \`0\` success"`,
    );
  });

  it("writes a help tree whose commands offer their topic names, following the group path", () => {
    const spec = usageSpec(
      houseOf([sweep, defineGroup({ name: "rooms", summary: "The rooms", commands: [tour()] })]),
    );
    expect(
      spec.endsWith(
        [
          'cmd help help="Print the help of a command, or one of its topics" {',
          '    cmd rooms help="The commands of house rooms that have topics" {',
          '        cmd tour help="Print the help of house rooms tour, or one of its topics" {',
          '            arg "[topic]" help="The topic to print" {',
          "                choices doors keys",
          "            }",
          "        }",
          "    }",
          "}",
          "",
        ].join("\n"),
      ),
    ).toBe(true);
  });

  it("writes no help tree when no command declares a topic", () => {
    expect(usageSpec(houseOf([sweep, tour([])]))).not.toContain("cmd help");
  });
});
