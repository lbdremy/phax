import { Effect, Result } from "effect";
import { execFile, spawn } from "node:child_process";
import { realpathSync, type WriteStream } from "node:fs";
import { access, readdir, readFile, rm } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import type {
  AgentRunOptions,
  AgentRunResult,
  CompletionOptions,
  CompletionResult,
  TranscriptRead,
  TranscriptRequest,
} from "../../ports/backend.js";
import { FsError } from "../../ports/fs.js";
import {
  AgentInvocationError,
  type AgentSessionFailedError,
  type RateLimitError,
  SecurityEnforcementError,
  type UsageLimitError,
} from "../../domain/errors.js";
import { vibeExportDirOf, vibeExportFileOf } from "../../domain/records/usage.js";
import { sessionFailureError } from "../../domain/session/failureError.js";
import {
  readVibeOutcome,
  type SessionEnd,
  type VibeExportRead,
} from "../../domain/session/outcome.js";
import {
  buildSealedVibeFlags,
  buildVibeFlags,
  isConfinedVibeSession,
  VIBE_PROJECT_CONFIG_DIRS,
  vibeAcceptEditsOverrideRefusal,
  vibeConfigMismatch,
  vibeExtraRootConfigRefusal,
  vibeExtraRoots,
  type VibeFlags,
  type VibeFlagsInput,
} from "../../domain/session/vibeFlags.js";
import {
  vibeAgentPathsOf,
  vibeAgentPathsUnreadableRefusal,
} from "../../domain/session/vibeAgentPaths.js";
import { decodeVibeOutcomeText } from "../../schemas/vibeExport.js";
import { createPrivateWriteStream, mkdirPrivate } from "../privateFiles.js";
import {
  findVibeStreamHead,
  parseVibeVersion,
  type VibeVersion,
} from "../../schemas/vibeOutput.js";
import { persistSessionId } from "./sessionWriter.js";
import { answerSessionId, failSession, sessionEndOf, writeAgentErrorLog } from "./agentErrorLog.js";
import { captureFromStore, isAbsence, notFound } from "./transcriptStore.js";

type VibeProviderEntry = {
  readonly executable: string;
  readonly defaultAgent?: string | undefined;
};

function wrapFsError(err: unknown): FsError {
  return new FsError({
    message: err instanceof Error ? err.message : String(err),
    cause: err,
  });
}

interface SpawnResult {
  readonly lines: string[];
  readonly stderr: string;
  /** How the process ended: its exit code, the signal that stopped it, or the spawn timeout. */
  readonly end: SessionEnd;
}

// Each invocation carries its own confinement, built by `buildVibeFlags`
// (src/domain/session/vibeFlags.ts); no Vibe config file is written. A secure
// session runs under `--agent accept-edits`, scoped to `--workdir` plus one
// `--add-dir` per extra writable root, with VIBE_OUTSIDE_WORKDIR=deny,
// VIBE_BYPASS_TOOL_PERMISSIONS=false and a VIBE_TOOLS that allowlists exactly
// the phase's agent commands for bash and empties every file tool's allowlist,
// so a looser user config cannot widen it. The provider entry's `defaultAgent`
// applies to unsafe sessions only, which keep auto-approve and `--trust`.
// Network scoping has no per-invocation surface: the resolved policy is
// recorded in security.json.
//
// What the environment cannot hold is checked around the turn. Before it, a
// confined session is refused when a user `accept-edits` profile would replace
// Vibe's built-in one, and a secure one when an --add-dir root holds Vibe
// config (Vibe trusts and loads it). After it, the config the turn ran with
// (its export's `config`) is read back against what phax set, and a turn that
// ran under anything else is refused: a resumed session can bring back the
// agent it last ran with.
function vibeFlagsInputOf(
  entry: Pick<VibeProviderEntry, "defaultAgent">,
  options: AgentRunOptions,
): VibeFlagsInput {
  return {
    security: options.security,
    cwd: options.cwd,
    agentCommands: options.agentCommands ?? [],
    unsafeAgent: entry.defaultAgent,
    readOnly: options.readOnly,
    ...(options.protectedPaths === undefined
      ? {}
      : {
          protectedPaths: { root: resolveWorktreeRoot(options.cwd), list: options.protectedPaths },
        }),
  };
}

