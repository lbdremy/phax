import { Result, Schema, SchemaIssue, SchemaTransformation } from "effect";
import type { ParseOptions } from "effect/SchemaAST";
import { describe, expect, it } from "vitest";
import { firstRefusal, refusalLabel, refusalsOf } from "../../../../src/schemas/refusal/adapter.js";
import type { Refusal } from "../../../../src/schemas/refusal/model.js";

// Acceptance tests for the Effect 3 adapter: a decode failure becomes phax's
// refusal values. Every label that is not a deliberate move equals the text
// Effect 3's ArrayFormatter message carries for the same input (read on effect
// 3.21.2). The deliberate moves are marked `move:` with Effect 3's words.

// The decode failure of `input`. Thrown at load, not inside a test, when the
// schema accepts the input, so an `it.fails` test can never pass on it.
function refused<A, I>(
  schema: Schema.Codec<A, I>,
  input: unknown,
  options?: ParseOptions,
): Schema.SchemaError {
  const decoded = Schema.decodeUnknownResult(schema, { ...options, reportInput: true })(input);
  if (Result.isSuccess(decoded)) throw new Error(`expected a refusal of ${JSON.stringify(input)}`);
  return decoded.failure;
}

class Phase extends Schema.Class<Phase>("Phase")({ id: Schema.String }) {}

