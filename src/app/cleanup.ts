import { Effect } from "effect";
import { randomUUID } from "node:crypto";
import type { PhaseId, RunId, WorktreePath } from "../domain/branded.js";
import {
  CleanupDirtyWorktreeError,
  type LegacyRunRefusedError,
  RegistryCorruptionError,
  SetupCommandFailedError,
} from "../domain/errors.js";
import type { PhaxEvent } from "../domain/events.js";
import { dirtyPathKind, dirtyWorktreeLines } from "../domain/workingTree.js";
import { phaxStep } from "../domain/nextSteps/step.js";
import { Git, type GitError } from "../ports/git.js";
import { Shell, type ShellError } from "../ports/shell.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { SystemTelemetry } from "../ports/systemTelemetry.js";
import { dispatch } from "./dispatcher.js";
import { run as runEffect } from "./effectRunner.js";

export interface CleanupPhaseOptions {
  readonly worktreePath: WorktreePath;
  readonly phaseFolderPath: string;
  readonly cleanupCommands: readonly string[];
  readonly repoRoot: string;
  readonly isFinalPhase: boolean;
  /** Run folder; the dispatcher reads run-status.json from here. */
  readonly runPath: string;
  /** Run short name, for dispatch context and event base. */
  readonly shortName: string;
  /** Current phase id, for dispatch context and event base. */
  readonly phaseId: string;
}

export function cleanupPhase(
  opts: CleanupPhaseOptions,
): Effect.Effect<
  void,
  | SetupCommandFailedError
  | CleanupDirtyWorktreeError
  | GitError
  | ShellError
  | FsError
  | RegistryCorruptionError
  | LegacyRunRefusedError,
  Git | Shell | FileSystem | SystemTelemetry
> {
  const {
    worktreePath,
    phaseFolderPath,
    cleanupCommands,
    isFinalPhase,
    runPath,
    shortName,
    phaseId,
  } = opts;

  return Effect.gen(function* () {
    if (isFinalPhase) {
      return undefined;
    }

    const git = yield* Git;

    const isClean = yield* git.worktreeIsClean(worktreePath);
    if (!isClean) {
      const entries = yield* git.workingTreeStatus(worktreePath);
      const dirtyPaths = entries.map((entry) => ({
        kind: dirtyPathKind(entry.status),
        path: entry.path,
      }));
      const lines = [
        "the worktree has changes after the phase commit, so cleanup cannot run",
        ...dirtyWorktreeLines({ worktreePath, shortName, dirtyPaths }),
      ];
      return yield* Effect.fail(
        new CleanupDirtyWorktreeError({
          message: lines.join("\n"),
          // The last line is the resume, which the step holds.
          problemText: lines.slice(0, -1).join("\n"),
          steps: [
            phaxStep(
              ["resume", shortName, "--yes"],
              "Resume the run, once the worktree is back to the phase commit.",
              "none",
            ),
          ],
          worktreePath,
          dirtyPaths,
        }),
      );
    }

    const dispatchCtx = { runPath, shortName, phaseFolderPath, phaseId } as const;
    const runnerCtx = { runPath, phaseFolderPath, phaseId, shortName } as const;

    const baseEvent = () => ({
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      run: shortName as RunId,
      phase: phaseId as PhaseId,
    });

    const startedEvent: PhaxEvent = { ...baseEvent(), type: "CleanupStarted" };
    yield* dispatch(startedEvent, dispatchCtx);

    yield* runEffect(
      { type: "RunCleanupShell", commands: cleanupCommands, cwd: worktreePath },
      runnerCtx,
    );

    const completedEvent: PhaxEvent = { ...baseEvent(), type: "CleanupCompleted" };
    yield* dispatch(completedEvent, dispatchCtx);
    return undefined;
  });
}
