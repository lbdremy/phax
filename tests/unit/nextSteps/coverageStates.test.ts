// Holds the answer states every command declares (`answers`) to
// tests/fixtures/nextSteps/coverage.json: which commands suggest steps, the ids and order of their
// states, the states that are another's, and the steps each builder gives. A `why` of the file is a
// description, so it is never compared, and coverageFile.test.ts holds the file to its own rules.
import { readFileSync } from "node:fs";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { fullName } from "../../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../../src/cli/definitions/program.js";
import { forCaller } from "../../../src/domain/nextSteps/caller.js";
import { commandLine, shellWord } from "../../../src/domain/nextSteps/render.js";
import { NextStep } from "../../../src/schemas/nextStep.js";
import { COVERAGE_CASES, type CoverageCase } from "../../fixtures/nextSteps/coverageCases.js";
import { declaredAnswers } from "../../helpers/declaredSteps.js";

// ── The file ───────────────────────────────────────────────────────────────

const Step = Schema.Struct({
  argv: Schema.NullOr(Schema.Array(Schema.String)),
  missing: Schema.Array(Schema.String),
  approval: Schema.Literals(["operator", "none"]),
  runsFrom: Schema.optionalKey(Schema.String),
  why: Schema.String,
});

type FileStep = typeof Step.Type;

const Answer = Schema.Union([
  Schema.Struct({
    id: Schema.String,
    when: Schema.String,
    next: Schema.Array(Step),
    because: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({ id: Schema.String, when: Schema.String, sameAs: Schema.String }),
]);

type Answer = typeof Answer.Type;

const CoverageFile = Schema.Struct({
  cli: Schema.String,
  commands: Schema.Array(
    Schema.Struct({
      command: Schema.Array(Schema.String),
      answers: Schema.Array(Answer),
      neverSuggested: Schema.NullOr(Schema.String),
    }),
  ),
});

const coverage = Schema.decodeUnknownSync(CoverageFile, { onExcessProperty: "error" })(
  JSON.parse(
    readFileSync(new URL("../../fixtures/nextSteps/coverage.json", import.meta.url), "utf8"),
  ),
);

const answersOf = (command: string): readonly Answer[] =>
  coverage.commands.find((entry) => entry.command.join(" ") === command)?.answers ?? [];

interface State {
  readonly command: string;
  readonly id: string;
}

const keyOf = ({ command, id }: State): string => `${command}#${id}`;

/** The state whose steps are the state's: itself, or the last of its `sameAs` chain. A `sameAs`
 *  without `#` names a state of its own command. */
function ownerOf(state: State): State {
  const answer = answersOf(state.command).find(({ id }) => id === state.id);
  if (answer === undefined || !("sameAs" in answer)) return state;
  const [command, id] = answer.sameAs.split("#");
  return ownerOf(
    id === undefined
      ? { command: state.command, id: answer.sameAs }
      : { command: command ?? "", id },
  );
}

// ── The code ───────────────────────────────────────────────────────────────

/** The answers of the file their command cannot report, so does not declare. A run's files do not
 *  tell a refused handoff from other causes, and `session-info` reports such a run as interrupted:
 *  the file and the command disagree until the operator decides. */
const UNREPORTED: ReadonlySet<string> = new Set(["session-info#paused:handoff-refused"]);

const declared = [...declaredAnswers].flatMap(([command, { ids }]) =>
  ids.map((id): State => ({ command, id })),
);

const builderOf = ({ command, id }: State) => declaredAnswers.get(command)?.builderOf(id);

const isOwn = (state: State): boolean => ownerOf(state) === state;
const own = declared.filter(isOwn);
const shared = declared.filter((state) => !isOwn(state));

// ── A step of the file against a step the code built ───────────────────────

const SLOT = /\{([a-z-]+)\}/g;

function expectStep(built: NextStep | undefined, step: FileStep, found: CoverageCase): void {
  const known = (slot: string): string => {
    const value = found.values[slot];
    if (value === undefined) throw new Error(`the case gives no value for {${slot}}`);
    return value;
  };
  const nameOf = (slot: string): string => found.missingAs?.[slot] ?? slot;
  const valueOf = (slot: string): string =>
    step.missing.includes(slot) ? `<${nameOf(slot)}>` : known(slot);
  const filled = (word: string): string => word.replace(SLOT, (_, slot: string) => valueOf(slot));

  expect(built?.approval).toBe(step.approval);
  if (step.argv === null) {
    expect(built?.argv).toBeNull();
    return;
  }
  if (step.missing.length > 0) {
    expect(built?.argv).toBeNull();
    // A known word is quoted where a shell needs it, a missing value is written `<name>`.
    const command = step.argv.map((word) =>
      [...word.matchAll(SLOT)].some(([, slot = ""]) => step.missing.includes(slot))
        ? filled(word)
        : shellWord(filled(word)),
    );
    const [, rendered, named] = /`([^`]+)`: ([^`]+)\.$/.exec(built?.why ?? "") ?? [];
    expect(rendered).toBe(command.join(" "));
    for (const slot of step.missing) expect(named).toMatch(new RegExp(`\\b${nameOf(slot)}\\b`));
    return;
  }
  const argv = step.argv.map(filled);
  if (step.runsFrom === undefined) {
    expect(built?.argv).toEqual(argv);
    return;
  }
  expect(built?.argv).toBeNull();
  expect(built?.why).toContain(`\`${commandLine(argv)}\``);
  expect(built?.why).toContain(filled(step.runsFrom));
}

