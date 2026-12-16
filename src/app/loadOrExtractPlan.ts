import { Effect, Result, Option } from "effect";
import { Backend } from "../ports/backend.js";
import { FileSystem } from "../ports/fs.js";
import type { PhaxPlan } from "../schemas/phaxPlan.js";
import { PlanValidationError } from "../domain/errors.js";
import { planCacheKey, EXTRACTOR_VERSION } from "../domain/planCache/key.js";
import { finalizeExtractedPlan } from "../domain/plan/finalize.js";
import {
  extractPlanDeterministic,
  readPlanGateProfile,
  readPlanTestStrategies,
  readPlanUnplannablePaths,
} from "../domain/plan/parsePlanMarkdown.js";
import { planNestingRefusal } from "../domain/plan/planTree.js";
import { departureMessage } from "../domain/plan/testLineGrammar.js";
import { extractPlanLlm, type ExtractPlanError } from "./extractPlan.js";
import { readCacheEntry, writeCacheEntry, planMdSha256 } from "./planCacheStore.js";

export interface LoadOrExtractOptions {
  readonly planMdPath: string;
  readonly model: string;
  readonly effort: string;
  readonly stateRoot: string;
  readonly nowIso: string;
  readonly refresh?: boolean | undefined;
  readonly noExtract?: boolean | undefined;
}

export interface LoadOrExtractResult {
  readonly plan: PhaxPlan;
  readonly warnings: string[];
  readonly detectedAnchors: string[];
  readonly fromCache: boolean;
}

export function loadOrExtractPlan(
  opts: LoadOrExtractOptions,
): Effect.Effect<LoadOrExtractResult, ExtractPlanError, Backend | FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;

    const planMd = yield* fs.readText(opts.planMdPath);

    // A plan nested over the limit is refused before anything parses it, the
    // cache and any model call.
    const nesting = planNestingRefusal(planMd);
    if (nesting !== null) {
      return yield* Effect.fail(
        new PlanValidationError({
          message: `${opts.planMdPath}: ${nesting.message}\nhelp: run \`phax plans lint ${opts.planMdPath}\``,
          path: opts.planMdPath,
        }),
      );
    }

    // A departing test line is refused before the cache and before any model
    // call: the model is never asked to read a line phax found malformed.
    const departure = readPlanTestStrategies(planMd).find((s) => s.departures.length > 0);
    if (departure !== undefined) {
      return yield* Effect.fail(
        new PlanValidationError({
          message: `${opts.planMdPath}: ${departure.phase} ${departureMessage(departure.departures[0]!)}\nhelp: run \`phax plans lint ${opts.planMdPath}\``,
          path: opts.planMdPath,
        }),
      );
    }

    // A missing or doubled gate-profile declaration is refused before the
    // cache and any model call: phax reads the declaration itself, and the
    // model never guesses a profile.
    const gateProfile = readPlanGateProfile(planMd);
    if (Result.isFailure(gateProfile)) {
      return yield* Effect.fail(
        new PlanValidationError({
          message: `${opts.planMdPath}: ${gateProfile.failure.message}\nhelp: run \`phax plans lint ${opts.planMdPath}\``,
          path: opts.planMdPath,
        }),
      );
    }

    // A path with no canonical form is refused before the cache and any model call.
    const unplannable = readPlanUnplannablePaths(planMd)[0];
    if (unplannable !== undefined) {
      return yield* Effect.fail(
        new PlanValidationError({
          message: `${opts.planMdPath}: ${unplannable.message}\nhelp: run \`phax plans lint ${opts.planMdPath}\``,
          path: opts.planMdPath,
        }),
      );
    }

    // Attempt deterministic extraction first: pure, instant, no cache access.
    const deterministicResult = extractPlanDeterministic(planMd);
    if (Result.isSuccess(deterministicResult)) {
      const finalized = finalizeExtractedPlan(deterministicResult.success, planMd);
      if (Result.isFailure(finalized)) {
        return yield* Effect.fail(finalized.failure);
      }
      const { plan, warnings, detectedAnchors } = finalized.success;
      return { plan, warnings, detectedAnchors, fromCache: false };
    }

    // Deterministic parse failed; record the reason so it surfaces as a warning.
    const fallbackWarning = `Deterministic extraction failed (${deterministicResult.failure.message}); fell back to LLM.`;

    const key = planCacheKey(planMd, opts.model, opts.effort);

    if (!opts.refresh) {
      const cached = yield* readCacheEntry(opts.stateRoot, key);
      if (Option.isSome(cached)) {
        const finalized = finalizeExtractedPlan(cached.value, planMd);
        if (Result.isFailure(finalized)) {
          return yield* Effect.fail(finalized.failure);
        }
        const { plan, warnings, detectedAnchors } = finalized.success;
        return { plan, warnings: [...warnings, fallbackWarning], detectedAnchors, fromCache: true };
      }
    }

    if (opts.noExtract) {
      return yield* Effect.fail(
        new PlanValidationError({
          message: `\`${opts.planMdPath}\` has no cached extraction\nhelp: drop \`--no-extract\` to extract it`,
          path: opts.planMdPath,
        }),
      );
    }

    const extracted = yield* extractPlanLlm(planMd, { model: opts.model, effort: opts.effort });

    yield* writeCacheEntry(opts.stateRoot, key, {
      planMdSha256: planMdSha256(planMd),
      model: opts.model,
      effort: opts.effort,
      extractorVersion: EXTRACTOR_VERSION,
      extractedAt: opts.nowIso,
      extracted,
    });

    const finalized = finalizeExtractedPlan(extracted, planMd);
    if (Result.isFailure(finalized)) {
      return yield* Effect.fail(finalized.failure);
    }

    const { plan, warnings, detectedAnchors } = finalized.success;
    return { plan, warnings: [...warnings, fallbackWarning], detectedAnchors, fromCache: false };
  });
}
