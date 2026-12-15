// ac-disabled-refused and ac-disabled-claude-never, the review commands' half: a headless code
// review and a compliance review configured on a model nothing enabled serves exit 1 before any
// session, naming the refusal and the providers.json setting.
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Effect, Result } from "effect";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import type { ResolvedConfig } from "../../src/schemas/phaxConfig.js";

// Made by vi.hoisted so a test reads the mocks by name and never imports node:child_process.
const spawnSyncMock = vi.hoisted(() => vi.fn(() => ({ status: 0, error: undefined })));
const spawnMock = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ spawnSync: spawnSyncMock, spawn: spawnMock }));

vi.mock("../../src/app/loadConfig.js", () => ({ loadConfig: vi.fn() }));
vi.mock("../../src/app/loadRouting.js", () => ({
  loadModelRouting: vi.fn(() => Effect.succeed(DEFAULT_MODEL_ROUTING)),
  loadProviderConfig: vi.fn(() => Effect.succeed(DEFAULT_PROVIDER_CONFIG)),
}));

const SHORT_NAME = "test-run";

/** The built-in provider config with only codex-cli enabled. */
function codexOnly(): ProviderConfig {
  return {
    providers: Object.fromEntries(
      Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([key, entry]) => [
        key,
        { ...entry, enabled: key === "codex-cli" },
      ]),
    ),
  };
}

function makeConfig(stateRoot: string): ResolvedConfig {
  return {
    raw: { name: "test", state: { root: stateRoot }, beforeGate: [], gateProfiles: {} },
    namespace: "test",
    stateRoot,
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
    // claude-opus-4-8 has no active Codex spoke: with claude-code off, nothing serves it.
    complianceReview: { enabled: true, model: "claude-opus-4-8", effort: "high" },
    codeReview: { enabled: true, model: "claude-opus-4-8", effort: "high" },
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

async function buildRun(stateRoot: string): Promise<void> {
  const runPath = join(stateRoot, "runs", `test.${SHORT_NAME}`);
  const worktreePath = join(stateRoot, "worktrees", SHORT_NAME, "phase-01");
  await mkdir(join(runPath, "phase-01"), { recursive: true });
  await mkdir(worktreePath, { recursive: true });
  const now = "2026-06-26T10:00:00.000Z";
  await writeFile(
    join(runPath, "run-status.json"),
    JSON.stringify({
      version: 1,
      namespace: "test",
      shortName: SHORT_NAME,
      runId: `${SHORT_NAME}-001`,
      state: "review_open",
      createdAt: now,
      updatedAt: now,
      phasesCount: 1,
      gateProfileId: "full",
    }),
  );
  await writeFile(
    join(runPath, "phase-01", "status.json"),
    JSON.stringify(
      phaseStatusFile({
        phaseId: "phase-01",
        phaseIndex: 0,
        state: "review_open",
        model: "claude-sonnet-4-6",
        effort: "low",
        branchName: `ai/${SHORT_NAME}--phase-01`,
        base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
        createdAt: now,
        updatedAt: now,
        worktreePath,
      }),
    ),
  );
}

describe("review commands refuse a model nothing enabled serves", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-review-refusal-"));
    await buildRun(stateRoot);
    const { loadConfig } = await import("../../src/app/loadConfig.js");
    vi.mocked(loadConfig).mockReturnValue(Result.succeed(makeConfig(stateRoot)));
    const { loadProviderConfig } = await import("../../src/app/loadRouting.js");
    vi.mocked(loadProviderConfig).mockReturnValue(Effect.succeed(codexOnly()));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
    vi.clearAllMocks();
  });

  for (const [command, review] of [
    [["review-code", SHORT_NAME, "--headless"], "code review"],
    [["review-compliance", SHORT_NAME], "compliance review"],
  ] as const) {
    it(`phax ${command.join(" ")} exits 1 before any session, naming the setting`, async () => {
      const { phaxCall } = await import("../helpers/runnerCall.js");
      const { code, err } = await phaxCall([...command]);

      expect(code).toBe(1);
      expect(err).toContain(
        `✗ ${review} refused: \`claude-opus-4-8 @ high\` cannot run, because no enabled provider serves it`,
      );
      expect(err).toContain("`claude-code` serves it, and is disabled");
      expect(err.replaceAll('\\"', '"')).toContain('"enabled": true');
      expect(spawnSyncMock).not.toHaveBeenCalled();
      expect(spawnMock).not.toHaveBeenCalled();
    });
  }
});