// ── The tests ──────────────────────────────────────────────────────────────

describe("the answer states a command declares", () => {
  it("are declared by the commands of phax and by no other entry of the file", () => {
    expect(coverage.commands.map(({ command }) => command.join(" ")).toSorted()).toEqual(
      phaxProgram.commands.map((command) => fullName(command).join(" ")).toSorted(),
    );
  });

  it("are declared with steps by exactly the commands the file gives a step", () => {
    const hasStep = (state: State): boolean => {
      const owner = ownerOf(state);
      const answer = answersOf(owner.command).find(({ id }) => id === owner.id);
      return answer !== undefined && "next" in answer && answer.next.length > 0;
    };
    const given = coverage.commands.flatMap(({ command, answers }) => {
      const name = command.join(" ");
      return answers.some(({ id }) => hasStep({ command: name, id })) ? [name] : [];
    });
    expect(given.toSorted()).toEqual([...declaredAnswers.keys()].toSorted());
  });

  it.each([...declaredAnswers.keys()])(
    "of %s are all the answers of the file, in its order",
    (command) => {
      const listed = answersOf(command)
        .map(({ id }) => id)
        .filter((id) => !UNREPORTED.has(keyOf({ command, id })));
      expect(declaredAnswers.get(command)?.ids).toEqual(listed);
    },
  );

  it.each(shared.map((state) => ({ name: keyOf(state), state, owner: ownerOf(state) })))(
    "$name is built by the function of the state it is the same as",
    ({ state, owner }) => {
      expect(builderOf(owner), `${keyOf(owner)} is declared`).toBeDefined();
      expect(builderOf(state)).toBe(builderOf(owner));
    },
  );

  it("have one case for each state with steps or a because of its own, and no other", () => {
    const cases = COVERAGE_CASES.map(({ command, state }) => `${command}#${state}`);
    expect(cases.toSorted()).toEqual(own.map(keyOf).toSorted());
  });

  it.each(own.map((state) => ({ name: keyOf(state), state })))(
    "$name builds the steps of the file",
    ({ state }) => {
      const found = COVERAGE_CASES.find(
        (each) => each.command === state.command && each.state === state.id,
      );
      if (found === undefined) throw new Error("this state has no case");
      const answer = answersOf(state.command).find(({ id }) => id === state.id);
      if (answer === undefined || !("next" in answer))
        throw new Error("the file has no such state");

      const built = builderOf(state)?.(found.input) ?? [];

      expect(built).toHaveLength(answer.next.length);
      answer.next.forEach((step, at) => expectStep(built[at], step, found));
      for (const step of built) expect(Schema.is(NextStep)(step)).toBe(true);
    },
  );
});

describe("the next of an answer in several states", () => {
  const answers = declaredAnswers.get("finding fix");
  const calls = {
    "findings-open": "gate-retry",
    "trailers-missing": { run: "gate-retry", ids: ["F1"] },
  };

  it("lists the steps in the order the states are declared, whatever the order of the calls", () => {
    const next = answers?.steps(calls, (steps) => steps) ?? [];

    expect(next.map(({ argv }) => argv)).toEqual([null, ["phax", "finding", "list", "gate-retry"]]);
    expect(next[0]?.why).toContain("--commit <sha>");
  });

  it("has no command to run where the caller is in a phase worktree, which refuses it", () => {
    const run = declaredAnswers.get("run");
    const next = run?.steps({ "paused:network": { shortName: "gate-retry" } }, (steps) =>
      forCaller(steps, true),
    );

    expect(next).toEqual([
      {
        argv: null,
        why: "Resume once the network is back. Run it from the main checkout: `phax resume gate-retry --yes`.",
        approval: "none",
      },
    ]);
  });

  it("refuses a state the command does not declare, and ignores one without an input", () => {
    const none = answers?.steps({ "findings-open": undefined }, (steps) => steps);
    expect(none).toEqual([]);
    expect(() => answers?.steps({ "made-up": "gate-retry" }, (steps) => steps)).toThrow("made-up");
  });
});
