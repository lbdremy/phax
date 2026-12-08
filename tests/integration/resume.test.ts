import { Effect, Result, Layer } from "effect";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { loadConfig } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { loadOrExtractPlan } from "../../src/app/loadOrExtractPlan.js";
import { setRunStatus } from "../../src/app/registry.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { decodeShortName } from "../../src/domain/branded.js";
import type { ClaudeSessionId } from "../../src/domain/branded.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import type { ResolvedConfig } from "../../src/schemas/phaxConfig.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import {
  createPreflightRepo,
  FIXTURE_EFFORT,
  FIXTURE_MODEL,
  type PreflightRepo,
  recordingOutput,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";
import { processOutput } from "../helpers/processOutput.js";
import { checkedHome } from "../helpers/testHome.js";
import { runStatusFile, RECORDED_RUN } from "../helpers/runStatusFixture.js";

// A temporary home for the modules that compute their ~/.phax paths at import.
/** `phax resume <ref>` through the runner: stdout lines to `port.log`, stderr (notes and a
 *  declared error's sentence alike) to `port.error` as one entry. */
async function runResume(
  ref: string,
  opts: { yes?: boolean },
  port: { log(m: string): void; error(m: string): void },
): Promise<number> {
  const result = await phaxCall(opts.yes === true ? ["resume", ref, "--yes"] : ["resume", ref]);
  for (const line of result.outLines) port.log(line);
  if (result.err !== "") port.error(result.err.replace(/\n$/, ""));
  return result.code;
}

vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
// Telemetry off: `phax resume` would otherwise scaffold ~/.phax/telemetry.json.
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});

let home: ReturnType<typeof isolatePhaxHome>;
beforeEach(() => {
  home = isolatePhaxHome();
});
afterEach(() => {
  home.restore();
});

const HANDOFF_CONTENT = [
  "## What was delivered",
  "Phase completed successfully.",
  "## Key decisions and why",
  "No major decisions.",
  "## Exact locations (file paths and exported names)",
  "No new exports.",
  "## What the next phase needs to know",
  "Ready to proceed.",
].join("\n");

const shortName = Result.getOrThrow(decodeShortName("my-run"));

const rawPlan = {
  version: 1,
  run: {
    shortName: "my-run",
    title: "My Run",
    branch: "ai/my-run",
    requiredCommands: [],
  },
  phases: [
    {
      id: "phase-01",
      title: "First Phase",
      model: "claude-sonnet-4-6",
      effort: "low" as const,
      planMarkdownAnchor: "#phase-01-first",
      plannedFilesToCreate: [] as const,
      plannedFilesToEdit: [] as const,
      optionalFilesToEdit: [] as const,
      commit: { subject: "ai(phase-01): do thing", body: "Does the thing." },
    },
    {
      id: "phase-02",
      title: "Second Phase",
      model: "claude-sonnet-4-6",
      effort: "low" as const,
      planMarkdownAnchor: "#phase-02-second",
      plannedFilesToCreate: [] as const,
      plannedFilesToEdit: [] as const,
      optionalFilesToEdit: [] as const,
      commit: { subject: "ai(phase-02): do more", body: "Does more." },
    },
  ],
} as const;

