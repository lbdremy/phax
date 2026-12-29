// The library's own `any`s, kept: commands and groups of any services are taken together, and
// their services inferred (`Services`), which no `unknown` admits under their variance.
/* oxlint-disable typescript/no-explicit-any */
import { Data } from "effect";
import * as Schema from "effect/Schema";
import type { Effect } from "effect";
import type { NextStep } from "../../../schemas/nextStep.js";
import type {
  AnswerState,
  AnswersWithoutSteps,
  AnswersWithSteps,
  Command,
  CommandDef,
  Document,
  ExitCode,
  Group,
  GuardedCall,
  GuardRefusal,
  Grouping,
  Inputs,
  NextFor,
  OutputRequired,
  PreflightCall,
  Program,
  ProgramEnv,
  ProgramExits,
  ProgramUsage,
  Services,
  Source,
  StructContract,
  Tagged,
  Undeclared,
} from "./command.js";
import type { RefusalSource } from "./messages.js";
import type { Written } from "./written.js";

/** Gain carried for upstream (a document's check): why a command's `check` refuses the call —
 *  where the refusal was found (`source`), the path in it (`path`), what was expected there
 *  (`expected`), and the sentence a person reads (`text`, without its newline). The runner writes
 *  it as a `refused` line under `--json` and as its text without, and exits the `refused` code. */
export class Refused extends Data.TaggedError("Refused")<{
  readonly source: RefusalSource;
  /** Keys as strings, an array's positions as numbers: `["verdicts", 0, "chosen"]`. */
  readonly path: ReadonlyArray<string | number>;
  readonly expected: string;
  readonly text: string;
}> {}

/** Gain carried for upstream (the program's preflight): why the program's preflight refuses a call — where the refusal was found (`source`), the path
 *  in it (`path`, a variable's name for `env`), what was expected there, the sentence a person
 *  reads (`text`, without its newline) and the code the call exits with (`exit`), which may differ
 *  from the program's `refused`. Written as `Refused` is, with its own code. */
export class PreflightRefused extends Data.TaggedError("PreflightRefused")<{
  readonly source: RefusalSource;
  readonly path: ReadonlyArray<string | number>;
  readonly expected: string;
  readonly text: string;
  readonly exit: ExitCode;
}> {}

/** What a `stdin` source binds to a flag: its name without dashes, and whether the document is
 *  required (it is not, unless said so). */
export interface Binding<
  F extends string | undefined = string | undefined,
  Q extends boolean = boolean,
> {
  readonly flag?: F;
  readonly required?: Q;
  /** Gain carried for upstream (a text stdin document): the document is text, handed to the
   *  contract as read. See `Source.text`. */
  readonly text?: true;
  /** Gain carried for upstream (a required stdin-flag value): the flag takes `<file|->`, spaced
   *  or attached. See `Source.valueRequired`. */
  readonly valueRequired?: true;
}

function source<
  S extends Schema.Top,
  U extends Undeclared,
  F extends string | undefined,
  Q extends boolean,
>(contract: S, undeclared: U, binding: Binding<F, Q> | undefined): Source<S, U, F, Q> {
  const flag = binding?.flag;
  const bound: Source<S, U, F, Q> =
    flag === undefined
      ? { contract, undeclared }
      : {
          contract,
          undeclared,
          flag,
          required: (binding?.required ?? false) as Q,
        };
  // The gains' keys are present only when declared, so a library source stays as it was.
  return {
    ...bound,
    ...(binding?.text === true ? { text: true as const } : {}),
    ...(flag !== undefined && binding?.valueRequired === true
      ? { valueRequired: true as const }
      : {}),
  };
}

/** An argument, an option or a key the contract does not declare fails the decode. */
export function reject<
  S extends Schema.Top,
  const F extends string | undefined = undefined,
  const Q extends boolean = false,
>(contract: S, binding?: Binding<F, Q>): Source<S, "reject", F, Q> {
  return source(contract, "reject", binding);
}

/** What the contract does not declare is dropped. */
export function strip<
  S extends Schema.Top,
  const F extends string | undefined = undefined,
  const Q extends boolean = false,
>(contract: S, binding?: Binding<F, Q>): Source<S, "strip", F, Q> {
  return source(contract, "strip", binding);
}

/** Gain carried for upstream (the preflight's value): `defineCommand` for commands whose run reads
 *  the program's preflight value as a `P` (`RunContext.preflight`). Curried, so that `P` is fixed
 *  once and everything else is still inferred from the definition. Reached as
 *  `defineCommand.expecting<P>()`, so that the library's names stay its own. */
function expecting<P>(): <
  const I extends Inputs,
  A,
  E extends Tagged = never,
  O extends Source<Schema.Top> | undefined = undefined,
  R = never,
>(
  definition: CommandDef<I, A, E, O, R, P> & OutputRequired<O, A>,
) => Command<R, P> {
  return (definition) => definition;
}

