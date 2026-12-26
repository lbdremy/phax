import { readFileSync } from "node:fs";
import { Result } from "effect";
import { describe, it, expect } from "vitest";
import { stepCommandStrings } from "../../src/domain/gate/stepCommand.js";
import { readPhaxConfigFile } from "../../src/schemas/persisted.js";
import {
  structureFindings,
  plannedPaths,
  filePlanFindings,
  commandFindings,
  instructionCommandFindings,
  protectedPlannedFindings,
  modelFindings,
  hasLintErrors,
  advisoryFindings,
  auditorFailureFinding,
  lineageFindings,
  reasonLabelFindings,
  sequenceGapFindings,
  testLineDepartureFindings,
  unlocatableFindings,
  type LintCheck,
  type LintFinding,
  type LintSeverity,
  type FilePlanPhase,
} from "../../src/domain/plan/lint.js";
import type { ProtectedList } from "../../src/domain/security/protectedPaths.js";
import { readPhaseHeaders } from "../../src/domain/plan/phaseHeader.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";

// Conforming plan: extractPlanDeterministic parses this without the LLM.
// Reused verbatim from tests/unit/loadOrExtractPlan.test.ts.
const CONFORMING_PLAN = `# Test Plan

## Gate profile

\`standard\`

## Required commands

- (none)

## phase-01 — First Phase {#phase-01-first}

**Recommended model:** claude-sonnet-4-6
**Recommended effort:** medium

### Planned files to create

- (none)

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Commit subject

feat(test): do thing

### Commit body

Does the thing.

---
`;

describe("structureFindings", () => {
  it("returns [] for a conforming plan", () => {
    expect(structureFindings(CONFORMING_PLAN)).toEqual([]);
  });

  it("maps every structural error to an error finding on the structure check", () => {
    const nonConforming = CONFORMING_PLAN.replace("## Required commands\n\n- (none)\n\n", "");

    const findings = structureFindings(nonConforming);

    expect(findings).toEqual([
      {
        severity: "error",
        check: "structure",
        phase: null,
        message: "the `## Required commands` section is missing",
      },
    ]);
  });

  it.each([
    ["no gate-profile declaration", "", "the plan declares no gate profile in `## Gate profile`"],
    [
      "a doubled gate-profile declaration",
      "## Gate profile\n\n`standard`\n\n## Gate profile\n\nlight\n\n",
      "the plan declares more than one gate profile in `## Gate profile`",
    ],
  ])("reports %s as a plan-level structure error", (_, declaration, message) => {
    const plan = CONFORMING_PLAN.replace("## Gate profile\n\n`standard`\n\n", declaration);
    expect(structureFindings(plan)).toEqual([
      { severity: "error", check: "structure", phase: null, message },
    ]);
  });

  it("only produces findings within the closed severity and check vocabulary", () => {
    const severities: readonly LintSeverity[] = ["error", "warning"];
    const checks: readonly LintCheck[] = ["structure", "files", "commands", "models"];
    for (const finding of structureFindings(CONFORMING_PLAN.replace("- (none)\n\n", ""))) {
      expect(severities).toContain(finding.severity);
      expect(checks).toContain(finding.check);
    }
  });
});

const PHASE_03_SECTION = CONFORMING_PLAN.slice(CONFORMING_PLAN.indexOf("## phase-01"))
  .replace(
    "## phase-01 — First Phase {#phase-01-first}",
    "## phase-03 — Third Phase {#phase-03-third}",
  )
  .replace("do thing", "do the third thing");

function missingSection(phaseId: string) {
  return {
    severity: "error",
    check: "structure",
    phase: phaseId,
    message: `plan.md has no section for \`${phaseId}\`, which needs a \`## ${phaseId} — …\` heading`,
  };
}

