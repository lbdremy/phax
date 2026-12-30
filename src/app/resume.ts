import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { Effect, Result } from "effect";
import type { RunId, ShortName } from "../domain/branded.js";
import { countCompletedPhases } from "../domain/completedPhases.js";
import { holdsPhase } from "../domain/hold.js";
import { interpret } from "../domain/reducer.js";
import { TERMINAL_PHASE_STATES } from "../domain/state.js";
import type { PhaxState } from "../domain/state.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import type { RunHold, RunStatus, PhaseStatus } from "../schemas/status.js";
import type { AppliedFinish } from "../domain/finish/resolveFinish.js";
import { resolveRun, findCurrentPhase } from "./resolveRunInfo.js";
import { composePhaxState } from "./phaxState.js";
import type { RunReviewInfo } from "../domain/runReviewInfo.js";
import { committedHandoffIsValid } from "./handoffInjection.js";
import { currentSchemaUrl, withSchemaUrl } from "../schemas/persisted.js";
import {
  ConfigSnapshotUnreadableError,
  type ConfigValidationError,
  type LegacyRunRefusedError,
  RunRefUnresolvedError,
  helpWith,
  type Remedy,
} from "../domain/errors.js";
import { commandLine } from "../domain/nextSteps/render.js";
import { phaxStep, type RunnableStep } from "../domain/nextSteps/step.js";
import { readRunStatusForWrite, writeRunStatus } from "./runStatusStore.js";
import { runKey } from "../domain/runRef.js";
import { profileOrigin } from "../domain/config/profileOrigin.js";
import type { SecurityMode } from "../domain/security/types.js";
import type { ConfigSnapshot } from "../schemas/configSnapshot.js";
import { DEFAULT_SECURITY_PROFILE } from "../schemas/securityConfig.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import {
  ConfigSnapshotOlderLayersError,
  configSnapshotPath,
  olderSnapshotRefusal,
  readConfigSnapshot,
  reloadConfigSnapshot,
  resolveConfigSnapshot,
  takeConfigSnapshot,
} from "./configSnapshot.js";
import type { LoadedConfig } from "./loadConfig.js";
import type { UsableHome } from "./phaxHome.js";
import { resolveRunRef } from "./resolveRunRef.js";

export type ResumeRefusalReason =
  | RunStatus["state"]
  | "no_pending_phases"
  | "missing_worktree"
  | "handoff_unrecoverable"
  | "run_not_found";

/**
 * What a committed start phase still owes before the run goes on: nothing,
 * its handoff turn (cut short by a limit), or what follows a valid handoff
 * (its pulled briefs, its record and its cleanup), which never ran when the
 * handoff was written by hand.
 */
export type OwedStep = "none" | "handoff" | "post-handoff";

export interface ResumeDecision {
  readonly shortName: string;
  readonly nextPhaseId: string;
  readonly nextPhaseIndex: number;
  readonly fromState: string;
  readonly worktreePath: string | undefined;
  /** Phases that were skipped (produced no changes) and will be bypassed on resume. */
  readonly skippedPhaseIds: readonly string[];
  /** What the start phase owes first; `none` for every phase that is not committed. */
  readonly owedStep: OwedStep;
}

export interface ResumeRefusal extends Remedy {
  readonly reason: ResumeRefusalReason;
  readonly message: string;
}

/** `phax resume <run> --yes`, for the reason `why` gives. */
const resumeAgainStep = (shortName: string, why: string): RunnableStep =>
  phaxStep(["resume", shortName, "--yes"], why, "none");

/** `phax reset-phase <run> [phase] --yes`: it discards a phase's work, so it is the operator's. */
const resetStep = (words: readonly string[], why: string): RunnableStep =>
  phaxStep(["reset-phase", ...words, "--yes"], why, "operator");

interface NextResumablePhase {
  readonly phaseId: string;
  readonly phaseIndex: number;
  readonly worktreePath: string | undefined;
  readonly owedStep: OwedStep;
}

