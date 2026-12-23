import { Effect, Result, Layer } from "effect";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { verifiedSurfaces } from "../../src/domain/gate/verifiedSurfaces.js";
import type { GateAttribution } from "../../src/schemas/gateAttribution.js";
import { resetPhase, ResetPhaseError } from "../../src/app/resetPhase.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeShortName, type ClaudeSessionId, type RunId } from "../../src/domain/branded.js";
import {
  GateAttemptsExhaustedError,
  AcceptanceCommitMissingError,
  GateStepRefusedError,
  PhaseMadeNoPlannedChangesError,
} from "../../src/domain/errors.js";
import { exitCodeForError } from "../../src/cli/commands/runLayers.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeLock } from "../../src/infra/fakes/lock.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { Shell, type ShellRunOptions, type ShellRunResult } from "../../src/ports/shell.js";
import { unexpectedRunPipe } from "../../src/infra/fakes/shell.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import type { PhaxPlan } from "../../src/schemas/phaxPlan.js";
import { clearPlan } from "../helpers/clearPlan.js";
import { processOutput } from "../helpers/processOutput.js";
import { testHome } from "../helpers/testHome.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";

/** A time phax measured: phase-02 pins it under a fixed clock. */
const MEASURED_TIME = {
  kind: "measured",
  startedAt: expect.any(String),
  durationMs: expect.any(Number),
};
const NOT_RUN_TIME = { kind: "not-run" };

// Full runs of acme-billing's made-up refunds plans on a fake backend and fake
// git, over a real run folder. The oracles provider is a scripted fake: it
// records every request it reads, and answers as each test chooses.

const NAMESPACE = "acme-billing";
const SHORT_NAME = "refunds";
const BRANCH = "phax/refunds";
const ORACLES = "./oracles";
const ORACLE_FILES = ["tests/refunds.test.ts", "tests/prune.test.ts"];
const shortName = Result.getOrThrow(decodeShortName(SHORT_NAME));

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

const reportUrl = currentSchemaUrl("gate-report");
const passing = JSON.stringify({
  $schema: reportUrl,
  outcome: "checked",
  findings: [],
  review: [],
});
const unmarked = JSON.stringify({
  $schema: reportUrl,
  outcome: "checked",
  findings: [
    {
      id: "oracle-marker tests/refunds.test.ts",
      rule: "a discharged oracle file keeps no marker",
      location: { file: "tests/refunds.test.ts", lines: [3, 3] },
      message: "the refund test is still marked",
      related: [],
      guide: null,
    },
  ],
  review: [],
});
const REASON = "the oracle files are not test files";
const REMEDY = "list test files under **Acceptance test files:**";
const refused = JSON.stringify({
  $schema: reportUrl,
  outcome: "refused",
  reason: REASON,
  remedy: REMEDY,
});

interface Pair {
  readonly oracle: number;
  readonly discharging: number;
  /** The pair's oracle files; defaults to ORACLE_FILES. A second pair names its own. */
  readonly files?: readonly string[];
}

function id(n: number): string {
  return `phase-${String(n).padStart(2, "0")}`;
}

async function oracleRequests(h: { runPath: string }, phase: string): Promise<string[]> {
  return (await readdir(join(h.runPath, phase))).filter((f) =>
    f.endsWith(".acceptance-request.json"),
  );
}

function source(p: Pair): string {
  return p.files === undefined ? "src/refunds.ts" : `src/pair-${p.oracle}.ts`;
}

/** A plan of `count` phases; the pair's oracle phase creates the oracle files. */
function planOf(count: number, pairs: Pair | readonly Pair[] | null): PhaxPlan {
  const all = pairs === null ? [] : "oracle" in pairs ? [pairs] : pairs;
  const phases = Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    const asOracle = all.find((p) => p.oracle === n);
    const asDischarging = all.find((p) => p.discharging === n);
    return {
      id: id(n),
      title: `Step ${n}`,
      model: "claude-sonnet-4-6",
      effort: "low" as const,
      planMarkdownAnchor: `#${id(n)}`,
      plannedFilesToCreate:
        asOracle !== undefined
          ? [...(asOracle.files ?? ORACLE_FILES), source(asOracle)]
          : asDischarging !== undefined
            ? []
            : [`src/step-${n}.ts`],
      plannedFilesToEdit: asDischarging === undefined ? [] : [source(asDischarging)],
      optionalFilesToEdit: [],
      mode: "headless" as const,
      acceptance:
        asOracle === undefined
          ? null
          : { passedBy: id(asOracle.discharging), files: asOracle.files ?? ORACLE_FILES },
      testLines: [],
      commit: { subject: `feat: step ${n}`, body: "Made up." },
    };
  });
  const [first, ...rest] = phases;
  return {
    run: {
      shortName: SHORT_NAME,
      title: "Refunds",
      branch: BRANCH,
      requiredCommands: [],
      gateProfile: "full",
    },
    phases: [first!, ...rest],
  };
}

