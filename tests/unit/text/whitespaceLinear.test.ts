import { describe, expect, it } from "vitest";
import {
  collapseLineBreakRuns,
  trimTrailingWhitespace,
} from "../../../src/domain/text/whitespace.js";

type Fn = (text: string) => string;

const collapseCrOrLf: Fn = (t) => collapseLineBreakRuns(t, "cr-or-lf");
const collapseLf: Fn = (t) => collapseLineBreakRuns(t, "lf");

const spaces = (n: number): string => " ".repeat(n);
const spacesThenLetter = (n: number): string => `${" ".repeat(n)}x`;

const time = (fn: Fn, text: string): number => {
  const start = performance.now();
  fn(text);
  return performance.now() - start;
};

const bestOfPair = (fn: Fn, small: string, large: string): readonly [number, number] => {
  let smallBest = Infinity;
  let largeBest = Infinity;
  for (let i = 0; i < 7; i++) {
    smallBest = Math.min(smallBest, time(fn, small));
    largeBest = Math.min(largeBest, time(fn, large));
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
const runsInLinearTime = (fn: Fn, shape: (n: number) => string): void => {
  const at20k = Math.min(...[1, 2, 3].map(() => time(fn, shape(20000))));
  expect(at20k).toBeLessThan(50);
  const [at50k, at400k] = bestOfPair(fn, shape(50000), shape(400000));
  expect(at400k).toBeLessThan(800);
  expect(at400k).toBeLessThanOrEqual(24 * Math.max(at50k, 1));
};

// Quadratic on the regexes phax used before (`\s*[\r\n]+\s*`, `\s+$`): a long run of spaces that
// no line break ends, or that a letter follows.
const QUADRATIC_BEFORE: ReadonlyArray<readonly [string, Fn, (n: number) => string]> = [
  ["collapseLineBreakRuns cr-or-lf on n spaces", collapseCrOrLf, spaces],
  ["collapseLineBreakRuns cr-or-lf on n spaces then a letter", collapseCrOrLf, spacesThenLetter],
  ["collapseLineBreakRuns lf on n spaces", collapseLf, spaces],
  ["collapseLineBreakRuns lf on n spaces then a letter", collapseLf, spacesThenLetter],
  ["trimTrailingWhitespace on n spaces then a letter", trimTrailingWhitespace, spacesThenLetter],
];

describe("whitespace helpers run in linear time", () => {
  for (const [name, fn, shape] of QUADRATIC_BEFORE) {
    it(name, () => runsInLinearTime(fn, shape));
  }
});
