// Whether a review of a run wrote its result, read from the run folder: a review the run's finish
// left out may have been run by hand since.
import { Effect } from "effect";
import { join } from "node:path";
import {
  type AppliedFinish,
  type LeftOutReview,
  leftOutReviews,
} from "../domain/finish/resolveFinish.js";
import { COMPLIANCE_REVIEW_JSON_FILENAME } from "../domain/review/compliancePrompt.js";
import { FileSystem } from "../ports/fs.js";
import { CODE_REVIEW_JSON_FILENAME } from "../schemas/codeReview.js";

const RESULT_FILES: Readonly<Record<LeftOutReview, string>> = {
  "compliance-review": COMPLIANCE_REVIEW_JSON_FILENAME,
  "code-review": CODE_REVIEW_JSON_FILENAME,
};

/** Whether the review wrote its result in the run folder; a folder that cannot be read has none. */
export function reviewHasResult(
  runPath: string,
  review: LeftOutReview,
): Effect.Effect<boolean, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    return yield* fs.exists(join(runPath, RESULT_FILES[review]));
  }).pipe(Effect.orElseSucceed(() => false));
}

/** The reviews the run's finish left out that have not run since: what a run in review offers. */
export function leftOutReviewsToRun(
  runPath: string,
  finish: AppliedFinish,
): Effect.Effect<readonly LeftOutReview[], never, FileSystem> {
  return Effect.filter(leftOutReviews(finish.leftOut), (review) =>
    Effect.map(reviewHasResult(runPath, review), (ran) => !ran),
  );
}
