import { Effect, Result, Layer } from "effect";
import { readdirSync } from "node:fs";
import { access, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { resetPhase } from "../../src/app/resetPhase.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { readAgentBinding } from "../../src/app/agentBinding.js";
import { decodeClaudeSessionId, decodeShortName } from "../../src/domain/branded.js";
import type { ClaudeSessionId, RunId } from "../../src/domain/branded.js";
import {
  AgentSessionIdMissingError,
  GateAttemptsExhaustedError,
  RecordsDestinationRefusedError,
  SecurityPreflightError,
} from "../../src/domain/errors.js";
import { exitCodeForError } from "../../src/cli/commands/runLayers.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeLock } from "../../src/infra/fakes/lock.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { makeFakeSystemTelemetry } from "../../src/infra/fakes/systemTelemetry.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { clearedPlan, clearPlan } from "../helpers/clearPlan.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { testHome } from "../helpers/testHome.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";
import { processOutput } from "../helpers/processOutput.js";
import type { OutputPort } from "../../src/ports/output.js";
import { RECORDED_RUN, runStatusFile } from "../helpers/runStatusFixture.js";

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

// Seed a run that is paused in `interrupted` with phase-01 in `gates_exhausted`,
// mirroring the on-disk shape the reducer / dispatcher would leave behind after
// FixAttemptsExhausted.
async function seedGatesExhaustedRun(opts: {
  runPath: string;
  worktreePath: string;
  claudeSessionId?: string | undefined;
}): Promise<void> {
  const now = new Date().toISOString();
  const runStatus = runStatusFile({
    namespace: "test-project",
    shortName: "my-run",
    runId: "my-run-2026-06-11",
    state: "interrupted",
    createdAt: now,
    updatedAt: now,
    phasesCount: 1,
    currentPhaseIndex: 0,
    gateProfileId: "full",
    stoppedReason: "gates_exhausted",
    lastError: "Gate failed: true",
  });
  await writeFile(join(opts.runPath, "run-status.json"), JSON.stringify(runStatus, null, 2));

  const phaseFolder = join(opts.runPath, "phase-01");
  await mkdir(phaseFolder, { recursive: true });
  const phaseStatus: Record<string, unknown> = phaseStatusFile({
    phaseId: "phase-01",
    phaseIndex: 0,
    state: "gates_exhausted",
    model: "claude-sonnet-4-6",
    effort: "low",
    createdAt: now,
    updatedAt: now,
    branchName: "ai/my-run--phase-01",
    base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    worktreePath: opts.worktreePath,
  });
  if (opts.claudeSessionId !== undefined) {
    phaseStatus["claudeSessionId"] = opts.claudeSessionId;
  }
  await writeFile(join(phaseFolder, "status.json"), JSON.stringify(phaseStatus, null, 2));

  // A real gates_exhausted run always has an agent-binding.json (written at
  // phase launch). Resume reads the locked binding and never re-routes, so seed
  // it here. Tests that exercise a different provider overwrite this afterward.
  const binding = {
    version: 1,
    shortName: "my-run",
    runId: "my-run-2026-06-11",
    phaseId: "phase-01",
    phaseIndex: 0,
    phaseName: "First Phase",
    provider: "claude-code",
    adapter: "claude",
    model: "claude-sonnet-4-6",
    effort: "low",
    sessionId: opts.claudeSessionId ?? null,
    sessionHandle: null,
    worktreePath: opts.worktreePath,
    cwd: opts.worktreePath,
    launchedAt: now,
    status: "running",
  };
  await writeFile(join(phaseFolder, "agent-binding.json"), JSON.stringify(binding, null, 2));

  // Simulate that one gate attempt (and one fix) already ran before the
  // budget was exhausted. The resume path must continue numbering past these.
  await writeFile(join(phaseFolder, "checks-attempt-01.log"), "gate failed\n");
  await writeFile(join(phaseFolder, "fix-attempt-01.jsonl"), "");
}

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
      title: "First Phase",
      model: "claude-sonnet-4-6",
      effort: "low" as const,
      planMarkdownAnchor: "#phase-01-first",
      plannedFilesToCreate: [],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
      commit: { subject: "ai(phase-01): do thing", body: "Does the thing." },
    },
    {
      id: "phase-02",
      title: "Second Phase",
      model: "claude-sonnet-4-6",
      effort: "low" as const,
      planMarkdownAnchor: "#phase-02-second",
      plannedFilesToCreate: [],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
      commit: { subject: "ai(phase-02): do more", body: "Does more." },
    },
  ],
} as const;

