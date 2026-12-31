import { Data } from "effect";
import { renderGroundChanged, type PlanStalenessVerdict } from "./artifact/lineage.js";
import type { GateFinding } from "../schemas/gateReport.js";
import type { InteractiveSession } from "../schemas/interactiveSession.js";
import type { DeclaredReviewStop, HeldReviewStop, LastClose } from "../schemas/reviewStop.js";
import type { PipeSide } from "./gate/pipeOutcome.js";
import type { NextStep } from "../schemas/nextStep.js";
import {
  approveSteps,
  decideStep,
  MIGRATE_APPROVALS_STEP,
  MIGRATE_DOCUMENTS_STEP,
  planLintStep,
  type SessionRemedy,
} from "./nextSteps/artifactSteps.js";
import { SETUP_PROVIDERS_STEP, UPGRADE_CONFIG_STEP } from "./nextSteps/configSteps.js";
import { commandLine } from "./nextSteps/render.js";
import type { RunnableStep } from "./nextSteps/step.js";
import type { LintFinding } from "./plan/lint.js";
import type { PruneRefusal } from "./prune.js";
import { renderRefusal } from "./routing/refusal.js";
import type { RoutingRefusal } from "./routing/types.js";
import type { NonEmptyProtectedChanges, ProtectedChange } from "./security/protectedPaths.js";
import type { SessionFailure } from "./session/outcome.js";
import type { DirtyPath } from "./workingTree.js";

export class PlanValidationError extends Data.TaggedError("PlanValidationError")<
  {
    message: string;
    path?: string | undefined;
  } & Remedy
> {}

/**
 * A plan the deterministic parser cannot read, so `phax plans estimate` has
 * nothing to estimate. Its message points at `phax plans lint`, which names
 * every structural problem. Exit code 1: the plan is not refused, only unread.
 */
export class PlanUnparseableError extends Data.TaggedError("PlanUnparseableError")<{
  message: string;
  path: string;
}> {}

export class ConfigValidationError extends Data.TaggedError("ConfigValidationError")<{
  message: string;
  path?: string | undefined;
}> {}

/** A configuration layer in the 0.47 shape: its absolute path, and what marks that shape. */
export interface OlderConfigLayer {
  readonly path: string;
  readonly reason: string;
}

/** What an error whose help line names phax commands carries beside its message: the sentence
 *  without that line, and the steps of those commands. */
export interface Remedy {
  readonly problemText?: string | undefined;
  readonly steps?: ReadonlyArray<NextStep> | undefined;
}

/** The steps an error was built with, or none. */
export function stepsOf(error: unknown): ReadonlyArray<NextStep> {
  if (typeof error !== "object" || error === null) return [];
  const steps: unknown = Reflect.get(error, "steps");
  return Array.isArray(steps) ? (steps as ReadonlyArray<NextStep>) : [];
}

/** A `help:` line whose sentence holds a step's command. */
export const helpWith = (before: string, step: RunnableStep, after = ""): string =>
  `help: ${before}\`${commandLine(step.argv)}\`${after}`;

/** What a refusal's text prints before its steps: its `problemText`, which leaves out the help
 *  line the steps replace, or its message when it has none. */
export function problemTextOf(error: { readonly message: string }): string {
  const text: unknown = Reflect.get(error, "problemText");
  return typeof text === "string" ? text : error.message;
}

/** `error` with its `problemText`, kept off its enumerable fields: the `error` line under `--json`
 *  carries every enumerable one. */
export function withProblemText<E extends object>(error: E, problemText: string): E {
  return Object.defineProperty(error, "problemText", { value: problemText });
}

/**
 * The phax home's providers.json carries fields or models an older phax wrote: `problemText` names
 * each, and `phax agent setup providers --yes` drops them.
 */
export class ObsoleteProviderFileError extends ConfigValidationError {
  readonly #problem: string;

  constructor(input: { readonly problem: string; readonly path: string }) {
    super({
      message: `${input.problem}\n${helpWith("run ", SETUP_PROVIDERS_STEP, " to drop them, or delete them from the file")}`,
      path: input.path,
    });
    this.#problem = input.problem;
  }

  get problemText(): string {
    return this.#problem;
  }
}

/**
 * A phax.json stamped by an older release whose only problem is a key that the current stamp
 * takes: `message` names `phax schema upgrade`, which restamps the file.
 */
export class OlderStampConfigError extends ConfigValidationError {
  get problemText(): string {
    return this.message
      .split("\n")
      .filter((line) => !line.startsWith("help: "))
      .join("\n");
  }
}

/** The problem line the older-shape refusal opens with. */
const OLDER_CONFIG_PROBLEM = "configuration written for phax 0.47 or earlier is not read";

/** Whether a configuration error's message is the older-shape refusal's. A command that spreads
 *  the error into a plain record (`exposeMessage`) loses its class, and keeps this message. */
export function isOlderConfigLayersMessage(message: string): boolean {
  return message.startsWith(`${OLDER_CONFIG_PROBLEM}\n`);
}

/** The older-shape refusal's text, in the order of the error type: the problem, then one line
 *  per layer with its reason, then the help line with the command that upgrades them, then where
 *  to read more. A renderer puts its `error: ` label before the first line. */
function olderConfigLayersMessage(layers: readonly OlderConfigLayer[]): string {
  return [
    ...olderConfigProblemLines(layers),
    helpWith("run ", UPGRADE_CONFIG_STEP, ", review the change, then commit `phax.json`"),
    OLDER_CONFIG_MORE,
  ].join("\n");
}

const olderConfigProblemLines = (layers: readonly OlderConfigLayer[]): readonly string[] => [
  OLDER_CONFIG_PROBLEM,
  ...layers.map(({ path, reason }) => `  ${path}: ${reason}`),
];

const OLDER_CONFIG_MORE = "more: docs/upgrading.md";

/**
 * The refusal of a configuration that holds layers in the 0.47 shape, before any other check:
 * every such layer by its absolute path and reason, and `phax schema upgrade`. It is a
 * `ConfigValidationError`, so every command reports it as a configuration it refuses, under
 * `--json` in the same shape; its `path` is the first older layer's. Exit 2 in every
 * configuration-loading command.
 */
export class OlderConfigLayersError extends ConfigValidationError {
  readonly #layers: readonly OlderConfigLayer[];

  constructor(layers: readonly [OlderConfigLayer, ...OlderConfigLayer[]]) {
    super({ message: olderConfigLayersMessage(layers), path: layers[0].path });
    this.#layers = layers;
  }

  /** Each older layer: phax.json, then phax.local.json, then the phax home's config.json. */
  get layers(): readonly OlderConfigLayer[] {
    return this.#layers;
  }

