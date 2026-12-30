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
import { Effect, type Layer, Result, absurd } from "effect";
import { classifyArtifactPath } from "../domain/artifact/document.js";
import { decodeShortName, type ShortName } from "../domain/branded.js";
import {
  AssignmentPreflightError,
  type ConfigValidationError,
  FinishUndefinedError,
  GateProfileUndefinedError,
  helpWith,
  HoldPreflightError,
  InteractivePreflightError,
  InvalidShortNameError,
  ModelPreflightError,
  AcceptancePreflightError,
  PlanSectionsPreflightError,
  PlanStaleError,
  PlanStalenessReadError,
  RecordsSyncRequiredError,
  RunsFromMissingError,
  SecurityPreflightError,
  ShortNameMismatchError,
  type SkillEditConsentError,
  type SkillEditProtectedError,
  type UnsafeGitStateError,
} from "../domain/errors.js";
import { type AppliedFinish, resolveFinish } from "../domain/finish/resolveFinish.js";
import { planLintStep } from "../domain/nextSteps/artifactSteps.js";
import { buildFootprint } from "../domain/planOverlap/compute.js";
import { planInputFromPhaxPlan } from "../domain/planOverlap/fromPhaxPlan.js";
import { resolveHold, type HoldRequest } from "../domain/hold.js";
import { interactiveFindings } from "../domain/plan/interactiveCheck.js";
import { reasonLabelFindings, type LintFinding } from "../domain/plan/lint.js";
import { acceptanceFindings, acceptanceProviderFindings } from "../domain/plan/acceptanceCheck.js";
import { resolveGateProfileById, undefinedGateProfileMessage } from "../domain/gate/gateProfile.js";
import { readPhaseHeaders, type PhaseHeader } from "../domain/plan/phaseHeader.js";
import { locatePlanSections, type PlanSections } from "../domain/plan/sections.js";
import { phaxHomeFile } from "../domain/phaxHome.js";
import { preflightPhaseModels } from "../domain/routing/preflight.js";
import {
  applyProviderPriorityOverride,
  type NonEmptyArray,
} from "../domain/routing/priorityOverride.js";
import { resolveModel } from "../domain/routing/resolve.js";
import type { ProviderId } from "../domain/routing/types.js";
import { checkRequiredCommands } from "../domain/security/agentCommands.js";
import { securityFilterFor } from "../domain/security/capabilities.js";
import { resolveSecurityPolicy } from "../domain/security/resolvePolicy.js";
import { missingRunsFrom, resolvedRunOrder } from "../domain/gate/beforeGate.js";
import { stepCommandStrings } from "../domain/gate/stepCommand.js";
import type { McpMode, SecurityMode } from "../domain/security/types.js";
import type { CodexMcpServer } from "../domain/session/codexMcp.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import type { Shell } from "../ports/shell.js";
import type { ModelRouting } from "../schemas/modelRouting.js";
import type { GateStep, ResolvedConfig } from "../schemas/phaxConfig.js";
import type { PhaxPlan } from "../schemas/phaxPlan.js";
import type { ProviderConfig } from "../schemas/providerConfig.js";
import type { RunHold } from "../schemas/status.js";
import { assignmentBoundFindings } from "./assignmentBounds.js";
import { resolveCodeLink } from "./codeLink.js";
import { loadModelRouting, loadProviderConfig } from "./loadRouting.js";
import { readCodexMcpAllowServers } from "./mcpAllowServers.js";
import type { UsableHome } from "./phaxHome.js";
import type { PlanLink } from "./planLink.js";
import { computeStalenessForPlan } from "./planStaleness.js";
import { checkRecordsRunPreflight } from "./recordsSync.js";
import { skillEditConsentRefusal, skillEditProtectedRefusal } from "./skillEditConsent.js";
import { effectiveProtectedList, type ProtectedList } from "../domain/security/protectedPaths.js";
import { definePreflight, type Proof } from "./proof.js";
import { checkCleanWorkingTree } from "./worktree.js";