/**
 * What the resume decision reads from disk besides the run's statuses: the
 * run's recorded hold, `readOwedHandoffs` of the run, and which of the
 * phases' recorded worktrees still exist (`readPresentWorktrees`).
 */
export interface ResumeFacts {
  readonly hold: RunHold;
  readonly owedHandoffs: ReadonlySet<string>;
  readonly presentWorktrees: ReadonlySet<string>;
}

/** The resume decision, with the count of the run's phases that committed. */
export interface ResumeInspection {
  readonly decision: Result.Result<ResumeDecision, ResumeRefusal>;
  /** `countCompletedPhases` of the run's statuses, for a run already at review. */
  readonly completedPhaseCount: number;
}

/**
 * What a phase owes on resume, by its status. A committed phase in
 * `owedHandoffs` owes its handoff turn. A non-final committed phase outside
 * the hold whose stop is null and whose handoff is valid owes what follows
 * the handoff: every such phase moves on to its cleanup in the same
 * invocation, so a persisted one means its handoff was written by hand after
 * the turn was cut short, or an interrupt came before its cleanup.
 *
 * Either is owed only by the last phase of the run with a status on disk.
 * phax before 0.27 read a non-final `committed` phase as finished, and its
 * resume went on to the next phase, leaving that phase `committed` for good.
 * Such a phase keeps that reading (`none`): re-entering it would rewrite a
 * phase whose successors already ran, and run those successors again.
 */
function owedStepOf(
  status: PhaseStatus,
  isFinal: boolean,
  laterPhaseStarted: boolean,
  hold: RunHold,
  owedHandoffs: ReadonlySet<string>,
): OwedStep {
  if (status.state !== "committed" || laterPhaseStarted) return "none";
  if (owedHandoffs.has(status.phaseId)) return "handoff";
  if (!isFinal && status.stop === null && !holdsPhase(hold, status.phaseId)) {
    return "post-handoff";
  }
  return "none";
}

/**
 * Walk `planPhases` in order and return the first phase that is either
 * (a) non-terminal on disk, or (b) has no on-disk status yet (not started).
 *
 * This correctly handles the case where a phase was skipped (terminal) and the
 * *next* phase has no folder on disk — the old phaseStatuses-only scan would
 * miss it and report "no resumable phases".
 *
 * One state is terminal for a non-final phase but resumable for the final one:
 * `committed`. A non-final phase proceeds committed → cleanup, so a persisted
 * `committed` there is terminal. The *final* phase, however, is left `committed`
 * when the run paused at artifact completion (ArtifactCompletionFailed) — that
 * pause is resumable (executePlan re-enters the completion step), so it must be
 * surfaced here rather than reported as "no resumable phases".
 *
 * A non-final `committed` phase of the run's hold whose stop is still null is
 * resumable too: its hold point failed or was interrupted before the stop, and
 * executePlan re-enters it there. So is a non-final `committed` phase whose
 * stop is closed, of either cause: its close was interrupted before the
 * cleanup, and executePlan finishes what it still owes.
 *
 * A non-final `committed` phase in `owedHandoffs` is resumable as well: its
 * handoff turn was cut short (a limit inside it leaves the run running), and
 * executePlan re-runs only that turn before going on. So is one outside the
 * hold whose handoff is valid but whose record and cleanup never ran (a
 * handoff written by hand): executePlan runs only those (`owedStepOf`). Both
 * hold only for the last phase with a status: an earlier `committed` phase
 * was left so by an older phax, and stays terminal.
 */
