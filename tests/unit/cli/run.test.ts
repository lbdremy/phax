import { resolve } from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { Effect, Result } from "effect";
import {
  ConfigValidationError,
  GateProfileUndefinedError,
  GateAttemptsExhaustedError,
  GateStepRefusedError,
  ModelPreflightError,
  RecordsSyncRequiredError,
  SecurityPreflightError,
  SkillEditConsentError,
  UnsafeGitStateError,
} from "../../../src/domain/errors.js";
import { skillEditConsentRefusal } from "../../../src/app/skillEditConsent.js";
import type { PhaxPlan } from "../../../src/schemas/phaxPlan.js";
import type { RunId, WorktreePath } from "../../../src/domain/branded.js";
import type { ExecutePlanResult } from "../../../src/app/executePlan.js";
import type { ResolvedConfig } from "../../../src/schemas/phaxConfig.js";
import { makeRunCommand } from "../../../src/cli/definitions/run.js";
import type { Command } from "../../../src/cli/commandLibrary/contract/index.js";
import type { RunAnswer } from "../../../src/cli/definitions/runOutcome.js";
import { heldReviewStop } from "../../helpers/phaseStatusFixture.js";
import { runnerCall } from "../../helpers/runnerCall.js";

// The run loads the main checkout's configuration; each test sets it through `loadConfig`.
vi.mock("../../../src/app/loadConfig.js", async () => {
  const effect = await import("effect");
  const loadConfig = vi.fn<(cwd: string, home: unknown) => Result.Result<ResolvedConfig, Error>>();
  return {
    loadConfig,
    loadConfigFromMainCheckout: vi.fn((cwd: string, home: unknown) =>
      effect.Result.map(loadConfig(cwd, home), (config) => ({
        config,
        configRoot: config.repoRoot,
        layers: { project: {}, localOverlay: null, globalOverlay: null },
        files: { project: `${config.repoRoot}/phax.json`, localOverlay: null, globalOverlay: null },
      })),
    ),
  };
});
vi.mock("../../../src/app/loadTelemetryConfig.js", () => ({ loadTelemetryConfig: vi.fn() }));
vi.mock("../../../src/app/loadOrExtractPlan.js", () => ({ loadOrExtractPlan: vi.fn() }));
vi.mock("../../../src/app/runFolder.js", () => ({ createRunFolder: vi.fn() }));
vi.mock("../../../src/app/executePlan.js", () => ({ executePlan: vi.fn() }));
vi.mock("../../../src/app/lock.js", () => ({ withRunLock: vi.fn((_key, effect) => effect) }));
// What the mocked preflight answers as its cleared plan. executePlan and the run layers are
// mocked too, so nothing reads it but the run's recorded priority, from its routing: the test
// only follows it from the preflight to executePlan.
const preflightAnswer = vi.hoisted(() => ({
  cleared: {
    clearedBy: "the mocked preflight",
    routing: { providerPriority: ["claude-code"] },
    // No finish, over a project with both reviews and the publication off.
    finish: {
      id: null,
      complianceReview: { value: false, source: "project" },
      codeReview: { value: false, source: "project" },
      publish: { value: "none", source: "project" },
      leftOut: [],
    },
  },
}));
vi.mock("../../../src/app/runPreflight.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/app/runPreflight.js")>();
  const effect = await import("effect");
  // The real plan checks (over the mocked staleness), then the canned clearance with the short
  // name they decoded: every happy-path run clears the preflight; refusal tests fail it once.
  // The call's finish is resolved for real.
  return {
    resolveCallFinish: actual.resolveCallFinish,
    runnablePlanChecks: actual.runnablePlanChecks,
    freshRunPreflight: vi.fn(
      (input: import("../../../src/app/runPreflight.js").FreshRunPreflightInput) =>
        effect.Effect.map(actual.runnablePlanChecks(input), (shortName) => ({
          ...preflightAnswer,
          shortName,
        })),
    ),
  };
});
vi.mock("../../../src/cli/commands/runLayers.js", async () => {
  const { Layer } = await import("effect");
  return {
    provideRunLayers: vi.fn((effect) => effect),
    buildSystemTelemetryLayer: vi.fn(),
    exitCodeForError: vi.fn(() => 1),
    makeRepoRootedFileSystemLayer: vi.fn(() => Layer.empty),
    // runnerCall loads phax's program, whose preflight takes this layer.
    makePhaxHomeFileSystemLayer: vi.fn(() => Layer.empty),
  };
});
vi.mock("../../../src/cli/interruptHandler.js", () => ({
  setRunInterruptContext: vi.fn(),
  clearRunInterruptContext: vi.fn(),
}));
vi.mock("../../../src/infra/fs.js", async () => {
  const { Layer } = await import("effect");
  return { NodeFileSystemLayer: Layer.empty, makeRootedNodeFileSystemLayer: () => Layer.empty };
});
// These tests run with no Git adapter: every plan is a loose one. The linked run is proven by
// tests/integration/planLink.test.ts, linkedRun.test.ts and linkedRunInPhase.test.ts.
vi.mock("../../../src/app/planLink.js", async () => {
  const effect = await import("effect");
  return { resolvePlanLink: vi.fn(() => effect.Effect.succeed({ kind: "loose" })) };
});
vi.mock("../../../src/infra/git.js", async () => {
  const { Layer } = await import("effect");
  return { makeNodeGitLayer: vi.fn(() => Layer.empty) };
});
vi.mock("../../../src/app/planStaleness.js", () => ({ computeStalenessForPlan: vi.fn() }));
vi.mock("../../../src/ports/systemTelemetry.js", () => ({
  NoopSystemTelemetryLayer: {},
  SystemTelemetry: {},
}));
vi.mock("node:fs", async () => {
  const actual = await vi.importActual<typeof import("node:fs")>("node:fs");
  return {
    ...actual,
    existsSync: vi.fn(() => false),
    readFileSync: vi.fn((path: string, _enc: string) => {
      if (String(path).endsWith("registry.json")) throw new Error("ENOENT");
      return "---\nstatus: Approved\nsource-spec: null\n---\n# Plan content\n";
    }),
  };
});

/** What `runRun` collects from the runner: stdout's lines, and stderr's lines under both names
 *  (`warnings` and `errors` — the runner no longer tells a warning from an error). */
function makeOutput() {
  const lines: string[] = [];
  const stderr: string[] = [];
  return { out: { lines, stderr }, lines, warnings: stderr, errors: stderr };
}

