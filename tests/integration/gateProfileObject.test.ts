/**
 * A gate profile is an object `{ protectedPaths, beforeGate, steps }` and phax.json carries a
 * required top-level `beforeGate` (spec gate-tolerances). A run whose profile is an object is
 * gated by its `steps` as the array gated it; the old array shape and a missing key are refused
 * at load time, naming the profile's path and docs/upgrading.md.
 */
import { Effect, Layer, Result } from "effect";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { loadConfig } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeClaudeSessionId, decodeShortName } from "../../src/domain/branded.js";
import { stepCommandStrings } from "../../src/domain/gate/stepCommand.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { decodeGateAttributionFile } from "../../src/schemas/gateAttribution.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type GateStep,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { processOutput } from "../helpers/processOutput.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { checkedHome, testHome } from "../helpers/testHome.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";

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

const PHASE_IDS = ["phase-01", "phase-02"] as const;

const RAW_PLAN = {
  version: 1,
  run: { shortName: "my-run", title: "My Run", branch: "ai/my-run", requiredCommands: [] },
  phases: (["01", "02"] as const).map((n) => ({
    id: `phase-${n}`,
    title: `Phase ${n}`,
    model: "claude-sonnet-4-6",
    effort: "low" as const,
    planMarkdownAnchor: `#phase-${n}-work`,
    plannedFilesToCreate: [`src/new-${n}.ts`],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    commit: { subject: `ai(phase-${n}): step ${n}`, body: `Does step ${n}.` },
  })),
};

const step = (
  command: string,
  surface: GateStep["surface"],
  firing: GateStep["firing"],
): GateStep => ({ command, surface, firing, output: "log" });

const STEPS: readonly [GateStep, ...GateStep[]] = [
  step("echo test", "local", "every-phase"),
  step("echo lint", "structural", "every-phase"),
  step("echo build", "product", "terminal"),
];

function makeConfig(root: string): ResolvedConfig {
  return {
    raw: {
      name: "test-project",
      state: { root },
      beforeGate: [],
      gateProfiles: { full: { protectedPaths: [], beforeGate: [], steps: STEPS } },
      commands: { setup: ["true"], cleanup: ["true"] },
    },
    stateRoot: root,
    namespace: "test-project",
    repoRoot: root,
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low",
    fileReconciliationMode: "report_only",
    records: {
      enabled: false,
      transcript: false,
      destination: { kind: "in-repo" },
      autoPush: false,
    },
    security: {
      profile: "unsafe",
      filesystem: { allowRead: [], allowWrite: [] },
      network: { profile: "provider-only" },
      mcp: { mode: "disabled", allow: [] },
      agentCommands: [],
    },
    publish: resolvePublishConfig(undefined),
    complianceReview: resolveComplianceReviewConfig(undefined),
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
  };
}

async function runWithObjectProfile(root: string) {
  const config = makeConfig(root);
  const plan = Result.getOrThrow(
    liftFixturePhaxPlanToCurrent("phax-plan.json", RAW_PLAN, "full"),
  ).plan;
  const planMd = planMdFor(RAW_PLAN);
  const worktreeOf = (phaseId: string) => join(root, "worktrees", "test-project.my-run", phaseId);

  const fakeGit = makeFakeGit();
  fakeGit.impl.setRepoIsClean(true);
  fakeGit.impl.enqueueWorktreeIsClean(worktreeOf("phase-01"), false, true);
  fakeGit.impl.enqueueWorktreeIsClean(worktreeOf("phase-02"), false);

  const fakeShell = makeFakeShell();
  for (const command of [
    "true",
    "git diff HEAD^ HEAD",
    ...STEPS.flatMap((s) => stepCommandStrings(s.command)),
  ]) {
    fakeShell.impl.setResponse(command, { exitCode: 0, stdout: "", stderr: "" });
  }
  fakeShell.impl.setResponse("git rev-parse HEAD", {
    exitCode: 0,
    stdout: "deadbeef12345678\n",
    stderr: "",
  });

  const fakeBackend = makeFakeBackend();
  for (const id of ["sess-01", "sess-02"]) {
    fakeBackend.impl.addRunResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId(id)),
      outputPath: "",
      finalText: "",
    });
  }
  for (const id of ["sess-01-h", "sess-02-h"]) {
    fakeBackend.impl.addResumeResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId(id)),
      outputPath: "",
      finalText: "",
    });
  }

  const layers = Layer.mergeAll(
    fakeGit.layer,
    fakeShell.layer,
    fakeBackend.layer,
    NodeFileSystemLayer,
    NoopSystemTelemetryLayer,
    makeFakeGitHub().layer,
  );

  for (const phaseId of PHASE_IDS) {
    await mkdir(join(worktreeOf(phaseId), ".phax-context"), { recursive: true });
    await writeFile(
      join(worktreeOf(phaseId), ".phax-context", "phase-handoff.md"),
      HANDOFF_CONTENT,
    );
  }
  const shortName = Result.getOrThrow(decodeShortName("my-run"));
  const { runPath, runId } = await Effect.runPromise(
    createRunFolder(shortName, planMd, plan, config, RECORDED_RUN).pipe(Effect.provide(layers)),
  );
  const result = await Effect.runPromise(
    Effect.result(
      executePlan({
        phaxVersion: "0.0.0-test",
        output: processOutput,
        cleared: await clearedPlan({ plan, planMd, config, gateProfileId: "full", startIndex: 0 }),
        shortName,
        branch: plan.run.branch,
        namespace: "test-project",
        config,
        home: testHome(config.stateRoot),
        runPath,
        runId,
      }).pipe(Effect.provide(layers)),
    ),
  );
  return { runPath, result };
}

