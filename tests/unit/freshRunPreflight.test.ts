/**
 * The fresh-run clearance, called as another client would, without the CLI: the plan checks
 * `phax run` used to make inline (staleness, short name, declared gate profile) refuse with the
 * sentences `phax run` prints and the exits it exits with, and no clearance comes back. Fake
 * filesystem, git and shell; the home comes from the real checkPhaxHome (testHome), over a path
 * only the fake filesystem knows.
 */
import { Effect, Result } from "effect";
import { describe, expect, it } from "vitest";
import { freshRunPreflight, type FreshRunPreflightInput } from "../../src/app/runPreflight.js";
import { exitCodeForError } from "../../src/cli/commands/runLayers.js";
import {
  GateProfileUndefinedError,
  InvalidShortNameError,
  PlanStaleError,
  ShortNameMismatchError,
} from "../../src/domain/errors.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { decodePhaxConfigFile } from "../../src/schemas/phaxConfigFormat.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import type { PhaxPlan } from "../../src/schemas/phaxPlan.js";
import { NO_FINISH } from "../helpers/clearPlan.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { testHome } from "../helpers/testHome.js";

const NAMESPACE = "acme";
const STALE_PLAN = "docs/plans/2612011200-foo-plan.md";

function makePlan(run: { shortName?: string; gateProfile?: string } = {}): PhaxPlan {
  const shortName = run.shortName ?? "foo";
  return {
    run: {
      shortName,
      title: "Foo",
      branch: `phax/${shortName}`,
      requiredCommands: [],
      gateProfile: run.gateProfile ?? "standard",
    },
    phases: [
      {
        id: "phase-01",
        title: "Step 01",
        model: "claude-opus-5-5",
        effort: "medium",
        planMarkdownAnchor: "#phase-01",
        plannedFilesToCreate: ["src/step-01.ts"],
        plannedFilesToEdit: [],
        optionalFilesToEdit: [],
        mode: "headless",
        acceptance: null,
        testLines: [],
        commit: { subject: "feat: step 01", body: "Adds step 01." },
      },
    ],
  };
}

function makeConfig(): ResolvedConfig {
  return {
    raw: Result.getOrThrow(
      decodePhaxConfigFile({
        $schema: currentSchemaUrl("phax-config"),
        name: NAMESPACE,
        state: { root: "/state" },
        beforeGate: [],
        gateProfiles: {
          standard: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "true", surface: "local", firing: "every-phase", output: "log" }],
          },
        },
      }),
    ),
    stateRoot: "/state",
    namespace: NAMESPACE,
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
      profile: "secure",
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

/** A fresh run of a loose plan.md, with no short-name argument; `overrides` change it. */
function makeInput(overrides: Partial<FreshRunPreflightInput> = {}): FreshRunPreflightInput {
  const plan = overrides.plan ?? makePlan();
  return {
    plan,
    planMd: planMdFor(plan),
    planPath: "plan.md",
    config: makeConfig(),
    planLink: { kind: "loose" },
    planRepoRelPath: "plan.md",
    shortNameArg: undefined,
    stalenessFileSystem: makeFakeFileSystem().layer,
    namespace: NAMESPACE,
    allowSkillEdits: false,
    allowDirty: false,
    untrackedInput: null,
    hold: { kind: "none" },
    home: testHome("/fake-home/.phax"),
    finish: NO_FINISH,
    ...overrides,
  };
}

async function clear(input: FreshRunPreflightInput) {
  return Effect.runPromise(
    Effect.result(
      freshRunPreflight(input).pipe(
        Effect.provide(makeFakeFileSystem().layer),
        Effect.provide(makeFakeGit().layer),
        Effect.provide(makeFakeShell().layer),
      ),
    ),
  );
}

describe("freshRunPreflight — the plan checks, without the CLI", () => {
  it("refuses a stale repo-tracked plan with phax run's sentence and exit 12, and returns no proof", async () => {
    // Under docs/plans/ with no approval record in the staleness filesystem.
    const result = await clear(makeInput({ planRepoRelPath: STALE_PLAN }));

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isSuccess(result)) return;
    expect(result.failure).toBeInstanceOf(PlanStaleError);
    expect(result.failure.message).toBe(
      [
        `\`${STALE_PLAN}\` is stale: no approval record exists for this plan`,
        `help: re-approve it with \`phax artifact approve ${STALE_PLAN} --by operator\``,
      ].join("\n"),
    );
    expect(exitCodeForError(result.failure)).toBe(12);
  });

  it("refuses a short-name argument the plan does not name with phax run's sentence and exit 2", async () => {
    const result = await clear(makeInput({ shortNameArg: "bar" }));

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isSuccess(result)) return;
    expect(result.failure).toBeInstanceOf(ShortNameMismatchError);
    expect(result.failure.message).toBe(
      "the short name `bar` does not match the plan's short name `foo`\nhelp: give `foo` as the short name",
    );
    expect(exitCodeForError(result.failure)).toBe(2);
  });

  it("refuses an invalid plan short name with phax run's sentence and exit 2", async () => {
    const result = await clear(makeInput({ plan: makePlan({ shortName: "Not A Slug" }) }));

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isSuccess(result)) return;
    expect(result.failure).toBeInstanceOf(InvalidShortNameError);
    expect(result.failure.message).toBe(
      [
        "the plan's short name `Not A Slug` is not a run name",
        "  a short name matches `^[a-z][a-z0-9-]*$` and has 1 to 64 characters",
        "help: give the plan a short name that matches",
      ].join("\n"),
    );
    expect(exitCodeForError(result.failure)).toBe(2);
  });

  it("refuses a declared gate profile phax.json does not define with phax run's sentence and exit 2", async () => {
    const result = await clear(makeInput({ plan: makePlan({ gateProfile: "nightly" }) }));

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isSuccess(result)) return;
    expect(result.failure).toBeInstanceOf(GateProfileUndefinedError);
    expect(result.failure.message).toBe(
      'gate profile "nightly" is not defined in phax.json (defined: standard)',
    );
    expect(exitCodeForError(result.failure)).toBe(2);
  });

  it("a plan that passes every step is cleared from phase 0, with its hold and short name", async () => {
    const result = await clear(makeInput());

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result)) return;
    const clearance = result.success;
    expect(clearance.cleared.startIndex).toBe(0);
    expect(clearance.cleared.gateProfileId).toBe("standard");
    expect(clearance.hold).toEqual({ selection: "none" });
    expect(clearance.shortName).toBe("foo");
  });
});