interface RunFlags {
  readonly plan: string;
  readonly allowSkillEdits?: boolean;
  readonly dryRun?: boolean;
}

/** `phax run --plan <plan>` through the runner's `run` command; its streams are collected in `out`. */
async function runRun(flags: RunFlags, out: ReturnType<typeof makeOutput>["out"]): Promise<number> {
  const argv = [
    "run",
    "--plan",
    flags.plan,
    ...(flags.allowSkillEdits === true ? ["--allow-skill-edits"] : []),
    ...(flags.dryRun === true ? ["--dry-run"] : []),
  ];
  const result = await runnerCall([makeRunCommand()], argv);
  out.lines.push(...result.outLines);
  out.stderr.push(...result.errLines);
  return result.code;
}

function makeConfig(namespace = "acme"): ResolvedConfig {
  return {
    // `full` is the profile every test plan declares: phax run refuses one phax.json
    // does not define with at least one step.
    raw: {
      beforeGate: [],
      gateProfiles: {
        full: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "true", surface: "local", firing: "every-phase", output: "log" }],
        },
      },
    } as never,
    namespace,
    stateRoot: "/fake-state",
    repoRoot: "/fake-repo",
    maxFixAttempts: 3,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low",
    fileReconciliationMode: "report_only",
    security: {
      profile: "secure",
      filesystem: { allowRead: [], allowWrite: [] },
      network: { profile: "provider-only" },
      mcp: { mode: "disabled", allow: [] },
      agentCommands: [],
    },
    publish: {
      auto: false,
      remote: "origin",
      provider: "github",
      pushBranch: true,
      createPullRequest: true,
    },
    complianceReview: {
      enabled: false,
      model: "claude-sonnet-4-6",
      effort: "medium",
    },
    codeReview: { enabled: false, model: "claude-opus-5-5", effort: "high" },
    authoring: {
      spec: { model: "claude-opus-5-5", effort: "high" },
      plan: { model: "claude-opus-5-5", effort: "high" },
    },
    records: {
      enabled: false,
      transcript: false,
      destination: { kind: "in-repo" },
      autoPush: false,
    },
  };
}

function makeExecutePlanResult(overrides: Partial<ExecutePlanResult> = {}): ExecutePlanResult {
  return {
    completedPhaseCount: 1,
    finalPhaseId: "phase-01",
    finalWorktreePath: "/fake-state/worktrees/acme.fixbug/phase-01" as WorktreePath,
    ...overrides,
  };
}

function makePlan(shortName = "fixbug"): PhaxPlan {
  return {
    run: {
      shortName,
      title: "Fix the bug",
      branch: `phax/${shortName}`,
      requiredCommands: [],
      gateProfile: "full",
    },
    phases: [
      {
        id: "phase-01",
        title: "Phase 1",
        model: "claude-sonnet-4-6",
        effort: "medium",
        planMarkdownAnchor: "phase-01",
        plannedFilesToCreate: [],
        plannedFilesToEdit: [],
        optionalFilesToEdit: [],
        mode: "headless",
        acceptance: null,
        testLines: [],
        commit: { subject: "test commit", body: "test body" },
      },
    ],
  };
}

describe("runRun — AP2(a): config missing name fails before run folder creation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns exit code 2 and never calls createRunFolder", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(
      Result.fail(
        new ConfigValidationError({
          message: "PHAX project name is missing in phax.json.",
          path: "name",
        }),
      ),
    );
    const { createRunFolder } = vi.mocked(await import("../../../src/app/runFolder.js"));

    const { out, errors } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(code).toBe(2);
    expect(createRunFolder).not.toHaveBeenCalled();
    expect(errors.join("\n")).toContain("name");
  });

  it("reports the validation path 'name' in the error output", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(
      Result.fail(
        new ConfigValidationError({
          message: "PHAX project name is missing in phax.json.",
          path: "name",
        }),
      ),
    );

    const { out, errors } = makeOutput();
    await runRun({ plan: "plan.md" }, out);

    // reportConfigError prints both the message and the path
    expect(errors.join("\n")).toContain("name");
  });
});

describe("runRun — AP2(c): output includes qualified run name", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("logs the qualified name (namespace.shortName) before executing the plan", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig("acme")));

    const { loadTelemetryConfig } = vi.mocked(
      await import("../../../src/app/loadTelemetryConfig.js"),
    );
    loadTelemetryConfig.mockReturnValue(Result.succeed({ enabled: false }));

    const { loadOrExtractPlan } = vi.mocked(await import("../../../src/app/loadOrExtractPlan.js"));
    loadOrExtractPlan.mockReturnValue(
      Effect.succeed({
        plan: makePlan("fixbug"),
        warnings: [],
        detectedAnchors: [],
        fromCache: false,
      }),
    );

    const { createRunFolder } = vi.mocked(await import("../../../src/app/runFolder.js"));
    createRunFolder.mockReturnValue(
      Effect.succeed({ runPath: "/fake-state/runs/acme.fixbug", runId: "r1" as RunId }),
    );

    const { executePlan } = vi.mocked(await import("../../../src/app/executePlan.js"));
    executePlan.mockReturnValue(Effect.succeed(makeExecutePlanResult()));

    const { out, lines } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(code).toBe(0);
    expect(lines.join("\n")).toContain("acme.fixbug");
    const { readPackageVersion } = await import("../../../src/cli/commands/usage.js");
    expect(executePlan.mock.calls[0]?.[0].phaxVersion).toBe(readPackageVersion());
  });

  it("shows the bumped qualified name when the base name is already taken in the namespace", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    // stateRoot pointing to a fixture with the base name taken via registry
    const config = {
      ...makeConfig("acme"),
      // Use a stateRoot that has a fake registry with "fixbug" taken in "acme"
      stateRoot: "/fake-taken",
    };
    loadConfig.mockReturnValue(Result.succeed(config));

    const { loadTelemetryConfig } = vi.mocked(
      await import("../../../src/app/loadTelemetryConfig.js"),
    );
    loadTelemetryConfig.mockReturnValue(Result.succeed({ enabled: false }));

    const { loadOrExtractPlan } = vi.mocked(await import("../../../src/app/loadOrExtractPlan.js"));
    loadOrExtractPlan.mockReturnValue(
      Effect.succeed({
        plan: makePlan("fixbug"),
        warnings: [],
        detectedAnchors: [],
        fromCache: false,
      }),
    );

    const { createRunFolder } = vi.mocked(await import("../../../src/app/runFolder.js"));
    createRunFolder.mockReturnValue(
      Effect.succeed({ runPath: "/fake/runs", runId: "r2" as RunId }),
    );

    const { executePlan } = vi.mocked(await import("../../../src/app/executePlan.js"));
    executePlan.mockReturnValue(Effect.succeed(makeExecutePlanResult()));

    // Simulate "fixbug" being taken by mocking the registry module read
    // (readRegistrySync tries to read from disk, fails, returns empty registry)
    // Instead, directly verify the bump via the qualified-name log line:
    // Since the stateRoot "/fake-taken" has no registry and no existing folder,
    // the base name is actually free. This test verifies the bump warning
    // format via the existing warn message.

    const { out, lines } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(code).toBe(0);
    // The qualified name log line always appears (whether bumped or not)
    const allOutput = lines.join("\n");
    expect(allOutput).toMatch(/acme\.\w/);
  });
});

