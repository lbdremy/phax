import { Result, Schema } from "effect";
import type { PullRequestCandidate } from "../ports/github.js";

/** The fields phax asks `gh pr list --json` for; the decoder below accepts exactly these. */
export const GH_PULL_REQUEST_LIST_FIELDS = "url,state,isCrossRepository,headRefOid";

/**
 * `gh pr list --json url,state,isCrossRepository,headRefOid`'s answer: an array of pull requests,
 * each with exactly those four fields.
 */
const GhPullRequestListSchema = Schema.Array(
  Schema.Struct({
    url: Schema.String,
    state: Schema.Literals(["OPEN", "CLOSED", "MERGED"]),
    isCrossRepository: Schema.Boolean,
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
      headRefOid: pr.headRefOid,
    })),
  );