  get problemText(): string {
    return [...olderConfigProblemLines(this.#layers), OLDER_CONFIG_MORE].join("\n");
  }
}

export class UnsafeGitStateError extends Data.TaggedError("UnsafeGitStateError")<{
  message: string;
  repoPath: string;
}> {}

export class WorktreeCreationError extends Data.TaggedError("WorktreeCreationError")<{
  message: string;
  branch: string;
  path: string;
}> {}

/**
 * A `.phax-context` level in a phase worktree (the folder itself or one phax
 * uses under it) is not a real directory, so phax refused to create, write,
 * remove or read anything through it. `kind` is what lstat found there and
 * `linkTarget` a symbolic link's target, else null.
 */
export class PhaxContextRefusedError extends Data.TaggedError("PhaxContextRefusedError")<
  {
    message: string;
    path: string;
    kind: "symlink" | "file" | "other";
    linkTarget: string | null;
  } & Remedy
> {}

export class SetupCommandFailedError extends Data.TaggedError("SetupCommandFailedError")<{
  message: string;
  command: string;
  exitCode: number;
  stderr: string;
}> {}

export class AgentInvocationError extends Data.TaggedError("AgentInvocationError")<{
  message: string;
  exitCode?: number | undefined;
  stderr?: string | undefined;
  argv?: readonly string[];
  stderrExcerpt?: string;
  expected?: string;
  phaseFolderPath?: string | undefined;
}> {}

export class AgentSessionIdMissingError extends Data.TaggedError("AgentSessionIdMissingError")<
  {
    message: string;
    outputPath: string;
  } & Remedy
> {}

/**
 * A provider session that ended without an answer, for every failure kind but
 * the limits (those raise `RateLimitError` / `UsageLimitError`). `message` is
 * the failure line `<provider> session failed (<kind>): <provider message>`;
 * the files are null when the session had no phase folder or no transcript.
 */
export class AgentSessionFailedError extends Data.TaggedError("AgentSessionFailedError")<{
  message: string;
  failure: SessionFailure;
  agentErrorLog: string | null;
  transcript: string | null;
  phaseId?: string | undefined;
}> {}

export class RateLimitError extends Data.TaggedError("RateLimitError")<{
  message: string;
  rawMessage: string;
  resetAt?: string | undefined;
  phaseId?: string | undefined;
  agentErrorLog?: string | null | undefined;
  transcript?: string | null | undefined;
}> {}

export class UsageLimitError extends Data.TaggedError("UsageLimitError")<{
  message: string;
  rawMessage: string;
  resetAt?: string | undefined;
  phaseId?: string | undefined;
  agentErrorLog?: string | null | undefined;
  transcript?: string | null | undefined;
}> {}

/** Whether an error is a failed agent session: a session failure or a limit. */
export function isSessionFailureCause(error: unknown): boolean {
  return (
    error instanceof AgentSessionFailedError ||
    error instanceof RateLimitError ||
    error instanceof UsageLimitError
  );
}

/**
 * A command's failure that also has secondary warnings (a record refused or
 * not pushed after the failed session). The use case hands them over instead
 * of printing them, so the CLI prints the cause first and each follow-up
 * after it; the exit code is the cause's.
 */
export class FailureWithFollowUpsError extends Data.TaggedError("FailureWithFollowUpsError")<{
  message: string;
  cause: unknown;
  followUps: readonly FollowUp[];
}> {}

/** A secondary warning: its sentence, and the steps of the commands the sentence names. */
export interface FollowUp {
  readonly text: string;
  readonly next: readonly NextStep[];
  /** The sentence without the commands, for a text that renders the steps after it. */
  readonly problem?: string;
}

/**
 * Fail with `cause`, wrapped with the follow-ups when there are any, else as
 * itself.
 */
export function failWithFollowUps<E>(
  cause: E,
  followUps: readonly (FollowUp | undefined)[],
): E | FailureWithFollowUpsError {
  const present = followUps.filter((followUp) => followUp !== undefined);
  if (present.length === 0) return cause;
  return new FailureWithFollowUpsError({
    message: cause instanceof Error ? cause.message : String(cause),
    cause,
    followUps: present,
  });
}

export class GateFailedError extends Data.TaggedError("GateFailedError")<{
  message: string;
  command: string;
  exitCode: number;
  logPath: string;
  /** The findings of a checked gate report that failed its step, with the
   *  step's 1-based position among the steps the attempt ran. Null for a log
   *  step or a broken step. */
  reportFindings: {
    readonly step: number;
    readonly findings: readonly GateFinding[];
  } | null;
  /** Which step failed: a configured gate step, or the acceptance step phax
   *  appends for an acceptance pair. */
  failedStep: "configured" | "acceptance";
  stderrExcerpt?: string;
  /** Set when the failed step is a pipe whose exit is not 0: the command of
   *  the pipe that gave it, `command` being the pipe as printed. */
  failedPipeCommand?: { readonly side: PipeSide; readonly command: string };
}> {}

export class GateAttemptsExhaustedError extends Data.TaggedError("GateAttemptsExhaustedError")<{
  message: string;
  logPath: string;
  attempt: number;
  phaseId: string;
  /** What exhausted the fix loop: a configured gate step or the acceptance step
   *  (with the protected changes the attempt also found, possibly none), or
   *  the protected-paths check alone. One field, since a TaggedError cannot
   *  take a union as its type argument. */
  failure:
    | {
        readonly failedStep: "configured" | "acceptance";
        readonly command: string;
        readonly exitCode: number;
        readonly protectedChanges: readonly ProtectedChange[];
      }
    | {
        readonly failedStep: "protected-paths";
        readonly protectedChanges: NonEmptyProtectedChanges;
      };
  /** The highest-numbered fix transcript in the phase folder, or null when none was made. */
  lastFixTranscript: string | null;
}> {}

/** A gate step changed the worktree in a run whose order holds a protected
 *  writer, where a gate only reads: the attempt fails into the fix loop. */
export class GateStepWroteError extends Data.TaggedError("GateStepWroteError")<{
  message: string;
  command: string;
  exitCode: number;
  /** The paths the step changed, sorted. */
  changed: readonly [string, ...string[]];
  logPath: string;
}> {}

/** A report step printed a refused gate report, or phax refused a before-gate
 *  step: the phase stops without a fix attempt, and the operator acts on the
 *  remedy. */
export class GateStepRefusedError extends Data.TaggedError("GateStepRefusedError")<{
  message: string;
  /** The refused gate step's command; a refused before-gate step's id. */
  command: string;
  reason: string;
  remedy: string;
  /** The step's exit code, which does not decide anything for a refusal. */
  exitCode: number;
  logPath: string;
  phaseId: string;
  /** Which step refused: a configured gate step, the acceptance step, or a
   *  before-gate step phax refused (`command` is then its id). */
  failedStep: "configured" | "acceptance" | "before-gate";
  /** The protected changes the same attempt found, possibly none. */
  protectedChanges: readonly ProtectedChange[];
}> {}

export class ArchiveBlockedByDirtyWorktreeError extends Data.TaggedError(
  "ArchiveBlockedByDirtyWorktreeError",
)<{
  message: string;
  worktreePath: string;
}> {}

/** Cleanup found the phase worktree dirty after the phase commit. `dirtyPaths` names each path
 *  with its kind; the message carries them, with the restore-then-resume help. */
export class CleanupDirtyWorktreeError extends Data.TaggedError("CleanupDirtyWorktreeError")<
  {
    message: string;
    worktreePath: string;
    dirtyPaths: ReadonlyArray<DirtyPath>;
  } & Remedy
> {}

export class ArchiveRefusedError extends Data.TaggedError("ArchiveRefusedError")<{
  message: string;
  shortName: string;
  state: string;
}> {}

/** A fix run that targets a run and has not landed: neither completed nor archived. */
export interface PendingFixRun {
  readonly qualifiedName: string;
  readonly shortName: string;
  /** Whether the fix run is in `review_open`, so that its archive needs no `--force`. */
  readonly finished: boolean;
}

/** `phax archive` of a run that a fix run still targets, refused whatever `--force` says: a line and
 *  its help per fix run, in `message`. Exits as `ArchiveRefusedError`. */
export class ArchiveBlockedByFixRunError extends Data.TaggedError("ArchiveBlockedByFixRunError")<{
  message: string;
  shortName: string;
  fixRuns: ReadonlyArray<PendingFixRun>;
}> {}

/**
 * `phax prune` refused its whole selection before deleting anything: a named
 * run is unknown, not archived, or in another namespace. `message` lists every
 * offending run with its reason, one per line. Exits 1 through the default of
 * `exitCodeForError`.
 */
export class PruneRefusedError extends Data.TaggedError("PruneRefusedError")<{
  message: string;
  refusals: ReadonlyArray<PruneRefusal>;
}> {}

export class PhaseHadNoChangesError extends Data.TaggedError("PhaseHadNoChangesError")<{
  message: string;
  phaseId: string;
  worktreePath: string;
  runPath: string;
}> {}

/**
 * A phase whose plan lists planned file changes left its worktree clean: the
 * phase and the run failed (never a pause), and the recovery is
 * `phax reset-phase` then `phax resume`. Exits 1. `plannedFiles` holds the
 * files to create then to edit, in plan order.
 */
export class PhaseMadeNoPlannedChangesError extends Data.TaggedError(
  "PhaseMadeNoPlannedChangesError",
)<{
  message: string;
  phaseId: string;
  plannedFiles: readonly string[];
  worktreePath: string;
  runPath: string;
}> {}

export class HandoffPausedError extends Data.TaggedError("HandoffPausedError")<{
  message: string;
  phaseId: string;
  cause: unknown;
}> {}

/**
 * A protected path differs from the phase commit once the handoff turn
 * returned. The handoff is neither validated nor copied; the phase pauses as
 * a failed handoff.
 */
export class HandoffProtectedPathsError extends Data.TaggedError("HandoffProtectedPathsError")<{
  message: string;
  changes: NonEmptyProtectedChanges;
}> {}

/**
 * The handoff draft still did not decode after the handoff turn's second
 * corrective resume, so the phase has no handoff at all. `findings` are the
 * rendered decoder findings, in the judgment's order. executePlan wraps it in
 * a HandoffPausedError.
 */
export class HandoffRefusedError extends Data.TaggedError("HandoffRefusedError")<{
  message: string;
  findings: readonly string[];
}> {}

/** A first turn at a stop that did not answer: refused for an edit, or failed. */
export type FirstTurnProblem = Exclude<
  InteractiveSession["firstTurns"][number],
  { readonly outcome: "answered" }
>;

/** What a run that stopped at a declared interactive phase reports. */
export interface DeclaredStopReport {
  readonly cause: "declared";
  /** The review-stop value the reducer's effect wrote, and where. */
  readonly reviewStop: DeclaredReviewStop;
  readonly reviewStopPath: string;
  /** The first reading's markdown, or null when no first turn answered. */
  readonly firstReading: string | null;
  /** The first turn's refusal (with `keptAt`) or failure, or null when it answered. */
  readonly firstTurnProblem: FirstTurnProblem | null;
  /** True when phax has not verified the provider's interactive resume. */
  readonly unverifiedProvider: boolean;
  /** The adapter's note on the fresh-start command, or null. */
  readonly freshStartNote: string | null;
}

/** What a run that stopped at a held phase reports. No first turn ran. */
export interface HeldStopReport {
  readonly cause: "held";
  /** The review-stop value the reducer's effect wrote, and where. */
  readonly reviewStop: HeldReviewStop;
  readonly reviewStopPath: string;
  /** The phase's commit (a full sha) and its subject line. */
  readonly phaseCommit: string;
  readonly phaseCommitSubject: string;
  /** The phase's validated handoff in its run folder. */
  readonly handoffPath: string;
  /** True when phax has not verified the provider's interactive resume. */
  readonly unverifiedProvider: boolean;
  /** The adapter's note on the fresh-start command, or null. */
  readonly freshStartNote: string | null;
}

/** What a run that stopped reports, by the stop's cause. */
export type StopReport = DeclaredStopReport | HeldStopReport;

/**
 * A run stopped at an interactive or held phase and waits for a person. A
 * pause, like a rate limit: no RunFailed and no record; it exits 13.
 */
export class AwaitingReviewStopError extends Data.TaggedError("AwaitingReviewStopError")<{
  message: string;
  run: string;
  phase: string;
  report: StopReport;
}> {}

/**
 * The hold point of a committed phase failed before the run reached its held
 * stop. HoldPointFailed already left the run interrupted with the phase
 * committed: a resumable pause, so no record and no RunFailed. Exits 1.
 */
export class HoldPointPausedError extends Data.TaggedError("HoldPointPausedError")<{
  message: string;
  phaseId: string;
  cause: unknown;
}> {}

/**
 * The records destination refused the record a closed stop owes, declared or
 * held. StopRecordRefused already left the run interrupted with the phase
 * committed and its stop closed: a resumable pause, so no `failed` record and
 * no RunFailed; the next resume writes the record once. Exits 1.
 */
export class StopRecordPausedError extends Data.TaggedError("StopRecordPausedError")<{
  message: string;
  phaseId: string;
  cause: unknown;
}> {}

/** How a refused close of a stop ended: any lastClose but `interrupted`. */
export type RefusedClose = Exclude<LastClose, { readonly result: "interrupted" }>;

/**
 * A close of a stop was refused: the run is back in awaiting_review, with
 * review-stop.json restored carrying `lastClose`. It exits with
 * `lastClose.exitCode` (4, 5, 1, 8 or 14). An interrupted close never raises
 * it. `sessionFailure` is the closing turn's failed session when it lost the
 * network (its provider, session and files, for the terminal), else null.
 */
export class StopCloseRefusedError extends Data.TaggedError("StopCloseRefusedError")<{
  message: string;
  run: string;
  phase: string;
  lastClose: RefusedClose;
  sessionFailure: AgentSessionFailedError | null;
}> {}

/**
 * A phase reached its committed outcome but its records destination refused
 * the write (spec §5.4) — transcripts enabled with an in-repo destination on
 * a repo detected public, or an unacknowledged unknown visibility. This is a
 * deliberate policy refusal, not a transient write failure, so it fails the
 * run loudly rather than degrading to a warning.
 */
export class RecordsDestinationRefusedError extends Data.TaggedError(
  "RecordsDestinationRefusedError",
)<{
  message: string;
  phaseId: string;
  reason: string;
  remedy: string;
}> {}

export class RecordsSyncRequiredError extends Data.TaggedError("RecordsSyncRequiredError")<
  {
    message: string;
    path: string;
    remote: string;
  } & Remedy
> {}

export class CommitPausedError extends Data.TaggedError("CommitPausedError")<
  {
    message: string;
    phaseId: string;
    cause: unknown;
  } & Remedy
> {}

export class CleanupPausedError extends Data.TaggedError("CleanupPausedError")<
  {
    message: string;
    phaseId: string;
    cause: unknown;
  } & Remedy
> {}

export class ArtifactCompletionPausedError extends Data.TaggedError(
  "ArtifactCompletionPausedError",
)<{
  message: string;
  phaseId: string;
  cause: unknown;
}> {}

export class RegistryCorruptionError extends Data.TaggedError("RegistryCorruptionError")<{
  message: string;
  registryPath: string;
}> {}

/**
 * An approval record file (`docs/plans/approvals/<plan>.json` or
 * `docs/specs/approvals/<spec>.json`) exists but cannot be read: it is not
 * JSON, fails to decode, has no `$schema`, names a newer release, or records
 * another artifact. phax refuses rather than reading it as no record, and
 * leaves the file byte-identical. `message` starts with the file.
 */
export class ApprovalRecordUnreadableError extends Data.TaggedError(
  "ApprovalRecordUnreadableError",
)<{
  message: string;
  recordPath: string;
}> {}

/**
 * An approval ledger from an older phax (`docs/plans/approvals.json` or
 * `docs/specs/approvals.json`) still exists. Every command that reads or
 * writes approval records refuses before writing anything until
 * `phax artifact migrate-approvals` splits it into record files. Either
 * ledger refuses commands for both kinds.
 */
export class ApprovalLedgerMigrationRequiredError extends Data.TaggedError(
  "ApprovalLedgerMigrationRequiredError",
)<{
  ledgerPath: string;
}> {
  get problemText(): string {
    return `\`${this.ledgerPath}\` is an approval ledger from an older phax`;
  }

  override get message(): string {
    return `${this.problemText}\n${helpWith("run ", MIGRATE_APPROVALS_STEP, " first")}`;
  }
}

/**
 * `phax artifact migrate-approvals` refuses before writing anything: a ledger
 * entry's key is not a live artifact path of the ledger's kind, or a target
 * record file already exists and is unreadable or holds a different record.
 * `path` is the file that causes the refusal; `message` starts with the ledger.
 */
export class ApprovalMigrationRefusedError extends Data.TaggedError(
  "ApprovalMigrationRefusedError",
)<{
  message: string;
  path: string;
}> {}

/**
 * A live spec or plan sidecar is stamped below its document format's current
 * shape, or written before `$schema`. Approve and reopen (and, later, decide)
 * refuse before anything is written until `phax artifact migrate-documents`
 * has rewritten it. `gesture` names the refused command ("Approval refused").
 */
export class DocumentMigrationRequiredError extends Data.TaggedError(
  "DocumentMigrationRequiredError",
)<{
  gesture: string;
  sidecars: readonly { readonly sidecarPath: string; readonly shape: string }[];
}> {
  get problemText(): string {
    const [only] = this.sidecars;
    if (this.sidecars.length === 1 && only !== undefined) {
      return `${this.gesture}: \`${only.sidecarPath}\` is stamped ${only.shape}`;
    }
    return [
      `${this.gesture}: ${String(this.sidecars.length)} live sidecars are stamped below their current shape`,
      ...this.sidecars.map((s) => `  \`${s.sidecarPath}\` is stamped ${s.shape}`),
    ].join("\n");
  }

  override get message(): string {
    return `${this.problemText}\n${helpWith("run ", MIGRATE_DOCUMENTS_STEP, " first")}`;
  }
}

/**
 * `phax artifact migrate-documents` refuses before writing anything: a
 * sidecar is invalid, or a body is not its sidecar's own-shape rendering.
 * One entry per refused artifact; `message` renders them all, each with its
 * remedy, an edit or a rerun. `needsGateProfile` says that a rerun must name a
 * gate profile; it is not one of the error's fields.
 */
export class DocumentMigrationRefusedError extends Data.TaggedError(
  "DocumentMigrationRefusedError",
)<{
  message: string;
  refusals: readonly { readonly path: string; readonly problem: string; readonly remedy: string }[];
}> {
  readonly #needsGateProfile: boolean;

  constructor(input: {
    readonly message: string;
    readonly refusals: readonly {
      readonly path: string;
      readonly problem: string;
      readonly remedy: string;
    }[];
    readonly needsGateProfile: boolean;
  }) {
    super({ message: input.message, refusals: input.refusals });
    this.#needsGateProfile = input.needsGateProfile;
  }

  get needsGateProfile(): boolean {
    return this.#needsGateProfile;
  }
}

/** The refusal of a run lock that a live process holds, as the lock adapter and its fake state it. */
export function lockHeldMessage(key: string, pid: number): string {
  return `run \`${key}\` is locked by process ${pid}, which is still running`;
}

/** The refusal of a run lock written before process tracking, whose pid still answers. */
export function legacyLockHeldMessage(key: string, pid: number, lockPath: string): string {
  return [
    `run \`${key}\` is locked by process ${pid}, which is running, and its lock predates process tracking.`,
    `If that process is not phax, delete ${lockPath} and retry.`,
  ].join("\n");
}

/**
 * The refusal of a run lock whose pid still answers, when phax cannot compare that process's start
 * time with the one the lock recorded, because either reading is missing.
 */
export function unverifiedLockHeldMessage(key: string, pid: number, lockPath: string): string {
  return [
    `run \`${key}\` is locked by process ${pid}, which is running, but phax cannot compare its start time with the lock's, so it cannot tell whether that process took the lock.`,
    `If that process is not phax, delete ${lockPath} and retry.`,
  ].join("\n");
}

export class LockConflictError extends Data.TaggedError("LockConflictError")<{
  /** Every locked run, where the refusal names several. */
  readonly lockedRuns?: ReadonlyArray<{
    readonly key: string;
    readonly shortName: string;
    readonly pid: number;
  }>;
  message: string;
  shortName: string;
  lockPath: string;
  lockingPid: number;
}> {}

export class SecurityEnforcementError extends Data.TaggedError("SecurityEnforcementError")<{
  message: string;
  provider: string;
  mode: string;
}> {}

export class InvalidTransitionError extends Data.TaggedError("InvalidTransitionError")<{
  from: string;
  to: string;
  entity: "run" | "phase";
}> {
  override get message(): string {
    return `a ${this.entity} cannot go from state \`${this.from}\` to \`${this.to}\``;
  }
}

export class SecurityPreflightError extends Data.TaggedError("SecurityPreflightError")<{
  message: string;
  missing: readonly string[];
}> {}

// The plan declares `.claude/skills/**` files but the run has no skill edit
// consent (`phax run --allow-skill-edits`, or consent recorded for resume).
export class SkillEditConsentError extends Data.TaggedError("SkillEditConsentError")<{
  message: string;
  phases: readonly { readonly phaseId: string; readonly files: readonly string[] }[];
}> {}

// A `runsFrom` glob of a step the run would execute names no tracked file at
// the run's base: the protected writer's code is not there to protect.
// `message` holds one refusal per line.
export class RunsFromMissingError extends Data.TaggedError("RunsFromMissingError")<{
  message: string;
  refusals: readonly string[];
}> {}

// A skill edit grant names a file a `protectedPaths` glob matches: the plan asks
// to edit what the operator keeps for themselves.
export class SkillEditProtectedError extends Data.TaggedError("SkillEditProtectedError")<{
  message: string;
  conflicts: readonly {
    readonly phaseId: string;
    readonly file: string;
    readonly entry: string;
    readonly glob: string;
  }[];
}> {}

export class ModelPreflightError extends Data.TaggedError("ModelPreflightError")<{
  message: string;
  failures: readonly {
    readonly phaseId: string;
    readonly model: string;
    readonly effort: string;
    readonly reasons: readonly string[];
    readonly alternatives: readonly {
      readonly id: string;
      readonly family: string;
      readonly efforts: readonly string[];
    }[];
  }[];
}> {}

/**
 * A routed request no enabled provider serves, refused before any agent starts. `message` is the
 * refusal rendered by `renderRefusal` (src/domain/routing/refusal.ts), naming the providers.json
 * of the phax home in use.
 */
export class RoutingRefusedError extends Data.TaggedError("RoutingRefusedError")<{
  message: string;
  refusal: RoutingRefusal;
}> {}

/**
 * A run file a writer would replace was stamped by a newer phax: the writer refuses, writing
 * nothing and starting nothing. `message` is the bridge reader's message, naming the file and
 * telling the operator to upgrade phax; `file` is the file's path.
 */
export class RunFileNewerError extends Data.TaggedError("RunFileNewerError")<{
  readonly message: string;
  readonly file: string;
}> {}

/** The RoutingRefusedError of `refusal`, its message naming `providersPath`. */
export function routingRefusedError(
  refusal: RoutingRefusal,
  providersPath: string,
): RoutingRefusedError {
  return new RoutingRefusedError({
    refusal,
    message: renderRefusal(refusal, providersPath).join("\n"),
  });
}

// The run's gate profile is not one phax.json defines; `defined` lists every id it does.
export class GateProfileUndefinedError extends Data.TaggedError("GateProfileUndefinedError")<{
  id: string;
  defined: readonly string[];
  message: string;
}> {}

// `--finish` names a finish phax.json does not define; refused before anything is created. Exit 2.
export class FinishUndefinedError extends Data.TaggedError("FinishUndefinedError")<{
  id: string;
  defined: readonly string[];
  message: string;
}> {}

// A plan phase has no section in plan.md that `locatePlanSections` can find.
export class PlanSectionsPreflightError extends Data.TaggedError("PlanSectionsPreflightError")<
  {
    message: string;
    phases: readonly string[];
    planPath: string;
  } & Remedy
> {}

// A phase declares a Mode or acceptance line this phax cannot run (yet), or a malformed one.
export class InteractivePreflightError extends Data.TaggedError("InteractivePreflightError")<
  {
    message: string;
    findings: readonly LintFinding[];
    planPath: string;
  } & Remedy
> {}

// A --hold selection the plan cannot honour; one finding per defect.
export class HoldPreflightError extends Data.TaggedError("HoldPreflightError")<{
  message: string;
  findings: readonly { readonly phase: string | null; readonly message: string }[];
}> {}

export class AcceptancePreflightError extends Data.TaggedError("AcceptancePreflightError")<
  {
    message: string;
    findings: readonly LintFinding[];
    planPath: string;
  } & Remedy
> {}

/** A passing phase's acceptance phase noted no commit (it was skipped for
 *  producing no changes): there are no acceptance tests to pass, and no resume
 *  can give the acceptance phase a commit. Refused at the passing phase's
 *  entry, before its agent runs; the run fails. */
export class AcceptanceCommitMissingError extends Data.TaggedError("AcceptanceCommitMissingError")<{
  message: string;
  acceptancePhase: string;
  passingPhase: string;
}> {}

// The errors of the bounds check (the `models` errors lint reports from the
// assignment bounds): an unstated departure, an unresolved or invalid bound.
export class AssignmentPreflightError extends Data.TaggedError("AssignmentPreflightError")<
  {
    message: string;
    findings: readonly LintFinding[];
    planPath: string;
  } & Remedy
> {}

export class ReviewHandoffArtifactMissingError extends Data.TaggedError(
  "ReviewHandoffArtifactMissingError",
)<{
  message: string;
  missingPhases: readonly string[];
  missingPaths: readonly string[];
}> {}

export class SkillInstallError extends Data.TaggedError("SkillInstallError")<{
  message: string;
}> {}

export class PlanAuditorError extends Data.TaggedError("PlanAuditorError")<{
  message: string;
  exitCode?: number;
  stderrExcerpt?: string;
}> {}

export class InvalidArtifactTransitionError extends Data.TaggedError(
  "InvalidArtifactTransitionError",
)<{
  kind: "spec" | "plan";
  from: string;
  to: string;
  legalTargets: readonly string[];
}> {
  override get message(): string {
    const head = `a ${this.kind} cannot go from status \`${this.from}\` to \`${this.to}\``;
    if (this.legalTargets.length === 0) {
      return [head, `  \`${this.from}\` is terminal, so no status follows it`].join("\n");
    }
    const targets = this.legalTargets.map((target) => `\`${target}\``).join(", ");
    return [head, `  from \`${this.from}\`, it can go to ${targets}`].join("\n");
  }
}

export class ArtifactValidationError extends Data.TaggedError("ArtifactValidationError")<{
  path: string;
  message: string;
}> {}

/**
 * A gesture that must name its arbiter could not: a `--by` that is not
 * `operator` or `machine:<grant>`, a grant that is not a kebab-case slug, no
 * terminal and no `--by`, or an operator without a git user.name. Refused
 * before anything is written. `reason` says which of them, and is not one of
 * the error's fields: `by` for a `--by` that does not read, `no-by` for a
 * missing one, `identity` for the operator git has no name for.
 */
export class ArtifactArbiterRefusedError extends Data.TaggedError("ArtifactArbiterRefusedError")<{
  message: string;
}> {
  readonly #reason: "by" | "no-by" | "identity";

  constructor(input: { readonly message: string; readonly reason: "by" | "no-by" | "identity" }) {
    super({ message: input.message });
    this.#reason = input.reason;
  }

  get reason(): "by" | "no-by" | "identity" {
    return this.#reason;
  }
}

/** What a session command's refusal asks for, and its sentence without the help that names it. */
interface Remedied {
  readonly remedy: SessionRemedy;
  readonly problem: string;
}

/** The end of a refusal's sentence, which says what the remedy asks for. */
export interface RefusalHelp {
  readonly remedy: SessionRemedy;
  readonly help: string;
}

/** The sentence of a session command's refusal: `problem`, then its help when a phax command is
 *  the remedy. */
export function sessionRefusal(
  problem: string,
  help: RefusalHelp | undefined,
): { readonly message: string; readonly remedied: Remedied | undefined } {
  return help === undefined
    ? { message: problem, remedied: undefined }
    : { message: `${problem}${help.help}`, remedied: { remedy: help.remedy, problem } };
}

export class ArtifactCreationError extends Data.TaggedError("ArtifactCreationError")<{
  message: string;
}> {}

/**
 * `artifact decide` refused before writing anything: a precondition failed
 * (`reason` names which) or the artifact changed during the session.
 * `message` is the operator-facing refusal.
 */
export class DecideRefusedError extends Data.TaggedError("DecideRefusedError")<{
  reason:
    | "not-draft"
    | "sidecar"
    | "dirty"
    | "no-terminal"
    | "hand-format"
    | "unknown-question"
    | "doctrine"
    | "model"
    | "operator"
    | "changed"
    | "verdicts-file"
    | "verdicts-binding"
    | "by"
    | "by-machine"
    | "no-by";
  message: string;
  /** Set when the remedy is a phax command. */
  remedied?: Remedied | undefined;
}> {}

/**
 * A decide session handed back no usable document, twice: its answer was not
 * JSON, not stamped with the current shape, refused by the decoder, or broke
 * a revision rule. `path` is the first violation's document-relative path
 * (`""` when the refusal is not about one place); `message` names both
 * refusals. Nothing was written or committed. Reported as a provider error.
 */
export class DecideDocumentError extends Data.TaggedError("DecideDocumentError")<{
  path: string;
  message: string;
}> {}

/**
 * `artifact revise` refused before any session, or the artifact changed during
 * it (`changed`): `reason` names which, `message` is the operator-facing
 * refusal and starts `Revise refused: `.
 */
export class ReviseRefusedError extends Data.TaggedError("ReviseRefusedError")<{
  reason:
    | "not-draft"
    | "sidecar"
    | "hand-authored"
    | "dirty"
    | "no-by"
    | "by"
    | "identity"
    | "model"
    | "changed";
  message: string;
  /** Set when the remedy is a phax command. */
  remedied?: Remedied | undefined;
}> {}

/**
 * The doctrine a session would follow was refused before any agent started:
 * the project's `.phax/doctrine/<kind>.md` or the `--doctrine` file. `path` is
 * the doctrine's repository-relative path, as the reader names it; `reason`
 * says why: its text is only whitespace (`empty`), it or a folder on its path
 * is a symbolic link, a folder or another entry that is not a regular file
 * (`not-regular`), it cannot be read (`unreadable`), or the `--doctrine` path
 * leaves the repository (`outside-repository`). `message` is the
 * operator-facing refusal, naming the file. Nothing was written or committed.
 */
export class DoctrineRefusedError extends Data.TaggedError("DoctrineRefusedError")<{
  path: string;
  reason: "empty" | "not-regular" | "unreadable" | "outside-repository";
  message: string;
}> {}

/**
 * A revise session handed back no usable document, twice: its answer was not
 * JSON, not stamped with the current shape, refused by the decoder, or broke
 * the question freeze. `path` is the first violation's document-relative path
 * (`""` when the refusal is not about one place); `message` names both
 * refusals. Nothing was written or committed. Reported as a provider error.
 */
export class ReviseDocumentError extends Data.TaggedError("ReviseDocumentError")<{
  path: string;
  message: string;
}> {}

/**
 * A headless authoring session ended without a usable document: its final
 * message was not JSON, or the JSON failed the kind's document schema.
 * `message` carries the reason (the first violation's path for a schema
 * failure). Nothing was written or committed. Reported as a provider error.
 */
export class AuthoringDocumentError extends Data.TaggedError("AuthoringDocumentError")<{
  kind: "spec" | "plan";
  slug: string;
  message: string;
}> {}

/**
 * `artifact approve` refused a headless-authored artifact whose body is no
 * longer the rendering of its JSON sidecar (`problem` says how: the body
 * diverged, or the sidecar is not a valid document). `remedy` names the two
 * ways out: re-author headless, or delete the sidecar to demote the artifact
 * to hand-authored.
 */
export class ArtifactSidecarDivergedError extends Data.TaggedError("ArtifactSidecarDivergedError")<{
  path: string;
  sidecarPath: string;
  problem: string;
  remedy: string;
}> {
  override get message(): string {
    const remedy = `${this.remedy.charAt(0).toLowerCase()}${this.remedy.slice(1)}`;
    return [`Approval refused: \`${this.path}\` ${this.problem}`, `help: ${remedy}`].join("\n");
  }
}

/** Approval refused: the artifact still has open questions. */
export class ArtifactOpenQuestionsError extends Data.TaggedError("ArtifactOpenQuestionsError")<{
  path: string;
  open: readonly string[];
}> {
  get problemText(): string {
    return `Approval refused: \`${this.path}\` has open questions: ${this.open.join(", ")}`;
  }

  override get message(): string {
    return `${this.problemText}\n${helpWith("answer them with ", decideStep(this.path))}`;
  }
}

/** Approval or completion refused: a current-shape spec still holds the summary placeholder. */
export class SurfaceSummariesUnwrittenError extends Data.TaggedError(
  "SurfaceSummariesUnwrittenError",
)<{
  gesture: "Approval refused" | "Completion refused";
  path: string;
  sidecarPath: string;
  surfaces: readonly string[];
}> {
  override get message(): string {
    const n = this.surfaces.length;
    return [
      `${this.gesture}: \`${this.path}\` has ${String(n)} surface ${n === 1 ? "summary" : "summaries"} still to write`,
      ...this.surfaces.map((surface) => `  ${surface}`),
      `help: write each one in \`${this.sidecarPath}\` and on its §6 \`Summary:\` line, then rerun`,
    ].join("\n");
  }
}

/** Approval refused: a hand-authored question section departs from the §9 format. */
export class ArtifactQuestionsUnparsedError extends Data.TaggedError(
  "ArtifactQuestionsUnparsedError",
)<{
  path: string;
  line: number;
  text: string;
}> {
  override get message(): string {
    return [
      `Approval refused: \`${this.path}\` has a question section that does not follow the §9 format`,
      `  line ${this.line}: ${this.text}`,
    ].join("\n");
  }
}

/**
 * Approval refused: `phax plans lint` reports a plan-intrinsic error in the
 * plan (structure, tests, interactive or acceptance). The message lists each
 * error as the lint's report row and names the lint to rerun.
 */
export class PlanLintRefusedError extends Data.TaggedError("PlanLintRefusedError")<{
  path: string;
  findings: readonly LintFinding[];
}> {
  readonly #rows: readonly string[];

  /** `rows` are the findings as the lint report writes them. */
  constructor(input: {
    readonly path: string;
    readonly findings: readonly LintFinding[];
    readonly rows: readonly string[];
  }) {
    super({ path: input.path, findings: input.findings });
    this.#rows = input.rows;
  }

  get problemText(): string {
    const count = `${this.findings.length} error${this.findings.length === 1 ? "" : "s"}`;
    return [
      `${this.path} is not approved, because \`phax plans lint\` reports ${count} in it`,
      ...this.#rows.map((row) => `  ${row}`),
    ].join("\n");
  }

  override get message(): string {
    const lint = planLintStep(this.path, "Fix the plan, then check it.");
    return `${this.problemText}\n${helpWith("fix the plan, check it with ", lint, ", then approve it again")}`;
  }
}

export class PlanNotApprovedError extends Data.TaggedError("PlanNotApprovedError")<
  {
    path: string;
    status: string;
    message: string;
  } & Remedy
> {}

const APPROVE_SPEC_HELP = "help: approve the spec first";
const REAPPROVE_SPEC_HELP = "help: re-approve the spec first";

export class SpecNotApprovedError extends Data.TaggedError("SpecNotApprovedError")<{
  planPath: string;
  specPath: string;
  specStatus: string;
}> {
  /** Whether approving the spec is a way out: only a Draft one can be approved. */
  get approvable(): boolean {
    return this.specStatus === "Draft";
  }

  get problemText(): string {
    const lines = [
      `the source spec \`${this.specPath}\` has status \`${this.specStatus}\`, not Approved`,
      `  \`${this.planPath}\` declares Source-Spec: ${this.specPath}`,
    ];
    const otherSpec = `help: a ${this.specStatus} spec cannot be approved, so name another source spec in the plan`;
    return (this.approvable ? lines : [...lines, otherSpec]).join("\n");
  }

  override get message(): string {
    return this.approvable ? `${this.problemText}\n${APPROVE_SPEC_HELP}` : this.problemText;
  }
}

export class SpecApprovalUnrecordedError extends Data.TaggedError("SpecApprovalUnrecordedError")<{
  planPath: string;
  specPath: string;
}> {
  get problemText(): string {
    return [
      `the source spec \`${this.specPath}\` is Approved with no recorded approval`,
      `  \`${this.planPath}\` declares Source-Spec: ${this.specPath}`,
    ].join("\n");
  }

  override get message(): string {
    return `${this.problemText}\n${REAPPROVE_SPEC_HELP}`;
  }
}

export class SpecEditedSinceApprovalError extends Data.TaggedError("SpecEditedSinceApprovalError")<{
  planPath: string;
  specPath: string;
  baseline: string;
}> {
  get problemText(): string {
    return [
      `the source spec \`${this.specPath}\` is Approved, but it has been edited since its approval at \`${this.baseline.slice(0, 7)}\``,
      `  \`${this.planPath}\` declares Source-Spec: ${this.specPath}`,
    ].join("\n");
  }

  override get message(): string {
    return `${this.problemText}\n${REAPPROVE_SPEC_HELP}`;
  }
}

export class SpecRetirementBlockedError extends Data.TaggedError("SpecRetirementBlockedError")<{
  specPath: string;
  dependents: readonly { readonly path: string; readonly status: string }[];
}> {
  override get message(): string {
    return [
      `\`${this.specPath}\` cannot be retired, because these still declare it as Source-Spec`,
      ...this.dependents.map((d) => `  \`${d.path}\` (${d.status})`),
      "help: abandon or complete them first",
    ].join("\n");
  }
}

export class ArtifactDirtyWriteSetError extends Data.TaggedError("ArtifactDirtyWriteSetError")<{
  paths: readonly string[];
}> {
  override get message(): string {
    const verb = this.paths.length === 1 ? "has" : "have";
    const paths = this.paths.map((path) => `\`${path}\``).join(", ");
    return [
      `Transition refused: ${paths} ${verb} uncommitted changes`,
      "help: commit or stash them first",
    ].join("\n");
  }
}

// POSIX single-quoting: the word pastes into a shell intact, newlines included.
function shellQuote(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`;
}

/**
 * The commit of an artifact write-set failed (headless authoring or any
 * transition). `commitMessage` is the full message phax tried to commit with,
 * trailers included, so the printed remedy reproduces it exactly — an
 * authoring commit keeps the `Authoring-Id` trailer `phax records explain`
 * resolves.
 */
export class ArtifactCommitFailedError extends Data.TaggedError("ArtifactCommitFailedError")<{
  paths: readonly string[];
  cause: string;
  commitMessage: { readonly subject: string; readonly body: string };
}> {
  override get message(): string {
    const cause = this.cause.trim().replace(/\.$/, "");
    const command = [
      "git commit",
      `-m ${shellQuote(this.commitMessage.subject)}`,
      `-m ${shellQuote(this.commitMessage.body)}`,
      "--",
      ...this.paths.map(shellQuote),
    ].join(" ");
    const lines = [
      `the commit of ${this.paths.map((path) => `\`${path}\``).join(", ")} failed after phax wrote them: ${cause}`,
      "  a commit hook, often a formatter, may have rejected them",
      "help: run the repository's formatter on those paths, then commit exactly them with phax's message:",
      `  ${command}`,
    ];
    // A sidecar is the `.json` twin of a listed `.md` (sidecarPathFor's rule,
    // inlined: importing the artifact modules here would form a cycle).
    const sidecars = this.paths.filter(
      (p) => p.endsWith(".json") && this.paths.includes(`${p.slice(0, -".json".length)}.md`),
    );
    if (sidecars.length > 0) {
      lines.push(
        `  formatting the JSON sidecar ${sidecars.map((path) => `\`${path}\``).join(", ")} is safe, because phax compares its parsed document with the Markdown, not its bytes`,
      );
    }
    return lines.join("\n");
  }
}

export class PlanStaleError extends Data.TaggedError("PlanStaleError")<{
  path: string;
  verdict: PlanStalenessVerdict;
}> {
  override get message(): string {
    if (this.verdict.kind === "fresh") return this.problemText;
    const [approve] = approveSteps(this.path, null);
    return `${this.problemText}\n${helpWith("re-approve it with ", approve)}`;
  }

  get problemText(): string {
    if (this.verdict.kind === "missing-record") {
      return `\`${this.path}\` is stale: ${this.verdict.detail}`;
    }
    if (this.verdict.kind === "fresh") {
      return `\`${this.path}\` is fresh`;
    }
    const lines = this.verdict.evidence.map((e) => {
      if (e.reason === "spec-changed") return `spec-changed: ${e.specPath} changed since approval`;
      if (e.reason === "ground-changed") {
        return renderGroundChanged(e);
      }
      return "self-changed: the plan itself changed since approval";
    });
    return [`\`${this.path}\` is stale`, ...lines.map((line) => `  ${line}`)].join("\n");
  }
}