/** A command, as written: its input, output, codes, run and views.
 *
 *  Gains carried for upstream (the run and session commands): `retiredOptions`, each option the
 *  command once took with the sentence the runner refuses it with; and `handsOver`, the exit of
 *  the process the command handed the terminal to, which the runner exits with without `--json`
 *  (a command declaring it declares `prompts`).
 *
 *  Gain carried for upstream (the preflight's value): a command defined so expects nothing of the
 *  program's preflight (its `P` is `unknown`). `defineCommand.expecting<P>()` answers this very
 *  function with `P` fixed, for a command whose run reads the preflight's value as a `P`:
 *  `const defineHomeCommand = defineCommand.expecting<Home>();`. A program holding such a command
 *  declares a preflight that succeeds with a `P`, else `defineProgram` refuses it by its types. */
export const defineCommand = Object.assign(expecting<unknown>(), { expecting });

/** Commands under one word, `<program> <group> <command>`: the group's summary is what the
 *  program's help says of the word.
 *
 *  Gain carried for upstream (groups holding groups): a group holds groups beside its commands,
 *  in the order declared.
 *
 *  Gain carried for upstream (a group's long help and examples): `help` and `examples`, shown in
 *  the group's help before its commands and written as its `long_help` and `example` nodes.
 *
 *  Gain carried for upstream (a group's retired words): `retired`, each word with the sentence
 *  that names its replacement, which the runner refuses the word with.
 *
 *  Gain carried for upstream (the preflight's value): the group expects of the program's preflight
 *  what all its commands expect together (`Expected`). */
export function defineGroup<const C extends ReadonlyArray<Command<any> | Group<any>>>(group: {
  readonly name: string;
  readonly summary: string;
  readonly help?: string;
  readonly examples?: ReadonlyArray<string>;
  readonly retired?: Readonly<Record<string, string>>;
  readonly commands: C;
}): Group<Services<C[number]>, Expected<C[number]>> {
  return group;
}

/** Gain carried for upstream (the preflight's value): what an entry, a command or a group,
 *  expects of the program's preflight; for a union of entries, what they expect together, the
 *  intersection of each one's (`unknown` when none expects anything). The function types put each
 *  in an argument's place, so that the inference over their union answers the intersection. */
type Expected<C> = (
  C extends Group<any, infer P>
    ? (handed: P) => void
    : C extends CommandDef<any, any, any, any, any, infer P>
      ? (handed: P) => void
      : never
) extends (handed: infer Q) => void
  ? Q
  : never;

/** Gain carried for upstream (the preflight's value): `unknown` when the program's preflight value
 *  `P` is what every command `C` expects of it, else the key that names the refusal. A program
 *  without a preflight answers `undefined`, which a command expecting a value does not take. */
type Handed<C, P> = [P] extends [Expected<C>]
  ? unknown
  : {
      readonly preflight: "a command expects a value of the program's preflight that it does not answer";
    };

const isGroup = (entry: Command<any> | Group<any>): entry is Group<any> => "commands" in entry;

/** Each command of `entries`, in the order declared, a command of a group carrying its grouping:
 *  the group's name and summary, and the group it stands in when it is nested. */
function flatten(
  entries: ReadonlyArray<Command<any> | Group<any>>,
  parent: Grouping | undefined,
): ReadonlyArray<Command<any>> {
  return entries.flatMap((entry): ReadonlyArray<Command<any>> => {
    if (!isGroup(entry)) {
      return parent === undefined ? [entry] : [{ ...entry, group: parent }];
    }
    // The gains' keys are present only when declared, so a library grouping stays as it was.
    const grouping: Grouping = {
      name: entry.name,
      summary: entry.summary,
      ...(entry.help === undefined ? {} : { help: entry.help }),
      ...(entry.examples === undefined ? {} : { examples: entry.examples }),
      ...(entry.retired === undefined ? {} : { retired: entry.retired }),
      ...(parent === undefined ? {} : { parent }),
    };
    return flatten(entry.commands, grouping);
  });
}

/** Gain carried for upstream (the program's variables): the program's variables as its hooks read
 *  them, the decoded type of its `env` struct when the struct says one, else any record. */
type VariablesOf<S extends StructContract> = unknown extends S["Type"]
  ? Readonly<Record<string, unknown>>
  : Readonly<Record<string, unknown>> & S["Type"];

/** A program: its commands and groups, in the order declared. A group's commands are listed
 *  where the group stands, each carrying its group; a nested group's, its chain of groups.
 *
 *  Gain carried for upstream (the program's variables): `S`, the contract of `env`'s struct, types
 *  the variables the guard, the notice and the preflight are handed.
 *
 *  Gain carried for upstream (the preflight's value): `P`, the value the preflight succeeds with
 *  (`undefined` without a preflight), which the runner hands each command's run. The program is
 *  refused by its types, on its `preflight` key, when one of its commands expects a value `P` is
 *  not (`defineCommand.expecting`). */
export function defineProgram<
  const C extends ReadonlyArray<Command<any> | Group<any>>,
  S extends StructContract = StructContract,
  P = undefined,