export interface RunsFromPreflightInput {
  readonly config: ResolvedConfig;
  readonly gateProfileId: string;
  readonly workspaceId: string | undefined;
  /** The run's base commit, whose tracked files the globs must name; asked only
   *  when the run order declares a `runsFrom`. */
  readonly base: Effect.Effect<string, GitError, Git>;
}

/**
 * Refuse a run whose order holds a `runsFrom` glob that matches no tracked
 * file at the run's base (spec §5.17), naming every such entry, one per line.
 * Reads the base's tree through the Git port, only when the order declares a
 * `runsFrom`; writes nothing.
 */
export function runsFromPreflight(
  input: RunsFromPreflightInput,
): Effect.Effect<void, RunsFromMissingError | GitError, Git> {
  const order = resolvedRunOrder(input.config.raw, input.gateProfileId, input.workspaceId);
  if (!order.some(({ step }) => (step.runsFrom?.length ?? 0) > 0)) return Effect.void;
  return Effect.gen(function* () {
    const base = yield* input.base;
    const git = yield* Git;
    const tree = yield* git.readTree(input.config.repoRoot, base);
    const tracked = tree.filter((entry) => entry.type === "blob").map((entry) => entry.path);
    const refusals = missingRunsFrom(order, tracked);
    if (refusals.length > 0) {
      yield* Effect.fail(new RunsFromMissingError({ message: refusals.join("\n"), refusals }));
    }
  });
}

// The protected list a run under `profileId` holds, or undefined when the
// config declares nothing.
function runProtectedList(config: ResolvedConfig, profileId: string): ProtectedList | undefined {
  if (config.protection === undefined) return undefined;
  return effectiveProtectedList(config.protection, profileId) ?? undefined;
}

export const RUN_PREFLIGHT_CHECKS = [
  "gate-profile",
  "required-commands",
  "skill-edit-consent",
  "mcp-allow",
  "codex-mcp-allow",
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
  /** The finish the call applies after the gate, resolved by its caller; carried unchanged. */
  readonly finish: AppliedFinish;
  readonly workspaceId?: string | undefined;
  readonly namespace: string;
  readonly allowSkillEdits: boolean;
  /** Index of the first phase still to run; skill edit consent covers only those. */
  readonly startIndex: number;
  /** The command's phax home: the routing table and provider catalog are read from it. */
  readonly home: UsableHome;
  /** `--provider-priority`, applied to the routing table the home holds. */
  readonly priorityOverride?: NonEmptyArray<ProviderId> | undefined;
  /**
   * The mode the run's sessions run with: `phax run`'s effective mode, or the mode a resumed run
   * recorded. The routing's security filter reads it. Absent: the configuration's profile.
   */
  readonly securityMode?: SecurityMode | undefined;
}

interface ClearedPlanFields {
  readonly plan: PhaxPlan;
  /** The plan.md the phases were located in. */
  readonly planMd: string;
  readonly planPath: string;
  /** Index of the first phase still to run. */
  readonly startIndex: number;
  readonly gateProfileId: string;
  /** The reviews and the publication the run applies after the gate: the call's finish over the
   *  project's settings, as the caller resolved it. No check reads it. */
  readonly finish: AppliedFinish;
  readonly workspaceId: string | undefined;
  /** The gate profile's steps, resolved. */
  readonly gateSteps: readonly GateStep[];
  /** Every phase's section in plan.md, located. */
  readonly planSections: PlanSections;
  /** The routing table the phase models were checked against, override applied. */
  readonly routing: ModelRouting;
  /** The provider catalog the phase models were checked against. */
  readonly providerConfig: ProviderConfig;
  /**
   * The allowlisted local MCP servers a Codex session is told under `mcp.mode: "allowlist"`,
   * decoded from the `mcp.allow` files when a phase still to run routes to codex-cli; empty
   * otherwise.
   */
  readonly mcpServers: readonly CodexMcpServer[];
}

/**
 * The proof that a plan was cleared to run from `startIndex`: the plan as the
 * shared run preflight set checked it, with what the checks resolved (the gate
 * steps, the located sections, the allowlisted MCP servers a Codex session is
 * told) and the routing table and provider catalog they checked it against,
 * loaded from the home. executePlan requires one, so no
 * run executes a plan that was not cleared. Minted only by runPreflights.
 */
