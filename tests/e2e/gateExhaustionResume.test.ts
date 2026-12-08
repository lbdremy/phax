/**
 * E2E: gate-exhaustion pause → gate-first resume.
 *
 * Drives a one-phase run to gate exhaustion using fake adapters (no real
 * `claude` binary required), verifies the run parks in `gates_exhausted` with
 * `resume-instructions.md` present, then resumes with the gate now passing and
 * asserts the phase commits without a fresh agent invocation.
 *
 * Gate: set PHAX_E2E_RUN=1 to run.
 */

import { Effect, Result, Layer } from "effect";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeShortName } from "../../src/domain/branded.js";
import type { ClaudeSessionId } from "../../src/domain/branded.js";
import { GateAttemptsExhaustedError } from "../../src/domain/errors.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import type { ResolvedConfig } from "../../src/schemas/phaxConfig.js";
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

describe.skipIf(!shouldRun)("E2E gate-exhaustion resume", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-e2e-gate-exhaust-"));
    const phase01Worktree = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    await mkdir(join(phase01Worktree, ".phax-context"), { recursive: true });
    await writeFile(join(phase01Worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("pauses in gates_exhausted then gate-first resumes and commits without a fresh agent invocation", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
    ).plan;
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");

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
      publish: {
        auto: false,
        remote: "origin",
        provider: "github",
        pushBranch: true,
        createPullRequest: true,
      },
      complianceReview: { enabled: false, model: "claude-sonnet-5", effort: "medium" },
      codeReview: { enabled: false, model: "claude-opus-5-5", effort: "high" },
      authoring: {
        spec: { model: "claude-opus-5-5", effort: "high" },
        plan: { model: "claude-opus-5-5", effort: "high" },
      },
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

    // --- Phase 1: initial run → gate exhaustion ---

    const fakeGit1 = makeFakeGit();
    fakeGit1.impl.setRepoIsClean(true);

    const fakeShell1 = makeFakeShell();
    // Gate command always fails — budget exhausted after maxFixAttempts=1 fix.
    fakeShell1.impl.setResponse("true", { exitCode: 1, stdout: "", stderr: "gate failed" });

    const fakeBackend1 = makeFakeBackend();
    // Implementation agent invocation.
    fakeBackend1.impl.addRunResponse({
      sessionId: "sess-original" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    // One fix attempt (maxFixAttempts = 1).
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

    // The run must pause with GateAttemptsExhaustedError (resumable, not fatal).
    expect(Result.isFailure(firstResult)).toBe(true);
    if (Result.isFailure(firstResult)) {
      expect(firstResult.failure).toBeInstanceOf(GateAttemptsExhaustedError);
    }

    // Run state: interrupted (resumable).
    const runStatus1 = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8")) as {
      state: string;
      stoppedReason?: string;
    };
    expect(runStatus1.state).toBe("interrupted");
    expect(runStatus1.stoppedReason).toBe("gates_exhausted");

    // Phase state: gates_exhausted (non-terminal, carries attempt number).
    const phaseStatus1 = JSON.parse(
      await readFile(join(runPath, "phase-01", "status.json"), "utf8"),
    ) as { state: string };
    expect(phaseStatus1.state).toBe("gates_exhausted");

    // resume-instructions.md must exist and reference the key operator commands.
    await expect(access(join(runPath, "resume-instructions.md"))).resolves.toBeUndefined();
    const resumeInstructions = await readFile(join(runPath, "resume-instructions.md"), "utf8");
    expect(resumeInstructions).toContain("phax resume my-run");
    expect(resumeInstructions).toContain("phax reset-phase my-run phase-01");

    // The implementation agent was called exactly once for the initial run.
    expect(fakeBackend1.impl.runCalls).toHaveLength(1);

    // The real provider adapter records the session id in the phase status
    // (src/infra/providers/sessionWriter.ts); the fake backend does not, so the
    // test records it — gate-first resume refuses to run without one.
    const phaseStatusPath = join(runPath, "phase-01", "status.json");
    await writeFile(
      phaseStatusPath,
      JSON.stringify(
        {
          ...JSON.parse(await readFile(phaseStatusPath, "utf8")),
          claudeSessionId: "sess-original",
        },
        null,
        2,
      ),
    );

    // --- "Human fix": switch the gate to pass ---

    const fakeGit2 = makeFakeGit();
    fakeGit2.impl.setRepoIsClean(true);
    // Worktree is dirty (has changes to commit) during commitPhase.
    fakeGit2.impl.enqueueWorktreeIsClean(worktreePath, false);

    const fakeShell2 = makeFakeShell();
    // Gate passes after the human-applied fix.
    fakeShell2.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeShell2.impl.setResponse("git rev-parse HEAD", {
      exitCode: 0,
      stdout: "abc123def456\n",
      stderr: "",
    });
    fakeShell2.impl.setResponse("git diff HEAD^ HEAD", { exitCode: 0, stdout: "", stderr: "" });

    const fakeBackend2 = makeFakeBackend();
    // Only the post-commit handoff resume should be invoked — no agent run.
    fakeBackend2.impl.addResumeResponse({
      sessionId: "sess-handoff" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });

    const layers2 = Layer.mergeAll(
      fakeGit2.layer,
      fakeShell2.layer,
      fakeBackend2.layer,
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
        }).pipe(Effect.provide(layers2)),
      ),
    );

    // The resumed run must succeed.
    expect(Result.isSuccess(resumeResult)).toBe(true);

    // No implementation-agent call on gate-first resume.
    expect(fakeBackend2.impl.runCalls).toHaveLength(0);
    // No fix agents called either (gate passed on first attempt after resume).
    const fixCalls = fakeBackend2.impl.resumeCalls.filter((c) =>
      c.options.outputJsonlPath?.includes("fix-attempt-"),
    );
    expect(fixCalls).toHaveLength(0);

    // Phase and run reach their committed / review_open terminal states.
    const phaseStatus2 = JSON.parse(
      await readFile(join(runPath, "phase-01", "status.json"), "utf8"),
    ) as { state: string };
    expect(phaseStatus2.state).toBe("review_open");

    const runStatus2 = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8")) as {
      state: string;
    };
    expect(runStatus2.state).toBe("review_open");
  });
});
