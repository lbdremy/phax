import { Result } from "effect";
import { collectPlanStructureErrors, type PhaseTestStrategy } from "./parsePlanMarkdown.js";
import { departureMessage } from "./testLineGrammar.js";
import type { PhaseHeader } from "./phaseHeader.js";
import { locatePlanSections, phaseHeadingIds, type LocatablePhase } from "./sections.js";
import { checkRequiredCommands, uncoveredInvocations } from "../security/agentCommands.js";
import {
  matchProtected,
  type ProtectedEntry,
  type ProtectedList,
} from "../security/protectedPaths.js";
import { namesKnownProgram, type PhaseCommandSpans } from "./instructionCommands.js";
import { preflightPhaseModels, type PreflightPhase } from "../routing/preflight.js";
import type { ModelRouting } from "../../schemas/modelRouting.js";
import type { ProviderConfig } from "../../schemas/providerConfig.js";
import type { PlanAuditAnswer } from "../../schemas/planAudit.js";

export type LintSeverity = "error" | "warning";
/** Every lint check; the renderer sizes its check column from the longest. */
export const LINT_CHECKS = [
  "structure",
  "files",
  "commands",
  "gate-profile",
  "models",
  "interactive",
  "acceptance",
  "tests",
  "advisory",
] as const;
export type LintCheck = (typeof LINT_CHECKS)[number];

export interface LintFinding {
  readonly severity: LintSeverity;
  readonly check: LintCheck;
  readonly phase: string | null;
  readonly message: string;
}

/**
 * Maps every structural defect `collectPlanStructureErrors` can find to an
 * `error` finding on the `structure` check (spec 33 §5.2, §6).
 */
export function structureFindings(planMd: string): readonly LintFinding[] {
  return collectPlanStructureErrors(planMd).map((e) => ({
    severity: "error",
    check: "structure",
    phase: e.phase,
    message: e.message,
  }));
}

/**
 * One `tests` error per phase with a departing test line, naming its first
 * departure. Read from plan.md alone, so it is reported whether or not the
 * plan parses, and it is never a `structure` error.
 */
export function testLineDepartureFindings(
  strategies: readonly PhaseTestStrategy[],
): readonly LintFinding[] {
  return strategies.flatMap((s): LintFinding[] => {
    const [first] = s.departures;
    if (first === undefined) return [];
    return [
      { severity: "error", check: "tests", phase: s.phase, message: departureMessage(first) },
    ];
  });
}

function missingSectionFinding(phaseId: string): LintFinding {
  return {
    severity: "error",
    check: "structure",
    phase: phaseId,
    message: `plan.md has no section for \`${phaseId}\`, which needs a \`## ${phaseId} — …\` heading`,
  };
}

/**
 * One `structure` error per phase id missing from phase-01 … phase-NN, where
 * NN is the highest `## phase-NN` heading. Nothing when the plan has no phase
 * heading at all — the parser already reports that.
 */
export function sequenceGapFindings(planMd: string): readonly LintFinding[] {
  const seen = new Set(phaseHeadingIds(planMd));
  const highest = Math.max(0, ...[...seen].map((id) => Number(id.slice("phase-".length))));
  const findings: LintFinding[] = [];
  for (let n = 1; n <= highest; n++) {
    const id = `phase-${String(n).padStart(2, "0")}`;
    if (!seen.has(id)) findings.push(missingSectionFinding(id));
  }
  return findings;
}

/**
 * One `structure` error per parsed phase the shared locating rule cannot find
 * in plan.md — the same rule the run preflight refuses on.
 */
export function unlocatableFindings(
  planMd: string,
  phases: readonly LocatablePhase[],
): readonly LintFinding[] {
  const located = locatePlanSections(planMd, phases);
  return Result.isFailure(located) ? located.failure.map(missingSectionFinding) : [];
}

/**
 * A repo-tracked plan mirrors its source spec's slug (spec
 * artifact-timestamp-naming §5.3). A plan with no source spec, or a source
 * spec whose name does not parse, has nothing to compare against.
 */
