import { afterEach, describe, it, expect, vi } from "vitest";
import { phaxCall } from "../helpers/runnerCall.js";

// The routing loaders compute their ~/.phax paths when they load: keep them in a temporary home.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
import { createLinkedProject, type LinkedProject } from "../fixtures/codeLink/linkedProject.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parsePlanAuditRequest } from "../../packages/schemas/src/index.js";
import { parseReleaseLedger, shapeAt } from "../behaviourCorpus/corpus.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { Effect, Result, Exit, Layer } from "effect";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { lintPlan, type LintReport } from "../../src/app/lintPlan.js";
import { lintPlanWithState } from "../../src/app/lintPlanWithState.js";
import { testHome } from "../helpers/testHome.js";
import { ArtifactValidationError } from "../../src/domain/errors.js";
import { hasLintErrors, type LintFinding } from "../../src/domain/plan/lint.js";
import type { Assignments } from "../../src/schemas/assignments.js";
import type { ResolvedConfig } from "../../src/schemas/phaxConfig.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { renderPlanBody } from "../../src/domain/authoring/renderPlan.js";
import { withSchemaUrl } from "../../src/schemas/persisted.js";
import { decodePlanDocumentFile, type PlanDocument } from "../../src/schemas/planDocument.js";

const REPO_ROOT = "/repo";
const PLAN_REL = "docs/plans/2609101260-thing-plan.md";
const PLAN_PATH = `${REPO_ROOT}/${PLAN_REL}`;
const DRAFT_FRONTMATTER = "---\nstatus: Draft\nsource-spec: null\n---\n";

function frontmatterWithSpec(sourceSpec: string, completesSpec = "true"): string {
  return `---\nstatus: Draft\nsource-spec: ${sourceSpec}\ncompletes-spec: ${completesSpec}\n---\n`;
}

const config = {
  stateRoot: "/home/user/.phax",
  namespace: "test-project",
  extractPlanModel: "claude-sonnet-4-6",
  extractPlanEffort: "medium",
  raw: {
    name: "test-project",
    state: { root: "/home/user/.phax" },
    beforeGate: [],
    gateProfiles: {
      standard: {
        protectedPaths: [],
        beforeGate: [],
        steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
      },
    },
  },
  security: {
    profile: "secure",
    filesystem: { allowRead: [], allowWrite: [] },
    network: { profile: "provider-only", allowDomains: [] },
    mcp: { mode: "disabled", allow: [] },
    agentCommands: ["pnpm"],
  },
  repoRoot: REPO_ROOT,
  maxFixAttempts: 1,
  fileReconciliationMode: "report_only",
  publish: {
    auto: false,
    remote: "origin",
    provider: "github",
    pushBranch: true,
    createPullRequest: true,
  },
  complianceReview: { enabled: false, model: "claude-sonnet-4-6", effort: "medium" },
} as unknown as ResolvedConfig;

/** A conforming plan.md with one phase, parameterised where a test needs a defect. */
function planMd(
  overrides: {
    readonly requiredCommands?: string;
    readonly model?: string;
    readonly create?: string;
    readonly edit?: string;
    readonly frontmatter?: string;
    /** Extra header lines, right after the effort line. */
    readonly header?: readonly string[];
    /** The `### Test strategy` section's text; no section when absent. */
    readonly testStrategy?: string;
    /** The `### Detailed instructions` section's text; no section when absent. */
    readonly instructions?: string;
  } = {},
): string {
  const {
    instructions,
    requiredCommands = "- (none)",
    // The policy default, so a plan with no defect has no models finding.
    model = "claude-sonnet-5-6",
    create = "- (none)",
    edit = "- (none)",
    frontmatter = DRAFT_FRONTMATTER,
    header = [],
    testStrategy,
  } = overrides;
  const testSection = testStrategy === undefined ? "" : `### Test strategy\n\n${testStrategy}\n\n`;
  const instructionSection =
    instructions === undefined ? "" : `### Detailed instructions\n\n${instructions}\n\n`;
  return `${frontmatter}# Thing

## Gate profile

\`standard\`

## Required commands

${requiredCommands}

## phase-01 — First Phase {#phase-01-first}

**Recommended model:** ${model}
**Recommended effort:** medium${header.map((line) => `\n${line}`).join("")}

${instructionSection}### Planned files to create

${create}

### Planned files to edit

${edit}

### Optional files that may be edited

- (none)

${testSection}### Commit subject

feat(test): do thing

### Commit body

Does the thing.
`;
}

function bulletList(files: readonly string[] | undefined): string {
  return files === undefined || files.length === 0
    ? "- (none)"
    : files.map((f) => `- ${f}`).join("\n");
}

/** A made-up architecture provider's stdout: a report of these parts. */
function architectureReportJson(parts: readonly object[]): string {
  return JSON.stringify({
    $schema: schemaUrl("architecture-report", CURRENT_STAMPS["architecture-report"]),
    body: "# Architecture — acme-billing",
    parts,
  });
}

const oracleRows = (report: LintReport) => report.findings.filter((f) => f.check === "acceptance");
const interactiveRows = (report: LintReport) =>
  report.findings.filter((f) => f.check === "interactive");
const interactiveRow = (phase: string, message: string) => ({
  severity: "error",
  check: "interactive",
  phase,
  message,
});
const modelFindingsOf = (report: LintReport) => report.findings.filter((f) => f.check === "models");

/** The error of a part bound the architecture report does not resolve. */
function unresolved(index: number, part: string, cause: string): LintFinding {
  return {
    severity: "error",
    check: "models",
    phase: null,
    message: `assignments[${index}] (part ${part}): unresolved: ${cause}; no phase was compared with the bounds`,
  };
}

interface LintOpts {
  readonly config?: ResolvedConfig;
  readonly fakeShell?: ReturnType<typeof makeFakeShell>;
  /** Repo-relative plan path; the plan is read from `/repo/<planRel>`. */
  readonly planRel?: string;
}

function lintEffect(
  plan: string,
  files: Readonly<Record<string, string>> = {},
  opts: LintOpts = {},
): Effect.Effect<LintReport, unknown, never> {
  const planRel = opts.planRel ?? PLAN_REL;
  const planPath = `${REPO_ROOT}/${planRel}`;
  const fakeFs = makeFakeFileSystem();
  fakeFs.impl.setFile(planPath, plan);
  for (const [path, content] of Object.entries(files)) fakeFs.impl.setFile(path, content);

  const fakeShell = opts.fakeShell ?? makeFakeShell();
  if (opts.fakeShell === undefined) {
    fakeShell.impl.setDefaultResponse({
      exitCode: 0,
      stdout: JSON.stringify({ findings: [] }),
      stderr: "",
    });
  }

  // Deliberately provided with the filesystem and shell layers alone:
  // `lintPlan` must not require a Backend, so it can never fall back to the
  // extraction model.
  return lintPlan({
    planMdPath: planPath,
    reportPath: planPath,
    repoRelPath: planRel,
    config: opts.config ?? config,
    home: testHome("/home/user/.phax"),
  }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer, makeFakeGit().layer)));
}

