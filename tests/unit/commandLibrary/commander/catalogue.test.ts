import { Effect } from "effect";
import * as Schema from "effect/Schema";
import * as SchemaAST from "effect/SchemaAST";
import { describe, expect, it } from "vitest";
import {
  catalogue,
  commandContract,
  defineCommand,
  fullName,
  noSteps,
  reject,
  strip,
  withoutSteps,
  Written,
} from "../../../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../../../src/cli/definitions/program.js";
import { NextStep } from "../../../../src/schemas/nextStep.js";
import { MESSAGE_FORMAT } from "../../../helpers/messageLines.js";
import { call } from "./support/memoryIo.js";
import { makeTodos, programOf } from "./support/todos.js";

const DIALECT = "https://json-schema.org/draft/2020-12/schema";

const Item = Schema.Struct({
  id: Schema.String,
  count: Schema.NumberFromString,
}).annotate({ identifier: "item" });

/** A command with every kind of source, an output and a declared error. */
const full = defineCommand({
  name: "full",
  summary: "full",
  input: {
    args: reject(Schema.Tuple([Schema.String, Schema.optionalKey(Schema.String)])),
    flags: reject(
      Schema.Struct({
        dryRun: Schema.optionalKey(Schema.Boolean),
        limit: Schema.NumberFromString,
      }),
    ),
    stdin: reject(Item, { flag: "request", required: true }),
  },
  output: strip(Item),
  exits: { Missing: 3 },
  next: { Missing: noSteps },
  answers: withoutSteps("Nothing follows."),
  errors: { Missing: Schema.Struct({ id: Schema.String }) },
  run: () => Effect.succeed({ id: "x", count: 1 }),
});

interface Parsed {
  readonly code: number;
  readonly value: unknown;
  readonly err: string;
}

const parsed = async (
  program: ReturnType<typeof programOf>,
  argv: ReadonlyArray<string>,
): Promise<Parsed> => {
  const result = await call(program, { argv });
  return {
    code: result.code,
    value: JSON.parse(result.out.join("")) as unknown,
    err: result.err.join(""),
  };
};

describe("the program's contracts", () => {
  it("lists every command, the exit codes and the message lines, and writes nothing else", async () => {
    const todos = makeTodos();
    const { code, value, err } = await parsed(todos.program, ["--json-schema"]);
    expect(code).toBe(0);
    expect(err).toBe("");
    expect(Object.keys(Object(value))).toEqual([
      "program",
      "version",
      "exits",
      "commands",
      "withoutNext",
      "messages",
      "$defs",
    ]);
    expect(Reflect.get(Object(value), "withoutNext")).toEqual([
      { command: ["rename-todo"], reason: "Nothing follows." },
      { command: ["list-todos"], reason: "Nothing follows." },
    ]);
    expect(value).toMatchObject({
      program: "todos",
      version: "1.0.0",
      exits: { refused: 2, defect: 70 },
    });
    expect(Reflect.get(Object(value), "commands")).toMatchObject([
      { name: ["rename-todo"] },
      { name: ["list-todos"] },
    ]);
    expect(todos.runs()).toBe(0);
  });

  it("is equal to what catalogue() builds, in the layout stdout carries", async () => {
    const todos = makeTodos();
    const result = await call(todos.program, { argv: ["--json-schema"] });
    expect(result.out).toEqual([`${JSON.stringify(catalogue(todos.program), null, 2)}\n`]);
  });

  it("publishes the shape of each message line, once", async () => {
    const { value } = await parsed(makeTodos().program, ["--json-schema"]);
    const messages: unknown = Reflect.get(Object(value), "messages");
    expect(Object.keys(Object(messages))).toEqual([
      "note",
      "written",
      "error",
      "refused",
      "defect",
    ]);
    for (const schema of Object.values(Object(messages))) {
      expect(Reflect.get(Object(schema), "$schema")).toBe(DIALECT);
      expect(schema).toHaveProperty(["properties", "$schema"], { const: MESSAGE_FORMAT });
    }
    expect(Reflect.get(Object(Reflect.get(Object(messages), "refused")), "required")).toEqual([
      "$schema",
      "kind",
      "source",
      "path",
      "expected",
      "text",
      "exit",
    ]);
  });

  it("requires an error's next, whose items name the next step published at its root", async () => {
    const { value } = await parsed(makeTodos().program, ["--json-schema"]);
    expect(value).toMatchObject({
      messages: {
        error: {
          required: ["$schema", "kind", "error", "exit", "fields", "next", "written"],
          properties: { next: { type: "array", items: { $ref: "#/$defs/NextStep" } } },
        },
      },
      $defs: {
        NextStep: {
          type: "object",
          required: ["argv", "why", "approval"],
          additionalProperties: false,
        },
      },
    });
  });

  it("is refused for an unknown command, which runs and reads nothing", async () => {
    const todos = makeTodos();
    const result = await call(todos.program, {
      argv: ["frobnicate", "--json-schema"],
    });
    expect(result.code).toBe(2);
    expect(result.out).toEqual([]);
  });

  it("is not the program's when it is not the only word", async () => {
    const result = await call(makeTodos().program, {
      argv: ["--json-schema", "list-todos"],
    });
    expect(result.code).toBe(2);
    expect(result.out).toEqual([]);
  });
});

