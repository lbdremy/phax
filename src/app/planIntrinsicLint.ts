import { Effect, Result } from "effect";
import { FileSystem } from "../ports/fs.js";
import type { ArtifactValidationError } from "../domain/errors.js";
import type { PhaxPlan } from "../schemas/phaxPlan.js";
import { classifyArtifactPath, validateArtifact } from "../domain/artifact/document.js";
import { readSourceSpec } from "../domain/artifact/lineage.js";
import { parseArtifactName } from "../domain/artifact/name.js";
import { readPlanDeterministic, readPlanTestStrategies } from "../domain/plan/parsePlanMarkdown.js";
import { finalizeExtractedPlan } from "../domain/plan/finalize.js";
import { planNestingRefusal } from "../domain/plan/planTree.js";
import {
  lineageFindings,
  sequenceGapFindings,
  structureFindings,
  testLineDepartureFindings,
  unlocatableFindings,
  type LintFinding,
} from "../domain/plan/lint.js";
import { interactiveFindings } from "../domain/plan/interactiveCheck.js";
import { acceptanceFindings } from "../domain/plan/acceptanceCheck.js";
import { testLineFindings } from "../domain/plan/testLineCheck.js";
import { renderLintFindingRow } from "../domain/plan/lintRender.js";
import { readPhaseHeaders, type PhaseHeader } from "../domain/plan/phaseHeader.js";
import { readSourceSpecCriteria } from "./sourceSpecCriteria.js";

export interface PlanIntrinsicLintOptions {
  /** The plan's text, as the caller read it. */
  readonly planMd: string;
  /**
   * The plan's path relative to `repoRoot`, POSIX-separated. A plan under
   * `docs/plans/` is validated as an artifact and its slug is compared to its
   * source spec's. A loose `plan.md` anywhere else skips both.
   */
  readonly repoRelPath: string;
  /** The repository the source spec's criteria are read from. */
  readonly repoRoot: string;
}

/**
 * What the plan-intrinsic checks found, and what the rest of the lint needs.
 * The findings come in two runs, because the lint's report puts the
 * acceptance-provider rows, which read the config, between them.
 */
export interface PlanIntrinsicLint {
  /** Every plan-intrinsic finding, in the lint report's order. */
  readonly findings: readonly LintFinding[];
  /** The findings up to the last `acceptance` row: structure, sequence gaps,
   *  slug lineage, interactive and acceptance. */
  readonly upToAcceptance: readonly LintFinding[];
  /** The findings after it: test-line departures and rules, extraction
   *  warnings and unlocatable sections. */
  readonly afterAcceptance: readonly LintFinding[];
  /** The phase header lines, or null when the plan is nested over the limit and
   *  no other check read it. */
  readonly headers: readonly PhaseHeader[] | null;
  /** The parsed plan, or null when it did not parse. */
  readonly plan: PhaxPlan | null;
}

function fileNameOf(repoRelPath: string): string {
  return repoRelPath.slice(repoRelPath.lastIndexOf("/") + 1);
}

/** The slug of the plan's declared source spec, or null when there is none to compare. */
function sourceSpecSlug(planMd: string): string | null {
  const declaration = readSourceSpec(planMd);
  if (declaration === null || declaration.kind === "none") return null;
  if (classifyArtifactPath(declaration.path)?.kind !== "spec") return null;
  return parseArtifactName("spec", fileNameOf(declaration.path))?.slug ?? null;
}

function result(
  upToAcceptance: readonly LintFinding[],
  afterAcceptance: readonly LintFinding[],
  headers: readonly PhaseHeader[] | null,
  plan: PhaxPlan | null,
): PlanIntrinsicLint {
  return {
    findings: [...upToAcceptance, ...afterAcceptance],
    upToAcceptance,
    afterAcceptance,
    headers,
    plan,
  };
}

/**
 * The lint findings that read only the plan and its source spec: every
 * finding of the structure, tests, interactive and acceptance checks except
 * the acceptance-provider row, which reads the config. `phax plans lint` and
 * `phax artifact approve` both take them from here, so the two never disagree
 * on what is wrong with a plan.
 *
 * It reads the plan text it is given and the source spec's criteria, and
 * nothing else: never phax.json, the phax home or the working tree, and it
 * never spawns the plan auditor. A repo-tracked plan that fails artifact
 * validation is the effect's `ArtifactValidationError`, not a finding.
 */
