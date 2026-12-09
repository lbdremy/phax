/**
 * A current run, recorded by `phax run`, paused before one of its phases, for the acceptance tests
 * of a resume that runs with the recorded mode and priority (spec run-state-truth,
 * ac-secure-flag-over-unsafe-config, ac-drift-warned, ac-isolated-refused, ac-priority-kept,
 * ac-routing-drift-warned, ac-priority-flag-replaces).
 *
 * The run is built through `phax run` only: phaxCall runs phax's whole program through the runner
 * from a temporary git repository (createPreflightRepo: phax.json `name: "acme"` with the chosen
 * `security.profile`, a separate temporary state root, the three-phase plan `Foo` at plan.md),
 * with a temporary PHAX_HOME whose model-routing.json lists the chosen provider priority and whose
 * providers.json enables every provider, temporary CODEX_HOME and VIBE_HOME, HOME moved to a
 * temporary home (isolatePhaxHome) and git isolated from the person's configuration
 * (isolateGit). The fake provider (`recordedRunBackend`) writes each phase's planned file and,
 * on a resumed session, its handoff, so a phase commits; the first session of a phase named in
 * `pauseBefore` hits a rate limit instead, which pauses the run as `rate_limited` there.
 *
 * Sessions are observed through the Backend port: every session the fake provider is asked for is
 * recorded in `providerSessions` with the options phax gave it (`provider`, `security.mode`) and
 * the run's run-status.json as it stood when the session was asked for.
 *
 * A suite using it declares three hoisted mocks: `node:os` (isolatePhaxHome), the telemetry
 * configuration (off), and the provider backend, which answers `recordedRunBackend()`:
 *
 *   vi.mock("node:os", async (importOriginal) =>
 *     (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()));
 *   vi.mock("../../src/app/loadTelemetryConfig.js", …loadTelemetryConfig → { enabled: false });
 *   vi.mock("../../src/infra/providers/dispatcher.js", …makeNodeBackendLayer →
 *     Layer.succeed(Backend, (await import("../helpers/recordedRunFixture.js")).recordedRunBackend()));
 *
 * Nothing reads ~/.phax, ~/.claude, ~/.codex, ~/.vibe or the global git config.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { Effect, Result } from "effect";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { AgentInvocationError, RateLimitError } from "../../src/domain/errors.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import type { ProviderId } from "../../src/domain/routing/types.js";
import { fillHandoffDraftIn } from "../../src/infra/fakes/backend.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import type { AgentRunOptions, BackendOps } from "../../src/ports/backend.js";
import {
  createPreflightRepo,
  type PreflightRepo,
  removePreflightRepo,
} from "../integration/helpers/preflightRepo.js";
import { isolateGit } from "./isolateGit.js";
import { isolatePhaxHome } from "./isolatePhaxHome.js";
import { parseJsonObject } from "./legacyRunFixture.js";
import { phaxCall, type RunnerCallOptions, type RunnerCallResult } from "./runnerCall.js";
import { removeTempDir } from "./tempGit.js";

/** A phax.json `security.profile`. */
type SecurityProfile = "secure" | "unsafe" | "isolated";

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

/** One agent session the fake provider was asked for. */
export interface RecordedSession {
  /** A first session (`run`) or a resumed one (`resume`: a fix or handoff turn). */
  readonly kind: "run" | "resume";
  /** The phase folder's name (`phase-02`). */
  readonly phase: string;
  /** The provider phax routed the session to. */
  readonly provider: ProviderId;
  /** The security mode phax gave the session. */
  readonly mode: string;
  /** The run's run-status.json when the session was asked for, or null when it was not found. */
  readonly runStatus: Record<string, unknown> | null;
}

/**
 * Every agent session the fake provider was asked for, in order. The fixture empties it once the
 * run is paused, so it holds only what later calls started.
 */
export const providerSessions: RecordedSession[] = [];

/** The phases whose next first session hits a rate limit. */
const pausing = new Set<string>();

const phaseOf = (options: AgentRunOptions): string =>
  basename(options.phaseFolderPath ?? options.cwd);

