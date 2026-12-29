// The library's own `any`s, kept: a command read by a runner (`Command<R>`) holds any input,
// output, errors and answer, which no `unknown` admits under the definitions' variance.
/* oxlint-disable typescript/no-explicit-any */
import type { Effect } from "effect";
import type * as Schema from "effect/Schema";
import type * as SchemaAST from "effect/SchemaAST";
import type { NextStep } from "../../../schemas/nextStep.js";
import type { PreflightRefused, Refused } from "./define.js";
import type { Written } from "./written.js";

/** What becomes of what a contract does not declare: `reject` fails the decode (the call is
 *  refused; for the output, a defect), `strip` drops it. Effect decides it at the decode, not in
 *  the schema, so a source declares it beside its contract, where a pack reads it. */
export type Undeclared = "reject" | "strip";

/** A contract with its policy: what the runner decodes a source with, or encodes the output with.
 *  A `stdin` source may also bind a flag (`flag`, the option's name without its dashes) and say
 *  whether the document is required (`required`): the runner then reads that flag itself, from
 *  the call's words, and reads the document from stdin or from the file attached to the flag. */
export interface Source<
  S extends Schema.Top,
  U extends Undeclared = Undeclared,
  F extends string | undefined = string | undefined,
  Q extends boolean = boolean,
> {
  readonly contract: S;
  readonly undeclared: U;
  readonly flag?: F;
  readonly required?: Q;
  /** Gain carried for upstream (a text stdin document): the `stdin` document is text, not JSON.
   *  The runner hands the contract the text as read, under the same reading and refusal rules as
   *  a JSON document; the contract decodes from a string (`Schema.String` and its refinements). */
  readonly text?: true;
  /** Gain carried for upstream (a required stdin-flag value): the bound flag takes a value,
   *  `--<flag> <file|->` spaced or `--<flag>=<file|->` attached; the flag alone is refused. The
   *  library's form, without it, takes an optional value attached only. */
  readonly valueRequired?: true;
}

/** A `Schema.Struct`, read by its shape: a schema with its fields. Effect 3's
 *  `Schema.Struct<Fields>` is invariant in its fields (through its `annotations` method), so the
 *  port names the struct a source holds by what the library reads of it. */
export type StructContract = Schema.Top & { readonly fields: Schema.Struct.Fields };

/** A `Schema.Tuple` or a `Schema.Array`, read by its shape: a schema whose node holds elements
 *  (see `StructContract`). */
export type TupleContract = Schema.Top & { readonly ast: SchemaAST.Arrays };

/** The sources a command reads, each a named Effect Schema with its policy, decoded before run. */
export interface Inputs {
  /** The positional arguments, typed by position. */
  readonly args?: Source<TupleContract>;
  /** The options, `--name value`. */
  readonly flags?: Source<StructContract>;
  /** What another tool writes to the standard input, as JSON (or as text, see `Source.text`). */
  readonly stdin?: Source<Schema.Top>;
  /** The variables of the environment the command reads. */
  readonly env?: Source<StructContract>;
}

/** What run receives: each declared source, decoded. A read bound to a flag and not required is
 *  `undefined` when the flag is absent. */
export type Parsed<I extends Inputs> = {
  readonly [K in keyof I]: NonNullable<I[K]> extends Source<infer S, any, infer F, infer Q>
    ? [F] extends [string]
      ? [Q] extends [true]
        ? S["Type"]
        : S["Type"] | undefined
      : S["Type"]
    : never;
};

/** An error a command fails with: tagged, as `Data.TaggedError` makes it. */
export interface Tagged {
  readonly _tag: string;
}

/** The process's exit code. 0 is success; the program declares the runner's two — a call refused,
 *  a defect — and each command its own: a command may answer with the program's `refused`, never
 *  with its `defect` (the runner refuses a program where they collide, before it runs anything). */
export type ExitCode = number;

/** What the runner knows of the terminal it prints to, read once, handed to every renderer. */
export interface Terminal {
  readonly columns: number;
  readonly color: boolean;
}

