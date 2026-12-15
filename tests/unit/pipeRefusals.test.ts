import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { pipeRefusals } from "../../src/domain/gate/pipeRefusals.js";

const PRODUCER = "oxlint -f json .";
const CONSUMER = "holdline oxlint prune --from HEAD";
const WELL_FORMED = { pipe: [PRODUCER, CONSUMER], exit: "last" } as const;

const GATE_STEP = { command: "pnpm test", surface: "local", firing: "every-phase" };

/** A layer whose global before-gate step `prune-lint` runs `command`. */
const withBeforeGate = (command: unknown) => ({
  beforeGate: [{ id: "prune-lint", command }],
  gateProfiles: { standard: { protectedPaths: [], beforeGate: [], steps: [GATE_STEP] } },
});

/** A layer whose `standard` profile's second gate step runs `command`. */
const withGateStep = (command: unknown, extra: Record<string, unknown> = {}) => ({
  gateProfiles: {
    standard: {
      protectedPaths: [],
      beforeGate: [],
      steps: [GATE_STEP, { command, surface: "local", firing: "every-phase", ...extra }],
    },
  },
});

const BEFORE_GATE_STEP = 'before-gate step "prune-lint"';
/** The step's name, as a command of its own or as an element of its list. */
const PRUNE_LINT_SLOT = /^before-gate step "prune-lint"(, command \d+)?: /;
const GATE_STEP_TWO = 'gate step 2 of profile "standard"';