export function findNextResumablePhase(
  phaseStatuses: readonly PhaseStatus[],
  planPhases: readonly { id: string; title: string }[],
  hold: RunHold,
  owedHandoffs: ReadonlySet<string>,
): NextResumablePhase | undefined {
  if (planPhases.length > 0) {
    const statusByPhaseId = new Map(phaseStatuses.map((p) => [p.phaseId, p]));
    for (let i = 0; i < planPhases.length; i++) {
      const planPhase = planPhases[i];
      if (!planPhase) continue;
      const status = statusByPhaseId.get(planPhase.id);
      if (!status) {
        // No on-disk folder yet — this phase hasn't started.
        return {
          phaseId: planPhase.id,
          phaseIndex: i,
          worktreePath: undefined,
          owedStep: "none",
        };
      }
      const isFinalPlanPhase = i === planPhases.length - 1;
      const owesHeldStop =
        !isFinalPlanPhase &&
        status.state === "committed" &&
        status.stop === null &&
        holdsPhase(hold, status.phaseId);
      // A non-final `committed` phase whose stop is closed, of either cause: a
      // close was interrupted between its state event and its cleanup.
      const owesClosedStopCleanup =
        !isFinalPlanPhase && status.state === "committed" && status.stop?.status === "closed";
      const laterPhaseStarted = planPhases
        .slice(i + 1)
        .some((later) => statusByPhaseId.has(later.id));
      const owedStep = owedStepOf(status, isFinalPlanPhase, laterPhaseStarted, hold, owedHandoffs);
      const resumable =
        !TERMINAL_PHASE_STATES.has(status.state) ||
        (isFinalPlanPhase && status.state === "committed") ||
        owesHeldStop ||
        owesClosedStopCleanup ||
        owedStep !== "none";
      if (resumable) {
        return {
          phaseId: status.phaseId,
          phaseIndex: status.phaseIndex,
          worktreePath: status.worktreePath,
          owedStep,
        };
      }
    }
    return undefined;
  }

  // Fallback when no plan is available: scan phaseStatuses directly.
  const found = phaseStatuses.find((p) => !TERMINAL_PHASE_STATES.has(p.state));
  return found
    ? {
        phaseId: found.phaseId,
        phaseIndex: found.phaseIndex,
        worktreePath: found.worktreePath,
        owedStep: "none",
      }
    : undefined;
}

function refusalMessageForRunState(shortName: string, runState: RunStatus["state"]): string {
  switch (runState) {
    case "review_open":
      return `run \`${shortName}\` is open for review`;
    case "archived":
      return `run \`${shortName}\` has been archived and cannot be resumed`;
    case "completed":
      return `run \`${shortName}\` is already completed, because all its phases have been executed`;
    case "stopped":
      return [`run \`${shortName}\` was stopped`, "help: create a new run to restart"].join("\n");
    case "created":
      return `run \`${shortName}\` has not been started yet and cannot be resumed`;
    // interrupted, rate_limited and awaiting_review (whose resume closes the
    // stop) are resumable, so they have no refusal message of their own.
    default:
      return `run \`${shortName}\` cannot be resumed from state \`${runState}\``;
  }
}

