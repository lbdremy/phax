import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect, Layer, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configSnapshotPath, writeConfigSnapshot } from "../../src/app/configSnapshot.js";
import { executePlan } from "../../src/app/executePlan.js";
import { type LoadedConfig, loadConfigFromMainCheckout } from "../../src/app/loadConfig.js";
import { resumeConfiguration } from "../../src/app/resume.js";
import { resumePreflight } from "../../src/app/resumePreflight.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeShortName, type RunId, type ShortName } from "../../src/domain/branded.js";
import { RecordedGateProfileUndefinedError } from "../../src/domain/errors.js";
import { effectiveProtectedList } from "../../src/domain/security/protectedPaths.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import type { ConfigSnapshot } from "../../src/schemas/configSnapshot.js";
import {
  currentSchemaUrl,
  currentShapeOnly,
  readConfigSnapshotFile,
  readSecurityPostureFile,
} from "../../src/schemas/persisted.js";
import type { ResolvedConfig } from "../../src/schemas/phaxConfig.js";
import type { PhaxPlan, PhaxPlanPhase } from "../../src/schemas/phaxPlan.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import type { SecurityPosture } from "../../src/schemas/securityPosture.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { makeFakeProviderCli, type FakeProviderCli } from "../helpers/fakeProviderCli.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { processOutput } from "../helpers/processOutput.js";
import { storelessNodeBackendLayer } from "../helpers/providerStoreRoots.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { testHome } from "../helpers/testHome.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";

// The run's configuration snapshot (spec gate-tolerances, criteria ac-run-snapshot,
// ac-config-main-checkout and ac-reload-config), in a made-up repository. `phax run` reads the
// main checkout's phax.json wherever it is invoked and saves it as config-snapshot.json; a resume
// resolves the run's configuration from that snapshot, whatever any phax.json says now, and
// `--reload-config` replaces it. The CLI's steps are called directly (the phase guard is not
// under test): the config loading, the resume's configuration, the run folder and executePlan,
// with the real git adapter and the fake Claude CLI.

const NAMESPACE = "shop";
const SHORT = "totals";
const SESSION = "5c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";

const HANDOFF = [
  "## What was delivered",
  "- The phase wrote its file.",
  "## Key decisions and why",
  "- None.",
  "## Exact locations (file paths and exported names)",
  "- src/",
  "## What the next phase needs to know",
  "- Ready to proceed.",
  "",
].join("\n");

const WRITER_A = "tools/prune-a.mjs";
const WRITER_B = "tools/prune-b.mjs";

const TRACKED: Readonly<Record<string, string>> = {
  ".gitignore": ".phax-context/\n",
  ".ruleset.json": "{}\n",
  "debt-baseline.json": "{}\n",
  [WRITER_A]: "// prunes, part a\n",
  [WRITER_B]: "// prunes, part b\n",
  "scripts/gate.mjs": 'console.log("gate: pass");\n',
  "scripts/fail.mjs": 'console.error("gate: fail");\nprocess.exit(1);\n',
  "src/keep.ts": "export const keep = 1;\n",
};

const GATE = { command: "node scripts/gate.mjs", surface: "local", firing: "every-phase" };

function writer(runsFrom: readonly string[]) {
  return {
    id: "prune-debt",
    command: "node tools/prune-a.mjs",
    protectedWrites: ["debt-baseline.json"],
    runsFrom,
  };
}

let root: string;
let repo: string;
let stateRoot: string;
let cli: FakeProviderCli;
let home: ReturnType<typeof isolatePhaxHome>;
let restoreGit: () => void;

const gitIn = (cwd: string, ...args: string[]) =>
  boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd });
const git = (...args: string[]) => gitIn(repo, ...args);

function phaxJson(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    $schema: currentSchemaUrl("phax-config"),
    name: NAMESPACE,
    state: { root: stateRoot },
    beforeGate: [],
    gateProfiles: {
      standard: { protectedPaths: [], beforeGate: [writer([WRITER_A, WRITER_B])], steps: [GATE] },
    },
    publish: { auto: false },
    review: { compliance: { enabled: false } },
    ...overrides,
  };
}

function writeIn(dir: string, path: string, content: string): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), content);
}