/** plan.md for `plan`, with the oracle lines in the oracle phase's header. */
function planMdOf(plan: PhaxPlan): string {
  const lines = [`# ${plan.run.title}`, "", "## Required commands", "", "- (none)", ""];
  for (const phase of plan.phases) {
    lines.push(`## ${phase.id} — ${phase.title} {${phase.planMarkdownAnchor}}`, "");
    lines.push(`**Recommended model:** ${phase.model}`, `**Recommended effort:** ${phase.effort}`);
    if (phase.acceptance !== null) {
      lines.push(
        `**Acceptance phase:** passed by ${phase.acceptance.passedBy}`,
        `**Acceptance test files:** ${phase.acceptance.files.map((f) => `\`${f}\``).join(", ")}`,
      );
    }
    lines.push("", `Carry out ${phase.id}'s made-up instructions.`, "");
  }
  return lines.join("\n");
}

function makeConfig(stateRoot: string, provider: boolean, publish: boolean): ResolvedConfig {
  return {
    raw: {
      name: NAMESPACE,
      state: { root: stateRoot },
      beforeGate: [],
      gateProfiles: {
        full: {
          protectedPaths: [],
          beforeGate: [],
          steps: [
            { command: "pnpm test", surface: "local", firing: "every-phase", output: "log" },
            { command: "pnpm lint", surface: "structural", firing: "every-phase", output: "log" },
          ],
        },
      },
    },
    stateRoot,
    namespace: NAMESPACE,
    repoRoot: stateRoot,
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low" as const,
    fileReconciliationMode: "report_only" as const,
    publish: resolvePublishConfig(publish ? { auto: true } : undefined),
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
    ...(provider ? { acceptance: { command: ORACLES } } : {}),
  };
}

/** A full commit name per phase and per commit made in its worktree. */
function tipOf(phase: string, generation: number): string {
  return `${"c".repeat(36)}${phase.slice(-2)}${String(generation).padStart(2, "0")}`;
}

interface ProviderCall {
  readonly cwd: string;
  readonly stdin: string;
  readonly request: Record<string, unknown>;
  /** Commits made in the gated phase's worktree when the provider ran. */
  readonly commitsBefore: number;
}