const cases: ReadonlyArray<{
  readonly name: string;
  readonly error: Schema.SchemaError;
  readonly refusals: ReadonlyArray<Refusal>;
}> = [
  {
    // Effect 3: `is missing`.
    name: "a missing key",
    error: refused(Schema.Struct({ a: Schema.String }), {}),
    refusals: [{ kind: "missing", path: ["a"] }],
  },
  {
    // Effect 3: `is unexpected, expected: "a" | "b"`.
    name: "an excess key",
    error: refused(
      Schema.Struct({ a: Schema.String, b: Schema.Number }),
      { a: "x", b: 1, c: 2 },
      { onExcessProperty: "error" },
    ),
    refusals: [{ kind: "unexpected", path: ["c"], expected: '"a" | "b"' }],
  },
  {
    // move: Effect 3 `Expected { readonly a: string }, actual null`.
    name: "a struct given null",
    error: refused(Schema.Struct({ a: Schema.String }), null),
    refusals: [
      { kind: "invalid-type", path: [], expected: "an object", actual: null, message: null },
    ],
  },
  {
    // move: Effect 3 `Expected ReadonlyArray<string>, actual 1`.
    name: "an array given a number",
    error: refused(Schema.Array(Schema.String), 1),
    refusals: [{ kind: "invalid-type", path: [], expected: "an array", actual: 1, message: null }],
  },
  {
    // move: Effect 3 `Expected readonly [string, ...string[]], actual 1`. A tuple with a rest
    // element is an array to its reader.
    name: "a non-empty array given a number",
    error: refused(Schema.NonEmptyArray(Schema.String), 1),
    refusals: [{ kind: "invalid-type", path: [], expected: "an array", actual: 1, message: null }],
  },
  {
    // move: Effect 3 `Expected readonly [string, number], actual {"a":1}`.
    name: "a tuple given an object",
    error: refused(Schema.Tuple([Schema.String, Schema.Number]), { a: 1 }),
    refusals: [
      { kind: "invalid-type", path: [], expected: "a tuple", actual: { a: 1 }, message: null },
    ],
  },
  {
    // Effect 3: `Expected "a", actual "b"`.
    name: "a literal given another string",
    error: refused(Schema.Literal("a"), "b"),
    refusals: [{ kind: "invalid-value", path: [], expected: '"a"', actual: "b", message: null }],
  },
  {
    // move: Effect 3 prints two issues, `Expected "a", actual "c"` and
    // `Expected "b", actual "c"`; phax merges them into one, without a prefix.
    name: "a literal union",
    error: refused(Schema.Literals(["a", "b"]), "c"),
    refusals: [
      { kind: "invalid-value", path: [], expected: '"a" | "b"', actual: "c", message: null },
    ],
  },
  {
    // move: Effect 3 prints `Expected { readonly a: string }, actual 1` and
    // `Expected null, actual 1`.
    name: "a union of a struct and null given a number",
    error: refused(Schema.Union([Schema.Struct({ a: Schema.String }), Schema.Null]), 1),
    refusals: [
      {
        kind: "invalid-type",
        path: [],
        expected: "one of an object | null",
        actual: 1,
        message: null,
      },
    ],
  },
  {
    // move: Effect 3 prints `Expected { readonly a: string }, actual 1` and
    // `Expected { readonly b: number }, actual 1`; both members are `an object`.
    name: "a union of two struct shapes given a number",
    error: refused(
      Schema.Union([Schema.Struct({ a: Schema.String }), Schema.Struct({ b: Schema.Number })]),
      1,
    ),
    refusals: [{ kind: "invalid-type", path: [], expected: "an object", actual: 1, message: null }],
  },
  {
    // move: Effect 3 prints the deeper `a: Expected string, actual 1` and the
    // shallow `Expected null, actual {"a":1}`; only the deeper one stays.
    name: "a union where one member got deeper",
    error: refused(Schema.Union([Schema.Struct({ a: Schema.String }), Schema.Null]), { a: 1 }),
    refusals: [{ kind: "invalid-type", path: ["a"], expected: "string", actual: 1, message: null }],
  },
  {
    // move: Effect 3 `Expected { readonly a: string }, actual null`.
    name: "a struct behind a transformation given null",
    error: refused(
      Schema.Struct({ a: Schema.String }).pipe(
        Schema.decodeTo(
          Schema.Struct({ b: Schema.String }),
          SchemaTransformation.transform({
            decode: ({ a }) => ({ b: a }),
            encode: ({ b }) => ({ a: b }),
          }),
        ),
      ),
      null,
    ),
    refusals: [
      { kind: "invalid-type", path: [], expected: "an object", actual: null, message: null },
    ],
  },
  {
    // move: Effect 3 `Expected Phase (Encoded side), actual null`.
    name: "a class's encoded struct given null",
    error: refused(Phase, null),
    refusals: [
      { kind: "invalid-type", path: [], expected: "an object", actual: null, message: null },
    ],
  },
  {
    // move: Effect 3 `Expected the verdict, actual "no"`, the description as the label.
    name: "a literal annotated with a description",
    error: refused(Schema.Literal("ok").annotate({ description: "the verdict" }), "no"),
    refusals: [{ kind: "invalid-value", path: [], expected: '"ok"', actual: "no", message: null }],
  },
  {
    // Effect 3: `Expected PhaseId, actual 1`.
    name: "a string with an identifier annotation",
    error: refused(Schema.String.annotate({ identifier: "PhaseId" }), 1),
    refusals: [{ kind: "invalid-type", path: [], expected: "PhaseId", actual: 1, message: null }],
  },
  {
    // Effect 3: `Expected a string matching the pattern ^[a-z]+$, actual "A1"`.
    name: "a pattern filter",
    error: refused(Schema.String.check(Schema.isPattern(/^[a-z]+$/)), "A1"),
    refusals: [
      {
        kind: "filter",
        path: [],
        expected: "a string matching the pattern ^[a-z]+$",
        actual: "A1",
        message: null,
      },
    ],
  },
  {
    // Effect 3: `Expected PhaseId, actual "phase-1"`, the label on the pattern check.
    name: "a pattern filter with a refusal label",
    error: refused(
      Schema.String.check(Schema.isPattern(/^phase-\d{2}$/, refusalLabel("PhaseId"))),
      "phase-1",
    ),
    refusals: [{ kind: "filter", path: [], expected: "PhaseId", actual: "phase-1", message: null }],
  },
  {
    // A refusal label names the check; a message on it still decides the text.
    name: "a pattern filter with a refusal label and a message",
    error: refused(
      Schema.String.check(
        Schema.isPattern(/^\S+$/, { ...refusalLabel("QuestionId"), message: "an id" }),
      ),
      "a b",
    ),
    refusals: [
      { kind: "filter", path: [], expected: "QuestionId", actual: "a b", message: "an id" },
    ],
  },
  {
    // Effect's `identifier` on a pattern check (NonEmptyString's) names a JSON Schema
    // `$defs` entry, not the refusal: the check keeps its pattern label.
    name: "a pattern filter with an identifier",
    error: refused(Schema.String.check(Schema.isPattern(/^[a-z]+$/, { identifier: "Word" })), "A1"),
    refusals: [
      {
        kind: "filter",
        path: [],
        expected: "a string matching the pattern ^[a-z]+$",
        actual: "A1",
        message: null,
      },
    ],
  },
  {
    // A refusal label belongs to a pattern check: any other built-in check keeps its constraint label.
    name: "a minLength filter with a refusal label",
    error: refused(Schema.String.check(Schema.isMinLength(2, refusalLabel("Pair"))), "a"),
    refusals: [
      {
        kind: "filter",
        path: [],
        expected: "a string at least 2 character(s) long",
        actual: "a",
        message: null,
      },
    ],
  },
  {
    // A minimum of one keeps phax's Effect 3 words, `a non empty string` (operator, 2026-11-09).
    name: "a minLength filter",
    error: refused(Schema.String.check(Schema.isMinLength(1)), ""),
    refusals: [
      { kind: "filter", path: [], expected: "a non empty string", actual: "", message: null },
    ],
  },
  {
    // Effect 3: `Expected a string at least 2 character(s) long, actual "a"`.
    name: "a minLength filter above one",
    error: refused(Schema.String.check(Schema.isMinLength(2)), "a"),
    refusals: [
      {
        kind: "filter",
        path: [],
        expected: "a string at least 2 character(s) long",
        actual: "a",
        message: null,
      },
    ],
  },
  {
    // Effect 3: `a kebab-case slug`, the message alone.
    name: "a filter with a message annotation",
    error: refused(
      Schema.String.check(Schema.isPattern(/^[a-z]+(-[a-z]+)*$/, { message: "a kebab-case slug" })),
      "Not A Slug",
    ),
    refusals: [
      {
        kind: "filter",
        path: [],
        expected: "a string matching the pattern ^[a-z]+(-[a-z]+)*$",
        actual: "Not A Slug",
        message: "a kebab-case slug",
      },
    ],
  },
  {
    // Effect 3: `Expected string, actual 1`.
    name: "a string given a number",
    error: refused(Schema.String, 1),
    refusals: [{ kind: "invalid-type", path: [], expected: "string", actual: 1, message: null }],
  },
  {
    // Effect 3, in this order: `a: is missing`, `b: Expected number, actual "x"`,
    // `c.0: Expected string, actual 1`.
    name: "a struct decoded with every error",
    error: refused(
      Schema.Struct({ a: Schema.String, b: Schema.Number, c: Schema.Array(Schema.String) }),
      { b: "x", c: [1] },
      { errors: "all" },
    ),
    refusals: [
      { kind: "missing", path: ["a"] },
      { kind: "invalid-type", path: ["b"], expected: "number", actual: "x", message: null },
      { kind: "invalid-type", path: ["c", 0], expected: "string", actual: 1, message: null },
    ],
  },
];

