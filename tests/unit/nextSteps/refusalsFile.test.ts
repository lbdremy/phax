// Holds the code to tests/fixtures/nextSteps/refusals.json, in both directions: which declared
// errors of a command have steps, which steps they are, and which errors have none and why. It
// also checks that no step of the refusals file or of the coverage file names a command or an
// option the CLI does not have.
//
// A session command's error can also carry any of the record follow-ups that
// `shared#session-failed` lists, after its own steps. The file lists them there only.
import { readFileSync } from "node:fs";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  catalogue,
  type CommandContract,
  fullName,
  noSteps,
} from "../../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../../src/cli/definitions/program.js";
import { shellWord } from "../../../src/domain/nextSteps/render.js";
import { NextStep } from "../../../src/schemas/nextStep.js";
import { REFUSAL_CASES } from "../../fixtures/nextSteps/refusalCases.js";

const readFixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`../../fixtures/nextSteps/${name}.json`, import.meta.url), "utf8"),
  );

// ── The files ──────────────────────────────────────────────────────────────

const Step = Schema.Struct({
  argv: Schema.Array(Schema.String),
  missing: Schema.Array(Schema.String),
  approval: Schema.Literals(["operator", "none"]),
  why: Schema.String,
});

/** Steps with `because` null, or no step and the reason. A step's `why` is the code's, word for
 *  word; for a step with a missing value, it is the code's without the command and the names of
 *  the missing values. */
const Situation = Schema.Struct({
  id: Schema.String,
  when: Schema.String,
  next: Schema.Array(Step),
  because: Schema.NullOr(Schema.String),
}).check(
  Schema.makeFilter(({ next, because }) => (next.length === 0) === (because !== null), {
    message: "Expected either steps or a because, never both and never neither",
  }),
);

type Situation = typeof Situation.Type;

const Situations = Schema.NonEmptyArray(Situation);

const RefusalsFile = Schema.Struct({
  cli: Schema.String,
  shared: Schema.Array(
    Schema.Struct({ id: Schema.String, error: Schema.String, situations: Situations }),
  ),
  commands: Schema.Array(
    Schema.Struct({
      command: Schema.Array(Schema.String),
      errors: Schema.Array(
        Schema.Union([
          Schema.Struct({ error: Schema.String, situations: Situations }),
          Schema.Struct({ error: Schema.String, sameAs: Schema.String }),
        ]),
      ),
    }),
  ),
});

const refusals = Schema.decodeUnknownSync(RefusalsFile, { onExcessProperty: "error" })(
  readFixture("refusals"),
);

/** What the dead-step check reads of the coverage file: its answers' steps, some of which are an
 *  edit or a wait and name no command. */
const CoverageStep = Schema.Struct({ argv: Schema.NullOr(Schema.Array(Schema.String)) });

const CoverageFile = Schema.Struct({
  commands: Schema.Array(
    Schema.Struct({
      command: Schema.Array(Schema.String),
      answers: Schema.Array(
        Schema.Struct({ id: Schema.String, next: Schema.optionalKey(Schema.Array(CoverageStep)) }),
      ),
    }),
  ),
});

const coverage = Schema.decodeUnknownSync(CoverageFile)(readFixture("coverage"));

// ── The file's entries, each `sameAs` resolved ──────────────────────────────

interface Entry {
  readonly command: string;
  readonly error: string;
  /** Where its cases are: `shared#<id>`, or its own command and error. */
  readonly source: string;
  readonly situations: readonly Situation[];
}

const entries: readonly Entry[] = refusals.commands.flatMap(({ command, errors }) =>
  errors.map((each): Entry => {
    const name = command.join(" ");
    if ("situations" in each) {
      const { error, situations } = each;
      return { command: name, error, source: `${name} ${error}`, situations };
    }
    const shared = refusals.shared.find(({ id }) => `shared#${id}` === each.sameAs);
    if (shared === undefined || shared.error !== each.error) {
      throw new Error(`${name} ${each.error}: ${each.sameAs} is no shared entry of that error`);
    }
    return {
      command: name,
      error: each.error,
      source: each.sameAs,
      situations: shared.situations,
    };
  }),
);

const pairOf = ({ command, error }: Entry): string => `${command} ${error}`;

