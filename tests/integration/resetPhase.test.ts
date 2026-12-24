import { Effect, Result, Layer } from "effect";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ResetPhaseError, previewResetPhase, resetPhase } from "../../src/app/resetPhase.js";
import { decodeShortName, type ShortName } from "../../src/domain/branded.js";
import { LockConflictError } from "../../src/domain/errors.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeLock } from "../../src/infra/fakes/lock.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { withSchemaUrl } from "../../src/schemas/persisted.js";
import type { PhaxPlan } from "../../src/schemas/phaxPlan.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { runStatusFile } from "../helpers/runStatusFixture.js";
import type { PhaseStatus } from "../../src/schemas/status.js";

const SHORT_NAME = "my-run";
const NAMESPACE = "test-project";

function nowIso(): string {
  return "2026-06-12T00:00:00.000Z";
}

async function seedRun(
  stateRoot: string,
  opts: {
    runState: "failed" | "running" | "interrupted" | "awaiting_review";
    lastError?: string;
    stoppedReason?: string;
    phases: ReadonlyArray<{
      id: string;
      index: number;
      state: PhaseStatus["state"];
      /** The phase is a declared interactive one; at `awaiting_review` it is waiting at its stop. */
      interactive?: boolean;
      worktreePath?: string;
      branchName: string;
      commitHash?: string;
    }>;
  },
): Promise<{ runPath: string }> {
  const runPath = join(stateRoot, "runs", `${NAMESPACE}.${SHORT_NAME}`);
  await mkdir(runPath, { recursive: true });
  // A run this phax started: its run status is written at the current stamp.
  await writeFile(
    join(runPath, "run-status.json"),
    JSON.stringify(
      runStatusFile({
        namespace: "test-project",
        shortName: SHORT_NAME,
        runId: `${SHORT_NAME}-2026-06-12`,
        state: opts.runState,
        createdAt: nowIso(),
        updatedAt: nowIso(),
        phasesCount: opts.phases.length,
        gateProfileId: "full",
        ...(opts.lastError !== undefined ? { lastError: opts.lastError } : {}),
        ...(opts.stoppedReason !== undefined ? { stoppedReason: opts.stoppedReason } : {}),
      }),
    ),
  );

  for (const phase of opts.phases) {
    const phaseFolderPath = join(runPath, phase.id);
    await mkdir(phaseFolderPath, { recursive: true });
    const status: Record<string, unknown> = phaseStatusFile({
      phaseId: phase.id,
      phaseIndex: phase.index,
      state: phase.state,
      model: "claude-sonnet-4-6",
      effort: "low",
      branchName: phase.branchName,
      base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      createdAt: nowIso(),
      updatedAt: nowIso(),
      ...(phase.interactive === true
        ? {
            mode: "interactive" as const,
            stop:
              phase.state === "awaiting_review"
                ? ({ cause: "declared", status: "waiting" } as const)
                : null,
          }
        : {}),
    });
    if (phase.worktreePath !== undefined) status["worktreePath"] = phase.worktreePath;
    if (phase.commitHash !== undefined) status["commitHash"] = phase.commitHash;
    await writeFile(join(phaseFolderPath, "status.json"), JSON.stringify(status));
  }

  return { runPath };
}

/** A made-up phase of a current `phax-plan.json`. */
function planPhase(id: string, acceptance: PhaxPlan["phases"][number]["acceptance"]) {
  return {
    id,
    title: `Made-up ${id}`,
    model: "claude-opus-5-5",
    effort: "high" as const,
    planMarkdownAnchor: `#${id}`,
    plannedFilesToCreate: [],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    mode: "headless" as const,
    acceptance,
    testLines: [],
    commit: { subject: `feat: ${id}`, body: "Made up." },
  };
}

/** Every name under the run folder, with the text of its JSON files. */
async function snapshot(runPath: string) {
  const names = (await readdir(runPath, { recursive: true })).toSorted();
  return Promise.all(
    names.map(async (name) => {
      const path = join(runPath, name);
      return [name, existsSync(path) && name.endsWith(".json") ? await readFile(path, "utf8") : ""];
    }),
  );
}

function shortName(): ShortName {
  return Result.getOrThrow(decodeShortName(SHORT_NAME));
}

// A fake Git whose stopped worktree holds a modified, an added and a deleted file.
function stopLayers(stopped: string) {
  const fakeGit = makeFakeGit();
  fakeGit.impl.addExistingBranch("ai/my-run--phase-03");
  fakeGit.impl.headTrees.set(stopped, "a".repeat(40));
  fakeGit.impl.enqueueSnapshots(stopped, "b".repeat(40));
  fakeGit.impl.setTreeChanges("a".repeat(40), "b".repeat(40), [
    { status: "M", path: "src/invoiceRow.ts" },
    { status: "A", path: "src/creditNote.ts" },
    { status: "D", path: "docs/notes.md" },
  ]);
  return {
    fakeGit,
    layers: Layer.mergeAll(
      fakeGit.layer,
      makeFakeShell().layer,
      makeFakeLock().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    ),
  };
}

