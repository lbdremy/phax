import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { decodePhaxConfigFile } from "../../src/schemas/phaxConfigFormat.js";
import {
  currentSchemaUrl,
  legacyRunStatusStampOf,
  readRecordManifestFile,
  readRunStatusFile,
  runStatusView,
} from "../../src/schemas/persisted.js";
import { decodePhaxPlanFile, PhaxPlanFileSchema } from "../../src/schemas/phaxPlan.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { decodeRegistryFile } from "../../src/schemas/registry.js";
import { draft07JsonSchema, schemaUrl } from "../../src/schemas/schemaUrl.js";
import { decodePhaseStatusFile, decodeRunStatusFile } from "../../src/schemas/status.js";

const validConfig = {
  $schema: currentSchemaUrl("phax-config"),
  name: "my-project",
  state: { root: "~/.phax" },
  beforeGate: [],
  gateProfiles: {
    fast: {
      protectedPaths: [],
      beforeGate: [],
      steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
    },
  },
} as const;

describe("decodePhaxConfigFile", () => {
  it("accepts a minimal valid config", () => {
    expect(Result.isSuccess(decodePhaxConfigFile(validConfig))).toBe(true);
  });

  it("accepts a full config with all optional fields", () => {
    const full = {
      ...validConfig,
      agent: { maxFixAttempts: 1 },
      commands: { setup: ["pnpm install"], cleanup: ["rm -rf node_modules"] },
      beforeGate: [],
      gateProfiles: {
        fast: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
        },
        full: {
          protectedPaths: [],
          beforeGate: [],
          steps: [
            { command: "pnpm test", surface: "local", firing: "every-phase" },
            { command: "pnpm lint", surface: "structural", firing: "terminal" },
          ],
        },
      },
      workspaces: [{ id: "frontend", name: "Frontend", path: "./packages/ui" }],
    };
    expect(Result.isSuccess(decodePhaxConfigFile(full))).toBe(true);
  });

  it("rejects a stamped config that carries version, the pre-schema key", () => {
    expect(Result.isFailure(decodePhaxConfigFile({ ...validConfig, version: 1 }))).toBe(true);
  });

  it("rejects a config without $schema", () => {
    const { $schema: _, ...unstamped } = validConfig;
    expect(Result.isFailure(decodePhaxConfigFile(unstamped))).toBe(true);
  });

  it("rejects a config with an empty gate profile command array", () => {
    const bad = {
      ...validConfig,
      beforeGate: [],
      gateProfiles: { fast: { protectedPaths: [], beforeGate: [], steps: [] } },
    };
    expect(Result.isFailure(decodePhaxConfigFile(bad))).toBe(true);
  });

  it("rejects a config with excess properties", () => {
    expect(Result.isFailure(decodePhaxConfigFile({ ...validConfig, unknown: "field" }))).toBe(true);
  });

  it("rejects a config missing the required name field", () => {
    const { name: _, ...noName } = validConfig;
    expect(Result.isFailure(decodePhaxConfigFile(noName))).toBe(true);
  });

  it("rejects a config with a leftover project struct as an excess property", () => {
    const bad = { ...validConfig, project: { name: "x", type: "single-package" } };
    expect(Result.isFailure(decodePhaxConfigFile(bad))).toBe(true);
  });

  it("rejects a config with maxFixAttempts out of range", () => {
    const bad = {
      ...validConfig,
      agent: { maxFixAttempts: 11 },
    };
    expect(Result.isFailure(decodePhaxConfigFile(bad))).toBe(true);
  });

  it("accepts agent.extractPlan with model and effort", () => {
    const cfg = {
      ...validConfig,
      agent: {
        extractPlan: { model: "claude-haiku-4-5-20251001", effort: "low" },
      },
    };
    expect(Result.isSuccess(decodePhaxConfigFile(cfg))).toBe(true);
  });

  it("accepts agent.extractPlan with only model", () => {
    const cfg = {
      ...validConfig,
      agent: { extractPlan: { model: "claude-sonnet-4-6" } },
    };
    expect(Result.isSuccess(decodePhaxConfigFile(cfg))).toBe(true);
  });

  it("accepts agent.extractPlan with only effort", () => {
    const cfg = {
      ...validConfig,
      agent: { extractPlan: { effort: "medium" } },
    };
    expect(Result.isSuccess(decodePhaxConfigFile(cfg))).toBe(true);
  });

  it("accepts agent.extractPlan as an empty object", () => {
    const cfg = {
      ...validConfig,
      agent: { extractPlan: {} },
    };
    expect(Result.isSuccess(decodePhaxConfigFile(cfg))).toBe(true);
  });

  it("rejects agent.extractPlan with invalid effort", () => {
    const cfg = {
      ...validConfig,
      agent: { extractPlan: { effort: "extreme" } },
    };
    expect(Result.isFailure(decodePhaxConfigFile(cfg))).toBe(true);
  });

  it("rejects agent.extractPlan with excess properties", () => {
    const cfg = {
      ...validConfig,
      agent: { extractPlan: { unknown: "field" } },
    };
    expect(Result.isFailure(decodePhaxConfigFile(cfg))).toBe(true);
  });

  it("accepts fileReconciliation with mode report_only", () => {
    const cfg = { ...validConfig, fileReconciliation: { mode: "report_only" } };
    expect(Result.isSuccess(decodePhaxConfigFile(cfg))).toBe(true);
  });

  it("accepts fileReconciliation with mode warn", () => {
    const cfg = { ...validConfig, fileReconciliation: { mode: "warn" } };
    expect(Result.isSuccess(decodePhaxConfigFile(cfg))).toBe(true);
  });

  it("rejects fileReconciliation with an unknown mode", () => {
    const cfg = { ...validConfig, fileReconciliation: { mode: "fail_on_missing" } };
    expect(Result.isFailure(decodePhaxConfigFile(cfg))).toBe(true);
  });

  it("rejects fileReconciliation with excess properties", () => {
    const cfg = { ...validConfig, fileReconciliation: { mode: "warn", extra: true } };
    expect(Result.isFailure(decodePhaxConfigFile(cfg))).toBe(true);
  });

  it("accepts a config with no fileReconciliation field", () => {
    expect(Result.isSuccess(decodePhaxConfigFile(validConfig))).toBe(true);
  });

  it("rejects non-object input", () => {
    expect(Result.isFailure(decodePhaxConfigFile("not-an-object"))).toBe(true);
    expect(Result.isFailure(decodePhaxConfigFile(null))).toBe(true);
    expect(Result.isFailure(decodePhaxConfigFile(42))).toBe(true);
  });
});

