import { Effect, Result, Layer } from "effect";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeShortName } from "../../src/domain/branded.js";
import type { ClaudeSessionId } from "../../src/domain/branded.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import type { ThinkingLevel } from "../../src/domain/routing/types.js";
import type { SemanticTelemetryEvent } from "../../src/domain/telemetry/events.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { SystemTelemetry } from "../../src/ports/systemTelemetry.js";
import type { TelemetryAttributes } from "../../src/ports/systemTelemetry.js";
import type { ModelRouting } from "../../src/schemas/modelRouting.js";
import type { ResolvedConfig } from "../../src/schemas/phaxConfig.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { testHome } from "../helpers/testHome.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";
import { processOutput } from "../helpers/processOutput.js";
import { withProviderEnabled } from "../helpers/resolution.js";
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

const shortName = Result.getOrThrow(decodeShortName("routing-test"));

// A single-phase plan on `model` at `effort`.
function rawPlanOn(model: string, effort: "high") {
  return {
    version: 1,
    run: {
      shortName: "routing-test",
      title: "Routing Test",
      branch: "ai/routing-test",
      requiredCommands: [],
    },
    phases: [
      {
        id: "phase-01",
        title: "Only Phase",
        model,
        effort,
        planMarkdownAnchor: "#phase-01-only",
        plannedFilesToCreate: [] as const,
        plannedFilesToEdit: [] as const,
        optionalFilesToEdit: [] as const,
        commit: { subject: "ai(phase-01): do thing", body: "Does the thing." },
      },
    ],
  } as const;
}

// Routing table identical to the default but with mistral-vibe first.
const mistralFirstRouting = {
  ...DEFAULT_MODEL_ROUTING,
  providerPriority: ["mistral-vibe", "claude-code"] as [
    "mistral-vibe" | "claude-code",
    ...("mistral-vibe" | "claude-code" | "codex-cli")[],
  ],
};

function makeCapturingTelemetryLayer(): {
  layer: Layer.Layer<SystemTelemetry>;
  events: SemanticTelemetryEvent[];
} {
  const events: SemanticTelemetryEvent[] = [];
  const layer = Layer.succeed(SystemTelemetry, {
    withOperation: <A, E, R>(
      _name: string,
      _attrs: TelemetryAttributes,
      operation: Effect.Effect<A, E, R>,
    ) => operation,
    recordEvent: (event) =>
      Effect.sync(() => {
        events.push(event);
      }),
    recordTransition: (_t) => Effect.void,
    recordError: (_r) => Effect.void,
    incrementCounter: (_n, _a) => Effect.void,
    recordDuration: (_n, _d, _a) => Effect.void,
  });
  return { layer, events };
}

function configAt(stateRoot: string): ResolvedConfig {
  return {
    raw: {
      version: 1,
      name: "routing-test",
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
    namespace: "routing-test",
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
}

/** One headless phase on `model` at `effort`, run through executePlan with fake git, shell and
 *  backend: what the backend was asked, the telemetry events and the run folder. */
async function runOnePhase(
  stateRoot: string,
  model: string,
  effort: "high",
  routing: ModelRouting,
  providerConfig: ProviderConfig,
) {
  const plan = Result.getOrThrow(
    liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlanOn(model, effort), "full"),
  ).plan;
  const config = configAt(stateRoot);
  const phase01WorktreePath = join(stateRoot, "worktrees", "routing-test.routing-test", "phase-01");

  const fakeGit = makeFakeGit();
  fakeGit.impl.setRepoIsClean(true);
  // Final phase: dirty for commitPhase; cleanupPhase is skipped for final phases
  fakeGit.impl.enqueueWorktreeIsClean(phase01WorktreePath, false);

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
    sessionId: "sess-01" as ClaudeSessionId,
    outputPath: "",
    finalText: "",
  });
  fakeBackend.impl.addResumeResponse({
    sessionId: "sess-01-handoff" as ClaudeSessionId,
    outputPath: "",
    finalText: "",
  });

  const { layer: telemetryLayer, events } = makeCapturingTelemetryLayer();

  const layers = Layer.mergeAll(
    fakeGit.layer,
    fakeShell.layer,
    fakeBackend.layer,
    makeFakeGitHub().layer,
    NodeFileSystemLayer,
    telemetryLayer,
  );

  const { runPath, runId } = await Effect.runPromise(
    createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
      Effect.provide(layers),
    ),
  );

  const result = await Effect.runPromise(
    Effect.result(
      executePlan({
        phaxVersion: "0.0.0-test",
        output: processOutput,
        cleared: await clearedPlan({
          plan,
          config,
          namespace: "routing-test",
          gateProfileId: "full",
          routing,
          providerConfig,
        }),
        shortName,
        branch: plan.run.branch,
        namespace: "routing-test",
        config,
        home: testHome(config.stateRoot),
        runPath,
        runId,
      }).pipe(Effect.provide(layers)),
    ),
  );
  return { result, fakeBackend, events, runPath };
}

