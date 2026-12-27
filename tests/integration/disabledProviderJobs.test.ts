// A disabled provider never runs anything (spec §5.14–5.17): every routed job resolves along its
// anchor path to an enabled provider, or is refused before any session starts — the fake backend
// then records no session. Covered here: a run's phases (refused by the run-start preflight, so
// neither the phase, its fix loop nor its handoff starts), the run-end code and compliance
// reviews, and the headless revise and decide-verdicts writers.
import { Effect, Layer, Result } from "effect";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { serializeSidecar } from "../../src/domain/artifact/sidecar.js";
import { renderSpecBody } from "../../src/domain/authoring/renderSpec.js";
import { decodeShortName } from "../../src/domain/branded.js";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { RoutingRefusedError } from "../../src/domain/errors.js";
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
import type { ModelRouting } from "../../src/schemas/modelRouting.js";
import type { ResolvedConfig } from "../../src/schemas/phaxConfig.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { SPEC_FRONTMATTER, useDecideRepo } from "../helpers/decideVerdictsHarness.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { failureOf, noWriterStarted, useReviseRepo } from "../helpers/reviseHarness.js";
import { testHome } from "../helpers/testHome.js";
import { reviewInstructions } from "../helpers/doctrineRecord.js";
import { FILE_VALID, SPEC, SPEC_PATH } from "../unit/decide/verdictsFixtures.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";

vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

const ML4 = "mistral-large-4-0";
const HAIKU = "claude-haiku-5-5";

type Enabled = Readonly<Record<ProviderId, boolean>>;

function providersWith(enabled: Enabled): ProviderConfig {
  const providers = { ...DEFAULT_PROVIDER_CONFIG.providers };
  for (const [id, on] of Object.entries(enabled)) {
    const entry = providers[id];
    if (entry !== undefined) providers[id] = { ...entry, enabled: on };
  }
  return { providers };
}

const ALL_OFF = providersWith({ "claude-code": false, "mistral-vibe": false, "codex-cli": false });

/** The built-in routing without the edges `drop` picks. */
function routingWithout(
  drop: (spoke: string, edge: { readonly claude: string; readonly effort: string }) => boolean,
): ModelRouting {
  const equivalence = Object.fromEntries(
    Object.entries(DEFAULT_MODEL_ROUTING.equivalence).map(([spoke, byEffort]) => [
      spoke,
      Object.fromEntries(Object.entries(byEffort).filter(([, edge]) => !drop(spoke, edge))),
    ]),
  );
  return { ...DEFAULT_MODEL_ROUTING, equivalence };
}

// ── A run: its phases and its run-end reviews ───────────────────────────────────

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

const shortName = Result.getOrThrow(decodeShortName("disabled-test"));

