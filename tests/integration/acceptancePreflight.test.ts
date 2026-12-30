import { describe, it, expect } from "vitest";
import { Effect, Result, Layer } from "effect";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { loadOrExtractPlan } from "../../src/app/loadOrExtractPlan.js";
import { runPreflights, type RunPreflightInput } from "../../src/app/runPreflight.js";
import { currentSchemaUrl, withSchemaUrl } from "../../src/schemas/persisted.js";
import { encodePhaxPlanFile, type PhaxPlan } from "../../src/schemas/phaxPlan.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { NO_FINISH } from "../helpers/clearPlan.js";
import { testHome } from "../helpers/testHome.js";
import {
  ACCEPTANCE_FILE,
  acHeaderOldPlan,
  acHeaderPlan,
  acLoopOldPlan,
  anchorOf,
  OLD_LOOP_MESSAGE,
  PHASE_IDS,
} from "./acceptancePlanCases.js";

// Acceptance tests for the extraction and the run preflight of the plan side.
// Each one is expected to fail until the passing phase switches the header
// lines, the loop word and the preflight to the acceptance names.

const PLAN_MD_PATH = "/workspace/plan.md";
const STATE_ROOT = "/fake-state";
const MODEL = "claude-sonnet-5-5";
const NOW_ISO = "2026-11-02T00:00:00.000Z";

function extract(planMd: string) {
  const fakeFs = makeFakeFileSystem();
  const fakeBackend = makeFakeBackend();
  const fakeShell = makeFakeShell();
  fakeFs.impl.setFile(PLAN_MD_PATH, planMd);
  const result = Effect.runPromise(
    Effect.result(
      loadOrExtractPlan({
        planMdPath: PLAN_MD_PATH,
        model: MODEL,
        effort: "medium",
        stateRoot: STATE_ROOT,
        nowIso: NOW_ISO,
      }).pipe(Effect.provide(Layer.mergeAll(fakeFs.layer, fakeBackend.layer, fakeShell.layer))),
    ),
  );
  return { result, fakeBackend, fakeShell };
}

describe("acceptance: extraction of the acceptance header lines", () => {
  // ac-header: the written phax-plan.json carries the pair at phax-plan's current stamp.
  it("ac-header: the extracted phase carries acceptance, at phax-plan's current stamp", async () => {
    const { result } = extract(acHeaderPlan());
    const extracted = await result;
    expect(Result.isSuccess(extracted)).toBe(true);
    if (Result.isFailure(extracted)) return;

    // What createRunFolder writes as phax-plan.json.
    const written = JSON.parse(
      JSON.stringify(encodePhaxPlanFile(withSchemaUrl("phax-plan", extracted.success.plan))),
    ) as { $schema: string; phases: { id: string; acceptance?: unknown }[] };

    expect(written.$schema).toBe(currentSchemaUrl("phax-plan"));
    expect(written.phases.find((p) => p.id === "phase-03")?.acceptance).toEqual({
      passedBy: "phase-04",
      files: [ACCEPTANCE_FILE],
    });
  });

  // ac-loop-old: refused before the cache and before any model call.
  it("ac-loop-old: a line in the oracle loop is refused before any model call", async () => {
    const { result, fakeBackend, fakeShell } = extract(acLoopOldPlan());
    const outcome = await result;

    expect(Result.isFailure(outcome)).toBe(true);
    if (Result.isFailure(outcome)) {
      expect(outcome.failure.message).toBe(
        `${PLAN_MD_PATH}: phase-03 ${OLD_LOOP_MESSAGE}\nhelp: run \`phax plans lint ${PLAN_MD_PATH}\``,
      );
    }
    expect(fakeBackend.impl.completeCalls).toEqual([]);
    expect(fakeShell.impl.calls).toEqual([]);
  });
});

// The inputs of a run preflight over the four-phase plan, built as
// tests/unit/runPreflight.test.ts builds its own.
const PLAN_PATH = "docs/plans/foo.md";

function makePlan(): PhaxPlan {
  return {
    version: 1,
    run: {
      shortName: "foo",
      title: "Foo",
      branch: "phax/foo",
      requiredCommands: [],
      gateProfile: "standard",
    },
    phases: PHASE_IDS.map((id) => ({
      id,
      title: `Phase ${id}`,
      model: MODEL,
      effort: "medium",
      planMarkdownAnchor: anchorOf(id),
      plannedFilesToCreate: id === "phase-03" ? [ACCEPTANCE_FILE] : [],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
      commit: { subject: "feat: do thing", body: "Does the thing." },
    })),
  } as unknown as PhaxPlan;
}

function makeConfig(): ResolvedConfig {
  return {
    raw: {
      name: "test-project",
      state: { root: STATE_ROOT },
      beforeGate: [],
      gateProfiles: {
        standard: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "true", surface: "local", firing: "every-phase", output: "log" }],
        },
      },
    },
    stateRoot: STATE_ROOT,
    namespace: "test-project",
    repoRoot: "/repo",
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low",
    fileReconciliationMode: "report_only",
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
    acceptance: { command: "node scripts/acceptance-verdicts.mjs" },
  } as unknown as ResolvedConfig;
}

function makeInput(planMd: string): RunPreflightInput {
  return {
    plan: makePlan(),
    planMd,
    planPath: PLAN_PATH,
    config: makeConfig(),
    gateProfileId: "standard",
    finish: NO_FINISH,
    namespace: "test-project",
    allowSkillEdits: false,
    startIndex: 0,
    // A path the fake filesystem does not hold: the built-in routing table and catalog load.
    home: testHome("/fake-home/.phax"),
  };
}

describe("acceptance: the acceptance-phases run preflight", () => {
  // ac-header-old: the preflight reports exactly what lint's acceptance check reports.
  it("ac-header-old: the Oracle lines fail the run with Acceptance preflight failed", async () => {
    const fs = makeFakeFileSystem();
    const shell = makeFakeShell();
    const result = await Effect.runPromise(
      Effect.result(
        runPreflights(makeInput(acHeaderOldPlan())).pipe(
          Effect.provide(fs.layer),
          Effect.provide(shell.layer),
        ),
      ),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toMatchObject({ _tag: "AcceptancePreflightError" });
      expect(result.failure.message).toBe(
        [
          "Acceptance preflight failed: the plan has 2 error(s)",
          "  phase-03  **Oracle phase:** is no longer read: write **Acceptance phase:**",
          "  phase-03  **Oracle files:** is no longer read: write **Acceptance test files:**",
          `help: fix the plan, then check it with \`phax plans lint ${PLAN_PATH}\``,
        ].join("\n"),
      );
    }
  });
});
