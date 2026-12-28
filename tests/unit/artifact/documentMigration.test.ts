import { Result } from "effect";
import { describe, expect, it } from "vitest";
import {
  type DocumentMigration,
  type DocumentMigrationDecision,
  decideDocumentMigration,
  documentMigrationCommitBody,
  groupMigratedArtifacts,
} from "../../../src/domain/artifact/documentMigration.js";
import { renderPlanBody } from "../../../src/domain/authoring/renderPlan.js";
import { renderPlanBodyV0_25_0 } from "../../../src/domain/authoring/renderPlanV0_25_0.js";
import { renderPlanBodyV0_26_0 } from "../../../src/domain/authoring/renderPlanV0_26_0.js";
import { renderPlanBodyV0_38_0 } from "../../../src/domain/authoring/renderPlanV0_38_0.js";
import { renderSpecBody } from "../../../src/domain/authoring/renderSpec.js";
import { renderSpecBodyV0_17_0 } from "../../../src/domain/authoring/renderSpecV0_17_0.js";
import { renderSpecBodyV0_25_0 } from "../../../src/domain/authoring/renderSpecV0_25_0.js";
import { SURFACE_SUMMARY_PLACEHOLDER } from "../../../src/schemas/specDocument.js";
import {
  type PlanDocumentV0_25_0Value,
  type PlanDocumentV0_26_0Value,
  type SpecDocumentV0_17_0Value,
  type SpecDocumentV0_25_0Value,
  currentSchemaUrl,
  readDocumentSidecar,
  readSpecDocumentFile,
} from "../../../src/schemas/persisted.js";
import type {
  PlanDocument,
  PlanDocumentWithoutGateProfile,
} from "../../../src/schemas/planDocument.js";
import type { OpenQuestion } from "../../../src/schemas/questions.js";
import { CURRENT_STAMPS } from "../../../src/schemas/release.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";

// Pure decisions of `phax artifact migrate-documents` (spec artifact-decide
// §5.49, §5.50). Every spec, plan and question here is made up.

const SPEC = "docs/specs/2609281200-log-rotation.md";
const SPEC_SIDECAR = "docs/specs/2609281200-log-rotation.json";
const PLAN = "docs/plans/2609261000-plan-prune-store-plan.md";
const PLAN_SIDECAR = "docs/plans/2609261000-plan-prune-store-plan.json";

// A YAML comment and a blank-ish value layout: kept byte for byte.
const SPEC_FRONTMATTER =
  "---\nstatus: Draft\n# kept as written\ndate: 2026-09-28\naudience:   maintainers\nscope: log rotation\n---\n";
const PLAN_FRONTMATTER = "---\nstatus: Approved\nsource-spec: null\n---\n";

function question(id: string, rationale: string): OpenQuestion {
  return {
    id,
    question: `What about ${id}?`,
    options: [
      { id: `${id}-a`, label: "First", abandons: "the second" },
      { id: `${id}-b`, label: "Second", abandons: "the first" },
    ],
    recommendation: `${id}-a`,
    rationale,
  };
}

const OLDER_SPEC: SpecDocumentV0_17_0Value = {
  kind: "spec",
  title: "Log rotation",
  ground: [{ path: "src/app/logs.ts", note: "where logs are written" }],
  context: "Every run writes one log.",
  problem: "Logs pile up.",
  productGoal: { statement: "Keep logs bounded.", guidingRule: "A log is kept while useful." },
  terminology: [],
  requirements: [
    {
      id: "R-rotate",
      title: "Rotate",
      pattern: "event",
      statement: "WHEN a run ends THE system SHALL rotate its log.",
    },
  ],
  surface: [
    {
      surface: "cli: `phax rotate <run>`",
      binding: "normative",
      before: null,
      after: "phax rotate usage-cli\n  rotated usage-cli",
    },
    {
      surface: "config: `phax.json` `logs.keep`",
      binding: "indicative",
      before: '"logs": {}',
      after: '"logs": { "keep": 10 }',
    },
  ],
  nonGoals: [],
  acceptanceCriteria: [
    {
      id: "AC-1",
      name: "Logs rotate",
      given: "a finished run",
      when: "its log is rotated",
      // oxlint-disable-next-line unicorn/no-thenable -- given/when/then data, never awaited
      then: "the log directory stays bounded",
      refs: ["R-rotate"],
    },
  ],
  openQuestions: [
    question("Q1", "Decided by the author on 2026-09-28, daily keeps it simple"),
    question("Q2", "it is the cheaper choice"),
  ],
  planningNote: { settled: [], open: [], constraints: [] },
  docsPage: { kind: "none", why: "the CLI reference covers it" },
};

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

