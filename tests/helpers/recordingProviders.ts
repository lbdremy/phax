/**
 * Fake `codex` and `vibe` executables that record what phax tells them, for the acceptance tests of
 * the provider MCP flags, marks and confinement (spec run-state-truth, ac-codex-mcp-off,
 * ac-codex-allowlist, ac-codex-own-settings, ac-codex-allowlist-refused, ac-unsafe-mcp-marked,
 * ac-vibe-allowlist-narrowed, ac-vibe-local-only, ac-codex-capability).
 *
 * `writeRecordingProviders(dir)` writes both into `dir/bin`. Each invocation appends one JSON line
 * `{ executable, argv, cwd, env }` to `dir/recorded.jsonl` (`recordPath`), `env` holding only the
 * variables the caller named (`envKeys`) plus `CODEX_HOME`, `VIBE_HOME` and every `VIBE_*` one, as
 * the process saw them. Then each answers a minimal successful session:
 * - `codex --version` prints a version;
 * - `codex exec …` (a first session) writes the phase's planned file `src/step-NN.ts` in its cwd
 *   (a phase worktree, named after its phase `phase-NN`), and `codex exec resume <id> …` fills the
 *   phase's handoff draft; both print codex's `--json` events (thread started, one agent message, turn
 *   completed) under the session id, a new one on a first session;
 * - `vibe` hands every invocation to the Vibe 3.1.3 stand-in of tests/helpers/vibe3Fixtures.ts
 *   (`--version`, the stream and the export whose `config` reads back the flags and `VIBE_*`
 *   variables it was given), after writing the planned file on a first `-p` turn and filling the
 *   handoff draft on a `--resume` turn.
 *
 * It also writes `dir/codex-home/config.toml`, a user's own Codex configuration declaring an MCP
 * server (`[mcp_servers.fake_user]`), a `profile` and a `model_provider`, and an empty
 * `dir/vibe-home`: a test points CODEX_HOME and VIBE_HOME at them, and providers.json's
 * `executable` of codex-cli and mistral-vibe at `codexPath` and `vibePath`.
 *
 * `createProviderWorld` builds the rest of a `phax run`: a temporary git repository
 * (createPreflightRepo, the plan `Foo` at plan.md, a separate temporary state root), a temporary
 * PHAX_HOME whose providers.json enables the providers the test routes to and whose
 * model-routing.json lists its priority, CODEX_HOME and VIBE_HOME set in the process environment
 * (the provider processes inherit it) and handed to the runner, HOME moved to a temporary home
 * (isolatePhaxHome) and git isolated from the person's configuration (isolateGit). A suite using it
 * declares three hoisted mocks: `node:os` (isolatePhaxHome), the telemetry configuration (off), and
 * the provider backend, which answers `recordingBackend(real)` over the real one:
 *
 *   vi.mock("node:os", async (importOriginal) =>
 *     (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()));
 *   vi.mock("../../src/app/loadTelemetryConfig.js", …loadTelemetryConfig → { enabled: false });
 *   vi.mock("../../src/infra/providers/dispatcher.js", …makeNodeBackendLayer → the real layer,
 *     mapped through (await import("../helpers/recordingProviders.js")).recordingBackend);
 *
 * `recordingBackend` plays Claude Code sessions itself (no `claude` runs: a first session writes
 * the planned file, a resumed one the handoff; `claudeArgvs` records the argv the adapter's
 * `buildArgs` gives each) and hands Codex and Vibe sessions, and every other
 * operation, to the real backend, which spawns the fakes. A phase named in `pausing` hits a rate
 * limit on its next first session instead, whatever its provider; a phase named in
 * `silentHandoffs` leaves its draft unfilled through its next Claude Code handoff turn and both
 * corrective resumes.
 *
 * Nothing reads ~/.phax, ~/.claude, ~/.codex, ~/.vibe or the global git config.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Effect, Result } from "effect";
import { vi } from "vitest";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { RateLimitError } from "../../src/domain/errors.js";
import { buildArgs as buildClaudeArgs } from "../../src/infra/providers/claudeCode.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import type { ProviderId } from "../../src/domain/routing/types.js";
import { fillHandoffDraftIn } from "../../src/infra/fakes/backend.js";
import type { AgentRunOptions, BackendOps } from "../../src/ports/backend.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import {
  createPreflightRepo,
  type PreflightRepo,
  removePreflightRepo,
} from "../integration/helpers/preflightRepo.js";
import { isolateGit } from "./isolateGit.js";
import { isolatePhaxHome } from "./isolatePhaxHome.js";
import { parseJsonObject } from "./legacyRunFixture.js";
import { phaxCall, type RunnerCallResult } from "./runnerCall.js";
import { removeTempDir } from "./tempGit.js";
import { VIBE3_EXPORT_SHORT, vibe3ExportText, writeFakeVibe } from "./vibe3Fixtures.js";

// ── The user's own Codex configuration ─────────────────────────────────────

/** The MCP server the user's config.toml declares. */
export const USER_CODEX_MCP_SERVER = "fake_user";
/** The profile the user's config.toml selects. */
export const USER_CODEX_PROFILE = "fake_user_profile";
/** The model provider the user's config.toml selects. */
export const USER_CODEX_MODEL_PROVIDER = "fake_user_provider";