// Vibe's fnmatch compares resolved paths (macOS `/var` is `/private/var`), so
// the protected entries sit under the worktree's realpath. A root that cannot
// be resolved is used as given. `cwd` and `--workdir` stay as given.
function resolveWorktreeRoot(cwd: string): string {
  try {
    return realpathSync(cwd);
  } catch {
    return cwd;
  }
}

function vibeFlagsOf(entry: VibeProviderEntry, options: AgentRunOptions): VibeFlags {
  return buildVibeFlags(vibeFlagsInputOf(entry, options));
}

// Whether a Vibe config path is there for Vibe to load. One this process may
// not reach counts as absent: Vibe runs as the same user and cannot load it
// either, so a VIBE_HOME phax cannot read refuses nothing.
async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (err) {
    if (isAbsence(err) || isDenied(err)) return false;
    throw err;
  }
}

// Whether a failure is the process being refused access to a path.
function isDenied(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException).code;
  return code === "EACCES" || code === "EPERM";
}

/**
 * Why Vibe's `agent_paths` in `config` refuses a confined session: a listed directory holds an
 * `accept-edits.toml`, or the key cannot be read. A relative entry resolves against the Vibe home
 * (the config's directory). A `~` entry is not expanded, because the adapter holds no home
 * directory; it counts as unreadable, which refuses.
 */
async function agentPathsRefusalOf(config: string): Promise<string | undefined> {
  let text: string;
  try {
    text = await readFile(config, "utf8");
  } catch (err) {
    if (isAbsence(err) || isDenied(err)) return undefined;
    throw err;
  }
  const read = vibeAgentPathsOf(text);
  if (read.kind === "none") return undefined;
  if (read.kind === "unreadable") return vibeAgentPathsUnreadableRefusal(config);
  for (const entry of read.paths) {
    if (entry === "~" || entry.startsWith("~/")) return vibeAgentPathsUnreadableRefusal(config);
    const dir = isAbsolute(entry) ? entry : join(dirname(config), entry);
    const profile = join(dir, "accept-edits.toml");
    if (await exists(profile)) return vibeAcceptEditsOverrideRefusal(profile);
  }
  return undefined;
}

/**
 * Why a confined session must not start, or undefined: a user profile at
 * `override` that replaces the built-in `accept-edits`, or (secure sessions)
 * Vibe config under an --add-dir root.
 */
async function confinementRefusal(
  input: VibeFlagsInput,
  override: string | null,
  vibeConfig: string | null,
): Promise<string | undefined> {
  if (!isConfinedVibeSession(input)) return undefined;
  if (override !== null && (await exists(override))) {
    return vibeAcceptEditsOverrideRefusal(override);
  }
  const agentPathsRefusal = vibeConfig === null ? undefined : await agentPathsRefusalOf(vibeConfig);
  if (agentPathsRefusal !== undefined) return agentPathsRefusal;
  if (input.readOnly === true) return undefined;
  for (const root of vibeExtraRoots(input.security, input.cwd)) {
    for (const dir of VIBE_PROJECT_CONFIG_DIRS) {
      const path = join(root, dir);
      if (await exists(path)) {
        return vibeExtraRootConfigRefusal(path, root);
      }
    }
  }
  return undefined;
}

/**
 * Why a Vibe session started with `options` is refused before it spawns, or null: the refusals
 * `runVibeAgent` makes before spawning (a secure policy with no writable path, then
 * `confinementRefusal`), asked without spawning anything. `entry` is the provider entry, undefined
 * when providers.json has none (its unsafe agent only, which no refusal reads).
 */
export function vibeConfinementRefusal(
  options: AgentRunOptions,
  entry: VibeProviderEntry | undefined,
  acceptEditsOverride: string | null,
  vibeConfig: string | null,
): Effect.Effect<string | null, FsError> {
  return Effect.suspend(() => {
    const input = vibeFlagsInputOf(entry ?? {}, options);
    try {
      buildVibeFlags(input);
    } catch (err) {
      if (err instanceof SecurityEnforcementError) return Effect.succeed(err.message);
      throw err;
    }
    return Effect.tryPromise({
      try: () => confinementRefusal(input, acceptEditsOverride, vibeConfig),
      catch: wrapFsError,
    }).pipe(Effect.map((refusal) => refusal ?? null));
  });
}

