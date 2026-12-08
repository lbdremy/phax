import { Effect, Result } from "effect";
import { describe, expect, it } from "vitest";
import { createRunFolder } from "../../src/app/runFolder.js";
import { createPhaseFolder } from "../../src/app/phaseFolder.js";
import { decodeShortName, type BranchName } from "../../src/domain/branded.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { decodePhaxPlanFile, type PhaxPlan } from "../../src/schemas/phaxPlan.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { decodeRunStatusFile, decodePhaseStatusFile } from "../../src/schemas/status.js";
import { decodeRegistryFile } from "../../src/schemas/registry.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";

const stateRoot = "/fake-state";

const resolvedConfig: ResolvedConfig = {
  raw: {
    version: 1,
    name: "test-project",
    state: { root: stateRoot },
    beforeGate: [],
    gateProfiles: {
      fast: {
        protectedPaths: [],
        beforeGate: [],
        steps: [{ command: "pnpm test", surface: "local", firing: "every-phase", output: "log" }],
      },
    },
  },
  stateRoot,
  namespace: "test-project",
  repoRoot: "/fake-repo",
  maxFixAttempts: 1,
  extractPlanModel: "claude-haiku-4-5-20251001",
  extractPlanEffort: "low" as const,
  fileReconciliationMode: "report_only" as const,
  publish: resolvePublishConfig(undefined),
  complianceReview: resolveComplianceReviewConfig(undefined),
  codeReview: resolveCodeReviewConfig(undefined),
  authoring: resolveAuthoringConfig(undefined),
  security: {
    profile: "unsafe",
    filesystem: { allowRead: [], allowWrite: [] },
    network: { profile: "provider-only" },
    mcp: { mode: "disabled", allow: [] },
    agentCommands: [],
  },
  records: {
    enabled: false,
    transcript: false,
    destination: { kind: "in-repo" },
    autoPush: false,
  },
};

const plan: PhaxPlan = {
  run: {
    shortName: "my-run",
    title: "My Run",
    branch: "feature/my-run",
    requiredCommands: [],
    gateProfile: "fast",
  },
  phases: [
    {
      id: "phase-01",
      title: "First Phase",
      model: "claude-sonnet-4-6",
      effort: "low",
      planMarkdownAnchor: "#phase-01-first",
      plannedFilesToCreate: [],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
      mode: "headless",
      acceptance: null,
      testLines: [],
      commit: { subject: "ai(phase-01): do thing", body: "Does the thing." },
    },
    {
      id: "phase-02",
      title: "Second Phase",
      model: "claude-sonnet-4-6",
      effort: "medium",
      planMarkdownAnchor: "#phase-02-second",
      plannedFilesToCreate: [],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
      mode: "headless",
      acceptance: null,
      testLines: [],
      commit: { subject: "ai(phase-02): do more", body: "Does more." },
    },
  ],
};

