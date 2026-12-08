/**
 * E2E: reset-phase → resume fresh re-execution.
 *
 * Drives a one-phase run to gate exhaustion using fake adapters (no real
 * `claude` binary required), resets the phase via the resetPhase app command,
 * then resumes and asserts the phase re-executes from scratch with a fresh
 * agent invocation off the previous phase's branch.
 *
 * Gate: set PHAX_E2E_RUN=1 to run.
 */

import { Effect, Result, Layer } from "effect";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { resetPhase } from "../../src/app/resetPhase.js";
import { decodeShortName } from "../../src/domain/branded.js";
import type { ClaudeSessionId } from "../../src/domain/branded.js";
import { GateAttemptsExhaustedError } from "../../src/domain/errors.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeLock } from "../../src/infra/fakes/lock.js";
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
import { planMdFor } from "../helpers/planMarkdown.js";
import { testHome } from "../helpers/testHome.js";
import { clearedPlan } from "../helpers/clearPlan.js";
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

const shouldRun = process.env["PHAX_E2E_RUN"] === "1";

const shortName = Result.getOrThrow(decodeShortName("my-run"));

const rawPlan = {
  version: 1,
  run: { shortName: "my-run", title: "My Run", branch: "ai/my-run", requiredCommands: [] },
  phases: [
    {
      id: "phase-01",
      title: "First Phase",
      model: "claude-sonnet-4-6",
      effort: "low" as const,
      planMarkdownAnchor: "#phase-01-first",
      plannedFilesToCreate: [] as const,
      plannedFilesToEdit: [] as const,
      optionalFilesToEdit: [] as const,
      commit: { subject: "ai(phase-01): do thing", body: "Does the thing." },
    },
  ],
} as const;

// Branch phax creates for this phase.
const PHASE_BRANCH = "ai/my-run--phase-01";

