/**
 * A resume refused at the restarted phase changes nothing (spec run-state-truth,
 * ac-refused-resume-unchanged): a Vibe confinement refusal (at phase-03, and at phase-01, where a
 * resume also restarts the run's start) and a missing acceptance commit each
 * exit with that refusal's own code (11) and leave run-status.json, every phase's status.json and
 * every security.json byte-identical, the run still `rate_limited` with the same stoppedReason,
 * lastError and updatedAt. Once the cause is removed, the same resume restarts phase-03.
 * Acceptance tests of phase-06, which passes them.
 *
 * Today both refusals come after `RunResumeRequested`: the run has already moved on when phase-03
 * is refused, and the refusal then fails it (`failed`, its lastError the refusal).
 *
 * A routing refusal is not among them: the resume preflight already routes every phase of the
 * plan against the same providers.json and model-routing.json, and refuses an unserved one with
 * exit 11 before anything is written, so no providers.json reaches a routing refusal at the
 * restarted phase's entry today.
 *
 * Each run is made by `phax run` only: phaxCall runs phax's whole program through the runner from a
 * temporary git repository (createPreflightRepo, with a separate temporary state root), with a
 * temporary PHAX_HOME (model-routing.json, providers.json), temporary CODEX_HOME and VIBE_HOME,
 * HOME moved to a temporary home and git isolated from the person's configuration. The fake
 * provider writes each phase's planned files and, on a resumed session, its handoff, so a phase
 * commits; phase-03's first session hits a rate limit, which pauses the run as `rate_limited`
 * there. The Vibe case then hands Vibe sessions, and every Backend operation the fake does not
 * play, to the real backend, which runs the fake `vibe` of tests/helpers/vibe3Fixtures.ts against
 * the temporary VIBE_HOME.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Effect, Result } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { AgentInvocationError, RateLimitError } from "../../src/domain/errors.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import type { AgentRunOptions, BackendOps } from "../../src/ports/backend.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { parseJsonObject } from "../helpers/legacyRunFixture.js";
import { phaxCall, type RunnerCallResult } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { VIBE3_EXPORT_SHORT, vibe3ExportText, writeFakeVibe } from "../helpers/vibe3Fixtures.js";
import {
  createPreflightRepo,
  type PreflightRepo,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";

/** What the fake provider saw and is told, shared with the hoisted backend mock. */
const world = vi.hoisted(() => ({
  /** Every agent session asked for, in order: `<kind> <phase> <provider>`. */
  sessions: [] as string[],
  /** The phases whose next first session hits a rate limit, once. */
  pausing: new Set<string>(),
  /** Whether phase-02's first session also writes the acceptance test file. */
  acceptancePair: false,
  /** Whether Vibe sessions go to the real backend (the fake `vibe` executable). */
  realVibe: false,
}));

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// No provider CLI is reachable but the fake `vibe`: every session is played by `fakeBackend`,
// except Vibe's once `world.realVibe` is set, which the real backend runs. Every other operation
// of the Backend port is the real backend's.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const { Effect: E, Layer } = await import("effect");
  const { Backend } = await import("../../src/ports/backend.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn((...args: Parameters<typeof actual.makeNodeBackendLayer>) =>
      Layer.effect(
        Backend,
        E.map(Backend, (real) => routedBackend(real)),
      ).pipe(Layer.provide(actual.makeNodeBackendLayer(...args))),
    ),
  };
});

const HANDOFF = [
  "## What was delivered",
  "- The step.",
  "## Key decisions and why",
  "- None.",
  "## Exact locations (file paths and exported names)",
  "- src/",
  "## What the next phase needs to know",
  "- Nothing.",
  "",
].join("\n");

/** The acceptance test file phase-02 writes when it is an acceptance phase. */
const ACCEPTANCE_FILE = "tests/accept.test.ts";

/** The model only Vibe serves natively: phase-03's in the Vibe case. */
const VIBE_MODEL = "mistral-large-4-0";

const phaseOf = (options: AgentRunOptions): string =>
  basename(options.phaseFolderPath ?? options.cwd);

type PlayedOps = Pick<
  BackendOps,
  "runAgent" | "resumeAgentSession" | "complete" | "probe" | "captureTranscript"
>;

