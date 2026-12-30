// The applied settings of a call's finish over the project's: each value and its source, the
// project's publication level, the steps left out, and the publish configuration a finish's level
// gives. Hand-written tables, written before the function.
import { describe, expect, it } from "vitest";
import { publishConfigUnder, resolveFinish } from "../../../src/domain/finish/resolveFinish.js";
import type { ResolvedPublishConfig } from "../../../src/schemas/phaxConfig.js";

type Input = Parameters<typeof resolveFinish>[0];
type Project = Input["project"];
type Finish = NonNullable<Input["finish"]>;
type Overrides = Finish["overrides"];
type Applied = ReturnType<typeof resolveFinish>;
type Level = Applied["publish"]["value"];

/** A project that publishes a pull request, with both reviews as given. */
const projectWith = (complianceReview: boolean, codeReview: boolean): Project => ({
  complianceReview,
  codeReview,
  publish: { auto: true, pushBranch: true, createPullRequest: true },
});

const finish = (overrides: Overrides, id = "f"): Finish => ({ id, overrides });

describe("resolveFinish: the reviews", () => {
  // profile-skips-and-keeps: (a) every combination of project on/off and finish unset/false/true.
  const rows: ReadonlyArray<
    readonly [project: boolean, finish: boolean | undefined, value: boolean, source: string]
  > = [
    [false, undefined, false, "project"],
    [false, false, false, "finish"],
    [false, true, true, "finish"],
    [true, undefined, true, "project"],
    [true, false, false, "finish"],
    [true, true, true, "finish"],
  ];

  it.each(rows)(
    "compliance: project %s, finish %s → %s from %s",
    (projectOn, finishSets, value, source) => {
      for (const codeReview of [false, true]) {
        const applied = resolveFinish({
          project: projectWith(projectOn, codeReview),
          finish: finish(
            finishSets === undefined ? { codeReview } : { complianceReview: finishSets },
          ),
        });
        expect(applied.complianceReview).toEqual({ value, source });
      }
    },
  );

  it.each(rows)(
    "code review: project %s, finish %s → %s from %s",
    (projectOn, finishSets, value, source) => {
      for (const complianceReview of [false, true]) {
        const applied = resolveFinish({
          project: projectWith(complianceReview, projectOn),
          finish: finish(
            finishSets === undefined ? { complianceReview } : { codeReview: finishSets },
          ),
        });
        expect(applied.codeReview).toEqual({ value, source });
      }
    },
  );
});

describe("resolveFinish: the publication", () => {
  // no-profile-is-base: (b) the project's level, without a finish.
  const levels: ReadonlyArray<readonly [Project["publish"], Level]> = [
    [{ auto: false, pushBranch: true, createPullRequest: true }, "none"],
    [{ auto: false, pushBranch: true, createPullRequest: false }, "none"],
    [{ auto: false, pushBranch: false, createPullRequest: false }, "none"],
    [{ auto: true, pushBranch: false, createPullRequest: false }, "none"],
    [{ auto: true, pushBranch: true, createPullRequest: false }, "push"],
    [{ auto: true, pushBranch: true, createPullRequest: true }, "pull-request"],
    // The odd combination is recorded as pull-request, although the run pushes nothing itself.
    [{ auto: true, pushBranch: false, createPullRequest: true }, "pull-request"],
  ];

  it.each(levels)("without a finish, publish %j is the level %s", (publish, level) => {
    const applied = resolveFinish({
      project: { complianceReview: true, codeReview: true, publish },
      finish: null,
    });
    expect(applied.publish).toEqual({ value: level, source: "project" });
  });

  // (c) the value and source follow the reviews' rule, the project's value being its level.
  it.each(levels)("publish %j (%s) under each finish level", (publish, projectLevel) => {
    const project: Project = { complianceReview: true, codeReview: true, publish };
    expect(resolveFinish({ project, finish: finish({ codeReview: true }) }).publish).toEqual({
      value: projectLevel,
      source: "project",
    });
    for (const level of ["none", "push", "pull-request"] as const) {
      expect(resolveFinish({ project, finish: finish({ publish: level }) }).publish).toEqual({
        value: level,
        source: "finish",
      });
    }
  });
});