/** What run succeeds with: the output contract's type when there is one. */
type Shown<O, A> = O extends Source<infer S> ? S["Type"] : A;

/** What a command that answers a value must declare: when `run` succeeds with anything but
 *  nothing and there is no output contract, the definition is refused by the types. */
export type OutputRequired<O, A> = [O] extends [undefined]
  ? [A] extends [void | undefined]
    ? unknown
    : { readonly output: "a command that answers a value declares its output" }
  : unknown;

/** A document a command answers: bytes that are the document itself, not a view of it. The runner
 *  writes them on stdout as they are, in both modes, and calls no `render`; `--out` writes the same
 *  bytes to a file. */
export interface Document {
  /** The document's bytes; text is written as UTF-8. Nothing is added to them. */
  readonly bytes: Uint8Array | string;
  /** The document's format: its `$schema` URL, or none. */
  readonly format: string | null;
  /** The files the command wrote beside the document: under `--json`, one `written` line each. */
  readonly written: ReadonlyArray<Written>;
}

/** What a command says of the group it belongs to: `defineProgram` sets it on each command of a
 *  group; a command is never given one by hand. */
export interface Grouping {
  readonly name: string;
  readonly summary: string;
  /** Gain carried for upstream (a group's long help): a longer help, shown after the group's
   *  summary in its help and written as its `long_help` in the usage spec. */
  readonly help?: string;
  /** Gain carried for upstream (a group's examples): command lines that show how the group's
   *  commands are called, one per entry: an `Examples:` block in the group's help, before its
   *  commands, and one `example` node each in the usage spec. */
  readonly examples?: ReadonlyArray<string>;
  /** Gain carried for upstream (groups holding groups): the group this group stands in, when it
   *  is nested. A command's grouping is so a chain, outermost last; its full name walks it. */
  readonly parent?: Grouping;
  /** Gain carried for upstream (a group's retired words): words the group once held, each with
   *  the sentence that names its replacement. A call naming the group then a retired word is
   *  refused with that sentence and the program's `refused` code; a retired word is never in
   *  help, the catalogue, a suggestion or the usage spec. A retired word equal to a name the
   *  group holds stops the program. */
  readonly retired?: Readonly<Record<string, string>>;
}

/** Gain carried for upstream (the document as read): a command's stdin document as the runner
 *  read it, before decoding: where it came from — stdin, or the file at the path as the call
 *  wrote it — and its text. */
export interface StdinDocument {
  readonly origin: { readonly kind: "stdin" } | { readonly kind: "file"; readonly path: string };
  readonly text: string;
}

/** Gain carried for upstream (next steps): the steps as the caller of the command can run them, by
 *  the program's `nextFor`. */
export type NextFor = (steps: ReadonlyArray<NextStep>) => ReadonlyArray<NextStep>;

/** Gain carried for upstream (answer states): a state an answer can end in, its id and the one
 *  function that builds its steps from what the state holds. */
export type AnswerState = readonly [id: string, build: (input: any) => ReadonlyArray<NextStep>];

/** Gain carried for upstream (answer states): what a command whose answers carry steps declares,
 *  as `withSteps` makes it. It has at least one state: a command with none is `withoutSteps`. */
export interface AnswersWithSteps<S extends readonly [AnswerState, ...AnswerState[]] = any> {
  readonly kind: "with-steps";
  /** The ids of the states, in the order declared. */
  readonly ids: ReadonlyArray<string>;
  /** The builder of a state, or `undefined` for a state the command does not declare. */
  readonly builderOf: (id: string) => AnswerState[1] | undefined;
  /** The `next` of an answer: the steps of the states that apply, in the order declared whatever
   *  the order of `calls`, as the caller can run them (`RunContext.nextFor`). `calls` gives each
   *  state that applies the input of its own builder. A state the command does not declare is a
   *  defect. */
  readonly steps: (
    calls: {
      readonly [Id in S[number][0]]?:
        | Parameters<Extract<S[number], readonly [Id, AnswerState[1]]>[1]>[0]
        | undefined;
    },
    nextFor: NextFor,
  ) => ReadonlyArray<NextStep>;
}