describe("resetPhase", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-reset-"));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("archives the phase folder, removes the worktree, deletes the branch, and flips the run to interrupted", async () => {
    const worktreePath = join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, "phase-02");
    const branchName = "ai/my-run--phase-02";
    const { runPath } = await seedRun(stateRoot, {
      runState: "failed",
      lastError: "agent invocation crashed",
      phases: [
        {
          id: "phase-01",
          index: 0,
          state: "committed",
          worktreePath: join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, "phase-01"),
          branchName: "ai/my-run--phase-01",
          commitHash: "aabbccdd",
        },
        {
          id: "phase-02",
          index: 1,
          state: "gates_exhausted",
          worktreePath,
          branchName,
        },
      ],
    });

    const fakeGit = makeFakeGit();
    fakeGit.impl.addExistingBranch(branchName);
    const layers = Layer.mergeAll(
      fakeGit.layer,
      makeFakeShell().layer,
      makeFakeLock().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const result = await Effect.runPromise(
      Effect.result(
        resetPhase({
          shortName: shortName(),
          namespace: NAMESPACE,
          stateRoot,
          repoRoot: stateRoot,
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result)) throw new Error("unreachable");
    const value = result.success;
    expect(value.phaseId).toBe("phase-02");
    expect(value.worktreeRemoved).toBe(true);
    expect(value.branchDeleted).toBe(true);
    expect(value.archivedPath).toBeDefined();

    // Original phase folder is gone; archived folder is present.
    expect(existsSync(join(runPath, "phase-02"))).toBe(false);
    const entries = await readdir(runPath);
    const archived = entries.find((e) => e.startsWith("phase-02.reset-"));
    expect(archived).toBeDefined();
    expect(value.archivedPath).toBe(join(runPath, archived!));

    // Git fake recorded the worktree removal and branch deletion.
    expect(
      fakeGit.impl.calls.some(
        (c) => c.method === "removeWorktree" && c.path === worktreePath && c.force === true,
      ),
    ).toBe(true);
    expect(
      fakeGit.impl.deletedBranches.some((b) => b.name === branchName && b.force === true),
    ).toBe(true);

    // Run is now interrupted with stoppedReason=phase_reset and no lastError.
    const runStatus = JSON.parse(
      await readFile(join(runPath, "run-status.json"), "utf8"),
    ) as Record<string, unknown>;
    expect(runStatus["state"]).toBe("interrupted");
    expect(runStatus["stoppedReason"]).toBe("phase_reset");
    expect(runStatus["lastError"]).toBeUndefined();
  });

  it("resets a phase paused by a gate refusal and records stoppedReason phase_reset", async () => {
    const worktreePath = join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, "phase-01");
    const branchName = "ai/my-run--phase-01";
    const { runPath } = await seedRun(stateRoot, {
      runState: "interrupted",
      stoppedReason: "gate_refused",
      lastError: "Gate step refused: node ./audit.mjs — the checks need hw-rules 2",
      phases: [{ id: "phase-01", index: 0, state: "gates_exhausted", worktreePath, branchName }],
    });

    const fakeGit = makeFakeGit();
    fakeGit.impl.addExistingBranch(branchName);
    const layers = Layer.mergeAll(
      fakeGit.layer,
      makeFakeShell().layer,
      makeFakeLock().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const result = await Effect.runPromise(
      Effect.result(
        resetPhase({
          shortName: shortName(),
          namespace: NAMESPACE,
          stateRoot,
          repoRoot: stateRoot,
          phaseId: "phase-01",
        }).pipe(Effect.provide(layers)),
      ),
    );

    if (Result.isFailure(result))
      throw new Error(`expected success, got ${String(result.failure)}`);
    expect(result.success.phaseId).toBe("phase-01");
    expect(existsSync(join(runPath, "phase-01"))).toBe(false);
    const runStatus: unknown = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8"));
    expect(runStatus).toMatchObject({ state: "interrupted", stoppedReason: "phase_reset" });
    expect(runStatus).not.toHaveProperty("lastError");
  });

  it("resets a skipped phase to pending and keeps its status file", async () => {
    const { runPath } = await seedRun(stateRoot, {
      runState: "interrupted",
      stoppedReason: "no_changes",
      phases: [
        { id: "phase-01", index: 0, state: "cleaned_up", branchName: "ai/my-run--phase-01" },
        { id: "phase-02", index: 1, state: "skipped", branchName: "ai/my-run--phase-02" },
        { id: "phase-03", index: 2, state: "pending", branchName: "ai/my-run--phase-03" },
      ],
    });
    const layers = Layer.mergeAll(
      makeFakeGit().layer,
      makeFakeShell().layer,
      makeFakeLock().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );
    const result = await Effect.runPromise(
      Effect.result(
        resetPhase({
          shortName: shortName(),
          namespace: NAMESPACE,
          stateRoot,
          repoRoot: stateRoot,
          phaseId: "phase-02",
        }).pipe(Effect.provide(layers)),
      ),
    );
    if (Result.isFailure(result))
      throw new Error(`expected success, got ${String(result.failure)}`);
    const status: unknown = JSON.parse(
      await readFile(join(runPath, "phase-02", "status.json"), "utf8"),
    );
    expect(status).toMatchObject({ state: "pending" });
    const runStatus: unknown = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8"));
    expect(runStatus).toMatchObject({ state: "interrupted", stoppedReason: "phase_reset" });
  });

  // ac-reset-skipped: the resume after the skip failed before a later phase's status was written.
  it("resets a skipped phase of a failed run with no later phase status to pending", async () => {
    const { runPath } = await seedRun(stateRoot, {
      runState: "failed",
      lastError: "the resume failed before phase-03 started",
      phases: [
        { id: "phase-01", index: 0, state: "cleaned_up", branchName: "ai/my-run--phase-01" },
        {
          id: "phase-02",
          index: 1,
          state: "skipped",
          branchName: "ai/my-run--phase-02",
          worktreePath: join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, "phase-02"),
        },
      ],
    });
    const layers = Layer.mergeAll(
      makeFakeGit().layer,
      makeFakeShell().layer,
      makeFakeLock().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );
    const result = await Effect.runPromise(
      Effect.result(
        resetPhase({
          shortName: shortName(),
          namespace: NAMESPACE,
          stateRoot,
          repoRoot: stateRoot,
          phaseId: "phase-02",
        }).pipe(Effect.provide(layers)),
      ),
    );
    if (Result.isFailure(result))
      throw new Error(`expected success, got ${String(result.failure)}`);
    expect(result.success.archivedPath).toBeUndefined();
    const status: unknown = JSON.parse(
      await readFile(join(runPath, "phase-02", "status.json"), "utf8"),
    );
    expect(status).toMatchObject({ state: "pending" });
    expect(status).not.toHaveProperty("worktreePath");
    const runStatus: unknown = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8"));
    expect(runStatus).toMatchObject({ state: "interrupted", stoppedReason: "phase_reset" });
    expect(runStatus).not.toHaveProperty("lastError");
  });

  it("rejects resetting a phase whose later sibling is already committed", async () => {
    await seedRun(stateRoot, {
      runState: "running",
      phases: [
        {
          id: "phase-01",
          index: 0,
          state: "gates_exhausted",
          worktreePath: join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, "phase-01"),
          branchName: "ai/my-run--phase-01",
        },
        {
          id: "phase-02",
          index: 1,
          state: "committed",
          worktreePath: join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, "phase-02"),
          branchName: "ai/my-run--phase-02",
          commitHash: "aabbccdd",
        },
      ],
    });

    const fakeGit = makeFakeGit();
    const layers = Layer.mergeAll(
      fakeGit.layer,
      makeFakeShell().layer,
      makeFakeLock().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const result = await Effect.runPromise(
      Effect.result(
        resetPhase({
          shortName: shortName(),
          namespace: NAMESPACE,
          phaseId: "phase-01",
          stateRoot,
          repoRoot: stateRoot,
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isSuccess(result)) throw new Error("unreachable");
    expect(result.failure).toBeInstanceOf(ResetPhaseError);
    expect((result.failure as ResetPhaseError).reason).toBe("phase_blocked_by_later_committed");

    // No side effects on the registry / git fake.
    expect(fakeGit.impl.calls.some((c) => c.method === "removeWorktree")).toBe(false);
    expect(fakeGit.impl.deletedBranches.length).toBe(0);
  });

  describe("an oracle phase is not reset once its discharge has started", () => {
    // The refunds plan: phase-02 authors tests/refunds.test.ts, phase-03 discharges it.
    function writePairPlan(runPath: string) {
      const plan: PhaxPlan = {
        run: {
          shortName: SHORT_NAME,
          title: "Refunds",
          branch: "phax/refunds",
          requiredCommands: [],
          gateProfile: "standard",
        },
        phases: [
          planPhase("phase-01", null),
          planPhase("phase-02", { passedBy: "phase-03", files: ["tests/refunds.test.ts"] }),
          planPhase("phase-03", null),
        ],
      };
      return writeFile(
        join(runPath, "phax-plan.json"),
        JSON.stringify(withSchemaUrl("phax-plan", plan), null, 2),
      );
    }

    function seedPair(phase03State: PhaseStatus["state"], phase03Commit?: string) {
      const worktree = (id: string) =>
        join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, id);
      return seedRun(stateRoot, {
        runState: "failed",
        phases: [
          {
            id: "phase-01",
            index: 0,
            state: "committed",
            worktreePath: worktree("phase-01"),
            branchName: "ai/my-run--phase-01",
            commitHash: "aabbccdd",
          },
          {
            id: "phase-02",
            index: 1,
            state: "committed",
            worktreePath: worktree("phase-02"),
            branchName: "ai/my-run--phase-02",
            commitHash: "bbccddee",
          },
          {
            id: "phase-03",
            index: 2,
            state: phase03State,
            worktreePath: worktree("phase-03"),
            branchName: "ai/my-run--phase-03",
            ...(phase03Commit === undefined ? {} : { commitHash: phase03Commit }),
          },
        ],
      });
    }

    function reset(phaseId: string, fakeGit = makeFakeGit()) {
      const layers = Layer.mergeAll(
        fakeGit.layer,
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

    it("refuses while the discharging phase is failed, naming it, and changes nothing", async () => {
      const { runPath } = await seedPair("failed");
      await writePairPlan(runPath);
      const before = await snapshot(runPath);
      const fakeGit = makeFakeGit();

      const result = await reset("phase-02", fakeGit);

      expect(Result.isFailure(result)).toBe(true);
      if (Result.isSuccess(result)) throw new Error("unreachable");
      expect(result.failure).toBeInstanceOf(ResetPhaseError);
      const error = result.failure as ResetPhaseError;
      expect(error.reason).toBe("phase_blocked_by_passing");
      expect(error.message).toBe(
        "`phase-02` of run `my-run` cannot be reset\n" +
          "  its passing phase `phase-03` is failed, and a committed acceptance phase is not reset\n" +
          "help: to correct the acceptance test, edit it in `phase-03` with `phax enter-phase my-run phase-03`, then run `phax resume my-run --yes --skip-acceptance`, which still runs the configured gate",
      );
      expect(await snapshot(runPath)).toEqual(before);
      expect(fakeGit.impl.calls.some((c) => c.method === "removeWorktree")).toBe(false);
      expect(fakeGit.impl.deletedBranches).toEqual([]);
    });

    it("names no --skip-acceptance recovery once the discharge is past its gate", async () => {
      const { runPath } = await seedPair("review_open");
      await writePairPlan(runPath);

      const result = await reset("phase-02", makeFakeGit());

      if (Result.isSuccess(result)) throw new Error("unreachable");
      const error = result.failure as ResetPhaseError;
      expect(error.reason).toBe("phase_blocked_by_passing");
      expect(error.message).toBe(
        "`phase-02` of run `my-run` cannot be reset\n" +
          "  its passing phase `phase-03` is review_open, and a committed acceptance phase is not reset",
      );
    });

    it("refuses with its own reason when the discharging phase is also committed", async () => {
      const { runPath } = await seedPair("committed", "ccddeeff");
      await writePairPlan(runPath);

      const result = await reset("phase-02");

      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect((result.failure as ResetPhaseError).reason).toBe("phase_blocked_by_passing");
      }
    });

    it("still refuses a committed oracle phase as not_resettable once its discharge is reset", async () => {
      const { runPath } = await seedPair("failed");
      await writePairPlan(runPath);

      expect(Result.isSuccess(await reset("phase-03"))).toBe(true);
      const second = await reset("phase-02");

      // The discharge no longer blocks, but the state machine never resets a
      // committed phase: a committed oracle phase is not reset.
      expect(Result.isFailure(second)).toBe(true);
      if (Result.isFailure(second)) {
        expect((second.failure as ResetPhaseError).reason).toBe("not_resettable");
      }
    });

    it("adds no refusal when the run's plan is unreadable", async () => {
      const { runPath } = await seedPair("failed");
      await writeFile(join(runPath, "phax-plan.json"), "not json");

      const result = await reset("phase-02");

      // The later-committed rule does not apply (phase-03 is failed): the reset proceeds.
      expect(Result.isSuccess(result)).toBe(true);
    });
  });

  describe("a phase whose closed stop ran authored is not reset once its discharge has started", () => {
    // The five-phase refunds plan: phase-02 authors tests/refunds.test.ts,
    // declared phase-03 reviews it, phase-04 discharges it.
    async function seedReviewedPair(
      phase04State: PhaseStatus["state"],
      acceptanceStep: "authored" | "none",
    ) {
      const { runPath } = await seedRun(stateRoot, {
        runState: "failed",
        phases: [
          { id: "phase-01", index: 0, state: "cleaned_up", branchName: "ai/my-run--phase-01" },
          { id: "phase-02", index: 1, state: "cleaned_up", branchName: "ai/my-run--phase-02" },
          {
            id: "phase-03",
            index: 2,
            state: "cleaned_up",
            interactive: true,
            branchName: "ai/my-run--phase-03",
            commitHash: "c3".repeat(20),
          },
          { id: "phase-04", index: 3, state: phase04State, branchName: "ai/my-run--phase-04" },
        ],
      });
      const statusPath = join(runPath, "phase-03", "status.json");
      const status = JSON.parse(await readFile(statusPath, "utf8")) as Record<string, unknown>;
      await writeFile(
        statusPath,
        JSON.stringify({
          ...status,
          stop: {
            cause: "declared",
            status: "closed",
            outcome: "corrected",
            acceptanceStep,
            closedBy: { name: "Ada Example", email: "ada@example.com" },
          },
        }),
      );
      const plan: PhaxPlan = {
        run: {
          shortName: SHORT_NAME,
          title: "Refunds",
          branch: "phax/refunds",
          requiredCommands: [],
          gateProfile: "standard",
        },
        phases: [
          planPhase("phase-01", null),
          planPhase("phase-02", { passedBy: "phase-04", files: ["tests/refunds.test.ts"] }),
          { ...planPhase("phase-03", null), mode: "interactive" as const },
          planPhase("phase-04", null),
          planPhase("phase-05", null),
        ],
      };
      await writeFile(
        join(runPath, "phax-plan.json"),
        JSON.stringify(withSchemaUrl("phax-plan", plan), null, 2),
      );
      return runPath;
    }

    function reset(phaseId: string) {
      const layers = Layer.mergeAll(
        makeFakeGit().layer,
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

    it("refuses while phase-04 is failed, naming the discharge, and changes nothing", async () => {
      const runPath = await seedReviewedPair("failed", "authored");
      const before = await snapshot(runPath);

      const result = await reset("phase-03");

      if (Result.isSuccess(result)) throw new Error("expected the reset to be refused");
      expect(result.failure).toMatchObject({
        reason: "phase_blocked_by_passing",
        message:
          "`phase-03` of run `my-run` cannot be reset\n" +
          "  its passing phase `phase-04` is failed, and the passing phase judges this phase's commit\n" +
          "help: to correct the acceptance test, edit it in `phase-04` with `phax enter-phase my-run phase-04`, then run `phax resume my-run --yes --skip-acceptance`, which still runs the configured gate",
      });
      expect(await snapshot(runPath)).toEqual(before);
    });

    it("names no --skip-acceptance recovery once phase-04 is past its gate", async () => {
      await seedReviewedPair("review_open", "authored");

      const result = await reset("phase-03");

      if (Result.isSuccess(result)) throw new Error("expected the reset to be refused");
      expect(result.failure).toMatchObject({
        reason: "phase_blocked_by_passing",
        message:
          "`phase-03` of run `my-run` cannot be reset\n" +
          "  its passing phase `phase-04` is review_open, and the passing phase judges this phase's commit",
      });
    });

    it("adds no such refusal when the stop ran no oracle step, or before the discharge started", async () => {
      for (const [phase04, step] of [
        ["failed", "none"],
        ["pending", "authored"],
      ] as const) {
        await rm(join(stateRoot, "runs"), { recursive: true, force: true });
        await seedReviewedPair(phase04, step);

        const result = await reset("phase-03");

        // Some other rule may refuse it, never the discharge rule.
        if (Result.isFailure(result)) {
          expect((result.failure as ResetPhaseError).reason).not.toBe("phase_blocked_by_passing");
        }
      }
    });
  });

  it("rejects resetting a phase that is not in a resettable state", async () => {
    await seedRun(stateRoot, {
      runState: "running",
      phases: [
        {
          id: "phase-01",
          index: 0,
          state: "running",
          worktreePath: join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, "phase-01"),
          branchName: "ai/my-run--phase-01",
        },
      ],
    });

    const fakeGit = makeFakeGit();
    const layers = Layer.mergeAll(
      fakeGit.layer,
      makeFakeShell().layer,
      makeFakeLock().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const result = await Effect.runPromise(
      Effect.result(
        resetPhase({
          shortName: shortName(),
          namespace: NAMESPACE,
          stateRoot,
          repoRoot: stateRoot,
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isSuccess(result)) throw new Error("unreachable");
    expect(result.failure).toBeInstanceOf(ResetPhaseError);
    expect((result.failure as ResetPhaseError).reason).toBe("not_resettable");
  });

  it("is tolerant of an already-missing worktree and branch", async () => {
    const worktreePath = join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, "phase-01");
    const branchName = "ai/my-run--phase-01";
    const { runPath } = await seedRun(stateRoot, {
      runState: "failed",
      lastError: "agent invocation crashed",
      phases: [
        {
          id: "phase-01",
          index: 0,
          state: "gates_exhausted",
          worktreePath,
          branchName,
        },
      ],
    });

    // Branch is intentionally NOT added to the fake's existingBranches set, so
    // branchExists returns false and deleteBranch is never called.
    const fakeGit = makeFakeGit();
    const layers = Layer.mergeAll(
      fakeGit.layer,
      makeFakeShell().layer,
      makeFakeLock().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const result = await Effect.runPromise(
      Effect.result(
        resetPhase({
          shortName: shortName(),
          namespace: NAMESPACE,
          stateRoot,
          repoRoot: stateRoot,
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result)) throw new Error("unreachable");
    expect(result.success.branchDeleted).toBe(false);
    expect(fakeGit.impl.deletedBranches.length).toBe(0);

    // Run still flipped to interrupted; phase folder still archived.
    const runStatus = JSON.parse(
      await readFile(join(runPath, "run-status.json"), "utf8"),
    ) as Record<string, unknown>;
    expect(runStatus["state"]).toBe("interrupted");
    const entries = await readdir(runPath);
    expect(entries.some((e) => e.startsWith("phase-01.reset-"))).toBe(true);
  });

  describe("at a stop", () => {
    const worktree = (root: string, id: string) =>
      join(root, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, id);

    async function seedStoppedRun(root: string) {
      const stopped = worktree(root, "phase-03");
      const seeded = await seedRun(root, {
        runState: "awaiting_review",
        phases: [
          {
            id: "phase-01",
            index: 0,
            state: "committed",
            branchName: "ai/my-run--phase-01",
            commitHash: "aabbccdd",
          },
          {
            id: "phase-02",
            index: 1,
            state: "committed",
            branchName: "ai/my-run--phase-02",
            commitHash: "eeff0011",
          },
          {
            id: "phase-03",
            index: 2,
            state: "awaiting_review",
            interactive: true,
            worktreePath: stopped,
            branchName: "ai/my-run--phase-03",
          },
        ],
      });
      await writeFile(join(seeded.runPath, "review-stop.json"), "{}");
      return { ...seeded, stopped };
    }

    it("previews every uncommitted correction of the stopped phase", async () => {
      const { stopped } = await seedStoppedRun(stateRoot);
      const { layers } = stopLayers(stopped);
      // The preview reads the worktree from disk before it asks Git.
      await mkdir(stopped, { recursive: true });

      const preview = await Effect.runPromise(
        previewResetPhase({
          shortName: shortName(),
          namespace: NAMESPACE,
          stateRoot,
          repoRoot: stateRoot,
        }).pipe(Effect.provide(layers)),
      );

      expect(preview).toEqual({
        phaseId: "phase-03",
        atStop: true,
        corrections: [
          { status: "M", path: "src/invoiceRow.ts" },
          { status: "A", path: "src/creditNote.ts" },
          { status: "D", path: "docs/notes.md" },
        ],
        personHandoff: null,
        phaseCommit: null,
        phaseCommitSubject: null,
        stepCommits: [],
        worktree: stopped,
      });
    });

    it("previews the person's handoff file as something the reset discards", async () => {
      const { stopped } = await seedStoppedRun(stateRoot);
      const { layers } = stopLayers(stopped);
      await mkdir(join(stopped, ".phax-context"), { recursive: true });
      await writeFile(join(stopped, ".phax-context", "correction-handoff.md"), "## Ada's\n");

      const preview = await Effect.runPromise(
        previewResetPhase({
          shortName: shortName(),
          namespace: NAMESPACE,
          stateRoot,
          repoRoot: stateRoot,
        }).pipe(Effect.provide(layers)),
      );

      expect(preview.personHandoff).toBe(join(stopped, ".phax-context", "correction-handoff.md"));
    });

    it("resets the stopped phase, which discards review-stop.json", async () => {
      const { runPath, stopped } = await seedStoppedRun(stateRoot);
      const { layers } = stopLayers(stopped);

      const result = await Effect.runPromise(
        resetPhase({
          shortName: shortName(),
          namespace: NAMESPACE,
          stateRoot,
          repoRoot: stateRoot,
        }).pipe(Effect.provide(layers)),
      );

      expect(result).toMatchObject({
        phaseId: "phase-03",
        wasStopped: true,
        worktreeRemoved: true,
      });
      expect(existsSync(join(runPath, "review-stop.json"))).toBe(false);
      expect(existsSync(join(runPath, "phase-03"))).toBe(false);
    });

    it("leaves no transcript copy in the stopped phase's folder: it goes aside with the whole folder", async () => {
      const { runPath, stopped } = await seedStoppedRun(stateRoot);
      const { layers } = stopLayers(stopped);
      const copies = join(runPath, "phase-03", "interactive-transcripts");
      await mkdir(copies, { recursive: true });
      await writeFile(join(copies, "X1.jsonl"), '{"type":"message"}\n');

      const result = await Effect.runPromise(
        resetPhase({
          shortName: shortName(),
          namespace: NAMESPACE,
          stateRoot,
          repoRoot: stateRoot,
        }).pipe(Effect.provide(layers)),
      );

      // The phase starts again with no copy of the old sessions' transcripts.
      expect(existsSync(copies)).toBe(false);
      expect(existsSync(join(runPath, "phase-03"))).toBe(false);
      // The archive of the reset keeps the folder whole.
      expect(
        await readFile(join(result.archivedPath!, "interactive-transcripts", "X1.jsonl"), "utf8"),
      ).toBe('{"type":"message"}\n');
    });

    it("refuses while the run lock is held, as by an enter-phase turn, and changes nothing", async () => {
      const { runPath, stopped } = await seedStoppedRun(stateRoot);
      const { fakeGit } = stopLayers(stopped);
      const lock = makeFakeLock();
      lock.impl.setStatus(`${NAMESPACE}.${SHORT_NAME}`, {
        kind: "active",
        pid: 4242,
        updatedAt: nowIso(),
        holder: "verified",
      });
      const before = await snapshot(runPath);

      const result = await Effect.runPromise(
        Effect.result(
          resetPhase({
            shortName: shortName(),
            namespace: NAMESPACE,
            stateRoot,
            repoRoot: stateRoot,
          }).pipe(
            Effect.provide(
              Layer.mergeAll(
                fakeGit.layer,
                makeFakeShell().layer,
                lock.layer,
                NodeFileSystemLayer,
                NoopSystemTelemetryLayer,
              ),
            ),
          ),
        ),
      );

      expect(Result.isFailure(result) && result.failure).toBeInstanceOf(LockConflictError);
      expect(await snapshot(runPath)).toEqual(before);
      expect(fakeGit.impl.calls.filter((c) => c.method === "removeWorktree")).toEqual([]);
      expect(fakeGit.impl.deletedBranches).toHaveLength(0);
    });

    it("refuses a phase before the stopped one, naming the stopped phase, and changes nothing", async () => {
      const { runPath, stopped } = await seedStoppedRun(stateRoot);
      const { layers, fakeGit } = stopLayers(stopped);
      const before = await snapshot(runPath);

      const result = await Effect.runPromise(
        Effect.result(
          resetPhase({
            shortName: shortName(),
            namespace: NAMESPACE,
            phaseId: "phase-02",
            stateRoot,
            repoRoot: stateRoot,
          }).pipe(Effect.provide(layers)),
        ),
      );

      expect(Result.isFailure(result)).toBe(true);
      if (Result.isSuccess(result)) throw new Error("unreachable");
      expect(result.failure).toBeInstanceOf(ResetPhaseError);
      expect((result.failure as ResetPhaseError).reason).toBe("phase_not_at_stop");
      expect(result.failure.message).toBe(
        "`phase-02` of run `my-run` cannot be reset while the run is awaiting review at `phase-03`\n" +
          "help: reset `phase-03` first with `phax reset-phase my-run phase-03 --yes`",
      );
      expect(await snapshot(runPath)).toEqual(before);
      expect(fakeGit.impl.deletedBranches).toHaveLength(0);
    });
  });

  it("rejects when the run does not exist", async () => {
    const fakeGit = makeFakeGit();
    const layers = Layer.mergeAll(
      fakeGit.layer,
      makeFakeShell().layer,
      makeFakeLock().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const result = await Effect.runPromise(
      Effect.result(
        resetPhase({
          shortName: shortName(),
          namespace: NAMESPACE,
          stateRoot,
          repoRoot: stateRoot,
        }).pipe(Effect.provide(layers)),
      ),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isSuccess(result)) throw new Error("unreachable");
    expect(result.failure).toBeInstanceOf(ResetPhaseError);
    expect((result.failure as ResetPhaseError).reason).toBe("run_not_found");
  });
});

const branch = (id: string) => `ai/my-run--${id}`;

describe("previewResetPhase refuses what resetPhase refuses", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-reset-preview-"));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  const worktree = (id: string) => join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, id);

  function planOf(phases: PhaxPlan["phases"]) {
    const plan: PhaxPlan = {
      run: {
        shortName: SHORT_NAME,
        title: "Refunds",
        branch: "phax/refunds",
        requiredCommands: [],
        gateProfile: "standard",
      },
      phases,
    };
    return JSON.stringify(withSchemaUrl("phax-plan", plan), null, 2);
  }

  /** Both paths fail alike on the run, and neither changes the run folder, a worktree or a branch. */
  async function expectSameRefusal(runPath: string, phaseId: string | undefined) {
    const before = await snapshot(runPath);
    const fakeGit = makeFakeGit();
    const layers = Layer.mergeAll(
      fakeGit.layer,
      makeFakeShell().layer,
      makeFakeLock().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );
    const opts = {
      shortName: shortName(),
      namespace: NAMESPACE,
      phaseId,
      stateRoot,
      repoRoot: stateRoot,
    };
    const previewed = await Effect.runPromise(
      Effect.result(previewResetPhase(opts).pipe(Effect.provide(layers))),
    );
    const reset = await Effect.runPromise(
      Effect.result(resetPhase(opts).pipe(Effect.provide(layers))),
    );

    if (Result.isSuccess(previewed)) throw new Error("expected the preview to be refused");
    if (Result.isSuccess(reset)) throw new Error("expected the reset to be refused");
    expect(previewed.failure).toBeInstanceOf(ResetPhaseError);
    expect(reset.failure).toBeInstanceOf(ResetPhaseError);
    const { reason, message } = reset.failure as ResetPhaseError;
    expect(previewed.failure).toMatchObject({ reason, message });
    expect(await snapshot(runPath)).toEqual(before);
    expect(fakeGit.impl.calls.some((c) => c.method === "removeWorktree")).toBe(false);
    expect(fakeGit.impl.deletedBranches).toEqual([]);
    return { reason, message };
  }

  async function seedPair(phase03State: PhaseStatus["state"]) {
    const { runPath } = await seedRun(stateRoot, {
      runState: "failed",
      phases: [
        { id: "phase-01", index: 0, state: "committed", branchName: branch("phase-01") },
        { id: "phase-02", index: 1, state: "committed", branchName: branch("phase-02") },
        { id: "phase-03", index: 2, state: phase03State, branchName: branch("phase-03") },
      ],
    });
    await writeFile(
      join(runPath, "phax-plan.json"),
      planOf([
        planPhase("phase-01", null),
        planPhase("phase-02", { passedBy: "phase-03", files: ["tests/refunds.test.ts"] }),
        planPhase("phase-03", null),
      ]),
    );
    return runPath;
  }

  it("refuses a phase whose later phase is committed", async () => {
    const { runPath } = await seedRun(stateRoot, {
      runState: "running",
      phases: [
        {
          id: "phase-01",
          index: 0,
          state: "gates_exhausted",
          worktreePath: worktree("phase-01"),
          branchName: branch("phase-01"),
        },
        {
          id: "phase-02",
          index: 1,
          state: "committed",
          worktreePath: worktree("phase-02"),
          branchName: branch("phase-02"),
          commitHash: "aabbccdd",
        },
      ],
    });

    const refusal = await expectSameRefusal(runPath, "phase-01");

    expect(refusal.reason).toBe("phase_blocked_by_later_committed");
  });

  it("refuses an oracle phase whose discharge is stopped at its gate, with the --skip-acceptance recovery", async () => {
    const runPath = await seedPair("failed");

    const refusal = await expectSameRefusal(runPath, "phase-02");

    expect(refusal.reason).toBe("phase_blocked_by_passing");
    expect(refusal.message).toContain("--skip-acceptance");
  });

  it("refuses an oracle phase whose discharge is past its gate, without the recovery", async () => {
    const runPath = await seedPair("review_open");

    const refusal = await expectSameRefusal(runPath, "phase-02");

    expect(refusal.reason).toBe("phase_blocked_by_passing");
    expect(refusal.message).not.toContain("--skip-acceptance");
  });

  it("refuses a closed authored stop whose discharge has started", async () => {
    const { runPath } = await seedRun(stateRoot, {
      runState: "failed",
      phases: [
        { id: "phase-01", index: 0, state: "cleaned_up", branchName: branch("phase-01") },
        { id: "phase-02", index: 1, state: "cleaned_up", branchName: branch("phase-02") },
        {
          id: "phase-03",
          index: 2,
          state: "cleaned_up",
          interactive: true,
          branchName: branch("phase-03"),
          commitHash: "c3".repeat(20),
        },
        { id: "phase-04", index: 3, state: "failed", branchName: branch("phase-04") },
      ],
    });
    const statusPath = join(runPath, "phase-03", "status.json");
    const status = JSON.parse(await readFile(statusPath, "utf8")) as Record<string, unknown>;
    await writeFile(
      statusPath,
      JSON.stringify({
        ...status,
        stop: {
          cause: "declared",
          status: "closed",
          outcome: "corrected",
          acceptanceStep: "authored",
          closedBy: { name: "Ada Example", email: "ada@example.com" },
        },
      }),
    );
    await writeFile(
      join(runPath, "phax-plan.json"),
      planOf([
        planPhase("phase-01", null),
        planPhase("phase-02", { passedBy: "phase-04", files: ["tests/refunds.test.ts"] }),
        { ...planPhase("phase-03", null), mode: "interactive" as const },
        planPhase("phase-04", null),
        planPhase("phase-05", null),
      ]),
    );

    const refusal = await expectSameRefusal(runPath, "phase-03");

    expect(refusal.reason).toBe("phase_blocked_by_passing");
    expect(refusal.message).toContain("`phase-04`");
  });

  it("refuses a phase the state machine does not reset as not_resettable", async () => {
    const { runPath } = await seedRun(stateRoot, {
      runState: "running",
      phases: [
        {
          id: "phase-01",
          index: 0,
          state: "running",
          worktreePath: worktree("phase-01"),
          branchName: branch("phase-01"),
        },
      ],
    });

    const refusal = await expectSameRefusal(runPath, undefined);

    expect(refusal.reason).toBe("not_resettable");
  });
});