describe("acceptance phases in a run", () => {
  let stateRoot: string;

  beforeEach(async () => {
    stateRoot = await mkdtemp(join(tmpdir(), "phax-oracle-phases-"));
  });

  afterEach(async () => {
    await rm(stateRoot, { recursive: true, force: true });
  });

  function worktreeOf(phase: string): string {
    return join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT_NAME}`, phase);
  }

  async function setup(
    plan: PhaxPlan,
    opts: {
      provider?: boolean;
      answer?: (request: Record<string, unknown>) => string;
      /** Phases whose worktree is clean at the commit: they produce no changes. */
      noChanges?: readonly string[];
      /** Publish the run when it reaches review, as `publish.auto` does. */
      publish?: boolean;
    } = {},
  ) {
    for (const phase of plan.phases) {
      await mkdir(join(worktreeOf(phase.id), ".phax-context"), { recursive: true });
      await writeFile(
        join(worktreeOf(phase.id), ".phax-context", "phase-handoff.md"),
        HANDOFF_CONTENT,
      );
    }
    const config = makeConfig(stateRoot, opts.provider ?? true, opts.publish ?? false);
    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(true);
    // Each phase's worktree has changes to commit, then is clean for cleanup.
    for (const phase of plan.phases) {
      if (opts.noChanges?.includes(phase.id) === true) {
        fakeGit.impl.enqueueWorktreeIsClean(worktreeOf(phase.id), true);
      } else {
        fakeGit.impl.enqueueWorktreeIsClean(worktreeOf(phase.id), false, true);
      }
    }
    const fakeBackend = makeFakeBackend();
    for (let i = 0; i < 20; i++) {
      fakeBackend.impl.addRunResponse(session(`sess-${i}`));
      fakeBackend.impl.addResumeResponse(session(`sess-fix-${i}`));
    }

    const commitsIn = (cwd: string) =>
      fakeGit.impl.calls.filter((c) => c.method === "commit" && c.repo === cwd).length;
    // The phase's commit: reading its hash moves its branch, as a real commit would.
    fakeGit.impl.headCommit = (repo: string) => {
      fakeGit.impl.calls.push({ method: "headCommit", repo });
      const phase = basename(repo);
      const tip = tipOf(phase, commitsIn(repo));
      fakeGit.impl.setBranchRef(`${BRANCH}--${phase}`, tip);
      return Effect.succeed(tip);
    };
    const providerCalls: ProviderCall[] = [];
    const shellCalls: ShellRunOptions[] = [];
    // `failConfigured`: how many upcoming runs of the configured `pnpm test` step exit 1.
    const harness = { answer: opts.answer ?? (() => passing), failConfigured: 0 };
    const shell = Layer.succeed(Shell, {
      runPipe: unexpectedRunPipe,
      run: (options: ShellRunOptions) =>
        Effect.sync(() => {
          shellCalls.push(options);
          const command = options.command.join(" ");
          if (options.command[0] === ORACLES) {
            const stdin = options.stdin ?? "";
            const request = JSON.parse(stdin) as Record<string, unknown>;
            providerCalls.push({
              cwd: options.cwd,
              stdin,
              request,
              commitsBefore: commitsIn(options.cwd),
            });
            return ok(harness.answer(request));
          }
          if (command === "pnpm test" && harness.failConfigured > 0) {
            harness.failConfigured -= 1;
            return { exitCode: 1, stdout: "", stderr: "1 failed", stdoutEncoding: "utf8" as const };
          }
          return ok("");
        }),
    });

    const layer = Layer.mergeAll(
      fakeGit.layer,
      shell,
      fakeBackend.layer,
      makeFakeGitHub().layer,
      NodeFileSystemLayer,
      NoopSystemTelemetryLayer,
    );
    const planMd = planMdOf(plan);
    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMd, plan, config, RECORDED_RUN, undefined, true).pipe(
        Effect.provide(layer),
      ),
    );
    // Clears the plan from `startIndex`, then executes it: a refusal is the result's failure.
    const execute = (startIndex = 0, options: { readonly skipAcceptance?: boolean } = {}) =>
      Effect.runPromise(
        Effect.result(
          Effect.flatMap(
            clearPlan({
              plan,
              planMd,
              config,
              namespace: NAMESPACE,
              gateProfileId: "full",
              startIndex,
            }),
            (cleared) =>
              executePlan({
                phaxVersion: "0.0.0-test",
                output: processOutput,
                cleared,
                shortName,
                branch: plan.run.branch,
                namespace: NAMESPACE,
                config,
                home: testHome(config.stateRoot),
                runPath,
                runId: runId as RunId,
                securityMode: "secure",
                ...options,
              }).pipe(Effect.provide(layer)),
          ),
        ),
      );
    const reset = (phaseId: string) =>
      Effect.runPromise(
        Effect.result(
          resetPhase({
            namespace: NAMESPACE,
            shortName,
            phaseId,
            stateRoot,
            repoRoot: stateRoot,
          }).pipe(Effect.provide(layer), Effect.provide(makeFakeLock().layer)),
        ),
      );
    const readJson = async (...segments: string[]) =>
      JSON.parse(await readFile(join(runPath, ...segments), "utf8")) as Record<string, unknown>;
    /** Notes the phase's agent session, as the agent turn would, so resume can re-enter it. */
    const noteSession = async (phase: string) => {
      const status = await readJson(phase, "status.json");
      await writeFile(
        join(runPath, phase, "status.json"),
        JSON.stringify({ ...status, claudeSessionId: "sess-0" }),
      );
    };
    /** The fix prompts sent so far; the handoff turns resume the session too. */
    const fixPrompts = () =>
      fakeBackend.impl.resumeCalls
        .map((c) => c.prompt)
        .filter((prompt) => !prompt.startsWith("# Phase handoff"));
    return {
      runPath,
      execute,
      fixPrompts,
      reset,
      readJson,
      noteSession,
      providerCalls,
      shellCalls,
      harness,
      fakeGit,
      fakeBackend,
    };
  }

  it("asks for an authored verdict at the oracle phase and a discharged one at its discharger", async () => {
    const plan = planOf(3, { oracle: 2, discharging: 3 });
    const h = await setup(plan);
    h.fakeGit.impl.enqueueDiffNameStatus(worktreeOf("phase-03"), [
      { status: "modified", path: "src/refunds.ts" },
      { status: "modified", path: "tests/refunds.test.ts" },
      { status: "modified", path: "tests/prune.test.ts" },
    ]);

    const result = await h.execute();

    expect(Result.isSuccess(result)).toBe(true);
    expect(h.providerCalls.map((c) => c.cwd)).toEqual([
      worktreeOf("phase-02"),
      worktreeOf("phase-03"),
    ]);
    const [authored, discharged] = h.providerCalls;

    // The authored request: phase-02's base is phase-01's full commit.
    const phase01 = await h.readJson("phase-01", "status.json");
    const phase02 = await h.readJson("phase-02", "status.json");
    expect(phase02["base"]).toBe(phase01["commitHash"]);
    expect(authored!.request).toEqual({
      $schema: expect.stringMatching(/\/schemas\/acceptance-request\/0\.33\.0\.json$/),
      verdict: "authored",
      phase: "phase-02",
      acceptancePhase: "phase-02",
      base: phase01["commitHash"],
      files: ORACLE_FILES,
    });
    expect(authored!.commitsBefore).toBe(0);
    expect(
      await readFile(
        join(h.runPath, "phase-02", "checks-attempt-01.acceptance-request.json"),
        "utf8",
      ),
    ).toBe(authored!.stdin);

    // The discharged request names the tip of phase-02's branch.
    const phase02Tip = await Effect.runPromise(
      h.fakeGit.impl.resolveRef(stateRoot, `${BRANCH}--phase-02`),
    );
    expect(phase02["commitHash"]).toBe(phase02Tip);
    expect(discharged!.request).toEqual({
      $schema: expect.stringMatching(/\/schemas\/acceptance-request\/0\.33\.0\.json$/),
      verdict: "passed",
      phase: "phase-03",
      acceptancePhase: "phase-02",
      base: phase02["base"],
      acceptanceCommit: phase02Tip,
      files: ORACLE_FILES,
    });

    // Recorded last, under the oracle surface.
    expect((await h.readJson("phase-02", "gate-attribution.json"))["steps"]).toEqual([
      { command: "pnpm test", surface: "local", result: "pass", time: MEASURED_TIME },
      { command: "pnpm lint", surface: "structural", result: "pass", time: MEASURED_TIME },
      { command: ORACLES, surface: "acceptance", result: "pass", time: MEASURED_TIME },
    ]);

    // Marker removal in the oracle files is never an unplanned edit.
    const reconciliation = await h.readJson("phase-03", "file-reconciliation.json");
    expect(reconciliation["unplannedEdited"]).toEqual([]);
    expect(reconciliation["editedAsPlanned"]).toEqual(["src/refunds.ts"]);
    expect(reconciliation["optionalTouched"]).toEqual(expect.arrayContaining(ORACLE_FILES));
  });

  // ac-request-authored: the acceptance phase's gate request.
  it("sends the acceptance phase an authored request with no acceptanceCommit", async () => {
    const plan = planOf(3, { oracle: 2, discharging: 3 });
    const h = await setup(plan);
    h.fakeGit.impl.enqueueDiffNameStatus(worktreeOf("phase-03"), [
      { status: "modified", path: "src/refunds.ts" },
      { status: "modified", path: "tests/refunds.test.ts" },
      { status: "modified", path: "tests/prune.test.ts" },
    ]);

    expect(Result.isSuccess(await h.execute())).toBe(true);

    const [authored] = h.providerCalls;
    expect(Object.keys(authored!.request).toSorted()).toEqual(
      ["$schema", "acceptancePhase", "base", "files", "phase", "verdict"].toSorted(),
    );
    expect(authored!.request["verdict"]).toBe("authored");
    expect(authored!.request["phase"]).toBe("phase-02");
    expect(authored!.request["acceptancePhase"]).toBe("phase-02");
    expect(authored!.request).not.toHaveProperty("acceptanceCommit");
    expect(authored!.request["$schema"]).toBe(
      "https://docs.phax.run/schemas/acceptance-request/0.33.0.json",
    );
  });

  // ac-provider: the provider configured under `acceptance` judges the passing phase.
  it("sends the passing phase a passed request, saves it, and attributes the step to acceptance", async () => {
    const plan = planOf(3, { oracle: 2, discharging: 3 });
    const h = await setup(plan);
    h.fakeGit.impl.enqueueDiffNameStatus(worktreeOf("phase-03"), [
      { status: "modified", path: "src/refunds.ts" },
      { status: "modified", path: "tests/refunds.test.ts" },
      { status: "modified", path: "tests/prune.test.ts" },
    ]);

    expect(Result.isSuccess(await h.execute())).toBe(true);

    const passed = h.providerCalls[1]!;
    expect(passed.request["$schema"]).toBe(
      "https://docs.phax.run/schemas/acceptance-request/0.33.0.json",
    );
    expect(passed.request["verdict"]).toBe("passed");
    expect(passed.request["acceptancePhase"]).toBe("phase-02");
    expect(typeof passed.request["acceptanceCommit"]).toBe("string");
    expect(
      await readFile(
        join(h.runPath, "phase-03", "checks-attempt-01.acceptance-request.json"),
        "utf8",
      ),
    ).toBe(passed.stdin);
    expect((await h.readJson("phase-03", "gate-attribution.json"))["steps"]).toContainEqual({
      command: ORACLES,
      surface: "acceptance",
      result: "pass",
      time: MEASURED_TIME,
    });
  });

  it("lists oracle among the PR body's verified surfaces once the pair passed", async () => {
    const h = await setup(planOf(3, { oracle: 2, discharging: 3 }), { publish: true });
    h.fakeGit.impl.addExistingRemote("origin");

    const result = await h.execute();

    expect(Result.isSuccess(result)).toBe(true);
    const body = await readFile(join(h.runPath, "pr-body.md"), "utf8");
    expect(body).toContain("**Verified surfaces** acceptance, local, structural");
  });

  it("calls the provider at the pair's two phases only", async () => {
    const h = await setup(planOf(5, { oracle: 2, discharging: 4 }));

    const result = await h.execute();

    expect(Result.isSuccess(result)).toBe(true);
    expect(h.providerCalls.map((c) => basename(c.cwd))).toEqual(["phase-02", "phase-04"]);
    for (const phase of ["phase-01", "phase-03", "phase-05"]) {
      const steps = (await h.readJson(phase, "gate-attribution.json"))["steps"] as {
        surface: string;
      }[];
      expect(steps.map((s) => s.surface)).toEqual(["local", "structural"]);
    }
  });

  it("pauses on a refusal, and resume runs that gate again", async () => {
    const h = await setup(planOf(3, { oracle: 2, discharging: 3 }), { answer: () => refused });

    const result = await h.execute();

    if (Result.isSuccess(result)) throw new Error("expected the run to stop");
    expect(result.failure).toBeInstanceOf(GateStepRefusedError);
    expect(result.failure).toMatchObject({
      command: ORACLES,
      reason: REASON,
      remedy: REMEDY,
      failedStep: "acceptance",
    });
    expect(h.fixPrompts()).toEqual([]);
    expect(await h.readJson("phase-02", "status.json")).toMatchObject({ state: "gates_exhausted" });
    const instructions = await readFile(join(h.runPath, "resume-instructions.md"), "utf8");
    expect(instructions).toContain(REASON);
    expect(instructions).toContain(REMEDY);
    expect(instructions).toContain("phax resume refunds --yes --skip-acceptance");
    expect(instructions).toContain("the phase's configured gate still runs");

    h.harness.answer = () => passing;
    await h.noteSession("phase-02");
    const resumed = await h.execute(1);

    expect(Result.isSuccess(resumed)).toBe(true);
    expect(h.providerCalls.map((c) => basename(c.cwd))).toEqual([
      "phase-02",
      "phase-02",
      "phase-03",
    ]);
    expect(
      existsSync(join(h.runPath, "phase-02", "checks-attempt-02.acceptance-request.json")),
    ).toBe(true);
  });

  it("exhausts an always-finding discharge, resumes with the same commit, and never resets the committed oracle phase", async () => {
    const h = await setup(planOf(3, { oracle: 2, discharging: 3 }), {
      answer: (request) => (request["verdict"] === "passed" ? unmarked : passing),
    });

    const result = await h.execute();

    if (Result.isSuccess(result)) throw new Error("expected the run to stop");
    expect(result.failure).toBeInstanceOf(GateAttemptsExhaustedError);
    expect(result.failure).toMatchObject({ failure: { failedStep: "acceptance" } });
    expect(await h.readJson("phase-03", "status.json")).toMatchObject({ state: "gates_exhausted" });
    const instructions = await readFile(join(h.runPath, "resume-instructions.md"), "utf8");
    expect(instructions).toContain("the acceptance step failed after exhausting all fix attempts");
    expect(instructions).toContain("phax resume refunds --yes");
    expect(instructions).toContain("--skip-acceptance");
    expect(instructions).toContain("the phase's configured gate still runs");
    const phase02 = await h.readJson("phase-02", "status.json");
    const discharges = () => h.providerCalls.filter((c) => c.request["verdict"] === "passed");
    expect(discharges()).toHaveLength(2);
    expect(h.fixPrompts()[0]).toContain("found: the refund test is still marked");

    await h.noteSession("phase-03");
    const resumed = await h.execute(2);

    expect(Result.isFailure(resumed) && resumed.failure instanceof GateAttemptsExhaustedError).toBe(
      true,
    );
    expect(new Set(discharges().map((c) => c.request["acceptanceCommit"]))).toEqual(
      new Set([phase02["commitHash"]]),
    );

    // The committed oracle phase is not reset, before or after its discharge.
    const statusBefore = await readFile(join(h.runPath, "phase-02", "status.json"), "utf8");
    const refusedReset = await h.reset("phase-02");
    if (Result.isSuccess(refusedReset)) throw new Error("expected the reset to be refused");
    expect(refusedReset.failure).toBeInstanceOf(ResetPhaseError);
    expect(refusedReset.failure).toMatchObject({ reason: "phase_blocked_by_passing" });
    expect(refusedReset.failure.message).toBe(
      [
        "`phase-02` of run `refunds` cannot be reset",
        "  its passing phase `phase-03` is gates_exhausted, and a committed acceptance phase is not reset",
        "help: to correct the acceptance test, edit it in `phase-03` with `phax enter-phase refunds phase-03`, then run `phax resume refunds --yes --skip-acceptance`, which still runs the configured gate",
      ].join("\n"),
    );
    expect(await readFile(join(h.runPath, "phase-02", "status.json"), "utf8")).toBe(statusBefore);

    expect(Result.isSuccess(await h.reset("phase-03"))).toBe(true);
    const afterDischargeReset = await h.reset("phase-02");
    if (Result.isSuccess(afterDischargeReset)) throw new Error("expected the reset to be refused");
    expect(afterDischargeReset.failure).toMatchObject({ reason: "not_resettable" });
    expect(await readFile(join(h.runPath, "phase-02", "status.json"), "utf8")).toBe(statusBefore);
    h.harness.answer = () => passing;
    const rerun = await h.execute(2);

    expect(Result.isSuccess(rerun)).toBe(true);
    expect(discharges().at(-1)?.request["acceptanceCommit"]).toBe(phase02["commitHash"]);
  });

  describe("a skipped oracle step", () => {
    async function exhaustDischarge(publish: boolean) {
      const h = await setup(planOf(3, { oracle: 2, discharging: 3 }), {
        publish,
        answer: (request) => (request["verdict"] === "passed" ? unmarked : passing),
      });
      if (publish) h.fakeGit.impl.addExistingRemote("origin");
      const first = await h.execute();
      if (Result.isSuccess(first)) throw new Error("expected the run to stop");
      expect(first.failure).toBeInstanceOf(GateAttemptsExhaustedError);
      await h.noteSession("phase-03");
      return h;
    }

    it("discharges a wrong oracle without a provider call, and never counts it as verified", async () => {
      const h = await exhaustDischarge(true);

      // Without the skip, the provider is asked again for the same commit.
      const callsBefore = h.providerCalls.length;
      const again = await h.execute(2);
      expect(Result.isFailure(again) && again.failure instanceof GateAttemptsExhaustedError).toBe(
        true,
      );
      expect(h.providerCalls).toHaveLength(callsBefore + 2);
      expect(h.providerCalls.at(-1)?.request["verdict"]).toBe("passed");
      await h.noteSession("phase-03");

      const callsBeforeSkip = h.providerCalls.length;
      const requestsBeforeSkip = await oracleRequests(h, "phase-03");
      const resumed = await h.execute(2, { skipAcceptance: true });

      expect(Result.isSuccess(resumed)).toBe(true);
      expect(h.providerCalls).toHaveLength(callsBeforeSkip);
      expect(await oracleRequests(h, "phase-03")).toEqual(requestsBeforeSkip);
      // phase-03 is the final phase: committed, then kept open for review.
      expect(await h.readJson("phase-03", "status.json")).toMatchObject({ state: "review_open" });
      const attribution = await h.readJson("phase-03", "gate-attribution.json");
      const steps = attribution["steps"] as GateAttribution["steps"];
      expect(steps.at(-1)).toEqual({
        command: ORACLES,
        surface: "acceptance",
        result: "skipped",
        time: NOT_RUN_TIME,
      });
      expect(verifiedSurfaces({ phase: "phase-03", steps } as GateAttribution)).toEqual([
        "local",
        "structural",
      ]);
      const body = await readFile(join(h.runPath, "pr-body.md"), "utf8");
      expect(body).toContain("**Verified surfaces** local, structural");
    });

    it("still runs the configured gate and its fix loop", async () => {
      const h = await exhaustDischarge(false);
      const callsBefore = h.providerCalls.length;
      const fixesBefore = h.fixPrompts().length;
      h.harness.failConfigured = 1;

      const resumed = await h.execute(2, { skipAcceptance: true });

      expect(Result.isSuccess(resumed)).toBe(true);
      expect(h.fixPrompts()).toHaveLength(fixesBefore + 1);
      expect(h.providerCalls).toHaveLength(callsBefore);
      expect(await h.readJson("phase-03", "status.json")).toMatchObject({ state: "review_open" });
      const steps = (await h.readJson("phase-03", "gate-attribution.json"))["steps"];
      expect(steps).toEqual([
        { command: "pnpm test", surface: "local", result: "pass", time: MEASURED_TIME },
        { command: "pnpm lint", surface: "structural", result: "pass", time: MEASURED_TIME },
        { command: ORACLES, surface: "acceptance", result: "skipped", time: NOT_RUN_TIME },
      ]);
    });

    it("skips the authored verdict at the oracle phase, and the discharge is still judged against its commit", async () => {
      const h = await setup(planOf(3, { oracle: 2, discharging: 3 }), {
        answer: (request) => (request["verdict"] === "authored" ? unmarked : passing),
      });
      const first = await h.execute();
      if (Result.isSuccess(first)) throw new Error("expected the run to stop");
      expect(first.failure).toBeInstanceOf(GateAttemptsExhaustedError);
      await h.noteSession("phase-02");
      const callsBefore = h.providerCalls.length;

      const resumed = await h.execute(1, { skipAcceptance: true });

      expect(Result.isSuccess(resumed)).toBe(true);
      const steps = (await h.readJson("phase-02", "gate-attribution.json"))["steps"];
      expect((steps as GateAttribution["steps"]).at(-1)).toEqual({
        command: ORACLES,
        surface: "acceptance",
        result: "skipped",
        time: NOT_RUN_TIME,
      });
      const phase02 = await h.readJson("phase-02", "status.json");
      const later = h.providerCalls.slice(callsBefore);
      expect(later.map((c) => [basename(c.cwd), c.request["verdict"]])).toEqual([
        ["phase-03", "passed"],
      ]);
      expect(later[0]?.request["acceptanceCommit"]).toBe(phase02["commitHash"]);
    });

    it("reaches no later phase", async () => {
      const second = { oracle: 3, discharging: 4, files: ["tests/prune.test.ts"] };
      const h = await setup(planOf(4, [{ oracle: 1, discharging: 2 }, second]), {
        answer: (request) =>
          request["verdict"] === "passed" && request["phase"] === "phase-02" ? unmarked : passing,
      });
      const first = await h.execute();
      if (Result.isSuccess(first)) throw new Error("expected the run to stop");
      expect(first.failure).toBeInstanceOf(GateAttemptsExhaustedError);
      h.harness.answer = () => passing;
      await h.noteSession("phase-02");
      const callsBefore = h.providerCalls.length;

      const resumed = await h.execute(1, { skipAcceptance: true });

      expect(Result.isSuccess(resumed)).toBe(true);
      expect(h.providerCalls.slice(callsBefore).map((c) => basename(c.cwd))).toEqual([
        "phase-03",
        "phase-04",
      ]);
      expect(h.providerCalls.slice(callsBefore).map((c) => c.request["verdict"])).toEqual([
        "authored",
        "passed",
      ]);
    });
  });

  it("refuses the discharge of a skipped oracle phase before its agent runs, naming the remedy", async () => {
    const h = await setup(planOf(3, { oracle: 2, discharging: 3 }), { noChanges: ["phase-02"] });

    const first = await h.execute();

    // An oracle phase always plans its test files, so a clean one now fails the
    // run. A skipped oracle phase is what an earlier phax left: seed it so.
    if (Result.isSuccess(first)) throw new Error("expected the run to fail");
    expect(first.failure).toBeInstanceOf(PhaseMadeNoPlannedChangesError);
    await writeFile(
      join(h.runPath, "phase-02", "status.json"),
      JSON.stringify({ ...(await h.readJson("phase-02", "status.json")), state: "skipped" }),
    );
    await writeFile(
      join(h.runPath, "run-status.json"),
      JSON.stringify({
        ...(await h.readJson("run-status.json")),
        state: "interrupted",
        stoppedReason: "no_changes",
      }),
    );
    const phase02 = await h.readJson("phase-02", "status.json");
    expect(phase02).toMatchObject({ state: "skipped" });
    expect(phase02["commitHash"]).toBeUndefined();
    const agentRuns = h.fakeBackend.impl.runCalls.length;
    const runStatusBefore = await readFile(join(h.runPath, "run-status.json"), "utf8");

    const resumed = await h.execute(2);

    if (Result.isSuccess(resumed)) throw new Error("expected the discharge to be refused");
    expect(resumed.failure).toBeInstanceOf(AcceptanceCommitMissingError);
    expect(resumed.failure).toMatchObject({
      acceptancePhase: "phase-02",
      passingPhase: "phase-03",
    });
    expect(resumed.failure.message).toBe(
      [
        `Cannot run passing phase "phase-03" of run "refunds": its acceptance phase "phase-02" is skipped and noted no commit, so there are no acceptance tests to pass.`,
        "No resume gives a skipped acceptance phase a commit: archive the run (phax archive refunds --force) and run a corrected plan whose acceptance phase writes its acceptance tests.",
      ].join("\n"),
    );
    expect(exitCodeForError(resumed.failure)).toBe(11);
    // Nothing of phase-03 ran: no agent turn, no gate, no oracle request.
    expect(h.fakeBackend.impl.runCalls.length).toBe(agentRuns);
    expect(h.providerCalls.map((c) => c.request["verdict"])).toEqual(["authored"]);
    expect(existsSync(join(h.runPath, "phase-03", "checks-attempt-01.log"))).toBe(false);
    // Refused before the resume moved anything: the run is left as it was, paused.
    expect(await readFile(join(h.runPath, "run-status.json"), "utf8")).toBe(runStatusBefore);
    expect(await h.readJson("run-status.json")).toMatchObject({ state: "interrupted" });
  });

  it.each([
    ["with a provider configured", true],
    ["without a provider", false],
  ])("runs a plan with no oracle phase unchanged %s", async (_label, provider) => {
    const h = await setup(planOf(2, null), { provider });

    const result = await h.execute();

    expect(Result.isSuccess(result)).toBe(true);
    expect(h.providerCalls).toEqual([]);
    expect(h.shellCalls.some((c) => c.command[0] === ORACLES)).toBe(false);
    for (const phase of ["phase-01", "phase-02"]) {
      expect((await h.readJson(phase, "gate-attribution.json"))["steps"]).toEqual([
        { command: "pnpm test", surface: "local", result: "pass", time: MEASURED_TIME },
        { command: "pnpm lint", surface: "structural", result: "pass", time: MEASURED_TIME },
      ]);
      expect(existsSync(join(h.runPath, phase, "checks-attempt-01.acceptance-request.json"))).toBe(
        false,
      );
    }
  });
});

function session(sessionId: string) {
  return { sessionId: sessionId as ClaudeSessionId, outputPath: "", finalText: "" };
}

function ok(stdout: string): ShellRunResult {
  return { exitCode: 0, stdout, stderr: "", stdoutEncoding: "utf8" };
}