export function buildVibeArgs(
  entry: VibeProviderEntry,
  options: AgentRunOptions,
  resumeSessionId?: string,
): string[] {
  const flags = vibeFlagsOf(entry, options);
  // A new session picks its model and thinking level with `--model` and
  // `--thinking`, right after the agent flags; a resumed one passes neither,
  // because Vibe keeps the session's model and level and refuses `--model` on a
  // resume. `vibe` has no `--target` flag, so it must not be added to this argv.
  const args: string[] = [
    ...flags.agent,
    ...(resumeSessionId ? [] : ["--model", options.model, "--thinking", options.effort]),
    "--output",
    "streaming",
    // Each turn's export (usage, session id, outcome) lands beside its stream.
    ...(options.outputJsonlPath === undefined
      ? []
      : ["--output-dir", vibeExportDirOf(options.outputJsonlPath)]),
    ...flags.scope,
  ];
  if (resumeSessionId) {
    args.push("--resume", resumeSessionId);
  }
  // Operator read, 2026-12-22: Vibe 3.2.7 reads its prompt from stdin when `-p` has no text
  // (spec q-vibe-prompt), so the prompt never reaches argv, `ps` or agent-error.log.
  args.push("-p");
  return args;
}

function spawnVibe(
  entry: VibeProviderEntry,
  args: readonly string[],
  input: string,
  outputJsonlPath: string | undefined,
  cwd: string,
  envAdditions: Readonly<Record<string, string>>,
  killAfterMs?: number,
): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    const lines: string[] = [];
    let stderrBuf = "";
    let timedOut = false;

    let writeStream: WriteStream | undefined;
    if (outputJsonlPath) writeStream = createPrivateWriteStream(outputJsonlPath);

    // An inherited VIBE_ACTIVE_MODEL is dropped so that only `--model` chooses
    // the model.
    const { VIBE_ACTIVE_MODEL: _inherited, ...inherited } = process.env;
    const env: NodeJS.ProcessEnv = { ...inherited, ...envAdditions };

    const proc = spawn(entry.executable, [...args], {
      stdio: ["pipe", "pipe", "pipe"],
      cwd,
      env,
    });

    // The prompt goes in on stdin; a vibe that exits without reading it is no error here.
    proc.stdin.on("error", () => {});
    proc.stdin.end(input);

    let stdoutBuf = "";
    proc.stdout.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      writeStream?.write(text);
      stdoutBuf += text;
      const parts = stdoutBuf.split("\n");
      stdoutBuf = parts.pop() ?? "";
      for (const line of parts) {
        if (line.trim()) lines.push(line);
      }
    });

    proc.stderr.on("data", (chunk: Buffer) => {
      stderrBuf += chunk.toString("utf8");
    });

    proc.on("close", (code, signal) => {
      clearTimeout(killTimer);
      if (stdoutBuf.trim()) lines.push(stdoutBuf);
      const end: SessionEnd = timedOut ? { kind: "timed-out" } : sessionEndOf(code, signal);
      const result = { lines, stderr: stderrBuf, end };
      // Resolve once the stream is flushed: the cost ledger reads it next.
      if (writeStream === undefined) resolve(result);
      else writeStream.end(() => resolve(result));
    });

    proc.on("error", (err) => {
      clearTimeout(killTimer);
      writeStream?.end();
      reject(err);
    });

    // Guard against a vibe binary that prints an error and hangs without
    // exiting (e.g. when a required CLI flag is missing in the installed
    // version). Only a caller that passes `killAfterMs` caps the wall-clock
    // time (the Vibe e2e suite); production passes none, so there is no limit.
    const killTimer =
      killAfterMs !== undefined
        ? setTimeout(() => {
            timedOut = true;
            proc.kill("SIGTERM");
          }, killAfterMs)
        : undefined;
  });
}

/** What reading a turn's `export.json` gave: its text, or why there is none. */
async function readVibeExport(path: string): Promise<VibeExportRead> {
  try {
    return { kind: "text", path, text: await readFile(path, "utf8") };
  } catch (err) {
    return isAbsence(err)
      ? { kind: "absent", path }
      : { kind: "unreadable", path, detail: err instanceof Error ? err.message : String(err) };
  }
}