describe("executePlan — happy-path 2-phase run", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-test-"));

    // Pre-create worktree directories so generatePhaseHandoff can find the handoff files.
    // FakeGit's addWorktree does not create real directories; we create them here to simulate
    // the agent having written .phax-context/phase-handoff.md in the worktree.
    const phase01Worktree = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    const phase02Worktree = join(stateRoot, "worktrees", "test-project.my-run", "phase-02");
    await mkdir(join(phase01Worktree, ".phax-context"), { recursive: true });
    await mkdir(join(phase02Worktree, ".phax-context"), { recursive: true });
    await writeFile(join(phase01Worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
    await writeFile(join(phase02Worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("drives both phases to review_open and writes all expected artifacts", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
    ).plan;

    const config: ResolvedConfig = {
      raw: {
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
      publish: resolvePublishConfig(undefined),
      complianceReview: resolveComplianceReviewConfig(undefined),
      codeReview: resolveCodeReviewConfig(undefined),
      authoring: resolveAuthoringConfig(undefined),
    };

    const phase01WorktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    const phase02WorktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-02");

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    // phase-01: dirty for commitPhase, then clean for cleanupPhase
    fakeGit.impl.enqueueWorktreeIsClean(phase01WorktreePath, false, true);
    // phase-02 (final): dirty for commitPhase; cleanupPhase is skipped for final phases
    fakeGit.impl.enqueueWorktreeIsClean(phase02WorktreePath, false);

    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeGit.impl.setHeadCommit("deadbeef12345678");

    const fakeBackend = makeFakeBackend();
    fakeBackend.impl.addRunResponse({
      sessionId: "sess-01" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addRunResponse({
      sessionId: "sess-02" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addResumeResponse({
      sessionId: "sess-01-handoff" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addResumeResponse({
      sessionId: "sess-02-handoff" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);

    // Phase-04: every backend.runAgent call receives a resolved SecurityPolicy.
    // Default profile is `unsafe`, so failClosed is false and the allow-lists are empty.
    expect(fakeBackend.impl.runCalls).toHaveLength(2);
    for (const call of fakeBackend.impl.runCalls) {
      expect(call.options.security.mode).toBe("unsafe");
      expect(call.options.security.failClosed).toBe(false);
    }

    const phase01Status = JSON.parse(
      await readFile(join(runPath, "phase-01", "status.json"), "utf8"),
    ) as { state: string; worktreePath?: string; commitHash?: string };
    expect(phase01Status.state).toBe("cleaned_up");
    expect(phase01Status.worktreePath).toBe(phase01WorktreePath);
    expect(phase01Status.commitHash).toBe("deadbeef12345678");

    const phase02Status = JSON.parse(
      await readFile(join(runPath, "phase-02", "status.json"), "utf8"),
    ) as { state: string };
    expect(phase02Status.state).toBe("review_open");

    const runStatus = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8")) as {
      state: string;
    };
    expect(runStatus.state).toBe("review_open");

    const reviewHandoff = await readFile(join(runPath, "review-handoff.md"), "utf8");
    expect(reviewHandoff).toContain("my-run");
    expect(reviewHandoff).toContain("ai/my-run");

    const finalReport = await readFile(join(runPath, "final-report.md"), "utf8");
    expect(finalReport).toContain("my-run");

    const registry = JSON.parse(await readFile(join(stateRoot, "registry.json"), "utf8")) as {
      runs: Array<{ shortName: string; state: string }>;
    };
    const entry = registry.runs.find((r) => r.shortName === "my-run");
    expect(entry?.state).toBe("review_open");

    // The run writes and patches each phase's agent-binding.json stamped: $schema first, at
    // agent-binding's current stamp, and no version.
    const phase01BindingFile: unknown = JSON.parse(
      await readFile(join(runPath, "phase-01", "agent-binding.json"), "utf8"),
    );
    expect(Object.entries(phase01BindingFile ?? {})[0]).toEqual([
      "$schema",
      currentSchemaUrl("agent-binding"),
    ]);
    expect(phase01BindingFile).not.toHaveProperty("version");

    // Phase entry writes each phase's model-resolution.json stamped: $schema first, at
    // model-resolution's current stamp, and no version.
    const phase01ResolutionFile: unknown = JSON.parse(
      await readFile(join(runPath, "phase-01", "model-resolution.json"), "utf8"),
    );
    expect(Object.entries(phase01ResolutionFile ?? {})[0]).toEqual([
      "$schema",
      currentSchemaUrl("model-resolution"),
    ]);
    expect(phase01ResolutionFile).not.toHaveProperty("version");

    // agent-binding.json must exist in each phase folder with correct locked provider/model.
    const phase01Binding = await readAgentBinding(join(runPath, "phase-01"));
    expect(Result.isSuccess(phase01Binding)).toBe(true);
    if (Result.isSuccess(phase01Binding)) {
      expect(phase01Binding.success.provider).toBe("claude-code");
      expect(phase01Binding.success.adapter).toBe("claude");
      expect(phase01Binding.success.model).toBe("claude-sonnet-4-6");
      expect(phase01Binding.success.sessionId).toBe("sess-01");
      expect(phase01Binding.success.status).toBe("completed");
      expect(phase01Binding.success.phaseId).toBe("phase-01");
    }

    const phase02Binding = await readAgentBinding(join(runPath, "phase-02"));
    expect(Result.isSuccess(phase02Binding)).toBe(true);
    if (Result.isSuccess(phase02Binding)) {
      expect(phase02Binding.success.sessionId).toBe("sess-02");
      expect(phase02Binding.success.status).toBe("awaiting_manual_review");
      expect(phase02Binding.success.phaseId).toBe("phase-02");
    }

    // Cleanup must not remove intermediate-phase worktrees — they persist until archive.
    await expect(access(phase01WorktreePath)).resolves.toBeUndefined();
    await expect(access(phase02WorktreePath)).resolves.toBeUndefined();
  });

  it("returns committed phase ids and final worktree path", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
    ).plan;

    const config: ResolvedConfig = {
      raw: {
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
      publish: resolvePublishConfig(undefined),
      complianceReview: resolveComplianceReviewConfig(undefined),
      codeReview: resolveCodeReviewConfig(undefined),
      authoring: resolveAuthoringConfig(undefined),
    };

    const phase01WorktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    const phase02WorktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-02");

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    fakeGit.impl.enqueueWorktreeIsClean(phase01WorktreePath, false, true);
    fakeGit.impl.enqueueWorktreeIsClean(phase02WorktreePath, false);

    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeGit.impl.setHeadCommit("cafebabe");

    const fakeBackend = makeFakeBackend();
    fakeBackend.impl.addRunResponse({
      sessionId: "sess-01" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addRunResponse({
      sessionId: "sess-02" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addResumeResponse({
      sessionId: "sess-01-h" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addResumeResponse({
      sessionId: "sess-02-h" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.completedPhaseCount).toBe(2);
      expect(result.success.finalPhaseId).toBe("phase-02");
      expect(result.success.finalWorktreePath).toBe(phase02WorktreePath);
    }
  });

  it("app-layer patch is the sole owner of the launching→running binding transition", async () => {
    // Regression: executePlan.patchAgentBindingSession (called after backend.runAgent
    // returns) is the only writer of the launching → running transition.
    // persistSessionId (called by real providers during streaming) no longer patches
    // agent-binding.json. This test would fail if the patchAgentBindingSession call
    // were removed from executePlan, proving the app-layer owns binding mutations.
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
    ).plan;

    const config: ResolvedConfig = {
      raw: {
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
      publish: resolvePublishConfig(undefined),
      complianceReview: resolveComplianceReviewConfig(undefined),
      codeReview: resolveCodeReviewConfig(undefined),
      authoring: resolveAuthoringConfig(undefined),
    };

    const phase01WorktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    const phase02WorktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-02");

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    fakeGit.impl.enqueueWorktreeIsClean(phase01WorktreePath, false, true);
    fakeGit.impl.enqueueWorktreeIsClean(phase02WorktreePath, false);

    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeGit.impl.setHeadCommit("aabbcc");

    const fakeBackend = makeFakeBackend();
    fakeBackend.impl.addRunResponse({
      sessionId: "sess-p1" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addRunResponse({
      sessionId: "sess-p2" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addResumeResponse({
      sessionId: "sess-p1-h" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addResumeResponse({
      sessionId: "sess-p2-h" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);

    const p1Binding = await readAgentBinding(join(runPath, "phase-01"));
    expect(Result.isSuccess(p1Binding)).toBe(true);
    if (Result.isSuccess(p1Binding)) {
      expect(p1Binding.success.status).toBe("completed");
      expect(p1Binding.success.sessionId).toBe("sess-p1");
    }

    const p2Binding = await readAgentBinding(join(runPath, "phase-02"));
    expect(Result.isSuccess(p2Binding)).toBe(true);
    if (Result.isSuccess(p2Binding)) {
      expect(p2Binding.success.status).toBe("awaiting_manual_review");
      expect(p2Binding.success.sessionId).toBe("sess-p2");
    }
  });

  it("writes agent-binding.json with status launching before agent runs (pre-agent write guarantee)", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
    ).plan;

    const config: ResolvedConfig = {
      raw: {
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
      publish: resolvePublishConfig(undefined),
      complianceReview: resolveComplianceReviewConfig(undefined),
      codeReview: resolveCodeReviewConfig(undefined),
      authoring: resolveAuthoringConfig(undefined),
    };

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });

    // No responses queued: the first runAgent call will fail with AgentInvocationError.
    const fakeBackend = makeFakeBackend();

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    // Run must fail because the backend has no responses.
    expect(Result.isFailure(result)).toBe(true);

    // agent-binding.json must exist with sessionId null — proving it was written
    // before the agent invocation. Status is 'failed' because tapError patches it
    // after the agent invocation fails.
    const binding = await readAgentBinding(join(runPath, "phase-01"));
    expect(Result.isSuccess(binding)).toBe(true);
    if (Result.isSuccess(binding)) {
      expect(binding.success.status).toBe("failed");
      expect(binding.success.sessionId).toBeNull();
      expect(binding.success.provider).toBe("claude-code");
    }
  });
});

function makeStatusTestConfig(root: string): ResolvedConfig {
  return {
    raw: {
      name: "test-project",
      state: { root },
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
    stateRoot: root,
    namespace: "test-project",
    repoRoot: root,
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low" as const,
    fileReconciliationMode: "report_only" as const,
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
    publish: resolvePublishConfig(undefined),
    complianceReview: resolveComplianceReviewConfig(undefined),
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
  };
}

// F1 of the preflight-proofs review: a fresh run whose short name was taken runs under the bumped
// name, while its cleared plan still holds the name it was cleared with. executePlan names every
// branch from its `branch` and `shortName` inputs, never from the cleared plan's run identity.
describe("executePlan — a run renamed after its plan was cleared", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-test-"));
    for (const phase of ["phase-01", "phase-02"]) {
      const worktree = join(stateRoot, "worktrees", "test-project.my-run-2", phase);
      await mkdir(join(worktree, ".phax-context"), { recursive: true });
      await writeFile(join(worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
    }
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("creates the run branch and every phase branch under the bumped name", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
    ).plan;

    const config: ResolvedConfig = {
      raw: {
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
      publish: resolvePublishConfig(undefined),
      complianceReview: resolveComplianceReviewConfig(undefined),
      codeReview: resolveCodeReviewConfig(undefined),
      authoring: resolveAuthoringConfig(undefined),
    };

    const bumpedName = Result.getOrThrow(decodeShortName("my-run-2"));
    const phase01WorktreePath = join(stateRoot, "worktrees", "test-project.my-run-2", "phase-01");
    const phase02WorktreePath = join(stateRoot, "worktrees", "test-project.my-run-2", "phase-02");

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    fakeGit.impl.enqueueWorktreeIsClean(phase01WorktreePath, false, true);
    fakeGit.impl.enqueueWorktreeIsClean(phase02WorktreePath, false);
    fakeGit.impl.setHeadCommit("deadbeef12345678");

    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });

    const fakeBackend = makeFakeBackend();
    for (const id of ["sess-01", "sess-02"]) {
      fakeBackend.impl.addRunResponse({
        sessionId: Result.getOrThrow(decodeClaudeSessionId(id)),
        outputPath: "",
        finalText: "",
      });
      fakeBackend.impl.addResumeResponse({
        sessionId: Result.getOrThrow(decodeClaudeSessionId(`${id}-handoff`)),
        outputPath: "",
        finalText: "",
      });
    }

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    const bumped = { ...plan, run: { ...plan.run, shortName: bumpedName, branch: "ai/my-run-2" } };
    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(bumpedName, planMdFor(bumped), bumped, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

    const cleared = await clearedPlan({ plan, config, gateProfileId: "full" });
    expect(cleared.plan.run.branch).toBe("ai/my-run");

    const result = await Effect.runPromise(
      Effect.result(
        executePlan({
          phaxVersion: "0.0.0-test",
          output: processOutput,
          shortName: bumpedName,
          namespace: "test-project",
          cleared,
          branch: bumped.run.branch,
          config,
          home: testHome(config.stateRoot),
          runPath,
          runId,
        }).pipe(Effect.provide(layers)),
      ),
    );
    expect(Result.isSuccess(result)).toBe(true);

    const branches = fakeGit.impl.calls.flatMap((call) =>
      call.method === "createBranch" || call.method === "addWorktree" ? [call.branch] : [],
    );
    expect(branches.length).toBeGreaterThan(0);
    for (const branch of branches) expect(branch).toMatch(/^ai\/my-run-2(--|$)/);
  });
});

describe("executePlan — firing scheduling", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-firing-test-"));

    const phase01Worktree = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    const phase02Worktree = join(stateRoot, "worktrees", "test-project.my-run", "phase-02");
    await mkdir(join(phase01Worktree, ".phax-context"), { recursive: true });
    await mkdir(join(phase02Worktree, ".phax-context"), { recursive: true });
    await writeFile(join(phase01Worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
    await writeFile(join(phase02Worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("runs only every-phase steps before the terminal phase, and both at the terminal phase", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
    ).plan;

    const config: ResolvedConfig = {
      raw: {
        name: "test-project",
        state: { root: stateRoot },
        beforeGate: [],
        gateProfiles: {
          full: {
            protectedPaths: [],
            beforeGate: [],
            steps: [
              { command: "true", surface: "local", firing: "every-phase", output: "log" },
              {
                command: "echo terminal-step",
                surface: "product",
                firing: "terminal",
                output: "log",
              },
            ],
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
      publish: resolvePublishConfig(undefined),
      complianceReview: resolveComplianceReviewConfig(undefined),
      codeReview: resolveCodeReviewConfig(undefined),
      authoring: resolveAuthoringConfig(undefined),
    };

    const phase01WorktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    const phase02WorktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-02");

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    fakeGit.impl.enqueueWorktreeIsClean(phase01WorktreePath, false, true);
    fakeGit.impl.enqueueWorktreeIsClean(phase02WorktreePath, false);

    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeShell.impl.setResponse("echo terminal-step", { exitCode: 0, stdout: "", stderr: "" });
    fakeGit.impl.setHeadCommit("deadbeef12345678");

    const fakeBackend = makeFakeBackend();
    fakeBackend.impl.addRunResponse({
      sessionId: "sess-01" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addRunResponse({
      sessionId: "sess-02" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addResumeResponse({
      sessionId: "sess-01-handoff" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addResumeResponse({
      sessionId: "sess-02-handoff" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);

    const phase01Log = await readFile(join(runPath, "phase-01", "checks-attempt-01.log"), "utf8");
    expect(phase01Log).toContain("$ true");
    expect(phase01Log).not.toContain("$ echo terminal-step");

    const phase02Log = await readFile(join(runPath, "phase-02", "checks-attempt-01.log"), "utf8");
    expect(phase02Log).toContain("$ true");
    expect(phase02Log).toContain("$ echo terminal-step");
  });
});

describe("executePlan — binding status lifecycle", () => {
  let stateRoot: string;

  const singlePhaseRawPlanStatus = {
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
        title: "First Phase",
        model: "claude-sonnet-4-6",
        effort: "low" as const,
        planMarkdownAnchor: "#phase-01-first",
        plannedFilesToCreate: [],
        plannedFilesToEdit: [],
        optionalFilesToEdit: [],
        commit: { subject: "ai(phase-01): do thing", body: "Does the thing." },
      },
    ],
  } as const;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-status-test-"));
    const worktree = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    await mkdir(join(worktree, ".phax-context"), { recursive: true });
    await writeFile(join(worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("sets binding status to awaiting_manual_review for the single (final) phase on success", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", singlePhaseRawPlanStatus, "full"),
    ).plan;
    const config = makeStatusTestConfig(stateRoot);
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    fakeGit.impl.enqueueWorktreeIsClean(worktreePath, false);

    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeGit.impl.setHeadCommit("deadbeef12345678");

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

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);

    const binding = await readAgentBinding(join(runPath, "phase-01"));
    expect(Result.isSuccess(binding)).toBe(true);
    if (Result.isSuccess(binding)) {
      expect(binding.success.status).toBe("awaiting_manual_review");
      expect(binding.success.sessionId).toBe("sess-01");
    }
  });

  it("sets binding status to failed when the agent invocation fails", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", singlePhaseRawPlanStatus, "full"),
    ).plan;
    const config = makeStatusTestConfig(stateRoot);

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    // No responses queued: the first runAgent call will fail with AgentInvocationError.
    const fakeBackend = makeFakeBackend();

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isFailure(result)).toBe(true);

    const binding = await readAgentBinding(join(runPath, "phase-01"));
    expect(Result.isSuccess(binding)).toBe(true);
    if (Result.isSuccess(binding)) {
      expect(binding.success.status).toBe("failed");
    }
  });
});

describe("executePlan — handoff prompt deviation injection", () => {
  let stateRoot: string;

  // phase-01 plans one create and one edit; the actual commit (seeded via the
  // fake git diff below) touches neither and instead changes two other files.
  // That divergence is exactly what reconciliation must surface in the handoff.
  const deviationRawPlan = {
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
        title: "First Phase",
        model: "claude-sonnet-4-6",
        effort: "low" as const,
        planMarkdownAnchor: "#phase-01-first",
        plannedFilesToCreate: ["src/planned-new.ts"],
        plannedFilesToEdit: ["src/planned-edit.ts"],
        optionalFilesToEdit: [],
        commit: { subject: "ai(phase-01): do thing", body: "Does the thing." },
      },
    ],
  } as const;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-deviation-test-"));
    const worktree = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    await mkdir(join(worktree, ".phax-context"), { recursive: true });
    await writeFile(join(worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("injects the named deviating files into the handoff prompt passed to the backend", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", deviationRawPlan, "full"),
    ).plan;
    const config = makeStatusTestConfig(stateRoot);
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    fakeGit.impl.enqueueWorktreeIsClean(worktreePath, false);
    // The committed diff diverges from the plan: an unplanned file edited, an
    // unplanned file created, and neither planned file touched. The phase commit
    // reads these through git.commitDiff and hands them to the reconciliation, so
    // this drives the deviations.
    fakeGit.impl.enqueueDiffNameStatus(worktreePath, [
      { status: "modified", path: "src/unplanned-edit.ts" },
      { status: "added", path: "src/unplanned-new.ts" },
    ]);

    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeGit.impl.setHeadCommit("deadbeef12345678");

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

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);

    // The handoff is produced by resuming the agent session; find that resume by
    // its output path. The reorder (commit -> reconcile -> handoff) means the
    // reconciliation result is available, so the prompt must carry the concrete,
    // named deviation list rather than the old vague conditional.
    const handoffResume = fakeBackend.impl.resumeCalls.find((c) =>
      c.options.outputJsonlPath?.includes("handoff-generation.jsonl"),
    );
    expect(handoffResume).toBeDefined();
    const prompt = handoffResume?.prompt ?? "";
    expect(prompt).toContain(
      "This phase has 4 deviations, already listed in the draft (`phax handoff deviations` shows them with their kinds):",
    );
    expect(prompt).toContain(
      [
        "- unplanned-created src/unplanned-new.ts",
        "- unplanned-edited src/unplanned-edit.ts",
        "- missing-create src/planned-new.ts",
        "- missing-edit src/planned-edit.ts",
      ].join("\n"),
    );
    // One diff of the phase commit serves both the patch and the reconciliation.
    expect(
      fakeGit.impl.calls
        .map((call) => call.method)
        .filter((method) => method === "commitDiff" || method === "diffNameStatus"),
    ).toEqual(["commitDiff"]);
  });

  it("renders the no-deviation line when the commit matches the plan exactly", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", deviationRawPlan, "full"),
    ).plan;
    const config = makeStatusTestConfig(stateRoot);
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    fakeGit.impl.enqueueWorktreeIsClean(worktreePath, false);
    // Commit matches the plan exactly: the planned create and edit, nothing else.
    fakeGit.impl.enqueueDiffNameStatus(worktreePath, [
      { status: "added", path: "src/planned-new.ts" },
      { status: "modified", path: "src/planned-edit.ts" },
    ]);

    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeGit.impl.setHeadCommit("deadbeef12345678");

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

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);

    const handoffResume = fakeBackend.impl.resumeCalls.find((c) =>
      c.options.outputJsonlPath?.includes("handoff-generation.jsonl"),
    );
    expect(handoffResume).toBeDefined();
    const prompt = handoffResume?.prompt ?? "";
    expect(prompt).toContain(
      "This phase has no deviations: the draft lists none, and no justification is needed.",
    );
    // No deviation line (the schema's descriptions still name the kinds).
    expect(prompt).not.toMatch(
      /^- (renamed|deleted|unplanned-created|unplanned-edited|missing-create|missing-edit) /m,
    );
  });
});

describe("executePlan — resume from gates_exhausted", () => {
  let stateRoot: string;
  const singlePhaseRawPlan = {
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
        title: "First Phase",
        model: "claude-sonnet-4-6",
        effort: "low" as const,
        planMarkdownAnchor: "#phase-01-first",
        plannedFilesToCreate: [],
        plannedFilesToEdit: [],
        optionalFilesToEdit: [],
        commit: { subject: "ai(phase-01): do thing", body: "Does the thing." },
      },
    ],
  } as const;

  const baseConfig = (): ResolvedConfig => ({
    raw: {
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
    publish: resolvePublishConfig(undefined),
    complianceReview: resolveComplianceReviewConfig(undefined),
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
  });

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-test-"));
    const worktree = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    await mkdir(join(worktree, ".phax-context"), { recursive: true });
    await writeFile(join(worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("re-enters the gate loop without invoking the implementation agent when the human's fix made the gate pass", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", singlePhaseRawPlan, "full"),
    ).plan;
    const config = baseConfig();
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    fakeGit.impl.enqueueWorktreeIsClean(worktreePath, false);

    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeGit.impl.setHeadCommit("feedface12345678");

    const fakeBackend = makeFakeBackend();
    // Only the post-gate handoff resume should be needed.
    fakeBackend.impl.addResumeResponse({
      sessionId: "sess-01-handoff" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );
    await seedGatesExhaustedRun({
      runPath,
      worktreePath,
      claudeSessionId: "sess-original-abc",
    });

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);
    // The implementation agent must NOT be invoked on a gate-first resume.
    expect(fakeBackend.impl.runCalls).toHaveLength(0);
    // No fix attempts were needed because the human-applied fix made the gate pass.
    const resumeCallsForFixes = fakeBackend.impl.resumeCalls.filter((c) =>
      c.options.outputJsonlPath?.includes("fix-attempt-"),
    );
    expect(resumeCallsForFixes).toHaveLength(0);

    const phaseStatus = JSON.parse(
      await readFile(join(runPath, "phase-01", "status.json"), "utf8"),
    ) as { state: string };
    expect(phaseStatus.state).toBe("review_open");
    // Prior attempt artifacts must not be clobbered by the resume.
    await expect(
      access(join(runPath, "phase-01", "checks-attempt-01.log")),
    ).resolves.toBeUndefined();
  });

  // The rewrite of security.json for the resumed session is told as a fresh phase entry tells it.
  it("emits security.policy.applied when the resume rewrites the phase's security.json", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", singlePhaseRawPlan, "full"),
    ).plan;
    const config = baseConfig();
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    fakeGit.impl.enqueueWorktreeIsClean(worktreePath, false);
    fakeGit.impl.setHeadCommit("feedface12345678");
    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    const fakeBackend = makeFakeBackend();
    fakeBackend.impl.addResumeResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId("sess-01-handoff")),
      outputPath: "",
      finalText: "",
    });
    const fakeTelemetry = makeFakeSystemTelemetry();

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      fakeTelemetry.layer,
      makeFakeGitHub().layer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );
    await seedGatesExhaustedRun({
      runPath,
      worktreePath,
      claudeSessionId: "sess-original-abc",
    });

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);
    // No phase was entered fresh: the events are the resume's rewrite for the fix session, the
    // rewrite before the handoff turn and the phase's posture written back once the turn ended,
    // and the last tells the posture security.json now holds.
    expect(fakeBackend.impl.runCalls).toHaveLength(0);
    const applied = fakeTelemetry.impl
      .events()
      .filter((event) => event.type === "security.policy.applied");
    expect(applied).toHaveLength(3);
    for (const each of applied) expect(each).toMatchObject({ runId, operationId: "phase-01" });
    const event = applied.at(-1);
    const security: unknown = JSON.parse(
      await readFile(join(runPath, "phase-01", "security.json"), "utf8"),
    );
    if (event?.type === "security.policy.applied") {
      expect(security).toMatchObject({
        mode: event.mode,
        provider: event.provider,
        mcp: { mode: event.mcpMode },
      });
    }
  });

  it("pauses the run again (does not fail it) when the gate keeps failing on resume", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", singlePhaseRawPlan, "full"),
    ).plan;
    const config = baseConfig();
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);

    const fakeShell = makeFakeShell();
    // Gate command keeps failing on the resumed gate loop.
    fakeShell.impl.setResponse("true", { exitCode: 1, stdout: "", stderr: "boom" });

    const fakeBackend = makeFakeBackend();
    // The fresh fix budget = maxFixAttempts = 1 → one fix call before exhaustion.
    fakeBackend.impl.addResumeResponse({
      sessionId: "sess-fixed-01" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );
    await seedGatesExhaustedRun({
      runPath,
      worktreePath,
      claudeSessionId: "sess-original-abc",
    });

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(GateAttemptsExhaustedError);
    }
    // No implementation-agent call ever happens on a gate-first resume.
    expect(fakeBackend.impl.runCalls).toHaveLength(0);
    // The resume must re-park the run as `interrupted` with phase
    // `gates_exhausted`, not drive it to terminal `failed`.
    const runStatus = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8")) as {
      state: string;
      stoppedReason?: string;
    };
    expect(runStatus.state).toBe("interrupted");
    expect(runStatus.stoppedReason).toBe("gates_exhausted");
    const phaseStatus = JSON.parse(
      await readFile(join(runPath, "phase-01", "status.json"), "utf8"),
    ) as { state: string };
    expect(phaseStatus.state).toBe("gates_exhausted");
    // The resume started at attempt 2, so the original attempt 01 log is intact
    // and a fresh attempt 02 log was written.
    await expect(
      access(join(runPath, "phase-01", "checks-attempt-02.log")),
    ).resolves.toBeUndefined();
  });

  it("fails loudly with a reset-phase-directing error when the persisted Claude session id is missing", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", singlePhaseRawPlan, "full"),
    ).plan;
    const config = baseConfig();
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    const fakeShell = makeFakeShell();
    const fakeBackend = makeFakeBackend();

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );
    await seedGatesExhaustedRun({
      runPath,
      worktreePath,
      claudeSessionId: undefined,
    });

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(AgentSessionIdMissingError);
      expect((result.failure as AgentSessionIdMissingError).message).toContain("phax reset-phase");
    }
    // The implementation agent must not be started blindly when the session is lost.
    expect(fakeBackend.impl.runCalls).toHaveLength(0);
    expect(fakeBackend.impl.resumeCalls).toHaveLength(0);
  });

  it("uses the locked binding provider/model on resume, ignoring routing config", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", singlePhaseRawPlan, "full"),
    ).plan;
    const config = baseConfig();
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    // Dirty worktree so commitPhase proceeds after the gate passes.
    fakeGit.impl.enqueueWorktreeIsClean(worktreePath, false);

    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeGit.impl.setHeadCommit("feedface12345678");

    const fakeBackend = makeFakeBackend();
    // One handoff-generation resume call expected (gate passes immediately).
    fakeBackend.impl.addResumeResponse({
      sessionId: "sess-01-handoff" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );
    await seedGatesExhaustedRun({
      runPath,
      worktreePath,
      claudeSessionId: "sess-original-abc",
    });

    // Seed an agent-binding.json binding the phase to "codex-cli".
    // Default routing would select "claude-code" — the binding must win.
    const phaseFolder = join(runPath, "phase-01");
    const binding = {
      version: 1,
      shortName: "my-run",
      runId: "my-run-2026-06-11",
      phaseId: "phase-01",
      phaseIndex: 0,
      phaseName: "First Phase",
      provider: "codex-cli",
      adapter: "codex",
      model: "codex-mini-latest",
      effort: "low",
      sessionId: "sess-original-abc",
      sessionHandle: null,
      worktreePath,
      cwd: worktreePath,
      launchedAt: new Date().toISOString(),
      status: "running",
    };
    await writeFile(join(phaseFolder, "agent-binding.json"), JSON.stringify(binding, null, 2));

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);
    // The implementation agent must not run on a gate-first resume.
    expect(fakeBackend.impl.runCalls).toHaveLength(0);
    // The bound provider/model must be used in the gate loop, not routing's "claude-code".
    expect(fakeBackend.impl.resumeCalls.length).toBeGreaterThan(0);
    expect(fakeBackend.impl.resumeCalls[0]?.options.provider).toBe("codex-cli");
    expect(fakeBackend.impl.resumeCalls[0]?.options.model).toBe("codex-mini-latest");
  });
});

