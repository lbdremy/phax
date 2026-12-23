import type { PhaxPlan, PhaxPlanPhase } from "../schemas/phaxPlan.js";
import type { BeforeGateStep, GateStep } from "../schemas/phaxConfig.js";
import { renderGateSection } from "../domain/gate/gateSection.js";
import { renderPlanOutline } from "../domain/plan/outline.js";
import type { AcceptanceRole } from "../domain/plan/acceptancePairs.js";
import {
  renderReviewCorrectionsSection,
  type ReviewCorrectionStop,
} from "../domain/interactive/reviewCorrections.js";
import { PHASE_PLAN_FILE } from "./worktree.js";
import type { PreviousHandoff } from "./handoffInjection.js";

export interface BuildPhasePromptOptions {
  /** The plan body before the first phase section, without the frontmatter. */
  readonly planPreamble: string;
  /** The current phase's section of plan.md, verbatim. */
  readonly phaseSection: string;
  /** The whole plan, read only to build the outline. */
  readonly plan: PhaxPlan;
  readonly currentPhase: PhaxPlanPhase;
  /** The previous headless phase's handoff, or why there is none. */
  readonly previousHandoff: PreviousHandoff;
  readonly previousReconciliation?: string | undefined;
  /** The run's closed stops before this phase, in plan order; none leaves no section. */
  readonly reviewCorrections?: readonly ReviewCorrectionStop[] | undefined;
  /** The phase gate list: the steps the gate runs for this phase, already selected. */
  readonly gateSteps: readonly GateStep[];
  /** The run order's before-gate steps: phax.json's global ones, then the profile's. Absent: none. */
  readonly beforeGate?: readonly BeforeGateStep[] | undefined;
  /** The `## Brief for this phase` section, present exactly when a brief provider is configured. */
  readonly briefSection?: string | undefined;
  /** The phase's role in an acceptance pair, or null for an ordinary phase. */
  readonly acceptanceRole: AcceptanceRole | null;
  /** The protected globs, the loaded phax.json's path included; absent when nothing is declared. */
  readonly protectedPaths?: readonly string[] | undefined;
}

/**
 * The `## Protected paths` section: the files that are the operator's decision,
 * one glob per line, and what to do about a hole in one of them. None when
 * nothing is declared.
 */
function protectedPathsLines(globs: readonly string[] | undefined): string[] {
  if (globs === undefined) return [];
  return [
    "## Protected paths",
    "",
    "These files are the operator's decision. No phase may create, change, delete or rename them, by any tool or command.",
    "",
    ...globs.map((glob) => `- ${glob}`),
    "",
    "If a hole cannot be fixed in the code, leave the gate failing and explain the hole in your reply. Never accept it in a protected file, and never work around it.",
    "",
  ];
}

/**
 * The `## Acceptance role` section: one fixed
 * paragraph per role, naming the counterpart phase and the acceptance test
 * files. It names no test framework or marker.
 */
function acceptanceRoleLines(role: AcceptanceRole | null): string[] {
  if (role === null) return [];
  const files = role.pair.files.join(", ");
  const paragraph =
    role.role === "acceptance"
      ? `This phase writes the acceptance tests that ${role.pair.passingPhase} will pass. In the acceptance test files (${files}), every test you add or modify must carry your test framework's expected-failure marker, so that the test command stays green. You may delete tests. The acceptance provider checks this at the gate.`
      : `This phase passes the acceptance tests ${role.pair.acceptancePhase} wrote. In the acceptance test files (${files}), the only change allowed is removing every expected-failure marker. Make the implementation pass the acceptance tests as written. If an acceptance test cannot pass unchanged, stop and say so in the handoff: that is a spec question, not a bug to work around.`;
  return ["## Acceptance role", "", paragraph, ""];
}

// The `## Previous phase handoff` body. A missing handoff is never shown as a
// first phase: the next agent reads the earlier phase's commit instead. A
// skipped phase has neither, which the body says.
function renderPreviousHandoff(previous: PreviousHandoff): string {
  switch (previous.kind) {
    case "first-phase":
      return "(no previous phase)";
    case "present":
      return previous.text;
    case "skipped":
      return `(${previous.phaseId} was skipped: it produced no changes, so it has no handoff and no commit. Read the earlier commits on this branch for what came before.)`;
    case "missing":
      return `(The handoff of ${previous.phaseId} is missing: that phase committed, but phax holds no phase-handoff.md for it. Read its commit on this branch for what it delivered.)`;
  }
}