/** The refusal of a failed run: reset its failed phase, then resume when that phase is known. */
function failedRunRefusal(shortName: string, phaseId: string | undefined): ResumeRefusal {
  const problemText = `run \`${shortName}\` failed and cannot be resumed`;
  if (phaseId === undefined) {
    const reset = resetStep(
      [shortName],
      "Recover a specific phase. A new run is the other way to try again.",
    );
    return {
      reason: "failed",
      message: `${problemText}\n${helpWith("use ", reset, " to recover a specific phase, or create a new run to try again")}`,
      problemText,
      steps: [reset],
    };
  }
  const reset = resetStep([shortName, phaseId], "Reset the failed phase.");
  const resume = resumeAgainStep(shortName, "Then resume the run.");
  return {
    reason: "failed",
    message: `${problemText}\n${helpWith("run ", reset, `, then \`${commandLine(resume.argv)}\``)}`,
    problemText,
    steps: [reset, resume],
  };
}

export function canResume(state: PhaxState): boolean {
  const disposition = interpret(state, {
    type: "RunResumeRequested",
    eventId: randomUUID(),
    occurredAt: new Date().toISOString(),
    run: "" as RunId,
  });
  return disposition.kind === "Handled" || disposition.kind === "Ignored";
}

/**
 * Refuses the resume of a phase that owes its handoff when the handoff turn
 * cannot run again: its worktree or its session id is gone. Names what is
 * gone and the remedy for that case. Null when the turn can run.
 */
function handoffUnrecoverable(
  info: RunReviewInfo,
  status: PhaseStatus,
  isFinal: boolean,
  presentWorktrees: ReadonlySet<string>,
): ResumeRefusal | null {
  const worktreeGone =
    status.worktreePath === undefined || !presentWorktrees.has(status.worktreePath);
  const sessionGone = status.claudeSessionId === undefined;
  if (!worktreeGone && !sessionGone) return null;
  const { shortName } = info;
  const worktree = status.worktreePath ?? "(none recorded)";
  // A deleted worktree directory stays registered in git, and `git worktree
  // add` refuses a missing but registered worktree until it is pruned.
  const restore = `\`git worktree prune\` then \`git worktree add ${worktree} ${status.branchName}\``;
  const resume = resumeAgainStep(
    shortName,
    sessionGone
      ? "Resume the run, once that is done."
      : "Resume the run, once the worktree is restored: phax then writes the handoff itself.",
  );
  const resumeAgain = commandLine(resume.argv);
  const gone = [
    ...(worktreeGone ? [`  its worktree \`${worktree}\` no longer exists`] : []),
    ...(sessionGone ? ["  no session id is recorded for it"] : []),
  ];
  const head = `phase \`${status.phaseId}\` of run \`${shortName}\` committed, but its handoff turn did not finish`;
  const edits = sessionGone
    ? [
        `help: write \`${join(info.runPath, status.phaseId, "phase-handoff.json")}\` by hand as a \`phase-handoff\` document (${currentSchemaUrl("phase-handoff")})`,
        // Completion runs in the final phase's worktree.
        ...(worktreeGone && isFinal
          ? [`  restore its worktree too, because completing the run needs it: ${restore}`]
          : []),
      ]
    : [`help: restore it with ${restore}`];
  const then = sessionGone
    ? [...edits, `  then run \`${resumeAgain}\``]
    : [`${edits[0]}, then run \`${resumeAgain}\`, and phax writes the handoff itself`];
  return {
    reason: "handoff_unrecoverable",
    message: [head, ...gone, ...then].join("\n"),
    problemText: [head, ...gone, ...edits].join("\n"),
    steps: [resume],
  };
}

/**
 * The resume decision for a resolved run, from what `facts` read of it. The
 * recorded hold makes a held phase whose stop is still owed the start phase.
 * A committed phase in `owedHandoffs` is the start phase, or refused when its
 * handoff turn cannot run again. A worktree missing from `presentWorktrees`
 * refuses the start phase, except for a phase that owes only what follows its
 * handoff: its cleanup has nothing left to clean.
 */
