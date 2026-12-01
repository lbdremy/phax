/**
 * The shared run preflight set: every preflight that does not need the run's
 * own state (its folder, registry entry or branch).
 *
 * It answers a ClearedPlan, the proof executePlan requires: `phax run` clears
 * its plan before it names the run, so a refusal leaves nothing behind, and
 * `phax resume` clears it again from its next phase, so the inputs that can
 * change between two invocations are checked again before any branch,
 * worktree or agent work. executePlan runs no preflight itself.
 *
 * A check that needs the run's folder, registry entry or branch must be
 * declared outside this set, explicitly.
 */
import { type Brand, Effect, Result } from "effect";
import {
  AssignmentPreflightError,
  type ConfigValidationError,
  GateProfileUndefinedError,
  HoldPreflightError,
  InteractivePreflightError,
  ModelPreflightError,
  AcceptancePreflightError,
  PlanSectionsPreflightError,
  RecordsSyncRequiredError,
  SecurityPreflightError,
  type SkillEditConsentError,
  type SkillEditProtectedError,
  type UnsafeGitStateError,
} from "../domain/errors.js";
import { resolveHold, type HoldRequest } from "../domain/hold.js";
import { interactiveFindings } from "../domain/plan/interactiveCheck.js";
import { reasonLabelFindings, type LintFinding } from "../domain/plan/lint.js";
import { acceptanceFindings } from "../domain/plan/acceptanceCheck.js";
import { resolveGateProfileById, undefinedGateProfileMessage } from "../domain/gate/gateProfile.js";
import { readPhaseHeaders, type PhaseHeader } from "../domain/plan/phaseHeader.js";
import { locatePlanSections, type PlanSections } from "../domain/plan/sections.js";
import { preflightPhaseModels } from "../domain/routing/preflight.js";
import {
  applyProviderPriorityOverride,
  type NonEmptyArray,
} from "../domain/routing/priorityOverride.js";
import type { ProviderId } from "../domain/routing/types.js";
import { checkRequiredCommands } from "../domain/security/agentCommands.js";
import type { McpMode } from "../domain/security/types.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import type { Git, GitError } from "../ports/git.js";
import type { Shell } from "../ports/shell.js";
import type { ModelRouting } from "../schemas/modelRouting.js";
import type { GateStep, ResolvedConfig } from "../schemas/phaxConfig.js";
import type { PhaxPlan } from "../schemas/phaxPlan.js";
import type { ProviderConfig } from "../schemas/providerConfig.js";
import type { RunHold } from "../schemas/status.js";
import { assignmentBoundFindings } from "./assignmentBounds.js";
import { loadModelRouting, loadProviderConfig } from "./loadRouting.js";
import type { UsableHome } from "./phaxHome.js";
import { checkRecordsRunPreflight } from "./recordsSync.js";
import { skillEditConsentRefusal, skillEditProtectedRefusal } from "./skillEditConsent.js";
import { definePreflight } from "./proof.js";
import { checkCleanWorkingTree } from "./worktree.js";

export const RUN_PREFLIGHT_CHECKS = [
  "gate-profile",
  "required-commands",
  "skill-edit-consent",
  "mcp-allow",
  "records-destination",
  "phase-models",
  "phase-sections",
  "assignment-bounds",
  "acceptance-phases",
  "interactive-phases",
] as const;

export type RunPreflightCheck = (typeof RUN_PREFLIGHT_CHECKS)[number];

export interface RunPreflightInput {
  readonly plan: PhaxPlan;
  /** The plan.md the phases are located in. */
  readonly planMd: string;
  /** The path a phase-sections refusal tells the operator to lint. */
  readonly planPath: string;
  readonly config: ResolvedConfig;
  readonly gateProfileId: string;
  readonly workspaceId?: string | undefined;
  readonly namespace: string;
  readonly allowSkillEdits: boolean;
  /** Index of the first phase still to run; skill edit consent covers only those. */
  readonly startIndex: number;
  /** The command's phax home: the routing table and provider catalog are read from it. */
  readonly home: UsableHome;
  /** `--provider-priority`, applied to the routing table the home holds. */
  readonly priorityOverride?: NonEmptyArray<ProviderId> | undefined;
}

interface ClearedPlanFields {
  readonly plan: PhaxPlan;
  /** The plan.md the phases were located in. */
  readonly planMd: string;
  readonly planPath: string;
  /** Index of the first phase still to run. */
  readonly startIndex: number;
  readonly gateProfileId: string;
  readonly workspaceId: string | undefined;
  /** The gate profile's steps, resolved. */
  readonly gateSteps: readonly GateStep[];
  /** Every phase's section in plan.md, located. */
  readonly planSections: PlanSections;
  /** The routing table the phase models were checked against, override applied. */
  readonly routing: ModelRouting;
  /** The provider catalog the phase models were checked against. */
  readonly providerConfig: ProviderConfig;
}