function runLint(plan: string, files: Readonly<Record<string, string>> = {}, opts: LintOpts = {}) {
  return Effect.runPromise(lintEffect(plan, files, opts));
}

const PLAN_WITH_TWO_PHASES = `${DRAFT_FRONTMATTER}# Thing

## Gate profile

\`standard\`

## Required commands

- (none)

## phase-01 — First Phase {#phase-01-first}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

### Planned files to create

- src/a.ts

### Planned files to edit

- src/b.ts

### Optional files that may be edited

- src/c.ts

### Commit subject

feat(test): do thing one

### Commit body

Does the first thing.

## phase-02 — Second Phase {#phase-02-second}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

### Planned files to create

- (none)

### Planned files to edit

- src/a.ts

### Optional files that may be edited

- (none)

### Commit subject

feat(test): do thing two

### Commit body

Does the second thing.
`;

// A made-up plan document with an open, a lifted and a decided question.
function planWithQuestions(): PlanDocument {
  const options = [
    { id: "p1", label: "phase-01 writes it", abandons: "a smaller first phase" },
    { id: "p2", label: "phase-02 writes it", abandons: "an early write" },
  ];
  const decoded = decodePlanDocumentFile(
    withSchemaUrl("plan-document", {
      kind: "plan",
      sourceSpec: null,
      completesSpec: null,
      run: { shortName: "thing", title: "Thing", requiredCommands: [], gateProfile: "standard" },
      preamble: {
        summary: "One phase.",
        requiredCommandsNote: "No extra commands.",
        technicalArbitrations: [],
        openQuestions: [
          {
            id: "q-owner",
            question: "Who owns the write?",
            options,
            recommendation: "p1",
            rationale: "the first phase already touches it",
          },
        ],
        arbitratedQuestions: [
          {
            id: "q-lifted",
            question: "Is the write cached?",
            options,
            recommendation: "p2",
            rationale: "Decided by the author on 2026-09-28, the cache waits",
            verdict: {
              kind: "lifted",
              chosen: "p2",
              abandoned: ["p1"],
              why: "Decided by the author on 2026-09-28, the cache waits",
              at: "2026-09-28",
              by: { kind: "unattributed" },
            },
            history: [],
          },
          {
            id: "q-decided",
            question: "Which phase logs it?",
            options,
            recommendation: "p1",
            rationale: "logging comes first",
            verdict: {
              kind: "decided",
              chosen: "p2",
              abandoned: ["p1"],
              why: "the log names the write",
              advocate: "logging comes first",
              principles: [],
              reversibility: "cheap",
              by: { kind: "operator", name: "Ada Lovelace" },
              at: "2026-10-20T08:02:11Z",
              revised: [],
              phase: "phase-01",
            },
            history: [],
          },
        ],
      },
      phases: [
        {
          id: "phase-01",
          title: "First Phase",
          assignmentReason: null,
          model: "claude-sonnet-5-6",
          effort: "medium",
          planMarkdownAnchor: "#phase-01-first",
          plannedFilesToCreate: [],
          plannedFilesToEdit: ["src/a.ts"],
          optionalFilesToEdit: [],
          mode: "headless",
          acceptance: null,
          commit: { subject: "feat(test): do thing", body: "Does the thing." },
          objective: "Do the thing.",
          detailedInstructions: [],
          boundaryContracts: null,
          testStrategy: [
            {
              guarantee: "The thing is done",
              size: "small",
              technique: "example",
              oracle: "the thing's output",
              loop: "in-phase",
              criterion: null,
            },
          ],
          implementationOrder: [],
          excludedScope: [],
          verification: "standard",
          expectedHandoff: "Nothing.",
        },
      ],
    }),
  );
  if (Result.isFailure(decoded)) throw new Error(decoded.failure.message);
  const { $schema: _schema, ...doc } = decoded.success;
  return doc;
}