/** A user's ~/.codex/config.toml: one MCP server, a selected profile and model provider. */
const USER_CODEX_CONFIG = [
  `profile = "${USER_CODEX_PROFILE}"`,
  `model_provider = "${USER_CODEX_MODEL_PROVIDER}"`,
  "",
  `[profiles.${USER_CODEX_PROFILE}]`,
  'model = "fake-user-model"',
  "",
  `[model_providers.${USER_CODEX_MODEL_PROVIDER}]`,
  'name = "Fake user provider"',
  'base_url = "https://fake-provider.example/v1"',
  "",
  `[mcp_servers.${USER_CODEX_MCP_SERVER}]`,
  'command = "fake-user-mcp"',
  'args = ["--serve"]',
  "",
].join("\n");

// ── The fakes ──────────────────────────────────────────────────────────────

/** A handoff with the four sections phax requires. */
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

/** One invocation of a fake, as it recorded itself. */
export interface RecordedInvocation {
  readonly executable: "codex" | "vibe";
  readonly argv: readonly string[];
  readonly cwd: string;
  /** The named variables, CODEX_HOME, VIBE_HOME and every VIBE_* one, as the process saw them. */
  readonly env: Readonly<Record<string, string>>;
}

export interface RecordingProviders {
  /** The directory holding `codex` and `vibe`. */
  readonly binDir: string;
  readonly codexPath: string;
  readonly vibePath: string;
  /** A CODEX_HOME whose config.toml is a user's own Codex configuration. */
  readonly codexHome: string;
  /** An empty VIBE_HOME. */
  readonly vibeHome: string;
  /** The JSON-lines file every invocation is appended to. */
  readonly recordPath: string;
  /** Every invocation of either fake, in order. */
  invocations(): readonly RecordedInvocation[];
  /** Every Codex session turn (`codex exec …`, a resume included), in order. */
  codexTurns(): readonly RecordedInvocation[];
  /** Every Vibe `-p` turn (no `--version` read), in order. */
  vibeTurns(): readonly RecordedInvocation[];
}

// Shared by both fakes: the record line, and the files a turn writes in its cwd.
const RECORD = `
const fs = require("node:fs");
const path = require("node:path");
const here = path.dirname(process.argv[1]);
const args = process.argv.slice(2);
const keys = JSON.parse(fs.readFileSync(path.join(here, "record-keys.json"), "utf8"));
const env = {};
for (const [key, value] of Object.entries(process.env)) {
  if (keys.includes(key) || key === "CODEX_HOME" || key === "VIBE_HOME" || key.startsWith("VIBE_")) {
    env[key] = value;
  }
}
fs.appendFileSync(
  path.join(here, "..", "recorded.jsonl"),
  JSON.stringify({ executable: path.basename(process.argv[1]), argv: args, cwd: process.cwd(), env }) + "\\n",
);
// A first turn writes the phase's planned file; a resumed one fills the handoff draft phax
// prepared, as the phax handoff commands would: one delivered entry, and one justification
// naming every deviation the draft lists.
function writeTurnFiles(resumed) {
  if (resumed) {
    const draftPath = path.join(process.cwd(), ".phax-context", "handoff.json");
    let draft;
    try {
      draft = fs.lstatSync(draftPath).isFile() ? JSON.parse(fs.readFileSync(draftPath, "utf8")) : undefined;
    } catch {
      draft = undefined;
    }
    if (draft === undefined) return;
    const paths = Array.isArray(draft.deviations) ? draft.deviations.map((deviation) => deviation.path) : [];
    draft.delivered = [${JSON.stringify(HANDOFF)}];
    draft.deviationJustifications = paths.length === 0 ? [] : [{ paths, why: "fake handoff" }];
    fs.writeFileSync(draftPath, JSON.stringify(draft, null, 2) + "\\n");
    return;
  }
  const phase = /^phase-(\\d+)$/.exec(path.basename(process.cwd()));
  if (phase === null) return;
  fs.mkdirSync(path.join(process.cwd(), "src"), { recursive: true });
  fs.writeFileSync(path.join(process.cwd(), "src", "step-" + phase[1] + ".ts"), "export const step = " + Number(phase[1]) + ";\\n");
}
`;

