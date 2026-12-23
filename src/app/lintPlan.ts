import { join } from "node:path";
import { Effect, Result } from "effect";
import { FileSystem, type FsError } from "../ports/fs.js";
import type { ArtifactValidationError, ConfigValidationError } from "../domain/errors.js";
import type { UsableHome } from "./phaxHome.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import { Shell } from "../ports/shell.js";
import type { Git, GitError } from "../ports/git.js";
import { resolveCodeLink } from "./codeLink.js";
import { classifyArtifactPath, validateArtifact } from "../domain/artifact/document.js";
import { readSourceSpec } from "../domain/artifact/lineage.js";
import { parseArtifactName } from "../domain/artifact/name.js";
import { readPlanDeterministic, readPlanTestStrategies } from "../domain/plan/parsePlanMarkdown.js";
import { finalizeExtractedPlan } from "../domain/plan/finalize.js";
import { planNestingRefusal } from "../domain/plan/planTree.js";
import {
  advisoryFindings,
  auditorFailureFinding,
  commandFindings,
  filePlanFindings,
  lineageFindings,
  modelFindings,
  instructionCommandFindings,
  plannedPaths,
  protectedPlannedFindings,
  reasonLabelFindings,
  sequenceGapFindings,
  structureFindings,
  testLineDepartureFindings,
  undefinedGateProfileFinding,
  unlocatableFindings,
  type LintFinding,
} from "../domain/plan/lint.js";
import { interactiveFindings } from "../domain/plan/interactiveCheck.js";
import { acceptanceFindings } from "../domain/plan/acceptanceCheck.js";
import { testLineFindings } from "../domain/plan/testLineCheck.js";
import { readSourceSpecCriteria } from "./sourceSpecCriteria.js";
import { readPhaseHeaders } from "../domain/plan/phaseHeader.js";
import { makePlanAuditRequest } from "../domain/plan/projection.js";
import { assignmentBoundFindings } from "./assignmentBounds.js";
import { queryPlanAuditor } from "./planAuditor.js";
import { resolveGateProfileById, undefinedGateProfileMessage } from "../domain/gate/gateProfile.js";
import { stepCommandStrings } from "../domain/gate/stepCommand.js";
import { loadModelRouting, loadProviderConfig } from "./loadRouting.js";
import { phaxHomeFile } from "../domain/phaxHome.js";
import { readInstructionCommandSpans } from "../domain/plan/instructionCommands.js";
import { effectiveProtectedList } from "../domain/security/protectedPaths.js";

export interface LintReport {
  /** The plan path as the caller wants it reported — `LintPlanOptions.reportPath`. */
  readonly plan: string;
  readonly findings: readonly LintFinding[];
}

