import type { ClaudeSessionId, PhaseId, RunId, WorktreePath } from "./branded.js";
import type { AgentSessionFailedError, RateLimitError, UsageLimitError } from "./errors.js";
import type { LastClose, ReviewStop } from "../schemas/reviewStop.js";
import type { FixRecord } from "../schemas/status.js";
import type { RunReviewInfo } from "./runReviewInfo.js";
import type { NonEmptyArray } from "./routing/priorityOverride.js";
import type { ProviderId } from "./routing/types.js";
import type { NonEmptyProtectedChanges, ProtectedChange } from "./security/protectedPaths.js";
import type { StopCause } from "./state.js";
import type { DirtyPath } from "./workingTree.js";

export interface PhaxEventBase {
  readonly eventId: string;
  readonly occurredAt: string;
  readonly run: RunId;
  readonly phase?: PhaseId | undefined;
  readonly correlationId?: string | undefined;
}

// Run-shaped events
interface RunStarted extends PhaxEventBase {
  readonly type: "RunStarted";
}

interface RunResumeRequested extends PhaxEventBase {
  readonly type: "RunResumeRequested";
}

// A resume's `--provider-priority` that differs from the run's recorded
// priority: recorded in run-status.json with source `flag`, before
// RunResumeRequested, so the restarted phase's first session and every later
// resume route by it. Changes no state.
interface ProviderPriorityRecorded extends PhaxEventBase {
  readonly type: "ProviderPriorityRecorded";
  readonly providers: NonEmptyArray<ProviderId>;
}

interface RunInterruptRequested extends PhaxEventBase {
  readonly type: "RunInterruptRequested";
}

interface RunArchiveRequested extends PhaxEventBase {
  readonly type: "RunArchiveRequested";
  readonly force: boolean;
  readonly from: string;
  readonly to: string;
  /** Source path of the worktrees folder (e.g. ~/.phax/worktrees/{short}). */
  readonly worktreesFrom?: string | undefined;
  /** Destination path inside the archive umbrella (e.g. ~/.phax/archive/{short}/worktrees). */
  readonly worktreesTo?: string | undefined;
}

interface RunFailed extends PhaxEventBase {
  readonly type: "RunFailed";
  readonly cause: unknown;
}

interface FinalReviewOpened extends PhaxEventBase {
  readonly type: "FinalReviewOpened";
  readonly info: RunReviewInfo;
}

interface RunCompleted extends PhaxEventBase {
  readonly type: "RunCompleted";
}

// Phase-shaped events
interface PhaseStartRequested extends PhaxEventBase {
  readonly type: "PhaseStartRequested";
  readonly phaseId: PhaseId;
}

export interface WorktreeCreated extends PhaxEventBase {
  readonly type: "WorktreeCreated";
  readonly path: WorktreePath;
}

interface AgentInvocationStarted extends PhaxEventBase {
  readonly type: "AgentInvocationStarted";
}

export interface AgentInvocationCompleted extends PhaxEventBase {
  readonly type: "AgentInvocationCompleted";
  readonly sessionId: ClaudeSessionId;
}

interface GateStarted extends PhaxEventBase {
  readonly type: "GateStarted";
  readonly attempt: number;
}

export interface GatePassed extends PhaxEventBase {
  readonly type: "GatePassed";
  readonly attempt: number;
}

interface GateFailedFields extends PhaxEventBase {
  readonly type: "GateFailed";
  readonly logPath: string;
  readonly attempt: number;
}

// A failed step (configured or acceptance) keeps its command and exit code and
// carries the protected changes the same attempt found, possibly none. The
// protected-paths variant is the check alone: no command, no exit code.
export type GateFailed = GateFailedFields &
  (
    | {
        readonly failedStep: "configured" | "acceptance";
        readonly command: string;
        readonly exitCode: number;
        readonly protectedChanges: readonly ProtectedChange[];
      }
    | {
        readonly failedStep: "protected-paths";
        readonly protectedChanges: NonEmptyProtectedChanges;
      }
  );