describe("lintPlan", () => {
  it("returns no findings for a conforming plan whose files all resolve", async () => {
    const report = await runLint(planMd({ edit: "- src/a.ts" }), { "/repo/src/a.ts": "export {}" });

    expect(report.findings).toEqual([]);
    expect(report.plan).toBe(PLAN_PATH);
  });

  it("returns no findings for a rendered plan whose preamble carries question sections", async () => {
    const md = DRAFT_FRONTMATTER + renderPlanBody(planWithQuestions());
    expect(md).toContain("\n## Open questions\n");
    expect(md).toContain("\n## Arbitrated questions\n");
    expect(md).toContain("\n## Decision log\n");

    const report = await runLint(md, { "/repo/src/a.ts": "export {}" });

    expect(report.findings).toEqual([]);
  });

  it("reports no structure error for a rendered plan with or without an assignment reason", async () => {
    const doc = planWithQuestions();
    const reasoned: PlanDocument = {
      ...doc,
      phases: [
        {
          ...doc.phases[0],
          assignmentReason:
            "Designs the invoice state machine, which no code in the repository shows yet.",
        },
      ],
    };
    const withReason = DRAFT_FRONTMATTER + renderPlanBody(reasoned);
    expect(withReason).toContain("\n**Assignment reason:** Designs the invoice state machine");

    for (const md of [withReason, DRAFT_FRONTMATTER + renderPlanBody(doc)]) {
      const report = await runLint(md, { "/repo/src/a.ts": "export {}" });
      expect(report.findings.filter((f) => f.check === "structure")).toEqual([]);
      expect(hasLintErrors(report.findings)).toBe(false);
    }
  });

  it("reports a Model reason line as a models error naming Assignment reason", async () => {
    const report = await runLint(planMd({ header: ["**Model reason:** old label"] }));

    expect(report.findings).toEqual([
      {
        severity: "error",
        check: "models",
        phase: "phase-01",
        message: "`**Model reason:**` is no longer read, so write `**Assignment reason:**` instead",
      },
    ]);
    expect(hasLintErrors(report.findings)).toBe(true);
  });

  describe("interactive", () => {
    // A made-up invoice-export plan of `count` phases; the listed ones carry
    // `**Mode:** interactive`, and `edits` gives a phase a planned edit.
    const invoicePlan = (
      count: number,
      interactive: readonly number[],
      opts: { edits?: Readonly<Record<number, string>>; optional?: string } = {},
    ) =>
      [
        `${DRAFT_FRONTMATTER}# Invoice export`,
        "",
        "## Gate profile",
        "",
        "`standard`",
        "",
        "## Required commands",
        "",
        "- (none)",
        "",
        ...Array.from({ length: count }, (_, i) => {
          const n = i + 1;
          const isInteractive = interactive.includes(n);
          return [
            `## phase-0${n} — Phase ${n} {#phase-0${n}}`,
            "",
            "**Recommended model:** claude-sonnet-5-6",
            "**Recommended effort:** medium",
            ...(isInteractive ? ["**Mode:** interactive"] : []),
            "",
            "### Planned files to create",
            "",
            isInteractive ? "- (none)" : `- src/export/p${n}.ts`,
            "",
            "### Planned files to edit",
            "",
            opts.edits?.[n] !== undefined ? `- ${opts.edits[n]}` : "- (none)",
            "",
            "### Optional files that may be edited",
            "",
            isInteractive && opts.optional !== undefined ? `- ${opts.optional}` : "- (none)",
            "",
            "### Commit subject",
            "",
            `feat(export): phase ${n}`,
            "",
            "### Commit body",
            "",
            `Does phase ${n}.`,
            "",
          ].join("\n");
        }),
      ].join("\n");

    it("accepts an interactive phase between two headless phases", async () => {
      const report = await runLint(invoicePlan(3, [2], { optional: "src/export/p1.ts" }), {
        "/repo/src/export/p1.ts": "export {}",
      });
      expect(interactiveRows(report)).toEqual([]);
    });

    it.each([
      [
        "the first phase",
        invoicePlan(3, [1]),
        interactiveRow(
          "phase-01",
          "an interactive phase cannot be the first phase (no earlier phase has set a pattern to review)",
        ),
      ],
      [
        "the last phase",
        invoicePlan(6, [6]),
        interactiveRow(
          "phase-06",
          "an interactive phase cannot be the last phase (the final phase is already kept open)",
        ),
      ],
      [
        "a phase right after another",
        invoicePlan(6, [3, 4]),
        interactiveRow("phase-04", "directly follows interactive phase-03"),
      ],
    ])("fails lint for an interactive phase at %s", async (_label, plan, expected) => {
      const report = await runLint(plan);
      expect(interactiveRows(report)).toEqual([expected]);
      expect(hasLintErrors(report.findings)).toBe(true);
      for (const f of report.findings) {
        expect(f.message).not.toMatch(/cannot run an interactive phase/);
      }
    });

    it("names each file an interactive phase plans to edit", async () => {
      const report = await runLint(invoicePlan(3, [2], { edits: { 2: "src/export/csv.ts" } }), {
        "/repo/src/export/csv.ts": "export {}",
      });
      expect(interactiveRows(report)).toEqual([
        interactiveRow(
          "phase-02",
          "plans src/export/csv.ts to edit; an interactive phase plans no work",
        ),
      ]);
    });

    it("reports a malformed Mode line on the interactive check", async () => {
      const report = await runLint(planMd({ header: ["**Mode:** review"] }));
      expect(interactiveRows(report)).toEqual([
        expect.objectContaining({
          phase: "phase-01",
          message: expect.stringContaining('"review"'),
        }),
      ]);
    });
  });

  describe("acceptance", () => {
    const NO_PROVIDER =
      'acceptance phase declared, but no "acceptance" provider is configured (phax.json, phax.local.json or ~/.phax/config.json)';
    const withProvider = {
      ...config,
      acceptance: { command: "./fake-oracles" },
    } as unknown as ResolvedConfig;

    // Phase 1 of PLAN_WITH_TWO_PHASES creates src/a.ts and edits src/b.ts.
    const pairPlan = (files: string, dischargedBy = "yes") =>
      PLAN_WITH_TWO_PHASES.replace(
        "**Recommended effort:** medium\n\n### Planned files to create\n\n- src/a.ts",
        `**Recommended effort:** medium\n**Acceptance phase:** ${dischargedBy}\n**Acceptance test files:** ${files}\n\n### Planned files to create\n\n- src/a.ts`,
      );

    it("reports a missing provider for a declared oracle phase", async () => {
      const report = await runLint(pairPlan("`src/a.ts`"));

      expect(
        oracleRows(report).map((f) => ({ phase: f.phase, severity: f.severity, m: f.message })),
      ).toEqual([{ phase: "phase-01", severity: "error", m: NO_PROVIDER }]);
      expect(hasLintErrors(report.findings)).toBe(true);
    });

    it("reports no oracles row once a provider is configured, and never spawns it", async () => {
      const fakeShell = makeFakeShell();
      const report = await runLint(
        pairPlan("`src/a.ts`"),
        {},
        {
          config: withProvider,
          fakeShell,
        },
      );

      expect(oracleRows(report)).toEqual([]);
      expect(fakeShell.impl.calls).toEqual([]);
    });

    it("reports a planned-file rule when the plan parses", async () => {
      const report = await runLint(
        pairPlan("`src/a.ts`, `src/other.ts`"),
        {},
        {
          config: withProvider,
        },
      );

      expect(oracleRows(report).map((f) => f.message)).toEqual([
        "acceptance test file src/other.ts is not among this phase's planned files to create or to edit",
      ]);
    });

    it("reports the last-phase rule once, not twice", async () => {
      const report = await runLint(
        planMd({ header: ["**Acceptance phase:** yes", "**Acceptance test files:** `src/a.ts`"] }),
        {},
        { config: withProvider },
      );

      expect(oracleRows(report).map((f) => f.message)).toEqual([
        "acceptance phase is passed by the next phase, and phase-01 is the last phase",
        "acceptance test file src/a.ts is not among this phase's planned files to create or to edit",
      ]);
    });

    it("keeps the rows that need no parsed plan when the plan does not parse", async () => {
      const broken = pairPlan("`src/a.ts`, `src/other.ts`").replace(
        "## Required commands\n\n- (none)\n\n",
        "",
      );

      const report = await runLint(broken);

      expect(oracleRows(report).map((f) => f.message)).toEqual([NO_PROVIDER]);
    });
  });

  it("reports a malformed Mode line on interactive even when the plan does not parse", async () => {
    const broken = planMd({ header: ["**Mode:** review"] }).replace(
      "## Required commands\n\n- (none)\n\n",
      "",
    );

    const report = await runLint(broken);

    expect(report.findings.filter((f) => f.check === "interactive")).toHaveLength(1);
  });

  describe("tests", () => {
    const LINE =
      "an invoice row renders its amount — small · example · the expected row · in-phase";

    it("reports a departing line as one tests error naming phase-01 and the line, while the files and models checks still run", async () => {
      const report = await runLint(
        planMd({
          model: "claude-imaginary-9",
          edit: "- src/missing.ts",
          testStrategy: "- add unit tests for the exporter",
        }),
      );

      expect(hasLintErrors(report.findings)).toBe(true);
      expect(report.findings.filter((f) => f.check === "tests")).toEqual([
        {
          severity: "error",
          check: "tests",
          phase: "phase-01",
          message: 'test line 1 departs from the format: "add unit tests for the exporter"',
        },
      ]);
      expect(report.findings.some((f) => f.check === "files")).toBe(true);
      expect(report.findings.some((f) => f.check === "models")).toBe(true);
      expect(report.findings.some((f) => f.check === "structure")).toBe(false);
    });

    it("reports nothing for formatted lines, `- (none)` or no section", async () => {
      for (const overrides of [{ testStrategy: `- ${LINE}` }, { testStrategy: "- (none)" }, {}]) {
        const report = await runLint(planMd(overrides));
        expect(report.findings).toEqual([]);
      }
    });

    it("flags nothing on a last phase with an empty test strategy and no other defect", async () => {
      const first = planMd({ testStrategy: `- ${LINE}` });
      const second = planMd({ testStrategy: "- (none)" })
        .slice(planMd().indexOf("## phase-01"))
        .replaceAll("phase-01", "phase-02");
      const plan = `${first}\n${second}`;

      const report = await runLint(plan);

      expect(report.findings).toEqual([]);
    });

    it("names only a phase's first departure, by its source item number", async () => {
      const report = await runLint(
        planMd({ testStrategy: [`- ${LINE}`, "- second is prose", "- third too"].join("\n") }),
      );

      expect(report.findings).toEqual([
        {
          severity: "error",
          check: "tests",
          phase: "phase-01",
          message: 'test line 2 departs from the format: "second is prose"',
        },
      ]);
    });

    it("reports the departure after the interactive and acceptance rows", async () => {
      const report = await runLint(
        planMd({ header: ["**Mode:** sometimes"], testStrategy: "- prose" }),
      );

      const checks = report.findings.map((f) => f.check);
      expect(checks).toContain("interactive");
      expect(checks.indexOf("tests")).toBeGreaterThan(checks.lastIndexOf("interactive"));
      expect(checks.filter((c) => c === "tests")).toHaveLength(1);
    });

    it("reports a departure even when the plan does not parse", async () => {
      const broken = planMd({ testStrategy: "- prose" }).replace(
        "## Required commands\n\n- (none)\n\n",
        "",
      );

      const report = await runLint(broken);

      expect(report.findings.some((f) => f.check === "structure")).toBe(true);
      expect(report.findings.filter((f) => f.check === "tests")).toHaveLength(1);
    });

    // A loose plan.md is not validated as an artifact, so its frontmatter can
    // fail to decode: that is said, never read as a plan without a source spec.
    it("warns once of a loose plan.md whose frontmatter does not decode, and reads no spec", async () => {
      const spec = "docs/specs/2610231100-invoice-export.md";
      const plan = planMd({
        frontmatter: `---\nsource-spec: ${spec}\ncompletes-spec: true\n---\n`,
        testStrategy: `- ${LINE} · ac-a`,
      });

      const report = await runLint(plan, {}, { planRel: "plan.md" });

      expect(report.findings.filter((f) => f.check === "tests")).toEqual([
        {
          severity: "warning",
          check: "tests",
          phase: null,
          message:
            "the plan's frontmatter does not decode (status: is missing): no source spec is read, no criterion id is checked",
        },
      ]);
    });

    it("warns once of a source-spec outside the repository, and reads nothing there", async () => {
      const outside = "../../elsewhere/2610231100-invoice-export.md";
      const plan = planMd({
        frontmatter: frontmatterWithSpec(outside),
        testStrategy: `- ${LINE} · ac-a`,
      });

      const report = await runLint(
        plan,
        { "/elsewhere/2610231100-invoice-export.json": "{ not json" },
        { planRel: "plan.md" },
      );

      expect(report.findings.filter((f) => f.check === "tests")).toEqual([
        {
          severity: "warning",
          check: "tests",
          phase: null,
          message: `source spec ${outside} is not a spec path under docs/specs/: no criterion id is checked`,
        },
      ]);
    });
  });

  it("reports only structure findings for a structurally broken plan", async () => {
    const broken = planMd().replace("## Required commands\n\n- (none)\n\n", "");

    const report = await runLint(broken);

    expect(report.findings.every((f) => f.check === "structure")).toBe(true);
    expect(report.findings).toContainEqual({
      severity: "error",
      check: "structure",
      phase: null,
      message: "the `## Required commands` section is missing",
    });
  });

  it("reports a phase whose heading lacks its id as a structure error naming it", async () => {
    // phase-03 follows, so the numbering shows phase-02 is missing.
    const phase03 = PLAN_WITH_TWO_PHASES.slice(PLAN_WITH_TWO_PHASES.indexOf("## phase-02"))
      .replace(
        "## phase-02 — Second Phase {#phase-02-second}",
        "## phase-03 — Third Phase {#phase-03-third}",
      )
      .replace("do thing two", "do thing three");
    const plan = `${PLAN_WITH_TWO_PHASES.replace("## phase-02 — Second", "## Step two — Second")}\n${phase03}`;

    const report = await runLint(plan, { "/repo/src/b.ts": "export {}" });

    expect(report.findings).toContainEqual({
      severity: "error",
      check: "structure",
      phase: "phase-02",
      message: "plan.md has no section for `phase-02`, which needs a `## phase-02 — …` heading",
    });
    expect(hasLintErrors(report.findings)).toBe(true);
  });

  it("reports an edit of a file absent from the working tree", async () => {
    const report = await runLint(planMd({ edit: "- src/missing.ts" }));

    expect(report.findings).toEqual([
      {
        severity: "error",
        check: "files",
        phase: "phase-01",
        message:
          "`src/missing.ts` is listed to edit but does not exist, and no earlier phase creates it",
      },
    ]);
  });

  it("reports a required command covered by neither the grants nor the gate profile", async () => {
    const report = await runLint(planMd({ requiredCommands: "- deno" }));

    expect(report.findings).toEqual([
      {
        severity: "error",
        check: "commands",
        phase: null,
        message:
          "the required command `deno` is covered by neither `security.agentCommands` nor the gate profile",
      },
    ]);
  });

  // ac-lint-instruction-command-allowed
  it("warns only about an instruction command that no allowance covers", async () => {
    const narrow: ResolvedConfig = {
      ...config,
      security: { ...config.security, agentCommands: ["pnpm exec tsx"] },
    };
    const instructions = [
      "- Run `pnpm exec tsx scripts/a.ts`, covered by the Required command.",
      "- Run `pnpm test`, covered by the gate profile.",
      "- Read `src/a.ts` and `phax.json`, and write `Effect.gen(function* () {})`.",
      "- Remove it with `git rm -r`, which nothing allows.",
      "",
      "```sh",
      "git mv a b",
      "```",
    ].join("\n");

    const report = await runLint(
      planMd({ requiredCommands: "- pnpm exec tsx", instructions }),
      {},
      {
        config: narrow,
      },
    );

    expect(report.findings).toEqual([
      {
        severity: "warning",
        check: "commands",
        phase: "phase-01",
        message:
          "the instructions name `git rm -r`, which neither Required commands, `security.agentCommands` nor the gate profile allows",
      },
    ]);
  });

  it("reports an unknown model id and names the phase", async () => {
    const report = await runLint(planMd({ model: "claude-imaginary-9" }));

    expect(report.findings).toEqual([
      {
        severity: "error",
        check: "models",
        phase: "phase-01",
        message: 'claude-imaginary-9 / medium: model id "claude-imaginary-9" not found in catalog',
      },
      {
        severity: "warning",
        check: "models",
        phase: "phase-01",
        message:
          "claude-imaginary-9 / medium: no bound governs; departs from the policy default (claude-sonnet-5-6 / medium) with no **Assignment reason:** line",
      },
    ]);
  });

  it("fails the effect, without a finding, when the plan cannot be read", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakeShell = makeFakeShell();

    const exit = await Effect.runPromiseExit(
      lintPlan({
        planMdPath: PLAN_PATH,
        reportPath: PLAN_PATH,
        repoRelPath: PLAN_REL,
        config,
        home: testHome("/home/user/.phax"),
      }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer, makeFakeGit().layer))),
    );

    expect(Exit.isFailure(exit)).toBe(true);
  });

  describe("repo-tracked plan checks", () => {
    it("fails with ArtifactValidationError, naming the grammar, on an off-grammar name", async () => {
      const result = await Effect.runPromise(
        Effect.result(lintEffect(planMd(), {}, { planRel: "docs/plans/Thing_Plan.md" })),
      );

      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.failure).toBeInstanceOf(ArtifactValidationError);
        expect((result.failure as ArtifactValidationError).message).toBe(
          "the name of `docs/plans/Thing_Plan.md` does not match `<YYMMDDHHMM>-<slug>-plan.md`",
        );
      }
    });

    it("fails with ArtifactValidationError on a well-named plan with no frontmatter", async () => {
      const result = await Effect.runPromise(
        Effect.result(lintEffect(planMd({ frontmatter: "" }))),
      );

      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.failure).toBeInstanceOf(ArtifactValidationError);
      }
    });

    it("reports a plan slug that differs from its source spec's slug as a structure error", async () => {
      const report = await runLint(
        planMd({
          frontmatter: frontmatterWithSpec("docs/specs/2609101200-other-thing.md"),
          edit: "- src/a.ts",
        }),
        { "/repo/src/a.ts": "export {}" },
      );

      expect(report.findings).toEqual([
        {
          severity: "error",
          check: "structure",
          phase: null,
          message: "the slug `thing` differs from the source spec's slug `other-thing`",
        },
        {
          severity: "warning",
          check: "tests",
          phase: null,
          message:
            "source spec docs/specs/2609101200-other-thing.md is not found, here or under docs/specs/archive/: no criterion id is checked",
        },
      ]);
    });

    it("reports nothing when the slug matches its source spec's, archived or live", async () => {
      for (const spec of [
        "docs/specs/2609101200-thing.md",
        "docs/specs/archive/2609101200-thing.md",
      ]) {
        const report = await runLint(
          planMd({ frontmatter: frontmatterWithSpec(spec), edit: "- src/a.ts" }),
          { "/repo/src/a.ts": "export {}" },
        );
        expect(report.findings.filter((f) => f.check !== "tests")).toEqual([]);
      }
    });

    it.each([
      [
        "no completes-spec beside a spec path",
        "---\nstatus: Draft\nsource-spec: docs/specs/2609101200-thing.md\n---\n",
        "completes-spec: is missing",
      ],
      [
        "a non-boolean completes-spec",
        frontmatterWithSpec("docs/specs/2609101200-thing.md", '"yes"'),
        "completes-spec: must be true or false",
      ],
      [
        "completes-spec beside source-spec: null",
        "---\nstatus: Draft\nsource-spec: null\ncompletes-spec: false\n---\n",
        "completes-spec: is inconsistent with source-spec: null",
      ],
    ])(
      "fails with ArtifactValidationError naming completes-spec for %s",
      async (_label, frontmatter, detail) => {
        const result = await Effect.runPromise(
          Effect.result(
            lintEffect(planMd({ frontmatter, edit: "- src/a.ts" }), {
              "/repo/src/a.ts": "export {}",
            }),
          ),
        );

        expect(Result.isFailure(result)).toBe(true);
        if (Result.isFailure(result)) {
          expect(result.failure).toBeInstanceOf(ArtifactValidationError);
          expect((result.failure as ArtifactValidationError).message).toContain(detail);
        }
      },
    );

    it.each(["true", "false"])(
      "lints a plan with completes-spec: %s without a validation refusal",
      async (completesSpec) => {
        const report = await runLint(
          planMd({
            frontmatter: frontmatterWithSpec("docs/specs/2609101200-thing.md", completesSpec),
            edit: "- src/a.ts",
          }),
          { "/repo/src/a.ts": "export {}" },
        );
        expect(report.findings.filter((f) => f.check !== "tests")).toEqual([]);
      },
    );

    it("skips both checks for a loose plan.md outside docs/plans/", async () => {
      for (const frontmatter of ["", frontmatterWithSpec("docs/specs/2609101200-other.md")]) {
        const report = await runLint(
          planMd({ frontmatter, edit: "- src/a.ts" }),
          { "/repo/src/a.ts": "export {}" },
          { planRel: "examples/hello-world/plan.md" },
        );
        expect(report.findings.filter((f) => f.check !== "tests")).toEqual([]);
      }
    });
  });

  describe("what the next steps depend on", () => {
    it.each([
      [
        "a tracked Draft beside its sidecar",
        PLAN_REL,
        DRAFT_FRONTMATTER,
        { [PLAN_PATH.replace(/\.md$/, ".json")]: "{}" },
        { status: "Draft", tracked: true, headless: true },
      ],
      [
        "a tracked Draft written by hand",
        PLAN_REL,
        DRAFT_FRONTMATTER,
        {},
        { status: "Draft", tracked: true, headless: false },
      ],
      [
        "a loose plan with no frontmatter",
        "examples/hello-world/plan.md",
        "",
        {},
        { status: null, tracked: false, headless: false },
      ],
    ] as const)("reads %s", async (_label, planRel, frontmatter, files, linted) => {
      const planPath = `${REPO_ROOT}/${planRel}`;
      const fakeFs = makeFakeFileSystem();
      fakeFs.impl.setFile(planPath, planMd({ frontmatter }));
      for (const [path, content] of Object.entries(files)) fakeFs.impl.setFile(path, content);

      const answer = await Effect.runPromise(
        lintPlanWithState({
          planMdPath: planPath,
          reportPath: planPath,
          repoRelPath: planRel,
          config,
          home: testHome("/home/user/.phax"),
        }).pipe(
          Effect.provide(Layer.mergeAll(fakeFs.layer, makeFakeShell().layer, makeFakeGit().layer)),
        ),
      );

      expect(answer.linted).toEqual(linted);
    });
  });

  describe("advisory check", () => {
    const auditorConfig = { ...config, planAuditor: { command: "audit-plan" } } as ResolvedConfig;
    const REPORT_URL = schemaUrl("plan-audit-report", CURRENT_STAMPS["plan-audit-report"]);
    const REQUEST_URL = schemaUrl("plan-audit-request", CURRENT_STAMPS["plan-audit-request"]);
    // The answer an auditor prints: the findings under the report's own `$schema`.
    const answer = (findings: readonly unknown[]): string =>
      JSON.stringify({ $schema: REPORT_URL, findings });

    it("never spawns the shell when no plan auditor is registered", async () => {
      const fakeShell = makeFakeShell();
      fakeShell.impl.setDefaultResponse({
        exitCode: 0,
        stdout: answer([]),
        stderr: "",
      });

      const report = await runLint(
        planMd({ edit: "- src/a.ts" }),
        { "/repo/src/a.ts": "export {}" },
        { fakeShell },
      );

      expect(report.findings).toEqual([]);
      expect(fakeShell.impl.calls).toHaveLength(0);
    });

    it("sends exactly the phase projection — no gated phase, models, or optional files", async () => {
      const fakeShell = makeFakeShell();
      fakeShell.impl.setDefaultResponse({
        exitCode: 0,
        stdout: answer([]),
        stderr: "",
      });

      await runLint(
        PLAN_WITH_TWO_PHASES,
        { "/repo/src/b.ts": "export {}" },
        { config: auditorConfig, fakeShell },
      );

      expect(fakeShell.impl.calls).toHaveLength(1);
      expect(fakeShell.impl.calls[0]?.command).toEqual(["audit-plan"]);
      expect(fakeShell.impl.calls[0]?.cwd).toBe(REPO_ROOT);
      expect(JSON.parse(fakeShell.impl.calls[0]?.stdin ?? "")).toEqual({
        $schema: REQUEST_URL,
        phases: [
          { id: "phase-01", files: ["src/a.ts", "src/b.ts"] },
          { id: "phase-02", files: ["src/a.ts"] },
        ],
      });
    });

    it("fans an auditor finding out to one advisory warning per named phase, appended last", async () => {
      const fakeShell = makeFakeShell();
      fakeShell.impl.setDefaultResponse({
        exitCode: 0,
        stdout: answer([
          { message: "two-phase finding", phases: ["phase-01", "phase-02"] },
          { message: "no-phase finding", phases: [] },
        ]),
        stderr: "",
      });

      const report = await runLint(
        PLAN_WITH_TWO_PHASES,
        { "/repo/src/b.ts": "export {}" },
        { config: auditorConfig, fakeShell },
      );

      expect(report.findings).toEqual([
        { severity: "warning", check: "advisory", phase: "phase-01", message: "two-phase finding" },
        { severity: "warning", check: "advisory", phase: "phase-02", message: "two-phase finding" },
        { severity: "warning", check: "advisory", phase: null, message: "no-phase finding" },
      ]);
    });

    it("reads the stamped answer of the spec: one advisory warning on the phase, no error", async () => {
      const fakeShell = makeFakeShell();
      fakeShell.impl.setDefaultResponse({
        exitCode: 0,
        stdout: answer([{ message: "m", phases: ["phase-01"] }]),
        stderr: "",
      });

      const report = await runLint(
        PLAN_WITH_TWO_PHASES,
        { "/repo/src/b.ts": "export {}" },
        { config: auditorConfig, fakeShell },
      );

      expect(report.findings).toEqual([
        { severity: "warning", check: "advisory", phase: "phase-01", message: "m" },
      ]);
      expect(hasLintErrors(report.findings)).toBe(false);
    });

    it("writes a request the schemas package reads as a plan-audit-request, shape next until its cut", async () => {
      const fakeShell = makeFakeShell();
      fakeShell.impl.setDefaultResponse({ exitCode: 0, stdout: answer([]), stderr: "" });

      await runLint(
        PLAN_WITH_TWO_PHASES,
        { "/repo/src/b.ts": "export {}" },
        { config: auditorConfig, fakeShell },
      );

      const stdin: unknown = JSON.parse(fakeShell.impl.calls[0]?.stdin ?? "");
      const parsed = parsePlanAuditRequest(stdin);
      expect(parsed.ok).toBe(true);
      // `next` until the release cut lists the request's stamp in the ledger, that release after.
      const ledgerPath = fileURLToPath(
        new URL("../../packages/schemas/releases.json", import.meta.url),
      );
      const releases = parseReleaseLedger(readFileSync(ledgerPath, "utf8"), ledgerPath);
      if (parsed.ok) expect(parsed.shape).toBe(shapeAt("next", stdin, releases));
    });

    it("reports an unstamped answer as a single warning naming the report URL", async () => {
      const fakeShell = makeFakeShell();
      fakeShell.impl.setDefaultResponse({
        exitCode: 0,
        stdout: JSON.stringify({ findings: [] }),
        stderr: "",
      });

      const report = await runLint(
        PLAN_WITH_TWO_PHASES,
        { "/repo/src/b.ts": "export {}" },
        { config: auditorConfig, fakeShell },
      );

      expect(report.findings).toEqual([
        {
          severity: "warning",
          check: "advisory",
          phase: null,
          message: `the plan auditor failed: a plan-audit-report document carries $schema; this phax reads ${REPORT_URL}`,
        },
      ]);
    });

    it("reports a failing auditor as a single warning without failing the lint", async () => {
      const fakeShell = makeFakeShell();
      fakeShell.impl.setDefaultResponse({ exitCode: 1, stdout: "", stderr: "boom" });

      const report = await runLint(
        PLAN_WITH_TWO_PHASES,
        { "/repo/src/b.ts": "export {}" },
        { config: auditorConfig, fakeShell },
      );

      expect(report.findings).toEqual([
        {
          severity: "warning",
          check: "advisory",
          phase: null,
          message:
            "the plan auditor failed: Plan auditor exited with code 1, and its stderr reads: boom",
        },
      ]);
    });

    it("never spawns the shell for a structurally broken plan even with an auditor registered", async () => {
      const fakeShell = makeFakeShell();
      const broken = planMd().replace("## Required commands\n\n- (none)\n\n", "");

      const report = await runLint(broken, {}, { config: auditorConfig, fakeShell });

      expect(report.findings.every((f) => f.check === "structure")).toBe(true);
      expect(fakeShell.impl.calls).toHaveLength(0);
    });
  });

  // Spec assignment-bounds §8, with the §6 bounds and report of a made-up
  // acme-billing repository.
  describe("assignment bounds", () => {
    const PROVIDER = "acme-guard architecture";
    const CORE_DECIDE_BOUND: Assignments[number] = {
      kind: "part",
      part: "core-decide",
      model: "claude-opus-5-5",
      effort: { min: "medium", max: "high" },
    };
    const SCHEMAS_BOUND: Assignments[number] = {
      kind: "globs",
      globs: ["src/*/schemas/**"],
      model: "claude-sonnet-5-6",
      effort: { min: "medium", max: "high" },
    };
    const DOCS_BOUND: Assignments[number] = {
      kind: "part",
      part: "docs",
      model: "claude-haiku-5-5",
      effort: { min: "low", max: "medium" },
    };
    const BOUNDS: Assignments = [CORE_DECIDE_BOUND, SCHEMAS_BOUND, DOCS_BOUND];
    const PARTS = [
      {
        id: "core-decide",
        name: "core · decide",
        description: "Pure functions that decide a command against the current state.",
        globs: ["src/core/decide/**"],
      },
      {
        id: "http-requests",
        name: "http · requests",
        description: "Schemas that decode every inbound HTTP request.",
        globs: ["src/http/requests/**"],
      },
      {
        id: "docs",
        name: "docs",
        description: "User-facing documentation pages.",
        globs: ["docs/**", "*.md"],
      },
    ];
    const REPORT = architectureReportJson(PARTS);
    const EXISTING = {
      "/repo/src/http/schemas/refund.ts": "export {}",
      "/repo/src/app/main.ts": "",
    };
    const B0 = "assignments[0] (part core-decide: claude-opus-5-5, medium–high)";

    function boundsConfig(assignments: Assignments = BOUNDS, withProvider = true): ResolvedConfig {
      return {
        ...config,
        assignments,
        ...(withProvider ? { architecture: { command: PROVIDER } } : {}),
      } as ResolvedConfig;
    }

    function provider(stdout = REPORT, exitCode = 0) {
      const shell = makeFakeShell();
      shell.impl.setResponse(PROVIDER, { exitCode, stdout, stderr: "" });
      return shell;
    }

    interface BoundsPhase {
      readonly model: string;
      readonly effort: string;
      readonly create?: readonly string[];
      readonly edit?: readonly string[];
      readonly optional?: readonly string[];
      readonly header?: readonly string[];
    }

    function boundsPlan(phases: readonly BoundsPhase[]): string {
      const sections = phases.map((p, i) => {
        const id = `phase-${String(i + 1).padStart(2, "0")}`;
        return `## ${id} — Phase ${i + 1} {#${id}}

**Recommended model:** ${p.model}
**Recommended effort:** ${p.effort}${(p.header ?? []).map((line) => `\n${line}`).join("")}

### Planned files to create

${bulletList(p.create)}

### Planned files to edit

${bulletList(p.edit)}

### Optional files that may be edited

${bulletList(p.optional)}

### Commit subject

feat(test): phase ${i + 1}

### Commit body

Does phase ${i + 1}.
`;
      });
      return `${DRAFT_FRONTMATTER}# Refunds\n\n## Gate profile\n\n\`standard\`\n\n## Required commands\n\n- (none)\n\n${sections.join("\n")}`;
    }

    // phase-01 sits at the policy default with no file, so only phase-02 speaks.
    const QUIET: BoundsPhase = { model: "claude-sonnet-5-6", effort: "medium" };

    async function lint(
      phase02: BoundsPhase,
      cfg = boundsConfig(),
      shell = provider(),
    ): Promise<LintReport> {
      return runLint(boundsPlan([QUIET, phase02]), EXISTING, { config: cfg, fakeShell: shell });
    }

    it("the first matching bound governs", async () => {
      const departing = await lint({
        model: "claude-sonnet-5-6",
        effort: "medium",
        create: ["src/core/decide/refund.ts"],
        edit: ["src/http/schemas/refund.ts"],
      });
      expect(modelFindingsOf(departing)).toEqual([
        {
          severity: "error",
          check: "models",
          phase: "phase-02",
          message: `claude-sonnet-5-6 / medium: outside ${B0} with no **Assignment reason:** line`,
        },
      ]);
      expect(hasLintErrors(departing.findings)).toBe(true);

      const conforming = await lint({
        model: "claude-opus-5-5",
        effort: "medium",
        create: ["src/core/decide/refund.ts"],
        edit: ["src/http/schemas/refund.ts"],
      });
      expect(modelFindingsOf(conforming)).toEqual([]);
    });

    it("optional files count", async () => {
      const r = await lint({
        model: "claude-sonnet-5-6",
        effort: "medium",
        optional: ["src/core/decide/refund.ts"],
      });
      expect(modelFindingsOf(r).map((f) => [f.severity, f.phase, f.message])).toEqual([
        [
          "error",
          "phase-02",
          `claude-sonnet-5-6 / medium: outside ${B0} with no **Assignment reason:** line`,
        ],
      ]);
    });

    it("an effort outside the range departs", async () => {
      const low = await lint({
        model: "claude-opus-5-5",
        effort: "low",
        create: ["src/core/decide/refund.ts"],
      });
      expect(modelFindingsOf(low).map((f) => f.severity)).toEqual(["error"]);
      const high = await lint({
        model: "claude-opus-5-5",
        effort: "high",
        create: ["src/core/decide/refund.ts"],
      });
      expect(modelFindingsOf(high)).toEqual([]);
    });

    it("a stated departure is a warning that quotes the reason", async () => {
      const r = await lint({
        model: "claude-sonnet-5-6",
        effort: "medium",
        create: ["src/core/decide/refund.ts"],
        header: [
          "**Assignment reason:** Renames the decider's inputs only; no decision logic changes.",
        ],
      });
      expect(modelFindingsOf(r)).toEqual([
        {
          severity: "warning",
          check: "models",
          phase: "phase-02",
          message: `claude-sonnet-5-6 / medium: outside ${B0}: "Renames the decider's inputs only; no decision logic changes."`,
        },
      ]);
      expect(hasLintErrors(r.findings)).toBe(false);
    });

    it("a conforming phase with a reason warns", async () => {
      const r = await lint({
        model: "claude-sonnet-5-6",
        effort: "high",
        edit: ["src/http/schemas/refund.ts"],
        header: ["**Assignment reason:** Mechanical."],
      });
      expect(modelFindingsOf(r)).toEqual([
        {
          severity: "warning",
          check: "models",
          phase: "phase-02",
          message:
            "conforms to assignments[1] (globs src/*/schemas/**: claude-sonnet-5-6, medium–high) but carries an **Assignment reason:** line",
        },
      ]);
      expect(hasLintErrors(r.findings)).toBe(false);
    });

    it("asks the provider once, for the whole repository, on a plan of three phases", async () => {
      const shell = provider();
      await runLint(
        boundsPlan([
          QUIET,
          { model: "claude-opus-5-5", effort: "high", create: ["src/core/decide/refund.ts"] },
          { model: "claude-haiku-5-5", effort: "low", create: ["docs/refunds.md"] },
        ]),
        EXISTING,
        { config: boundsConfig(), fakeShell: shell },
      );
      const calls = shell.impl.calls.filter((c) => c.command.join(" ") === PROVIDER);
      expect(calls).toHaveLength(1);
      const request = JSON.parse(calls[0]!.stdin!) as Record<string, unknown>;
      expect(request["$schema"]).toMatch(
        /^https:\/\/docs\.phax\.run\/schemas\/architecture-request\/\d+\.\d+\.\d+\.json$/,
      );
      expect(request["files"]).toBeNull();
    });

    const UNSTATED: BoundsPhase = {
      model: "claude-sonnet-5-6",
      effort: "medium",
      create: ["src/core/decide/refund.ts"],
    };
    it("an unresolved part bound fails lint and compares nothing", async () => {
      const noProvider = await lint(UNSTATED, boundsConfig(BOUNDS, false));
      expect(modelFindingsOf(noProvider)).toEqual([
        unresolved(0, "core-decide", "no architecture provider is configured"),
        unresolved(2, "docs", "no architecture provider is configured"),
      ]);

      const failing = await lint(UNSTATED, boundsConfig(), provider("", 3));
      expect(modelFindingsOf(failing)).toEqual([
        unresolved(0, "core-decide", "architecture provider exited with code 3"),
        unresolved(2, "docs", "architecture provider exited with code 3"),
      ]);

      const noDocs = await lint(
        UNSTATED,
        boundsConfig(),
        provider(architectureReportJson(PARTS.slice(0, 2))),
      );
      expect(modelFindingsOf(noDocs)).toEqual([
        unresolved(2, "docs", "the architecture report has no part docs"),
      ]);
      for (const r of [noProvider, failing, noDocs]) expect(hasLintErrors(r.findings)).toBe(true);
    });

    it("an invalid bound is one lint error and compares nothing", async () => {
      const r = await lint(
        UNSTATED,
        boundsConfig([{ ...CORE_DECIDE_BOUND, model: "claude-opus-9" }, SCHEMAS_BOUND, DOCS_BOUND]),
      );
      expect(modelFindingsOf(r)).toEqual([
        {
          severity: "error",
          check: "models",
          phase: null,
          message: "assignments[0].model: claude-opus-9 is not in the catalog",
        },
      ]);
    });

    it("globs bounds are checked without a provider", async () => {
      const globsOnly: Assignments = [
        {
          kind: "globs",
          globs: ["src/core/decide/**"],
          model: "claude-opus-5-5",
          effort: { min: "medium", max: "high" },
        },
      ];
      for (const withProvider of [true, false]) {
        const shell = provider();
        const r = await lint(UNSTATED, boundsConfig(globsOnly, withProvider), shell);
        expect(modelFindingsOf(r).map((f) => [f.severity, f.phase, f.message])).toEqual([
          [
            "error",
            "phase-02",
            "claude-sonnet-5-6 / medium: outside assignments[0] (globs src/core/decide/**: claude-opus-5-5, medium–high) with no **Assignment reason:** line",
          ],
        ]);
        expect(shell.impl.calls.filter((c) => c.command.join(" ") === PROVIDER)).toEqual([]);
      }
    });

    it("the policy default warns where no bound governs", async () => {
      const OFF_DEFAULT =
        "claude-opus-5-5 / high: no bound governs; departs from the policy default (claude-sonnet-5-6 / medium) with no **Assignment reason:** line";
      const AT_DEFAULT =
        "no bound governs; takes the policy default (claude-sonnet-5-6 / medium) but carries an **Assignment reason:** line";
      const MAIN = ["src/app/main.ts"];
      const REASON = ["**Assignment reason:** Designs the entry point."];
      // No bounds and no provider, then the §6 bounds and report.
      for (const cfg of [config, boundsConfig()]) {
        const unstated = await lint({ model: "claude-opus-5-5", effort: "high", edit: MAIN }, cfg);
        expect(modelFindingsOf(unstated).map((f) => [f.severity, f.message])).toEqual([
          ["warning", OFF_DEFAULT],
        ]);
        const stated = await lint(
          { model: "claude-opus-5-5", effort: "high", edit: MAIN, header: REASON },
          cfg,
        );
        expect(modelFindingsOf(stated)).toEqual([]);
        const atDefault = await lint(
          { model: "claude-sonnet-5-6", effort: "medium", edit: MAIN, header: REASON },
          cfg,
        );
        expect(modelFindingsOf(atDefault).map((f) => [f.severity, f.message])).toEqual([
          ["warning", AT_DEFAULT],
        ]);
        for (const r of [unstated, stated, atDefault]) {
          expect(hasLintErrors(r.findings)).toBe(false);
        }
      }
    });

    it("a Model reason line is an error, and the phase departs without a reason", async () => {
      const r = await lint({
        ...UNSTATED,
        header: ["**Model reason:** Renames the decider's inputs only."],
      });
      expect(modelFindingsOf(r).map((f) => [f.severity, f.message])).toEqual([
        [
          "error",
          "`**Model reason:**` is no longer read, so write `**Assignment reason:**` instead",
        ],
        ["error", `claude-sonnet-5-6 / medium: outside ${B0} with no **Assignment reason:** line`],
      ]);
    });
  });
});