/** Gain carried for upstream (answer states): what a command whose answers suggest nothing
 *  declares, as `withoutSteps` makes it: the reason, one sentence. */
export interface AnswersWithoutSteps {
  readonly kind: "without-steps";
  readonly reason: string;
}

/** What `run` is handed beside its input. `P` is the value the command expects of the program's
 *  preflight (gain, see `preflight`); `unknown` for a command that reads none. */
export interface RunContext<I extends Inputs, P = unknown> {
  readonly input: Parsed<I>;
  /** Gain carried for upstream (progress notes): a line for the person reading, written on
   *  stderr at once — a `note` line under `--json` — while `run` runs, never the output itself. */
  readonly progress: (text: string) => Effect.Effect<void>;
  /** Gain carried for upstream (stdout progress): a line for the person reading, written on
   *  stdout at once while `run` runs — before a prompt, before a session — and a `note` line on
   *  stderr under `--json`. Never the command's answer, which its render writes; an empty text
   *  writes nothing. */
  readonly say: (text: string) => Effect.Effect<void>;
  /** Gain carried for upstream (the document as read): the stdin document as read, beside its
   *  decoded form in `input.stdin`, when the command declares `stdin` and a document was read;
   *  absent otherwise. */
  readonly document?: StdinDocument | undefined;
  /** Gain carried for upstream (options for every command): the program's options
   *  (`Program.options`), decoded from the call's words wherever they stand; `{}` when the
   *  program declares none. */
  readonly program: Readonly<Record<string, unknown>>;
  /** Gain carried for upstream (the program's variables): the program's variables
   *  (`Program.env`), decoded once from the runner's `Io`, the same record the guard, the
   *  preflight and the notice are handed; `{}` for a free command and for a program that declares
   *  none. */
  readonly programEnv: Readonly<Record<string, unknown>>;
  /** Gain carried for upstream (next steps): the program's `nextFor`, the rule an error's steps
   *  follow, for the steps of an answer. It leaves them as they are when the program has none. */
  readonly nextFor: NextFor;
  /** Gain carried for upstream (the preflight's value): the value the program's preflight
   *  succeeded with for this call, as it answered it; the runner never reads it. The key is
   *  present only when the program's preflight ran for this call, so it is absent for a free
   *  command (`Program.envFree`) and for a program that declares no preflight. A command fixes
   *  `P` through `defineCommand.expecting<P>()`, and `defineProgram` refuses by its types a command whose
   *  `P` the program's preflight does not answer. */
  readonly preflight?: P;
}

/** Gain carried for upstream (help topics): one topic of a command's long help, its kebab-case
 *  name and its text. */
export interface Topic {
  readonly name: string;
  readonly text: string;
}

/** A command as written. `P` (gain, the preflight's value) is the value its run expects of the
 *  program's preflight as `RunContext.preflight`; `unknown` for a command that reads none. */
export interface CommandDef<
  I extends Inputs,
  A,
  E extends Tagged,
  O extends Source<Schema.Top> | undefined,
  R,
  P = unknown,
