import { Result, Schema } from "effect";
import type { PullRequestCandidate } from "../ports/github.js";

/**
 * `gh pr list --json url,state,isCrossRepository,headRepositoryOwner,headRefOid`'s answer: an array
 * of pull requests, each with exactly those five fields.
 */
const GhPullRequestListSchema = Schema.Array(
  Schema.Struct({
    url: Schema.String,
    state: Schema.Literals(["OPEN", "CLOSED", "MERGED"]),
    isCrossRepository: Schema.Boolean,
    headRepositoryOwner: Schema.Struct({ login: Schema.String }),
    headRefOid: Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/)),
  }),
);

const decodeList = Schema.decodeUnknownResult(GhPullRequestListSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

export const decodeGhPullRequestList = (input: unknown) =>
  Result.map(decodeList(input), (list): ReadonlyArray<PullRequestCandidate> =>
    list.map((pr) => ({
      url: pr.url,
      state: pr.state,
      isCrossRepository: pr.isCrossRepository,
      headRepositoryOwner: pr.headRepositoryOwner.login,
      headRefOid: pr.headRefOid,
    })),
  );