const validPlan = {
  $schema: schemaUrl("phax-plan", CURRENT_STAMPS["phax-plan"]),
  run: {
    shortName: "my-run",
    title: "My Run",
    branch: "feature/my-run",
    requiredCommands: [],
    gateProfile: "standard",
  },
  phases: [
    {
      id: "phase-01",
      title: "First Phase",
      model: "claude-sonnet-4-6",
      effort: "low",
      planMarkdownAnchor: "#phase-01-first",
      plannedFilesToCreate: [],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
      mode: "headless",
      acceptance: null,
      testLines: [],
      commit: { subject: "ai(phase-01): do thing", body: "Does the thing." },
    },
  ],
} as const;

describe("decodePhaxPlanFile — mode, acceptance and testLines", () => {
  const withPhase = (phase: object) => ({ ...validPlan, phases: [phase] });

  it("carries mode, acceptance then testLines directly after optionalFilesToEdit, in the schema and the decoded phase", () => {
    const decoded = Result.getOrThrow(decodePhaxPlanFile(validPlan));
    expect(Object.keys(decoded.phases[0]!).slice(-5)).toEqual([
      "optionalFilesToEdit",
      "mode",
      "acceptance",
      "testLines",
      "commit",
    ]);
    const jsonSchema = draft07JsonSchema(PhaxPlanFileSchema) as unknown as {
      $defs?: Record<string, { properties?: Record<string, unknown> }>;
      properties: { phases: { items: { $ref?: string; properties?: Record<string, unknown> } } };
    };
    const items = jsonSchema.properties.phases.items;
    const phaseProps =
      items.properties ?? jsonSchema.$defs?.[items.$ref!.split("/").pop()!]?.properties ?? {};
    expect(Object.keys(phaseProps).slice(-5)).toEqual([
      "optionalFilesToEdit",
      "mode",
      "acceptance",
      "testLines",
      "commit",
    ]);
  });

  it("accepts a phase with test lines, and refuses a missing testLines or a malformed line", () => {
    const line = {
      guarantee: "it works",
      size: "small",
      technique: "example",
      oracle: "the result",
      loop: "in-phase",
      criterion: null,
    };
    expect(
      Result.isSuccess(
        decodePhaxPlanFile(withPhase({ ...validPlan.phases[0], testLines: [line] })),
      ),
    ).toBe(true);
    const { testLines: _lines, ...noLines } = validPlan.phases[0];
    for (const phase of [
      noLines,
      { ...validPlan.phases[0], testLines: [{ ...line, size: "huge" }] },
      { ...validPlan.phases[0], testLines: [{ ...line, extra: true }] },
    ]) {
      expect(Result.isFailure(decodePhaxPlanFile(withPhase(phase)))).toBe(true);
    }
  });

  it("accepts an interactive phase and acceptance tests, including one with no files", () => {
    for (const phase of [
      { ...validPlan.phases[0], mode: "interactive" },
      { ...validPlan.phases[0], acceptance: { passedBy: "phase-02", files: ["tests/a.test.ts"] } },
      { ...validPlan.phases[0], acceptance: { passedBy: "phase-02", files: [] } },
    ]) {
      expect(Result.isSuccess(decodePhaxPlanFile(withPhase(phase)))).toBe(true);
    }
  });

  it('refuses "mode": "review", a missing mode, and a missing acceptance', () => {
    const { mode: _mode, ...noMode } = validPlan.phases[0];
    const { acceptance: _acceptance, ...noAcceptance } = validPlan.phases[0];
    for (const phase of [{ ...validPlan.phases[0], mode: "review" }, noMode, noAcceptance]) {
      expect(Result.isFailure(decodePhaxPlanFile(withPhase(phase)))).toBe(true);
    }
  });

  it("refuses acceptance tests without files, with an extra key, or with a malformed passing phase", () => {
    for (const acceptance of [
      { passedBy: "phase-03" },
      { passedBy: "phase-03", files: [], extra: true },
      { passedBy: "next", files: [] },
      { passedBy: "phase-03", files: [""] },
      { dischargedBy: "phase-03", files: [] },
    ]) {
      expect(
        Result.isFailure(decodePhaxPlanFile(withPhase({ ...validPlan.phases[0], acceptance }))),
      ).toBe(true);
    }
  });
});