describe("pipeRefusals", () => {
  it("accepts a well-formed pipe in every slot, and any plain string", () => {
    expect(pipeRefusals(withBeforeGate(WELL_FORMED))).toEqual([]);
    expect(pipeRefusals(withBeforeGate([WELL_FORMED, "pnpm format"]))).toEqual([]);
    expect(pipeRefusals(withGateStep({ ...WELL_FORMED, exit: "first-failure" }))).toEqual([]);
    // A plain string is never checked for shell words (spec non-goal).
    expect(pipeRefusals(withBeforeGate("pnpm lint 2>&1 | tee <report>"))).toEqual([]);
    expect(pipeRefusals(withGateStep("pnpm lint && pnpm test"))).toEqual([]);
  });

  it.each([
    ["no pipe", { exit: "last" }, 'a pipe needs `"pipe": [producer, consumer]`'],
    [
      "no exit",
      { pipe: [PRODUCER, CONSUMER] },
      'a pipe needs `"exit": "last"` or `"exit": "first-failure"`',
    ],
    [
      "a third key",
      { ...WELL_FORMED, from: "HEAD" },
      'a pipe takes only `pipe` and `exit`, but it also has "from"',
    ],
    [
      "one command",
      { pipe: [PRODUCER], exit: "last" },
      "a pipe holds exactly two commands, but this one holds 1",
    ],
    [
      "three commands",
      { pipe: [PRODUCER, CONSUMER, "pnpm format"], exit: "last" },
      "a pipe holds exactly two commands, but this one holds 3",
    ],
    [
      "pipe not a list",
      { pipe: PRODUCER, exit: "last" },
      "a pipe's `pipe` is a list of exactly two commands",
    ],
    [
      "a non-string command",
      { pipe: [PRODUCER, 3], exit: "last" },
      "a pipe's consumer is a command string",
    ],
    ["an empty producer", { pipe: ["", CONSUMER], exit: "last" }, "a pipe's producer is empty"],
    [
      "a whitespace consumer",
      { pipe: [PRODUCER, "  "], exit: "last" },
      "a pipe's consumer is empty",
    ],
    [
      'an "exit" of "any"',
      { pipe: [PRODUCER, CONSUMER], exit: "any" },
      'a pipe\'s `exit` is "any", and it takes "last" or "first-failure"',
    ],
    [
      "a non-string exit",
      { pipe: [PRODUCER, CONSUMER], exit: null },
      'a pipe\'s `exit` is null, and it takes "last" or "first-failure"',
    ],
  ])("refuses a pipe with %s, naming the step and the pipe", (_case, bad, refusal) => {
    expect(pipeRefusals(withBeforeGate(bad))).toEqual([`${BEFORE_GATE_STEP}: ${refusal}`]);
    expect(pipeRefusals(withBeforeGate(["pnpm format", bad]))).toEqual([
      `${BEFORE_GATE_STEP}, command 2: ${refusal}`,
    ]);
    expect(pipeRefusals(withGateStep(bad))).toEqual([`${GATE_STEP_TWO}: ${refusal}`]);
  });

  it.each(["|", "||", "&&", ";", "&", "<", ">", ">>", "2>", "2>&1"])(
    "refuses the shell operator word %s in either command, naming the step and the word",
    (word) => {
      const refusal = `${BEFORE_GATE_STEP}: "${word}" is shell syntax, but phax runs a pipe with no shell`;
      expect(
        pipeRefusals(withBeforeGate({ pipe: [`${PRODUCER} ${word}`, CONSUMER], exit: "last" })),
      ).toEqual([refusal]);
      expect(
        pipeRefusals(withBeforeGate({ pipe: [PRODUCER, `${word} ${CONSUMER}`], exit: "last" })),
      ).toEqual([refusal]);
    },
  );

  it.each(["<report>", "<files>", "<a-1>", "<X9>"])(
    "refuses the placeholder word %s, naming the step and the word",
    (word) => {
      expect(pipeRefusals(withGateStep({ pipe: [word, CONSUMER], exit: "last" }))).toEqual([
        `${GATE_STEP_TWO}: "${word}" is a placeholder, but a pipe's commands run as written`,
      ]);
    },
  );

  it.each(["2>&1x", "<a_b>", "<>", "a<b>", "x|y", "--out=>"])(
    "leaves %s, which is neither an operator word nor a placeholder word",
    (word) => {
      expect(
        pipeRefusals(withBeforeGate({ pipe: [`${PRODUCER} ${word}`, CONSUMER], exit: "last" })),
      ).toEqual([]);
    },
  );

  it('refuses a piped gate step declaring input: "gate-request", and accepts a string one', () => {
    expect(pipeRefusals(withGateStep(WELL_FORMED, { input: "gate-request" }))).toEqual([
      `${GATE_STEP_TWO}: a pipe takes no gate request, but the step declares \`input: "gate-request"\``,
    ]);
    expect(pipeRefusals(withGateStep("pnpm check", { input: "gate-request" }))).toEqual([]);
  });

  it("names a profile's and a workspace profile's steps, and a before-gate step without an id by its place", () => {
    const bad = { pipe: [PRODUCER], exit: "last" };
    const layer = {
      beforeGate: [{ command: bad }],
      gateProfiles: {
        standard: {
          protectedPaths: [],
          beforeGate: [{ id: "check", command: bad }],
          steps: [GATE_STEP],
        },
      },
      workspaces: [
        {
          id: "ui",
          gateProfiles: { fast: { protectedPaths: [], beforeGate: [], steps: [{ command: bad }] } },
        },
      ],
    };
    const refusal = "a pipe holds exactly two commands, but this one holds 1";
    expect(pipeRefusals(layer)).toEqual([
      `before-gate step beforeGate[0]: ${refusal}`,
      `before-gate step "check" of profile "standard": ${refusal}`,
      `gate step 1 of profile "fast" in workspace "ui": ${refusal}`,
    ]);
  });

  it("answers every refusal of one pipe", () => {
    expect(pipeRefusals(withBeforeGate({ pipe: ["a 2>&1", "<out>"], from: "x" }))).toEqual([
      `${BEFORE_GATE_STEP}: a pipe takes only \`pipe\` and \`exit\`, but it also has "from"`,
      `${BEFORE_GATE_STEP}: "2>&1" is shell syntax, but phax runs a pipe with no shell`,
      `${BEFORE_GATE_STEP}: "<out>" is a placeholder, but a pipe's commands run as written`,
      `${BEFORE_GATE_STEP}: a pipe needs \`"exit": "last"\` or \`"exit": "first-failure"\``,
    ]);
  });

  it("reads no shape it does not know: non-objects anywhere answer no refusal", () => {
    for (const layer of [
      null,
      3,
      "x",
      [],
      { beforeGate: 3, gateProfiles: [] },
      { workspaces: [null, 1] },
    ]) {
      expect(pipeRefusals(layer)).toEqual([]);
    }
  });
});

// A JSON value in a pipe's slot, or in a pipe's own keys, any shape.
const pipeLike = fc.oneof(
  fc.jsonValue(),
  fc.record(
    {
      pipe: fc.oneof(
        fc.jsonValue(),
        fc.array(fc.oneof(fc.string(), fc.constantFrom("2>&1", "<x>", " "))),
      ),
      exit: fc.oneof(fc.jsonValue(), fc.constantFrom("last", "first-failure")),
    },
    { requiredKeys: [] },
  ),
  fc.dictionary(fc.string(), fc.jsonValue()),
);

const FUZZ_SEED = 20_261_204;

describe("pipeRefusals over arbitrary JSON in a pipe slot", () => {
  it("never throws, and either accepts or names the step in every refusal", () => {
    fc.assert(
      fc.property(pipeLike, fc.boolean(), (value, inList) => {
        const before = pipeRefusals(withBeforeGate(inList ? ["pnpm format", value] : value));
        for (const refusal of before) expect(refusal).toMatch(PRUNE_LINT_SLOT);
        const gate = pipeRefusals(withGateStep(value, { input: "gate-request" }));
        for (const refusal of gate) expect(refusal.startsWith(`${GATE_STEP_TWO}: `)).toBe(true);
      }),
      { seed: FUZZ_SEED, numRuns: 500 },
    );
  });
});