beforeEach(() => {
  restoreGit = isolateGit();
  home = isolatePhaxHome();
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-config-snapshot-test-")));
  repo = join(root, "repo");
  stateRoot = join(root, "state");
  mkdirSync(repo, { recursive: true });
  git("init", "--initial-branch=main");
  disableGitAutoMaintenance(repo);
  git("config", "--local", "user.email", "ada@example.test");
  git("config", "--local", "user.name", "Ada Example");
  for (const [path, content] of Object.entries(TRACKED)) writeIn(repo, path, content);
  writeIn(repo, "phax.json", `${JSON.stringify(phaxJson(), null, 2)}\n`);
  git("add", "-A");
  git("commit", "-q", "-m", "chore: start");

  cli = makeFakeProviderCli(root);
  for (const [name, value] of Object.entries(cli.env)) vi.stubEnv(name, value);
});

afterEach(() => {
  vi.unstubAllEnvs();
  home.restore();
  restoreGit();
  removeTempDir(root);
});

const phaxHome = () => testHome(join(root, "no-home"));

function loadMain(cwd: string): LoadedConfig {
  return Result.getOrThrow(loadConfigFromMainCheckout(cwd, phaxHome()));
}

function phaseOf(n: 1 | 2): PhaxPlanPhase {
  const id = `phase-0${n}`;
  return {
    id,
    title: `Totals step ${n}`,
    model: "claude-sonnet-5-5",
    effort: "medium",
    planMarkdownAnchor: `#${id}`,
    plannedFilesToCreate: [`src/step${n}.ts`],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    mode: "headless",
    acceptance: null,
    testLines: [],
    commit: { subject: `feat(totals): step ${n}`, body: "Made-up body." },
  };
}

function planOf(phaseCount: 1 | 2): { plan: PhaxPlan; planMd: string } {
  const phases: PhaxPlan["phases"] = phaseCount === 1 ? [phaseOf(1)] : [phaseOf(1), phaseOf(2)];
  const plan: PhaxPlan = {
    run: {
      shortName: SHORT,
      title: "Order totals",
      branch: `phax/${SHORT}`,
      requiredCommands: [],
      gateProfile: "standard",
    },
    phases,
  };
  const planMd = [
    "# Order totals",
    "",
    "## Required commands",
    "",
    "- (none)",
    "",
    ...phases.flatMap((phase) => [
      `## ${phase.id} — ${phase.title} {#${phase.id}}`,
      "",
      "**Recommended model:** claude-sonnet-5-5",
      "**Recommended effort:** medium",
      "",
      "### Detailed instructions",
      "",
      `Write ${phase.plannedFilesToCreate[0]}.`,
      "",
    ]),
  ].join("\n");
  return { plan, planMd };
}

const claudeOnly = (): ProviderConfig => {
  const disabled = (id: "codex-cli" | "mistral-vibe") => {
    const provider = DEFAULT_PROVIDER_CONFIG.providers[id];
    if (provider === undefined) throw new Error(`no default ${id}`);
    return { ...provider, enabled: false };
  };
  return {
    providers: {
      ...DEFAULT_PROVIDER_CONFIG.providers,
      "codex-cli": disabled("codex-cli"),
      "mistral-vibe": disabled("mistral-vibe"),
    },
  };
};

interface StartedRun {
  readonly shortName: ShortName;
  readonly runPath: string;
  readonly runId: RunId;
  readonly plan: PhaxPlan;
  readonly planMd: string;
}

/** The run folder `phax run` creates, with the loaded configuration's snapshot. */
async function createRun(loaded: LoadedConfig, phaseCount: 1 | 2): Promise<StartedRun> {
  const { plan, planMd } = planOf(phaseCount);
  const shortName = Result.getOrThrow(decodeShortName(SHORT));
  const { runPath, runId } = await Effect.runPromise(
    createRunFolder(
      shortName,
      planMd,
      plan,
      loaded.config,
      RECORDED_RUN,
      undefined,
      true,
      { selection: "none" },
      loaded,
    ).pipe(Effect.provide(NodeFileSystemLayer)),
  );
  return { shortName, runPath, runId, plan, planMd };
}