describe("testLineDepartureFindings", () => {
  const line = {
    guarantee: "it works",
    size: "small",
    technique: "example",
    oracle: "the result",
    loop: "in-phase",
    criterion: null,
  } as const;

  it("reports one tests error per phase with a departure, naming its first one, in plan order", () => {
    expect(
      testLineDepartureFindings([
        { phase: "phase-01", lines: [{ item: 1, line }], departures: [] },
        {
          phase: "phase-02",
          lines: [{ item: 2, line }],
          departures: [
            { line: 1, text: "write tests", kind: "format" },
            { line: 3, text: "and more", kind: "format" },
          ],
        },
        {
          phase: "phase-03",
          lines: [],
          departures: [{ line: 1, text: "prose", kind: "format" }],
        },
      ]),
    ).toEqual([
      {
        severity: "error",
        check: "tests",
        phase: "phase-02",
        message: 'test line 1 departs from the format: "write tests"',
      },
      {
        severity: "error",
        check: "tests",
        phase: "phase-03",
        message: 'test line 1 departs from the format: "prose"',
      },
    ]);
  });

  it("reports nothing when no phase departs", () => {
    expect(testLineDepartureFindings([{ phase: "phase-01", lines: [], departures: [] }])).toEqual(
      [],
    );
  });
});

describe("sequenceGapFindings", () => {
  it("reports one structure error naming the phase missing from the numbering", () => {
    expect(sequenceGapFindings(`${CONFORMING_PLAN}\n${PHASE_03_SECTION}`)).toEqual([
      missingSection("phase-02"),
    ]);
  });

  it("returns [] for contiguous phase ids", () => {
    const phase02 = PHASE_03_SECTION.replaceAll("phase-03", "phase-02");
    expect(sequenceGapFindings(`${CONFORMING_PLAN}\n${phase02}`)).toEqual([]);
  });

  it("returns [] for a plan with no phase heading", () => {
    expect(sequenceGapFindings("# Plan\n\n## Required commands\n\n- (none)\n")).toEqual([]);
  });
});

describe("unlocatableFindings", () => {
  it("maps each unlocatable phase to a structure error", () => {
    const phases = [
      { id: "phase-01", planMarkdownAnchor: "#phase-01-first" },
      { id: "phase-02", planMarkdownAnchor: "#phase-02-second" },
    ];
    expect(unlocatableFindings(CONFORMING_PLAN, phases)).toEqual([missingSection("phase-02")]);
  });

  it("returns [] when every phase is located", () => {
    const phases = [{ id: "phase-01", planMarkdownAnchor: "#phase-01-first" }];
    expect(unlocatableFindings(CONFORMING_PLAN, phases)).toEqual([]);
  });
});

describe("lineageFindings", () => {
  it("reports one structure error naming both slugs when they differ", () => {
    expect(lineageFindings("prune", "plan-prune")).toEqual([
      {
        severity: "error",
        check: "structure",
        phase: null,
        message: "the slug `prune` differs from the source spec's slug `plan-prune`",
      },
    ]);
  });

  it("reports nothing when the slugs match", () => {
    expect(lineageFindings("plan-prune", "plan-prune")).toEqual([]);
  });

  it("reports nothing when there is no source spec slug", () => {
    expect(lineageFindings("plan-prune", null)).toEqual([]);
  });
});

function phase(overrides: Partial<FilePlanPhase> & { id: string }): FilePlanPhase {
  return {
    plannedFilesToCreate: [],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    ...overrides,
  };
}

describe("plannedPaths", () => {
  it("deduplicates and excludes optional files, in plan order", () => {
    const phases: readonly FilePlanPhase[] = [
      phase({
        id: "phase-01",
        plannedFilesToCreate: ["a.ts"],
        plannedFilesToEdit: ["b.ts"],
        optionalFilesToEdit: ["z.ts"],
      }),
      phase({
        id: "phase-02",
        plannedFilesToCreate: ["a.ts", "c.ts"],
        plannedFilesToEdit: [],
      }),
    ];

    expect(plannedPaths(phases)).toEqual(["a.ts", "b.ts", "c.ts"]);
  });
});

