import { Effect, Result } from "effect";
import { join } from "node:path";
import { ReviewHandoffArtifactMissingError } from "../domain/errors.js";
import {
  aggregateGlobalReconciliation,
  renderGlobalReconciliationMarkdown,
  type GlobalFileReconciliation,
} from "../domain/reconciliation/global.js";
import { summarizeInteractiveHandoff } from "../domain/interactive/handoff.js";
import type { ReviewedPhase } from "../domain/interactive/reviewedPhases.js";
import { lastRecordedAttempt } from "../domain/gate/attemptFiles.js";
import { parseReportName } from "../domain/gate/reportPath.js";
import {
  gatherReviewNotes,
  renderReviewNotes,
  type ReviewNoteGroup,
} from "../domain/review/reviewNotes.js";
import { runKey } from "../domain/runRef.js";
import type { RunReviewInfo } from "../domain/runReviewInfo.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import type { ReviewNote } from "../schemas/gateReport.js";
import type { HandoffGap, PhaseHandoffEntry, PhaseHandoffFacts } from "../domain/publish/prBody.js";
import {
  readGateAttributionFile,
  readGateReport,
  readHandoffFindingsFile,
  readPhaseFileReconciliationFile,
  readPhaseHandoffFile,
  readPhaxPlanFile,
  type AnyShapePhaxPlan,
} from "../schemas/persisted.js";
import {
  acceptancePairs,
  renderAcceptancePairsSection,
  type AcceptancePairResult,
  type AcceptancePairRow,
} from "../domain/plan/acceptancePairs.js";
import { SOURCE_SPEC_OUTCOME_FILENAME } from "./completeRunArtifacts.js";

export interface PhaseContent {
  readonly phaseId: string;
  readonly title: string;
  readonly fileReconciliationMd: string;
  readonly phaseHandoffMd: string;
  // The gaps the phase's structured handoff was accepted with; empty for any other handoff.
  readonly gaps: ReadonlyArray<HandoffGap>;
}

export interface LoadPhaseContentsResult {
  readonly phaseContents: readonly PhaseContent[];
  readonly missingPhases: readonly string[];
  readonly missingPaths: readonly string[];
}

export interface ReviewHandoffInputs {
  readonly global: GlobalFileReconciliation;
  readonly globalMd: string;
  readonly phaseContents: readonly PhaseContent[];
  // The run folder's source-spec-outcome.md, when run completion wrote one.
  readonly sourceSpecOutcomeMd: string | undefined;
  // The `## Review notes` section, when a phase's last gate attempt left a note.
  readonly reviewNotesMd: string | undefined;
  // The gathered notes behind `reviewNotesMd`; empty when no phase left one.
  readonly reviewNoteGroups: ReadonlyArray<ReviewNoteGroup>;
  // Each phase's handoff facts, in plan order.
  readonly phaseHandoffs: readonly PhaseHandoffEntry[];
}

// Reads the source-spec outcome run completion left in the run folder, or
// undefined when the plan had no spec outcome to state (no fragment written).
export function loadSourceSpecOutcome(
  info: RunReviewInfo,
): Effect.Effect<string | undefined, FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = join(info.runPath, SOURCE_SPEC_OUTCOME_FILENAME);
    if (!(yield* fs.exists(path))) {
      return undefined;
    }
    return yield* fs.readText(path);
  });
}

// The review notes of one phase's last gate attempt (the highest
// `checks-attempt-NN.log`): those of every checked report of that attempt, in
// step order. A missing, unreadable or refused report contributes nothing,
// and earlier attempts are never read.
function loadLastAttemptReviewNotes(
  phaseFolderPath: string,
): Effect.Effect<readonly ReviewNote[], never, FileSystem> {
  const none: readonly ReviewNote[] = [];
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    if (!(yield* fs.exists(phaseFolderPath))) return none;
    const names = yield* fs.list(phaseFolderPath);
    const lastAttempt = lastRecordedAttempt(names);
    if (lastAttempt === undefined) return none;
    const reports = names
      .flatMap((name) => {
        const parsed = parseReportName(name);
        return parsed?.attempt === lastAttempt ? [{ name, step: parsed.step }] : [];
      })
      .toSorted((a, b) => a.step - b.step);
    const notes: ReviewNote[] = [];
    for (const { name } of reports) {
      notes.push(...(yield* readCheckedReviewNotes(join(phaseFolderPath, name))));
    }
    return notes;
  }).pipe(Effect.orElseSucceed(() => none));
}