/** The entries whose steps the code builds, in at least one situation. */
const builtEntries = entries.filter(({ situations }) =>
  situations.some(({ next }) => next.length > 0),
);

// ── The code ───────────────────────────────────────────────────────────────

type StepsOf = (error: object, input: Readonly<Record<string, unknown>>) => readonly NextStep[];

/** The `next` map of each command, by the command's words. */
const nextMaps = new Map<string, Readonly<Record<string, StepsOf | undefined>>>(
  phaxProgram.commands.map((command) => [fullName(command).join(" "), command.next ?? {}]),
);

const contracts = catalogue(phaxProgram).commands;

const contractOf = (name: string): CommandContract | undefined =>
  contracts.find((each) => each.name.join(" ") === name);

// ── A step of the file against a step the code built ───────────────────────

const SLOT = /\{([a-z]+)\}/g;

/** The word with each slot replaced by what `valueOf` gives for its name. */
const filled = (word: string, valueOf: (slot: string) => string): string =>
  word.replace(SLOT, (_, slot: string) => valueOf(slot));

type FileStep = typeof Step.Type;

function expectStep(
  built: NextStep | undefined,
  step: FileStep,
  values: Readonly<Record<string, string>>,
): void {
  const known = (slot: string): string => {
    const value = values[slot];
    if (value === undefined) throw new Error(`the case gives no value for {${slot}}`);
    return value;
  };
  expect(built?.approval).toBe(step.approval);
  if (step.missing.length === 0) {
    expect(built?.argv).toEqual(step.argv.map((word) => filled(word, known)));
    expect(built?.why).toBe(step.why);
    return;
  }
  expect(built?.argv).toBeNull();
  const command = step.argv.map((word) => {
    const slots = [...word.matchAll(SLOT)].map((match) => match[1] ?? "");
    return slots.some((slot) => step.missing.includes(slot))
      ? filled(word, (slot) => (step.missing.includes(slot) ? `<${slot}>` : known(slot)))
      : shellWord(filled(word, known));
  });
  const [, lead, rendered, named] =
    /^(.*?),? with `([^`]+)`: ([^`]+)\.$/.exec(built?.why ?? "") ?? [];
  expect(`${lead}.`).toBe(step.why);
  expect(rendered).toBe(command.join(" "));
  for (const value of step.missing) expect(named).toMatch(new RegExp(`\\b${value}\\b`));
}

// ── The tests ──────────────────────────────────────────────────────────────

describe("the refusals file", () => {
  it("names each command, each error of a command and each shared entry once", () => {
    const names = [
      ...refusals.commands.map(({ command }) => command.join(" ")),
      ...entries.map(pairOf),
      ...refusals.shared.map(({ id }) => `shared#${id}`),
    ];
    expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual([]);
  });

  it("uses every shared entry", () => {
    const used = new Set(entries.map(({ source }) => source));
    expect(refusals.shared.filter(({ id }) => !used.has(`shared#${id}`))).toEqual([]);
  });

  it.each(refusals.commands.map(({ command }) => command.join(" ")))(
    "lists the declared errors of %s, all of them and no other",
    (name) => {
      const declared = contractOf(name)?.errors.map(({ tag }) => tag);
      const listed = entries.filter(({ command }) => command === name).map(({ error }) => error);
      expect(listed.toSorted()).toEqual(declared?.toSorted());
    },
  );

  it("lists exactly the pairs for which the code declares a next entry", () => {
    const declared = [...nextMaps].flatMap(([command, next]) =>
      Object.keys(next).map((error) => `${command} ${error}`),
    );
    expect(entries.map(pairOf).toSorted()).toEqual(declared.toSorted());
  });

  // ac-refusals-file
  it("has one entry for every command and declared error of the catalogue", () => {
    const declared = contracts.flatMap(({ name, errors }) =>
      errors.map(({ tag }) => `${name.join(" ")} ${tag}`),
    );
    expect(entries.map(pairOf).toSorted()).toEqual(declared.toSorted());
  });

  it("is the only file that says which errors suggest a command", () => {
    expect(JSON.stringify(readFixture("coverage"))).not.toContain("suggestedByRefusals");
  });

  it("is noSteps in the code exactly where every situation has a because", () => {
    const marked = entries.filter(
      ({ command, error }) => nextMaps.get(command)?.[error] === noSteps,
    );
    const without = entries.filter(({ situations }) =>
      situations.every(({ because }) => because !== null),
    );
    expect(marked.map(pairOf)).toEqual(without.map(pairOf));
  });

  it("has one case for each situation of an entry that has steps, and none for another", () => {
    const built = new Set(
      builtEntries.flatMap(({ source, situations }) =>
        situations.map(({ id }) => `${source} ${id}`),
      ),
    );
    const cases = REFUSAL_CASES.map(({ entry, situation }) => `${entry} ${situation}`);
    expect(cases.toSorted()).toEqual([...built].toSorted());
  });
});