describe("resolveFinish: the steps left out", () => {
  const PR = { auto: true, pushBranch: true, createPullRequest: true };
  const PUSH = { auto: true, pushBranch: true, createPullRequest: false };
  const NONE = { auto: false, pushBranch: true, createPullRequest: true };

  // push-only: (d) a step is left out when the project turns it on and the applied value is off.
  const rows: ReadonlyArray<
    readonly [name: string, project: Project, overrides: Overrides, leftOut: Applied["leftOut"]]
  > = [
    [
      "nothing off",
      { complianceReview: true, codeReview: true, publish: PR },
      { codeReview: true },
      [],
    ],
    [
      "both reviews and the pull request",
      { complianceReview: true, codeReview: true, publish: PR },
      { complianceReview: false, codeReview: false, publish: "none" },
      ["compliance-review", "code-review", "pull-request"],
    ],
    [
      "the pull request, pushing only",
      { complianceReview: true, codeReview: true, publish: PR },
      { publish: "push" },
      ["pull-request"],
    ],
    [
      "the code review and the pull request",
      { complianceReview: true, codeReview: true, publish: PR },
      { codeReview: false, publish: "push" },
      ["code-review", "pull-request"],
    ],
    [
      "the push of a project that pushes only",
      { complianceReview: true, codeReview: true, publish: PUSH },
      { complianceReview: false, publish: "none" },
      ["compliance-review", "push"],
    ],
    [
      "nothing, when a push-only project's finish opens a pull request",
      { complianceReview: true, codeReview: true, publish: PUSH },
      { publish: "pull-request" },
      [],
    ],
    [
      "no publication of a project that publishes nothing",
      { complianceReview: true, codeReview: true, publish: NONE },
      { complianceReview: false, publish: "none" },
      ["compliance-review"],
    ],
    [
      "the compliance review alone",
      { complianceReview: true, codeReview: false, publish: PR },
      { complianceReview: false, codeReview: false },
      ["compliance-review"],
    ],
  ];

  it.each(rows)("%s", (_name, project, overrides, leftOut) => {
    expect(resolveFinish({ project, finish: finish(overrides) }).leftOut).toEqual(leftOut);
  });

  // project-off-unchanged: (g) a step the project turns off is never left out, whatever the finish.
  const shapes: ReadonlyArray<Overrides> = [
    { complianceReview: false },
    { complianceReview: true },
    { codeReview: false },
    { codeReview: true },
    { publish: "none" },
    { publish: "push" },
    { publish: "pull-request" },
    { complianceReview: false, codeReview: false },
    { complianceReview: true, codeReview: true },
    { complianceReview: false, codeReview: true, publish: "none" },
    { complianceReview: true, codeReview: false, publish: "push" },
    { complianceReview: false, codeReview: false, publish: "none" },
    { complianceReview: true, codeReview: true, publish: "pull-request" },
  ];
  const allOff: Project = {
    complianceReview: false,
    codeReview: false,
    publish: { auto: false, pushBranch: false, createPullRequest: false },
  };

  it.each(shapes)("a project with every step off leaves nothing out under %j", (overrides) => {
    expect(resolveFinish({ project: allOff, finish: finish(overrides) }).leftOut).toEqual([]);
  });

  it.each(shapes)("a project's step that is off is not left out under %j", (overrides) => {
    const project: Project = { complianceReview: false, codeReview: true, publish: PUSH };
    const leftOut = resolveFinish({ project, finish: finish(overrides) }).leftOut;
    expect(leftOut).not.toContain("compliance-review");
    expect(leftOut).not.toContain("pull-request");
  });
});

describe("resolveFinish: without a finish", () => {
  // no-profile-is-base: (e) the id is null, every source is project and nothing is left out.
  const projects: ReadonlyArray<readonly [Project, Applied]> = [
    [
      projectWith(true, true),
      {
        id: null,
        complianceReview: { value: true, source: "project" },
        codeReview: { value: true, source: "project" },
        publish: { value: "pull-request", source: "project" },
        leftOut: [],
      },
    ],
    [
      {
        complianceReview: false,
        codeReview: true,
        publish: { auto: true, pushBranch: true, createPullRequest: false },
      },
      {
        id: null,
        complianceReview: { value: false, source: "project" },
        codeReview: { value: true, source: "project" },
        publish: { value: "push", source: "project" },
        leftOut: [],
      },
    ],
    [
      {
        complianceReview: false,
        codeReview: false,
        publish: { auto: false, pushBranch: true, createPullRequest: true },
      },
      {
        id: null,
        complianceReview: { value: false, source: "project" },
        codeReview: { value: false, source: "project" },
        publish: { value: "none", source: "project" },
        leftOut: [],
      },
    ],
  ];

  it.each(projects)("%j", (project, applied) => {
    expect(resolveFinish({ project, finish: null })).toEqual(applied);
  });

  it("a finish carries its id", () => {
    expect(
      resolveFinish({ project: projectWith(true, true), finish: finish({}, "light") }).id,
    ).toBe("light");
  });
});