const autoPublishRawPlan = {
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
      title: "Final Phase",
      model: "claude-sonnet-4-6",
      effort: "low" as const,
      planMarkdownAnchor: "#phase-01-final",
      plannedFilesToCreate: [],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
      commit: { subject: "ai(phase-01): do thing", body: "Does the thing." },
    },
  ],
} as const;

function makePublishConfig(auto: boolean): ResolvedConfig["publish"] {
  return {
    auto,
    remote: "origin",
    provider: "github",
    pushBranch: true,
    createPullRequest: true,
  };
}

function makePublishBaseConfig(
  stateRootPath: string,
  publish: ResolvedConfig["publish"],
): ResolvedConfig {
  return {
    raw: {
      name: "test-project",
      state: { root: stateRootPath },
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
    stateRoot: stateRootPath,
    namespace: "test-project",
    repoRoot: stateRootPath,
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low" as const,
    fileReconciliationMode: "report_only" as const,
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
    publish,
    complianceReview: resolveComplianceReviewConfig(undefined),
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
  };
}

function makeFakesForSinglePhase(worktreePath: string) {
  const fakeGit = makeFakeGit();
  fakeGit.impl.setRepoIsClean(true);
  fakeGit.impl.enqueueWorktreeIsClean(worktreePath, false);
  fakeGit.impl.addExistingRemote("origin");

  const fakeShell = makeFakeShell();
  fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
  fakeGit.impl.setHeadCommit("deadbeef12345678");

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

describe("executePlan — auto-publish after final review", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-publish-test-"));
    const worktree = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    await mkdir(join(worktree, ".phax-context"), { recursive: true });
    await writeFile(join(worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("publishes PR and writes publication.json when publish.auto is true", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", autoPublishRawPlan, "full"),
    ).plan;
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    const config = makePublishBaseConfig(stateRoot, makePublishConfig(true));

    const { fakeGit, fakeShell, fakeBackend } = makeFakesForSinglePhase(worktreePath);
    const fakeGitHub = makeFakeGitHub();
    fakeGitHub.impl.setCreatedPrUrl("https://github.com/owner/repo/pull/42");

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      fakeGitHub.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);

    const runStatus = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8")) as {
      state: string;
    };
    expect(runStatus.state).toBe("review_open");

    const publication = JSON.parse(await readFile(join(runPath, "publication.json"), "utf8")) as {
      prStatus: string;
      pullRequestUrl: string;
    };
    expect(publication.prStatus).toBe("created");
    expect(publication.pullRequestUrl).toBe("https://github.com/owner/repo/pull/42");

    const finalReport = await readFile(join(runPath, "final-report.md"), "utf8");
    expect(finalReport).toContain("https://github.com/owner/repo/pull/42");

    const createCall = fakeGitHub.impl.calls.find((c) => c.method === "createPullRequest");
    expect(createCall).toBeDefined();
  });

  it("run stays review_open when gh is unavailable (non-fatal failure)", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", autoPublishRawPlan, "full"),
    ).plan;
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    const config = makePublishBaseConfig(stateRoot, makePublishConfig(true));

    const { fakeGit, fakeShell, fakeBackend } = makeFakesForSinglePhase(worktreePath);
    const fakeGitHub = makeFakeGitHub();
    fakeGitHub.impl.setAvailable(false);

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      fakeGitHub.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    // Run must succeed even though publication failed
    expect(Result.isSuccess(result)).toBe(true);

    const runStatus = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8")) as {
      state: string;
    };
    expect(runStatus.state).toBe("review_open");

    const publication = JSON.parse(await readFile(join(runPath, "publication.json"), "utf8")) as {
      pushStatus: string;
      prStatus: string;
      failureReason: string;
    };
    expect(publication.pushStatus).toBe("not_attempted");
    expect(publication.prStatus).toBe("not_attempted");
    expect(publication.failureReason).toContain("gh");

    const createCall = fakeGitHub.impl.calls.find((c) => c.method === "createPullRequest");
    expect(createCall).toBeUndefined();
  });

  it("no publication side effects when publish.auto is false", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", autoPublishRawPlan, "full"),
    ).plan;
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    const config = makePublishBaseConfig(stateRoot, makePublishConfig(false));

    const { fakeGit, fakeShell, fakeBackend } = makeFakesForSinglePhase(worktreePath);
    const fakeGitHub = makeFakeGitHub();

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      fakeGitHub.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);

    const runStatus = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8")) as {
      state: string;
    };
    expect(runStatus.state).toBe("review_open");

    // No publication.json should be written
    await expect(readFile(join(runPath, "publication.json"), "utf8")).rejects.toThrow();

    // No GitHub calls should have been made
    expect(fakeGitHub.impl.calls).toHaveLength(0);
  });
});

