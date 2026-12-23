import { Effect, Layer, Result } from "effect";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { resetPhase } from "../../src/app/resetPhase.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeClaudeSessionId, decodeShortName } from "../../src/domain/branded.js";
import type { RunId } from "../../src/domain/branded.js";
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

function phase(id: string, title: string, create: readonly string[], edit: readonly string[]) {
  return {
    id,
    title,
    model: "claude-sonnet-4-6",
    effort: "low" as const,
    planMarkdownAnchor: `#${id}-x`,
    plannedFilesToCreate: create,
    plannedFilesToEdit: edit,
    optionalFilesToEdit: [] as readonly string[],
    commit: { subject: `ai(${id}): do thing`, body: "Does the thing." },
  };
}

function rawPlanOf(phase02Create: readonly string[], phase02Edit: readonly string[]) {
  return {
    version: 1,
    run: { shortName: "my-run", title: "My Run", branch: "ai/my-run", requiredCommands: [] },
    phases: [
      phase("phase-01", "First Phase", [], []),
      phase("phase-02", "Second Phase", phase02Create, phase02Edit),
      phase("phase-03", "Third Phase", [], []),
    ],
  };
}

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

function liftPlan(raw: ReturnType<typeof rawPlanOf>) {
  return Result.getOrThrow(liftFixturePhaxPlanToCurrent("phax-plan.json", raw, "full")).plan;
}

interface Fixture {
  readonly stateRoot: string;
  readonly runPath: string;
  readonly runId: RunId;
  readonly plan: ReturnType<typeof liftPlan>;
  readonly config: ResolvedConfig;
  readonly worktrees: Record<"phase-01" | "phase-02" | "phase-03", string>;
}

/**
 * An interrupted run the way a real run leaves it before phase-02: phase-01
 * `cleaned_up` with its handoff and file reconciliation. `phase02State` is
 * `absent` (phase-02 never started) or `passed` (its commit step is next).
 */
async function seed(
  stateRoot: string,
  raw: ReturnType<typeof rawPlanOf>,
  phase02State: "absent" | "passed",
): Promise<Fixture> {
  const plan = liftPlan(raw);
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
        currentPhaseIndex: phase02State === "passed" ? 1 : 0,
        gateProfileId: "full",
        stoppedReason: phase02State === "passed" ? "commit_failed" : "phase_cleaned_up",
        ...(phase02State === "passed" ? { lastError: "commit interrupted" } : {}),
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

  if (phase02State === "passed") {
    const folder02 = join(runPath, "phase-02");
    await mkdir(folder02, { recursive: true });
    await writeFile(
      join(folder02, "status.json"),
      JSON.stringify(
        phaseStatusFile({
          phaseId: "phase-02",
          phaseIndex: 1,
          state: "passed",
          model: "claude-sonnet-4-6",
          effort: "low",
          createdAt: now,
          updatedAt: now,
          branchName: "ai/my-run--phase-02",
          base: BASE,
          worktreePath: worktrees["phase-02"],
          claudeSessionId: "sess-02-original",
        }),
      ),
    );
    await writeFile(
      join(folder02, "agent-binding.json"),
      JSON.stringify({
        version: 1,
        shortName: "my-run",
        runId,
        phaseId: "phase-02",
        phaseIndex: 1,
        phaseName: "Second Phase",
        provider: "claude-code",
        adapter: "claude",
        model: "claude-sonnet-4-6",
        effort: "low",
        sessionId: "sess-02-original",
        sessionHandle: null,
        worktreePath: worktrees["phase-02"],
        cwd: worktrees["phase-02"],
        launchedAt: now,
        status: "running",
      }),
    );
  }

  return { stateRoot, runPath, runId, plan, config, worktrees };
}