describe("createRunFolder", () => {
  it("creates plan.md, phax-plan.json, phax.json, and run-status.json", async () => {
    const { impl, layer } = makeFakeFileSystem();
    const shortName = Result.getOrThrow(decodeShortName("my-run"));

    await Effect.runPromise(
      createRunFolder(shortName, "# My Plan", plan, resolvedConfig, RECORDED_RUN).pipe(
        Effect.provide(layer),
      ),
    );

    const runPath = `${stateRoot}/runs/test-project.my-run`;
    expect(impl.getFile(`${runPath}/plan.md`)).toBe("# My Plan");
    expect(impl.getFile(`${runPath}/phax-plan.json`)).toBeDefined();
    expect(impl.getFile(`${runPath}/phax.json`)).toBeDefined();
    expect(impl.getFile(`${runPath}/run-status.json`)).toBeDefined();
  });

  it.each([
    ["none by default", undefined, { selection: "none" }],
    [
      "a given listed hold verbatim",
      { selection: "listed" as const, phases: ["phase-01"] as [string, ...string[]] },
      { selection: "listed", phases: ["phase-01"] },
    ],
  ])("records %s in run-status.json", async (_label, hold, expected) => {
    const { impl, layer } = makeFakeFileSystem();
    const shortName = Result.getOrThrow(decodeShortName("my-run"));

    await Effect.runPromise(
      createRunFolder(
        shortName,
        "# Plan",
        plan,
        resolvedConfig,
        RECORDED_RUN,
        undefined,
        undefined,
        hold,
      ).pipe(Effect.provide(layer)),
    );

    const raw = impl.getFile(`${stateRoot}/runs/test-project.my-run/run-status.json`);
    const decoded = decodeRunStatusFile(JSON.parse(raw!));
    expect(Result.isSuccess(decoded) && decoded.success.hold).toEqual(expected);
  });

  it("writes a valid run-status.json with state: created", async () => {
    const { impl, layer } = makeFakeFileSystem();
    const shortName = Result.getOrThrow(decodeShortName("my-run"));

    await Effect.runPromise(
      createRunFolder(shortName, "# Plan", plan, resolvedConfig, RECORDED_RUN).pipe(
        Effect.provide(layer),
      ),
    );

    const raw = impl.getFile(`${stateRoot}/runs/test-project.my-run/run-status.json`);
    expect(raw).toBeDefined();
    const written = JSON.parse(raw!) as Record<string, unknown>;
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written["$schema"]).toBe(schemaUrl("run-status", CURRENT_STAMPS["run-status"]));
    expect(written).not.toHaveProperty("version");
    const decoded = decodeRunStatusFile(written);
    expect(Result.isSuccess(decoded)).toBe(true);
    if (Result.isSuccess(decoded)) {
      expect(decoded.success.state).toBe("created");
      expect(decoded.success.shortName).toBe("my-run");
      expect(decoded.success.phasesCount).toBe(2);
    }
  });

  it("writes the plan JSON with correct phase count", async () => {
    const { impl, layer } = makeFakeFileSystem();
    const shortName = Result.getOrThrow(decodeShortName("my-run"));

    await Effect.runPromise(
      createRunFolder(shortName, "# Plan", plan, resolvedConfig, RECORDED_RUN).pipe(
        Effect.provide(layer),
      ),
    );

    const raw = impl.getFile(`${stateRoot}/runs/test-project.my-run/phax-plan.json`);
    const written = JSON.parse(raw!) as Record<string, unknown>;
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written["$schema"]).toBe(schemaUrl("phax-plan", CURRENT_STAMPS["phax-plan"]));
    expect(written).not.toHaveProperty("version");
    // The run's gate profile is recorded at the current stamp.
    expect(written["run"]).toMatchObject({ gateProfile: "fast" });
    const decoded = decodePhaxPlanFile(written);
    expect(Result.isSuccess(decoded)).toBe(true);
    if (Result.isSuccess(decoded)) {
      const { $schema: _schema, ...recorded } = decoded.success;
      expect(recorded).toEqual(plan);
    }
  });

  it("creates a registry entry for the run", async () => {
    const { impl, layer } = makeFakeFileSystem();
    const shortName = Result.getOrThrow(decodeShortName("my-run"));

    await Effect.runPromise(
      createRunFolder(shortName, "# Plan", plan, resolvedConfig, RECORDED_RUN).pipe(
        Effect.provide(layer),
      ),
    );

    const regRaw = impl.getFile(`${stateRoot}/registry.json`);
    expect(regRaw).toBeDefined();
    const decoded = decodeRegistryFile(JSON.parse(regRaw!));
    expect(Result.isSuccess(decoded)).toBe(true);
    if (Result.isSuccess(decoded)) {
      const entry = decoded.success.runs.find((r) => r.shortName === "my-run");
      expect(entry).toBeDefined();
      expect(entry?.state).toBe("created");
    }
  });

  it("returns the runPath and a non-empty runId", async () => {
    const { layer } = makeFakeFileSystem();
    const shortName = Result.getOrThrow(decodeShortName("my-run"));

    const result = await Effect.runPromise(
      createRunFolder(shortName, "# Plan", plan, resolvedConfig, RECORDED_RUN).pipe(
        Effect.provide(layer),
      ),
    );

    expect(result.runPath).toBe(`${stateRoot}/runs/test-project.my-run`);
    expect(result.runId).toMatch(/^my-run-\d+$/);
  });
});

describe("createPhaseFolder", () => {
  const REPO_ROOT = "/work/example-repo";
  const CREATED = {
    kind: "created",
    branch: "feature/my-run--phase-01" as BranchName,
    base: "abcdefabcdefabcdefabcdefabcdefabcdefabcd",
  } as const;

  it("creates a status.json with state: pending", async () => {
    const { impl, layer } = makeFakeFileSystem();
    const runPath = `${stateRoot}/runs/my-run`;
    const phase = plan.phases[0]!;

    await Effect.runPromise(
      createPhaseFolder(runPath, phase, 0, CREATED, REPO_ROOT).pipe(Effect.provide(layer)),
    );

    const raw = impl.getFile(`${runPath}/phase-01/status.json`);
    expect(raw).toBeDefined();
    const written = JSON.parse(raw!) as Record<string, unknown>;
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written["$schema"]).toBe(schemaUrl("phase-status", CURRENT_STAMPS["phase-status"]));
    expect(written).not.toHaveProperty("version");
    const decoded = decodePhaseStatusFile(written);
    expect(Result.isSuccess(decoded)).toBe(true);
    if (Result.isSuccess(decoded)) {
      expect(decoded.success.state).toBe("pending");
      expect(decoded.success.phaseId).toBe("phase-01");
      expect(decoded.success.phaseIndex).toBe(0);
      expect(decoded.success.model).toBe("claude-sonnet-4-6");
      expect(decoded.success.effort).toBe("low");
      expect(decoded.success.branchName).toBe("feature/my-run--phase-01");
      expect(decoded.success.base).toBe(CREATED.base);
    }
  });

  it("returns the phase path", async () => {
    const { layer } = makeFakeFileSystem();
    const runPath = `${stateRoot}/runs/my-run`;
    const phase = plan.phases[0]!;

    const phasePath = await Effect.runPromise(
      createPhaseFolder(runPath, phase, 0, CREATED, REPO_ROOT).pipe(Effect.provide(layer)),
    );

    expect(phasePath).toBe(`${runPath}/phase-01`);
  });
});