export function buildPhasePrompt(opts: BuildPhasePromptOptions): string {
  const {
    planPreamble,
    phaseSection,
    plan,
    currentPhase,
    previousHandoff,
    previousReconciliation,
    reviewCorrections,
    gateSteps,
    beforeGate,
    briefSection,
    acceptanceRole,
    protectedPaths,
  } = opts;
  const handoffSection = renderPreviousHandoff(previousHandoff);

  const reviewCorrectionsSection = renderReviewCorrectionsSection(reviewCorrections ?? []);
  const reviewCorrectionsLines =
    reviewCorrectionsSection !== null ? [reviewCorrectionsSection, ""] : [];

  const reconciliationSection =
    previousReconciliation !== undefined
      ? ["## Previous phase file reconciliation", "", previousReconciliation, ""]
      : [];

  const briefLines = briefSection !== undefined ? [briefSection, ""] : [];

  // The phase prompt does not act on test lines (test-strategy §7): the agent
  // reads them from its plan section's text.
  const { testLines: _lines, ...shown } = currentPhase;

  return [
    "# Execute one implementation phase",
    "",
    "You are executing one phase of a multi-phase AI-assisted development workflow.",
    "",
    "You must only execute the current phase.",
    "",
    "Do not broaden the scope.",
    "Do not anticipate future phases unless strictly necessary to avoid breaking the current phase.",
    "Do not redesign unrelated parts of the system.",
    "Do not add speculative features.",
    "Do not change the planned commit message.",
    "Do not run `git commit` yourself — phax commits your changes after gates pass.",
    "Write `summary.md` inside `.phax-context/` (gitignored phax metadata folder), not at the worktree root.",
    "",
    "## Source intent/spec document",
    "",
    "(not provided — see the approved plan below)",
    "",
    "## Approved plan: shared preamble",
    "",
    planPreamble,
    "",
    "## Plan outline",
    "",
    renderPlanOutline(plan.phases, currentPhase.id),
    "",
    `The full plan is at \`${PHASE_PLAN_FILE}\`; read it only when this phase needs another phase's detail.`,
    "",
    "## Approved plan: current phase",
    "",
    phaseSection,
    "",
    ...acceptanceRoleLines(acceptanceRole),
    "## Previous phase handoff",
    "",
    handoffSection,
    "",
    ...reviewCorrectionsLines,
    ...reconciliationSection,
    "## Current phase",
    "",
    JSON.stringify(shown, null, 2),
    "",
    ...briefLines,
    ...protectedPathsLines(protectedPaths),
    "## Execution rules",
    "",
    "- Respect the current phase scope.",
    "- Preserve existing behavior unless the spec explicitly changes it.",
    "- Prefer small, coherent changes.",
    "- Keep architectural boundaries explicit.",
    "- Do not include unrelated refactors.",
    "- Do not implement excluded scope.",
    "- Do not move work from future phases into this phase unless required to keep the current phase coherent.",
    "- Edit files with your file tools, never with an in-place stream editor such as `sed -i`: on macOS, `sed -i -E` writes a `<file>-E` backup beside each file it edits.",
    "- Every deviation from the planned file lists (a planned file not touched, an unplanned (non-optional) file changed, a rename or a deletion) is justified after the gates, in the handoff turn.",
    "",
    ...renderGateSection(gateSteps, beforeGate ?? []),
    "## Required output",
    "",
    "At the end, produce `.phax-context/summary.md`, a concise record of what happened in the phase.",
    "",
    "The phase handoff is not written in this turn. Once the gates pass and phax commits the phase, it resumes this session for a separate handoff turn, in which you fill `.phax-context/handoff.json` through `phax handoff` commands.",
    "",
    "`summary.md` should use this format:",
    "",
    "# Phase summary",
    "",
    "## Completed",
    "",
    "## Decisions made",
    "",
    "## Files changed",
    "",
    "## Important constraints preserved",
    "",
    "## Known limitations",
    "",
    "## Follow-up for next phase",
  ].join("\n");
}