/**
 * The staleness of a repo-tracked or linked plan could not be computed: its approval record, its
 * code link or the git history it compares against did not read. `cause` is the failure, whose
 * message this one is and whose exit code it keeps.
 */
export class PlanStalenessReadError extends Data.TaggedError("PlanStalenessReadError")<{
  path: string;
  cause: unknown;
  message: string;
}> {}

/** `phax run <short-name>` named a run the plan does not: the argument must match the plan. */
export class ShortNameMismatchError extends Data.TaggedError("ShortNameMismatchError")<{
  argument: string;
  planShortName: string;
}> {
  override get message(): string {
    return [
      `the short name \`${this.argument}\` does not match the plan's short name \`${this.planShortName}\``,
      `help: give \`${this.planShortName}\` as the short name`,
    ].join("\n");
  }
}

/** The plan's short name is not a valid run name. */
export class InvalidShortNameError extends Data.TaggedError("InvalidShortNameError")<{
  shortName: string;
}> {
  override get message(): string {
    return [
      `the plan's short name \`${this.shortName}\` is not a run name`,
      "  a short name matches `^[a-z][a-z0-9-]*$` and has 1 to 64 characters",
      "help: give the plan a short name that matches",
    ].join("\n");
  }
}

// ── The resume preflight's refusals ─────────────────────────────────────────────
// Each carries the sentence `phax resume` prints; resume.ts gives each its exit.