describe("plans lint under the code link", { timeout: 60_000 }, () => {
  const EDIT = "src/export/csv.ts";
  let project: LinkedProject | undefined;

  afterEach(() => {
    project?.dispose();
    project = undefined;
  });

  async function lintCli(opts: Parameters<typeof createLinkedProject>[0]) {
    project = createLinkedProject(opts);
    const path = project.writePlan("export-csv", { edits: [EDIT], sourceSpec: null });
    return phaxCall(["plans", "lint", path, "--json"]);
  }

  it("checks planned files against the code root (ac-lint-files)", async () => {
    const result = await lintCli({});
    const findings = (JSON.parse(result.out) as { findings: LintFinding[] }).findings;
    expect(findings.filter((f) => f.check === "files")).toEqual([]);
  });

  it("without the link the same plan reports the file missing", async () => {
    const result = await lintCli({ link: false });
    const findings = (JSON.parse(result.out) as { findings: LintFinding[] }).findings;
    expect(findings.filter((f) => f.check === "files").map((f) => f.message)).toEqual([
      `\`${EDIT}\` is listed to edit but does not exist, and no earlier phase creates it`,
    ]);
    expect(result.code).toBe(1);
  });

  it("refuses the lint when the linked root is not ignored", async () => {
    const result = await lintCli({ ignored: false });
    expect(result.code).toBe(2);
    expect(result.out + result.err).toContain("not ignored by this repository");
  });
});
