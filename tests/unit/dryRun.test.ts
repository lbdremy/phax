import { Result } from "effect";
import { describe, it, expect } from "vitest";
import { buildDryRunReport, formatDryRunReport } from "../../src/app/dryRun.js";
import { appliedWithoutFinish, resolveCallFinish } from "../../src/app/runPreflight.js";
import type { PhaxPlan } from "../../src/schemas/phaxPlan.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { resolveRecordsConfig } from "../../src/schemas/recordsConfig.js";
import { DEFAULT_SECURITY_PROFILE } from "../../src/schemas/securityConfig.js";

const minimalPlan: PhaxPlan = {
  run: {
    shortName: "test-run",
    title: "Test Run",
    branch: "feat/test",
    requiredCommands: [],
    gateProfile: "full",
  },
  phases: [
    {
      id: "phase-01",
      title: "First phase",
      model: "claude-sonnet-4-6",
      effort: "medium",
      planMarkdownAnchor: "#phase-01",
      plannedFilesToCreate: [],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
      mode: "headless",
      acceptance: null,
      testLines: [],
      commit: { subject: "feat: add thing", body: "" },
    },
  ],
};

const minimalConfig: ResolvedConfig = {
  stateRoot: "/home/user/.phax",
  namespace: "test-project",
  extractPlanModel: "claude-sonnet-4-6",
  extractPlanEffort: "medium",
  raw: {
    name: "test-project",
    state: { root: "/home/user/.phax" },
    agent: { extractPlan: { model: "claude-sonnet-4-6", effort: "medium" } },
    beforeGate: [],
    gateProfiles: {
      full: {
        protectedPaths: [],
        beforeGate: [],
        steps: [{ command: "pnpm test", surface: "local", firing: "every-phase", output: "log" }],
      },
    },
  },
  security: {
    profile: "secure",
    filesystem: { allowRead: [], allowWrite: [] },
    network: { profile: "provider-only" },
    mcp: { mode: "disabled", allow: [] },
    agentCommands: [],
  },
  repoRoot: "/home/user/project",
  maxFixAttempts: 1,
  fileReconciliationMode: "report_only",
  publish: {
    auto: false,
    remote: "origin",
    provider: "github",
    pushBranch: true,
    createPullRequest: true,
  },
  complianceReview: { enabled: false, model: "claude-sonnet-4-6", effort: "medium" },
  codeReview: resolveCodeReviewConfig(undefined),
  authoring: resolveAuthoringConfig(undefined),
  records: resolveRecordsConfig(undefined),
};

/** The settings a call without --finish applies over minimalConfig. */
const noFinish = appliedWithoutFinish(minimalConfig);