// Vibe 3.2.1 is the floor for every Vibe session, because it is the first
// release whose model catalog lists mistral-5-0-flash and mistral-5-0-nano.
// phax catalogs both and routes claude-sonnet-5-5 requests to Flash, so an
// older Vibe would be handed a model it does not list. The `--model` and
// `--thinking` flags that phax chooses a session's model and level with came
// earlier, in 3.1.3.
const MIN_VIBE_VERSION: VibeVersion = { major: 3, minor: 2, patch: 1 };
const MIN_VIBE_VERSION_TEXT = "3.2.1";
const VIBE_UPGRADE_HINT = "help: upgrade it with `uv tool upgrade mistral-vibe`";
const VERSION_TIMEOUT_MS = 30_000;

const versionTextOf = (version: VibeVersion): string =>
  `${version.major}.${version.minor}.${version.patch}`;

function isBelowFloor(version: VibeVersion): boolean {
  if (version.major !== MIN_VIBE_VERSION.major) return version.major < MIN_VIBE_VERSION.major;
  if (version.minor !== MIN_VIBE_VERSION.minor) return version.minor < MIN_VIBE_VERSION.minor;
  return version.patch < MIN_VIBE_VERSION.patch;
}

function readVersionOutput(executable: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      executable,
      ["--version"],
      { timeout: VERSION_TIMEOUT_MS, encoding: "utf8" },
      (error, stdout, stderr) => {
        const printed = `${stdout}${stderr}`.trim();
        // A binary that cannot run prints nothing; one that ran and failed
        // printed something, which the version parse then judges.
        if (error !== null && printed === "") reject(error);
        else resolve(printed);
      },
    );
  });
}

// What each executable printed for `--version`, read once per process. A read
// that failed is forgotten, so the next session asks again. Tests give each fake
// its own path, which is its own key.
const versionOutputs = new Map<string, Promise<string>>();

function versionOutputOf(executable: string): Promise<string> {
  const known = versionOutputs.get(executable);
  if (known !== undefined) return known;
  const read = readVersionOutput(executable);
  versionOutputs.set(executable, read);
  read.catch(() => versionOutputs.delete(executable));
  return read;
}

/** Refuses a vibe older than 3.2.1, or one whose `--version` cannot be read, before any session spawns. */
function requireSupportedVibe(
  executable: string,
  phaseFolderPath: string | undefined,
): Effect.Effect<void, AgentInvocationError> {
  const argv = [executable, "--version"];
  const refuse = (message: string): AgentInvocationError => {
    writeAgentErrorLog(phaseFolderPath, { argv, stderr: message });
    return new AgentInvocationError({ message, argv, phaseFolderPath });
  };
  return Effect.tryPromise({
    try: () => versionOutputOf(executable),
    catch: (err) =>
      refuse(
        [
          `\`${executable} --version\` could not run: ${err instanceof Error ? err.message : String(err)}`,
          `  phax needs mistral-vibe ${MIN_VIBE_VERSION_TEXT} or later`,
          VIBE_UPGRADE_HINT,
        ].join("\n"),
      ),
  }).pipe(
    Effect.flatMap((printed) => {
      const version = parseVibeVersion(printed);
      if (version === undefined) {
        return Effect.fail(
          refuse(
            [
              `mistral-vibe printed ${JSON.stringify(printed)} for \`--version\`, which phax cannot read as a version`,
              `  phax needs ${MIN_VIBE_VERSION_TEXT} or later`,
              VIBE_UPGRADE_HINT,
            ].join("\n"),
          ),
        );
      }
      return isBelowFloor(version)
        ? Effect.fail(
            refuse(
              `mistral-vibe ${versionTextOf(version)} is installed, but phax needs ${MIN_VIBE_VERSION_TEXT} or later\n${VIBE_UPGRADE_HINT}`,
            ),
          )
        : Effect.void;
    }),
  );
}

/**
 * A vibe session's transcript: the turn streams kept directly in the phase
 * folder (`request.phaseFolder`, no recursion) whose first decodable entry
 * carries the session id, ordered by that entry's `createdAt` and
 * concatenated byte for byte. A session no kept stream names (one the person
 * ran in vibe's own interface) is `not-found`. Vibe's home is never read.
 */
