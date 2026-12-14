import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
} from "node:fs";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect, Layer, Result } from "effect";
import { onTestFinished, vi } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { loadConfig } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { exitCodeForError } from "../../src/cli/commands/runLayers.js";
import { decodeShortName } from "../../src/domain/branded.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { Backend, type AgentRunOptions } from "../../src/ports/backend.js";
import type { OutputPort } from "../../src/ports/output.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import type { PhaxPlan, PhaxPlanPhase } from "../../src/schemas/phaxPlan.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { GIT_BOUND_MS, boundedOutput } from "./boundedSpawn.js";
import { clearedPlan } from "./clearPlan.js";
import { makeFakeProviderCli } from "./fakeProviderCli.js";
import { isolateGit } from "./isolateGit.js";
import { storelessNodeBackendLayer } from "./providerStoreRoots.js";
import { disableGitAutoMaintenance, removeTempDir } from "./tempGit.js";
import { checkedHome, testHome } from "./testHome.js";
import { RECORDED_RUN } from "./runStatusFixture.js";

// The before-gate runner's acceptance harness (spec gate-tolerances §5.6 to
// §5.30). One call builds a temporary git repository whose phax.json is in the
// object shape, with node scripts as step commands, loads its config with
// loadConfig, and runs one phase end to end through executePlan with the real
// backend, git and shell adapters and the fake Codex CLI, one scripted agent
// turn per attempt. Every step script appends one line to a log outside the
// worktree, so a test reads which steps ran and in what order.

const NAMESPACE = "example";
const SHORT = "totals";
const PHASE_ID = "phase-01";
const SESSION = "3f2b9c1e-6a4d-4e8f-9b21-7c5d0e8a1f42";

export const HANDOFF = [
  "## What was delivered",
  "- phase-01 delivered its file.",
  "## Key decisions and why",
  "- None.",
  "## Exact locations (file paths and exported names)",
  "- src/totals.ts",
  "## What the next phase needs to know",
  "- Ready to proceed.",
  "",
].join("\n");

/** What a step script does each time it runs, after appending its `logs` line to the step log. */
export interface StepScript {
  /** The line it appends to the step log. */
  readonly logs: string;
  /** Files it writes, relative to the phase worktree, with their content. */
  readonly writes?: Readonly<Record<string, string>>;
  /** Files it rewrites with a content that differs at each run. */
  readonly stamps?: readonly string[];
  /** Its exit code at every run (0 by default), or `first-run`: 1 on its first run, 0 after. */
  readonly exit?: number | "first-run";
}

/** A pipe as phax.json writes it: the producer's stdout into the consumer's stdin. */
export interface PipeEntry {
  readonly pipe: readonly [string, string];
  readonly exit: "last" | "first-failure";
}

/** One step command as phax.json writes it: a command string or a pipe. */
export type StepCommandEntry = string | PipeEntry;

/** A before-gate step as phax.json writes it. */
export interface BeforeGateStepEntry {
  readonly id: string;
  readonly command: StepCommandEntry | readonly StepCommandEntry[];
  readonly protectedWrites?: readonly string[];
  readonly runsFrom?: readonly string[];
}

/** A gate step of the `standard` profile, local and every-phase, as phax.json writes it. */
export function gateStepEntry(command: StepCommandEntry) {
  return { command, surface: "local", firing: "every-phase" } as const;
}

/**
 * The in-repo records configuration, so each phase leaves a record `phax
 * records explain` reads. Transcripts are on, so the record carries each
 * attempt's gate log, which a record without them leaves out.
 */
const IN_REPO_RECORDS = {
  transcript: true,
  destination: { kind: "in-repo", acknowledgedUnknownVisibility: true },
  autoPush: false,
} as const;

/** An agent turn: the files it leaves written in the worktree when it ends. */
interface AgentTurn {
  readonly files?: Readonly<Record<string, string>>;
}