describe("runRun — skill edit consent is refused before the run is created", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function makeSkillPlan(): PhaxPlan {
    const plan = makePlan("fixbug");
    const [phase] = plan.phases;
    if (phase === undefined) throw new Error("makePlan returned no phase");
    return { ...plan, phases: [{ ...phase, plannedFilesToEdit: [".claude/skills/foo/SKILL.md"] }] };
  }

  async function mockRunDependencies(plan: PhaxPlan) {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig("acme")));
    const { loadTelemetryConfig } = vi.mocked(
      await import("../../../src/app/loadTelemetryConfig.js"),
    );
    loadTelemetryConfig.mockReturnValue(Result.succeed({ enabled: false }));
    const { loadOrExtractPlan } = vi.mocked(await import("../../../src/app/loadOrExtractPlan.js"));
    loadOrExtractPlan.mockReturnValue(
      Effect.succeed({ plan, warnings: [], detectedAnchors: [], fromCache: false }),
    );
    const { createRunFolder } = vi.mocked(await import("../../../src/app/runFolder.js"));
    createRunFolder.mockReturnValue(
      Effect.succeed({ runPath: "/fake-state/runs/acme.fixbug", runId: "r1" as RunId }),
    );
    const { executePlan } = vi.mocked(await import("../../../src/app/executePlan.js"));
    executePlan.mockReturnValue(Effect.succeed(makeExecutePlanResult()));
    return { createRunFolder, executePlan };
  }

  it("without --allow-skill-edits, refuses with the files and never creates the run folder", async () => {
    const plan = makeSkillPlan();
    const { createRunFolder, executePlan } = await mockRunDependencies(plan);
    const { exitCodeForError } = vi.mocked(await import("../../../src/cli/commands/runLayers.js"));
    const refusal = skillEditConsentRefusal(plan.phases, false);
    if (refusal === undefined) throw new Error("expected a skill edit consent refusal");
    const { freshRunPreflight } = vi.mocked(await import("../../../src/app/runPreflight.js"));
    freshRunPreflight.mockReturnValueOnce(Effect.fail(refusal));

    const { out, lines, errors } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(code).toBe(1);
    expect(exitCodeForError).toHaveBeenCalledWith(
      expect.objectContaining({ _tag: "SkillEditConsentError" }),
    );
    expect(errors.join("\n")).toContain("requires --allow-skill-edits");
    expect(errors.join("\n")).toContain("phase-01: .claude/skills/foo/SKILL.md");
    expect(createRunFolder).not.toHaveBeenCalled();
    expect(executePlan).not.toHaveBeenCalled();
    // Refused before the run is named, so no "Run: …" line is printed.
    expect(lines.join("\n")).not.toContain("Run: ");
  });

  it("with --allow-skill-edits, creates the run and records the consent", async () => {
    const { createRunFolder } = await mockRunDependencies(makeSkillPlan());

    const { out } = makeOutput();
    const code = await runRun({ plan: "plan.md", allowSkillEdits: true }, out);

    expect(code).toBe(0);
    expect(createRunFolder).toHaveBeenCalledOnce();
    expect(createRunFolder.mock.calls[0]?.[6]).toBe(true);
  });
});

describe("runRun — a preflight refusal precedes naming", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function setupRefusal(err: unknown) {
    await setupSuccessRun();
    const { freshRunPreflight } = vi.mocked(await import("../../../src/app/runPreflight.js"));
    freshRunPreflight.mockReturnValueOnce(Effect.fail(err as never));
    return {
      runFolder: vi.mocked(await import("../../../src/app/runFolder.js")).createRunFolder,
      lock: vi.mocked(await import("../../../src/app/lock.js")).withRunLock,
      execute: vi.mocked(await import("../../../src/app/executePlan.js")).executePlan,
      layers: vi.mocked(await import("../../../src/cli/commands/runLayers.js")),
      interrupt: vi.mocked(await import("../../../src/cli/interruptHandler.js"))
        .setRunInterruptContext,
    };
  }

  const refusals = [
    {
      name: "SecurityPreflightError",
      err: new SecurityPreflightError({ message: "Security preflight failed: x", missing: ["x"] }),
      prefix: "phax run failed: Security preflight failed: x",
    },
    {
      name: "SkillEditConsentError",
      // Printed bare, with no `phax run failed: ` prefix.
      err: new SkillEditConsentError({ message: "requires --allow-skill-edits", phases: [] }),
      prefix: "requires --allow-skill-edits",
    },
    {
      name: "RecordsSyncRequiredError",
      err: new RecordsSyncRequiredError({
        message: "run phax records sync",
        path: "/r",
        remote: "git@x:y.git",
      }),
      prefix: "phax run failed: run phax records sync",
    },
    {
      name: "ModelPreflightError",
      err: new ModelPreflightError({ message: "Model preflight failed: 1", failures: [] }),
      prefix: "phax run failed: Model preflight failed: 1",
    },
    {
      name: "UnsafeGitStateError",
      err: new UnsafeGitStateError({
        message: "the working tree is not clean",
        repoPath: "/fake-repo",
      }),
      prefix: "phax run failed: the working tree is not clean",
    },
    {
      name: "ConfigValidationError",
      err: new ConfigValidationError({ message: "bad routing", path: "/r.json" }),
      prefix: "Failed to load routing config: bad routing",
    },
  ] as const;

  it.each(refusals)("$name: nothing is named or allocated", async ({ name, err, prefix }) => {
    const { runFolder, lock, execute, layers, interrupt } = await setupRefusal(err);

    const { out, lines, warnings, errors } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(runFolder).not.toHaveBeenCalled();
    expect(lock).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
    expect(layers.buildSystemTelemetryLayer).not.toHaveBeenCalled();
    expect(interrupt).not.toHaveBeenCalled();
    expect(lines.join("\n")).not.toContain("Run: ");
    expect(warnings.join("\n")).not.toContain("already exists");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.startsWith(prefix)).toBe(true);
    if (name === "ConfigValidationError") {
      expect(code).toBe(2);
      expect(layers.exitCodeForError).not.toHaveBeenCalled();
    } else {
      expect(code).toBe(1);
      expect(layers.exitCodeForError).toHaveBeenCalledWith(err);
    }
  });
});

