// `phax plans estimate`'s use case. The plan is read by the deterministic
// parser `phax plans lint` uses, through FileSystem alone, so no model ever
// reads it. Each phase is routed as `phax run` routes it, through the shared
// `securityFilterFor`. The history comes from this machine's cost ledgers and
// git; the windows from one Claude Code probe that never sees the plan, or,
// without the probe, from the ledgers' last rate-limit sample with no Backend
// call at all. No Claude Code credential is read on any path.
import { Effect, Result } from "effect";
import { join } from "node:path";
import { classifyArtifactPath, validateArtifact } from "../domain/artifact/document.js";
import type { ArtifactStatus } from "../domain/artifact/status.js";
import {
  estimatePlan,
  type ComplianceInput,
  type EstimateReport,
  type PlanPhaseInput,
  type WindowsReading,
} from "../domain/cost/estimate.js";
import { lastObservedWindows } from "../domain/cost/history.js";
import { planLintStep } from "../domain/nextSteps/artifactSteps.js";
import {
  helpWith,
  PlanUnparseableError,
  withProblemText,
  type ArtifactValidationError,
  type ConfigValidationError,
  type RegistryCorruptionError,
} from "../domain/errors.js";
import { finalizeDisplayedPlan } from "../domain/plan/finalize.js";
import { readPlanForDisplay } from "../domain/plan/parsePlanMarkdown.js";
import { resolveModel } from "../domain/routing/resolve.js";
import type { RoutingRefusal } from "../domain/routing/types.js";
import { securityFilterFor } from "../domain/security/capabilities.js";
import { resolveSecurityPolicy } from "../domain/security/resolvePolicy.js";
import type { Backend } from "../ports/backend.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import type { Git } from "../ports/git.js";
import type { Lock } from "../ports/lock.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import type { PhaxPlanPhase } from "../schemas/phaxPlan.js";
import { backfillCostLedgers } from "./costBackfill.js";
import { readEstimateHistory, type SkippedHistory } from "./estimateHistory.js";
import { loadModelRouting, loadProviderConfig } from "./loadRouting.js";
import type { UsableHome } from "./phaxHome.js";
import { probeWindows } from "./probeWindows.js";

export interface EstimatePlanOptions {
  /** Absolute path the plan is read from. */
  readonly planMdPath: string;
  /**
   * The plan's path relative to `config.repoRoot`, POSIX-separated. A plan
   * under `docs/plans/` must pass artifact validation first.
   */
  readonly repoRelPath: string;
  readonly config: ResolvedConfig;
}

/** A plan phase as the plan asks for it, with its planned files sized in the working tree. */
export interface SizedPlanPhase {
  readonly phase: PhaxPlanPhase;
  readonly editBytes: number;
  readonly optionalBytes: number;
  readonly createCount: number;
}

export type EstimatePlanError =
  | FsError
  | ConfigValidationError
  | ArtifactValidationError
  | RegistryCorruptionError
  | PlanUnparseableError;

function sizeOf(
  repoRoot: string,
  paths: readonly string[],
): Effect.Effect<number, FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    let total = 0;
    // Only regular files count, as git blobs do for history: a directory, or
    // a path absent from the working tree, measures 0.
    for (const path of paths) total += yield* fs.fileSize(join(repoRoot, path));
    return total;
  });
}

/**
 * Reads the plan model-free, validating it first when it is an artifact under
 * `docs/plans/`, and sizes each phase's planned files in the working tree.
 * Requires FileSystem only: no Backend can reach the plan.
 */
export function readEstimatePlan(
  opts: EstimatePlanOptions,
): Effect.Effect<
  readonly SizedPlanPhase[],
  FsError | ArtifactValidationError | PlanUnparseableError,
  FileSystem
> {
  return readPlanWithStatus(opts).pipe(Effect.map(({ phases }) => phases));
}

/** `readEstimatePlan`'s phases, with the lifecycle status of a plan that is an artifact. */
function readPlanWithStatus(
  opts: EstimatePlanOptions,
): Effect.Effect<
  { readonly phases: readonly SizedPlanPhase[]; readonly status: ArtifactStatus | null },
  FsError | ArtifactValidationError | PlanUnparseableError,
  FileSystem