/** The run's run-status.json beside the phase folder the session was given, if any. */
function runStatusAt(options: AgentRunOptions): Record<string, unknown> | null {
  if (options.phaseFolderPath === undefined) return null;
  const path = join(dirname(options.phaseFolderPath), "run-status.json");
  return existsSync(path) ? parseJsonObject(readFileSync(path, "utf8")) : null;
}

function record(kind: RecordedSession["kind"], options: AgentRunOptions): string {
  const phase = phaseOf(options);
  providerSessions.push({
    kind,
    phase,
    provider: options.provider,
    mode: options.security.mode,
    runStatus: runStatusAt(options),
  });
  return phase;
}

/**
 * The fake provider every session of the suite reaches: a phase's first session writes its
 * planned file (`src/step-NN.ts`), and a resumed session writes the phase's handoff; the first
 * session of a phase named by `pauseBefore` hits a rate limit instead, once. Every session is
 * recorded in `providerSessions`.
 */
export function recordedRunBackend(): BackendOps {
  const unused = () => Effect.fail(new AgentInvocationError({ message: "not played here" }));
  return {
    runAgent: (_prompt, options) => {
      const phase = record("run", options);
      if (pausing.delete(phase)) {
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
        return {
          sessionId: Result.getOrThrow(decodeClaudeSessionId(`S-${n}`)),
          outputPath: "",
          finalText: "",
          structured: null,
        };
      });
    },
    resumeAgentSession: (sessionId, _prompt, options) => {
      record("resume", options);
      return Effect.sync(() => {
        fillHandoffDraftIn(options.cwd, HANDOFF);
        return { sessionId, outputPath: "", finalText: "", structured: null };
      });
    },
    complete: unused,
    confinementRefusal: () => Effect.succeed(null),
    probe: unused,
    captureTranscript: () =>
      Effect.succeed({ status: "missing", reason: "not-found", detail: "not played here" }),
  };
}

export interface RecordedRunOptions {
  /** phax.json's `security.profile` when the run starts. */
  readonly profile: "secure" | "unsafe";
  /** model-routing.json's `providerPriority` in the home when the run starts. */
  readonly homePriority: ReadonlyArray<ProviderId>;
  /** The flags `phax run --plan plan.md` is given (`--security`, `--provider-priority`). */
  readonly runFlags?: ReadonlyArray<string>;
  /** The phase the run pauses before (its first session hits a rate limit); phase-02 by default. */
  readonly pauseBefore?: string;
}

export interface RecordedRun {
  /** The repository (the main checkout, the process's working directory while the run lives). */
  readonly repo: string;
  readonly stateRoot: string;
  /** The PHAX_HOME every call is given. */
  readonly phaxHome: string;
  /** What a command is given to name the run (its qualified name, `acme.foo`). */
  readonly runRef: string;
  /** `<stateRoot>/runs/<runRef>`. */
  readonly runPath: string;
  readonly runStatusPath: string;
  /** The ids of the plan's phases, in order. */
  readonly phaseIds: ReadonlyArray<string>;
  /** `phax <argv>` in process, with the fixture's PHAX_HOME, CODEX_HOME and VIBE_HOME. */
  call(argv: ReadonlyArray<string>, options?: RunnerCallOptions): Promise<RunnerCallResult>;
  /** The run's run-status.json. */
  readRunStatus(): Record<string, unknown>;
  /** The phase's security.json, or null when the phase has none. */
  readSecurityJson(phaseId: string): Record<string, unknown> | null;
  /** Rewrite the main checkout's phax.json with `security.profile` set to `profile`, uncommitted. */
  setProfile(profile: SecurityProfile): void;
  /** Rewrite the home's model-routing.json with `providerPriority` set to `providers`. */
  setHomePriority(providers: ReadonlyArray<ProviderId>): void;
  /** Make the next first session of each of `phaseIds` hit a rate limit, once. */
  pauseBefore(...phaseIds: ReadonlyArray<string>): void;
  /** Put the working directory, HOME and git back and remove every temporary folder. */
  cleanup(): void;
}

function readJson(path: string): Record<string, unknown> {
  return parseJsonObject(readFileSync(path, "utf8"));
}

/** The built-in providers.json with every provider enabled, so any priority can route. */
function everyProviderEnabled(): ProviderConfig {
  return {
    ...DEFAULT_PROVIDER_CONFIG,
    providers: Object.fromEntries(
      Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([id, entry]) => [
        id,
        { ...entry, enabled: true },
      ]),
    ),
  };
}

