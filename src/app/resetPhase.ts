import { Data, Effect, Result } from "effect";
import { randomUUID } from "node:crypto";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  decodeBranchName,
  decodePhaseId,
  decodeWorktreePath,
  type PhaseId,
  type RunId,
  type ShortName,
} from "../domain/branded.js";
import {
  LegacyRunRefusedError,
  type LockConflictError,
  type RegistryCorruptionError,
  type Remedy,
  type SetupCommandFailedError,
} from "../domain/errors.js";
import { PERSON_HANDOFF_PATH, type ChangedPath } from "../domain/interactive/worktreeChange.js";
import {
  resetPhaseRefusal,
  stoppedPhaseOf,
  TERMINAL_COMMITTED_STATES,
  type ResetRefusalReason,
} from "../domain/resetPhaseRefusal.js";
import type { RunReviewInfo } from "../domain/runReviewInfo.js";
import { runKey } from "../domain/runRef.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import type { Lock } from "../ports/lock.js";
import { Shell, type ShellError } from "../ports/shell.js";
import { SystemTelemetry } from "../ports/systemTelemetry.js";
import { readPhaxPlanFile, withSchemaUrl, type AnyShapePhaxPlan } from "../schemas/persisted.js";
import type { PhaseStatus, RunStatus } from "../schemas/status.js";
import { stepCommitsAfter, type StepCommit } from "./commit.js";
import { dispatch } from "./dispatcher.js";
import { withRunLock } from "./lock.js";
import { readPhaseStatus } from "./phaseStatusUpdates.js";
import { readPhaxContextFile } from "./phaxContext.js";
import { composePhaxState } from "./phaxState.js";
import { resolveRun } from "./resolveRunInfo.js";
import { refuseLegacyRun, runStatusForWrite, writeRunStatus } from "./runStatusStore.js";

export class ResetPhaseError extends Data.TaggedError("ResetPhaseError")<
  {
    readonly reason: "run_not_found" | "phase_not_found" | ResetRefusalReason;
    readonly message: string;
  } & Remedy
> {}

export interface ResetPhaseOptions {
  readonly namespace: string;
  readonly shortName: ShortName;
  readonly phaseId?: string | undefined;
  readonly stateRoot: string;
  readonly repoRoot: string;
}

export interface ResetPhaseResult {
  readonly shortName: string;
  readonly phaseId: string;
  readonly archivedPath: string | undefined;
  readonly worktreeRemoved: boolean;
  readonly branchDeleted: boolean;
  /** True when the phase was the stopped phase of a run awaiting review. */
  readonly wasStopped: boolean;
}

/** What a reset of the phase would discard, for the preview printed without `--yes`. */
export interface ResetPreview {
  readonly phaseId: string;
  /** True when the phase is the stopped phase of a run awaiting review. */
  readonly atStop: boolean;
  /** The uncommitted corrections in the stopped phase's worktree; empty away from a stop. */
  readonly corrections: readonly ChangedPath[];
  /**
   * The person's handoff file in the stopped phase's worktree, which no
   * snapshot sees, when it exists; null when it does not or away from a stop.
   */
  readonly personHandoff: string | null;
  /**
   * The commit a reset discards: the stopped phase's own commit at a held
   * stop (a headless phase), null at a declared stop or away from one.
   */
  readonly phaseCommit: string | null;
  /** The phase commit's subject, when `phaseCommit` names one its worktree holds; else null. */
  readonly phaseCommitSubject: string | null;
  /**
   * The step commits after the phase commit, oldest first, which the reset
   * discards with it: each protected writer's (`Phax-Before-Gate`), found in
   * git. Empty when `phaseCommit` is null or no writer wrote.
   */
  readonly stepCommits: readonly StepCommit[];
  /** The stopped phase's worktree; null away from a stop. */
  readonly worktree: string | null;
}