export function captureVibeTranscript(
  request: TranscriptRequest,
): Effect.Effect<TranscriptRead, never> {
  return captureFromStore(request.phaseFolder, request.sessionId, async (folder) => {
    let entries;
    try {
      entries = await readdir(folder, { withFileTypes: true });
    } catch (err) {
      if (isAbsence(err)) return notFound(`no phase folder ${folder}`);
      throw err;
    }
    const turns: { name: string; createdAt: number; bytes: Buffer }[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue;
      let bytes: Buffer;
      try {
        bytes = await readFile(join(folder, entry.name));
      } catch (err) {
        if (isAbsence(err)) continue;
        throw err;
      }
      const head = findVibeStreamHead(bytes.toString("utf8").split("\n"));
      if (head?.sessionId === request.sessionId) {
        turns.push({ name: entry.name, createdAt: head.createdAt, bytes });
      }
    }
    if (turns.length === 0) {
      return notFound(`no kept turn stream of vibe session ${request.sessionId} in ${folder}`);
    }
    turns.sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name));
    return {
      status: "found",
      bytes: new Uint8Array(Buffer.concat(turns.map((turn) => turn.bytes))),
    };
  });
}

/** The argv of a sealed completion: always a new session, `-p` last, the prompt on stdin. */
function buildVibeCompletionArgs(options: CompletionOptions, flags: VibeFlags): string[] {
  return [
    ...flags.agent,
    "--model",
    options.model,
    "--thinking",
    options.effort,
    "--output",
    "streaming",
    ...flags.scope,
    // Operator read, 2026-12-22: Vibe 3.2.7 reads the prompt from stdin when `-p` has no text.
    "-p",
  ];
}

/**
 * A one-message sealed Vibe completion: every tool disabled, no session
 * recorded and no export read. The answer comes from the stream.
 */
export function runVibeCompletion(
  prompt: string,
  options: CompletionOptions,
  entry: VibeProviderEntry,
): Effect.Effect<
  CompletionResult,
  AgentInvocationError | AgentSessionFailedError | RateLimitError | UsageLimitError | FsError
> {
  const flags = buildSealedVibeFlags(options.cwd);
  const args = buildVibeCompletionArgs(options, flags);
  const argv = [entry.executable, ...args];
  return Effect.gen(function* () {
    yield* requireSupportedVibe(entry.executable, undefined);
    const { lines, stderr, end } = yield* Effect.tryPromise({
      try: () => spawnVibe(entry, args, prompt, undefined, options.cwd, flags.env),
      catch: (err): AgentInvocationError =>
        new AgentInvocationError({
          message: err instanceof Error ? err.message : String(err),
          argv,
        }),
    });
    const outcome = readVibeOutcome({ lines, stderr, end }, { kind: "not-requested" });
    if (outcome.kind === "failure") {
      return yield* Effect.fail(
        sessionFailureError(outcome.failure, { agentErrorLog: null, transcript: null }),
      );
    }
    return { finalText: outcome.text, structured: outcome.structured };
  });
}

/**
 * What one Vibe session takes beyond its options: the accept-edits override
 * path a confined session refuses to start beside (null when none is known),
 * and an optional spawn timeout in milliseconds (none in production).
 */
interface VibeSession {
  readonly acceptEditsOverride: string | null;
  /** The path of Vibe's config.toml, null when none is known. */
  readonly vibeConfig: string | null;
  readonly killAfterMs?: number | undefined;
}

export function runVibeAgent(
  prompt: string,
  options: AgentRunOptions,
  entry: VibeProviderEntry,
  session: VibeSession,
  resumeSessionId?: string,
): Effect.Effect<
  AgentRunResult,
  | AgentInvocationError
  | AgentSessionFailedError
  | RateLimitError
  | UsageLimitError
  | SecurityEnforcementError
  | FsError