describe("buildDryRunReport / formatDryRunReport", () => {
  it("report includes qualifiedName composed from namespace and shortName", () => {
    const report = buildDryRunReport(minimalPlan, minimalConfig, "full", noFinish);
    expect(report.qualifiedName).toBe("test-project.test-run");
  });

  it("formatted output shows the qualified name as the run identity", () => {
    const report = buildDryRunReport(minimalPlan, minimalConfig, "full", noFinish);
    const output = formatDryRunReport(report);
    expect(output).toContain("Dry run: test-project.test-run");
  });

  it("does not include Priority line when providerPriorityOverride is absent", () => {
    const report = buildDryRunReport(minimalPlan, minimalConfig, "full", noFinish);
    expect(report.providerPriorityOverride).toBeUndefined();
    const output = formatDryRunReport(report);
    expect(output).not.toContain("Priority:");
  });

  it("includes providerPriorityOverride in the report when provided", () => {
    const override = ["mistral-vibe", "claude-code"];
    const report = buildDryRunReport(minimalPlan, minimalConfig, "full", noFinish, override);
    expect(report.providerPriorityOverride).toEqual(override);
  });

  it("renders the Priority line with arrow-separated ids and (override) suffix", () => {
    const override = ["mistral-vibe", "claude-code"];
    const report = buildDryRunReport(minimalPlan, minimalConfig, "full", noFinish, override);
    const output = formatDryRunReport(report);
    expect(output).toContain("Priority:     mistral-vibe → claude-code (override)");
  });

  it("renders a single-provider override correctly", () => {
    const report = buildDryRunReport(minimalPlan, minimalConfig, "full", noFinish, ["codex-cli"]);
    const output = formatDryRunReport(report);
    expect(output).toContain("Priority:     codex-cli (override)");
  });

  it("includes securityMode in the report", () => {
    const report = buildDryRunReport(minimalPlan, minimalConfig, "full", noFinish);
    expect(report.securityMode).toBe(DEFAULT_SECURITY_PROFILE);
  });

  it("uses passed securityMode over config default", () => {
    const report = buildDryRunReport(
      minimalPlan,
      minimalConfig,
      "full",
      noFinish,
      undefined,
      "unsafe",
    );
    expect(report.securityMode).toBe("unsafe");
  });

  it("renders security mode in formatted output", () => {
    const report = buildDryRunReport(minimalPlan, minimalConfig, "full", noFinish);
    const output = formatDryRunReport(report);
    expect(output).toContain(`Security:     ${DEFAULT_SECURITY_PROFILE}`);
  });

  it("renders unsafe security mode in formatted output", () => {
    const report = buildDryRunReport(
      minimalPlan,
      minimalConfig,
      "full",
      noFinish,
      undefined,
      "unsafe",
    );
    const output = formatDryRunReport(report);
    expect(output).toContain("Security:     unsafe");
  });

  it("includes empty agentCommands and requiredCommands in report", () => {
    const report = buildDryRunReport(minimalPlan, minimalConfig, "full", noFinish);
    expect(report.agentCommands).toEqual([]);
    expect(report.requiredCommands).toEqual([]);
    expect(report.uncoveredRequiredCommands).toEqual([]);
  });

  it("renders (none) for empty agentCommands and requiredCommands", () => {
    const report = buildDryRunReport(minimalPlan, minimalConfig, "full", noFinish);
    const output = formatDryRunReport(report);
    expect(output).toContain("Agent commands (security.agentCommands):");
    expect(output).toContain("Required commands (plan.run.requiredCommands):");
  });

  it("lists the prefixes the profile's partial commands allow, or (none)", () => {
    expect(buildDryRunReport(minimalPlan, minimalConfig, "full", noFinish).partialPrefixes).toEqual(
      [],
    );
    expect(
      formatDryRunReport(buildDryRunReport(minimalPlan, minimalConfig, "full", noFinish)),
    ).toContain("Partial command prefixes (gate steps' partial):\n  (none)");
    const withPartial: ResolvedConfig = {
      ...minimalConfig,
      raw: {
        ...minimalConfig.raw,
        beforeGate: [],
        gateProfiles: {
          full: {
            protectedPaths: [],
            beforeGate: [],
            steps: [
              {
                command: "pnpm lint",
                surface: "local",
                firing: "every-phase",
                output: "log",
                partial: {
                  files: "pnpm exec oxlint <files>",
                  diff: "git diff --name-only --diff-filter=d | xargs -r pnpm exec oxlint",
                },
              },
            ],
          },
        },
      },
    };
    const report = buildDryRunReport(minimalPlan, withPartial, "full", noFinish);
    expect(report.partialPrefixes).toEqual([
      "pnpm exec oxlint",
      "git diff --name-only --diff-filter=d",
      "xargs -r pnpm exec oxlint",
    ]);
    expect(formatDryRunReport(report)).toContain(
      "Partial command prefixes (gate steps' partial):\n  pnpm exec oxlint\n  git diff --name-only --diff-filter=d\n  xargs -r pnpm exec oxlint\n",
    );
  });

  it("reports uncovered required commands and preflight warning", () => {
    const planWithRequired: PhaxPlan = {
      ...minimalPlan,
      run: { ...minimalPlan.run, requiredCommands: ["deno fmt"] },
    };
    const report = buildDryRunReport(planWithRequired, minimalConfig, "full", noFinish);
    expect(report.requiredCommands).toEqual(["deno fmt"]);
    expect(report.uncoveredRequiredCommands).toEqual(["deno fmt"]);
    const output = formatDryRunReport(report);
    expect(output).toContain("✗ deno fmt");
    expect(output).toContain("Preflight will fail");
  });

  it("marks covered required commands with a check", () => {
    const planWithRequired: PhaxPlan = {
      ...minimalPlan,
      run: { ...minimalPlan.run, requiredCommands: ["pnpm test"] },
    };
    const configWithAgentCmd = {
      ...minimalConfig,
      security: { ...minimalConfig.security, agentCommands: ["pnpm test"] },
    };
    const report = buildDryRunReport(
      planWithRequired,
      configWithAgentCmd as typeof minimalConfig,
      "full",
      noFinish,
    );
    expect(report.uncoveredRequiredCommands).toEqual([]);
    const output = formatDryRunReport(report);
    expect(output).toContain("✓ pnpm test");
    expect(output).not.toContain("Preflight will fail");
  });

  it("names the given profile and takes its steps, whatever its position in phax.json", () => {
    const twoProfiles: ResolvedConfig = {
      ...minimalConfig,
      raw: {
        ...minimalConfig.raw,
        beforeGate: [],
        gateProfiles: {
          ...minimalConfig.raw.gateProfiles,
          light: {
            protectedPaths: [],
            beforeGate: [],
            steps: [
              { command: "pnpm lint", surface: "local", firing: "every-phase", output: "log" },
            ],
          },
        },
      },
    };
    const report = buildDryRunReport(minimalPlan, twoProfiles, "light", noFinish);
    expect(report.gateProfileId).toBe("light");
    expect(report.gateCommands).toEqual(["pnpm lint"]);
    expect(formatDryRunReport(report)).toContain("Gate profile: light");
  });

  describe("skill edit grants", () => {
    const planWithSkill: PhaxPlan = {
      ...minimalPlan,
      phases: [
        {
          ...minimalPlan.phases[0],
          plannedFilesToEdit: [".claude/skills/foo/SKILL.md", "src/x.ts"],
        },
      ],
    };

    it("lists per-phase grants and flags missing consent", () => {
      const report = buildDryRunReport(planWithSkill, minimalConfig, "full", noFinish);
      expect(report.phases[0]?.skillEditGrants).toEqual([".claude/skills/foo/SKILL.md"]);
      expect(report.skillEditConsentMissing).toBe(true);
      const output = formatDryRunReport(report);
      expect(output).toContain("skill edits: .claude/skills/foo/SKILL.md");
      expect(output).toContain("requires --allow-skill-edits");
    });

    it("does not flag consent when --allow-skill-edits is given", () => {
      const report = buildDryRunReport(
        planWithSkill,
        minimalConfig,
        "full",
        noFinish,
        undefined,
        undefined,
        true,
      );
      expect(report.skillEditConsentMissing).toBe(false);
      const output = formatDryRunReport(report);
      expect(output).toContain("skill edits: .claude/skills/foo/SKILL.md");
      expect(output).not.toContain("--allow-skill-edits");
    });

    it("shows no grants and no warning for a plan without skill files", () => {
      const report = buildDryRunReport(minimalPlan, minimalConfig, "full", noFinish);
      expect(report.phases[0]?.skillEditGrants).toEqual([]);
      expect(report.skillEditConsentMissing).toBe(false);
      expect(formatDryRunReport(report)).not.toContain("skill edits");
    });
  });
});

