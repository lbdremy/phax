import { join } from "node:path";
import { resolveGateProfile } from "./gates.js";
import { checkRequiredCommands } from "../domain/security/agentCommands.js";
import { partialAllowPrefixes } from "../domain/gate/partialCommand.js";
import { displayStepCommand, stepCommandStrings } from "../domain/gate/stepCommand.js";
import { runKey } from "../domain/runRef.js";
import { checkSkillEditConsent, phaseSkillEditGrants } from "../domain/security/skillEditGrants.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import type { PhaxPlan } from "../schemas/phaxPlan.js";
import type { SecurityMode } from "../domain/security/types.js";
import { resolveHold, type HoldFinding, type HoldRequest } from "../domain/hold.js";
import type { AppliedFinish } from "../domain/finish/resolveFinish.js";

interface DryRunPhase {
  readonly index: number;
  readonly id: string;
  readonly title: string;
  readonly model: string;
  readonly effort: string;
  readonly worktreePath: string;
  // The declared `.claude/skills/**` files this phase would be granted.
  readonly skillEditGrants: readonly string[];
}

export interface DryRunReport {
  readonly shortName: string;
  readonly qualifiedName: string;
  readonly branch: string;
  readonly projectName: string;
  readonly stateRoot: string;
  readonly gateProfileId: string;
  readonly securityMode: SecurityMode;
  readonly setupCommands: readonly string[];
  readonly cleanupCommands: readonly string[];
  readonly gateCommands: readonly string[];
  readonly agentCommands: readonly string[];
  /** The prefixes the profile's partial commands allow a secure session to start. */
  readonly partialPrefixes: readonly string[];
  readonly requiredCommands: readonly string[];
  readonly uncoveredRequiredCommands: readonly string[];
  readonly phases: readonly DryRunPhase[];
  // True when a phase declares skill files and `--allow-skill-edits` was not
  // given, so the preflight would refuse the run.
  readonly skillEditConsentMissing: boolean;
  readonly runPath: string;
  readonly providerPriorityOverride?: readonly string[];
  /** The hold the request resolves to: `Hold: none`, or the selection and its phases. */
  readonly holdLine: string;
  /** The hold check's errors, printed under the hold line. */
  readonly holdFindings: readonly HoldFinding[];
  /** The reviews and the publication the run would apply after the gate, each with its source. */
  readonly finish: AppliedFinish;
}

/** The phax.json key each applied setting comes from when the finish does not set it. */
const PROJECT_KEYS = {
  complianceReview: "phax.json review.compliance.enabled",
  codeReview: "phax.json review.code.enabled",
  publish: "phax.json publish",
} as const;

/** Where an applied setting comes from, as a dry run names it: the finish, or phax.json's key. */
const sourceLabel = (finish: AppliedFinish, setting: keyof typeof PROJECT_KEYS): string =>
  finish[setting].source === "finish" ? `finish ${finish.id ?? ""}` : PROJECT_KEYS[setting];

const onOff = (value: boolean): string => (value ? "on" : "off");

/**
 * The two lines a dry run shows under its finish line, unindented: the two reviews, then the
 * publication level, each with its source (`finish <id>`, or the phax.json key it comes from).
 */
export function finishSettingLines(finish: AppliedFinish): readonly [string, string] {
  return [
    `compliance review: ${onOff(finish.complianceReview.value)} (${sourceLabel(finish, "complianceReview")}) · code review: ${onOff(finish.codeReview.value)} (${sourceLabel(finish, "codeReview")})`,
    `publish: ${finish.publish.value} (${sourceLabel(finish, "publish")})`,
  ];
}

