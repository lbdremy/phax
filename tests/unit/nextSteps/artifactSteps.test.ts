// The steps that suggest approving, deciding or reopening an artifact: who they are for, in which
// order, and what they leave for the caller to fill (spec next-steps-as-data §5.26).
import { describe, expect, it } from "vitest";
import {
  adjustedPlanSteps,
  approvedPlanSteps,
  approvedSpecSteps,
  approveSteps,
  blankPlanSteps,
  blankSpecSteps,
  callArbiter,
  decidedStatesOf,
  decideSteps,
  outdatedApprovalSteps,
  reopenedHandPlanSteps,
  reopenedHandSpecSteps,
  reopenedHeadlessPlanSteps,
  reopenedHeadlessSpecSteps,
  reopenSteps,
  staledPlanSteps,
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

const rows = (steps: readonly NextStep[]) => steps.map(row);
const PLAN = "docs/plans/2609091413-plan-prune-plan.md";

describe("the steps of an approved artifact", () => {
  it("write the spec's plan, from a brief and its place among the spec's plans", () => {
    const [step] = approvedSpecSteps(PATH);
    expect(step?.why).toBe(
      `Write the spec's plan, saying whether it is the last one, with \`phax artifact new plan plan-prune --spec ${PATH} --headless --brief <brief> <last-or-not>\`: the brief and last-or-not (--last or --not-last).`,
    );
    expect(step?.argv).toBeNull();
    expect(step?.approval).toBe("none");
  });

  it("check, run, read then price an approved plan, each without an approval", () => {
    expect(rows(approvedPlanSteps(PLAN))).toEqual([
      `run | plans lint ${PLAN} | none`,
      `run | run --plan ${PLAN} | none`,
      `run | plans overview ${PLAN} | none`,
      `run | plans estimate ${PLAN} | none`,
    ]);
  });
});

/** The approve pair, the operator's first unless the call carried a machine grant. */
const approvePair = (path: string, by: string | undefined) =>
  by === "machine:roadmap-loop"
    ? [
        `run | artifact approve ${path} --by machine:roadmap-loop | none`,
        `run | artifact approve ${path} --by operator | operator`,
      ]
    : [
        `run | artifact approve ${path} --by operator | operator`,
        `fill | artifact approve ${path} --by machine:<grant> | none`,
      ];

const reopenPair = (path: string) => [
  `run | artifact reopen ${path} --by operator | operator`,
  `fill | artifact reopen ${path} --by machine:<grant> | none`,
];

const reading = (path: string) => [
  `run | plans lint ${path} | none`,
  `run | plans overview ${path} | none`,
];

const revise = (path: string) => `fill | artifact revise ${path} --amendment <amendment> | none`;

describe.each([undefined, "operator", "machine:roadmap-loop"])(
  "the steps after a transition given --by %s",
  (by) => {
    const input = { path: PLAN, by: callArbiter(by) };

    it("reopen a stale plan, or check it and approve it again", () => {
      expect(rows(staledPlanSteps(input))).toEqual([
        ...(by === "machine:roadmap-loop"
          ? [
              `run | artifact reopen ${PLAN} --by machine:roadmap-loop | none`,
              `run | artifact reopen ${PLAN} --by operator | operator`,
            ]
          : reopenPair(PLAN)),
        `run | plans lint ${PLAN} | none`,
        ...approvePair(PLAN, by),
      ]);
    });

    it("revise then approve again a reopened headless artifact", () => {
      expect(rows(reopenedHeadlessSpecSteps(input))).toEqual([
        revise(PLAN),
        ...approvePair(PLAN, by),
      ]);
      expect(rows(reopenedHeadlessPlanSteps(input))).toEqual([
        revise(PLAN),
        ...reading(PLAN),
        ...approvePair(PLAN, by),
      ]);
    });

    it("approve again a reopened hand-written artifact, reading a plan first", () => {
      expect(rows(reopenedHandSpecSteps(input))).toEqual(approvePair(PLAN, by));
      expect(rows(reopenedHandPlanSteps(input))).toEqual([
        ...reading(PLAN),
        ...approvePair(PLAN, by),
      ]);
    });
  },
);

describe("the steps of a new, migrated or adjusted artifact", () => {
  it("approve a blank spec, checking a blank plan first", () => {
    expect(rows(blankSpecSteps(PATH))).toEqual(approvePair(PATH, undefined));
    expect(rows(blankPlanSteps(PLAN))).toEqual([
      `run | plans lint ${PLAN} | none`,
      ...approvePair(PLAN, undefined),
    ]);
  });

  it("approve again each outdated artifact, in the order given", () => {
    expect(rows(outdatedApprovalSteps([PATH, PLAN]))).toEqual([
      ...approvePair(PATH, undefined),
      ...approvePair(PLAN, undefined),
    ]);
  });

  it("check, read and approve again an adjusted plan", () => {
    expect(rows(adjustedPlanSteps(PLAN))).toEqual([
      ...reading(PLAN),
      ...approvePair(PLAN, undefined),
    ]);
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