/** The run reference names no run phax can resume: not found, ambiguous outside a project, or a
 *  registered run whose files do not read. Exit 1. */
export class RunRefUnresolvedError extends Data.TaggedError("RunRefUnresolvedError")<{
  message: string;
}> {}

/** The run's run-status.json does not read, parse or decode. Exit 2. */
export class RunStatusUnreadableError extends Data.TaggedError("RunStatusUnreadableError")<{
  path: string;
  message: string;
}> {}

/**
 * The run-status shape a legacy run-status.json was read in: the frozen
 * 0.47.0, 0.33.0, 0.26.0 or 0.17.0 shape, or `pre-schema` for one without
 * `$schema`. The bridge's `LegacyRunStatusStamp` must be assignable to it.
 */
export type LegacyRunStamp = "0.47.0" | "0.33.0" | "0.26.0" | "0.17.0" | "pre-schema";

/**
 * The last release that writes a run of each legacy run-status shape, as the
 * legacy sentence names it: phax 0.46 read and lifted every shape before 0.47.0's
 * run-status, which was the first release to refuse older runs. A new run-status
 * shape adds its stamp here with the release before the one that replaces it.
 */
const LAST_WRITING_RELEASE: { readonly [S in LegacyRunStamp]: string } = {
  "0.47.0": "0.53",
  "0.33.0": "0.46",
  "0.26.0": "0.46",
  "0.17.0": "0.46",
  "pre-schema": "0.46",
};