describe("a command's contracts", () => {
  it("prints its entry alone, equal to its entry in the program's, and runs nothing", async () => {
    const todos = makeTodos();
    const whole = await parsed(todos.program, ["--json-schema"]);
    const one = await parsed(todos.program, ["rename-todo", "--json-schema"]);
    const entries = Reflect.get(Object(whole.value), "commands") as ReadonlyArray<unknown>;
    expect(one.code).toBe(0);
    expect(one.err).toBe("");
    expect(one.value).toEqual(entries[0]);
    expect(todos.runs()).toBe(0);
  });

  it("answers --json-schema before anything is read or decoded", async () => {
    const result = await call(programOf([full]), {
      argv: ["full", "--json-schema", "--bogus", "--request=nowhere"],
    });
    expect(result.code).toBe(0);
    expect(result.stdinReads()).toBe(0);
    expect(result.fileReads()).toEqual([]);
  });

  it("describes positionals as arg<index> and options as written, in 2020-12", async () => {
    const entry = commandContract(programOf([full]), "full");
    expect(entry?.name).toEqual(["full"]);
    expect(entry?.input).toMatchObject({
      $schema: DIALECT,
      type: "object",
      required: ["arg0", "limit"],
      additionalProperties: false,
    });
    expect(Object.keys(Object(entry?.input["properties"]))).toEqual([
      "arg0",
      "arg1",
      "dry-run",
      "limit",
    ]);
    // `limit` is a number on the command line: its encoded side is a string.
    expect(Reflect.get(Object(Object(entry?.input["properties"])["limit"]), "type")).toBe("string");
  });

  it("describes the stdin read: its flag as written, whether it is required, its schema", () => {
    const entry = commandContract(programOf([full]), "full");
    expect(entry?.stdin).toMatchObject({ flag: "--request", required: true });
    expect(entry?.stdin?.schema["$schema"]).toBe(DIALECT);
    expect(entry?.stdin?.schema).toHaveProperty("$defs.item");
  });

  it("describes a read with no flag as required, and no read as null", () => {
    const unbound = defineCommand({
      name: "unbound",
      summary: "unbound",
      input: { stdin: strip(Schema.Struct({ a: Schema.String })) },
      output: strip(Schema.String),
      exits: {},
      next: {},
      answers: withoutSteps("Nothing follows."),
      run: () => Effect.succeed("x"),
    });
    const bare = defineCommand({
      name: "bare",
      summary: "bare",
      input: {},
      exits: {},
      next: {},
      answers: withoutSteps("Nothing follows."),
      run: () => Effect.void,
    });
    const program = programOf([unbound, bare]);
    expect(commandContract(program, "unbound")?.stdin).toMatchObject({
      flag: null,
      required: true,
    });
    expect(commandContract(program, "bare")).toMatchObject({
      stdin: null,
      output: null,
      errors: [],
    });
  });

  it("describes the output by its encoded side", () => {
    const entry = commandContract(programOf([full]), "full");
    expect(entry?.output?.["$schema"]).toBe(DIALECT);
    expect(entry?.output).toHaveProperty("$defs.item.properties.count.type", "string");
  });

  it("lists each error with its code and its fields, `{}` when none are declared", () => {
    const undeclared = defineCommand({
      name: "undeclared",
      summary: "undeclared",
      input: {},
      output: strip(Schema.String),
      exits: { Missing: 4 },
      next: { Missing: noSteps },
      answers: withoutSteps("Nothing follows."),
      run: () => Effect.succeed("x"),
    });
    const program = programOf([full, undeclared]);
    const declared = commandContract(program, "full")?.errors;
    expect(declared).toMatchObject([{ tag: "Missing", exit: 3 }]);
    expect(declared?.[0]?.fields).toMatchObject({
      $schema: DIALECT,
      type: "object",
      required: ["id"],
    });
    expect(commandContract(program, "undeclared")?.errors).toEqual([
      { tag: "Missing", exit: 4, fields: {} },
    ]);
  });

  it("says of every command whether it takes the terminal", () => {
    const quiet = {
      summary: "quiet",
      input: {},
      output: strip(Schema.String),
      exits: {},
      next: {},
      answers: withoutSteps("Nothing follows."),
      run: () => Effect.succeed("x"),
    };
    const program = programOf([
      defineCommand({ ...quiet, name: "quiet" }),
      defineCommand({ ...quiet, name: "opens", terminal: true }),
      defineCommand({
        ...quiet,
        name: "enters",
        prompts: () => true,
        handsOver: () => 0,
      }),
    ]);
    expect(catalogue(program).commands).toMatchObject([
      { name: ["quiet"], terminal: false },
      { name: ["opens"], terminal: true },
      { name: ["enters"], handsOver: true, terminal: true },
    ]);
  });

  it("leaves out of an error's fields the keys its line lifts: the written files and the steps", () => {
    const partial = defineCommand({
      name: "partial",
      summary: "partial",
      input: {},
      output: strip(Schema.String),
      exits: { Stopped: 2 },
      next: { Stopped: noSteps },
      answers: withoutSteps("Nothing follows."),
      errors: {
        Stopped: Schema.Struct({
          diagnostics: Schema.Array(Schema.String),
          next: Schema.Array(NextStep),
          written: Schema.Array(Written),
        }),
      },
      run: () => Effect.succeed("x"),
    });
    const [stopped] = commandContract(programOf([partial]), "partial")?.errors ?? [];
    expect(stopped?.fields).toMatchObject({ required: ["diagnostics"] });
    expect(Object.keys(Object(Reflect.get(Object(stopped?.fields), "properties")))).toEqual([
      "diagnostics",
    ]);
  });

  it("opens an object whose command strips what it does not declare", () => {
    const stripping = defineCommand({
      name: "stripping",
      summary: "stripping",
      input: { flags: strip(Schema.Struct({ to: Schema.String })) },
      output: strip(Schema.String),
      exits: {},
      next: {},
      answers: withoutSteps("Nothing follows."),
      run: () => Effect.succeed("x"),
    });
    expect(commandContract(programOf([stripping]), "stripping")?.input).toMatchObject({
      additionalProperties: true,
      required: ["to"],
    });
  });

  it("is undefined for a command the program does not have", () => {
    expect(commandContract(programOf([full]), "nope")).toBeUndefined();
  });
});