> {
  readonly name: string;
  readonly summary: string;
  /** A longer help, shown after the summary on `--help` and in the usage spec. */
  readonly help?: string;
  /** Command lines that show how it is called, one per entry: an `Examples:` block on `--help`
   *  and one `example` node each in the usage spec. */
  readonly examples?: ReadonlyArray<string>;
  /** Gain carried for upstream (help topics): the long help, by topic. `--help` lists the topic
   *  names last; `<program> help <command words> <topic>` prints one topic; the usage spec writes
   *  every topic in full as the command's `long_help` and offers the names to completion under
   *  `cmd help`. A name is kebab-case and unique within the command, a text is not empty: a
   *  misdeclared topic stops the program. */
  readonly topics?: ReadonlyArray<Topic>;
  /** The group the command belongs to, set by `defineProgram` from a `defineGroup`. */
  readonly group?: Grouping;
  readonly input: I;
  /** The output contract and its policy: the value is encoded against it before render. */
  readonly output?: O;
  /** An exit code for each error run may fail with, by its tag: the type asks for every one, and no other. */
  readonly exits: { readonly [K in E["_tag"]]: ExitCode };
  /** The fields of each error, as a schema, for the contracts catalogue. An error that declares
   *  none lists `{}`. The runner owns two fields: `written` (an array of written-file records) and
   *  `next` (an array of next steps), each lifted out of the fields into the `error` line's key of
   *  that name. */
  readonly errors?: { readonly [K in E["_tag"]]?: Schema.Top };
  /** Gain carried for upstream (next steps): the commands that follow from an error, by its tag,
   *  from the error and the call's decoded input; `noSteps` for an error that has none. The
   *  `error` line's `next` under `--json`, and rendered after the error's text without. The type asks
   *  for every tag, as for `exits`; an error built with its steps reads them here. Write `next` after a
   *  `run` that reads its context, as `texts`. */
  readonly next: {
    readonly [K in E["_tag"]]: (
      error: Extract<E, { readonly _tag: K }>,
      input: Parsed<I>,
    ) => ReadonlyArray<NextStep>;
  };
  /** Gain carried for upstream (answer states): the states the command's answers can end in, each
   *  with the builder of its steps (`withSteps`), or why its answers suggest nothing
   *  (`withoutSteps`). `run` builds its answer's `next` through the same declaration. The type asks
   *  for it, as for `exits` and `next`. */
  readonly answers: AnswersWithSteps | AnswersWithoutSteps;
  /** Gain carried for upstream (a declared error's text form): the sentence a person reads for an
   *  error, by its tag, written on stderr without `--json` in place of the runner's own. Under
   *  `--json` the `error` line alone is written. The errors are inferred from `run`, in the
   *  order a definition's keys are written: write `texts` after a `run` that reads its context. */
  readonly texts?: {
    readonly [K in E["_tag"]]?: (error: Extract<E, { readonly _tag: K }>) => ErrorText;
  };
  /** Gain carried for upstream (verdict codes, from the Rust twin): codes a successful output
   *  answers with, each with the predicate that picks it, tried in ascending code order. The
   *  output is written in both modes and the call exits with the first code whose predicate
   *  holds, else 0. A code equal to 0 or to the program's `refused` or `defect` stops the
   *  program. */
  readonly verdicts?: { readonly [code: number]: (value: Shown<O, A>) => boolean };
  readonly run: (context: RunContext<I, P>) => Effect.Effect<Shown<O, A>, E, R>;
  /** A pure view: the reduced output in, text out. Without it, the runner prints the output's
   *  encoded form. Gain carried for upstream (an empty render): the empty text writes nothing on
   *  stdout, not even a newline; the notes are written as always. */
  readonly render?: (value: Shown<O, A>, terminal: Terminal) => string;
  /** Lines for the standard error beside the output: a note for the person reading, never the
   *  output itself. Empty says nothing; under `--json` each line is a `note` line. */
  readonly notes?: (value: Shown<O, A>, terminal: Terminal) => string;
  /** Marks an answer that is a document: when it gives one, the runner writes its bytes and calls
   *  no `render`. A command answering documents writes this hook; the runner never recognises a
   *  document by itself. Port change: the hook is asked first, with the value `run` succeeded
   *  with, and a document is never encoded with the output contract; `notes` and the verdicts
   *  then read that value as it is. */
  readonly document?: (value: Shown<O, A>) => Document | undefined;
  /** The command writes a document, so the runner owns its `--out <path>`: the document is written
   *  to the path and the written-file record is the answer. `--out -`, or no `--out`, answers the
   *  document itself. A command declaring an option `out` beside this stops the program. */
  readonly writesDocument?: true;
  /** Gain carried for upstream (a command that prompts): whether the call, its input decoded,
   *  would ask a person something. When it holds and `--json` is given, the runner refuses the
   *  call after decoding and before `run`, with the program's `refused` code: `--json` never
   *  waits on a person. Without `--json` it is never asked. */
  readonly prompts?: (input: Parsed<I>) => boolean;
  /** Gain carried for upstream (what lifts a prompt): the remedy the `--json` refusal names, the
   *  flags under which the call does not prompt (`pass --yes`). Without it the refusal says to run
   *  the call without `--json`, the only remedy of a command that always prompts. */
  readonly unprompted?: string;
  /** Gain carried for upstream (a document's check): an effect over the decoded input and the
   *  document as read that refuses the call against the world before `run` — an unknown id, a
   *  path that names another thing. The runner runs it after decoding and after the `prompts`
   *  refusal, before `run`. Its `Refused` is written as one `refused` line under `--json` and as
   *  its text then the program's refusal hint without, ending with the program's `refused` code;
   *  any other failure, or a death, is a defect. */
  readonly check?: (context: {
    readonly input: Parsed<I>;
    readonly document: StdinDocument | undefined;
  }) => Effect.Effect<void, Refused, R>;
  /** Gain carried for upstream (a command's retired options): options the command once took,
   *  each by its name without dashes, with the sentence that names its replacement. The runner
   *  reads the call's words before decoding: a call giving a retired option is refused with that
   *  sentence (then the refusal hint without `--json`; one `refused` line from `flags` with it)
   *  and the program's `refused` code. A retired option is never in help, the catalogue, a
   *  suggestion or the usage spec; one equal to an option the command declares stops the
   *  program. */
  readonly retiredOptions?: Readonly<Record<string, string>>;
  /** Gain carried for upstream (a handed-over exit): the exit code of the process the command
   *  handed the terminal to, read from the value `run` succeeded with. Without `--json` the
   *  runner writes the render and the notes, then exits that code, whatever it is (the program's
   *  `refused` and `defect` codes included), in place of a verdict. Under `--json` it is never
   *  asked. A command declaring it declares `prompts` too, else the program stops; the
   *  catalogue's entry says `handsOver: true`. */
  readonly handsOver?: (value: Shown<O, A>) => ExitCode;
  /** Gain carried for upstream (a command that takes the terminal): some call of the command hands
   *  the terminal, or the person's desktop, to a session and the command declares no `handsOver`.
   *  The catalogue's entry says `terminal: true` for it, as for one that declares `handsOver`. */
  readonly terminal?: true;
}