/**
 * A command would write the run-status.json of a run an earlier phax started:
 * one stamped below this release's run-status shape (`stamp` names the shape it
 * reads in, `pre-schema` for one without `$schema`). This phax never writes it.
 * `run` is the run's qualified name, `release` the running phax release. Exit 2.
 */
export class LegacyRunRefusedError extends Data.TaggedError("LegacyRunRefusedError")<{
  run: string;
  stamp: LegacyRunStamp;
  release: string;
}> {
  override get message(): string {
    const last = LAST_WRITING_RELEASE[this.stamp];
    return [
      `phax ${this.release} does not write the run state of \`${this.run}\`, because an earlier phax started it`,
      `  its run-status is ${this.stamp}, and phax ${last} is the last release that writes it`,
      `help: finish or archive the run with phax ${last}, or start the plan again`,
    ].join("\n");
  }
}

/** The run's config-snapshot.json exists but does not read, parse or decode. Exit 2. */
export class ConfigSnapshotUnreadableError extends Data.TaggedError(
  "ConfigSnapshotUnreadableError",
)<
  {
    path: string;
    message: string;
  } & Remedy
> {}

/** The run's phases (their handoffs, their worktrees) could not be checked. Exit 2. */
export class RunPhasesUnreadableError extends Data.TaggedError("RunPhasesUnreadableError")<{
  reason: string;
}> {
  override get message(): string {
    return `the run's phases cannot be read: ${this.reason}`;
  }
}