function planOn(model: string) {
  return Result.getOrThrow(
    liftFixturePhaxPlanToCurrent(
      "phax-plan.json",
      {
        version: 1,
        run: {
          shortName: "disabled-test",
          title: "Disabled Providers",
          branch: "ai/disabled-test",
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

function configAt(
  stateRoot: string,
  reviews: { readonly code: ReviewConfig; readonly compliance: ReviewConfig },
): ResolvedConfig {
  return {
    raw: {
      name: "disabled-test",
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
    namespace: "disabled-test",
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
    complianceReview: reviews.compliance,
    codeReview: reviews.code,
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

const OFF: ReviewConfig = { enabled: false, model: "claude-opus-5-5", effort: "high" };

/** A one-phase run on `phaseModel` at high through executePlan, with the run-end reviews as
 *  given: what the fake backend was asked, and the run's warnings. The review sessions get no
 *  answer, so a started review fails, which leaves the run in review_open. */
async function runWithReviews(
  stateRoot: string,
  phaseModel: string,
  reviews: { readonly code: ReviewConfig; readonly compliance: ReviewConfig },
  routing: ModelRouting,
  providerConfig: ProviderConfig,
) {
  const plan = planOn(phaseModel);
  const config = configAt(stateRoot, reviews);
  const worktree = join(stateRoot, "worktrees", "disabled-test.disabled-test", "phase-01");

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
          namespace: "disabled-test",
          gateProfileId: "full",
          routing,
          providerConfig,
        }),
        shortName,
        branch: plan.run.branch,
        namespace: "disabled-test",
        config,
        home: testHome(config.stateRoot),
        runPath,
        runId,
        reviewInstructions: reviewInstructions("# Bundled doctrine\n"),
      }).pipe(Effect.provide(layers)),
    ),
  );
  /** Every session the backend was asked to start, in order: the phase's first. */
  const sessions = fakeBackend.impl.runCalls.map((call) => ({
    provider: call.options.provider,
    model: call.options.model,
    effort: call.options.effort,
  }));
  return { result, sessions, resumes: fakeBackend.impl.resumeCalls.length, warnings };
}

describe("a run on disabled providers", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-disabled-jobs-"));
    const worktree = join(stateRoot, "worktrees", "disabled-test.disabled-test", "phase-01");
    await mkdir(join(worktree, ".phax-context"), { recursive: true });
    await writeFile(join(worktree, ".phax-context", "phase-handoff.md"), HANDOFF_CONTENT);
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  it("refuses a Claude phase at the run-start preflight when claude-code is off and no spoke serves it, before any session", async () => {
    const plan = planOn("claude-opus-5-5");
    const config = configAt(stateRoot, { code: OFF, compliance: OFF });
    const fakeBackend = makeFakeBackend();
    const refused = await clearedPlan({
      plan,
      config,
      namespace: "disabled-test",
      gateProfileId: "full",
      routing: routingWithout((_spoke, edge) => edge.claude === "claude-opus-5-5"),
      providerConfig: providersWith({
        "claude-code": false,
        "mistral-vibe": false,
        "codex-cli": true,
      }),
    }).then(
      () => undefined,
      (error: unknown) => String(error),
    );
    expect(refused).toContain("Model preflight failed");
    expect(refused).toContain(
      "✗ `claude-opus-5-5 @ high` cannot run, because no enabled provider serves it",
    );
    expect(refused).toContain("`claude-code` serves it, and is disabled");
    expect(refused).toContain('`"enabled": true` under `"providers"`');
    // The run never starts: no phase, fix-loop or handoff session.
    expect(fakeBackend.impl.runCalls).toEqual([]);
    expect(fakeBackend.impl.resumeCalls).toEqual([]);
  });

  it("runs a code review configured on Large 4, Vibe off and Codex first, on the Codex model linked from Haiku 5.5 (ac-mistral-via-anchor-to-codex)", async () => {
    const { result, sessions } = await runWithReviews(
      stateRoot,
      "gpt-6-luna",
      { code: { enabled: true, model: ML4, effort: "high" }, compliance: OFF },
      DEFAULT_MODEL_ROUTING,
      providersWith({ "claude-code": true, "mistral-vibe": false, "codex-cli": true }),
    );
    expect(Result.isSuccess(result)).toBe(true);
    // The phase, then the review: both on codex-cli, none on Vibe or Claude.
    expect(sessions).toHaveLength(2);
    expect(sessions[1]).toMatchObject({
      provider: "codex-cli",
      model: "gpt-6-luna",
      effort: "high",
    });
    expect(sessions.every((s) => s.provider === "codex-cli")).toBe(true);
  });

  it("refuses a code review on Large 4 with Vibe and Claude off and no Codex spoke linked from its anchor, before its session (ac-disabled-refused)", async () => {
    const { result, sessions, warnings } = await runWithReviews(
      stateRoot,
      "gpt-6-sol",
      { code: { enabled: true, model: ML4, effort: "high" }, compliance: OFF },
      routingWithout((spoke, edge) => spoke !== ML4 && edge.claude === HAIKU),
      providersWith({ "claude-code": false, "mistral-vibe": false, "codex-cli": true }),
    );
    expect(Result.isSuccess(result)).toBe(true);
    // Only the phase's session: the review never started.
    expect(sessions).toHaveLength(1);
    const warning = warnings.find((w) => w.includes("code review not run"));
    expect(warning).toContain(
      "✗ `mistral-large-4-0 @ high` cannot run, because no enabled provider serves it",
    );
    expect(warning).toContain("`mistral-vibe` serves it, and is disabled");
    expect(warning).toContain(
      "`claude-code` serves its fallback `claude-haiku-5-5 @ high`, and is disabled",
    );
    expect(warning).toContain("phax review-code disabled-test --headless");
  });

  it("runs a code review on Large 4 with only Claude enabled on claude-haiku-5-5 at high (ac-claude-terminal)", async () => {
    const { result, sessions } = await runWithReviews(
      stateRoot,
      HAIKU,
      { code: { enabled: true, model: ML4, effort: "high" }, compliance: OFF },
      DEFAULT_MODEL_ROUTING,
      providersWith({ "claude-code": true, "mistral-vibe": false, "codex-cli": false }),
    );
    expect(Result.isSuccess(result)).toBe(true);
    expect(sessions).toHaveLength(2);
    expect(sessions[1]).toMatchObject({ provider: "claude-code", model: HAIKU, effort: "high" });
  });

  it("refuses a compliance review when claude-code is off and no spoke serves its model, before its session (ac-disabled-claude-never)", async () => {
    const { result, sessions, warnings } = await runWithReviews(
      stateRoot,
      "gpt-6-luna",
      { code: OFF, compliance: { enabled: true, model: "claude-opus-5-5", effort: "high" } },
      routingWithout((_spoke, edge) => edge.claude === "claude-opus-5-5"),
      providersWith({ "claude-code": false, "mistral-vibe": false, "codex-cli": true }),
    );
    expect(Result.isSuccess(result)).toBe(true);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.provider).toBe("codex-cli");
    const warning = warnings.find((w) => w.includes("compliance review not run"));
    expect(warning).toContain(
      "✗ `claude-opus-5-5 @ high` cannot run, because no enabled provider serves it",
    );
    expect(warning).toContain("phax review-compliance disabled-test");
  });
});

