import { Array as Arr, Effect, Predicate, Result } from "effect";
import type { ReviewInstructions } from "../domain/doctrine/instructions.js";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type {
  BranchName,
  ClaudeSessionId,
  PhaseId,
  RunId,
  ShortName,
  WorktreePath,
} from "../domain/branded.js";
import { decodeBranchName, decodePhaseId, decodeWorktreePath } from "../domain/branded.js";
import type { UsableHome } from "./phaxHome.js";
import { phaxHomeFile } from "../domain/phaxHome.js";
import { selectGateSteps } from "../domain/gate/selectSteps.js";
import { displayStepCommand, stepCommandStrings } from "../domain/gate/stepCommand.js";
import { lastRecordedAttemptLogName } from "../domain/gate/attemptFiles.js";
import {
  ArchiveBlockedByDirtyWorktreeError,
  CleanupDirtyWorktreeError,
  AgentInvocationError,
  AgentSessionFailedError,
  AgentSessionIdMissingError,
  ArtifactCompletionPausedError,
  AwaitingReviewStopError,
  CleanupPausedError,
  CommitPausedError,
  GateAttemptsExhaustedError,
  GateFailedError,
  GateStepRefusedError,
  HandoffPausedError,
  HoldPointPausedError,
  ModelPreflightError,
  type RoutingRefusedError,
  routingRefusedError,
  RunFileNewerError,
  PhaseHadNoChangesError,
  PhaseMadeNoPlannedChangesError,
  type PhaxContextRefusedError,
  type AssignmentPreflightError,
  InteractivePreflightError,
  type InvalidTransitionError,
  AcceptanceCommitMissingError,
  AcceptancePreflightError,
  type PlanSectionsPreflightError,
  type GateProfileUndefinedError,
  type LegacyRunRefusedError,
  RateLimitError,
  RecordsDestinationRefusedError,
  RecordsSyncRequiredError,
  RegistryCorruptionError,
  SecurityEnforcementError,
  SecurityPreflightError,
  SetupCommandFailedError,
  SkillEditConsentError,
  SkillEditProtectedError,
  StopCloseRefusedError,
  StopRecordPausedError,
  UnsafeGitStateError,
  UsageLimitError,
  type FailureWithFollowUpsError,
  type FollowUp,
  failWithFollowUps,
  isSessionFailureCause,
  WorktreeCreationError,
  helpWith,
  problemTextOf,
  stepsOf,
} from "../domain/errors.js";
import type { PhaxEvent, PhaxEventBase } from "../domain/events.js";
import { planLintStep } from "../domain/nextSteps/artifactSteps.js";
import { type ReviewFindings, reviewFindingSteps } from "../domain/nextSteps/findingSteps.js";
import { commandLine, helpLines } from "../domain/nextSteps/render.js";
import { phaxStep } from "../domain/nextSteps/step.js";
import type { NextStep } from "../schemas/nextStep.js";
import { Backend, type AgentRunOptions } from "../ports/backend.js";
import { FileSystem, FsError } from "../ports/fs.js";
import { Git, GitError } from "../ports/git.js";
import { GitHub } from "../ports/github.js";
import type { OutputPort } from "../ports/output.js";
import { Shell, type ShellError } from "../ports/shell.js";
import { SystemTelemetry } from "../ports/systemTelemetry.js";
import {
  completeRunArtifacts,
  renderSourceSpecOutcome,
  SOURCE_SPEC_OUTCOME_FILENAME,
  type RunCompletionReport,
} from "./completeRunArtifacts.js";
import { withInvocationCost } from "./costLedger.js";
import { publishRun } from "./publishRun.js";
import { finishStartLine, publishConfigUnder } from "../domain/finish/resolveFinish.js";
import { describeFindingCounts } from "../domain/review/codeReviewFindings.js";
import { reviewCodeAndRecord } from "./reviewCode.js";
import { reviewComplianceAndRecord } from "./reviewCompliance.js";
import { complianceFailureReason } from "../domain/review/complianceRetry.js";
import { reviewEntryWarnings, runEndReviewRecordTarget } from "./reviewEntry.js";
import {
  makeAdapterCallStartedTelemetryEvent,
  makeAdapterCallSucceededTelemetryEvent,
  makeAdapterCallFailedTelemetryEvent,
  makeArtifactGeneratedTelemetryEvent,
  makeModelResolvedTelemetryEvent,
  makeSecurityPolicyAppliedTelemetryEvent,
  makeStepStartedTelemetryEvent,
  makeStepCompletedTelemetryEvent,
} from "../domain/telemetry/events.js";
import { isAgentFailure, reportAgentFailure } from "./telemetry/reportBuilders.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import type { BeforeGateEntry } from "../schemas/gateAttribution.js";
import type { PhaxPlanPhase } from "../schemas/phaxPlan.js";
import type { SecurityPosture } from "../schemas/securityPosture.js";
import { resolveModel } from "../domain/routing/resolve.js";
import type { SecurityMode, SecurityPolicy } from "../domain/security/types.js";
import { evaluateProviderSecurity, securityFilterFor } from "../domain/security/capabilities.js";
import { partialAllowPrefixes } from "../domain/gate/partialCommand.js";
import {
  computeFrozenAgentCommands,
  HANDOFF_AGENT_COMMANDS,
  plainBeforeGateCommands,
} from "../domain/security/agentCommands.js";
import { resolvedRunOrder } from "../domain/gate/beforeGate.js";
import { resolveSecurityPolicy } from "../domain/security/resolvePolicy.js";
import { phaseSkillEditGrants } from "../domain/security/skillEditGrants.js";
import { effectiveProtectedList } from "../domain/security/protectedPaths.js";
import { cleanupPhase } from "./cleanup.js";
import {
  commitPhase,
  commitPhaseSequence,
  lastPhaseCommit,
  readAttemptBeforeGate,
  recordedWrites,
  sequenceFromGate,
  sequenceFromRecord,
  unadmittedChanges,
  unrecordedWorktreeChanges,
  type CommitResult,
  type CommitSequence,
} from "./commit.js";
import { writeRecord, type RecordUsageSource } from "./writeRecord.js";
import { recordsClonePath } from "./recordsSync.js";
import type { ClearedPlan } from "./runPreflight.js";
import type { RecordPhaseOutcome, RecordStop } from "../schemas/runRecord.js";
import type { PhaseMode } from "../schemas/phaxPlan.js";
import { recordStopFromPersisted, recordStopOf } from "../domain/records/stopRecord.js";
import { tracedStep } from "./telemetry/stopTelemetry.js";
import type { NonEmptyArray } from "../domain/routing/priorityOverride.js";
import type { ProviderId } from "../domain/routing/types.js";
import { reconcilePhaseFiles } from "./reconcilePhaseFiles.js";
import { dispatch, type DispatcherContext } from "./dispatcher.js";
import {
  ACCEPTANCE_PROVIDER_TIMEOUT_MS,
  recordGateProfileInRunStatus,
  serializeGateRequest,
  serializeAcceptanceRequest,
  type AcceptanceGateStep,
} from "./gates.js";
import { makeGateRequest } from "../domain/gate/gateRequest.js";
import { phaseBriefRequest } from "../domain/brief/request.js";
import type { BriefRequestFile } from "../schemas/brief.js";
import type { GateRequest } from "../schemas/gateRequest.js";
import { stampBriefRequest } from "./briefProvider.js";
import { PHASE_BRIEF_REQUEST_FILE, pushBrief, writePhaseBriefRequest } from "./pushedBrief.js";
import { closePulledBriefs } from "./pullBrief.js";
import { readRunHold } from "./resume.js";
import { readRunStatusForWrite } from "./runStatusStore.js";
import { runGatesWithFixLoop } from "./fixLoop.js";
import { checkProtectedPaths } from "./protectedPathsCheck.js";
import { generatePhaseHandoff, recordWrittenHandoff } from "./handoffGeneration.js";
import {
  committedHandoffIsValid,
  readPreviousHandoff,
  readPreviousReconciliation,
  readReviewCorrections,
} from "./handoffInjection.js";
import {
  readExecutedHandoffs,
  readInteractiveSession,
  readModelResolution,
  writeModelResolution,
  readPhasePosture,
  writeSecurityFile,
} from "./interactiveFiles.js";
import {
  type FrozenAgentCommands,
  type KeptPosture,
  phasePosture,
  readKeptPosture,
} from "./phasePosture.js";
import {
  acceptanceCommitOf,
  checkRestart,
  type RestartEntry,
  type SessionAssignment,
} from "./restartCheck.js";
import { runKey } from "../domain/runRef.js";
import { stopAtDeclaredPhase, stopAtHeldPhase } from "./interactiveStop.js";
import { holdsPhase } from "../domain/hold.js";
import type { PhaseStatus, RunHold } from "../schemas/status.js";
import { closeStop, type CloseReport } from "./closeStop.js";
import { listRecords } from "./recordsList.js";
import type { ReconciliationResult } from "../domain/reconciliation/types.js";
import {
  readAgentBindingFile,
  readGlobalFileReconciliationFile,
  readModelResolutionFile,
  readPhaseFileReconciliationFile,
  readSecurityPostureFile,
} from "../schemas/persisted.js";
import { newerRunFileMessage } from "./newerRunFile.js";
import { createPhaseFolder } from "./phaseFolder.js";
import { phaxContextRefusedAt } from "./phaxContext.js";
import {
  readPhaseBase,
  readPhaseCommit,
  readPhaseStatus,
  recordPhaseWorktreeAndBranch,
} from "./phaseStatusUpdates.js";
import { buildPhasePrompt } from "./promptGeneration.js";
import { resolveRun } from "./resolveRunInfo.js";
import { countCompletedPhases } from "../domain/completedPhases.js";
import { setupPhase } from "./setup.js";
import {
  createPhaseWorktree,
  preparePhaseBranch,
  prepareRunBranch,
  writePhasePlanFile,
} from "./worktree.js";
import {
  writeAgentBinding,
  patchAgentBindingSession,
  patchAgentBindingStatus,
  readAgentBinding,
} from "./agentBinding.js";
import { providerToAdapter } from "../domain/providerAdapter.js";
import {
  acceptanceRoleOf,
  passedAcceptanceTestFiles,
  recordAcceptanceRole,
  type AcceptancePair,
} from "../domain/plan/acceptancePairs.js";
import { acceptanceFindings, acceptanceProviderFindings } from "../domain/plan/acceptanceCheck.js";
import { readPhaseHeaders } from "../domain/plan/phaseHeader.js";
import { makeAcceptanceRequest } from "../domain/gate/acceptanceRequest.js";

function isRateLimitError(e: unknown): e is RateLimitError | UsageLimitError {
  return e instanceof RateLimitError || e instanceof UsageLimitError;
}

/** The limit, naming the phase it paused; unchanged when it names one or none is in flight. */
function limitAtPhase(
  e: RateLimitError | UsageLimitError,
  phaseId: string | undefined,
): RateLimitError | UsageLimitError {
  if (e.phaseId !== undefined || phaseId === undefined) return e;
  const { message, rawMessage, resetAt, agentErrorLog, transcript } = e;
  const fields = { message, rawMessage, resetAt, phaseId, agentErrorLog, transcript };
  return e instanceof UsageLimitError ? new UsageLimitError(fields) : new RateLimitError(fields);
}

/** A session that lost the network: the only failed session a run pauses on besides a limit. */
function isNetworkFailureError(e: unknown): e is AgentSessionFailedError {
  return e instanceof AgentSessionFailedError && e.failure.kind === "network";
}

/**
 * The resumable no-changes pause. A phase that planned file changes and made
 * none (`PhaseMadeNoPlannedChangesError`) is never one: it is a terminal
 * failure, whose RunFailed meets a run the reducer already failed.
 */
function isNoChangesError(e: unknown): e is PhaseHadNoChangesError {
  return e instanceof PhaseHadNoChangesError;
}

function isGateAttemptsExhaustedError(e: unknown): e is GateAttemptsExhaustedError {
  return e instanceof GateAttemptsExhaustedError;
}

function isGateStepRefusedError(e: unknown): e is GateStepRefusedError {
  return e instanceof GateStepRefusedError;
}

/**
 * The phase commit status.json records, which a protected-path check after
 * the commit compares against. A phase that noted none is a fault, not a pass.
 */
function notedPhaseCommit(phaseFolderPath: string) {
  return readPhaseCommit(phaseFolderPath).pipe(
    Effect.flatMap(({ phaseId, commit }) =>
      commit === null
        ? Effect.fail(new FsError({ message: `\`${phaseId}\` noted no commit in its status` }))
        : Effect.succeed(commit),
    ),
  );
}

function isHandoffPausedError(e: unknown): e is HandoffPausedError {
  return e instanceof HandoffPausedError;
}

function isGitdirPointerRefusal(e: unknown): boolean {
  return e instanceof GitError && e.refusal === "gitdir-pointer";
}

function isCommitPausedError(e: unknown): e is CommitPausedError {
  return e instanceof CommitPausedError;
}

function isCleanupPausedError(e: unknown): e is CleanupPausedError {
  return e instanceof CleanupPausedError;
}

function isArtifactCompletionPausedError(e: unknown): e is ArtifactCompletionPausedError {
  return e instanceof ArtifactCompletionPausedError;
}

function isHoldPointPausedError(e: unknown): e is HoldPointPausedError {
  return e instanceof HoldPointPausedError;
}

function isStopRecordPausedError(e: unknown): e is StopRecordPausedError {
  return e instanceof StopRecordPausedError;
}

// A stop reached or a close refused leaves the run awaiting review: the
// reducer already moved it there, so nothing more is dispatched.
function isReviewStopError(e: unknown): e is AwaitingReviewStopError | StopCloseRefusedError {
  return e instanceof AwaitingReviewStopError || e instanceof StopCloseRefusedError;
}

/**
 * What a stop's record needs, read before RunResumeRequested: the phase's
 * assignment (a held phase's builder binding, a declared phase's routed
 * assignment), its usage source, and, on a closed stop's re-entry, the phase
 * commit and the stop as its files recorded it.
 */
interface StopRecordInputs {
  readonly provider: ProviderId;
  readonly model: string;
  readonly effort: string;
  readonly usage: RecordUsageSource;
  /** The phase commit; unknown before a declared close, which makes it. */
  readonly sourceSha: string | undefined;
  /** The record's stop on a closed stop's re-entry; undefined before the close. */
  readonly closedStop: NonNullable<RecordStop> | undefined;
}

// What follows the valid handoff of a committed phase whose record and cleanup
// never ran (its handoff was written by hand), read before RunResumeRequested:
// its branch, its worktree (null when the directory is gone) and what its
// record names.
interface PostHandoffInputs {
  readonly branch: BranchName;
  readonly worktree: WorktreePath | null;
  /** The builder's binding; null when records are off, which read none. */
  readonly assignment: {
    readonly provider: ProviderId;
    readonly model: string;
    readonly effort: string;
  } | null;
  /** The phase commit noted in its status, or undefined when none is noted. */
  readonly sourceSha: string | undefined;
}

// The record's stop as a closed stop's files recorded it: its status `stop`
// and its interactive-session.json, whose transcripts the close set.
function readClosedStop(
  phaseFolderPath: string,
  phaseId: string,
): Effect.Effect<NonNullable<RecordStop>, FsError, FileSystem> {
  return Effect.gen(function* () {
    const status = yield* readPhaseStatus(phaseFolderPath);
    const session = yield* readInteractiveSession(phaseFolderPath);
    const stop = recordStopFromPersisted(status.stop, session);
    if (Result.isFailure(stop)) {
      return yield* Effect.fail(
        new FsError({
          message: `the stop of \`${phaseId}\` cannot be recorded: ${stop.failure}`,
        }),
      );
    }
    return stop.success;
  });
}

/** A stop this invocation closed, for the CLI to print; its report says the cause. */
export interface ClosedStop {
  readonly phaseId: string;
  readonly phaseTitle: string;
  readonly report: CloseReport;
}

// The phase request file `phax brief` reads its phase from (spec §5.13). A
// write failure is a warning: a brief never blocks the phase. A `.phax-context`
// that is not a real directory is no write failure: it fails the phase.
function writeBriefRequestOrWarn(
  output: OutputPort,
  worktreePath: string,
  phaseId: string,
  request: BriefRequestFile,
): Effect.Effect<void, PhaxContextRefusedError, FileSystem> {
  return writePhaseBriefRequest(worktreePath, request).pipe(
    Effect.catchTag("FsError", (e) =>
      Effect.sync(() => {
        output.warn(
          `[phax] Warning: phase "${phaseId}" — failed to write ${PHASE_BRIEF_REQUEST_FILE} (${e.message}).`,
        );
      }),
    ),
  );
}

export interface ExecutePlanOptions {
  /**
   * The plan the shared run preflight set cleared, from the phase this invocation starts at:
   * the plan, its plan.md, the first phase still to run, the gate profile and
   * its steps, the located sections, and the routing and provider catalog.
   * executePlan reads them only from here and runs no preflight itself.
   */
  readonly cleared: ClearedPlan;
  /** The run's short name: a fresh run may have bumped the plan's. */
  readonly shortName: ShortName;
  /** The run's branch: a fresh run's follows a bumped short name, a resume's is the persisted plan's. */
  readonly branch: string;
  readonly namespace: string;
  readonly config: ResolvedConfig;
  /** The command's phax home: the auto-publish reads the run's findings with it. */
  readonly home: UsableHome;
  readonly runPath: string;
  readonly runId: RunId;
  /** The mode every session runs with: `phax run`'s effective mode, or the one a resumed run recorded. */
  readonly securityMode?: SecurityMode | undefined;
  /**
   * A resume's `--provider-priority` that replaces the run's recorded priority: recorded in
   * run-status.json (ProviderPriorityRecorded) before RunResumeRequested. `cleared.routing`
   * already routes by it.
   */
  readonly priorityToRecord?: NonEmptyArray<ProviderId> | undefined;
  // Skill edit consent: `phax run --allow-skill-edits`, or the consent recorded
  // in run-status.json on resume. Absent means no consent, so a plan declaring
  // `.claude/skills/**` files is refused at preflight.
  readonly allowSkillEdits?: boolean | undefined;
  readonly verbose?: boolean | undefined;
  // Repo-relative POSIX path of the plan that produced this run, supplied by the
  // caller (run.ts / resume.ts) — executePlan never derives it. When present the
  // final phase applies the plan's Approved → Completed transition on the run
  // branch (spec 27). Absent for callers with no lifecycle artifact to complete
  // (most tests); completeRunArtifacts is itself a no-op for loose paths.
  readonly planRepoRelPath?: string | undefined;
  // `do` for a `phax do` run, fresh or resumed: every phase commit ends with a
  // `Run-Kind: do` trailer. Absent for a plan's run.
  readonly runKind?: "do" | undefined;
  // Skips the acceptance step of the phase at `startIndex`, in this invocation,
  // when that phase's gate runs: the configured gate and its fix loop still
  // run. Never persisted and never reaches a later phase. The resume command
  // sets it after checking the phase's acceptance role.
  readonly skipAcceptance?: boolean | undefined;
  // Called once a stop's close has finished, before its cleanup and
  // the next phase, so the caller can print the close as it happens.
  readonly onStopClosed?: ((closed: ClosedStop) => void) | undefined;
  // The phax version auto-publish names in the pull request footer; the CLI
  // reads it from package.json, executePlan never does.
  readonly phaxVersion: string;
  // The review contract and the default review doctrine, read from the bundle
  // by `phax run`, `phax resume` and `phax do`. Needed only when
  // `review.code.enabled` is on; without them the run-end code review is
  // skipped. A caller that tried to read them and warned passes the key as an
  // explicit `undefined`; a caller that omits the key gets the warning here.
  readonly reviewInstructions?: ReviewInstructions | undefined;
  // Where the run's warnings go (`warn`, stderr) and auto-publish's `--verbose`
  // lines (`log`, stdout): the CLI hands its own port, so under `--json` they
  // become note lines instead of text around the answer.
  readonly output: OutputPort;
}