/** executePlan over the run, as `phax run` and `phax resume --yes` call it with `config`. */
async function execute(run: StartedRun, config: ResolvedConfig) {
  const providerConfig = claudeOnly();
  return Effect.runPromise(
    Effect.result(
      executePlan({
        phaxVersion: "0.0.0-test",
        output: processOutput,
        cleared: await clearedPlan({
          plan: run.plan,
          planMd: run.planMd,
          config,
          namespace: NAMESPACE,
          gateProfileId: "standard",
          routing: { ...DEFAULT_MODEL_ROUTING, providerPriority: ["claude-code"] },
          providerConfig,
        }),
        shortName: run.shortName,
        branch: run.plan.run.branch,
        namespace: NAMESPACE,
        config,
        home: testHome(config.stateRoot),
        allowSkillEdits: false,
        runPath: run.runPath,
        runId: run.runId,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            storelessNodeBackendLayer(providerConfig),
            NodeFileSystemLayer,
            NodeGitLayer,
            NodeShellLayer,
            NoopSystemTelemetryLayer,
            makeFakeGitHub().layer,
          ),
        ),
      ),
    ),
  );
}

/**
 * A two-phase run started from the main checkout, paused after phase-01 committed: its handoff
 * turn hit a rate limit, so its worktree is still there and phase-02 has not started.
 */
async function pausedRun(): Promise<StartedRun & { readonly phaseWorktree: string }> {
  cli.setScripts([
    {
      sessionId: SESSION,
      finalText: "done",
      writeFile: { path: "src/step1.ts", content: "export const step1 = 1;\n" },
    },
    { sessionId: SESSION, finalText: "", rateLimit: true },
    {
      sessionId: SESSION,
      finalText: "handoff written",
      writeFile: { path: ".phax-context/phase-handoff.md", content: HANDOFF },
    },
    {
      sessionId: SESSION,
      finalText: "done",
      writeFile: { path: "src/step2.ts", content: "export const step2 = 2;\n" },
    },
    {
      sessionId: SESSION,
      finalText: "handoff written",
      writeFile: { path: ".phax-context/phase-handoff.md", content: HANDOFF },
    },
  ]);
  const loaded = loadMain(repo);
  const run = await createRun(loaded, 2);
  const paused = await execute(run, loaded.config);
  expect(Result.isFailure(paused)).toBe(true);
  const phaseWorktree = join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT}`, "phase-01");
  expect(existsSync(phaseWorktree)).toBe(true);
  return { ...run, phaseWorktree };
}

/** `phax resume`'s configuration, invoked from `cwd`. */
function resumeConfig(cwd: string, reload: boolean, now = new Date().toISOString()) {
  return Effect.runPromise(
    resumeConfiguration({
      runRef: SHORT,
      main: loadMain(cwd),
      home: phaxHome(),
      reload,
      now,
    }).pipe(Effect.provide(NodeFileSystemLayer)),
  );
}

const readSnapshotText = (runPath: string) => readFileSync(configSnapshotPath(runPath), "utf8");

/** The run's snapshot, read through the bridge as `phax resume` reads it: its current shape only. */
const readSnapshot = (runPath: string): ConfigSnapshot => {
  const file = configSnapshotPath(runPath);
  const read = readConfigSnapshotFile(file, JSON.parse(readSnapshotText(runPath)));
  if (Result.isFailure(read)) throw new Error(read.failure.message);
  if (read.success.shape !== "current") throw new Error(`${file}: not in its current shape`);
  return read.success.value;
};

/** Whether the run's config-snapshot.json starts with the config-snapshot `$schema` and holds no `version`. */
function expectWrittenStamped(runPath: string): void {
  const written: unknown = JSON.parse(readSnapshotText(runPath));
  if (typeof written !== "object" || written === null || Array.isArray(written)) {
    throw new Error("config-snapshot.json holds no JSON object");
  }
  expect(Object.keys(written)[0]).toBe("$schema");
  expect(Object.entries(written)[0]?.[1]).toBe(currentSchemaUrl("config-snapshot"));
  expect(Object.hasOwn(written, "version")).toBe(false);
}

const readPosture = (runPath: string, phaseId: string): SecurityPosture => {
  const file = join(runPath, phaseId, "security.json");
  const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
  return Result.getOrThrow(
    Result.flatMap(readSecurityPostureFile(file, raw), (read) =>
      currentShapeOnly(read, { file, format: "security-posture", label: "security posture" }),
    ),
  );
};

const writerGlobs = (posture: SecurityPosture) =>
  (posture.protectedPaths?.globs ?? [])
    .filter(({ origin }) => origin === "beforeGate:prune-debt")
    .map(({ glob }) => glob);

describe("ac-run-snapshot: phax run snapshots the main checkout's configuration", () => {
  it(
    "invoked from another linked worktree, snapshots the main checkout's phax.json, is gated by it and runs on the linked worktree's HEAD",
    { timeout: 60_000 },
    async () => {
      // A linked worktree whose phax.json gates with a step that always fails.
      const other = join(root, "other");
      git("worktree", "add", "-q", "-b", "other", other);
      const otherJson = phaxJson({
        gateProfiles: {
          standard: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ ...GATE, command: "node scripts/fail.mjs" }],
          },
        },
      });
      writeIn(other, "phax.json", `${JSON.stringify(otherJson, null, 2)}\n`);
      gitIn(other, "commit", "-q", "-am", "chore: a stricter gate here");

      // Only where the layers are read moves: the run acts on the tree it is invoked in.
      const loaded = loadMain(join(other, "src"));
      expect(loaded.config.repoRoot).toBe(other);
      expect(loaded.configRoot).toBe(repo);
      expect(loaded.files.project).toBe(join(repo, "phax.json"));

      cli.setScripts([
        {
          sessionId: SESSION,
          finalText: "done",
          writeFile: { path: "src/step1.ts", content: "export const step1 = 1;\n" },
        },
        {
          sessionId: SESSION,
          finalText: "handoff written",
          writeFile: { path: ".phax-context/phase-handoff.md", content: HANDOFF },
        },
      ]);
      const run = await createRun(loaded, 1);

      // The snapshot exists before any phase starts, written stamped, and holds the main
      // checkout's layers.
      expectWrittenStamped(run.runPath);
      const snapshot = readSnapshot(run.runPath);
      expect(snapshot.layers).toEqual({
        project: phaxJson(),
        localOverlay: null,
        globalOverlay: null,
      });
      expect(snapshot.sources).toEqual({
        project: "phax.json",
        localOverlay: null,
        globalOverlay: null,
      });
      expect(snapshot.reloads).toEqual([]);

      const result = await execute(run, loaded.config);
      if (Result.isFailure(result)) throw result.failure as Error;

      // The gate ran the main checkout's step, never the worktree's failing one.
      const phaseFolder = join(run.runPath, "phase-01");
      const posture = readPosture(run.runPath, "phase-01");
      // Once the handoff turn ends, security.json says the phase's posture again: none of the
      // phax handoff commands that turn was granted.
      expect(posture.agentCommands.map(({ command }) => command)).toEqual([GATE.command]);
      const gateLog = readFileSync(join(phaseFolder, "checks-attempt-01.log"), "utf8");
      expect(gateLog).toContain(GATE.command);
      expect(gateLog).not.toContain("scripts/fail.mjs");
      // The run branch starts from the linked worktree's HEAD, not the main checkout's.
      const phaseWorktree = join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT}`, "phase-01");
      expect(gitIn(phaseWorktree, "log", "--format=%s").split("\n")).toContain(
        "chore: a stricter gate here",
      );
    },
  );
});

