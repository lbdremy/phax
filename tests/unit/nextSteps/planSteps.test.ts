import { describe, expect, it } from "vitest";
import {
  estimateStatesOf,
  staleReportSteps,
  statusStatesOf,
} from "../../../src/domain/nextSteps/planSteps.js";
import { declaredAnswers } from "../../helpers/declaredSteps.js";

const A = "docs/plans/2611011200-a-plan.md";
const B = "docs/plans/2611011201-b-plan.md";
const APPLY = ["phax", "plans", "status", "--apply"];

const groupOf = (path: string) => [
  null,
  ["phax", "plans", "lint", path],
  ["phax", "artifact", "approve", path, "--by", "operator"],
  null,
];

describe("the steps of several stale plans", () => {
  it("are one group each in the report's order, then --apply once", () => {
    const next = staleReportSteps({ paths: [B, A], applied: false });

    expect(next.map(({ argv }) => argv)).toEqual([...groupOf(B), ...groupOf(A), APPLY]);
    expect(next[0]?.why).toContain(B);
    expect(next[4]?.why).toContain(A);
  });

  it("do not suggest --apply once it has been given", () => {
    const next = staleReportSteps({ paths: [A], applied: true });

    expect(next.map(({ argv }) => argv)).toEqual(groupOf(A));
  });

  it("are none when no plan is stale", () => {
    expect(statusStatesOf([], false)).toEqual({ fresh: true });
  });
});

describe("the states of an estimate", () => {
  const estimated = {
    path: A,
    status: "Approved",
    verdict: "fits",
    unledgeredRuns: 0,
    backfillFailed: false,
  } as const;

  const commandsOf = (states: ReturnType<typeof estimateStatesOf>) =>
    declaredAnswers
      .get("plans estimate")
      ?.steps(states, (steps) => steps)
      .map(({ argv }) => argv?.join(" ") ?? null);

  const run = `phax run --plan ${A}`;
  const backfill = "phax cost backfill";

  it.each([
    { ledgers: "complete", unledgeredRuns: 0, backfillFailed: false, expected: [run] },
    { ledgers: "missing", unledgeredRuns: 2, backfillFailed: false, expected: [run, backfill] },
    { ledgers: "failed", unledgeredRuns: 0, backfillFailed: true, expected: [run, backfill] },
    { ledgers: "both", unledgeredRuns: 2, backfillFailed: true, expected: [run, backfill] },
  ])(
    "add at most one backfill after the plan's step, ledgers $ledgers",
    ({ unledgeredRuns, backfillFailed, expected }) => {
      const states = estimateStatesOf({ ...estimated, unledgeredRuns, backfillFailed });

      expect(commandsOf(states)).toEqual(expected);
    },
  );

  it("suggest only the backfill when a pause is expected", () => {
    const states = estimateStatesOf({ ...estimated, verdict: "wait", unledgeredRuns: 1 });

    expect(commandsOf(states)).toEqual([backfill]);
  });

  it("run a plan that is no artifact, and suggest nothing for a Stale one", () => {
    expect(commandsOf(estimateStatesOf({ ...estimated, status: null }))).toEqual([run]);
    expect(commandsOf(estimateStatesOf({ ...estimated, status: "Stale" }))).toEqual([]);
  });
});