describe("filePlanFindings", () => {
  it("returns [] for a clean multi-phase plan", () => {
    const phases: readonly FilePlanPhase[] = [
      phase({ id: "phase-01", plannedFilesToCreate: ["a.ts"] }),
      phase({ id: "phase-02", plannedFilesToEdit: ["a.ts"], plannedFilesToCreate: ["b.ts"] }),
    ];

    expect(filePlanFindings(phases, new Set())).toEqual([]);
  });

  it("flags editing a file that does not exist and no earlier phase creates", () => {
    const phases: readonly FilePlanPhase[] = [
      phase({ id: "phase-01", plannedFilesToEdit: ["missing.ts"] }),
    ];

    expect(filePlanFindings(phases, new Set())).toEqual([
      {
        severity: "error",
        check: "files",
        phase: "phase-01",
        message:
          "`missing.ts` is listed to edit but does not exist, and no earlier phase creates it",
      },
    ]);
  });

  it("allows editing a file created by an earlier phase", () => {
    const phases: readonly FilePlanPhase[] = [
      phase({ id: "phase-01", plannedFilesToCreate: ["a.ts"] }),
      phase({ id: "phase-02", plannedFilesToEdit: ["a.ts"] }),
    ];

    expect(filePlanFindings(phases, new Set())).toEqual([]);
  });

  it("flags creating a file that already exists in the working tree", () => {
    const phases: readonly FilePlanPhase[] = [
      phase({ id: "phase-01", plannedFilesToCreate: ["existing.ts"] }),
    ];

    expect(filePlanFindings(phases, new Set(["existing.ts"]))).toEqual([
      {
        severity: "error",
        check: "files",
        phase: "phase-01",
        message: "`existing.ts` is listed to create but exists in the working tree",
      },
    ]);
  });

  it("flags creating a file an earlier phase already created", () => {
    const phases: readonly FilePlanPhase[] = [
      phase({ id: "phase-01", plannedFilesToCreate: ["a.ts"] }),
      phase({ id: "phase-02", plannedFilesToCreate: ["a.ts"] }),
    ];

    expect(filePlanFindings(phases, new Set())).toEqual([
      {
        severity: "error",
        check: "files",
        phase: "phase-02",
        message: "`a.ts` is listed to create but `phase-01` already creates it",
      },
    ]);
  });

  it("flags a phase that both creates and edits the same path", () => {
    const phases: readonly FilePlanPhase[] = [
      phase({ id: "phase-01", plannedFilesToCreate: ["a.ts"], plannedFilesToEdit: ["a.ts"] }),
    ];

    expect(filePlanFindings(phases, new Set())).toEqual([
      {
        severity: "error",
        check: "files",
        phase: "phase-01",
        message: "create and edit both list `a.ts`",
      },
    ]);
  });

  it("does not let a create/edit collision mask the other create findings", () => {
    const phases: readonly FilePlanPhase[] = [
      phase({
        id: "phase-01",
        plannedFilesToCreate: ["a.ts"],
        plannedFilesToEdit: ["a.ts"],
        optionalFilesToEdit: ["a.ts"],
      }),
    ];

    expect(filePlanFindings(phases, new Set(["a.ts"]))).toEqual([
      {
        severity: "error",
        check: "files",
        phase: "phase-01",
        message: "create and edit both list `a.ts`",
      },
      {
        severity: "error",
        check: "files",
        phase: "phase-01",
        message: "`a.ts` is listed to create but exists in the working tree",
      },
      {
        severity: "warning",
        check: "files",
        phase: "phase-01",
        message: "`a.ts` is listed to create and also under optional files",
      },
    ]);
  });

  it("never checks optional files, existing or absent", () => {
    const phases: readonly FilePlanPhase[] = [
      phase({ id: "phase-01", optionalFilesToEdit: ["existing.ts", "absent.ts"] }),
    ];

    expect(filePlanFindings(phases, new Set(["existing.ts"]))).toEqual([]);
  });

  it("warns when a path is listed both to create and as optional in the same phase", () => {
    const phases: readonly FilePlanPhase[] = [
      phase({ id: "phase-01", plannedFilesToCreate: ["a.ts"], optionalFilesToEdit: ["a.ts"] }),
    ];

    expect(filePlanFindings(phases, new Set())).toEqual([
      {
        severity: "warning",
        check: "files",
        phase: "phase-01",
        message: "`a.ts` is listed to create and also under optional files",
      },
    ]);
  });
});