/** Whether `path` lies strictly inside `root`. */
function isUnder(path: string, root: string): boolean {
  const rel = relative(resolve(root), resolve(path));
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** The refusal of a run the state root does not hold, with the resolver's reason. */
function runNotFound(shortName: string, reason: string): string {
  return `run \`${shortName}\` is not found: ${reason}`;
}

/** The refusal of a named phase the run does not have, or of a run with no phase to reset. */
function phaseNotFound(shortName: string, phaseId: string | undefined): string {
  return phaseId !== undefined
    ? `run \`${shortName}\` has no phase \`${phaseId}\``
    : `run \`${shortName}\` has no phase that can be reset`;
}

function archiveTimestamp(): string {
  // ISO timestamp with colons swapped for hyphens so it is a safe path segment.
  return new Date().toISOString().replace(/[:.]/g, "-");
}

/**
 * Reset a single phase so the run becomes resumable and the phase re-runs fresh.
 *
 * It holds the run lock from its first read to its last write, as a run, a
 * resume and `phax enter-phase --new-session` do, so it never removes a
 * worktree a turn is running in; a held lock fails with the lock conflict and
 * nothing changes.
 *
 * Order of effects: dispatch first to update on-disk status while the phase
 * folder still exists, then archive the folder (a skipped phase keeps it, its
 * status cleared of the skipped attempt), remove the worktree, delete the
 * branch, and finally clear `lastError` from run-status.json (the reducer patch
 * only sets `stoppedReason`).
 */
export function resetPhase(
  opts: ResetPhaseOptions,
): Effect.Effect<
  ResetPhaseResult,
  | ResetPhaseError
  | LockConflictError
  | LegacyRunRefusedError
  | FsError
  | GitError
  | ShellError
  | SetupCommandFailedError
  | RegistryCorruptionError,
  FileSystem | Git | Lock | Shell | SystemTelemetry
> {
  // A run an earlier phax started is refused before the lock is taken.
  return refuseLegacyRun(runPathOf(opts)).pipe(
    Effect.andThen(withRunLock(runKey(opts.namespace, opts.shortName), resetPhaseLocked(opts))),
  );
}

function runPathOf(opts: ResetPhaseOptions): string {
  return join(opts.stateRoot, "runs", runKey(opts.namespace, opts.shortName));
}

function resetPhaseLocked(
  opts: ResetPhaseOptions,
): Effect.Effect<
  ResetPhaseResult,
  | ResetPhaseError
  | LegacyRunRefusedError
  | FsError
  | GitError
  | ShellError
  | SetupCommandFailedError
  | RegistryCorruptionError,
  FileSystem | Git | Shell | SystemTelemetry
> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const git = yield* Git;

    const infoResult = resolveRun(opts.namespace, opts.shortName, opts.stateRoot);
    if (Result.isFailure(infoResult)) {
      return yield* Effect.fail(
        new ResetPhaseError({
          reason: "run_not_found",
          message: runNotFound(opts.shortName, infoResult.failure),
        }),
      );
    }
    const info = infoResult.success;

    const target = selectTargetPhase(info.phaseStatuses, opts.phaseId);
    if (target === undefined) {
      return yield* Effect.fail(
        new ResetPhaseError({
          reason: "phase_not_found",
          message: phaseNotFound(opts.shortName, opts.phaseId),
        }),
      );
    }

    const stopped = stoppedPhaseOf(info);
    const phaseId = yield* checkResettable(opts, info, target);
    const phaseFolderPath = join(info.runPath, target.phaseId);

    // 1) Dispatch first so the reducer can read/write the phase status file
    //    while the phase folder still exists on disk.
    yield* dispatch(
      {
        type: "PhaseResetRequested",
        eventId: randomUUID(),
        occurredAt: new Date().toISOString(),
        run: info.runId as unknown as RunId,
        phaseId,
      },
      {
        runPath: info.runPath,
        shortName: opts.shortName,
        phaseFolderPath,
        phaseId: target.phaseId,
      },
    );

    // 2) Archive the phase folder (tolerant of an already-absent folder).
    //    A skipped phase keeps its folder: the dispatch wrote its status.json
    //    as pending, and the attempt's worktree and session are cleared from
    //    it, so the next resume starts the phase afresh.
    let archivedPath: string | undefined;
    const folderExists = yield* fs.exists(phaseFolderPath);
    if (folderExists && target.state === "skipped") {
      yield* clearSkippedPhaseAttempt(phaseFolderPath);
    } else if (folderExists) {
      archivedPath = `${phaseFolderPath}.reset-${archiveTimestamp()}`;
      yield* fs.rename(phaseFolderPath, archivedPath);
    }

    // 3) Remove the worktree if one was recorded, tolerant of already-absent.
    //    `git worktree remove --force` refuses a worktree whose `.git` the
    //    agent rewrote; such a worktree under phax's state root is deleted
    //    (links removed, never followed) and its registration pruned, so a
    //    resume creates it again.
    let worktreeRemoved = false;
    if (target.worktreePath !== undefined) {
      const wtPathResult = decodeWorktreePath(target.worktreePath);
      if (Result.isSuccess(wtPathResult)) {
        const wtResult = yield* Effect.result(
          git.removeWorktree(wtPathResult.success, true, opts.repoRoot),
        );
        worktreeRemoved = Result.isSuccess(wtResult);
        if (
          !worktreeRemoved &&
          isUnder(target.worktreePath, opts.stateRoot) &&
          (yield* fs.exists(target.worktreePath))
        ) {
          yield* fs.remove(target.worktreePath);
          yield* git.pruneWorktrees(opts.repoRoot);
          worktreeRemoved = true;
        }
      }
    }

    // 4) Delete the phase branch, tolerant of an already-missing branch.
    let branchDeleted = false;
    const branchResult = decodeBranchName(target.branchName);
    if (Result.isSuccess(branchResult)) {
      const branch = branchResult.success;
      const exists = yield* git
        .branchExists(branch, opts.repoRoot)
        .pipe(Effect.catch(() => Effect.succeed(false)));
      if (exists) {
        const deleteResult = yield* Effect.result(git.deleteBranch(branch, true, opts.repoRoot));
        branchDeleted = Result.isSuccess(deleteResult);
      }
    }

    // 5) Clear lastError from run-status.json — the reducer's PersistState patch
    //    only sets stoppedReason; an exactOptionalPropertyTypes Partial cannot
    //    unset an optional field, so we rewrite the file here.
    yield* clearRunStatusLastError(info.runPath);

    return {
      shortName: opts.shortName,
      phaseId: target.phaseId,
      archivedPath,
      worktreeRemoved,
      branchDeleted,
      wasStopped: stopped !== undefined,
    };
  });
}

