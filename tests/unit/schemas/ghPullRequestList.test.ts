import fc from "fast-check";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { decodeGhPullRequestList } from "../../../src/schemas/ghPullRequestList.js";

const oid = "c".repeat(40);
const good = {
  url: "https://github.com/o/r/pull/1",
  state: "OPEN",
  isCrossRepository: false,
  headRepositoryOwner: { login: "o" },
  headRefOid: oid,
};

describe("decodeGhPullRequestList", () => {
  it("decodes a valid list", () => {
    const decoded = decodeGhPullRequestList([good]);
    if (!Result.isSuccess(decoded)) throw new Error("a valid list was refused");
    expect(decoded.success).toEqual([
      {
        url: good.url,
        state: "OPEN",
        isCrossRepository: false,
        headRepositoryOwner: "o",
        headRefOid: oid,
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