const SPEC_0_17_0_JSON = json({ $schema: schemaUrl("spec-document", "0.17.0"), ...OLDER_SPEC });
const SPEC_PRE_SCHEMA_JSON = json({ version: 1, ...OLDER_SPEC });
const OLDER_SPEC_MD = SPEC_FRONTMATTER + renderSpecBodyV0_17_0(OLDER_SPEC);

// The same spec as spec-document 0.25.0 recorded it: questions arbitrated, no summaries.
const SPEC_0_25_0: SpecDocumentV0_25_0Value = {
  ...OLDER_SPEC,
  openQuestions: [question("Q2", "it is the cheaper choice")],
  arbitratedQuestions: [],
};
const SPEC_0_25_0_JSON = json({ $schema: schemaUrl("spec-document", "0.25.0"), ...SPEC_0_25_0 });
const SPEC_0_25_0_MD = SPEC_FRONTMATTER + renderSpecBodyV0_25_0(SPEC_0_25_0);

// Each older plan's test strategy follows the line format, so its lift reads.
const STEP_LINE_TEXT = "The step does its work — small · example · the step's output · in-phase";
const STEP_LINE = {
  guarantee: "The step does its work",
  size: "small",
  technique: "example",
  oracle: "the step's output",
  loop: "in-phase",
  criterion: null,
};

const PLAN_0_20_0 = {
  kind: "plan",
  sourceSpec: null,
  completesSpec: null,
  run: { shortName: "plan-prune-store", title: "Plan prune store", requiredCommands: [] },
  preamble: {
    summary: "Two phases: the store, then the command.",
    requiredCommandsNote: "No extra commands.",
    technicalArbitrations: [],
  },
  phases: ["phase-01", "phase-02"].map((id) => ({
    id,
    title: `Step ${id}`,
    model: "claude-sonnet-5",
    effort: "medium",
    planMarkdownAnchor: `#${id}-step`,
    plannedFilesToCreate: [],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    commit: { subject: `feat: ${id}`, body: "Do the step." },
    objective: "Do the step.",
    detailedInstructions: [],
    boundaryContracts: null,
    testStrategy: `- ${STEP_LINE_TEXT}`,
    implementationOrder: [],
    excludedScope: [],
    verification: "standard",
    expectedHandoff: "Nothing.",
  })),
};
const PLAN_0_20_0_JSON = json({ $schema: schemaUrl("plan-document", "0.20.0"), ...PLAN_0_20_0 });

const REASON = "Designs the prune store, which no code in the repository shows yet.";

// The 0.25.0 shape: questions in the preamble, a `modelReason` on each phase.
const PLAN_0_25_0 = {
  ...PLAN_0_20_0,
  preamble: { ...PLAN_0_20_0.preamble, openQuestions: [], arbitratedQuestions: [] },
  phases: PLAN_0_20_0.phases.map(({ model, effort, ...phase }, i) => ({
    ...phase,
    modelReason: i === 1 ? REASON : null,
    model,
    effort,
  })),
} as unknown as PlanDocumentV0_25_0Value;
const PLAN_0_25_0_JSON = json({ $schema: schemaUrl("plan-document", "0.25.0"), ...PLAN_0_25_0 });

// The 0.26.0 shape: mode, oracle and assignmentReason on each phase, the test
// strategy still a string.
const PLAN_0_26_0 = {
  ...PLAN_0_20_0,
  preamble: { ...PLAN_0_20_0.preamble, openQuestions: [], arbitratedQuestions: [] },
  phases: PLAN_0_20_0.phases.map((phase, i) => ({
    ...phase,
    mode: "headless",
    oracle: null,
    assignmentReason: i === 1 ? REASON : null,
  })),
} as unknown as PlanDocumentV0_26_0Value;
const PLAN_0_26_0_JSON = json({ $schema: schemaUrl("plan-document", "0.26.0"), ...PLAN_0_26_0 });