/** A command as a runner reads it; `R`, the services its run needs. `P` (gain, the preflight's
 *  value) is the value its run expects of the program's preflight: `run` takes it, so a command
 *  expecting `P` stands where one expecting less is asked for, never the other way. `any` by
 *  default, for a runner, which hands the value without reading it. */
export type Command<R = never, P = any> = CommandDef<any, any, any, any, R, P>;

/** Commands under one word: `<program> <group> <command>`. Each command keeps its own input,
 *  codes, `--json` and `--json-schema`; the group is only its parent in the help, the usage spec
 *  and the catalogue. A group called alone writes its help on stderr and is refused.
 *
 *  Gain carried for upstream (groups holding groups): a group holds groups beside its commands,
 *  `<program> <group> <group> <command>`, and a group called alone is refused at any depth.
 *
 *  Gain carried for upstream (the preflight's value): `P`, what every command of the group expects
 *  of the program's preflight, as `Command`'s. */
export interface Group<R = never, P = any> extends Grouping {
  readonly commands: ReadonlyArray<Command<R, P> | Group<R, P>>;
}

export type Services<C> =
  C extends Group<infer R> ? R : C extends CommandDef<any, any, any, any, infer R> ? R : never;

/** The runner's own exit codes, the program's to choose: a tool keeps the codes it documents. */
export interface ProgramExits {
  /** The call is refused: an unknown command, an undeclared argument or option, an input that does not decode. */
  readonly refused: ExitCode;
  /** A defect: what no command declared, a bug. */
  readonly defect: ExitCode;
}

/** Gain carried for upstream (the program's usage flag): the root flag the runner answers with
 *  the usage spec, in place of the library's hidden `--usage-spec`. */