function readCheckedReviewNotes(
  path: string,
): Effect.Effect<readonly ReviewNote[], never, FileSystem> {
  const none: readonly ReviewNote[] = [];
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const raw = yield* fs.readText(path);
    const parsed = yield* Effect.try(() => JSON.parse(raw) as unknown);
    const read = readGateReport(parsed);
    if (Result.isFailure(read) || read.success.outcome !== "checked") return none;
    return read.success.review;
  }).pipe(Effect.orElseSucceed(() => none));
}

// The review notes gathered from each phase's last gate attempt, grouped by
// owner; empty when no phase left a note.
function loadReviewNoteGroups(
  info: RunReviewInfo,
): Effect.Effect<ReadonlyArray<ReviewNoteGroup>, never, FileSystem> {
  return Effect.gen(function* () {
    const phaseIds = info.phaseStatuses
      .toSorted((a, b) => a.phaseIndex - b.phaseIndex)
      .map((p) => p.phaseId);
    const phases = [];
    for (const phaseId of phaseIds) {
      const notes = yield* loadLastAttemptReviewNotes(join(info.runPath, phaseId));
      phases.push({ phaseId, notes });
    }
    return gatherReviewNotes(phases);
  });
}

// The review handoff's `## Review notes` section, gathered from each phase's
// last gate attempt, or undefined when no phase left a note.
export function loadReviewNotes(
  info: RunReviewInfo,
): Effect.Effect<string | undefined, never, FileSystem> {
  return Effect.map(loadReviewNoteGroups(info), renderReviewNotes);
}

// The last acceptance-step result in one phase's gate-attribution.json, or
// `not run` when the file is missing, unreadable or has no acceptance step.
function loadAcceptanceStepResult(
  runPath: string,
  phaseId: string,
): Effect.Effect<AcceptancePairResult, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = join(runPath, phaseId, "gate-attribution.json");
    const raw = yield* fs.readText(path);
    const parsed = yield* Effect.try(() => JSON.parse(raw) as unknown);
    const read = readGateAttributionFile(path, parsed);
    if (Result.isFailure(read)) return "not run" as const;
    const last = read.success.steps.findLast((step) => step.surface === "acceptance");
    return last?.result ?? ("not run" as const);
  }).pipe(Effect.orElseSucceed((): AcceptancePairResult => "not run"));
}

// The review handoff's acceptance pairs section, read from the run's
// phax-plan.json (any shape) and each side's gate-attribution.json, or
// undefined when the plan declares no acceptance phase or cannot be read.
export function loadAcceptancePairsSection(
  info: RunReviewInfo,
): Effect.Effect<string | undefined, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = join(info.runPath, "phax-plan.json");
    const raw = yield* fs.readText(path);
    const parsed = yield* Effect.try(() => JSON.parse(raw) as unknown);
    const read = readPhaxPlanFile(path, parsed);
    if (Result.isFailure(read)) return undefined;
    // Any shape: the pairs need no test lines.
    const plan: AnyShapePhaxPlan = read.success.plan;
    const rows: AcceptancePairRow[] = [];
    for (const pair of acceptancePairs(plan.phases)) {
      rows.push({
        acceptancePhase: pair.acceptancePhase,
        passingPhase: pair.passingPhase,
        authored: yield* loadAcceptanceStepResult(info.runPath, pair.acceptancePhase),
        passed: yield* loadAcceptanceStepResult(info.runPath, pair.passingPhase),
      });
    }
    return renderAcceptancePairsSection(rows);
  }).pipe(Effect.orElseSucceed(() => undefined));
}