export interface BeforeGateCase {
  /** phax.json's global `protectedPaths`; `[".ruleset.json"]` by default. */
  readonly protectedPaths?: readonly string[];
  /** phax.json's top-level `beforeGate`. */
  readonly beforeGate: readonly BeforeGateStepEntry[];
  /** The `standard` profile's `beforeGate`. */
  readonly profileBeforeGate: readonly BeforeGateStepEntry[];
  /** The `standard` profile's gate step commands, local and every-phase. */
  readonly gate: readonly StepCommandEntry[];
  /**
   * phax.local.json's content, written beside phax.json (and ignored by git),
   * stamped at phax-user-overlay's current stamp, when given; no phax.local.json otherwise.
   */
  readonly local?: Readonly<Record<string, unknown>>;
  /** Whether phax.json configures in-repo records (`IN_REPO_RECORDS`); false by default. */
  readonly records?: boolean;
  /** The step scripts, tracked at the base, by repository path. */
  readonly scripts: Readonly<Record<string, StepScript>>;
  /** Tracked files at the base besides the defaults (`BASE_FILES`) and the scripts. */
  readonly files?: Readonly<Record<string, string>>;
  /**
   * The agent's turns, in order: the phase turn, then each fix turn, then the
   * handoff turn phax asks for once the gate passes. A turn past the end writes nothing.
   */
  readonly turns: readonly AgentTurn[];
  /** phax.json's `agent.maxFixAttempts`; 1 by default. */
  readonly maxFixAttempts?: number;
  /** Worktree paths each turn records, as it sees them when it starts. */
  readonly watch?: readonly string[];
}

/** What an agent turn saw when it started: the step log so far and the watched files. */
interface TurnSeen {
  readonly stepLog: readonly string[];
  /** Each watched path's content, or null when it does not exist. */
  readonly files: Readonly<Record<string, string | null>>;
}

interface RunLogEntry {
  readonly subject: string;
  readonly body: string;
}

export interface BeforeGateOutcome {
  readonly result: Result.Result<unknown, unknown>;
  /** The failure, or undefined when the phase passed. */
  readonly error: unknown;
  /** `exitCodeForError` of the failure, or undefined when the phase passed. */
  readonly exitCode: number | undefined;
  readonly runPath: string;
  /** The case's repository: the main checkout the run started from. */
  readonly repoRoot: string;
  readonly phaseFolder: string;
  readonly worktree: string;
  /** run-status.json, read raw. */
  readonly runStatus: unknown;
  /** The phase's status.json, read raw. */
  readonly phaseStatus: unknown;
  /** Each attempt's `checks-attempt-NN.attribution.json`, read raw, in attempt order. */
  readonly attempts: readonly unknown[];
  /** resume-instructions.md, or null when the run wrote none. */
  readonly resumeInstructions: string | null;
  /** Everything phax printed through its output port, one entry per message. */
  readonly output: readonly string[];
  /** The prompts the fake agent received, in order: the phase prompt, then each fix prompt. */
  readonly prompts: readonly string[];
  /** What each agent turn saw when it started, in order. */
  readonly turns: readonly TurnSeen[];
  /** The step log's lines, in order. */
  readonly stepLog: readonly string[];
  /** The phase worktree's branch, newest commit first. */
  readonly runLog: readonly RunLogEntry[];
  /** A worktree file's content, or null when it does not exist. */
  file(path: string): string | null;
}

/** The tracked files every case starts from. */
export const BASE_FILES: Readonly<Record<string, string>> = {
  ".gitignore": ".phax-context/\n",
  ".ruleset.json": '{"rules":["no-unused"]}\n',
  "debt-baseline.json": '{"debt":["src/legacy.ts","src/totals.ts"]}\n',
  "src/totals.ts": "export const total = 0;\n",
};

