import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Result } from "effect";
import { writeAgentBinding } from "../../src/app/agentBinding.js";
import { findCurrentPhase } from "../../src/app/resolveRunInfo.js";
import { ConfigValidationError } from "../../src/domain/errors.js";
import type { PhaseAgentBinding } from "../../src/schemas/phaseAgentBinding.js";
import type { PhaseStatus } from "../../src/schemas/status.js";
import type { ResolvedConfig } from "../../src/schemas/phaxConfig.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { phaxCall } from "../helpers/runnerCall.js";

vi.mock("../../src/app/loadConfig.js", () => ({
  loadConfig: vi.fn(),
  loadConfigFromMainCheckout: vi.fn(),
}));

// No test reads ~/.phax: providers.json is the built-in catalog.
vi.mock("../../src/app/loadRouting.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../src/app/loadRouting.js")>();
  const { Effect } = await import("effect");
  const { DEFAULT_PROVIDER_CONFIG } = await import("../../src/domain/routing/defaults.js");
  return { ...original, loadProviderConfig: () => Effect.succeed(DEFAULT_PROVIDER_CONFIG) };
});

const now = new Date().toISOString();

async function buildFakeRunFolder(
  stateRoot: string,
  runState: string,
  phases: Array<{
    id: string;
    index: number;
    state: PhaseStatus["state"];
    sessionId?: string;
    worktreePath?: string;
  }>,
  extra: { stoppedReason?: string; lastError?: string } = {},
): Promise<void> {
  const runPath = join(stateRoot, "runs", "test.my-run");
  await mkdir(runPath, { recursive: true });

  await writeFile(
    join(runPath, "run-status.json"),
    JSON.stringify({
      version: 1,
      namespace: "test",
      shortName: "my-run",
      runId: "run-abc",
      state: runState,
      createdAt: now,
      updatedAt: now,
      phasesCount: phases.length,
      gateProfileId: "full",
      ...(extra.stoppedReason ? { stoppedReason: extra.stoppedReason } : {}),
      ...(extra.lastError ? { lastError: extra.lastError } : {}),
    }),
  );

  for (const phase of phases) {
    const phaseDir = join(runPath, phase.id);
    await mkdir(phaseDir, { recursive: true });
    await writeFile(
      join(phaseDir, "status.json"),
      JSON.stringify(
        phaseStatusFile({
          phaseId: phase.id,
          phaseIndex: phase.index,
          state: phase.state,
          model: "claude-sonnet-4-6",
          effort: "low",
          branchName: `ai/my-run--${phase.id}`,
          base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
          createdAt: now,
          updatedAt: now,
          ...(phase.worktreePath ? { worktreePath: phase.worktreePath } : {}),
          ...(phase.sessionId ? { claudeSessionId: phase.sessionId } : {}),
        }),
      ),
    );
  }
}

async function writeAgentBindingFile(phaseFolderPath: string, binding: object): Promise<void> {
  await mkdir(phaseFolderPath, { recursive: true });
  await writeFile(join(phaseFolderPath, "agent-binding.json"), JSON.stringify(binding, null, 2));
}

describe("findCurrentPhase", () => {
  it("returns the highest-index non-terminal phase", () => {
    const phases = [
      { phaseId: "phase-01", phaseIndex: 0, state: "cleaned_up" },
      { phaseId: "phase-02", phaseIndex: 1, state: "passed" },
      { phaseId: "phase-03", phaseIndex: 2, state: "rate_limited" },
    ] as PhaseStatus[];

    const result = findCurrentPhase(phases);
    expect(result?.phaseId).toBe("phase-03");
  });

  it("returns undefined when all phases are terminal", () => {
    const phases = [
      { phaseId: "phase-01", state: "cleaned_up" },
      { phaseId: "phase-02", state: "review_open" },
    ] as PhaseStatus[];

    const result = findCurrentPhase(phases);
    expect(result).toBeUndefined();
  });

  it("returns undefined for an empty list", () => {
    expect(findCurrentPhase([])).toBeUndefined();
  });

  it("treats failed and skipped as terminal", () => {
    const phases = [
      { phaseId: "phase-01", state: "failed" },
      { phaseId: "phase-02", state: "skipped" },
      { phaseId: "phase-03", state: "handoff_failed" },
    ] as PhaseStatus[];

    expect(findCurrentPhase(phases)).toBeUndefined();
  });
});

