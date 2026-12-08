import { Effect, Result, Layer } from "effect";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeShortName } from "../../src/domain/branded.js";
import type { ClaudeSessionId } from "../../src/domain/branded.js";
import { ArtifactCompletionPausedError } from "../../src/domain/errors.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { withSchemaUrl } from "../../src/schemas/persisted.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { testHome } from "../helpers/testHome.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";
import { processOutput } from "../helpers/processOutput.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";

const HANDOFF_CONTENT = [
  "## What was delivered",
  "Phase completed successfully.",
  "## Key decisions and why",
  "No major decisions.",
  "## Exact locations (file paths and exported names)",
  "No new exports.",
  "## What the next phase needs to know",
  "Ready to proceed.",
].join("\n");

const shortName = Result.getOrThrow(decodeShortName("my-run"));

const PLAN_REL = "docs/plans/2609101270-run-carry-plan.md";
const PLAN_ARCHIVE = "docs/plans/archive/2609101270-run-carry-plan.md";
const PLAN_RECORD = "docs/plans/approvals/2609101270-run-carry-plan.json";
const SPEC_REL = "docs/specs/2609101270-run-carry.md";
const SPEC_ARCHIVE = "docs/specs/archive/2609101270-run-carry.md";

const rawPlan = {
  version: 1,
  run: {
    shortName: "my-run",
    title: "My Run",
    branch: "ai/my-run",
    requiredCommands: [],
  },
  phases: [
    {
      id: "phase-01",
      title: "Only Phase",
      model: "claude-sonnet-4-6",
      effort: "low" as const,
      planMarkdownAnchor: "#phase-01-only",
      plannedFilesToCreate: [] as const,
      plannedFilesToEdit: [] as const,
      optionalFilesToEdit: [] as const,
      commit: { subject: "ai(phase-01): do thing", body: "Does the thing." },
    },
  ],
} as const;

function makeConfig(stateRoot: string): ResolvedConfig {
  return {
    raw: {
      version: 1,
      name: "test-project",
      state: { root: stateRoot },
      beforeGate: [],
      gateProfiles: {
        full: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "true", surface: "local", firing: "every-phase", output: "log" }],
        },
      },
      commands: { setup: ["true"], cleanup: ["true"] },
    },
    stateRoot,
    namespace: "test-project",
    repoRoot: stateRoot,
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low" as const,
    fileReconciliationMode: "report_only" as const,
    publish: resolvePublishConfig(undefined),
    complianceReview: resolveComplianceReviewConfig(undefined),
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
    records: {
      enabled: false,
      transcript: false,
      destination: { kind: "in-repo" as const },
      autoPush: false,
    },
    security: {
      profile: "unsafe",
      filesystem: { allowRead: [], allowWrite: [] },
      network: { profile: "provider-only" },
      mcp: { mode: "disabled", allow: [] },
      agentCommands: [],
    },
  };
}

function planMd(status: string, sourceSpec: string, completesSpec = true): string {
  const completes = sourceSpec === "null" ? "" : `completes-spec: ${completesSpec}\n`;
  return `---\nstatus: ${status}\nsource-spec: ${sourceSpec}\n${completes}---\n# Some plan\n\n## Overview\n\nBody.\n`;
}

function specMd(status: string): string {
  return `---\nstatus: ${status}\ndate: 2026-01-01\naudience: test\nscope: test\n---\n# Some spec\n\n## Overview\n\nBody.\n`;
}

// The plan's own approval record file.
function planRecordJson(): string {
  return JSON.stringify(
    withSchemaUrl("plan-approval-record", {
      artifact: PLAN_REL,
      planFingerprint: "planfp",
      approvedAt: "2026-08-14T00:00:00.000Z",
      baseline: "a".repeat(40),
      code: null,
      sourceSpec: { path: SPEC_REL, fingerprint: "specfp" },
      approvedBy: { kind: "machine", grant: "roadmap-loop" },
    }),
    null,
    2,
  );
}

