import { describe, expect, it } from "vitest";
import { buildPhasePrompt } from "../../src/app/promptGeneration.js";
import type { PhaxPlan, PhaxPlanPhase } from "../../src/schemas/phaxPlan.js";

const phase: PhaxPlanPhase = {
  id: "phase-01",
  title: "Only phase",
  model: "claude-sonnet-4-6",
  effort: "medium",
  planMarkdownAnchor: "#phase-01-only",
  plannedFilesToCreate: ["src/a.ts"],
  plannedFilesToEdit: [],
  optionalFilesToEdit: [],
  mode: "headless",
  acceptance: null,
  testLines: [],
  commit: { subject: "feat: only", body: "Body." },
};

const plan: PhaxPlan = {
  run: {
    shortName: "my-run",
    title: "My Run",
    branch: "feature/my-run",
    requiredCommands: [],
    gateProfile: "standard",
  },
  phases: [phase],
};

function executionRules(prompt: string): string {
  const start = prompt.indexOf("## Execution rules");
  const next = prompt.indexOf("\n## ", start + 1);
  return prompt.slice(start, next === -1 ? undefined : next);
}

describe("phase prompt file-tools rule", () => {
  // ac-prompt-file-tools
  it.fails("tells the agent to edit with its file tools, naming sed -i and the <file>-E backup", () => {
    const prompt = buildPhasePrompt({
      planPreamble: "Preamble.",
      phaseSection: "Instructions.",
      plan,
      currentPhase: phase,
      gateSteps: [],
      acceptanceRole: null,
      previousHandoff: { kind: "first-phase" },
    });
    const section = executionRules(prompt);
    expect(section).not.toBe("");
    const line = section
      .split("\n")
      .find((l) => l.includes("sed -i") && l.includes("<file>-E") && l.includes("file tools"));
    expect(line).toBeDefined();
  });
});