interface ModelResolutionFile {
  readonly requested: { readonly model: string; readonly effort: ThinkingLevel };
  readonly selected: {
    readonly provider: string;
    readonly concreteModel: string;
    readonly thinking?: ThinkingLevel;
  };
  readonly relationship: string;
  readonly route: unknown;
}

async function readModelResolution(runPath: string): Promise<ModelResolutionFile> {
  const text = await readFile(join(runPath, "phase-01", "model-resolution.json"), "utf8");
  return JSON.parse(text) as ModelResolutionFile;
}

describe("executePlan routing — mistral-vibe priority", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-routing-test-"));
    const worktree = join(stateRoot, "worktrees", "routing-test.routing-test", "phase-01");
    await mkdir(join(worktree, ".phax-context"), { recursive: true });
    await writeFile(join(worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("resolves claude-sonnet-4-6/high to mistral-vibe with the phax alias", async () => {
    // mistral-medium-3.5 still active, as a providers.json written before the
    // 2026-12-01 refresh lists it: the built-in catalog deprecates it, and no
    // other Vibe entry is reached from a Claude request.
    const mistralEnabledProviderConfig: ProviderConfig = {
      providers: {
        ...DEFAULT_PROVIDER_CONFIG.providers,
        "mistral-vibe": {
          ...DEFAULT_PROVIDER_CONFIG.providers["mistral-vibe"]!,
          enabled: true,
          families: {
            "mistral-medium": {
              models: [{ id: "mistral-medium-3.5", efforts: ["off", "high"], status: "active" }],
            },
          },
        },
      },
    };

    const { result, fakeBackend, events, runPath } = await runOnePhase(
      stateRoot,
      "claude-sonnet-4-6",
      "high",
      mistralFirstRouting,
      mistralEnabledProviderConfig,
    );

    expect(Result.isSuccess(result)).toBe(true);

    // The fake backend should have been called with mistral-vibe as provider
    // and the phax alias as model.
    expect(fakeBackend.impl.runCalls).toHaveLength(1);
    const call = fakeBackend.impl.runCalls[0];
    expect(call?.options.provider).toBe("mistral-vibe");
    expect(call?.options.model).toBe("mistral-medium-3.5");
    expect(call?.options.effort).toBe("high");

    // The agent.model.resolved event should have been recorded.
    const resolvedEvent = events.find((e) => e.type === "agent.model.resolved");
    expect(resolvedEvent).toBeDefined();
    if (resolvedEvent?.type === "agent.model.resolved") {
      expect(resolvedEvent.selectedProvider).toBe("mistral-vibe");
      expect(resolvedEvent.selectedFamily).toBe("mistral-medium");
      expect(resolvedEvent.selectedConcreteModel).toBe("mistral-medium-3.5");
      expect(resolvedEvent.relationship).toBe("equivalent");
      expect(resolvedEvent.requestedFamily).toBe("claude-sonnet");
    }

    // The model-resolution.json artifact should be written in the phase folder.
    const artifact = await readModelResolution(runPath);
    expect(artifact.selected.provider).toBe("mistral-vibe");
    expect(artifact.selected.concreteModel).toBe("mistral-medium-3.5");
    expect(artifact.route).toEqual({ kind: "direct" });
  });

  it("runs a phase on mistral-large-4-0 at high natively on Vibe, recording a direct exact route (ac-ml4-run)", async () => {
    const vibeEnabled = withProviderEnabled(DEFAULT_PROVIDER_CONFIG, "mistral-vibe", true);

    const { result, fakeBackend, runPath } = await runOnePhase(
      stateRoot,
      "mistral-large-4-0",
      "high",
      DEFAULT_MODEL_ROUTING,
      vibeEnabled,
    );

    expect(Result.isSuccess(result)).toBe(true);
    expect(fakeBackend.impl.runCalls).toHaveLength(1);
    const call = fakeBackend.impl.runCalls[0];
    expect(call?.options.provider).toBe("mistral-vibe");
    expect(call?.options.model).toBe("mistral-large-4-0");
    expect(call?.options.effort).toBe("high");

    expect(await readModelResolution(runPath)).toMatchObject({
      requested: { model: "mistral-large-4-0", effort: "high" },
      selected: { provider: "mistral-vibe", concreteModel: "mistral-large-4-0", thinking: "high" },
      relationship: "exact",
      route: { kind: "direct" },
    });
  });
});
