import { join } from "node:path";
import { Effect, Result, Layer } from "effect";
import { makeNodeBackendLayer } from "../../infra/claudeCli.js";
import { NodeFileSystemLayer, makeRootedNodeFileSystemLayer } from "../../infra/fs.js";
import type { ProviderConfig } from "../../schemas/providerConfig.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { NodeGitHubLayer } from "../../infra/github.js";
import { makeNodeLockLayer } from "../../infra/lock.js";
import { makeProviderStoreRootsLayer } from "../../infra/providerStoreRoots.js";
import type { ProviderStoreRoots } from "../../ports/providerStores.js";
import type { ProviderVariablesValue } from "../../schemas/providerVariables.js";
import { NodeShellLayer } from "../../infra/shell.js";
import { makeGlobalTelemetryJournalLayer } from "../../infra/telemetry/globalJournal.js";
import {
  makeSystemTelemetryLayer,
  type TelemetryFactoryInput,
} from "../../infra/telemetry/layer.js";
import { Backend } from "../../ports/backend.js";
import { FileSystem } from "../../ports/fs.js";
import { Git } from "../../ports/git.js";
import { GitHub } from "../../ports/github.js";
import { Lock } from "../../ports/lock.js";
import { Shell } from "../../ports/shell.js";
import type { OutputPort } from "../../ports/output.js";
import { NoopSystemTelemetryLayer, SystemTelemetry } from "../../ports/systemTelemetry.js";
import { loadTelemetryConfig } from "../../app/loadTelemetryConfig.js";
import type { UsableHome } from "../../app/phaxHome.js";
import type { RunId } from "../../domain/branded.js";
import {
  ArchiveBlockedByDirtyWorktreeError,
  AwaitingReviewStopError,
  AgentInvocationError,
  AgentSessionFailedError,
  AgentSessionIdMissingError,
  ArtifactArbiterRefusedError,
  ArtifactCommitFailedError,
  ArtifactCreationError,
  AuthoringDocumentError,
  DecideDocumentError,
  DecideRefusedError,
  ReviseDocumentError,
  ReviseRefusedError,
  ArtifactDirtyWriteSetError,
  ArtifactOpenQuestionsError,
  SurfaceSummariesUnwrittenError,
  ArtifactQuestionsUnparsedError,
  ArtifactSidecarDivergedError,
  ArtifactValidationError,
  ConfigValidationError,
  GateAttemptsExhaustedError,
  GateFailedError,
  GateStepRefusedError,
  HandoffPausedError,
  InvalidArtifactTransitionError,
  LockConflictError,
  ModelPreflightError,
  PhaseHadNoChangesError,
  PhaseMadeNoPlannedChangesError,
  PlanNotApprovedError,
  HoldPreflightError,
  InteractivePreflightError,
  AcceptanceCommitMissingError,
  AcceptancePreflightError,
  PlanSectionsPreflightError,
  GateProfileUndefinedError,
  FinishUndefinedError,
  AssignmentPreflightError,
  PlanStaleError,
  PlanStalenessReadError,
  PlanValidationError,
  ShortNameMismatchError,
  InvalidShortNameError,
  LegacyRunRefusedError,
  RateLimitError,
  RecordsSyncRequiredError,
  RegistryCorruptionError,
  RunsFromMissingError,
  ApprovalRecordUnreadableError,
  ApprovalLedgerMigrationRequiredError,
  ApprovalMigrationRefusedError,
  DocumentMigrationRefusedError,
  DocumentMigrationRequiredError,
  SecurityEnforcementError,
  SecurityPreflightError,
  SkillEditConsentError,
  SkillEditProtectedError,
  SpecApprovalUnrecordedError,
  SpecEditedSinceApprovalError,
  SpecNotApprovedError,
  SpecRetirementBlockedError,
  StopCloseRefusedError,
  UnsafeGitStateError,
  UsageLimitError,
  FailureWithFollowUpsError,
} from "../../domain/errors.js";
import type { ResolvedConfig } from "../../schemas/phaxConfig.js";

/**
 * Turn a resolved config into the repo-rooted `FileSystem` layer every command
 * with a config must use. Relative paths crossing the port (`docs/plans`,
 * `docs/plans/approvals/<plan>.json`) then resolve against `config.repoRoot` — matching
 * git's own work-from-anywhere contract — while absolute paths (`stateRoot`,
 * the phax home) pass through unchanged. The architectural guard in
 * `tests/unit/architecturalGuards.test.ts` forbids a command from reaching for
 * the identity `NodeFileSystemLayer` instead of this helper.
 */