export function lineageFindings(
  planSlug: string,
  sourceSpecSlug: string | null,
): readonly LintFinding[] {
  if (sourceSpecSlug === null || planSlug === sourceSpecSlug) return [];
  return [
    {
      severity: "error",
      check: "structure",
      phase: null,
      message: `the slug \`${planSlug}\` differs from the source spec's slug \`${sourceSpecSlug}\``,
    },
  ];
}

export interface FilePlanPhase {
  readonly id: string;
  readonly plannedFilesToCreate: readonly string[];
  readonly plannedFilesToEdit: readonly string[];
  readonly optionalFilesToEdit: readonly string[];
}

/**
 * The deduplicated union of every phase's create/edit paths, in plan order.
 * The app layer probes exactly these paths against the working tree.
 */
export function plannedPaths(phases: ReadonlyArray<FilePlanPhase>): readonly string[] {
  const paths = new Set<string>();
  for (const phase of phases) {
    for (const path of phase.plannedFilesToCreate) paths.add(path);
    for (const path of phase.plannedFilesToEdit) paths.add(path);
  }
  return [...paths];
}

/**
 * Walks the phases in order over a `known` map seeded from `existing`,
 * flagging edits of unreachable files, creates of existing or
 * already-created files, and a phase that both creates and edits a path
 * (spec 33 §5.4-§5.7). Optional files are never checked on their own.
 */
export function filePlanFindings(
  phases: ReadonlyArray<FilePlanPhase>,
  existing: ReadonlySet<string>,
): readonly LintFinding[] {
  const findings: LintFinding[] = [];
  const known = new Map<string, "ground" | string>();
  for (const path of existing) known.set(path, "ground");

  for (const phase of phases) {
    const createdHere = new Set<string>();

    for (const path of phase.plannedFilesToCreate) {
      // A create/edit collision is its own defect (spec 33 §5.6); it does not
      // excuse the path from §5.5, so the checks below still run on it.
      if (phase.plannedFilesToEdit.includes(path)) {
        findings.push({
          severity: "error",
          check: "files",
          phase: phase.id,
          message: `create and edit both list \`${path}\``,
        });
      }

      const origin = known.get(path);
      if (origin === "ground") {
        findings.push({
          severity: "error",
          check: "files",
          phase: phase.id,
          message: `\`${path}\` is listed to create but exists in the working tree`,
        });
      } else if (origin !== undefined) {
        findings.push({
          severity: "error",
          check: "files",
          phase: phase.id,
          message: `\`${path}\` is listed to create but \`${origin}\` already creates it`,
        });
      }

      if (phase.optionalFilesToEdit.includes(path)) {
        findings.push({
          severity: "warning",
          check: "files",
          phase: phase.id,
          message: `\`${path}\` is listed to create and also under optional files`,
        });
      }

      createdHere.add(path);
    }

    for (const path of phase.plannedFilesToEdit) {
      if (createdHere.has(path)) continue;
      if (!known.has(path)) {
        findings.push({
          severity: "error",
          check: "files",
          phase: phase.id,
          message: `\`${path}\` is listed to edit but does not exist, and no earlier phase creates it`,
        });
      }
    }

    for (const path of createdHere) known.set(path, phase.id);
  }

  return findings;
}

/**
 * The run-start required-commands preflight, reported as findings (spec 33
 * §5.8). Same inputs `executePlan` gives `checkRequiredCommands`, so a command
 * the run would refuse is a lint error for the same reason.
 */
export function commandFindings(
  requiredCommands: readonly string[],
  configCommands: readonly string[],
  gateCommands: readonly string[],
): readonly LintFinding[] {
  const { missing } = checkRequiredCommands({ requiredCommands, configCommands, gateCommands });
  return missing.map((command) => ({
    severity: "error",
    check: "commands",
    phase: null,
    message: `the required command \`${command}\` is covered by neither \`security.agentCommands\` nor the gate profile`,
  }));
}

/**
 * One `commands` warning per phase and span of its Detailed instructions that names a known
 * program (`namesKnownProgram`) and that no allowance covers (spec run-robustness §5.8): the Required commands, then `security.agentCommands`,
 * then the gate profile's commands, by `uncoveredInvocations`. A warning: the lint grants nothing
 * and never fails on it.
 */