describe("commandFindings", () => {
  it("returns no findings when every required command is covered", () => {
    expect(commandFindings(["pnpm test", "deno fmt"], ["deno"], ["pnpm test"])).toEqual([]);
  });

  it("reports one error per uncovered required command", () => {
    expect(commandFindings(["deno", "cargo"], ["pnpm"], ["pnpm test"])).toEqual([
      {
        severity: "error",
        check: "commands",
        phase: null,
        message:
          "the required command `deno` is covered by neither `security.agentCommands` nor the gate profile",
      },
      {
        severity: "error",
        check: "commands",
        phase: null,
        message:
          "the required command `cargo` is covered by neither `security.agentCommands` nor the gate profile",
      },
    ]);
  });
});

describe("modelFindings", () => {
  it("returns no findings for a phase whose model and effort are in the catalog", () => {
    expect(
      modelFindings(
        [{ id: "phase-01", model: "claude-sonnet-5", effort: "medium" }],
        DEFAULT_MODEL_ROUTING,
        DEFAULT_PROVIDER_CONFIG,
        "/phax-home/providers.json",
      ),
    ).toEqual([]);
  });

  it("reports an unknown model id against the failing phase", () => {
    expect(
      modelFindings(
        [{ id: "phase-02", model: "claude-imaginary-9", effort: "medium" }],
        DEFAULT_MODEL_ROUTING,
        DEFAULT_PROVIDER_CONFIG,
        "/phax-home/providers.json",
      ),
    ).toEqual([
      {
        severity: "error",
        check: "models",
        phase: "phase-02",
        message: 'claude-imaginary-9 / medium: model id "claude-imaginary-9" not found in catalog',
      },
    ]);
  });

  it("appends the catalog alternatives when the failure lists any", () => {
    const findings = modelFindings(
      [{ id: "phase-01", model: "claude-sonnet-5", effort: "none" }],
      DEFAULT_MODEL_ROUTING,
      DEFAULT_PROVIDER_CONFIG,
      "/phax-home/providers.json",
    );

    expect(findings).toHaveLength(1);
    expect(findings[0]?.check).toBe("models");
    expect(findings[0]?.phase).toBe("phase-01");
    expect(findings[0]?.message).toContain(
      'claude-sonnet-5 / none: effort "none" is not supported',
    );
    expect(findings[0]?.message).toContain("(alternatives: claude-sonnet-5)");
  });
});

describe("reasonLabelFindings", () => {
  const planWith = (lines: readonly string[]): string =>
    CONFORMING_PLAN.replace(
      "**Recommended effort:** medium\n",
      `**Recommended effort:** medium\n${lines.join("\n")}\n`,
    );

  it("reports a Model reason line as a models error naming the new label", () => {
    expect(
      reasonLabelFindings(readPhaseHeaders(planWith(["**Model reason:** old label"]))),
    ).toEqual([
      {
        severity: "error",
        check: "models",
        phase: "phase-01",
        message: "`**Model reason:**` is no longer read, so write `**Assignment reason:**` instead",
      },
    ]);
  });

  it("reports nothing for an Assignment reason line or for no reason line", () => {
    expect(reasonLabelFindings(readPhaseHeaders(planWith(["**Assignment reason:** why"])))).toEqual(
      [],
    );
    expect(reasonLabelFindings(readPhaseHeaders(CONFORMING_PLAN))).toEqual([]);
  });
});