describe("runSessionInfo", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-sessioninfo-test-"));

    const { loadConfig, loadConfigFromMainCheckout } = await import("../../src/app/loadConfig.js");
    const config = {
      stateRoot,
      namespace: "test",
      repoRoot: stateRoot,
      maxFixAttempts: 3,
      extractPlanModel: "claude-haiku-4-5-20251001",
      extractPlanEffort: "low",
      fileReconciliationMode: "report_only",
      security: {
        profile: "unsafe",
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
      raw: {
        name: "test",
        state: { root: stateRoot },
        beforeGate: [],
        gateProfiles: {},
        commands: { setup: ["true"] },
      },
    } satisfies ResolvedConfig;
    vi.mocked(loadConfig).mockReturnValue(Result.succeed(config));
    // The main checkout's layers cannot be read here: session-info takes loadConfig's config.
    vi.mocked(loadConfigFromMainCheckout).mockReturnValue(
      Result.fail(new ConfigValidationError({ message: "no main checkout in this test" })),
    );
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
    vi.clearAllMocks();
  });

  it("prints run and phase info for a rate_limited run", async () => {
    const worktreePath = join(stateRoot, "worktrees", "test.my-run", "phase-02");
    await buildFakeRunFolder(
      stateRoot,
      "rate_limited",
      [
        { id: "phase-01", index: 0, state: "cleaned_up" },
        { id: "phase-02", index: 1, state: "rate_limited", sessionId: "sess-rl", worktreePath },
      ],
      { stoppedReason: "rate_limited", lastError: "Rate limit exceeded" },
    );

    const { code: exitCode, outLines: lines } = await phaxCall(["session-info", "my-run"]);

    expect(exitCode).toBe(0);
    expect(lines.some((l) => l.includes("rate_limited"))).toBe(true);
    expect(lines.some((l) => l.includes("phase-02"))).toBe(true);
    expect(lines.slice(lines.indexOf("Next steps:")).join("\n")).toContain(
      "\n    phax resume my-run",
    );
    expect(lines.some((l) => l.includes("Rate limit exceeded"))).toBe(true);
  });

  it("prints stoppedReason gate_refused for a run stopped by a gate refusal, in text and --json", async () => {
    const worktreePath = join(stateRoot, "worktrees", "test.my-run", "phase-01");
    await buildFakeRunFolder(
      stateRoot,
      "interrupted",
      [
        {
          id: "phase-01",
          index: 0,
          state: "gates_exhausted",
          sessionId: "sess-gr",
          worktreePath,
        },
      ],
      {
        stoppedReason: "gate_refused",
        lastError: "Gate step refused: node ./audit.mjs — the checks need hw-rules 2",
      },
    );

    const text = await phaxCall(["session-info", "my-run"]);
    expect(text.code).toBe(0);
    expect(text.outLines).toContain("Stopped reason:   gate_refused");

    const json = await phaxCall(["session-info", "my-run", "--json"]);
    expect(json.code).toBe(0);
    const info: unknown = JSON.parse(json.out);
    expect(info).toMatchObject({
      stoppedReason: "gate_refused",
      lastError: "Gate step refused: node ./audit.mjs — the checks need hw-rules 2",
    });
  });

  it("names the review steps, and no resume, for a review_open run", async () => {
    const worktreePath = join(stateRoot, "worktrees", "test.my-run", "phase-01");
    await buildFakeRunFolder(stateRoot, "review_open", [
      { id: "phase-01", index: 0, state: "review_open", sessionId: "sess-ro", worktreePath },
    ]);

    const { code: exitCode, outLines: lines } = await phaxCall(["session-info", "my-run"]);

    expect(exitCode).toBe(0);
    const steps = lines.slice(lines.indexOf("Next steps:")).join("\n");
    expect(steps).toContain("phax publish-pr my-run");
    expect(steps).not.toContain("phax resume");
    expect(lines.some((l) => l.includes("review_open"))).toBe(true);
  });

  it("returns 1 for an invalid short name", async () => {
    const { code: exitCode, errLines: errors } = await phaxCall(["session-info", "INVALID NAME"]);

    expect(exitCode).toBe(1);
    expect(errors.some((e) => e.includes("not a valid run short name"))).toBe(true);
  });

  it("returns 1 when run does not exist", async () => {
    const { code: exitCode } = await phaxCall(["session-info", "no-such-run"]);

    expect(exitCode).toBe(1);
  });

  it("shows locked codex binding fields (AC-3)", async () => {
    const worktreePath = join(stateRoot, "worktrees", "test.my-run", "phase-01");
    await buildFakeRunFolder(stateRoot, "review_open", [
      { id: "phase-01", index: 0, state: "review_open", worktreePath },
    ]);

    const phaseFolderPath = join(stateRoot, "runs", "test.my-run", "phase-01");
    await writeAgentBindingFile(phaseFolderPath, {
      version: 1,
      shortName: "my-run",
      runId: "run-abc",
      phaseId: "phase-01",
      phaseIndex: 0,
      phaseName: "My Phase",
      provider: "codex-cli",
      adapter: "codex",
      model: "gpt-4o",
      effort: "high",
      sessionId: "codex-sess-xyz",
      sessionHandle: null,
      worktreePath,
      cwd: worktreePath,
      launchedAt: now,
      status: "running",
    });

    const { code: exitCode, outLines: lines } = await phaxCall(["session-info", "my-run"]);

    expect(exitCode).toBe(0);
    expect(lines.some((l) => l.includes("Provider:") && l.includes("codex-cli"))).toBe(true);
    expect(lines.some((l) => l.includes("Adapter:") && l.includes("codex"))).toBe(true);
    expect(lines.some((l) => l.includes("Model:") && l.includes("gpt-4o"))).toBe(true);
    expect(lines.some((l) => l.includes("Session ID:") && l.includes("codex-sess-xyz"))).toBe(true);
    // This phase recorded no security.json, so enter-phase would refuse to open
    // its session unconfined: no enter-phase is suggested, and the line says why.
    expect(lines.some((l) => l.includes("phax enter-phase"))).toBe(false);
    expect(lines.some((l) => l.startsWith("Resume:") && l.includes("security.json"))).toBe(true);
  });

  it("answers canEnter, and prints no refusal, for a committed headless codex phase", async () => {
    const worktreePath = join(stateRoot, "worktrees", "test.my-run", "phase-01");
    await buildFakeRunFolder(stateRoot, "review_open", [
      { id: "phase-01", index: 0, state: "review_open", worktreePath },
    ]);

    const phaseFolderPath = join(stateRoot, "runs", "test.my-run", "phase-01");
    await writeAgentBindingFile(phaseFolderPath, {
      version: 1,
      shortName: "my-run",
      runId: "run-abc",
      phaseId: "phase-01",
      phaseIndex: 0,
      phaseName: "My Phase",
      provider: "codex-cli",
      adapter: "codex",
      model: "gpt-6-sol",
      effort: "high",
      sessionId: "codex-sess-xyz",
      sessionHandle: null,
      worktreePath,
      cwd: worktreePath,
      launchedAt: now,
      status: "completed",
    });
    await writeFile(
      join(phaseFolderPath, "security.json"),
      JSON.stringify({
        $schema: currentSchemaUrl("security-posture"),
        mode: "secure",
        provider: "codex-cli",
        sandboxEnabled: true,
        filesystem: { allowRead: [worktreePath], allowWrite: [worktreePath] },
        network: { profile: "provider-only" },
        mcp: { mode: "disabled", allow: [] },
        downgraded: false,
        marks: [],
        agentCommands: [],
        skillEditGrants: [],
        protectedPaths: null,
        providerSkippedForSecurity: [],
        stop: null,
      }),
    );

    const { code, outLines: lines } = await phaxCall(["session-info", "my-run"]);

    expect(code).toBe(0);
    expect(lines.some((l) => l.startsWith("Resume:"))).toBe(false);

    const json = await phaxCall(["session-info", "my-run", "--json"]);
    expect(JSON.parse(json.out)).toMatchObject({ canEnter: true });
  });

  it("shows mistral binding after routing config changes (AC-6 regression)", async () => {
    // Arrange: a phase bound to mistral-vibe
    const worktreePath = join(stateRoot, "worktrees", "test.my-run", "phase-01");
    await buildFakeRunFolder(stateRoot, "review_open", [
      { id: "phase-01", index: 0, state: "review_open", worktreePath },
    ]);

    const phaseFolderPath = join(stateRoot, "runs", "test.my-run", "phase-01");
    await writeAgentBindingFile(phaseFolderPath, {
      version: 1,
      shortName: "my-run",
      runId: "run-abc",
      phaseId: "phase-01",
      phaseIndex: 0,
      phaseName: "My Phase",
      provider: "mistral-vibe",
      adapter: "mistral",
      model: "mistral-large",
      effort: "medium",
      sessionId: "vibe-sess-abc",
      sessionHandle: null,
      worktreePath,
      cwd: worktreePath,
      launchedAt: now,
      status: "running",
    });

    // Even if routing config were changed to prefer claude-code, the binding must win.
    // session-info never consults routing, so no routing mock needed — we just verify output.
    const { code: exitCode, outLines: lines } = await phaxCall(["session-info", "my-run"]);

    expect(exitCode).toBe(0);
    expect(lines.some((l) => l.includes("Provider:") && l.includes("mistral-vibe"))).toBe(true);
    expect(lines.some((l) => l.includes("Adapter:") && l.includes("mistral"))).toBe(true);
    expect(lines.some((l) => l.includes("Model:") && l.includes("mistral-large"))).toBe(true);
    // Must NOT mention claude-code as provider
    expect(lines.every((l) => !l.includes("claude-code"))).toBe(true);
  });

  it("shows a no-binding hint when agent-binding.json is absent", async () => {
    // A phase folder with no agent-binding.json — no legacy inference.
    const worktreePath = join(stateRoot, "worktrees", "test.my-run", "phase-01");
    await buildFakeRunFolder(stateRoot, "review_open", [
      { id: "phase-01", index: 0, state: "review_open", worktreePath },
    ]);

    const { code: exitCode, outLines: lines } = await phaxCall(["session-info", "my-run"]);

    expect(exitCode).toBe(0);
    expect(
      lines.some((l) => l.includes("Provider:") && l.includes("no agent binding recorded")),
    ).toBe(true);
    expect(lines.some((l) => l.includes("--debug"))).toBe(true);
  });

  it("displays completed binding status", async () => {
    const worktreePath = join(stateRoot, "worktrees", "test.my-run", "phase-01");
    await buildFakeRunFolder(stateRoot, "review_open", [
      { id: "phase-01", index: 0, state: "review_open", worktreePath },
    ]);

    const phaseFolderPath = join(stateRoot, "runs", "test.my-run", "phase-01");
    await writeAgentBindingFile(phaseFolderPath, {
      version: 1,
      shortName: "my-run",
      runId: "run-abc",
      phaseId: "phase-01",
      phaseIndex: 0,
      phaseName: "My Phase",
      provider: "claude-code",
      adapter: "claude",
      model: "claude-sonnet-4-6",
      effort: "medium",
      sessionId: "sess-done",
      sessionHandle: null,
      worktreePath,
      cwd: worktreePath,
      launchedAt: now,
      status: "completed",
    });

    const { code: exitCode, outLines: lines } = await phaxCall(["session-info", "my-run"]);

    expect(exitCode).toBe(0);
    expect(lines.some((l) => l.includes("Binding status:") && l.includes("completed"))).toBe(true);
  });

  it("displays awaiting_manual_review binding status", async () => {
    const worktreePath = join(stateRoot, "worktrees", "test.my-run", "phase-01");
    await buildFakeRunFolder(stateRoot, "review_open", [
      { id: "phase-01", index: 0, state: "review_open", worktreePath },
    ]);

    const phaseFolderPath = join(stateRoot, "runs", "test.my-run", "phase-01");
    await writeAgentBindingFile(phaseFolderPath, {
      version: 1,
      shortName: "my-run",
      runId: "run-abc",
      phaseId: "phase-01",
      phaseIndex: 0,
      phaseName: "My Phase",
      provider: "claude-code",
      adapter: "claude",
      model: "claude-sonnet-4-6",
      effort: "medium",
      sessionId: "sess-review",
      sessionHandle: null,
      worktreePath,
      cwd: worktreePath,
      launchedAt: now,
      status: "awaiting_manual_review",
    });

    const { code: exitCode, outLines: lines } = await phaxCall(["session-info", "my-run"]);

    expect(exitCode).toBe(0);
    expect(
      lines.some((l) => l.includes("Binding status:") && l.includes("awaiting_manual_review")),
    ).toBe(true);
  });

  it("displays failed binding status", async () => {
    const worktreePath = join(stateRoot, "worktrees", "test.my-run", "phase-01");
    await buildFakeRunFolder(stateRoot, "review_open", [
      { id: "phase-01", index: 0, state: "review_open", worktreePath },
    ]);

    const phaseFolderPath = join(stateRoot, "runs", "test.my-run", "phase-01");
    await writeAgentBindingFile(phaseFolderPath, {
      version: 1,
      shortName: "my-run",
      runId: "run-abc",
      phaseId: "phase-01",
      phaseIndex: 0,
      phaseName: "My Phase",
      provider: "claude-code",
      adapter: "claude",
      model: "claude-sonnet-4-6",
      effort: "medium",
      sessionId: "sess-fail",
      sessionHandle: null,
      worktreePath,
      cwd: worktreePath,
      launchedAt: now,
      status: "failed",
    });

    const { code: exitCode, outLines: lines } = await phaxCall(["session-info", "my-run"]);

    expect(exitCode).toBe(0);
    expect(lines.some((l) => l.includes("Binding status:") && l.includes("failed"))).toBe(true);
  });

  it("displays archived binding status", async () => {
    const worktreePath = join(stateRoot, "worktrees", "test.my-run", "phase-01");
    await buildFakeRunFolder(stateRoot, "review_open", [
      { id: "phase-01", index: 0, state: "review_open", worktreePath },
    ]);

    const phaseFolderPath = join(stateRoot, "runs", "test.my-run", "phase-01");
    await writeAgentBindingFile(phaseFolderPath, {
      version: 1,
      shortName: "my-run",
      runId: "run-abc",
      phaseId: "phase-01",
      phaseIndex: 0,
      phaseName: "My Phase",
      provider: "claude-code",
      adapter: "claude",
      model: "claude-sonnet-4-6",
      effort: "medium",
      sessionId: "sess-arc",
      sessionHandle: null,
      worktreePath,
      cwd: worktreePath,
      launchedAt: now,
      status: "archived",
    });

    const { code: exitCode, outLines: lines } = await phaxCall(["session-info", "my-run"]);

    expect(exitCode).toBe(0);
    expect(lines.some((l) => l.includes("Binding status:") && l.includes("archived"))).toBe(true);
  });

  it("dumps raw metadata with --debug flag", async () => {
    const worktreePath = join(stateRoot, "worktrees", "test.my-run", "phase-01");
    await buildFakeRunFolder(stateRoot, "review_open", [
      { id: "phase-01", index: 0, state: "review_open", worktreePath },
    ]);

    const phaseFolderPath = join(stateRoot, "runs", "test.my-run", "phase-01");
    const bindingObj = {
      version: 1,
      shortName: "my-run",
      runId: "run-abc",
      phaseId: "phase-01",
      phaseIndex: 0,
      phaseName: "My Phase",
      provider: "claude-code",
      adapter: "claude",
      model: "claude-sonnet-4-6",
      effort: "medium",
      sessionId: "claude-sess-001",
      sessionHandle: null,
      worktreePath,
      cwd: worktreePath,
      launchedAt: now,
      status: "running",
    };
    await writeAgentBindingFile(phaseFolderPath, bindingObj);

    const { code: exitCode, outLines: lines } = await phaxCall([
      "session-info",
      "my-run",
      "--debug",
    ]);

    expect(exitCode).toBe(0);
    expect(lines.some((l) => l.includes("Debug:"))).toBe(true);
    expect(lines.some((l) => l.includes("claude-sess-001"))).toBe(true);
  });

  it("answers --json --debug with the binding phax wrote, without version or $schema", async () => {
    const worktreePath = join(stateRoot, "worktrees", "test.my-run", "phase-01");
    await buildFakeRunFolder(stateRoot, "review_open", [
      { id: "phase-01", index: 0, state: "review_open", worktreePath },
    ]);
    const binding: PhaseAgentBinding = {
      shortName: "my-run",
      runId: "run-abc",
      phaseId: "phase-01",
      phaseIndex: 0,
      phaseName: "My Phase",
      provider: "codex-cli",
      adapter: "codex",
      model: "gpt-6-sol",
      effort: "high",
      sessionId: "codex-sess-001",
      sessionHandle: null,
      worktreePath,
      cwd: worktreePath,
      launchedAt: now,
      status: "completed",
    };
    await writeAgentBinding(join(stateRoot, "runs", "test.my-run", "phase-01"), binding);

    const json = await phaxCall(["session-info", "my-run", "--json", "--debug"]);

    expect(json.code).toBe(0);
    const info: unknown = JSON.parse(json.out);
    expect(info).toMatchObject({ binding, debug: { agentBinding: binding } });
    expect(info).not.toHaveProperty("binding.version");
    expect(info).not.toHaveProperty(["binding", "$schema"]);
    expect(info).not.toHaveProperty("debug.agentBinding.version");
    expect(info).not.toHaveProperty(["debug", "agentBinding", "$schema"]);
  });
});
