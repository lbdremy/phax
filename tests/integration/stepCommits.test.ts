import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect, Layer, Result } from "effect";
import { describe, expect, it, onTestFinished } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { loadConfig } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { previewResetPhase, resetPhase } from "../../src/app/resetPhase.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import {
  decodeClaudeSessionId,
  decodeShortName,
  type ShortName,
} from "../../src/domain/branded.js";
import { AgentInvocationError, AwaitingReviewStopError } from "../../src/domain/errors.js";
import { fillHandoffDraftIn } from "../../src/infra/fakes/backend.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeLock } from "../../src/infra/fakes/lock.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { persistSessionId } from "../../src/infra/providers/sessionWriter.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { Backend, type AgentRunOptions, type BackendOps } from "../../src/ports/backend.js";
import { Git, GitError } from "../../src/ports/git.js";
import type { OutputPort } from "../../src/ports/output.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import type { ResolvedConfig } from "../../src/schemas/phaxConfig.js";
import type { PhaxPlan, PhaxPlanPhase } from "../../src/schemas/phaxPlan.js";
import {
  BASE_FILES,
  HANDOFF,
  fieldAt,
  runBeforeGateCase,
  type BeforeGateStepEntry,
} from "../helpers/beforeGateRun.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { inspectResumeOnDisk } from "../helpers/inspectResume.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { providerStoreRootsUnder } from "../helpers/providerStoreRoots.js";
import { expectRecordedHandoff } from "../helpers/recordedHandoff.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { checkedHome, testHome } from "../helpers/testHome.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";

// A protected writer's changes land in a step commit of their own after the
// phase commit (spec gate-tolerances §5.28 to §5.34). The made-up project
// formats with `fmt` (a plain global step) and prunes its debt baseline with
// `prune-debt` (the standard profile's protected writer, which also rewrites
// src/totals.ts). One-pass cases run through the before-gate harness; the
// cases that pause and resume, or reset a held phase, drive executePlan over
// a two-phase run that holds phase-01, with a scripted agent and the real git,
// shell and file system.

const FMT: BeforeGateStepEntry = { id: "fmt", command: "node tools/fmt.mjs" };
const PRUNE_DEBT: BeforeGateStepEntry = {
  id: "prune-debt",
  command: "node tools/prune-debt.mjs",
  protectedWrites: ["debt-baseline.json"],
  runsFrom: ["tools/prune-debt.mjs"],
};
const GATE = "node tools/gate.mjs";

const UNFORMATTED = "export   const total =   42 ;\n";
const FORMATTED = "export const total = 42;\n";
const PRUNED_TOTALS = "export const total = 42; // debt paid\n";
const PRUNED_DEBT = '{"debt":["src/legacy.ts"]}\n';

const PHASE_SUBJECT = "feat(totals): print order totals";
const STEP_SUBJECT = "chore(phax): prune-debt after phase-01";

/** The phase turn: the agent's change and its handoff. */
const PHASE_TURN = {
  files: { "src/totals.ts": UNFORMATTED, ".phax-context/phase-handoff.md": HANDOFF },
};

const gitIn = (cwd: string, ...args: string[]): string =>
  boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd });

/** The last paragraph of a commit body: its trailers. */
const trailersOf = (body: string): string =>
  body
    .trim()
    .split(/\n\s*\n/)
    .at(-1) ?? "";