/**
 * What `resetPhase` would discard, without changing anything: at the stopped
 * phase of a run awaiting review, every uncommitted correction in its
 * worktree (the worktree as it stands against HEAD's tree) and the person's
 * handoff file, which the snapshot leaves out with `.phax-context/`. It runs
 * every refusal of the run's state that the reset runs, with the same reason
 * and message. It takes no lock; the reset runs the check again under the lock.
 */
export function previewResetPhase(
  opts: ResetPhaseOptions,
): Effect.Effect<
  ResetPreview,
  ResetPhaseError | LegacyRunRefusedError | FsError | GitError,
  FileSystem | Git
> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const git = yield* Git;

    // A run an earlier phax started is refused before anything is previewed.
    yield* refuseLegacyRun(runPathOf(opts));

    const infoResult = resolveRun(opts.namespace, opts.shortName, opts.stateRoot);
    if (Result.isFailure(infoResult)) {
      return yield* Effect.fail(
        new ResetPhaseError({
          reason: "run_not_found",
          message: runNotFound(opts.shortName, infoResult.failure),
        }),
      );
    }
    const info = infoResult.success;
    const target = selectTargetPhase(info.phaseStatuses, opts.phaseId);
    if (target === undefined) {
      return yield* Effect.fail(
        new ResetPhaseError({
          reason: "phase_not_found",
          message: phaseNotFound(opts.shortName, opts.phaseId),
        }),
      );
    }
    const stopped = stoppedPhaseOf(info);
    yield* checkResettable(opts, info, target);
    if (stopped === undefined) {
      return {
        phaseId: target.phaseId,
        atStop: false,
        corrections: [],
        personHandoff: null,
        phaseCommit: null,
        phaseCommitSubject: null,
        stepCommits: [],
        worktree: null,
      };
    }

    const phaseCommit = target.mode === "headless" ? (target.commitHash ?? null) : null;
    const worktree = target.worktreePath;
    if (worktree === undefined || !(yield* fs.exists(worktree))) {
      return {
        phaseId: target.phaseId,
        atStop: true,
        corrections: [],
        personHandoff: null,
        phaseCommit,
        phaseCommitSubject: null,
        stepCommits: [],
        worktree: worktree ?? null,
      };
    }
    // The phase commit and the step commits after it, which the reset
    // discards with the phase's branch.
    const phaseCommitSubject =
      phaseCommit === null
        ? null
        : ((yield* git.commitMessage(worktree, phaseCommit)).trim().split("\n")[0] ?? null);
    const stepCommits =
      phaseCommit === null
        ? []
        : yield* stepCommitsAfter({ worktree, phaseCommit, runId: info.runId });
    const head = yield* git.headTree(worktree);
    const snapshot = yield* git.snapshotWorktree(worktree);
    const corrections =
      snapshot === head ? [] : yield* git.changedPathsBetween(worktree, head, snapshot);
    // Through the `.phax-context` guard, which never fails the preview: a reset
    // is how a refused `.phax-context` is recovered. A linked handoff file, or
    // one under a `.phax-context` that is not a real directory, is not shown.
    const handoff = yield* readPhaxContextFile(worktree, PERSON_HANDOFF_PATH).pipe(
      Effect.catchTag("PhaxContextRefusedError", () => Effect.succeed({ kind: "absent" } as const)),
    );
    const personHandoff = handoff.kind === "file" ? join(worktree, PERSON_HANDOFF_PATH) : null;
    return {
      phaseId: target.phaseId,
      atStop: true,
      corrections,
      personHandoff,
      phaseCommit,
      phaseCommitSubject,
      stepCommits,
      worktree,
    };
  });
}

