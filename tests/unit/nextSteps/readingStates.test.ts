// Which answer states a reading of an artifact, a plan or a run's findings falls in. The steps of
// each state are held to coverage.json by coverageStates.test.ts, so only the choice is tested here.
import { describe, expect, it } from "vitest";
import { standingStatesOf } from "../../../src/domain/nextSteps/artifactSteps.js";
import { findingListStatesOf } from "../../../src/domain/nextSteps/findingSteps.js";
import { lintStatesOf, overviewStatesOf } from "../../../src/domain/nextSteps/planSteps.js";

const PATH = "docs/plans/2609091413-plan-prune-plan.md";
const RUN = "gate-retry";

type Standing = Parameters<typeof standingStatesOf>[0];
type Linted = Parameters<typeof lintStatesOf>[0];
type Read = Parameters<typeof overviewStatesOf>[0];
type Findings = Parameters<typeof findingListStatesOf>[1];

describe("where an artifact stands", () => {
  const draft: Standing = {
    path: PATH,
    kind: "plan",
    status: "Draft",
    approvalStands: false,
    sidecar: "none",
    questions: "settled",
    planned: false,
  };
  const approved: Standing = { ...draft, status: "Approved", approvalStands: true };
  const edited: Standing = { ...draft, status: "Approved" };

  it.each<readonly [string, Standing, readonly string[]]>([
    ["a Draft with an open question", { ...draft, questions: "open" }, ["draft/open-questions"]],
    ["a settled Draft spec", { ...draft, kind: "spec" }, ["draft/spec"]],
    ["a settled Draft plan", draft, ["draft/plan"]],
    ["an Approved spec", { ...approved, kind: "spec" }, ["approved/spec"]],
    ["an Approved spec with its plan", { ...approved, kind: "spec", planned: true }, []],
    ["an Approved plan", approved, ["approved/plan"]],
    ["a Stale plan", { ...draft, status: "Stale" }, ["stale"]],
    ["a spec edited since its approval", { ...edited, kind: "spec" }, ["edited/spec"]],
    ["a plan edited since its approval", edited, ["edited/plan"]],
    ["an edited plan with an open question", { ...edited, questions: "open" }, []],
    ["an older sidecar, whatever else holds", { ...approved, sidecar: "older" }, ["older-shape"]],
    ["a sidecar that needs an edit", { ...draft, sidecar: "broken" }, []],
    ["questions that do not read", { ...draft, questions: "unreadable" }, []],
    ["a Completed plan", { ...draft, status: "Completed" }, ["finished"]],
    [
      "an Abandoned plan with an older sidecar",
      { ...draft, status: "Abandoned", sidecar: "older" },
      ["finished"],
    ],
  ])("%s", (_name, artifact, states) => {
    expect(Object.keys(standingStatesOf(artifact))).toEqual(states);
  });
});

describe("what a lint finds a plan to be", () => {
  const clean: Linted = {
    path: PATH,
    status: "Draft",
    tracked: true,
    headless: false,
    errors: false,
  };
  const refused: Linted = { ...clean, errors: true };

  it.each<readonly [string, Linted, readonly string[]]>([
    ["a clean Draft", clean, ["clean/draft"]],
    ["a clean Approved plan", { ...clean, status: "Approved" }, ["clean/approved"]],
    ["a clean Stale plan", { ...clean, status: "Stale" }, []],
    ["a clean Draft outside docs/plans/", { ...clean, tracked: false }, []],
    ["a clean plan without frontmatter", { ...clean, status: null, tracked: false }, []],
    [
      "a clean Approved plan outside docs/plans/",
      { ...clean, status: "Approved", tracked: false },
      ["clean/approved"],
    ],
    ["errors in a headless Draft", { ...refused, headless: true }, ["errors/headless"]],
    [
      "errors in a headless Approved plan",
      { ...refused, status: "Approved", headless: true },
      ["errors/headless-settled"],
    ],
    [
      "errors in a headless Stale plan",
      { ...refused, status: "Stale", headless: true },
      ["errors/headless-settled"],
    ],
    [
      "errors in a plan whose status does not read, a sidecar beside it",
      { ...refused, status: null, headless: true },
      ["errors/hand-authored"],
    ],
    ["errors in a plan written by hand", refused, ["errors/hand-authored"]],
    [
      "errors in a plan outside docs/plans/, a sidecar beside it",
      { ...refused, tracked: false, headless: true },
      ["errors/hand-authored"],
    ],
    ["errors in a Completed plan", { ...refused, status: "Completed", headless: true }, []],
  ])("%s", (_name, plan, states) => {
    expect(Object.keys(lintStatesOf(plan))).toEqual(states);
  });
});