describe.skipIf(!shouldRun)("E2E reset-phase → resume fresh re-execution", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-e2e-reset-phase-"));
    // Pre-create the worktree dir so executePlan can write the handoff file there.
    const phase01Worktree = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    await mkdir(join(phase01Worktree, ".phax-context"), { recursive: true });
    await writeFile(join(phase01Worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("resets a gates_exhausted phase, archives its folder, removes worktree and branch, then resumes fresh", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
    ).plan;

    const config: ResolvedConfig = {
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

    // --- Step 1: initial run → gate exhaustion ---

    // The first run creates the phase branch: phax refuses a branch that already
    // exists with no status.json, since it cannot know the commit it started from.
    const fakeGit1 = makeFakeGit();
    fakeGit1.impl.setRepoIsClean(true);

    const fakeShell1 = makeFakeShell();
    fakeShell1.impl.setResponse("true", { exitCode: 1, stdout: "", stderr: "gate failed" });

    const fakeBackend1 = makeFakeBackend();
    fakeBackend1.impl.addRunResponse({
      sessionId: "sess-original" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend1.impl.addResumeResponse({
      sessionId: "sess-fix-01" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });

    const layers1 = Layer.mergeAll(
      fakeGit1.layer,
      fakeShell1.layer,
      fakeBackend1.layer,
      makeFakeGitHub().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers1),
      ),
    );

    const firstResult = await Effect.runPromise(
      Effect.result(
        executePlan({
          phaxVersion: "0.0.0-test",
          output: processOutput,
          cleared: await clearedPlan({
            plan,
            config,
            namespace: "test-project",
            gateProfileId: "full",
          }),
          namespace: "test-project",
          shortName,
          branch: plan.run.branch,
          config,
          home: testHome(config.stateRoot),
          runPath,
          runId,
        }).pipe(Effect.provide(layers1)),
      ),
    );

    expect(Result.isFailure(firstResult)).toBe(true);
    if (Result.isFailure(firstResult)) {
      expect(firstResult.failure).toBeInstanceOf(GateAttemptsExhaustedError);
    }

    const phaseStatus1 = JSON.parse(
      await readFile(join(runPath, "phase-01", "status.json"), "utf8"),
    ) as { state: string };
    expect(phaseStatus1.state).toBe("gates_exhausted");

    // Phase folder exists before reset.
    const phaseFolderPath = join(runPath, "phase-01");
    expect(existsSync(phaseFolderPath)).toBe(true);

    // --- Step 2: reset the phase ---

    const fakeGit2 = makeFakeGit();
    fakeGit2.impl.setRepoIsClean(true);
    fakeGit2.impl.addExistingBranch(PHASE_BRANCH);

    const layers2 = Layer.mergeAll(fakeGit2.layer, NodeFileSystemLayer, NoopSystemTelemetryLayer);

    const resetResult = await Effect.runPromise(
      Effect.result(
        resetPhase({
          namespace: "test-project",
          shortName,
          stateRoot,
          repoRoot: stateRoot,
        }).pipe(
          Effect.provide(layers2),
          // resetPhase requires Shell too; provide a shell that never gets called.
          Effect.provide(makeFakeShell().layer),
          Effect.provide(makeFakeLock().layer),
        ),
      ),
    );

    expect(Result.isSuccess(resetResult)).toBe(true);
    if (Result.isSuccess(resetResult)) {
      const r = resetResult.success;
      expect(r.phaseId).toBe("phase-01");
      expect(r.archivedPath).toBeDefined();
      expect(r.branchDeleted).toBe(true);
    }

    // Phase folder is gone from its original path (archived).
    expect(existsSync(phaseFolderPath)).toBe(false);

    // Branch deletion was recorded by the fake.
    expect(fakeGit2.impl.deletedBranches).toHaveLength(1);
    expect(fakeGit2.impl.deletedBranches[0]?.name).toBe(PHASE_BRANCH);

    // Run state must be resumable.
    const runStatus2 = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8")) as {
      state: string;
      stoppedReason?: string;
    };
    expect(runStatus2.state).toBe("interrupted");
    expect(runStatus2.stoppedReason).toBe("phase_reset");

    // resume-instructions.md should reference reset-phase.
    await expect(access(join(runPath, "resume-instructions.md"))).resolves.toBeUndefined();

    // --- Step 3: resume → fresh agent invocation ---

    // Re-create the worktree dir for the fresh run.
    const phase01Worktree = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    await mkdir(join(phase01Worktree, ".phax-context"), { recursive: true });
    await writeFile(join(phase01Worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);

    const fakeGit3 = makeFakeGit();
    fakeGit3.impl.setRepoIsClean(true);
    fakeGit3.impl.enqueueWorktreeIsClean(phase01Worktree, false);

    const fakeShell3 = makeFakeShell();
    fakeShell3.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeShell3.impl.setResponse("git rev-parse HEAD", {
      exitCode: 0,
      stdout: "abc123def456\n",
      stderr: "",
    });
    fakeShell3.impl.setResponse("git diff HEAD^ HEAD", { exitCode: 0, stdout: "", stderr: "" });

    const fakeBackend3 = makeFakeBackend();
    // Fresh implementation agent invocation.
    fakeBackend3.impl.addRunResponse({
      sessionId: "sess-fresh" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    // Post-commit handoff resume.
    fakeBackend3.impl.addResumeResponse({
      sessionId: "sess-handoff" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });

    const layers3 = Layer.mergeAll(
      fakeGit3.layer,
      fakeShell3.layer,
      fakeBackend3.layer,
      makeFakeGitHub().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const resumeResult = await Effect.runPromise(
      Effect.result(
        executePlan({
          phaxVersion: "0.0.0-test",
          output: processOutput,
          cleared: await clearedPlan({
            plan,
            config,
            namespace: "test-project",
            gateProfileId: "full",
          }),
          namespace: "test-project",
          shortName,
          branch: plan.run.branch,
          config,
          home: testHome(config.stateRoot),
          runPath,
          runId,
        }).pipe(Effect.provide(layers3)),
      ),
    );

    expect(Result.isSuccess(resumeResult)).toBe(true);

    // Fresh agent run call — confirms the phase re-executed from scratch.
    expect(fakeBackend3.impl.runCalls).toHaveLength(1);
    expect(fakeBackend3.impl.runCalls[0]?.options.model).toBeDefined();

    // Phase and run reach completed states.
    const phaseStatus3 = JSON.parse(
      await readFile(join(runPath, "phase-01", "status.json"), "utf8"),
    ) as { state: string };
    expect(phaseStatus3.state).toBe("review_open");

    const runStatus3 = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8")) as {
      state: string;
    };
    expect(runStatus3.state).toBe("review_open");
  });
});
