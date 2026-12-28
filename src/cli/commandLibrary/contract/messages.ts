import type { NextStep } from "../../../schemas/nextStep.js";
import type { Written } from "./written.js";

/** The dialect every schema of the catalogue is written in. */
export const DIALECT = "https://json-schema.org/draft/2020-12/schema";

/** A JSON Schema, as the catalogue carries it. */
export type JsonSchema = Readonly<Record<string, unknown>>;

/** The encoded form of an output as stdout carries it: two-space indented, a newline after, the
 *  top-level `$schema` key first when there is one. The one place that lays it out. */
export function encodedText(encoded: unknown): string {
  const first =
    typeof encoded === "object" &&
    encoded !== null &&
    !Array.isArray(encoded) &&
    Object.hasOwn(encoded, "$schema")
      ? { $schema: Reflect.get(encoded, "$schema"), ...encoded }
      : encoded;
  return `${JSON.stringify(first, null, 2) ?? ""}\n`;
}

/** Where a refusal was found. `command` is a call that names no command, or a word the runner
 *  answers alone. */
export type RefusalSource = "args" | "flags" | "env" | "stdin" | "command";

/** The five message lines of `--json`, one compact JSON object and its newline each, the keys in
 *  this order. Each starts with `$schema`, the URL of the program's message format
 *  (`Program.messageFormat`). Their shapes are published once, under `messages` in the catalogue. */
export function messages(format: string) {
  const compact = (value: Readonly<Record<string, unknown>>): string =>
    `${JSON.stringify({ $schema: format, ...value })}\n`;
  return {
    /** A note for the person reading, beside the output. */
    note: (text: string): string => compact({ kind: "note", text }),
    /** A file the command wrote. */
    written: (record: Written): string =>
      compact({
        kind: "written",
        path: record.path,
        format: record.format,
        digest: record.digest,
      }),
    /** A declared error: its tag, its code, its fields, the steps that follow from it, and the
     *  files it wrote before failing. */
    error: (line: {
      readonly error: string;
      readonly exit: number;
      readonly fields: Readonly<Record<string, unknown>>;
      readonly next: ReadonlyArray<NextStep>;
      readonly written: ReadonlyArray<Written>;
    }): string =>
      compact({
        kind: "error",
        error: line.error,
        exit: line.exit,
        fields: line.fields,
        next: line.next.map((step) => ({
          argv: step.argv,
          why: step.why,
          approval: step.approval,
        })),
        written: line.written.map((record) => ({
          path: record.path,
          format: record.format,
          digest: record.digest,
        })),
      }),
    /** A call the runner would not run. `text` is what the text form writes, without its newline. */
    refused: (line: {
      readonly source: RefusalSource;
      readonly path: ReadonlyArray<string | number>;
      readonly expected: string;
      readonly text: string;
      readonly exit: number;
    }): string =>
      compact({
        kind: "refused",
        source: line.source,
        path: line.path,
        expected: line.expected,
        text: line.text,
        exit: line.exit,
      }),
    /** What no command declared: a bug. `text` is what the text form writes, without its newline. */
    defect: (line: { readonly text: string; readonly exit: number }): string =>
      compact({ kind: "defect", text: line.text, exit: line.exit }),
  } as const;
}

const object = (
  properties: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> => ({
  $schema: DIALECT,
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const kind = (name: string) => ({ const: name });
const string = { type: "string" } as const;
const integer = { type: "integer" } as const;
const record = {
  type: "object",
  properties: {
    path: string,
    format: { type: ["string", "null"] },
    digest: string,
  },
  required: ["path", "format", "digest"],
  additionalProperties: false,
} as const;

/** The shapes of the five message lines of a program's message format, by kind, as JSON Schema
 *  2020-12. An error's steps name `#/$defs/NextStep`, which the catalogue holds at its root. */
export function messageSchemas(format: string): Readonly<Record<string, JsonSchema>> {
  const $schema = { const: format };
  return {
    note: object({ $schema, kind: kind("note"), text: string }),
    written: object({
      $schema,
      kind: kind("written"),
      path: string,
      format: { type: ["string", "null"] },
      digest: string,
    }),
    error: object({
      $schema,
      kind: kind("error"),
      error: string,
      exit: integer,
      fields: { type: "object" },
      next: { type: "array", items: { $ref: "#/$defs/NextStep" } },
      written: { type: "array", items: record },
    }),
    refused: object({
      $schema,
      kind: kind("refused"),
      source: { enum: ["args", "flags", "env", "stdin", "command"] },
      path: { type: "array", items: { type: ["string", "integer"] } },
      expected: string,
      text: string,
      exit: integer,
    }),
    defect: object({ $schema, kind: kind("defect"), text: string, exit: integer }),
  };
}