describe("what an overview finds a plan to be", () => {
  const draft: Read = { path: PATH, status: "Draft", tracked: true };

  it.each<readonly [string, Read, readonly string[]]>([
    ["a Draft", draft, ["draft"]],
    ["an Approved plan", { ...draft, status: "Approved" }, ["approved"]],
    ["a Stale plan", { ...draft, status: "Stale" }, ["stale"]],
    ["a Completed plan", { ...draft, status: "Completed" }, ["other"]],
    ["a Draft outside docs/plans/", { ...draft, tracked: false }, ["other"]],
    ["a plan without frontmatter", { ...draft, status: null, tracked: false }, ["other"]],
  ])("%s", (_name, plan, states) => {
    expect(Object.keys(overviewStatesOf(plan))).toEqual(states);
  });
});

describe("what a list finds a run's findings to be", () => {
  const settled = { source: "code-review", fate: "dismissed", landed: null } as const;
  const open = { ...settled, fate: "open" } as const;
  const compliance = { ...open, source: "compliance-review" } as const;
  const fixed = (status: "found" | "ambiguous" | "not-found") =>
    ({ ...settled, fate: "fixed", landed: { status } }) as const;

  it.each<readonly [string, Findings, object]>([
    ["no finding", [], { "all-settled": true }],
    [
      "findings with their fate",
      [
        { id: "F1", ...settled },
        { id: "F2", ...fixed("found") },
      ],
      { "all-settled": true },
    ],
    [
      "open code review findings, in order",
      [
        { id: "F1", ...open },
        { id: "F2", ...settled },
        { id: "F3", ...open },
      ],
      { "open/code-review": { run: RUN, ids: ["F1", "F3"] } },
    ],
    ["an open compliance finding", [{ id: "C1", ...compliance }], { "open/compliance": RUN }],
    [
      "fixes that are lost or found twice",
      [
        { id: "F1", ...fixed("not-found") },
        { id: "F2", ...fixed("ambiguous") },
      ],
      { "fix-lost": { run: RUN, ids: ["F1", "F2"] } },
    ],
    [
      "all three at once",
      [
        { id: "F1", ...open },
        { id: "F2", ...fixed("not-found") },
        { id: "C1", ...compliance },
      ],
      {
        "open/code-review": { run: RUN, ids: ["F1"] },
        "open/compliance": RUN,
        "fix-lost": { run: RUN, ids: ["F2"] },
      },
    ],
  ])("%s", (_name, findings, states) => {
    expect(findingListStatesOf(RUN, findings, "in-review")).toEqual(states);
  });

  it("records the fixes of a run no longer in review, which phax does not commit", () => {
    const findings: Findings = [
      { id: "F1", ...open },
      { id: "C1", ...compliance },
    ];
    expect(findingListStatesOf(RUN, findings, "over")).toEqual({
      "open/code-review-no-longer-in-review": { run: RUN, ids: ["F1"] },
      "open/compliance": RUN,
    });
    expect(findingListStatesOf(RUN, findings, "fix-not-landed")).toEqual({
      "open/code-review-fix-not-landed": RUN,
      "open/compliance": RUN,
    });
  });
});