/**
 * The proof that a plan was cleared to run from `startIndex`: the plan as the
 * shared run preflight set checked it, with what the checks resolved (the gate
 * steps, the located sections) and the routing table and provider catalog they
 * checked it against, loaded from the home. executePlan requires one, so no
 * run executes a plan that was not cleared. Minted only by runPreflights.
 */
export type ClearedPlan = ClearedPlanFields & Brand.Brand<"ClearedPlan">;

/** What each check reads: the input, with the routing and catalog loaded from its home. */
interface CheckInput extends RunPreflightInput {
  readonly routing: ModelRouting;
  readonly providerConfig: ProviderConfig;
}

export type RunPreflightRefusal =
  | UnsafeGitStateError
  | GateProfileUndefinedError
  | SecurityPreflightError
  | SkillEditConsentError
  | SkillEditProtectedError
  | RecordsSyncRequiredError
  | ModelPreflightError
  | PlanSectionsPreflightError
  | AssignmentPreflightError
  | InteractivePreflightError
  | AcceptancePreflightError;

export type RunPreflightError = RunPreflightRefusal | FsError;

export function mcpAllowlistPreflight(mcp: {
  readonly mode: McpMode;
  readonly allow: readonly string[];
}): Effect.Effect<void, SecurityPreflightError, FileSystem> {
  if (mcp.mode !== "allowlist") return Effect.void;
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const missing: string[] = [];
    for (const entry of mcp.allow) {
      const ok = yield* fs.exists(entry).pipe(Effect.catch(() => Effect.succeed(false)));
      if (!ok) missing.push(entry);
    }
    if (missing.length > 0) {
      return yield* Effect.fail(
        new SecurityPreflightError({
          message: [
            `Security preflight failed: ${missing.length} mcp.allow ${missing.length === 1 ? "entry does" : "entries do"} not resolve to a readable file.`,
            `Missing: ${missing.map((e) => `"${e}"`).join(", ")}`,
            `mcp.allow entries must be paths to MCP server config files (not server names).`,
          ].join("\n"),
          missing,
        }),
      );
    }
  });
}

function resolveGateSteps(input: CheckInput): GateSteps {
  const { config, gateProfileId, workspaceId } = input;
  return Effect.suspend(() =>
    Result.match(resolveGateProfileById(config.raw, gateProfileId, workspaceId), {
      onFailure: (u) =>
        Effect.fail(
          new GateProfileUndefinedError({
            id: u.id,
            defined: u.defined,
            message: undefinedGateProfileMessage(u),
          }),
        ),
      onSuccess: (steps) => Effect.succeed(steps),
    }),
  );
}

type GateSteps = Effect.Effect<readonly GateStep[], GateProfileUndefinedError>;

type LocatedSections = Effect.Effect<PlanSections, PlanSectionsPreflightError>;

function planSectionsRefusal(
  phases: readonly string[],
  planPath: string,
): PlanSectionsPreflightError {
  const [first] = phases;
  const missing =
    phases.length === 1
      ? `${first} has no section in plan.md (expected a "## ${first} — …" heading)`
      : `${phases.join(", ")} have no section in plan.md (expected a "## phase-NN — …" heading for each)`;
  return new PlanSectionsPreflightError({
    message: [
      `Plan preflight failed: ${missing}.`,
      `Fix the plan, then check it with \`phax plans lint ${planPath}\`.`,
    ].join("\n"),
    phases,
    planPath,
  });
}

function declarationRefusalMessage(
  kind: "Interactive" | "Acceptance",
  findings: readonly LintFinding[],
  planPath: string,
): string {
  return [
    `${kind} preflight failed: ${findings.length} error(s).`,
    ...findings.map((f) => `  ${f.phase ?? "-"}  ${f.message}`),
    `Fix the plan, then check it with \`phax plans lint ${planPath}\`.`,
  ].join("\n");
}

