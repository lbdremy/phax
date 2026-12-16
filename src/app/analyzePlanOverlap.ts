import { Data, Effect, Result } from "effect";
import { join } from "node:path";
import { Backend } from "../ports/backend.js";
import { FileSystem } from "../ports/fs.js";
import {
  buildFootprint,
  buildLandedFootprint,
  computePlanOverlap,
  computeReadjustmentImpact,
} from "../domain/planOverlap/compute.js";
import { finalizeDisplayedPlan } from "../domain/plan/finalize.js";
import { readPlanForDisplay } from "../domain/plan/parsePlanMarkdown.js";
import { planInputFromPhaxPlan } from "../domain/planOverlap/fromPhaxPlan.js";
import type {
  LandedInput,
  PlanInput,
  PlanOverlapResult,
  ReadjustmentImpactResult,
} from "../domain/planOverlap/types.js";
import { loadOrExtractPlan } from "./loadOrExtractPlan.js";
import { resolveLandedRun } from "./resolveLandedRun.js";
import { readGlobalFileReconciliationFile } from "../schemas/persisted.js";

export class AnalyzePlanOverlapError extends Data.TaggedError("AnalyzePlanOverlapError")<{
  readonly message: string;
}> {}

export interface AnalyzePlanOverlapOptions {
  readonly model: string;
  readonly effort: string;
  readonly stateRoot: string;
  readonly noExtract: boolean;
  readonly nowIso: string;
}

function loadAndMapPlanInput(
  planMdPath: string,
  opts: AnalyzePlanOverlapOptions,
): Effect.Effect<PlanInput, AnalyzePlanOverlapError, Backend | FileSystem> {
  return Effect.gen(function* () {
    // A plan read deterministically is compared without its gate profile, so a
    // plan written before `## Gate profile` existed still compares. Any other
    // plan takes loadOrExtractPlan's refusals and its model fallback.
    const fs = yield* FileSystem;
    const planMd = yield* fs.readText(planMdPath).pipe(
      Effect.mapError(
        (e) =>
          new AnalyzePlanOverlapError({
            message: `\`${planMdPath}\` cannot be loaded: ${e.message}`,
          }),
      ),
    );
    const read = readPlanForDisplay(planMd);
    if (Result.isSuccess(read) && read.success.departures.length === 0) {
      const finalized = finalizeDisplayedPlan(read.success.plan, planMd);
      if (Result.isSuccess(finalized)) {
        const { plan } = finalized.success;
        return planInputFromPhaxPlan(plan, planMdPath, `${plan.run.shortName} (${planMdPath})`);
      }
    }
    return yield* loadExtractedPlanInput(planMdPath, opts);
  });
}

function loadExtractedPlanInput(
  planMdPath: string,
  opts: AnalyzePlanOverlapOptions,
): Effect.Effect<PlanInput, AnalyzePlanOverlapError, Backend | FileSystem> {
  return loadOrExtractPlan({
    planMdPath,
    model: opts.model,
    effort: opts.effort,
    stateRoot: opts.stateRoot,
    noExtract: opts.noExtract,
    nowIso: opts.nowIso,
  }).pipe(
    Effect.mapError(
      (e) =>
        new AnalyzePlanOverlapError({
          message: `\`${planMdPath}\` cannot be loaded: ${"message" in e ? e.message : String(e)}`,
        }),
    ),
    Effect.map(({ plan }) =>
      planInputFromPhaxPlan(plan, planMdPath, `${plan.run.shortName} (${planMdPath})`),
    ),
  );
}

export function analyzePlanOverlap(
  planMdPaths: readonly string[],
  opts: AnalyzePlanOverlapOptions,
): Effect.Effect<PlanOverlapResult, AnalyzePlanOverlapError, Backend | FileSystem> {
  return Effect.gen(function* () {
    // Deduplicate paths while preserving order
    const seen = new Set<string>();
    const uniquePaths: string[] = [];
    for (const p of planMdPaths) {
      if (!seen.has(p)) {
        seen.add(p);
        uniquePaths.push(p);
      }
    }

    if (uniquePaths.length < 2) {
      return yield* Effect.fail(
        new AnalyzePlanOverlapError({
          message: "`plans-overlap` requires two or more distinct plan.md paths to compare",
        }),
      );
    }

    // Attempt to load all plans, collecting failures
    const results = yield* Effect.all(
      uniquePaths.map((path) => loadAndMapPlanInput(path, opts).pipe(Effect.result)),
    );

    const failures: string[] = [];
    const inputs: PlanInput[] = [];
    for (const result of results) {
      if (Result.isFailure(result)) {
        failures.push(result.failure.message);
      } else {
        inputs.push(result.success);
      }
    }

    if (failures.length > 0) {
      return yield* Effect.fail(
        new AnalyzePlanOverlapError({
          message: `the following plans cannot be loaded:\n${failures.map((f) => `  • ${f}`).join("\n")}`,
        }),
      );
    }

    return computePlanOverlap(inputs);
  });
}