export function inspectResumeFromInfo(
  info: RunReviewInfo,
  facts: ResumeFacts,
): Result.Result<ResumeDecision, ResumeRefusal> {
  const { shortName } = info;
  const { hold, owedHandoffs, presentWorktrees } = facts;

  const currentPhase = findCurrentPhase(info.phaseStatuses);
  const state = composePhaxState(info.runState as RunStatus["state"], info.lastError, currentPhase);

  const disposition = interpret(state, {
    type: "RunResumeRequested",
    eventId: randomUUID(),
    occurredAt: new Date().toISOString(),
    run: info.runId as unknown as RunId,
  });

  if (disposition.kind !== "Handled" && disposition.kind !== "Ignored") {
    const failedPhases = info.phaseStatuses.filter((status) => status.state === "failed");
    const failedPhase = failedPhases.length === 1 ? failedPhases[0] : undefined;
    return Result.fail(
      state.run === "failed"
        ? failedRunRefusal(shortName, failedPhase?.phaseId)
        : {
            reason: state.run as ResumeRefusalReason,
            message: refusalMessageForRunState(shortName, state.run as RunStatus["state"]),
          },
    );
  }

  const nextPhase = findNextResumablePhase(info.phaseStatuses, info.planPhases, hold, owedHandoffs);
  if (!nextPhase) {
    return Result.fail({
      reason: "no_pending_phases",
      message: `run \`${shortName}\` has no phase to resume, because all its phases are committed or skipped`,
    });
  }

  // Before the generic worktree check, so the refusal names its remedy.
  const owingStatus =
    nextPhase.owedStep === "handoff"
      ? info.phaseStatuses.find((p) => p.phaseId === nextPhase.phaseId)
      : undefined;
  if (owingStatus !== undefined) {
    // The plan's last phase; `finalPhaseId` is only the last phase on disk.
    const finalPhaseId = info.planPhases.at(-1)?.id ?? info.finalPhaseId;
    const refusal = handoffUnrecoverable(
      info,
      owingStatus,
      owingStatus.phaseId === finalPhaseId,
      presentWorktrees,
    );
    if (refusal !== null) return Result.fail(refusal);
  }

  if (
    nextPhase.owedStep !== "post-handoff" &&
    nextPhase.worktreePath !== undefined &&
    !presentWorktrees.has(nextPhase.worktreePath)
  ) {
    return Result.fail({
      reason: "missing_worktree",
      message: [
        `the worktree of phase \`${nextPhase.phaseId}\` no longer exists, so the run cannot be resumed automatically`,
        `  at: ${nextPhase.worktreePath}`,
      ].join("\n"),
    });
  }

  const skippedPhaseIds = info.phaseStatuses
    .filter((p) => p.state === "skipped" && p.phaseIndex < nextPhase.phaseIndex)
    .map((p) => p.phaseId);

  return Result.succeed({
    shortName,
    nextPhaseId: nextPhase.phaseId,
    nextPhaseIndex: nextPhase.phaseIndex,
    fromState: info.runState,
    worktreePath: nextPhase.worktreePath,
    skippedPhaseIds,
    owedStep: nextPhase.owedStep,
  });
}

/**
 * The resume decision for a resolved run whose recorded hold is `hold`: reads
 * the owed handoffs and the present worktrees through the FileSystem port,
 * decides, and counts the run's committed phases. Fails when a handoff or a
 * worktree cannot be checked.
 */
export function inspectResumeOfRun(
  info: RunReviewInfo,
  hold: RunHold,
): Effect.Effect<ResumeInspection, FsError, FileSystem> {
  return Effect.gen(function* () {
    const owedHandoffs = yield* readOwedHandoffs(info.runPath, info.phaseStatuses);
    const presentWorktrees = yield* readPresentWorktrees(info.phaseStatuses);
    return {
      decision: inspectResumeFromInfo(info, { hold, owedHandoffs, presentWorktrees }),
      completedPhaseCount: countCompletedPhases(info.phaseStatuses),
    };
  });
}

export function inspectResume(
  namespace: string,
  shortName: ShortName,
  stateRoot: string,
): Effect.Effect<Result.Result<ResumeDecision, ResumeRefusal>, never, FileSystem> {
  const infoResult = resolveRun(namespace, shortName, stateRoot);
  if (Result.isFailure(infoResult)) {
    return Effect.succeed(
      Result.fail({
        reason: "run_not_found",
        message: `run \`${shortName}\` is not found: ${infoResult.failure}`,
      }),
    );
  }
  const info = infoResult.success;
  return readRunHold(info.runPath).pipe(
    Effect.flatMap((hold) => inspectResumeOfRun(info, hold)),
    Effect.match({
      onFailure: (error): Result.Result<ResumeDecision, ResumeRefusal> =>
        Result.fail({ reason: "run_not_found", message: error.message }),
      onSuccess: (inspection) => inspection.decision,
    }),
  );
}

/** The recorded worktree paths of the run's phases that exist on disk. */
export function readPresentWorktrees(
  phaseStatuses: readonly Pick<PhaseStatus, "worktreePath">[],
): Effect.Effect<ReadonlySet<string>, FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const present = new Set<string>();
    for (const { worktreePath } of phaseStatuses) {
      if (worktreePath !== undefined && (yield* fs.exists(worktreePath))) {
        present.add(worktreePath);
      }
    }
    return present;
  });
}