> {
  const transcriptPath = options.outputJsonlPath;
  if (transcriptPath === undefined) {
    const message =
      "A mistral-vibe turn needs a transcript path (outputJsonlPath): its export.json is written beside it.";
    writeAgentErrorLog(options.phaseFolderPath, { argv: [entry.executable], stderr: message });
    return Effect.fail(
      new AgentInvocationError({ message, phaseFolderPath: options.phaseFolderPath }),
    );
  }
  const flagsInput = vibeFlagsInputOf(entry, options);
  let args: string[];
  let envAdditions: Readonly<Record<string, string>>;
  try {
    args = buildVibeArgs(entry, options, resumeSessionId);
    // The same input the post-turn read-back compares against.
    envAdditions = buildVibeFlags(flagsInput).env;
  } catch (err) {
    if (err instanceof SecurityEnforcementError) {
      return Effect.fail(err);
    }
    throw err;
  }
  const argv = [entry.executable, ...args];
  // Every refusal that names the phase folder writes agent-error.log too: the
  // CLI points at that file whenever the error names the folder.
  const failInvocation = (message: string): AgentInvocationError => {
    writeAgentErrorLog(options.phaseFolderPath, { argv, stderr: message });
    return new AgentInvocationError({ message, argv, phaseFolderPath: options.phaseFolderPath });
  };

  return Effect.gen(function* () {
    yield* requireSupportedVibe(entry.executable, options.phaseFolderPath);

    const refusal = yield* Effect.tryPromise({
      try: () => confinementRefusal(flagsInput, session.acceptEditsOverride, session.vibeConfig),
      catch: wrapFsError,
    });
    if (refusal !== undefined) {
      return yield* Effect.fail(
        new SecurityEnforcementError({
          message: refusal,
          provider: "mistral-vibe",
          mode: options.security.mode,
        }),
      );
    }

    // A turn that reuses a transcript path (a resumed phase re-runs into
    // output.jsonl) must not read the previous turn's export.
    const exportPath = vibeExportFileOf(transcriptPath);
    yield* Effect.tryPromise({
      try: async () => {
        await mkdirPrivate(vibeExportDirOf(transcriptPath));
        await rm(exportPath, { force: true });
      },
      catch: wrapFsError,
    });

    const { lines, stderr, end } = yield* Effect.tryPromise({
      try: () =>
        spawnVibe(
          entry,
          args,
          prompt,
          transcriptPath,
          options.cwd,
          envAdditions,
          session.killAfterMs,
        ),
      catch: (err): AgentInvocationError =>
        failInvocation(err instanceof Error ? err.message : String(err)),
    });

    const exportRead = yield* Effect.promise(() => readVibeExport(exportPath));
    const outcome = readVibeOutcome({ lines, stderr, end }, exportRead);

    // The config the turn ran with is checked before its outcome is honoured:
    // an answer's always, a failure's whenever its export decodes with one. A
    // mismatch refuses the turn, whatever the reader made of it.
    const decoded = exportRead.kind === "text" ? decodeVibeOutcomeText(exportRead.text) : undefined;
    if (decoded !== undefined && Result.isSuccess(decoded)) {
      const { config } = decoded.success;
      if (outcome.kind === "answer" || (config !== undefined && config !== null)) {
        const mismatch = vibeConfigMismatch(flagsInput, config, {
          model: options.model,
          thinking: options.effort,
        });
        if (mismatch !== undefined) {
          return yield* Effect.fail(
            failInvocation(
              [
                "vibe ran this turn under a config that phax did not set, so its result is refused",
                `  ${mismatch}, read from \`${exportPath}\``,
                "  a Vibe agent profile or a resumed session's restored agent can override phax's settings",
              ].join("\n"),
            ),
          );
        }
      }
    }

    const failed = {
      argv,
      end,
      stderr,
      phaseFolderPath: options.phaseFolderPath,
      transcript: transcriptPath,
    };
    if (outcome.kind === "failure") {
      return yield* Effect.fail(failSession(outcome.failure, failed));
    }
    const sessionIdResult = answerSessionId(outcome);
    if (Result.isFailure(sessionIdResult)) {
      const failure =
        outcome.sessionId === null
          ? sessionIdResult.failure
          : {
              ...sessionIdResult.failure,
              message: `the \`session_id\` "${outcome.sessionId}" in the Vibe export \`${exportPath}\` is not a session id`,
            };
      return yield* Effect.fail(failSession(failure, failed));
    }

    const capturedSessionId = sessionIdResult.success;

    if (options.phaseFolderPath !== undefined) {
      yield* Effect.tryPromise({
        try: () => persistSessionId(capturedSessionId, options.phaseFolderPath as string),
        catch: wrapFsError,
      });
    }

    return {
      sessionId: capturedSessionId,
      outputPath: transcriptPath,
      finalText: outcome.text,
      structured: outcome.structured,
    };
  });
}
