import { Effect, Result, Layer } from "effect";
import { describe, expect, it } from "vitest";
import type { BranchName, PhaseId, RunId, WorktreePath } from "../../src/domain/branded.js";
import type { PhaxEventBase } from "../../src/domain/events.js";
import type { SecurityPolicy } from "../../src/domain/security/types.js";
import {
  AgentInvocationError,
  PhaseHadNoChangesError,
  PhaseMadeNoPlannedChangesError,
  RateLimitError,
} from "../../src/domain/errors.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import {
  adaptAgentRun,
  adaptAgentResume,
  adaptCleanup,
  adaptCommit,
  adaptGateRun,
  adaptWorktreeCreate,
} from "../../src/app/eventAdapter.js";
import type { CommitPhaseOptions } from "../../src/app/commit.js";
import type { CleanupPhaseOptions } from "../../src/app/cleanup.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { runStatusFile } from "../helpers/runStatusFixture.js";

const runId = "my-run" as RunId;
const phaseId = "phase-01" as PhaseId;
const worktreePath = "/runs/my-run/worktrees/phase-01" as WorktreePath;
const runPath = "/runs/my-run";
const phaseFolderPath = `${runPath}/phase-01`;

const runStatusSeed = JSON.stringify(
  runStatusFile({
    namespace: "test-project",
    shortName: "my-run",
    runId: "my-run-2026-05-21",
    state: "running",
    createdAt: "2026-05-21T00:00:00.000Z",
    updatedAt: "2026-05-21T00:00:00.000Z",
    phasesCount: 1,
    currentPhaseIndex: 0,
  }),
);

const security: SecurityPolicy = {
  mode: "unsafe",
  filesystem: { allowRead: [], allowWrite: [] },
  network: { profile: "open" },
  mcp: { mode: "provider-default", allow: [] },
  agentCommands: [],
  failClosed: false,
};

const base: PhaxEventBase = {
  eventId: "evt-1",
  occurredAt: "2026-05-21T00:00:00.000Z",
  run: runId,
  phase: phaseId,
};

const phaseStatusSeed = JSON.stringify(
  phaseStatusFile({
    phaseId: "phase-01",
    phaseIndex: 0,
    model: "claude-sonnet-4-6",
    effort: "low",
    state: "passed",
    branchName: "ai/my-run--phase-01",
    base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    createdAt: "2026-05-21T00:00:00.000Z",
    updatedAt: "2026-05-21T00:00:00.000Z",
  }),
);

// ─── adaptAgentRun ────────────────────────────────────────────────────────────

describe("adaptAgentRun", () => {
  it("success → AgentInvocationCompleted", async () => {
    const { impl, layer } = makeFakeBackend();
    impl.addRunResponse({
      sessionId: "sess-abc" as never,
      outputPath: "/out.jsonl",
      finalText: "",
    });

    const event = await Effect.runPromise(
      adaptAgentRun(
        "prompt",
        { provider: "claude-code" as const, model: "m", effort: "low", cwd: "/", security },
        base,
      ).pipe(Effect.provide(layer)),
    );

    expect(event.type).toBe("AgentInvocationCompleted");
    if (event.type === "AgentInvocationCompleted") {
      expect(event.sessionId).toBe("sess-abc");
      expect(event.eventId).toBe("evt-1");
    }
  });

  it("RateLimitError → RateLimitDetected with kind=rate_limit", async () => {
    const { impl, layer } = makeFakeBackend();
    impl.failRunWithRateLimit(0, { kind: "rate_limit", resetAt: "2026-05-21T01:00:00.000Z" });

    const event = await Effect.runPromise(
      adaptAgentRun(
        "prompt",
        { provider: "claude-code" as const, model: "m", effort: "low", cwd: "/", security },
        base,
      ).pipe(Effect.provide(layer)),
    );

    expect(event.type).toBe("RateLimitDetected");
    if (event.type === "RateLimitDetected") {
      expect(event.kind).toBe("rate_limit");
      expect(event.resetAt).toBe("2026-05-21T01:00:00.000Z");
      expect(event.cause).toBeInstanceOf(RateLimitError);
    }
  });

  it("UsageLimitError → RateLimitDetected with kind=usage_limit", async () => {
    const { impl, layer } = makeFakeBackend();
    impl.failRunWithRateLimit(0, { kind: "usage_limit" });

    const event = await Effect.runPromise(
      adaptAgentRun(
        "prompt",
        { provider: "claude-code" as const, model: "m", effort: "low", cwd: "/", security },
        base,
      ).pipe(Effect.provide(layer)),
    );

    expect(event.type).toBe("RateLimitDetected");
    if (event.type === "RateLimitDetected") {
      expect(event.kind).toBe("usage_limit");
    }
  });

  it("AgentInvocationError bubbles as Effect failure", async () => {
    const { layer } = makeFakeBackend();
    // no responses queued → AgentInvocationError

    const result = await Effect.runPromise(
      Effect.result(
        adaptAgentRun(
          "prompt",
          { provider: "claude-code" as const, model: "m", effort: "low", cwd: "/", security },
          base,
        ).pipe(Effect.provide(layer)),
      ),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(AgentInvocationError);
    }
  });
});