describe("executePlan — resume from startIndex: 1", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-test-"));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("continues from phase-02 and drives the run to review_open", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
    ).plan;

    const config: ResolvedConfig = {
      raw: {
        version: 1,
        name: "test-project",
        state: { root: stateRoot },
        beforeGate: [],
        gateProfiles: {
          full: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "true", surface: "local", firing: "every-phase", output: "log" }],
          },
        },
        commands: { setup: ["true"] },
      },
      stateRoot,
      namespace: "test-project",
      repoRoot: stateRoot,
      maxFixAttempts: 1,
      extractPlanModel: "claude-haiku-4-5-20251001",
      extractPlanEffort: "low" as const,
      fileReconciliationMode: "report_only" as const,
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
        destination: { kind: "in-repo" as const },
        autoPush: false,
      },

      security: {
        profile: "unsafe",
        filesystem: { allowRead: [], allowWrite: [] },
        network: { profile: "provider-only" },
        mcp: { mode: "disabled", allow: [] },
        agentCommands: [],
      },
    };

    // Create run folder to establish run-status.json and registry entry.
    const setupLayers = Layer.mergeAll(
      makeFakeGit().layer,
      makeFakeShell().layer,
      makeFakeBackend().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );
    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(setupLayers),
      ),
    );

    // Simulate phase-01 already completed: write committed status with worktreePath.
    const now = new Date().toISOString();
    const phase01FolderPath = join(runPath, "phase-01");
    await mkdir(phase01FolderPath, { recursive: true });
    await writeFile(
      join(phase01FolderPath, "status.json"),
      JSON.stringify(
        phaseStatusFile({
          phaseId: "phase-01",
          phaseIndex: 0,
          state: "committed",
          model: "claude-sonnet-4-6",
          effort: "low",
          branchName: "ai/my-run--phase-01",
          base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
          createdAt: now,
          updatedAt: now,
          worktreePath: join(stateRoot, "worktrees", "test-project.my-run", "phase-01"),
          commitHash: "aabbccdd11223344",
        }),
      ),
    );
    await writeFile(
      join(phase01FolderPath, "file-reconciliation.json"),
      JSON.stringify({
        phaseId: "phase-01",
        createdAsPlanned: [],
        editedAsPlanned: [],
        missingPlannedCreate: [],
        missingPlannedEdit: [],
        createdButPlannedEdit: [],
        editedButPlannedCreate: [],
        unplannedCreated: [],
        unplannedEdited: [],
        optionalTouched: [],
        deletions: [],
        renames: [],
        hasDeviations: false,
      }),
    );
    await writeFile(
      join(phase01FolderPath, "file-reconciliation.md"),
      "## File Reconciliation\n\nNo deviations.",
    );
    await writeFile(join(phase01FolderPath, "phase-handoff.md"), HANDOFF_CONTENT);

    // Advance run-status to "running" (as it would be after the run started).
    await writeFile(
      join(runPath, "run-status.json"),
      JSON.stringify(
        runStatusFile({
          namespace: "test-project",
          shortName: "my-run",
          runId,
          state: "running",
          createdAt: now,
          updatedAt: now,
          phasesCount: 2,
          gateProfileId: "full",
        }),
      ),
    );

    // Pre-create phase-02 worktree directory with the handoff file the agent would produce.
    const phase02WorktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-02");
    await mkdir(join(phase02WorktreePath, ".phax-context"), { recursive: true });
    await writeFile(
      join(phase02WorktreePath, ".phax-context", "phase-handoff.md"),
      HANDOFF_CONTENT,
    );

    const fakeGit = makeFakeGit();
    // phase-02 (final): dirty so commitPhase actually commits; cleanupPhase is skipped.
    fakeGit.impl.enqueueWorktreeIsClean(phase02WorktreePath, false);

    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeGit.impl.setHeadCommit("aabb1122");

    const fakeBackend = makeFakeBackend();
    fakeBackend.impl.addRunResponse({
      sessionId: "sess-02" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addResumeResponse({
      sessionId: "sess-02-handoff" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });

    const resumeLayers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      makeFakeGitHub().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const result = await Effect.runPromise(
      Effect.result(
        executePlan({
          phaxVersion: "0.0.0-test",
          output: processOutput,
          cleared: await clearedPlan({
            plan,
            config,
            namespace: "test-project",
            gateProfileId: "full",
            startIndex: 1,
          }),
          shortName,
          branch: plan.run.branch,
          namespace: "test-project",
          config,
          home: checkedHome(phaxHomeOf({}, home.home)),
          runPath,
          runId,
        }).pipe(Effect.provide(resumeLayers)),
      ),
    );

    expect(Result.isSuccess(result)).toBe(true);

    const phase02Status = JSON.parse(
      await readFile(join(runPath, "phase-02", "status.json"), "utf8"),
    ) as { state: string; commitHash?: string };
    expect(phase02Status.state).toBe("review_open");
    expect(phase02Status.commitHash).toBe("aabb1122");

    const runStatus = JSON.parse(await readFile(join(runPath, "run-status.json"), "utf8")) as {
      state: string;
    };
    expect(runStatus.state).toBe("review_open");

    const reviewHandoff = await readFile(join(runPath, "review-handoff.md"), "utf8");
    expect(reviewHandoff).toContain("my-run");

    const finalReport = await readFile(join(runPath, "final-report.md"), "utf8");
    expect(finalReport).toContain("my-run");
  });

  it("does not call prepareRunBranch when startIndex > 0", async () => {
    const plan = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
    ).plan;

    const config: ResolvedConfig = {
      raw: {
        version: 1,
        name: "test-project",
        state: { root: stateRoot },
        beforeGate: [],
        gateProfiles: {
          full: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "true", surface: "local", firing: "every-phase", output: "log" }],
          },
        },
        commands: { setup: ["true"] },
      },
      stateRoot,
      namespace: "test-project",
      repoRoot: stateRoot,
      maxFixAttempts: 1,
      extractPlanModel: "claude-haiku-4-5-20251001",
      extractPlanEffort: "low" as const,
      fileReconciliationMode: "report_only" as const,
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
        destination: { kind: "in-repo" as const },
        autoPush: false,
      },

      security: {
        profile: "unsafe",
        filesystem: { allowRead: [], allowWrite: [] },
        network: { profile: "provider-only" },
        mcp: { mode: "disabled", allow: [] },
        agentCommands: [],
      },
    };

    const setupLayers = Layer.mergeAll(
      makeFakeGit().layer,
      makeFakeShell().layer,
      makeFakeBackend().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );
    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(setupLayers),
      ),
    );

    const now = new Date().toISOString();
    const phase01FolderPath = join(runPath, "phase-01");
    await mkdir(phase01FolderPath, { recursive: true });
    await writeFile(
      join(phase01FolderPath, "status.json"),
      JSON.stringify(
        phaseStatusFile({
          phaseId: "phase-01",
          phaseIndex: 0,
          state: "committed",
          model: "claude-sonnet-4-6",
          effort: "low",
          branchName: "ai/my-run--phase-01",
          base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
          createdAt: now,
          updatedAt: now,
          worktreePath: join(stateRoot, "worktrees", "test-project.my-run", "phase-01"),
          commitHash: "aabbccdd",
        }),
      ),
    );
    await writeFile(
      join(phase01FolderPath, "file-reconciliation.json"),
      JSON.stringify({
        phaseId: "phase-01",
        createdAsPlanned: [],
        editedAsPlanned: [],
        missingPlannedCreate: [],
        missingPlannedEdit: [],
        createdButPlannedEdit: [],
        editedButPlannedCreate: [],
        unplannedCreated: [],
        unplannedEdited: [],
        optionalTouched: [],
        deletions: [],
        renames: [],
        hasDeviations: false,
      }),
    );
    await writeFile(
      join(phase01FolderPath, "file-reconciliation.md"),
      "## File Reconciliation\n\nNo deviations.",
    );
    await writeFile(join(phase01FolderPath, "phase-handoff.md"), HANDOFF_CONTENT);

    await writeFile(
      join(runPath, "run-status.json"),
      JSON.stringify(
        runStatusFile({
          namespace: "test-project",
          shortName: "my-run",
          runId,
          state: "running",
          createdAt: now,
          updatedAt: now,
          phasesCount: 2,
          gateProfileId: "full",
        }),
      ),
    );

    const phase02WorktreePath = join(stateRoot, "worktrees", "test-project.my-run", "phase-02");
    await mkdir(join(phase02WorktreePath, ".phax-context"), { recursive: true });
    await writeFile(
      join(phase02WorktreePath, ".phax-context", "phase-handoff.md"),
      HANDOFF_CONTENT,
    );

    const fakeGit = makeFakeGit();
    // Mark repo as NOT clean — if prepareRunBranch were called with allowDirty: false
    // it would fail. Resume always passes allowDirty: true, so isClean is not checked.
    fakeGit.impl.setRepoIsClean(false);
    fakeGit.impl.enqueueWorktreeIsClean(phase02WorktreePath, false);

    const fakeShell = makeFakeShell();
    fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
    fakeGit.impl.setHeadCommit("cafebabe");

    const fakeBackend = makeFakeBackend();
    fakeBackend.impl.addRunResponse({
      sessionId: "sess-02" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addResumeResponse({
      sessionId: "sess-02-handoff" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });

    const resumeLayers = Layer.mergeAll(
      fakeGit.layer,
      fakeShell.layer,
      fakeBackend.layer,
      makeFakeGitHub().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );

    const result = await Effect.runPromise(
      Effect.result(
        executePlan({
          phaxVersion: "0.0.0-test",
          output: processOutput,
          cleared: await clearedPlan({
            plan,
            config,
            namespace: "test-project",
            gateProfileId: "full",
            startIndex: 1,
          }),
          shortName,
          branch: plan.run.branch,
          namespace: "test-project",
          config,
          home: checkedHome(phaxHomeOf({}, home.home)),
          runPath,
          runId,
        }).pipe(Effect.provide(resumeLayers)),
      ),
    );

    // isClean was never called (no prepareRunBranch on resume)
    const isCleanCalls = fakeGit.impl.calls.filter((c) => c.method === "isClean");
    expect(isCleanCalls).toHaveLength(0);

    expect(Result.isSuccess(result)).toBe(true);
  });
});