// The phase errors grouped under `phase-NN (model/effort):`, each without the
// `<model> / <effort>: ` its lint message opens with, then the bound errors
// one per line.
function assignmentRefusalMessage(
  errors: readonly LintFinding[],
  plan: PhaxPlan,
  planPath: string,
): string {
  const lines = [
    `Assignment preflight failed: ${errors.length} error(s) from the assignment bounds.`,
  ];
  for (const phase of plan.phases) {
    const own = errors.filter((f) => f.phase === phase.id);
    if (own.length === 0) continue;
    const taken = `${phase.model} / ${phase.effort}: `;
    lines.push(`\n  ${phase.id} (${phase.model}/${phase.effort}):`);
    for (const f of own) {
      lines.push(
        `    - ${f.message.startsWith(taken) ? f.message.slice(taken.length) : f.message}`,
      );
    }
  }
  const boundErrors = errors.filter((f) => f.phase === null);
  if (boundErrors.length > 0) lines.push("", ...boundErrors.map((f) => `  ${f.message}`));
  lines.push("", `Check the plan with \`phax plans lint ${planPath}\`.`);
  return lines.join("\n");
}

type ModelFailure = ReturnType<typeof preflightPhaseModels>["failures"][number];

// Merge each label finding into its phase's catalog failure, or add one with
// the phase's model and effort from the plan and no alternatives.
function withLabelFailures(
  failures: readonly ModelFailure[],
  plan: PhaxPlan,
  headers: readonly PhaseHeader[],
): readonly ModelFailure[] {
  const merged = failures.map((f) => ({ ...f, reasons: [...f.reasons] }));
  for (const finding of reasonLabelFindings(headers)) {
    const existing = merged.find((f) => f.phaseId === finding.phase);
    if (existing) {
      existing.reasons.push(finding.message);
      continue;
    }
    const phase = plan.phases.find((p) => p.id === finding.phase);
    if (phase === undefined) continue;
    merged.push({
      phaseId: phase.id,
      model: phase.model,
      effort: phase.effort,
      reasons: [finding.message],
      alternatives: [],
    });
  }
  return merged;
}

function locateSections(input: CheckInput): LocatedSections {
  return Effect.suspend(() =>
    Result.match(locatePlanSections(input.planMd, input.plan.phases), {
      onFailure: (phases) => Effect.fail(planSectionsRefusal(phases, input.planPath)),
      onSuccess: (sections) => Effect.succeed(sections),
    }),
  );
}