// The same plan, its phase-02 test strategy written as prose.
const PROSE = "Write the store test first.";
const PLAN_0_26_0_PROSE = {
  ...PLAN_0_26_0,
  phases: PLAN_0_26_0.phases.map((phase, i) => ({
    ...phase,
    testStrategy: i === 1 ? `${PROSE}\n\n- ${STEP_LINE_TEXT}` : phase.testStrategy,
  })),
} as unknown as PlanDocumentV0_26_0Value;

// Every older plan sidecar declares no gate profile: it migrates with the one the operator names.
function decidePlan(
  md: string,
  sidecarJson: string,
  gateProfile: string | null = "standard",
): DocumentMigrationDecision {
  return decideDocumentMigration({
    kind: "plan",
    path: PLAN,
    sidecarPath: PLAN_SIDECAR,
    md,
    sidecarJson,
    gateProfile,
  });
}

// The 0.20.0 plan lifted: every recorded fact, and no gate profile.
function liftedPlan(): PlanDocumentWithoutGateProfile {
  const read = readDocumentSidecar("plan", PLAN_SIDECAR, JSON.parse(PLAN_0_20_0_JSON));
  if (Result.isFailure(read)) throw new Error(read.failure.message);
  const sidecar = read.success;
  if (sidecar.shape === "current" || sidecar.lift.kind !== "missing-gate-profile") {
    throw new Error("the 0.20.0 plan lifts without a gate profile");
  }
  return sidecar.lift.document;
}

// The lifted plan declaring `gateProfile`, as a migration writes it.
function declaring(document: PlanDocumentWithoutGateProfile, gateProfile: string): PlanDocument {
  return { ...document, run: { ...document.run, gateProfile } };
}

const GATE_PROFILE_SECTION = "## Gate profile\n\n`standard`\n\n## Required commands";

function migrated(decision: DocumentMigrationDecision): DocumentMigration {
  if (decision.kind !== "migrate") throw new Error(`refused: ${decision.refusal.problem}`);
  return decision.migration;
}

function decideSpec(md: string, sidecarJson: string): DocumentMigrationDecision {
  return decideDocumentMigration({
    kind: "spec",
    path: SPEC,
    sidecarPath: SPEC_SIDECAR,
    md,
    sidecarJson,
    gateProfile: null,
  });
}