// A phase as every plan before 0.33.0 wrote it: its acceptance tests under `oracle`.
function asOracleKey(phase: Record<string, unknown>): Record<string, unknown> {
  const { acceptance, ...rest } = phase;
  return { ...rest, oracle: acceptance };
}

// Literal releases: the answer must not change when a release is cut.
const OLDER_PLAN_SHAPES = [
  {
    shape: "0.17.0",
    stamp: "0.25.0",
    older: ({
      mode: _mode,
      acceptance: _acceptance,
      testLines: _lines,
      ...phase
    }: Record<string, unknown>) => phase,
  },
  {
    shape: "0.26.0",
    stamp: "0.26.0",
    older: ({ testLines: _lines, ...phase }: Record<string, unknown>) => asOracleKey(phase),
  },
  // 0.28.0 up to 0.32.0 carried testLines in the loop `oracle`; the plan this
  // fixture writes states none, so the stamp and the `oracle` key make it an
  // older shape.
  { shape: "0.28.0", stamp: "0.28.0", older: asOracleKey },
  { shape: "0.32.0", stamp: "0.32.0", older: asOracleKey },
  // 0.38.0 up to 0.42.x is the current shape but the run's gate profile.
  { shape: "0.38.0", stamp: "0.42.0", older: (phase: Record<string, unknown>) => phase },
] as const;