describe("refusalsOf", () => {
  it.each(cases)("refuses $name", ({ error, refusals }) => {
    expect(refusalsOf(error)).toEqual(refusals);
  });

  it("lists the refusals of every error at ArrayFormatter's paths, in its order", () => {
    const error = refused(
      Schema.Struct({ a: Schema.String, b: Schema.Number, c: Schema.Array(Schema.String) }),
      { b: "x", c: [1] },
      { errors: "all" },
    );
    expect(refusalsOf(error).map(({ path }) => path)).toEqual(
      SchemaIssue.makeFormatterStandardSchemaV1()(error.issue).issues.map(({ path }) => path),
    );
  });
});

describe("firstRefusal", () => {
  it.each(cases)("gives the first refusal of $name", ({ error, refusals }) => {
    expect(firstRefusal(error)).toEqual(refusals[0]);
  });
});

// A union that mirrors a cost-ledger entry: the `phase` role carries a PhaseId, the other
// role declares `phase: null`, so `phase` is a null tag.
const PhaseIdText = Schema.String.check(Schema.isPattern(/^phase-\d{2}$/, refusalLabel("PhaseId")));
const Entry = Schema.Union([
  Schema.Struct({ role: Schema.Literal("phase"), phase: PhaseIdText, cost: Schema.Number }),
  Schema.Struct({
    role: Schema.Literals(["compliance", "review"]),
    phase: Schema.Null,
    cost: Schema.Number,
  }),
]);

describe("a null tag", () => {
  it.each([
    { name: "an empty string", phase: "" },
    { name: "a number", phase: 42 },
    { name: "a string that is not a PhaseId", phase: "phase-1" },
  ])("names the non-null member's label then null for $name", ({ phase }) => {
    const refusal = firstRefusal(refused(Entry, { role: "phase", phase, cost: 1 }));
    expect(refusal).toEqual({
      kind: "invalid-value",
      path: ["phase"],
      expected: "PhaseId | null",
      actual: phase,
      message: null,
    });
  });

  it("accepts the null member's null", () => {
    expect(
      Result.isSuccess(Schema.decodeUnknownResult(Entry)({ role: "review", phase: null, cost: 1 })),
    ).toBe(true);
  });

  it("leaves the tag line as it was when the value is a PhaseId and another key is wrong", () => {
    const refusals = refusalsOf(refused(Entry, { role: "phase", phase: "phase-01", cost: "x" }));
    expect(refusals).toEqual([
      { kind: "invalid-type", path: ["cost"], expected: "number", actual: "x", message: null },
    ]);
  });

  it("names the labels when the member the other keys chose declares the key null", () => {
    // A handoff finding: `kind` chose the `unknown` member, whose `deviation` is null, and
    // the other members accept the value there. The line stays true whatever was meant.
    const Finding = Schema.Union([
      Schema.Struct({ kind: Schema.Literal("uncovered"), deviation: Schema.Literals(["a", "b"]) }),
      Schema.Struct({ kind: Schema.Literal("twice"), deviation: PhaseIdText }),
      Schema.Struct({ kind: Schema.Literal("unknown"), deviation: Schema.Null }),
    ]);
    expect(firstRefusal(refused(Finding, { kind: "unknown", deviation: "a" }))).toEqual({
      kind: "invalid-value",
      path: ["deviation"],
      expected: '"a" | "b" | PhaseId | null',
      actual: "a",
      message: null,
    });
  });

  it("leaves a union whose tag is a non-null literal as it was", () => {
    const Tagged = Schema.Union([
      Schema.Struct({ kind: Schema.Literal("a"), a: Schema.String }),
      Schema.Struct({ kind: Schema.Literal("b"), b: Schema.String }),
    ]);
    expect(firstRefusal(refused(Tagged, { kind: "c" }))).toEqual({
      kind: "invalid-value",
      path: ["kind"],
      expected: '"a" | "b"',
      actual: "c",
      message: null,
    });
  });
});
