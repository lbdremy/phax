// The `message-line` document: one line a command writes on stderr under
// `--json`. One union told apart by `kind`: a note, a file written, a declared
// error, a refused call or a defect. Born with `$schema`, the first key of
// every line; every key is required and any other key is refused. Imports only
// effect, ./schemaUrl.js and ./nextStep.js, so the schemas package can carry it.
import { Schema } from "effect";
import { NextStep } from "./nextStep.js";
import { schemaUrlField } from "./schemaUrl.js";

const $schema = schemaUrlField("message-line");

const ExitCode = Schema.Int.annotate({ description: "The exit code of the call." });

/** A file the command wrote: where, in which format (null when it has none), and its digest. */
const writtenFields = {
  path: Schema.String,
  format: Schema.NullOr(Schema.String),
  digest: Schema.String,
};

/** A `message-line` document: one of the five lines, its keys in the order phax writes them. */
export const MessageLineFileSchema = Schema.Union([
  Schema.Struct({ $schema, kind: Schema.Literal("note"), text: Schema.String }),
  Schema.Struct({ $schema, kind: Schema.Literal("written"), ...writtenFields }),
  Schema.Struct({
    $schema,
    kind: Schema.Literal("error"),
    error: Schema.String.annotate({ description: "The tag of the declared error." }),
    exit: ExitCode,
    fields: Schema.Record(Schema.String, Schema.Unknown).annotate({
      description: "The error's own fields, as the command's catalogue entry declares them.",
    }),
    next: Schema.Array(NextStep).annotate({
      description: "The commands that follow from the error, in order; empty when none does.",
    }),
    written: Schema.Array(Schema.Struct(writtenFields)).annotate({
      description: "The files the command wrote before it failed.",
    }),
  }),
  Schema.Struct({
    $schema,
    kind: Schema.Literal("refused"),
    source: Schema.Literals(["args", "flags", "env", "stdin", "command"]).annotate({
      description: "Where the refusal was found.",
    }),
    path: Schema.Array(Schema.Union([Schema.String, Schema.Int])),
    expected: Schema.String,
    text: Schema.String,
    exit: ExitCode,
  }),
  Schema.Struct({
    $schema,
    kind: Schema.Literal("defect"),
    text: Schema.String,
    exit: ExitCode,
  }),
]);

export type MessageLineFile = Schema.Schema.Type<typeof MessageLineFileSchema>;

export const decodeMessageLineFile = Schema.decodeUnknownResult(MessageLineFileSchema, {
  onExcessProperty: "error",
  reportInput: true,
});