export interface ProgramUsage {
  /** The flag's name without its dashes: `usage` is `--usage`. */
  readonly flag: string;
  /** The option that names the spec's format, without its dashes (`usage-format`); the runner
   *  writes KDL, its one format, and refuses any other. */
  readonly format?: string;
  /** Where the usage spec lists `--json-schema`: on every command (the library's way, the
   *  default), or once at the root as a global flag. */
  readonly jsonSchema?: "every-command" | "program";
  /** Gain carried for upstream (the usage flags' help): what root help and the usage spec say of
   *  the usage flag; the library's sentence without it. */
  readonly help?: string;
  /** Gain carried for upstream (the usage flags' help): what root help and the usage spec say of
   *  the format option; the library's sentence without it. */
  readonly formatHelp?: string;
  /** Gain carried for upstream (the usage flags' help): the format option's default, shown in
   *  root help as Commander shows one (`(default: "kdl")`) and written as its `default` in the
   *  usage spec (`kdl` without it). */
  readonly formatDefault?: string;
  /** Gain carried for upstream (the usage header): the root's `min_usage_version`. */
  readonly minUsageVersion?: string;
  /** Gain carried for upstream (global usage flags): the program's edge answers the usage flag
   *  anywhere in the call, ahead of the runner, so the usage spec declares the usage flag and its
   *  format option `global`. The runner itself still answers the flag only alone. */
  readonly global?: true;
  /** Gain carried for upstream (plain groups): how the usage spec writes a group — as a command
   *  that needs a subcommand (`subcommand-required`, the library's way, the default), or `plain`,
   *  without `subcommand_required`. The runner refuses a group called alone either way. */
  readonly groups?: "subcommand-required" | "plain";
}

/** Gain carried for upstream (the program's guard): a call as the guard reads it, once the
 *  command is located and before anything is decoded. */
export interface GuardedCall {
  /** The located command's full name, its words. */
  readonly words: ReadonlyArray<string>;
  /** The options the call gives before `--`, by their camelCase names (`--dry-run` is `dryRun`,
   *  a command's `-y` is its option's name), each `true`: the program's options, `--json` and
   *  the command's own, declared or not. */
  readonly options: Readonly<Record<string, true>>;
  /** Gain carried for upstream (the program's variables): the program's variables, decoded once
   *  from the runner's `Io` before the guard is asked; `{}` for a free command and when the
   *  program declares none. */
  readonly env: Readonly<Record<string, unknown>>;
}

/** Gain carried for upstream (the program's guard): why the guard refuses a call — the sentence a
 *  person reads (without its newline), the code the call exits with, which may differ from the
 *  program's `refused`, and what the `refused` line says was expected (the runner's own phrase
 *  without it). */
export interface GuardRefusal {
  readonly text: string;
  readonly exit: ExitCode;
  readonly expected?: string;
}

/** Gain carried for upstream (the program's variables): what the program says of a variable
 *  beyond its field — the name of its usage spec `config` prop and the note root help and the
 *  usage spec give for its default (`~/.tool`). A variable it does not list is written under its
 *  name in lower case, with no note. */
interface ProgramVariable {
  readonly prop: string;
  readonly defaultNote?: string;
}

/** Gain carried for upstream (the program's variables): the program's refusal of a variable whose
 *  raw value does not decode — the sentence a person reads (without its newline), the code the
 *  call exits with, and what the `refused` line says was expected. */
interface EnvRefusal {
  readonly text: string;
  readonly exit: ExitCode;
  readonly expected: string;
}

/** Gain carried for upstream (the program's variables): the variables of the environment a
 *  program reads for every command but a free one (`Program.env`). `S` is the struct's contract,
 *  so that `defineProgram` hands its hooks the decoded variables typed. */
export interface ProgramEnv<S extends StructContract = StructContract> {
  /** The variables, as a struct whose fields are named after them; what it does not declare is
   *  dropped. */
  readonly source: Source<S, "strip">;
  /** For each variable, its `config` prop and its default note. */
  readonly variables: Readonly<Record<string, ProgramVariable>>;
  /** Why a variable's raw value does not decode, as the person reads it; `undefined` leaves the
   *  library's text and the program's `refused` code. */
  readonly refusal?: (variable: string, raw: string | undefined) => EnvRefusal | undefined;
}