export interface ExecutePlanResult {
  /** Every phase of the run that committed, across resumes (`countCompletedPhases`). */
  readonly completedPhaseCount: number;
  readonly finalPhaseId: string;
  readonly finalWorktreePath: WorktreePath;
  readonly prUrl?: string;
  readonly artifactCompletions?: RunCompletionReport;
  /** What the code review at the run's end found, absent when it found nothing or did not run. */
  readonly endReviewFindings?: ReviewFindings;
}

export type ExecutePlanError =
  | FsError
  | ShellError
  | GitError
  | UnsafeGitStateError
  | WorktreeCreationError
  | PhaxContextRefusedError
  | SetupCommandFailedError
  | AgentInvocationError
  | AgentSessionFailedError
  | AgentSessionIdMissingError
  | GateFailedError
  | GateAttemptsExhaustedError
  | GateStepRefusedError
  | HandoffPausedError
  | CommitPausedError
  | CleanupPausedError
  | ArtifactCompletionPausedError
  | ArchiveBlockedByDirtyWorktreeError
  | RegistryCorruptionError
  | LegacyRunRefusedError
  | RateLimitError
  | UsageLimitError
  | FailureWithFollowUpsError
  | SecurityEnforcementError
  | SecurityPreflightError
  | SkillEditConsentError
  | SkillEditProtectedError
  | ModelPreflightError
  | RoutingRefusedError
  | RunFileNewerError
  | PlanSectionsPreflightError
  | GateProfileUndefinedError
  | AssignmentPreflightError
  | InteractivePreflightError
  | AcceptancePreflightError
  | AcceptanceCommitMissingError
  | PhaseHadNoChangesError
  | PhaseMadeNoPlannedChangesError
  | RecordsDestinationRefusedError
  | RecordsSyncRequiredError
  | AwaitingReviewStopError
  | StopCloseRefusedError
  | HoldPointPausedError
  | StopRecordPausedError
  | InvalidTransitionError;

// A run-end review routing refused: it starts no session and, like a failed
// review, leaves the run in review_open; the warning carries the refusal.
function refusedReviewWarning(review: string, refused: RoutingRefusedError, retry: string): string {
  return `[phax] Warning: ${review} not run — rerun it with \`${retry}\` once a provider serves it\n${refused.message}`;
}

// What the record of a declared phase needs: its routed assignment, with
// the effort the close computes (`model.effort ?? phase.effort`); on a
// closed stop's re-entry, the declared commit and its stop. No agent
// session built the phase, so its record names no usage.
function readDeclaredRecord(
  phaseFolderPath: string,
  phase: PhaxPlanPhase,
  closed: boolean,
): Effect.Effect<StopRecordInputs, FsError, FileSystem> {
  return Effect.gen(function* () {
    const model = yield* readModelResolution(phaseFolderPath);
    const assignment = {
      provider: model.provider,
      model: model.model,
      effort: model.effort ?? phase.effort,
      usage: { kind: "none" } as const,
    };
    if (!closed) return { ...assignment, sourceSha: undefined, closedStop: undefined };
    const { commit } = yield* readPhaseCommit(phaseFolderPath);
    if (commit === null) {
      return yield* Effect.fail(
        new FsError({
          message: `\`${phase.id}\` closed its stop but noted no commit in its status`,
        }),
      );
    }
    return {
      ...assignment,
      sourceSha: commit,
      closedStop: yield* readClosedStop(phaseFolderPath, phase.id),
    };
  });
}

// The read-first check of a phase entered fresh, headless or interactive,
// run first at both fresh entries: when the phase folder's
// model-resolution.json, security.json or agent-binding.json was stamped by
// a newer phax, it fails with RunFileNewerError before the phase's branch,
// folder status and worktree are created, before its setup commands run,
// and so before any brief, prompt, routing, write of the three files or
// session.
function refuseNewerPhaseFiles(
  phaseFolderPath: string,
): Effect.Effect<void, RunFileNewerError, FileSystem> {
  return Effect.gen(function* () {
    for (const [name, read] of [
      ["model-resolution.json", readModelResolutionFile],
      ["security.json", readSecurityPostureFile],
      ["agent-binding.json", readAgentBindingFile],
    ] as const) {
      const file = join(phaseFolderPath, name);
      const newer = yield* newerRunFileMessage(file, read);
      if (newer !== null) {
        yield* Effect.fail(new RunFileNewerError({ message: newer, file }));
      }
    }
  });
}

export function executePlan(
  opts: ExecutePlanOptions,
): Effect.Effect<
  ExecutePlanResult,
  ExecutePlanError,
  Backend | FileSystem | Git | GitHub | Shell | SystemTelemetry