export interface LintPlanOptions {
  /** Absolute path the plan is read from. */
  readonly planMdPath: string;
  /**
   * The path the report names. The CLI absolutizes `planMdPath` against the
   * invocation directory, so it passes the argument as typed here — a reader
   * should see the path they wrote, not a resolved one.
   */
  readonly reportPath: string;
  /**
   * The plan's path relative to `config.repoRoot`, POSIX-separated. Decides
   * whether the plan is a repo-tracked artifact (under `docs/plans/`) that must
   * pass artifact validation and mirror its source spec's slug; a loose
   * `plan.md` anywhere else skips both.
   */
  readonly repoRelPath: string;
  readonly config: ResolvedConfig;
  /** The command's phax home: the routing table and provider catalog the models are checked
   *  against are read from it. */
  readonly home: UsableHome;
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

/**
 * Read-only, model-free plan lint (spec 33 §5.1, §5.3): reads the plan, runs
 * the structure, file-plan, required-commands and model checks, and returns
 * the findings. The requirement set is `FileSystem` plus `Shell` for the
 * registered plan auditor and the architecture provider that resolves part
 * bounds — still no `Backend`, so this use case cannot fall
 * back to the extraction model by construction. Advisory findings are the one
 * check that reports on an external provider, and they are warnings by
 * construction: an auditor failure is a finding, never an effect error.
 *
 * An unreadable plan or an unusable global config is the effect's error, never
 * a finding: findings describe the plan, not the environment.
 *
 * A repo-tracked plan (under `docs/plans/`) is first validated like any
 * artifact — name grammar, frontmatter, status/location — and a failure is the
 * effect's `ArtifactValidationError`, not a finding; its slug is then compared
 * to its source spec's. A loose `plan.md` elsewhere skips both.
 */
export function lintPlan(
  opts: LintPlanOptions,
): Effect.Effect<
  LintReport,
  FsError | GitError | ConfigValidationError | ArtifactValidationError,
  FileSystem | Shell | Git
> {
  const { planMdPath, reportPath, repoRelPath, config, home } = opts;
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const planMd = yield* fs.readText(planMdPath);

    // A plan nested over the limit gets one structure error and no other
    // check: every other check reads the parsed plan. A repo-tracked plan is
    // still validated first, and its failure stays the effect's error.
    const nesting = planNestingRefusal(planMd);
    if (nesting !== null) {
      if (classifyArtifactPath(repoRelPath) !== null) {
        const validated = validateArtifact(repoRelPath, planMd);
        if (Result.isFailure(validated)) return yield* Effect.fail(validated.failure);
      }
      return {
        plan: reportPath,
        findings: [
          { severity: "error", check: "structure", phase: null, message: nesting.message },
        ],
      };
    }

    // The numbering gap is reported even when the deterministic parse fails.
    const findings: LintFinding[] = [...structureFindings(planMd), ...sequenceGapFindings(planMd)];

    // Header lines are read from plan.md alone, so they are reported whether or
    // not the plan parses.
    const headers = readPhaseHeaders(planMd);
    findings.push(...reasonLabelFindings(headers));
    const acceptanceInput = { headers, providerConfigured: config.acceptance !== undefined };
    // Test lines too: a departure never hides the checks that need a parsed plan.
    const departures = testLineDepartureFindings(readPlanTestStrategies(planMd));

    if (classifyArtifactPath(repoRelPath) !== null) {
      const validated = validateArtifact(repoRelPath, planMd);
      if (Result.isFailure(validated)) return yield* Effect.fail(validated.failure);
      const planSlug = parseArtifactName("plan", fileNameOf(repoRelPath))?.slug;
      if (planSlug !== undefined) {
        findings.push(...lineageFindings(planSlug, sourceSpecSlug(planMd)));
      }
    }

    const extracted = readPlanDeterministic(planMd);
    if (Result.isFailure(extracted)) {
      // Every later check needs a parsed plan; the structural errors already
      // say why it could not be parsed.
      findings.push(
        ...interactiveFindings({ headers, phases: null }),
        ...acceptanceFindings({ ...acceptanceInput, phases: null }),
        ...departures,
      );
      return { plan: reportPath, findings };
    }

    const finalized = finalizeExtractedPlan(extracted.success.plan, planMd);
    if (Result.isFailure(finalized)) {
      findings.push({
        severity: "error",
        check: "structure",
        phase: null,
        message: finalized.failure.message,
      });
      findings.push(
        ...interactiveFindings({ headers, phases: null }),
        ...acceptanceFindings({ ...acceptanceInput, phases: null }),
        ...departures,
      );
      return { plan: reportPath, findings };
    }

    const { plan, warnings } = finalized.success;
    findings.push(
      ...interactiveFindings({ headers, phases: plan.phases }),
      ...acceptanceFindings({ ...acceptanceInput, phases: plan.phases }),
      ...departures,
    );
    // The rules on the kept lines, numbered by their source items.
    const criteria = yield* readSourceSpecCriteria({ planMd, repoRoot: config.repoRoot });
    const itemsOf = new Map(extracted.success.lineItems.map((l) => [l.phase, l.items]));
    const retiredHeaders = new Set(
      headers.filter((h) => h.hasOraclePhaseLine || h.hasOracleFilesLine).map((h) => h.phase),
    );
    const retiredLoops = new Set(
      extracted.success.departures
        .filter(({ departure }) => departure.kind === "retired-loop")
        .map(({ phase }) => phase),
    );
    findings.push(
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
      findings.push({ severity: "warning", check: "structure", phase: null, message: warning });
    }
    // The run preflight's locating rule; a parsed phase fails it only through a parser bug.
    findings.push(...unlocatableFindings(planMd, plan.phases));

    // Files: probe exactly the paths the plan names, against the working tree — the code
    // root's when the project links one (a refusal of the link fails the lint).
    const link = yield* resolveCodeLink(config);
    const filesRoot = link === null ? config.repoRoot : link.path;
    const existing = new Set<string>();
    for (const path of plannedPaths(plan.phases)) {
      const present = yield* fs.exists(join(filesRoot, path));
      if (present) existing.add(path);
    }
    findings.push(...filePlanFindings(plan.phases, existing));
    // The run's protected-path rule over the planned paths, the loaded phax.json included.
    findings.push(
      ...protectedPlannedFindings(
        plan.phases,
        config.protection === undefined
          ? null
          : effectiveProtectedList(config.protection, plan.run.gateProfile),
      ),
    );

    // Gate profile and commands: the declared profile, resolved by the run's rule. An
    // undefined one is a `gate-profile` error, and the commands comparison is skipped:
    // coverage cannot be judged without the profile's steps.
    const profile = resolveGateProfileById(config.raw, plan.run.gateProfile, undefined);
    if (Result.isFailure(profile)) {
      findings.push(undefinedGateProfileFinding(undefinedGateProfileMessage(profile.failure)));
    } else {
      // The same inputs `executePlan` feeds its preflight.
      const gateCommands = profile.success.flatMap((s) => stepCommandStrings(s.command));
      findings.push(
        ...commandFindings(plan.run.requiredCommands, config.security.agentCommands, gateCommands),
        ...instructionCommandFindings({
          spans: readInstructionCommandSpans(planMd),
          requiredCommands: plan.run.requiredCommands,
          configCommands: config.security.agentCommands,
          gateCommands,
        }),
      );
    }

    // Models: the catalog as the run would read it.
    const routing = yield* loadModelRouting(home);
    const providerConfig = yield* loadProviderConfig(home);
    findings.push(
      ...modelFindings(plan.phases, routing, providerConfig, phaxHomeFile(home, "providers.json")),
    );
    // The owner's bounds, or the policy default: the run preflight refuses on
    // exactly the errors among these.
    findings.push(
      ...(yield* assignmentBoundFindings({ config, phases: plan.phases, headers, providerConfig })),
    );

    // Advisory: only when a plan auditor is registered, and only once the plan
    // parsed cleanly — an unparseable plan never spawns the auditor.
    if (config.planAuditor !== undefined) {
      const audited = yield* queryPlanAuditor(
        config.planAuditor,
        makePlanAuditRequest(plan.phases),
        config.repoRoot,
      );
      findings.push(
        ...(Result.isSuccess(audited)
          ? advisoryFindings(audited.success)
          : [auditorFailureFinding(audited.failure)]),
      );
    }

    return { plan: reportPath, findings };
  });
}