describe("executePlan — security preflight", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-preflight-test-"));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("fails with SecurityPreflightError before any agent runs when required command is missing", async () => {
    const rawPlanWithRequired = {
      version: 1,
      run: {
        shortName: "my-run",
        title: "My Run",
        branch: "ai/my-run",
        requiredCommands: ["deno fmt"],
      },
      phases: [
        {
          id: "phase-01",
          title: "First Phase",
          model: "claude-sonnet-4-6",
          effort: "low" as const,
          planMarkdownAnchor: "#phase-01",
          plannedFilesToCreate: [],
          plannedFilesToEdit: [],
          optionalFilesToEdit: [],
          commit: { subject: "feat: add thing", body: "Adds the thing." },
        },
      ],
    } as const;

    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlanWithRequired, "full"),
    ).plan;

    const config: ResolvedConfig = {
      raw: {
        name: "test-project",
        state: { root: stateRoot },
        beforeGate: [],
        gateProfiles: {
          full: {
            protectedPaths: [],
            beforeGate: [],
            steps: [
              { command: "pnpm test", surface: "local", firing: "every-phase", output: "log" },
            ],
          },
        },
        commands: {},
      },
      stateRoot,
      namespace: "test-project",
      repoRoot: stateRoot,
      maxFixAttempts: 1,
      extractPlanModel: "claude-haiku-4-5-20251001",
      extractPlanEffort: "low" as const,
      fileReconciliationMode: "report_only" as const,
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
      publish: resolvePublishConfig(undefined),
      complianceReview: resolveComplianceReviewConfig(undefined),
      codeReview: resolveCodeReviewConfig(undefined),
      authoring: resolveAuthoringConfig(undefined),
    };

    // The plan is refused when it is cleared: executePlan, which requires the
    // cleared plan, is never reached, so no agent is spawned.
    const result = await Effect.runPromise(
      Effect.result(clearPlan({ plan, config, gateProfileId: "full" })),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(SecurityPreflightError);
      const err = result.failure as SecurityPreflightError;
      expect(err.missing).toContain("deno fmt");
    }
  });

  it("proceeds normally when all required commands are covered by config", async () => {
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    await mkdir(join(worktreePath, ".phax-context"), { recursive: true });
    await writeFile(
      join(worktreePath, ".phax-context", "phase-handoff.md"),
      [
        "## What was delivered",
        "Done.",
        "## Key decisions and why",
        "None.",
        "## Exact locations (file paths and exported names)",
        "None.",
        "## What the next phase needs to know",
        "Nothing.",
      ].join("\n"),
    );

    const rawPlanWithCoveredRequired = {
      version: 1,
      run: {
        shortName: "my-run",
        title: "My Run",
        branch: "ai/my-run",
        requiredCommands: ["deno fmt"],
      },
      phases: [
        {
          id: "phase-01",
          title: "First Phase",
          model: "claude-sonnet-4-6",
          effort: "low" as const,
          planMarkdownAnchor: "#phase-01",
          plannedFilesToCreate: [],
          plannedFilesToEdit: [],
          optionalFilesToEdit: [],
          commit: { subject: "feat: add thing", body: "Adds the thing." },
        },
      ],
    } as const;

    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlanWithCoveredRequired, "full"),
    ).plan;

    const config: ResolvedConfig = {
      raw: {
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
        commands: {},
      },
      stateRoot,
      namespace: "test-project",
      repoRoot: stateRoot,
      maxFixAttempts: 1,
      extractPlanModel: "claude-haiku-4-5-20251001",
      extractPlanEffort: "low" as const,
      fileReconciliationMode: "report_only" as const,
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
        agentCommands: ["deno fmt"],
      },
      publish: resolvePublishConfig(undefined),
      complianceReview: resolveComplianceReviewConfig(undefined),
      codeReview: resolveCodeReviewConfig(undefined),
      authoring: resolveAuthoringConfig(undefined),
    };

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    fakeGit.impl.enqueueWorktreeIsClean(worktreePath, false);
    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeGit.impl.setHeadCommit("cafebabe");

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

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      makeFakeGitHub().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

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
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);
    // Agent ran once
    expect(fakeBackend.impl.runCalls).toHaveLength(1);
  });
});

