import * as Schema from "effect/Schema";
import { firstRefusal } from "../../../schemas/refusal/adapter.js";
import { refusalMessage } from "../../../schemas/refusal/render.js";
import {
  messages,
  Written,
  type ExitCode,
  type Program,
  type RefusalSource,
} from "../contract/index.js";
import type { Outcome } from "./outcome.js";
import { END_OF_OPTIONS, isOption } from "./undeclared.js";

/** The option that answers in JSON, and the one that prints the contracts. */
const JSON_OPTION = "--json";
export const JSON_SCHEMA_OPTION = "--json-schema";
/** The hidden option of the program that prints its usage spec, when the program names no usage
 *  flag of its own (`Program.usage`). */
export const USAGE_SPEC_OPTION = "--usage-spec";
/** The option a command that writes a document is given by the runner. */
export const OUT_OPTION = "--out";

/** The two options the runner owns on every command, by their names without dashes. */
export const RESERVED: ReadonlyArray<string> = ["json", "json-schema"];

/** The words with the runner's two options taken out, and whether each was given. Nothing after
 *  `--` is read: a word there is a positional argument. */
export function takeReserved(words: ReadonlyArray<string>): {
  readonly kept: ReadonlyArray<string>;
  readonly json: boolean;
  readonly schema: boolean;
} {
  const kept: string[] = [];
  let json = false;
  let schema = false;
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index];
    if (word === undefined) break;
    if (word === END_OF_OPTIONS) {
      kept.push(...words.slice(index));
      break;
    }
    if (word === JSON_OPTION) json = true;
    else if (word === JSON_SCHEMA_OPTION) schema = true;
    else kept.push(word);
  }
  return { kept, json, schema };
}

/** How a call asks for `--out`. */
export type Out =
  | { readonly tag: "Absent" }
  /** `--out -`: the document on stdout. */
  | { readonly tag: "Dash" }
  | { readonly tag: "Path"; readonly path: string }
  /** `--out` with nothing to write to: the last word, or followed by an option. */
  | { readonly tag: "Missing"; readonly word: string };

/** `--out`'s value: `-` is the standard output, anything else a path. */
const given = (value: string): Out =>
  value === "-" ? { tag: "Dash" } : { tag: "Path", path: value };

/** The words with `--out` and its value taken out. `--out <path>` and `--out=<path>` name the
 *  file, `-` the standard output; a word after a bare `--out` that is an option (other than `-`)
 *  is not its value. Nothing after `--` is read. */
export function takeOut(words: ReadonlyArray<string>): {
  readonly kept: ReadonlyArray<string>;
  readonly out: Out;
} {
  const kept: string[] = [];
  let out: Out = { tag: "Absent" };
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index];
    if (word === undefined) break;
    if (word === END_OF_OPTIONS) {
      kept.push(...words.slice(index));
      break;
    }
    if (word === OUT_OPTION) {
      const next = words[index + 1];
      if (next === undefined || (isOption(next) && next !== "-")) {
        out = { tag: "Missing", word };
      } else {
        out = given(next);
        index += 1;
      }
    } else if (word.startsWith(`${OUT_OPTION}=`)) {
      const value = word.slice(OUT_OPTION.length + 1);
      out = value === "" ? { tag: "Missing", word } : given(value);
    } else {
      kept.push(word);
    }
  }
  return { kept, out };
}

/** The text without the newline that ends it: a message line carries one text, not its line break. */
const unterminated = (text: string): string => (text.endsWith("\n") ? text.slice(0, -1) : text);

/** What a `refused` line says of the call, besides its text and code. */
export interface Details {
  readonly source: RefusalSource;
  /** Keys as strings, an array's positions as numbers: `["verdicts", 0, "chosen"]`. */
  readonly path: ReadonlyArray<string | number>;
  readonly expected: string;
}

/** `dryRun` as `--dry-run`: an option as the call writes it. */
const optionAs = (field: string): string =>
  `--${field.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

/** Where a decode failed, as the call writes it: an option as written, a positional by its name
 *  (`names[index]`, else `arg0`), a stdin or env key by its field path, and then any nested key. */
export function pathOf(
  source: RefusalSource,
  segments: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }>,
  names: ReadonlyArray<string> = [],
): ReadonlyArray<string | number> {
  const keys = segments.map((segment) => (typeof segment === "object" ? segment.key : segment));
  const [first, ...rest] = keys.map((key) => (typeof key === "number" ? key : String(key)));
  if (first === undefined) return [];
  const head =
    source === "flags"
      ? optionAs(String(first))
      : source === "args"
        ? (names[Number(first)] ?? `arg${first}`)
        : first;
  return [head, ...rest];
}

/** The details of a decode failure, from the first issue Effect reports: Effect 3's
 *  refusal model gives its path and its message. `names` are the positionals'
 *  names, when the source is the arguments. */
export function detailsOf(
  source: RefusalSource,
  failure: unknown,
  names: ReadonlyArray<string> = [],
): Details {
  if (Schema.isSchemaError(failure)) {
    const first = firstRefusal(failure);
    if (first !== undefined) {
      return {
        source,
        path: pathOf(source, first.path, names),
        expected: refusalMessage(first),
      };
    }
  }
  return { source, path: [], expected: "a value the contract accepts" };
}

/** The `refused` line, in the program's message `format`, for a call that ends with this code. */
export function refusedLine(
  format: string,
  details: Details,
  text: string,
  exit: ExitCode,
): string {
  return messages(format).refused({ ...details, text: unterminated(text), exit });
}

/** The `defect` line, in the program's message `format`, for a defect with this text. */
export function defectLine(format: string, text: string, exit: ExitCode): string {
  return messages(format).defect({ text: unterminated(text), exit });
}

const isWritten = Schema.is(Written);

const isWrittenList = (value: unknown): value is ReadonlyArray<Written> =>
  Array.isArray(value) && value.every((each) => isWritten(each));

/** The line a failed run is written as under `--json`, in the program's message format: an `error`
 *  line for a declared error, with its steps and with its `written` field lifted out of `fields`,
 *  else a `defect` line. Fields JSON cannot encode (a bigint, a cycle) are a defect, with the
 *  program's defect code. */
export function outcomeLine(
  program: Program<unknown>,
  outcome: Outcome,
): { readonly line: string; readonly code: ExitCode } {
  const format = program.messageFormat;
  const defect = program.exits.defect;
  const declared = outcome.declared;
  if (declared === undefined) {
    return { line: defectLine(format, outcome.text, outcome.code), code: outcome.code };
  }
  const { written, ...fields } = declared.fields;
  if (written !== undefined && !isWrittenList(written)) {
    return {
      line: defectLine(
        format,
        `defect: ${declared.tag} has a field written that is not an array of written-file records`,
        defect,
      ),
      code: defect,
    };
  }
  try {
    return {
      line: messages(format).error({
        error: declared.tag,
        exit: outcome.code,
        fields,
        next: declared.next,
        written: written ?? [],
      }),
      code: outcome.code,
    };
  } catch (cause) {
    return {
      line: defectLine(
        format,
        `defect: ${declared.tag} has fields JSON cannot encode: ${cause instanceof Error ? cause.message : String(cause)}`,
        defect,
      ),
      code: defect,
    };
  }
}

/** The lines `notes` says, one `note` line each in the program's message `format`; nothing for an
 *  empty text. */
export function noteLines(format: string, notes: string): string {
  if (notes === "") return "";
  return unterminated(notes).split("\n").map(messages(format).note).join("");
}
