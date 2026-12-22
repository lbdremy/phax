import { describe, expect, it } from "vitest";
import {
  claudeAnswerSchema,
  handsSchemaNatively,
  STRUCTURED_CALLS,
  stampStructuredValue,
  type StructuredCallId,
  type StructuredCallsTable,
} from "../../../src/domain/session/structuredCalls.js";
import {
  ANSWER_FORMATS,
  answerJsonSchema,
  type AnswerFormatId,
} from "../../../src/schemas/answerSchemas.js";

const CALLS: readonly StructuredCallId[] = [
  "authoring",
  "plan-extraction",
  "decide-handback",
  "decide-verdicts",
  "revise",
  "first-turn",
  "closing-turn",
  "code-review",
  "compliance-review",
];

const allPrompt: StructuredCallsTable = Object.fromEntries(
  CALLS.map((call) => [call, { claudeCode: "prompt" }]),
) as unknown as StructuredCallsTable;

describe("STRUCTURED_CALLS", () => {
  it("has a line for exactly the nine structured calls", () => {
    expect(Object.keys(STRUCTURED_CALLS).toSorted()).toEqual([...CALLS].toSorted());
  });

  it.each(CALLS)("starts %s native on Claude Code", (call) => {
    expect(STRUCTURED_CALLS[call]).toEqual({ claudeCode: "native" });
  });
});

describe("handsSchemaNatively", () => {
  it.each(CALLS)("follows the table on Claude Code for %s", (call) => {
    expect(handsSchemaNatively("claude-code", call, STRUCTURED_CALLS)).toBe(true);
    expect(handsSchemaNatively("claude-code", call, allPrompt)).toBe(false);
  });

  it("flips one call alone", () => {
    const flipped: StructuredCallsTable = {
      ...STRUCTURED_CALLS,
      "decide-verdicts": { claudeCode: "prompt" },
    };
    const natives = CALLS.filter((call) => handsSchemaNatively("claude-code", call, flipped));
    expect(natives).toEqual(CALLS.filter((call) => call !== "decide-verdicts"));
  });

  it.each(CALLS)("is always true for Codex, whatever the table says (%s)", (call) => {
    expect(handsSchemaNatively("codex-cli", call, STRUCTURED_CALLS)).toBe(true);
    expect(handsSchemaNatively("codex-cli", call, allPrompt)).toBe(true);
  });

  it.each(CALLS)("is always false for Mistral Vibe (%s)", (call) => {
    expect(handsSchemaNatively("mistral-vibe", call, STRUCTURED_CALLS)).toBe(false);
  });
});

describe("claudeAnswerSchema", () => {
  const schema = answerJsonSchema("spec-document") as Record<string, unknown>;

  it("removes exactly the root $schema property, from properties and from required", () => {
    const handed = claudeAnswerSchema(schema);
    const before = schema["properties"] as Record<string, unknown>;
    const after = handed["properties"] as Record<string, unknown>;
    expect(Object.keys(before)).toContain("$schema");
    expect(Object.keys(after)).toEqual(Object.keys(before).filter((key) => key !== "$schema"));
    expect(schema["required"]).toContain("$schema");
    expect(handed["required"]).toEqual(
      (schema["required"] as string[]).filter((key) => key !== "$schema"),
    );
  });

  it("keeps every other root keyword, the dialect $schema keyword included", () => {
    const handed = claudeAnswerSchema(schema);
    const { properties: _p, required: _r, ...restBefore } = schema;
    const { properties: _hp, required: _hr, ...restAfter } = handed;
    expect(restAfter).toEqual(restBefore);
  });

  it("leaves its input untouched", () => {
    const copy = structuredClone(schema);
    claudeAnswerSchema(schema);
    expect(schema).toEqual(copy);
  });

  it.each([
    "spec-document",
    "plan-document",
    "spec-hand-decision-answer",
    "plan-hand-decision-answer",
    "first-reading",
    "interactive-handoff",
    "code-review-answer",
    "phax-plan-extraction",
  ] as const)("leaves no $schema property in the %s schema", (format) => {
    const handed = claudeAnswerSchema(answerJsonSchema(format));
    expect(Object.keys(handed["properties"] as object)).not.toContain("$schema");
    expect(handed["required"]).not.toContain("$schema");
  });
});

