import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Result } from "effect";
import type { ShortName } from "../domain/branded.js";
import { decodeBranchName } from "../domain/branded.js";
import type { RunReviewInfo } from "../domain/runReviewInfo.js";
import type { PhaseStatus } from "../schemas/status.js";
import {
  readPhaseStatusFile,
  readPhaxPlanFile,
  readRunStatusFile,
  readPublicationFile,
  runStatusView,
  type AnyShapePhaxPlan,
} from "../schemas/persisted.js";
import { runKey } from "../domain/runRef.js";

export type { RunReviewInfo };

export interface PhaseInfo {
  readonly shortName: string;
  readonly runId: string;
  readonly runState: string;
  readonly stateRoot: string;
  readonly runPath: string;
  readonly phaseStatus: PhaseStatus;
  readonly planPhases: ReadonlyArray<{ id: string; title: string }>;
  readonly stoppedReason: string | undefined;
  readonly lastError: string | undefined;
}

const TERMINAL_PHASE_STATES = new Set([
  "cleaned_up",
  "review_open",
  "failed",
  "skipped",
  "handoff_failed",
]);

export function findCurrentPhase(phaseStatuses: readonly PhaseStatus[]): PhaseStatus | undefined {
  return phaseStatuses
    .filter((p) => !TERMINAL_PHASE_STATES.has(p.state))
    .toSorted((a, b) => b.phaseIndex - a.phaseIndex)[0];
}

function tryReadJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * The URL of the pull request phax opened for a run, from the `pullRequestUrl`
 * of its publication record; undefined when the run has no record, the record
 * cannot be read, or it holds no URL.
 */
export function readPullRequestUrl(runPath: string): string | undefined {
  const path = join(runPath, "publication.json");
  const json = tryReadJson(path);
  if (json === undefined) return undefined;
  // Display only, one row among many: a record stamped by a newer phax is shown
  // as unreadable, as a newer run-status.json leaves its row without details.
  const read = readPublicationFile(path, json);
  return Result.isSuccess(read) ? read.success.value.pullRequestUrl : undefined;
}

/**
 * The URL of the pull request phax opened for an archived run: `phax archive`
 * moves the run folder to `<archivePath>/runs`, its publication record with it.
 */
export function readArchivedPullRequestUrl(archivePath: string): string | undefined {
  return readPullRequestUrl(join(archivePath, "runs"));
}