/**
 * The ids of the run's phases that owe their handoff: `committed`, with no
 * stop, and no valid handoff in their run folder (a phase-handoff.json that
 * reads, or, with none, an earlier release's four-section phase-handoff.md).
 * executePlan's re-entry applies the same predicate, `committedHandoffIsValid`.
 */
export function readOwedHandoffs(
  runPath: string,
  phaseStatuses: readonly Pick<PhaseStatus, "phaseId" | "state" | "stop">[],
): Effect.Effect<ReadonlySet<string>, FsError, FileSystem> {
  return Effect.gen(function* () {
    const owed = new Set<string>();
    for (const status of phaseStatuses) {
      if (status.state !== "committed" || status.stop !== null) continue;
      if (!(yield* committedHandoffIsValid(join(runPath, status.phaseId)))) {
        owed.add(status.phaseId);
      }
    }
    return owed;
  });
}

/**
 * The hold recorded in the run's run-status.json, read for the run a resume
 * writes, through the run-status store: a run an earlier phax started is
 * refused (LegacyRunRefusedError). Fails with the reader's message when the
 * file cannot be read or decoded.
 */
export function readRunHold(
  runPath: string,
): Effect.Effect<RunHold, FsError | LegacyRunRefusedError, FileSystem> {
  return readRunStatusForWrite(runPath).pipe(Effect.map((status) => status.hold));
}

/**
 * Rewrites the finish run-status.json records: a resume with `--reload-config` re-applied the
 * run's finish over the reloaded settings, and writes it once the resume is cleared, beside the
 * reloaded snapshot. Read and written through the run-status store, so a run an earlier phax
 * started is refused (LegacyRunRefusedError).
 */
export function recordResumedFinish(
  runPath: string,
  finish: AppliedFinish,
): Effect.Effect<void, FsError | LegacyRunRefusedError, FileSystem> {
  return Effect.gen(function* () {
    const current = yield* readRunStatusForWrite(runPath);
    const updated: RunStatus = { ...current, finish, updatedAt: new Date().toISOString() };
    // Stamped `$schema` without a status encoder, as resetPhase writes it: the architectural
    // guard reserves those for the dispatcher and the effect runner.
    yield* writeRunStatus(runPath, withSchemaUrl("run-status", updated));
  });
}

/** Where a resume's configuration comes from, as `phax resume` says it. */
export type ResumeConfigSource =
  /** The run's config-snapshot.json, taken at `takenAt`. */
  | { readonly kind: "snapshot"; readonly takenAt: string }
  /** The run had no snapshot (started before config-snapshot.json existed): one was taken now. */
  | { readonly kind: "taken-now" }
  /** `--reload-config`: read again from the main checkout's files, absolute paths. */
  | {
      readonly kind: "reloaded";
      readonly project: string;
      readonly localOverlay: string | null;
      readonly changed: boolean;
    };

/** Where the resume's `security.profile` is set, and what the run's snapshot said before. */
export interface ResumeConfigProfile {
  /** The file that sets the configuration's `security.profile`; null when it is the default. */
  readonly file: string | null;
  /** The profile the run's snapshot gave before this resume; null when the run had none. */
  readonly snapshotProfile: SecurityMode | null;
}

/** The configuration a resume runs with, and the snapshot it saves once cleared. */
export interface ResumeConfiguration {
  /** The run's configuration: protection, before-gate steps, gate profiles and the rest. */
  readonly config: ResolvedConfig;
  readonly source: ResumeConfigSource;
  /** Where its `security.profile` is set, and the snapshot's before this resume. */
  readonly profile: ResumeConfigProfile;
  /** The snapshot to write once the resume is cleared; null when the run's one stands. */
  readonly save: ConfigSnapshot | null;
  /** The run folder the snapshot belongs to. */
  readonly runPath: string;
}