describe("the phase commit and the step commit (§5.28, §5.29)", () => {
  it(
    "commits the tree before prune-debt as the phase commit, then prune-debt's changes alone, ending with its trailer",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [FMT],
        profileBeforeGate: [PRUNE_DEBT],
        gate: [GATE],
        scripts: {
          "tools/fmt.mjs": { logs: "fmt", writes: { "src/totals.ts": FORMATTED } },
          "tools/prune-debt.mjs": {
            logs: "prune-debt",
            writes: { "debt-baseline.json": PRUNED_DEBT, "src/totals.ts": PRUNED_TOTALS },
          },
          "tools/gate.mjs": { logs: "gate" },
        },
        turns: [PHASE_TURN],
      });

      expect(Result.isSuccess(outcome.result)).toBe(true);
      const git = (...args: string[]) => gitIn(outcome.worktree, ...args);
      expect(outcome.runLog.map((entry) => entry.subject)).toEqual([
        STEP_SUBJECT,
        PHASE_SUBJECT,
        "chore: start",
      ]);

      // The phase commit: src/totals.ts as fmt left it, no debt-baseline.json change.
      expect(git("show", "HEAD~1:src/totals.ts")).toBe(FORMATTED);
      expect(git("show", "HEAD~1:debt-baseline.json")).toBe(BASE_FILES["debt-baseline.json"]);
      expect(git("diff", "--name-only", "HEAD~2", "HEAD~1")).toBe("src/totals.ts\n");
      // The step commit: prune-debt's changes only.
      expect(git("diff", "--name-only", "HEAD~1", "HEAD")).toBe(
        "debt-baseline.json\nsrc/totals.ts\n",
      );
      expect(git("show", "HEAD:debt-baseline.json")).toBe(PRUNED_DEBT);
      expect(git("show", "HEAD:src/totals.ts")).toBe(PRUNED_TOTALS);

      const [step, phase] = outcome.runLog;
      expect(step?.body.split("\n")[0]).toBe(
        "Files written by the before-gate step prune-debt: debt-baseline.json, src/totals.ts",
      );
      const stepTrailers = trailersOf(step?.body ?? "").split("\n");
      expect(stepTrailers.map((line) => line.split(":")[0])).toEqual([
        "Run-Id",
        "Short-Name",
        "Phase-Title",
        "Phax-Before-Gate",
        "Gate-Log",
      ]);
      expect(stepTrailers).toContain("Phax-Before-Gate: prune-debt");
      expect(trailersOf(phase?.body ?? "")).toMatch(/^Phase-Id: phase-01$/m);

      // The status, the patch and the worktree name the phase commit; nothing is left over.
      const phaseCommit = git("rev-parse", "HEAD~1").trim();
      expect(outcome.phaseStatus).toMatchObject({ commitHash: phaseCommit });
      const patch = readFileSync(join(outcome.phaseFolder, "diff.patch"), "utf8");
      expect(patch).toContain("src/totals.ts");
      expect(patch).not.toContain("debt-baseline.json");
      expect(git("status", "--porcelain")).toBe("");
    },
  );

  it(
    "leaves the phase commit only when prune-debt changes nothing",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [FMT],
        profileBeforeGate: [PRUNE_DEBT],
        gate: [GATE],
        scripts: {
          "tools/fmt.mjs": { logs: "fmt", writes: { "src/totals.ts": FORMATTED } },
          "tools/prune-debt.mjs": { logs: "prune-debt" },
          "tools/gate.mjs": { logs: "gate" },
        },
        turns: [PHASE_TURN],
      });

      expect(Result.isSuccess(outcome.result)).toBe(true);
      expect(outcome.stepLog).toEqual(["fmt", "prune-debt", "gate"]);
      expect(outcome.runLog.map((entry) => entry.subject)).toEqual([PHASE_SUBJECT, "chore: start"]);
      expect(gitIn(outcome.worktree, "status", "--porcelain")).toBe("");
    },
  );
});

describe("the handoff check after a step commit (§5.33)", () => {
  it(
    "judges against the last commit and does not report debt-baseline.json",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [],
        profileBeforeGate: [PRUNE_DEBT],
        gate: [GATE],
        scripts: {
          "tools/prune-debt.mjs": {
            logs: "prune-debt",
            writes: { "debt-baseline.json": PRUNED_DEBT },
          },
          "tools/gate.mjs": { logs: "gate" },
        },
        turns: [PHASE_TURN, {}],
      });

      // Against the phase commit, debt-baseline.json would differ and pause the handoff.
      expect(Result.isSuccess(outcome.result)).toBe(true);
      expect(outcome.phaseStatus).not.toMatchObject({ state: "handoff_failed" });
      expectRecordedHandoff(outcome.phaseFolder, HANDOFF);
      expect(outcome.output.join("\n")).not.toContain("debt-baseline.json");
      expect(outcome.runLog.map((entry) => entry.subject)).toEqual([
        STEP_SUBJECT,
        PHASE_SUBJECT,
        "chore: start",
      ]);
    },
  );
});