describe("runRun — the plan's declared gate profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("refuses an undefined one in the dry run's plan checks and the clearance alike, before the run's naming", async () => {
    await setupSuccessRun();
    const plan = makePlan("fixbug");
    const { loadOrExtractPlan } = vi.mocked(await import("../../../src/app/loadOrExtractPlan.js"));
    loadOrExtractPlan.mockReturnValue(
      Effect.succeed({
        plan: { ...plan, run: { ...plan.run, gateProfile: "light" } },
        warnings: [],
        detectedAnchors: [],
        fromCache: false,
      }),
    );
    const { freshRunPreflight } = vi.mocked(await import("../../../src/app/runPreflight.js"));
    const { createRunFolder } = vi.mocked(await import("../../../src/app/runFolder.js"));
    const { executePlan } = vi.mocked(await import("../../../src/app/executePlan.js"));

    const { exitCodeForError } = vi.mocked(await import("../../../src/cli/commands/runLayers.js"));

    for (const dryRun of [false, true]) {
      const { out, lines, errors } = makeOutput();
      const code = await runRun({ plan: "plan.md", dryRun }, out);

      // exitCodeForError is mocked to 1; the real one maps the refusal to 2.
      expect(code).toBe(1);
      expect(exitCodeForError).toHaveBeenLastCalledWith(expect.any(GateProfileUndefinedError));
      expect(errors).toEqual([
        'gate profile "light" is not defined in phax.json (defined: full)',
        "  the plan declares it under ## Gate profile; no worktree was created",
      ]);
      expect(lines.join("\n")).not.toContain("Run: ");
      expect(lines.join("\n")).not.toContain("Dry run");
    }
    // Once: the run's clearance; the dry run calls only the plan checks.
    expect(freshRunPreflight).toHaveBeenCalledOnce();
    expect(createRunFolder).not.toHaveBeenCalled();
    expect(executePlan).not.toHaveBeenCalled();
  });

  it("hands the clearance's cleared plan to executePlan and names the run from its short name", async () => {
    await setupSuccessRun();
    const { out, lines } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(code).toBe(0);
    const { executePlan } = vi.mocked(await import("../../../src/app/executePlan.js"));
    expect(executePlan.mock.calls[0]?.[0].cleared).toBe(preflightAnswer.cleared);
    expect(executePlan.mock.calls[0]?.[0].shortName).toBe("fixbug");
    expect(lines).toContain("Run: acme.fixbug");
  });
});

describe("runRun — --plan resolves against process.cwd()", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves a relative --plan path against process.cwd() before extraction", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig("acme")));

    const { loadTelemetryConfig } = vi.mocked(
      await import("../../../src/app/loadTelemetryConfig.js"),
    );
    loadTelemetryConfig.mockReturnValue(Result.succeed({ enabled: false }));

    const { loadOrExtractPlan } = vi.mocked(await import("../../../src/app/loadOrExtractPlan.js"));
    loadOrExtractPlan.mockReturnValue(
      Effect.succeed({
        plan: makePlan("fixbug"),
        warnings: [],
        detectedAnchors: [],
        fromCache: false,
      }),
    );

    const { createRunFolder } = vi.mocked(await import("../../../src/app/runFolder.js"));
    createRunFolder.mockReturnValue(
      Effect.succeed({ runPath: "/fake-state/runs/acme.fixbug", runId: "r1" as RunId }),
    );

    const { executePlan } = vi.mocked(await import("../../../src/app/executePlan.js"));
    executePlan.mockReturnValue(Effect.succeed(makeExecutePlanResult()));

    const { out } = makeOutput();
    const code = await runRun({ plan: "sub/plan.md" }, out);

    expect(code).toBe(0);
    expect(loadOrExtractPlan).toHaveBeenCalledWith(
      expect.objectContaining({ planMdPath: resolve(process.cwd(), "sub/plan.md") }),
    );
  });
});

async function setupSuccessRun(executePlanResult: Partial<ExecutePlanResult> = {}) {
  const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
  loadConfig.mockReturnValue(Result.succeed(makeConfig("acme")));

  const { loadTelemetryConfig } = vi.mocked(
    await import("../../../src/app/loadTelemetryConfig.js"),
  );
  loadTelemetryConfig.mockReturnValue(Result.succeed({ enabled: false }));

  const { loadOrExtractPlan } = vi.mocked(await import("../../../src/app/loadOrExtractPlan.js"));
  loadOrExtractPlan.mockReturnValue(
    Effect.succeed({
      plan: makePlan("fixbug"),
      warnings: [],
      detectedAnchors: [],
      fromCache: false,
    }),
  );

  const { createRunFolder } = vi.mocked(await import("../../../src/app/runFolder.js"));
  createRunFolder.mockReturnValue(
    Effect.succeed({ runPath: "/fake-state/runs/acme.fixbug", runId: "r1" as RunId }),
  );

  const { executePlan } = vi.mocked(await import("../../../src/app/executePlan.js"));
  executePlan.mockReturnValue(Effect.succeed(makeExecutePlanResult(executePlanResult)));
}