// ─── adaptAgentResume ─────────────────────────────────────────────────────────

describe("adaptAgentResume", () => {
  const sessionId = "sess-xyz" as never;

  it("success → AgentInvocationCompleted", async () => {
    const { impl, layer } = makeFakeBackend();
    impl.addResumeResponse({
      sessionId: "sess-new" as never,
      outputPath: "/out.jsonl",
      finalText: "",
    });

    const event = await Effect.runPromise(
      adaptAgentResume(
        sessionId,
        "prompt",
        { provider: "claude-code" as const, model: "m", effort: "low", cwd: "/", security },
        base,
      ).pipe(Effect.provide(layer)),
    );

    expect(event.type).toBe("AgentInvocationCompleted");
    if (event.type === "AgentInvocationCompleted") {
      expect(event.sessionId).toBe("sess-new");
    }
  });

  it("RateLimitError → RateLimitDetected", async () => {
    const { impl, layer } = makeFakeBackend();
    impl.failNextResumeWithRateLimit({ kind: "rate_limit", resetAt: "2026-05-21T02:00:00.000Z" });

    const event = await Effect.runPromise(
      adaptAgentResume(
        sessionId,
        "prompt",
        { provider: "claude-code" as const, model: "m", effort: "low", cwd: "/", security },
        base,
      ).pipe(Effect.provide(layer)),
    );

    expect(event.type).toBe("RateLimitDetected");
    if (event.type === "RateLimitDetected") {
      expect(event.kind).toBe("rate_limit");
      expect(event.resetAt).toBe("2026-05-21T02:00:00.000Z");
    }
  });

  it("UsageLimitError → RateLimitDetected with kind=usage_limit", async () => {
    const { impl, layer } = makeFakeBackend();
    impl.failNextResumeWithRateLimit({ kind: "usage_limit" });

    const event = await Effect.runPromise(
      adaptAgentResume(
        sessionId,
        "prompt",
        { provider: "claude-code" as const, model: "m", effort: "low", cwd: "/", security },
        base,
      ).pipe(Effect.provide(layer)),
    );

    expect(event.type).toBe("RateLimitDetected");
    if (event.type === "RateLimitDetected") {
      expect(event.kind).toBe("usage_limit");
    }
  });

  it("AgentInvocationError bubbles", async () => {
    const { layer } = makeFakeBackend();

    const result = await Effect.runPromise(
      Effect.result(
        adaptAgentResume(
          sessionId,
          "prompt",
          { provider: "claude-code" as const, model: "m", effort: "low", cwd: "/", security },
          base,
        ).pipe(Effect.provide(layer)),
      ),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(AgentInvocationError);
    }
  });
});

