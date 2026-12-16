import { describe, it, expect } from "vitest";
import { Result } from "effect";
import { finalizeExtractedPlan } from "../../src/domain/plan/finalize.js";
import type { ExtractedPhaxPlan } from "../../src/schemas/phaxPlan.js";
import { PlanValidationError } from "../../src/domain/errors.js";

function makeExtracted(overrides?: Partial<ExtractedPhaxPlan>): ExtractedPhaxPlan {
  return {
    version: 1,
    run: { shortName: "my-run", title: "My Run", requiredCommands: [], gateProfile: "standard" },
    phases: [
      {
        id: "phase-01",
        model: "claude-sonnet-4-6",
        effort: "low",
        planMarkdownAnchor: "#phase-01-alpha",
        plannedFilesToCreate: [],
        plannedFilesToEdit: [],
        optionalFilesToEdit: [],
        mode: "headless",
        acceptance: null,
        testLines: [],
        commit: { subject: "feat: phase-01", body: "body" },
      },
    ],
    ...overrides,
  };
}

// The plan's gate-profile declaration, which finalize reads from plan.md.
const DECLARED = ["## Gate profile", "", "`standard`", ""];

const PLAN_MD_ONE_PHASE = [
  "# Plan — My Run",
  "",
  ...DECLARED,
  "## phase-01 — Alpha phase {#phase-01-alpha}",
  "",
  "Some content.",
].join("\n");