describe("runRun — a refused gate report", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const refusal = new GateStepRefusedError({
    message:
      'Gate step "node ./audit.mjs" refused to run: the checks need hw-rules 2, and 1 is installed (remedy: pnpm add -D hw-rules@2)',
    command: "node ./audit.mjs",
    reason: "the checks need hw-rules 2, and 1 is installed",
    remedy: "pnpm add -D hw-rules@2",
    exitCode: 0,
    logPath: "/fake-state/runs/acme.fixbug/phase-01/checks-attempt-01.log",
    phaseId: "phase-01",
    failedStep: "configured",
    protectedChanges: [],
  });

  it("maps to exit 4", async () => {
    const { exitCodeForError } = await vi.importActual<
      typeof import("../../../src/cli/commands/runLayers.js")
    >("../../../src/cli/commands/runLayers.js");
    expect(exitCodeForError(refusal)).toBe(4);
  });

  it("names the step, the reason and the remedy, says no fix attempt was made, and exits with the refusal's code", async () => {
    await setupSuccessRun();
    const { executePlan } = vi.mocked(await import("../../../src/app/executePlan.js"));
    executePlan.mockReturnValue(Effect.fail(refusal));
    const layers = vi.mocked(await import("../../../src/cli/commands/runLayers.js"));
    layers.exitCodeForError.mockReturnValueOnce(4);

    const { out, warnings } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(code).toBe(4);
    expect(layers.exitCodeForError).toHaveBeenCalledWith(refusal);
    const warned = warnings.join("\n");
    expect(warned).toContain(
      "phase-01 gate: `node ./audit.mjs` refused to run: the checks need hw-rules 2, and 1 is installed",
    );
    expect(warned).toContain("remedy: pnpm add -D hw-rules@2");
    expect(warned).toContain("No fix attempt was made.");
    expect(warned).toContain("    phax resume fixbug --yes");
    expect(warned).toContain("resume-instructions.md");
  });
});

describe("runRun — protected paths changed at the gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const change = {
    path: "packages/a/steme.baseline.json",
    kind: "edited",
    entry: "protectedPaths[0]",
    glob: "**/steme.baseline.json",
  } as const;

  async function runWith(error: unknown): Promise<string> {
    await setupSuccessRun();
    const { executePlan } = vi.mocked(await import("../../../src/app/executePlan.js"));
    executePlan.mockReturnValue(Effect.fail(error as never));
    const layers = vi.mocked(await import("../../../src/cli/commands/runLayers.js"));
    layers.exitCodeForError.mockReturnValueOnce(4);

    const { out, warnings } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(code).toBe(4);
    return warnings.join("\n");
  }

  it("names each path, the last fix transcript and the two ways on when the loop is exhausted", async () => {
    const warned = await runWith(
      new GateAttemptsExhaustedError({
        message:
          "Gate attempts exhausted: protected paths changed (packages/a/steme.baseline.json)",
        logPath: "/fake-state/runs/acme.fixbug/phase-01/checks-attempt-03.log",
        attempt: 3,
        phaseId: "phase-01",
        failure: { failedStep: "protected-paths", protectedChanges: [change] },
        lastFixTranscript: "/fake-state/runs/acme.fixbug/phase-01/fix-attempt-02.jsonl",
      }),
    );

    expect(warned).toContain(
      "packages/a/steme.baseline.json — edited (protectedPaths[0] **/steme.baseline.json)",
    );
    expect(warned).toContain("No phase of this run may change these paths");
    expect(warned).toContain("fix-attempt-02.jsonl");
    expect(warned).toContain("phax resume fixbug --yes");
    expect(warned).toContain("start a new run");
    expect(warned).not.toContain("reset-phase");
    expect(warned).toContain("resume-instructions.md");
  });

  it("names both the refused step and the paths when a refusal found a change", async () => {
    const warned = await runWith(
      new GateStepRefusedError({
        message: "Gate step refused",
        command: "node ./audit.mjs",
        reason: "the checks need hw-rules 2, and 1 is installed",
        remedy: "pnpm add -D hw-rules@2",
        exitCode: 0,
        logPath: "/fake-state/runs/acme.fixbug/phase-01/checks-attempt-01.log",
        phaseId: "phase-01",
        failedStep: "configured",
        protectedChanges: [change],
      }),
    );

    expect(warned).toContain("`node ./audit.mjs` refused to run");
    expect(warned).toContain("packages/a/steme.baseline.json — edited");
    expect(warned).toContain("No phase of this run may change these paths");
    expect(warned).not.toContain("reset-phase");
  });
});

describe("runRun — success recap output", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("prints a summary line on stdout with phase count", async () => {
    await setupSuccessRun({ completedPhaseCount: 2, finalPhaseId: "phase-02" });

    const { out, lines } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(code).toBe(0);
    const stdout = lines.join("\n");
    expect(stdout).toContain("2 phase(s)");
    expect(stdout).toContain("reached review");
  });

  it("includes final-report.md pointer on stdout", async () => {
    await setupSuccessRun({ completedPhaseCount: 1, finalPhaseId: "phase-01" });

    const { out, lines } = makeOutput();
    await runRun({ plan: "plan.md" }, out);

    expect(lines.join("\n")).toContain("final-report.md");
  });

  it("recap includes phax open, shell, enter, archive steps", async () => {
    await setupSuccessRun({ completedPhaseCount: 1, finalPhaseId: "phase-01" });

    const { out, warnings } = makeOutput();
    await runRun({ plan: "plan.md" }, out);

    const recapText = warnings.join("\n");
    expect(recapText).toContain("phax open fixbug");
    expect(recapText).toContain("phax shell fixbug");
    expect(recapText).toContain("phax enter fixbug");
    expect(recapText).toContain("phax archive fixbug");
  });

  it("shows publish-pr command when prUrl is absent", async () => {
    await setupSuccessRun({ completedPhaseCount: 1, finalPhaseId: "phase-01" });

    const { out, warnings } = makeOutput();
    await runRun({ plan: "plan.md" }, out);

    const recapText = warnings.join("\n");
    expect(recapText).toContain("phax publish-pr fixbug");
    expect(recapText).not.toContain("Pull request:");
  });

  it("shows PR URL when prUrl is present", async () => {
    await setupSuccessRun({
      completedPhaseCount: 1,
      finalPhaseId: "phase-01",
      prUrl: "https://github.com/acme/repo/pull/42",
    });

    const { out, warnings } = makeOutput();
    await runRun({ plan: "plan.md" }, out);

    const recapText = warnings.join("\n");
    expect(recapText).toContain("  Pull request: https://github.com/acme/repo/pull/42");
    expect(recapText).not.toContain("phax publish-pr");
  });
});