interface FixStarted extends PhaxEventBase {
  readonly type: "FixStarted";
  readonly attempt: number;
}

interface FixCompleted extends PhaxEventBase {
  readonly type: "FixCompleted";
  readonly sessionId: ClaudeSessionId;
}

interface FixAttemptsExhaustedFields extends PhaxEventBase {
  readonly type: "FixAttemptsExhausted";
  readonly attempt: number;
  readonly phaseId: PhaseId;
  readonly worktreePath: WorktreePath;
  readonly sessionId: ClaudeSessionId;
  /** The highest-numbered fix transcript in the phase folder, or null when none was made. */
  readonly lastFixTranscript: string | null;
}

export type FixAttemptsExhausted = FixAttemptsExhaustedFields &
  (
    | {
        readonly failedStep: "configured" | "acceptance";
        readonly command: string;
        readonly protectedChanges: readonly ProtectedChange[];
      }
    | {
        readonly failedStep: "protected-paths";
        readonly protectedChanges: NonEmptyProtectedChanges;
      }
  );

// A report step refused to run, or phax refused a before-gate step (`command`
// is then its id). Pauses the phase as FixAttemptsExhausted does, with no fix
// attempt made.
export interface GateStepRefused extends PhaxEventBase {
  readonly type: "GateStepRefused";
  readonly attempt: number;
  readonly phaseId: PhaseId;
  readonly worktreePath: WorktreePath;
  readonly sessionId: ClaudeSessionId;
  readonly command: string;
  readonly reason: string;
  readonly remedy: string;
  readonly failedStep: "configured" | "acceptance" | "before-gate";
  /** The protected changes the same attempt found, possibly none. */
  readonly protectedChanges: readonly ProtectedChange[];
}

interface HandoffRequested extends PhaxEventBase {
  readonly type: "HandoffRequested";
}

/** An accepted handoff. Its gaps are recorded, never a stop. */
interface HandoffValidated extends PhaxEventBase {
  readonly type: "HandoffValidated";
  /** How many coverage gaps the accepted handoff was recorded with. */
  readonly gaps: number;
}

/** A handoff draft still undecodable after its second corrective resume, or, with no finding, a
 *  handoff turn whose agent could not start. */
export interface HandoffMissing extends PhaxEventBase {
  readonly type: "HandoffMissing";
  /** The rendered decoder findings that leave the phase with no handoff. */
  readonly findings: readonly string[];
}

export interface CommitCreated extends PhaxEventBase {
  readonly type: "CommitCreated";
  readonly hash: string;
}

interface CleanupStarted extends PhaxEventBase {
  readonly type: "CleanupStarted";
}

export interface CleanupCompleted extends PhaxEventBase {
  readonly type: "CleanupCompleted";
}

// Cross-cutting: a phase that produced no changes when the agent finished.
// Transitions run → interrupted, phase → skipped, writes resume-instructions.md.
interface PhaseHadNoChanges extends PhaxEventBase {
  readonly type: "PhaseHadNoChanges";
  readonly phaseId: PhaseId;
  readonly worktreePath: WorktreePath;
  readonly sessionId: ClaudeSessionId;
  readonly reason: string;
}

// Cross-cutting: a phase whose plan lists planned file changes (files to
// create or edit) and whose worktree is clean when the agent finished.
// Transitions run → failed, phase → failed (never skipped), writes
// resume-instructions.md naming the planned files and reset-then-resume.
interface PhaseMadeNoPlannedChanges extends PhaxEventBase {
  readonly type: "PhaseMadeNoPlannedChanges";
  readonly phaseId: PhaseId;
  readonly worktreePath: WorktreePath;
  readonly sessionId: ClaudeSessionId;
  /** The phase's planned files to create then to edit, deduplicated, in plan order; never empty. */
  readonly plannedFiles: readonly string[];
  readonly reason: string;
}

// Cross-cutting: the commit step failed after the gate passed.
// Transitions run → interrupted while keeping phase → passed (resumable).
export interface CommitFailed extends PhaxEventBase {
  readonly type: "CommitFailed";
  readonly phaseId: PhaseId;
  readonly worktreePath: WorktreePath;
  readonly sessionId: ClaudeSessionId;
  readonly reason: string;
}

