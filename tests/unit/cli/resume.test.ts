import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Effect, Result } from "effect";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import type { BranchName } from "../../../src/domain/branded.js";
import type { RunReviewInfo } from "../../../src/domain/runReviewInfo.js";
import type { PhaseState } from "../../../src/domain/state.js";
import type { ResolvedConfig } from "../../../src/schemas/phaxConfig.js";
import type { PhaseStatus } from "../../../src/schemas/status.js";
import type { OwedStep, ResumeDecision, ResumeRefusal } from "../../../src/app/resume.js";
import { phaseStatus } from "../../helpers/phaseStatusFixture.js";
import { RECORDED_RUN } from "../../helpers/runStatusFixture.js";
import { phaxCall } from "../../helpers/runnerCall.js";

// The resume loads the main checkout's configuration; each test sets it through `loadConfig`.
// The run folders hold no snapshot, so the resume runs with it and takes a snapshot of it.
vi.mock("../../../src/app/loadConfig.js", async () => {
  const effect = await import("effect");
  const persisted = await import("../../../src/schemas/persisted.js");
  const project = { $schema: persisted.currentSchemaUrl("phax-config") };
  const loadConfig = vi.fn<(cwd: string, home: unknown) => Result.Result<ResolvedConfig, Error>>();
  return {
    loadConfig,
    loadConfigFromMainCheckout: vi.fn((cwd: string, home: unknown) =>
      effect.Result.map(loadConfig(cwd, home), (config) => ({
        config,
        configRoot: config.repoRoot,
        layers: { project, localOverlay: null, globalOverlay: null },
        files: { project: `${config.repoRoot}/phax.json`, localOverlay: null, globalOverlay: null },
      })),
    ),
  };
});
vi.mock("../../../src/app/loadTelemetryConfig.js", () => ({ loadTelemetryConfig: vi.fn() }));
vi.mock("../../../src/app/resolveRunRef.js", () => ({ resolveRunRef: vi.fn() }));
vi.mock("../../../src/app/resume.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/app/resume.js")>()),
  inspectResumeOfRun: vi.fn(),
}));
vi.mock("../../../src/app/executePlan.js", () => ({ executePlan: vi.fn() }));
vi.mock("../../../src/app/loadPlan.js", () => ({ loadPlan: vi.fn() }));
vi.mock("../../../src/app/lock.js", () => ({
  withRunLock: vi.fn((_key: string, e: unknown) => e),
}));
// What the mocked shared run preflight set answers as its cleared plan. executePlan and the run
// layers are mocked too, so only the resume's code-review switch reads it, from its finish (no
// finish, both reviews and the publication off): the test follows it to executePlan.
const clearedByPreflight = vi.hoisted(() => ({
  clearedBy: "the mocked preflight",
  finish: {
    id: null,
    complianceReview: { value: false, source: "project" },
    codeReview: { value: false, source: "project" },
    publish: { value: "none", source: "project" },
    leftOut: [],
  },
}));
// The runsFrom check passes: the mocked config's run order declares no runsFrom. The resume's
// placeholder finish is the real one.
vi.mock("../../../src/app/runPreflight.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/app/runPreflight.js")>();
  const effect = await import("effect");
  return {
    appliedWithoutFinish: actual.appliedWithoutFinish,
    runPreflights: vi.fn(),
    runsFromPreflight: vi.fn(() => effect.Effect.void),
  };
});
// The resume reads the home's model-routing.json to compare it with the recorded priority: it
// serves the built-in table with the priority the runs here record, so no drift is reported.
vi.mock("../../../src/app/loadRouting.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/app/loadRouting.js")>();
  const effect = await import("effect");
  const { DEFAULT_MODEL_ROUTING } = await import("../../../src/domain/routing/defaults.js");
  const { RECORDED_RUN: recorded } = await import("../../helpers/runStatusFixture.js");
  return {
    ...actual,
    loadModelRouting: vi.fn(() =>
      effect.Effect.succeed({
        ...DEFAULT_MODEL_ROUTING,
        providerPriority: recorded.providerPriority.providers,
      }),
    ),
  };
});
vi.mock("../../../src/cli/commands/runLayers.js", async () => {
  const { Layer } = await import("effect");
  // The resume preflight reads the run's files (run-status.json, publication.json) through the
  // FileSystem port: the real rooted view over the test's temporary state root.
  const { makeRootedNodeFileSystemLayer } = await vi.importActual<
    typeof import("../../../src/infra/fs.js")
  >("../../../src/infra/fs.js");
  return {
    provideRunLayers: vi.fn((effect: unknown) => effect),
    buildSystemTelemetryLayer: vi.fn(),
    exitCodeForError: vi.fn(() => 1),
    makeRepoRootedFileSystemLayer: vi.fn((config: ResolvedConfig) =>
      makeRootedNodeFileSystemLayer(config.repoRoot),
    ),
    // The program preflight's filesystem: its calls run with PHAX_HOME unset, which is not checked.
    makePhaxHomeFileSystemLayer: vi.fn(() => Layer.empty),
  };
});
vi.mock("../../../src/cli/interruptHandler.js", () => ({
  setRunInterruptContext: vi.fn(),
  clearRunInterruptContext: vi.fn(),
}));
vi.mock("../../../src/infra/fs.js", async (importOriginal) => {
  const { Layer } = await import("effect");
  const actual = await importOriginal<typeof import("../../../src/infra/fs.js")>();
  return { ...actual, NodeFileSystemLayer: Layer.empty };
});
vi.mock("../../../src/ports/systemTelemetry.js", () => ({
  NoopSystemTelemetryLayer: {},
  SystemTelemetry: {},
}));