export function loadPhaseContents(
  info: RunReviewInfo,
): Effect.Effect<LoadPhaseContentsResult, FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;

    const statuses = info.phaseStatuses.toSorted((a, b) => a.phaseIndex - b.phaseIndex);

    const missingPhases: string[] = [];
    const missingPaths: string[] = [];
    const phaseContents: PhaseContent[] = [];

    for (const status of statuses) {
      const phaseId = status.phaseId;
      const title = info.planPhases.find((p) => p.id === phaseId)?.title ?? phaseId;
      const fileRecMdPath = join(info.runPath, phaseId, "file-reconciliation.md");
      const phaseHandoffPath = join(info.runPath, phaseId, "phase-handoff.md");

      const fileRecMdResult = yield* Effect.result(fs.readText(fileRecMdPath));
      const phaseHandoffResult = yield* Effect.result(fs.readText(phaseHandoffPath));
      const handoff = yield* loadPhaseHandoffFacts(info.runPath, status);

      if (Result.isFailure(fileRecMdResult)) {
        missingPhases.push(phaseId);
        missingPaths.push(fileRecMdPath);
      }
      if (Result.isFailure(phaseHandoffResult)) {
        missingPhases.push(phaseId);
        missingPaths.push(phaseHandoffPath);
      }

      phaseContents.push({
        phaseId,
        title,
        fileReconciliationMd: Result.isSuccess(fileRecMdResult)
          ? fileRecMdResult.success
          : `> PARTIAL — file-reconciliation.md missing for ${phaseId}`,
        phaseHandoffMd: Result.isSuccess(phaseHandoffResult)
          ? phaseHandoffResult.success
          : `> PARTIAL — phase-handoff.md missing for ${phaseId}`,
        gaps: handoff.kind === "structured" ? handoff.gaps : [],
      });
    }

    return { phaseContents, missingPhases, missingPaths };
  });
}

// The JSON file at `path` as `read` reads it, or undefined when it is
// missing, not JSON, or refused.
function readJsonFile<T>(
  path: string,
  read: (file: string, input: unknown) => Result.Result<T, unknown>,
): Effect.Effect<T | undefined, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    if (!(yield* fs.exists(path))) return undefined;
    const raw = yield* fs.readText(path);
    const parsed = yield* Effect.try(() => JSON.parse(raw) as unknown);
    const decoded = read(path, parsed);
    return Result.isSuccess(decoded) ? decoded.success : undefined;
  }).pipe(Effect.orElseSucceed(() => undefined));
}

/**
 * One phase's handoff facts, read from its run folder: `structured` when its
 * phase-handoff.json reads, with the gaps its phase-handoff-findings.json
 * records (none without one); `unreadable` when its phase-handoff.json is
 * there but is not JSON or does not decode, whatever Markdown sits beside it;
 * `none` at a declared stop, whose
 * phase-handoff.md is the person's; `legacy` when an earlier release left
 * phase-handoff.md alone, with the deviation count of its lifted
 * reconciliation; `none` otherwise. No handoff text is ever matched.
 */
function loadPhaseHandoffFacts(
  runPath: string,
  status: RunReviewInfo["phaseStatuses"][number],
): Effect.Effect<PhaseHandoffFacts, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const folder = join(runPath, status.phaseId);
    const documentPath = join(folder, "phase-handoff.json");
    const document = yield* readJsonFile(documentPath, readPhaseHandoffFile);
    if (document !== undefined) {
      const findings = yield* readJsonFile(
        join(folder, "phase-handoff-findings.json"),
        readHandoffFindingsFile,
      );
      return { kind: "structured", document, gaps: findings?.findings ?? [] } as const;
    }
    if (yield* fs.exists(documentPath).pipe(Effect.orElseSucceed(() => false))) {
      return { kind: "unreadable" } as const;
    }
    if (status.stop?.cause === "declared") return { kind: "none" } as const;
    const markdown = yield* fs
      .exists(join(folder, "phase-handoff.md"))
      .pipe(Effect.orElseSucceed(() => false));
    if (!markdown) return { kind: "none" } as const;
    const reconciliation = yield* readJsonFile(
      join(folder, "file-reconciliation.json"),
      readPhaseFileReconciliationFile,
    );
    return reconciliation === undefined
      ? ({ kind: "none" } as const)
      : ({ kind: "legacy", deviations: reconciliation.deviations.length } as const);
  });
}