describe("the steps the code builds for a refusal", () => {
  // A situation without steps is built too, so that the code cannot give it one.
  const situations = builtEntries.flatMap((entry) =>
    entry.situations.map((situation) => ({
      name: `${pairOf(entry)}: ${situation.id}`,
      entry,
      situation,
    })),
  );

  it.each(situations)("are the file's: $name", ({ entry, situation }) => {
    const found = REFUSAL_CASES.find(
      (each) => each.entry === entry.source && each.situation === situation.id,
    );
    if (found === undefined) throw new Error("this situation has no case");
    // The error the case builds is the one the entry names.
    expect(Reflect.get(found.error, "_tag")).toBe(entry.error);

    const built = nextMaps.get(entry.command)?.[entry.error]?.(found.error, found.input) ?? [];

    expect(built).toHaveLength(situation.next.length);
    situation.next.forEach((step, at) => {
      expectStep(built[at], step, found.values);
    });
    for (const step of built) expect(Schema.is(NextStep)(step)).toBe(true);
  });
});

// ac-dead-step
describe("every step of both files", () => {
  const steps = [
    ...refusals.shared.flatMap(({ id, situations }) =>
      situations.map((each) => ({ from: `refusals shared#${id} ${each.id}`, next: each.next })),
    ),
    ...entries.map(({ command, error, situations }) => ({
      from: `refusals ${command} ${error}`,
      next: situations.flatMap(({ next }) => next),
    })),
    ...coverage.commands.flatMap(({ command, answers }) =>
      answers.map(({ id, next }) => ({
        from: `coverage ${command.join(" ")}#${id}`,
        next: next ?? [],
      })),
    ),
  ].flatMap(({ from, next }) =>
    next.flatMap(({ argv }) => (argv === null ? [] : [{ from, argv }])),
  );

  /** What the catalogue lacks for the step: its command, or some of its options. */
  function dead(argv: readonly string[]): string | null {
    const words = argv.slice(1);
    const contract = contracts
      .filter(({ name }) => name.every((word, at) => words[at] === word))
      .toSorted((a, b) => b.name.length - a.name.length)[0];
    if (argv[0] !== "phax" || contract === undefined) return `no command: ${argv.join(" ")}`;
    const operandsAt = words.indexOf("--");
    const options = (operandsAt === -1 ? words : words.slice(0, operandsAt))
      .filter((word) => word.startsWith("--"))
      .map((word) => word.slice(2));
    const declared = new Set([
      ...Object.keys(Object(contract.input["properties"])),
      // As written: `--verdicts <file|->`.
      ...(contract.stdin?.flag?.split(" ").map((word) => word.replace(/^--/, "")) ?? []),
      "json",
    ]);
    const unknown = options.filter((option) => !declared.has(option));
    return unknown.length === 0 ? null : `no option ${unknown.join(", ")}: ${argv.join(" ")}`;
  }

  it("names a command and options the CLI has", () => {
    expect(steps.length).toBeGreaterThan(0);
    const found = steps.flatMap(({ from, argv }) => {
      const reason = dead(argv);
      return reason === null ? [] : [`${from}: ${reason}`];
    });
    expect(found).toEqual([]);
  });

  it("would be reported with a made-up command or option", () => {
    expect(dead(["phax", "artifact", "bless", "{path}"])).toContain("no command");
    expect(dead(["phax", "artifact", "approve", "{path}", "--loudly"])).toContain(
      "no option loudly",
    );
  });

  it("never carries --force", () => {
    expect(steps.filter(({ argv }) => argv.includes("--force"))).toEqual([]);
  });
});