function analyzeReadjustmentImpact(
  runPath: string,
  planMdPaths: readonly string[],
  opts: AnalyzePlanOverlapOptions,
): Effect.Effect<ReadjustmentImpactResult, AnalyzePlanOverlapError, Backend | FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;

    const reconciliationPath = join(runPath, "global-file-reconciliation.json");
    const readResult = yield* Effect.result(fs.readText(reconciliationPath));
    if (Result.isFailure(readResult)) {
      return yield* Effect.fail(
        new AnalyzePlanOverlapError({
          message:
            `the run at \`${runPath}\` has no \`global-file-reconciliation.json\`\n` +
            `  the run must have reached the review stage before \`--landed\` can be used`,
        }),
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(readResult.success) as unknown;
    } catch {
      return yield* Effect.fail(
        new AnalyzePlanOverlapError({
          message: `\`global-file-reconciliation.json\` cannot be parsed\n  at: ${reconciliationPath}`,
        }),
      );
    }

    const decoded = readGlobalFileReconciliationFile(reconciliationPath, parsed);
    if (Result.isFailure(decoded)) {
      return yield* Effect.fail(
        new AnalyzePlanOverlapError({
          // A file stamped by a newer phax is refused with the reader's own message.
          message:
            decoded.failure.reason === "newer-release"
              ? decoded.failure.message
              : `\`global-file-reconciliation.json\` does not decode: ${decoded.failure.message}\n  at: ${reconciliationPath}`,
        }),
      );
    }

    const reconciliation = decoded.success.value;
    const added: string[] = [];
    const modified: string[] = [];
    const deletedOrRenamed: string[] = [];

    for (const entry of reconciliation.files) {
      const actions = entry.actualActions;
      if (actions.includes("added")) added.push(entry.path);
      if (actions.includes("modified")) modified.push(entry.path);
      if (actions.includes("deleted") || actions.includes("renamed")) {
        deletedOrRenamed.push(entry.path);
      }
    }

    const runLabel = runPath.split("/").at(-1) ?? runPath;
    const landedInput: LandedInput = {
      id: runPath,
      label: runLabel,
      added,
      modified,
      deletedOrRenamed,
    };
    const landedFootprint = buildLandedFootprint(landedInput);

    // Deduplicate paths while preserving order
    const seen = new Set<string>();
    const uniquePaths: string[] = [];
    for (const p of planMdPaths) {
      if (!seen.has(p)) {
        seen.add(p);
        uniquePaths.push(p);
      }
    }

    const results = yield* Effect.all(
      uniquePaths.map((path) => loadAndMapPlanInput(path, opts).pipe(Effect.result)),
    );

    const failures: string[] = [];
    const inputs: PlanInput[] = [];
    for (const result of results) {
      if (Result.isFailure(result)) {
        failures.push(result.failure.message);
      } else {
        inputs.push(result.success);
      }
    }

    if (failures.length > 0) {
      return yield* Effect.fail(
        new AnalyzePlanOverlapError({
          message: `the following plans cannot be loaded:\n${failures.map((f) => `  • ${f}`).join("\n")}`,
        }),
      );
    }

    const otherFootprints = inputs.map(buildFootprint);
    return computeReadjustmentImpact(landedFootprint, otherFootprints);
  });
}

/**
 * `plans overlap --landed <run>`: resolves the raw `<short>` or `<namespace>.<short>`
 * argument to a live or archived run folder, then reports its impact on the plans.
 * The result is labelled with the run key: an archived run folder is named `runs`.
 */
export function analyzeLandedRunImpact(
  landed: { readonly ref: string; readonly namespace: string },
  planMdPaths: readonly string[],
  opts: AnalyzePlanOverlapOptions,
): Effect.Effect<ReadjustmentImpactResult, AnalyzePlanOverlapError, Backend | FileSystem> {
  return resolveLandedRun({
    landed: landed.ref,
    namespace: landed.namespace,
    stateRoot: opts.stateRoot,
  }).pipe(
    Effect.mapError((e) => new AnalyzePlanOverlapError({ message: e.message })),
    Effect.flatMap(({ key, runPath }) =>
      analyzeReadjustmentImpact(runPath, planMdPaths, opts).pipe(
        Effect.map((impact) => ({ ...impact, landedLabel: key })),
      ),
    ),
  );
}
