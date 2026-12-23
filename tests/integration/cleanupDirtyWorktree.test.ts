import { Effect, Layer, Result } from "effect";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanupPhase } from "../../src/app/cleanup.js";
import { executePlan } from "../../src/app/executePlan.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import {
  decodeClaudeSessionId,
  decodeShortName,
  decodeWorktreePath,
} from "../../src/domain/branded.js";
import { CleanupPausedError } from "../../src/domain/errors.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { makeNodeGitLayer } from "../../src/infra/git.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { inspectResumeOnDisk } from "../helpers/inspectResume.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { processOutput } from "../helpers/processOutput.js";
import { RECORDED_RUN, runStatusFile } from "../helpers/runStatusFixture.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { testHome } from "../helpers/testHome.js";
import { initTestRepo } from "../helpers/testRepo.js";

const DELETED = "src/app/codeReview.ts-E";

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

function git(cwd: string, args: readonly string[]): string {
  return boundedOutput("git", [...args], { boundMs: GIT_BOUND_MS, cwd });
}

describe("cleanup of a worktree left dirty after the phase commit (real git)", () => {
  let restoreGit: () => void;
  let root: string;

  beforeEach(() => {
    restoreGit = isolateGit();
    root = realpathSync(mkdtempSync(join(tmpdir(), "phax-cleanup-dirty-")));
  });

  afterEach(() => {
    removeTempDir(root);
    restoreGit();
  });

  // ac-cleanup-dirty-paths, ac-cleanup-recovery
  it.fails("names each dirty path with its kind and a restore that lets cleanup complete", async () => {
    const repo = join(root, "repo");
    initTestRepo(repo, { initialBranch: "main" });
    writeFileSync(join(repo, "README.md"), "x\n");
    git(repo, ["add", "-A"]);
    git(repo, ["commit", "-q", "-m", "init"]);

    const worktree = join(root, "wt", "phase-01");
    mkdirSync(dirname(worktree), { recursive: true });
    git(repo, ["worktree", "add", "-q", "-b", "ai/run--phase-01", worktree]);
    mkdirSync(join(worktree, "src", "app"), { recursive: true });
    writeFileSync(join(worktree, DELETED), "backup\n");
    writeFileSync(join(worktree, "keep.txt"), "keep\n");
    git(worktree, ["add", "-A"]);
    git(worktree, ["commit", "-q", "-m", "phase commit"]);

    // The dirt left after the phase commit.
    rmSync(join(worktree, DELETED));
    writeFileSync(join(worktree, "notes.txt"), "scratch\n");

    const runPath = join(root, "runs", "my-run");
    const phaseFolderPath = join(runPath, "phase-01");
    mkdirSync(phaseFolderPath, { recursive: true });
    const now = new Date().toISOString();
    writeFileSync(
      join(runPath, "run-status.json"),
      JSON.stringify(
        runStatusFile({
          namespace: "test-project",
          shortName: "my-run",
          runId: "run-1",
          state: "running",
          createdAt: now,
          updatedAt: now,
          phasesCount: 2,
          currentPhaseIndex: 0,
          gateProfileId: "full",
        }),
      ),
    );
    writeFileSync(
      join(phaseFolderPath, "status.json"),
      JSON.stringify(
        phaseStatusFile({
          phaseId: "phase-01",
          phaseIndex: 0,
          state: "committed",
          model: "claude-sonnet-4-6",
          effort: "low",
          createdAt: now,
          updatedAt: now,
          branchName: "ai/run--phase-01",
          base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
          worktreePath: worktree,
          claudeSessionId: "sess-01",
          commitHash: git(worktree, ["rev-parse", "HEAD"]).trim(),
        }),
      ),
    );

    const layers = Layer.mergeAll(
      makeNodeGitLayer(),
      makeFakeShell().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );
    const cleanup = () =>
      Effect.runPromise(
        Effect.result(
          cleanupPhase({
            worktreePath: Result.getOrThrow(decodeWorktreePath(worktree)),
            phaseFolderPath,
            cleanupCommands: [],
            repoRoot: repo,
            isFinalPhase: false,
            runPath,
            shortName: "my-run",
            phaseId: "phase-01",
          }).pipe(Effect.provide(layers)),
        ),
      );

    const first = await cleanup();
    expect(Result.isFailure(first)).toBe(true);
    if (!Result.isFailure(first)) return;
    const message = first.failure.message;
    const lines = message.split("\n");
    expect(message).toContain(worktree);
    expect(lines.some((l) => l.includes("deleted:") && l.includes(DELETED))).toBe(true);
    expect(lines.some((l) => l.includes("untracked:") && l.includes("notes.txt"))).toBe(true);
    const restore = lines.map((l) => l.trim()).filter((l) => l.startsWith("git -C"));
    expect(restore.length).toBeGreaterThan(0);
    for (const l of restore) expect(l).toContain(worktree);
    expect(lines.some((l) => l.trim() === "phax resume my-run --yes")).toBe(true);
    expect(message).not.toContain("stash");
    expect(message).not.toContain("commit or");

    // ac-cleanup-recovery: run the help's git lines, then cleanup completes.
    for (const l of restore) {
      boundedOutput("sh", ["-c", l], { boundMs: GIT_BOUND_MS });
    }
    const second = await cleanup();
    expect(Result.isSuccess(second)).toBe(true);
  });
});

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
    {
      id: "phase-02",
      title: "Second Phase",
      model: "claude-sonnet-4-6",
      effort: "low" as const,
      planMarkdownAnchor: "#phase-02-second",
      plannedFilesToCreate: [] as const,
      plannedFilesToEdit: [] as const,
      optionalFilesToEdit: [] as const,
      commit: { subject: "ai(phase-02): do more", body: "Does more." },
    },
  ],
} as const;