// ── A held two-phase run, paused and resumed ───────────────────────────────

const NAMESPACE = "example";
const SHORT = "totals";
const SESSION = Result.getOrThrow(decodeClaudeSessionId("3f2b9c1e-6a4d-4e8f-9b21-7c5d0e8a1f42"));
const shortName: ShortName = Result.getOrThrow(decodeShortName(SHORT));

interface HeldWorld {
  readonly repo: string;
  readonly stateRoot: string;
  readonly home: string;
  readonly config: ResolvedConfig;
  readonly worktree: string;
  /** A commit whose subject it accepts fails, as a refusing hook would; none by default. */
  failCommit: ((subject: string) => boolean) | null;
}

interface HeldRun {
  readonly runPath: string;
  readonly runId: Awaited<ReturnType<typeof createRun>>["runId"];
}

function phaseOf(id: string, title: string, subject: string): PhaxPlanPhase {
  return {
    id,
    title,
    model: "claude-sonnet-5-5",
    effort: "medium",
    planMarkdownAnchor: `#${id}`,
    plannedFilesToCreate: [],
    plannedFilesToEdit: ["src/totals.ts"],
    optionalFilesToEdit: [],
    mode: "headless",
    acceptance: null,
    testLines: [],
    commit: { subject, body: "Made-up body." },
  };
}

const PLAN: PhaxPlan = {
  run: {
    shortName: SHORT,
    title: "Order totals",
    branch: `phax/${SHORT}`,
    requiredCommands: [],
    gateProfile: "standard",
  },
  phases: [
    phaseOf("phase-01", "Print order totals", PHASE_SUBJECT),
    phaseOf("phase-02", "Export order totals", "feat(totals): export order totals"),
  ],
};

const PLAN_MD = [
  "# Order totals",
  "",
  "## Required commands",
  "",
  "- (none)",
  "",
  ...PLAN.phases.flatMap((phase) => [
    `## ${phase.id} — ${phase.title} {#${phase.id}}`,
    "",
    "**Recommended model:** claude-sonnet-5-5",
    "**Recommended effort:** medium",
    "",
    "### Detailed instructions",
    "",
    `${phase.title} in src/totals.ts.`,
    "",
  ]),
].join("\n");

const SCRIPTS: Readonly<Record<string, string>> = {
  "tools/fmt.mjs": `import fs from "node:fs";\nfs.writeFileSync("src/totals.ts", ${JSON.stringify(FORMATTED)});\n`,
  "tools/prune-debt.mjs": [
    'import fs from "node:fs";',
    `fs.writeFileSync("debt-baseline.json", ${JSON.stringify(PRUNED_DEBT)});`,
    `fs.writeFileSync("src/totals.ts", ${JSON.stringify(PRUNED_TOTALS)});`,
    "",
  ].join("\n"),
  "tools/gate.mjs": "process.exitCode = 0;\n",
};