/** The object members of a schema's node, through its unions. */
const objectsOf = (ast: SchemaAST.AST): ReadonlyArray<SchemaAST.Objects> => {
  if (SchemaAST.isUnion(ast)) return ast.types.flatMap(objectsOf);
  return SchemaAST.isObjects(ast) ? [ast] : [];
};

/** Whether an output lists `next` at its root, in a member of its root union, or in a member of
 *  its `outcome` property's union. */
const carriesNext = (contract: Schema.Top): boolean => {
  const roots = objectsOf(SchemaAST.toEncoded(contract.ast));
  const outcomes = roots.flatMap(({ propertySignatures }) =>
    propertySignatures.flatMap(({ name, type }) => (name === "outcome" ? objectsOf(type) : [])),
  );
  return [...roots, ...outcomes].some(({ propertySignatures }) =>
    propertySignatures.some(({ name }) => name === "next"),
  );
};

describe("phax's commands that suggest nothing", () => {
  const commands = phaxProgram.commands.map((command) => ({
    name: fullName(command).join(" "),
    kind: command.answers.kind,
    next: command.output !== undefined && carriesNext(command.output.contract),
  }));
  const listed = catalogue(phaxProgram).withoutNext.map(({ command }) => command.join(" "));

  it("declare withSteps exactly when the output carries next", () => {
    expect(commands.filter(({ next }) => next).map(({ name }) => name)).toEqual(
      commands.filter(({ kind }) => kind === "with-steps").map(({ name }) => name),
    );
  });

  it("declare withoutSteps exactly when listed in withoutNext", () => {
    expect(listed).toEqual(
      commands.filter(({ kind }) => kind === "without-steps").map(({ name }) => name),
    );
  });
});