describe("decideDocumentMigration — specs", () => {
  it("rewrites an in-sync 0.17.0 spec at the current shape, lifting its marked question, keeping its frontmatter", () => {
    const m = migrated(decideSpec(OLDER_SPEC_MD, SPEC_0_17_0_JSON));

    expect(m.status).toBe("Draft");
    expect(m.format).toBe("spec-document");
    expect(m.fromShape).toBe("0.17.0");
    expect(m.questions).toEqual({ open: ["Q2"], arbitrated: 1, lifted: 1 });
    // ac-lift-report: every lifted element still holds the placeholder.
    expect(m.summariesToWrite).toBe(2);

    const sidecar = JSON.parse(m.sidecarText) as Record<string, unknown>;
    expect(Object.keys(sidecar)[0]).toBe("$schema");
    expect(sidecar["$schema"]).toBe(currentSchemaUrl("spec-document"));
    expect(m.sidecarText.endsWith("}\n")).toBe(true);
    const read = readSpecDocumentFile(SPEC_SIDECAR, sidecar);
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    expect(read.success.openQuestions.map((q) => q.id)).toEqual(["Q2"]);
    const [q1] = read.success.arbitratedQuestions;
    expect(q1?.id).toBe("Q1");
    expect(q1?.verdict).toEqual({
      kind: "lifted",
      chosen: "Q1-a",
      abandoned: ["Q1-b"],
      why: "Decided by the author on 2026-09-28, daily keeps it simple",
      at: "2026-09-28",
      by: { kind: "unattributed" },
    });
    expect(q1?.history).toEqual([]);

    expect(m.md.startsWith(SPEC_FRONTMATTER)).toBe(true);
    expect(m.md).toBe(SPEC_FRONTMATTER + renderSpecBody(read.success));
    expect(m.md).toContain("## 9b. Arbitrated questions");
    expect(m.bodyChanged).toBe(true);
  });

  // ac-lift: an older spec's elements gain the placeholder, in the current key order.
  it("lifts a 0.17.0 spec's surface elements with the placeholder, a Summary line under each heading", () => {
    const m = migrated(decideSpec(OLDER_SPEC_MD, SPEC_0_17_0_JSON));
    const sidecar = JSON.parse(m.sidecarText) as { surface: Array<Record<string, unknown>> };
    expect(sidecar.surface.map((element) => element["summary"])).toEqual([
      SURFACE_SUMMARY_PLACEHOLDER,
      SURFACE_SUMMARY_PLACEHOLDER,
    ]);
    expect(Object.keys(sidecar.surface[0] ?? {})).toEqual([
      "surface",
      "summary",
      "binding",
      "before",
      "after",
    ]);
    expect(m.md.split(`Summary: ${SURFACE_SUMMARY_PLACEHOLDER}\n`)).toHaveLength(3);
  });

  it("rewrites an in-sync 0.25.0 spec at the current shape, with the placeholder, keeping its questions and frontmatter", () => {
    const m = migrated(decideSpec(SPEC_0_25_0_MD, SPEC_0_25_0_JSON));

    expect(m.fromShape).toBe("0.25.0");
    expect(m.questions).toEqual({ open: ["Q2"], arbitrated: 0, lifted: 0 });
    const sidecar = JSON.parse(m.sidecarText) as Record<string, unknown>;
    expect(sidecar["$schema"]).toBe(currentSchemaUrl("spec-document"));
    const read = readSpecDocumentFile(SPEC_SIDECAR, sidecar);
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    expect(read.success.surface.map((element) => element.summary)).toEqual([
      SURFACE_SUMMARY_PLACEHOLDER,
      SURFACE_SUMMARY_PLACEHOLDER,
    ]);
    expect(read.success.openQuestions).toEqual(SPEC_0_25_0.openQuestions);
    expect(m.md.startsWith(SPEC_FRONTMATTER)).toBe(true);
    expect(m.md).toBe(SPEC_FRONTMATTER + renderSpecBody(read.success));
    expect(m.md).toContain(
      `### cli: \`phax rotate <run>\` — normative\n\nSummary: ${SURFACE_SUMMARY_PLACEHOLDER}\n\n`,
    );
    expect(m.bodyChanged).toBe(true);
  });

  // ac-lift-hand-edited
  it("refuses a hand-edited 0.25.0 body, naming its 0.25.0 rendering", () => {
    const md = SPEC_0_25_0_MD.replace("Logs pile up.", "Logs pile up fast.");
    const decision = decideSpec(md, SPEC_0_25_0_JSON);
    expect(decision.kind).toBe("refuse");
    if (decision.kind === "refuse") {
      expect(`migrate refused: ${decision.refusal.path} ${decision.refusal.problem}`).toBe(
        `migrate refused: ${SPEC} is not its sidecar's spec-document 0.25.0 rendering — a hand edit would be overwritten`,
      );
    }
  });

  it("refuses a 0.25.0 sidecar over a body in the current layout (a Summary line)", () => {
    const current = migrated(decideSpec(SPEC_0_25_0_MD, SPEC_0_25_0_JSON)).md;
    expect(decideSpec(current, SPEC_0_25_0_JSON).kind).toBe("refuse");
  });

  it("rewrites a spec written before $schema the same way", () => {
    const m = migrated(decideSpec(OLDER_SPEC_MD, SPEC_PRE_SCHEMA_JSON));
    expect(m.fromShape).toBe("pre-schema");
    expect(m.questions).toEqual({ open: ["Q2"], arbitrated: 1, lifted: 1 });
    expect(JSON.parse(m.sidecarText)).not.toHaveProperty("version");
    expect(m.md).toBe(migrated(decideSpec(OLDER_SPEC_MD, SPEC_0_17_0_JSON)).md);
  });

  it("compares as agreement does: trailing whitespace and CRLF in the body are not a hand edit", () => {
    const body = renderSpecBodyV0_17_0(OLDER_SPEC).replace(/\n/g, "  \r\n");
    const m = migrated(decideSpec(`${SPEC_FRONTMATTER}${body}\n\n`, SPEC_0_17_0_JSON));
    expect(m.md.startsWith(SPEC_FRONTMATTER)).toBe(true);
  });

  it("refuses a hand-edited body, naming both remedies", () => {
    const md = OLDER_SPEC_MD.replace("Logs pile up.", "Logs pile up fast.");
    expect(decideSpec(md, SPEC_0_17_0_JSON)).toEqual({
      kind: "refuse",
      refusal: {
        path: SPEC,
        problem:
          "is not its sidecar's spec-document 0.17.0 rendering — a hand edit would be overwritten",
        remedy:
          "Re-author it headless (remove the artifact and its sidecar, then run " +
          "`phax artifact new spec log-rotation --headless --brief <file|->`), " +
          `or delete ${SPEC_SIDECAR} to demote the artifact to hand-authored. Then rerun.`,
      },
    });
  });

  it("refuses a body in the current layout over a 0.17.0 sidecar", () => {
    const current = migrated(decideSpec(OLDER_SPEC_MD, SPEC_0_17_0_JSON)).md;
    expect(decideSpec(current, SPEC_0_17_0_JSON).kind).toBe("refuse");
  });

  it("refuses a sidecar that is not JSON as invalid", () => {
    const decision = decideSpec(OLDER_SPEC_MD, "{ nope");
    expect(decision.kind).toBe("refuse");
    if (decision.kind === "refuse") {
      expect(decision.refusal.problem).toMatch(/^has an invalid sidecar \(not JSON/);
    }
  });
});

describe("decideDocumentMigration — plans", () => {
  it("rewrites a 0.20.0 plan with empty preamble questions and the named gate profile, adding only its section to the body", () => {
    const md = PLAN_FRONTMATTER + renderPlanBodyV0_38_0(liftedPlan());
    const m = migrated(decidePlan(md, PLAN_0_20_0_JSON));

    expect(m.status).toBe("Approved");
    expect(m.fromShape).toBe("0.20.0");
    expect(m.md).toBe(PLAN_FRONTMATTER + renderPlanBody(declaring(liftedPlan(), "standard")));
    expect(m.md).toBe(md.replace("## Required commands", GATE_PROFILE_SECTION));
    expect(m.bodyChanged).toBe(true);
    expect(m.questions).toEqual({ open: [], arbitrated: 0, lifted: 0 });
    expect(m.summariesToWrite).toBe(0);
    const sidecar = JSON.parse(m.sidecarText) as {
      $schema: string;
      sourceSpec: unknown;
      completesSpec: unknown;
      run: Record<string, unknown>;
      preamble: Record<string, unknown>;
    };
    expect(sidecar.$schema).toBe(currentSchemaUrl("plan-document"));
    expect(sidecar.run["gateProfile"]).toBe("standard");
    expect(Object.keys(sidecar.run).at(-1)).toBe("gateProfile");
    expect(sidecar.preamble["openQuestions"]).toEqual([]);
    expect(sidecar.preamble["arbitratedQuestions"]).toEqual([]);
    expect([sidecar.sourceSpec, sidecar.completesSpec]).toEqual([null, null]);
  });

  it("compares a 0.20.0 plan's body as agreement does: trailing whitespace is not a hand edit", () => {
    const md = `${PLAN_FRONTMATTER}${renderPlanBodyV0_38_0(liftedPlan())}\n\n`;
    const m = migrated(decidePlan(md, PLAN_0_20_0_JSON));
    expect(m.md).toBe(PLAN_FRONTMATTER + renderPlanBody(declaring(liftedPlan(), "standard")));
    expect(m.bodyChanged).toBe(true);
  });

  it("rewrites a 0.25.0 plan whose body is its 0.25.0 rendering, its Model reason line becoming an Assignment reason line", () => {
    const md = PLAN_FRONTMATTER + renderPlanBodyV0_25_0(PLAN_0_25_0);
    expect(md).toContain(`**Model reason:** ${REASON}`);
    const m = migrated(decidePlan(md, PLAN_0_25_0_JSON));

    expect(m.fromShape).toBe("0.25.0");
    expect(m.bodyChanged).toBe(true);
    expect(m.md).toContain(`**Assignment reason:** ${REASON}`);
    expect(m.md).not.toContain("Model reason");
    expect(m.md.startsWith(PLAN_FRONTMATTER)).toBe(true);
    const sidecar = JSON.parse(m.sidecarText) as {
      $schema: string;
      phases: Array<Record<string, unknown>>;
    };
    expect(sidecar.$schema).toBe(currentSchemaUrl("plan-document"));
    expect(sidecar.phases.map((phase) => phase["assignmentReason"])).toEqual([null, REASON]);
    expect(m.sidecarText).not.toContain("modelReason");
  });

  it("refuses a 0.25.0 plan whose body was edited by hand", () => {
    const md =
      PLAN_FRONTMATTER +
      renderPlanBodyV0_25_0(PLAN_0_25_0).replace("Do the step.", "Do the step, by hand.");
    const decision = decidePlan(md, PLAN_0_25_0_JSON);
    expect(decision.kind).toBe("refuse");
    if (decision.kind === "refuse") {
      expect(decision.refusal.problem).toBe(
        "is not its sidecar's plan-document 0.25.0 rendering — a hand edit would be overwritten",
      );
    }
  });

  it("migrates a 0.26.0 plan whose test strategies follow the line format to their lines, its body gaining only the Gate profile section", () => {
    const md = PLAN_FRONTMATTER + renderPlanBodyV0_26_0(PLAN_0_26_0);
    const m = migrated(decidePlan(md, PLAN_0_26_0_JSON));

    expect(m.fromShape).toBe("0.26.0");
    expect(m.md).toBe(md.replace("## Required commands", GATE_PROFILE_SECTION));
    expect(m.bodyChanged).toBe(true);
    const sidecar = JSON.parse(m.sidecarText) as {
      $schema: string;
      phases: Array<Record<string, unknown>>;
    };
    expect(sidecar.$schema).toBe(currentSchemaUrl("plan-document"));
    expect(sidecar.phases.map((phase) => phase["testStrategy"])).toEqual([
      [STEP_LINE],
      [STEP_LINE],
    ]);
    expect(sidecar.phases.map((phase) => phase["assignmentReason"])).toEqual([null, REASON]);
  });

  it("refuses a 0.26.0 plan holding a prose test strategy, naming the phase, its first departing line and the remedy", () => {
    const md = PLAN_FRONTMATTER + renderPlanBodyV0_26_0(PLAN_0_26_0_PROSE);
    expect(
      decidePlan(md, json({ $schema: schemaUrl("plan-document", "0.26.0"), ...PLAN_0_26_0_PROSE })),
    ).toEqual({
      kind: "refuse",
      refusal: {
        path: PLAN,
        problem: `phase-02 testStrategy line 1 departs from the test line format: "${PROSE}"`,
        remedy:
          "Rewrite each phase's test strategy in the line format, in the sidecar and plan.md alike, or re-author the plan, then rerun.",
      },
    });
  });

  it("refuses a prose test strategy before comparing the body, so a hand edit is never what it names", () => {
    const sidecarJson = json({
      $schema: schemaUrl("plan-document", "0.20.0"),
      ...PLAN_0_20_0,
      phases: PLAN_0_20_0.phases.map((phase) => ({ ...phase, testStrategy: "Unit." })),
    });
    const decision = decidePlan(`${PLAN_FRONTMATTER}# Edited by hand\n`, sidecarJson);
    expect(decision.kind === "refuse" && decision.refusal.problem).toBe(
      'phase-01 testStrategy line 1 departs from the test line format: "Unit."',
    );
  });

  it("renders a 0.20.0 plan's own shape with the frozen 0.26.0 renderer, as 0.26.0 and 0.27.0 did", () => {
    const md = PLAN_FRONTMATTER + renderPlanBodyV0_26_0(PLAN_0_26_0);
    // The 0.20.0 sidecar steps to 0.26.0 with no reason: the reasoned body is not its own.
    expect(decidePlan(md, PLAN_0_20_0_JSON).kind).toBe("refuse");
    const unreasoned = {
      ...PLAN_0_26_0,
      phases: PLAN_0_26_0.phases.map((phase) => ({ ...phase, assignmentReason: null })),
    } as unknown as PlanDocumentV0_26_0Value;
    const own = PLAN_FRONTMATTER + renderPlanBodyV0_26_0(unreasoned);
    expect(migrated(decidePlan(own, PLAN_0_20_0_JSON)).md).toBe(
      own.replace("## Required commands", GATE_PROFILE_SECTION),
    );
  });

  // q-older-sidecar: an older plan sidecar declares no gate profile, and phax never invents one.
  it("refuses an older plan given no gate profile, naming the flag, after its lift's own checks", () => {
    const md = PLAN_FRONTMATTER + renderPlanBodyV0_38_0(liftedPlan());
    expect(decidePlan(md, PLAN_0_20_0_JSON, null)).toEqual({
      kind: "refuse",
      needsGateProfile: true,
      refusal: {
        path: PLAN,
        problem: "declares no gate profile (run.gateProfile)",
        remedy:
          "Rerun with --gate-profile <id>, naming one of phax.json's gate profiles; an Approved plan then needs approving again.",
      },
    });
    const prose = json({ $schema: schemaUrl("plan-document", "0.26.0"), ...PLAN_0_26_0_PROSE });
    const decision = decidePlan(md, prose, null);
    expect(decision.kind === "refuse" && decision.refusal.problem).toBe(
      `phase-02 testStrategy line 1 departs from the test line format: "${PROSE}"`,
    );
  });

  it("refuses an older plan given no gate profile before comparing its body", () => {
    const decision = decidePlan(`${PLAN_FRONTMATTER}# Edited by hand\n`, PLAN_0_20_0_JSON, null);
    expect(decision.kind === "refuse" && decision.refusal.problem).toBe(
      "declares no gate profile (run.gateProfile)",
    );
  });

  it("migrates a spec whatever gate profile is named: a spec ignores it", () => {
    const named = decideDocumentMigration({
      kind: "spec",
      path: SPEC,
      sidecarPath: SPEC_SIDECAR,
      md: OLDER_SPEC_MD,
      sidecarJson: SPEC_0_17_0_JSON,
      gateProfile: "standard",
    });
    expect(named).toEqual(decideSpec(OLDER_SPEC_MD, SPEC_0_17_0_JSON));
  });

  // ac-older-sidecar: a 0.33.0 plan's body is the 0.38.0 body, so it migrates
  // when its paths are canonical and is refused, naming the path, when not.
  describe("a 0.33.0 plan sidecar", () => {
    const at0_33_0 = (document: PlanDocumentWithoutGateProfile) =>
      json({ $schema: schemaUrl("plan-document", "0.33.0"), ...document });
    const withEdit = (paths: readonly string[]): PlanDocumentWithoutGateProfile => {
      const document = liftedPlan();
      return {
        ...document,
        phases: [
          document.phases[0],
          ...document.phases.slice(1).map((phase) => ({ ...phase, plannedFilesToEdit: paths })),
        ],
      };
    };

    it("migrates one whose paths are canonical to the current stamp, its body gaining only the Gate profile section", () => {
      const document = withEdit(["src/x.ts"]);
      const md = PLAN_FRONTMATTER + renderPlanBodyV0_38_0(document);
      const m = migrated(decidePlan(md, at0_33_0(document)));

      expect(m.fromShape).toBe("0.33.0");
      expect(m.md).toBe(md.replace("## Required commands", GATE_PROFILE_SECTION));
      expect(m.bodyChanged).toBe(true);
      const sidecar = JSON.parse(m.sidecarText) as { $schema: string };
      expect(sidecar.$schema).toBe(currentSchemaUrl("plan-document"));
      expect(sidecar.$schema).not.toBe(schemaUrl("plan-document", "0.33.0"));
    });

    it("refuses one holding ./src/x.ts, naming phase-02, plannedFilesToEdit, the path and the remedy", () => {
      const document = withEdit(["src/y.ts", "./src/x.ts"]);
      const md = PLAN_FRONTMATTER + renderPlanBodyV0_38_0(document);
      expect(decidePlan(md, at0_33_0(document))).toEqual({
        kind: "refuse",
        refusal: {
          path: PLAN,
          problem: 'phase-02 plannedFilesToEdit "./src/x.ts" is not canonical: write "src/x.ts"',
          remedy:
            "Edit the path to its canonical form (or remove it), in the sidecar and plan.md alike, rerun `phax artifact migrate-documents`, then re-approve the plan if needed.",
        },
      });
    });

    it("refuses an unplannable path with its reason, before comparing the body", () => {
      const decision = decidePlan(
        `${PLAN_FRONTMATTER}# Edited by hand\n`,
        at0_33_0(withEdit(["../x.ts"])),
      );
      expect(decision.kind === "refuse" && decision.refusal.problem).toBe(
        'phase-02 plannedFilesToEdit "../x.ts" leaves the repository',
      );
    });
  });

  it("refuses an older 0.26.0 plan holding a non-canonical path once its test strategies read", () => {
    const sidecarJson = json({
      $schema: schemaUrl("plan-document", "0.26.0"),
      ...PLAN_0_26_0,
      phases: PLAN_0_26_0.phases.map((phase, i) => ({
        ...phase,
        optionalFilesToEdit: i === 0 ? ["src//x.ts"] : [],
      })),
    });
    const decision = decidePlan(`${PLAN_FRONTMATTER}# Plan\n`, sidecarJson);
    expect(decision.kind === "refuse" && decision.refusal.problem).toBe(
      'phase-01 optionalFilesToEdit "src//x.ts" is not canonical: write "src/x.ts"',
    );
  });

  it("refuses a 0.19.0 plan beside a spec as an invalid sidecar naming completesSpec", () => {
    const { completesSpec: _unrecorded, ...older } = {
      ...PLAN_0_20_0,
      sourceSpec: "docs/specs/2609251400-plan-prune.md",
      completesSpec: true,
    };
    const decision = decidePlan(
      "---\nstatus: Draft\nsource-spec: docs/specs/2609251400-plan-prune.md\ncompletes-spec: true\n---\n# Plan\n",
      json({ $schema: schemaUrl("plan-document", "0.19.0"), ...older }),
    );
    expect(decision.kind).toBe("refuse");
    if (decision.kind === "refuse") {
      expect(decision.refusal.problem).toMatch(/^has an invalid sidecar \(.*completesSpec/);
      expect(decision.refusal.remedy).toContain(`or delete ${PLAN_SIDECAR} to demote`);
    }
  });
});

describe("groupMigratedArtifacts", () => {
  it("groups specs before plans, by older shape, each naming its format's current stamp", () => {
    const spec = migrated(decideSpec(OLDER_SPEC_MD, SPEC_0_17_0_JSON));
    const preSchema = {
      ...migrated(decideSpec(OLDER_SPEC_MD, SPEC_PRE_SCHEMA_JSON)),
      path: "docs/specs/2609271000-cache-keys.md",
    };
    const plan = migrated(
      decidePlan(PLAN_FRONTMATTER + renderPlanBodyV0_38_0(liftedPlan()), PLAN_0_20_0_JSON),
    );

    const groups = groupMigratedArtifacts([
      { migration: plan, editedSinceApproval: false },
      { migration: preSchema, editedSinceApproval: false },
      { migration: spec, editedSinceApproval: true },
    ]);

    expect(groups.map((g) => [g.format, g.fromShape, g.toShape])).toEqual([
      ["spec-document", "0.17.0", CURRENT_STAMPS["spec-document"]],
      ["spec-document", "pre-schema", CURRENT_STAMPS["spec-document"]],
      ["plan-document", "0.20.0", CURRENT_STAMPS["plan-document"]],
    ]);
    expect(groups[0]?.artifacts).toEqual([
      {
        path: SPEC,
        status: "Draft",
        questions: { open: ["Q2"], arbitrated: 1, lifted: 1 },
        summariesToWrite: 2,
        bodyChanged: true,
        editedSinceApproval: true,
      },
    ]);
  });

  it("names each rewritten artifact in the commit body", () => {
    const spec = migrated(decideSpec(OLDER_SPEC_MD, SPEC_0_17_0_JSON));
    expect(documentMigrationCommitBody([spec]).split("\n").at(-1)).toBe(
      `- ${SPEC}: spec-document 0.17.0 → ${CURRENT_STAMPS["spec-document"]}`,
    );
  });
});
