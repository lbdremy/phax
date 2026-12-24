import { Effect, Result } from "effect";
import { spawn } from "node:child_process";
import type { WriteStream } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import { buildCodexSecurityFlags, checkCodexEffort } from "../../domain/session/codexFlags.js";
import { CODEX_IGNORE_USER_CONFIG, codexMcpFlags } from "../../domain/session/codexMcp.js";
import {
  CODEX_NETWORK_WATCH_START,
  type CodexNetworkWatch,
  codexNetworkFailure,
  stepCodexNetworkWatch,
} from "../../domain/session/codexNetworkWatch.js";
import { renderUnservedRefusal, unservedCodexModel } from "../../domain/session/codexUnserved.js";
import { sessionFailureError } from "../../domain/session/failureError.js";
import {
  readCodexOutcome,
  type SessionEnd,
  type SessionFailure,
} from "../../domain/session/outcome.js";
import type { AnswerSchemaRequest } from "../../domain/session/structuredCalls.js";
import type { ProviderConfig } from "../../schemas/providerConfig.js";
import { codexModelsCachePath } from "../providerStoreRoots.js";
import { createPrivateWriteStream } from "../privateFiles.js";
import { readCodexServedModels } from "./codexModelsCache.js";
import { persistSessionId } from "./sessionWriter.js";
import { answerSessionId, failSession, sessionEndOf, writeAgentErrorLog } from "./agentErrorLog.js";
import { captureFromStore, listStoreNames, notFound, readStoreFile } from "./transcriptStore.js";

type CodexProviderEntry = ProviderConfig["providers"][string];

function wrapFsError(err: unknown): FsError {
  return new FsError({
    message: err instanceof Error ? err.message : String(err),
    cause: err,
  });
}

interface SpawnResult {
  readonly lines: string[];
  readonly stderr: string;
  /** How the process ended: its exit code, or the signal that stopped it. */
  readonly end: SessionEnd;
  /**
   * The `network` failure when the network watchdog ended the process, which
   * decides the session in place of the stream's outcome; else null.
   */
  readonly watchdogFailure: SessionFailure | null;
}

// Grace between asking a process the watchdog ended to stop and forcing it,
// so a process that ignores SIGTERM never outlives the CLI.
const SIGKILL_GRACE_MS = 5_000;

// A read-only turn (phax's own turns at a stop): codex's read-only sandbox and
// no approvals, whatever the phase's policy, unsafe included. It grants no
// writable root and no network override: `sandbox_workspace_write.*` only
// applies under `workspace-write`. `codex exec resume` takes the same keys.
const CODEX_READ_ONLY_FLAGS = [
  "-c",
  `sandbox_mode="read-only"`,
  "-c",
  `approval_policy="never"`,
] as const;

const ANSWER_SCHEMA_DIR_PREFIX = "phax-answer-schema-";
const ANSWER_SCHEMA_FILENAME = "answer.schema.json";

