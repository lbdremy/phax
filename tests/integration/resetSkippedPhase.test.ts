import { Effect, Layer, Result, Schema } from "effect";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetPhase } from "../../src/app/resetPhase.js";
import { inspectResumeOfRun } from "../../src/app/resume.js";
import {
  decodeBranchName,
  decodeShortName,
  type ShortName,
  type WorktreePath,
} from "../../src/domain/branded.js";
import type { RunReviewInfo } from "../../src/domain/runReviewInfo.js";
import { FakeGitImpl } from "../../src/infra/fakes/git.js";
import { makeFakeLock } from "../../src/infra/fakes/lock.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { Git, type GitError } from "../../src/ports/git.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import {
  PhaseStatusFileSchema,
  RunStatusFileSchema,
  type PhaseStatus,
} from "../../src/schemas/status.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { runStatusFile } from "../helpers/runStatusFixture.js";

const SHORT_NAME = "my-run";
const NAMESPACE = "test-project";
const NOW = "2026-06-12T00:00:00.000Z";
const PHASE_IDS = ["phase-01", "phase-02", "phase-03"] as const;

function shortName(): ShortName {
  return Result.getOrThrow(decodeShortName(SHORT_NAME));
}

/** The fake git, except that removing a worktree deletes its folder, as `git worktree remove` does. */
class WorktreeRemovingGit extends FakeGitImpl {
  override removeWorktree(
    path: WorktreePath,
    force: boolean,
    repo: string,
  ): Effect.Effect<void, GitError> {
    return super
      .removeWorktree(path, force, repo)
      .pipe(Effect.andThen(Effect.promise(() => rm(path, { recursive: true, force: true }))));
  }
}

/**
 * A run `phax` left interrupted: each phase in the state given, at its own
 * folder. A phase that has left pending records its worktree, and the
 * worktree of a phase that is not cleaned up exists on disk.
 */
async function seedRun(
  stateRoot: string,
  opts: {
    runState: "interrupted" | "failed";
    stoppedReason: string;
    states: readonly [PhaseStatus["state"], PhaseStatus["state"], PhaseStatus["state"]];
  },
): Promise<{ runPath: string }> {
  const runPath = join(stateRoot, "runs", `${NAMESPACE}.${SHORT_NAME}`);
  await mkdir(runPath, { recursive: true });
  await writeFile(
    join(runPath, "run-status.json"),
    JSON.stringify(
      runStatusFile({
        namespace: NAMESPACE,
        shortName: SHORT_NAME,
        runId: `${SHORT_NAME}-2026-06-12`,
        state: opts.runState,
        createdAt: NOW,
        updatedAt: NOW,
        phasesCount: PHASE_IDS.length,
        gateProfileId: "full",
        stoppedReason: opts.stoppedReason,
      }),
    ),
  );
  for (const [index, id] of PHASE_IDS.entries()) {
    const state = opts.states[index];
    if (state === undefined) throw new Error(`no state seeded for ${id}`);
    const status: Record<string, unknown> = phaseStatusFile({
      phaseId: id,
      phaseIndex: index,
      state,
      model: "claude-sonnet-4-6",
      effort: "low",
      branchName: `ai/${SHORT_NAME}--${id}`,
      base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      createdAt: NOW,
      updatedAt: NOW,
    });
    if (state !== "pending") {
      const worktreePath = join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, id);
      status["worktreePath"] = worktreePath;
      if (state !== "cleaned_up") await mkdir(worktreePath, { recursive: true });
    }
    if (state === "cleaned_up") status["commitHash"] = `${index + 1}`.repeat(40);
    await mkdir(join(runPath, id), { recursive: true });
    await writeFile(join(runPath, id, "status.json"), JSON.stringify(status));
  }
  return { runPath };
}