function writeHomePriority(phaxHome: string, providers: ReadonlyArray<ProviderId>): void {
  writeFileSync(
    join(phaxHome, "model-routing.json"),
    JSON.stringify({ ...DEFAULT_MODEL_ROUTING, providerPriority: providers }, null, 2) + "\n",
  );
}

/**
 * The `foo` run of the `acme` project (three phases), started by `phax run` with `options`, paused
 * as `rate_limited` before `options.pauseBefore` once every earlier phase committed. The process's
 * working directory is the repository until `cleanup`.
 */
export async function createRecordedRun(options: RecordedRunOptions): Promise<RecordedRun> {
  const restoreGit = isolateGit();
  const isolation = isolatePhaxHome();
  const origCwd = process.cwd();
  let repo: PreflightRepo | undefined;
  const homes = realpathSync(mkdtempSync(join(tmpdir(), "phax-recorded-run-homes-")));
  const cleanup = (): void => {
    pausing.clear();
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
    writeHomePriority(phaxHome, options.homePriority);
    writeFileSync(
      join(phaxHome, "providers.json"),
      JSON.stringify(everyProviderEnabled(), null, 2) + "\n",
    );
    const env = { PHAX_HOME: phaxHome, CODEX_HOME: codexHome, VIBE_HOME: vibeHome };

    const r = createPreflightRepo({
      config: { security: { profile: options.profile } },
      plan: { phases: [{}, {}, {}] },
      files: { ".gitignore": ".phax-context/\n" },
    });
    repo = r;
    process.chdir(r.repo);

    const runRef = `${r.namespace}.foo`;
    const runPath = join(r.stateRoot, "runs", runRef);
    const runStatusPath = join(runPath, "run-status.json");
    const phaseIds: ReadonlyArray<string> = ["phase-01", "phase-02", "phase-03"];
    const pauseAt = options.pauseBefore ?? "phase-02";
    const call = (argv: ReadonlyArray<string>, callOptions: RunnerCallOptions = {}) =>
      phaxCall(argv, { ...callOptions, env: { ...env, ...callOptions.env } });

    providerSessions.length = 0;
    pausing.clear();
    pausing.add(pauseAt);
    const paused = await call(["run", "--plan", "plan.md", ...(options.runFlags ?? [])]);
    const runStatus = existsSync(runStatusPath) ? readJson(runStatusPath) : {};
    if (
      paused.code === 0 ||
      runStatus["state"] !== "rate_limited" ||
      !providerSessions.some((s) => s.kind === "run" && s.phase === pauseAt)
    ) {
      throw new Error(
        `the recorded run fixture did not pause before ${pauseAt} (exit ${paused.code}):\n${paused.err}`,
      );
    }
    for (const phase of phaseIds.slice(0, phaseIds.indexOf(pauseAt))) {
      const state = readJson(join(runPath, phase, "status.json"))["state"];
      if (state !== "cleaned_up" && state !== "committed") {
        throw new Error(`the recorded run fixture's ${phase} did not commit (${String(state)})`);
      }
    }
    providerSessions.length = 0;
    pausing.clear();

    return {
      repo: r.repo,
      stateRoot: r.stateRoot,
      phaxHome,
      runRef,
      runPath,
      runStatusPath,
      phaseIds,
      call,
      readRunStatus: () => readJson(runStatusPath),
      readSecurityJson: (phaseId) => {
        const path = join(runPath, phaseId, "security.json");
        return existsSync(path) ? readJson(path) : null;
      },
      setProfile: (profile) => {
        const path = join(r.repo, "phax.json");
        const config = readJson(path);
        const security = config["security"];
        writeFileSync(
          path,
          JSON.stringify(
            {
              ...config,
              security: {
                ...(typeof security === "object" && security !== null ? security : {}),
                profile,
              },
            },
            null,
            2,
          ) + "\n",
        );
      },
      setHomePriority: (providers) => writeHomePriority(phaxHome, providers),
      pauseBefore: (...ids) => {
        for (const id of ids) pausing.add(id);
      },
      cleanup,
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}