/** Lay out the lifecycle artifacts inside the final phase's worktree. */
async function seedWorktreeArtifacts(
  worktreePath: string,
  planStatus: string,
  sourceSpec: string,
  completesSpec = true,
) {
  await mkdir(join(worktreePath, ".phax-context"), { recursive: true });
  await writeFile(join(worktreePath, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
  await mkdir(join(worktreePath, "docs", "plans"), { recursive: true });
  await mkdir(join(worktreePath, "docs", "specs"), { recursive: true });
  await writeFile(join(worktreePath, PLAN_REL), planMd(planStatus, sourceSpec, completesSpec));
  await mkdir(join(worktreePath, "docs", "plans", "approvals"), { recursive: true });
  await writeFile(join(worktreePath, PLAN_RECORD), planRecordJson());
  if (sourceSpec !== "null") {
    await writeFile(join(worktreePath, SPEC_REL), specMd("Approved"));
  }
}

function commonFakes(worktreePath: string) {
  const fakeGit = makeFakeGit();
  fakeGit.impl.setRepoIsClean(true);
  // phase-01 (final): dirty for commitPhase; cleanup is skipped for the final phase.
  fakeGit.impl.enqueueWorktreeIsClean(worktreePath, false);

  const fakeShell = makeFakeShell();
  fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
  fakeShell.impl.setResponse("git rev-parse HEAD", {
    exitCode: 0,
    stdout: "deadbeef12345678\n",
    stderr: "",
  });
  fakeShell.impl.setResponse("git diff HEAD^ HEAD", { exitCode: 0, stdout: "", stderr: "" });

  const fakeBackend = makeFakeBackend();
  fakeBackend.impl.addRunResponse({
    sessionId: "sess-01" as ClaudeSessionId,
    outputPath: "",
    finalText: "",
  });
  fakeBackend.impl.addResumeResponse({
    sessionId: "sess-01-handoff" as ClaudeSessionId,
    outputPath: "",
    finalText: "",
  });

  return { fakeGit, fakeShell, fakeBackend };
}

describe("executePlan — run carries artifact completion (spec 27)", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-run-carry-"));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("completes the plan and rides the spec along on the run branch, leaving the origin untouched", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
    ).plan;
    const config = makeConfig(stateRoot);
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");

    const { fakeGit, fakeShell, fakeBackend } = commonFakes(worktreePath);
    // The completion's transitionArtifact checks dirtyPaths pre-write (must be
    // clean) and post-write (must be dirty so it commits) for the plan, then the
    // spec: enqueue [], writeSet, [], writeSet in order.
    fakeGit.impl.enqueueDirtyPaths([]);
    fakeGit.impl.enqueueDirtyPaths([PLAN_REL]);
    fakeGit.impl.enqueueDirtyPaths([]);
    fakeGit.impl.enqueueDirtyPaths([SPEC_REL]);

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      makeFakeGitHub().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN, PLAN_REL).pipe(
        Effect.provide(layers),
      ),
    );
    await seedWorktreeArtifacts(worktreePath, "Approved", SPEC_REL);

    const result = await Effect.runPromise(
      Effect.result(
        executePlan({
          phaxVersion: "0.0.0-test",
          output: processOutput,
          shortName,
          namespace: "test-project",
          cleared: await clearedPlan({ plan, config, gateProfileId: "full" }),
          branch: plan.run.branch,
          config,
          home: testHome(config.stateRoot),
          runPath,
          runId,
          planRepoRelPath: PLAN_REL,
        }).pipe(Effect.provide(layers)),
      ),
    );

    if (Result.isFailure(result)) console.error("FAILED:", result.failure);
    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;

    // The report carries both transitions with their commits.
    const report = result.success.artifactCompletions;
    expect(report).toBeDefined();
    const planTransition = report?.transitions.find((t) => t.kind === "plan");
    const specTransition = report?.transitions.find((t) => t.kind === "spec");
    expect(planTransition).toMatchObject({
      kind: "plan",
      path: PLAN_ARCHIVE,
      alreadyComplete: false,
    });
    expect(specTransition).toMatchObject({
      kind: "spec",
      path: SPEC_ARCHIVE,
      alreadyComplete: false,
    });
    expect(planTransition?.commit?.hash).toBeDefined();
    expect(specTransition?.commit?.hash).toBeDefined();

    // The worktree (the run branch) carries the completed artifacts under archive/.
    expect(await readFile(join(worktreePath, PLAN_ARCHIVE), "utf8")).toContain("status: Completed");
    expect(await readFile(join(worktreePath, SPEC_ARCHIVE), "utf8")).toContain("status: Completed");
    expect(existsSync(join(worktreePath, PLAN_REL))).toBe(false);
    expect(existsSync(join(worktreePath, SPEC_REL))).toBe(false);
    // The plan's own record file is deleted; no ledger is ever written.
    expect(existsSync(join(worktreePath, PLAN_RECORD))).toBe(false);
    expect(existsSync(join(worktreePath, "docs", "plans", "approvals.json"))).toBe(false);
    expect(existsSync(join(worktreePath, "docs", "specs", "approvals.json"))).toBe(false);

    // The origin repository (repoRoot) never saw a docs/ tree — completion is
    // rooted at the worktree (spec 27 §5.5).
    expect(existsSync(join(stateRoot, "docs"))).toBe(false);

    // Completion runs before review opens: review-handoff.md exists AND the
    // completion committed first (a failure would have blocked review entirely).
    expect(existsSync(join(runPath, "review-handoff.md"))).toBe(true);
    const commitCalls = fakeGit.impl.calls.filter((c) => c.method === "commitPaths");
    expect(commitCalls).toHaveLength(2);

    // The spec outcome reaches the run folder and the review handoff.
    const shortHash = specTransition?.commit?.hash.slice(0, 7) ?? "";
    const outcome = await readFile(join(runPath, "source-spec-outcome.md"), "utf8");
    expect(outcome).toContain(`${SPEC_ARCHIVE}\` — completed on this branch (${shortHash})`);
    const handoff = await readFile(join(runPath, "review-handoff.md"), "utf8");
    expect(handoff).toContain(`## Source spec\n\n${outcome.trimEnd()}`);

    const runStatus = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8")) as {
      state: string;
    };
    expect(runStatus.state).toBe("review_open");
  });

  it("with completes-spec: false, completes only the plan and states the kept spec in the handoff", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
    ).plan;
    const config = makeConfig(stateRoot);
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");

    const { fakeGit, fakeShell, fakeBackend } = commonFakes(worktreePath);
    // Only the plan's transition checks dirtyPaths: clean pre-write, its write set post-write.
    fakeGit.impl.enqueueDirtyPaths([]);
    fakeGit.impl.enqueueDirtyPaths([PLAN_REL]);

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      makeFakeGitHub().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN, PLAN_REL).pipe(
        Effect.provide(layers),
      ),
    );
    await seedWorktreeArtifacts(worktreePath, "Approved", SPEC_REL, false);
    const specBefore = await readFile(join(worktreePath, SPEC_REL), "utf8");

    const result = await Effect.runPromise(
      Effect.result(
        executePlan({
          phaxVersion: "0.0.0-test",
          output: processOutput,
          shortName,
          namespace: "test-project",
          cleared: await clearedPlan({ plan, config, gateProfileId: "full" }),
          branch: plan.run.branch,
          config,
          home: testHome(config.stateRoot),
          runPath,
          runId,
          planRepoRelPath: PLAN_REL,
        }).pipe(Effect.provide(layers)),
      ),
    );

    if (Result.isFailure(result)) console.error("FAILED:", result.failure);
    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;

    const report = result.success.artifactCompletions;
    expect(report?.transitions).toHaveLength(1);
    expect(report?.transitions[0]).toMatchObject({ kind: "plan", path: PLAN_ARCHIVE });
    expect(report?.keptSpec).toEqual({ reason: "not-completing", path: SPEC_REL });

    // The run branch carries only the plan's completion; the spec is untouched.
    const commitCalls = fakeGit.impl.calls.filter((c) => c.method === "commitPaths");
    expect(commitCalls).toHaveLength(1);
    expect(await readFile(join(worktreePath, PLAN_ARCHIVE), "utf8")).toContain("status: Completed");
    expect(await readFile(join(worktreePath, SPEC_REL), "utf8")).toBe(specBefore);
    expect(existsSync(join(worktreePath, SPEC_ARCHIVE))).toBe(false);

    const keptLine = `\`${SPEC_REL}\` — kept: this plan does not complete it (completes-spec: false)`;
    expect(await readFile(join(runPath, "source-spec-outcome.md"), "utf8")).toBe(`${keptLine}\n`);
    const handoff = await readFile(join(runPath, "review-handoff.md"), "utf8");
    expect(handoff).toContain(`## Source spec\n\n${keptLine}\n`);

    const runStatus = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8")) as {
      state: string;
    };
    expect(runStatus.state).toBe("review_open");
  });

  it("pauses the run as interrupted (not review_open) when the plan's transition is illegal", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
    ).plan;
    const config = makeConfig(stateRoot);
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");

    const { fakeGit, fakeShell, fakeBackend } = commonFakes(worktreePath);

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      makeFakeGitHub().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN, PLAN_REL).pipe(
        Effect.provide(layers),
      ),
    );
    // A plan hand-edited to Draft on the branch: Draft → Completed is illegal.
    await seedWorktreeArtifacts(worktreePath, "Draft", "null");

    const result = await Effect.runPromise(
      Effect.result(
        executePlan({
          phaxVersion: "0.0.0-test",
          output: processOutput,
          shortName,
          namespace: "test-project",
          cleared: await clearedPlan({ plan, config, gateProfileId: "full" }),
          branch: plan.run.branch,
          config,
          home: testHome(config.stateRoot),
          runPath,
          runId,
          planRepoRelPath: PLAN_REL,
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ArtifactCompletionPausedError);
    }

    // The run is interrupted, not review_open; the final phase stays committed.
    const runStatus = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8")) as {
      state: string;
      stoppedReason?: string;
    };
    expect(runStatus.state).toBe("interrupted");
    expect(runStatus.stoppedReason).toBe("artifact_completion_failed");

    const phaseStatus = JSON.parse(
      await readFile(join(runPath, "phase-01", "status.json"), "utf8"),
    ) as { state: string };
    expect(phaseStatus.state).toBe("committed");

    // Review never opened — no completion commit and no review-handoff.md.
    expect(existsSync(join(runPath, "review-handoff.md"))).toBe(false);
    expect(existsSync(join(worktreePath, PLAN_ARCHIVE))).toBe(false);
    // Resume instructions were written for the operator.
    expect(existsSync(join(runPath, "resume-instructions.md"))).toBe(true);
  });
});