/** The start index `phax resume` would choose for the run on disk. */
async function resumeIndex(f: Fixture): Promise<number> {
  const decision = await inspectResumeOnDisk(NAMESPACE, shortName, f.stateRoot);
  if (Result.isFailure(decision)) throw new Error(`resume refused: ${decision.failure.message}`);
  return decision.success.nextPhaseIndex;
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

function failureOf(result: Result.Result<unknown, unknown>): unknown {
  if (Result.isSuccess(result)) throw new Error("expected the run to fail");
  return result.failure;
}

function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

async function stateOf(path: string): Promise<string> {
  const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
  return typeof parsed === "object" && parsed !== null && "state" in parsed
    ? String(parsed.state)
    : "";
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
  return { fakeGit, fakeBackend, layers };
}

describe("a phase that planned file changes and made none", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-planned-no-change-"));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  // ac-planned-no-change-fails
  it.fails("fails the run and the phase, with an exit code other than 0 and 9", async () => {
    const f = await seed(stateRoot, rawPlanOf([], ["src/a.ts"]), "absent");
    const { layers } = cleanLayers(f);

    const failure = failureOf(await resume(f, await resumeIndex(f), layers));

    expect(await stateOf(join(f.runPath, "run-status.json"))).toBe("failed");
    expect(await stateOf(join(f.runPath, "phase-02", "status.json"))).toBe("failed");
    expect(exitCodeForError(failure)).not.toBe(0);
    expect(exitCodeForError(failure)).not.toBe(9);
  });

  // ac-planned-no-change-commit-only
  it.fails("fails the same way on the commit-only resume path", async () => {
    const f = await seed(stateRoot, rawPlanOf([], ["src/a.ts"]), "passed");
    const { layers } = cleanLayers(f);

    failureOf(await resume(f, await resumeIndex(f), layers));

    expect(await stateOf(join(f.runPath, "run-status.json"))).toBe("failed");
    expect(await stateOf(join(f.runPath, "phase-02", "status.json"))).toBe("failed");
  });

  // ac-planned-no-change-message
  it.fails("names the phase, its planned files, then reset-phase before resume", async () => {
    const f = await seed(stateRoot, rawPlanOf(["src/b.ts"], ["src/a.ts"]), "absent");
    const { layers } = cleanLayers(f);

    const message = messageOf(failureOf(await resume(f, await resumeIndex(f), layers)));
    const file = await readFile(join(f.runPath, "resume-instructions.md"), "utf8");

    for (const text of [message, file]) {
      expect(text).toContain("planned file changes and made none");
      expect(text).toContain("phase-02");
      expect(text).toContain("src/a.ts");
      const reset = text.indexOf("phax reset-phase my-run phase-02 --yes");
      expect(reset).toBeGreaterThanOrEqual(0);
      expect(text.indexOf("phax resume my-run --yes")).toBeGreaterThan(reset);
      expect(text).not.toContain("Continue with the next phase");
    }
    expect(file).toContain("src/b.ts");
  });

  // ac-resume-refuses-failed
  it.fails("refuses to resume the failed run, naming reset-phase", async () => {
    const f = await seed(stateRoot, rawPlanOf([], ["src/a.ts"]), "absent");
    const first = cleanLayers(f);
    failureOf(await resume(f, await resumeIndex(f), first.layers));

    const second = cleanLayers(f);
    const refusal = failureOf(await resume(f, 1, second.layers));

    expect(messageOf(refusal)).toContain("phax reset-phase");
    expect(await stateOf(join(f.runPath, "phase-02", "status.json"))).toBe("failed");
    expect(
      second.fakeBackend.impl.runCalls.filter((c) =>
        (c.options.phaseFolderPath ?? "").includes("phase-03"),
      ),
    ).toHaveLength(0);
  });

  // ac-reset-failed-then-resume
  it.fails("reset-phase then resume starts a fresh turn of the failed phase", async () => {
    const f = await seed(stateRoot, rawPlanOf([], ["src/a.ts"]), "absent");
    const first = cleanLayers(f);
    failureOf(await resume(f, await resumeIndex(f), first.layers));

    const second = cleanLayers(f);
    second.fakeGit.impl.addExistingBranch("ai/my-run--phase-02");
    const reset = await Effect.runPromise(
      Effect.result(
        resetPhase({
          shortName,
          namespace: NAMESPACE,
          stateRoot,
          repoRoot: stateRoot,
          phaseId: "phase-02",
        }).pipe(Effect.provide(second.layers)),
      ),
    );
    expect(Result.isSuccess(reset)).toBe(true);

    await mkdir(join(f.worktrees["phase-02"], ".phax-context"), { recursive: true });
    const third = cleanLayers(f);
    third.fakeGit.impl.enqueueWorktreeIsClean(f.worktrees["phase-02"], false);
    await resume(f, await resumeIndex(f), third.layers);

    expect(
      third.fakeBackend.impl.runCalls.some((c) =>
        (c.options.phaseFolderPath ?? "").includes("phase-02"),
      ),
    ).toBe(true);
  });
});