describe("executePlan — records destination refusal", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-records-refusal-test-"));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  // One committed phase with records on, in-repo, against a FakeGit whose
  // records branch `seedRecords` may shape first.
  async function runOnePhaseWithRecords(opts: {
    readonly transcript: boolean;
    readonly visibility: "public" | "private";
    readonly output: OutputPort;
    readonly seedRecords?: (git: ReturnType<typeof makeFakeGit>["impl"]) => void;
  }) {
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    await mkdir(join(worktreePath, ".phax-context"), { recursive: true });
    await writeFile(
      join(worktreePath, ".phax-context", "phase-handoff.md"),
      [
        "## What was delivered",
        "Done.",
        "## Key decisions and why",
        "None.",
        "## Exact locations (file paths and exported names)",
        "None.",
        "## What the next phase needs to know",
        "Nothing.",
      ].join("\n"),
    );

    const rawRecordsRefusalPlan = {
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
          title: "First Phase",
          model: "claude-sonnet-4-6",
          effort: "low" as const,
          planMarkdownAnchor: "#phase-01",
          plannedFilesToCreate: [],
          plannedFilesToEdit: [],
          optionalFilesToEdit: [],
          commit: { subject: "feat: add thing", body: "Adds the thing." },
        },
      ],
    } as const;

    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawRecordsRefusalPlan, "full"),
    ).plan;

    const config: ResolvedConfig = {
      raw: {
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
        commands: {},
      },
      stateRoot,
      namespace: "test-project",
      repoRoot: stateRoot,
      maxFixAttempts: 1,
      extractPlanModel: "claude-haiku-4-5-20251001",
      extractPlanEffort: "low" as const,
      fileReconciliationMode: "report_only" as const,
      // Transcripts on, in-repo, and the source repo detected public —
      // spec §5.4's one refused combination — unless the caller says otherwise.
      records: {
        enabled: true,
        transcript: opts.transcript,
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
      publish: resolvePublishConfig(undefined),
      complianceReview: resolveComplianceReviewConfig(undefined),
      codeReview: resolveCodeReviewConfig(undefined),
      authoring: resolveAuthoringConfig(undefined),
    };

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    fakeGit.impl.enqueueWorktreeIsClean(worktreePath, false);

    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeGit.impl.setHeadCommit("cafebabe");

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

    opts.seedRecords?.(fakeGit.impl);

    const fakeGitHub = makeFakeGitHub();
    fakeGitHub.impl.setVisibility(opts.visibility);

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      fakeGitHub.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

    return Effect.runPromise(
      Effect.result(
        executePlan({
          phaxVersion: "0.0.0-test",
          output: opts.output,
          shortName,
          namespace: "test-project",
          cleared: await clearedPlan({ plan, config, gateProfileId: "full" }),
          branch: plan.run.branch,
          config,
          home: testHome(config.stateRoot),
          runPath,
          runId,
        }).pipe(Effect.provide(layers)),
      ),
    );
  }

  it("fails the run with a non-zero exit when a committed phase's records destination is refused", async () => {
    const result = await runOnePhaseWithRecords({
      transcript: true,
      visibility: "public",
      output: processOutput,
    });

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(RecordsDestinationRefusedError);
      expect(exitCodeForError(result.failure)).not.toBe(0);
    }
  });

  it("warns, and goes on, when a committed phase's record is kept on a branch unrelated to its remote", async () => {
    const warnings: string[] = [];
    const output: OutputPort = {
      log() {},
      warn: (message) => warnings.push(message),
      error: (message) => warnings.push(message),
    };

    const result = await runOnePhaseWithRecords({
      transcript: false,
      visibility: "private",
      output,
      seedRecords: (git) => {
        const local = git.addFakeCommit({ parent: null, paths: ["local/record.json"] });
        const remote = git.addFakeCommit({ parent: null, paths: ["remote/record.json"] });
        git.setBranchRef("phax/records/v1", local);
        git.setRemoteTrackingRef("origin", "phax/records/v1", remote);
      },
    });

    // The record stands and the run is not failed by it.
    if (Result.isFailure(result))
      expect(result.failure).not.toBeInstanceOf(RecordsDestinationRefusedError);
    const warning = warnings.find((line) => line.includes("unrelated"));
    expect(warning).toMatch(
      /^\[phax\] Warning: phase "phase-01" — record kept on the local records branch, which is unrelated to origin's \(local [0-9a-f]{7}, origin [0-9a-f]{7}\); run `phax records sync --replay`, then push\.$/,
    );
  });
});