// `--output-schema` names a file, so a structured call's schema is written
// to `answer.schema.json` in a directory of its own, created per spawn and
// removed once the process has ended, whatever the outcome. Codex always gets
// the schema whole, `$schema` property included.
function withAnswerSchemaFile<A, E, R>(
  request: AnswerSchemaRequest | undefined,
  use: (schemaPath: string | undefined) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E | FsError, R> {
  if (request === undefined) return use(undefined);
  return Effect.acquireUseRelease(
    Effect.tryPromise({
      try: async () => {
        const dir = await mkdtemp(join(tmpdir(), ANSWER_SCHEMA_DIR_PREFIX));
        try {
          const path = join(dir, ANSWER_SCHEMA_FILENAME);
          await writeFile(path, `${JSON.stringify(request.schema)}\n`, "utf8");
          return { dir, path };
        } catch (err) {
          await rm(dir, { recursive: true, force: true });
          throw err;
        }
      },
      catch: wrapFsError,
    }),
    ({ path }) => use(path),
    ({ dir }) =>
      Effect.promise(() => rm(dir, { recursive: true, force: true }).catch(() => undefined)),
  );
}

/**
 * The efforts the provider entry lists for `model` (the first family listing
 * it), or null when no family lists it.
 */
function listedEfforts(entry: CodexProviderEntry, model: string): readonly string[] | null {
  for (const family of Object.values(entry.families ?? {})) {
    const found = family.models.find((candidate) => candidate.id === model);
    if (found !== undefined) return found.efforts;
  }
  return null;
}

/**
 * The refusal of a codex call at an effort the routed entry does not list or
 * codex has no counterpart for, raised before any process starts; null when
 * codex may run it.
 */
function effortRefusal(
  entry: CodexProviderEntry,
  options: { readonly model: string; readonly effort: string },
): string | null {
  const check = checkCodexEffort(
    options.model,
    options.effort,
    listedEfforts(entry, options.model),
  );
  return check.kind === "refused" ? check.message : null;
}

/**
 * A failure Codex reports for a model the account does not serve, with its
 * message replaced by phax's refusal naming the served models read from
 * ~/.codex/models_cache.json (or saying they could not be read). The kind
 * stays; every other failure is returned unchanged.
 */
function explainUnserved(failure: SessionFailure, stderr: string): Effect.Effect<SessionFailure> {
  // codex-cli prints the refusal on stderr and may emit no JSON event, so the
  // failure's own message can be a generic one: both are read.
  const model = unservedCodexModel(failure.message) ?? unservedCodexModel(stderr);
  if (model === null) return Effect.succeed(failure);
  const cachePath = codexModelsCachePath();
  return Effect.map(
    Effect.promise(() => readCodexServedModels(cachePath)),
    (served): SessionFailure => ({
      ...failure,
      message: renderUnservedRefusal(model, served, cachePath),
    }),
  );
}

const outputSchemaFlags = (schemaPath: string | undefined): string[] =>
  schemaPath === undefined ? [] : ["--output-schema", schemaPath];

/**
 * The argv of a codex session (`codex exec`, or `codex exec resume <id>` with
 * `resumeSessionId`). Every one carries the MCP part `codexMcpFlags` builds for
 * the policy's MCP mode, whether the session is secure, unsafe or read-only, so
 * the session's MCP marks (read from the same builder) say what it was told.
 * Throws `SecurityEnforcementError` for a policy codex cannot be given.
 */
export function buildCodexArgs(
  options: AgentRunOptions,
  resumeSessionId?: string,
  schemaPath?: string,
): string[] {
  const model = options.model;
  const securityFlags =
    options.readOnly === true
      ? [...CODEX_READ_ONLY_FLAGS]
      : buildCodexSecurityFlags(options.security);
  const commonFlags: string[] = [
    "--json",
    ...outputSchemaFlags(schemaPath),
    "--skip-git-repo-check",
    ...codexMcpFlags(options.security.mcp.mode, options.mcpServers ?? []),
    ...securityFlags,
    "-m",
    model,
    "-c",
    `model_reasoning_effort="${options.effort}"`,
  ];
  if (resumeSessionId) {
    return ["exec", "resume", resumeSessionId, ...commonFlags];
  }
  return ["exec", "-C", options.cwd, ...commonFlags];
}

/**
 * Why a codex session started with `options` is refused before it spawns, or null: the refusal
 * `buildCodexArgs` throws (a secure policy with no writable path), asked without spawning.
 */
export function codexConfinementRefusal(options: AgentRunOptions): string | null {
  try {
    buildCodexArgs(options);
    return null;
  } catch (err) {
    if (err instanceof SecurityEnforcementError) return err.message;
    throw err;
  }
}

function spawnCodex(
  entry: CodexProviderEntry,
  args: readonly string[],
  prompt: string,
  outputJsonlPath: string | undefined,
  cwd: string | undefined,
): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    const lines: string[] = [];
    let stderrBuf = "";

    let writeStream: WriteStream | undefined;
    if (outputJsonlPath) writeStream = createPrivateWriteStream(outputJsonlPath);

    const proc = spawn(entry.executable, [...args], {
      stdio: ["pipe", "pipe", "pipe"],
      ...(cwd !== undefined ? { cwd } : {}),
    });

    proc.stdin.write(prompt, "utf8");
    proc.stdin.end();

    let watch: CodexNetworkWatch = CODEX_NETWORK_WATCH_START;
    let stoppedByWatchdog = false;

    // The watchdog tripped: end the process as a timed-out Claude probe is
    // ended (SIGTERM, then SIGKILL after the grace) and resolve once the
    // transcript is flushed, without waiting on a child that ignores the
    // signal. Its later output is ignored. The grace timer is unref'd, and the
    // run pauses and phax exits at once after a network failure, so the timer
    // alone rarely fires: the `exit` hook kills the child then, or a codex that
    // ignores SIGTERM would outlive phax and could still write to the worktree
    // a resumed session is handed.
    const forceKill = (): void => {
      proc.kill("SIGKILL");
    };
    const stopForNetwork = (): void => {
      stoppedByWatchdog = true;
      proc.kill("SIGTERM");
      process.once("exit", forceKill);
      setTimeout(forceKill, SIGKILL_GRACE_MS).unref();
      const result: SpawnResult = {
        lines,
        stderr: stderrBuf,
        end: { kind: "signalled", signal: "SIGTERM" },
        watchdogFailure: codexNetworkFailure(watch),
      };
      if (writeStream === undefined) resolve(result);
      else writeStream.end(() => resolve(result));
    };

    let stdoutBuf = "";
    proc.stdout.on("data", (chunk: Buffer) => {
      if (stoppedByWatchdog) return;
      const text = chunk.toString("utf8");
      writeStream?.write(text);
      stdoutBuf += text;
      const parts = stdoutBuf.split("\n");
      stdoutBuf = parts.pop() ?? "";
      for (const line of parts) {
        if (!line.trim()) continue;
        lines.push(line);
        watch = stepCodexNetworkWatch(watch, line);
        if (watch.tripped) {
          stopForNetwork();
          return;
        }
      }
    });

    proc.stderr.on("data", (chunk: Buffer) => {
      stderrBuf += chunk.toString("utf8");
    });

    proc.on("close", (code, signal) => {
      process.off("exit", forceKill);
      if (stoppedByWatchdog) return;
      if (stdoutBuf.trim()) lines.push(stdoutBuf);
      const result: SpawnResult = {
        lines,
        stderr: stderrBuf,
        end: sessionEndOf(code, signal),
        watchdogFailure: null,
      };
      // Resolve once the stream is flushed: the cost ledger reads it next.
      if (writeStream === undefined) resolve(result);
      else writeStream.end(() => resolve(result));
    });

    proc.on("error", (err) => {
      process.off("exit", forceKill);
      if (stoppedByWatchdog) return;
      writeStream?.end();
      reject(err);
    });
  });
}