describe("decodePhaxPlanFile", () => {
  it("accepts a valid plan", () => {
    expect(Result.isSuccess(decodePhaxPlanFile(validPlan))).toBe(true);
  });

  it("rejects a plan with no phases", () => {
    const bad = { ...validPlan, phases: [] };
    expect(Result.isFailure(decodePhaxPlanFile(bad))).toBe(true);
  });

  it("rejects a phase with invalid effort", () => {
    const bad = {
      ...validPlan,
      phases: [{ ...validPlan.phases[0]!, effort: "extreme" }],
    };
    expect(Result.isFailure(decodePhaxPlanFile(bad))).toBe(true);
  });

  it("rejects a plan missing a required field", () => {
    const { run: _, ...noRun } = validPlan;
    expect(Result.isFailure(decodePhaxPlanFile(noRun))).toBe(true);
  });

  it("rejects excess properties", () => {
    const bad = { ...validPlan, extra: "field" };
    expect(Result.isFailure(decodePhaxPlanFile(bad))).toBe(true);
  });

  it("rejects a plan that carries version, the pre-schema key", () => {
    expect(Result.isFailure(decodePhaxPlanFile({ ...validPlan, version: 1 }))).toBe(true);
  });

  it("rejects a $schema naming another format", () => {
    const bad = { ...validPlan, $schema: schemaUrl("run-status", "0.17.0") };
    expect(Result.isFailure(decodePhaxPlanFile(bad))).toBe(true);
  });

  it("rejects a phase missing plannedFilesToCreate", () => {
    const { plannedFilesToCreate: _, ...noCreate } = validPlan.phases[0];
    const bad = { ...validPlan, phases: [noCreate] };
    expect(Result.isFailure(decodePhaxPlanFile(bad))).toBe(true);
  });

  it("rejects a phase missing plannedFilesToEdit", () => {
    const { plannedFilesToEdit: _, ...noEdit } = validPlan.phases[0];
    const bad = { ...validPlan, phases: [noEdit] };
    expect(Result.isFailure(decodePhaxPlanFile(bad))).toBe(true);
  });

  it("rejects a phase missing optionalFilesToEdit", () => {
    const { optionalFilesToEdit: _, ...noOptional } = validPlan.phases[0];
    const bad = { ...validPlan, phases: [noOptional] };
    expect(Result.isFailure(decodePhaxPlanFile(bad))).toBe(true);
  });

  it("accepts a phase with empty planned-file arrays", () => {
    expect(Result.isSuccess(decodePhaxPlanFile(validPlan))).toBe(true);
  });

  it("accepts a phase with populated planned-file arrays and round-trips", () => {
    const withFiles = {
      ...validPlan,
      phases: [
        {
          ...validPlan.phases[0],
          plannedFilesToCreate: ["src/new.ts"],
          plannedFilesToEdit: ["src/existing.ts"],
          optionalFilesToEdit: ["docs/readme.md"],
        },
      ],
    };
    const decoded = decodePhaxPlanFile(withFiles);
    expect(Result.isSuccess(decoded)).toBe(true);
    if (Result.isFailure(decoded)) throw new Error("unexpected Left");
    expect(decoded.success.phases[0]!.plannedFilesToCreate).toEqual(["src/new.ts"]);
    expect(decoded.success.phases[0]!.plannedFilesToEdit).toEqual(["src/existing.ts"]);
    expect(decoded.success.phases[0]!.optionalFilesToEdit).toEqual(["docs/readme.md"]);
  });
});