describe("finalizeExtractedPlan", () => {
  it("keeps the extraction contract's version out of the in-memory plan", () => {
    const result = finalizeExtractedPlan(makeExtracted(), PLAN_MD_ONE_PHASE);
    if (Result.isFailure(result)) throw new Error("unexpected Left");
    expect(result.success.plan).not.toHaveProperty("version");
    expect(Object.keys(result.success.plan)).toEqual(["run", "phases"]);
  });

  it("derives phase titles from headings", () => {
    const result = finalizeExtractedPlan(makeExtracted(), PLAN_MD_ONE_PHASE);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.plan.phases[0]!.title).toBe("Alpha phase");
    }
  });

  it("slugifies shortName and sets branch", () => {
    const extracted = makeExtracted({
      run: {
        shortName: "My Fancy Run!",
        title: "My Fancy Run",
        requiredCommands: [],
        gateProfile: "standard",
      },
    });
    const result = finalizeExtractedPlan(extracted, PLAN_MD_ONE_PHASE);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.plan.run.shortName).toBe("my-fancy-run");
      expect(result.success.plan.run.branch).toBe("phax/my-fancy-run");
    }
  });

  it("falls back to title slug when shortName cannot be slugified", () => {
    const extracted = makeExtracted({
      run: {
        shortName: "!!!",
        title: "fallback title",
        requiredCommands: [],
        gateProfile: "standard",
      },
    });
    const result = finalizeExtractedPlan(extracted, PLAN_MD_ONE_PHASE);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.plan.run.shortName).toBe("fallback-title");
      expect(result.success.plan.run.branch).toBe("phax/fallback-title");
    }
  });

  it("returns PlanValidationError when a phase has no matching heading", () => {
    const extracted = makeExtracted({
      phases: [
        {
          id: "phase-02",
          model: "claude-sonnet-4-6",
          effort: "low",
          planMarkdownAnchor: "#phase-02-missing",
          plannedFilesToCreate: [],
          plannedFilesToEdit: [],
          optionalFilesToEdit: [],
          mode: "headless",
          acceptance: null,
          testLines: [],
          commit: { subject: "feat: phase-02", body: "body" },
        },
      ],
    });
    const result = finalizeExtractedPlan(extracted, PLAN_MD_ONE_PHASE);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(PlanValidationError);
      expect(result.failure.message).toContain("phase-02");
    }
  });

  it("detects phase anchors from headings", () => {
    const planMd = [
      "# Plan",
      "",
      ...DECLARED,
      "## phase-01 — Alpha {#phase-01-alpha}",
      "",
      "## phase-02 — Beta {#phase-02-beta}",
    ].join("\n");
    const extracted = makeExtracted({
      phases: [
        {
          id: "phase-01",
          model: "claude-sonnet-4-6",
          effort: "low",
          planMarkdownAnchor: "#phase-01-alpha",
          plannedFilesToCreate: [],
          plannedFilesToEdit: [],
          optionalFilesToEdit: [],
          mode: "headless",
          acceptance: null,
          testLines: [],
          commit: { subject: "feat: phase-01", body: "body" },
        },
        {
          id: "phase-02",
          model: "claude-sonnet-4-6",
          effort: "low",
          planMarkdownAnchor: "#phase-02-beta",
          plannedFilesToCreate: [],
          plannedFilesToEdit: [],
          optionalFilesToEdit: [],
          mode: "headless",
          acceptance: null,
          testLines: [],
          commit: { subject: "feat: phase-02", body: "body" },
        },
      ],
    });
    const result = finalizeExtractedPlan(extracted, planMd);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.detectedAnchors).toEqual(["phase-01", "phase-02"]);
      expect(result.success.warnings).toHaveLength(0);
    }
  });

  // Found by the plan-parser round-trip property: a `## phase-NN` that is not a root-level heading
  // (mid-line in prose, inside a list item or a code block) is no phase anchor.
  it("detects only root-level phase headings, not `## phase-NN` written elsewhere", () => {
    const planMd = [
      "# Plan",
      "",
      ...DECLARED,
      "## phase-01 — Alpha {#phase-01-alpha}",
      "",
      "Some content, then ## phase-03 mid-line.",
      "",
      "- an item",
      "  ## phase-04 — Inside a list {#phase-04-list}",
      "",
      "```md",
      "## phase-05 — Inside a fence {#phase-05-fence}",
      "```",
    ].join("\n");
    const result = finalizeExtractedPlan(makeExtracted(), planMd);
    if (Result.isFailure(result)) throw new Error(result.failure.message);
    expect(result.success.detectedAnchors).toEqual(["phase-01"]);
    expect(result.success.warnings).toEqual([]);
  });

  // A heading-shaped line for the same phase inside a fenced code block or an HTML block, after
  // the real heading, is an example in the plan's prose: it never renames the phase.
  it("takes a phase title from its root-level heading, not from a fenced or HTML example", () => {
    const planMd = [
      "# Plan",
      "",
      ...DECLARED,
      "## phase-01 — Alpha phase {#phase-01-alpha}",
      "",
      "A phase heading looks like this:",
      "",
      "```md",
      "## phase-01 — Example {#phase-01-example}",
      "```",
      "",
      "<div>",
      "## phase-01 — Html example {#phase-01-html}",
      "</div>",
    ].join("\n");
    const result = finalizeExtractedPlan(makeExtracted(), planMd);
    if (Result.isFailure(result)) throw new Error(result.failure.message);
    expect(result.success.plan.phases[0]!.title).toBe("Alpha phase");
    expect(result.success.detectedAnchors).toEqual(["phase-01"]);
  });

  it("emits a warning when phase count differs from detected anchors", () => {
    const planMd = [
      "# Plan",
      "",
      ...DECLARED,
      "## phase-01 — Alpha {#phase-01-alpha}",
      "",
      "## phase-02 — Beta {#phase-02-beta}",
    ].join("\n");
    const extracted = makeExtracted({
      phases: [
        {
          id: "phase-01",
          model: "claude-sonnet-4-6",
          effort: "low",
          planMarkdownAnchor: "#phase-01-alpha",
          plannedFilesToCreate: [],
          plannedFilesToEdit: [],
          optionalFilesToEdit: [],
          mode: "headless",
          acceptance: null,
          testLines: [],
          commit: { subject: "feat: phase-01", body: "body" },
        },
      ],
    });
    const result = finalizeExtractedPlan(extracted, planMd);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.warnings.length).toBeGreaterThan(0);
      expect(result.success.warnings[0]).toContain("2 detected phase anchor");
    }
  });

  it("takes the run's gate profile from plan.md, whatever the extracted plan says", () => {
    const planMd = PLAN_MD_ONE_PHASE.replace("`standard`", "`light`");
    const result = finalizeExtractedPlan(makeExtracted(), planMd);
    if (Result.isFailure(result)) throw new Error(result.failure.message);
    expect(result.success.plan.run.gateProfile).toBe("light");
  });

  it("refuses a plan.md that declares no gate profile", () => {
    const planMd = PLAN_MD_ONE_PHASE.replace(DECLARED.join("\n"), "");
    const result = finalizeExtractedPlan(makeExtracted(), planMd);
    if (Result.isSuccess(result)) throw new Error("unexpected Right");
    expect(result.failure.message).toBe("the plan declares no gate profile in `## Gate profile`");
  });

  it("preserves titles with double quotes", () => {
    const planMd = [
      "# Plan",
      "",
      ...DECLARED,
      '## phase-01 — Guard "all I/O goes through a port" {#phase-01-quoted}',
    ].join("\n");
    const extracted = makeExtracted({
      phases: [
        {
          id: "phase-01",
          model: "claude-sonnet-4-6",
          effort: "low",
          planMarkdownAnchor: "#phase-01-quoted",
          plannedFilesToCreate: [],
          plannedFilesToEdit: [],
          optionalFilesToEdit: [],
          mode: "headless",
          acceptance: null,
          testLines: [],
          commit: { subject: "feat: phase-01", body: "body" },
        },
      ],
    });
    const result = finalizeExtractedPlan(extracted, planMd);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.plan.phases[0]!.title).toBe('Guard "all I/O goes through a port"');
    }
  });
});