function makeConfig(stateRoot: string): ResolvedConfig {
  return {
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
      commands: { setup: ["true"] },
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

async function seedCleanupFailedRun(opts: {
  runPath: string;
  runId: string;
  worktreePath: string;
}): Promise<void> {
  const now = new Date().toISOString();
  await writeFile(
    join(opts.runPath, "run-status.json"),
    JSON.stringify(
      runStatusFile({
        namespace: "test-project",
        shortName: "my-run",
        runId: opts.runId,
        state: "interrupted",
        createdAt: now,
        updatedAt: now,
        phasesCount: 2,
        currentPhaseIndex: 0,
        gateProfileId: "full",
        stoppedReason: "cleanup_failed",
        lastError: "the worktree has uncommitted changes, so cleanup cannot run",
      }),
    ),
  );
  const phaseFolder = join(opts.runPath, "phase-01");
  await mkdir(phaseFolder, { recursive: true });
  await writeFile(
    join(phaseFolder, "status.json"),
    JSON.stringify(
      phaseStatusFile({
        phaseId: "phase-01",
        phaseIndex: 0,
        state: "cleaning_up",
        model: "claude-sonnet-4-6",
        effort: "low",
        createdAt: now,
        updatedAt: now,
        branchName: "ai/my-run--phase-01",
        base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
        worktreePath: opts.worktreePath,
        claudeSessionId: "sess-01-original",
        commitHash: "abc123deadbeef",
      }),
    ),
  );
  await writeFile(
    join(phaseFolder, "agent-binding.json"),
    JSON.stringify({
      version: 1,
      shortName: "my-run",
      runId: opts.runId,
      phaseId: "phase-01",
      phaseIndex: 0,
      phaseName: "First Phase",
      provider: "claude-code",
      adapter: "claude",
      model: "claude-sonnet-4-6",
      effort: "low",
      sessionId: "sess-01-original",
      sessionHandle: null,
      worktreePath: opts.worktreePath,
      cwd: opts.worktreePath,
      launchedAt: now,
      status: "running",
    }),
  );
  await writeFile(join(phaseFolder, "phase-handoff.md"), HANDOFF_CONTENT);
  await writeFile(
    join(phaseFolder, "file-reconciliation.json"),
    JSON.stringify({
      phaseId: "phase-01",
      createdAsPlanned: [],
      editedAsPlanned: [],
      missingPlannedCreate: [],
      missingPlannedEdit: [],
      createdButPlannedEdit: [],
      editedButPlannedCreate: [],
      unplannedCreated: [],
      unplannedEdited: [],
      optionalTouched: [],
      deletions: [],
      renames: [],
      hasDeviations: false,
    }),
  );
  await writeFile(
    join(phaseFolder, "file-reconciliation.md"),
    "# File reconciliation\n\nNo deviations.\n",
  );
}

describe("resume instructions of a cleanup stopped on a dirty worktree", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-test-"));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  // ac-cleanup-dirty-paths (resume-instructions.md), ac-cleanup-recovery (resume starts phase-02)
  it.fails("names each path in resume-instructions.md, then completes cleanup and starts phase-02", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
    ).plan;
    const config = makeConfig(stateRoot);

    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(
          Layer.mergeAll(
            makeFakeGit().layer,
            makeFakeShell().layer,
            makeFakeBackend().layer,
            NodeFileSystemLayer,
            NoopSystemTelemetryLayer,
          ),
        ),
      ),
    );

    const wt1 = join(stateRoot, "worktrees", "test-project.my-run", "phase-01");
    const wt2 = join(stateRoot, "worktrees", "test-project.my-run", "phase-02");
    await seedCleanupFailedRun({ runPath, runId, worktreePath: wt1 });
    await mkdir(join(wt1, ".phax-context"), { recursive: true });
    await mkdir(join(wt2, ".phax-context"), { recursive: true });

    const fakeGit = makeFakeGit();
    fakeGit.impl.enqueueWorktreeIsClean(wt1, false);
    fakeGit.impl.repoStatus = [
      { status: " D", path: DELETED },
      { status: "??", path: "notes.txt" },
    ];

    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeShell.impl.setResponse("git rev-parse HEAD", {
      exitCode: 0,
      stdout: "deadbeef01020304\n",
      stderr: "",
    });
    fakeShell.impl.setResponse("git diff HEAD^ HEAD", { exitCode: 0, stdout: "", stderr: "" });

    const fakeBackend = makeFakeBackend();
    fakeBackend.impl.setAutoHandoffContent(HANDOFF_CONTENT);
    fakeBackend.impl.addRunResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId("sess-02")),
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addResumeResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId("sess-02-handoff")),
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

    const resume = async () => {
      const decision = Result.getOrThrow(
        await inspectResumeOnDisk("test-project", shortName, stateRoot),
      );
      return Effect.runPromise(
        Effect.result(
          executePlan({
            phaxVersion: "0.0.0-test",
            output: processOutput,
            cleared: await clearedPlan({
              plan,
              config,
              namespace: "test-project",
              gateProfileId: "full",
              startIndex: decision.nextPhaseIndex,
            }),
            shortName,
            branch: plan.run.branch,
            namespace: "test-project",
            config,
            home: testHome(config.stateRoot),
            runPath,
            runId,
          }).pipe(Effect.provide(layers)),
        ),
      );
    };

    const first = await resume();
    expect(Result.isFailure(first)).toBe(true);
    if (Result.isFailure(first)) expect(first.failure).toBeInstanceOf(CleanupPausedError);

    const instructions = await readFile(join(runPath, "resume-instructions.md"), "utf8");
    const lines = instructions.split("\n");
    expect(instructions).toContain(wt1);
    expect(lines.some((l) => l.includes("deleted:") && l.includes(DELETED))).toBe(true);
    expect(lines.some((l) => l.includes("untracked:") && l.includes("notes.txt"))).toBe(true);
    expect(lines.some((l) => l.trim().startsWith("git -C"))).toBe(true);
    expect(instructions).toContain("phax resume my-run --yes");
    expect(instructions).not.toContain("stash");

    // The operator restores the worktree; the next resume goes on.
    fakeGit.impl.repoStatus = [];
    fakeGit.impl.enqueueWorktreeIsClean(wt1, true);
    fakeGit.impl.enqueueWorktreeIsClean(wt2, false, true);
    const second = await resume();
    if (Result.isFailure(second)) console.error("FAILED:", second.failure);
    expect(Result.isSuccess(second)).toBe(true);
    expect(fakeBackend.impl.runCalls).toHaveLength(1);
    expect(fakeBackend.impl.runCalls[0]?.options.phaseFolderPath).toContain("phase-02");
  });
});