const now = new Date().toISOString();

describe("decodeRunStatusFile", () => {
  const validRunStatus = {
    $schema: schemaUrl("run-status", "0.17.0"),
    namespace: "my-project",
    shortName: "my-run",
    runId: "my-run-123",
    state: "created",
    createdAt: now,
    updatedAt: now,
    phasesCount: 3,
    hold: { selection: "none" },
    security: { mode: "secure", source: "config" },
    providerPriority: { providers: ["claude-code"], source: "model-routing" },
    finish: {
      id: null,
      complianceReview: { value: true, source: "project" },
      codeReview: { value: true, source: "project" },
      publish: { value: "pull-request", source: "project" },
      leftOut: [],
    },
    fix: null,
  };

  it("accepts a valid run status", () => {
    expect(Result.isSuccess(decodeRunStatusFile(validRunStatus))).toBe(true);
  });

  it("rejects a run status missing namespace", () => {
    const { namespace: _, ...noNamespace } = validRunStatus;
    expect(Result.isFailure(decodeRunStatusFile(noNamespace))).toBe(true);
  });

  it("accepts an optional gateProfileId", () => {
    expect(
      Result.isSuccess(decodeRunStatusFile({ ...validRunStatus, gateProfileId: "fast" })),
    ).toBe(true);
  });

  it("rejects an invalid state", () => {
    const bad = { ...validRunStatus, state: "invalid-state" };
    expect(Result.isFailure(decodeRunStatusFile(bad))).toBe(true);
  });

  it("rejects missing required fields", () => {
    const { shortName: _, ...noShortName } = validRunStatus;
    expect(Result.isFailure(decodeRunStatusFile(noShortName))).toBe(true);
  });

  it("rejects a run status without $schema: the bridge reads those through the frozen decoder", () => {
    const { $schema: _, ...preSchema } = validRunStatus;
    expect(Result.isFailure(decodeRunStatusFile({ version: 1, ...preSchema }))).toBe(true);
  });

  it("rejects a run status without finish, and a finish leaving out an unknown step", () => {
    const { finish, ...noFinish } = validRunStatus;
    expect(Result.isFailure(decodeRunStatusFile(noFinish))).toBe(true);
    const unknownStep = { ...finish, leftOut: ["deploy"] };
    expect(Result.isFailure(decodeRunStatusFile({ ...validRunStatus, finish: unknownStep }))).toBe(
      true,
    );
  });
});

