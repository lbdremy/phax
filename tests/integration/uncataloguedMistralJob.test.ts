// Acceptance test for the refusal of an uncatalogued Mistral id in a routed job (phase-02,
// passed by phase-03): a run's code review configured on `mistral-5-flash` is refused before its
// session starts, and the refusal names the catalogued Mistral ids. Today the `mistral` heuristic
// files the id under mistral-large, so the review runs on Vibe as Mistral Large 4.
import { Effect, Layer, Result } from "effect";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeClaudeSessionId, decodeShortName } from "../../src/domain/branded.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import type { ProviderId } from "../../src/domain/routing/types.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import type { OutputPort } from "../../src/ports/output.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import type { ResolvedConfig } from "../../src/schemas/phaxConfig.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";
import { testHome } from "../helpers/testHome.js";
import { reviewInstructions } from "../helpers/doctrineRecord.js";

vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

const CATALOGUED_MISTRAL = [
  "mistral-5-0-flash",
  "mistral-5-0-nano",
  "mistral-large-4-0",
  "mistral-medium-3.5",
] as const;

type Enabled = Readonly<Record<ProviderId, boolean>>;

function providersWith(enabled: Enabled): ProviderConfig {
  const providers = { ...DEFAULT_PROVIDER_CONFIG.providers };
  for (const [id, on] of Object.entries(enabled)) {
    const entry = providers[id];
    if (entry !== undefined) providers[id] = { ...entry, enabled: on };
  }
  return { providers };
}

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

const SHORT_NAME = "mistral-test";
const shortName = Result.getOrThrow(decodeShortName(SHORT_NAME));

function planOn(model: string) {
  return Result.getOrThrow(
    liftFixturePhaxPlanToCurrent(
      "phax-plan.json",
      {
        version: 1,
        run: {
          shortName: SHORT_NAME,
          title: "Uncatalogued Mistral",
          branch: `ai/${SHORT_NAME}`,
          requiredCommands: [],
        },
        phases: [
          {
            id: "phase-01",
            title: "Only Phase",
            model,
            effort: "high" as const,
            planMarkdownAnchor: "#phase-01-only",
            plannedFilesToCreate: [] as const,
            plannedFilesToEdit: [] as const,
            optionalFilesToEdit: [] as const,
            commit: { subject: "ai(phase-01): do thing", body: "Does the thing." },
          },
        ],
      } as const,
      "full",
    ),
  ).plan;
}

type ReviewConfig = { readonly enabled: boolean; readonly model: string; readonly effort: "high" };

const OFF: ReviewConfig = { enabled: false, model: "claude-opus-5-5", effort: "high" };

function configAt(stateRoot: string, codeReview: ReviewConfig): ResolvedConfig {
  return {
    raw: {
      name: SHORT_NAME,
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
    namespace: SHORT_NAME,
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
    complianceReview: OFF,
    codeReview,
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
}

/** A one-phase run on `phaseModel` at high with the code review as given: every session the
 *  fake backend was asked to start, and the run's warnings. */
async function runWithCodeReview(
  stateRoot: string,
  phaseModel: string,
  codeReview: ReviewConfig,
  providerConfig: ProviderConfig,
) {
  const plan = planOn(phaseModel);
  const config = configAt(stateRoot, codeReview);
  const worktree = join(stateRoot, "worktrees", `${SHORT_NAME}.${SHORT_NAME}`, "phase-01");

  const fakeGit = makeFakeGit();
  fakeGit.impl.setRepoIsClean(true);
  fakeGit.impl.enqueueWorktreeIsClean(worktree, false);
  const fakeShell = makeFakeShell();
  fakeShell.impl.setResponse("true", { exitCode: 0, stdout: "", stderr: "" });
  fakeShell.impl.setResponse("git rev-parse HEAD", {
    exitCode: 0,
    stdout: "abc1234\n",
    stderr: "",
  });
  fakeShell.impl.setResponse("git diff HEAD^ HEAD", { exitCode: 0, stdout: "", stderr: "" });
  const fakeBackend = makeFakeBackend();
  fakeBackend.impl.addRunResponse({
    sessionId: Result.getOrThrow(decodeClaudeSessionId("sess-01")),
    outputPath: "",
    finalText: "",
  });
  fakeBackend.impl.addResumeResponse({
    sessionId: Result.getOrThrow(decodeClaudeSessionId("sess-01-handoff")),
    outputPath: "",
    finalText: "",
  });

  const layers = Layer.mergeAll(
    fakeGit.layer,
    fakeShell.layer,
    fakeBackend.layer,
    makeFakeGitHub().layer,
    NodeFileSystemLayer,
    NoopSystemTelemetryLayer,
  );
  const { runPath, runId } = await Effect.runPromise(
    createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
      Effect.provide(layers),
    ),
  );
  const warnings: string[] = [];
  const output: OutputPort = {
    log: () => undefined,
    warn: (message) => warnings.push(message),
    error: (message) => warnings.push(message),
  };
  const result = await Effect.runPromise(
    Effect.result(
      executePlan({
        phaxVersion: "0.0.0-test",
        output,
        cleared: await clearedPlan({
          plan,
          config,
          namespace: SHORT_NAME,
          gateProfileId: "full",
          routing: DEFAULT_MODEL_ROUTING,
          providerConfig,
        }),
        shortName,
        branch: plan.run.branch,
        namespace: SHORT_NAME,
        config,
        home: testHome(config.stateRoot),
        runPath,
        runId,
        reviewInstructions: reviewInstructions("# Bundled doctrine\n"),
      }).pipe(Effect.provide(layers)),
    ),
  );
  const sessions = fakeBackend.impl.runCalls.map((call) => ({
    provider: call.options.provider,
    model: call.options.model,
    effort: call.options.effort,
  }));
  return { result, sessions, warnings };
}

describe("a run's code review on an uncatalogued Mistral id", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-uncatalogued-mistral-"));
    const worktree = join(stateRoot, "worktrees", `${SHORT_NAME}.${SHORT_NAME}`, "phase-01");
    await mkdir(join(worktree, ".phax-context"), { recursive: true });
    await writeFile(join(worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("refuses a code review configured on mistral-5-flash before its session, naming the catalogued Mistral ids (ac-heuristic)", async () => {
    const { result, sessions, warnings } = await runWithCodeReview(
      stateRoot,
      "claude-haiku-5-5",
      { enabled: true, model: "mistral-5-flash", effort: "high" },
      providersWith({ "claude-code": true, "mistral-vibe": true, "codex-cli": false }),
    );
    expect(Result.isSuccess(result)).toBe(true);
    // Only the phase's session: the review never started, on Vibe or anywhere else.
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.provider).toBe("claude-code");
    expect(sessions.some((s) => s.provider === "mistral-vibe")).toBe(false);
    const warning = warnings.find((w) => w.includes("code review not run")) ?? "";
    for (const id of CATALOGUED_MISTRAL) expect(warning).toContain(id);
  });
});