describe("hasLintErrors", () => {
  it("is false for no findings and for warnings only", () => {
    expect(hasLintErrors([])).toBe(false);
    expect(
      hasLintErrors([{ severity: "warning", check: "files", phase: "phase-01", message: "w" }]),
    ).toBe(false);
  });

  it("is true as soon as one finding is an error", () => {
    expect(
      hasLintErrors([
        { severity: "warning", check: "files", phase: "phase-01", message: "w" },
        { severity: "error", check: "models", phase: "phase-02", message: "e" },
      ]),
    ).toBe(true);
  });
});

describe("advisoryFindings", () => {
  it("returns no findings for an empty response", () => {
    expect(advisoryFindings({ findings: [] })).toEqual([]);
  });

  it("fans a finding out to one warning per named phase, in order", () => {
    expect(
      advisoryFindings({ findings: [{ message: "m", phases: ["phase-01", "phase-03"] }] }),
    ).toEqual([
      { severity: "warning", check: "advisory", phase: "phase-01", message: "m" },
      { severity: "warning", check: "advisory", phase: "phase-03", message: "m" },
    ]);
  });

  it("maps an empty phases list to a single phase: null warning", () => {
    expect(advisoryFindings({ findings: [{ message: "m", phases: [] }] })).toEqual([
      { severity: "warning", check: "advisory", phase: null, message: "m" },
    ]);
  });

  it("preserves auditor finding order across multiple findings", () => {
    expect(
      advisoryFindings({
        findings: [
          { message: "first", phases: ["phase-01"] },
          { message: "second", phases: [] },
        ],
      }),
    ).toEqual([
      { severity: "warning", check: "advisory", phase: "phase-01", message: "first" },
      { severity: "warning", check: "advisory", phase: null, message: "second" },
    ]);
  });

  it("strips ANSI escapes and control characters from provider text", () => {
    expect(
      advisoryFindings({
        findings: [{ message: "\u001B[31mphase-01 is\nunbalanced", phases: ["phase-01"] }],
      }),
    ).toEqual([
      {
        severity: "warning",
        check: "advisory",
        phase: "phase-01",
        message: "phase-01 is unbalanced",
      },
    ]);
  });

  it("bounds a runaway message and phase name", () => {
    const findings = advisoryFindings({
      findings: [{ message: "m".repeat(2000), phases: ["p".repeat(2000)] }],
    });
    expect(findings[0]!.message.length).toBeLessThan(600);
    expect(findings[0]!.phase!.length).toBeLessThan(40);
  });

  it("reports a phase that sanitizes to nothing as unnamed", () => {
    expect(advisoryFindings({ findings: [{ message: "m", phases: ["\u0007"] }] })).toEqual([
      { severity: "warning", check: "advisory", phase: null, message: "m" },
    ]);
  });

  it("substitutes a placeholder for a message that sanitizes to nothing", () => {
    expect(advisoryFindings({ findings: [{ message: "\u0007", phases: [] }] })[0]!.message).toBe(
      "the auditor returned an empty message",
    );
  });

  it("hasLintErrors is false for an advisory-only report", () => {
    const findings = advisoryFindings({
      findings: [{ message: "m", phases: ["phase-01", "phase-02"] }],
    });
    expect(hasLintErrors(findings)).toBe(false);
  });
});

