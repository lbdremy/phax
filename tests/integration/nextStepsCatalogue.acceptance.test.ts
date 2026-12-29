// What `phax --json-schema` says of the commands that suggest nothing, through the CLI run from
// source, against tests/fixtures/nextSteps/coverage.json. Each test has its own temporary git
// repository, state root and phax home.
//   ac-none and ac-file-next-iff-steps.
//
// Frozen before the catalogue had its `withoutNext` key.
//
// A command whose answer is a published format has, in the catalogue, only the format's URL. Its
// schema is then read from the package's snapshot of that release, or from the `next` snapshot
// while the release is not cut.
import { existsSync, readFileSync } from "node:fs";
import { Schema } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type BoundedExit,
  boundedSpawn,
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  cliArgs,
} from "../helpers/boundedSpawn.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome, phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import {
  createPreflightRepo,
  type PreflightRepo,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";

// ── The world ──────────────────────────────────────────────────────────────

let restoreGit: (() => void) | undefined;
let restoreHome: (() => void) | undefined;
let project: PreflightRepo | undefined;

beforeEach(() => {
  restoreGit = isolateGit();
  restoreHome = isolatePhaxHome().restore;
  project = createPreflightRepo();
});

afterEach(() => {
  removePreflightRepo(project);
  project = undefined;
  restoreHome?.();
  restoreGit?.();
});

/** Runs a `phax` call that must succeed: a failure is a broken setup, not the contract. */
function succeed(args: readonly string[]): BoundedExit {
  if (project === undefined) throw new Error("the test has no repository");
  const call = boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
    boundMs: CLI_BOUND_MS,
    cwd: project.repo,
    env: phaxHomeEnv(),
  });
  if (call.status !== 0) {
    throw new Error(
      `phax ${args.join(" ")} exited ${call.status}:\n${call.stdout}\n${call.stderr}`,
    );
  }
  return call;
}

// ── Reading the catalogue ──────────────────────────────────────────────────

const Dictionary = Schema.Record(Schema.String, Schema.Unknown);

type Dictionary = typeof Dictionary.Type;

const isDictionary = Schema.is(Dictionary);

const Catalogue = Schema.Struct({
  commands: Schema.Array(
    Schema.Struct({ name: Schema.Array(Schema.String), output: Schema.NullOr(Dictionary) }),
  ),
  $defs: Dictionary,
  // Not required here: its absence must fail an assertion, not the reading.
  withoutNext: Schema.optionalKey(Schema.Unknown),
});

type Catalogue = typeof Catalogue.Type;

function readCatalogue(): Catalogue {
  return Schema.decodeUnknownSync(Catalogue)(JSON.parse(succeed(["--json-schema"]).stdout));
}

const namesOf = (catalogue: Catalogue): readonly string[] =>
  catalogue.commands.map(({ name }) => name.join(" "));

/** The entries of `withoutNext`, each with its command's name; none when the key is no array. */
function withoutNextOf(catalogue: Catalogue) {
  const listed = catalogue.withoutNext;
  if (!Array.isArray(listed)) return [];
  return listed.map((entry: unknown) => {
    const command = isDictionary(entry) ? entry["command"] : undefined;
    if (!isDictionary(entry) || !Array.isArray(command)) {
      throw new Error(`an entry of withoutNext names no command: ${JSON.stringify(entry)}`);
    }
    return { name: command.join(" "), keys: Object.keys(entry), reason: entry["reason"] };
  });
}

// ── Whether an answer carries `next` ───────────────────────────────────────

/** A schema, with the definitions its `#/$defs/…` references name. */
interface Located {
  readonly schema: Dictionary;
  readonly defs: Dictionary;
}

const dictionaryOf = (value: unknown): Dictionary => (isDictionary(value) ? value : {});

/** The published schema of a format at a release, read from the package's snapshots. */
function published(url: string): Located {
  const match = /^https:\/\/docs\.phax\.run\/schemas\/([a-z-]+)\/(\d+\.\d+\.\d+)\.json$/.exec(url);
  if (match === null) throw new Error(`not a schema reference: ${url}`);
  const snapshot = (name: string): URL =>
    new URL(`../../packages/schemas/snapshots/${match[1]}/${name}.schema.json`, import.meta.url);
  const released = snapshot(match[2] ?? "");
  const file = existsSync(released) ? released : snapshot("next");
  const schema = dictionaryOf(JSON.parse(readFileSync(file, "utf8")) as unknown);
  return { schema, defs: dictionaryOf(schema["$defs"]) };
}

/** The schema a `$ref` stands for, followed until there is none. */
function resolved({ schema, defs }: Located, shared: Dictionary): Located {
  const reference = schema["$ref"];
  if (typeof reference !== "string") return { schema, defs };
  if (!reference.startsWith("#/$defs/")) return resolved(published(reference), shared);
  const name = reference.slice("#/$defs/".length);
  const found = defs[name] ?? shared[name];
  if (!isDictionary(found)) throw new Error(`no definition for ${reference}`);
  return resolved({ schema: found, defs }, shared);
}

/** The members of the schema's `anyOf` and `oneOf`, resolved. */
function membersOf({ schema, defs }: Located, shared: Dictionary): readonly Located[] {
  return ["anyOf", "oneOf"].flatMap((key) => {
    const members = schema[key];
    if (!Array.isArray(members)) return [];
    return members.map((member: unknown) =>
      resolved({ schema: dictionaryOf(member), defs }, shared),
    );
  });
}

