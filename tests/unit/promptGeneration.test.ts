import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { buildPhasePrompt } from "../../src/app/promptGeneration.js";
import { locatePlanSections } from "../../src/domain/plan/sections.js";
import type { GateStep } from "../../src/schemas/phaxConfig.js";
import type { PhaxPlan, PhaxPlanPhase } from "../../src/schemas/phaxPlan.js";

function phase(n: number, title: string, files: Partial<PhaxPlanPhase> = {}): PhaxPlanPhase {
  const id = `phase-0${n}`;
  return {
    id,
    title,
    model: "claude-sonnet-4-6",
    effort: "medium",
    planMarkdownAnchor: `#${id}-made-up`,
    plannedFilesToCreate: [],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    mode: "headless",
    acceptance: null,
    testLines: [],
    commit: {
      subject: `feat: ${title.toLowerCase()}`,
      body: `Commit body of ${id}.`,
    },
    ...files,
  };
}

const phases: PhaxPlan["phases"] = [
  phase(1, "Add the parser", { plannedFilesToCreate: ["src/parser.ts"] }),
  phase(2, "Wire the parser", { plannedFilesToEdit: ["src/cli.ts"] }),
  phase(3, "Report errors", {
    model: "claude-opus-4-6",
    effort: "high",
    plannedFilesToCreate: ["src/report.ts"],
    plannedFilesToEdit: ["src/cli.ts"],
    optionalFilesToEdit: ["src/optional.ts"],
    testLines: [
      {
        guarantee: "a parse error names its line",
        size: "small",
        technique: "example",
        oracle: "the expected message",
        loop: "in-phase",
        criterion: null,
      },
    ],
  }),
  phase(4, "Document it", { plannedFilesToEdit: ["README.md"] }),
];

/** The current phase as the prompt shows it: the phase prompt does not act on test lines. */
function shownPhase(p: PhaxPlanPhase): Omit<PhaxPlanPhase, "testLines"> {
  const { testLines: _lines, ...shown } = p;
  return shown;
}

const samplePlan: PhaxPlan = {
  run: {
    shortName: "my-run",
    title: "My Run",
    branch: "feature/my-run",
    requiredCommands: [],
    gateProfile: "standard",
  },
  phases,
};

const PLAN_MD = [
  "---",
  "status: Approved",
  "---",
  "# My Run",
  "",
  "Shared preamble line.",
  "",
  "## Technical arbitrations",
  "",
  "- A made-up arbitration.",
  "",
  ...phases.flatMap((p) => [
    `## ${p.id} — ${p.title} {${p.planMarkdownAnchor}}`,
    "",
    `Instruction line of ${p.id}.`,
    "",
  ]),
].join("\n");

const located = locatePlanSections(PLAN_MD, samplePlan.phases);
if (Result.isFailure(located))
  throw new Error(`fixture plan.md is unlocatable: ${located.failure}`);
const planSections = located.success;

const phase03 = phases[2]!;

function sectionOf(p: PhaxPlanPhase): string {
  return planSections.sections.get(p.id)!;
}

const sampleGateSteps: readonly GateStep[] = [
  { command: "pnpm typecheck", surface: "local", firing: "every-phase", output: "log" },
  { command: "pnpm build", surface: "product", firing: "terminal", output: "log" },
];

const base = {
  planPreamble: planSections.preamble,
  phaseSection: sectionOf(phase03),
  plan: samplePlan,
  currentPhase: phase03,
  gateSteps: sampleGateSteps,
  acceptanceRole: null,
  previousHandoff: { kind: "first-phase" } as const,
};

// The body of the `## Previous phase handoff` section.
function previousHandoffSection(prompt: string): string {
  const start =
    prompt.indexOf("## Previous phase handoff\n\n") + "## Previous phase handoff\n\n".length;
  return prompt.slice(start, prompt.indexOf("\n\n## Current phase", start));
}

function pairPrompts(project: { acceptancePhase: string; passingPhase: string; files: string[] }) {
  const pair = { ...project };
  return {
    acceptance: buildPhasePrompt({ ...base, acceptanceRole: { role: "acceptance", pair } }),
    passing: buildPhasePrompt({ ...base, acceptanceRole: { role: "passing", pair } }),
  };
}

