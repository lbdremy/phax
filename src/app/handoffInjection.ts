import { Effect, Result } from "effect";
import { join } from "node:path";
import type { ReviewCorrectionStop } from "../domain/interactive/reviewCorrections.js";
import { FileSystem, FsError } from "../ports/fs.js";
import { readPhaseFileReconciliationFile, readPhaseHandoffFile } from "../schemas/persisted.js";
import type { PhaseMode } from "../schemas/phaxPlan.js";
import type { PhaseStatus } from "../schemas/status.js";
import { readPhaseStatus } from "./phaseStatusUpdates.js";

/** What the lookups read of a plan phase: its id and whether an agent built it. */
export interface InjectionPhase {
  readonly id: string;
  readonly mode: PhaseMode;
}

function handoffPath(runPath: string, phaseId: string): string {
  return join(runPath, phaseId, "phase-handoff.md");
}

// The nearest phase before `currentPhaseIndex` that an agent built: an
// interactive phase's handoff and reconciliation are the person's
// corrections, which reach later prompts under `## Review corrections`.
function previousHeadlessPhase(
  phases: readonly InjectionPhase[],
  currentPhaseIndex: number,
): InjectionPhase | undefined {
  for (let i = currentPhaseIndex - 1; i >= 0; i--) {
    const phase = phases[i];
    if (phase !== undefined && phase.mode === "headless") return phase;
  }
  return undefined;
}

/**
 * What the next phase's prompt carries of the previous headless phase's
 * handoff: none before the first phase, the file's text, the phase that was
 * skipped (it produced no changes, so it has no handoff and no commit), or the
 * phase whose file is absent although it committed (its handoff turn never
 * finished).
 */
export type PreviousHandoff =
  | { readonly kind: "first-phase" }
  | { readonly kind: "present"; readonly text: string }
  | { readonly kind: "skipped"; readonly phaseId: string }
  | { readonly kind: "missing"; readonly phaseId: string };

export function readPreviousHandoff(
  runPath: string,
  phases: readonly InjectionPhase[],
  currentPhaseIndex: number,
): Effect.Effect<PreviousHandoff, FsError, FileSystem> {
  return Effect.gen(function* () {
    const previousPhase = previousHeadlessPhase(phases, currentPhaseIndex);
    if (previousPhase === undefined) return { kind: "first-phase" } as const;
    const fs = yield* FileSystem;
    const path = handoffPath(runPath, previousPhase.id);
    if (yield* fs.exists(path)) return { kind: "present", text: yield* fs.readText(path) } as const;
    const folder = join(runPath, previousPhase.id);
    const skipped =
      (yield* fs.exists(join(folder, "status.json"))) &&
      (yield* readPhaseStatus(folder)).state === "skipped";
    return { kind: skipped ? "skipped" : "missing", phaseId: previousPhase.id } as const;
  });
}

/**
 * The four sections of a Markdown phase handoff as an earlier release asked
 * for it, before the handoff became a `phase-handoff` document. A run that
 * release started recorded only this file: its handoff is read as written.
 */
const LEGACY_HANDOFF_SECTIONS = [
  "## What was delivered",
  "## Key decisions and why",
  "## Exact locations (file paths and exported names)",
  "## What the next phase needs to know",
] as const;

/**
 * Whether a committed phase's handoff was accepted and recorded in its run
 * folder: its phase-handoff.json reads as a `phase-handoff` document, or, with
 * no phase-handoff.json, its phase-handoff.md holds every one of the
 * `LEGACY_HANDOFF_SECTIONS` (a handoff an earlier release recorded). A
 * phase-handoff.json that does not read is not valid, whatever the Markdown
 * beside it holds. A `committed` phase with no stop for which this is false
 * still owes its handoff.
 */
export function committedHandoffIsValid(
  phaseFolderPath: string,
): Effect.Effect<boolean, FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const document = join(phaseFolderPath, "phase-handoff.json");
    if (yield* fs.exists(document)) {
      const text = yield* fs.readText(document);
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return false;
      }
      return Result.isSuccess(readPhaseHandoffFile(document, parsed));
    }
    const path = join(phaseFolderPath, "phase-handoff.md");
    if (!(yield* fs.exists(path))) return false;
    const content = yield* fs.readText(path);
    return LEGACY_HANDOFF_SECTIONS.every((section) => content.includes(section));
  });
}

function reconciliationPath(runPath: string, phaseId: string): string {
  return join(runPath, phaseId, "file-reconciliation.md");
}

export function readPreviousReconciliation(
  runPath: string,
  phases: readonly InjectionPhase[],
  currentPhaseIndex: number,
): Effect.Effect<string | undefined, FsError, FileSystem> {
  return Effect.gen(function* () {
    const previousPhase = previousHeadlessPhase(phases, currentPhaseIndex);
    if (previousPhase === undefined) return undefined;
    const fs = yield* FileSystem;
    const path = reconciliationPath(runPath, previousPhase.id);
    const exists = yield* fs.exists(path);
    if (!exists) return undefined;
    return yield* fs.readText(path);
  });
}

/**
 * Every closed stop before `phaseIndex`, in plan order, chosen by the phase's
 * status `stop` and never by its mode. A held stop contributes its
 * `correction-handoff.md` and the `reviewCorrections` of its
 * `correction-reconciliation.json`; a declared one its `phase-handoff.md` and
 * those of its `file-reconciliation.json`. A missing or undecodable file is an
 * error. Empty when the run has no closed stop.
 */
export function readReviewCorrections(
  runPath: string,
  phases: readonly InjectionPhase[],
  phaseIndex: number,
  phaseStatuses: readonly Pick<PhaseStatus, "phaseId" | "stop">[],
): Effect.Effect<readonly ReviewCorrectionStop[], FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const stops: ReviewCorrectionStop[] = [];
    for (const phase of phases.slice(0, Math.max(phaseIndex, 0))) {
      const stop = phaseStatuses.find((s) => s.phaseId === phase.id)?.stop;
      if (stop?.status !== "closed") continue;
      const held = stop.cause === "held";
      const handoff = yield* fs.readText(
        held ? join(runPath, phase.id, "correction-handoff.md") : handoffPath(runPath, phase.id),
      );
      const reconPath = join(
        runPath,
        phase.id,
        held ? "correction-reconciliation.json" : "file-reconciliation.json",
      );
      const raw = yield* fs.readText(reconPath);
      const parsed = yield* Effect.try({
        try: () => JSON.parse(raw) as unknown,
        catch: () => new FsError({ message: `${reconPath}: not valid JSON` }),
      });
      const decoded = readPhaseFileReconciliationFile(reconPath, parsed);
      if (Result.isFailure(decoded)) {
        return yield* Effect.fail(new FsError({ message: decoded.failure.message }));
      }
      stops.push({
        phaseId: phase.id,
        cause: stop.cause,
        handoff,
        changedFiles: decoded.success.reviewCorrections,
      });
    }
    return stops;
  });
}