/** The run's state or phases leave nothing to resume (failed, archived, a worktree gone…). The
 *  message names why and the remedy. Exit 1. */
export class ResumeRefusedError extends Data.TaggedError("ResumeRefusedError")<
  {
    reason: string;
    message: string;
  } & Remedy
> {}

/** The run's phax-plan.json does not load (unreadable, or written in an older shape). Exit 2. */
export class RunPlanUnloadableError extends Data.TaggedError("RunPlanUnloadableError")<{
  path: string;
  reason: string;
}> {
  override get message(): string {
    return `the run's plan does not load: ${this.reason}`;
  }
}

/** The run recorded no gate profile: an older phax started it. Exit 2. */
export class RecordedGateProfileMissingError extends Data.TaggedError(
  "RecordedGateProfileMissingError",
)<{
  run: string;
}> {
  override get message(): string {
    return [
      "the run recorded no gate profile, because an older phax started it",
      `help: finish it with the phax release that started it, or archive it with \`phax archive ${this.run} --force\` and run its plan again`,
    ].join("\n");
  }
}

/** The gate profile the run recorded is no longer one phax.json defines. `undefinedMessage` is
 *  the gate profile resolver's sentence; a second line names the remedy. Exit 2. */
export class RecordedGateProfileUndefinedError extends Data.TaggedError(
  "RecordedGateProfileUndefinedError",
)<{
  run: string;
  id: string;
  defined: readonly string[];
  undefinedMessage: string;
}> {
  override get message(): string {
    return [
      this.undefinedMessage,
      "  the run recorded it when it started",
      `help: restore it in \`phax.json\`, or archive the run with \`phax archive ${this.run} --force\``,
    ].join("\n");
  }
}