function loadRunReviewInfo(
  runPath: string,
  stateRoot: string,
): Result.Result<RunReviewInfo, string> {
  const runStatusPath = join(runPath, "run-status.json");
  if (!existsSync(runStatusPath)) {
    return Result.fail(`No run-status.json at "${runPath}"`);
  }

  const rawRunStatus = tryReadJson(runStatusPath);
  if (rawRunStatus === undefined) {
    return Result.fail(`run-status.json at "${runPath}" is not valid JSON`);
  }
  const runStatusResult = readRunStatusFile(runStatusPath, rawRunStatus);
  if (Result.isFailure(runStatusResult)) {
    return Result.fail(runStatusResult.failure.message);
  }
  // Read only: a run an earlier phax started is shown as any run, by its own shape.
  const runStatus = runStatusView(runStatusResult.success);
  // The finish the run recorded at start; a run an earlier phax started recorded none.
  const recordedFinish =
    runStatusResult.success.kind === "current"
      ? { finish: runStatusResult.success.status.finish }
      : {};

  const planPath = join(runPath, "phax-plan.json");
  const planResult = readPhaxPlanFile(planPath, tryReadJson(planPath));
  // Display only: an older shape is read lifted, whatever the shape, without test lines.
  const plan: AnyShapePhaxPlan | undefined = Result.isSuccess(planResult)
    ? planResult.success.plan
    : undefined;

  const branch = plan?.run.branch ?? "(unknown)";
  const runTitle = plan?.run.title;
  const planPhases = plan?.phases.map((p) => ({ id: p.id, title: p.title })) ?? [];

  const phaseStatuses: PhaseStatus[] = [];
  let entries: string[];
  try {
    entries = readdirSync(runPath);
  } catch {
    entries = [];
  }
  const phaseDirs = entries.filter((e) => /^phase-\d{2}$/.test(e)).toSorted();
  for (const dir of phaseDirs) {
    const statusPath = join(runPath, dir, "status.json");
    const raw = tryReadJson(statusPath);
    if (raw === undefined) continue;
    // A status.json phax cannot read (e.g. one an earlier release wrote,
    // without `base`) refuses the whole run: skipping it would make resume
    // take that phase as never started.
    const decoded = readPhaseStatusFile(statusPath, raw);
    if (Result.isFailure(decoded)) return Result.fail(decoded.failure.message);
    phaseStatuses.push(decoded.success);
  }

  const finalPhaseStatus = phaseStatuses.toSorted((a, b) => b.phaseIndex - a.phaseIndex)[0];

  if (!finalPhaseStatus) {
    // No live phase-NN folders (e.g. all archived by reset-phase). Reconstruct
    // run-level facts from the plan so resume can pick the run back up. Fail only
    // when the plan is also unavailable, since there is nothing to derive from.
    const lastPlanPhase = planPhases.at(-1);
    if (!lastPlanPhase) {
      return Result.fail(`No phase statuses found at "${runPath}"`);
    }
    // No phase recorded a branch, so the name is derived; a recorded one wins below.
    const finalPhaseBranchResult = decodeBranchName(`${branch}--${lastPlanPhase.id}`);
    if (Result.isFailure(finalPhaseBranchResult)) {
      return Result.fail(`Cannot compute final phase branch for run at "${runPath}"`);
    }
    return Result.succeed({
      namespace: runStatus.namespace,
      shortName: runStatus.shortName,
      runId: runStatus.runId,
      runState: runStatus.state,
      branch,
      runTitle,
      finalPhaseBranch: finalPhaseBranchResult.success,
      stateRoot,
      runPath,
      finalPhaseId: lastPlanPhase.id,
      finalPhaseTitle: lastPlanPhase.title,
      worktreePath: "",
      claudeSessionId: undefined,
      gateProfileId: runStatus.gateProfileId,
      ...recordedFinish,
      phaseStatuses: [],
      planPhases,
      updatedAt: runStatus.updatedAt,
      stoppedReason: runStatus.stoppedReason,
      lastError: runStatus.lastError,
    });
  }

  const finalPlanPhase = planPhases.find((p) => p.id === finalPhaseStatus.phaseId);

  // The branch the final phase recorded when its worktree was made, as its worktree path is.
  const finalPhaseBranch = finalPhaseStatus.branchName;

  return Result.succeed({
    namespace: runStatus.namespace,
    shortName: runStatus.shortName,
    runId: runStatus.runId,
    runState: runStatus.state,
    branch,
    runTitle,
    finalPhaseBranch,
    stateRoot,
    runPath,
    finalPhaseId: finalPhaseStatus.phaseId,
    finalPhaseTitle: finalPlanPhase?.title ?? finalPhaseStatus.phaseId,
    worktreePath: finalPhaseStatus.worktreePath ?? "",
    claudeSessionId: finalPhaseStatus.claudeSessionId,
    gateProfileId: runStatus.gateProfileId,
    ...recordedFinish,
    phaseStatuses,
    planPhases,
    updatedAt: runStatus.updatedAt,
    stoppedReason: runStatus.stoppedReason,
    lastError: runStatus.lastError,
  });
}

export function resolveRun(
  namespace: string,
  shortName: ShortName,
  stateRoot: string,
): Result.Result<RunReviewInfo, string> {
  return loadRunReviewInfo(join(stateRoot, "runs", runKey(namespace, shortName)), stateRoot);
}

export function resolvePhaseInfo(
  namespace: string,
  shortName: ShortName,
  phaseId: string,
  stateRoot: string,
): Result.Result<PhaseInfo, string> {
  const runPath = join(stateRoot, "runs", runKey(namespace, shortName));
  const infoResult = loadRunReviewInfo(runPath, stateRoot);
  if (Result.isFailure(infoResult)) return Result.fail(infoResult.failure);
  const info = infoResult.success;

  const phaseStatus = info.phaseStatuses.find((p) => p.phaseId === phaseId);
  if (!phaseStatus) {
    return Result.fail(`Phase "${phaseId}" not found in run "${shortName}"`);
  }

  return Result.succeed({
    shortName: info.shortName,
    runId: info.runId,
    runState: info.runState,
    stateRoot,
    runPath,
    phaseStatus,
    planPhases: info.planPhases,
    stoppedReason: info.stoppedReason,
    lastError: info.lastError,
  });
}