describe("ac-config-main-checkout: a resume reads the run's snapshot", () => {
  it(
    "keeps both runsFrom paths protected though the main checkout and the phase worktree each dropped one",
    { timeout: 90_000 },
    async () => {
      const run = await pausedRun();
      const takenAt = readSnapshot(run.runPath).takenAt;

      // The main checkout drops the first runsFrom entry, the phase worktree the second.
      const dropped = (runsFrom: readonly string[]) =>
        `${JSON.stringify(
          phaxJson({
            gateProfiles: {
              standard: { protectedPaths: [], beforeGate: [writer(runsFrom)], steps: [GATE] },
            },
          }),
          null,
          2,
        )}\n`;
      writeFileSync(join(repo, "phax.json"), dropped([WRITER_B]));
      const worktreeJson = join(run.phaseWorktree, "phax.json");
      const committedWorktreeJson = readFileSync(worktreeJson, "utf8");
      writeFileSync(worktreeJson, dropped([WRITER_A]));

      // `phax resume` invoked inside the phase worktree.
      const configuration = await resumeConfig(join(run.phaseWorktree, "src"), false);
      expect(configuration.source).toEqual({ kind: "snapshot", takenAt });
      expect(configuration.save).toBeNull();
      const { protection } = configuration.config;
      if (protection === undefined) throw new Error("a loaded configuration has its protection");
      const globs = (effectiveProtectedList(protection, "standard") ?? []).map(({ glob }) => glob);
      expect(globs).toEqual(expect.arrayContaining([WRITER_A, WRITER_B]));

      // The worktree's edit is put back: on its own it is the agent's change to a protected
      // path, which the gate refuses whatever the configuration says.
      writeFileSync(worktreeJson, committedWorktreeJson);
      const resumed = await execute(run, configuration.config);
      if (Result.isFailure(resumed)) throw resumed.failure as Error;

      // phase-02 started after the resume: its security.json protects both paths.
      expect(writerGlobs(readPosture(run.runPath, "phase-02"))).toEqual([
        WRITER_A,
        WRITER_B,
        "debt-baseline.json",
      ]);
      // The snapshot was not touched.
      expect(readSnapshot(run.runPath).takenAt).toBe(takenAt);
    },
  );
});