export function instructionCommandFindings(input: {
  readonly spans: readonly PhaseCommandSpans[];
  readonly requiredCommands: readonly string[];
  readonly configCommands: readonly string[];
  readonly gateCommands: readonly string[];
}): readonly LintFinding[] {
  const allowances = [...input.requiredCommands, ...input.configCommands, ...input.gateCommands];
  return input.spans.flatMap(({ phase, spans }) =>
    uncoveredInvocations({
      invocations: spans.filter((span) => namesKnownProgram(span, allowances)),
      allowances,
    }).map((span): LintFinding => ({
      severity: "warning",
      check: "commands",
      phase,
      message: `the instructions name \`${span}\`, which neither Required commands, \`security.agentCommands\` nor the gate profile allows`,
    })),
  );
}

const PROFILE_ENTRY_RE = /^gateProfiles\.(.+)\.protectedPaths\[\d+\]$/;
const BEFORE_GATE_ORIGIN = "beforeGate:";
const PROTECTED_PLANNED_SUFFIX =
  ", so the phase will fail its gate unless the change is made on the base branch first";

function protectedByClause(entry: ProtectedEntry): string {
  if (entry.origin === "global") return `protected by \`${entry.glob}\` in protectedPaths`;
  if (entry.origin === "profile") {
    const profile = PROFILE_ENTRY_RE.exec(entry.entry)?.[1] ?? entry.entry;
    return `protected by \`${entry.glob}\` in gateProfiles.${profile}.protectedPaths`;
  }
  if (entry.origin === "config") return "protected as the loaded phax.json";
  const step = entry.origin.slice(BEFORE_GATE_ORIGIN.length);
  return `protected by \`${entry.glob}\`, which the before-gate step \`${step}\` writes or runs from`;
}

/**
 * One `files` warning per phase and planned path (its files to create, edit and optionally edit,
 * deduplicated in that order) that the run's protected-path rule protects (spec run-robustness
 * §5.9): `matchProtected` over `list`, the list `effectiveProtectedList` gives the run. A null
 * list protects nothing. A warning: the gate stops the phase, not the lint.
 */
export function protectedPlannedFindings(
  phases: ReadonlyArray<FilePlanPhase>,
  list: ProtectedList | null,
): readonly LintFinding[] {
  if (list === null) return [];
  return phases.flatMap((phase) => {
    const paths = new Set([
      ...phase.plannedFilesToCreate,
      ...phase.plannedFilesToEdit,
      ...phase.optionalFilesToEdit,
    ]);
    return [...paths].flatMap((path): LintFinding[] => {
      const entry = matchProtected(list, path);
      if (entry === undefined) return [];
      return [
        {
          severity: "warning",
          check: "files",
          phase: phase.id,
          message: `\`${path}\` is planned but ${protectedByClause(entry)}${PROTECTED_PLANNED_SUFFIX}`,
        },
      ];
    });
  });
}

/**
 * The plan's declared gate profile, which phax.json does not define: one
 * `gate-profile` error about the whole plan, with the run's refusal text.
 */
export function undefinedGateProfileFinding(message: string): LintFinding {
  return { severity: "error", check: "gate-profile", phase: null, message };
}

/**
 * The run-start model preflight, reported as findings (spec 33 §5.9). The
 * catalog-derived alternatives ride along in the message so a rejected plan
 * can be corrected without running it.
 */
export function modelFindings(
  phases: readonly PreflightPhase[],
  routing: ModelRouting,
  providerConfig: ProviderConfig,
  providersPath: string,
): readonly LintFinding[] {
  const { failures } = preflightPhaseModels(phases, routing, providerConfig, providersPath);
  return failures.map((failure) => {
    const alternatives =
      failure.alternatives.length > 0
        ? ` (alternatives: ${failure.alternatives.map((a) => a.id).join(", ")})`
        : "";
    return {
      severity: "error",
      check: "models",
      phase: failure.phaseId,
      message: `${failure.model} / ${failure.effort}: ${[...failure.reasons, ...(failure.help === undefined ? [] : [failure.help])].join("; ")}${alternatives}`,
    };
  });
}

/**
 * One `models` error per phase whose header carries a `**Model reason:**`
 * line: the label was renamed, and the line is no longer read.
 */
