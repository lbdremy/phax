// The command library's samples (vendor rename-todo.command.ts and program.ts), ported to
// Effect 3, and the gains' declarations: they compile under `pnpm test:type`, and nothing loads
// them at run time.
import { Data, Effect } from "effect";
import * as Schema from "effect/Schema";
import {
  CompleterAnnotationId,
  defineCommand,
  defineGroup,
  defineProgram,
  noSteps,
  reject,
  strip,
  withoutSteps,
  type Io,
  type Runner,
} from "../../src/cli/commandLibrary/contract/index.js";

// ---------------------------------------------------------------- rename-todo.command.ts
// A command as the contract has it: its sources decoded, its output reduced, an exit per error.

export const RenameTodoArgs = Schema.Tuple([Schema.String]);
export const RenameTodoFlags = Schema.Struct({
  to: Schema.String,
  dryRun: Schema.optional(Schema.Boolean),
});
export const TodosEnv = Schema.Struct({ TODOS_DB: Schema.String });
export const TodoView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
});

export class TodoNotFound extends Data.TaggedError("TodoNotFound")<{
  readonly id: string;
}> {}
export class TodoArchived extends Data.TaggedError("TodoArchived")<{
  readonly id: string;
}> {}
export interface Todos {
  readonly _: "Todos";
}
export interface Todo {
  readonly id: string;
  readonly name: string;
  readonly archived: boolean;
}
export declare const rename: (
  id: string,
  to: string,
  db: string,
) => Effect.Effect<Todo, TodoNotFound | TodoArchived, Todos>;

export const renameTodo = defineCommand({
  name: "rename-todo",
  summary: "rename a todo",
  input: {
    args: reject(RenameTodoArgs),
    flags: reject(RenameTodoFlags),
    env: strip(TodosEnv),
  },
  output: strip(TodoView),
  exits: { TodoNotFound: 3, TodoArchived: 4 },
  next: { TodoNotFound: noSteps, TodoArchived: noSteps },
  answers: withoutSteps("Nothing follows."),
  run: ({ input }) => rename(input.args[0], input.flags.to, input.env.TODOS_DB),
  render: (todo) => `${todo.id} ${todo.name}`,
});

export const listTodos = defineCommand({
  name: "list-todos",
  summary: "list the todos",
  input: {},
  output: strip(Schema.Array(Schema.String)),
  exits: {},
  next: {},
  answers: withoutSteps("Nothing follows."),
  run: () => Effect.succeed(["a", "b"]),
  render: (names) => names.join("\n"),
});

// ---------------------------------------------------------------- program.ts
// A program, and a runner run at the edge: the services the commands need are what it asks for.

export const program = defineProgram({
  name: "todos",
  version: "1.0.0",
  messageFormat: "https://todos.example/schemas/message-line/1.0.0.json",
  exits: { refused: 2, defect: 70 },
  commands: [renameTodo, listTodos],
});

declare const runner: Runner;
declare const io: Io;
export const exit: Effect.Effect<number, never, Todos> = runner.run(program, io);

// ---------------------------------------------------------------- the gains

/** An argument naming a run, with its completer. */
const ShortName = Schema.String.annotate({
  identifier: "short-name",
  description: "The run's short name",
  [CompleterAnnotationId]: { run: "todos ls --complete", descriptions: true },
});

const Report = Schema.Struct({ errors: Schema.Number });

/** Verdict codes, a declared error's text form, progress, a required stdin-flag value and the
 *  program's options, read in run. */
export const lintTodo = defineCommand({
  name: "lint",
  summary: "lint a todo",
  input: {
    args: reject(Schema.Tuple([ShortName])),
    stdin: reject(Schema.Struct({ rules: Schema.Array(Schema.String) }), {
      flag: "rules",
      required: true,
      valueRequired: true,
    }),
  },
  output: strip(Report),
  exits: { TodoNotFound: 3 },
  verdicts: { 1: (report) => report.errors > 0 },
  // `texts` follows a `run` that reads its context: the errors are inferred from `run`, in the
  // order the definition's keys are written.
  run: ({ input, progress, program: options }) =>
    Effect.gen(function* () {
      yield* progress(`linting ${input.args[0]} against ${input.stdin.rules.length} rules`);
      if (options["verbose"] === true) yield* progress("verbose");
      if (input.args[0] === "") return yield* new TodoNotFound({ id: "" });
      return { errors: 0 };
    }),
  texts: { TodoNotFound: (error) => `no todo named ${error.id}` },
  answers: withoutSteps("Nothing follows."),
  // Its steps, from the error and the call's decoded input.
  next: {
    TodoNotFound: (error, input) => [
      {
        argv: ["phax", "lint", error.id, input.args[0], String(input.stdin.rules.length)],
        why: "Lint it again.",
        approval: "none",
      },
    ],
  },
  render: (report) => `${report.errors} errors`,
});