export function makeRepoRootedFileSystemLayer(config: ResolvedConfig): Layer.Layer<FileSystem> {
  return makeRootedNodeFileSystemLayer(config.repoRoot, { privateRoot: config.stateRoot });
}

/**
 * The `FileSystem` layer of a command that acts on a run of another project, which has no project
 * config here. Relative paths resolve against `cwd`, and whatever it writes under `stateRoot`, the
 * run's state root, is private (folders 0700, files 0600), as with a config.
 */
export function makeStateRootedFileSystemLayer(
  cwd: string,
  stateRoot: string,
): Layer.Layer<FileSystem> {
  return makeRootedNodeFileSystemLayer(cwd, { privateRoot: stateRoot });
}

/**
 * The global telemetry journal (or a no-op when telemetry is disabled), fully
 * provided with its own filesystem. The journal and its telemetry.json live in
 * the command's phax `home`; the path is absolute, so it is deliberately
 * backed by a view rooted at the home rather than a repo-rooted one, with the home as its private
 * root: the journal is written readable by its user alone. Encapsulated here so commands never
 * reach for the identity layer directly.
 */
export function makeGlobalTelemetryJournalLayerOrNoop(
  home: UsableHome,
): Layer.Layer<SystemTelemetry> {
  const telemetryConfig = loadTelemetryConfig(home);
  const telemetryEnabled = Result.isSuccess(telemetryConfig)
    ? telemetryConfig.success.enabled
    : true;
  return telemetryEnabled
    ? makeGlobalTelemetryJournalLayer(home.path).pipe(
        Layer.provide(makeRootedNodeFileSystemLayer(home.path, { privateRoot: home.path })),
      )
    : NoopSystemTelemetryLayer;
}

/**
 * The filesystem the program preflight checks a PHAX_HOME-chosen home through. The home is an
 * absolute path (the program variable's decode refuses any other), so it is deliberately the
 * identity `NodeFileSystemLayer` rather than a repo-rooted view — encapsulated here so the
 * program never reaches for the identity layer directly.
 */
export function makePhaxHomeFileSystemLayer(): Layer.Layer<FileSystem> {
  return NodeFileSystemLayer;
}

/**
 * The provider backend with this invocation's provider store roots, resolved
 * once from the command's decoded provider variables and the home directory
 * (`makeProviderStoreRootsLayer`). The roots are both read by the backend's
 * adapters and provided to the use case, so transcript capture and record usage
 * read the same stores (vibe has none: its turns are read from their stream and
 * export; the Vibe adapter only checks the accept-edits override the roots hold).
 * Every command that runs a provider or writes a record builds its backend
 * through this.
 */
export function makeProviderBackendLayer(
  providerConfig: ProviderConfig,
  variables: ProviderVariablesValue,
  progress?: (line: string) => void,
): Layer.Layer<Backend | ProviderStoreRoots> {
  return makeNodeBackendLayer(
    providerConfig,
    progress === undefined ? undefined : { progress },
  ).pipe(Layer.provideMerge(makeProviderStoreRootsLayer(variables)));
}

/** The layers a test of `phax run` or `phax resume` swaps for fakes; each defaults to the real
 *  adapter. */
export interface RunLayerSwaps {
  readonly backendLayer?: Layer.Layer<Backend> | undefined;
  readonly githubLayer?: Layer.Layer<GitHub> | undefined;
  readonly shellLayer?: Layer.Layer<Shell> | undefined;
}

/**
 * Provides everything a run's effect needs. `progress` takes the lines the real backend prints
 * while a session runs, such as Claude Code's retries; it is required so that no command that
 * runs phases can leave it out unseen. A swapped backend prints none.
 */