describe("the hold in the dry run", () => {
  const phaseOf = (id: string): PhaxPlan["phases"][number] => ({
    ...minimalPlan.phases[0]!,
    id,
    planMarkdownAnchor: `#${id}`,
  });
  const fourPhases: PhaxPlan = {
    ...minimalPlan,
    phases: ["phase-01", "phase-02", "phase-03", "phase-04"].map(
      phaseOf,
    ) as unknown as PhaxPlan["phases"],
  };
  const report = (hold?: Parameters<typeof buildDryRunReport>[7]) =>
    buildDryRunReport(
      fourPhases,
      minimalConfig,
      "full",
      noFinish,
      undefined,
      undefined,
      false,
      hold,
    );

  it("prints Hold: none for a run without --hold", () => {
    expect(formatDryRunReport(report())).toContain("Hold: none");
  });

  it("prints the resolved selection and its phases in plan order", () => {
    const listed = report({ kind: "listed", phases: ["phase-03", "phase-02"] });
    expect(listed.holdFindings).toEqual([]);
    expect(formatDryRunReport(listed)).toContain("Hold: listed — phase-02, phase-03");
  });

  it("prints every phase a bare --hold selects", () => {
    expect(formatDryRunReport(report({ kind: "all" }))).toContain(
      "Hold: all — phase-01, phase-02, phase-03",
    );
  });

  it("prints the hold check's errors under the hold line", () => {
    const lines = formatDryRunReport(
      report({ kind: "listed", phases: ["phase-04", "phase-09"] }),
    ).split("\n");
    const at = lines.indexOf("Hold: listed");
    expect(at).toBeGreaterThan(-1);
    expect(lines.slice(at + 1, at + 3)).toEqual([
      "  phase-04  is the final phase, which already stays open in `review_open`",
      "  phase-09  is not a phase of this plan",
    ]);
  });
});