export type ClearedPlan = Proof<ClearedPlanFields, "ClearedPlan">;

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
            `Security preflight failed: ${missing.length} \`mcp.allow\` ${missing.length === 1 ? "entry does" : "entries do"} not resolve to a readable file`,
            `  missing: ${missing.map((e) => `"${e}"`).join(", ")}`,
            "help: give each `mcp.allow` entry as the path to an MCP server config file, not as a server name",
          ].join("\n"),
          missing,
        }),
      );
    }
  });
}

/**
 * The first phase still to run (from `startIndex`) that routes to codex-cli, routed as
 * executePlan routes a phase entered fresh: the cleared routing and catalog, under the security
 * filter of the run's mode. A phase the routing refuses routes nowhere (phase-models names it).
 */
function firstCodexPhase(input: CheckInput): string | undefined {
  const policy = resolveSecurityPolicy({
    mode: input.securityMode ?? input.config.security.profile,
    // The filter reads the mode alone; the phase's worktree does not exist yet.
    worktreePath: input.config.repoRoot,
    config: input.config.security,
  });
  const filter = securityFilterFor(policy);
  return input.plan.phases.slice(input.startIndex).find((phase) => {
    const outcome = resolveModel(
      { model: phase.model, effort: phase.effort },
      input.routing,
      input.providerConfig,
      filter,
    );
    return outcome.kind === "resolved" && outcome.resolution.selected.provider === "codex-cli";
  })?.id;
}

const codexMcpRefusal = (phaseId: string, cannot: string): SecurityPreflightError =>
  new SecurityPreflightError({
    message: [
      `Security preflight failed: \`${phaseId}\` routes to \`codex-cli\` under \`mcp.mode\` "allowlist"`,
      `  ${cannot}`,
    ].join("\n"),
    missing: [],
  });

/**
 * The allowlisted local MCP servers a Codex session is told, or the refusal of an entry Codex
 * cannot take. Read only under `mcp.mode: "allowlist"` when a phase still to run routes to
 * codex-cli (`firstCodexPhase`): every `mcp.allow` file is decoded, and the first server that is
 * not a local command Codex can be given (a remote one, one with other options, or one whose
 * name is no TOML bare key), the first server whose name an earlier file already declares, or
 * the first file that holds no MCP server config, refuses the run with exit 11, naming the phase,
 * the file (both files for a name declared twice) and the server. Empty when no Codex phase is to
 * run.
 */
function resolveCodexMcpServers(input: CheckInput): CodexServers {
  return Effect.gen(function* () {
    const { mcp } = input.config.security;
    if (mcp.mode !== "allowlist") return [];
    const phaseId = firstCodexPhase(input);
    if (phaseId === undefined) return [];
    const read = yield* readCodexMcpAllowServers(mcp.allow);
    switch (read.kind) {
      case "servers":
        return read.servers;
      case "unsupported":
        return yield* Effect.fail(
          codexMcpRefusal(
            phaseId,
            `server \`${read.server}\` of \`${read.path}\` is not a local command that Codex can be given, because only \`command\`, \`args\` and \`env\` are passed to Codex`,
          ),
        );
      case "duplicate":
        return yield* Effect.fail(
          codexMcpRefusal(
            phaseId,
            `server \`${read.server}\` of \`${read.path}\` is also declared by \`${read.firstPath}\`, and Codex is given one server per name`,
          ),
        );
      case "undecodable":
        return yield* Effect.fail(
          codexMcpRefusal(
            phaseId,
            `\`${read.path}\` is not an MCP server config file that Codex can be given: ${read.reason}`,
          ),
        );
      default:
        return absurd(read);
    }
  });
}

type CodexServers = Effect.Effect<readonly CodexMcpServer[], SecurityPreflightError, FileSystem>;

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

/** The project's settings a finish applies over: the two reviews and the publish switches. */
const projectSettings = (config: ResolvedConfig) => ({
  complianceReview: config.complianceReview.enabled,
  codeReview: config.codeReview.enabled,
  publish: config.publish,
});

