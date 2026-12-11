import { Result } from "effect";
import { describe, expect, it } from "vitest";
import {
  decodeAdjustPlanSessionFile,
  encodeAdjustPlanSessionFile,
} from "../../src/schemas/adjustPlanSession.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";

const valid = {
  $schema: currentSchemaUrl("adjust-plan-session"),
  planPath: "docs/plans/2609101240-garden-beds-plan.md",
  landedRunKey: "example.garden-sync",
  provider: "claude-code" as const,
  sessionId: "sess-uuid-1234",
  cwd: "/work/garden",
  createdAt: "2026-06-29T00:00:00.000Z",
  updatedAt: "2026-06-29T00:00:00.000Z",
};

describe("decodeAdjustPlanSessionFile", () => {
  it("decodes a fully-valid stamped record", () => {
    const result = decodeAdjustPlanSessionFile(valid);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.planPath).toBe("docs/plans/2609101240-garden-beds-plan.md");
      expect(result.success.provider).toBe("claude-code");
      expect(result.success.$schema).toBe(currentSchemaUrl("adjust-plan-session"));
    }
  });

  it("fails when a required field is missing", () => {
    const { sessionId: _, ...missing } = valid;
    const result = decodeAdjustPlanSessionFile(missing);
    expect(Result.isFailure(result)).toBe(true);
  });

  it("fails when $schema is missing", () => {
    const { $schema: _, ...missing } = valid;
    expect(Result.isFailure(decodeAdjustPlanSessionFile(missing))).toBe(true);
  });

  it("fails when an unknown key is present", () => {
    const result = decodeAdjustPlanSessionFile({ ...valid, unknownKey: "oops" });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("fails when the record still carries version", () => {
    expect(Result.isFailure(decodeAdjustPlanSessionFile({ ...valid, version: 1 }))).toBe(true);
  });

  it("fails when provider is an unknown string", () => {
    const result = decodeAdjustPlanSessionFile({ ...valid, provider: "openai" });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("accepts mistral-vibe and codex-cli providers", () => {
    expect(
      Result.isSuccess(decodeAdjustPlanSessionFile({ ...valid, provider: "mistral-vibe" })),
    ).toBe(true);
    expect(Result.isSuccess(decodeAdjustPlanSessionFile({ ...valid, provider: "codex-cli" }))).toBe(
      true,
    );
  });

  it("fails when planPath is empty", () => {
    const result = decodeAdjustPlanSessionFile({ ...valid, planPath: "" });
    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("encodeAdjustPlanSessionFile", () => {
  it("encodes a record that decodes back to itself, $schema first", () => {
    const encoded = encodeAdjustPlanSessionFile(valid);
    expect(Object.keys(encoded)[0]).toBe("$schema");
    expect(decodeAdjustPlanSessionFile(encoded)).toEqual(Result.succeed(valid));
  });
});