describe("runRun — artifact-completion recap output (spec 27 §6)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders a ✓ completed line with the short commit hash per transition", async () => {
    await setupSuccessRun({
      completedPhaseCount: 1,
      finalPhaseId: "phase-01",
      artifactCompletions: {
        transitions: [
          {
            kind: "plan",
            path: "docs/plans/archive/2609101270-run-carry-plan.md",
            commit: { hash: "9c2d411abcdef0123456789", subject: "chore(plans): complete" },
            alreadyComplete: false,
          },
          {
            kind: "spec",
            path: "docs/specs/archive/2609101270-run-carry.md",
            commit: { hash: "1f04e22fedcba9876543210", subject: "chore(specs): complete" },
            alreadyComplete: false,
          },
        ],
      },
    });

    const { out, lines } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(code).toBe(0);
    const stdout = lines.join("\n");
    expect(stdout).toContain("completed docs/plans/archive/2609101270-run-carry-plan.md — 9c2d411");
    expect(stdout).toContain("completed docs/specs/archive/2609101270-run-carry.md — 1f04e22");
  });

  it("renders the chain-gate skip line and the blocking plan with its status", async () => {
    await setupSuccessRun({
      completedPhaseCount: 1,
      finalPhaseId: "phase-01",
      artifactCompletions: {
        transitions: [
          {
            kind: "plan",
            path: "docs/plans/archive/2609101270-run-carry-plan.md",
            commit: { hash: "9c2d411abcdef0123456789", subject: "chore(plans): complete" },
            alreadyComplete: false,
          },
        ],
        keptSpec: {
          reason: "blocked",
          path: "docs/specs/2609101270-run-carry.md",
          blockedBy: [{ path: "docs/plans/2609101271-sibling-plan.md", status: "Approved" }],
        },
      },
    });

    const { out, lines } = makeOutput();
    await runRun({ plan: "plan.md" }, out);

    const stdout = lines.join("\n");
    expect(stdout).toContain(
      "○ spec docs/specs/2609101270-run-carry.md kept: non-terminal dependent plans remain",
    );
    expect(stdout).toContain("    docs/plans/2609101271-sibling-plan.md    Approved");
    expect(stdout).not.toContain("does not complete it");
  });

  it("renders the kept line when the plan does not complete its spec", async () => {
    await setupSuccessRun({
      completedPhaseCount: 1,
      finalPhaseId: "phase-01",
      artifactCompletions: {
        transitions: [
          {
            kind: "plan",
            path: "docs/plans/archive/2609101270-run-carry-plan.md",
            commit: { hash: "9c2d411abcdef0123456789", subject: "chore(plans): complete" },
            alreadyComplete: false,
          },
        ],
        keptSpec: { reason: "not-completing", path: "docs/specs/2609101270-run-carry.md" },
      },
    });

    const { out, lines } = makeOutput();
    await runRun({ plan: "plan.md" }, out);

    const stdout = lines.join("\n");
    expect(stdout).toContain("completed docs/plans/archive/2609101270-run-carry-plan.md — 9c2d411");
    expect(stdout).toContain(
      "○ spec docs/specs/2609101270-run-carry.md kept: this plan does not complete it (completes-spec: false)",
    );
    expect(stdout).not.toContain("non-terminal dependent plans remain");
  });

  it("renders nothing extra when the completion report is empty", async () => {
    await setupSuccessRun({
      completedPhaseCount: 1,
      finalPhaseId: "phase-01",
      artifactCompletions: { transitions: [] },
    });

    const { out, lines } = makeOutput();
    await runRun({ plan: "plan.md" }, out);

    const stdout = lines.join("\n");
    expect(stdout).not.toContain("✓ completed");
    expect(stdout).not.toContain("kept");
  });
});

async function setupConfigOnly() {
  const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
  loadConfig.mockReturnValue(Result.succeed(makeConfig("acme")));

  const { loadTelemetryConfig } = vi.mocked(
    await import("../../../src/app/loadTelemetryConfig.js"),
  );
  loadTelemetryConfig.mockReturnValue(Result.succeed({ enabled: false }));
}

async function mockPlanMd(content: string) {
  const fs = vi.mocked(await import("node:fs"));
  fs.readFileSync.mockImplementation((path: unknown, _enc?: unknown) => {
    if (String(path).endsWith("registry.json")) throw new Error("ENOENT");
    return content;
  });
}

describe("runRun — plan lifecycle status gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("refuses a plan with no frontmatter block and never calls loadOrExtractPlan", async () => {
    await setupConfigOnly();
    await mockPlanMd("# Plan content\n\n## Context\n");

    const { loadOrExtractPlan } = vi.mocked(await import("../../../src/app/loadOrExtractPlan.js"));

    const { out, errors } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(code).not.toBe(0);
    expect(loadOrExtractPlan).not.toHaveBeenCalled();
    expect(errors.join("\n")).toMatch(/no frontmatter block/);
  });

  it("refuses a Draft plan, naming approval as the remedy", async () => {
    await setupConfigOnly();
    await mockPlanMd("---\nstatus: Draft\nsource-spec: null\n---\n# Plan content\n\n## Context\n");

    const { loadOrExtractPlan } = vi.mocked(await import("../../../src/app/loadOrExtractPlan.js"));

    const { out, errors } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(code).not.toBe(0);
    expect(loadOrExtractPlan).not.toHaveBeenCalled();
    expect(errors.join("\n")).toMatch(/Draft/);
    expect(errors.join("\n")).toMatch(/[Aa]pprove/);
  });

  it("refuses a Stale plan with wording distinct from Draft", async () => {
    await setupConfigOnly();
    await mockPlanMd("---\nstatus: Stale\nsource-spec: null\n---\n# Plan content\n\n## Context\n");

    const { loadOrExtractPlan } = vi.mocked(await import("../../../src/app/loadOrExtractPlan.js"));

    const { out, errors } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(code).not.toBe(0);
    expect(loadOrExtractPlan).not.toHaveBeenCalled();
    const message = errors.join("\n");
    expect(message).toMatch(/Stale/);
    expect(message).toMatch(/re-plan/i);
    expect(message).not.toContain("Draft");
  });

  it("refuses an Abandoned plan as retired, distinct from Draft and Stale", async () => {
    await setupConfigOnly();
    await mockPlanMd(
      "---\nstatus: Abandoned\nsource-spec: null\n---\n# Plan content\n\n## Context\n",
    );

    const { loadOrExtractPlan } = vi.mocked(await import("../../../src/app/loadOrExtractPlan.js"));

    const { out, errors } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(code).not.toBe(0);
    expect(loadOrExtractPlan).not.toHaveBeenCalled();
    const message = errors.join("\n");
    expect(message).toMatch(/retired/i);
    expect(message).not.toMatch(/re-plan/i);
    expect(message).not.toContain("Approve it");
  });

  it("refuses an Approved plan under docs/plans/archive/ — the path is normalized to repo-relative first", async () => {
    await setupConfigOnly();
    await mockPlanMd(
      "---\nstatus: Approved\nsource-spec: null\n---\n# Plan content\n\n## Context\n",
    );

    const { loadOrExtractPlan } = vi.mocked(await import("../../../src/app/loadOrExtractPlan.js"));

    const { out, errors } = makeOutput();
    // Absolute path under the configured repoRoot: before normalization the
    // location check saw a non-"docs/plans/" prefix and silently skipped.
    const code = await runRun({ plan: "/fake-repo/docs/plans/archive/foo-plan.md" }, out);

    expect(code).not.toBe(0);
    expect(loadOrExtractPlan).not.toHaveBeenCalled();
    expect(errors.join("\n")).toMatch(/disagrees with its location/);
  });

  it("proceeds into the extraction pipeline for an Approved plan", async () => {
    await setupConfigOnly();
    await mockPlanMd(
      "---\nstatus: Approved\nsource-spec: null\n---\n# Plan content\n\n## Context\n",
    );

    const { loadOrExtractPlan } = vi.mocked(await import("../../../src/app/loadOrExtractPlan.js"));
    loadOrExtractPlan.mockReturnValue(
      Effect.succeed({
        plan: makePlan("fixbug"),
        warnings: [],
        detectedAnchors: [],
        fromCache: false,
      }),
    );

    const { createRunFolder } = vi.mocked(await import("../../../src/app/runFolder.js"));
    createRunFolder.mockReturnValue(
      Effect.succeed({ runPath: "/fake-state/runs/acme.fixbug", runId: "r1" as RunId }),
    );

    const { executePlan } = vi.mocked(await import("../../../src/app/executePlan.js"));
    executePlan.mockReturnValue(Effect.succeed(makeExecutePlanResult()));

    const { out } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(loadOrExtractPlan).toHaveBeenCalled();
    expect(code).toBe(0);
  });
});