describe("auditorFailureFinding", () => {
  it("shapes a warning naming the failure message, phase: null", () => {
    expect(auditorFailureFinding({ message: "Plan auditor exited with code 1" })).toEqual({
      severity: "warning",
      check: "advisory",
      phase: null,
      message: "the plan auditor failed: Plan auditor exited with code 1",
    });
  });

  it("condenses every non-empty stderr line onto the warning", () => {
    expect(
      auditorFailureFinding({
        message: "Plan auditor exited with code 1",
        stderrExcerpt: "boom\nmore detail",
      }),
    ).toEqual({
      severity: "warning",
      check: "advisory",
      phase: null,
      message:
        "the plan auditor failed: Plan auditor exited with code 1, and its stderr reads: boom | more detail",
    });
  });

  it("keeps the cause of a crashing script, not just its first boilerplate line", () => {
    // The shape Node prints for a missing module: the informative line is
    // several frames down, so a first-line-only excerpt would drop it.
    const finding = auditorFailureFinding({
      message: "Plan auditor exited with code 1",
      stderrExcerpt: [
        "node:internal/modules/cjs/loader:1413",
        "  throw err;",
        "  ^",
        "",
        "Error: Cannot find module '/repo/audit-plan.mjs'",
      ].join("\n"),
    });
    expect(finding.message).toContain("Cannot find module");
  });

  it("bounds a runaway stderr excerpt", () => {
    const finding = auditorFailureFinding({
      message: "Plan auditor exited with code 1",
      stderrExcerpt: "x".repeat(5000),
    });
    expect(finding.message.length).toBeLessThan(400);
    expect(finding.message).toContain("…");
  });

  it("strips control characters and ANSI escapes from stderr", () => {
    const finding = auditorFailureFinding({
      message: "Plan auditor exited with code 1",
      stderrExcerpt: "\u001B[31mred\u001B[0m\u0007alarm",
    });
    expect(finding.message).toBe(
      "the plan auditor failed: Plan auditor exited with code 1, and its stderr reads: red alarm",
    );
  });

  it("omits the stderr clause when the excerpt is only whitespace", () => {
    expect(
      auditorFailureFinding({
        message: "Plan auditor exited with code 1",
        stderrExcerpt: "\n  \n",
      }).message,
    ).toBe("the plan auditor failed: Plan auditor exited with code 1");
  });
});

describe("instructionCommandFindings", () => {
  const NOT_ALLOWED =
    "which neither Required commands, `security.agentCommands` nor the gate profile allows";

  it("warns once per phase and span that no allowance covers", () => {
    expect(
      instructionCommandFindings({
        spans: [
          { phase: "phase-01", spans: ["git rm -r", "pnpm test", "pnpm exec tsx a.ts"] },
          { phase: "phase-02", spans: ["git rm -r"] },
        ],
        requiredCommands: ["pnpm exec tsx"],
        configCommands: [],
        gateCommands: ["pnpm test"],
      }),
    ).toEqual([
      {
        severity: "warning",
        check: "commands",
        phase: "phase-01",
        message: `the instructions name \`git rm -r\`, ${NOT_ALLOWED}`,
      },
      {
        severity: "warning",
        check: "commands",
        phase: "phase-02",
        message: `the instructions name \`git rm -r\`, ${NOT_ALLOWED}`,
      },
    ]);
  });

  // The allowances of phax's own phax.json, which the noisy plans were linted against.
  const ownPath = new URL("../../phax.json", import.meta.url).pathname;
  const ownRead = Result.getOrThrow(
    readPhaxConfigFile(ownPath, JSON.parse(readFileSync(ownPath, "utf8"))),
  );
  if (ownRead.shape !== "current") throw new Error("phax.json is not in the current shape");
  const ownConfig = ownRead.value;
  const ownGateCommands = (ownConfig.gateProfiles["standard"]?.steps ?? []).flatMap((step) =>
    stepCommandStrings(step.command),
  );

  it("reads its allowances from phax's own configuration", () => {
    expect(ownConfig.security?.agentCommands).toContain("usage");
    expect(ownGateCommands).toContain("pnpm test");
  });

  it.each([
    "your rights",
    "bare = false",
    "repositoryformatversion = 0",
    "is a phase worktree of no run phax knows",
    "if (x === undefined) throw",
    "phax run now",
  ])("does not warn about the prose span %s", (span) => {
    expect(
      instructionCommandFindings({
        spans: [{ phase: "phase-01", spans: [span] }],
        requiredCommands: [],
        configCommands: ownConfig.security?.agentCommands ?? [],
        gateCommands: ownGateCommands,
      }),
    ).toEqual([]);
  });

  it("still warns about git rm and git mv when nothing allows them", () => {
    const findings = instructionCommandFindings({
      spans: [{ phase: "phase-01", spans: ["git rm -r old/", "git mv a b"] }],
      requiredCommands: [],
      configCommands: [],
      gateCommands: [],
    });
    expect(findings.map((f) => f.message)).toEqual([
      `the instructions name \`git rm -r old/\`, ${NOT_ALLOWED}`,
      `the instructions name \`git mv a b\`, ${NOT_ALLOWED}`,
    ]);
  });

  it("takes the config commands as an allowance", () => {
    expect(
      instructionCommandFindings({
        spans: [{ phase: "phase-01", spans: ["git mv a b"] }],
        requiredCommands: [],
        configCommands: ["git"],
        gateCommands: [],
      }),
    ).toEqual([]);
  });
});