export function provideRunLayers<A, E>(
  effect: Effect.Effect<
    A,
    E,
    Backend | ProviderStoreRoots | FileSystem | Git | GitHub | Shell | Lock | SystemTelemetry
  >,
  config: ResolvedConfig,
  systemTelemetryLayer: Layer.Layer<SystemTelemetry>,
  providerConfig: ProviderConfig,
  variables: ProviderVariablesValue,
  swaps: RunLayerSwaps,
  progress: (line: string) => void,
): Effect.Effect<A, E, never> {
  const backendLayer: Layer.Layer<Backend> =
    swaps.backendLayer ?? makeProviderBackendLayer(providerConfig, variables, progress);
  return effect.pipe(
    Effect.provide(backendLayer),
    Effect.provide(makeProviderStoreRootsLayer(variables)),
    Effect.provide(makeRepoRootedFileSystemLayer(config)),
    // Rooted at the main checkout, so every git call in a phase worktree is hardened.
    Effect.provide(makeNodeGitLayer({ repoRoot: config.repoRoot })),
    Effect.provide(swaps.githubLayer ?? NodeGitHubLayer),
    Effect.provide(swaps.shellLayer ?? NodeShellLayer),
    Effect.provide(makeNodeLockLayer(config.stateRoot)),
    Effect.provide(systemTelemetryLayer),
  );
}

/**
 * Build a SystemTelemetry layer from CLI flags and env vars.
 * Provides its own NodeFileSystemLayer internally so the result is self-contained.
 */
export function buildSystemTelemetryLayer(
  opts: { verbose?: boolean | undefined; trace?: boolean | undefined },
  tracePath: string,
  out: OutputPort,
  runId: RunId,
): Layer.Layer<SystemTelemetry> {
  const input: TelemetryFactoryInput = {
    output: out,
    verbose: opts.verbose === true,
    ...(opts.trace === true ? { tracePath } : {}),
    runId,
  };
  return makeSystemTelemetryLayer(input).pipe(Layer.provide(NodeFileSystemLayer));
}

/**
 * The code's statement of what each exit code means. The README § Exit codes
 * table must list exactly these rows, and `tests/unit/readmeExitCodes.test.ts`
 * enforces this. Keep it next to `exitCodeForError`, which maps errors to these
 * codes.
 */
export const EXIT_CODE_MEANINGS: ReadonlyArray<{
  readonly code: number;
  readonly meaning: string;
}> = [
  { code: 0, meaning: "Success" },
  { code: 1, meaning: "Generic failure (refusal, no project config)" },
  { code: 2, meaning: "Plan or config validation" },
  { code: 3, meaning: "Unsafe git state" },
  { code: 4, meaning: "Gate failure (fix attempts exhausted, or a step refused)" },
  { code: 5, meaning: "Agent invocation error (Claude, Vibe, or Codex)" },
  { code: 6, meaning: "Archive blocked by a dirty worktree" },
  { code: 7, meaning: "Lock conflict" },
  { code: 8, meaning: "Rate or usage limit hit (resumable)" },
  { code: 9, meaning: "Phase produced no changes (resumable)" },
  { code: 10, meaning: "Registry corruption" },
  { code: 11, meaning: "Security or preflight refusal" },
  { code: 12, meaning: "Artifact lifecycle refusal" },
  { code: 13, meaning: "Awaiting review at an interactive or held phase (resumable)" },
  { code: 14, meaning: "Provider unreachable: network failure (resumable)" },
  {
    code: 15,
    meaning: "Confirmation required: the command would act; pass --yes, or --dry-run to preview",
  },
  {
    code: 64,
    meaning: "Refused call: unknown command or option, or an argument that does not decode",
  },
  { code: 70, meaning: "Defect: an unexpected failure, a bug in phax" },
  {
    code: 130,
    meaning: "Interrupted (SIGINT or SIGTERM): `phax run` or `phax resume` saved the run",
  },
];

