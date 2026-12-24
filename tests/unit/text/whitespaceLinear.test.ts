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

const best = (fn: Fn, text: string): number => {
  let result = Infinity;
  for (let i = 0; i < 7; i++) result = Math.min(result, time(fn, text));
  return result;
};

// The 200k ceiling is 400 ms, not the 100 ms of spec §8. A CI runner that runs the suite in parallel
// is about four times slower than a developer machine: the finalize title parser took 106 ms at 200k
// there, and 28 ms on a laptop. A quadratic shape already takes about 150 ms at 20k, so it takes
// seconds at 200k and still fails this ceiling, and the ratio check fails it too.
const runsInLinearTime = (fn: Fn, shape: (n: number) => string): void => {
  expect(time(fn, shape(20000))).toBeLessThan(50);
  const at100k = best(fn, shape(100000));
  const at200k = best(fn, shape(200000));
  expect(at200k).toBeLessThan(400);
  expect(at200k).toBeLessThanOrEqual(3 * Math.max(at100k, 5));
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