export function buildCodexCompletionArgs(
  options: CompletionOptions,
  schemaPath?: string,
): string[] {
  const model = options.model;
  // `sandbox_mode="read-only"` is the network seal: it grants no write sandbox
  // and denies subprocess network outright. The `sandbox_workspace_write.*`
  // config table (including `network_access`) only takes effect in
  // `workspace-write` mode, so we do NOT emit a `network_access=false` override
  // here — it would be a no-op under read-only and misleadingly imply a write
  // sandbox is in play.
  // A sealed completion has no tools: it runs the disabled MCP mode whatever the session
  // policy says, so the user's config (and its MCP servers) is ignored and no `mcp_servers`
  // override is added.
  return [
    "exec",
    "-C",
    options.cwd,
    "--json",
    ...outputSchemaFlags(schemaPath),
    "--skip-git-repo-check",
    CODEX_IGNORE_USER_CONFIG,
    "-c",
    `sandbox_mode="read-only"`,
    "-c",
    `approval_policy="never"`,
    "-m",
    model,
    "-c",
    `model_reasoning_effort="${options.effort}"`,
  ];
}

export function runCodexCompletion(
  prompt: string,
  options: CompletionOptions,
  entry: CodexProviderEntry,
): Effect.Effect<
  CompletionResult,
  AgentInvocationError | AgentSessionFailedError | RateLimitError | UsageLimitError | FsError
> {
  return withAnswerSchemaFile(options.answerSchema, (schemaPath) =>
    runCodexCompletionWith(prompt, options, entry, schemaPath),
  );
}

function runCodexCompletionWith(
  prompt: string,
  options: CompletionOptions,
  entry: CodexProviderEntry,
  schemaPath: string | undefined,
): Effect.Effect<
  CompletionResult,
  AgentInvocationError | AgentSessionFailedError | RateLimitError | UsageLimitError | FsError
