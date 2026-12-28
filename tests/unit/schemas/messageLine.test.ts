import { Result, Schema } from "effect";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decodeMessageLineFile } from "../../../src/schemas/messageLine.js";
import { firstRefusal } from "../../../src/schemas/refusal/adapter.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";

const $schema = schemaUrl("message-line", "0.53.0");
const record = { path: "out.json", format: null, digest: "sha256:ab" };
const step = { argv: ["phax", "ls"], why: "List the runs.", approval: "none" };
const error = {
  $schema,
  kind: "error",
  error: "RunNotFoundError",
  exit: 1,
  fields: { message: "no such run" },
  next: [step],
  written: [record],
};

const LINES: ReadonlyArray<Readonly<Record<string, unknown>>> = [
  { $schema, kind: "note", text: "hello" },
  { $schema, kind: "written", ...record },
  error,
  {
    $schema,
    kind: "refused",
    source: "flags",
    path: ["plan", 0],
    expected: "a path",
    text: "error: expected a path",
    exit: 2,
  },
  { $schema, kind: "defect", text: "boom", exit: 70 },
];

/** The path of the first refusal; fails unless the decoder answers a typed SchemaError. */
function refusedAt(input: unknown): ReadonlyArray<PropertyKey> | undefined {
  const decoded = decodeMessageLineFile(input);
  if (Result.isSuccess(decoded)) throw new Error(`accepted ${JSON.stringify(input)}`);
  expect(decoded.failure).toBeInstanceOf(Schema.SchemaError);
  return firstRefusal(decoded.failure)?.path;
}

describe("the message-line format", () => {
  it.each(LINES.map((line) => [line["kind"], line] as const))(
    "decodes a %s line",
    (_kind, line) => {
      expect(decodeMessageLineFile(line)).toEqual(Result.succeed(line));
    },
  );

  it("decodes an error line with no next step, and a step with no argv", () => {
    expect(Result.isSuccess(decodeMessageLineFile({ ...error, next: [] }))).toBe(true);
    expect(
      Result.isSuccess(decodeMessageLineFile({ ...error, next: [{ ...step, argv: null }] })),
    ).toBe(true);
  });

  it.each(LINES.map((line) => [line["kind"], line] as const))(
    "refuses a %s line without $schema",
    (_kind, line) => {
      const { $schema: _dropped, ...unstamped } = line;
      expect(refusedAt(unstamped)).toEqual(["$schema"]);
    },
  );

  it("refuses an unknown kind", () => {
    expect(refusedAt({ ...error, kind: "warning" })).toEqual(["kind"]);
  });

  it("refuses an error line without next", () => {
    const { next: _dropped, ...line } = error;
    expect(refusedAt(line)).toEqual(["next"]);
  });

  it("refuses a step whose argv does not start with phax", () => {
    expect(refusedAt({ ...error, next: [{ ...step, argv: ["git", "status"] }] })).toEqual([
      "next",
      0,
      "argv",
      0,
    ]);
  });

  it.each(["", " ", " List the runs.", "List the runs. ", "List the runs.\n"])(
    "refuses the why %j",
    (why) => {
      expect(refusedAt({ ...error, next: [{ ...step, why }] })).toEqual(["next", 0, "why"]);
    },
  );

  it("answers any value with a typed result, never a thrown exception", () => {
    const keys = [...new Set(LINES.flatMap((line) => Object.keys(line)))];
    const mutated = fc
      .tuple(fc.constantFrom(...LINES), fc.constantFrom(...keys), fc.jsonValue())
      .map(([line, key, value]) => ({ ...line, [key]: value }));
    fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.jsonValue(), mutated), (input) => {
        const decoded = decodeMessageLineFile(input);
        if (Result.isFailure(decoded)) {
          expect(decoded.failure).toBeInstanceOf(Schema.SchemaError);
        }
      }),
      { seed: 20261228, numRuns: 500 },
    );
  });
});