export function planIntrinsicLint(
  opts: PlanIntrinsicLintOptions,
): Effect.Effect<PlanIntrinsicLint, ArtifactValidationError, FileSystem> {
  const { planMd, repoRelPath, repoRoot } = opts;
  return Effect.gen(function* () {
    const tracked = classifyArtifactPath(repoRelPath) !== null;

    // A plan nested over the limit gets one structure error and no other
    // check: every other check reads the parsed plan. A repo-tracked plan is
    // still validated first, and its failure stays the effect's error.
    const nesting = planNestingRefusal(planMd);
    if (nesting !== null) {
      if (tracked) {
        const validated = validateArtifact(repoRelPath, planMd);
        if (Result.isFailure(validated)) return yield* Effect.fail(validated.failure);
      }
      return result(
        [{ severity: "error", check: "structure", phase: null, message: nesting.message }],
        [],
        null,
        null,
      );
    }

    // The numbering gap is reported even when the deterministic parse fails.
    const head: LintFinding[] = [...structureFindings(planMd), ...sequenceGapFindings(planMd)];

    // Header lines are read from plan.md alone, so they are checked whether or
    // not the plan parses. Test lines too: a departure never hides the checks
    // that need a parsed plan.
    const headers = readPhaseHeaders(planMd);
    const departures = testLineDepartureFindings(readPlanTestStrategies(planMd));

    if (tracked) {
      const validated = validateArtifact(repoRelPath, planMd);
      if (Result.isFailure(validated)) return yield* Effect.fail(validated.failure);
      const planSlug = parseArtifactName("plan", fileNameOf(repoRelPath))?.slug;
      if (planSlug !== undefined) {
        head.push(...lineageFindings(planSlug, sourceSpecSlug(planMd)));
      }
    }

    const extracted = readPlanDeterministic(planMd);
    if (Result.isFailure(extracted)) {
      // Every later check needs a parsed plan; the structural errors already
      // say why it could not be parsed.
      head.push(
        ...interactiveFindings({ headers, phases: null }),
        ...acceptanceFindings({ headers, phases: null }),
      );
      return result(head, departures, headers, null);
    }

    const finalized = finalizeExtractedPlan(extracted.success.plan, planMd);
    if (Result.isFailure(finalized)) {
      head.push(
        { severity: "error", check: "structure", phase: null, message: finalized.failure.message },
        ...interactiveFindings({ headers, phases: null }),
        ...acceptanceFindings({ headers, phases: null }),
      );
      return result(head, departures, headers, null);
    }

    const { plan, warnings } = finalized.success;
    head.push(
      ...interactiveFindings({ headers, phases: plan.phases }),
      ...acceptanceFindings({ headers, phases: plan.phases }),
    );

    const tail: LintFinding[] = [...departures];
    // The rules on the kept lines, numbered by their source items.
    const criteria = yield* readSourceSpecCriteria({ planMd, repoRoot });
    const itemsOf = new Map(extracted.success.lineItems.map((l) => [l.phase, l.items]));
    const retiredHeaders = new Set(
      headers.filter((h) => h.hasOraclePhaseLine || h.hasOracleFilesLine).map((h) => h.phase),
    );
    const retiredLoops = new Set(
      extracted.success.departures
        .filter(({ departure }) => departure.kind === "retired-loop")
        .map(({ phase }) => phase),
    );
    tail.push(
      ...testLineFindings({
        phases: plan.phases.map((phase) => ({
          id: phase.id,
          acceptance: phase.acceptance,
          retiredHeader: retiredHeaders.has(phase.id),
          retiredLoop: retiredLoops.has(phase.id),
          lines: phase.testLines.map((line, i) => ({
            item: itemsOf.get(phase.id)?.[i] ?? i + 1,
            loop: line.loop,
            criterion: line.criterion,
          })),
        })),
        criteria,
      }),
    );
    for (const warning of warnings) {
      tail.push({ severity: "warning", check: "structure", phase: null, message: warning });
    }
    // The run preflight's locating rule; a parsed phase fails it only through a parser bug.
    tail.push(...unlocatableFindings(planMd, plan.phases));

    return result(head, tail, headers, plan);
  });
}

/**
 * Why approval refused a plan: the count of the lint's errors in it, each
 * error's lint report row indented by two spaces, and the lint to rerun.
 */
export function planLintRefusalMessage(path: string, errors: readonly LintFinding[]): string {
  const count = `${errors.length} error${errors.length === 1 ? "" : "s"}`;
  return [
    `${path} is not approved, because \`phax plans lint\` reports ${count} in it`,
    ...errors.map((finding) => `  ${renderLintFindingRow(finding)}`),
    `help: fix the plan, check it with \`phax plans lint ${path}\`, then approve it again`,
  ].join("\n");
}

/** The errors among the plan-intrinsic findings: what refuses an approval. */
export function planIntrinsicErrors(lint: PlanIntrinsicLint): readonly LintFinding[] {
  return lint.findings.filter((finding) => finding.severity === "error");
}