> {
  const args = buildCodexCompletionArgs(options, schemaPath);
  const argv = [entry.executable, ...args];
  const refusal = effortRefusal(entry, options);
  if (refusal !== null) {
    return Effect.fail(new AgentInvocationError({ message: refusal, argv }));
  }

  return Effect.gen(function* () {
    const { lines, stderr, end, watchdogFailure } = yield* Effect.tryPromise({
      try: () => spawnCodex(entry, args, prompt, undefined, options.cwd),
      catch: (err): AgentInvocationError =>
        new AgentInvocationError({
          message: err instanceof Error ? err.message : String(err),
          argv,
        }),
    });

    if (watchdogFailure !== null) {
      return yield* Effect.fail(
        sessionFailureError(watchdogFailure, { agentErrorLog: null, transcript: null }),
      );
    }
    const outcome = readCodexOutcome({ lines, stderr, end });
    if (outcome.kind === "failure") {
      const failure = yield* explainUnserved(outcome.failure, stderr);
      return yield* Effect.fail(
        sessionFailureError(failure, { agentErrorLog: null, transcript: null }),
      );
    }
    return { finalText: outcome.text, structured: outcome.structured };
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * The `YYYY/MM/DD` folders codex may have filed a session started at
 * `startedAt` under: its UTC and local dates, and the day after each, since a
 * session can outlive midnight. Empty for an unparseable instant.
 */
export function codexSessionDayFolders(startedAt: string): readonly string[] {
  const start = Date.parse(startedAt);
  if (Number.isNaN(start)) return [];
  const folders = new Set<string>();
  for (const instant of [new Date(start), new Date(start + DAY_MS)]) {
    folders.add(
      `${instant.getUTCFullYear()}/${pad(instant.getUTCMonth() + 1)}/${pad(instant.getUTCDate())}`,
    );
    folders.add(
      `${instant.getFullYear()}/${pad(instant.getMonth() + 1)}/${pad(instant.getDate())}`,
    );
  }
  return [...folders];
}

/**
 * A codex session's transcript, `<codex root>/sessions/YYYY/MM/DD/rollout-*-<id>.jsonl`.
 * The day folders of its start come first (see {@link codexSessionDayFolders});
 * failing them, every year, month and day folder is listed by name.
 */
export function captureCodexTranscript(
  codexRoot: string | null,
  request: TranscriptRequest,
): Effect.Effect<TranscriptRead, never> {
  return captureFromStore(codexRoot, request.sessionId, async (root) => {
    const sessions = join(root, "sessions");
    const suffix = `-${request.sessionId}.jsonl`;
    const inDay = async (day: string): Promise<TranscriptRead | null> => {
      const names = await listStoreNames(join(sessions, day));
      if (names === "absent") return null;
      const name = names.find((n) => n.startsWith("rollout-") && n.endsWith(suffix));
      return name === undefined ? null : readStoreFile(join(sessions, day, name));
    };
    for (const day of codexSessionDayFolders(request.startedAt)) {
      const read = await inDay(day);
      if (read !== null) return read;
    }
    const years = await listStoreNames(sessions);
    if (years === "absent") return notFound(`no codex sessions folder at ${sessions}`);
    for (const year of years) {
      const months = await listStoreNames(join(sessions, year));
      if (months === "absent") continue;
      for (const month of months) {
        const days = await listStoreNames(join(sessions, year, month));
        if (days === "absent") continue;
        for (const day of days) {
          const read = await inDay(`${year}/${month}/${day}`);
          if (read !== null) return read;
        }
      }
    }
    return notFound(`no rollout for session ${request.sessionId} under ${sessions}`);
  });
}

export function runCodexAgent(
  prompt: string,
  options: AgentRunOptions,
  entry: CodexProviderEntry,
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
  return withAnswerSchemaFile(options.answerSchema, (schemaPath) =>
    runCodexSession(prompt, options, entry, resumeSessionId, schemaPath),
  );
}

function runCodexSession(
  prompt: string,
  options: AgentRunOptions,
  entry: CodexProviderEntry,
  resumeSessionId: string | undefined,
  schemaPath: string | undefined,
): Effect.Effect<
  AgentRunResult,
  | AgentInvocationError
  | AgentSessionFailedError
  | RateLimitError
  | UsageLimitError
  | SecurityEnforcementError
  | FsError
> {
  let args: string[];
  try {
    args = buildCodexArgs(options, resumeSessionId, schemaPath);
  } catch (err) {
    if (err instanceof SecurityEnforcementError) {
      return Effect.fail(err);
    }
    throw err;
  }
  const argv = [entry.executable, ...args];
  const refusal = effortRefusal(entry, options);
  if (refusal !== null) {
    writeAgentErrorLog(options.phaseFolderPath, { argv, stderr: refusal });
    return Effect.fail(
      new AgentInvocationError({
        message: refusal,
        argv,
        phaseFolderPath: options.phaseFolderPath,
      }),
    );
  }

  return Effect.gen(function* () {
    const { lines, stderr, end, watchdogFailure } = yield* Effect.tryPromise({
      try: () => spawnCodex(entry, args, prompt, options.outputJsonlPath, options.cwd),
      catch: (err): AgentInvocationError => {
        writeAgentErrorLog(options.phaseFolderPath, {
          argv,
          stderr: err instanceof Error ? err.message : String(err),
        });
        return new AgentInvocationError({
          message: err instanceof Error ? err.message : String(err),
          argv,
          phaseFolderPath: options.phaseFolderPath,
        });
      },
    });

    const failed = {
      argv,
      end,
      stderr,
      phaseFolderPath: options.phaseFolderPath,
      transcript: options.outputJsonlPath,
    };
    if (watchdogFailure !== null) {
      return yield* Effect.fail(failSession(watchdogFailure, failed));
    }
    const outcome = readCodexOutcome({ lines, stderr, end });
    if (outcome.kind === "failure") {
      return yield* Effect.fail(
        failSession(yield* explainUnserved(outcome.failure, stderr), failed),
      );
    }
    const sessionIdResult = answerSessionId(outcome);
    if (Result.isFailure(sessionIdResult)) {
      return yield* Effect.fail(failSession(sessionIdResult.failure, failed));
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
      outputPath: options.outputJsonlPath ?? "",
      finalText: outcome.text,
      structured: outcome.structured,
    };
  });
}
