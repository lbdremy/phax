import { Effect, Result } from "effect";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { FileSystem, FsError } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import { Lock } from "../ports/lock.js";
import { Shell, type ShellError } from "../ports/shell.js";
import { SystemTelemetry } from "../ports/systemTelemetry.js";
import {
  ArchiveBlockedByDirtyWorktreeError,
  ArchiveBlockedByFixRunError,
  ArchiveRefusedError,
  type PendingFixRun,
  type LegacyRunRefusedError,
  RegistryCorruptionError,
  LockConflictError,
  SetupCommandFailedError,
} from "../domain/errors.js";
import {
  decodeShortName,
  type RunId,
  type ShortName,
  type WorktreePath,
} from "../domain/branded.js";
import { resolveRun } from "./resolveRunInfo.js";
import { patchAgentBindingStatus } from "./agentBinding.js";
import { fixRunsOf, setRunStatus } from "./registry.js";
import { dispatch } from "./dispatcher.js";
import { refuseLegacyRun } from "./runStatusStore.js";
import { runKey } from "../domain/runRef.js";

export interface ArchiveOptions {
  force?: boolean;
}

/** What an archive did besides the run: the fix runs archived with it, and a warning for each one
 *  whose archive failed. */
interface Archived {
  /** The qualified names of the completed fix runs archived with the run, in registry order. */
  readonly fixRuns: readonly string[];
  readonly warnings: readonly string[];
}

/** The refusal of a run that fix runs still target: a line and its help for each. */
function blockedByFixRuns(root: string, fixRuns: readonly PendingFixRun[]) {
  const lines = fixRuns.flatMap((fixRun) => [
    `fix run \`${fixRun.qualifiedName}\` targets \`${root}\` and has not landed`,
    `help: wait for it, or archive it first with \`phax archive ${fixRun.shortName}${fixRun.finished ? "" : " --force"}\``,
  ]);
  return new ArchiveBlockedByFixRunError({ message: lines.join("\n"), shortName: root, fixRuns });
}

/**
 * Archive the run `<namespace>.<shortName>`, then each of its completed fix runs the same way. A
 * run that a fix run neither completed nor archived targets is refused before anything moves,
 * whatever `--force` says. A fix run whose archive fails is a warning, and the run stays archived.
 */
export function archive(
  namespace: string,
  shortName: ShortName,
  stateRoot: string,
  repoRoot: string,
  opts: ArchiveOptions,
): Effect.Effect<
  Archived,
  | FsError
  | GitError
  | ShellError
  | SetupCommandFailedError
  | RegistryCorruptionError
  | ArchiveBlockedByDirtyWorktreeError
  | ArchiveBlockedByFixRunError
  | ArchiveRefusedError
  | LockConflictError
  | LegacyRunRefusedError,
  FileSystem | Git | Shell | Lock | SystemTelemetry
> {
  return Effect.gen(function* () {
    const fixRuns = yield* fixRunsOf(stateRoot, namespace, shortName);
    yield* archiveRun(namespace, shortName, stateRoot, repoRoot, opts, () => {
      const pending = fixRuns.flatMap(({ entry, state }): PendingFixRun[] =>
        state === "completed" || state === "archived"
          ? []
          : [
              {
                qualifiedName: runKey(entry.namespace, entry.shortName),
                shortName: entry.shortName,
                finished: state === "review_open",
              },
            ],
      );
      return pending.length === 0
        ? Effect.void
        : Effect.fail(blockedByFixRuns(runKey(namespace, shortName), pending));
    });

    const archived: string[] = [];
    const warnings: string[] = [];
    for (const { entry, state } of fixRuns) {
      if (state !== "completed") continue;
      const qualified = runKey(entry.namespace, entry.shortName);
      const decoded = decodeShortName(entry.shortName);
      const done = Result.isFailure(decoded)
        ? Result.fail({ message: `\`${entry.shortName}\` is no short name` })
        : yield* Effect.result(
            archiveRun(namespace, decoded.success, stateRoot, repoRoot, opts, () => Effect.void),
          );
      if (Result.isSuccess(done)) archived.push(qualified);
      else {
        const first = done.failure.message.split("\n", 1)[0] ?? "";
        warnings.push(`fix run \`${qualified}\` was not archived with it: ${first}`);
      }
    }
    return { fixRuns: archived, warnings };
  });
}

/** Archive one run. `guard` runs once the lock is checked, before anything is moved. */
function archiveRun(
  namespace: string,
  shortName: ShortName,
  stateRoot: string,
  repoRoot: string,
  opts: ArchiveOptions,
  guard: () => Effect.Effect<void, ArchiveBlockedByFixRunError>,
): Effect.Effect<
  void,
  | FsError
  | GitError
  | ShellError
  | SetupCommandFailedError
  | RegistryCorruptionError
  | ArchiveBlockedByDirtyWorktreeError
  | ArchiveBlockedByFixRunError
  | ArchiveRefusedError
  | LockConflictError
  | LegacyRunRefusedError,
  FileSystem | Git | Shell | Lock | SystemTelemetry
> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const git = yield* Git;
    const lock = yield* Lock;
    const runPath = join(stateRoot, "runs", runKey(namespace, shortName));

    // 0. Refuse a run an earlier phax started, before anything is moved, patched or registered.
    yield* refuseLegacyRun(runPath);

    // 1. Refuse when lock is active
    const qualifiedKey = runKey(namespace, shortName);
    const lockStatus = yield* lock.status(qualifiedKey);
    if (lockStatus.kind === "active") {
      return yield* Effect.fail(
        new LockConflictError({
          message: [
            `run \`${qualifiedKey}\` is locked by pid ${lockStatus.pid}`,
            "help: release the lock first, or use `phax unlock`",
          ].join("\n"),
          shortName: qualifiedKey,
          lockPath: join(stateRoot, "locks", `${qualifiedKey}.lock`),
          lockingPid: lockStatus.pid,
        }),
      );
    }

    // 1b. Refuse a run that a fix run still targets, whatever --force says.
    yield* guard();

    // 2. Find the final worktree path from phase statuses
    const infoResult = yield* Effect.sync(() => resolveRun(namespace, shortName, stateRoot));

    const worktreePath =
      Result.isSuccess(infoResult) && infoResult.success.worktreePath
        ? (infoResult.success.worktreePath as WorktreePath)
        : undefined;

    const runState = Result.isSuccess(infoResult) ? infoResult.success.runState : undefined;
    const finished = runState === "review_open" || runState === "completed";

    // 3. Check final worktree cleanliness (finished runs without --force only).
    //    An unfinished run never reaches this guard: the reducer rejects it before
    //    MoveRunToArchive is emitted, and --force bypasses cleanliness entirely.
    if (worktreePath && !opts.force && finished) {
      const worktreeExists = yield* fs.exists(worktreePath);
      if (worktreeExists) {
        const isClean = yield* git.worktreeIsClean(worktreePath);
        if (!isClean) {
          return yield* Effect.fail(
            new ArchiveBlockedByDirtyWorktreeError({
              message: [
                "the worktree has uncommitted changes",
                `  at: ${worktreePath}`,
                "help: commit or stash the changes, or use `--force`",
              ].join("\n"),
              worktreePath,
            }),
          );
        }
      }
    }

    // Patch each phase binding to 'archived' before the folder is moved.
    // No-op when a phase has no binding (patchAgentBindingStatus catches internally).
    if (Result.isSuccess(infoResult)) {
      for (const phaseStatus of infoResult.success.phaseStatuses) {
        const phaseFolderPath = join(runPath, phaseStatus.phaseId);
        yield* Effect.promise(() => patchAgentBindingStatus(phaseFolderPath, "archived"));
      }
    }

    // 4. Dispatch RunArchiveRequested. The reducer is the source of truth for
    //    which states allow archiving: review_open and completed always succeed;
    //    created, failed, interrupted, rate_limited, and stopped succeed only
    //    when force is set; running and archived are always refused. A non-Handled
    //    disposition surfaces as ArchiveRefusedError with the reducer's reason.
    //    On Handled, the reducer emits MoveRunToArchive effects and the dispatcher
    //    persists run-status.json.
    //
    //    Both the run folder and the worktrees folder land under a single
    //    umbrella so a user can move the entire archive entry as one unit and
    //    the archivePath registry field stays unambiguous.
    const archivePath = join(stateRoot, "archive", runKey(namespace, shortName));
    const runsTo = join(archivePath, "runs");
    const worktreesFrom = join(stateRoot, "worktrees", runKey(namespace, shortName));
    const worktreesTo = join(archivePath, "worktrees");

    // Only include the worktrees pair when the source directory exists.
    const worktreesDirExists = yield* fs.exists(worktreesFrom);

    const result = yield* dispatch(
      {
        eventId: randomUUID(),
        occurredAt: new Date().toISOString(),
        run: shortName as unknown as RunId,
        type: "RunArchiveRequested",
        force: opts.force ?? false,
        from: runPath,
        to: runsTo,
        worktreesFrom: worktreesDirExists ? worktreesFrom : undefined,
        worktreesTo: worktreesDirExists ? worktreesTo : undefined,
      },
      { runPath, shortName },
    );
    if (result.disposition !== "Handled") {
      return yield* Effect.fail(
        new ArchiveRefusedError({
          message: `run \`${qualifiedKey}\` ${result.reason ?? "cannot be archived"}`,
          shortName: qualifiedKey,
          state: result.stateBefore.run,
        }),
      );
    }

    // 5. Prune git's stale worktree admin records. This is safe to call even
    //    if no worktrees were moved — git worktree prune is a no-op when
    //    nothing is stale.
    yield* git.pruneWorktrees(repoRoot).pipe(Effect.ignore);

    // 6. Update registry index (run-status.json is already written by the
    //    dispatcher above; this call only refreshes the central registry.json).
    //    archivePath points at the umbrella directory, not the runs subfolder.
    yield* setRunStatus(stateRoot, namespace, shortName, {
      state: "archived",
      archivePath,
    });
    return undefined;
  });
}