describe("resolveFinish: a finish restating the project's values", () => {
  // (f) metamorphic: the same values as no finish, every source finish, nothing left out.
  const projects: ReadonlyArray<readonly [Project, Level]> = [
    [projectWith(true, true), "pull-request"],
    [projectWith(false, true), "pull-request"],
    [
      {
        complianceReview: true,
        codeReview: false,
        publish: { auto: true, pushBranch: true, createPullRequest: false },
      },
      "push",
    ],
    [
      {
        complianceReview: false,
        codeReview: false,
        publish: { auto: false, pushBranch: false, createPullRequest: false },
      },
      "none",
    ],
  ];

  it.each(projects)("%j", (project, level) => {
    const base = resolveFinish({ project, finish: null });
    const restated = resolveFinish({
      project,
      finish: finish({
        complianceReview: project.complianceReview,
        codeReview: project.codeReview,
        publish: level,
      }),
    });
    expect(restated.complianceReview.value).toBe(base.complianceReview.value);
    expect(restated.codeReview.value).toBe(base.codeReview.value);
    expect(restated.publish.value).toBe(base.publish.value);
    expect(restated.complianceReview.source).toBe("finish");
    expect(restated.codeReview.source).toBe("finish");
    expect(restated.publish.source).toBe("finish");
    expect(restated.leftOut).toEqual([]);
    expect(base.leftOut).toEqual([]);
  });
});

describe("publishConfigUnder", () => {
  // push-only: (h) the project's config under a project source; a finish's level rewrites only
  // auto, pushBranch and createPullRequest.
  const projectPublish: ResolvedPublishConfig = {
    auto: false,
    remote: "upstream",
    provider: "github",
    pushBranch: false,
    createPullRequest: true,
    baseBranch: "develop",
    title: "Run {shortName}",
  };
  const kept = {
    remote: "upstream",
    provider: "github",
    baseBranch: "develop",
    title: "Run {shortName}",
  };

  const under = (overrides: Overrides) =>
    publishConfigUnder(
      resolveFinish({
        project: { complianceReview: true, codeReview: true, publish: projectPublish },
        finish: finish(overrides),
      }),
      projectPublish,
    );

  it("answers the project's config unchanged when the finish does not set publish", () => {
    expect(under({ codeReview: false })).toEqual(projectPublish);
    expect(
      publishConfigUnder(
        resolveFinish({
          project: { complianceReview: true, codeReview: true, publish: projectPublish },
          finish: null,
        }),
        projectPublish,
      ),
    ).toEqual(projectPublish);
  });

  const levels: ReadonlyArray<
    readonly [Level, Pick<ResolvedPublishConfig, "auto" | "pushBranch" | "createPullRequest">]
  > = [
    ["none", { auto: false, pushBranch: false, createPullRequest: true }],
    ["push", { auto: true, pushBranch: true, createPullRequest: false }],
    ["pull-request", { auto: true, pushBranch: true, createPullRequest: true }],
  ];

  it.each(levels)("a finish level of %s answers %j", (level, switches) => {
    expect(under({ publish: level })).toEqual({ ...kept, ...switches });
  });

  it("keeps a project without a base branch or a title without them", () => {
    const bare: ResolvedPublishConfig = {
      auto: true,
      remote: "origin",
      provider: "github",
      pushBranch: true,
      createPullRequest: true,
    };
    const applied = resolveFinish({
      project: { complianceReview: true, codeReview: true, publish: bare },
      finish: finish({ publish: "push" }),
    });
    expect(publishConfigUnder(applied, bare)).toEqual({
      auto: true,
      remote: "origin",
      provider: "github",
      pushBranch: true,
      createPullRequest: false,
    });
  });
});