describe.each(OLDER_PLAN_SHAPES)(
  "phax resume — a phax-plan.json an older phax wrote in the $shape shape",
  ({ shape, stamp, older }) => {
    let roots: PreflightRepo | undefined;
    let origCwd: string;

    beforeEach(() => {
      origCwd = process.cwd();
    });

    afterEach(() => {
      process.chdir(origCwd);
      removePreflightRepo(roots);
      roots = undefined;
    });

    /**
     * A two-phase run created with the real createRunFolder, paused after a
     * committed phase-01, whose phax-plan.json is then rewritten in the older
     * shape: stamped 0.25.0 with no phase carrying mode, oracle or testLines,
     * or stamped 0.26.0 with no phase carrying testLines.
     */
    async function pauseWithOlderPlan(r: PreflightRepo): Promise<string> {
      const config = Result.getOrThrow(loadConfig(r.repo, checkedHome(phaxHomeOf({}, home.home))));
      const planMdPath = join(r.repo, "plan.md");
      const { plan } = await Effect.runPromise(
        loadOrExtractPlan({
          planMdPath,
          model: config.extractPlanModel,
          effort: config.extractPlanEffort,
          stateRoot: config.stateRoot,
          nowIso: new Date().toISOString(),
        }).pipe(Effect.provide(Layer.merge(NodeFileSystemLayer, makeFakeBackend().layer))),
      );
      const runShortName = Result.getOrThrow(decodeShortName(plan.run.shortName));
      const { runPath } = await Effect.runPromise(
        createRunFolder(
          runShortName,
          readFileSync(planMdPath, "utf8"),
          plan,
          config,
          RECORDED_RUN,
          "plan.md",
        ).pipe(Effect.provide(NodeFileSystemLayer)),
      );

      const now = new Date().toISOString();
      const phase01 = join(runPath, "phase-01");
      await mkdir(phase01, { recursive: true });
      await writeFile(
        join(phase01, "status.json"),
        JSON.stringify(
          phaseStatusFile({
            phaseId: "phase-01",
            phaseIndex: 0,
            state: "committed",
            model: FIXTURE_MODEL,
            effort: FIXTURE_EFFORT,
            branchName: `${plan.run.branch}--phase-01`,
            base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
            createdAt: now,
            updatedAt: now,
            worktreePath: join(r.stateRoot, "worktrees", `${r.namespace}.foo`, "phase-01"),
            commitHash: "aabbccdd11223344",
          }),
        ),
      );
      await writeFile(join(phase01, "phase-handoff.md"), HANDOFF_CONTENT);

      const statusPath = join(runPath, "run-status.json");
      const runStatus = JSON.parse(readFileSync(statusPath, "utf8")) as Record<string, unknown>;
      await writeFile(
        statusPath,
        JSON.stringify({
          ...runStatus,
          state: "interrupted",
          currentPhaseIndex: 1,
          gateProfileId: "standard",
          updatedAt: now,
        }),
      );
      await Effect.runPromise(
        setRunStatus(r.stateRoot, r.namespace, runShortName, { state: "interrupted" }).pipe(
          Effect.provide(NodeFileSystemLayer),
        ),
      );

      const planPath = join(runPath, "phax-plan.json");
      const written = JSON.parse(readFileSync(planPath, "utf8")) as {
        run: Record<string, unknown>;
        phases: Array<Record<string, unknown>>;
      };
      // No shape before the current one recorded the run's gate profile.
      const { gateProfile: _gateProfile, ...run } = written.run;
      await writeFile(
        planPath,
        JSON.stringify({
          ...written,
          run,
          $schema: schemaUrl("phax-plan", stamp),
          phases: written.phases.map(older),
        }),
      );
      return runShortName;
    }

    it("exits 2 naming the file, its shape and the way out, with nothing written", async () => {
      const r = createPreflightRepo({ plan: { phases: [{}, {}] } });
      roots = r;
      process.chdir(r.repo);
      const runShortName = await pauseWithOlderPlan(r);
      const runPath = join(r.stateRoot, "runs", `${r.namespace}.${runShortName}`);
      const planPath = join(runPath, "phax-plan.json");
      const statusPath = join(runPath, "run-status.json");
      const planBefore = readFileSync(planPath, "utf8");
      const statusBefore = readFileSync(statusPath, "utf8");

      const out = recordingOutput();
      const code = await runResume(runShortName, { yes: true }, out.port);

      expect(code).toBe(2);
      expect(out.errors).toHaveLength(1);
      const [message] = out.errors;
      expect(message).toContain(planPath);
      expect(message).toContain(`phax-plan in the ${shape} shape`);
      expect(message).toContain("an older phax wrote it");
      expect(message?.includes("it records no gate profile (run.gateProfile)")).toBe(
        shape === "0.38.0",
      );
      expect(message).toContain("Finish the run with the phax release that started it");
      expect(message).toContain(`\`phax archive ${r.namespace}.${runShortName} --force\``);
      expect(message).toContain("run its plan again");
      expect(readFileSync(planPath, "utf8")).toBe(planBefore);
      expect(readFileSync(statusPath, "utf8")).toBe(statusBefore);
      expect(
        existsSync(join(r.stateRoot, "worktrees", `${r.namespace}.${runShortName}`, "phase-02")),
      ).toBe(false);
    });

    it("refuses on the preview too, never promising a resume it would refuse", async () => {
      const r = createPreflightRepo({ plan: { phases: [{}, {}] } });
      roots = r;
      process.chdir(r.repo);
      const runShortName = await pauseWithOlderPlan(r);

      const out = recordingOutput();
      const code = await runResume(runShortName, { yes: false }, out.port);

      expect(code).toBe(2);
      expect(out.errors.join("\n")).toContain("an older phax wrote it");
      expect(out.logs.join("\n")).not.toContain("would resume");
    });
  },
);
