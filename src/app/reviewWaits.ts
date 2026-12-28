// What a run already in review still waits for, read again from its files: the code-review findings
// that are open, and the plan of a linked run. `phax run` knows both when it reaches review; a
// later `phax resume` answers the same steps from here.
import { join, resolve } from "node:path";
import { Effect } from "effect";
import type { ReviewFindings } from "../domain/nextSteps/findingSteps.js";
import type { FileSystem } from "../ports/fs.js";
import type { Git } from "../ports/git.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import { listRunFindings } from "./findingList.js";
import type { UsableHome } from "./phaxHome.js";
import { type PlanLink, resolvePlanLink } from "./planLink.js";
import { CODE_REVIEW_SESSION_FILENAME, readExistingCodeReviewSession } from "./reviewCode.js";

/** The code-review findings of the run `ref` that are open, with the review's session, or null
 *  when none is. Fails with the reason, as a sentence, when they cannot be read. */
export function readOpenFindings(input: {
  readonly ref: string;
  readonly runPath: string;
  readonly config: ResolvedConfig;
  readonly home: UsableHome;
}): Effect.Effect<ReviewFindings | null, string, FileSystem | Git> {
  return Effect.gen(function* () {
    const { document } = yield* listRunFindings(input).pipe(
      Effect.mapError((error) => error.message),
    );
    const ids = document.findings.flatMap(({ id, source, fate }) =>
      source === "code-review" && fate === "open" ? [id] : [],
    );
    if (ids.length === 0) return null;
    const recorded = yield* readExistingCodeReviewSession(
      join(input.runPath, CODE_REVIEW_SESSION_FILENAME),
    );
    return { ids, session: recorded.kind === "record" ? recorded.session : null };
  });
}

/** Where the plan of a run lives, from the path its run-status.json records; loose when it records
 *  none. Fails with the reason, as a sentence, when the process repository cannot be read. */
export function recordedPlanLink(
  repoRoot: string,
  planRepoRelPath: string | undefined,
): Effect.Effect<PlanLink, string, FileSystem | Git> {
  if (planRepoRelPath === undefined) return Effect.succeed({ kind: "loose" });
  return resolvePlanLink({
    runRepoRoot: repoRoot,
    planAbsolute: resolve(repoRoot, planRepoRelPath),
  }).pipe(Effect.mapError((error) => error.message));
}