> {
  const { planMdPath, repoRelPath, config } = opts;
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const planMd = yield* fs.readText(planMdPath);

    let status: ArtifactStatus | null = null;
    if (classifyArtifactPath(repoRelPath) !== null) {
      const validated = validateArtifact(repoRelPath, planMd);
      if (Result.isFailure(validated)) return yield* Effect.fail(validated.failure);
      status = validated.success.status;
    }

    const unparseable = (reason: string) => {
      const problem = `\`${repoRelPath}\` cannot be parsed: ${reason}`;
      const help = helpWith(
        "run ",
        planLintStep(repoRelPath, "Read every finding of the plan."),
        " for every finding",
      );
      return withProblemText(
        new PlanUnparseableError({ path: repoRelPath, message: `${problem}\n${help}` }),
        problem,
      );
    };
    // A departing test line is left out and never blocks the estimate, and the
    // gate profile is not read: a plan written before `## Gate profile` is sized.
    const extracted = readPlanForDisplay(planMd);
    if (Result.isFailure(extracted))
      return yield* Effect.fail(unparseable(extracted.failure.message));
    const finalized = finalizeDisplayedPlan(extracted.success.plan, planMd);
    if (Result.isFailure(finalized))
      return yield* Effect.fail(unparseable(finalized.failure.message));

    const phases: SizedPlanPhase[] = [];
    for (const phase of finalized.success.plan.phases) {
      phases.push({
        phase,
        editBytes: yield* sizeOf(config.repoRoot, phase.plannedFilesToEdit),
        optionalBytes: yield* sizeOf(config.repoRoot, phase.optionalFilesToEdit),
        createCount: phase.plannedFilesToCreate.length,
      });
    }
    return { phases, status };
  });
}

/** The report, how many cost ledgers the estimate backfilled first and whether that backfill
 *  failed, and the plan's lifecycle status (null for a plan that is no artifact). */
export interface EstimatePlanResult {
  readonly report: EstimateReport;
  readonly backfilledLedgers: number;
  readonly backfillFailed: boolean;
  readonly planStatus: ArtifactStatus | null;
}

/**
 * The plan's `EstimateReport`. Every kept run with no cost ledger first gets
 * one, as `phax cost backfill` writes it: the estimate is the ledgers' only
 * reader, so a person never has to run the backfill by hand. A backfill that
 * fails becomes a warning, never a failed estimate. With `probe`, the windows
 * come from one Claude Code probe; without it, from the ledgers' last
 * rate-limit sample, and no Backend method is called. Skipped history files
 * become warnings, named by path and reason. The routing table and the provider catalog are read
 * from `home`.
 */