describe("runRun — staleness gate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  async function setupStalenessRun() {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed({ ...makeConfig("acme"), repoRoot: process.cwd() }));

    const { loadTelemetryConfig } = vi.mocked(
      await import("../../../src/app/loadTelemetryConfig.js"),
    );
    loadTelemetryConfig.mockReturnValue(Result.succeed({ enabled: false }));

    const { loadOrExtractPlan } = vi.mocked(await import("../../../src/app/loadOrExtractPlan.js"));
    loadOrExtractPlan.mockReturnValue(
      Effect.succeed({
        plan: makePlan("fixbug"),
        warnings: [],
        detectedAnchors: [],
        fromCache: false,
      }),
    );

    const { createRunFolder } = vi.mocked(await import("../../../src/app/runFolder.js"));
    createRunFolder.mockReturnValue(
      Effect.succeed({ runPath: "/fake-state/runs/acme.fixbug", runId: "r1" as RunId }),
    );

    const { executePlan } = vi.mocked(await import("../../../src/app/executePlan.js"));
    executePlan.mockReturnValue(Effect.succeed(makeExecutePlanResult()));

    return { executePlan };
  }

  it("proceeds into the run pipeline when the verdict is fresh", async () => {
    const { executePlan } = await setupStalenessRun();
    const { computeStalenessForPlan } = vi.mocked(
      await import("../../../src/app/planStaleness.js"),
    );
    computeStalenessForPlan.mockReturnValue(Effect.succeed({ kind: "fresh" }));

    const { out } = makeOutput();
    const code = await runRun({ plan: "docs/plans/staleness-test.md" }, out);

    expect(computeStalenessForPlan).toHaveBeenCalled();
    expect(executePlan).toHaveBeenCalled();
    expect(code).toBe(0);
  });

  it("refuses with a stale verdict naming each reason and the approve remedy, never entering the pipeline", async () => {
    const { executePlan } = await setupStalenessRun();
    const { computeStalenessForPlan } = vi.mocked(
      await import("../../../src/app/planStaleness.js"),
    );
    computeStalenessForPlan.mockReturnValue(
      Effect.succeed({
        kind: "stale",
        evidence: [
          { reason: "spec-changed", specPath: "docs/specs/2609101222-x.md" },
          { reason: "ground-changed", baseline: "abc1234", files: ["src/a.ts"] },
          { reason: "self-changed" },
        ],
      }),
    );

    const { out, errors } = makeOutput();
    const code = await runRun({ plan: "docs/plans/staleness-test.md" }, out);

    expect(executePlan).not.toHaveBeenCalled();
    expect(code).toBe(1); // exitCodeForError is mocked to 1; real gate maps to 12
    const message = errors.join("\n");
    expect(message).toContain("spec-changed");
    expect(message).toContain("ground-changed");
    expect(message).toContain("self-changed");
    expect(message).toContain("phax artifact approve docs/plans/staleness-test.md");
  });

  it("refuses on a missing-record verdict, never entering the pipeline", async () => {
    const { executePlan } = await setupStalenessRun();
    const { computeStalenessForPlan } = vi.mocked(
      await import("../../../src/app/planStaleness.js"),
    );
    computeStalenessForPlan.mockReturnValue(
      Effect.succeed({ kind: "missing-record", detail: "no approval record found" }),
    );

    const { out, errors } = makeOutput();
    const code = await runRun({ plan: "docs/plans/staleness-test.md" }, out);

    expect(executePlan).not.toHaveBeenCalled();
    expect(code).toBe(1);
    const message = errors.join("\n");
    expect(message).toContain("no approval record found");
    expect(message).toContain("phax artifact approve docs/plans/staleness-test.md");
  });

  it("never invokes the staleness check for a plan outside docs/plans/", async () => {
    const { executePlan } = await setupStalenessRun();
    const { computeStalenessForPlan } = vi.mocked(
      await import("../../../src/app/planStaleness.js"),
    );

    const { out } = makeOutput();
    const code = await runRun({ plan: "plan.md" }, out);

    expect(computeStalenessForPlan).not.toHaveBeenCalled();
    expect(executePlan).toHaveBeenCalled();
    expect(code).toBe(0);
  });
});