export function buildDryRunReport(
  plan: PhaxPlan,
  config: ResolvedConfig,
  gateProfileId: string,
  finish: AppliedFinish,
  providerPriorityOverride?: readonly string[],
  securityMode?: SecurityMode,
  allowSkillEdits = false,
  hold: HoldRequest = { kind: "none" },
): DryRunReport {
  // The plan's declared profile. `phax run` refuses an undefined one before the dry run,
  // so a refusal here is a defect: `resolveGateProfile` throws it.
  const gateSteps = resolveGateProfile(config, gateProfileId);
  // Printed as the gate runs them (a pipe as `<producer> | <consumer>`); the
  // required-commands check reads each command string a step spawns.
  const gateCommands = gateSteps.map((s) => displayStepCommand(s.command));
  const partialPrefixes = partialAllowPrefixes(gateSteps);

  // Use the passed securityMode if provided, otherwise fall back to config
  const effectiveSecurityMode = securityMode ?? config.security.profile;

  const agentCommands = config.security.agentCommands;
  const requiredCommands = plan.run.requiredCommands;
  const { missing: uncoveredRequiredCommands } = checkRequiredCommands({
    requiredCommands,
    configCommands: agentCommands,
    gateCommands: gateSteps.flatMap((s) => stepCommandStrings(s.command)),
  });

  const worktreesRoot = join(
    config.stateRoot,
    "worktrees",
    runKey(config.namespace, plan.run.shortName),
  );
  const phases: DryRunPhase[] = plan.phases.map((p, i) => ({
    index: i,
    id: p.id,
    title: p.title,
    model: p.model,
    effort: p.effort,
    worktreePath: join(worktreesRoot, p.id),
    skillEditGrants: phaseSkillEditGrants(p),
  }));
  const skillEditConsentMissing =
    checkSkillEditConsent({ phases: plan.phases, allowSkillEdits }).length > 0;

  const resolved = resolveHold(hold, plan.phases);
  const holdLine =
    resolved.hold === null
      ? `Hold: ${hold.kind}`
      : resolved.hold.selection === "none"
        ? "Hold: none"
        : `Hold: ${resolved.hold.selection} — ${resolved.hold.phases.join(", ")}`;

  return {
    shortName: plan.run.shortName,
    qualifiedName: runKey(config.namespace, plan.run.shortName),
    branch: plan.run.branch,
    projectName: config.namespace,
    stateRoot: config.stateRoot,
    gateProfileId,
    securityMode: effectiveSecurityMode,
    setupCommands: config.raw.commands?.setup ?? [],
    cleanupCommands: config.raw.commands?.cleanup ?? [],
    gateCommands,
    agentCommands,
    partialPrefixes,
    requiredCommands,
    uncoveredRequiredCommands,
    phases,
    skillEditConsentMissing,
    runPath: join(config.stateRoot, "runs", runKey(config.namespace, plan.run.shortName)),
    holdLine,
    holdFindings: resolved.findings,
    finish,
    ...(providerPriorityOverride !== undefined ? { providerPriorityOverride } : {}),
  };
}

export function formatDryRunReport(report: DryRunReport): string {
  const lines: string[] = [];

  lines.push(`Dry run: ${report.qualifiedName}`);
  lines.push(`  Branch:       ${report.branch}`);
  lines.push(`  Project:      ${report.projectName}`);
  lines.push(`  Gate profile: ${report.gateProfileId}`);
  lines.push(`  Security:     ${report.securityMode}`);
  lines.push(`  Finish:       ${report.finish.id ?? "none"}`);
  for (const line of finishSettingLines(report.finish)) lines.push(`                ${line}`);
  lines.push(`  Run path:     ${report.runPath}`);
  if (report.providerPriorityOverride !== undefined) {
    lines.push(`  Priority:     ${report.providerPriorityOverride.join(" → ")} (override)`);
  }
  lines.push("");
  lines.push(report.holdLine);
  for (const finding of report.holdFindings) {
    lines.push(`  ${finding.phase ?? "-"}  ${finding.message}`);
  }
  lines.push("");

  lines.push("Setup commands:");
  if (report.setupCommands.length > 0) {
    for (const cmd of report.setupCommands) {
      lines.push(`  $ ${cmd}`);
    }
  } else {
    lines.push("  (none)");
  }
  lines.push("");

  lines.push("Gate commands:");
  for (const cmd of report.gateCommands) {
    lines.push(`  $ ${cmd}`);
  }
  lines.push("");

  lines.push("Agent commands (security.agentCommands):");
  if (report.agentCommands.length > 0) {
    for (const cmd of report.agentCommands) {
      lines.push(`  ${cmd}`);
    }
  } else {
    lines.push("  (none)");
  }
  lines.push("");

  lines.push("Partial command prefixes (gate steps' partial):");
  if (report.partialPrefixes.length > 0) {
    for (const prefix of report.partialPrefixes) {
      lines.push(`  ${prefix}`);
    }
  } else {
    lines.push("  (none)");
  }
  lines.push("");

  lines.push("Required commands (plan.run.requiredCommands):");
  if (report.requiredCommands.length > 0) {
    for (const cmd of report.requiredCommands) {
      const covered = !report.uncoveredRequiredCommands.includes(cmd);
      lines.push(`  ${covered ? "✓" : "✗"} ${cmd}`);
    }
    if (report.uncoveredRequiredCommands.length > 0) {
      lines.push(
        `  ⚠  Preflight will fail: ${report.uncoveredRequiredCommands.length} required command(s) not covered.`,
      );
    }
  } else {
    lines.push("  (none)");
  }
  lines.push("");

  lines.push("Cleanup commands:");
  if (report.cleanupCommands.length > 0) {
    for (const cmd of report.cleanupCommands) {
      lines.push(`  $ ${cmd}`);
    }
  } else {
    lines.push("  (none)");
  }
  lines.push("");

  lines.push(`Phases (${report.phases.length} total):`);
  for (const phase of report.phases) {
    lines.push(
      `  [${phase.index + 1}] ${phase.id} — ${phase.title} (${phase.model}, ${phase.effort})`,
    );
    lines.push(`       worktree: ${phase.worktreePath}`);
    if (phase.skillEditGrants.length > 0) {
      lines.push(`       skill edits: ${phase.skillEditGrants.join(", ")}`);
    }
  }
  if (report.skillEditConsentMissing) {
    lines.push(
      "  ⚠  Preflight will fail: the plan edits skill files, which requires --allow-skill-edits.",
    );
  }

  return lines.join("\n");
}
