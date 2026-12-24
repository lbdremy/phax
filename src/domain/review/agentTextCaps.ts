import { Result } from "effect";
import type { CodeReview } from "../../schemas/codeReview.js";

/**
 * Checks a decoded code review answer against each finding field's cap
 * (message 4000, suggestion 4000, file 1024 characters). A field over its cap
 * is refused with a message naming the field path
 * (`findings[<i>].<field>`) and the limit. Until the implementation phase it
 * accepts every answer, as phax did before the caps.
 */
export function capCodeReviewAnswer(answer: CodeReview): Result.Result<CodeReview, string> {
  return Result.succeed(answer);
}
