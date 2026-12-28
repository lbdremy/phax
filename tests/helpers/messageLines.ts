// The message lines a command writes on stderr under `--json`, read the way a caller reads them:
// each line starts with `$schema` and decodes as the message-line format. The one place a test
// names that format, so that no test repeats its URL.
import { Result } from "effect";
import { decodeMessageLineFile } from "../../src/schemas/messageLine.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";

/** The `messageFormat` of a test's program, the one phaxProgram declares. */
export const MESSAGE_FORMAT = currentSchemaUrl("message-line");

type MessageLine = Readonly<Record<string, unknown>>;

function messageLine(text: string): MessageLine {
  const parsed: unknown = JSON.parse(text);
  const decoded = decodeMessageLineFile(parsed);
  if (Result.isFailure(decoded)) {
    throw new Error(`not a message line: ${text}\n${decoded.failure.message}`);
  }
  const { $schema, ...rest } = decoded.success;
  if (Object.keys(Object(parsed))[0] !== "$schema" || $schema !== MESSAGE_FORMAT) {
    throw new Error(`a message line should start with "$schema":"${MESSAGE_FORMAT}": ${text}`);
  }
  return rest;
}

/** Every line of stderr, given whole or as its writes, each checked to start with `$schema` and to
 *  decode, then answered without it. Throws on any other line. */
export function messageLines(stderr: string | ReadonlyArray<string>): ReadonlyArray<MessageLine> {
  return (typeof stderr === "string" ? stderr : stderr.join(""))
    .split("\n")
    .filter((text) => text !== "")
    .map(messageLine);
}