describe("protectedPlannedFindings", () => {
  const SUFFIX =
    ", so the phase will fail its gate unless the change is made on the base branch first";
  const list: ProtectedList = [
    { glob: "knip.json", entry: "protectedPaths[0]", origin: "global" },
    {
      glob: "scripts/guard.sh",
      entry: "gateProfiles.standard.protectedPaths[0]",
      origin: "profile",
    },
    {
      glob: "tests/arch/**",
      entry: "beforeGate[1].protectedWrites[0]",
      origin: "beforeGate:audit",
    },
    { glob: "phax.json", entry: "phax.json", origin: "config" },
  ];
  const one = (overrides: Partial<FilePlanPhase>): readonly LintFinding[] =>
    protectedPlannedFindings([phase({ id: "phase-01", ...overrides })], list);
  const warning = (message: string): LintFinding => ({
    severity: "warning",
    check: "files",
    phase: "phase-01",
    message: `${message}${SUFFIX}`,
  });

  it("words a global entry by its glob and protectedPaths", () => {
    expect(one({ plannedFilesToEdit: ["knip.json"] })).toEqual([
      warning("`knip.json` is planned but protected by `knip.json` in protectedPaths"),
    ]);
  });

  it("words a profile entry by its glob and the profile's protectedPaths", () => {
    expect(one({ plannedFilesToEdit: ["scripts/guard.sh"] })).toEqual([
      warning(
        "`scripts/guard.sh` is planned but protected by `scripts/guard.sh` in gateProfiles.standard.protectedPaths",
      ),
    ]);
  });

  it("words a before-gate entry by its glob and the step", () => {
    expect(one({ plannedFilesToCreate: ["tests/arch/a.test.ts"] })).toEqual([
      warning(
        "`tests/arch/a.test.ts` is planned but protected by `tests/arch/**`, which the before-gate step `audit` writes or runs from",
      ),
    ]);
  });

  it("words the loaded phax.json by itself", () => {
    expect(one({ optionalFilesToEdit: ["phax.json"] })).toEqual([
      warning("`phax.json` is planned but protected as the loaded phax.json"),
    ]);
  });

  it("reads the create, edit and optional paths in that order, each path once", () => {
    const findings = one({
      plannedFilesToCreate: ["knip.json"],
      plannedFilesToEdit: ["phax.json", "knip.json"],
      optionalFilesToEdit: ["scripts/guard.sh", "phax.json"],
    });

    expect(findings.map((f) => f.message.split("`")[1])).toEqual([
      "knip.json",
      "phax.json",
      "scripts/guard.sh",
    ]);
  });

  it("gives no finding for an unprotected path or a null list", () => {
    expect(one({ plannedFilesToEdit: ["src/a.ts"] })).toEqual([]);
    expect(
      protectedPlannedFindings(
        [phase({ id: "phase-01", plannedFilesToEdit: ["phax.json"] })],
        null,
      ),
    ).toEqual([]);
  });
});