describe("the bridge reads a run or a record written before its finish", () => {
  const status047 = {
    $schema: schemaUrl("run-status", "0.47.0"),
    namespace: "my-project",
    shortName: "my-run",
    runId: "my-run-123",
    state: "review_open",
    createdAt: now,
    updatedAt: now,
    phasesCount: 1,
    hold: { selection: "none" },
    security: { mode: "secure", source: "config" },
    providerPriority: { providers: ["claude-code"], source: "model-routing" },
  };
  const manifest043 = {
    $schema: schemaUrl("phase-record-manifest", "0.43.0"),
    runId: "my-run-123",
    phaseId: "phase-01",
    shape: "skeleton",
    model: "claude-sonnet-5",
    effort: "high",
    provider: "claude-code",
    userConfig: "loaded",
    gateProfile: "standard",
    outcome: "committed",
    usage: { available: false },
    verifiedSurfaces: ["local"],
    acceptance: null,
    mode: "headless",
    stop: null,
  };

  it.each([
    ["0.47.0", "0.47.0"],
    ["0.53.0", "0.47.0"],
    ["0.46.0", "0.33.0"],
  ] as const)("reads a run-status stamped %s as legacy %s, never as current", (stamp, shape) => {
    const input = { ...status047, $schema: schemaUrl("run-status", stamp) };
    expect(legacyRunStatusStampOf(input)).toBe(shape);
    const read = readRunStatusFile("run-status.json", input);
    expect(Result.isSuccess(read)).toBe(true);
    if (Result.isSuccess(read)) {
      expect(read.success).toMatchObject({ kind: "legacy", stamp: shape });
      // A read-only command still shows the run, with no finish of its own.
      const view = runStatusView(read.success);
      expect(view.state).toBe("review_open");
      expect(view).not.toHaveProperty("finish");
    }
  });

  it.each(["0.43.0", "0.53.0"])(
    "lifts a phase record manifest stamped %s with finish null, right after gateProfile",
    (stamp) => {
      const read = readRecordManifestFile("record.json", {
        ...manifest043,
        $schema: schemaUrl("phase-record-manifest", stamp),
      });
      expect(Result.isSuccess(read)).toBe(true);
      if (Result.isSuccess(read)) {
        expect(read.success).toMatchObject({ gateProfile: "standard", finish: null });
        const keys = Object.keys(read.success);
        expect(keys[keys.indexOf("gateProfile") + 1]).toBe("finish");
      }
    },
  );
});

describe("decodePhaseStatusFile", () => {
  const validPhaseStatus = {
    $schema: schemaUrl("phase-status", "0.17.0"),
    phaseId: "phase-01",
    phaseIndex: 0,
    state: "pending",
    model: "claude-sonnet-4-6",
    effort: "low",
    branchName: "ai/my-run--phase-01",
    base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    createdAt: now,
    updatedAt: now,
    mode: "headless",
    stop: null,
  };

  it("accepts a valid phase status", () => {
    expect(Result.isSuccess(decodePhaseStatusFile(validPhaseStatus))).toBe(true);
  });

  it("accepts optional worktreePath and claudeSessionId", () => {
    const withOptionals = {
      ...validPhaseStatus,
      worktreePath: "/path/to/worktree",
      claudeSessionId: "sess-abc",
      commitHash: "abc123",
    };
    expect(Result.isSuccess(decodePhaseStatusFile(withOptionals))).toBe(true);
  });

  it("rejects an invalid phase state", () => {
    const bad = { ...validPhaseStatus, state: "not-a-state" };
    expect(Result.isFailure(decodePhaseStatusFile(bad))).toBe(true);
  });

  it("rejects an invalid effort", () => {
    const bad = { ...validPhaseStatus, effort: "extreme" };
    expect(Result.isFailure(decodePhaseStatusFile(bad))).toBe(true);
  });

  it("rejects a phase status without $schema: the bridge reads those through the frozen decoder", () => {
    const { $schema: _, ...preSchema } = validPhaseStatus;
    expect(Result.isFailure(decodePhaseStatusFile({ version: 1, ...preSchema }))).toBe(true);
  });
});

describe("decodeRegistryFile", () => {
  const validEntry = {
    namespace: "my-project",
    shortName: "my-run",
    runId: "my-run-123",
    state: "created",
    branch: "phax/my-run",
    projectName: "my-project",
    phasesCount: 1,
    createdAt: now,
    updatedAt: now,
  };

  const $schema = schemaUrl("registry", "0.17.0");

  it("accepts a valid registry with namespace on each entry", () => {
    const registry = { $schema, runs: [validEntry] };
    expect(Result.isSuccess(decodeRegistryFile(registry))).toBe(true);
  });

  it("rejects a registry entry missing namespace", () => {
    const { namespace: _, ...noNamespace } = validEntry;
    const registry = { $schema, runs: [noNamespace] };
    expect(Result.isFailure(decodeRegistryFile(registry))).toBe(true);
  });

  it("rejects a registry without $schema: the bridge reads those through the frozen decoder", () => {
    expect(Result.isFailure(decodeRegistryFile({ version: 1, runs: [validEntry] }))).toBe(true);
  });
});