function createHeldWorld(): HeldWorld {
  const restoreGit = isolateGit();
  const root = realpathSync(mkdtempSync(join(tmpdir(), "phax-step-commits-test-")));
  onTestFinished(() => {
    restoreGit();
    removeTempDir(root);
  });
  const repo = join(root, "repo");
  const stateRoot = join(root, "state");
  const home = join(root, "home");
  for (const dir of [repo, stateRoot, join(home, ".phax")]) mkdirSync(dir, { recursive: true });
  const phaxJson = {
    $schema: currentSchemaUrl("phax-config"),
    name: NAMESPACE,
    state: { root: stateRoot },
    agent: { maxFixAttempts: 1 },
    protectedPaths: [".ruleset.json"],
    beforeGate: [FMT],
    gateProfiles: {
      standard: {
        protectedPaths: [],
        beforeGate: [PRUNE_DEBT],
        steps: [{ command: GATE, surface: "local", firing: "every-phase" }],
      },
    },
  };
  const files: Record<string, string> = {
    ...BASE_FILES,
    ...SCRIPTS,
    "phax.json": `${JSON.stringify(phaxJson, null, 2)}\n`,
  };
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  }
  gitIn(repo, "init", "--initial-branch=main");
  disableGitAutoMaintenance(repo);
  gitIn(repo, "config", "--local", "user.email", "ada@example.test");
  gitIn(repo, "config", "--local", "user.name", "Ada Example");
  gitIn(repo, "add", "-A");
  gitIn(repo, "commit", "-m", "chore: start");
  const loaded = loadConfig(repo, checkedHome(phaxHomeOf({}, home)));
  if (Result.isFailure(loaded)) throw new Error(loaded.failure.message);
  return {
    repo,
    stateRoot,
    home,
    config: loaded.success,
    worktree: join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT}`, "phase-01"),
    failCommit: null,
  };
}

const unused = () => Effect.fail(new AgentInvocationError({ message: "not played by this test" }));

/** A phase turn leaves src/totals.ts unformatted; a handoff turn fills the handoff draft. */
function scriptedBackend(): BackendOps {
  const stream = (options: AgentRunOptions) => {
    if (options.outputJsonlPath !== undefined) writeFileSync(options.outputJsonlPath, "");
  };
  return {
    runAgent: (_prompt, options) =>
      Effect.promise(async () => {
        stream(options);
        writeFileSync(join(options.cwd, "src/totals.ts"), UNFORMATTED);
        if (options.phaseFolderPath !== undefined) {
          await persistSessionId(SESSION, options.phaseFolderPath);
        }
        return {
          sessionId: SESSION,
          outputPath: "",
          finalText: "",
          structured: null,
        };
      }),
    resumeAgentSession: (sessionId, _prompt, options) =>
      Effect.sync(() => {
        stream(options);
        fillHandoffDraftIn(options.cwd, HANDOFF);
        return { sessionId, outputPath: "", finalText: "", structured: null };
      }),
    complete: unused,
    confinementRefusal: () => Effect.succeed(null),
    probe: unused,
    captureTranscript: ({ sessionId }) =>
      Effect.succeed({
        status: "missing",
        reason: "not-found",
        detail: `no transcript ${sessionId}`,
      }),
  };
}

/** The real git, whose commits `world.failCommit` accepts fail as a refusing hook would. */
function gitLayer(world: HeldWorld) {
  return Layer.effect(
    Git,
    Effect.map(Git, (git) => ({
      ...git,
      commitTree: (worktree: string, tree: string, subject: string, body: string) =>
        world.failCommit?.(subject) === true
          ? Effect.fail(
              new GitError({
                message: "git commit failed: pre-commit hook refused the commit",
                command: "git commit",
              }),
            )
          : git.commitTree(worktree, tree, subject, body),
    })),
  ).pipe(Layer.provide(NodeGitLayer));
}

const quietOutput: OutputPort = {
  log: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function createRun(world: HeldWorld) {
  return Effect.runPromise(
    createRunFolder(shortName, PLAN_MD, PLAN, world.config, RECORDED_RUN, undefined, undefined, {
      selection: "listed",
      phases: ["phase-01"],
    }).pipe(Effect.provide(NodeFileSystemLayer)),
  );
}

/** executePlan from `startIndex`, as `phax run` (0) or `phax resume --yes` calls it. */
async function execute(world: HeldWorld, run: HeldRun, startIndex: number) {
  const cleared = await clearedPlan({
    plan: PLAN,
    planMd: PLAN_MD,
    config: world.config,
    namespace: NAMESPACE,
    gateProfileId: "standard",
    startIndex,
  });
  return Effect.runPromise(
    Effect.result(
      executePlan({
        phaxVersion: "0.0.0-test",
        output: quietOutput,
        cleared,
        shortName,
        branch: PLAN.run.branch,
        namespace: NAMESPACE,
        config: world.config,
        home: testHome(world.config.stateRoot),
        allowSkillEdits: false,
        runPath: run.runPath,
        runId: run.runId,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            Layer.succeed(Backend, scriptedBackend()),
            NodeFileSystemLayer,
            gitLayer(world),
            NodeShellLayer,
            NoopSystemTelemetryLayer,
            makeFakeGitHub().layer,
            providerStoreRootsUnder(world.home),
          ),
        ),
      ),
    ),
  );
}

async function startRun(world: HeldWorld) {
  const run = await createRun(world);
  return { run, result: await execute(world, run, 0) };
}

async function resumeRun(world: HeldWorld, run: HeldRun) {
  const decision = await inspectResumeOnDisk(NAMESPACE, shortName, world.stateRoot);
  if (Result.isFailure(decision)) throw new Error(decision.failure.message);
  return execute(world, run, decision.success.nextPhaseIndex);
}

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

const subjects = (world: HeldWorld): string[] =>
  gitIn(world.worktree, "log", "--format=%s").trim().split("\n");

/** The run waits at phase-01's held stop: AwaitingReviewStopError, nothing else. */
function expectHeld(result: Result.Result<unknown, unknown>) {
  expect(Result.isFailure(result) && result.failure).toBeInstanceOf(AwaitingReviewStopError);
}

describe("a commit-only resume (§5.31, §5.32)", () => {
  it(
    "pauses as a failed commit naming a hand-edited debt-baseline.json, then makes both commits once it is restored",
    { timeout: 90_000 },
    async () => {
      const world = createHeldWorld();
      world.failCommit = (subject) => subject === PHASE_SUBJECT;
      const { run, result } = await startRun(world);

      // The gate passed and the commit failed: nothing committed, the phase passed.
      expect(Result.isFailure(result)).toBe(true);
      expect(readJson(join(run.runPath, "run-status.json"))).toMatchObject({
        state: "interrupted",
        stoppedReason: "commit_failed",
      });
      expect(readJson(join(run.runPath, "phase-01", "status.json"))).toMatchObject({
        state: "passed",
      });
      expect(subjects(world)).toEqual(["chore: start"]);
      world.failCommit = null;

      // An edit the passing attempt never recorded.
      writeFileSync(join(world.worktree, "debt-baseline.json"), '{"debt":[]}\n');
      const refused = await resumeRun(world, run);

      expect(Result.isFailure(refused)).toBe(true);
      const paused = readJson(join(run.runPath, "run-status.json"));
      expect(paused).toMatchObject({ state: "interrupted", stoppedReason: "commit_failed" });
      expect(String(fieldAt(paused, "lastError"))).toContain("debt-baseline.json");
      expect(subjects(world)).toEqual(["chore: start"]);

      // The recorded content again: both commits, then the hold point.
      writeFileSync(join(world.worktree, "debt-baseline.json"), PRUNED_DEBT);
      expectHeld(await resumeRun(world, run));

      expect(subjects(world)).toEqual([STEP_SUBJECT, PHASE_SUBJECT, "chore: start"]);
      expect(gitIn(world.worktree, "show", "HEAD~1:debt-baseline.json")).toBe(
        BASE_FILES["debt-baseline.json"],
      );
      expect(gitIn(world.worktree, "show", "HEAD:debt-baseline.json")).toBe(PRUNED_DEBT);
      expect(readJson(join(run.runPath, "phase-01", "status.json"))).toMatchObject({
        commitHash: gitIn(world.worktree, "rev-parse", "HEAD~1").trim(),
      });
    },
  );

  it(
    "refuses an edit to an ordinary file made since the pause, naming it and reset-phase, rather than putting it in the step commit",
    { timeout: 90_000 },
    async () => {
      const world = createHeldWorld();
      world.failCommit = (subject) => subject === PHASE_SUBJECT;
      const { run, result } = await startRun(world);
      expect(Result.isFailure(result)).toBe(true);
      world.failCommit = null;

      // The operator edits an ordinary file and adds one: no protected path changes.
      writeFileSync(join(world.worktree, "src/totals.ts"), "export const total = 7;\n");
      writeFileSync(join(world.worktree, "src/extra.ts"), "export const extra = 1;\n");
      const refused = await resumeRun(world, run);

      expect(Result.isFailure(refused)).toBe(true);
      const paused = readJson(join(run.runPath, "run-status.json"));
      expect(paused).toMatchObject({ state: "interrupted", stoppedReason: "commit_failed" });
      const lastError = String(fieldAt(paused, "lastError"));
      expect(lastError).toContain("src/extra.ts, src/totals.ts");
      expect(lastError).toContain("phax reset-phase totals phase-01");
      expect(subjects(world)).toEqual(["chore: start"]);

      // Put back as the gate checked it: both commits, each with its own content.
      writeFileSync(join(world.worktree, "src/totals.ts"), PRUNED_TOTALS);
      rmSync(join(world.worktree, "src/extra.ts"));
      expectHeld(await resumeRun(world, run));

      expect(subjects(world)).toEqual([STEP_SUBJECT, PHASE_SUBJECT, "chore: start"]);
      expect(gitIn(world.worktree, "show", "HEAD~1:src/totals.ts")).toBe(FORMATTED);
      expect(gitIn(world.worktree, "show", "HEAD:src/totals.ts")).toBe(PRUNED_TOTALS);
      expect(gitIn(world.worktree, "diff", "--name-only", "HEAD~1", "HEAD")).toBe(
        "debt-baseline.json\nsrc/totals.ts\n",
      );
    },
  );

  it(
    "makes only the step commit when the phase commit exists and the step commit failed",
    { timeout: 90_000 },
    async () => {
      const world = createHeldWorld();
      world.failCommit = (subject) => subject.startsWith("chore(phax): ");
      const { run, result } = await startRun(world);

      expect(Result.isFailure(result)).toBe(true);
      expect(readJson(join(run.runPath, "run-status.json"))).toMatchObject({
        stoppedReason: "commit_failed",
      });
      expect(subjects(world)).toEqual([PHASE_SUBJECT, "chore: start"]);
      const phaseCommit = gitIn(world.worktree, "rev-parse", "HEAD").trim();
      world.failCommit = null;

      expectHeld(await resumeRun(world, run));

      // One phase commit, the one made before the pause, and one step commit.
      expect(subjects(world)).toEqual([STEP_SUBJECT, PHASE_SUBJECT, "chore: start"]);
      expect(gitIn(world.worktree, "rev-parse", "HEAD~1").trim()).toBe(phaseCommit);
      expect(gitIn(world.worktree, "diff", "--name-only", "HEAD~1", "HEAD")).toBe(
        "debt-baseline.json\nsrc/totals.ts\n",
      );
      expect(readJson(join(run.runPath, "phase-01", "status.json"))).toMatchObject({
        commitHash: phaseCommit,
      });
      expect(gitIn(world.worktree, "status", "--porcelain")).toBe("");
    },
  );
});

describe("phax reset-phase at a held phase with a step commit (§5.34)", () => {
  it(
    "previews the phase commit and the step commit, and --yes removes both",
    { timeout: 90_000 },
    async () => {
      const world = createHeldWorld();
      const { result } = await startRun(world);
      expectHeld(result);
      const phaseCommit = gitIn(world.worktree, "rev-parse", "HEAD~1").trim();
      const stepCommit = gitIn(world.worktree, "rev-parse", "HEAD").trim();
      expect(subjects(world)).toEqual([STEP_SUBJECT, PHASE_SUBJECT, "chore: start"]);

      const options = {
        namespace: NAMESPACE,
        shortName,
        phaseId: "phase-01",
        stateRoot: world.stateRoot,
        repoRoot: world.repo,
      };
      const preview = await Effect.runPromise(
        previewResetPhase(options).pipe(
          Effect.provide(Layer.merge(NodeFileSystemLayer, NodeGitLayer)),
        ),
      );

      expect(preview).toMatchObject({
        atStop: true,
        phaseCommit,
        phaseCommitSubject: PHASE_SUBJECT,
        stepCommits: [{ sha: stepCommit, step: "prune-debt", subject: STEP_SUBJECT }],
      });

      const reset = await Effect.runPromise(
        resetPhase(options).pipe(
          Effect.provide(
            Layer.mergeAll(
              NodeFileSystemLayer,
              NodeGitLayer,
              NodeShellLayer,
              NoopSystemTelemetryLayer,
              makeFakeLock().layer,
            ),
          ),
        ),
      );

      expect(reset).toMatchObject({ branchDeleted: true, worktreeRemoved: true });
      // Neither commit is on any branch any more, the run's included.
      expect(gitIn(world.repo, "branch", "--all", "--contains", phaseCommit)).toBe("");
      expect(gitIn(world.repo, "branch", "--all", "--contains", stepCommit)).toBe("");
    },
  );
});