export function estimatePlanCost(
  opts: EstimatePlanOptions & {
    readonly nowIso: string;
    readonly probe: boolean;
    readonly home: UsableHome;
  },
): Effect.Effect<EstimatePlanResult, EstimatePlanError, FileSystem | Git | Backend | Lock> {
  const { config, nowIso, home } = opts;
  return Effect.gen(function* () {
    const { phases: planned, status: planStatus } = yield* readPlanWithStatus(opts);

    const routing = yield* loadModelRouting(home);
    const providerConfig = yield* loadProviderConfig(home);
    const filter = securityFilterFor(
      resolveSecurityPolicy({
        mode: config.security.profile,
        worktreePath: config.repoRoot,
        config: config.security,
      }),
    );
    // A phase routing refuses cannot run, so it is not priced: it is left out
    // of the phases and named in a warning with the refusal's headline.
    const refusedWarnings: string[] = [];
    const phases: PlanPhaseInput[] = [];
    for (const { phase, editBytes, optionalBytes, createCount } of planned) {
      const outcome = resolveModel(
        { model: phase.model, effort: phase.effort },
        routing,
        providerConfig,
        filter,
      );
      if (outcome.kind === "refused") {
        refusedWarnings.push(`${phase.id} is not estimated: ${refusalHeadline(outcome.refusal)}`);
        continue;
      }
      phases.push({
        id: phase.id,
        provider: outcome.resolution.selected.provider,
        model: outcome.resolution.selected.concreteModel,
        effort: phase.effort,
        mode: phase.mode,
        editBytes,
        optionalBytes,
        createCount,
      });
    }

    // Routed as `executePlan` routes the review once the run's phases are done;
    // a refused review starts no session there, so it costs nothing here.
    const complianceOutcome = config.complianceReview.enabled
      ? resolveModel(
          { model: config.complianceReview.model, effort: config.complianceReview.effort },
          routing,
          providerConfig,
          filter,
        )
      : undefined;
    if (complianceOutcome?.kind === "refused") {
      refusedWarnings.push(
        `the compliance review would not run: ${refusalHeadline(complianceOutcome.refusal)}`,
      );
    }
    const compliance: ComplianceInput =
      complianceOutcome === undefined || complianceOutcome.kind === "refused"
        ? { kind: "disabled" }
        : complianceOutcome.resolution.selected.provider === "claude-code"
          ? { kind: "claude-code" }
          : { kind: "other-provider" };

    const backfill = yield* backfillCostLedgers({ stateRoot: config.stateRoot }).pipe(
      Effect.map((result) => ({ written: result.written.length, failure: null })),
      Effect.catchTag("FsError", (error) => Effect.succeed({ written: 0, failure: error.message })),
    );

    const history = yield* readEstimateHistory({
      stateRoot: config.stateRoot,
      repoRoot: config.repoRoot,
      namespace: config.namespace,
    });

    const nowMs = Date.parse(nowIso);
    const windows: WindowsReading = opts.probe
      ? yield* probeWindows(nowIso)
      : lastObservedWindows(history.ledgers, nowMs);

    const report = estimatePlan({
      phases,
      ledgers: history.ledgers,
      sizedRuns: history.sizedRuns,
      unledgeredRuns: history.unledgeredRuns,
      compliance,
      windows,
      nowMs,
    });
    const warnings = [
      ...refusedWarnings,
      ...report.warnings,
      ...(backfill.failure === null ? [] : [`the cost backfill failed (${backfill.failure})`]),
      ...skippedWarnings(history.skipped),
    ];
    return {
      report: { ...report, warnings },
      backfilledLedgers: backfill.written,
      backfillFailed: backfill.failure !== null,
      planStatus,
    };
  });
}

/**
 * `<model> @ <effort> cannot run: no enabled provider serves it (<provider>, … disabled)`, or, for
 * an uncatalogued Mistral id, `<model> @ <effort> cannot run: not in the model catalog (catalogued
 * Mistral ids: …)`.
 */
function refusalHeadline(refusal: RoutingRefusal): string {
  const { model, effort } = refusal.requested;
  if (refusal.cause === "uncatalogued") {
    return `${model} @ ${effort} cannot run: not in the model catalog (catalogued Mistral ids: ${refusal.cataloguedMistralIds.join(", ")})`;
  }
  const disabled = refusal.blocked.map((blocked) => blocked.provider).join(", ");
  return `${model} @ ${effort} cannot run: no enabled provider serves it${disabled === "" ? "" : ` (${disabled} disabled)`}`;
}

const SKIPPED_PATHS_SHOWN = 3;

/**
 * One warning per reason, naming its first paths: old runs whose
 * phax-plan.json predates the current format would otherwise print a line
 * each on every estimate.
 */
function skippedWarnings(skipped: readonly SkippedHistory[]): string[] {
  const byReason = new Map<string, string[]>();
  for (const { path, reason } of skipped) {
    const paths = byReason.get(reason);
    if (paths === undefined) byReason.set(reason, [path]);
    else paths.push(path);
  }
  return [...byReason].map(([reason, paths]) => {
    if (paths.length === 1) return `${paths[0]}: ${reason}`;
    const shown = paths.slice(0, SKIPPED_PATHS_SHOWN).join(", ");
    const more = paths.length - SKIPPED_PATHS_SHOWN;
    return `${paths.length} files: ${reason} — ${shown}${more > 0 ? ` and ${more} more` : ""}`;
  });
}