/** A phase's first session writes its planned files; its resumed session writes the handoff. */
function fakeBackend(): PlayedOps {
  const unused = () => Effect.fail(new AgentInvocationError({ message: "not played here" }));
  return {
    runAgent: (_prompt, options) => {
      const phase = phaseOf(options);
      if (world.pausing.delete(phase)) {
        return Effect.fail(
          new RateLimitError({
            message: "rate limited",
            rawMessage: "429 rate limited",
            phaseId: phase,
          }),
        );
      }
      const n = phase.slice("phase-".length);
      return Effect.sync(() => {
        mkdirSync(join(options.cwd, "src"), { recursive: true });
        writeFileSync(join(options.cwd, "src", `step-${n}.ts`), `export const step = ${n};\n`);
        if (world.acceptancePair && phase === "phase-02") {
          mkdirSync(join(options.cwd, "tests"), { recursive: true });
          writeFileSync(join(options.cwd, ACCEPTANCE_FILE), "export const accept = 2;\n");
        }
        return {
          sessionId: Result.getOrThrow(decodeClaudeSessionId(`S-${n}`)),
          outputPath: "",
          finalText: "",
          structured: null,
        };
      });
    },
    resumeAgentSession: (sessionId, _prompt, options) =>
      Effect.sync(() => {
        writeFileSync(join(options.cwd, ".phax-context", "phase-handoff.md"), HANDOFF);
        return { sessionId, outputPath: "", finalText: "", structured: null };
      }),
    complete: unused,
    probe: unused,
    captureTranscript: () =>
      Effect.succeed({ status: "missing", reason: "not-found", detail: "not played here" }),
  };
}

/** Every session recorded, then played by the fake, or by the real backend for Vibe's when
 *  `world.realVibe` is set. Every other operation is the real backend's. */
function routedBackend(real: BackendOps): BackendOps {
  const fake = fakeBackend();
  const toReal = (options: AgentRunOptions): boolean =>
    world.realVibe && options.provider === "mistral-vibe";
  return {
    ...real,
    complete: fake.complete,
    probe: fake.probe,
    captureTranscript: fake.captureTranscript,
    runAgent: (prompt, options) => {
      world.sessions.push(`run ${phaseOf(options)} ${options.provider}`);
      return toReal(options) ? real.runAgent(prompt, options) : fake.runAgent(prompt, options);
    },
    resumeAgentSession: (sessionId, prompt, options) => {
      world.sessions.push(`resume ${phaseOf(options)} ${options.provider}`);
      return toReal(options)
        ? real.resumeAgentSession(sessionId, prompt, options)
        : fake.resumeAgentSession(sessionId, prompt, options);
    },
  };
}

interface PausedRunOptions {
  /** The phase the run pauses at (its first session hits a rate limit); phase-03 by default. */
  readonly pauseAt?: "phase-01" | "phase-03";
  /** The model of the phase the run pauses at; the fixture's Claude model, like the other
   *  phases', when undefined. */
  readonly pausedModel?: string;
  /** Whether phase-02 is an acceptance phase passed by phase-03. */
  readonly acceptancePair?: boolean;
}

interface PausedRun {
  readonly runRef: string;
  readonly runPath: string;
  readonly vibeHome: string;
  call(argv: ReadonlyArray<string>): Promise<RunnerCallResult>;
  cleanup(): void;
}

/** The built-in providers.json with every provider enabled, Vibe's executable the fake one. */
function providersJson(vibeExecutable: string): string {
  const config: ProviderConfig = {
    ...DEFAULT_PROVIDER_CONFIG,
    providers: Object.fromEntries(
      Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([id, entry]) => [
        id,
        {
          ...entry,
          enabled: true,
          ...(id === "mistral-vibe" ? { executable: vibeExecutable } : {}),
        },
      ]),
    ),
  };
  return JSON.stringify(config, null, 2) + "\n";
}

/** An acceptance provider that reads its request and answers a passing gate report. */
function writeAcceptanceProvider(dir: string): string {
  const path = join(dir, "accept-provider");
  const report = JSON.stringify({
    $schema: currentSchemaUrl("gate-report"),
    outcome: "checked",
    findings: [],
    review: [],
  });
  writeFileSync(
    path,
    [
      `#!${process.execPath}`,
      "process.stdin.resume();",
      `process.stdin.on("end", () => process.stdout.write(${JSON.stringify(report)}));`,
      "",
    ].join("\n"),
  );
  chmodSync(path, 0o755);
  return path;
}

const readJson = (path: string): Record<string, unknown> =>
  parseJsonObject(readFileSync(path, "utf8"));

/**
 * The `foo` run of the `acme` project (three phases, secure, priority claude-code then
 * mistral-vibe), started by `phax run` and paused as `rate_limited` before phase-03 once phase-01
 * and phase-02 committed, or at phase-01's first session with `pauseAt: "phase-01"`. The
 * process's working directory is the repository until `cleanup`.
 */
