import { Effect, Layer, Result } from "effect";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeClaudeSessionId, decodeShortName } from "../../src/domain/branded.js";
import type { RunId } from "../../src/domain/branded.js";
import { PhaseHadNoChangesError } from "../../src/domain/errors.js";
import { exitCodeForError } from "../../src/cli/commands/runLayers.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeLock } from "../../src/infra/fakes/lock.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { inspectResumeOnDisk } from "../helpers/inspectResume.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { processOutput } from "../helpers/processOutput.js";
import { RECORDED_RUN, runStatusFile } from "../helpers/runStatusFixture.js";
import { testHome } from "../helpers/testHome.js";

// The regression of ac-unplanned-no-change-pauses (spec run-robustness §5.3): a
// no-change phase with no planned file change keeps today's resumable pause.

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

const BASE = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
const NAMESPACE = "test-project";
const shortName = Result.getOrThrow(decodeShortName("my-run"));

function phase(id: string, title: string, optional: readonly string[]) {
  return {
    id,
    title,
    model: "claude-sonnet-4-6",
    effort: "low" as const,
    planMarkdownAnchor: `#${id}-x`,
    plannedFilesToCreate: [] as readonly string[],
    plannedFilesToEdit: [] as readonly string[],
    optionalFilesToEdit: optional,
    commit: { subject: `ai(${id}): do thing`, body: "Does the thing." },
  };
}

/** phase-02 lists optional files to edit only: no planned file change. */
const RAW_PLAN = {
  version: 1,
  run: { shortName: "my-run", title: "My Run", branch: "ai/my-run", requiredCommands: [] },
  phases: [
    phase("phase-01", "First Phase", []),
    phase("phase-02", "Second Phase", ["src/a.ts"]),
    phase("phase-03", "Third Phase", []),
  ],
};