/**
 * The refusals of the run's state, shared by the reset and its preview: the
 * phase id is decoded, the state composed and the reset event built, then the
 * pure check decides. Returns the decoded phase id.
 */
function checkResettable(
  opts: ResetPhaseOptions,
  info: RunReviewInfo,
  target: PhaseStatus,
): Effect.Effect<PhaseId, ResetPhaseError, FileSystem> {
  return Effect.gen(function* () {
    const phaseIdResult = decodePhaseId(target.phaseId);
    if (Result.isFailure(phaseIdResult)) {
      return yield* Effect.fail(
        new ResetPhaseError({
          reason: "phase_not_found",
          message: `\`${target.phaseId}\` is not a valid phase id`,
        }),
      );
    }
    const phaseId = phaseIdResult.success;
    const refusal = resetPhaseRefusal({
      shortName: opts.shortName,
      runState: info.runState,
      target,
      phaseStatuses: info.phaseStatuses,
      planPhases: yield* readPlanPhases(info.runPath),
      state: () => composePhaxState(info.runState as RunStatus["state"], info.lastError, target),
      event: {
        type: "PhaseResetRequested",
        eventId: randomUUID(),
        occurredAt: new Date().toISOString(),
        run: info.runId as unknown as RunId,
        phaseId,
      },
    });
    if (refusal !== null) return yield* Effect.fail(new ResetPhaseError(refusal));
    return phaseId;
  });
}

function selectTargetPhase(
  phaseStatuses: readonly PhaseStatus[],
  explicitId: string | undefined,
): PhaseStatus | undefined {
  if (explicitId !== undefined) {
    return phaseStatuses.find((p) => p.phaseId === explicitId);
  }
  // Pick the highest-index non-committed/cleaned-up phase.
  return phaseStatuses
    .filter((p) => !TERMINAL_COMMITTED_STATES.has(p.state))
    .toSorted((a, b) => b.phaseIndex - a.phaseIndex)[0];
}

/**
 * The phases of the run's `phax-plan.json` in any shape, from which the
 * acceptance pairs come; undefined when it is unreadable, which names no pair:
 * such a run cannot resume anyway.
 */
function readPlanPhases(
  runPath: string,
): Effect.Effect<AnyShapePhaxPlan["phases"] | undefined, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = join(runPath, "phax-plan.json");
    const raw = yield* fs.readText(path);
    const parsed = yield* Effect.try(() => JSON.parse(raw) as unknown);
    const read = readPhaxPlanFile(path, parsed);
    return Result.isFailure(read) ? undefined : read.success.plan.phases;
  }).pipe(Effect.orElseSucceed(() => undefined));
}

/**
 * Drop what the skipped attempt recorded in the phase's status.json: its
 * worktree, its session, its commit and its stop. The reset removes that
 * worktree, and a resume that read it would refuse the run for a missing
 * worktree. A Partial patch cannot unset a field, so the file is rewritten.
 * The phase's base stays, since its branch is created again on resume.
 */
function clearSkippedPhaseAttempt(
  phaseFolderPath: string,
): Effect.Effect<void, FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const {
      worktreePath: _worktreePath,
      claudeSessionId: _claudeSessionId,
      commitHash: _commitHash,
      ...kept
    } = yield* readPhaseStatus(phaseFolderPath);
    const cleared: PhaseStatus = { ...kept, stop: null, updatedAt: new Date().toISOString() };
    yield* fs.writeAtomic(
      join(phaseFolderPath, "status.json"),
      JSON.stringify(withSchemaUrl("phase-status", cleared), null, 2),
    );
  });
}

function clearRunStatusLastError(
  runPath: string,
): Effect.Effect<void, LegacyRunRefusedError | FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = join(runPath, "run-status.json");
    const exists = yield* fs.exists(path);
    if (!exists) return;
    const raw = yield* fs.readText(path);
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return;
    }
    const current = runStatusForWrite(runPath, parsed);
    if (Result.isFailure(current)) {
      if (current.failure instanceof LegacyRunRefusedError) yield* Effect.fail(current.failure);
      return;
    }
    // Drop `lastError` from the bridge-read status and stamp `$schema`. We don't
    // go through a status encoder here — the architectural guard reserves those
    // for the dispatcher and effect runner.
    const { lastError: _lastError, ...cleared } = current.success;
    const updated: RunStatus = { ...cleared, updatedAt: new Date().toISOString() };
    yield* writeRunStatus(runPath, withSchemaUrl("run-status", updated));
  });
}