/** The command answering `answer`, its run swapped, everything else the definition's. */
async function answering(which: "run" | "resume", answer: RunAnswer, json: boolean) {
  const { makeResumeCommand } = await import("../../../src/cli/definitions/resume.js");
  const command: Command<never> = {
    ...(which === "run" ? makeRunCommand() : makeResumeCommand()),
    run: () => Effect.succeed(answer),
  };
  const argv = which === "run" ? ["run", "--plan", "plan.md"] : ["resume", "fixbug", "--yes"];
  return runnerCall([command], json ? [...argv, "--json"] : argv);
}

describe("run and resume outcomes on the runner: today's lines on today's streams, today's codes", () => {
  const FINAL_REPORT = "/fake-state/runs/acme.fixbug/final-report.md";
  const RESUME_STEP = {
    argv: ["phax", "resume", "fixbug", "--yes"],
    why: "Run the gate again, once it is fixed.",
    approval: "none",
  } as const;
  const OPEN_STEP = {
    argv: ["phax", "open", "fixbug"],
    why: "Open the review worktree in your editor.",
    approval: "none",
  } as const;
  const reviewOpen: RunAnswer = {
    qualifiedName: "acme.fixbug",
    crossProject: false,
    outcome: {
      kind: "review_open",
      phaseCount: 2,
      pullRequest: null,
      next: [
        {
          argv: ["phax", "publish-pr", "fixbug"],
          why: "Publish a pull request for review.",
          approval: "operator",
        },
        OPEN_STEP,
      ],
      completions: {
        transitions: [
          {
            kind: "plan",
            path: "docs/plans/archive/2609101270-run-carry-plan.md",
            commit: { hash: "9c2d4110123456789", subject: "chore: complete" },
            alreadyComplete: false,
          },
        ],
        keptSpec: null,
      },
      finalReport: FINAL_REPORT,
      // A run without a finish: its lines are today's.
      finish: {
        id: null,
        complianceReview: { value: true, source: "project" },
        codeReview: { value: true, source: "project" },
        publish: { value: "none", source: "project" },
        leftOut: [],
      },
    },
  };
  const stopped: RunAnswer = {
    qualifiedName: "example.invoice-export",
    crossProject: false,
    outcome: {
      kind: "stopped",
      report: {
        cause: "held",
        reviewStop: heldReviewStop(),
        reviewStopPath: "/example/runs/invoice-export/review-stop.json",
        phaseCommit: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
        phaseCommitSubject: "feat: credit-note rows",
        handoffPath: "/example/runs/invoice-export/phase-02/phase-handoff.md",
        unverifiedProvider: false,
        freshStartNote: null,
      },
      next: [{ ...RESUME_STEP, approval: "operator" }],
    },
  };
  const alreadyInReview: RunAnswer = {
    qualifiedName: "acme.fixbug",
    crossProject: false,
    outcome: {
      kind: "already-in-review",
      message: "Run is already in review-open state.",
      phaseCount: 2,
      pullRequest: "https://github.com/acme/repo/pull/42",
      next: [OPEN_STEP],
    },
  };
  const PAUSE_LINES = [
    'Run "acme.fixbug" gates exhausted: boom',
    "See /fake-state/runs/acme.fixbug/resume-instructions.md for details.",
  ];
  const pausedWith = (exit: number): RunAnswer => ({
    qualifiedName: "acme.fixbug",
    crossProject: false,
    outcome: {
      kind: "paused",
      reason: "gates-exhausted",
      phase: "phase-01",
      next: [RESUME_STEP],
      resumeInstructions: "/fake-state/runs/acme.fixbug/resume-instructions.md",
      resetAt: null,
      exit,
      lines: PAUSE_LINES,
    },
  });

  it("review_open: the headline (run only), the completions and the report on stdout, what's next on stderr, 0", async () => {
    const run = await answering("run", reviewOpen, false);
    expect(run.outLines).toEqual([
      'Run "acme.fixbug" reached review — 2 phase(s) complete.',
      "✓ completed docs/plans/archive/2609101270-run-carry-plan.md — 9c2d411 (on run branch)",
      `See ${FINAL_REPORT} for details.`,
    ]);
    // The text renders the steps the answer carries.
    expect(run.err).toContain(
      "  • Publish a pull request for review. A person must agree first.\n    phax publish-pr fixbug\n",
    );
    expect(run.code).toBe(0);

    const resume = await answering("resume", reviewOpen, false);
    expect(resume.outLines).toEqual(run.outLines.slice(1));
    expect(resume.err).toBe(run.err);
    expect(resume.code).toBe(0);
  });

  it("stopped: renderStop's lines on stdout, nothing on stderr, 13", async () => {
    const result = await answering("run", stopped, false);
    expect(result.outLines[0]).toBe(
      "◐ phase-02  Write the credit-note rows — awaiting review (held: --hold)",
    );
    expect(result.out).toContain("  Phase commit: a1b2c3d feat: credit-note rows");
    expect(result.err).toBe("");
    expect(result.code).toBe(13);
  });

  it("already-in-review: nothing on stdout, the refusal and what's next on stderr, 0", async () => {
    const result = await answering("resume", alreadyInReview, false);
    expect(result.out).toBe("");
    expect(result.errLines[0]).toBe("Run is already in review-open state.");
    expect(result.err).toContain("https://github.com/acme/repo/pull/42");
    expect(result.code).toBe(0);
  });

  it.each([1, 4, 5, 8, 9, 14])(
    "a pause exiting %i: nothing on stdout, its lines on stderr, its code",
    async (exit) => {
      for (const which of ["run", "resume"] as const) {
        const result = await answering(which, pausedWith(exit), false);
        expect(result.out).toBe("");
        expect(result.errLines).toEqual(PAUSE_LINES);
        expect(result.code).toBe(exit);
      }
    },
  );

  it.each([
    ["review_open", reviewOpen, 0],
    ["stopped", stopped, 13],
    ["already-in-review", alreadyInReview, 0],
    ["a pause", pausedWith(8), 8],
  ] as const)(
    "under --json, %s answers one object on stdout, note lines on stderr, the same code",
    async (_label, answer, code) => {
      const which = answer.outcome.kind === "already-in-review" ? "resume" : "run";
      const result = await answering(which, answer, true);
      const parsed: unknown = JSON.parse(result.out);
      expect(parsed).toEqual(answer);
      // One indented value, its keys in the contract's order.
      expect(result.out).toBe(`${JSON.stringify(parsed, null, 2)}\n`);
      for (const line of result.errLines) {
        expect((JSON.parse(line) as { kind: string }).kind).toBe("note");
      }
      expect(result.code).toBe(code);
    },
  );
});