// ─── adaptGateRun ─────────────────────────────────────────────────────────────

describe("adaptGateRun", () => {
  const gateSteps = [
    { command: "pnpm typecheck", surface: "local", firing: "every-phase", output: "log" },
  ] as const;
  const cwd = worktreePath as string;
  const logPath = `${phaseFolderPath}/checks-attempt-01.log`;
  // A made-up gate request.
  const gateRequest = '{\n  "phase": "phase-01"\n}';

  it("all gates pass → GatePassed", async () => {
    const fakeShell = makeFakeShell();
    const fakeFs = makeFakeFileSystem();
    const layer = Layer.mergeAll(fakeShell.layer, fakeFs.layer);

    const event = await Effect.runPromise(
      adaptGateRun(gateSteps, cwd, logPath, gateRequest, 1, base).pipe(Effect.provide(layer)),
    );

    expect(event.type).toBe("GatePassed");
    if (event.type === "GatePassed") {
      expect(event.attempt).toBe(1);
      expect(event.eventId).toBe("evt-1");
    }
  });

  it("gate fails → GateFailed with command/exitCode/logPath", async () => {
    const fakeShell = makeFakeShell();
    const fakeFs = makeFakeFileSystem();
    fakeShell.impl.setDefaultResponse({ exitCode: 1, stdout: "", stderr: "type error" });
    const layer = Layer.mergeAll(fakeShell.layer, fakeFs.layer);

    const event = await Effect.runPromise(
      adaptGateRun(gateSteps, cwd, logPath, gateRequest, 2, base).pipe(Effect.provide(layer)),
    );

    expect(event.type).toBe("GateFailed");
    if (event.type === "GateFailed" && event.failedStep !== "protected-paths") {
      expect(event.command).toBe("pnpm typecheck");
      expect(event.exitCode).toBe(1);
      expect(event.logPath).toBe(logPath);
      expect(event.attempt).toBe(2);
    }
  });

  it("passes the gate request to a declaring step and saves it beside the log", async () => {
    const fakeShell = makeFakeShell();
    const fakeFs = makeFakeFileSystem();
    const layer = Layer.mergeAll(fakeShell.layer, fakeFs.layer);
    const declaring = [{ ...gateSteps[0], input: "gate-request" }] as const;

    const event = await Effect.runPromise(
      adaptGateRun(declaring, cwd, logPath, gateRequest, 1, base).pipe(Effect.provide(layer)),
    );

    expect(event.type).toBe("GatePassed");
    expect(fakeShell.impl.calls[0]?.stdin).toBe(gateRequest);
    expect(fakeFs.impl.getFile(`${phaseFolderPath}/checks-attempt-01.request.json`)).toBe(
      gateRequest,
    );
  });
});

// ─── adaptCommit ──────────────────────────────────────────────────────────────