interface Sink {
  log: (m: string) => unknown;
  error: (m: string) => unknown;
}

interface ResumeFlagsUnderTest {
  dryRun?: boolean;
  yes?: boolean;
  skipAcceptance?: boolean;
  skipOracle?: boolean;
}

/** `phax resume <ref>` as a person types it, through the runner: stdout lines go to `out.log`, every
 *  stderr line (notes and declared errors alike) to `out.error`. */
async function runResume(ref: string, opts: ResumeFlagsUnderTest, out: Sink): Promise<number> {
  const argv = ["resume", ref];
  if (opts.dryRun === true) argv.push("--dry-run");
  if (opts.yes === true) argv.push("--yes");
  if (opts.skipAcceptance === true) argv.push("--skip-acceptance");
  if (opts.skipOracle === true) argv.push("--skip-oracle");
  const result = await phaxCall(argv);
  for (const line of result.outLines) out.log(line);
  for (const line of result.errLines) out.error(line);
  return result.code;
}

function makeOutput() {
  const lines: string[] = [];
  const errors: string[] = [];
  return {
    out: {
      log: (m: string) => lines.push(m),
      error: (m: string) => errors.push(m),
    },
    lines,
    errors,
  };
}

function makeConfig(stateRoot: string): ResolvedConfig {
  return {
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
    namespace: "test-ns",
    stateRoot,
    repoRoot: stateRoot,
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
    complianceReview: { enabled: false, model: "claude-sonnet-5", effort: "medium" },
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

function makePhaseStatus(state: PhaseState, index = 0): PhaseStatus {
  const now = new Date().toISOString();
  return phaseStatus({
    phaseId: `phase-0${index + 1}`,
    phaseIndex: index,
    state,
    model: "claude-sonnet-4-6",
    effort: "low",
    branchName: `ai/my-run--phase-0${index + 1}`,
    base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    createdAt: now,
    updatedAt: now,
  });
}

function writeRunStatus(
  runPath: string,
  state: string,
  hold: Record<string, unknown> = { selection: "none" },
): void {
  const now = new Date().toISOString();
  writeFileSync(
    join(runPath, "run-status.json"),
    JSON.stringify({
      $schema: currentSchemaUrl("run-status"),
      namespace: "test-ns",
      shortName: "my-run",
      runId: "run-123",
      state,
      createdAt: now,
      updatedAt: now,
      phasesCount: 2,
      gateProfileId: "full",
      hold,
      ...RECORDED_RUN,
      fix: null,
    }),
  );
}

/** What the mocked inspectResumeOfRun answers: the decision, with the run's count. */
function inspection(
  decision: Result.Result<ResumeDecision, ResumeRefusal>,
  completedPhaseCount = 0,
) {
  return Effect.succeed({ decision, completedPhaseCount });
}

function decisionAt(
  nextPhaseId: string,
  nextPhaseIndex: number,
  fromState: string,
  owedStep: OwedStep = "none",
): Result.Result<ResumeDecision, ResumeRefusal> {
  return Result.succeed({
    shortName: "my-run",
    nextPhaseId,
    nextPhaseIndex,
    fromState,
    worktreePath: undefined,
    skippedPhaseIds: [],
    owedStep,
  });
}

function makeReviewOpenRefusal() {
  return {
    reason: "review_open" as const,
    message: "Run is already in review-open state.",
  };
}

/** The mocked shared run preflight set clears the plan, answering clearedByPreflight. */
async function clearingPreflights(): Promise<void> {
  const { runPreflights } = vi.mocked(await import("../../../src/app/runPreflight.js"));
  runPreflights.mockReturnValue(Effect.succeed(clearedByPreflight) as never);
}

describe("runResume --skip-acceptance", () => {
  let stateRoot: string;
  let runPath: string;

  beforeEach(() => {
    vi.clearAllMocks();
    stateRoot = mkdtempSync(join(tmpdir(), "phax-resume-skip-"));
    runPath = join(stateRoot, "runs", "test-ns.my-run");
    mkdirSync(runPath, { recursive: true });
    writeFileSync(join(runPath, "plan.md"), "# plan\n");
    writeRunStatus(runPath, "interrupted");
  });

  afterEach(() => {
    rmSync(stateRoot, { recursive: true, force: true });
  });

  /** A run restarting at `restartPhase`; phase-02 discharges phase-01's oracle when `paired`. */
  async function setupMocks(restartPhase: "phase-01" | "phase-02", paired: boolean) {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    const { loadTelemetryConfig } = vi.mocked(
      await import("../../../src/app/loadTelemetryConfig.js"),
    );
    const { resolveRunRef } = vi.mocked(await import("../../../src/app/resolveRunRef.js"));
    const { inspectResumeOfRun } = vi.mocked(await import("../../../src/app/resume.js"));
    const { loadPlan } = vi.mocked(await import("../../../src/app/loadPlan.js"));
    const { executePlan } = vi.mocked(await import("../../../src/app/executePlan.js"));

    loadConfig.mockReturnValue(Result.succeed(makeConfig(stateRoot)));
    loadTelemetryConfig.mockReturnValue(Result.succeed({ enabled: false }));
    resolveRunRef.mockReturnValue(
      Result.succeed({
        namespace: "test-ns",
        shortName: "my-run",
        info: { runPath } as unknown as RunReviewInfo,
        crossProject: false,
      }),
    );
    inspectResumeOfRun.mockReturnValue(
      inspection(decisionAt(restartPhase, restartPhase === "phase-01" ? 0 : 1, "interrupted")),
    );
    loadPlan.mockReturnValue(
      Result.succeed({
        run: { branch: "ai/my-run" },
        phases: [
          {
            id: "phase-01",
            acceptance: paired ? { passedBy: "phase-02", files: ["tests/a.test.ts"] } : null,
          },
          { id: "phase-02", acceptance: null },
        ],
      } as never),
    );
    await clearingPreflights();
    executePlan.mockReturnValue(Effect.succeed({ completedPhaseCount: 2 }) as never);
    return executePlan;
  }

  it("refuses a restart phase with no oracle role, with exit 1 and nothing run", async () => {
    const executePlan = await setupMocks("phase-01", false);

    for (const yes of [true, false]) {
      const { out, errors, lines } = makeOutput();
      const code = await runResume("my-run", { yes, skipAcceptance: true }, out);
      expect(code).toBe(1);
      expect(errors).toEqual([
        "--skip-acceptance: phase-01 is neither an acceptance phase nor a passing phase; it has no acceptance step to skip.",
      ]);
      expect(lines.join("\n")).not.toContain("would resume");
    }
    expect(executePlan).not.toHaveBeenCalled();
  });

  it("logs the skipping line and passes skipAcceptance: true at a discharging phase", async () => {
    const executePlan = await setupMocks("phase-02", true);
    const { out, lines } = makeOutput();

    const code = await runResume("my-run", { yes: true, skipAcceptance: true }, out);

    expect(code).toBe(0);
    expect(lines).toContain(
      "  Skipping the acceptance step of phase-02 (--skip-acceptance); its configured gate still runs.",
    );
    const { runPreflights } = vi.mocked(await import("../../../src/app/runPreflight.js"));
    expect(runPreflights).toHaveBeenCalledOnce();
    expect(runPreflights.mock.calls[0]?.[0]).toMatchObject({ startIndex: 1 });
    expect(executePlan).toHaveBeenCalledOnce();
    expect(executePlan.mock.calls[0]?.[0]).toMatchObject({
      skipAcceptance: true,
      cleared: clearedByPreflight,
      branch: "ai/my-run",
    });
    const { readPackageVersion } = await import("../../../src/cli/commands/usage.js");
    expect(executePlan.mock.calls[0]?.[0].phaxVersion).toBe(readPackageVersion());
  });

  it("refuses a run awaiting review, even at an oracle phase, with exit 1 and nothing run", async () => {
    writeRunStatus(runPath, "awaiting_review");
    const executePlan = await setupMocks("phase-01", true);

    for (const yes of [true, false]) {
      const { out, errors, lines } = makeOutput();
      const code = await runResume("my-run", { yes, skipAcceptance: true }, out);
      expect(code).toBe(1);
      expect(errors).toEqual([
        "--skip-acceptance: my-run awaits review at phase-01; a close's authored acceptance step is never skipped. Undo the acceptance-test-file correction, or reset the stop.",
      ]);
      expect(lines.join("\n")).not.toContain("would resume");
    }
    expect(executePlan).not.toHaveBeenCalled();
  });

  it("gives a run awaiting review at a phase in no pair the no-oracle-step refusal", async () => {
    writeRunStatus(runPath, "awaiting_review");
    const executePlan = await setupMocks("phase-01", false);
    const { out, errors } = makeOutput();

    const code = await runResume("my-run", { yes: true, skipAcceptance: true }, out);

    expect(code).toBe(1);
    expect(errors).toEqual([
      "--skip-acceptance: phase-01 is neither an acceptance phase nor a passing phase; it has no acceptance step to skip.",
    ]);
    expect(executePlan).not.toHaveBeenCalled();
  });

  it("passes skipAcceptance: false without the flag", async () => {
    const executePlan = await setupMocks("phase-02", true);
    const { out, lines } = makeOutput();

    await runResume("my-run", { yes: true }, out);

    expect(lines.join("\n")).not.toContain("Skipping the acceptance step");
    expect(executePlan.mock.calls[0]?.[0]).toMatchObject({ skipAcceptance: false });
  });

  it("refuses the retired --skip-oracle first: exit 64, nothing read, nothing run, no status written", async () => {
    writeRunStatus(runPath, "awaiting_review");
    const executePlan = await setupMocks("phase-02", true);
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    const { resolveRunRef } = vi.mocked(await import("../../../src/app/resolveRunRef.js"));
    const statusPath = join(runPath, "run-status.json");
    const before = readFileSync(statusPath, "utf8");
    loadConfig.mockClear();

    for (const yes of [true, false]) {
      const { out, errors, lines } = makeOutput();
      const code = await runResume("my-run", { yes, skipOracle: true }, out);
      // The runner refuses a retired option with the program's `refused` code.
      expect(code).toBe(64);
      // The runner closes a refusal with the program's hint line.
      expect(errors).toEqual([
        "--skip-oracle is no longer read: write --skip-acceptance",
        "Run `phax --help` for usage.",
      ]);
      expect(lines).toEqual([]);
    }
    expect(loadConfig).not.toHaveBeenCalled();
    expect(resolveRunRef).not.toHaveBeenCalled();
    expect(executePlan).not.toHaveBeenCalled();
    expect(readFileSync(statusPath, "utf8")).toBe(before);
  });

  it("the final message counts every committed phase, from executePlan's completedPhaseCount", async () => {
    await setupMocks("phase-02", false);
    const { out, errors } = makeOutput();

    expect(await runResume("my-run", { yes: true }, out)).toBe(0);
    expect(errors.join("\n")).toContain("The run reached review — 2 phase(s) complete.");
  });
});

describe("runResume — a committed phase owing its handoff", () => {
  let stateRoot: string;
  let runPath: string;

  beforeEach(() => {
    vi.clearAllMocks();
    stateRoot = mkdtempSync(join(tmpdir(), "phax-resume-owed-"));
    runPath = join(stateRoot, "runs", "test-ns.my-run");
    mkdirSync(runPath, { recursive: true });
    // A preview and an unconfirmed call clear the plan too, so the run folder holds its plan.md.
    writeFileSync(join(runPath, "plan.md"), "# plan\n");
    writeRunStatus(runPath, "running");
  });

  afterEach(() => {
    rmSync(stateRoot, { recursive: true, force: true });
  });

  async function setupMocks(owedStep: OwedStep) {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    const { loadTelemetryConfig } = vi.mocked(
      await import("../../../src/app/loadTelemetryConfig.js"),
    );
    const { resolveRunRef } = vi.mocked(await import("../../../src/app/resolveRunRef.js"));
    const { inspectResumeOfRun } = vi.mocked(await import("../../../src/app/resume.js"));
    const { loadPlan } = vi.mocked(await import("../../../src/app/loadPlan.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig(stateRoot)));
    loadTelemetryConfig.mockReturnValue(Result.succeed({ enabled: false }));
    resolveRunRef.mockReturnValue(
      Result.succeed({
        namespace: "test-ns",
        shortName: "my-run",
        info: { runPath, phaseStatuses: [] } as unknown as RunReviewInfo,
        crossProject: false,
      }),
    );
    inspectResumeOfRun.mockReturnValue(inspection(decisionAt("phase-01", 0, "running", owedStep)));
    loadPlan.mockReturnValue(
      Result.succeed({ phases: [{ id: "phase-01", acceptance: null }] } as never),
    );
    await clearingPreflights();
    return inspectResumeOfRun;
  }

  it("previews the handoff line when the decision's phase owes its handoff", async () => {
    await setupMocks("handoff");
    const { out, lines } = makeOutput();

    expect(await runResume("my-run", { dryRun: true }, out)).toBe(0);
    expect(lines).toEqual([
      'Run "test-ns.my-run" (state: running) — would resume from phase 1: phase-01',
      "  Writing the missing handoff of phase-01 first (its handoff turn did not finish).",
      "configuration: the run had no snapshot; taken now from the main checkout",
      "security: secure (recorded at start, from phax.json security.profile)",
      "provider priority: claude-code (recorded for this run, from model-routing.json)",
      "",
      "  • Resume the run.",
      "    phax resume my-run --yes",
    ]);
    // A preview writes nothing: the snapshot taken now is saved only by a cleared resume.
    expect(existsSync(join(runPath, "config-snapshot.json"))).toBe(false);
  });

  it("previews the finishing line when only what follows the handoff is owed", async () => {
    await setupMocks("post-handoff");
    const { out, lines } = makeOutput();

    expect(await runResume("my-run", { dryRun: true }, out)).toBe(0);
    expect(lines).toEqual([
      'Run "test-ns.my-run" (state: running) — would resume from phase 1: phase-01',
      "  Finishing phase-01 first: its handoff is in place, its record and cleanup did not run.",
      "configuration: the run had no snapshot; taken now from the main checkout",
      "security: secure (recorded at start, from phax.json security.profile)",
      "provider priority: claude-code (recorded for this run, from model-routing.json)",
      "",
      "  • Resume the run.",
      "    phax resume my-run --yes",
    ]);
  });

  it("refuses an unconfirmed call with exit 15 before any line, naming the phase it would resume", async () => {
    await setupMocks("handoff");
    const { out, lines, errors } = makeOutput();

    expect(await runResume("my-run", {}, out)).toBe(15);
    expect(lines).toEqual([]);
    expect(errors).toEqual([
      '✗ resume refused: it would resume "test-ns.my-run" from phase 1: phase-01; pass --yes to proceed or --dry-run to preview only',
    ]);
    expect(existsSync(join(runPath, "config-snapshot.json"))).toBe(false);
  });

  it("prints no handoff line when the phase owes none", async () => {
    await setupMocks("none");
    const { out, lines } = makeOutput();

    expect(await runResume("my-run", { dryRun: true }, out)).toBe(0);
    expect(lines.join("\n")).toContain("would resume from phase 1: phase-01");
    expect(lines.join("\n")).not.toContain("Writing the missing handoff");
    expect(lines.join("\n")).not.toContain("Finishing");
  });
});

describe("runResume — the recorded hold", () => {
  let stateRoot: string;
  let runPath: string;

  beforeEach(() => {
    vi.clearAllMocks();
    stateRoot = mkdtempSync(join(tmpdir(), "phax-resume-hold-"));
    runPath = join(stateRoot, "runs", "test-ns.my-run");
    mkdirSync(runPath, { recursive: true });
  });

  afterEach(() => {
    rmSync(stateRoot, { recursive: true, force: true });
  });

  async function setupMocks() {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    const { loadTelemetryConfig } = vi.mocked(
      await import("../../../src/app/loadTelemetryConfig.js"),
    );
    const { resolveRunRef } = vi.mocked(await import("../../../src/app/resolveRunRef.js"));
    const { inspectResumeOfRun } = vi.mocked(await import("../../../src/app/resume.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig(stateRoot)));
    loadTelemetryConfig.mockReturnValue(Result.succeed({ enabled: false }));
    resolveRunRef.mockReturnValue(
      Result.succeed({
        namespace: "test-ns",
        shortName: "my-run",
        info: { runPath } as unknown as RunReviewInfo,
        crossProject: false,
      }),
    );
    inspectResumeOfRun.mockReturnValue(
      inspection(Result.fail({ reason: "failed" as const, message: "Run failed." })),
    );
    return inspectResumeOfRun;
  }

  it("reads the hold from run-status.json and passes it to the decision", async () => {
    writeRunStatus(runPath, "interrupted", { selection: "listed", phases: ["phase-01"] });
    const inspect = await setupMocks();

    await runResume("my-run", {}, makeOutput().out);

    expect(inspect).toHaveBeenCalledOnce();
    expect(inspect.mock.calls[0]?.[1]).toEqual({ selection: "listed", phases: ["phase-01"] });
  });

  it("refuses with exit 2, before any decision, when run-status.json cannot be read", async () => {
    const inspect = await setupMocks();
    const { out, errors } = makeOutput();

    expect(await runResume("my-run", {}, out)).toBe(2);
    expect(errors.join("\n")).toContain("run-status.json cannot be read");
    expect(inspect).not.toHaveBeenCalled();
  });
});

describe("runResume — review_open early branch recap", () => {
  let stateRoot: string;
  let runPath: string;

  beforeEach(() => {
    vi.clearAllMocks();
    stateRoot = mkdtempSync(join(tmpdir(), "phax-resume-recap-"));
    runPath = join(stateRoot, "runs", "test-ns.my-run");
    mkdirSync(runPath, { recursive: true });
    writeRunStatus(runPath, "review_open");
  });

  afterEach(() => {
    rmSync(stateRoot, { recursive: true, force: true });
  });

  async function setupMocks(completedPhaseCount: number) {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    const { loadTelemetryConfig } = vi.mocked(
      await import("../../../src/app/loadTelemetryConfig.js"),
    );
    const { resolveRunRef } = vi.mocked(await import("../../../src/app/resolveRunRef.js"));
    const { inspectResumeOfRun } = vi.mocked(await import("../../../src/app/resume.js"));

    loadConfig.mockReturnValue(Result.succeed(makeConfig(stateRoot)));
    loadTelemetryConfig.mockReturnValue(Result.succeed({ enabled: false }));

    const info: RunReviewInfo = {
      namespace: "test-ns",
      shortName: "my-run",
      runId: "run-123",
      runState: "review_open",
      branch: "ai/my-run",
      runTitle: "My Run",
      finalPhaseBranch: "ai/my-run--phase-01" as BranchName,
      stateRoot,
      runPath,
      finalPhaseId: "phase-01",
      finalPhaseTitle: "Phase 01",
      worktreePath: join(stateRoot, "worktrees", "test-ns.my-run", "phase-01"),
      claudeSessionId: undefined,
      gateProfileId: "full",
      phaseStatuses: [makePhaseStatus("review_open", 0)],
      planPhases: [{ id: "phase-01", title: "Phase 01" }],
      updatedAt: new Date().toISOString(),
      stoppedReason: undefined,
      lastError: undefined,
    };

    resolveRunRef.mockReturnValue(
      Result.succeed({ namespace: "test-ns", shortName: "my-run", info, crossProject: false }),
    );
    inspectResumeOfRun.mockReturnValue(
      inspection(Result.fail(makeReviewOpenRefusal()), completedPhaseCount),
    );
  }

  it("shows the inspection's committed-phase count in the recap headline", async () => {
    await setupMocks(2);

    const { out, errors } = makeOutput();
    const code = await runResume("my-run", {}, out);

    expect(code).toBe(0);
    const recap = errors.join("\n");
    expect(recap).toContain("2 phase(s) complete");
  });

  it("shows the PR URL and omits publish-pr suggestion when publication.json has a URL", async () => {
    await setupMocks(1);

    writeFileSync(
      join(runPath, "publication.json"),
      JSON.stringify({
        version: 1,
        enabled: true,
        provider: "github",
        remote: "origin",
        branch: "ai/my-run",
        pushStatus: "pushed",
        prStatus: "created",
        pullRequestUrl: "https://github.com/acme/repo/pull/42",
        createdAt: new Date().toISOString(),
      }),
    );

    const { out, errors } = makeOutput();
    await runResume("my-run", {}, out);

    const recap = errors.join("\n");
    expect(recap).toContain("https://github.com/acme/repo/pull/42");
    expect(recap).not.toContain("phax publish-pr");
  });

  it("shows publish-pr when no publication.json exists", async () => {
    await setupMocks(1);

    const { out, errors } = makeOutput();
    await runResume("my-run", {}, out);

    const recap = errors.join("\n");
    expect(recap).toContain("phax publish-pr");
  });

  it("shows publish-pr when publication.json has no pullRequestUrl", async () => {
    await setupMocks(1);

    writeFileSync(
      join(runPath, "publication.json"),
      JSON.stringify({
        version: 1,
        enabled: true,
        provider: "github",
        remote: "origin",
        branch: "ai/my-run",
        pushStatus: "not_attempted",
        prStatus: "not_attempted",
        createdAt: new Date().toISOString(),
      }),
    );

    const { out, errors } = makeOutput();
    await runResume("my-run", {}, out);

    const recap = errors.join("\n");
    expect(recap).toContain("phax publish-pr");
  });
});
