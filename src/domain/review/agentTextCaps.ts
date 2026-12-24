import { Result } from "effect";
import type { CodeReview } from "../../schemas/codeReview.js";

/** The longest a finding's text fields may be, in characters (UTF-16 code units). */
const AGENT_TEXT_CAPS = { message: 4000, suggestion: 4000, file: 1024 } as const;

const CAPPED_FIELDS = ["message", "suggestion", "file"] as const;

/**
 * Checks a decoded code review answer against each finding field's cap
 * (message 4000, suggestion 4000, file 1024 characters). The first field over
 * its cap, in finding order and then message, suggestion, file, is refused with
 * a message naming the field path (`findings[<i>].<field>`) and the limit.
 */
export function capCodeReviewAnswer(answer: CodeReview): Result.Result<CodeReview, string> {
  for (const [index, finding] of answer.findings.entries()) {
    for (const field of CAPPED_FIELDS) {
      const limit = AGENT_TEXT_CAPS[field];
      const value = finding[field];
      if (typeof value === "string" && value.length > limit) {
        return Result.fail(
          `findings[${index}].${field}: longer than ${limit} characters (limit ${limit})`,
        );
      }
    }
  }
  return Result.succeed(answer);
}
