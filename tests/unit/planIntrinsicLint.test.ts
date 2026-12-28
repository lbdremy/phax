/**
 * `planIntrinsicLint` is the one producer of the plan-intrinsic lint findings, which `phax plans
 * lint` reports and `phax artifact approve` refuses on (spec run-robustness §5.10).
 */
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";
import { lintPlan, type LintReport } from "../../src/app/lintPlan.js";
import { planIntrinsicErrors, planIntrinsicLint } from "../../src/app/planIntrinsicLint.js";
import { PlanLintRefusedError } from "../../src/domain/errors.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { renderLintFindingRow, renderLintReport } from "../../src/domain/plan/lintRender.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { testHome } from "../helpers/testHome.js";

const REPO_ROOT = "/repo";
const PLAN_REL = "docs/plans/2609101260-thing-plan.md";
const INTRINSIC = new Set(["structure", "tests", "interactive", "acceptance"]);
const NO_PROVIDER = 'no "acceptance" provider is configured';

function config(acceptance: boolean): ResolvedConfig {
  return {
    raw: {
      name: "test-project",
      state: { root: "/home/user/.phax" },
      beforeGate: [],
      gateProfiles: {
        standard: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "pnpm test", surface: "local", firing: "every-phase", output: "log" }],
        },
      },
    },
    stateRoot: "/home/user/.phax",
    namespace: "test-project",
    repoRoot: REPO_ROOT,
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low",
    fileReconciliationMode: "report_only",
    publish: resolvePublishConfig(undefined),
    complianceReview: resolveComplianceReviewConfig(undefined),
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
    security: {
      profile: "unsafe",
      filesystem: { allowRead: [], allowWrite: [] },
      network: { profile: "provider-only" },
      mcp: { mode: "disabled", allow: [] },
      agentCommands: ["pnpm"],
    },
    records: {
      enabled: false,
      transcript: false,
      destination: { kind: "in-repo" },
      autoPush: false,
    },
    ...(acceptance ? { acceptance: { command: "run-acceptance" } } : {}),
  };
}

interface Phase {
  readonly header?: readonly string[];
  readonly create?: readonly string[];
  readonly testStrategy?: string;
}

function phaseMd(index: number, phase: Phase): string {
  const id = `phase-${String(index).padStart(2, "0")}`;
  const create = phase.create ?? [`src/${id}.ts`];
  return [
    `## ${id} — Step ${index} {#${id}-step}`,
    "",
    "**Recommended model:** claude-sonnet-5-6",
    "**Recommended effort:** medium",
    ...(phase.header ?? []),
    "",
    "### Planned files to create",
    "",
    ...(create.length === 0 ? ["- (none)"] : create.map((f) => `- ${f}`)),
    "",
    "### Planned files to edit",
    "",
    "- (none)",
    "",
    "### Optional files that may be edited",
    "",
    "- (none)",
    "",
    ...(phase.testStrategy === undefined ? [] : ["### Test strategy", "", phase.testStrategy, ""]),
    "### Commit subject",
    "",
    `feat: step ${index}`,
    "",
    "### Commit body",
    "",
    `Does step ${index}.`,
    "",
  ].join("\n");
}

function planMd(
  phases: readonly Phase[],
  opts: { readonly sourceSpec?: string; readonly ids?: readonly number[] } = {},
): string {
  const frontmatter =
    opts.sourceSpec === undefined
      ? "---\nstatus: Draft\nsource-spec: null\n---\n"
      : `---\nstatus: Draft\nsource-spec: ${opts.sourceSpec}\ncompletes-spec: true\n---\n`;
  return [
    `${frontmatter}# Thing`,
    "",
    "## Gate profile",
    "",
    "`standard`",
    "",
    "## Required commands",
    "",
    "- `make deploy`",
    "",
    ...phases.map((phase, i) => phaseMd(opts.ids?.[i] ?? i + 1, phase)),
  ].join("\n");
}

const ACCEPTANCE_FILE = "tests/count.test.ts";

