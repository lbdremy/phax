// The model preflight refuses a plan when it is cleared, before executePlan (which requires the
// cleared plan) can run: no agent is ever spawned for a refused plan.
import { Effect, Result } from "effect";
import { describe, expect, it } from "vitest";
import { ModelPreflightError } from "../../src/domain/errors.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { clearPlan } from "../helpers/clearPlan.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";

const STATE_ROOT = "/state";

function makeConfig(stateRoot: string): ResolvedConfig {
  return {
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
    },
    stateRoot,
    namespace: "test-project",
    repoRoot: stateRoot,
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
}

function phase(id: string, model: string, effort: "medium" | "high" | "ultracode") {
  return {
    id,
    title: `Phase ${id}`,
    model,
    effort,
    planMarkdownAnchor: `#${id}`,
    plannedFilesToCreate: [],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    commit: { subject: `feat: ${id}`, body: `Does ${id}.` },
  };
}

function clearPhases(phases: ReturnType<typeof phase>[]) {
  const rawPlan = {
    version: 1,
    run: {
      shortName: "preflight-run",
      title: "Preflight Run",
      branch: "ai/preflight-run",
      requiredCommands: [],
    },
    phases,
  };
  const plan = Result.getOrThrow(
    liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
  ).plan;
  return Effect.runPromise(
    Effect.result(clearPlan({ plan, config: makeConfig(STATE_ROOT), gateProfileId: "full" })),
  );
}

describe("runPreflights — model preflight", () => {
  it("fails with ModelPreflightError when a phase model is not in the catalog", async () => {
    const result = await clearPhases([phase("phase-01", "completely-unknown-model-xyz", "medium")]);

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ModelPreflightError);
      const err = result.failure as ModelPreflightError;
      expect(err.failures).toHaveLength(1);
      expect(err.failures[0]?.phaseId).toBe("phase-01");
      expect(err.failures[0]?.model).toBe("completely-unknown-model-xyz");
      expect(err.failures[0]?.reasons[0]).toContain("not found in catalog");
      expect(err.message).toContain("phase-01");
    }
  });

  it("fails with ModelPreflightError when a phase requests an unsupported effort", async () => {
    // claude-sonnet-4-6 supports low/medium/high/max; ultracode is not in the list
    const result = await clearPhases([phase("phase-01", "claude-sonnet-4-6", "ultracode")]);

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ModelPreflightError);
      const err = result.failure as ModelPreflightError;
      expect(err.failures[0]?.reasons[0]).toContain("ultracode");
      expect(err.failures[0]?.reasons[0]).toContain("not supported");
      // The structured failure carries the catalog-derived alternatives so a
      // machine-readable consumer sees the same self-correction hint as the
      // rendered message (nearest supported efforts for the requested model).
      const alt = err.failures[0]?.alternatives[0];
      expect(alt?.id).toBe("claude-sonnet-4-6");
      expect(alt?.family).toBe("claude-sonnet");
      expect(alt?.efforts.length).toBeGreaterThan(0);
    }
  });

  it("clears the plan when all phase models are valid", async () => {
    const result = await clearPhases([phase("phase-01", "claude-sonnet-4-6", "medium")]);

    expect(Result.isSuccess(result)).toBe(true);
  });

  it("names all failing phases in the error when multiple phases are invalid", async () => {
    const result = await clearPhases([
      phase("phase-01", "bad-model-one", "medium"),
      phase("phase-02", "bad-model-two", "high"),
    ]);

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ModelPreflightError);
      const err = result.failure as ModelPreflightError;
      expect(err.failures).toHaveLength(2);
      const phaseIds = err.failures.map((f) => f.phaseId);
      expect(phaseIds).toContain("phase-01");
      expect(phaseIds).toContain("phase-02");
      expect(err.message).toContain("phase-01");
      expect(err.message).toContain("phase-02");
    }
  });
});
