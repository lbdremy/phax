import { Effect } from "effect";
import type { BranchName, ClaudeSessionId, WorktreePath } from "../domain/branded.js";
import type {
  AgentInvocationCompleted,
  CleanupCompleted,
  CommitCreated,
  GateFailed,
  GatePassed,
  PhaxEventBase,
  RateLimitDetected,
  WorktreeCreated,
} from "../domain/events.js";
import type {
  ArchiveBlockedByDirtyWorktreeError,
  AgentInvocationError,
  AgentSessionFailedError,
  LegacyRunRefusedError,
  PhaseHadNoChangesError,
  PhaseMadeNoPlannedChangesError,
  RegistryCorruptionError,
  SecurityEnforcementError,
} from "../domain/errors.js";
import {
  SetupCommandFailedError,
  type GateStepRefusedError,
  type GateStepWroteError,
} from "../domain/errors.js";
import { Backend, type AgentRunOptions } from "../ports/backend.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import { Shell, type ShellError } from "../ports/shell.js";
import { SystemTelemetry } from "../ports/systemTelemetry.js";
import { reportGitFailure } from "./telemetry/reportBuilders.js";
import { cleanupPhase, type CleanupPhaseOptions } from "./cleanup.js";
import { commitPhase, type CommitPhaseOptions } from "./commit.js";
import { runGates } from "./gates.js";
import type { GateStep } from "../schemas/phaxConfig.js";

export function adaptAgentRun(
  prompt: string,
  options: AgentRunOptions,
  base: PhaxEventBase,
): Effect.Effect<
  AgentInvocationCompleted | RateLimitDetected,
  AgentInvocationError | AgentSessionFailedError | SecurityEnforcementError | FsError,
  Backend
> {
  return Backend.pipe(
    Effect.flatMap((backend) =>
      backend.runAgent(prompt, options).pipe(
        Effect.map((result): AgentInvocationCompleted => ({
          ...base,
          type: "AgentInvocationCompleted",
          sessionId: result.sessionId,
        })),
        Effect.catchTag("RateLimitError", (e): Effect.Effect<RateLimitDetected, never> =>
          Effect.succeed({
            ...base,
            type: "RateLimitDetected",
            kind: "rate_limit",
            resetAt: e.resetAt,
            cause: e,
          }),
        ),
        Effect.catchTag("UsageLimitError", (e): Effect.Effect<RateLimitDetected, never> =>
          Effect.succeed({
            ...base,
            type: "RateLimitDetected",
            kind: "usage_limit",
            resetAt: e.resetAt,
            cause: e,
          }),
        ),
      ),
    ),
  );
}

export function adaptAgentResume(
  sessionId: ClaudeSessionId,
  prompt: string,
  options: AgentRunOptions,
  base: PhaxEventBase,
): Effect.Effect<
  AgentInvocationCompleted | RateLimitDetected,
  AgentInvocationError | AgentSessionFailedError | SecurityEnforcementError | FsError,
  Backend
> {
  return Backend.pipe(
    Effect.flatMap((backend) =>
      backend.resumeAgentSession(sessionId, prompt, options).pipe(
        Effect.map((result): AgentInvocationCompleted => ({
          ...base,
          type: "AgentInvocationCompleted",
          sessionId: result.sessionId,
        })),
        Effect.catchTag("RateLimitError", (e): Effect.Effect<RateLimitDetected, never> =>
          Effect.succeed({
            ...base,
            type: "RateLimitDetected",
            kind: "rate_limit",
            resetAt: e.resetAt,
            cause: e,
          }),
        ),
        Effect.catchTag("UsageLimitError", (e): Effect.Effect<RateLimitDetected, never> =>
          Effect.succeed({
            ...base,
            type: "RateLimitDetected",
            kind: "usage_limit",
            resetAt: e.resetAt,
            cause: e,
          }),
        ),
      ),
    ),
  );
}

export function adaptGateRun(
  steps: readonly GateStep[],
  cwd: string,
  attemptLogPath: string,
  gateRequest: string,
  attempt: number,
  base: PhaxEventBase,
): Effect.Effect<
  GatePassed | GateFailed,
  GateStepRefusedError | GateStepWroteError | FsError | ShellError | GitError,
  Shell | FileSystem
> {
  // No before-gate step and no gate-only-reads watch here: a GateStepWroteError
  // or a GitError cannot occur, but runGates' type carries them.
  return runGates({ steps, cwd, attemptLogPath, gateRequest }).pipe(
    Effect.map((): GatePassed => ({ ...base, type: "GatePassed", attempt })),
    Effect.catchTag("GateFailedError", (e): Effect.Effect<GateFailed, never> =>
      Effect.succeed({
        ...base,
        type: "GateFailed",
        failedStep: e.failedStep,
        command: e.command,
        exitCode: e.exitCode,
        protectedChanges: [],
        logPath: e.logPath,
        attempt,
      }),
    ),
  );
}

export function adaptCommit(
  opts: CommitPhaseOptions,
  base: PhaxEventBase,
): Effect.Effect<
  CommitCreated,
  | GitError
  | ShellError
  | FsError
  | SetupCommandFailedError
  | RegistryCorruptionError
  | LegacyRunRefusedError
  | PhaseHadNoChangesError
  | PhaseMadeNoPlannedChangesError,
  Git | Shell | FileSystem | SystemTelemetry
> {
  return commitPhase(opts).pipe(
    Effect.map((result): CommitCreated => ({
      ...base,
      type: "CommitCreated",
      hash: result.commitHash,
    })),
  );
}

export function adaptCleanup(
  opts: CleanupPhaseOptions,
  base: PhaxEventBase,
): Effect.Effect<
  CleanupCompleted | null,
  | SetupCommandFailedError
  | ArchiveBlockedByDirtyWorktreeError
  | GitError
  | ShellError
  | FsError
  | RegistryCorruptionError
  | LegacyRunRefusedError,
  Git | Shell | FileSystem | SystemTelemetry
> {
  if (opts.isFinalPhase) {
    return Effect.succeed(null);
  }
  return cleanupPhase(opts).pipe(
    Effect.map((): CleanupCompleted => ({ ...base, type: "CleanupCompleted" })),
  );
}

export function adaptWorktreeCreate(
  branch: BranchName,
  path: WorktreePath,
  repoRoot: string,
  base: PhaxEventBase,
): Effect.Effect<WorktreeCreated, GitError, Git | SystemTelemetry> {
  return Git.pipe(
    Effect.flatMap((git) =>
      git.addWorktree(branch, path, repoRoot).pipe(
        Effect.map((): WorktreeCreated => ({ ...base, type: "WorktreeCreated", path })),
        Effect.tapError((e: GitError) =>
          SystemTelemetry.pipe(
            Effect.flatMap((telemetry) =>
              telemetry.recordError(
                reportGitFailure(e, {
                  runId: base.run,
                  ...(base.phase !== undefined ? { operationId: base.phase as string } : {}),
                  adapter: "git",
                  operation: "worktree.create",
                }),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}