describe("buildPhasePrompt", () => {
  it("places the Gate section between Execution rules and Required output, with no rerun sentence", () => {
    const prompt = buildPhasePrompt(base);
    const rules = prompt.indexOf("## Execution rules");
    const gate = prompt.indexOf("## Gate");
    const output = prompt.indexOf("## Required output");
    expect(rules).toBeGreaterThan(-1);
    expect(gate).toBeGreaterThan(rules);
    expect(output).toBeGreaterThan(gate);
    expect(prompt).toContain("- local: pnpm typecheck\n- product: pnpm build");
    expect(prompt).not.toContain("Run the gate commands again");
  });

  it("contains the execute-phase heading", () => {
    expect(buildPhasePrompt(base)).toContain("# Execute one implementation phase");
  });

  it("carries the preamble and its own section verbatim, and no other phase's instructions", () => {
    const prompt = buildPhasePrompt(base);
    expect(prompt).toContain(planSections.preamble);
    expect(prompt).toContain(sectionOf(phase03));
    expect(prompt).toContain("Instruction line of phase-03.");
    for (const id of ["phase-01", "phase-02", "phase-04"]) {
      expect(prompt).not.toContain(`Instruction line of ${id}.`);
    }
    expect(prompt).not.toContain("status: Approved");
  });

  it("has no whole-plan sections and no other phase's commit body", () => {
    const prompt = buildPhasePrompt(base);
    expect(prompt).not.toContain("## Machine-readable execution plan");
    expect(prompt).not.toContain("## Human-readable approved plan");
    for (const id of ["phase-01", "phase-02", "phase-04"]) {
      expect(prompt).not.toContain(`Commit body of ${id}.`);
    }
  });

  it("carries the current phase's definition", () => {
    const prompt = buildPhasePrompt(base);
    expect(prompt).toContain(
      `## Current phase\n\n${JSON.stringify(shownPhase(phase03), null, 2)}\n`,
    );
    expect(prompt).toContain('"src/report.ts"');
    expect(prompt).toContain('"subject": "feat: report errors"');
    expect(prompt).toContain('"body": "Commit body of phase-03."');
    expect(prompt).toContain('"model": "claude-opus-4-6"');
    expect(prompt).toContain('"effort": "high"');
  });

  it("shows the current phase without its testLines key (test-strategy §7)", () => {
    const prompt = buildPhasePrompt(base);
    expect(phase03.testLines).toHaveLength(1);
    const json = prompt.slice(
      prompt.indexOf("## Current phase"),
      prompt.indexOf("## Execution rules"),
    );
    expect(json).not.toContain("testLines");
    expect(json).not.toContain("a parse error names its line");
  });

  it("outlines every phase and marks the current one", () => {
    const prompt = buildPhasePrompt(base);
    const outline = prompt.slice(
      prompt.indexOf("## Plan outline"),
      prompt.indexOf("## Approved plan: current phase"),
    );
    expect(outline).toContain("- phase-01 — Add the parser\n");
    expect(outline).toContain("- phase-02 — Wire the parser\n");
    expect(outline).toContain("- phase-03 — Report errors ← current phase\n");
    expect(outline).toContain("- phase-04 — Document it\n");
    expect(outline.match(/← current phase/g)).toHaveLength(1);
  });

  it("names .phax-context/plan.md", () => {
    expect(buildPhasePrompt(base)).toContain(
      "The full plan is at `.phax-context/plan.md`; read it only when this phase needs another phase's detail.",
    );
  });

  it("orders its sections", () => {
    const prompt = buildPhasePrompt(base);
    const headings = [
      "## Source intent/spec document",
      "## Approved plan: shared preamble",
      "## Plan outline",
      "## Approved plan: current phase",
      "## Previous phase handoff",
      "## Current phase\n",
      "## Execution rules",
      "## Required output",
    ];
    const offsets = headings.map((h) => prompt.indexOf(h));
    expect(offsets.every((o) => o >= 0)).toBe(true);
    expect(offsets).toEqual(offsets.toSorted((a, b) => a - b));
  });

  it("asks for summary.md alone in Required output: the handoff is a separate turn through phax handoff", () => {
    const prompt = buildPhasePrompt(base);
    const requiredOutput = prompt.slice(prompt.indexOf("## Required output"));
    expect(requiredOutput).toContain(
      "At the end, produce `.phax-context/summary.md`, a concise record of what happened in the phase.",
    );
    expect(requiredOutput).toContain(
      "The phase handoff is not written in this turn. Once the gates pass and phax commits the phase, it resumes this session for a separate handoff turn, in which you fill `.phax-context/handoff.json` through `phax handoff` commands.",
    );
    // No Markdown handoff, its four sections, or the guidance for them.
    expect(prompt).not.toContain("phase-handoff.md");
    expect(prompt).not.toContain("## What the next phase needs to know");
    expect(prompt).not.toContain("150–400 words");
    expect(prompt).not.toContain("phax-plan.json");
  });

  it("says (no previous phase) for the first phase", () => {
    expect(previousHandoffSection(buildPhasePrompt(base))).toBe("(no previous phase)");
  });

  it("injects the previous handoff's text when it is present", () => {
    const handoff = "## Phase completed\n\nPhase 00 is done.";
    const prompt = buildPhasePrompt({
      ...base,
      previousHandoff: { kind: "present", text: handoff },
    });
    expect(previousHandoffSection(prompt)).toBe(handoff);
    expect(prompt).not.toContain("(no previous phase)");
  });

  it("names the phase whose handoff is missing, never as a first phase", () => {
    const prompt = buildPhasePrompt({
      ...base,
      previousHandoff: { kind: "missing", phaseId: "phase-02" },
    });
    expect(previousHandoffSection(prompt)).toBe(
      "(The handoff of phase-02 is missing: that phase committed, but phax holds no phase-handoff.md for it. Read its commit on this branch for what it delivered.)",
    );
    expect(prompt).not.toContain("(no previous phase)");
  });

  it("says a skipped previous phase has no handoff and no commit, never that it is missing", () => {
    const prompt = buildPhasePrompt({
      ...base,
      previousHandoff: { kind: "skipped", phaseId: "phase-02" },
    });
    expect(previousHandoffSection(prompt)).toBe(
      "(phase-02 was skipped: it produced no changes, so it has no handoff and no commit. Read the earlier commits on this branch for what came before.)",
    );
    expect(prompt).not.toContain("is missing");
    expect(prompt).not.toContain("(no previous phase)");
  });

  it("includes required output instructions", () => {
    const prompt = buildPhasePrompt(base);
    expect(prompt).toContain(
      "Write `summary.md` inside `.phax-context/` (gitignored phax metadata folder), not at the worktree root.",
    );
    expect(prompt).toContain("phax handoff");
  });

  it("includes scope-restriction rules", () => {
    const prompt = buildPhasePrompt(base);
    expect(prompt).toContain("Do not broaden the scope");
    expect(prompt).toContain("Do not add speculative features");
  });

  it("produces the same output for the same inputs (deterministic)", () => {
    expect(buildPhasePrompt(base)).toBe(buildPhasePrompt(base));
  });

  it("says each deviation is justified in the handoff turn", () => {
    const prompt = buildPhasePrompt(base);
    expect(prompt).toContain(
      "- Every deviation from the planned file lists (a planned file not touched, an unplanned (non-optional) file changed, a rename or a deletion) is justified after the gates, in the handoff turn.",
    );
  });

  it("does not include the reconciliation section when previousReconciliation is absent", () => {
    expect(buildPhasePrompt(base)).not.toContain("## Previous phase file reconciliation");
  });

  it("includes the reconciliation section when previousReconciliation is provided", () => {
    const reconciliation = "## PHAX File Reconciliation\n\nNo deviations.";
    const prompt = buildPhasePrompt({ ...base, previousReconciliation: reconciliation });
    expect(prompt).toContain("## Previous phase file reconciliation");
    expect(prompt).toContain("No deviations.");
  });

  it("leaves the prompt byte-identical without a closed stop", () => {
    expect(buildPhasePrompt({ ...base, reviewCorrections: [] })).toBe(buildPhasePrompt(base));
    expect(buildPhasePrompt(base)).not.toContain("## Review corrections");
  });

  it("puts the review corrections right after the previous phase handoff", () => {
    const prompt = buildPhasePrompt({
      ...base,
      previousHandoff: { kind: "present", text: "phase-02 handoff text" },
      previousReconciliation: "## PHAX File Reconciliation\n\nNo deviations.",
      reviewCorrections: [
        {
          phaseId: "phase-03",
          cause: "declared",
          handoff: "## What was corrected\n\nThe header reads invoice_no.\n",
          changedFiles: ["src/export/invoiceRow.ts"],
        },
      ],
    });
    const handoffAt = prompt.indexOf("phase-02 handoff text");
    const correctionsAt = prompt.indexOf("## Review corrections");
    expect(handoffAt).toBeGreaterThan(prompt.indexOf("## Previous phase handoff"));
    expect(correctionsAt).toBeGreaterThan(handoffAt);
    expect(prompt.indexOf("## Previous phase file reconciliation")).toBeGreaterThan(correctionsAt);
    expect(prompt).toContain(
      "Where this section disagrees with an earlier phase's handoff, this section wins. Your own plan section still binds.",
    );
    expect(prompt).toContain("### phase-03 (interactive)\n\n## What was corrected");
    expect(prompt).toContain("- src/export/invoiceRow.ts");
  });

  it("places the brief section between the current phase JSON and the execution rules", () => {
    const briefSection = "## Brief for this phase\n\nA made-up brief.";
    const prompt = buildPhasePrompt({ ...base, briefSection });
    expect(prompt).toContain(
      `${JSON.stringify(shownPhase(phase03), null, 2)}\n\n${briefSection}\n\n## Execution rules\n`,
    );
  });

  it("is byte-identical without a brief section", () => {
    const prompt = buildPhasePrompt({ ...base, briefSection: undefined });
    expect(prompt).toBe(buildPhasePrompt(base));
    expect(prompt).not.toContain("## Brief for this phase");
    expect(prompt).toContain(
      `${JSON.stringify(shownPhase(phase03), null, 2)}\n\n## Execution rules\n`,
    );
  });

  it("lists the protected globs right before the execution rules", () => {
    const prompt = buildPhasePrompt({
      ...base,
      protectedPaths: ["**/steme.baseline.json", "config/*.json", "pkg/phax.json"],
    });
    expect(prompt).toContain(
      [
        "## Protected paths",
        "",
        "These files are the operator's decision. No phase may create, change, delete or rename them, by any tool or command.",
        "",
        "- **/steme.baseline.json",
        "- config/*.json",
        "- pkg/phax.json",
        "",
        "If a hole cannot be fixed in the code, leave the gate failing and explain the hole in your reply. Never accept it in a protected file, and never work around it.",
        "",
        "## Execution rules",
        "",
      ].join("\n"),
    );
  });

  it("puts the protected paths after a brief section", () => {
    const briefSection = "## Brief for this phase\n\nA made-up brief.";
    const prompt = buildPhasePrompt({ ...base, briefSection, protectedPaths: ["phax.json"] });
    expect(prompt.indexOf(briefSection)).toBeLessThan(prompt.indexOf("## Protected paths"));
    expect(prompt.indexOf("## Protected paths")).toBeLessThan(prompt.indexOf("## Execution rules"));
  });

  it("carries no protected-paths section, byte for byte, when nothing is declared", () => {
    const prompt = buildPhasePrompt({ ...base, protectedPaths: undefined });
    expect(prompt).toBe(buildPhasePrompt(base));
    expect(prompt).not.toContain("## Protected paths");
  });

  it("a null acceptance role adds no section", () => {
    expect(buildPhasePrompt(base)).not.toContain("## Acceptance role");
  });

  it("states the acceptance phase's role right after the current phase section", () => {
    const { acceptance } = pairPrompts({
      acceptancePhase: "phase-02",
      passingPhase: "phase-03",
      files: ["tests/refunds.test.ts", "tests/prune.test.ts"],
    });
    expect(acceptance).toContain(
      "## Acceptance role\n\nThis phase writes the acceptance tests that phase-03 will pass. In the acceptance test files (tests/refunds.test.ts, tests/prune.test.ts), every test you add or modify must carry your test framework's expected-failure marker, so that the test command stays green. You may delete tests. The acceptance provider checks this at the gate.\n\n## Previous phase handoff",
    );
    expect(acceptance.indexOf("## Approved plan: current phase")).toBeLessThan(
      acceptance.indexOf("## Acceptance role"),
    );
  });

  it("states the passing phase's role", () => {
    const { passing } = pairPrompts({
      acceptancePhase: "phase-02",
      passingPhase: "phase-03",
      files: ["tests/refunds.test.ts"],
    });
    expect(passing).toContain(
      "This phase passes the acceptance tests phase-02 wrote. In the acceptance test files (tests/refunds.test.ts), the only change allowed is removing every expected-failure marker. Make the implementation pass the acceptance tests as written. If an acceptance test cannot pass unchanged, stop and say so in the handoff: that is a spec question, not a bug to work around.",
    );
  });

  it("names no framework or marker, and differs across projects only by names", () => {
    const a = pairPrompts({
      acceptancePhase: "phase-02",
      passingPhase: "phase-03",
      files: ["tests/refunds.test.ts"],
    });
    const b = pairPrompts({
      acceptancePhase: "phase-02",
      passingPhase: "phase-03",
      files: ["tests/prune.test.ts"],
    });
    for (const prompt of [a.acceptance, a.passing, b.acceptance, b.passing]) {
      // The gate contract's own sentence says "If a step fails"; only it is exempt.
      const withoutContract = prompt.replace(
        "If a step fails, phax resumes this same session with its output and you fix it here.",
        "",
      );
      expect(withoutContract).not.toMatch(/\bfails\b|xfail|vitest|pytest|jest/i);
    }
    expect(a.acceptance.replace("refunds", "prune")).toBe(b.acceptance);
    expect(a.passing.replace("refunds", "prune")).toBe(b.passing);
  });

  it("matches the expected snapshot", () => {
    const prompt = buildPhasePrompt({
      ...base,
      previousHandoff: {
        kind: "present",
        text: "# Phase handoff\n\n## Phase completed\n\nAll done.",
      },
    });
    expect(prompt).toMatchSnapshot();
  });
});