const CODEX = `${RECORD}
if (args[0] === "--version") {
  process.stdout.write("codex-cli 0.172.0\\n");
  process.exit(0);
}
const resumed = args[0] === "exec" && args[1] === "resume";
const sessionId = resumed ? args[2] : require("node:crypto").randomUUID();
let stdin = "";
process.stdin.on("data", (chunk) => { stdin += chunk; });
process.stdin.on("end", () => {
  writeTurnFiles(resumed);
  const print = (event) => process.stdout.write(JSON.stringify(event) + "\\n");
  print({ type: "thread.started", thread_id: sessionId });
  print({ type: "turn.started" });
  print({ type: "item.completed", item: { id: "item_0", type: "agent_message", text: "done" } });
  print({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 5 } });
});
`;

const vibeWrapper = (inner: string): string => `${RECORD}
if (args.includes("-p")) writeTurnFiles(args.includes("--resume"));
const ran = require("node:child_process").spawnSync(process.execPath, [${JSON.stringify(inner)}, ...args], { stdio: "inherit" });
process.exit(ran.status === null ? 1 : ran.status);
`;

function writeExecutable(path: string, body: string): void {
  writeFileSync(path, `#!${process.execPath}\n${body}`);
  chmodSync(path, 0o755);
}

const isString = (value: unknown): value is string => typeof value === "string";

/** One line of the record file, checked to be what a fake writes. */
function recordedInvocation(line: string): RecordedInvocation {
  const { executable, argv, cwd, env } = parseJsonObject(line);
  const words = Array.isArray(argv) ? argv.filter(isString) : [];
  const variables =
    typeof env === "object" && env !== null && !Array.isArray(env)
      ? Object.entries(env).filter((entry): entry is [string, string] => isString(entry[1]))
      : [];
  if (
    (executable !== "codex" && executable !== "vibe") ||
    !Array.isArray(argv) ||
    words.length !== argv.length ||
    !isString(cwd) ||
    typeof env !== "object" ||
    env === null ||
    variables.length !== Object.keys(env).length
  ) {
    throw new Error(`not a recorded invocation: ${line}`);
  }
  return { executable, argv: words, cwd, env: Object.fromEntries(variables) };
}

/**
 * Write the recording `codex` and `vibe` into `dir/bin`, a user's Codex configuration into
 * `dir/codex-home` and an empty `dir/vibe-home`. `envKeys` names the variables recorded besides
 * CODEX_HOME, VIBE_HOME and every VIBE_* one.
 */
export function writeRecordingProviders(
  dir: string,
  options: { readonly envKeys?: readonly string[] } = {},
): RecordingProviders {
  const binDir = join(dir, "bin");
  const codexHome = join(dir, "codex-home");
  const vibeHome = join(dir, "vibe-home");
  const recordPath = join(dir, "recorded.jsonl");
  for (const path of [binDir, codexHome, vibeHome]) mkdirSync(path, { recursive: true });
  writeFileSync(join(codexHome, "config.toml"), USER_CODEX_CONFIG);
  writeFileSync(join(binDir, "record-keys.json"), JSON.stringify(options.envKeys ?? []));
  const inner = writeFakeVibe(join(dir, "vibe-inner"), {
    exportText: vibe3ExportText(VIBE3_EXPORT_SHORT),
  });
  const codexPath = join(binDir, "codex");
  const vibePath = join(binDir, "vibe");
  writeExecutable(codexPath, CODEX);
  writeExecutable(vibePath, vibeWrapper(inner.executable));
  const invocations = (): readonly RecordedInvocation[] =>
    existsSync(recordPath)
      ? readFileSync(recordPath, "utf8")
          .split("\n")
          .filter((line) => line.length > 0)
          .map(recordedInvocation)
      : [];
  return {
    binDir,
    codexPath,
    vibePath,
    codexHome,
    vibeHome,
    recordPath,
    invocations,
    codexTurns: () =>
      invocations().filter((call) => call.executable === "codex" && call.argv[0] === "exec"),
    vibeTurns: () =>
      invocations().filter((call) => call.executable === "vibe" && call.argv.includes("-p")),
  };
}

/** The values each `-c` of `argv` sets, in order. */
export function configValues(argv: readonly string[]): readonly string[] {
  return argv.flatMap((arg, at) =>
    arg === "-c" && at + 1 < argv.length ? [argv[at + 1] ?? ""] : [],
  );
}