function makeConfig(stateRoot: string): ResolvedConfig {
  return {
    raw: {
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
    namespace: NAMESPACE,
    repoRoot: stateRoot,
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low" as const,
    fileReconciliationMode: "report_only" as const,
    publish: resolvePublishConfig(undefined),
    complianceReview: resolveComplianceReviewConfig(undefined),
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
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
}

interface Fixture {
  readonly stateRoot: string;
  readonly runPath: string;
  readonly runId: RunId;
  readonly plan: ReturnType<typeof liftPlan>;
  readonly config: ResolvedConfig;
  readonly worktrees: Record<"phase-01" | "phase-02" | "phase-03", string>;
}

function liftPlan(raw: typeof RAW_PLAN) {
  return Result.getOrThrow(liftFixturePhaxPlanToCurrent("phax-plan.json", raw, "full")).plan;
}

/**
 * An interrupted run the way a real run leaves it before phase-02: phase-01
 * `cleaned_up` with its handoff and file reconciliation, phase-02 never started.
 */
async function seed(stateRoot: string): Promise<Fixture> {
  const plan = liftPlan(RAW_PLAN);
  const config = makeConfig(stateRoot);
  const { runPath, runId } = await Effect.runPromise(
    createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
      Effect.provide(
        Layer.mergeAll(
          makeFakeGit().layer,
          makeFakeShell().layer,
          makeFakeBackend().layer,
          NodeFileSystemLayer,
          NoopSystemTelemetryLayer,
        ),
      ),
    ),
  );
  const root = join(stateRoot, "worktrees", "test-project.my-run");
  const worktrees = {
    "phase-01": join(root, "phase-01"),
    "phase-02": join(root, "phase-02"),
    "phase-03": join(root, "phase-03"),
  } as const;
  const now = new Date().toISOString();

  await writeFile(
    join(runPath, "run-status.json"),
    JSON.stringify(
      runStatusFile({
        namespace: NAMESPACE,
        shortName: "my-run",
        runId,
        state: "interrupted",
        createdAt: now,
        updatedAt: now,
        phasesCount: 3,
        currentPhaseIndex: 0,
        gateProfileId: "full",
        stoppedReason: "phase_cleaned_up",
      }),
    ),
  );

  const folder01 = join(runPath, "phase-01");
  await mkdir(folder01, { recursive: true });
  await writeFile(
    join(folder01, "status.json"),
    JSON.stringify(
      phaseStatusFile({
        phaseId: "phase-01",
        phaseIndex: 0,
        state: "cleaned_up",
        model: "claude-sonnet-4-6",
        effort: "low",
        createdAt: now,
        updatedAt: now,
        branchName: "ai/my-run--phase-01",
        base: BASE,
        worktreePath: worktrees["phase-01"],
        commitHash: "aabbccdd11223344",
      }),
    ),
  );
  await writeFile(join(folder01, "phase-handoff.md"), HANDOFF_CONTENT);
  await writeFile(
    join(folder01, "file-reconciliation.json"),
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
  await writeFile(join(folder01, "file-reconciliation.md"), "# File reconciliation\n\nNone.\n");

  await mkdir(join(worktrees["phase-02"], ".phax-context"), { recursive: true });
  await writeFile(
    join(worktrees["phase-02"], ".phax-context", "phase-handoff.md"),
    HANDOFF_CONTENT,
  );

  return { stateRoot, runPath, runId, plan, config, worktrees };
}

/** Layers where phase-02's worktree is clean once the agent's turn ends: nothing to commit. */
function cleanLayers(f: Fixture) {
  const fakeGit = makeFakeGit();
  fakeGit.impl.setHeadCommit(BASE);
  fakeGit.impl.enqueueWorktreeIsClean(f.worktrees["phase-02"], true, true, true);
  const fakeShell = makeFakeShell();
  fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
  const fakeBackend = makeFakeBackend();
  fakeBackend.impl.setAutoHandoffContent(HANDOFF_CONTENT);
  fakeBackend.impl.addRunResponse({
    sessionId: Result.getOrThrow(decodeClaudeSessionId("sess-02")),
    outputPath: "",
    finalText: "",
  });
  const layers = Layer.mergeAll(
    fakeGit.layer,
    fakeShell.layer,
    fakeBackend.layer,
    makeFakeGitHub().layer,
    makeFakeLock().layer,
    NodeFileSystemLayer,
    NoopSystemTelemetryLayer,
  );
  return { layers };
}

async function resume(
  f: Fixture,
  startIndex: number,
  layers: ReturnType<typeof cleanLayers>["layers"],
): Promise<Result.Result<unknown, unknown>> {
  const cleared = await clearedPlan({
    plan: f.plan,
    config: f.config,
    namespace: NAMESPACE,
    gateProfileId: "full",
    startIndex,
  });
  return Effect.runPromise(
    Effect.result(
      executePlan({
        phaxVersion: "0.0.0-test",
        output: processOutput,
        cleared,
        shortName,
        branch: f.plan.run.branch,
        namespace: NAMESPACE,
        config: f.config,
        home: testHome(f.config.stateRoot),
        runPath: f.runPath,
        runId: f.runId,
      }).pipe(Effect.provide(layers)),
    ),
  );
}

async function readJson(path: string): Promise<unknown> {
  const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
  return parsed;
}

describe("a phase with no planned file change that made none", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-unplanned-no-change-"));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  // ac-unplanned-no-change-pauses
  it("pauses with exit 9, and the next resume skips it and starts phase-03", async () => {
    const f = await seed(stateRoot);
    const before = await inspectResumeOnDisk(NAMESPACE, shortName, stateRoot);
    if (Result.isFailure(before)) throw new Error(before.failure.message);

    const result = await resume(f, before.success.nextPhaseIndex, cleanLayers(f).layers);

    if (Result.isSuccess(result)) throw new Error("expected the run to pause");
    expect(result.failure).toBeInstanceOf(PhaseHadNoChangesError);
    expect(exitCodeForError(result.failure)).toBe(9);
    expect(await readJson(join(f.runPath, "run-status.json"))).toMatchObject({
      state: "interrupted",
      stoppedReason: "no_changes",
    });
    expect(await readJson(join(f.runPath, "phase-02", "status.json"))).toMatchObject({
      state: "skipped",
    });

    const next = await inspectResumeOnDisk(NAMESPACE, shortName, stateRoot);
    if (Result.isFailure(next)) throw new Error(next.failure.message);
    expect(next.success.skippedPhaseIds).toEqual(["phase-02"]);
    expect(next.success.nextPhaseId).toBe("phase-03");
    expect(next.success.nextPhaseIndex).toBe(2);
  });
});