// Plans holding each kind of finding: intrinsic errors and warnings, and the errors of the
// checks that read the environment (the uncovered Required command every plan carries, an old
// Model reason line, a missing acceptance provider), which approval never refuses on.
const FIXTURES: readonly { readonly name: string; readonly md: string }[] = [
  { name: "a plan with no intrinsic error", md: planMd([{}]) },
  {
    name: "a malformed test line",
    md: planMd([{ testStrategy: "- counts up -- small · example · the count · in-phase" }]),
  },
  { name: "a gap in the phase numbers", md: planMd([{}, {}], { ids: [1, 3] }) },
  {
    name: "a slug that differs from its spec's",
    md: planMd([{}], { sourceSpec: "docs/specs/2609101259-other.md" }),
  },
  {
    name: "two interactive phases in a row",
    md: planMd([{ header: ["**Mode:** interactive"] }, { header: ["**Mode:** interactive"] }]),
  },
  {
    name: "a malformed acceptance line",
    md: planMd([{ header: ["**Acceptance phase:** maybe"] }, {}]),
  },
  {
    name: "an acceptance pair",
    md: planMd([
      {
        header: ["**Acceptance phase:** yes", `**Acceptance test files:** \`${ACCEPTANCE_FILE}\``],
        create: [ACCEPTANCE_FILE],
        testStrategy: "- the counter counts up — small · example · the count · acceptance",
      },
      {},
    ]),
  },
  { name: "an old Model reason line", md: planMd([{ header: ["**Model reason:** old"] }]) },
  { name: "a plan that does not parse", md: planMd([{}]).replace("### Commit subject", "") },
];

function layer(plan: string) {
  const fs = makeFakeFileSystem();
  fs.impl.setFile(`${REPO_ROOT}/${PLAN_REL}`, plan);
  const shell = makeFakeShell();
  shell.impl.setDefaultResponse({ exitCode: 0, stdout: "", stderr: "" });
  return Layer.mergeAll(fs.layer, shell.layer, makeFakeGit().layer);
}

type Intrinsic = Parameters<typeof planIntrinsicErrors>[0];

function intrinsic(plan: string): Promise<Intrinsic> {
  return Effect.runPromise(
    planIntrinsicLint({ planMd: plan, repoRelPath: PLAN_REL, repoRoot: REPO_ROOT }).pipe(
      Effect.provide(layer(plan)),
    ),
  );
}

function lint(plan: string, acceptance: boolean): Promise<LintReport> {
  return Effect.runPromise(
    lintPlan({
      planMdPath: `${REPO_ROOT}/${PLAN_REL}`,
      reportPath: PLAN_REL,
      repoRelPath: PLAN_REL,
      config: config(acceptance),
      home: testHome("/home/user/.phax"),
    }).pipe(Effect.provide(layer(plan))),
  );
}

/** The rows approval's refusal lists, read back from its message. */
function approvalRows(found: Intrinsic): readonly string[] {
  const errors = planIntrinsicErrors(found);
  if (errors.length === 0) return [];
  const refused = new PlanLintRefusedError({
    path: PLAN_REL,
    findings: errors,
    rows: errors.map(renderLintFindingRow),
  });
  const lines = refused.message.split("\n");
  expect(lines[0]).toContain(`reports ${errors.length} error`);
  expect(lines.at(-1)).toContain(`phax plans lint ${PLAN_REL}`);
  return lines.slice(1, -1).map((line) => {
    expect(line.startsWith("  ")).toBe(true);
    return line.slice(2);
  });
}

/** The lint report's rows, filtered to the errors of the four intrinsic checks. */
function lintIntrinsicErrorRows(report: LintReport): readonly string[] {
  return renderLintReport(report)
    .split("\n")
    .slice(1)
    .filter((row) => /^error\s+(structure|tests|interactive|acceptance)\s/.test(row));
}

describe("planIntrinsicLint", () => {
  it.each(FIXTURES)("returns only findings of the four intrinsic checks: $name", async ({ md }) => {
    const result = await intrinsic(md);
    for (const finding of result.findings) expect(INTRINSIC.has(finding.check)).toBe(true);
    expect(result.findings.some((f) => f.message.includes(NO_PROVIDER))).toBe(false);
  });

  it("never returns the acceptance-provider error, which the lint reports without a provider", async () => {
    const pair = FIXTURES.find((f) => f.name === "an acceptance pair")!.md;
    const report = await lint(pair, false);
    expect(report.findings.some((f) => f.message.includes(NO_PROVIDER))).toBe(true);
    expect((await intrinsic(pair)).findings).toEqual([]);
  });

  it.each(FIXTURES)(
    "approval's rows equal the lint's rows filtered to intrinsic errors: $name",
    async ({ name, md }) => {
      const rows = approvalRows(await intrinsic(md));
      expect(rows).toEqual(lintIntrinsicErrorRows(await lint(md, true)));
      // The fixtures refuse exactly where they hold an intrinsic error.
      const clean = [
        "a plan with no intrinsic error",
        "an acceptance pair",
        "an old Model reason line",
      ];
      expect(rows.length === 0).toBe(clean.includes(name));
    },
  );
});