// ── The backend ────────────────────────────────────────────────────────────

/** The phases whose next first session hits a rate limit, once, whatever their provider. */
export const pausing = new Set<string>();

/** The phases whose next Claude Code handoff turn leaves the draft unfilled through both of its
 *  corrective resumes, once. */
export const silentHandoffs = new Set<string>();

/** Every Claude Code session the backend played, as `<kind> <phase>`, in order. */
export const claudeSessions: string[] = [];

/**
 * The argv each Claude Code session the backend played would have spawned `claude` with, built by
 * the adapter's own `buildArgs` from the options the session was given, in the order of
 * `claudeSessions`.
 */
export const claudeArgvs: (readonly string[])[] = [];

/**
 * The phase's security.json as each resumed session (a handoff turn, a fix session) of any
 * provider found it when it started, in order; null when the phase had none.
 */
export const resumedPostures: (Record<string, unknown> | null)[] = [];

function recordResumedPosture(options: AgentRunOptions): void {
  const path =
    options.phaseFolderPath === undefined
      ? undefined
      : join(options.phaseFolderPath, "security.json");
  resumedPostures.push(path !== undefined && existsSync(path) ? readJson(path) : null);
}

const phaseOf = (options: AgentRunOptions): string =>
  basename(options.phaseFolderPath ?? options.cwd);

/**
 * The real backend, but for Claude Code sessions, which it plays itself (a first session writes
 * the phase's planned file, a resumed one its handoff), and for a phase in `pausing`, whose next
 * first session hits a rate limit.
 */
export function recordingBackend(real: BackendOps): BackendOps {
  return {
    ...real,
    runAgent: (prompt, options) => {
      const phase = phaseOf(options);
      if (pausing.delete(phase)) {
        return Effect.fail(
          new RateLimitError({
            message: "rate limited",
            rawMessage: "429 rate limited",
            phaseId: phase,
          }),
        );
      }
      if (options.provider !== "claude-code") return real.runAgent(prompt, options);
      claudeSessions.push(`run ${phase}`);
      claudeArgvs.push(buildClaudeArgs(options));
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
    resumeAgentSession: (sessionId, prompt, options) => {
      recordResumedPosture(options);
      if (options.provider !== "claude-code") {
        return real.resumeAgentSession(sessionId, prompt, options);
      }
      const phase = phaseOf(options);
      claudeSessions.push(`resume ${phase}`);
      claudeArgvs.push(buildClaudeArgs(options, sessionId));
      const silent = silentHandoffs.has(phase);
      // The last corrective resume of the handoff turn ends the silence.
      if (basename(options.outputJsonlPath ?? "") === "handoff-correction-02.jsonl") {
        silentHandoffs.delete(phase);
      }
      return Effect.sync(() => {
        if (!silent) fillHandoffDraftIn(options.cwd, HANDOFF);
        return { sessionId, outputPath: "", finalText: "", structured: null };
      });
    },
    captureTranscript: (request) =>
      request.provider === "claude-code"
        ? Effect.succeed({ status: "missing", reason: "not-found", detail: "not played here" })
        : real.captureTranscript(request),
  };
}

// ── A phax run ─────────────────────────────────────────────────────────────

/** One phase of the plan: its model and effort. */
export interface WorldPhase {
  readonly model: string;
  readonly effort: string;
}

export interface ProviderWorldOptions {
  /**
   * phax.json's `security` block, committed with the repository: given the world's scratch folder,
   * where a test writes the files it names (an mcp.allow file).
   */
  readonly security: (scratch: string) => Record<string, unknown>;
  /** model-routing.json's `providerPriority`; only these providers are enabled in providers.json. */
  readonly priority: readonly ProviderId[];
  /** The plan's phases, in order. */
  readonly phases: readonly WorldPhase[];
  /** Variables the fakes record besides CODEX_HOME, VIBE_HOME and every VIBE_* one. */
  readonly envKeys?: readonly string[];
}

export interface ProviderWorld {
  readonly repo: string;
  readonly stateRoot: string;
  /** A temporary folder outside the repository, for files a test writes (an mcp.allow file). */
  readonly scratch: string;
  readonly phaxHome: string;
  readonly providers: RecordingProviders;
  /** What a command is given to name the run (`acme.foo`). */
  readonly runRef: string;
  /** `<stateRoot>/runs/<runRef>`. */
  readonly runPath: string;
  /** `phax <argv>` in process, with the world's PHAX_HOME, CODEX_HOME and VIBE_HOME. */
  call(argv: ReadonlyArray<string>): Promise<RunnerCallResult>;
  /** The phase's security.json. */
  readSecurityJson(phaseId: string): Record<string, unknown>;
  /** Rewrite the main checkout's phax.json with `security` set to `security`, uncommitted. */
  setSecurity(security: Record<string, unknown>): void;
  /** Put the working directory, HOME, the environment and git back; remove every temporary folder. */
  cleanup(): void;
}

/** The built-in providers.json with only `enabled` on, codex and vibe the recording fakes. */
function providersJson(enabled: readonly ProviderId[], fakes: RecordingProviders): string {
  const config: ProviderConfig = {
    ...DEFAULT_PROVIDER_CONFIG,
    providers: Object.fromEntries(
      Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([id, entry]) => [
        id,
        {
          ...entry,
          enabled: (enabled as readonly string[]).includes(id),
          ...(id === "codex-cli" ? { executable: fakes.codexPath } : {}),
          ...(id === "mistral-vibe" ? { executable: fakes.vibePath } : {}),
        },
      ]),
    ),
  };
  return JSON.stringify(config, null, 2) + "\n";
}

