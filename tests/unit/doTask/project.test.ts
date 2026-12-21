import { isDeepStrictEqual } from "node:util";
import { Result } from "effect";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  deriveShortName,
  projectDoTask,
  resolveTaskAssignment,
} from "../../../src/domain/doTask/project.js";
import { readPhaseHeaders } from "../../../src/domain/plan/phaseHeader.js";
import { locatePlanSections, phaseHeadingIds } from "../../../src/domain/plan/sections.js";
import { PHASE_MODEL_POLICY } from "../../../src/domain/routing/phaseModelPolicy.js";
import type { DoTaskFile } from "../../../src/schemas/doTask.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import { decodePhaxPlanFile } from "../../../src/schemas/phaxPlan.js";
import { checkProperty, propertyTimeout } from "../../helpers/property/harness.js";

const TASK: DoTaskFile = {
  $schema: currentSchemaUrl("do-task"),
  title: "Export invoices as CSV from the billing page",
  intent: "Add a CSV export of invoices to the billing page.\nUse the ledger's minor units.",
  gateProfile: "standard",
  model: null,
  effort: null,
  plannedFilesToCreate: ["src/app/exportInvoices.ts", "src/app/exportInvoices.test.ts"],
  plannedFilesToEdit: ["docs/export.md"],
  optionalFilesToEdit: ["src/app/index.ts"],
  commit: {
    subject: "feat(billing): export invoices as CSV",
    body: "Adds the CSV export use case and documents it.",
  },
};

const NAME = deriveShortName(TASK.title);

describe("projectDoTask", () => {
  const assignment = resolveTaskAssignment(TASK);
  const { plan, planMd } = projectDoTask(TASK, assignment, NAME);

  it("projects a one-phase plan that decodes as phax-plan with the task's lists, commit and profile", () => {
    const decoded = decodePhaxPlanFile({ $schema: currentSchemaUrl("phax-plan"), ...plan });
    expect(Result.isSuccess(decoded)).toBe(true);
    expect(plan.run).toEqual({
      shortName: "export-invoices-as-csv",
      title: TASK.title,
      branch: "phax/export-invoices-as-csv",
      requiredCommands: [],
      gateProfile: "standard",
    });
    expect(plan.phases).toHaveLength(1);
    const [phase] = plan.phases;
    expect(phase).toEqual({
      id: "phase-01",
      title: TASK.title,
      model: PHASE_MODEL_POLICY.defaultAssignment.model,
      effort: PHASE_MODEL_POLICY.defaultAssignment.effort,
      planMarkdownAnchor: "#phase-01-task",
      plannedFilesToCreate: TASK.plannedFilesToCreate,
      plannedFilesToEdit: TASK.plannedFilesToEdit,
      optionalFilesToEdit: TASK.optionalFilesToEdit,
      mode: "headless",
      acceptance: null,
      testLines: [],
      commit: TASK.commit,
    });
  });

  it("renders a plan.md whose phase section the plan-sections rule locates", () => {
    const located = locatePlanSections(planMd, plan.phases);
    expect(Result.isSuccess(located)).toBe(true);
    if (Result.isFailure(located)) return;
    expect([...located.success.sections.keys()]).toEqual(["phase-01"]);
    const section = located.success.sections.get("phase-01") ?? "";
    expect(section).toContain(
      "## phase-01 — Export invoices as CSV from the billing page {#phase-01-task}",
    );
    expect(section).toContain(`**Recommended model:** ${assignment.model}`);
    expect(section).toContain(TASK.intent);
    expect(section).toContain("- src/app/exportInvoices.ts");
    expect(located.success.preamble).toContain("## Gate profile\n\n`standard`");
  });

  // Caller text that would split a section if it were Markdown: headings, phase headings,
  // fences of any length and header labels.
  const hostileLine = fc.constantFrom(
    "# Heading",
    "## phase-02 — Another phase {#phase-02-other}",
    "## phase-01 — Again",
    "### Commit body",
    "```",
    "````md",
    "`````",
    "~~~",
    "**Mode:** interactive",
    "**Acceptance phase:** passed by phase-02",
    "---",
    "inline `code` and ``more``",
  );
  const insertions = fc.record({
    intent: fc.array(hostileLine, { maxLength: 6 }),
    body: fc.array(hostileLine, { maxLength: 6 }),
  });

  it(
    "keeps the located sections and the plan whatever headings or backtick runs the intent and body hold",
    () => {
      checkProperty(insertions, ({ intent, body }) => {
        const task: DoTaskFile = {
          ...TASK,
          intent: [TASK.intent, ...intent].join("\n"),
          commit: { ...TASK.commit, body: [TASK.commit.body, ...body].join("\n") },
        };
        const projected = projectDoTask(task, assignment, NAME);
        const located = locatePlanSections(projected.planMd, projected.plan.phases);
        if (Result.isFailure(located)) return false;
        const section = located.success.sections.get("phase-01") ?? "";
        const before = locatePlanSections(planMd, plan.phases);
        if (Result.isFailure(before)) return false;
        const headers = readPhaseHeaders(projected.planMd);
        return (
          isDeepStrictEqual([...located.success.sections.keys()], ["phase-01"]) &&
          isDeepStrictEqual(phaseHeadingIds(projected.planMd), ["phase-01"]) &&
          located.success.preamble === before.success.preamble &&
          section.includes(task.intent) &&
          section.includes(task.commit.body) &&
          headers.length === 1 &&
          headers[0]?.mode === null &&
          headers[0]?.acceptancePhase === null &&
          isDeepStrictEqual(projected.plan, {
            ...plan,
            phases: [{ ...plan.phases[0], commit: task.commit }],
          })
        );
      });
    },
    propertyTimeout(),
  );
});

describe("deriveShortName", () => {
  it.each([
    ["Export invoices as CSV from the billing page", "export-invoices-as-csv"],
    ["Fix it", "fix-it"],
    ["Fix the typo in the export docs", "fix-the-typo-in"],
    ["Élan vital: café", "elan-vital-cafe"],
    ["2026 roadmap update now please", "roadmap-update-now-please"],
    ["!!! ???", "task"],
    ["1234", "task"],
  ])("gives %j the short name %j", (title, name) => {
    expect(deriveShortName(title)).toBe(name);
  });
});

describe("resolveTaskAssignment", () => {
  const fallback = PHASE_MODEL_POLICY.defaultAssignment;
  it.each([
    [
      { model: "claude-opus-5-5", effort: "high" },
      { model: "claude-opus-5-5", effort: "high", modelSource: "task", effortSource: "task" },
    ],
    [
      { model: null, effort: null },
      {
        model: fallback.model,
        effort: fallback.effort,
        modelSource: "catalog",
        effortSource: "catalog",
      },
    ],
    // The two mixed documents: each value keeps its own source.
    [
      { model: "claude-opus-5-5", effort: null },
      {
        model: "claude-opus-5-5",
        effort: fallback.effort,
        modelSource: "task",
        effortSource: "catalog",
      },
    ],
    [
      { model: null, effort: "max" },
      { model: fallback.model, effort: "max", modelSource: "catalog", effortSource: "task" },
    ],
  ] as const)("resolves %j to %j", (document, expected) => {
    expect(resolveTaskAssignment(document)).toEqual(expected);
  });
});