// Cross-cutting: the cleanup step failed after the phase committed.
// Transitions run → interrupted, phase → cleaning_up (resumable).
export interface CleanupFailed extends PhaxEventBase {
  readonly type: "CleanupFailed";
  readonly phaseId: PhaseId;
  readonly worktreePath: WorktreePath;
  readonly reason: string;
  /** The paths a dirty worktree holds, each with its kind; [] for any other failure. */
  readonly dirtyPaths: ReadonlyArray<DirtyPath>;
}

// Cross-cutting: the run-completion step failed after the final phase committed.
// Transitions run → interrupted, phase stays committed (resumable).
export interface ArtifactCompletionFailed extends PhaxEventBase {
  readonly type: "ArtifactCompletionFailed";
  readonly phaseId: PhaseId;
  readonly worktreePath: WorktreePath;
  readonly reason: string;
}

// Cross-cutting: affects both run and phase substate.
export interface RateLimitDetected extends PhaxEventBase {
  readonly type: "RateLimitDetected";
  readonly kind: "rate_limit" | "usage_limit";
  readonly resetAt?: string | undefined;
  readonly cause: RateLimitError | UsageLimitError;
  readonly worktreePath?: WorktreePath | undefined;
  readonly sessionId?: ClaudeSessionId | undefined;
}

// Cross-cutting: a phase or fix turn lost the network. Takes the same
// dispositions and target states as RateLimitDetected (run and phase
// `rate_limited`), persisting `stoppedReason: network_failure`. `sessionId`
// comes from the failure, since the run's session id is unset when the phase
// turn itself fails.
interface NetworkFailureDetected extends PhaxEventBase {
  readonly type: "NetworkFailureDetected";
  readonly cause: AgentSessionFailedError;
  readonly worktreePath?: WorktreePath | undefined;
  readonly sessionId?: ClaudeSessionId | undefined;
}

// The handoff turn's session failed (any kind but a limit): takes the
// transitions HandoffMissing takes, with no missing section, and persists the
// failure line, so a resume re-runs only the handoff.
interface HandoffTurnFailed extends PhaxEventBase {
  readonly type: "HandoffTurnFailed";
  readonly cause: AgentSessionFailedError;
}

// A protected path differs from the phase commit after the handoff turn, at a
// resume out of a failed handoff, or at a held phase's hold-point re-entry:
// takes the transitions HandoffMissing takes, with no missing section, and
// persists the paths as `lastError`, under a stoppedReason of their own.
interface HandoffProtectedPathsChanged extends PhaxEventBase {
  readonly type: "HandoffProtectedPathsChanged";
  readonly changes: NonEmptyProtectedChanges;
  /** The phase worktree the resume instructions point at. */
  readonly worktreePath: WorktreePath;
}

// Operator command: reset a stuck phase so the run becomes resumable.
export interface PhaseResetRequested extends PhaxEventBase {
  readonly type: "PhaseResetRequested";
  readonly phaseId: PhaseId;
}

// The run reached a stop at a phase and waits for a person: run and phase
// enter awaiting_review, and review-stop.json is written.
interface ReviewStopReached extends PhaxEventBase {
  readonly type: "ReviewStopReached";
  readonly phaseId: PhaseId;
  readonly cause: StopCause;
  readonly worktreePath: WorktreePath;
  readonly reviewStop: ReviewStop;
}

// A close of the stop was refused: the run returns to awaiting_review, and
// review-stop.json is restored with `lastClose`.
interface StopCloseRefused extends PhaxEventBase {
  readonly type: "StopCloseRefused";
  readonly phaseId: PhaseId;
  readonly lastClose: LastClose;
}

/** Whether a close's gate ended with the `authored` acceptance step, which passed. */
export type ClosedAcceptanceStep = "authored" | "none";