describe("the finish in the dry run", () => {
  // profile-accepted: the finish line after the security line, then each applied setting with its
  // source: the finish by its id, or the phax.json key the project's value comes from.
  const lines = (config: ResolvedConfig, finish: Parameters<typeof buildDryRunReport>[3]) => {
    const all = formatDryRunReport(buildDryRunReport(minimalPlan, config, "full", finish)).split(
      "\n",
    );
    const at = all.findIndex((line) => line.startsWith("  Security:"));
    return all.slice(at, at + 5);
  };

  it("names no finish and the project's key of each setting without --finish", () => {
    expect(lines(minimalConfig, noFinish)).toEqual([
      `  Security:     ${DEFAULT_SECURITY_PROFILE}`,
      "  Finish:       none",
      "                compliance review: off (phax.json review.compliance.enabled) · code review: off (phax.json review.code.enabled)",
      "                publish: none (phax.json publish)",
      "  Run path:     /home/user/.phax/runs/test-project.test-run",
    ]);
  });

  it("names the finish and, for each setting it sets, the finish as its source", () => {
    const withFinishes: ResolvedConfig = {
      ...minimalConfig,
      raw: {
        ...minimalConfig.raw,
        finishes: { light: { complianceReview: false, publish: "none" } },
      },
      complianceReview: { ...minimalConfig.complianceReview, enabled: true },
      codeReview: { ...minimalConfig.codeReview, enabled: true },
      publish: { ...minimalConfig.publish, auto: true },
    };
    const light = Result.getOrThrow(resolveCallFinish(withFinishes, "light"));
    const report = buildDryRunReport(minimalPlan, withFinishes, "full", light);
    expect(report.finish).toEqual(light);
    expect(lines(withFinishes, light)).toEqual([
      `  Security:     ${DEFAULT_SECURITY_PROFILE}`,
      "  Finish:       light",
      "                compliance review: off (finish light) · code review: on (phax.json review.code.enabled)",
      "                publish: none (finish light)",
      "  Run path:     /home/user/.phax/runs/test-project.test-run",
    ]);
  });
});