/** Gain carried for upstream (the program's preflight): a call as the preflight reads it — the
 *  command's words, the options the call gives (as `GuardedCall.options`), the program's
 *  variables as decoded (the very record `GuardedCall.env` holds), the command's decoded input
 *  and its document as read. */
export interface PreflightCall {
  readonly words: ReadonlyArray<string>;
  readonly options: Readonly<Record<string, true>>;
  readonly env: Readonly<Record<string, unknown>>;
  readonly input: Readonly<Record<string, unknown>>;
  readonly document: StdinDocument | undefined;
}

/** A program. Gain carried for upstream (the preflight's value): `P`, the value its preflight
 *  succeeds with, which every command it holds expects at most; `any` by default, for a runner,
 *  which hands the value without reading it. */
export interface Program<R, P = any> {
  readonly name: string;
  readonly version: string;
  /** Gain carried for upstream (the message format): the URL of the format the message lines of
   *  `--json` are written in, each line's `$schema`. */
  readonly messageFormat: string;
  /** Gain carried for upstream (next steps): the steps of an error or an answer as the caller can
   *  run them, asked for every error that has steps, in both modes, and handed to every `run` for
   *  its answer's (`RunContext.nextFor`). As they are without it. */
  readonly nextFor?: NextFor;
  /** Gain carried for upstream (next steps): an error's steps as text, written on stderr after the
   *  error's own without `--json`. Without it, a person reads no step. */
  readonly renderNext?: (steps: ReadonlyArray<NextStep>) => string;
  /** Gain carried for upstream (root help): what the program is, written under the usage line of
   *  root help and as the usage spec's `about`. */
  readonly summary?: string;
  /** Gain carried for upstream (the usage header): the program's licence, the usage spec's
   *  `license`. */
  readonly license?: string;
  /** Gain carried for upstream (the version's short form): the letter that names the version
   *  beside `--version`, declared as `-V, --version`; the call of it alone prints the version.
   *  Only `--version` without it. */
  readonly versionAlias?: string;
  /** Gain carried for upstream (the root's help command): `<program> help [words]` answers the
   *  help of the command or group the words name, as `<words> --help` does, and root help lists
   *  `help [command]` after the commands. A word that names none is refused as an unknown
   *  command. The library refuses the word `help` without it. */
  readonly helpCommand?: true;
  /** Gain carried for upstream (the program's guard): asked once the call's command is located
   *  and before any source is decoded — before the reading of its words, the `prompts` refusal,
   *  the check and run. A refusal is written as its text then a newline without `--json`, as one
   *  `refused` line (`source` "command", `path` the command's words) with it, and the call exits
   *  its code. Never asked for `--help`, `-h` or `--json-schema`, for a group, or for the root's
   *  own options. */
  readonly guard?: (call: GuardedCall) => GuardRefusal | undefined;
  /** Gain carried for upstream (the program's notice): asked on the same call once the guard lets
   *  it through (or there is no guard), before anything is decoded. Its text is written on stderr
   *  before the command runs: as a line without `--json`, as `note` lines with it; never on
   *  stdout. Never asked when the guard refuses, nor for anything the guard is never asked
   *  about. A notice that throws is a defect. */
  readonly notice?: (call: GuardedCall) => string | undefined;
  readonly exits: ProgramExits;
  /** Gain carried for upstream (exit codes in a command's help): a short label per exit code.
   *  When declared, a command's help ends its options with an `Exit codes:` block listing 0 and
   *  every code the command declares (its `exits` and `verdicts`), each with its label; a code
   *  without a label stops the program. Without it, no command's help lists its codes. */
  readonly exitLabels?: Readonly<Record<number, string>>;
  /** Every command, in the order declared; a command of a group carries its `group`. */
  readonly commands: ReadonlyArray<Command<R, P>>;
  /** Gain carried for upstream: the program's usage flag. Without it, `--usage-spec`. */
  readonly usage?: ProgramUsage;
  /** Gain carried for upstream (options for every command): options the call may give wherever
   *  its words stand, decoded once and handed to every `run` as `program`; the usage spec writes
   *  them as global flags. */
  readonly options?: Source<StructContract>;
  /** Gain carried for upstream (a refusal's hint): a line written after a refusal's text without
   *  `--json`, as `Run \`phax --help\` for usage.`; never part of a `refused` line. */
  readonly refusalHint?: string;
  /** Gain carried for upstream (the program's variables): the variables of the environment every
   *  command but a free one reads, decoded once from the runner's `Io` (its defined values only)
   *  once the command is located and before the guard, and
   *  handed to the guard and the notice (`GuardedCall.env`), the preflight and run
   *  (`RunContext.programEnv`). Help, a group alone, the root's options, `--json-schema`, the
   *  version and the usage flag decode none. A value that does not decode refuses the call before
   *  anything else is asked: through `refusal` when it answers one — its text then a newline
   *  without `--json`, one `refused` line (`source` "env", `path` the variable) with it, and its
   *  exit — else with the library's text (`error: env does not decode: <VAR>: <reason>`) and the
   *  program's `refused` code. Root help ends with an `Environment:` block listing them, each
   *  command's help with an `environment:` line, the catalogue's `env` holds them, and the usage
   *  spec writes each as a root `config` prop read only from the environment. */
  readonly env?: ProgramEnv;
  /** Gain carried for upstream (the program's preflight): asked on a located command that is not
   *  free, after its args, flags, stdin and env are
   *  decoded and before the program's notice, the `prompts` refusal, the command's check and run.
   *  It is handed the command's words, the options the call gives, the program's variables as
   *  decoded, the command's decoded input and its document as read. Its `PreflightRefused` is
   *  written as its text then a newline without `--json`, as one `refused` line with its source,
   *  path, expected, text and exit with it, and the call exits its code; nothing after it runs.
   *  Any other failure, or a death, is a defect.
   *
   *  Gain carried for upstream (the preflight's value): the value it succeeds with is handed,
   *  unread and as it is, to the command's run as `RunContext.preflight`. */
  readonly preflight?: (call: PreflightCall) => Effect.Effect<P, PreflightRefused, R>;
  /** Gain carried for upstream (free commands): the full
   *  names, their words, of the commands that decode no program variable and run no preflight;
   *  their run is handed `programEnv` `{}`, and their catalogue entry's `env` holds only their
   *  own variables (null when they read none). */
  readonly envFree?: ReadonlyArray<ReadonlyArray<string>>;
}

