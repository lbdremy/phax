// What `phax do` declares and what the runner does with it before the run: its contract names the
// do-task document as its task input (ac-task-schema), a document that does not decode or a
// missing file is refused at its field or its name with exit 64 (ac-task-refused), and `--hold`
// is no option of it (ac-autonomous). These hold against the stub, through the runner's memory Io
// with fake layers (tests/fixtures/do/doRepo.ts).
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeDoCommand } from "../../src/cli/definitions/do.js";
import { type DoRepo, makeDoRepo, NOTHING_CREATED } from "../fixtures/do/doRepo.js";

// A temporary home for the modules that compute their ~/.phax paths.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

let repo: DoRepo;
beforeEach(() => {
  repo = makeDoRepo();
});
afterEach(() => {
  vi.restoreAllMocks();
  repo.dispose();
});

const headless = { terminal: false } as const;

/** What the test reads of the printed contract: the stdin source, its flag and its schema. */
const Contract = Schema.Struct({
  stdin: Schema.Struct({
    flag: Schema.String,
    schema: Schema.Struct({
      $ref: Schema.String,
      $defs: Schema.Record(Schema.String, Schema.Unknown),
    }),
  }),
});

/** A JSON Schema object, as far as the test reads it. */
const ObjectSchema = Schema.Struct({
  type: Schema.String,
  properties: Schema.Record(Schema.String, Schema.Unknown),
  required: Schema.Array(Schema.String),
  additionalProperties: Schema.Unknown,
});

/** A JSON Schema union, as far as the test reads it. */
const UnionSchema = Schema.Struct({ anyOf: Schema.Array(Schema.Unknown) });

const DO_TASK_KEYS = [
  "$schema",
  "title",
  "intent",
  "gateProfile",
  "model",
  "effort",
  "plannedFilesToCreate",
  "plannedFilesToEdit",
  "optionalFilesToEdit",
  "commit",
];

describe("phax do's surface", () => {
  // ac-task-schema
  it("prints the do-task document's JSON Schema as its task input, and runs nothing", async () => {
    const result = await repo.doCall(["do", "--json-schema"], headless);
    expect(result.code, result.stderr).toBe(0);
    const contract = Schema.decodeUnknownSync(Contract)(JSON.parse(result.stdout));
    expect(contract.stdin.flag).toBe("--task <file|->");
    const root = contract.stdin.schema;
    expect(root.$ref).toBe("#/$defs/do-task");
    const task = Schema.decodeUnknownSync(ObjectSchema)(root.$defs["do-task"]);
    expect(task.type).toBe("object");
    expect(Object.keys(task.properties).toSorted()).toEqual(DO_TASK_KEYS.toSorted());
    expect([...task.required].toSorted()).toEqual(DO_TASK_KEYS.toSorted());
    expect(task.additionalProperties).toBe(false);
    for (const key of ["model", "effort"]) {
      const union = Schema.decodeUnknownSync(UnionSchema)(task.properties[key]);
      expect(union.anyOf, key).toContainEqual({ type: "null" });
    }
    const commit = Schema.decodeUnknownSync(ObjectSchema)(task.properties["commit"]);
    expect(commit.additionalProperties).toBe(false);
    expect([...commit.required].toSorted()).toEqual(["body", "subject"]);
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });

  // ac-task-refused
  it("refuses a document that does not decode, or a missing file, with exit 64 at its field", async () => {
    const { gateProfile: _gateProfile, ...lacking } = repo.taskDocument();
    const cases: ReadonlyArray<{
      readonly name: string;
      readonly task: Record<string, unknown> | null;
      readonly file: string;
      readonly named: ReadonlyArray<string>;
    }> = [
      {
        name: "gateProfile missing, notes unknown",
        task: { ...lacking, notes: "x" },
        file: "task.json",
        named: ["gateProfile", "notes"],
      },
      {
        name: "another $schema",
        task: { ...repo.taskDocument(), $schema: "https://example.com/do-task.json" },
        file: "task.json",
        named: ["$schema"],
      },
      {
        name: "a path in two lists",
        task: repo.taskDocument({ optionalFilesToEdit: ["docs/export.md"] }),
        file: "task.json",
        named: ["docs/export.md", "plannedFilesToEdit", "optionalFilesToEdit"],
      },
      { name: "a missing file", task: null, file: "missing.json", named: ["missing.json"] },
    ];
    // Under --json, the runner's one `refused` line names the undeclared key in its text and the
    // first issue's field in its path, so a document lacking gateProfile and carrying notes names
    // both; without --json the text alone is written.
    for (const { name, task, file, named } of cases) {
      if (task !== null) repo.writeTask(task);
      const result = await repo.doCall(
        ["do", "--task", file, "--by", "operator", "--json"],
        headless,
      );
      expect(result.code, name).toBe(64);
      for (const value of named) expect(result.stderr, name).toContain(value);
      expect(repo.created(), name).toEqual(NOTHING_CREATED);
    }
  });

  it("says in its help what --fixes does and what it refuses, with an example", async () => {
    const help = await repo.doCall(["do", "--help"], headless);
    expect(help.code).toBe(0);
    const text = help.stdout.replace(/\s+/g, " ");
    expect(text).toContain("--fixes <run>");
    expect(text).toContain("Fix this run's findings, named as operands");
    expect(text).toContain("With --fixes, it fixes code-review findings of a run in review.");
    expect(text).toContain("phax do --fixes gate-retry F2 F5 --by machine:orchestrator");

    const topic = makeDoCommand().topics?.find(({ name }) => name === "refusals")?.text ?? "";
    expect(topic).toContain(
      "With --fixes, it refuses with exit 64 a call that names no finding id, that gives an intent, or whose operand is not an id such as F2 or C1.",
    );
    expect(topic).toContain("It refuses with exit 11 a fix that cannot be made");
  });

  // ac-autonomous (--hold)
  it("takes no --hold", async () => {
    const result = await repo.doCall(
      ["do", "x", "--files", "a.ts", "--gate", "standard", "--by", "operator", "--hold"],
      headless,
    );
    expect(result.code).toBe(64);
    expect(result.stderr).toContain("unknown option '--hold'");
    expect(repo.created()).toEqual(NOTHING_CREATED);
  });
});
