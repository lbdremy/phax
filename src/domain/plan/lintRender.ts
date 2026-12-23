import { LINT_CHECKS, type LintFinding } from "./lint.js";

export interface RenderableLintReport {
  readonly plan: string;
  readonly findings: readonly LintFinding[];
}

// Widest member of each closed set, so the columns never ragged-shift.
const SEVERITY_WIDTH = "warning".length;
const CHECK_WIDTH = Math.max(...LINT_CHECKS.map((check) => check.length));
const PHASE_WIDTH = "phase-NN".length;

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * One finding as a row of the lint report: severity, check and phase in
 * fixed-width columns, then the message. Approval's refusal lists its errors
 * with the same rows, so the two never word a finding differently.
 */
export function renderLintFindingRow(finding: LintFinding): string {
  return [
    finding.severity.padEnd(SEVERITY_WIDTH),
    finding.check.padEnd(CHECK_WIDTH),
    (finding.phase ?? "-").padEnd(PHASE_WIDTH),
    finding.message,
  ].join("  ");
}

/**
 * Renders a lint report as the spec 33 §6 sketch: a header line counting the
 * findings, then one line per finding. The header is the normative part; the
 * columns are indicative.
 */
export function renderLintReport(report: RenderableLintReport): string {
  const { plan, findings } = report;
  if (findings.length === 0) return `${plan}: no findings`;

  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.length - errors;

  return [
    `${plan}: ${plural(errors, "error")}, ${plural(warnings, "warning")}`,
    ...findings.map(renderLintFindingRow),
  ].join("\n");
}
