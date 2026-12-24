import fc from "fast-check";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import {
  GH_PULL_REQUEST_LIST_FIELDS,
  decodeGhPullRequestList,
} from "../../../src/schemas/ghPullRequestList.js";

const oid = "c".repeat(40);
const good = {
  url: "https://github.com/o/r/pull/1",
  state: "OPEN",
  isCrossRepository: false,
  headRefOid: oid,
};

/**
 * The answer gh 2.103.3 gives to `gh pr list --json url,state,isCrossRepository,headRefOid`, as
 * captured: one object per pull request, its keys in gh's alphabetical order. Names are made up.
 */
const capturedAnswer = `[{"headRefOid":"0123456789abcdef0123456789abcdef01234567","isCrossRepository":false,"state":"OPEN","url":"https://github.com/octo-owner/octo-repo/pull/7"}]`;

describe("decodeGhPullRequestList", () => {
  it("decodes a valid list", () => {
    const decoded = decodeGhPullRequestList([good]);
    if (!Result.isSuccess(decoded)) throw new Error("a valid list was refused");
    expect(decoded.success).toEqual([
      { url: good.url, state: "OPEN", isCrossRepository: false, headRefOid: oid },
    ]);
  });

  it("decodes gh's captured answer to the fields phax requests", () => {
    expect(GH_PULL_REQUEST_LIST_FIELDS).toBe("url,state,isCrossRepository,headRefOid");
    const decoded = decodeGhPullRequestList(JSON.parse(capturedAnswer));
    if (!Result.isSuccess(decoded)) throw new Error("gh's captured answer was refused");
    expect(decoded.success).toEqual([
      {
        url: "https://github.com/octo-owner/octo-repo/pull/7",
        state: "OPEN",
        isCrossRepository: false,
        headRefOid: "0123456789abcdef0123456789abcdef01234567",
      },
    ]);
  });

  it("refuses a bad state, a short head and a missing field", () => {
    for (const bad of [
      { ...good, state: "DRAFT" },
      { ...good, headRefOid: "abc" },
      { ...good, url: undefined },
    ]) {
      expect(Result.isFailure(decodeGhPullRequestList([bad]))).toBe(true);
    }
  });

  it("answers a typed result for arbitrary JSON, never a throw", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        const decoded = decodeGhPullRequestList(value);
        expect(Result.isSuccess(decoded) || Result.isFailure(decoded)).toBe(true);
      }),
      { seed: 20260624, numRuns: 300 },
    );
  });
});