// ── Headless writers: revise and decide verdicts ────────────────────────────────

describe("phax artifact revise with every provider off", () => {
  const world = useReviseRepo();

  it("refuses before any writer session, exit 1, naming the providers.json setting", async () => {
    const seeded = world.seed({ kind: "spec" });
    const h = world.harness();
    const failure = failureOf(await h.run(seeded.path, { providerConfig: ALL_OFF }));
    expect(failure.tag).toBe("RoutingRefusedError");
    expect(failure.exitCode).toBe(1);
    expect(failure.message).toContain("cannot run, because no enabled provider serves it");
    expect(failure.message).toContain("`claude-code` serves it, and is disabled");
    expect(failure.message).toContain(
      '`"enabled": true` under `"providers"` in `/phax-home/providers.json`',
    );
    expect(noWriterStarted(world, h)).toBe(true);
  });
});

describe("phax artifact decide --verdicts with every provider off", () => {
  const world = useDecideRepo();

  it("refuses before any writer session, exit 1, naming the providers.json setting", async () => {
    if (SPEC.kind !== "spec") throw new Error("the fixture is a spec");
    world.writeRepoFile(SPEC_PATH, `${SPEC_FRONTMATTER}${renderSpecBody(SPEC.document)}`);
    world.writeRepoFile(SPEC_PATH.replace(/\.md$/, ".json"), serializeSidecar(SPEC));
    world.writeRepoFile("verdicts.json", FILE_VALID);
    world.commitAll();
    const h = world.harness();
    const result = await h.run({ providerConfig: ALL_OFF });
    const failure = Result.isFailure(result) ? result.failure : undefined;
    expect(failure).toBeInstanceOf(RoutingRefusedError);
    expect(failure instanceof RoutingRefusedError && failure.message).toContain(
      "✗ `claude-sonnet-5-6 @ medium` cannot run, because no enabled provider serves it",
    );
    expect(h.backend.runCalls).toEqual([]);
    expect(h.backend.resumeCalls).toEqual([]);
  });
});
