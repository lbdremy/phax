import { join } from "node:path";
import { Effect, Result } from "effect";
import { FileSystem, type FsError } from "../ports/fs.js";
import type { ArtifactValidationError, ConfigValidationError } from "../domain/errors.js";
import type { UsableHome } from "./phaxHome.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import { Shell } from "../ports/shell.js";
import type { Git, GitError } from "../ports/git.js";
import { resolveCodeLink } from "./codeLink.js";
import {
  advisoryFindings,
  auditorFailureFinding,
  commandFindings,
  filePlanFindings,
  modelFindings,
  instructionCommandFindings,
  plannedPaths,
  protectedPlannedFindings,
  reasonLabelFindings,
  undefinedGateProfileFinding,
  type LintFinding,
} from "../domain/plan/lint.js";
import { acceptanceProviderFindings } from "../domain/plan/acceptanceCheck.js";
import { makePlanAuditRequest } from "../domain/plan/projection.js";
import { assignmentBoundFindings } from "./assignmentBounds.js";
import { queryPlanAuditor } from "./planAuditor.js";
import { planIntrinsicLint } from "./planIntrinsicLint.js";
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
 * The findings that read only the plan and its source spec come from
 * `planIntrinsicLint`, which approval also runs. A repo-tracked plan (under
 * `docs/plans/`) is validated there like any artifact — name grammar,
 * frontmatter, status/location — and a failure is the effect's
 * `ArtifactValidationError`, not a finding; its slug is then compared to its
 * source spec's. A loose `plan.md` elsewhere skips both.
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

    const intrinsic = yield* planIntrinsicLint({ planMd, repoRelPath, repoRoot: config.repoRoot });
    const { headers } = intrinsic;
    // A plan nested over the limit gets the one structure error and no other check.
    if (headers === null) return { plan: reportPath, findings: intrinsic.findings };

    // The acceptance-provider rows read the config, so they are not intrinsic. They
    // follow the plan's own acceptance rows, as the run preflight lists them.
    const findings: LintFinding[] = [
      ...intrinsic.upToAcceptance,
      ...acceptanceProviderFindings({
        headers,
        providerConfigured: config.acceptance !== undefined,
      }),
      ...intrinsic.afterAcceptance,
      // Header lines are read from plan.md alone, so they are reported whether or
      // not the plan parses.
      ...reasonLabelFindings(headers),
    ];

    // Every later check needs a parsed plan; the structural errors already say
    // why it could not be parsed.
    const { plan } = intrinsic;
    if (plan === null) return { plan: reportPath, findings };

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