const baselineRawPlan = {
  version: 1,
  run: {
    shortName: "my-run",
    title: "My Run",
    branch: "ai/my-run",
    requiredCommands: [],
  },
  phases: (["01", "02", "03"] as const).map((n) => ({
    id: `phase-${n}`,
    title: `Phase ${n}`,
    model: "claude-sonnet-4-6",
    effort: "low" as const,
    planMarkdownAnchor: `#phase-${n}-work`,
    plannedFilesToCreate: [`src/new-${n}.ts`],
    plannedFilesToEdit: [`src/edit-${n}.ts`],
    optionalFilesToEdit: [],
    commit: { subject: `ai(phase-${n}): step ${n}`, body: `Does step ${n}.` },
  })),
};

const BASELINE_PLAN_MD = planMdFor(baselineRawPlan);

// What a fresh phase start leaves in the phase folder by the time the agent
// launches, sorted by name.
const BASELINE_PHASE_FOLDER_AT_LAUNCH = [
  "agent-binding.json",
  "model-resolution.json",
  "prompt.md",
  "security.json",
  "setup.log",
  "status.json",
];

interface AgentLaunch {
  readonly phaseId: string;
  readonly shellCallsAtLaunch: ReadonlyArray<{ command: readonly string[]; cwd: string }>;
  readonly folderEntries: readonly string[];
}

