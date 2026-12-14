// The text edit `phax schema upgrade` makes to a configuration layer written in the 0.47 shape:
// its top-level `$schema` and `version` members go, and `"$schema": "<url>"` comes first. Every
// other byte of the file is kept, so a person's layout, order and spacing survive the upgrade.
// Pure: a small scanner of our own over a text JSON.parse has already accepted.
import { Result } from "effect";

/** A layer's text that is not a single top-level JSON object. */
interface StampLayerTextError {
  readonly _tag: "StampLayerTextError";
  readonly message: string;
}

/** One top-level member, by offsets into the text. */
interface Member {
  readonly key: string;
  /** The offset of the key's opening quote. */
  readonly start: number;
  /** The offset just after the value. */
  readonly valueEnd: number;
}

/** The top-level object: its braces' offsets and its members in order. */
interface ScannedObject {
  readonly open: number;
  readonly close: number;
  readonly members: readonly Member[];
}

/** The members `stampLayerText` removes. */
const STAMP_KEYS: ReadonlySet<string> = new Set(["$schema", "version"]);

function refusal(message: string): StampLayerTextError {
  return { _tag: "StampLayerTextError", message };
}

function isWhitespace(char: string | undefined): boolean {
  return char === " " || char === "\t" || char === "\n" || char === "\r";
}

function skipWhitespace(text: string, from: number): number {
  let at = from;
  while (at < text.length && isWhitespace(text[at])) at += 1;
  return at;
}

/** The offset just after the string whose opening quote is at `from`. */
function stringEnd(text: string, from: number): number {
  let at = from + 1;
  while (at < text.length && text[at] !== '"') at += text[at] === "\\" ? 2 : 1;
  return at + 1;
}

/** The offset just after the JSON value starting at `from`. */
function valueEnd(text: string, from: number): number {
  const first = text[from];
  if (first === '"') return stringEnd(text, from);
  if (first === "{" || first === "[") {
    let depth = 0;
    let at = from;
    while (at < text.length) {
      const char = text[at];
      if (char === '"') {
        at = stringEnd(text, at);
        continue;
      }
      if (char === "{" || char === "[") depth += 1;
      if (char === "}" || char === "]") {
        depth -= 1;
        if (depth === 0) return at + 1;
      }
      at += 1;
    }
    return at;
  }
  let at = from;
  while (at < text.length && !isWhitespace(text[at]) && !",}]".includes(text[at] ?? "")) at += 1;
  return at;
}

/** The decoded key of the string token `token`. */
function decodedKey(token: string): string {
  const key: unknown = JSON.parse(token);
  return typeof key === "string" ? key : token;
}

/** The top-level object of `text`, which JSON.parse has accepted as an object. */
function scanObject(text: string): Result.Result<ScannedObject, StampLayerTextError> {
  const open = skipWhitespace(text, 0);
  if (text[open] !== "{") return Result.fail(refusal("the text holds no JSON object"));
  const members: Member[] = [];
  let at = skipWhitespace(text, open + 1);
  if (text[at] === "}") return Result.succeed({ open, close: at, members });
  while (at < text.length) {
    if (text[at] !== '"')
      return Result.fail(refusal(`a member's key is expected at ${String(at)}`));
    const start = at;
    const keyEnd = stringEnd(text, at);
    at = skipWhitespace(text, keyEnd);
    if (text[at] !== ":") return Result.fail(refusal(`a colon is expected at ${String(at)}`));
    const end = valueEnd(text, skipWhitespace(text, at + 1));
    members.push({ key: decodedKey(text.slice(start, keyEnd)), start, valueEnd: end });
    at = skipWhitespace(text, end);
    if (text[at] === "}") return Result.succeed({ open, close: at, members });
    if (text[at] !== ",")
      return Result.fail(refusal(`a comma or a brace is expected at ${String(at)}`));
    at = skipWhitespace(text, at + 1);
  }
  return Result.fail(refusal("the object is not closed"));
}

/** The offset where the whitespace before `at` starts, back over spaces and tabs and then one
 *  line break, when there is one. */