// Claude Opus 5.6 and Sonnet 5.6 answer 400 to a nonstandard JSON Schema keyword (for example
// `nullable`) in `--json-schema`, so every schema handed to Claude Code keeps to the standard
// vocabulary.
const STANDARD_KEYWORDS: ReadonlySet<string> = new Set([
  "$schema",
  "$id",
  "$ref",
  "$defs",
  "definitions",
  "$comment",
  "title",
  "description",
  "default",
  "examples",
  "type",
  "enum",
  "const",
  "properties",
  "patternProperties",
  "additionalProperties",
  "required",
  "propertyNames",
  "minProperties",
  "maxProperties",
  "items",
  "prefixItems",
  "contains",
  "minItems",
  "maxItems",
  "uniqueItems",
  "anyOf",
  "oneOf",
  "allOf",
  "not",
  "pattern",
  "minLength",
  "maxLength",
  "format",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
]);

// Where a keyword's value holds schemas: a map of them, one of them, or a list of them.
const SCHEMA_MAP_KEYWORDS: ReadonlySet<string> = new Set([
  "properties",
  "patternProperties",
  "$defs",
  "definitions",
]);
const SCHEMA_KEYWORDS: ReadonlySet<string> = new Set([
  "items",
  "additionalProperties",
  "not",
  "contains",
  "propertyNames",
]);
const SCHEMA_LIST_KEYWORDS: ReadonlySet<string> = new Set([
  "prefixItems",
  "anyOf",
  "oneOf",
  "allOf",
]);

/** The keywords used at schema positions of `schema`; values of `const`, `enum` and `default` are not visited. */
function keywordsAtSchemaPositions(schema: unknown): ReadonlySet<string> {
  const found = new Set<string>();
  const visit = (node: unknown): void => {
    if (typeof node !== "object" || node === null || Array.isArray(node)) return;
    const entries: [string, unknown][] = Object.entries(node);
    for (const [key, value] of entries) {
      found.add(key);
      if (SCHEMA_MAP_KEYWORDS.has(key)) {
        if (typeof value === "object" && value !== null && !Array.isArray(value)) {
          for (const child of Object.values(value)) visit(child);
        }
      } else if (SCHEMA_KEYWORDS.has(key)) {
        visit(value);
      } else if (SCHEMA_LIST_KEYWORDS.has(key) && Array.isArray(value)) {
        for (const child of value) visit(child);
      }
    }
  };
  visit(schema);
  return found;
}

describe("claudeAnswerSchema — 5.6-safe keywords", () => {
  const formats = [
    "spec-document",
    "plan-document",
    "spec-hand-decision-answer",
    "plan-hand-decision-answer",
    "first-reading",
    "interactive-handoff",
    "code-review-answer",
    "compliance-review-answer",
    "phax-plan-extraction",
  ] as const satisfies readonly AnswerFormatId[];

  it("covers every answer format, all nine", () => {
    expect(formats.toSorted()).toEqual(Object.keys(ANSWER_FORMATS).toSorted());
    expect(formats).toHaveLength(9);
  });

  it.each(formats)("uses only standard JSON Schema keywords in the %s schema", (format) => {
    const handed = claudeAnswerSchema(answerJsonSchema(format));
    const used = keywordsAtSchemaPositions(handed);
    expect(used).toContain("properties");
    expect(used).toContain("type");
    expect([...used].filter((keyword) => !STANDARD_KEYWORDS.has(keyword))).toEqual([]);
  });

  it.each(formats)("never carries nullable in the %s schema", (format) => {
    const handed = JSON.stringify(claudeAnswerSchema(answerJsonSchema(format)));
    expect(handed).not.toContain('"nullable"');
  });
});

describe("stampStructuredValue", () => {
  const schema = answerJsonSchema("code-review-answer");
  const stamp = (schema as { properties: { $schema: { const: string } } }).properties.$schema.const;

  it("sets the handed format's stamp first", () => {
    const stamped = stampStructuredValue({ summary: "ok", findings: [] }, schema);
    expect(Object.keys(stamped as object)[0]).toBe("$schema");
    expect(stamped).toEqual({ $schema: stamp, summary: "ok", findings: [] });
  });

  it("replaces a stamp the value already carries", () => {
    const stamped = stampStructuredValue({ $schema: "elsewhere", x: 1 }, schema);
    expect(stamped).toEqual({ $schema: stamp, x: 1 });
    expect(Object.keys(stamped as object)).toEqual(["$schema", "x"]);
  });

  it.each([[null], [[1, 2]], ["text"], [3]])("returns %j as is", (value) => {
    expect(stampStructuredValue(value, schema)).toBe(value);
  });

  it("returns the value as is when the schema names no stamp", () => {
    const value = { a: 1 };
    expect(stampStructuredValue(value, { type: "object" })).toBe(value);
  });
});