function readIfExists(path: string): string | null {
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

function readJsonIfExists(path: string): unknown {
  const text = readIfExists(path);
  return text === null ? null : (JSON.parse(text) as unknown);
}

function lines(text: string | null): string[] {
  return (text ?? "").split("\n").filter((line) => line.length > 0);
}

// A step script: an ES module run by `node` in the phase worktree. The step
// log and its run counter live outside the worktree, at absolute paths.
function scriptSource(script: StepScript, stepLog: string, counter: string): string {
  return [
    'import fs from "node:fs";',
    'import path from "node:path";',
    `fs.appendFileSync(${JSON.stringify(stepLog)}, ${JSON.stringify(`${script.logs}\n`)});`,
    `const counter = ${JSON.stringify(counter)};`,
    'const runs = (fs.existsSync(counter) ? Number(fs.readFileSync(counter, "utf8")) : 0) + 1;',
    "fs.writeFileSync(counter, String(runs));",
    `const writes = ${JSON.stringify(script.writes ?? {})};`,
    `const stamps = ${JSON.stringify(script.stamps ?? [])};`,
    "for (const [file, content] of Object.entries(writes)) {",
    "  fs.mkdirSync(path.dirname(file), { recursive: true });",
    "  fs.writeFileSync(file, content);",
    "}",
    "for (const file of stamps) {",
    "  fs.mkdirSync(path.dirname(file), { recursive: true });",
    "  fs.writeFileSync(file, `// generated at run ${runs}\\n`);",
    "}",
    script.exit === "first-run"
      ? "if (runs === 1) process.exitCode = 1;"
      : `process.exitCode = ${String(script.exit ?? 0)};`,
    "",
  ].join("\n");
}

function planOf(): { plan: PhaxPlan; planMd: string } {
  const phase: PhaxPlanPhase = {
    id: PHASE_ID,
    title: "Print order totals",
    model: "claude-sonnet-5-5",
    effort: "medium",
    planMarkdownAnchor: `#${PHASE_ID}`,
    plannedFilesToCreate: [],
    plannedFilesToEdit: ["src/totals.ts"],
    optionalFilesToEdit: [],
    mode: "headless",
    acceptance: null,
    testLines: [],
    commit: { subject: "feat(totals): print order totals", body: "Made-up body." },
  };
  const plan: PhaxPlan = {
    run: {
      shortName: SHORT,
      title: "Order totals",
      branch: `phax/${SHORT}`,
      requiredCommands: [],
      gateProfile: "standard",
    },
    phases: [phase],
  };
  const planMd = [
    "# Order totals",
    "",
    "## Required commands",
    "",
    "- (none)",
    "",
    `## ${phase.id} — ${phase.title} {#${phase.id}}`,
    "",
    "**Recommended model:** claude-sonnet-5-5",
    "**Recommended effort:** medium",
    "",
    "### Detailed instructions",
    "",
    "Print the order totals in src/totals.ts.",
    "",
  ].join("\n");
  return { plan, planMd };
}

function codexOnly(codexPath: string): ProviderConfig {
  const entry = (id: string) => {
    const found = DEFAULT_PROVIDER_CONFIG.providers[id];
    if (found === undefined) throw new Error(`no default entry for ${id}`);
    return found;
  };
  return {
    providers: {
      "claude-code": { ...entry("claude-code"), enabled: false },
      "codex-cli": { ...entry("codex-cli"), enabled: true, executable: codexPath },
      "mistral-vibe": { ...entry("mistral-vibe"), enabled: false },
    },
  };
}

// The backend with each agent turn scripted around the fake CLI: when the turn
// starts it records what it sees, and once the CLI answered it writes its
// files in the worktree, as if the agent had written them.
function scriptedTurns(
  backend: Layer.Layer<Backend>,
  turns: readonly AgentTurn[],
  watch: readonly string[],
  stepLog: string,
  seen: TurnSeen[],
): Layer.Layer<Backend> {
  const around = <A, E>(options: AgentRunOptions, turn: Effect.Effect<A, E>): Effect.Effect<A, E> =>
    Effect.gen(function* () {
      const index = seen.length;
      seen.push({
        stepLog: lines(readIfExists(stepLog)),
        files: Object.fromEntries(
          watch.map((path) => [path, readIfExists(join(options.cwd, path))]),
        ),
      });
      const answered = yield* turn;
      for (const [path, content] of Object.entries(turns[index]?.files ?? {})) {
        mkdirSync(dirname(join(options.cwd, path)), { recursive: true });
        writeFileSync(join(options.cwd, path), content);
      }
      return answered;
    });
  return Layer.effect(
    Backend,
    Effect.map(Backend, (inner) => ({
      ...inner,
      runAgent: (prompt, options) => around(options, inner.runAgent(prompt, options)),
      resumeAgentSession: (sessionId, prompt, options) =>
        around(options, inner.resumeAgentSession(sessionId, prompt, options)),
    })),
  ).pipe(Layer.provide(backend));
}

/**
 * Build the case's repository and run its one phase through executePlan. The
 * temporary directory, the git isolation and the stubbed environment are put
 * back when the test ends.
 */
export async function runBeforeGateCase(input: BeforeGateCase): Promise<BeforeGateOutcome> {
  const restoreGit = isolateGit();
  const root = realpathSync(mkdtempSync(join(tmpdir(), "phax-before-gate-test-")));
  onTestFinished(() => {
    vi.unstubAllEnvs();
    restoreGit();
    removeTempDir(root);
  });
  const repoRoot = join(root, "repo");
  const stateRoot = join(root, "state");
  const homeDir = join(root, "home");
  const stepLog = join(root, "steps.log");
  const counters = join(root, "step-runs");
  for (const dir of [repoRoot, stateRoot, join(homeDir, ".phax"), counters]) {
    mkdirSync(dir, { recursive: true });
  }

  const phaxJson = {
    $schema: currentSchemaUrl("phax-config"),
    name: NAMESPACE,
    state: { root: stateRoot },
    agent: { maxFixAttempts: input.maxFixAttempts ?? 1 },
    protectedPaths: input.protectedPaths ?? [".ruleset.json"],
    beforeGate: input.beforeGate,
    gateProfiles: {
      standard: {
        protectedPaths: [],
        beforeGate: input.profileBeforeGate,
        steps: input.gate.map(gateStepEntry),
      },
    },
    ...(input.records === true ? { records: IN_REPO_RECORDS } : {}),
  };
  const files: Record<string, string> = {
    ...BASE_FILES,
    ...input.files,
    "phax.json": `${JSON.stringify(phaxJson, null, 2)}\n`,
  };
  if (input.local !== undefined) {
    files[".gitignore"] = `${files[".gitignore"] ?? ""}phax.local.json\n`;
  }
  for (const [path, script] of Object.entries(input.scripts)) {
    files[path] = scriptSource(script, stepLog, join(counters, path.replaceAll("/", "__")));
  }
  const git = (...args: string[]) =>
    boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repoRoot });
  git("init", "--initial-branch=main");
  disableGitAutoMaintenance(repoRoot);
  git("config", "--local", "user.email", "ada@example.test");
  git("config", "--local", "user.name", "Ada Example");
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repoRoot, path)), { recursive: true });
    writeFileSync(join(repoRoot, path), content);
  }
  git("add", "-A");
  git("commit", "-m", "chore: start");
  if (input.local !== undefined) {
    const local = { $schema: currentSchemaUrl("phax-user-overlay"), ...input.local };
    writeFileSync(join(repoRoot, "phax.local.json"), `${JSON.stringify(local, null, 2)}\n`);
  }

  const cli = makeFakeProviderCli(root);
  for (const [name, value] of Object.entries(cli.env)) vi.stubEnv(name, value);
  const turnCount = Math.max(input.turns.length, 1);
  cli.setScripts(
    Array.from({ length: turnCount }, (_, index) => ({
      sessionId: SESSION,
      finalText: index === 0 ? "done" : "fixed",
    })),
  );

  const loaded = loadConfig(repoRoot, checkedHome(phaxHomeOf({}, homeDir)));
  if (Result.isFailure(loaded)) {
    throw new Error(`the case's phax.json was refused: ${loaded.failure.message}`);
  }
  const config = loaded.success;
  const { plan, planMd } = planOf();
  const shortName = Result.getOrThrow(decodeShortName(SHORT));
  const { runPath, runId } = await Effect.runPromise(
    createRunFolder(shortName, planMd, plan, config, RECORDED_RUN, undefined, true).pipe(
      Effect.provide(NodeFileSystemLayer),
    ),
  );
  const providerConfig = codexOnly(cli.codexPath);
  const printed: string[] = [];
  const output: OutputPort = {
    log: (message) => {
      printed.push(message);
    },
    warn: (message) => {
      printed.push(message);
    },
    error: (message) => {
      printed.push(message);
    },
  };
  const seen: TurnSeen[] = [];
  const backend = scriptedTurns(
    storelessNodeBackendLayer(providerConfig),
    input.turns,
    input.watch ?? [],
    stepLog,
    seen,
  );
  const result = await Effect.runPromise(
    Effect.result(
      executePlan({
        phaxVersion: "0.0.0-test",
        output,
        cleared: await clearedPlan({
          plan,
          planMd,
          config,
          namespace: NAMESPACE,
          gateProfileId: "standard",
          routing: { ...DEFAULT_MODEL_ROUTING, providerPriority: ["codex-cli"] },
          providerConfig,
        }),
        shortName,
        branch: plan.run.branch,
        namespace: NAMESPACE,
        config,
        home: testHome(config.stateRoot),
        allowSkillEdits: false,
        runPath,
        runId,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            backend,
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

  const phaseFolder = join(runPath, PHASE_ID);
  const phaseStatus = readJsonIfExists(join(phaseFolder, "status.json"));
  const recordedWorktree =
    typeof phaseStatus === "object" && phaseStatus !== null && "worktreePath" in phaseStatus
      ? phaseStatus.worktreePath
      : undefined;
  const worktree =
    typeof recordedWorktree === "string"
      ? recordedWorktree
      : join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT}`, PHASE_ID);
  const attemptRecords = existsSync(phaseFolder)
    ? readdirSync(phaseFolder)
        .filter((name) => /^checks-attempt-\d{2,}\.attribution\.json$/.test(name))
        .toSorted()
    : [];
  const runLog = existsSync(worktree)
    ? boundedOutput("git", ["log", "--format=%s%x1f%b%x1e"], {
        boundMs: GIT_BOUND_MS,
        cwd: worktree,
      })
        .split("\u001e")
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0)
        .map((entry) => {
          const [subject = "", body = ""] = entry.split("\u001f");
          return { subject, body: body.trim() };
        })
    : [];
  const error = Result.isFailure(result) ? result.failure : undefined;
  return {
    result,
    error,
    exitCode: error === undefined ? undefined : exitCodeForError(error),
    runPath,
    repoRoot,
    phaseFolder,
    worktree,
    runStatus: readJsonIfExists(join(runPath, "run-status.json")),
    phaseStatus,
    attempts: attemptRecords.map((name) => readJsonIfExists(join(phaseFolder, name))),
    resumeInstructions: readIfExists(join(runPath, "resume-instructions.md")),
    output: printed,
    prompts: cli.traces().map((trace) => trace.stdin),
    turns: seen,
    stepLog: lines(readIfExists(stepLog)),
    runLog,
    file: (path) => readIfExists(join(worktree, path)),
  };
}

/** The blob id git gives `content`. */
export function blobIdOf(content: string): string {
  return boundedOutput("git", ["hash-object", "--stdin"], {
    boundMs: GIT_BOUND_MS,
    input: content,
  }).trim();
}

/** The value at `keys` in a record read raw, or undefined where the path stops. */
export function fieldAt(value: unknown, ...keys: readonly (string | number)[]): unknown {
  let current = value;
  for (const key of keys) {
    if (typeof current !== "object" || current === null) return undefined;
    current = Reflect.get(current, key);
  }
  return current;
}
