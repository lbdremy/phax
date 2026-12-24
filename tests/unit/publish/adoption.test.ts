import { describe, expect, it } from "vitest";
import { adoptablePullRequest } from "../../../src/domain/publish/adoption.js";
import type { PullRequestCandidate } from "../../../src/ports/github.js";

const pushed = "a".repeat(40);
const other = "b".repeat(40);

const candidate = (over: Partial<PullRequestCandidate>): PullRequestCandidate => ({
  url: "https://github.com/o/r/pull/1",
  state: "OPEN",
  isCrossRepository: false,
  headRepositoryOwner: "o",
  headRefOid: pushed,
  ...over,
});

// AC-publish-adopt
describe("adoptablePullRequest", () => {
  const states = ["OPEN", "CLOSED", "MERGED"] as const;
  const rows = states.flatMap((state) =>
    [false, true].flatMap((cross) =>
      [pushed, other].map(
        (head) => [state, cross, head, state === "OPEN" && !cross && head === pushed] as const,
      ),
    ),
  );

  it.each(rows)(
    "state %s, cross-repository %s, head %s adopts: %s",
    (state, cross, head, adopts) => {
      const c = candidate({ state, isCrossRepository: cross, headRefOid: head });
      expect(adoptablePullRequest([c], pushed)).toBe(adopts ? c : null);
    },
  );

  it("answers null without candidates", () => {
    expect(adoptablePullRequest([], pushed)).toBeNull();
  });

  it("picks the first adoptable candidate", () => {
    const skipped = candidate({ url: "https://github.com/o/r/pull/1", state: "CLOSED" });
    const first = candidate({ url: "https://github.com/o/r/pull/2" });
    const second = candidate({ url: "https://github.com/o/r/pull/3" });
    expect(adoptablePullRequest([skipped, first, second], pushed)).toBe(first);
  });
});
