// The steps that suggest approving, deciding or reopening an artifact: who they are for, in which
// order, and what they leave for the caller to fill (spec next-steps-as-data §5.26).
import { describe, expect, it } from "vitest";
import {
  approveSteps,
  callArbiter,
  decidedStatesOf,
  decideSteps,
  reopenSteps,
} from "../../../src/domain/nextSteps/artifactSteps.js";
import type { NextStep } from "../../../src/schemas/nextStep.js";
import { declaredSteps } from "../../helpers/declaredSteps.js";

const PATH = "docs/specs/2609091412-plan-prune.md";

/** A step as the table reads it: its words after `phax`, or its command with each missing value
 *  written `<name>`, and who has to agree. */
function row({ argv, why, approval }: NextStep): string {
  const command =
    argv === null ? (/`phax ([^`]*)`/.exec(why)?.[1] ?? why) : argv.slice(1).join(" ");
  return `${argv === null ? "fill" : "run"} | ${command} | ${approval}`;
}

const CALLS = [
  { name: "no --by", by: undefined },
  { name: "--by operator", by: "operator" },
  { name: "a --by that does not read", by: "machine:" },
] as const;

describe.each([
  ["approve", approveSteps],
  ["reopen", reopenSteps],
] as const)("the steps of artifact %s", (gesture, steps) => {
  it.each(CALLS)("give the operator's first, then a machine's to fill, after $name", ({ by }) => {
    expect(steps(PATH, callArbiter(by)).map(row)).toEqual([
      `run | artifact ${gesture} ${PATH} --by operator | operator`,
      `fill | artifact ${gesture} ${PATH} --by machine:<grant> | none`,
    ]);
  });

  it("give the machine's first, filled with the grant of the call, after --by machine", () => {
    expect(steps(PATH, callArbiter("machine:roadmap-loop")).map(row)).toEqual([
      `run | artifact ${gesture} ${PATH} --by machine:roadmap-loop | none`,
      `run | artifact ${gesture} ${PATH} --by operator | operator`,
    ]);
  });

  it("name the grant as the missing value", () => {
    expect(steps(PATH, null)[1].why).toMatch(/`: the grant\.$/);
  });
});

// A verdict always comes from the operator, so neither way is a machine's.
describe("the steps of artifact decide", () => {
  it("are both the operator's: the session, then a verdicts file to fill", () => {
    const steps = decideSteps(PATH);
    expect(steps.map(row)).toEqual([
      `run | artifact decide ${PATH} | operator`,
      `fill | artifact decide ${PATH} --verdicts <verdicts> --by operator | operator`,
    ]);
    expect(steps[1]?.why).toMatch(/`: the verdicts\.$/);
  });
});

describe("the steps after a decide", () => {
  const APPROVE = [
    `run | artifact approve ${PATH} --by operator | operator`,
    `fill | artifact approve ${PATH} --by machine:<grant> | none`,
  ];

  it.each([
    {
      name: "decide again while a question is open",
      kind: "plan",
      open: ["q-keep"],
      expected: [
        `run | artifact decide ${PATH} | operator`,
        `fill | artifact decide ${PATH} --verdicts <verdicts> --by operator | operator`,
      ],
    },
    { name: "approve a spec with none", kind: "spec", open: [], expected: APPROVE },
    {
      name: "check, read, then approve a plan with none",
      kind: "plan",
      open: [],
      expected: [
        `run | plans lint ${PATH} | none`,
        `run | plans overview ${PATH} | none`,
        ...APPROVE,
      ],
    },
  ] as const)("$name", ({ kind, open, expected }) => {
    const states = decidedStatesOf(kind, PATH, open, null);
    expect(declaredSteps("artifact decide", states).map(row)).toEqual(expected);
  });
});
