import { describe, expect, it, vi } from "vitest";
import { Effect, Layer } from "effect";

// The routing loaders compute their ~/.phax paths when they load: keep them in a temporary home.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { lintPlan, type LintReport } from "../../src/app/lintPlan.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { resolveRecordsConfig } from "../../src/schemas/recordsConfig.js";
import { testHome } from "../helpers/testHome.js";

// Acceptance tests of the versioned plan auditor, passed by the phase that stamps the request and
// reads the answer's stamp. Every test is expected to fail until then. `0.52.0` is the formats'
// birth stamp, kept by the release cut, so it is written out here.

const REPO_ROOT = "/repo";
const PLAN_REL = "docs/plans/2609101260-thing-plan.md";
const REQUEST_URL = "https://docs.phax.run/schemas/plan-audit-request/0.52.0.json";
const REPORT_URL = "https://docs.phax.run/schemas/plan-audit-report/0.52.0.json";

const config: ResolvedConfig = {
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
        steps: [{ command: "pnpm test", surface: "local", firing: "every-phase", output: "log" }],
      },
    },
  },
  security: {
    profile: "secure",
    filesystem: { allowRead: [], allowWrite: [] },
    network: { profile: "provider-only" },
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
  planAuditor: { command: "audit-plan" },
  codeReview: resolveCodeReviewConfig(undefined),
  authoring: resolveAuthoringConfig(undefined),
  records: resolveRecordsConfig(undefined),
};

const PLAN = `---
status: Draft
source-spec: null
---
# Thing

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

- (none)

### Commit subject

feat(test): do thing one

### Commit body

Does the first thing.
`;

function runLint(stdout: string) {
  const planPath = `${REPO_ROOT}/${PLAN_REL}`;
  const fakeFs = makeFakeFileSystem();
  fakeFs.impl.setFile(planPath, PLAN);
  fakeFs.impl.setFile("/repo/src/b.ts", "export {}");
  const fakeShell = makeFakeShell();
  fakeShell.impl.setDefaultResponse({ exitCode: 0, stdout, stderr: "" });
  const report: Promise<LintReport> = Effect.runPromise(
    lintPlan({
      planMdPath: planPath,
      reportPath: planPath,
      repoRelPath: PLAN_REL,
      config,
      home: testHome("/home/user/.phax"),
    }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeShell.layer, makeFakeGit().layer))),
  );
  return { report, fakeShell };
}

const FINDINGS = [{ message: "m", phases: ["phase-01"] }];

function expectOneAdvisoryRefusal(report: LintReport, ...fragments: readonly string[]): void {
  expect(report.findings).toHaveLength(1);
  const finding = report.findings[0];
  expect(finding?.check).toBe("advisory");
  expect(finding?.severity).toBe("warning");
  expect(finding?.phase).toBeNull();
  expect(finding?.message.startsWith("the plan auditor failed: ")).toBe(true);
  for (const fragment of fragments) expect(finding?.message).toContain(fragment);
  expect(report.findings.some((f) => f.message === "m")).toBe(false);
  expect(report.findings.some((f) => f.severity === "error")).toBe(false);
}

describe("the versioned plan auditor of `phax plans lint`", () => {
  it.fails("sends a request stamped plan-audit-request with exactly $schema and phases", async () => {
    const answer = JSON.stringify({ $schema: REPORT_URL, findings: [] });
    const { report, fakeShell } = runLint(answer);
    await report;

    expect(fakeShell.impl.calls).toHaveLength(1);
    const request: unknown = JSON.parse(fakeShell.impl.calls[0]?.stdin ?? "");
    expect(request).toEqual({
      $schema: REQUEST_URL,
      phases: [{ id: "phase-01", files: ["src/a.ts", "src/b.ts"] }],
    });
  });

  it.fails("refuses an unstamped answer with one advisory warning naming the report URL", async () => {
    const { report } = runLint(JSON.stringify({ findings: FINDINGS }));

    expectOneAdvisoryRefusal(await report, "carries $schema", REPORT_URL);
  });

  const WRONG_STAMPS: ReadonlyArray<readonly [string, string]> = [
    [
      "https://docs.phax.run/schemas/architecture-report/0.26.0.json",
      "architecture-report is not read by this phax",
    ],
    ["https://docs.phax.run/schemas/plan-audit-report/99.0.0.json", "is newer than this phax"],
    ["https://docs.phax.run/schemas/plan-audit-report/0.51.0.json", "is an older shape"],
  ];

  it.fails.each(WRONG_STAMPS)(
    "refuses an answer stamped %s with one advisory warning",
    async (stamp, reason) => {
      const { report } = runLint(JSON.stringify({ $schema: stamp, findings: FINDINGS }));

      expectOneAdvisoryRefusal(await report, reason, REPORT_URL);
    },
  );
});
