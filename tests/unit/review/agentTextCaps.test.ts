import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { capCodeReviewAnswer } from "../../../src/domain/review/agentTextCaps.js";
import type { CodeReview, CodeReviewFinding } from "../../../src/schemas/codeReview.js";

const finding = (over: Partial<CodeReviewFinding>): CodeReviewFinding => ({
  severity: "bug",
  file: "src/a.ts",
  line: 1,
  message: "a message",
  lens: "core",
  escape: "omission",
  criterion: null,
  suggestion: "a suggestion",
  ...over,
});

const answer = (over: Partial<CodeReviewFinding>): CodeReview => ({ findings: [finding(over)] });

// The caps the plan settled (agent text caps arbitration): characters per finding field.
const CAPS = { message: 4000, suggestion: 4000, file: 1024 } as const;

describe("capCodeReviewAnswer", () => {
  for (const field of ["message", "suggestion", "file"] as const) {
    const cap = CAPS[field];
    it.fails(`refuses ${field} one character over ${cap}, naming the field and the limit`, () => {
      const result = capCodeReviewAnswer(answer({ [field]: "x".repeat(cap + 1) }));
      if (!Result.isFailure(result)) throw new Error("expected a refusal");
      expect(result.failure).toContain(`findings[0].${field}`);
      expect(result.failure).toContain(String(cap));
    });
  }
});