/** The settings a call without `--finish` applies: the project's, every source `project`. */
export function appliedWithoutFinish(config: ResolvedConfig): AppliedFinish {
  return resolveFinish({ project: projectSettings(config), finish: null });
}

/**
 * The finish a `phax run` or `phax do` call applies after the gate: the finish phax.json's
 * `finishes` defines under `finishId`, over the project's settings, or the project's settings
 * alone without `--finish`. An id phax.json does not define is refused (FinishUndefinedError,
 * exit 2), naming the defined ones, before any run folder, branch or worktree exists. Pure.
 */
export function resolveCallFinish(
  config: ResolvedConfig,
  finishId: string | undefined,
): Result.Result<AppliedFinish, FinishUndefinedError> {
  if (finishId === undefined) return Result.succeed(appliedWithoutFinish(config));
  const finishes = config.raw.finishes ?? {};
  const overrides = Object.hasOwn(finishes, finishId) ? finishes[finishId] : undefined;
  if (overrides === undefined) {
    const defined = Object.keys(finishes);
    return Result.fail(
      new FinishUndefinedError({
        id: finishId,
        defined,
        message: [
          `finish "${finishId}" is not defined in phax.json (${defined.length === 0 ? "no finish is defined" : `defined: ${defined.join(", ")}`})`,
          "  no worktree was created",
        ].join("\n"),
      }),
    );
  }
  return Result.succeed(
    resolveFinish({ project: projectSettings(config), finish: { id: finishId, overrides } }),
  );
}

type LocatedSections = Effect.Effect<PlanSections, PlanSectionsPreflightError>;

function planSectionsRefusal(
  phases: readonly string[],
  planPath: string,
): PlanSectionsPreflightError {
  const [first] = phases;
  const [missing, expected] =
    phases.length === 1
      ? [`${first} has no section in plan.md`, `  a "## ${first} — …" heading is expected`]
      : [
          `${phases.join(", ")} have no section in plan.md`,
          '  a "## phase-NN — …" heading is expected for each',
        ];
  return new PlanSectionsPreflightError({
    ...lintRemedy([`Plan preflight failed: ${missing}`, expected], planPath),
    phases,
    planPath,
  });
}

/** A refusal of the plan that its lint reports too: its lines, then the lint to check it with. */
function lintRemedy(
  lines: readonly string[],
  planPath: string,
  before = "fix the plan, then check it with ",
  spacing: readonly string[] = [],
) {
  const step = planLintStep(planPath, "Check the plan, once it is fixed.");
  return {
    message: [...lines, ...spacing, helpWith(before, step)].join("\n"),
    problemText: lines.join("\n"),
    steps: [step],
  };
}

function declarationRefusal(
  kind: "Interactive" | "Acceptance",
  findings: readonly LintFinding[],
  planPath: string,
) {
  return lintRemedy(
    [
      `${kind} preflight failed: the plan has ${findings.length} error(s)`,
      ...findings.map((f) => `  ${f.phase ?? "-"}  ${f.message}`),
    ],
    planPath,
  );
}

