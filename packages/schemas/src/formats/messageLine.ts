// The message line: one line a command writes on stderr under `--json`. Born
// with `$schema`: no pre-schema shape, no frozen release, and a line without
// `$schema` is unreadable. It refuses a key it does not name. The current
// shape, named by `CURRENT_SHAPES`, is phax's own file schema and decoder.
import {
  MessageLineFileSchema,
  decodeMessageLineFile,
  type MessageLineFile,
} from "../../../../src/schemas/messageLine.js";
import { CURRENT_SHAPES } from "../generated/index.js";
import type { ParsedShape } from "../parsed.js";
import { defineFormat, type CurrentShapeName } from "../shapes.js";

export type MessageLineShapes = {
  [K in CurrentShapeName<"message-line">]: MessageLineFile;
};

/** The id of every message line shape the package reads. */
export type MessageLineShape = keyof MessageLineShapes;

export const messageLineFormat = defineFormat<MessageLineShapes>({
  id: "message-line",
  label: "message line",
  preSchema: null,
  releases: [],
  current: {
    name: CURRENT_SHAPES["message-line"],
    shape: { schema: MessageLineFileSchema, decode: decodeMessageLineFile },
  },
});

/** Reads one parsed line of a command's stderr under `--json`. Never throws. */
export const parseMessageLine: (input: unknown) => ParsedShape<MessageLineShapes> =
  messageLineFormat.parse;

type WithoutSchema<T> = T extends unknown ? Omit<T, "$schema"> : never;

/** The latest message line: phax's in-memory value, with no `$schema`, still told apart by `kind`. */
export type LatestMessageLine = WithoutSchema<MessageLineFile>;

/** Upgrades a parsed message line in memory: drops `$schema`. */
export function toLatestMessageLine(value: MessageLineFile): LatestMessageLine {
  const { $schema: _schema, ...line } = value;
  return line;
}