const checks = {
  "gate-profile": (_input, gateSteps) => Effect.asVoid(gateSteps),

  // Verify all plan-required commands are covered by the frozen set before any
  // git branch, worktree, or agent work begins.
  "required-commands": (input, gateSteps) =>
    Effect.gen(function* () {
      const steps = yield* gateSteps;
      const preflightResult = checkRequiredCommands({
        requiredCommands: input.plan.run.requiredCommands,
        configCommands: input.config.security.agentCommands,
        gateCommands: steps.map((s) => s.command),
      });
      if (preflightResult.missing.length > 0) {
        return yield* Effect.fail(
          new SecurityPreflightError({
            message: [
              `Security preflight failed: the plan requires ${preflightResult.missing.length} command(s) not covered by the frozen set.`,
              `Missing: ${preflightResult.missing.map((c) => `"${c}"`).join(", ")}`,
              `Add the missing commands to security.agentCommands in phax.json before running.`,
            ].join("\n"),
            missing: preflightResult.missing,
          }),
        );
      }
    }),

  // Phases still to run that declare `.claude/skills/**` files need skill edit
  // consent. Runs on resume too, so a run with no recorded consent is refused
  // instead of having its skill edits silently denied.
  // A granted skill file a protected glob matches is refused with it.
  "skill-edit-consent": (input) => {
    const remaining = input.plan.phases.slice(input.startIndex);
    const refusal =
      skillEditConsentRefusal(remaining, input.allowSkillEdits) ??
      skillEditProtectedRefusal(remaining, input.allowSkillEdits, input.config.protectedPaths);
    return refusal === undefined ? Effect.void : Effect.fail(refusal);
  },

  // Verify all mcp.allow entries resolve to readable files.
  "mcp-allow": (input) => mcpAllowlistPreflight(input.config.security.mcp),

  // A dedicated records destination with no local clone yet refuses the run
  // before any phase spawns (spec §5.7) — phax never clones on its own here,
  // so this only checks and names `phax records sync`.
  "records-destination": (input) =>
    Effect.gen(function* () {
      const recordsPreflight = yield* checkRecordsRunPreflight({
        records: input.config.records,
        stateRoot: input.config.stateRoot,
        namespace: input.namespace,
      });
      if (recordsPreflight.kind === "refused") {
        return yield* Effect.fail(
          new RecordsSyncRequiredError({
            message: recordsPreflight.message,
            path: recordsPreflight.path,
            remote: recordsPreflight.remote,
          }),
        );
      }
    }),

  // Validate every phase's model and effort against the catalog — all phases,
  // not only those still to run.
  // A renamed reason label is a plan-format finding the catalog does not
  // decide; it rides this refusal with lint's text.
  "phase-models": (input, _gateSteps, _planSections, headers) => {
    const modelPreflight = preflightPhaseModels(
      input.plan.phases,
      input.routing,
      input.providerConfig,
    );
    const failures = withLabelFailures(modelPreflight.failures, input.plan, headers);
    if (failures.length === 0) return Effect.void;
    const lines: string[] = [
      `Model preflight failed: ${failures.length} phase(s) have invalid model configuration.`,
    ];
    for (const failure of failures) {
      lines.push(`\n  ${failure.phaseId} (${failure.model}/${failure.effort}):`);
      for (const reason of failure.reasons) {
        lines.push(`    - ${reason}`);
      }
      if (failure.alternatives.length > 0) {
        lines.push(`    Alternatives:`);
        for (const alt of failure.alternatives) {
          lines.push(`      ${alt.id} (${alt.family}): ${alt.efforts.join(", ")}`);
        }
      }
    }
    return Effect.fail(
      new ModelPreflightError({
        message: lines.join("\n"),
        failures: failures.map((f) => ({
          phaseId: f.phaseId,
          model: f.model,
          effort: f.effort,
          reasons: f.reasons,
          alternatives: f.alternatives.map((a) => ({
            id: a.id,
            family: a.family,
            efforts: a.efforts,
          })),
        })),
      }),
    );
  },

  // Locate every phase's section in plan.md — all phases, not only those still
  // to run. The prompt builder reads the sections located here.
  "phase-sections": (_input, _gateSteps, planSections) => Effect.asVoid(planSections),

  // The owner's assignment bounds: exactly the errors lint reports from them.
  // The reasons are read from the plan.md the run reads; warnings are neither
  // printed nor refusing. Without bounds no provider runs and nothing refuses.
  "assignment-bounds": (input, _gateSteps, _planSections, headers) =>
    Effect.gen(function* () {
      const findings = yield* assignmentBoundFindings({
        config: input.config,
        phases: input.plan.phases,
        headers,
        providerConfig: input.providerConfig,
      });
      const errors = findings.filter((f) => f.severity === "error");
      if (errors.length === 0) return;
      return yield* Effect.fail(
        new AssignmentPreflightError({
          message: assignmentRefusalMessage(errors, input.plan, input.planPath),
          findings: errors,
          planPath: input.planPath,
        }),
      );
    }),

  // A malformed Mode line, an ill-placed interactive phase, or one that plans
  // work: exactly the `interactive` errors lint reports.
  "interactive-phases": (input, _gateSteps, _planSections, headers) => {
    const findings = interactiveFindings({ headers, phases: input.plan.phases });
    if (findings.length === 0) return Effect.void;
    return Effect.fail(
      new InteractivePreflightError({
        message: declarationRefusalMessage("Interactive", findings, input.planPath),
        findings,
        planPath: input.planPath,
      }),
    );
  },

  // The acceptance lines and pairs: exactly the errors `phax plans lint`
  // reports. Runs before the interactive check, so a plan with any
  // `acceptance` error is refused here, with every `acceptance` row.
  "acceptance-phases": (input, _gateSteps, _planSections, headers) => {
    const findings = acceptanceFindings({
      headers,
      phases: input.plan.phases,
      providerConfigured: input.config.acceptance !== undefined,
    });
    if (findings.length === 0) return Effect.void;
    return Effect.fail(
      new AcceptancePreflightError({
        message: declarationRefusalMessage("Acceptance", findings, input.planPath),
        findings,
        planPath: input.planPath,
      }),
    );
  },
} satisfies Record<
  RunPreflightCheck,
  (
    input: CheckInput,
    gateSteps: GateSteps,
    planSections: LocatedSections,
    headers: readonly PhaseHeader[],
  ) => Effect.Effect<void, RunPreflightError, FileSystem | Shell>
>;

/**
 * Clear a plan to run from `startIndex`. First loads the routing table and the
 * provider catalog from the home (a file that does not load fails with the
 * loader's ConfigValidationError, before any check) and applies the priority
 * override; then runs every check in RUN_PREFLIGHT_CHECKS order, stopping at
 * the first refusal. Reads only through the FileSystem port, runs only the
 * architecture provider (through the Shell port, when a part bound is
 * declared), and writes nothing. On success yields the ClearedPlan: the only
 * way to one.
 */