async function attributedSteps(runPath: string, phaseId: string): Promise<unknown> {
  const text = await readFile(join(runPath, phaseId, "gate-attribution.json"), "utf8");
  const attribution = Result.getOrThrow(decodeGateAttributionFile(JSON.parse(text)));
  return attribution.steps.map(({ command, surface, result }) => ({ command, surface, result }));
}

describe("a run gated by an object profile", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "phax-profile-object-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  // ac-profile-object-runs
  it("runs the profile's steps in order, as an array profile ran them", async () => {
    const { runPath, result } = await runWithObjectProfile(root);
    expect(Result.isSuccess(result)).toBe(true);
    expect(await attributedSteps(runPath, "phase-01")).toEqual([
      { command: "echo test", surface: "local", result: "pass" },
      { command: "echo lint", surface: "structural", result: "pass" },
    ]);
    expect(await attributedSteps(runPath, "phase-02")).toEqual([
      { command: "echo test", surface: "local", result: "pass" },
      { command: "echo lint", surface: "structural", result: "pass" },
      { command: "echo build", surface: "product", result: "pass" },
    ]);
  });
});

describe("the old profile shape and a missing key are refused at load", () => {
  let repoDir: string;
  let homeDir: string;
  let restoreGit: () => void;

  beforeEach(() => {
    restoreGit = isolateGit();
    repoDir = mkdtempSync(join(tmpdir(), "phax-profile-object-repo-"));
    boundedOutput("git", ["init"], { boundMs: GIT_BOUND_MS, cwd: repoDir });
    disableGitAutoMaintenance(repoDir);
    homeDir = mkdtempSync(join(tmpdir(), "phax-profile-object-home-"));
    mkdirSync(join(homeDir, ".phax"), { recursive: true });
  });

  afterEach(() => {
    restoreGit();
    removeTempDir(repoDir);
    removeTempDir(homeDir);
  });

  const STEP = { command: "pnpm test", surface: "local", firing: "every-phase" };
  const PROFILE = { protectedPaths: [], beforeGate: [], steps: [STEP] };
  const project = (extra: Record<string, unknown>) => ({
    $schema: currentSchemaUrl("phax-config"),
    name: "demo",
    beforeGate: [],
    gateProfiles: { standard: PROFILE },
    ...extra,
  });
  const ARRAY_SHAPE =
    'is a list of steps, but a profile is now { "protectedPaths", "beforeGate", "steps" }\nmore: docs/upgrading.md';

  function refusal(config: unknown, overlay?: unknown): string {
    writeFileSync(join(repoDir, "phax.json"), JSON.stringify(config));
    if (overlay !== undefined) {
      writeFileSync(join(repoDir, "phax.local.json"), JSON.stringify(overlay));
    }
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, homeDir)));
    expect(Result.isFailure(result)).toBe(true);
    return Result.isFailure(result) ? result.failure.message : "";
  }

  // ac-array-profile-refused
  it.each([
    [
      "phax.json",
      project({ gateProfiles: { standard: [STEP] } }),
      undefined,
      `gateProfiles.standard ${ARRAY_SHAPE}`,
    ],
    [
      "a workspace entry",
      project({
        workspaces: [{ id: "web", name: "Web", path: ".", gateProfiles: { light: [STEP] } }],
      }),
      undefined,
      `workspaces[web].gateProfiles.light ${ARRAY_SHAPE}`,
    ],
    [
      "a user overlay",
      project({}),
      { $schema: currentSchemaUrl("phax-user-overlay"), gateProfiles: { quick: [STEP] } },
      `phax.local.json: gateProfiles.quick ${ARRAY_SHAPE}`,
    ],
  ])("refuses an array profile in %s, naming its path", (_layer, config, overlay, message) => {
    expect(refusal(config, overlay)).toContain(message);
  });

  // ac-missing-key-refused
  it.each(["protectedPaths", "beforeGate", "steps"])(
    "refuses a profile missing %s, naming the key",
    (key) => {
      const profile: Record<string, unknown> = { ...PROFILE };
      delete profile[key];
      expect(refusal(project({ gateProfiles: { standard: profile } }))).toBe(
        `gateProfiles.standard is missing \`${key}\`, because a profile is { "protectedPaths", "beforeGate", "steps" }\nmore: docs/upgrading.md`,
      );
    },
  );

  // ac-missing-key-refused
  it("refuses a phax.json without a top-level beforeGate", () => {
    const { beforeGate: _beforeGate, ...withoutBeforeGate } = project({});
    expect(refusal(withoutBeforeGate)).toBe(
      '`phax.json` is missing `beforeGate`\nhelp: write `"beforeGate": []` to run no before-gate step\nmore: docs/upgrading.md',
    );
  });

  it("loads the object shape, handing each profile's steps to the gate", () => {
    writeFileSync(join(repoDir, "phax.json"), JSON.stringify(project({})));
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, homeDir)));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.raw.beforeGate).toEqual([]);
      expect(result.success.raw.gateProfiles["standard"]).toEqual({
        protectedPaths: [],
        beforeGate: [],
        steps: [{ ...STEP, output: "log" }],
      });
    }
  });
});