/** Who closed a stop: the git identity of the checkout that ran the close. */
interface StopCloser {
  readonly name: string;
  readonly email: string;
}

// A close of a declared stop committed the gated tree: the phase is committed
// and review-stop.json is discarded.
export interface StopCommitted extends PhaxEventBase {
  readonly type: "StopCommitted";
  readonly phaseId: PhaseId;
  readonly hash: string;
  readonly closure:
    | {
        readonly outcome: "corrected";
        readonly acceptanceStep: ClosedAcceptanceStep;
        readonly closedBy: StopCloser;
      }
    | { readonly outcome: "unchanged"; readonly closedBy: StopCloser };
}

// A close of a held stop finished: the phase is committed again, at the phase
// commit (never the review commit, which the closed stop records beside it),
// and review-stop.json is discarded.
export interface HeldStopClosed extends PhaxEventBase {
  readonly type: "HeldStopClosed";
  readonly phaseId: PhaseId;
  readonly phaseCommit: string;
  readonly closure:
    | {
        readonly outcome: "corrected";
        readonly reviewCommit: string;
        readonly acceptanceStep: ClosedAcceptanceStep;
        readonly closedBy: StopCloser;
      }
    | { readonly outcome: "unchanged"; readonly closedBy: StopCloser };
}

// The hold point failed before the run reached the held stop: the phase is
// already committed, so the run pauses resumable at that commit.
interface HoldPointFailed extends PhaxEventBase {
  readonly type: "HoldPointFailed";
  readonly phaseId: PhaseId;
  readonly phaseCommit: string;
  readonly worktreePath: WorktreePath;
  readonly reason: string;
}

// The records destination refused the record a closed stop owes, declared or
// held: the close stands, so the run pauses resumable with the phase
// committed and the record still owed, written by the closed stop's re-entry.
// `phaseCommit` is the declared commit, or a held phase's own commit.
interface StopRecordRefused extends PhaxEventBase {
  readonly type: "StopRecordRefused";
  readonly phaseId: PhaseId;
  readonly cause: "declared" | "held";
  readonly phaseCommit: string;
  readonly worktreePath: WorktreePath;
  readonly reason: string;
}

// A fix run's landing reached a step (spec finding-fix-runs §5.10–§5.24): the run stays in
// review_open and its run-status `fix` is written whole, with the step's landing status, the gates
// its trees went through and the root tip it sits on. Every step is written before the next runs.
interface FixLandingRecorded extends PhaxEventBase {
  readonly type: "FixLandingRecorded";
  readonly fix: FixRecord;
}

// A fix run landed: review_open → completed, its `fix` written with the `landed` status in the
// same write as the state.
interface FixRunLanded extends PhaxEventBase {
  readonly type: "FixRunLanded";
  readonly fix: FixRecord;
}

export type PhaxEvent =
  | RunStarted
  | RunResumeRequested
  | ProviderPriorityRecorded
  | RunInterruptRequested
  | RunArchiveRequested
  | RunFailed
  | FinalReviewOpened
  | RunCompleted
  | PhaseStartRequested
  | WorktreeCreated
  | AgentInvocationStarted
  | AgentInvocationCompleted
  | GateStarted
  | GatePassed
  | GateFailed
  | FixStarted
  | FixCompleted
  | FixAttemptsExhausted
  | GateStepRefused
  | HandoffRequested
  | HandoffValidated
  | HandoffMissing
  | CommitCreated
  | CommitFailed
  | CleanupFailed
  | CleanupStarted
  | CleanupCompleted
  | PhaseHadNoChanges
  | PhaseMadeNoPlannedChanges
  | ArtifactCompletionFailed
  | RateLimitDetected
  | NetworkFailureDetected
  | HandoffTurnFailed
  | HandoffProtectedPathsChanged
  | PhaseResetRequested
  | ReviewStopReached
  | StopCloseRefused
  | StopCommitted
  | HeldStopClosed
  | HoldPointFailed
  | StopRecordRefused
  | FixLandingRecorded
  | FixRunLanded;

export type PhaxEventType = PhaxEvent["type"];