export const runPreflights = definePreflight<ClearedPlan>()(
  (
    input: RunPreflightInput,
  ): Effect.Effect<
    ClearedPlanFields,
    RunPreflightError | ConfigValidationError,
    FileSystem | Shell
  > =>
    Effect.gen(function* () {
      const loaded = yield* Effect.all({
        routing: loadModelRouting(input.home),
        providerConfig: loadProviderConfig(input.home),
      });
      const routing =
        input.priorityOverride === undefined
          ? loaded.routing
          : applyProviderPriorityOverride(loaded.routing, input.priorityOverride);
      const checked: CheckInput = { ...input, routing, providerConfig: loaded.providerConfig };

      // Each resolved once, by the first check that needs it, and shared with the rest.
      const gateSteps = yield* Effect.cached(resolveGateSteps(checked));
      const planSections = yield* Effect.cached(locateSections(checked));
      const headers = readPhaseHeaders(input.planMd);
      for (const id of RUN_PREFLIGHT_CHECKS) {
        yield* checks[id](checked, gateSteps, planSections, headers);
      }
      return {
        plan: input.plan,
        planMd: input.planMd,
        planPath: input.planPath,
        startIndex: input.startIndex,
        gateProfileId: input.gateProfileId,
        workspaceId: input.workspaceId,
        gateSteps: yield* gateSteps,
        planSections: yield* planSections,
        routing,
        providerConfig: loaded.providerConfig,
      };
    }),
);

/**
 * Every step `phax run` takes before it names a fresh run: the routing config
 * load, the shared set and the read-only clean-tree check. Phase 3's guard
 * table is keyed by this type.
 */
export type FreshRunPreflightStep = "routing-config" | RunPreflightCheck | "hold" | "clean-tree";

export interface FreshRunPreflightInput {
  readonly plan: PhaxPlan;
  /** The plan.md the phases are located in. */
  readonly planMd: string;
  /** The path a phase-sections refusal tells the operator to lint. */
  readonly planPath: string;
  readonly config: ResolvedConfig;
  readonly gateProfileId: string;
  readonly workspaceId?: string | undefined;
  readonly namespace: string;
  readonly allowSkillEdits: boolean;
  readonly allowDirty: boolean;
  /** What `--hold` asked for; resolved after the shared set, not part of it. */
  readonly hold: HoldRequest;
  readonly priorityOverride?: NonEmptyArray<ProviderId> | undefined;
  /** The command's phax home: the routing table and provider catalog are read from it. */
  readonly home: UsableHome;
}

/**
 * Clear a fresh `phax run` to be named, or fail with its first refusal. The
 * order reproduces today's first refusal: skill edit consent over every phase,
 * the shared run preflight set from phase 0 (the routing config load, then its
 * checks), the hold, then the clean-tree check. Writes nothing. On success
 * yields the plan cleared from its first phase, which executePlan requires,
 * beside the resolved hold.
 */
export function freshRunPreflight(input: FreshRunPreflightInput): Effect.Effect<
  {
    readonly cleared: ClearedPlan;
    readonly hold: RunHold;
  },
  HoldPreflightError | RunPreflightError | ConfigValidationError | GitError,
  FileSystem | Git | Shell
> {
  return Effect.gen(function* () {
    const refusal = skillEditConsentRefusal(input.plan.phases, input.allowSkillEdits);
    if (refusal !== undefined) return yield* Effect.fail(refusal);
    const protectedRefusal = skillEditProtectedRefusal(
      input.plan.phases,
      input.allowSkillEdits,
      input.config.protectedPaths,
    );
    if (protectedRefusal !== undefined) return yield* Effect.fail(protectedRefusal);

    const cleared = yield* runPreflights({
      plan: input.plan,
      planMd: input.planMd,
      planPath: input.planPath,
      config: input.config,
      gateProfileId: input.gateProfileId,
      workspaceId: input.workspaceId,
      namespace: input.namespace,
      allowSkillEdits: input.allowSkillEdits,
      startIndex: 0,
      home: input.home,
      priorityOverride: input.priorityOverride,
    });

    const resolved = resolveHold(input.hold, input.plan.phases);
    if (resolved.hold === null) {
      const { findings } = resolved;
      return yield* Effect.fail(
        new HoldPreflightError({
          message: [
            `Hold preflight failed: ${findings.length} error(s).`,
            ...findings.map((f) => `  ${f.phase ?? "-"}  ${f.message}`),
          ].join("\n"),
          findings,
        }),
      );
    }

    yield* checkCleanWorkingTree(input.config.repoRoot, input.allowDirty);

    return { cleared, hold: resolved.hold };
  });
}