export interface ResumeConfigurationInput {
  /** The run reference `phax resume` was given. */
  readonly runRef: string;
  /** The main checkout's configuration, as loaded: it locates the run, and a reload takes it. */
  readonly main: LoadedConfig;
  readonly home: UsableHome;
  /** `--reload-config`. */
  readonly reload: boolean;
  /** The instant a snapshot taken or reloaded now records. */
  readonly now: string;
}

/**
 * The configuration a resume runs with. The main checkout's configuration only locates the run
 * (its state root and namespace). Then: with `reload`, the main checkout's configuration
 * replaces the run's snapshot, its reload recorded with whether the layers changed; otherwise the
 * run's snapshot is resolved through the rules loadConfig runs, reading no config file (a snapshot
 * holding a layer in the 0.47 shape is refused as an unreadable one, naming that layer and
 * `phax resume <run> --reload-config`); and a run
 * with no snapshot takes one from the main checkout. Writes nothing: the snapshot to save is
 * answered, for the caller to write once the resume is cleared, so a refused resume keeps the
 * run's snapshot as it was. The state root stays the one the run was located in.
 */
export function resumeConfiguration(
  input: ResumeConfigurationInput,
): Effect.Effect<
  ResumeConfiguration,
  RunRefUnresolvedError | ConfigSnapshotUnreadableError | ConfigValidationError,
  FileSystem
> {
  return Effect.gen(function* () {
    const main = input.main.config;
    const { stateRoot, repoRoot } = main;
    const { configRoot } = input.main;
    const located = resolveRunRef(input.runRef, main, stateRoot);
    if (Result.isFailure(located)) {
      return yield* Effect.fail(new RunRefUnresolvedError({ message: located.failure.message }));
    }
    const runPath = join(
      stateRoot,
      "runs",
      runKey(located.success.namespace, located.success.shortName),
    );
    const snapshot = yield* readConfigSnapshot(runPath);
    if (snapshot === null) {
      const save = takeConfigSnapshot(input.main, configRoot, input.now);
      const taken: ResumeConfiguration = {
        config: main,
        source: { kind: "taken-now" },
        profile: {
          file: profileOrigin(save, DEFAULT_SECURITY_PROFILE).file,
          snapshotProfile: null,
        },
        save,
        runPath,
      };
      return taken;
    }
    if (input.reload) {
      const save = reloadConfigSnapshot(snapshot, input.main, configRoot, input.now);
      const reloaded: ResumeConfiguration = {
        config: main,
        source: {
          kind: "reloaded",
          project: input.main.files.project,
          localOverlay: input.main.files.localOverlay,
          changed: save.reloads.at(-1)?.changed === true,
        },
        profile: {
          file: profileOrigin(save, DEFAULT_SECURITY_PROFILE).file,
          snapshotProfile: profileOrigin(snapshot, DEFAULT_SECURITY_PROFILE).profile,
        },
        save,
        runPath,
      };
      return reloaded;
    }
    const resolved = resolveConfigSnapshot(snapshot, { repoRoot, configRoot }, input.home);
    if (Result.isFailure(resolved)) {
      const refused = resolved.failure;
      if (refused instanceof ConfigSnapshotOlderLayersError) {
        // A layer in the 0.47 shape: refused as an unreadable snapshot is (exit 2), naming the
        // snapshot, each such layer and `phax resume <run> --reload-config`. Nothing is written.
        const path = configSnapshotPath(runPath);
        return yield* Effect.fail(
          new ConfigSnapshotUnreadableError({
            path,
            ...olderSnapshotRefusal(refused, path, input.runRef),
          }),
        );
      }
      return yield* Effect.fail(refused);
    }
    const fromSnapshot: ResumeConfiguration = {
      config: { ...resolved.success, stateRoot },
      source: { kind: "snapshot", takenAt: snapshot.takenAt },
      profile: {
        file: profileOrigin(snapshot, DEFAULT_SECURITY_PROFILE).file,
        snapshotProfile: profileOrigin(snapshot, DEFAULT_SECURITY_PROFILE).profile,
      },
      save: null,
      runPath,
    };
    return fromSnapshot;
  });
}
