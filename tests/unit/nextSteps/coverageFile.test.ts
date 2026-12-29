// Holds tests/fixtures/nextSteps/coverage.json to its own rules: one entry for each command of the
// catalogue, exactly one of steps, a `because` or a `sameAs` for each answer, a `neverSuggested`
// reason exactly when nothing suggests the command, and the release of the refusals file. Whether
// the code builds the file's steps is not checked here.
import { readFileSync } from "node:fs";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { catalogue } from "../../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../../src/cli/definitions/program.js";

const readFixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`../../fixtures/nextSteps/${name}.json`, import.meta.url), "utf8"),
  );

// ── The files ──────────────────────────────────────────────────────────────

/** `runsFrom` names the slot of the directory a step runs from, when it is not the caller's. */
const Step = Schema.Struct({
  argv: Schema.NullOr(Schema.Array(Schema.String)),
  missing: Schema.Array(Schema.String),
  approval: Schema.Literals(["operator", "none"]),
  runsFrom: Schema.optionalKey(Schema.String),
  why: Schema.String,
}).check(
  Schema.makeFilter(({ argv, runsFrom }) => argv !== null || runsFrom === undefined, {
    message: "Expected no runsFrom beside a null argv: the slot must be a command's",
  }),
);

type Step = typeof Step.Type;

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
  readFixture("coverage"),
);

/** What this test reads of the refusals file, which refusalsFile.test.ts decodes in full. */
const Situations = Schema.Array(
  Schema.Struct({ next: Schema.Array(Schema.Struct({ argv: Schema.Array(Schema.String) })) }),
);

const refusals = Schema.decodeUnknownSync(
  Schema.Struct({
    cli: Schema.String,
    shared: Schema.Array(Schema.Struct({ situations: Situations })),
    commands: Schema.Array(
      Schema.Struct({
        errors: Schema.Array(Schema.Struct({ situations: Schema.optionalKey(Situations) })),
      }),
    ),
  }),
)(readFixture("refusals"));

const commandNames = catalogue(phaxProgram).commands.map(({ name }) => name);

const entries = coverage.commands.map((entry) => ({ ...entry, name: entry.command.join(" ") }));

const answers = entries.flatMap(({ name, answers: listed }) =>
  listed.map((answer) => ({ command: name, key: `${name}#${answer.id}`, answer })),
);

const stepsOf = (answer: Answer): readonly Step[] => ("next" in answer ? answer.next : []);

// ── The rules ──────────────────────────────────────────────────────────────

/** Why the answer is not exactly one of steps, a because or a sameAs, or null. */
function notExclusive(answer: Answer): string | null {
  if (!("next" in answer)) return null;
  if (answer.next.length === 0) {
    return answer.because === null || answer.because === "" ? "neither steps nor a because" : null;
  }
  return answer.because === null ? null : "both steps and a because";
}

/** Why following the answer's `sameAs` does not end at an answer with steps or a because, or null.
 *  A `sameAs` without `#` names a state of its own command. */
function brokenChain(key: string): string | null {
  const seen = new Set<string>();
  let at = key;
  for (;;) {
    if (seen.has(at)) return `cycle: ${[...seen, at].join(" -> ")}`;
    seen.add(at);
    const found = answers.find((each) => each.key === at);
    if (found === undefined) return `no answer ${at}`;
    if (!("sameAs" in found.answer)) return null;
    const { sameAs } = found.answer;
    at = sameAs.includes("#") ? sameAs : `${found.command}#${sameAs}`;
  }
}

/** The command a step's argv names: the longest catalogue name that prefixes its words. */
function commandNamedBy(argv: readonly string[]): string | undefined {
  const words = argv.slice(1);
  return commandNames
    .filter((name) => name.every((word, at) => words[at] === word))
    .toSorted((a, b) => b.length - a.length)[0]
    ?.join(" ");
}

const suggested = new Set(
  [
    ...answers.flatMap(({ answer }) =>
      stepsOf(answer).flatMap(({ argv }) => (argv === null ? [] : [argv])),
    ),
    ...[
      ...refusals.shared.flatMap(({ situations }) => situations),
      ...refusals.commands.flatMap(({ errors }) =>
        errors.flatMap(({ situations }) => situations ?? []),
      ),
    ].flatMap(({ next }) => next.map(({ argv }) => argv)),
  ].map(commandNamedBy),
);

// ── The tests ──────────────────────────────────────────────────────────────

describe("the coverage file", () => {
  it("names the release of the refusals file", () => {
    expect({ coverage: coverage.cli }).toEqual({ coverage: refusals.cli });
  });

  // ac-file-one-entry
  it("has one entry for every command of the catalogue, and no other", () => {
    const listed = entries.map(({ name }) => name);
    const declared = commandNames.map((name) => name.join(" "));
    expect({
      without: declared.filter((name) => !listed.includes(name)),
      unknown: listed.filter((name) => !declared.includes(name)),
      twice: listed.filter((name, at) => listed.indexOf(name) !== at),
    }).toEqual({ without: [], unknown: [], twice: [] });
  });

  // ac-file-answer-exclusive
  it("gives every answer exactly one of steps, a because or a sameAs", () => {
    const broken = answers.flatMap(({ key, answer }) => {
      const reason = notExclusive(answer);
      return reason === null ? [] : [`${key}: ${reason}`];
    });
    expect(broken).toEqual([]);
  });

  it("names each answer of a command once", () => {
    const keys = answers.map(({ key }) => key);
    expect(keys.filter((key, at) => keys.indexOf(key) !== at)).toEqual([]);
  });

  it("resolves every sameAs to an answer, with no cycle", () => {
    const broken = answers.flatMap(({ key }) => {
      const reason = brokenChain(key);
      return reason === null ? [] : [`${key}: ${reason}`];
    });
    expect(broken).toEqual([]);
  });

  it("has a slot in a step's command for its runsFrom and every missing value", () => {
    const broken = answers.flatMap(({ key, answer }) =>
      stepsOf(answer).flatMap(({ argv, missing, runsFrom }) => {
        // A step with no command is an edit or a wait: it has no slot, so it misses no value.
        const unslotted = missing.filter((name) => !(argv ?? []).join(" ").includes(`{${name}}`));
        // The directory is not a word of the command: its slot is named, not written in the argv.
        const directory =
          runsFrom === undefined || /^\{[a-z]+\}$/.test(runsFrom)
            ? []
            : [`runsFrom ${runsFrom} is no slot`];
        return [...unslotted.map((name) => `no {${name}}`), ...directory].map(
          (reason) => `${key}: ${reason}`,
        );
      }),
    );
    expect(broken).toEqual([]);
  });

  // ac-file-never-suggested
  it("gives a neverSuggested reason exactly when no step names the command", () => {
    expect({
      suggestedWithAReason: entries
        .filter(({ name, neverSuggested }) => suggested.has(name) && neverSuggested !== null)
        .map(({ name }) => name),
      neverSuggestedWithNone: entries
        .filter(({ name, neverSuggested }) => !suggested.has(name) && !neverSuggested)
        .map(({ name }) => name),
    }).toEqual({ suggestedWithAReason: [], neverSuggestedWithNone: [] });
  });
});