describe("adaptCommit", () => {
  const commitOpts: CommitPhaseOptions = {
    phase: {
      id: phaseId,
      title: "Phase 01",
      model: "claude-sonnet-4-6",
      effort: "low",
      // No planned file changes: a clean worktree is the resumable no-changes pause.
      plannedFilesToCreate: [],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
      commit: { subject: "feat: phase-01", body: "Phase 01 work" },
    } as never,
    worktreePath,
    phaseFolderPath,
    runId: runId as string,
    shortName: "my-run",
    sessionId: "sess-abc" as never,
    gateLogPath: `${phaseFolderPath}/checks-attempt-01.log`,
    repoRoot: runPath,
    runPath,
  };

  it("changes present → CommitCreated with hash", async () => {
    const fakeGit = makeFakeGit();
    const fakeShell = makeFakeShell();
    const fakeFs = makeFakeFileSystem();

    // worktreeIsClean returns false → changes present
    fakeGit.impl.enqueueWorktreeIsClean(worktreePath as string, false);
    fakeGit.impl.setHeadCommit("deadbeef");
    fakeFs.impl.setFile(`${phaseFolderPath}/status.json`, phaseStatusSeed);
    fakeFs.impl.setFile(`${runPath}/run-status.json`, runStatusSeed);

    const layer = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeFs.layer,
      NoopSystemTelemetryLayer,
    );

    const event = await Effect.runPromise(
      adaptCommit(commitOpts, base).pipe(Effect.provide(layer)),
    );

    expect(event?.type).toBe("CommitCreated");
    if (event?.type === "CommitCreated") {
      expect(event.hash).toBe("deadbeef");
    }
  });

  it("no changes (worktree clean) → throws PhaseHadNoChangesError and transitions run to interrupted/skipped", async () => {
    const fakeGit = makeFakeGit();
    const fakeShell = makeFakeShell();
    const fakeFs = makeFakeFileSystem();

    fakeGit.impl.enqueueWorktreeIsClean(worktreePath as string, true);
    fakeFs.impl.setFile(`${phaseFolderPath}/status.json`, phaseStatusSeed);
    fakeFs.impl.setFile(`${runPath}/run-status.json`, runStatusSeed);

    const layer = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeFs.layer,
      NoopSystemTelemetryLayer,
    );

    const result = await Effect.runPromise(
      Effect.result(adaptCommit(commitOpts, base).pipe(Effect.provide(layer))),
    );

    // Should fail with PhaseHadNoChangesError
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(PhaseHadNoChangesError);
      const err = result.failure as PhaseHadNoChangesError;
      expect(err.phaseId).toBe("phase-01");
    }

    // Run state should have transitioned to interrupted, phase to skipped
    const runStatus = JSON.parse(fakeFs.impl.getFile(`${runPath}/run-status.json`)!) as {
      state: string;
      stoppedReason?: string;
    };
    expect(runStatus.state).toBe("interrupted");
    expect(runStatus.stoppedReason).toBe("no_changes");

    const phaseStatus = JSON.parse(fakeFs.impl.getFile(`${phaseFolderPath}/status.json`)!) as {
      state: string;
    };
    expect(phaseStatus.state).toBe("skipped");

    // resume-instructions.md should be written
    const resumeInstructions = fakeFs.impl.getFile(`${runPath}/resume-instructions.md`);
    expect(resumeInstructions).toBeTruthy();
    expect(resumeInstructions).toContain("No changes");
  });

  it("no changes with planned file changes → throws PhaseMadeNoPlannedChangesError and fails the run and the phase", async () => {
    const fakeGit = makeFakeGit();
    const fakeShell = makeFakeShell();
    const fakeFs = makeFakeFileSystem();

    fakeGit.impl.enqueueWorktreeIsClean(worktreePath, true);
    fakeFs.impl.setFile(`${phaseFolderPath}/status.json`, phaseStatusSeed);
    fakeFs.impl.setFile(`${runPath}/run-status.json`, runStatusSeed);

    const layer = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeFs.layer,
      NoopSystemTelemetryLayer,
    );
    const planned: CommitPhaseOptions = {
      ...commitOpts,
      phase: {
        ...commitOpts.phase,
        plannedFilesToCreate: ["src/b.ts", "src/a.ts"],
        plannedFilesToEdit: ["src/a.ts", "src/c.ts"],
        optionalFilesToEdit: ["src/d.ts"],
      },
    };

    const result = await Effect.runPromise(
      Effect.result(adaptCommit(planned, base).pipe(Effect.provide(layer))),
    );

    if (Result.isSuccess(result)) throw new Error("expected the commit to fail");
    expect(result.failure).toBeInstanceOf(PhaseMadeNoPlannedChangesError);
    // Files to create, then to edit, deduplicated in plan order; never the optional ones.
    expect(result.failure).toMatchObject({
      phaseId: "phase-01",
      plannedFiles: ["src/b.ts", "src/a.ts", "src/c.ts"],
    });

    const runStatus: unknown = JSON.parse(fakeFs.impl.getFile(`${runPath}/run-status.json`) ?? "");
    expect(runStatus).toMatchObject({ state: "failed", stoppedReason: "planned_no_changes" });
    const phaseStatus: unknown = JSON.parse(
      fakeFs.impl.getFile(`${phaseFolderPath}/status.json`) ?? "",
    );
    expect(phaseStatus).toMatchObject({ state: "failed" });

    const resumeInstructions = fakeFs.impl.getFile(`${runPath}/resume-instructions.md`);
    expect(resumeInstructions).toContain("planned file changes and made none");
    expect(resumeInstructions).toContain("src/c.ts");
    expect(resumeInstructions).not.toContain("src/d.ts");
  });
});