const readJson = (path: string): Record<string, unknown> =>
  parseJsonObject(readFileSync(path, "utf8"));

/**
 * The `foo` run of the `acme` project, ready for `phax run --plan plan.md`. The process's working
 * directory is the repository until `cleanup`.
 */
export function createProviderWorld(options: ProviderWorldOptions): ProviderWorld {
  const restoreGit = isolateGit();
  const isolation = isolatePhaxHome();
  const origCwd = process.cwd();
  let repo: PreflightRepo | undefined;
  const homes = realpathSync(mkdtempSync(join(tmpdir(), "phax-recording-providers-")));
  const cleanup = (): void => {
    pausing.clear();
    silentHandoffs.clear();
    claudeSessions.length = 0;
    claudeArgvs.length = 0;
    resumedPostures.length = 0;
    vi.unstubAllEnvs();
    process.chdir(origCwd);
    removePreflightRepo(repo);
    removeTempDir(homes);
    isolation.restore();
    restoreGit();
  };
  try {
    const phaxHome = join(homes, "phax");
    const scratch = join(homes, "scratch");
    for (const dir of [phaxHome, scratch]) mkdirSync(dir, { recursive: true });
    const providers = writeRecordingProviders(
      join(homes, "providers"),
      options.envKeys === undefined ? {} : { envKeys: options.envKeys },
    );
    writeFileSync(
      join(phaxHome, "model-routing.json"),
      JSON.stringify({ ...DEFAULT_MODEL_ROUTING, providerPriority: options.priority }, null, 2) +
        "\n",
    );
    writeFileSync(join(phaxHome, "providers.json"), providersJson(options.priority, providers));
    // The provider processes inherit the process environment; the runner decodes its own.
    vi.stubEnv("CODEX_HOME", providers.codexHome);
    vi.stubEnv("VIBE_HOME", providers.vibeHome);
    const env = {
      PHAX_HOME: phaxHome,
      CODEX_HOME: providers.codexHome,
      VIBE_HOME: providers.vibeHome,
    };

    const r = createPreflightRepo({
      config: { security: options.security(scratch) },
      plan: { phases: options.phases.map(({ model, effort }) => ({ model, effort })) },
      files: { ".gitignore": ".phax-context/\n" },
    });
    repo = r;
    process.chdir(r.repo);
    pausing.clear();
    silentHandoffs.clear();
    claudeSessions.length = 0;
    claudeArgvs.length = 0;
    resumedPostures.length = 0;

    const runRef = `${r.namespace}.foo`;
    const runPath = join(r.stateRoot, "runs", runRef);
    return {
      repo: r.repo,
      stateRoot: r.stateRoot,
      scratch,
      phaxHome,
      providers,
      runRef,
      runPath,
      call: (argv) => phaxCall(argv, { env }),
      readSecurityJson: (phaseId) => readJson(join(runPath, phaseId, "security.json")),
      setSecurity: (security) => {
        const path = join(r.repo, "phax.json");
        writeFileSync(path, JSON.stringify({ ...readJson(path), security }, null, 2) + "\n");
      },
      cleanup,
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}

/** The entries under `<stateRoot>/runs/` and under `<stateRoot>/worktrees/`. */
export function stateEntries(stateRoot: string): {
  readonly runs: readonly string[];
  readonly worktrees: readonly string[];
} {
  const list = (dir: string): readonly string[] => (existsSync(dir) ? readdirSync(dir) : []);
  return { runs: list(join(stateRoot, "runs")), worktrees: list(join(stateRoot, "worktrees")) };
}