/**
 * `phax resume --reload-config` of a run started under a finish that the reloaded phax.json no
 * longer defines. Refused before anything is written, so the run's configuration snapshot stays
 * as it was; its steps resume without the reload. Exit 2.
 */
export class FinishDroppedOnReloadError extends Data.TaggedError("FinishDroppedOnReloadError")<
  {
    id: string;
    defined: readonly string[];
    message: string;
  } & Remedy
> {}

/** --skip-acceptance asked of a phase that has no acceptance step to skip, or of a stop whose
 *  close's authored step is never skipped. Exit 1. */
export class SkipAcceptanceRefusedError extends Data.TaggedError("SkipAcceptanceRefusedError")<{
  message: string;
}> {}

/** The run folder's plan.md does not read. Exit 2. */
export class PlanMdUnreadableError extends Data.TaggedError("PlanMdUnreadableError")<{
  path: string;
  reason: string;
}> {
  override get message(): string {
    return `the run's plan.md at \`${this.path}\` cannot be read: ${this.reason}`;
  }
}

/** The run id run-status.json records is not a valid run id. Exit 2. */
export class InvalidRunIdError extends Data.TaggedError("InvalidRunIdError")<{
  runId: string;
}> {
  override get message(): string {
    return "the `runId` that run-status.json records is not a valid run id";
  }
}