>(program: ProgramDeclared<C, S, P> & Handed<C[number], P>): Program<Services<C[number]>, P> {
  // The hooks read the variables as `env`'s struct decodes them, which is the very record the
  // runner hands them: they are the program's hooks as declared.
  const declared = program as Program<Services<C[number]>, P>;
  // A program of commands alone is answered as it is given.
  if (!program.commands.some(isGroup)) return declared;
  return { ...declared, commands: flatten(program.commands, undefined) };
}

/** A program as `defineProgram` is handed it, its hooks reading the variables typed by `S`. */
interface ProgramDeclared<
  C extends ReadonlyArray<Command<any> | Group<any>>,
  S extends StructContract,
  P,
> {
  readonly name: string;
  readonly version: string;
  /** Gain (the message format): the `$schema` of every message line. */
  readonly messageFormat: string;
  /** Gain (next steps): the steps of an error or an answer as the caller can run them. */
  readonly nextFor?: NextFor;
  /** Gain (next steps): an error's steps as text, without `--json`. */
  readonly renderNext?: (steps: ReadonlyArray<NextStep>) => string;
  /** Gain (root help): the program's summary, under root help's usage line and as `about`. */
  readonly summary?: string;
  /** Gain (the usage header): the program's licence. */
  readonly license?: string;
  /** Gain (the version's short form): `V` declares `-V, --version`. */
  readonly versionAlias?: string;
  /** Gain (the root's help command): `help [command]`. */
  readonly helpCommand?: true;
  /** Gain (the program's guard): asked on the located command before its sources are decoded. */
  readonly guard?: (
    call: GuardedCall & { readonly env: VariablesOf<S> },
  ) => GuardRefusal | undefined;
  /** Gain (the program's notice): one stderr text once the program's preflight holds. */
  readonly notice?: (call: GuardedCall & { readonly env: VariablesOf<S> }) => string | undefined;
  readonly exits: ProgramExits;
  /** Gain (exit codes in a command's help): a short label per exit code. */
  readonly exitLabels?: Readonly<Record<number, string>>;
  readonly commands: C;
  readonly usage?: ProgramUsage;
  readonly options?: Source<StructContract>;
  readonly refusalHint?: string;
  /** Gain (the program's variables): decoded once from the `Io`, before the guard. */
  readonly env?: ProgramEnv<S>;
  /** Gain (the program's preflight): after the command's sources, before the notice; what it
   *  succeeds with is each command's `RunContext.preflight`. */
  readonly preflight?: (
    call: PreflightCall & { readonly env: VariablesOf<S> },
  ) => Effect.Effect<P, PreflightRefused, Services<C[number]>>;
  /** Gain (free commands): the commands that decode no program variable. */
  readonly envFree?: ReadonlyArray<ReadonlyArray<string>>;
}

/** Gain carried for upstream (next steps): the `next` entry of an error from which no command
 *  follows. Declared, it says that the error was looked at; an absent entry says that nobody has. */
export const noSteps = (): ReadonlyArray<NextStep> => [];

/** Gain carried for upstream (answer states): the states a command's answers can end in, each with
 *  the one builder of its steps, in the order an answer in several states lists them. */
export function withSteps<const S extends readonly [AnswerState, ...AnswerState[]]>(
  states: S,
): AnswersWithSteps<S> {
  const builders = new Map<string, AnswerState[1]>(states);
  return {
    kind: "with-steps",
    ids: states.map(([id]) => id),
    builderOf: (id) => builders.get(id),
    steps: (calls, nextFor) => {
      const inputs = new Map<string, unknown>(
        Object.entries(calls).filter(([, input]) => input !== undefined),
      );
      const undeclared = [...inputs.keys()].filter((id) => !builders.has(id));
      if (undeclared.length > 0) {
        throw new Error(`the command declares no answer state ${undeclared.join(", ")}`);
      }
      return nextFor(
        states.flatMap(([id, build]) => (inputs.has(id) ? build(inputs.get(id)) : [])),
      );
    },
  };
}

/** Gain carried for upstream (answer states): a command whose answers suggest nothing, and why, in
 *  one sentence. An empty reason is a mistake in the definition: it stops the program. */
export function withoutSteps(reason: string): AnswersWithoutSteps {
  if (reason.trim() === "") throw new Error("withoutSteps takes a sentence that says why");
  return { kind: "without-steps", reason };
}

/** The document a command answers: its bytes, its format (its `$schema` URL, none unless said)
 *  and the files written beside it (none unless said). */
export function document(
  bytes: Uint8Array | string,
  options: {
    readonly format?: string | null;
    readonly written?: ReadonlyArray<Written>;
  } = {},
): Document {
  return {
    bytes,
    format: options.format ?? null,
    written: options.written ?? [],
  };
}

/** The output contract of a command that answers a document of a format that names itself: an
 *  object whose `$schema` is required. Spread `DocumentOutput.fields` into a `Schema.Struct` to
 *  say the rest. */
export const DocumentOutput: Schema.Struct<{
  readonly $schema: typeof Schema.String;
}> = Schema.Struct({ $schema: Schema.String }).annotate({
  description: "A document of the format its $schema names.",
});