// A three-phase run with no provider configured: setup `pnpm install`, gate
// `pnpm test`. The gate starts failing once phase-02's agent launches, so a
// plain start pauses with phase-02 in gates_exhausted.
function makeBaselineScenario(root: string) {
  const plan = Result.getOrThrow(
    liftFixturePhaxPlanToCurrent("phax-plan.json", baselineRawPlan, "full"),
  ).plan;
  const base = makeStatusTestConfig(root);
  const config: ResolvedConfig = {
    ...base,
    raw: {
      ...base.raw,
      beforeGate: [],
      gateProfiles: {
        full: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "pnpm test", surface: "local", firing: "every-phase", output: "log" }],
        },
      },
      commands: { setup: ["pnpm install"], cleanup: ["true"] },
    },
  };
  const worktreeOf = (phaseId: string) => join(root, "worktrees", "test-project.my-run", phaseId);

  const fakeGit = makeFakeGit();
  fakeGit.impl.setRepoIsClean(true);
  fakeGit.impl.enqueueWorktreeIsClean(worktreeOf("phase-01"), false, true);

  const fakeShell = makeFakeShell();
  for (const command of ["pnpm install", "pnpm test", "true"]) {
    fakeShell.impl.setResponse(command, { exitCode: 0, stdout: "", stderr: "" });
  }
  fakeGit.impl.setHeadCommit("deadbeef12345678");

  const fakeBackend = makeFakeBackend();
  for (const id of ["sess-01", "sess-02"]) {
    fakeBackend.impl.addRunResponse({
      sessionId: id as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
  }
  // phase-01's handoff, then phase-02's single fix attempt.
  for (const id of ["sess-01-handoff", "sess-02-fix"]) {
    fakeBackend.impl.addResumeResponse({
      sessionId: id as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
  }

  const launches: AgentLaunch[] = [];
  fakeBackend.impl.setOnRunAgent((_prompt, options) => {
    const folder = options.phaseFolderPath ?? "";
    const phaseId = basename(folder);
    if (phaseId === "phase-02" && !launches.some((l) => l.phaseId === "phase-02")) {
      fakeShell.impl.setResponse("pnpm test", { exitCode: 1, stdout: "", stderr: "red" });
    }
    launches.push({
      phaseId,
      shellCallsAtLaunch: fakeShell.impl.calls.map((c) => ({
        command: [...c.command],
        cwd: c.cwd ?? "",
      })),
      folderEntries: readdirSync(folder).toSorted(),
    });
  });

  const layers = Layer.mergeAll(
    fakeGit.layer,
    fakeShell.layer,
    fakeBackend.layer,
    NodeFileSystemLayer,
    NoopSystemTelemetryLayer,
    makeFakeGitHub().layer,
  );

  const execute = async (runPath: string, runId: RunId, startIndex: number) =>
    Effect.runPromise(
      Effect.result(
        executePlan({
          phaxVersion: "0.0.0-test",
          output: processOutput,
          shortName,
          namespace: "test-project",
          cleared: await clearedPlan({
            plan,
            config,
            gateProfileId: "full",
            planMd: BASELINE_PLAN_MD,
            startIndex,
          }),
          branch: plan.run.branch,
          config,
          home: testHome(config.stateRoot),
          runPath,
          runId,
        }).pipe(Effect.provide(layers)),
      ),
    );

  return {
    fakeGit,
    fakeShell,
    fakeBackend,
    layers,
    launches,
    worktreeOf,
    execute,
    async startRun() {
      for (const phaseId of ["phase-01", "phase-02", "phase-03"]) {
        await mkdir(join(worktreeOf(phaseId), ".phax-context"), { recursive: true });
        await writeFile(
          join(worktreeOf(phaseId), ".phax-context", "phase-handoff.md"),
          HANDOFF_CONTENT,
        );
      }
      const { runPath, runId } = await Effect.runPromise(
        createRunFolder(shortName, BASELINE_PLAN_MD, plan, config, RECORDED_RUN).pipe(
          Effect.provide(layers),
        ),
      );
      const result = await execute(runPath, runId, 0);
      return { runPath, runId, result };
    },
    async phaseState(runPath: string, phaseId: string): Promise<string> {
      const status = JSON.parse(await readFile(join(runPath, phaseId, "status.json"), "utf8")) as {
        state: string;
      };
      return status.state;
    },
    normalize(text: string, runPath: string, runId: RunId): string {
      return normalizeRunText(text, root, runPath, runId);
    },
  };
}

// Replace run-specific values with fixed placeholders so a snapshot holds
// no machine path, id or timestamp.
function normalizeRunText(text: string, root: string, runPath: string, runId: RunId): string {
  return text
    .replaceAll(runPath, "<RUN_PATH>")
    .replaceAll(root, "<STATE_ROOT>")
    .replaceAll(runId, "<RUN_ID>");
}

describe("executePlan — phase start on the no-provider baseline", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-baseline-test-"));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("case 1: starts no process between setup and agent launch, and pins each first prompt", async () => {
    const s = makeBaselineScenario(stateRoot);
    const { runPath, runId, result } = await s.startRun();

    // phase-02's gate never passes, so the run pauses there.
    expect(Result.isFailure(result)).toBe(true);
    expect(s.launches.map((l) => l.phaseId)).toEqual(["phase-01", "phase-02"]);

    for (const launch of s.launches) {
      // The last process started before the agent is the phase's setup command.
      expect(launch.shellCallsAtLaunch.at(-1)).toEqual({
        command: ["pnpm", "install"],
        cwd: s.worktreeOf(launch.phaseId),
      });
    }

    for (const phaseId of ["phase-01", "phase-02"]) {
      const prompt = await readFile(join(runPath, phaseId, "prompt.md"), "utf8");
      expect(s.normalize(prompt, runPath, runId)).toMatchSnapshot(`${phaseId} prompt.md`);
    }
  });

  it("case 2: the phase folder holds exactly the baseline files at agent launch", async () => {
    const s = makeBaselineScenario(stateRoot);
    await s.startRun();

    expect(s.launches[0]?.phaseId).toBe("phase-01");
    expect(s.launches[0]?.folderEntries).toEqual(BASELINE_PHASE_FOLDER_AT_LAUNCH);
  });

  it("case 3: resume, reset-phase, then resume again start phase-02 on the baseline", async () => {
    const s = makeBaselineScenario(stateRoot);
    const { runPath, runId } = await s.startRun();
    const promptPath = join(runPath, "phase-02", "prompt.md");
    const goldenPrompt = await readFile(promptPath, "utf8");

    // The real provider's session writer records the session id on the phase
    // status; the fake backend does not, so record it as that writer would.
    const statusPath = join(runPath, "phase-02", "status.json");
    const status = JSON.parse(await readFile(statusPath, "utf8")) as Record<string, unknown>;
    await writeFile(statusPath, JSON.stringify({ ...status, claudeSessionId: "sess-02" }));

    // Resume from gates_exhausted: re-enters the gate loop, never re-starts the phase.
    const promptStat = await stat(promptPath);
    const shellCallsBefore = s.fakeShell.impl.calls.length;
    s.fakeBackend.impl.addResumeResponse({
      sessionId: "sess-02-fix-2" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    const firstResume = await s.execute(runPath, runId, 1);
    expect(Result.isFailure(firstResume)).toBe(true);
    if (Result.isFailure(firstResume)) {
      expect(firstResume.failure).toBeInstanceOf(GateAttemptsExhaustedError);
    }
    expect(s.launches).toHaveLength(2);
    expect(
      s.fakeShell.impl.calls
        .slice(shellCallsBefore)
        .filter((c) => c.command.join(" ") === "pnpm install"),
    ).toHaveLength(0);
    expect(await readFile(promptPath, "utf8")).toBe(goldenPrompt);
    expect((await stat(promptPath)).mtimeMs).toBe(promptStat.mtimeMs);
    expect(await s.phaseState(runPath, "phase-02")).toBe("gates_exhausted");

    const reset = await Effect.runPromise(
      Effect.result(
        resetPhase({
          shortName,
          namespace: "test-project",
          phaseId: "phase-02",
          stateRoot,
          repoRoot: stateRoot,
        }).pipe(Effect.provide(s.layers), Effect.provide(makeFakeLock().layer)),
      ),
    );
    expect(Result.isSuccess(reset)).toBe(true);

    // Resume after the reset: phase-02 starts fresh and, with the gate fixed,
    // the run proceeds through phase-03 to review.
    s.fakeShell.impl.setResponse("pnpm test", { exitCode: 0, stdout: "", stderr: "" });
    s.fakeGit.impl.enqueueWorktreeIsClean(s.worktreeOf("phase-02"), false, true);
    s.fakeGit.impl.enqueueWorktreeIsClean(s.worktreeOf("phase-03"), false);
    for (const id of ["sess-02b", "sess-03"]) {
      s.fakeBackend.impl.addRunResponse({
        sessionId: id as ClaudeSessionId,
        outputPath: "",
        finalText: "",
      });
      s.fakeBackend.impl.addResumeResponse({
        sessionId: `${id}-handoff` as ClaudeSessionId,
        outputPath: "",
        finalText: "",
      });
    }
    const secondResume = await s.execute(runPath, runId, 1);
    expect(Result.isSuccess(secondResume)).toBe(true);

    const freshLaunch = s.launches[2];
    expect(freshLaunch?.phaseId).toBe("phase-02");
    expect(freshLaunch?.shellCallsAtLaunch.at(-1)).toEqual({
      command: ["pnpm", "install"],
      cwd: s.worktreeOf("phase-02"),
    });
    expect(freshLaunch?.folderEntries).toEqual(BASELINE_PHASE_FOLDER_AT_LAUNCH);
    expect(await readFile(promptPath, "utf8")).toBe(goldenPrompt);
    expect(await s.phaseState(runPath, "phase-02")).toBe("cleaned_up");
    expect(await s.phaseState(runPath, "phase-03")).toBe("review_open");
  });

  it("case 4: writes the full plan to .phax-context/plan.md, and resume restores it", async () => {
    const s = makeBaselineScenario(stateRoot);
    const { runPath, runId } = await s.startRun();
    const runPlanMd = await readFile(join(runPath, "plan.md"), "utf8");
    const phasePlanPath = join(s.worktreeOf("phase-02"), ".phax-context", "plan.md");

    expect(await readFile(phasePlanPath, "utf8")).toBe(runPlanMd);
    expect(await readFile(join(runPath, "phase-02", "prompt.md"), "utf8")).toContain(
      "The full plan is at `.phax-context/plan.md`",
    );

    // Record the session id as the real provider's session writer would.
    const statusPath = join(runPath, "phase-02", "status.json");
    const status = JSON.parse(await readFile(statusPath, "utf8")) as Record<string, unknown>;
    await writeFile(statusPath, JSON.stringify({ ...status, claudeSessionId: "sess-02" }));

    await rm(phasePlanPath);
    s.fakeBackend.impl.addResumeResponse({
      sessionId: "sess-02-fix-2" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    const resumed = await s.execute(runPath, runId, 1);
    expect(Result.isFailure(resumed)).toBe(true);
    expect(await s.phaseState(runPath, "phase-02")).toBe("gates_exhausted");
    expect(await readFile(phasePlanPath, "utf8")).toBe(runPlanMd);
  });
});

// Pins the prompts sent into a resumed agent session — the fix attempt and the
// handoff generation — so a change to the phase prompt cannot leak into them.
describe("executePlan — resumed-session prompts", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-resumed-prompts-test-"));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("pins the fix-attempt and handoff prompts of a phase whose gate fails once", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent(
        "phax-plan.json",
        {
          ...baselineRawPlan,
          phases: [baselineRawPlan.phases[0]],
        },
        "full",
      ),
    ).plan;
    const base = makeStatusTestConfig(stateRoot);
    const config: ResolvedConfig = {
      ...base,
      raw: {
        ...base.raw,
        beforeGate: [],
        gateProfiles: {
          full: {
            protectedPaths: [],
            beforeGate: [],
            steps: [
              { command: "pnpm test", surface: "local", firing: "every-phase", output: "log" },
            ],
          },
        },
      },
    };
    const worktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    await mkdir(join(worktreePath, ".phax-context"), { recursive: true });
    await writeFile(join(worktreePath, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    fakeGit.impl.enqueueWorktreeIsClean(worktreePath, false);

    const fakeShell = makeFakeShell();
    for (const command of ["true"]) {
      fakeShell.impl.setResponse(command, { exitCode: 0, stdout: "", stderr: "" });
    }
    fakeGit.impl.setHeadCommit("deadbeef12345678");
    // Red until the fix attempt resumes the session, green after.
    fakeShell.impl.setResponse("pnpm test", { exitCode: 1, stdout: "", stderr: "red" });

    const fakeBackend = makeFakeBackend();
    fakeBackend.impl.addRunResponse({
      sessionId: "sess-01" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    for (const id of ["sess-01-fix", "sess-01-handoff"]) {
      fakeBackend.impl.addResumeResponse({
        sessionId: id as ClaudeSessionId,
        outputPath: "",
        finalText: "",
      });
    }
    fakeBackend.impl.setOnResumeAgent(() => {
      fakeShell.impl.setResponse("pnpm test", { exitCode: 0, stdout: "", stderr: "" });
    });

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );
    const planMd = planMdFor(plan);
    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMd, plan, config, RECORDED_RUN).pipe(Effect.provide(layers)),
    );

    const result = await Effect.runPromise(
      Effect.result(
        executePlan({
          phaxVersion: "0.0.0-test",
          output: processOutput,
          shortName,
          namespace: "test-project",
          cleared: await clearedPlan({ plan, config, gateProfileId: "full", planMd }),
          branch: plan.run.branch,
          config,
          home: testHome(config.stateRoot),
          runPath,
          runId,
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);
    const [fixAttempt, handoff] = fakeBackend.impl.resumeCalls;
    expect(fakeBackend.impl.resumeCalls).toHaveLength(2);
    expect(normalizeRunText(fixAttempt!.prompt, stateRoot, runPath, runId)).toMatchSnapshot(
      "fix-attempt prompt",
    );
    expect(normalizeRunText(handoff!.prompt, stateRoot, runPath, runId)).toMatchSnapshot(
      "handoff prompt",
    );
  });
});

describe("executePlan — a green gate-report gate", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-green-gate-report-test-"));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("prints exactly what a passing gate with no findings printed before, on every phase", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", baselineRawPlan, "full"),
    ).plan;
    const base = makeStatusTestConfig(stateRoot);
    const config: ResolvedConfig = {
      ...base,
      raw: {
        ...base.raw,
        beforeGate: [],
        gateProfiles: {
          full: {
            protectedPaths: [],
            beforeGate: [],
            steps: [
              {
                command: "node ./audit.mjs",
                surface: "local",
                firing: "every-phase",
                output: "gate-report",
              },
            ],
          },
        },
        commands: { setup: ["pnpm install"], cleanup: ["true"] },
      },
    };
    const worktreeOf = (phaseId: string) =>
      join(stateRoot, "worktrees", "test-project.my-run", phaseId);

    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    for (const phaseId of ["phase-01", "phase-02"]) {
      fakeGit.impl.enqueueWorktreeIsClean(worktreeOf(phaseId), false, true);
    }
    fakeGit.impl.enqueueWorktreeIsClean(worktreeOf("phase-03"), false);

    const fakeShell = makeFakeShell();
    for (const command of ["pnpm install", "true"]) {
      fakeShell.impl.setResponse(command, { exitCode: 0, stdout: "", stderr: "" });
    }
    fakeShell.impl.setResponse("node ./audit.mjs", {
      exitCode: 0,
      stdout: JSON.stringify({
        $schema: currentSchemaUrl("gate-report"),
        outcome: "checked",
        findings: [],
        review: [],
      }),
      stderr: "",
    });
    fakeGit.impl.setHeadCommit("deadbeef12345678");

    const fakeBackend = makeFakeBackend();
    for (const id of ["sess-01", "sess-02", "sess-03"]) {
      fakeBackend.impl.addRunResponse({
        sessionId: id as ClaudeSessionId,
        outputPath: "",
        finalText: "",
      });
      fakeBackend.impl.addResumeResponse({
        sessionId: `${id}-handoff` as ClaudeSessionId,
        outputPath: "",
        finalText: "",
      });
    }

    const layers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
      makeFakeGitHub().layer,
    );

    for (const phaseId of ["phase-01", "phase-02", "phase-03"]) {
      await mkdir(join(worktreeOf(phaseId), ".phax-context"), { recursive: true });
      await writeFile(
        join(worktreeOf(phaseId), ".phax-context", "phase-handoff.md"),
        HANDOFF_CONTENT,
      );
    }
    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, BASELINE_PLAN_MD, plan, config, RECORDED_RUN).pipe(
        Effect.provide(layers),
      ),
    );

    const printed: string[] = [];
    const capture = (chunk: string | Uint8Array): boolean => {
      printed.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      return true;
    };
    vi.spyOn(process.stderr, "write").mockImplementation(capture);
    vi.spyOn(process.stdout, "write").mockImplementation(capture);

    const result = await Effect.runPromise(
      Effect.result(
        executePlan({
          phaxVersion: "0.0.0-test",
          output: processOutput,
          shortName,
          namespace: "test-project",
          cleared: await clearedPlan({
            plan,
            config,
            gateProfileId: "full",
            planMd: BASELINE_PLAN_MD,
          }),
          branch: plan.run.branch,
          config,
          home: testHome(config.stateRoot),
          runPath,
          runId,
        }).pipe(Effect.provide(layers)),
      ),
    );
    vi.restoreAllMocks();

    expect(Result.isSuccess(result)).toBe(true);
    // A passing gate with no findings prints nothing, as it did before the
    // change (derived from the code at the time, not captured from a run).
    expect(printed.join("")).toBe(GREEN_GATE_GOLDEN);

    for (const phaseId of ["phase-01", "phase-02", "phase-03"]) {
      const log = await readFile(join(runPath, phaseId, "checks-attempt-01.log"), "utf8");
      expect(log.split("\n").filter((line) => line.startsWith("$ "))).toEqual([
        "$ node ./audit.mjs",
      ]);
    }
  });
});

const GREEN_GATE_GOLDEN = "";