export function exitCodeForError(err: unknown): number {
  // Follow-up warnings never change the exit code: the cause's code stands.
  if (err instanceof FailureWithFollowUpsError) return exitCodeForError(err.cause);
  // A refused close carries its own code: 4, 5, 1, 8 or 14.
  if (err instanceof StopCloseRefusedError) return err.lastClose.exitCode;
  // A staleness that could not be computed exits with its failure's code.
  if (err instanceof PlanStalenessReadError) return exitCodeForError(err.cause);
  if (
    err instanceof PlanValidationError ||
    err instanceof ConfigValidationError ||
    err instanceof GateProfileUndefinedError ||
    err instanceof FinishUndefinedError ||
    err instanceof RunsFromMissingError ||
    err instanceof ShortNameMismatchError ||
    err instanceof InvalidShortNameError ||
    err instanceof LegacyRunRefusedError
  )
    return 2;
  if (err instanceof UnsafeGitStateError) return 3;
  if (
    err instanceof GateFailedError ||
    err instanceof GateAttemptsExhaustedError ||
    err instanceof GateStepRefusedError
  )
    return 4;
  if (err instanceof AgentSessionFailedError) return err.failure.kind === "network" ? 14 : 5;
  // A paused handoff turn exits with the failed session's code; a handoff
  // that came back incomplete keeps the generic one.
  if (err instanceof HandoffPausedError && err.cause instanceof AgentSessionFailedError) {
    return exitCodeForError(err.cause);
  }
  if (
    err instanceof AgentInvocationError ||
    err instanceof AgentSessionIdMissingError ||
    err instanceof AuthoringDocumentError ||
    err instanceof DecideDocumentError ||
    err instanceof ReviseDocumentError
  )
    return 5;
  if (err instanceof ArchiveBlockedByDirtyWorktreeError) return 6;
  if (err instanceof LockConflictError) return 7;
  if (err instanceof RateLimitError || err instanceof UsageLimitError) return 8;
  if (err instanceof PhaseHadNoChangesError) return 9;
  // A phase that planned file changes and made none failed the run: the
  // generic failure, never the resumable no-changes pause's 9.
  if (err instanceof PhaseMadeNoPlannedChangesError) return 1;
  if (err instanceof RegistryCorruptionError) return 10;
  if (
    err instanceof SecurityEnforcementError ||
    err instanceof SecurityPreflightError ||
    err instanceof SkillEditConsentError ||
    err instanceof SkillEditProtectedError ||
    err instanceof ModelPreflightError ||
    err instanceof PlanSectionsPreflightError ||
    err instanceof AssignmentPreflightError ||
    err instanceof InteractivePreflightError ||
    err instanceof HoldPreflightError ||
    err instanceof AcceptancePreflightError ||
    err instanceof AcceptanceCommitMissingError ||
    err instanceof RecordsSyncRequiredError
  )
    return 11;
  if (
    err instanceof InvalidArtifactTransitionError ||
    err instanceof ArtifactArbiterRefusedError ||
    err instanceof ArtifactValidationError ||
    err instanceof PlanNotApprovedError ||
    err instanceof SpecNotApprovedError ||
    err instanceof SpecApprovalUnrecordedError ||
    err instanceof SpecEditedSinceApprovalError ||
    err instanceof SpecRetirementBlockedError ||
    err instanceof PlanStaleError ||
    err instanceof ArtifactDirtyWriteSetError ||
    err instanceof ArtifactSidecarDivergedError ||
    err instanceof ArtifactOpenQuestionsError ||
    err instanceof SurfaceSummariesUnwrittenError ||
    err instanceof ArtifactQuestionsUnparsedError ||
    err instanceof ArtifactCreationError ||
    err instanceof DecideRefusedError ||
    err instanceof ReviseRefusedError ||
    err instanceof ApprovalRecordUnreadableError ||
    err instanceof ApprovalLedgerMigrationRequiredError ||
    err instanceof ApprovalMigrationRefusedError ||
    err instanceof DocumentMigrationRequiredError ||
    err instanceof DocumentMigrationRefusedError
  )
    return 12;
  if (err instanceof AwaitingReviewStopError) return 13;
  return 1;
}

/**
 * Exit code for a failed headless `artifact new` or `artifact
 * migrate-documents`. Same families as `exitCodeForError`, except a failed
 * artifact commit is an artifact error (12): the command's own commit is part
 * of creating or migrating the artifact, whereas a transition's failed commit
 * keeps its generic code.
 */
export function exitCodeForAuthoringError(err: unknown): number {
  if (err instanceof FailureWithFollowUpsError) return exitCodeForAuthoringError(err.cause);
  if (err instanceof ArtifactCommitFailedError) return 12;
  return exitCodeForError(err);
}

export function renderAgentInvocationError(err: AgentInvocationError): {
  message: string;
  logHint: string | undefined;
} {
  const raw = err.stderrExcerpt ?? err.stderr;
  const bounded = raw ? raw.slice(-500).trim() : undefined;
  const message = bounded ? `${err.message}: ${bounded}` : err.message;
  const logHint =
    err.phaseFolderPath !== undefined
      ? `See ${join(err.phaseFolderPath, "agent-error.log")} for the full agent output.`
      : undefined;
  return { message, logHint };
}