function leadingWhitespaceStart(text: string, at: number): number {
  let start = at;
  while (start > 0 && (text[start - 1] === " " || text[start - 1] === "\t")) start -= 1;
  if (text[start - 1] === "\n") {
    start -= 1;
    if (text[start - 1] === "\r") start -= 1;
  }
  return start;
}

/** `text` without the spans `[start, end)`, which are sorted and do not overlap. */
function withoutSpans(text: string, spans: ReadonlyArray<readonly [number, number]>): string {
  let out = "";
  let at = 0;
  for (const [start, end] of spans) {
    out += text.slice(at, start);
    at = end;
  }
  return out + text.slice(at);
}

/** `text` without its top-level `$schema` and `version` members and their separators. */
function withoutStampMembers(text: string, object: ScannedObject): string {
  const { members } = object;
  const lastKept = members.findLastIndex((member) => !STAMP_KEYS.has(member.key));
  if (lastKept === -1) return text.slice(0, object.open + 1) + text.slice(object.close);
  const spans: Array<readonly [number, number]> = [];
  members.forEach((member, index) => {
    if (index >= lastKept || !STAMP_KEYS.has(member.key)) return;
    // A member followed by another: its comma goes with it.
    const comma = text.indexOf(",", member.valueEnd);
    spans.push([leadingWhitespaceStart(text, member.start), comma + 1]);
  });
  const trailing = members.at(-1);
  if (trailing !== undefined && lastKept < members.length - 1) {
    // The removed members after the last kept one: the comma before them goes with them.
    spans.push([members[lastKept]?.valueEnd ?? object.close, trailing.valueEnd]);
  }
  return withoutSpans(text, spans);
}

/** `text`, its top-level object holding no `$schema`, with `"$schema": <url>` as its first member. */
function withStampFirst(text: string, object: ScannedObject, schemaUrl: string): string {
  const stamp = `"$schema": ${JSON.stringify(schemaUrl)}`;
  const first = object.members[0];
  if (first === undefined) {
    return `${text.slice(0, object.open)}{ ${stamp} }${text.slice(object.close + 1)}`;
  }
  let lineStart = first.start;
  while (lineStart > 0 && (text[lineStart - 1] === " " || text[lineStart - 1] === "\t")) {
    lineStart -= 1;
  }
  if (text[lineStart - 1] === "\n") {
    // The first member on its own line: the stamp takes its indentation and line end.
    const indentation = text.slice(lineStart, first.start);
    const lineEnd = text[lineStart - 2] === "\r" ? "\r\n" : "\n";
    return `${text.slice(0, lineStart)}${indentation}${stamp},${lineEnd}${text.slice(lineStart)}`;
  }
  const afterOpen = object.open + 1;
  const separator = isWhitespace(text[afterOpen]) ? "" : " ";
  return `${text.slice(0, afterOpen)} ${stamp},${separator}${text.slice(afterOpen)}`;
}

/**
 * `text`, a configuration layer, stamped with `schemaUrl`: its top-level `$schema` and `version`
 * members are removed with their separator (the comma after them, or the comma before them when
 * they come last) and the whitespace before them back to the previous line break, and
 * `"$schema": "<schemaUrl>"` is inserted first. A first member on its own line gives the stamp its
 * indentation and line end; an object on one line reads `{ "$schema": "<url>", …`, and an object
 * left empty `{ "$schema": "<url>" }`. Every other byte is kept, nested `$schema` and `version`
 * keys included. Stamping a stamped text again changes nothing. Fails, never throws, when `text`
 * is not a single top-level JSON object.
 */
export function stampLayerText(
  text: string,
  schemaUrl: string,
): Result.Result<string, StampLayerTextError> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return Result.fail(refusal(`the text is not JSON: ${String(error)}`));
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return Result.fail(refusal("the text holds no JSON object"));
  }
  const scanned = scanObject(text);
  if (Result.isFailure(scanned)) return Result.fail(scanned.failure);
  const unstamped = withoutStampMembers(text, scanned.success);
  const rescanned = scanObject(unstamped);
  if (Result.isFailure(rescanned)) return Result.fail(rescanned.failure);
  return Result.succeed(withStampFirst(unstamped, rescanned.success, schemaUrl));
}