// ─── adaptCleanup ─────────────────────────────────────────────────────────────

describe("adaptCleanup", () => {
  const baseCleanupOpts: CleanupPhaseOptions = {
    worktreePath,
    phaseFolderPath,
    cleanupCommands: [],
    repoRoot: runPath,
    isFinalPhase: false,
    runPath,
    shortName: "my-run",
    phaseId: phaseId as string,
  };

  // Cleanup transitions phase committed → cleaning_up → cleaned_up via dispatch.
  const committedPhaseSeed = JSON.stringify(
    phaseStatusFile({
      phaseId: "phase-01",
      phaseIndex: 0,
      model: "claude-sonnet-4-6",
      effort: "low",
      state: "committed",
      branchName: "ai/my-run--phase-01",
      base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      commitHash: "deadbeef",
      createdAt: "2026-05-21T00:00:00.000Z",
      updatedAt: "2026-05-21T00:00:00.000Z",
    }),
  );

  it("non-final phase, clean worktree → CleanupCompleted", async () => {
    const fakeGit = makeFakeGit();
    const fakeShell = makeFakeShell();
    const fakeFs = makeFakeFileSystem();

    fakeGit.impl.enqueueWorktreeIsClean(worktreePath as string, true);
    fakeFs.impl.setFile(`${phaseFolderPath}/status.json`, committedPhaseSeed);
    fakeFs.impl.setFile(`${runPath}/run-status.json`, runStatusSeed);

    const layer = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeFs.layer,
      NoopSystemTelemetryLayer,
    );

    const event = await Effect.runPromise(
      adaptCleanup(baseCleanupOpts, base).pipe(Effect.provide(layer)),
    );

    expect(event?.type).toBe("CleanupCompleted");
    expect(event?.eventId).toBe("evt-1");
  });

  it("isFinalPhase=true → null without calling cleanupPhase", async () => {
    const fakeGit = makeFakeGit();
    const fakeShell = makeFakeShell();
    const fakeFs = makeFakeFileSystem();

    const layer = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeFs.layer,
      NoopSystemTelemetryLayer,
    );

    const event = await Effect.runPromise(
      adaptCleanup({ ...baseCleanupOpts, isFinalPhase: true }, base).pipe(Effect.provide(layer)),
    );

    expect(event).toBeNull();
    // No git or shell calls made
    expect(fakeGit.impl.calls).toHaveLength(0);
  });
});

// ─── adaptWorktreeCreate ──────────────────────────────────────────────────────

describe("adaptWorktreeCreate", () => {
  it("success → WorktreeCreated with path", async () => {
    const { layer: gitLayer } = makeFakeGit();
    const layer = Layer.merge(gitLayer, NoopSystemTelemetryLayer);
    const branch = "my-run/phase-01" as BranchName;
    const repoRoot = "/repos/myproject";

    const event = await Effect.runPromise(
      adaptWorktreeCreate(branch, worktreePath, repoRoot, base).pipe(Effect.provide(layer)),
    );

    expect(event.type).toBe("WorktreeCreated");
    if (event.type === "WorktreeCreated") {
      expect(event.path).toBe(worktreePath);
      expect(event.eventId).toBe("evt-1");
    }
  });
});