describe("ac-reload-config: --reload-config replaces the snapshot", () => {
  it(
    "takes a new global protected path, lists it in the resumed phase's security.json and records the reload",
    { timeout: 90_000 },
    async () => {
      const run = await pausedRun();
      writeFileSync(
        join(repo, "phax.json"),
        `${JSON.stringify(phaxJson({ protectedPaths: [".ruleset.json"] }), null, 2)}\n`,
      );

      const at = "2026-12-03T12:00:00.000Z";
      const configuration = await resumeConfig(repo, true, at);
      expect(configuration.source).toEqual({
        kind: "reloaded",
        project: join(repo, "phax.json"),
        localOverlay: null,
        changed: true,
      });
      // `phax resume --yes` writes it once the resume is cleared.
      if (configuration.save === null) throw new Error("a reload saves a snapshot");
      await Effect.runPromise(
        writeConfigSnapshot(run.runPath, configuration.save).pipe(
          Effect.provide(NodeFileSystemLayer),
        ),
      );

      expectWrittenStamped(run.runPath);
      const snapshot = readSnapshot(run.runPath);
      expect(snapshot.layers.project).toEqual(phaxJson({ protectedPaths: [".ruleset.json"] }));
      expect(snapshot.takenAt).toBe(at);
      expect(snapshot.reloads).toEqual([{ at, changed: true }]);

      const resumed = await execute(run, configuration.config);
      if (Result.isFailure(resumed)) throw resumed.failure as Error;
      expect(readPosture(run.runPath, "phase-02").protectedPaths?.globs).toContainEqual({
        glob: ".ruleset.json",
        origin: "global",
      });

      // A later resume without the flag reads the reloaded snapshot.
      const later = await resumeConfig(repo, false);
      expect(later.source).toEqual({ kind: "snapshot", takenAt: at });
    },
  );

  it(
    "refuses a reload whose phax.json does not load, or no longer defines the run's profile, and keeps the snapshot",
    { timeout: 90_000 },
    async () => {
      const run = await pausedRun();
      const before = readSnapshotText(run.runPath);

      // A phax.json that does not parse: the resume is refused before anything else.
      writeFileSync(join(repo, "phax.json"), "{ not json");
      const broken = loadConfigFromMainCheckout(repo, phaxHome());
      expect(Result.isFailure(broken) && broken.failure.message).toContain(
        `\`${join(repo, "phax.json")}\` cannot be read or parsed`,
      );
      expect(readSnapshotText(run.runPath)).toBe(before);

      // A phax.json without the run's gate profile: the resume preflight refuses it.
      const renamed = phaxJson({
        gateProfiles: {
          light: { protectedPaths: [], beforeGate: [], steps: [GATE] },
        },
      });
      writeFileSync(join(repo, "phax.json"), `${JSON.stringify(renamed, null, 2)}\n`);
      const main = loadMain(repo);
      const configuration = await resumeConfig(repo, true);
      const preflight = await Effect.runPromise(
        Effect.result(
          resumePreflight({
            runRef: SHORT,
            config: main.config,
            runConfig: configuration.config,
            stateRoot: main.config.stateRoot,
            skipAcceptance: false,
          }).pipe(Effect.provide(NodeFileSystemLayer)),
        ),
      );
      expect(Result.isFailure(preflight) && preflight.failure).toBeInstanceOf(
        RecordedGateProfileUndefinedError,
      );
      expect(readSnapshotText(run.runPath)).toBe(before);
    },
  );
});
