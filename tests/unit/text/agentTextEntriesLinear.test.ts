// The real entries that read agent text run in linear time, measured the way whitespaceLinear.test.ts
// measures the helpers.
import { describe, expect, it } from "vitest";
import { validateInteractiveHandoff } from "../../../src/domain/interactive/handoff.js";
import { finalizeDisplayedPlan } from "../../../src/domain/plan/finalize.js";
import { onOneLine } from "../../../src/domain/reportText.js";
import {
  reviseCommitMessage,
  type RevisionRequester,
} from "../../../src/domain/revise/revision.js";
import type { DisplayedPhaxPlan } from "../../../src/schemas/phaxPlan.js";

type Entry = (n: number) => unknown;

const time = (run: () => unknown): number => {
  const start = performance.now();
  run();
  return performance.now() - start;
};

const bestOfPair = (small: () => unknown, large: () => unknown): readonly [number, number] => {
  let smallBest = Infinity;
  let largeBest = Infinity;
  for (let i = 0; i < 7; i++) {
    smallBest = Math.min(smallBest, time(small));
    largeBest = Math.min(largeBest, time(large));
  }
  return [smallBest, largeBest];
};

// The best of three 20k calls must take under 50 ms, which a quadratic shape already misses (about
// 150 ms on a laptop). The first call also pays for compiling the code, and that call alone took 55
// to 63 ms on a slow CI runner. Then the 50k and 400k calls run in turns, seven times each, and the
// best of each is kept, so that both sizes see the same load. Linear code takes about 8 times longer
// at 400k, and quadratic code about 64 times, so the limit of 24 leaves room for a noisy runner on
// both sides. The 400k call must also take under 800 ms. That ceiling is looser than spec §8's
// 100 ms at 200k, because a CI runner that runs the suite in parallel is about four times slower
// than a laptop: the finalize title parser took 106 ms at 200k there, and 28 ms on a laptop.
const runsInLinearTime = (entry: Entry): void => {
  const at20k = Math.min(...[1, 2, 3].map(() => time(() => entry(20000))));
  expect(at20k).toBeLessThan(50);
  const [at50k, at400k] = bestOfPair(
    () => entry(50000),
    () => entry(400000),
  );
  expect(at400k).toBeLessThan(800);
  expect(at400k).toBeLessThanOrEqual(24 * Math.max(at50k, 1));
};

const spaces = (n: number): string => " ".repeat(n);

const extracted: DisplayedPhaxPlan = {
  version: 1,
  run: { shortName: "plan", title: "Plan", requiredCommands: [] },
  phases: [
    {
      id: "phase-01",
      model: "claude-sonnet-4-6",
      effort: "low",
      planMarkdownAnchor: "#phase-01",
      plannedFilesToCreate: [],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
      mode: "headless",
      acceptance: null,
      testLines: [],
      commit: { subject: "feat: phase-01", body: "body" },
    },
  ],
};

const requester: RevisionRequester = { kind: "operator", name: "me" };

// A plan whose only phase heading is the given text: the finalization reads every phase heading's
// title, and refuses a plan whose heading gives none.
function finalizePlanWith(heading: string): unknown {
  return finalizeDisplayedPlan(extracted, `# Plan\n\n${heading}\n\nBody.\n`);
}

describe("the entries that read agent text run in linear time", () => {
  it("the handoff heading parser, on a heading with n spaces then a letter", () => {
    runsInLinearTime((n) => validateInteractiveHandoff(`## ${spaces(n)}x\n`));
  });

  it("the handoff heading parser, on a heading of only n spaces", () => {
    runsInLinearTime((n) => validateInteractiveHandoff(`## ${spaces(n)}\n`));
  });

  it("the finalize title parser, on a phase heading followed by n spaces", () => {
    runsInLinearTime((n) => finalizePlanWith(`## phase-01 — ${spaces(n)}`));
  });

  it("the finalize title parser, on a phase heading with n spaces before its anchor", () => {
    runsInLinearTime((n) => finalizePlanWith(`## phase-01 — Title${spaces(n)}{#phase-01}`));
  });

  it("reportText, on n spaces", () => {
    runsInLinearTime((n) => onOneLine(spaces(n)));
  });

  it("the revision trim, on n spaces then a letter", () => {
    runsInLinearTime((n) =>
      reviseCommitMessage({
        kind: "plan",
        slug: "s",
        path: "docs/plans/s.md",
        amendment: `${spaces(n)}x`,
        model: "m",
        effort: "high",
        provider: "claude-code",
        requester,
        revisionId: "r",
      }),
    );
  });
});