// The phase errors grouped under `phase-NN (model/effort):`, each without the
// `<model> / <effort>: ` its lint message opens with, then the bound errors
// one per line.
function assignmentRefusalLines(errors: readonly LintFinding[], plan: PhaxPlan): readonly string[] {
  const lines = [
    `Assignment preflight failed: the assignment bounds report ${errors.length} error(s)`,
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
  return lines;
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
      help: undefined,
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
        gateCommands: steps.flatMap((s) => stepCommandStrings(s.command)),
      });
      if (preflightResult.missing.length > 0) {
        return yield* Effect.fail(
          new SecurityPreflightError({
            message: [
              `Security preflight failed: the plan requires ${preflightResult.missing.length} command(s) that the frozen set does not cover`,
              `  missing: ${preflightResult.missing.map((c) => `"${c}"`).join(", ")}`,
              "help: add the missing commands to `security.agentCommands` in `phax.json` before running",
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
      skillEditProtectedRefusal(
        remaining,
        input.allowSkillEdits,
        runProtectedList(input.config, input.gateProfileId),
      );
    return refusal === undefined ? Effect.void : Effect.fail(refusal);
  },

  // Verify all mcp.allow entries resolve to readable files.
  "mcp-allow": (input) => mcpAllowlistPreflight(input.config.security.mcp),

  // Under an allowlist, a Codex phase still to run is told each allowlisted server: every
  // mcp.allow file must declare only local commands Codex can be given.
  "codex-mcp-allow": (_input, _gateSteps, _planSections, _headers, codexServers) =>
    Effect.asVoid(codexServers),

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
            problemText: recordsPreflight.problemText,
            steps: recordsPreflight.steps,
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
      phaxHomeFile(input.home, "providers.json"),
    );
    const failures = withLabelFailures(modelPreflight.failures, input.plan, headers);
    if (failures.length === 0) return Effect.void;
    const lines: string[] = [
      `Model preflight failed: ${failures.length} phase(s) have a model configuration that phax cannot run`,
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
    // Every routing refusal names the same providers.json, so its help line prints once, last.
    const help = failures.find((f) => f.help !== undefined)?.help;
    if (help !== undefined) lines.push("", help);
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
          ...lintRemedy(
            assignmentRefusalLines(errors, input.plan),
            input.planPath,
            "check the plan with ",
            [""],
          ),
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
        ...declarationRefusal("Interactive", findings, input.planPath),
        findings,
        planPath: input.planPath,
      }),
    );
  },

  // The acceptance lines and pairs: exactly the errors `phax plans lint`
  // reports. Runs before the interactive check, so a plan with any
  // `acceptance` error is refused here, with every `acceptance` row.
  "acceptance-phases": (input, _gateSteps, _planSections, headers) => {
    const findings = [
      ...acceptanceFindings({ headers, phases: input.plan.phases }),
      ...acceptanceProviderFindings({
        headers,
        providerConfigured: input.config.acceptance !== undefined,
      }),
    ];
    if (findings.length === 0) return Effect.void;
    return Effect.fail(
      new AcceptancePreflightError({
        ...declarationRefusal("Acceptance", findings, input.planPath),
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
    codexServers: CodexServers,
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
export const runPreflights = definePreflight<ClearedPlanFields, "ClearedPlan">()(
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
      const codexServers = yield* Effect.cached(resolveCodexMcpServers(checked));
      const headers = readPhaseHeaders(input.planMd);
      for (const id of RUN_PREFLIGHT_CHECKS) {
        yield* checks[id](checked, gateSteps, planSections, headers, codexServers);
      }
      return {
        plan: input.plan,
        planMd: input.planMd,
        planPath: input.planPath,
        startIndex: input.startIndex,
        gateProfileId: input.gateProfileId,
        finish: input.finish,
        workspaceId: input.workspaceId,
        gateSteps: yield* gateSteps,
        planSections: yield* planSections,
        routing,
        providerConfig: loaded.providerConfig,
        mcpServers: yield* codexServers,
      };
    }),
);

/**
 * Every step `phax run` takes before it names a fresh run: the plan checks
 * (staleness, short name, declared gate profile), the routing config load, the
 * shared set, the hold and the read-only clean-tree check. Phase 3's guard
 * table is keyed by this type.
 */
export type FreshRunPreflightStep =
  | "plan-staleness"
  | "short-name"
  | "declared-gate-profile"
  | "runs-from"
  | "routing-config"
  | RunPreflightCheck
  | "hold"
  | "clean-tree";

export interface RunnablePlanChecksInput {
  readonly plan: PhaxPlan;
  /** The plan.md the plan was extracted from: its staleness is computed over it. */
  readonly planMd: string;
  readonly config: ResolvedConfig;
  /** Whether the plan is a linked process repository's artifact, gated there, or loose. */
  readonly planLink: PlanLink;
  /** The plan's path relative to the run's repository, `/`-separated. */
  readonly planRepoRelPath: string;
  /** The short name `phax run` was given, if any: it must match the plan's. */
  readonly shortNameArg: string | undefined;
  /**
   * The FileSystem the staleness read goes through, and nothing else: rooted at
   * the process repository for a linked plan, else at the run's repository.
   */
  readonly stalenessFileSystem: Layer.Layer<FileSystem>;
}

type RunnablePlanRefusal =
  | PlanStaleError
  | PlanStalenessReadError
  | ShortNameMismatchError
  | InvalidShortNameError
  | GateProfileUndefinedError;

// A repo-tracked plan (under docs/plans/) or a linked process repository's plan
// must be fresh against its approval record. A loose plan.md cannot carry an
// approval record, so it is not gated. A linked plan is gated as its process
// repository's artifact, against the code it links.
function planStaleness(
  input: RunnablePlanChecksInput,
): Effect.Effect<void, PlanStaleError | PlanStalenessReadError, Git> {
  const { plan, planMd, planLink, config } = input;
  if (planLink.kind !== "linked" && classifyArtifactPath(input.planRepoRelPath) === null) {
    return Effect.void;
  }
  const gatePath = planLink.kind === "linked" ? planLink.planPath : input.planRepoRelPath;
  const footprint = Array.from(buildFootprint(planInputFromPhaxPlan(plan, gatePath, gatePath)).all);
  const verdict =
    planLink.kind === "linked"
      ? computeStalenessForPlan(gatePath, planMd, footprint, {
          repoRoot: planLink.processRoot,
          codeLink: planLink.link,
        })
      : Effect.flatMap(resolveCodeLink(config), (codeLink) =>
          computeStalenessForPlan(gatePath, planMd, footprint, {
            repoRoot: config.repoRoot,
            codeLink,
          }),
        );
  return verdict.pipe(
    Effect.provide(input.stalenessFileSystem),
    Effect.mapError(
      (cause) => new PlanStalenessReadError({ path: gatePath, cause, message: cause.message }),
    ),
    Effect.flatMap((v) =>
      v.kind === "fresh"
        ? Effect.void
        : Effect.fail(new PlanStaleError({ path: gatePath, verdict: v })),
    ),
  );
}

/**
 * The checks a fresh run makes on its plan before anything else: the plan's
 * staleness (a repo-tracked or linked plan only), the short-name argument's
 * match with the plan, the plan's short name's validity, then the gate profile
 * the plan declares (resolved at the top level, as the run gates). Each refusal
 * is a typed error carrying the sentence `phax run` prints. On success yields
 * the plan's short name, decoded. Reads only to compute the staleness, through
 * `stalenessFileSystem` and the Git port; writes nothing. `--dry-run` runs these
 * alone; freshRunPreflight runs them first.
 */
export function runnablePlanChecks(
  input: RunnablePlanChecksInput,
): Effect.Effect<ShortName, RunnablePlanRefusal, Git> {
  return Effect.gen(function* () {
    yield* planStaleness(input);

    const planShortName = input.plan.run.shortName;
    if (input.shortNameArg !== undefined && input.shortNameArg !== planShortName) {
      return yield* Effect.fail(
        new ShortNameMismatchError({ argument: input.shortNameArg, planShortName }),
      );
    }
    const shortName = decodeShortName(planShortName);
    if (Result.isFailure(shortName)) {
      return yield* Effect.fail(new InvalidShortNameError({ shortName: planShortName }));
    }

    const declared = resolveGateProfileById(
      input.config.raw,
      input.plan.run.gateProfile,
      undefined,
    );
    if (Result.isFailure(declared)) {
      const u = declared.failure;
      return yield* Effect.fail(
        new GateProfileUndefinedError({
          id: u.id,
          defined: u.defined,
          message: undefinedGateProfileMessage(u),
        }),
      );
    }
    return shortName.success;
  });
}

export interface FreshRunPreflightInput extends RunnablePlanChecksInput {
  /** The path a phase-sections refusal tells the operator to lint. */
  readonly planPath: string;
  readonly namespace: string;
  readonly allowSkillEdits: boolean;
  readonly allowDirty: boolean;
  /** The path from the root of a caller's input file that the clean-tree check leaves out while
   *  it is untracked (`phax do --task <file>`'s), or null. */
  readonly untrackedInput: string | null;
  /** What `--hold` asked for; resolved after the shared set, not part of it. */
  readonly hold: HoldRequest;
  readonly priorityOverride?: NonEmptyArray<ProviderId> | undefined;
  /** The command's phax home: the routing table and provider catalog are read from it. */
  readonly home: UsableHome;
  /** The run's effective security mode (`--security`, else the configuration's profile). */
  readonly securityMode?: SecurityMode | undefined;
  /** The call's finish, resolved before the preflight (resolveCallFinish); carried unchanged. */
  readonly finish: AppliedFinish;
}

interface FreshRunClearanceFields {
  /** The plan cleared from its first phase, under the gate profile it declares. */
  readonly cleared: ClearedPlan;
  readonly hold: RunHold;
  /** The plan's short name, decoded: the base the run's unique name is bumped from. */
  readonly shortName: ShortName;
}

/**
 * The proof that a fresh `phax run` may be named: its plan passed the plan
 * checks and the shared run preflight set from phase 0, its hold resolved and
 * its working tree is clean (or --allow-dirty). Minted only by freshRunPreflight.
 */
export type FreshRunClearance = Proof<FreshRunClearanceFields, "FreshRunClearance">;

/**
 * Clear a fresh `phax run` to be named, or fail with its first refusal. The
 * order reproduces today's first refusal: the plan checks (runnablePlanChecks),
 * the runsFrom check at the main checkout's HEAD (runsFromPreflight),
 * skill edit consent over every phase, the shared run preflight set from phase
 * 0 (the routing config load, then its checks), the hold, then the clean-tree
 * check. Writes nothing. On success yields the FreshRunClearance: the plan
 * cleared from its first phase, which executePlan requires, the resolved hold
 * and the plan's short name.
 */
export const freshRunPreflight = definePreflight<FreshRunClearanceFields, "FreshRunClearance">()(
  (
    input: FreshRunPreflightInput,
  ): Effect.Effect<
    FreshRunClearanceFields,
    | RunnablePlanRefusal
    | RunsFromMissingError
    | HoldPreflightError
    | RunPreflightError
    | ConfigValidationError
    | GitError,
    FileSystem | Git | Shell
  > =>
    Effect.gen(function* () {
      const shortName = yield* runnablePlanChecks(input);

      yield* runsFromPreflight({
        config: input.config,
        gateProfileId: input.plan.run.gateProfile,
        workspaceId: undefined,
        // The main checkout's HEAD, which the run branch starts from.
        base: Effect.gen(function* () {
          const git = yield* Git;
          return yield* git.headCommit(input.config.repoRoot);
        }),
      });

      const refusal = skillEditConsentRefusal(input.plan.phases, input.allowSkillEdits);
      if (refusal !== undefined) return yield* Effect.fail(refusal);
      const protectedRefusal = skillEditProtectedRefusal(
        input.plan.phases,
        input.allowSkillEdits,
        // The list of the gate profile the plan declares.
        runProtectedList(input.config, input.plan.run.gateProfile),
      );
      if (protectedRefusal !== undefined) return yield* Effect.fail(protectedRefusal);

      const cleared = yield* runPreflights({
        plan: input.plan,
        planMd: input.planMd,
        planPath: input.planPath,
        config: input.config,
        // The gate profile the plan declares, which the plan checks resolved.
        gateProfileId: input.plan.run.gateProfile,
        finish: input.finish,
        namespace: input.namespace,
        allowSkillEdits: input.allowSkillEdits,
        startIndex: 0,
        home: input.home,
        priorityOverride: input.priorityOverride,
        securityMode: input.securityMode,
      });

      const resolved = resolveHold(input.hold, input.plan.phases);
      if (resolved.hold === null) {
        const { findings } = resolved;
        return yield* Effect.fail(
          new HoldPreflightError({
            message: [
              `Hold preflight failed: the hold selection has ${findings.length} error(s)`,
              ...findings.map((f) => `  ${f.phase ?? "-"}  ${f.message}`),
            ].join("\n"),
            findings,
          }),
        );
      }

      yield* checkCleanWorkingTree(input.config.repoRoot, input.allowDirty, input.untrackedInput);

      return { cleared, hold: resolved.hold, shortName };
    }),
);