/** The process, as data: what the edge hands a runner, so that a runner is proved without one. */
/** A declared error's text form: its sentence, written on stderr, or (gain carried for upstream,
 *  the text a command had reached) the lines a person read on stdout before the command failed,
 *  joined by newlines and written there with one more, then its sentence on stderr. */
export type ErrorText = string | { readonly out: string; readonly err: string };

export interface Io {
  /** The arguments after the executable and the script. */
  readonly argv: ReadonlyArray<string>;
  /** Read only when the command declares `stdin`, and never when `stdinIsTerminal`. */
  readonly stdin: Effect.Effect<string>;
  /** Stdin is a terminal: the runner refuses a call that would read it, instead of waiting. */
  readonly stdinIsTerminal: boolean;
  /** The bytes of a file, or why it could not be read. */
  readonly readFile: (path: string) => Effect.Effect<Uint8Array, string>;
  /** Writes a file, or says why it could not. */
  readonly writeFile: (path: string, bytes: Uint8Array) => Effect.Effect<void, string>;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly terminal: Terminal;
  readonly out: (text: string) => Effect.Effect<void>;
  readonly err: (text: string) => Effect.Effect<void>;
}

/** What a runner library offers: a program run against the process, to its exit code. The
 *  services the commands need are provided at the edge; nothing else exits. */
export interface Runner {
  readonly run: <R>(program: Program<R>, io: Io) => Effect.Effect<ExitCode, never, R>;
}