/** A text stdin document, optional behind its flag. */
export const briefTodo = defineCommand({
  name: "brief",
  summary: "brief a todo",
  input: { stdin: strip(Schema.String, { flag: "brief", text: true }) },
  output: strip(Schema.String),
  exits: {},
  next: {},
  answers: withoutSteps("Nothing follows."),
  run: ({ input }) => Effect.succeed(input.stdin ?? "no brief"),
});

/** Groups holding groups, the program's usage flag and its options. */
export const gained = defineProgram({
  name: "todos",
  version: "1.0.0",
  messageFormat: "https://todos.example/schemas/message-line/1.0.0.json",
  exits: { refused: 64, defect: 70 },
  usage: { flag: "usage", format: "usage-format", jsonSchema: "program" },
  options: reject(Schema.Struct({ verbose: Schema.optionalKey(Schema.Boolean) })),
  commands: [
    renameTodo,
    defineGroup({
      name: "todo",
      summary: "Todos",
      commands: [
        lintTodo,
        defineGroup({ name: "brief", summary: "Briefs", commands: [briefTodo] }),
      ],
    }),
  ],
});

export const gainedExit: Effect.Effect<number, never, Todos> = runner.run(gained, io);

// ---------------------------------------------------------------- the preflight's value
// A command fixes what it expects of the program's preflight with `defineCommand.expecting<P>()`, and
// reads it as `preflight`, typed, without an assertion; `defineProgram` refuses a program whose
// preflight does not answer what a command expects.

export interface OpenedDb {
  readonly path: string;
}
interface Elsewhere {
  readonly url: string;
}

const defineDbCommand = defineCommand.expecting<OpenedDb>();

/** A command typed for the preflight's value: `preflight` is an `OpenedDb` when present. */
export const countTodos = defineDbCommand({
  name: "count",
  summary: "count the todos",
  input: {},
  output: strip(Schema.String),
  exits: {},
  next: {},
  answers: withoutSteps("Nothing follows."),
  run: ({ preflight }) => Effect.succeed(preflight === undefined ? "none" : preflight.path),
});

const openDb = () => Effect.succeed<OpenedDb>({ path: "/todos.db" });

/** A program whose preflight answers the value its commands expect, beside one that expects
 *  nothing, in a group too. */
export const opened = defineProgram({
  name: "todos",
  version: "1.0.0",
  messageFormat: "https://todos.example/schemas/message-line/1.0.0.json",
  exits: { refused: 2, defect: 70 },
  preflight: openDb,
  commands: [listTodos, defineGroup({ name: "db", summary: "The db", commands: [countTodos] })],
});

export const openedExit: Effect.Effect<number> = runner.run(opened, io);

/** A program without a preflight refuses a command that expects a value of it: the `preflight`
 *  key that names the refusal is missing. */
// @ts-expect-error a command expects a value of the program's preflight that it does not answer
export const withoutPreflight = defineProgram({
  name: "todos",
  version: "1.0.0",
  messageFormat: "https://todos.example/schemas/message-line/1.0.0.json",
  exits: { refused: 2, defect: 70 },
  commands: [countTodos],
});

/** A program whose preflight answers another value refuses it too, inside a group as well. */
export const otherPreflight = defineProgram({
  name: "todos",
  version: "1.0.0",
  messageFormat: "https://todos.example/schemas/message-line/1.0.0.json",
  exits: { refused: 2, defect: 70 },
  // @ts-expect-error a command expects a value of the program's preflight that it does not answer
  preflight: () => Effect.succeed<Elsewhere>({ url: "https://todos.example" }),
  commands: [defineGroup({ name: "db", summary: "The db", commands: [countTodos] })],
});

/** A command run reading `preflight` as another type than the one it fixed is refused. */
export const misread = defineDbCommand({
  name: "misread",
  summary: "misread the db",
  input: {},
  output: strip(Schema.String),
  exits: {},
  next: {},
  answers: withoutSteps("Nothing follows."),
  // @ts-expect-error `preflight` is an `OpenedDb`, not an `Elsewhere`
  run: ({ preflight }: { readonly preflight?: Elsewhere }) => Effect.succeed(preflight?.url ?? ""),
});