/** Every phase's handoff facts, in plan order. */
function loadPhaseHandoffs(
  info: RunReviewInfo,
): Effect.Effect<readonly PhaseHandoffEntry[], never, FileSystem> {
  return Effect.gen(function* () {
    const ordered = info.phaseStatuses.toSorted((a, b) => a.phaseIndex - b.phaseIndex);
    const entries: PhaseHandoffEntry[] = [];
    for (const status of ordered) {
      entries.push({
        phaseId: status.phaseId,
        handoff: yield* loadPhaseHandoffFacts(info.runPath, status),
      });
    }
    return entries;
  });
}

export interface LoadedReviewedPhase {
  readonly reviewed: ReviewedPhase;
  readonly handoffMd: string;
}

// The phases whose status `stop` is closed, in plan order, each with its
// closer from that stop and its interactive handoff: correction-handoff.md at
// a held stop, phase-handoff.md at a declared one. A missing handoff reads as
// a placeholder with no corrections, as in `loadPhaseContents`.
export function loadReviewedPhases(
  info: RunReviewInfo,
): Effect.Effect<readonly LoadedReviewedPhase[], never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const loaded: LoadedReviewedPhase[] = [];
    const ordered = info.phaseStatuses.toSorted((a, b) => a.phaseIndex - b.phaseIndex);
    for (const status of ordered) {
      const stop = status.stop;
      if (stop === null || stop.status !== "closed") continue;
      const file = stop.cause === "held" ? "correction-handoff.md" : "phase-handoff.md";
      const read = yield* Effect.result(fs.readText(join(info.runPath, status.phaseId, file)));
      const handoffMd = Result.isSuccess(read)
        ? read.success
        : `> PARTIAL — ${file} missing for ${status.phaseId}`;
      loaded.push({
        handoffMd,
        reviewed: {
          phaseId: status.phaseId,
          cause: stop.cause,
          outcome: stop.outcome,
          closedBy: stop.closedBy,
          summary: summarizeInteractiveHandoff(handoffMd),
        },
      });
    }
    return loaded;
  });
}

export function loadReviewHandoffInputs(
  info: RunReviewInfo,
): Effect.Effect<ReviewHandoffInputs, ReviewHandoffArtifactMissingError | FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;

    const phaseIds = info.phaseStatuses
      .toSorted((a, b) => a.phaseIndex - b.phaseIndex)
      .map((p) => p.phaseId);

    const missingPhases: string[] = [];
    const missingPaths: string[] = [];
    const perPhase = [];

    for (const phaseId of phaseIds) {
      const jsonPath = join(info.runPath, phaseId, "file-reconciliation.json");
      const readResult = yield* Effect.result(fs.readText(jsonPath));

      if (Result.isFailure(readResult)) {
        missingPhases.push(phaseId);
        missingPaths.push(jsonPath);
        continue;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(readResult.success) as unknown;
      } catch {
        missingPhases.push(phaseId);
        missingPaths.push(jsonPath);
        continue;
      }

      const decoded = readPhaseFileReconciliationFile(jsonPath, parsed);
      if (Result.isFailure(decoded)) {
        missingPhases.push(phaseId);
        missingPaths.push(jsonPath);
        continue;
      }

      perPhase.push(decoded.success);
    }

    if (missingPhases.length > 0) {
      yield* Effect.fail(
        new ReviewHandoffArtifactMissingError({
          message: `\`file-reconciliation.json\` is missing or does not decode for phases ${missingPhases.join(", ")}`,
          missingPhases,
          missingPaths,
        }),
      );
    }

    const global = aggregateGlobalReconciliation(perPhase);
    const globalMd = renderGlobalReconciliationMarkdown(
      global,
      runKey(info.namespace, info.shortName),
    );
    const { phaseContents } = yield* loadPhaseContents(info);
    const sourceSpecOutcomeMd = yield* loadSourceSpecOutcome(info);
    const reviewNoteGroups = yield* loadReviewNoteGroups(info);
    const reviewNotesMd = renderReviewNotes(reviewNoteGroups);
    const phaseHandoffs = yield* loadPhaseHandoffs(info);

    return {
      global,
      globalMd,
      phaseContents,
      sourceSpecOutcomeMd,
      reviewNotesMd,
      reviewNoteGroups,
      phaseHandoffs,
    };
  });
}