export function reasonLabelFindings(headers: readonly PhaseHeader[]): readonly LintFinding[] {
  return headers
    .filter((h) => h.hasModelReason)
    .map((h) => ({
      severity: "error",
      check: "models",
      phase: h.phase,
      message: "`**Model reason:**` is no longer read, so write `**Assignment reason:**` instead",
    }));
}

// Everything an auditor returns is untrusted text rendered straight into the
// terminal report. Drop ANSI sequences and control characters so a finding
// cannot repaint or reflow the report, and bound each field so one finding
// cannot swamp it. The phase bound is generous next to a real `phase-NN` id;
// it exists only to stop an absurd string from raggeding the phase column.
// eslint-disable-next-line no-control-regex
const ANSI_SEQUENCE = /\u001B\[[0-9;]*[A-Za-z]/g;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]+/g;
const ADVISORY_MESSAGE_LIMIT = 500;
const ADVISORY_PHASE_LIMIT = 32;

function sanitizeProviderText(text: string, limit: number): string {
  const flattened = text.replace(ANSI_SEQUENCE, "").replace(CONTROL_CHARS, " ").trim();
  return flattened.length > limit ? `${flattened.slice(0, limit)}…` : flattened;
}

/**
 * Fans an auditor response out to one `advisory` warning per phase a finding
 * names, in order; a finding naming no phase becomes a single `phase: null`
 * warning. Severity is always `warning` — findings never affect the exit code.
 * A phase that sanitizes down to nothing is reported as unnamed rather than as
 * a blank column.
 */
export function advisoryFindings(response: PlanAuditAnswer): readonly LintFinding[] {
  const findings: LintFinding[] = [];
  for (const finding of response.findings) {
    const sanitized = sanitizeProviderText(finding.message, ADVISORY_MESSAGE_LIMIT);
    // `NonEmptyString` still admits a message that is nothing but control
    // characters; a placeholder keeps the row meaningful.
    const message = sanitized.length > 0 ? sanitized : "the auditor returned an empty message";
    if (finding.phases.length === 0) {
      findings.push({ severity: "warning", check: "advisory", phase: null, message });
      continue;
    }
    for (const phase of finding.phases) {
      const sanitizedPhase = sanitizeProviderText(phase, ADVISORY_PHASE_LIMIT);
      findings.push({
        severity: "warning",
        check: "advisory",
        phase: sanitizedPhase.length > 0 ? sanitizedPhase : null,
        message,
      });
    }
  }
  return findings;
}

// A failing auditor is most often a broken script, and the first line of a
// crashing runtime's stderr is boilerplate — Node opens with its own loader
// frame and only names the cause several lines down. Condense every non-empty
// line onto one row instead, bounded so the report stays readable.
const STDERR_MESSAGE_LIMIT = 300;

function condenseStderr(stderr: string): string | undefined {
  const lines = stderr
    .split("\n")
    .map((line) => sanitizeProviderText(line, STDERR_MESSAGE_LIMIT))
    .filter((line) => line.length > 0);
  if (lines.length === 0) return undefined;
  const joined = lines.join(" | ");
  return joined.length > STDERR_MESSAGE_LIMIT
    ? `${joined.slice(0, STDERR_MESSAGE_LIMIT)}…`
    : joined;
}

/**
 * Maps a failed auditor invocation to a single `advisory` warning, never an
 * effect error — the lint must not depend on the auditor being reachable.
 */
export function auditorFailureFinding(failure: {
  readonly message: string;
  readonly stderrExcerpt?: string;
}): LintFinding {
  const stderr =
    failure.stderrExcerpt !== undefined ? condenseStderr(failure.stderrExcerpt) : undefined;
  const message =
    stderr !== undefined
      ? `the plan auditor failed: ${failure.message}, and its stderr reads: ${stderr}`
      : `the plan auditor failed: ${failure.message}`;
  return { severity: "warning", check: "advisory", phase: null, message };
}

/** True when at least one finding has severity `error` — the CLI's exit code. */
export function hasLintErrors(findings: readonly LintFinding[]): boolean {
  return findings.some((f) => f.severity === "error");
}