async function createPausedRun(options: PausedRunOptions = {}): Promise<PausedRun> {
  const restoreGit = isolateGit();
  const isolation = isolatePhaxHome();
  const origCwd = process.cwd();
  let repo: PreflightRepo | undefined;
  const homes = realpathSync(mkdtempSync(join(tmpdir(), "phax-refused-resume-homes-")));
  const cleanup = (): void => {
    world.pausing.clear();
    world.acceptancePair = false;
    world.realVibe = false;
    process.chdir(origCwd);
    removePreflightRepo(repo);
    removeTempDir(homes);
    isolation.restore();
    restoreGit();
  };
  try {
    const phaxHome = join(homes, "phax");
    const codexHome = join(homes, "codex");
    const vibeHome = join(homes, "vibe");
    for (const dir of [phaxHome, codexHome, vibeHome]) mkdirSync(dir, { recursive: true });
    const vibe = writeFakeVibe(join(homes, "vibe-bin"), {
      exportText: vibe3ExportText(VIBE3_EXPORT_SHORT),
      turnWrites: [[{ path: "src/step-03.ts", content: "export const step = 3;\n" }]],
    });
    writeFileSync(
      join(phaxHome, "model-routing.json"),
      JSON.stringify(
        { ...DEFAULT_MODEL_ROUTING, providerPriority: ["claude-code", "mistral-vibe"] },
        null,
        2,
      ) + "\n",
    );
    writeFileSync(join(phaxHome, "providers.json"), providersJson(vibe.executable));
    const env = { PHAX_HOME: phaxHome, CODEX_HOME: codexHome, VIBE_HOME: vibeHome };

    const pair = options.acceptancePair === true;
    const pauseAt = options.pauseAt ?? "phase-03";
    const pausedPhase =
      options.pausedModel === undefined ? {} : { model: options.pausedModel, effort: "high" };
    const r = createPreflightRepo({
      config: {
        security: { profile: "secure" },
        ...(pair ? { acceptance: { command: writeAcceptanceProvider(homes) } } : {}),
      },
      plan: {
        phases: [
          pauseAt === "phase-01" ? pausedPhase : {},
          pair
            ? {
                headerLines: [
                  "**Acceptance phase:** passed by phase-03",
                  `**Acceptance test files:** \`${ACCEPTANCE_FILE}\``,
                ],
                plannedFilesToCreate: [ACCEPTANCE_FILE, "src/step-02.ts"],
              }
            : {},
          pauseAt === "phase-03" ? pausedPhase : {},
        ],
      },
      files: { ".gitignore": ".phax-context/\n" },
    });
    repo = r;
    process.chdir(r.repo);

    const runRef = `${r.namespace}.foo`;
    const runPath = join(r.stateRoot, "runs", runRef);
    const call = (argv: ReadonlyArray<string>) => phaxCall(argv, { env });

    world.sessions.length = 0;
    world.pausing.clear();
    world.pausing.add(pauseAt);
    world.acceptancePair = pair;
    world.realVibe = false;
    const paused = await call(["run", "--plan", "plan.md"]);
    const runStatusPath = join(runPath, "run-status.json");
    const state = existsSync(runStatusPath) ? readJson(runStatusPath)["state"] : undefined;
    if (
      paused.code === 0 ||
      state !== "rate_limited" ||
      !world.sessions.includes(
        `run ${pauseAt} ${options.pausedModel === VIBE_MODEL ? "mistral-vibe" : "claude-code"}`,
      )
    ) {
      throw new Error(
        `the run did not pause before ${pauseAt} (exit ${paused.code}, ${String(state)}, ${world.sessions.join("; ")}):\n${paused.err}`,
      );
    }
    for (const phase of pauseAt === "phase-03" ? ["phase-01", "phase-02"] : []) {
      const phaseState = readJson(join(runPath, phase, "status.json"))["state"];
      if (phaseState !== "cleaned_up" && phaseState !== "committed") {
        throw new Error(`${phase} did not commit (${String(phaseState)})`);
      }
    }
    world.sessions.length = 0;
    world.pausing.clear();

    return { runRef, runPath, vibeHome, call, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

/** The text of run-status.json and of every phase's status.json and security.json, by path. */
function runFiles(runPath: string): ReadonlyMap<string, string> {
  const files = new Map<string, string>();
  files.set("run-status.json", readFileSync(join(runPath, "run-status.json"), "utf8"));
  for (const entry of readdirSync(runPath, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const name of ["status.json", "security.json"]) {
      const path = join(runPath, entry.name, name);
      if (existsSync(path)) files.set(`${entry.name}/${name}`, readFileSync(path, "utf8"));
    }
  }
  return files;
}

/** The refused resume moved nothing: every file byte-identical, the run still rate_limited. */
function expectUnchanged(
  run: PausedRun,
  before: ReadonlyMap<string, string>,
  refused: RunnerCallResult,
): void {
  const after = runFiles(run.runPath);
  expect([...after.keys()].toSorted(), refused.err).toEqual([...before.keys()].toSorted());
  for (const [path, text] of before) expect(after.get(path), path).toBe(text);
  const status = readJson(join(run.runPath, "run-status.json"));
  const was = parseJsonObject(before.get("run-status.json") ?? "{}");
  expect(status["state"]).toBe("rate_limited");
  expect(status["stoppedReason"]).toEqual(was["stoppedReason"]);
  expect(status["lastError"]).toEqual(was["lastError"]);
  expect(status["updatedAt"]).toEqual(was["updatedAt"]);
}

/** The first session the resume asked for is `phase`'s. */
function expectResumedFrom(resumed: RunnerCallResult, phase = "phase-03"): void {
  expect(world.sessions[0], resumed.err).toMatch(new RegExp(`^run ${phase} `));
}

let run: PausedRun | undefined;

afterEach(() => {
  run?.cleanup();
  run = undefined;
});

describe(
  "a resume refused at the restarted phase leaves the run as it was",
  { timeout: 120_000 },
  () => {
    // ac-refused-resume-unchanged: Vibe confinement
    it("refuses a Vibe phase-03 beside a user accept-edits agent with exit 11, changes no file, and resumes once the agent is gone", async () => {
      run = await createPausedRun({ pausedModel: VIBE_MODEL });
      world.realVibe = true;
      const override = join(run.vibeHome, "agents", "accept-edits.toml");
      mkdirSync(join(run.vibeHome, "agents"), { recursive: true });
      writeFileSync(override, 'name = "accept-edits"\n');
      const before = runFiles(run.runPath);

      const refused = await run.call(["resume", run.runRef, "--yes"]);

      expect(refused.code, refused.err).toBe(11);
      expect(refused.err).toContain(`${override} replaces Vibe's built-in accept-edits agent`);
      expectUnchanged(run, before, refused);

      rmSync(override);
      world.sessions.length = 0;
      const resumed = await run.call(["resume", run.runRef, "--yes"]);
      expectResumedFrom(resumed);
    });

    // ac-refused-resume-unchanged: a resume restarting at phase-01, where the run's start (its
    // branch, its gate profile) is run again only once the restart check passed
    it("refuses a Vibe phase-01 beside a user accept-edits agent with exit 11, changes no file, and resumes once the agent is gone", async () => {
      run = await createPausedRun({ pauseAt: "phase-01", pausedModel: VIBE_MODEL });
      world.realVibe = true;
      const override = join(run.vibeHome, "agents", "accept-edits.toml");
      mkdirSync(join(run.vibeHome, "agents"), { recursive: true });
      writeFileSync(override, 'name = "accept-edits"\n');
      const before = runFiles(run.runPath);

      const refused = await run.call(["resume", run.runRef, "--yes"]);

      expect(refused.code, refused.err).toBe(11);
      expect(refused.err).toContain(`${override} replaces Vibe's built-in accept-edits agent`);
      expectUnchanged(run, before, refused);

      rmSync(override);
      world.sessions.length = 0;
      const resumed = await run.call(["resume", run.runRef, "--yes"]);
      expectResumedFrom(resumed, "phase-01");
    });

    // ac-refused-resume-unchanged: missing acceptance commit
    it("refuses a passing phase-03 whose acceptance phase noted no commit with exit 11, changes no file, and resumes once the commit is noted again", async () => {
      run = await createPausedRun({ acceptancePair: true });
      const phase02Status = join(run.runPath, "phase-02", "status.json");
      const noted = readFileSync(phase02Status, "utf8");
      const { commitHash: _dropped, ...unnoted } = parseJsonObject(noted);
      writeFileSync(phase02Status, JSON.stringify(unnoted, null, 2) + "\n");
      const before = runFiles(run.runPath);

      const refused = await run.call(["resume", run.runRef, "--yes"]);

      expect(refused.code, refused.err).toBe(11);
      expect(refused.err).toContain(
        'Cannot run passing phase "phase-03" of run "foo": its acceptance phase "phase-02"',
      );
      expectUnchanged(run, before, refused);

      writeFileSync(phase02Status, noted);
      world.sessions.length = 0;
      const resumed = await run.call(["resume", run.runRef, "--yes"]);
      expectResumedFrom(resumed);
    });
  },
);