> {
  const {
    cleared,
    shortName,
    branch: runBranch,
    namespace,
    config,
    runPath,
    runId,
    securityMode: passedSecurityMode,
    allowSkillEdits = false,
    skipAcceptance = false,
    output,
  } = opts;
  const {
    plan,
    planMd,
    gateProfileId,
    startIndex,
    routing,
    providerConfig,
    gateSteps,
    planSections,
    mcpServers,
  } = cleared;
  // The providers.json a routing refusal names: the one this run's catalog came from.
  const providersPath = phaxHomeFile(opts.home, "providers.json");
  // The run-end reviews' lines keep their `[phax] ` prefix, on stderr like every warning here.
  const reviewOutput: OutputPort = {
    log: (message) => output.warn(`[phax] ${message}`),
    warn: (message) => output.warn(`[phax] Warning: ${message}`),
    error: (message) => output.warn(`[phax] Error: ${message}`),
  };

  // Use the passed securityMode if provided, otherwise fall back to config
  const securityMode = passedSecurityMode ?? config.security.profile;
  // The run's protected list, once: what phax.json declares for the run's
  // gate profile (whatever an overlay replaced), or undefined when it declares
  // nothing, so nothing is checked.
  const runProtectedList =
    config.protection === undefined
      ? undefined
      : (effectiveProtectedList(config.protection, gateProfileId) ?? undefined);
  // The run order's before-gate steps, and the plain ones' commands the agent
  // may run as it may gate steps. A protected writer's command is never granted.
  const runBeforeGate = resolvedRunOrder(config.raw, gateProfileId, cleared.workspaceId).map(
    (placed) => placed.step,
  );
  const beforeGateCommands = plainBeforeGateCommands(runBeforeGate);
  // Each command string a gate step spawns, a pipe its two: what the agent is granted.
  const gateCommandStrings = gateSteps.flatMap((s) => stepCommandStrings(s.command));
  // Every segment prefix of every partial command of the resolved profile (all
  // firings): a secure phase may run each, though phax never does.
  const partialPrefixes = partialAllowPrefixes(gateSteps);
  // A configured brief provider grants the in-phase agent `phax brief`.
  const briefCommands = config.brief !== undefined ? ["phax brief"] : [];

  // The frozen agent commands a phase session of `provider` is given under `policy`. The
  // handoff turn (its corrective resumes included), and only it, is also given the
  // `phax handoff` commands; the phase turn and a fix session never are.
  function frozenCommandsFor(
    provider: ProviderId,
    policy: SecurityPolicy,
    turn: "phase" | "handoff" = "phase",
  ): FrozenAgentCommands {
    return computeFrozenAgentCommands({
      configCommands: policy.agentCommands,
      gateCommands: gateCommandStrings,
      beforeGateCommands,
      partialCommands: partialPrefixes,
      briefCommands,
      ...(turn === "handoff" ? { handoffCommands: HANDOFF_AGENT_COMMANDS } : {}),
      requiredCommands: plan.run.requiredCommands,
      provider,
    });
  }

  // The options a phase's agent session starts with, whether the phase was
  // entered fresh or re-entered: one builder, so the restart check asks the
  // provider about the very session the phase starts.
  function phaseAgentOptions(args: {
    readonly assignment: SessionAssignment;
    readonly worktreePath: string;
    readonly phaseFolderPath: string;
    readonly policy: SecurityPolicy;
    readonly frozen: FrozenAgentCommands;
    readonly skillEditGrants: readonly string[];
  }): AgentRunOptions {
    return {
      provider: args.assignment.provider,
      model: args.assignment.model,
      effort: args.assignment.effort,
      cwd: args.worktreePath,
      security: args.policy,
      agentCommands: args.frozen.records.map((r) => r.command),
      skillEditGrants: args.skillEditGrants,
      ...(runProtectedList === undefined ? {} : { protectedPaths: runProtectedList }),
      // The cleared allowlisted servers: what a Codex session under allowlist is told, and what
      // the phase's security.json reads its MCP marks from (phasePosture).
      mcpServers,
      outputJsonlPath: join(args.phaseFolderPath, "output.jsonl"),
      phaseFolderPath: args.phaseFolderPath,
    };
  }

  // Tracked as the loop progresses so the rate-limit catch handler knows which
  // phase, worktree, and session were in flight when the limit was hit. These
  // values flow onto the RateLimitDetected event so the reducer can emit a
  // fully-populated WriteResumeInstructions command.
  let currentPhaseId: string | undefined;
  let currentPhaseFolderPath: string | undefined;
  let currentWorktreePath: WorktreePath | undefined;
  let currentSessionId: ClaudeSessionId | undefined;
  // The resolved provider/model/effort in flight, captured once agentOptions is
  // known, so a record can be written for a phase that fails after the agent ran.
  let currentProvider: ProviderId | undefined;
  let currentModel: string | undefined;
  let currentEffort: string | undefined;
  // A stop's close is running, held or declared: its failures past the
  // commit leave the run for a resume to finish, never as RunFailed.
  let closeInFlight = false;
  // A resume is reading what its start phase's re-entry needs, before
  // RunResumeRequested: a failure there leaves the run's state as it was, so
  // an interrupted run stays resumable instead of becoming failed.
  let reentryReading = false;

  // Records (spec §5.1): one record per phase at its terminal outcome. A single
  // helper writes both the committed and the failed case so the two cannot
  // drift, and the guard set makes it exactly one per phase.
  const recordedPhaseIds = new Set<string>();
  // Warnings a failed phase's record owes after its failed session: the CLI
  // prints them after the cause, so they ride on the error instead of
  // reaching stderr first.
  const failedRecordFollowUps: FollowUp[] = [];
  function writeRecordForPhase(args: {
    readonly phaseId: string;
    readonly phaseFolderPath: string;
    readonly provider: ProviderId;
    readonly model: string;
    readonly effort: string;
    readonly mode: PhaseMode;
    readonly stop: RecordStop;
    readonly usage: RecordUsageSource;
    readonly outcome: RecordPhaseOutcome;
    readonly sourceSha?: string | undefined;
    // A destination refusal (spec §5.4) is a deliberate policy decision, not
    // a transient write failure, so it is not swallowed into a warning the
    // way I/O failures are — except at the failed-phase call site, which
    // runs inside Effect.tapError over the phase's own original failure and
    // must never let a records concern mask it. Defaults to failing hard.
    readonly failOnRefusal?: boolean;
    // The phase failed on its agent session: a refusal is then collected as a
    // follow-up of that failure instead of printed ahead of it.
    readonly followingFailedSession?: boolean;
  }): Effect.Effect<void, RecordsDestinationRefusedError, Git | FileSystem | GitHub> {
    if (!config.records.enabled || recordedPhaseIds.has(args.phaseId)) return Effect.void;
    return Effect.gen(function* () {
      const result = yield* writeRecord({
        repoRoot: config.repoRoot,
        phaseFolderPath: args.phaseFolderPath,
        runId,
        phaseId: args.phaseId,
        provider: args.provider,
        model: args.model,
        effort: args.effort,
        // The run's gate profile: the one `phax run` resolved, or the one
        // `phax resume` read from run-status.json.
        gateProfile: gateProfileId,
        // The finish the run applies, as the cleared plan carries it.
        finish: { id: cleared.finish.id },
        outcome: args.outcome,
        acceptance: recordAcceptanceRole(acceptanceRoleOf(plan.phases, args.phaseId)),
        mode: args.mode,
        stop: args.stop,
        // A session's usage reads a vibe session's `export.json`, beside the
        // phase's transcript.
        usage: args.usage,
        records: config.records,
        publishRemote: config.publish.remote,
        ...(config.records.destination.kind === "repo"
          ? { recordsClonePath: recordsClonePath(config.stateRoot, namespace) }
          : {}),
        ...(args.sourceSha !== undefined ? { sourceSha: args.sourceSha } : {}),
      }).pipe(
        // A record-write I/O failure never fails the run — it degrades to a warning.
        Effect.catch((e) =>
          Effect.sync(() => {
            output.warn(
              `[phax] Warning: phase "${args.phaseId}" — failed to write record (${e instanceof Error ? e.message : String(e)}).`,
            );
            return { kind: "records-off" } as const;
          }),
        ),
      );

      if (result.kind === "written") {
        recordedPhaseIds.add(args.phaseId);
        // Kept on a diverged or unrelated branch: the record stands, the
        // operator learns which command brings it home.
        if (result.branchNote !== null) {
          output.warn(`[phax] Warning: phase "${args.phaseId}" — ${result.branchNote}.`);
        }
        return undefined;
      }
      if (result.kind === "refused") {
        const message = `Phase "${args.phaseId}" — records destination refused: ${result.message} (remedy: ${result.remedy})`;
        if (args.failOnRefusal === false) {
          if (args.followingFailedSession === true) {
            failedRecordFollowUps.push({
              text: `phase record refused, following the failed session: ${message}`,
              next: [],
            });
          } else {
            output.warn(`[phax] Warning: ${message}`);
          }
          return undefined;
        }
        return yield* Effect.fail(
          new RecordsDestinationRefusedError({
            message,
            phaseId: args.phaseId,
            reason: result.reason,
            remedy: result.remedy,
          }),
        );
      }
      return undefined;
    });
  }

  // The record a closed stop owes, declared or held, written once from what
  // the close reported or what was read before RunResumeRequested. A refused
  // destination is the headless record policy, made resumable: the close
  // stands, so StopRecordRefused pauses the run with the record still owed,
  // which the closed stop's re-entry writes once. A failure of that dispatch
  // still ends in the pause. Traced as the `stop.record` step when records
  // are configured.
  function writeStopRecord(args: {
    readonly phase: PhaxPlanPhase;
    readonly phaseFolderPath: string;
    readonly worktreePath: WorktreePath;
    readonly inputs: StopRecordInputs;
    /** The declared commit, or a held phase's own commit (never its review commit). */
    readonly sourceSha: string;
    readonly stop: NonNullable<RecordStop>;
  }): Effect.Effect<
    void,
    StopRecordPausedError,
    Git | FileSystem | GitHub | Shell | SystemTelemetry
  > {
    const { phase, inputs } = args;
    const write = writeRecordForPhase({
      phaseId: phase.id,
      phaseFolderPath: args.phaseFolderPath,
      provider: inputs.provider,
      model: inputs.model,
      effort: inputs.effort,
      mode: phase.mode,
      stop: args.stop,
      usage: inputs.usage,
      outcome: "committed",
      sourceSha: args.sourceSha,
    }).pipe(
      Effect.catch((refused) =>
        Effect.gen(function* () {
          yield* dispatch(
            {
              ...eventBase(phase.id),
              type: "StopRecordRefused",
              phaseId: phase.id as PhaseId,
              cause: args.stop.cause,
              phaseCommit: args.sourceSha,
              worktreePath: args.worktreePath,
              reason: refused.message,
            },
            dispatchCtx(args.phaseFolderPath, phase.id),
          ).pipe(Effect.catch(() => Effect.void));
          return yield* Effect.fail(
            new StopRecordPausedError({
              message: refused.message,
              phaseId: phase.id,
              cause: refused,
            }),
          );
        }),
      ),
    );
    if (!config.records.enabled) return write;
    return tracedStep({ runId, phaseId: phase.id, step: "stop.record" }, write, () => true);
  }

  // These errors pause the run (interrupted, resumable via `phax resume`) rather
  // than terminally failing it; every other error is a terminal RunFailed. A
  // pause is not a terminal phase outcome — the phase resumes in a later process
  // and reaches committed/failed there — so no record is written for one, which
  // also avoids a duplicate record when the resumed phase later commits. Kept in
  // lockstep with the RunFailed guard at the end of the pipe (§5.1).
  // A network failure of a phase or fix turn pauses the run; a stop's close
  // reports its own failures, and a failed handoff turn is wrapped into a
  // HandoffPausedError before it reaches here.
  function isPausingNetworkFailure(e: unknown): e is AgentSessionFailedError {
    return isNetworkFailureError(e) && !closeInFlight;
  }

  function isResumablePauseError(e: unknown): boolean {
    return (
      isRateLimitError(e) ||
      isPausingNetworkFailure(e) ||
      isNoChangesError(e) ||
      isGateAttemptsExhaustedError(e) ||
      isGateStepRefusedError(e) ||
      isHandoffPausedError(e) ||
      isCommitPausedError(e) ||
      isCleanupPausedError(e) ||
      isArtifactCompletionPausedError(e) ||
      isHoldPointPausedError(e) ||
      isStopRecordPausedError(e) ||
      isReviewStopError(e)
    );
  }

  function eventBase(phaseId?: string): PhaxEventBase {
    return {
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      run: shortName as unknown as RunId,
      phase: phaseId as PhaseId | undefined,
    };
  }

  function dispatchCtx(phaseFolderPath?: string, phaseId?: string): DispatcherContext {
    return {
      runPath,
      shortName,
      phaseFolderPath,
      phaseId,
    };
  }

  // The phase facts, one builder for the gate request and the brief request:
  // the base noted in status.json when phax created the branch (never
  // re-derived from git), the terminal flag and the plan's projection.
  function phaseFactsFor(
    phaseFolderPath: string,
    phaseId: string,
    isFinal: boolean,
  ): Effect.Effect<GateRequest, FsError, FileSystem> {
    return readPhaseBase(phaseFolderPath).pipe(
      Effect.map((base) => phaseFactsAt(base, phaseId, isFinal)),
    );
  }

  // The phase facts at a base already read.
  function phaseFactsAt(base: string, phaseId: string, isFinal: boolean): GateRequest {
    return makeGateRequest({ phaseId, base, terminal: isFinal, phases: plan.phases });
  }

  // The acceptance step of a phase in an acceptance pair, or undefined for any
  // other phase. Its request is built from the acceptance phase's status.json
  // facts only, never from git, on every phase entry, so a resume, a reset or a
  // re-run names the acceptance phase's current base and commit. The acceptance
  // command runs only from phax: it is in no grant, frozen command set or
  // prompt list.
  function acceptanceStepFor(
    phaseFolderPath: string,
    phaseId: string,
    skip: boolean,
  ): Effect.Effect<
    AcceptanceGateStep | undefined,
    FsError | AcceptancePreflightError | AcceptanceCommitMissingError,
    FileSystem
  > {
    return Effect.gen(function* () {
      const role = acceptanceRoleOf(plan.phases, phaseId);
      if (role === null) return undefined;
      if (config.acceptance === undefined) {
        // The preflight refuses this plan; never skip the step.
        const planPath = join(runPath, "plan.md");
        const headers = readPhaseHeaders(planMd);
        const findings = [
          ...acceptanceFindings({ headers, phases: plan.phases }),
          ...acceptanceProviderFindings({ headers, providerConfigured: false }),
        ];
        const problem = [
          `Acceptance preflight failed: the plan has ${findings.length} error(s)`,
          ...findings.map((f) => `  ${f.phase ?? "-"}  ${f.message}`),
        ];
        const lint = planLintStep(planPath, "Check the plan, once it is fixed.");
        return yield* Effect.fail(
          new AcceptancePreflightError({
            message: [...problem, helpWith("fix the plan, then check it with ", lint)].join("\n"),
            problemText: problem.join("\n"),
            steps: [lint],
            findings,
            planPath,
          }),
        );
      }
      const acceptanceFolder =
        role.role === "acceptance" ? phaseFolderPath : join(runPath, role.pair.acceptancePhase);
      if (skip) return { kind: "skipped", command: config.acceptance.command };
      const base = yield* readPhaseBase(acceptanceFolder);
      const acceptanceCommit = role.role === "acceptance" ? null : yield* pairCommitOf(role.pair);
      return {
        kind: "run",
        command: config.acceptance.command,
        request: serializeAcceptanceRequest(
          makeAcceptanceRequest({ role, phaseId, base, acceptanceCommit }),
        ),
        timeoutMs: ACCEPTANCE_PROVIDER_TIMEOUT_MS,
      };
    });
  }

  // The commit a passing phase judges (see `acceptanceCommitOf`).
  function pairCommitOf(
    pair: AcceptancePair,
  ): Effect.Effect<string, FsError | AcceptanceCommitMissingError, FileSystem> {
    return acceptanceCommitOf({ runPath, shortName, phases: plan.phases, pair });
  }

  // The model resolution and the security posture of a phase entered fresh,
  // headless or interactive: writes model-resolution.json and security.json,
  // which an interactive phase's later turns read. Its entry has already
  // refused a newer phase file (refuseNewerPhaseFiles).
  function resolvePhaseAgent(args: {
    readonly phase: PhaxPlanPhase;
    readonly worktreePath: string;
    readonly phaseFolderPath: string;
    readonly skillEditGrants: readonly string[];
  }) {
    return Effect.gen(function* () {
      const telemetry = yield* SystemTelemetry;
      const { phase, phaseFolderPath } = args;
      // The resolved policy is provider-independent (filesystem/network/mcp
      // come from config + worktree, not the provider), so compute it once
      // and reuse it for both the routing security filter and the selected
      // run.
      const securityPolicy = resolveSecurityPolicy({
        mode: securityMode,
        worktreePath: args.worktreePath,
        config: config.security,
      });
      const outcome = resolveModel(
        { model: phase.model, effort: phase.effort },
        routing,
        providerConfig,
        securityFilterFor(securityPolicy),
      );
      // Refused before any agent starts: nothing enabled serves the phase.
      if (outcome.kind === "refused") {
        return yield* Effect.fail(routingRefusedError(outcome.refusal, providersPath));
      }
      const resolution = outcome.resolution;

      yield* telemetry.recordEvent(
        makeModelResolvedTelemetryEvent({
          runId,
          operationId: phase.id,
          requestedFamily: resolution.requested.family,
          requestedEffort: resolution.requested.effort,
          selectedProvider: resolution.selected.provider,
          selectedFamily: resolution.selected.family,
          selectedConcreteModel: resolution.selected.concreteModel,
          ...(resolution.selected.thinking !== undefined
            ? { selectedThinking: resolution.selected.thinking }
            : {}),
          relationship: resolution.relationship,
          reason: resolution.reason,
        }),
      );

      yield* writeModelResolution(phaseFolderPath, resolution);

      // Build and write security posture artifact
      const evaluation = evaluateProviderSecurity(resolution.selected.provider, securityPolicy);
      const frozenResult = frozenCommandsFor(resolution.selected.provider, securityPolicy);
      if (frozenResult.degraded) {
        output.warn(
          `[phax] Warning: phase "${phase.id}" — command-precision enforcement is degraded for provider "${resolution.selected.provider}". Narrow allowances are not enforceable at command level (enforcement: none). See security.json for details.`,
        );
      }
      const securityPosture = phasePosture({
        policy: securityPolicy,
        provider: resolution.selected.provider,
        downgraded: evaluation.downgraded,
        marks: evaluation.marks,
        mcpServers,
        frozen: frozenResult,
        skillEditGrants: args.skillEditGrants,
        protectedList: runProtectedList,
        providerSkippedForSecurity: resolution.skippedForSecurity ?? [],
        stop: null,
      });
      yield* applySecurityPosture(phase.id, phaseFolderPath, securityPosture);
      return { resolution, securityPolicy, frozenResult };
    });
  }

  // A phase's security.json, written with the posture its next session is given, and the
  // `security.policy.applied` event that says so: at a fresh phase entry, and when a resume
  // rewrites it for the fix session or handoff turn it resumes.
  function applySecurityPosture(
    phaseId: string,
    phaseFolderPath: string,
    posture: SecurityPosture,
  ): Effect.Effect<void, FsError, FileSystem | SystemTelemetry> {
    return Effect.gen(function* () {
      const telemetry = yield* SystemTelemetry;
      yield* writeSecurityFile(phaseFolderPath, posture);
      yield* telemetry.recordEvent(
        makeSecurityPolicyAppliedTelemetryEvent({
          runId,
          operationId: phaseId,
          mode: posture.mode,
          provider: posture.provider,
          sandboxEnabled: posture.sandboxEnabled,
          networkProfile: posture.network.profile,
          mcpMode: posture.mcp.mode,
          downgraded: posture.downgraded,
          skippedForSecurity: posture.providerSkippedForSecurity,
        }),
      );
    });
  }

  // The phase's security.json rewritten with the posture a resumed session (a fix session, the
  // handoff turn) is given, keeping its stop section and routing skips.
  function applySessionPosture(args: {
    readonly phaseId: string;
    readonly phaseFolderPath: string;
    readonly provider: ProviderId;
    readonly policy: SecurityPolicy;
    readonly frozen: FrozenAgentCommands;
    readonly skillEditGrants: readonly string[];
    readonly kept: KeptPosture;
  }): Effect.Effect<void, FsError, FileSystem | SystemTelemetry> {
    const evaluation = evaluateProviderSecurity(args.provider, args.policy);
    return applySecurityPosture(
      args.phaseId,
      args.phaseFolderPath,
      phasePosture({
        policy: args.policy,
        provider: args.provider,
        downgraded: evaluation.downgraded,
        marks: evaluation.marks,
        mcpServers,
        frozen: args.frozen,
        skillEditGrants: args.skillEditGrants,
        protectedList: runProtectedList,
        providerSkippedForSecurity: args.kept.providerSkippedForSecurity,
        stop: args.kept.stop,
      }),
    );
  }

  // cleanupPhase dispatches CleanupStarted/CleanupCompleted internally.
  // If cleanup fails (dirty worktree, setup command failure, git error), dispatch
  // CleanupFailed to pause the run as `interrupted` with the phase in `cleaning_up`,
  // then re-raise as CleanupPausedError so the top-level guard skips RunFailed.
  function cleanupCommittedPhase(args: {
    readonly phase: PhaxPlanPhase;
    readonly worktreePath: WorktreePath;
    readonly phaseFolderPath: string;
    readonly cleanupCommands: readonly string[];
  }) {
    const { phase, worktreePath, phaseFolderPath } = args;
    return cleanupPhase({
      worktreePath,
      phaseFolderPath,
      cleanupCommands: args.cleanupCommands,
      repoRoot: config.repoRoot,
      isFinalPhase: false,
      runPath,
      shortName,
      phaseId: phase.id,
    }).pipe(
      Effect.catch((e) =>
        Effect.gen(function* () {
          const reason = e instanceof Error ? e.message : String(e);
          yield* dispatch(
            {
              ...eventBase(phase.id),
              type: "CleanupFailed" as const,
              phaseId: phase.id as PhaseId,
              worktreePath,
              reason,
              dirtyPaths: e instanceof CleanupDirtyWorktreeError ? e.dirtyPaths : [],
            },
            dispatchCtx(phaseFolderPath, phase.id),
          );
          const failed = `the cleanup step of phase \`${phase.id}\` failed: `;
          return yield* Effect.fail(
            new CleanupPausedError({
              message: `${failed}${reason}`,
              problemText: `${failed}${e instanceof Error ? problemTextOf(e) : reason}`,
              steps: stepsOf(e),
              phaseId: phase.id,
              cause: e,
            }),
          );
        }),
      ),
    );
  }

  // The closed stops before phase `i`, read from disk so a resumed run sees
  // the stops an earlier invocation closed. Chosen by each phase's status
  // `stop`, never by its mode. A run with no phase before `i` that could have
  // stopped (declared, or in the run's hold) reads nothing, so its prompts
  // stay as they were.
  function reviewCorrectionsFor(i: number, hold: RunHold) {
    return Effect.gen(function* () {
      if (
        !plan.phases.slice(0, i).some((p) => p.mode === "interactive" || holdsPhase(hold, p.id))
      ) {
        return [];
      }
      const infoResult = resolveRun(namespace, shortName, config.stateRoot);
      if (Result.isFailure(infoResult)) {
        return yield* Effect.fail(
          new RegistryCorruptionError({
            message: `run \`${shortName}\` cannot be resolved for its review corrections: ${infoResult.failure}`,
            registryPath: join(config.stateRoot, "registry.json"),
          }),
        );
      }
      return yield* readReviewCorrections(
        runPath,
        plan.phases,
        i,
        infoResult.success.phaseStatuses,
      );
    });
  }

  // What the record of a held phase needs, read from the phase's own files and
  // never from HEAD: the builder's binding, the phase commit and the builder's
  // usage recorded at the hold point; on a closed stop's re-entry, its stop.
  function readHeldRecord(
    phaseFolderPath: string,
    phaseId: string,
    closed: boolean,
  ): Effect.Effect<StopRecordInputs, FsError | RegistryCorruptionError, FileSystem> {
    return Effect.gen(function* () {
      const binding = yield* Effect.promise(() => readAgentBinding(phaseFolderPath));
      if (Result.isFailure(binding)) {
        return yield* Effect.fail(
          new RegistryCorruptionError({
            message: `phase \`${phaseId}\` of run \`${shortName}\` cannot be resumed, because its agent-binding.json is missing or unreadable: ${binding.failure.message}`,
            registryPath: join(phaseFolderPath, "agent-binding.json"),
          }),
        );
      }
      const { commit } = yield* readPhaseCommit(phaseFolderPath);
      if (commit === null) {
        return yield* Effect.fail(
          new FsError({ message: `\`${phaseId}\` is held but noted no commit in its status` }),
        );
      }
      // Records off owe no record: the session is not read for its usage. A
      // close that found no interactive-session.json writes one with no
      // builder usage, so the record then names none rather than leave the
      // stop unresumable.
      const session = config.records.enabled
        ? yield* readInteractiveSession(phaseFolderPath)
        : null;
      const usage: RecordUsageSource =
        session === null || session.builderUsage === null
          ? { kind: "none" }
          : { kind: "recorded", usage: session.builderUsage };
      return {
        provider: binding.success.provider,
        model: binding.success.model,
        effort: binding.success.effort,
        usage,
        sourceSha: commit,
        closedStop: closed ? yield* readClosedStop(phaseFolderPath, phaseId) : undefined,
      };
    });
  }

  // What a committed phase owes after its valid handoff needs, read from its
  // own files: the commit noted in its status (never HEAD) and, when records
  // are on, the builder's binding. Its worktree is checked, not required: a gone
  // one has nothing left for the cleanup to clean.
  function readPostHandoffInputs(
    phaseFolderPath: string,
    phaseId: string,
    worktreePath: string | undefined,
  ): Effect.Effect<
    PostHandoffInputs,
    FsError | RegistryCorruptionError | UnsafeGitStateError | WorktreeCreationError,
    FileSystem
  > {
    return Effect.gen(function* () {
      const fs = yield* FileSystem;
      const branchStr = `${runBranch}--${phaseId}`;
      const phaseBranch = decodeBranchName(branchStr);
      if (Result.isFailure(phaseBranch)) {
        return yield* Effect.fail(
          new UnsafeGitStateError({
            message: `\`${branchStr}\` is not a valid phase branch`,
            repoPath: config.repoRoot,
          }),
        );
      }
      let worktree: WorktreePath | null = null;
      if (worktreePath !== undefined && (yield* fs.exists(worktreePath))) {
        const decoded = decodeWorktreePath(worktreePath);
        if (Result.isFailure(decoded)) {
          return yield* Effect.fail(
            new WorktreeCreationError({
              message: `\`${worktreePath}\` is not a valid worktree path`,
              branch: phaseBranch.success,
              path: worktreePath,
            }),
          );
        }
        worktree = decoded.success;
      }
      let assignment: PostHandoffInputs["assignment"] = null;
      if (config.records.enabled) {
        const binding = yield* Effect.promise(() => readAgentBinding(phaseFolderPath));
        if (Result.isFailure(binding)) {
          return yield* Effect.fail(
            new RegistryCorruptionError({
              message: `phase \`${phaseId}\` of run \`${shortName}\` cannot be resumed, because its agent-binding.json is missing or unreadable: ${binding.failure.message}`,
              registryPath: join(phaseFolderPath, "agent-binding.json"),
            }),
          );
        }
        const { provider, model, effort } = binding.success;
        assignment = { provider, model, effort };
      }
      // A back-reference only, as the committed path's HEAD lookup is.
      const { commitHash } = yield* readPhaseStatus(phaseFolderPath);
      return { branch: phaseBranch.success, worktree, assignment, sourceSha: commitHash };
    });
  }

  // A phase's reconciliation as its run folder holds it, read on a resume
  // before RunResumeRequested: one that is missing, not JSON or does not
  // decode refuses the resume, naming the file, with the run as it was.
  function readRunFolderReconciliation(
    phaseFolderPath: string,
    phaseId: string,
  ): Effect.Effect<ReconciliationResult, FsError | RegistryCorruptionError, FileSystem> {
    return Effect.gen(function* () {
      const fs = yield* FileSystem;
      const path = join(phaseFolderPath, "file-reconciliation.json");
      const refuse = (problem: string) =>
        Effect.fail(
          new RegistryCorruptionError({
            message: [
              `phase \`${phaseId}\` of run \`${shortName}\` cannot be resumed, because \`${path}\` ${problem}`,
              "help: restore it, then resume again",
            ].join("\n"),
            registryPath: path,
          }),
        );
      if (!(yield* fs.exists(path))) return yield* refuse("is missing");
      const text = yield* fs.readText(path);
      const parsed = yield* Effect.try({
        try: () => JSON.parse(text) as unknown,
        catch: () => "not-json" as const,
      }).pipe(Effect.result);
      if (Result.isFailure(parsed)) return yield* refuse("is not JSON");
      const decoded = readPhaseFileReconciliationFile(path, parsed.success);
      if (Result.isFailure(decoded)) {
        return yield* refuse(`does not decode (${decoded.failure.message})`);
      }
      return decoded.success;
    });
  }

  // A phase-handoff.json found in the phase folder on a re-entry past the
  // handoff turn, written by hand when the turn could not run again: judged
  // against the run folder's reconciliation and recorded as the turn records
  // its draft (phase-handoff.md, phase-handoff-findings.json), with no agent
  // turn. A refused one pauses the run as a refused draft does.
  function recordHandWrittenHandoff(
    phaseId: string,
    phaseFolderPath: string,
    reconciliation: ReconciliationResult,
  ) {
    return recordWrittenHandoff({
      phaseFolderPath,
      runPath,
      shortName,
      phaseId,
      reconciliation,
    }).pipe(
      Effect.catchTag("HandoffRefusedError", (e) =>
        Effect.fail(
          new HandoffPausedError({
            message: `the handoff of phase \`${phaseId}\` is refused: ${e.message}`,
            phaseId,
            cause: e,
          }),
        ),
      ),
    );
  }

  // Whether the records branch already holds a phase record of this run's
  // phase. A listing failure fails before RunResumeRequested.
  function phaseRecordExists(phaseId: string) {
    return listRecords({
      records: config.records,
      repoRoot: config.repoRoot,
      publishRemote: config.publish.remote,
      ...(config.records.destination.kind === "repo"
        ? { recordsClonePath: recordsClonePath(config.stateRoot, namespace) }
        : {}),
      runId,
    }).pipe(
      Effect.map(
        (listed) =>
          listed.kind === "listed" &&
          listed.records.some((r) => r.kind === "phase" && r.phaseId === phaseId),
      ),
    );
  }

  const program = Effect.gen(function* () {
    const telemetry = yield* SystemTelemetry;
    // The hold recorded when the run was named: every invocation holds
    // exactly these phases, and no caller passes another.
    const hold = yield* readRunHold(runPath);

    yield* telemetry.recordEvent(makeStepStartedTelemetryEvent({ runId, step: "config.discover" }));
    yield* telemetry.recordEvent(
      makeStepCompletedTelemetryEvent({ runId, step: "config.validate", result: "success" }),
    );

    // The plan was cleared before this call (the ClearedPlan it requires): a new check
    // that does not need the run belongs in the shared run preflight set, not inline here.

    const branchResult = decodeBranchName(runBranch);
    if (Result.isFailure(branchResult)) {
      return yield* Effect.fail(
        new UnsafeGitStateError({
          message: `the branch name \`${runBranch}\` is empty, and a branch name must not be`,
          repoPath: config.repoRoot,
        }),
      );
    }
    const branch: BranchName = branchResult.success;
    // A run `phax run` just created starts here. A resume that restarts at
    // phase-01 runs the same start only once its restart check has passed
    // (below), so a refused resume changes nothing.
    const statusAtStart = yield* readRunStatusForWrite(runPath);
    const freshRun = statusAtStart.state === "created";
    // A fix run's fate key, read once: its commits carry the root's short name, and its phase
    // commit the reviewed run and the findings.
    const fixKey =
      statusAtStart.fix === null
        ? undefined
        : {
            rootShortName: statusAtStart.fix.root.shortName,
            reviewedRunId: statusAtStart.fix.reviewed.runId,
            findings: statusAtStart.fix.findings,
          };
    const startRun = Effect.gen(function* () {
      yield* prepareRunBranch(shortName, runBranch, config.repoRoot);
      yield* dispatch({ ...eventBase(), type: "RunStarted" }, dispatchCtx());
      yield* recordGateProfileInRunStatus(runPath, gateProfileId);
      // A run under a finish names it, and each step it leaves out; a run without one says nothing.
      const finishLine = finishStartLine(cleared.finish);
      if (finishLine !== null) output.warn(`[phax] ${finishLine}`);
    });
    if (startIndex === 0 && freshRun) yield* startRun;

    // `previousPhaseBranch` tracks the ref each new phase branches off.
    // On a fresh run phase-01 branches off the run branch; phase-N branches off
    // phase-(N-1). On resume we seed it from the last completed phase so the
    // chain is correct without any extra disk read — the naming is total.
    let previousPhaseBranch: BranchName = branch;
    if (startIndex > 0) {
      const prevPhase = plan.phases[startIndex - 1];
      if (prevPhase !== undefined) {
        const prevBranchStr = `${runBranch}--${prevPhase.id}`;
        const prevBranchResult = decodeBranchName(prevBranchStr);
        if (Result.isFailure(prevBranchResult)) {
          return yield* Effect.fail(
            new UnsafeGitStateError({
              message: `the branch name \`${prevBranchStr}\` is empty, and a branch name must not be`,
              repoPath: config.repoRoot,
            }),
          );
        }
        previousPhaseBranch = prevBranchResult.success;
      }
    }

    // Capture the resumed phase's persisted PhaseStatus BEFORE dispatching
    // RunResumeRequested — that dispatch lifts a gates_exhausted phase to
    // `running`, so reading after the dispatch would lose the marker we need to
    // take the gate-first re-entry path below.
    const resumePhase = plan.phases[startIndex];
    const resumePhaseFolderPath = resumePhase ? join(runPath, resumePhase.id) : undefined;
    const resumePhaseId = resumePhase?.id;
    let resumeFromGate = false;
    let resumeFromHandoff = false;
    let resumeFromCommit = false;
    let resumeFromCleanup = false;
    let resumeFromCompletion = false;
    // A non-final committed phase outside the hold whose handoff is valid but
    // whose cleanup never started: a person wrote its handoff by hand after
    // its handoff turn was cut short, or an interrupt came between the handoff
    // and the cleanup. Only its briefs, its record (when owed) and its cleanup
    // run.
    let resumeAfterHandoff = false;
    // An interactive phase awaiting review: the resume closes its stop.
    let resumeFromStop = false;
    // A headless phase awaiting review: a held stop, closed by this resume.
    let resumeFromHeldStop = false;
    // A non-final phase whose stop is closed but whose cleanup is not done, and
    // the cause of that stop.
    let resumeFromClosedStop = false;
    let resumeClosedCause: "declared" | "held" | undefined;
    // A held phase whose stop is still owed, committed or handoff_failed, with
    // its handoff already validated and copied. It re-enters the hold point
    // with no agent turn, gate, commit or handoff turn. Without a valid copy
    // (a committed phase interrupted during its handoff turn, or a failed
    // handoff) it takes the handoff re-entry and stops once the handoff passes.
    let resumeAtHoldPoint = false;
    let resumeSessionId: string | undefined;
    let resumeWorktreePath: string | undefined;
    // Whether the start phase has a status already: a fresh run's first phase
    // has none, a resumed phase has one (unless a reset archived it).
    let resumePhaseEntered = false;
    reentryReading = true;
    if (resumePhase !== undefined) {
      const infoResult = resolveRun(namespace, shortName, config.stateRoot);
      if (Result.isSuccess(infoResult)) {
        const phaseStatus = infoResult.success.phaseStatuses.find(
          (p) => p.phaseId === resumePhase.id,
        );
        resumePhaseEntered = phaseStatus !== undefined;
        const owesHeldStop =
          phaseStatus !== undefined &&
          phaseStatus.stop === null &&
          startIndex < plan.phases.length - 1 &&
          holdsPhase(hold, resumePhase.id);
        if (phaseStatus?.state === "gates_exhausted") {
          resumeFromGate = true;
          resumeSessionId = phaseStatus.claudeSessionId;
          resumeWorktreePath = phaseStatus.worktreePath;
        } else if (
          phaseStatus !== undefined &&
          owesHeldStop &&
          (phaseStatus.state === "committed" || phaseStatus.state === "handoff_failed") &&
          resumePhaseFolderPath !== undefined &&
          (yield* committedHandoffIsValid(resumePhaseFolderPath))
        ) {
          resumeAtHoldPoint = true;
          resumeWorktreePath = phaseStatus.worktreePath;
        } else if (
          phaseStatus?.state === "handoff_failed" ||
          (owesHeldStop && phaseStatus?.state === "committed")
        ) {
          // A held phase committed before its handoff was copied (interrupted
          // during the handoff turn) re-runs only the handoff, as a failed one.
          resumeFromHandoff = true;
          resumeSessionId = phaseStatus.claudeSessionId;
          resumeWorktreePath = phaseStatus.worktreePath;
        } else if (phaseStatus?.state === "passed") {
          resumeFromCommit = true;
          resumeSessionId = phaseStatus.claudeSessionId;
          resumeWorktreePath = phaseStatus.worktreePath;
        } else if (phaseStatus?.state === "cleaning_up") {
          resumeFromCleanup = true;
          resumeSessionId = phaseStatus.claudeSessionId;
          resumeWorktreePath = phaseStatus.worktreePath;
        } else if (
          phaseStatus?.state === "committed" &&
          phaseStatus.stop === null &&
          resumePhaseFolderPath !== undefined &&
          !(yield* committedHandoffIsValid(resumePhaseFolderPath))
        ) {
          // A limit inside the handoff turn leaves the run running and the
          // phase committed with no valid handoff, final or not: it owes the
          // handoff, and re-runs only that turn before going on.
          resumeFromHandoff = true;
          resumeSessionId = phaseStatus.claudeSessionId;
          resumeWorktreePath = phaseStatus.worktreePath;
        } else if (
          phaseStatus?.state === "committed" &&
          phaseStatus.stop === null &&
          startIndex < plan.phases.length - 1
        ) {
          // Its handoff is valid (the branch above took an invalid one) and
          // it is outside the hold (a held one re-enters its hold point).
          // Every such phase goes on to its cleanup in the invocation that
          // validates its handoff, so only what follows the handoff is owed:
          // a handoff written by hand, or an interrupt before the cleanup.
          resumeAfterHandoff = true;
          resumeSessionId = phaseStatus.claudeSessionId;
          resumeWorktreePath = phaseStatus.worktreePath;
        } else if (phaseStatus?.state === "committed" && startIndex === plan.phases.length - 1) {
          // A `committed` final phase (its handoff valid) means the run paused at artifact completion
          // (ArtifactCompletionFailed): commit/handoff already landed, only the
          // completion step remains. `committed` is transient for non-final
          // phases (they pause as `cleaning_up`), so the final-phase guard is what
          // distinguishes this re-entry.
          resumeFromCompletion = true;
          resumeSessionId = phaseStatus.claudeSessionId;
          resumeWorktreePath = phaseStatus.worktreePath;
        } else if (
          phaseStatus?.state === "committed" &&
          phaseStatus.stop?.status === "closed" &&
          startIndex < plan.phases.length - 1
        ) {
          // A close that dispatched its state event and was interrupted before
          // its cleanup: only what it still owes (a held stop's record, then
          // the cleanup) runs.
          resumeFromClosedStop = true;
          resumeClosedCause = phaseStatus.stop.cause;
          resumeWorktreePath = phaseStatus.worktreePath;
        } else if (phaseStatus?.state === "awaiting_review") {
          // Read before RunResumeRequested parks review-stop.json. A crashed
          // close left the run `running`, its phase still awaiting_review, so
          // it re-enters here too. A headless phase's stop is a held one.
          if (resumePhase.mode === "headless") resumeFromHeldStop = true;
          else resumeFromStop = true;
          resumeWorktreePath = phaseStatus.worktreePath;
        }
      }
    }

    // A stop's or a hold point's re-entry: only its recorded worktree is
    // needed; an interactive phase has no claudeSessionId and no
    // agent-binding.json, and a hold point runs no session. Fails, with
    // nothing changed, when the worktree is gone or a name does not decode.
    function interactiveReentry(
      phaseId: string,
      worktreePath: string | undefined,
    ): Effect.Effect<
      { readonly branch: BranchName; readonly worktree: WorktreePath },
      WorktreeCreationError | UnsafeGitStateError
    > {
      return Effect.gen(function* () {
        if (worktreePath === undefined || !existsSync(worktreePath)) {
          return yield* Effect.fail(
            new WorktreeCreationError({
              message: `phase \`${phaseId}\` of run \`${shortName}\` cannot be resumed, because its worktree \`${worktreePath ?? "<unknown>"}\` no longer exists`,
              branch,
              path: worktreePath ?? "",
            }),
          );
        }
        const branchStr = `${runBranch}--${phaseId}`;
        const phaseBranch = decodeBranchName(branchStr);
        if (Result.isFailure(phaseBranch)) {
          return yield* Effect.fail(
            new UnsafeGitStateError({
              message: `\`${branchStr}\` is not a valid phase branch`,
              repoPath: config.repoRoot,
            }),
          );
        }
        const worktree = decodeWorktreePath(worktreePath);
        if (Result.isFailure(worktree)) {
          return yield* Effect.fail(
            new WorktreeCreationError({
              message: `\`${worktreePath}\` is not a valid worktree path`,
              branch: phaseBranch.success,
              path: worktreePath,
            }),
          );
        }
        return { branch: phaseBranch.success, worktree: worktree.success };
      });
    }

    // The hold point of a non-final headless phase of the run's hold: after
    // its commit, its validated handoff and its pulled briefs, before its
    // record and its cleanup. It stops the run there with no agent turn, and
    // returns only when the phase's stop is already recorded. Any failure
    // before ReviewStopReached dispatches HoldPointFailed (the run interrupted,
    // the phase committed) and pauses as HoldPointPausedError: no record, no
    // RunFailed.
    function holdPoint(args: {
      readonly phase: PhaxPlanPhase;
      readonly phaseIndex: number;
      readonly phaseFolderPath: string;
      readonly worktreePath: WorktreePath;
    }) {
      const { phase, phaseFolderPath, worktreePath } = args;
      let phaseCommit: string | undefined;
      const reach = Effect.gen(function* () {
        const status = yield* readPhaseStatus(phaseFolderPath);
        if (status.stop !== null) return null;
        phaseCommit = status.commitHash;
        if (phaseCommit === undefined) {
          return yield* Effect.fail(
            new FsError({ message: `\`${phase.id}\` is held but noted no commit in its status` }),
          );
        }
        const binding = yield* Effect.promise(() => readAgentBinding(phaseFolderPath));
        if (Result.isFailure(binding)) {
          return yield* Effect.fail(new FsError({ message: binding.failure.message }));
        }
        const { provider, model, effort, sessionId } = binding.success;
        const posture = yield* readPhasePosture(phaseFolderPath);
        return yield* stopAtHeldPhase({
          runId,
          shortName,
          runPath,
          mainCheckout: config.repoRoot,
          phases: plan.phases,
          phase,
          phaseIndex: args.phaseIndex,
          phaseFolder: phaseFolderPath,
          worktree: worktreePath,
          provider,
          model,
          effort,
          policy: posture.policy,
          agentCommands: posture.agentCommands,
          gateCommands: selectGateSteps(gateSteps, false).map((s) => displayStepCommand(s.command)),
          planSections: planSections.sections,
          base: status.base,
          phaseCommit,
          builder: sessionId === null ? null : { sessionId, startedAt: status.createdAt },
        });
      });
      return reach.pipe(
        Effect.catch((e) =>
          Effect.gen(function* () {
            const reason = e instanceof Error ? e.message : String(e);
            yield* dispatch(
              {
                ...eventBase(phase.id),
                type: "HoldPointFailed",
                phaseId: phase.id as PhaseId,
                // Not persisted: the status keeps its own commitHash. Unknown
                // only when the status itself could not be read.
                phaseCommit: phaseCommit ?? "",
                worktreePath,
                reason,
              },
              dispatchCtx(phaseFolderPath, phase.id),
            ).pipe(Effect.catch(() => Effect.void));
            return yield* Effect.fail(
              new HoldPointPausedError({
                message: `the hold point of phase \`${phase.id}\` failed: ${reason}`,
                phaseId: phase.id,
                cause: e,
              }),
            );
          }),
        ),
        Effect.flatMap((report) =>
          report === null
            ? Effect.void
            : Effect.fail(
                new AwaitingReviewStopError({
                  message: `run \`${shortName}\` awaits review at \`${phase.id}\`, which \`--hold\` holds`,
                  run: shortName,
                  phase: phase.id,
                  report,
                }),
              ),
        ),
      );
    }

    // A stop's worktree is checked before RunResumeRequested, so a stop whose
    // worktree is gone is refused with the run still awaiting review.
    const stopReentry =
      (resumeFromStop || resumeFromHeldStop || resumeFromClosedStop) && resumePhase !== undefined
        ? yield* interactiveReentry(resumePhase.id, resumeWorktreePath)
        : undefined;
    // What a stop's record needs is read now, before RunResumeRequested, for
    // either cause, so a failure changes nothing and nothing is read after
    // the close.
    const stopCause: "declared" | "held" | undefined = resumeFromStop
      ? "declared"
      : resumeFromHeldStop
        ? "held"
        : resumeFromClosedStop
          ? resumeClosedCause
          : undefined;
    // A closed stop owes its record only when none is on the records branch
    // yet, which is listed now for the same reason; only then is its stop
    // read back from its files.
    const closedStopOwesRecord =
      resumeFromClosedStop && config.records.enabled && resumePhaseId !== undefined
        ? !(yield* phaseRecordExists(resumePhaseId))
        : false;
    const stopRecordInputs =
      stopCause !== undefined && resumePhase !== undefined && resumePhaseFolderPath !== undefined
        ? stopCause === "held"
          ? yield* readHeldRecord(resumePhaseFolderPath, resumePhase.id, closedStopOwesRecord)
          : yield* readDeclaredRecord(resumePhaseFolderPath, resumePhase, closedStopOwesRecord)
        : undefined;
    // So is a hold point's: its worktree and branch must still be there.
    const holdPointReentry =
      resumeAtHoldPoint && resumePhase !== undefined
        ? yield* interactiveReentry(resumePhase.id, resumeWorktreePath)
        : undefined;
    // So is what follows a valid handoff, its record owed only when none is
    // on the records branch yet: an interrupt may have come after it.
    const postHandoffInputs =
      resumeAfterHandoff && resumePhase !== undefined && resumePhaseFolderPath !== undefined
        ? yield* readPostHandoffInputs(resumePhaseFolderPath, resumePhase.id, resumeWorktreePath)
        : undefined;
    // A resume into the handoff turn judges the draft against the phase's
    // reconciliation as its run folder holds it (the phase committed, so a
    // diff of HEAD would be empty): read now, so an unreadable one refuses the
    // resume with the run as it was.
    const handoffTurnReconciliation =
      resumeFromHandoff && resumePhase !== undefined && resumePhaseFolderPath !== undefined
        ? yield* readRunFolderReconciliation(resumePhaseFolderPath, resumePhase.id)
        : undefined;
    // A phase-handoff.json on these re-entries may have been written by hand,
    // so it is judged and recorded before what follows it; the reconciliation
    // it is judged against is read now, so an unreadable one refuses the
    // resume with the run as it was.
    const handWrittenHandoffReconciliation =
      (resumeAfterHandoff || resumeAtHoldPoint) &&
      resumePhase !== undefined &&
      resumePhaseFolderPath !== undefined &&
      (yield* (yield* FileSystem).exists(join(resumePhaseFolderPath, "phase-handoff.json")))
        ? yield* readRunFolderReconciliation(resumePhaseFolderPath, resumePhase.id)
        : undefined;
    const postHandoffOwesRecord =
      resumeAfterHandoff && config.records.enabled && resumePhaseId !== undefined
        ? !(yield* phaseRecordExists(resumePhaseId))
        : false;
    // The start phase's gate already ran on these re-entries, so it judges no
    // acceptance commit again.
    const startGateAlreadyRan =
      resumeFromStop ||
      resumeFromHeldStop ||
      resumeFromClosedStop ||
      resumeAtHoldPoint ||
      resumeAfterHandoff;
    // The re-entries whose phase session resumes (a fix session, a handoff
    // turn): each rewrites the phase's security.json with what it is given,
    // keeping what is read now, so an unreadable file changes nothing.
    const resumesPhaseSession = resumeFromGate || resumeFromHandoff || resumeFromCommit;
    const keptPosture: KeptPosture | null =
      resumesPhaseSession && resumePhaseFolderPath !== undefined
        ? yield* readKeptPosture(resumePhaseFolderPath)
        : null;

    // How the start phase is entered, as the loop below enters it, and the
    // session it starts first: what the restart check routes and asks the
    // provider about.
    function restartEntryOf(
      phase: PhaxPlanPhase,
      phaseFolderPath: string,
    ): Effect.Effect<RestartEntry, FsError, FileSystem> {
      return Effect.gen(function* () {
        const skillEditGrants = allowSkillEdits ? phaseSkillEditGrants(phase) : [];
        const reentered =
          phase.mode === "interactive"
            ? resumeFromStop || resumeFromClosedStop || resumeFromCleanup
            : resumeAtHoldPoint ||
              resumeFromHeldStop ||
              resumeFromClosedStop ||
              resumeAfterHandoff ||
              resumeFromGate ||
              resumeFromHandoff ||
              resumeFromCommit ||
              resumeFromCleanup ||
              resumeFromCompletion;
        if (!reentered) {
          // Where createPhaseWorktree puts the phase's worktree.
          const worktreePath = join(
            config.stateRoot,
            "worktrees",
            runKey(namespace, shortName),
            phase.id,
          );
          const policy = resolveSecurityPolicy({
            mode: securityMode,
            worktreePath,
            config: config.security,
          });
          return {
            kind: "routed",
            route: {
              request: { model: phase.model, effort: phase.effort },
              routing,
              providerConfig,
              providersPath,
              policy,
            },
            sessionFor:
              phase.mode === "interactive"
                ? null
                : (assignment) =>
                    phaseAgentOptions({
                      assignment,
                      worktreePath,
                      phaseFolderPath,
                      policy,
                      frozen: frozenCommandsFor(assignment.provider, policy),
                      skillEditGrants,
                    }),
          };
        }
        // A session re-entry the loop refuses before its session (no session
        // id, no worktree, no readable binding) starts none to ask about.
        if (
          phase.mode === "interactive" ||
          !resumesPhaseSession ||
          resumeSessionId === undefined ||
          resumeWorktreePath === undefined
        ) {
          return { kind: "none" };
        }
        const fs = yield* FileSystem;
        if (!(yield* fs.exists(resumeWorktreePath))) return { kind: "none" };
        const binding = yield* Effect.promise(() => readAgentBinding(phaseFolderPath));
        if (Result.isFailure(binding)) return { kind: "none" };
        const { provider, model, effort } = binding.success;
        const policy = resolveSecurityPolicy({
          mode: securityMode,
          worktreePath: resumeWorktreePath,
          config: config.security,
        });
        return {
          kind: "bound",
          session: phaseAgentOptions({
            assignment: { provider, model, effort },
            worktreePath: resumeWorktreePath,
            phaseFolderPath,
            policy,
            // A resume into the handoff turn starts the handoff turn's session.
            frozen: frozenCommandsFor(provider, policy, resumeFromHandoff ? "handoff" : "phase"),
            skillEditGrants,
          }),
        };
      });
    }

    // A resume checks the phase it restarts at, read-only, once every read
    // above has passed: its acceptance commit, a fresh entry's routing and
    // the provider's confinement answer for its first session. Still under
    // reentryReading, so a refusal leaves the run exactly as it was, and it
    // comes before the priority record and, for a resume restarting at
    // phase-01, the run's start below. A fresh run is not checked: a refusal
    // there still fails it.
    if (
      (startIndex > 0 || resumePhaseEntered || !freshRun) &&
      resumePhase !== undefined &&
      resumePhaseFolderPath !== undefined
    ) {
      const role = acceptanceRoleOf(plan.phases, resumePhase.id);
      yield* checkRestart({
        runPath,
        shortName,
        phases: plan.phases,
        acceptancePair: role?.role === "passing" && !startGateAlreadyRan ? role.pair : null,
        entry: yield* restartEntryOf(resumePhase, resumePhaseFolderPath),
      });
    }
    // A resume's --provider-priority that replaces the recorded one is recorded
    // once every check has passed and before RunResumeRequested, so the
    // restarted phase's first session already sees it. Still under
    // reentryReading: a failed write leaves the run's state as it was.
    if (opts.priorityToRecord !== undefined) {
      yield* dispatch(
        {
          ...eventBase(resumePhaseId),
          type: "ProviderPriorityRecorded",
          providers: opts.priorityToRecord,
        },
        dispatchCtx(resumePhaseFolderPath, resumePhaseId),
      );
    }
    reentryReading = false;
    // A resume restarting at phase-01 prepares the run branch and records the
    // gate profile only now, every check passed.
    if (startIndex === 0 && !freshRun) yield* startRun;

    // Lift a rate-limited run+phase back to running. On a fresh run the reducer
    // returns Ignored (run already running) and produces no writes; on resume
    // it transitions both the run and the in-flight phase to `running` so the
    // forward dispatches below treat the resumed phase as a normal new phase.
    yield* dispatch(
      { ...eventBase(resumePhaseId), type: "RunResumeRequested" },
      dispatchCtx(resumePhaseFolderPath, resumePhaseId),
    );

    const setupCommands: readonly string[] = config.raw.commands?.setup ?? [];
    const cleanupCommands: readonly string[] = config.raw.commands?.cleanup ?? [];

    let finalWorktreePath: WorktreePath | undefined;
    let finalPhaseId: string | undefined;
    // The phase statuses read for the final review, before it opened.
    let finalReviewStatuses: readonly PhaseStatus[] = [];
    let publishedPrUrl: string | undefined;
    let endReviewFindings: ReviewFindings | undefined;
    let artifactCompletions: RunCompletionReport | undefined;

    for (let i = startIndex; i < plan.phases.length; i++) {
      const phase = plan.phases[i];
      if (phase === undefined) continue;
      const isFinal = i === plan.phases.length - 1;
      const phaseSteps = selectGateSteps(gateSteps, isFinal);
      const isResumeFromGate = i === startIndex && resumeFromGate;
      const isResumeFromHandoff = i === startIndex && resumeFromHandoff;
      const isResumeFromCommit = i === startIndex && resumeFromCommit;
      const isResumeFromCleanup = i === startIndex && resumeFromCleanup;
      const isResumeFromCompletion = i === startIndex && resumeFromCompletion;
      // A passing phase judges its acceptance phase's commit: refuse before
      // anything of the phase runs when the acceptance phase noted none.
      // A stop's re-entry, a closed stop's and a hold point's skip it: that
      // phase's gate already ran.
      // On a resume the restart check judged the start phase's already.
      const gateAlreadyRan = i === startIndex && startGateAlreadyRan;
      const phaseAcceptanceRole = acceptanceRoleOf(plan.phases, phase.id);
      if (phaseAcceptanceRole?.role === "passing" && !gateAlreadyRan) {
        yield* pairCommitOf(phaseAcceptanceRole.pair);
      }
      // The preflight already refused skill-declaring phases without consent,
      // so the `[]` branch is defense in depth only.
      const skillEditGrants = allowSkillEdits ? phaseSkillEditGrants(phase) : [];

      // Resolve the phase branch before creating the phase folder so the
      // initial status.json can include branchName (required by the schema).
      const phaseIdResult = decodePhaseId(phase.id);
      if (Result.isFailure(phaseIdResult)) {
        return yield* Effect.fail(
          new WorktreeCreationError({
            message: `\`${phase.id}\` is not a valid phase id, because it does not match \`phase-NN\``,
            branch,
            path: "",
          }),
        );
      }

      if (phase.mode === "interactive") {
        // A phase no agent builds: no work session, gate, fix loop or handoff
        // turn. Entered fresh, it stops after a read-only first turn; a resume
        // closes the stop, writes its record, runs the cleanup and goes on.
        currentPhaseId = phase.id;
        currentWorktreePath = undefined;
        currentSessionId = undefined;
        currentProvider = undefined;
        currentModel = undefined;
        currentEffort = undefined;
        const isResumeFromStop = i === startIndex && resumeFromStop;
        const isResumeFromClosedStop = i === startIndex && resumeFromClosedStop;

        if (isResumeFromStop || isResumeFromClosedStop || isResumeFromCleanup) {
          // A stop's and a closed stop's re-entry were checked before
          // RunResumeRequested.
          const reentry =
            isResumeFromStop || isResumeFromClosedStop
              ? stopReentry
              : yield* interactiveReentry(phase.id, resumeWorktreePath);
          if (reentry === undefined) {
            return yield* Effect.die(new Error(`No checked re-entry for the stop at ${phase.id}`));
          }
          const reentryBranch = reentry.branch;
          const reentryWorktree = reentry.worktree;
          const stopFolder = join(runPath, phase.id);
          currentPhaseFolderPath = stopFolder;
          currentWorktreePath = reentryWorktree;

          // What the record needs was read before RunResumeRequested; a
          // cleanup re-entry writes no record.
          const declaredRecord = isResumeFromCleanup ? undefined : stopRecordInputs;
          if (!isResumeFromCleanup && declaredRecord === undefined) {
            return yield* Effect.die(new Error(`No record inputs for the stop at ${phase.id}`));
          }
          if (isResumeFromStop) {
            // A failure of the close past its commit leaves the run for a
            // resume to finish: it is never a RunFailed.
            closeInFlight = true;
            const report = yield* closeStop({
              output,
              runId,
              shortName,
              runPath,
              phase,
              phaseFolder: stopFolder,
              worktree: reentryWorktree,
              gateSteps,
              gateRequest: phaseFactsFor(stopFolder, phase.id, false).pipe(
                Effect.map(serializeGateRequest),
              ),
              fileReconciliationMode: config.fileReconciliationMode,
              phases: plan.phases,
              acceptance: config.acceptance ?? null,
              mainCheckout: config.repoRoot,
            });
            closeInFlight = false;
            opts.onStopClosed?.({ phaseId: phase.id, phaseTitle: phase.title, report });
            if (report.cause !== "declared" || declaredRecord === undefined) {
              return yield* Effect.die(
                new Error(`The stop at ${phase.id} did not close as declared`),
              );
            }
            yield* writeStopRecord({
              phase,
              phaseFolderPath: stopFolder,
              worktreePath: reentryWorktree,
              inputs: declaredRecord,
              sourceSha: report.commit,
              stop: recordStopOf(report),
            });
          } else if (isResumeFromClosedStop && closedStopOwesRecord) {
            if (
              declaredRecord?.sourceSha === undefined ||
              declaredRecord.closedStop === undefined
            ) {
              return yield* Effect.die(
                new Error(`No recorded stop for the closed stop at ${phase.id}`),
              );
            }
            yield* writeStopRecord({
              phase,
              phaseFolderPath: stopFolder,
              worktreePath: reentryWorktree,
              inputs: declaredRecord,
              sourceSha: declaredRecord.sourceSha,
              stop: declaredRecord.closedStop,
            });
          }
          // The lint keeps an interactive phase off the last place, so it
          // always has a cleanup.
          yield* cleanupCommittedPhase({
            phase,
            worktreePath: reentryWorktree,
            phaseFolderPath: stopFolder,
            cleanupCommands,
          });
          previousPhaseBranch = reentryBranch;
          continue;
        }

        yield* refuseNewerPhaseFiles(join(runPath, phase.id));
        const preparedStopBranch = yield* preparePhaseBranch(
          branch,
          phaseIdResult.success,
          previousPhaseBranch,
          config.repoRoot,
        );
        const stopFolder = yield* createPhaseFolder(
          runPath,
          phase,
          i,
          preparedStopBranch,
          config.repoRoot,
        );
        currentPhaseFolderPath = stopFolder;
        const stopCtx = dispatchCtx(stopFolder, phase.id);
        yield* dispatch(
          { ...eventBase(phase.id), type: "PhaseStartRequested", phaseId: phase.id as PhaseId },
          stopCtx,
        );
        const stopWorktree = yield* createPhaseWorktree(
          namespace,
          shortName,
          phaseIdResult.success,
          preparedStopBranch.branch,
          config.stateRoot,
          config.repoRoot,
        );
        currentWorktreePath = stopWorktree;
        yield* recordPhaseWorktreeAndBranch(stopFolder, stopWorktree, preparedStopBranch.branch);
        yield* telemetry.recordEvent(
          makeAdapterCallSucceededTelemetryEvent({
            runId,
            operationId: phase.id,
            adapter: "git",
            operation: "worktree.create",
          }),
        );
        yield* dispatch(
          { ...eventBase(phase.id), type: "WorktreeCreated", path: stopWorktree },
          stopCtx,
        );
        yield* setupPhase({
          worktreePath: stopWorktree,
          phaseFolderPath: stopFolder,
          setupCommands,
        });
        yield* writePhasePlanFile(stopWorktree, planMd);

        const { resolution, securityPolicy, frozenResult } = yield* resolvePhaseAgent({
          phase,
          worktreePath: stopWorktree,
          phaseFolderPath: stopFolder,
          skillEditGrants,
        });

        const executedHandoffs = yield* readExecutedHandoffs(runPath, plan.phases, i);
        const report = yield* stopAtDeclaredPhase({
          output,
          runId,
          shortName,
          runPath,
          mainCheckout: config.repoRoot,
          phases: plan.phases,
          phase,
          phaseIndex: i,
          phaseFolder: stopFolder,
          worktree: stopWorktree,
          provider: resolution.selected.provider,
          model: resolution.selected.concreteModel,
          effort: resolution.selected.thinking ?? phase.effort,
          policy: securityPolicy,
          agentCommands: frozenResult.records.map((r) => r.command),
          gateCommands: selectGateSteps(gateSteps, false).map((s) => displayStepCommand(s.command)),
          planSections: planSections.sections,
          executedHandoffs,
        });
        return yield* Effect.fail(
          new AwaitingReviewStopError({
            message: `run \`${shortName}\` awaits review at \`${phase.id}\`, which the plan declares interactive`,
            run: shortName,
            phase: phase.id,
            report,
          }),
        );
      }

      if (i === startIndex && resumeAtHoldPoint) {
        // Its worktree and branch were checked before RunResumeRequested. No
        // agent turn, gate, commit or handoff turn: straight to the hold point.
        if (holdPointReentry === undefined) {
          return yield* Effect.die(
            new Error(`No checked re-entry for the hold point of ${phase.id}`),
          );
        }
        const heldFolder = join(runPath, phase.id);
        currentPhaseId = phase.id;
        currentPhaseFolderPath = heldFolder;
        currentWorktreePath = holdPointReentry.worktree;
        currentSessionId = undefined;
        currentProvider = undefined;
        currentModel = undefined;
        currentEffort = undefined;
        // The worktree may have changed since the pause: a protected path that
        // differs from the phase's last commit (its last step commit, else
        // the phase commit) pauses the phase as a failed handoff, before
        // anything runs and with no stop opened.
        if (runProtectedList !== undefined) {
          const changes = yield* checkProtectedPaths({
            worktree: holdPointReentry.worktree,
            base: yield* lastPhaseCommit({
              worktree: holdPointReentry.worktree,
              phaseCommit: yield* notedPhaseCommit(heldFolder),
              runId,
            }),
            list: runProtectedList,
          });
          if (Arr.isReadonlyArrayNonEmpty(changes)) {
            yield* dispatch(
              {
                ...eventBase(phase.id),
                type: "HandoffProtectedPathsChanged",
                changes,
                worktreePath: holdPointReentry.worktree,
              },
              dispatchCtx(heldFolder, phase.id),
            );
            return yield* Effect.fail(
              new HandoffPausedError({
                message: `phase \`${phase.id}\` is held, but protected paths changed after its commit: ${changes.map((change) => `\`${change.path}\``).join(", ")}`,
                phaseId: phase.id,
                cause: new Error("protected paths changed"),
              }),
            );
          }
        }
        if (handWrittenHandoffReconciliation !== undefined) {
          yield* recordHandWrittenHandoff(phase.id, heldFolder, handWrittenHandoffReconciliation);
        }
        // The pulled briefs land before the hold point, as on a first entry,
        // so the record written at closing lists them. A no-op when the
        // first entry already closed them.
        if (config.brief !== undefined) {
          yield* closePulledBriefs({
            output,
            worktreePath: holdPointReentry.worktree,
            phaseFolderPath: heldFolder,
            phaseId: phase.id,
          });
        }
        yield* holdPoint({
          phase,
          phaseIndex: i,
          phaseFolderPath: heldFolder,
          worktreePath: holdPointReentry.worktree,
        });
        return yield* Effect.die(
          new Error(`The hold point of ${phase.id} owed no stop on re-entry`),
        );
      }

      if (i === startIndex && (resumeFromHeldStop || resumeFromClosedStop)) {
        // A held stop's close, or a closed held stop's re-entry. Its worktree
        // and what its record needs were read before RunResumeRequested, and
        // nothing is read after the close: the record is written from them.
        if (stopReentry === undefined || stopRecordInputs === undefined) {
          return yield* Effect.die(
            new Error(`No checked re-entry for the held stop at ${phase.id}`),
          );
        }
        const heldRecord = stopRecordInputs;
        // The phase commit, never HEAD (which is the review commit).
        const phaseCommit = heldRecord.sourceSha;
        if (phaseCommit === undefined) {
          return yield* Effect.die(
            new Error(`No phase commit read for the held stop at ${phase.id}`),
          );
        }
        const heldFolder = join(runPath, phase.id);
        currentPhaseId = phase.id;
        currentPhaseFolderPath = heldFolder;
        currentWorktreePath = stopReentry.worktree;
        currentSessionId = undefined;
        // Left unset: no failure after the commit writes a `failed` record,
        // and the record below is passed its values explicitly.
        currentProvider = undefined;
        currentModel = undefined;
        currentEffort = undefined;

        // Its usage is the builder's at the hold point, so a closing turn's
        // usage is not counted.
        const writeHeldRecord = (stop: NonNullable<RecordStop>) =>
          writeStopRecord({
            phase,
            phaseFolderPath: heldFolder,
            worktreePath: stopReentry.worktree,
            inputs: heldRecord,
            sourceSha: phaseCommit,
            stop,
          });

        if (resumeFromHeldStop) {
          // A failure of the close past its commit leaves the run for a
          // resume to finish: it is never a RunFailed.
          closeInFlight = true;
          const report = yield* closeStop({
            output,
            runId,
            shortName,
            runPath,
            phase,
            phaseFolder: heldFolder,
            worktree: stopReentry.worktree,
            gateSteps,
            gateRequest: phaseFactsFor(heldFolder, phase.id, false).pipe(
              Effect.map(serializeGateRequest),
            ),
            fileReconciliationMode: config.fileReconciliationMode,
            phases: plan.phases,
            acceptance: config.acceptance ?? null,
            mainCheckout: config.repoRoot,
          });
          closeInFlight = false;
          opts.onStopClosed?.({ phaseId: phase.id, phaseTitle: phase.title, report });
          yield* writeHeldRecord(recordStopOf(report));
        } else if (closedStopOwesRecord) {
          if (heldRecord.closedStop === undefined) {
            return yield* Effect.die(
              new Error(`No recorded stop for the closed stop at ${phase.id}`),
            );
          }
          yield* writeHeldRecord(heldRecord.closedStop);
        }
        yield* Effect.promise(() => patchAgentBindingStatus(heldFolder, "completed"));
        yield* cleanupCommittedPhase({
          phase,
          worktreePath: stopReentry.worktree,
          phaseFolderPath: heldFolder,
          cleanupCommands,
        });
        previousPhaseBranch = stopReentry.branch;
        continue;
      }

      if (i === startIndex && resumeAfterHandoff) {
        // What follows a valid handoff on the committed path, in its order:
        // the pulled briefs, the record and the cleanup. No agent turn, gate,
        // commit or handoff turn runs.
        if (postHandoffInputs === undefined) {
          return yield* Effect.die(
            new Error(`No checked inputs for what follows ${phase.id}'s handoff`),
          );
        }
        const { worktree, assignment } = postHandoffInputs;
        const folder = join(runPath, phase.id);
        currentPhaseId = phase.id;
        currentPhaseFolderPath = folder;
        currentWorktreePath = worktree === null ? undefined : worktree;
        currentSessionId = undefined;
        // Left unset: the phase committed, so no failure from here writes a
        // `failed` record, and the record below is passed its values.
        currentProvider = undefined;
        currentModel = undefined;
        currentEffort = undefined;

        if (handWrittenHandoffReconciliation !== undefined) {
          yield* recordHandWrittenHandoff(phase.id, folder, handWrittenHandoffReconciliation);
        }
        // Briefs pulled into a gone worktree are gone with it; collecting
        // would only recreate its directory.
        if (config.brief !== undefined && worktree !== null) {
          yield* closePulledBriefs({
            output,
            worktreePath: worktree,
            phaseFolderPath: folder,
            phaseId: phase.id,
          });
        }
        if (assignment !== null && postHandoffOwesRecord) {
          yield* writeRecordForPhase({
            phaseId: phase.id,
            phaseFolderPath: folder,
            provider: assignment.provider,
            model: assignment.model,
            effort: assignment.effort,
            mode: phase.mode,
            stop: null,
            usage: { kind: "session", sessionId: resumeSessionId },
            outcome: "committed",
            sourceSha: postHandoffInputs.sourceSha,
          });
        }
        yield* Effect.promise(() => patchAgentBindingStatus(folder, "completed"));
        if (worktree !== null) {
          yield* cleanupCommittedPhase({
            phase,
            worktreePath: worktree,
            phaseFolderPath: folder,
            cleanupCommands,
          });
        } else {
          // The cleanup commands run in the worktree, which is gone: only the
          // cleanup's state events run, so the phase is cleaned up and the run
          // goes on instead of pausing in a cleanup it can never finish. The
          // commands not run are named, since one may free resources outside
          // the worktree.
          if (cleanupCommands.length > 0) {
            output.warn(
              `[phax] Warning: phase "${phase.id}" — its worktree is gone, so its cleanup commands did not run: ${cleanupCommands.join("; ")}. Run them yourself if they free resources outside the worktree.`,
            );
          }
          yield* dispatch(
            { ...eventBase(phase.id), type: "CleanupStarted" },
            dispatchCtx(folder, phase.id),
          );
          yield* dispatch(
            { ...eventBase(phase.id), type: "CleanupCompleted" },
            dispatchCtx(folder, phase.id),
          );
        }
        previousPhaseBranch = postHandoffInputs.branch;
        continue;
      }

      let phaseBranch: BranchName;
      let phaseFolderPath: string;
      let worktreePath: WorktreePath;
      let sessionId: ClaudeSessionId;
      let agentOptions: AgentRunOptions;
      // What each rewrite of the phase's security.json keeps (its stop section and the routing
      // skips of the phase's entry): set by the fresh entry or the re-entry below.
      let phaseKept: KeptPosture;
      // Built at most once per phase entry, and shared by the brief request
      // and the gate request.
      let phaseFacts: GateRequest | undefined;
      // The phase base, read off status.json once per phase entry before any
      // agent turn of it, and held here: the gate request and every
      // protected-path check of the entry use this value, never a re-read the
      // agent's turn could have rewritten. A re-entry with no turn before its
      // check (a commit-only resume, a resume out of a failed handoff) has
      // status.json as its only source.
      let phaseBase: string;

      if (
        isResumeFromGate ||
        isResumeFromHandoff ||
        isResumeFromCommit ||
        isResumeFromCleanup ||
        isResumeFromCompletion
      ) {
        // Resume-from-gate / -handoff / -commit / -cleanup / -completion: the
        // worktree, branch, model-resolution, security posture, and Claude session were
        // all written on the original attempt. Re-enter at the appropriate step using the
        // captured session — never start a blind fix/handoff session if the session id is missing.
        if (resumeSessionId === undefined) {
          const problem = `phase \`${phase.id}\` of run \`${shortName}\` cannot be resumed, because no Claude session id is recorded on disk`;
          const reset = phaxStep(
            ["reset-phase", shortName, "--yes"],
            "Start a new session for this phase.",
            "operator",
          );
          return yield* Effect.fail(
            new AgentSessionIdMissingError({
              message: [
                problem,
                helpWith("run ", reset, " to start a new session for this phase"),
              ].join("\n"),
              problemText: problem,
              steps: [reset],
              outputPath: resumePhaseFolderPath ?? "",
            }),
          );
        }
        if (resumeWorktreePath === undefined || !existsSync(resumeWorktreePath)) {
          return yield* Effect.fail(
            new WorktreeCreationError({
              message: `phase \`${phase.id}\` of run \`${shortName}\` cannot be resumed, because its worktree \`${resumeWorktreePath ?? "<unknown>"}\` no longer exists`,
              branch,
              path: resumeWorktreePath ?? "",
            }),
          );
        }
        const phaseBranchStr = `${runBranch}--${phase.id}`;
        const phaseBranchResult = decodeBranchName(phaseBranchStr);
        if (Result.isFailure(phaseBranchResult)) {
          return yield* Effect.fail(
            new UnsafeGitStateError({
              message: `\`${phaseBranchStr}\` is not a valid phase branch`,
              repoPath: config.repoRoot,
            }),
          );
        }
        phaseBranch = phaseBranchResult.success;
        phaseFolderPath = join(runPath, phase.id);
        const worktreePathResult = decodeWorktreePath(resumeWorktreePath);
        if (Result.isFailure(worktreePathResult)) {
          return yield* Effect.fail(
            new WorktreeCreationError({
              message: `\`${resumeWorktreePath}\` is not a valid worktree path`,
              branch: phaseBranch,
              path: resumeWorktreePath,
            }),
          );
        }
        worktreePath = worktreePathResult.success;
        phaseBase = yield* readPhaseBase(phaseFolderPath);
        // Only these two re-entries run the agent again; a commit, cleanup or
        // completion re-entry runs none, so it needs no fresh copy.
        if (isResumeFromGate || isResumeFromHandoff) {
          yield* writePhasePlanFile(worktreePath, planMd);
        }
        // A resume asks no new brief (spec §5.6) but restores the request file.
        if (config.brief !== undefined) {
          phaseFacts = phaseFactsAt(phaseBase, phase.id, isFinal);
          yield* writeBriefRequestOrWarn(
            output,
            worktreePath,
            phase.id,
            stampBriefRequest(phaseBriefRequest(phaseFacts, null)),
          );
        }
        sessionId = resumeSessionId as ClaudeSessionId;
        currentPhaseId = phase.id;
        currentPhaseFolderPath = phaseFolderPath;
        currentWorktreePath = worktreePath;
        currentSessionId = sessionId;

        const securityPolicy = resolveSecurityPolicy({
          mode: securityMode,
          worktreePath,
          config: config.security,
        });
        // A binding is always written at phase launch, so on resume it must be
        // present. Use the locked provider/model/effort — never re-route. An
        // absent binding means the run state is corrupt (or predates the
        // feature, which is unsupported pre-public): fail loudly, don't reroute.
        const bindingEither = yield* Effect.promise(() => readAgentBinding(phaseFolderPath));
        if (Result.isFailure(bindingEither)) {
          return yield* Effect.fail(
            new RegistryCorruptionError({
              message: `phase \`${phase.id}\` of run \`${shortName}\` cannot be resumed, because its agent-binding.json is missing or unreadable: ${bindingEither.failure.message}`,
              registryPath: join(phaseFolderPath, "agent-binding.json"),
            }),
          );
        }
        const binding = bindingEither.success;
        const resumeFrozenResult = frozenCommandsFor(binding.provider, securityPolicy);
        agentOptions = phaseAgentOptions({
          assignment: binding,
          worktreePath,
          phaseFolderPath,
          policy: securityPolicy,
          frozen: resumeFrozenResult,
          skillEditGrants,
        });
        // Its stop section and routing skips are kept as read before
        // RunResumeRequested.
        phaseKept = {
          providerSkippedForSecurity: keptPosture?.providerSkippedForSecurity ?? [],
          stop: keptPosture?.stop ?? null,
        };
        // A fix session this re-entry resumes is given this posture: the
        // phase's security.json says so before the first of them. A handoff
        // turn is given its own, which the file is rewritten with just before
        // it (below), so a resume into the handoff turn writes it there alone.
        // A cleanup or completion re-entry resumes none and leaves the file as
        // it was.
        if (isResumeFromGate || isResumeFromCommit) {
          yield* applySessionPosture({
            phaseId: phase.id,
            phaseFolderPath,
            provider: binding.provider,
            policy: securityPolicy,
            frozen: resumeFrozenResult,
            skillEditGrants,
            kept: phaseKept,
          });
        }
      } else {
        // Each phase gets its own branch (<run.branch>--<phaseId>) so multiple
        // worktrees can coexist — git refuses to check out one branch in two
        // worktrees simultaneously. A newer phase file is refused first.
        yield* refuseNewerPhaseFiles(join(runPath, phase.id));
        const preparedBranch = yield* preparePhaseBranch(
          branch,
          phaseIdResult.success,
          previousPhaseBranch,
          config.repoRoot,
        );
        phaseBranch = preparedBranch.branch;

        phaseFolderPath = yield* createPhaseFolder(
          runPath,
          phase,
          i,
          preparedBranch,
          config.repoRoot,
        );
        phaseBase = yield* readPhaseBase(phaseFolderPath);
        currentPhaseId = phase.id;
        currentPhaseFolderPath = phaseFolderPath;
        currentWorktreePath = undefined;
        currentSessionId = undefined;

        const ctx = dispatchCtx(phaseFolderPath, phase.id);

        // pending → setting_up_worktree (Ignored on a resumed phase already in
        // setting_up_worktree/running; Rejected if the phase is past pending in
        // an unexpected way).
        yield* dispatch(
          {
            ...eventBase(phase.id),
            type: "PhaseStartRequested",
            phaseId: phase.id as PhaseId,
          },
          ctx,
        );
        worktreePath = yield* createPhaseWorktree(
          namespace,
          shortName,
          phaseIdResult.success,
          phaseBranch,
          config.stateRoot,
          config.repoRoot,
        );

        currentWorktreePath = worktreePath;
        yield* recordPhaseWorktreeAndBranch(phaseFolderPath, worktreePath, phaseBranch);
        yield* telemetry.recordEvent(
          makeAdapterCallSucceededTelemetryEvent({
            runId,
            operationId: phase.id,
            adapter: "git",
            operation: "worktree.create",
          }),
        );

        // setting_up_worktree → running (Ignored on a resumed phase already
        // running).
        yield* dispatch(
          { ...eventBase(phase.id), type: "WorktreeCreated", path: worktreePath },
          ctx,
        );

        yield* setupPhase({ worktreePath, phaseFolderPath, setupCommands });
        yield* writePhasePlanFile(worktreePath, planMd);

        const previousHandoff = yield* readPreviousHandoff(runPath, plan.phases, i);
        const previousReconciliation = yield* readPreviousReconciliation(runPath, plan.phases, i);
        const reviewCorrections = yield* reviewCorrectionsFor(i, hold);

        const fs = yield* FileSystem;

        let briefSection: string | undefined;
        if (config.brief !== undefined) {
          phaseFacts = phaseFactsAt(phaseBase, phase.id, isFinal);
          const briefRequest = stampBriefRequest(phaseBriefRequest(phaseFacts, null));
          yield* writeBriefRequestOrWarn(output, worktreePath, phase.id, briefRequest);
          briefSection = yield* pushBrief({
            output,
            command: config.brief.command,
            push: config.brief.push,
            request: briefRequest,
            worktreePath,
            phaseFolderPath,
            phaseId: phase.id,
          });
        }

        // The phase-sections preflight located every phase, so a miss is a defect.
        const phaseSection = planSections.sections.get(phase.id);
        if (phaseSection === undefined) {
          return yield* Effect.die(
            new Error(
              `Phase "${phase.id}" has no located plan.md section after the phase-sections preflight`,
            ),
          );
        }
        const promptText = buildPhasePrompt({
          planPreamble: planSections.preamble,
          phaseSection,
          plan,
          currentPhase: phase,
          previousHandoff,
          previousReconciliation,
          reviewCorrections,
          gateSteps: phaseSteps,
          beforeGate: runBeforeGate,
          briefSection,
          acceptanceRole: acceptanceRoleOf(plan.phases, phase.id),
          ...(runProtectedList === undefined
            ? {}
            : { protectedPaths: runProtectedList.map((entry) => entry.glob) }),
        });

        yield* fs.writeAtomic(join(phaseFolderPath, "prompt.md"), promptText);

        const { resolution, securityPolicy, frozenResult } = yield* resolvePhaseAgent({
          phase,
          worktreePath,
          phaseFolderPath,
          skillEditGrants,
        });
        phaseKept = {
          providerSkippedForSecurity: resolution.skippedForSecurity ?? [],
          stop: null,
        };

        yield* Effect.tryPromise({
          try: () =>
            writeAgentBinding(phaseFolderPath, {
              shortName,
              runId,
              phaseId: phase.id,
              phaseIndex: i,
              phaseName: phase.title,
              provider: resolution.selected.provider,
              adapter: providerToAdapter(resolution.selected.provider),
              model: resolution.selected.concreteModel,
              effort: resolution.selected.thinking ?? phase.effort,
              sessionId: null,
              sessionHandle: null,
              worktreePath,
              cwd: worktreePath,
              launchedAt: new Date().toISOString(),
              status: "launching",
            }),
          catch: (err) =>
            new FsError({
              message: `agent-binding.json cannot be written: ${err instanceof Error ? err.message : String(err)}`,
              cause: err,
            }),
        });

        agentOptions = phaseAgentOptions({
          assignment: {
            provider: resolution.selected.provider,
            model: resolution.selected.concreteModel,
            effort: resolution.selected.thinking ?? phase.effort,
          },
          worktreePath,
          phaseFolderPath,
          policy: securityPolicy,
          frozen: frozenResult,
          skillEditGrants,
        });

        const backend = yield* Backend;
        const resolvedProvider = resolution.selected.provider;
        yield* telemetry.recordEvent(
          makeAdapterCallStartedTelemetryEvent({
            runId,
            operationId: phase.id,
            adapter: resolvedProvider,
            operation: "agent.run",
          }),
        );
        const agentResult = yield* telemetry.withOperation(
          `phax.${resolvedProvider}.agent.run`,
          { "phax.phase.id": phase.id },
          withInvocationCost(backend.runAgent(promptText, agentOptions), {
            role: "phase",
            phase: phase.id,
            runId,
            runPath,
            provider: resolvedProvider,
            streamPath: join(phaseFolderPath, "output.jsonl"),
            output,
          }).pipe(
            Effect.tapError((e) =>
              isAgentFailure(e)
                ? telemetry.recordError(
                    reportAgentFailure(e, {
                      runId,
                      operationId: phase.id,
                      adapter: resolvedProvider,
                      operation: "agent.run",
                    }),
                  )
                : Effect.void,
            ),
          ),
        );
        sessionId = agentResult.sessionId;
        currentSessionId = sessionId;
        // Sole owner of the launching → running binding transition. persistSessionId
        // (called by real providers during streaming) writes session-id.txt and
        // patches status.json only; it no longer touches agent-binding.json.
        yield* Effect.promise(() =>
          patchAgentBindingSession(phaseFolderPath, {
            sessionId,
            status: "running",
          }),
        );
        yield* telemetry.recordEvent(
          makeAdapterCallSucceededTelemetryEvent({
            runId,
            operationId: phase.id,
            adapter: resolvedProvider,
            operation: "agent.run",
          }),
        );
        yield* telemetry.recordEvent(
          makeArtifactGeneratedTelemetryEvent({
            runId,
            operationId: phase.id,
            artifact: "claude-session-id",
            path: sessionId,
          }),
        );
      }

      // `ctx` is used by the FinalReviewOpened dispatch later in the loop.
      const ctx = dispatchCtx(phaseFolderPath, phase.id);

      // Capture the resolved binding for the records writer — including the
      // failure path, which reads these from the outer scope.
      currentProvider = agentOptions.provider;
      currentModel = agentOptions.model;
      currentEffort = agentOptions.effort;

      // The log of the gate attempt that let the commit through: the passing
      // attempt when the gate runs during this entry, else (a commit-only
      // resume) the highest recorded attempt, or null when none is recorded.
      let gateLogPath: string | null = null;
      // The commits a passing attempt that ran a protected writer asks for,
      // or null for one commit of the whole worktree; and, on a commit-only
      // resume, each path its writers wrote with the recorded blob.
      let commitSequence: CommitSequence | null = null;
      let writesOnRecord: ReadonlyMap<string, string | null> = new Map();
      let passingBeforeGate: readonly BeforeGateEntry[] = [];
      // The commit the file reconciliation diffs: HEAD (undefined), or the
      // phase commit when step commits follow it.
      let reconciledCommit: string | undefined;
      // What that commit changes, as the commit step read it; undefined when
      // this command made no commit, and the reconciliation reads it itself.
      let reconciledChanges: CommitResult["changes"] | undefined;

      if (
        !isResumeFromHandoff &&
        !isResumeFromCommit &&
        !isResumeFromCleanup &&
        !isResumeFromCompletion
      ) {
        // running → passed transition is dispatched inside fixLoop on the
        // gate-success branch via dispatch(GatePassed). On every entry, a
        // resume included, the loop numbers each attempt one above the highest
        // per-attempt file in the phase folder, so numbering continues and no
        // earlier attempt's files are overwritten; each entry gets a fresh fix
        // budget.
        // One request per phase entry, from the base noted when phax created
        // the branch — never re-derived from git — so every attempt, and a
        // resume, hands declaring steps the same facts.
        const gateRequest = serializeGateRequest(
          phaseFacts ?? phaseFactsAt(phaseBase, phase.id, isFinal),
        );
        const acceptanceStep = yield* acceptanceStepFor(
          phaseFolderPath,
          phase.id,
          skipAcceptance && i === startIndex,
        );
        // The protected list is checked against the base read before the
        // agent's turn, never re-derived from git or re-read after the turn; a
        // project that declares none checks nothing. Every attempt runs the
        // run order's before-gate steps between the agent check and the gate.
        // Beside a protected writer, the phase commit below holds the tree
        // before the first writer, and each writer that changed anything gets
        // a step commit: `gateOutcome.beforeGate` carries their trees.
        const gateOutcome = yield* runGatesWithFixLoop({
          output,
          protectedPaths:
            runProtectedList === undefined ? null : { list: runProtectedList, base: phaseBase },
          steps: phaseSteps,
          beforeGate: runBeforeGate,
          cwd: worktreePath,
          phaseFolderPath,
          sessionId,
          agentOptions,
          maxFixAttempts: config.maxFixAttempts,
          run: shortName,
          phaseId: phase.id,
          runPath,
          gateRequest,
          ...(acceptanceStep === undefined ? {} : { acceptanceStep }),
          ...(isResumeFromGate ? { worktreePath } : {}),
        });
        gateLogPath = gateOutcome.attemptLogPath;
        commitSequence = sequenceFromGate(gateOutcome.beforeGate);
      } else if (isResumeFromCommit) {
        const fs = yield* FileSystem;
        const logName = lastRecordedAttemptLogName(yield* fs.list(phaseFolderPath));
        gateLogPath = logName === undefined ? null : join(phaseFolderPath, logName);
        // The passing attempt's record: its writers' trees and writes.
        const passing = gateLogPath === null ? [] : yield* readAttemptBeforeGate(gateLogPath);
        commitSequence = sequenceFromRecord(passing);
        writesOnRecord = recordedWrites(passing);
        passingBeforeGate = passing;
      }

      if (!isResumeFromHandoff && !isResumeFromCleanup && !isResumeFromCompletion) {
        // commitPhase dispatches CommitCreated internally.
        // If the commit fails for a reason other than no-changes (e.g. a pre-commit
        // hook rejection), dispatch CommitFailed to pause the run as `interrupted`
        // with the phase left `passed`, then re-raise as CommitPausedError so the
        // top-level guard skips RunFailed.
        /** `remedy` is set when the reason names a phax command: the reason without it, and the
         *  steps of the commands. */
        const pauseAsCommitFailed = (
          reason: string,
          cause: unknown,
          remedy?: { readonly problem: string; readonly steps: ReadonlyArray<NextStep> },
        ) =>
          Effect.gen(function* () {
            yield* dispatch(
              {
                ...eventBase(phase.id),
                type: "CommitFailed" as const,
                phaseId: phase.id as PhaseId,
                worktreePath,
                sessionId,
                reason,
              },
              ctx,
            );
            yield* telemetry.recordEvent(
              makeAdapterCallFailedTelemetryEvent({
                runId,
                operationId: phase.id,
                adapter: "git",
                operation: "commit.create",
                exitCode: 1,
                stderrExcerpt: reason.slice(0, 500),
              }),
            );
            const failed = `the commit step of phase \`${phase.id}\` failed: `;
            return yield* Effect.fail(
              new CommitPausedError({
                message: `${failed}${reason}`,
                ...(remedy === undefined
                  ? {}
                  : { problemText: `${failed}${remedy.problem}`, steps: remedy.steps }),
                phaseId: phase.id,
                cause,
              }),
            );
          });

        // A commit-only resume commits what the worktree holds now, which may
        // differ from what the gate checked before the pause: refuse a
        // protected change against the phase base, commit nothing. Only a
        // write the passing attempt's writers recorded, with the recorded
        // content, is admitted.
        if (isResumeFromCommit && runProtectedList !== undefined) {
          const changes = yield* unadmittedChanges({
            worktree: worktreePath,
            changes: yield* checkProtectedPaths({
              worktree: worktreePath,
              base: phaseBase,
              list: runProtectedList,
            }),
            writes: writesOnRecord,
          });
          if (changes.length > 0) {
            const reason = `protected paths changed: ${changes
              .map((change) => `${change.path} (${change.kind})`)
              .join(", ")}`;
            return yield* pauseAsCommitFailed(reason, new Error(reason));
          }
        }
        // Beside a protected writer, a commit-only resume commits the trees
        // the passing attempt recorded, not the worktree: refuse an edit made
        // since, which those commits would misattribute or drop.
        if (isResumeFromCommit && commitSequence !== null) {
          const unrecorded = yield* unrecordedWorktreeChanges({
            worktree: worktreePath,
            entries: passingBeforeGate,
          });
          if (unrecorded.length > 0) {
            const problem = `the worktree changed since the passing gate attempt, outside its before-gate steps' recorded writes: ${unrecorded.join(", ")}; put them back as the gate checked them`;
            const resume = phaxStep(
              ["resume", shortName, "--yes"],
              "Resume the run, once they are back.",
              "none",
            );
            const reset = phaxStep(
              ["reset-phase", shortName, phase.id, "--yes"],
              "Or reset the phase and run it again.",
              "operator",
            );
            const reason = `${problem}, or run ${commandLine(reset.argv)} to run the phase again`;
            return yield* pauseAsCommitFailed(reason, new Error(reason), {
              problem,
              steps: [resume, reset],
            });
          }
        }

        const commitOptions = {
          phase,
          worktreePath,
          phaseFolderPath,
          runId,
          shortName,
          sessionId,
          gateLogPath,
          repoRoot: config.repoRoot,
          runPath,
          runKind: opts.runKind,
          fix: fixKey,
        };
        const committed = yield* (
          commitSequence === null
            ? commitPhase(commitOptions)
            : commitPhaseSequence({ ...commitOptions, sequence: commitSequence, phaseBase })
        ).pipe(
          // A worktree whose .git pointer was rewritten is no commit failure to
          // resume: it fails the run, so `phax reset-phase` can recover it. A
          // phase that planned file changes and made none already failed the
          // run (PhaseMadeNoPlannedChanges): it is never a commit pause either.
          Effect.catchIf(
            (e): e is Exclude<typeof e, PhaseHadNoChangesError | PhaseMadeNoPlannedChangesError> =>
              !(e instanceof PhaseHadNoChangesError) &&
              !(e instanceof PhaseMadeNoPlannedChangesError) &&
              !isGitdirPointerRefusal(e),
            (e) => pauseAsCommitFailed(e instanceof Error ? e.message : String(e), e),
          ),
        );
        // Step commits follow the phase commit: reconcile the phase commit itself.
        if (commitSequence !== null) reconciledCommit = committed.commitHash;
        reconciledChanges = committed.changes;

        yield* telemetry.recordEvent(
          makeAdapterCallSucceededTelemetryEvent({
            runId,
            operationId: phase.id,
            adapter: "git",
            operation: "commit.create",
          }),
        );
      }

      if (!isResumeFromCleanup && !isResumeFromCompletion) {
        let reconciliation: ReconciliationResult;
        if (isResumeFromHandoff) {
          // The phase already committed: its reconciliation as the run folder
          // holds it, read before RunResumeRequested.
          if (handoffTurnReconciliation === undefined) {
            return yield* Effect.die(
              new Error(`No checked reconciliation for ${phase.id}'s handoff turn`),
            );
          }
          reconciliation = handoffTurnReconciliation;
        } else {
          // Reconcile after commit: the phase commit against its parent, never
          // a step commit after it (HEAD when a protected writer wrote).
          reconciliation = yield* reconcilePhaseFiles({
            phase,
            worktreePath,
            phaseFolderPath,
            commit: reconciledCommit,
            changes: reconciledChanges,
            runId,
            fileReconciliationMode: config.fileReconciliationMode,
            acceptanceTestFiles: passedAcceptanceTestFiles(plan.phases, phase.id),
          });
        }

        yield* telemetry.recordEvent(
          makeStepStartedTelemetryEvent({ runId, operationId: phase.id, step: "handoff.generate" }),
        );
        // The handoff turn is checked against the phase's last commit: the
        // phase commit status.json records, or the last step commit after it
        // (the first handoff and every resume out of a failed one).
        const handoffProtectedPaths =
          runProtectedList === undefined
            ? null
            : {
                list: runProtectedList,
                lastCommit: yield* lastPhaseCommit({
                  worktree: worktreePath,
                  phaseCommit: yield* notedPhaseCommit(phaseFolderPath),
                  runId,
                }),
              };
        // The handoff turn is given the phase's commands and the `phax handoff`
        // ones, fresh or resumed into: its security.json says so first.
        const handoffFrozen = frozenCommandsFor(
          agentOptions.provider,
          agentOptions.security,
          "handoff",
        );
        yield* applySessionPosture({
          phaseId: phase.id,
          phaseFolderPath,
          provider: agentOptions.provider,
          policy: agentOptions.security,
          frozen: handoffFrozen,
          skillEditGrants,
          kept: phaseKept,
        });
        // Once the turn ends, however it ends, security.json says the phase's
        // posture again: a later session of the phase (`phax enter-phase`, a
        // held stop's continue or fresh start) and the final report's agent
        // commands are never given the `phax handoff` commands.
        const restorePhasePosture = applySessionPosture({
          phaseId: phase.id,
          phaseFolderPath,
          provider: agentOptions.provider,
          policy: agentOptions.security,
          frozen: frozenCommandsFor(agentOptions.provider, agentOptions.security, "phase"),
          skillEditGrants,
          kept: phaseKept,
        });
        yield* generatePhaseHandoff({
          output,
          sessionId,
          agentOptions: {
            ...agentOptions,
            agentCommands: handoffFrozen.records.map((r) => r.command),
          },
          phaseFolderPath,
          worktreePath,
          runPath,
          shortName,
          phaseId: phase.id,
          reconciliation,
          protectedPaths: handoffProtectedPaths,
        }).pipe(
          // A turn that fails or is interrupted restores it before its pause;
          // a failed write there leaves the pause as it is.
          Effect.onError(() =>
            restorePhasePosture.pipe(
              Effect.catch((e) =>
                Effect.logWarning(
                  `[phax] ${phase.id}: security.json could not be restored to the phase's posture after the handoff turn: ${e.message}`,
                ),
              ),
            ),
          ),
          Effect.catchTags({
            HandoffProtectedPathsError: (e) =>
              Effect.gen(function* () {
                yield* dispatch(
                  {
                    ...eventBase(phase.id),
                    type: "HandoffProtectedPathsChanged",
                    changes: e.changes,
                    worktreePath,
                  },
                  ctx,
                );
                yield* telemetry.recordEvent(
                  makeStepCompletedTelemetryEvent({
                    runId,
                    operationId: phase.id,
                    step: "handoff.generate",
                    result: "failure",
                  }),
                );
                return yield* Effect.fail(
                  new HandoffPausedError({
                    message: `the handoff generation of phase \`${phase.id}\` failed: ${e.message}`,
                    phaseId: phase.id,
                    cause: e,
                  }),
                );
              }),
            // A draft still undecodable after its corrective resumes: the
            // handoff turn dispatched HandoffMissing, once, before failing.
            HandoffRefusedError: (e) =>
              Effect.gen(function* () {
                yield* telemetry.recordEvent(
                  makeStepCompletedTelemetryEvent({
                    runId,
                    operationId: phase.id,
                    step: "handoff.generate",
                    result: "failure",
                  }),
                );
                return yield* Effect.fail(
                  new HandoffPausedError({
                    message: `the handoff of phase \`${phase.id}\` is refused: ${e.message}`,
                    phaseId: phase.id,
                    cause: e,
                  }),
                );
              }),
            // A session that failed (any kind but a limit) is reported as
            // that failure, not as a handoff that came back incomplete: the
            // pause error carries it, so the CLI prints it and exits with
            // its code, and a resume re-runs only the handoff.
            AgentSessionFailedError: (e) =>
              Effect.gen(function* () {
                yield* dispatch(
                  { ...eventBase(phase.id), type: "HandoffTurnFailed", cause: e },
                  ctx,
                );
                yield* telemetry.recordEvent(
                  makeStepCompletedTelemetryEvent({
                    runId,
                    operationId: phase.id,
                    step: "handoff.generate",
                    result: "failure",
                  }),
                );
                return yield* Effect.fail(
                  new HandoffPausedError({
                    message: `the handoff generation of phase \`${phase.id}\` failed: ${e.message}`,
                    phaseId: phase.id,
                    cause: new AgentSessionFailedError({
                      message: e.message,
                      failure: e.failure,
                      agentErrorLog: e.agentErrorLog,
                      transcript: e.transcript,
                      phaseId: phase.id,
                    }),
                  }),
                );
              }),
            AgentInvocationError: (e) =>
              Effect.gen(function* () {
                yield* dispatch(
                  {
                    ...eventBase(phase.id),
                    type: "HandoffMissing",
                    findings: [],
                  },
                  ctx,
                );
                yield* telemetry.recordEvent(
                  makeStepCompletedTelemetryEvent({
                    runId,
                    operationId: phase.id,
                    step: "handoff.generate",
                    result: "failure",
                  }),
                );
                return yield* Effect.fail(
                  new HandoffPausedError({
                    message: `the handoff generation of phase \`${phase.id}\` failed: ${e.message}`,
                    phaseId: phase.id,
                    cause: e,
                  }),
                );
              }),
          }),
        );
        yield* restorePhasePosture;
        yield* telemetry.recordEvent(
          makeStepCompletedTelemetryEvent({
            runId,
            operationId: phase.id,
            step: "handoff.generate",
            result: "success",
          }),
        );
      }

      // The pulled briefs land in the phase folder before the record lists it,
      // whether or not records are on, and the folder closes to later pulls.
      if (config.brief !== undefined) {
        yield* closePulledBriefs({
          output,
          worktreePath,
          phaseFolderPath,
          phaseId: phase.id,
        });
      }

      // A phase of the run's hold stops here, once committed with its handoff
      // validated, before its record and its cleanup.
      if (!isFinal && holdsPhase(hold, phase.id)) {
        yield* holdPoint({ phase, phaseIndex: i, phaseFolderPath, worktreePath });
      }

      // Terminal committed outcome: assemble and write this phase's record onto
      // phax/records/v1 before any run-completion bookkeeping, so no record is
      // ever written for phax's own archival commit (spec §5.1). The source sha
      // is the phase commit status.json notes, never HEAD (a step commit when a
      // protected writer wrote); a lookup failure simply omits the
      // back-reference rather than failing the phase. A phase pauses in
      // cleanup only after its record was written, so a cleanup re-entry
      // writes none.
      if (config.records.enabled && !isResumeFromCleanup) {
        const recordSourceSha = yield* readPhaseStatus(phaseFolderPath).pipe(
          Effect.map((status): string | undefined => status.commitHash),
          Effect.orElseSucceed((): string | undefined => undefined),
        );
        yield* writeRecordForPhase({
          phaseId: phase.id,
          phaseFolderPath,
          provider: agentOptions.provider,
          model: agentOptions.model,
          effort: agentOptions.effort,
          mode: phase.mode,
          stop: null,
          usage: { kind: "session", sessionId },
          outcome: "committed",
          ...(recordSourceSha !== undefined ? { sourceSha: recordSourceSha } : {}),
        });
      }

      if (isFinal) {
        finalWorktreePath = worktreePath;
        finalPhaseId = phase.id;

        const infoResult = resolveRun(namespace, shortName, config.stateRoot);
        if (Result.isFailure(infoResult)) {
          return yield* Effect.fail(
            new RegistryCorruptionError({
              message: `run \`${shortName}\` cannot be resolved for its final review: ${infoResult.failure}`,
              registryPath: join(config.stateRoot, "registry.json"),
            }),
          );
        }
        finalReviewStatuses = infoResult.success.phaseStatuses;
        // Run completion (spec 27): apply the plan's Approved → Completed
        // transition on the run branch — riding the source spec along where the
        // chain gate allows — BEFORE review opens, so the reviewer sees the
        // completion in the branch they review and the merge lands work and record
        // together. This runs after the phase's handoff and before FinalReviewOpened
        // (which generates review-handoff.md / final-report.md); completing after
        // would describe a branch not yet carrying its own completion. A failure
        // dispatches ArtifactCompletionFailed (pausing the run as `interrupted`
        // with the final phase left `committed`) and re-raises as
        // ArtifactCompletionPausedError so the top-level guard skips RunFailed.
        // Idempotent, so a resume that partially succeeded re-applies nothing.
        if (opts.planRepoRelPath !== undefined && opts.planRepoRelPath.length > 0) {
          artifactCompletions = yield* completeRunArtifacts({
            worktreePath,
            planRepoRelPath: opts.planRepoRelPath,
            nowIso: new Date().toISOString(),
          }).pipe(
            Effect.catch((e) =>
              Effect.gen(function* () {
                const reason = e instanceof Error ? e.message : String(e);
                yield* dispatch(
                  {
                    ...eventBase(phase.id),
                    type: "ArtifactCompletionFailed" as const,
                    phaseId: phase.id as PhaseId,
                    worktreePath,
                    reason,
                  },
                  ctx,
                );
                return yield* Effect.fail(
                  new ArtifactCompletionPausedError({
                    message: `the artifact completion of phase \`${phase.id}\` failed: ${reason}`,
                    phaseId: phase.id,
                    cause: e,
                  }),
                );
              }),
            ),
          );
          // The spec outcome reaches every later handoff build (this one,
          // `phax review-handoff`, publish) through a run-folder fragment; a
          // resume re-entering completion rewrites it identically.
          const sourceSpecOutcome = renderSourceSpecOutcome(artifactCompletions);
          if (sourceSpecOutcome !== undefined) {
            const fs = yield* FileSystem;
            yield* fs.writeAtomic(
              join(infoResult.success.runPath, SOURCE_SPEC_OUTCOME_FILENAME),
              `${sourceSpecOutcome}\n`,
            );
          }
        }

        // A global-file-reconciliation.json stamped by a newer phax: the runner
        // writes no handoff file, the run still reaches review_open (like a
        // refused auto-publish), and nothing is published from a handoff this
        // phax did not write.
        const handoffRefusal = yield* newerRunFileMessage(
          join(infoResult.success.runPath, "global-file-reconciliation.json"),
          readGlobalFileReconciliationFile,
        );

        // running/{committed} → review_open. The reducer emits OpenRunReview
        // and WriteFinalReport effects; the runner writes review-handoff.md,
        // updates the registry, and writes final-report.md.
        yield* dispatch(
          {
            ...eventBase(phase.id),
            type: "FinalReviewOpened",
            info: infoResult.success,
          },
          ctx,
        );
        yield* Effect.promise(() =>
          patchAgentBindingStatus(phaseFolderPath, "awaiting_manual_review"),
        );
        if (handoffRefusal !== null) {
          output.warn(`[phax] Warning: ${handoffRefusal}`);
        }

        // Auto-compliance review: runs before publish so the verdict can land in
        // the PR body. Review failure is non-fatal — the run stays in review_open.
        // Run on the applied finish's value; its model and effort stay the configuration's.
        if (cleared.finish.complianceReview.value) {
          const reviewPolicy = resolveSecurityPolicy({
            mode: securityMode,
            worktreePath: infoResult.success.worktreePath,
            config: config.security,
          });
          const reviewOutcome = resolveModel(
            { model: config.complianceReview.model, effort: config.complianceReview.effort },
            routing,
            providerConfig,
            securityFilterFor(reviewPolicy),
          );
          // The entry is committed here, before publish: publish's own records
          // push carries it, so no push is made now. A refused review starts no
          // session and, like a failed one, leaves the run in review_open.
          if (reviewOutcome.kind === "refused") {
            output.warn(
              refusedReviewWarning(
                "compliance review",
                routingRefusedError(reviewOutcome.refusal, providersPath),
                `phax review-compliance ${shortName}`,
              ),
            );
          } else {
            // `enabled` is the applied value: the project's would skip, saying nothing, a review
            // that the finish turns on.
            yield* reviewComplianceAndRecord(
              infoResult.success,
              { ...config.complianceReview, enabled: cleared.finish.complianceReview.value },
              reviewOutcome.resolution,
              { mode: securityMode, config: config.security },
              runEndReviewRecordTarget(config, namespace),
              {
                ...(opts.verbose !== undefined ? { verbose: opts.verbose } : {}),
                output: reviewOutput,
              },
            ).pipe(
              Effect.tap((outcome) =>
                Effect.sync(() => {
                  if (outcome.review.kind === "failed") {
                    output.warn(
                      `[phax] Warning: compliance review failed: ${complianceFailureReason(outcome.review.failureReason, outcome.review.earlierReviewKept)} — rerun it with \`phax review-compliance ${shortName}\``,
                    );
                  }
                  for (const warning of reviewEntryWarnings(
                    outcome,
                    "compliance-review",
                    `phax review-compliance ${shortName}`,
                  )) {
                    output.warn(`[phax] Warning: ${warning}`);
                  }
                }),
              ),
              Effect.catch(() => Effect.void),
            );
          }
        }

        // Headless code review: after the compliance review, before publish, so
        // the findings can land in the PR body. Non-fatal like the compliance
        // review: the run stays in review_open. Run on the applied finish's value, as the review
        // instructions were read; its model and effort stay the configuration's.
        if (cleared.finish.codeReview.value) {
          if (opts.reviewInstructions === undefined) {
            if (!("reviewInstructions" in opts)) {
              output.warn(
                "[phax] Warning: code review not run: the bundled review instructions were not given",
              );
            }
          } else {
            const codeReviewPolicy = resolveSecurityPolicy({
              mode: securityMode,
              worktreePath: infoResult.success.worktreePath,
              config: config.security,
            });
            const codeReviewOutcome = resolveModel(
              { model: config.codeReview.model, effort: config.codeReview.effort },
              routing,
              providerConfig,
              securityFilterFor(codeReviewPolicy),
            );
            const retryCommand = `phax review-code ${shortName} --headless`;
            if (codeReviewOutcome.kind === "refused") {
              output.warn(
                refusedReviewWarning(
                  "code review",
                  routingRefusedError(codeReviewOutcome.refusal, providersPath),
                  retryCommand,
                ),
              );
            } else {
              yield* reviewCodeAndRecord(
                infoResult.success,
                config.codeReview,
                codeReviewOutcome.resolution,
                { mode: securityMode, config: config.security },
                runEndReviewRecordTarget(config, namespace),
                {
                  reviewInstructions: opts.reviewInstructions,
                  nowIso: new Date().toISOString(),
                  output: reviewOutput,
                },
              ).pipe(
                Effect.tap((outcome) =>
                  Effect.sync(() => {
                    if (outcome.review.kind === "failed") {
                      output.warn(
                        `[phax] Warning: code review failed: ${outcome.review.reason} — rerun it with \`${retryCommand}\``,
                      );
                    } else if (outcome.review.kind === "doctrine-refused") {
                      output.warn(`[phax] Warning: code review refused: ${outcome.review.message}`);
                    } else {
                      const { review, session } = outcome.review;
                      const ids = review.findings.map(({ id }) => id);
                      if (ids.length > 0) endReviewFindings = { ids, session };
                      const steps = helpLines(reviewFindingSteps(shortName, ids, session));
                      output.warn(
                        `[phax] Code review: ${describeFindingCounts(review.findings)}${steps === "" ? "" : `\n${steps}`}`,
                      );
                    }
                    for (const warning of reviewEntryWarnings(
                      outcome,
                      "code-review",
                      retryCommand,
                    )) {
                      output.warn(`[phax] Warning: ${warning}`);
                    }
                  }),
                ),
                Effect.catch(() => Effect.void),
              );
            }
          }
        }

        // Auto-publish: push the final branch and create a PR when configured.
        // Publication failure is non-fatal — the run stays in review_open and
        // failure details are recorded in publication.json / final-report.md.
        // The applied finish's level rewrites only the switches; remote, base and title stay.
        const publishConfig = publishConfigUnder(cleared.finish, config.publish);
        // A fix run pushes nothing and opens no pull request: its landing publishes on the root.
        if (publishConfig.auto && handoffRefusal === null && fixKey === undefined) {
          const publicationResult = yield* publishRun(infoResult.success, publishConfig, {
            repoRoot: config.repoRoot,
            config,
            home: opts.home,
            phaxVersion: opts.phaxVersion,
            records: config.records,
            ...(config.records.destination.kind === "repo"
              ? { recordsClonePath: recordsClonePath(config.stateRoot, namespace) }
              : {}),
            ...(opts.verbose !== undefined ? { verbose: opts.verbose } : {}),
            output,
          }).pipe(Effect.catch(() => Effect.succeed(undefined)));
          // A publication.json stamped by a newer phax: nothing was written or pushed, and the
          // run stays in review_open like any other publication failure.
          if (publicationResult?.kind === "refused") {
            output.warn(`[phax] Warning: ${publicationResult.failureReason ?? "publish refused"}`);
          }
          if (publicationResult?.kind === "published" && publicationResult.prUrl !== undefined) {
            publishedPrUrl = publicationResult.prUrl;
          }
        }
      } else {
        yield* Effect.promise(() => patchAgentBindingStatus(phaseFolderPath, "completed"));
        yield* cleanupCommittedPhase({ phase, worktreePath, phaseFolderPath, cleanupCommands });
      }

      // Advance the chain: the next phase branches off this phase's branch.
      previousPhaseBranch = phaseBranch;
    }

    if (finalWorktreePath === undefined || finalPhaseId === undefined) {
      return yield* Effect.fail(
        new UnsafeGitStateError({
          message: "executePlan completed without processing any phase",
          repoPath: config.repoRoot,
        }),
      );
    }

    // Every phase of the run that committed, across resumes, read from disk
    // once the review opened: this invocation alone may have started late.
    // The run is complete by now, so an unreadable run folder never fails
    // it: the count falls back to the statuses read for the final review,
    // which hold the same committed phases (the final one `committed` then).
    const completedPhaseCount = countCompletedPhases(
      Result.match(resolveRun(namespace, shortName, config.stateRoot), {
        onFailure: () => finalReviewStatuses,
        onSuccess: (info) => info.phaseStatuses,
      }),
    );

    return {
      completedPhaseCount,
      finalPhaseId,
      finalWorktreePath,
      ...(publishedPrUrl !== undefined ? { prUrl: publishedPrUrl } : {}),
      ...(artifactCompletions !== undefined ? { artifactCompletions } : {}),
      ...(endReviewFindings !== undefined ? { endReviewFindings } : {}),
    };
  });

  return program.pipe(
    // Records (spec §5.1): a phase that terminally failed never reaches the
    // committed path, so write its record here from the in-flight phase's
    // captured binding. Resumable pauses are skipped — they are not terminal
    // outcomes, and the phase writes its record when it later commits or fails.
    // Best-effort — never masks the original failure, and a no-op when records
    // are off or the phase never resolved a provider binding.
    // The pulled briefs are collected first so the record carries them; a
    // paused phase keeps accumulating pulls across sessions instead.
    Effect.tapError((e) =>
      Effect.gen(function* () {
        if (isResumablePauseError(e) || currentPhaseId === undefined) return;
        // No agent session built an interactive phase, so it gets no `failed`
        // record: its record is written once, when its stop closes.
        const failedPhaseId = currentPhaseId;
        const failedPhase = plan.phases.find((p) => p.id === failedPhaseId);
        if (failedPhase === undefined || failedPhase.mode === "interactive") return;
        // A held phase committed before it stopped: nothing after its commit
        // writes a `failed` record for it, so a phase with a stop writes none.
        if (currentPhaseFolderPath !== undefined) {
          const status = yield* Effect.result(readPhaseStatus(currentPhaseFolderPath));
          if (Result.isSuccess(status) && status.success.stop !== null) return;
        }
        if (
          config.brief !== undefined &&
          currentWorktreePath !== undefined &&
          currentPhaseFolderPath !== undefined
        ) {
          yield* closePulledBriefs({
            output,
            worktreePath: currentWorktreePath,
            phaseFolderPath: currentPhaseFolderPath,
            phaseId: currentPhaseId,
          });
        }
        if (
          currentPhaseFolderPath !== undefined &&
          currentProvider !== undefined &&
          currentModel !== undefined &&
          currentEffort !== undefined
        ) {
          yield* writeRecordForPhase({
            phaseId: currentPhaseId,
            phaseFolderPath: currentPhaseFolderPath,
            provider: currentProvider,
            model: currentModel,
            effort: currentEffort,
            mode: failedPhase.mode,
            stop: null,
            usage: { kind: "session", sessionId: currentSessionId },
            outcome: "failed",
            failOnRefusal: false,
            followingFailedSession: isSessionFailureCause(e),
          }).pipe(Effect.catch(() => Effect.void));
        }
      }),
    ),
    // A rate/usage limit pauses the run instead of failing it: dispatch
    // RateLimitDetected so the reducer transitions run+phase to `rate_limited`,
    // writes resume-instructions.md, and emits the trace events. Then re-raise
    // so the CLI still sets a non-zero exit code. Worktree, logs, and session
    // id are deliberately preserved by the dispatcher (no cleanup effect).
    // The re-raised error carries the paused phase id, as a network failure's
    // does: an adapter's own limit names none.
    Effect.catchIf(isRateLimitError, (limit) => {
      const e = limitAtPhase(limit, currentPhaseId);
      return Effect.gen(function* () {
        const kind: "rate_limit" | "usage_limit" =
          e instanceof UsageLimitError ? "usage_limit" : "rate_limit";
        const rateLimitEvent: PhaxEvent = {
          ...eventBase(currentPhaseId),
          type: "RateLimitDetected",
          kind,
          resetAt: e.resetAt,
          cause: e,
          worktreePath: currentWorktreePath,
          sessionId: currentSessionId,
        };
        yield* dispatch(rateLimitEvent, dispatchCtx(currentPhaseFolderPath, currentPhaseId));
        return yield* Effect.fail(e);
      }).pipe(Effect.catch(() => Effect.fail(e)));
    }),
    // A network failure pauses the run the same way: NetworkFailureDetected
    // moves run and phase to `rate_limited` and writes resume-instructions.md.
    // The re-raised error carries the paused phase id, and the session id the
    // failure reported (the run's own is unset when the phase turn itself failed).
    Effect.catchIf(isPausingNetworkFailure, (e) =>
      Effect.gen(function* () {
        const sessionId = e.failure.sessionId ?? currentSessionId;
        yield* dispatch(
          {
            ...eventBase(currentPhaseId),
            type: "NetworkFailureDetected",
            cause: e,
            worktreePath: currentWorktreePath,
            sessionId: sessionId as ClaudeSessionId | undefined,
          },
          dispatchCtx(currentPhaseFolderPath, currentPhaseId),
        ).pipe(Effect.catch(() => Effect.void));
        return yield* Effect.fail(
          new AgentSessionFailedError({
            message: e.message,
            failure: e.failure,
            agentErrorLog: e.agentErrorLog,
            transcript: e.transcript,
            phaseId: currentPhaseId,
          }),
        );
      }),
    ),
    // A no-changes exit pauses the run instead of failing it: the event was
    // already dispatched inside commitPhase, so we just re-raise here to ensure
    // a non-zero exit code. The run is already in `interrupted` state.
    Effect.catchIf(isNoChangesError, (e) =>
      Effect.gen(function* () {
        return yield* Effect.fail(e);
      }),
    ),
    // Gate exhaustion pauses the run instead of failing it: FixAttemptsExhausted
    // was dispatched inside the fix loop (which performed the pause transition
    // and wrote resume-instructions.md), so we just re-raise here to ensure a
    // non-zero exit code. The run is already in `interrupted` state with phase
    // `gates_exhausted`, ready for `phax resume`.
    Effect.catchIf(isGateAttemptsExhaustedError, (e) =>
      Effect.gen(function* () {
        return yield* Effect.fail(e);
      }),
    ),
    // A refused gate report pauses the run the same way: GateStepRefused was
    // dispatched inside the fix loop (interrupted, phase `gates_exhausted`,
    // resume-instructions.md written), so we just re-raise here.
    Effect.catchIf(isGateStepRefusedError, (e) =>
      Effect.gen(function* () {
        return yield* Effect.fail(e);
      }),
    ),
    // A post-commit handoff failure pauses the run instead of failing it:
    // HandoffMissing was dispatched at the catch site inside the phase loop
    // (which performs the pause transition to interrupted+handoff_failed), so we
    // just re-raise here. The run is already in `interrupted` state, ready for
    // `phax resume` to re-run only the handoff.
    Effect.catchIf(isHandoffPausedError, (e) =>
      Effect.gen(function* () {
        return yield* Effect.fail(e);
      }),
    ),
    // A commit-step failure after a passed gate pauses the run instead of failing
    // it: CommitFailed was dispatched at the catch site inside the phase loop
    // (which performs the pause transition to interrupted+passed), so we just
    // re-raise here. The run is already in `interrupted` state with phase `passed`,
    // ready for `phax resume` to re-run commit → handoff → cleanup.
    Effect.catchIf(isCommitPausedError, (e) =>
      Effect.gen(function* () {
        return yield* Effect.fail(e);
      }),
    ),
    // A cleanup-step failure after the commit pauses the run instead of failing
    // it: CleanupFailed was dispatched at the catch site inside the phase loop
    // (which performs the pause transition to interrupted+cleaning_up), so we
    // just re-raise here. The run is already in `interrupted` state with phase
    // `cleaning_up`, ready for `phax resume` to re-run only cleanup.
    Effect.catchIf(isCleanupPausedError, (e) =>
      Effect.gen(function* () {
        return yield* Effect.fail(e);
      }),
    ),
    // An artifact-completion failure after the final phase committed pauses the
    // run instead of failing it: ArtifactCompletionFailed was dispatched at the
    // catch site inside the isFinal block (performing the pause transition to
    // interrupted with the final phase left `committed`), so we just re-raise
    // here. The run is ready for `phax resume` to re-run only the completion step.
    Effect.catchIf(isArtifactCompletionPausedError, (e) =>
      Effect.gen(function* () {
        return yield* Effect.fail(e);
      }),
    ),
    // A hold point that failed pauses the run instead of failing it:
    // HoldPointFailed was dispatched at the hold point (interrupted, the phase
    // committed, resume-instructions.md written), so we just re-raise here.
    Effect.catchIf(isHoldPointPausedError, (e) =>
      Effect.gen(function* () {
        return yield* Effect.fail(e);
      }),
    ),
    // A records destination that refused a closed stop's record pauses the
    // run instead of failing it: StopRecordRefused was dispatched where the
    // record was refused (interrupted, the phase committed with its stop
    // closed, resume-instructions.md written), so we just re-raise here.
    Effect.catchIf(isStopRecordPausedError, (e) =>
      Effect.gen(function* () {
        return yield* Effect.fail(e);
      }),
    ),
    // The interactive preflight refusal leaves an existing run's state and last
    // error as they were (spec §5.9): the plan is fixed, then resumed again. A
    // close, declared or held, that fails past its commit is finished by a resume, so it
    // never fails the run either, nor does a re-entry read that fails before
    // RunResumeRequested.
    Effect.tapError((e) =>
      isResumablePauseError(e) ||
      e instanceof InteractivePreflightError ||
      closeInFlight ||
      reentryReading
        ? Effect.void
        : Effect.gen(function* () {
            if (currentPhaseFolderPath !== undefined) {
              yield* Effect.promise(() =>
                patchAgentBindingStatus(currentPhaseFolderPath!, "failed"),
              );
            }
            yield* dispatch(
              { ...eventBase(currentPhaseId), type: "RunFailed", cause: e },
              dispatchCtx(currentPhaseFolderPath, currentPhaseId),
            );
          }).pipe(Effect.catch(() => Effect.void)),
    ),
    // The failed phase's record refusal follows its session failure: hand the
    // warning to the CLI on the error, which prints the cause first.
    Effect.mapError((e) =>
      isSessionFailureCause(e) ? failWithFollowUps(e, failedRecordFollowUps) : e,
    ),
    Effect.mapError((e) =>
      Predicate.isTagged(e, "PhaxContextRefusedError") && currentPhaseId !== undefined
        ? phaxContextRefusedAt(e, shortName, currentPhaseId)
        : e,
    ),
  );
}
