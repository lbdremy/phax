import { Result } from "effect";
import { describe, expect, it } from "vitest";
import {
  decodeCodeReviewSessionFile,
  encodeCodeReviewSessionFile,
} from "../../src/schemas/codeReviewSession.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";

const valid = {
  $schema: currentSchemaUrl("code-review-session"),
  shortName: "my-run",
  runId: "run-abc-123",
  provider: "claude-code" as const,
  sessionId: "sess-uuid",
  worktreePath: "/tmp/worktree",
  createdAt: "2026-06-26T00:00:00.000Z",
  updatedAt: "2026-06-26T00:00:00.000Z",
};

describe("decodeCodeReviewSessionFile", () => {
  it("decodes a fully-valid stamped record", () => {
    const result = decodeCodeReviewSessionFile(valid);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.shortName).toBe("my-run");
      expect(result.success.provider).toBe("claude-code");
    }
  });

  it("fails when a required field is missing", () => {
    const { sessionId: _, ...missing } = valid;
    expect(Result.isFailure(decodeCodeReviewSessionFile(missing))).toBe(true);
  });

  it("fails without $schema", () => {
    const { $schema: _, ...unstamped } = valid;
    expect(Result.isFailure(decodeCodeReviewSessionFile(unstamped))).toBe(true);
  });

  it("fails when an unknown key is present", () => {
    expect(Result.isFailure(decodeCodeReviewSessionFile({ ...valid, unknownKey: "oops" }))).toBe(
      true,
    );
  });

  it("fails when the stamped record carries a version", () => {
    expect(Result.isFailure(decodeCodeReviewSessionFile({ ...valid, version: 1 }))).toBe(true);
  });

  it("fails when provider is an unknown string", () => {
    expect(Result.isFailure(decodeCodeReviewSessionFile({ ...valid, provider: "openai" }))).toBe(
      true,
    );
  });

  it("encodes a record back to the same document", () => {
    expect(encodeCodeReviewSessionFile(valid)).toEqual(valid);
  });
});