function reset(stateRoot: string, phaseId: string) {
  const layers = Layer.mergeAll(
    Layer.succeed(Git, new WorktreeRemovingGit()),
    makeFakeShell().layer,
    makeFakeLock().layer,
    NodeFileSystemLayer,
    NoopSystemTelemetryLayer,
  );
  return Effect.runPromise(
    Effect.result(
      resetPhase({
        shortName: shortName(),
        namespace: NAMESPACE,
        phaseId,
        stateRoot,
        repoRoot: stateRoot,
      }).pipe(Effect.provide(layers)),
    ),
  );
}

async function readStatus(runPath: string, phaseId: string): Promise<PhaseStatus> {
  return Schema.decodeUnknownSync(PhaseStatusFileSchema)(
    JSON.parse(await readFile(join(runPath, phaseId, "status.json"), "utf8")),
  );
}

/** The decision `phax resume` makes, from the run's statuses and worktrees on disk. */
async function resumeDecision(stateRoot: string, runPath: string) {
  const phaseStatuses = await Promise.all(PHASE_IDS.map((id) => readStatus(runPath, id)));
  const runStatus = Schema.decodeUnknownSync(RunStatusFileSchema)(
    JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8")),
  );
  const info: RunReviewInfo = {
    namespace: NAMESPACE,
    shortName: SHORT_NAME,
    runId: `${SHORT_NAME}-2026-06-12`,
    runState: runStatus.state,
    branch: `ai/${SHORT_NAME}`,
    runTitle: undefined,
    finalPhaseBranch: Result.getOrThrow(decodeBranchName(`ai/${SHORT_NAME}--phase-03`)),
    stateRoot,
    runPath,
    finalPhaseId: "phase-03",
    finalPhaseTitle: "phase-03",
    worktreePath: join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, "phase-03"),
    claudeSessionId: undefined,
    gateProfileId: "full",
    phaseStatuses,
    planPhases: PHASE_IDS.map((id) => ({ id, title: id })),
    updatedAt: NOW,
    stoppedReason: runStatus.stoppedReason,
    lastError: undefined,
  };
  const inspection = await Effect.runPromise(
    inspectResumeOfRun(info, { selection: "none" }).pipe(Effect.provide(NodeFileSystemLayer)),
  );
  return inspection.decision;
}

describe("resetPhase takes a skipped phase", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-reset-skipped-"));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  // ac-reset-skipped
  it("returns a skipped phase to pending, and the next resume restarts there without a skip", async () => {
    const { runPath } = await seedRun(stateRoot, {
      runState: "interrupted",
      stoppedReason: "no_changes",
      states: ["cleaned_up", "skipped", "pending"],
    });

    const result = await reset(stateRoot, "phase-02");

    if (Result.isFailure(result)) {
      throw new Error(`expected the reset to succeed, got: ${result.failure.message}`);
    }
    const phase02 = await readStatus(runPath, "phase-02");
    expect(phase02.state).toBe("pending");
    expect(phase02.worktreePath).toBeUndefined();
    // The reset removed the worktree the skipped attempt left.
    expect(existsSync(join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, "phase-02"))).toBe(
      false,
    );

    const decision = await resumeDecision(stateRoot, runPath);
    if (Result.isFailure(decision)) {
      throw new Error(`expected a resume decision, got: ${decision.failure.message}`);
    }
    expect(decision.success.nextPhaseId).toBe("phase-02");
    expect(decision.success.skippedPhaseIds).toEqual([]);
    expect(decision.success.worktreePath).toBeUndefined();
  });

  // ac-reset-skipped-later-started
  it("refuses a skipped phase under a later gates_exhausted phase, naming it and its reset", async () => {
    const { runPath } = await seedRun(stateRoot, {
      runState: "interrupted",
      stoppedReason: "gates_exhausted",
      states: ["cleaned_up", "skipped", "gates_exhausted"],
    });

    const result = await reset(stateRoot, "phase-02");

    if (Result.isSuccess(result)) throw new Error("expected the reset to be refused");
    expect(result.failure.message).toContain("`phase-03`");
    expect(result.failure.message).toContain("gates_exhausted");
    expect(result.failure.message).toContain(`phax reset-phase ${SHORT_NAME} phase-03 --yes`);
    expect((await readStatus(runPath, "phase-02")).state).toBe("skipped");
  });
});