const listsNext = ({ schema }: Located): boolean =>
  Object.hasOwn(dictionaryOf(schema["properties"]), "next");

/** Whether an output lists `next` at its root, in a member of its root union, or in a member of
 *  its `outcome` property's union. */
function carriesNext(output: Dictionary | null, shared: Dictionary): boolean {
  if (output === null) return false;
  const root = resolved({ schema: output, defs: dictionaryOf(output["$defs"]) }, shared);
  const roots = [root, ...membersOf(root, shared)];
  const outcomes = roots.flatMap(({ schema, defs }) => {
    const outcome = dictionaryOf(schema["properties"])["outcome"];
    if (!isDictionary(outcome)) return [];
    return membersOf(resolved({ schema: outcome, defs }, shared), shared);
  });
  return [...roots, ...outcomes].some(listsNext);
}

// ── Reading the coverage file ──────────────────────────────────────────────

const Coverage = Schema.Struct({
  commands: Schema.Array(
    Schema.Struct({
      command: Schema.Array(Schema.String),
      answers: Schema.Array(
        Schema.Union([
          Schema.Struct({ id: Schema.String, next: Schema.Array(Schema.Unknown) }),
          Schema.Struct({ id: Schema.String, sameAs: Schema.String }),
        ]),
      ),
    }),
  ),
});

/** Each command of the coverage file, with whether one of its answers has a step. A `sameAs`
 *  without `#` names a state of its own command. */
function commandsWithSteps(): ReadonlyMap<string, boolean> {
  const coverage = Schema.decodeUnknownSync(Coverage)(
    JSON.parse(
      readFileSync(new URL("../fixtures/nextSteps/coverage.json", import.meta.url), "utf8"),
    ),
  );
  const answers = new Map<string, (typeof coverage.commands)[number]["answers"][number]>(
    coverage.commands.flatMap(({ command, answers: listed }) =>
      listed.map((answer) => [`${command.join(" ")}#${answer.id}`, answer] as const),
    ),
  );
  const hasStep = (key: string, seen: ReadonlySet<string>): boolean => {
    const answer = answers.get(key);
    if (answer === undefined || seen.has(key)) throw new Error(`no answer behind ${key}`);
    if ("next" in answer) return answer.next.length > 0;
    const { sameAs } = answer;
    const command = key.slice(0, key.indexOf("#"));
    const target = sameAs.includes("#") ? sameAs : `${command}#${sameAs}`;
    return hasStep(target, new Set([...seen, key]));
  };
  return new Map(
    coverage.commands.map(({ command, answers: listed }) => {
      const name = command.join(" ");
      return [name, listed.some(({ id }) => hasStep(`${name}#${id}`, new Set()))];
    }),
  );
}

// ── The tests ──────────────────────────────────────────────────────────────

describe("the commands that suggest nothing", { timeout: 180_000 }, () => {
  // ac-none
  it.fails("validate answers no next, and the catalogue names it with its reason", () => {
    const answer = Schema.decodeUnknownSync(Dictionary)(
      JSON.parse(succeed(["validate", "--json"]).stdout),
    );
    const catalogue = readCatalogue();

    expect(Object.keys(answer)).not.toContain("next");
    expect(catalogue.withoutNext).toBeInstanceOf(Array);
    expect(catalogue.withoutNext).toContainEqual({
      command: ["validate"],
      reason: expect.stringMatching(/\S/),
    });
  });

  // ac-file-next-iff-steps
  it.fails("a command publishes next when the coverage file gives it a step, else is listed", () => {
    const catalogue = readCatalogue();
    const withSteps = commandsWithSteps();
    const listed = new Set(withoutNextOf(catalogue).map(({ name }) => name));

    const commands = catalogue.commands.map(({ name, output }) => {
      const words = name.join(" ");
      const step = withSteps.get(words);
      if (step === undefined) throw new Error(`the coverage file has no entry for ${words}`);
      return {
        name: words,
        step,
        carries: carriesNext(output, catalogue.$defs),
        listed: listed.has(words),
      };
    });
    const names = (wrong: (command: (typeof commands)[number]) => boolean): readonly string[] =>
      commands.filter(wrong).map(({ name }) => name);

    expect({
      stepButNoNext: names(({ step, carries }) => step && !carries),
      nextButNoStep: names(({ step, carries }) => !step && carries),
      stepButListed: names(({ step, listed: named }) => step && named),
      noStepButNotListed: names(({ step, listed: named }) => !step && !named),
    }).toEqual({
      stepButNoNext: [],
      nextButNoStep: [],
      stepButListed: [],
      noStepButNotListed: [],
    });
  });

  // ac-none
  it.fails("withoutNext names catalogue commands, each once, in the catalogue's order", () => {
    const catalogue = readCatalogue();
    const commands = namesOf(catalogue);
    const entries = withoutNextOf(catalogue);
    const listed = entries.map(({ name }) => name);

    expect(catalogue.withoutNext).toBeInstanceOf(Array);
    expect(listed.filter((name) => !commands.includes(name))).toEqual([]);
    expect(listed.filter((name, at) => listed.indexOf(name) !== at)).toEqual([]);
    expect(listed).toEqual(commands.filter((name) => listed.includes(name)));
    for (const { name, keys, reason } of entries) {
      expect(keys.toSorted(), name).toEqual(["command", "reason"]);
      expect(reason, name).toEqual(expect.stringMatching(/\S/));
    }
  });
});
