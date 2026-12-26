import { Effect, Result } from "effect";
import { spawn } from "node:child_process";
import { realpathSync, type WriteStream } from "node:fs";
import { realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  AgentRunOptions,
  AgentRunResult,
  CompletionOptions,
  CompletionResult,
  ProbeOptions,
  ProbeResult,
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
import {
  claudePermissionFlags,
  claudeReadOnlyFlags,
} from "../../domain/session/claudePermissionFlags.js";
import {
  CLAUDE_PROJECT_ONLY_FLAGS,
  projectOnlyEnvironment,
} from "../../domain/session/claudeProjectOnly.js";
import { apiRetryNotice } from "../../domain/session/apiRetryNotice.js";
import { readClaudeApiRetryLine } from "../../schemas/claudeOutput.js";
import { sessionFailureError } from "../../domain/session/failureError.js";
import {
  CLAUDE_STAMP_PROMPT_LINE,
  claudeAnswerSchema,
  handsSchemaNatively,
  STRUCTURED_CALLS,
  stampStructuredValue,
  type AnswerSchemaRequest,
  type StructuredCallsTable,
} from "../../domain/session/structuredCalls.js";
import {
  readClaudeOutcome,
  type SessionEnd,
  type StructuredValue,
} from "../../domain/session/outcome.js";
import { claudeProtectedDenyRules } from "../../domain/security/protectedPaths.js";
import { createPrivateWriteStream } from "../privateFiles.js";
import { buildClaudeSessionSettings } from "./claudeSkillEditSettings.js";
import { persistSessionId } from "./sessionWriter.js";
import { answerSessionId, failSession, sessionEndOf, writeAgentErrorLog } from "./agentErrorLog.js";
import {
  captureFromStore,
  claudeProjectSlug,
  listStoreNames,
  notFound,
  readStoreFile,
} from "./transcriptStore.js";

function wrapFsError(err: unknown): FsError {
  return new FsError({
    message: err instanceof Error ? err.message : String(err),
    cause: err,
  });
}

interface SpawnResult {
  readonly lines: string[];
  readonly exitCode: number;
  readonly stderr: string;
  /** How the process ended: its exit code, or the signal that stopped it. */
  readonly end: SessionEnd;
}

// Grace between asking a timed-out probe to stop and forcing it, so a process
// that ignores SIGTERM never outlives the CLI.
const SIGKILL_GRACE_MS = 5_000;

/** `timed-out` only when `timeoutMs` is given and the process outlives it. */
function spawnClaude(
  args: readonly string[],
  prompt: string,
  outputJsonlPath: string | undefined,
  cwd: string | undefined,
  env: Readonly<Record<string, string>> | undefined,
  timeoutMs?: undefined,
  progress?: (line: string) => void,
): Promise<SpawnResult>;
function spawnClaude(
  args: readonly string[],
  prompt: string,
  outputJsonlPath: string | undefined,
  cwd: string | undefined,
  env: Readonly<Record<string, string>> | undefined,
  timeoutMs: number,
  progress?: (line: string) => void,
): Promise<SpawnResult | "timed-out">;
function spawnClaude(
  args: readonly string[],
  prompt: string,
  outputJsonlPath: string | undefined,
  cwd: string | undefined,
  env: Readonly<Record<string, string>> | undefined,
  timeoutMs?: number,
  progress?: (line: string) => void,
): Promise<SpawnResult | "timed-out"> {
  return new Promise((resolve, reject) => {
    const lines: string[] = [];
    let stderrBuf = "";

    let writeStream: WriteStream | undefined;
    if (outputJsonlPath) writeStream = createPrivateWriteStream(outputJsonlPath);

    const proc = spawn("claude", [...args], {
      stdio: ["pipe", "pipe", "pipe"],
      ...(cwd !== undefined ? { cwd } : {}),
      ...(env !== undefined ? { env: { ...env } } : {}),
    });

    proc.stdin.write(prompt, "utf8");
    proc.stdin.end();

    let stdoutBuf = "";
    proc.stdout.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      writeStream?.write(text);
      stdoutBuf += text;
      const parts = stdoutBuf.split("\n");
      stdoutBuf = parts.pop() ?? "";
      for (const line of parts) {
        if (!line.trim()) continue;
        lines.push(line);
        if (progress !== undefined) {
          const retry = readClaudeApiRetryLine(line);
          if (retry !== undefined) progress(apiRetryNotice(retry));
        }
      }
    });

    proc.stderr.on("data", (chunk: Buffer) => {
      stderrBuf += chunk.toString("utf8");
    });

    // Resolving on the timer rather than waiting for `close` means a child
    // that ignores SIGTERM still frees the caller; the later `close` lands on
    // an already-settled promise and is a no-op.
    const killTimer =
      timeoutMs !== undefined
        ? setTimeout(() => {
            proc.kill("SIGTERM");
            setTimeout(() => proc.kill("SIGKILL"), SIGKILL_GRACE_MS).unref();
            writeStream?.end();
            resolve("timed-out");
          }, timeoutMs)
        : undefined;

    proc.on("close", (code, signal) => {
      clearTimeout(killTimer);
      if (stdoutBuf.trim()) lines.push(stdoutBuf);
      const result = {
        lines,
        exitCode: code ?? 1,
        stderr: stderrBuf,
        end: sessionEndOf(code, signal),
      };
      // Resolve once the stream is flushed: the cost ledger reads it next.
      if (writeStream === undefined) resolve(result);
      else writeStream.end(() => resolve(result));
    });

    proc.on("error", (err) => {
      clearTimeout(killTimer);
      writeStream?.end();
      reject(err);
    });
  });
}

// The hook's absolute `if` rule must match the path Claude Code resolves, so a
// worktree reached through a symlink (macOS $TMPDIR, a relocated state root)
// is resolved first. A root that cannot be resolved is used as given: the rule
// then fails closed (the edit is denied), same as no grant.
function resolveWorktreeRoot(cwd: string): string {
  try {
    return realpathSync(cwd);
  } catch {
    return cwd;
  }
}

/** The answer schema this spawn is handed natively, or undefined (no schema, or the call is on the prompt). */
function nativeSchemaOf(
  request: AnswerSchemaRequest | undefined,
  table: StructuredCallsTable,
): object | undefined {
  return request !== undefined && handsSchemaNatively("claude-code", request.call, table)
    ? request.schema
    : undefined;
}

// Minified, and without the root `$schema` property Claude Code's API refuses.
function schemaFlags(schema: object | undefined): string[] {
  return schema === undefined ? [] : ["--json-schema", JSON.stringify(claudeAnswerSchema(schema))];
}

// A prompt that states the whole schema, handed a schema that lacks its stamp.
function promptFor(prompt: string, schema: object | undefined): string {
  return schema === undefined ? prompt : `${prompt.trimEnd()}\n\n${CLAUDE_STAMP_PROMPT_LINE}\n`;
}

// The value phax decodes: Claude Code's structured output with the call's own stamp set.
function stampedStructured(
  structured: StructuredValue | null,
  schema: object | undefined,
): StructuredValue | null {
  return structured !== null && schema !== undefined
    ? { value: stampStructuredValue(structured.value, schema) }
    : structured;
}

export function buildArgs(
  options: AgentRunOptions,
  resumeSessionId?: string,
  table: StructuredCallsTable = STRUCTURED_CALLS,
): string[] {
  const schemaArgs = schemaFlags(nativeSchemaOf(options.answerSchema, table));
  // `claude` requires `--verbose` whenever `--print` is paired with
  // `--output-format=stream-json`; without it the CLI exits with code 1.
  const common = [
    "--print",
    "--output-format",
    "stream-json",
    "--verbose",
    ...CLAUDE_PROJECT_ONLY_FLAGS,
  ];

  // A read-only session writes nothing, so it needs no writable path and
  // takes no skill grant; its agent commands are its only shell.
  if (options.readOnly === true) {
    const args = [
      ...common,
      ...claudeReadOnlyFlags([], options.agentCommands ?? []),
      ...schemaArgs,
      "--model",
      options.model,
      "--effort",
      options.effort,
    ];
    if (resumeSessionId) args.push("--resume", resumeSessionId);
    return args;
  }

  // secure / isolated (the CLI gates isolated before reaching here; treat as
  // secure for type totality) needs a writable path; unsafe needs none.
  if (options.security.mode !== "unsafe" && options.security.filesystem.allowWrite.length === 0) {
    throw new SecurityEnforcementError({
      message:
        "Claude Code secure mode requires at least one writable path in the security policy; refusing to run unrestricted.",
      provider: "claude-code",
      mode: options.security.mode,
    });
  }
  const skillEditGrants = options.skillEditGrants ?? [];
  const worktreeRoot = options.security.mode === "unsafe" ? "" : resolveWorktreeRoot(options.cwd);
  // Protected-path rules are native only in secure mode; unsafe gets none.
  const denyRules =
    options.security.mode === "secure" && options.protectedPaths !== undefined
      ? claudeProtectedDenyRules(worktreeRoot, options.protectedPaths)
      : [];
  const modeFlags = claudePermissionFlags({
    security: options.security,
    cwd: options.cwd,
    agentCommands: options.agentCommands ?? [],
    grantSettings:
      options.security.mode === "unsafe"
        ? undefined
        : buildClaudeSessionSettings(worktreeRoot, skillEditGrants, denyRules),
  });

  const args = [
    ...common,
    ...modeFlags,
    ...schemaArgs,
    "--model",
    options.model,
    "--effort",
    options.effort,
  ];
  if (resumeSessionId) {
    args.push("--resume", resumeSessionId);
  }
  return args;
}

/**
 * Why a Claude Code session started with `options` is refused before it spawns, or null: the
 * refusal `buildArgs` throws (a secure policy with no writable path), asked without spawning.
 */
export function claudeConfinementRefusal(
  options: AgentRunOptions,
  table: StructuredCallsTable = STRUCTURED_CALLS,
): string | null {
  try {
    buildArgs(options, undefined, table);
    return null;
  } catch (err) {
    if (err instanceof SecurityEnforcementError) return err.message;
    throw err;
  }
}

/**
 * Build the sealed argument set for a tool-less model completion call.
 *
 * Security guarantees that are intrinsic to this arg set (not configurable):
 *   --permission-mode default  → any tool attempt auto-denies in headless --print
 *   --allowedTools ""          → empty allowlist (nothing explicitly permitted)
 *   --disallowed-tools Bash,WebFetch,WebSearch → explicit deny for high-risk tools
 *   --strict-mcp-config        → no MCP servers loaded
 *   no --add-dir               → no writable paths granted
 */
export function buildCompletionArgs(
  options: CompletionOptions,
  table: StructuredCallsTable = STRUCTURED_CALLS,
): string[] {
  return [
    "--print",
    "--output-format",
    "stream-json",
    "--verbose",
    ...CLAUDE_PROJECT_ONLY_FLAGS,
    ...sealedCompletionFlags(options, table),
  ];
}

function sealedCompletionFlags(options: CompletionOptions, table: StructuredCallsTable): string[] {
  return [
    "--permission-mode",
    "default",
    "--allowedTools",
    "",
    "--disallowed-tools",
    "Bash,WebFetch,WebSearch",
    "--strict-mcp-config",
    ...schemaFlags(nativeSchemaOf(options.answerSchema, table)),
    "--model",
    options.model,
    "--effort",
    options.effort,
  ];
}

export function runClaudeCompletion(
  prompt: string,
  options: CompletionOptions,
  table: StructuredCallsTable = STRUCTURED_CALLS,
  progress?: (line: string) => void,
): Effect.Effect<
  CompletionResult,
  AgentInvocationError | AgentSessionFailedError | RateLimitError | UsageLimitError | FsError
> {
  const args = buildCompletionArgs(options, table);
  const schema = nativeSchemaOf(options.answerSchema, table);
  return Effect.gen(function* () {
    const { lines, stderr, end } = yield* Effect.tryPromise({
      try: () =>
        spawnClaude(
          args,
          promptFor(prompt, schema),
          undefined,
          options.cwd,
          projectOnlyEnvironment(process.env),
          undefined,
          progress,
        ),
      catch: (err): AgentInvocationError =>
        new AgentInvocationError({
          message: err instanceof Error ? err.message : String(err),
          argv: ["claude", ...args],
        }),
    });

    const outcome = readClaudeOutcome(
      { lines, stderr, end },
      { schemaHandedNatively: schema !== undefined },
    );
    if (outcome.kind === "failure") {
      return yield* Effect.fail(
        sessionFailureError(outcome.failure, { agentErrorLog: null, transcript: null }),
      );
    }
    return { finalText: outcome.text, structured: stampedStructured(outcome.structured, schema) };
  });
}

/**
 * The sealed completion flags plus `--no-session-persistence` and `--tools ""`,
 * which leaves the probe no built-in tool at all, read-only ones included.
 * With no tool the reply is a single turn; `--max-turns` is not passed because
 * Claude Code's help does not list it. The user's settings still load: they
 * can hold the authentication (`apiKeyHelper`) the verdict must see.
 */
export function buildProbeArgs(options: Pick<ProbeOptions, "model" | "effort">): string[] {
  return [
    "--print",
    "--output-format",
    "stream-json",
    "--verbose",
    ...sealedCompletionFlags(
      { provider: "claude-code", model: options.model, effort: options.effort, cwd: tmpdir() },
      STRUCTURED_CALLS,
    ),
    "--no-session-persistence",
    "--tools",
    "",
  ];
}

/**
 * Run the probe from the OS temp directory, so no project's CLAUDE.md or
 * settings load and nothing is written to a repository. Returns the lines,
 * the exit code whatever that code is, and stderr, or `timed-out` once the
 * probe is stopped at its timeout: rate limits are not classified here.
 */
export function runClaudeProbe(
  prompt: string,
  options: ProbeOptions,
): Effect.Effect<ProbeResult, AgentInvocationError> {
  const args = buildProbeArgs(options);
  return Effect.tryPromise({
    try: () => spawnClaude(args, prompt, undefined, tmpdir(), undefined, options.timeoutMs),
    catch: (err): AgentInvocationError =>
      new AgentInvocationError({
        message: err instanceof Error ? err.message : String(err),
        argv: ["claude", ...args],
      }),
  }).pipe(
    Effect.map((spawned): ProbeResult =>
      spawned === "timed-out"
        ? { kind: "timed-out" }
        : {
            kind: "ended",
            lines: spawned.lines,
            exitCode: spawned.exitCode,
            stderr: spawned.stderr,
          },
    ),
  );
}

/**
 * A Claude Code session's transcript, `<claude root>/projects/<slug>/<id>.jsonl`.
 * The slug is that of the worktree as given, then of its realpath (macOS
 * resolves `/var` to `/private/var`, and Claude Code files sessions under the
 * resolved path); failing both, the first project folder holding `<id>.jsonl`.
 */
export function captureClaudeTranscript(
  claudeRoot: string | null,
  request: TranscriptRequest,
): Effect.Effect<TranscriptRead, never> {
  return captureFromStore(claudeRoot, request.sessionId, async (root) => {
    const projects = join(root, "projects");
    const file = `${request.sessionId}.jsonl`;
    const slugs = [claudeProjectSlug(request.cwd)];
    const real = await realpath(request.cwd).catch(() => request.cwd);
    if (claudeProjectSlug(real) !== slugs[0]) slugs.push(claudeProjectSlug(real));
    for (const slug of slugs) {
      const read = await readStoreFile(join(projects, slug, file));
      if (read.status === "found" || read.reason === "unreadable") return read;
    }
    const names = await listStoreNames(projects);
    if (names === "absent") return notFound(`no Claude Code projects folder at ${projects}`);
    for (const name of names) {
      const read = await readStoreFile(join(projects, name, file));
      if (read.status === "found") return read;
    }
    return notFound(`no transcript for session ${request.sessionId} under ${projects}`);
  });
}

export function runClaudeAgent(
  prompt: string,
  options: AgentRunOptions,
  resumeSessionId?: string,
  table: StructuredCallsTable = STRUCTURED_CALLS,
  progress?: (line: string) => void,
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
    args = buildArgs(options, resumeSessionId, table);
  } catch (err) {
    if (err instanceof SecurityEnforcementError) {
      return Effect.fail(err);
    }
    throw err;
  }
  const argv = ["claude", ...args];
  const schema = nativeSchemaOf(options.answerSchema, table);
  return Effect.gen(function* () {
    const { lines, stderr, end } = yield* Effect.tryPromise({
      try: () =>
        spawnClaude(
          args,
          promptFor(prompt, schema),
          options.outputJsonlPath,
          options.cwd,
          projectOnlyEnvironment(process.env),
          undefined,
          progress,
        ),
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
    const outcome = readClaudeOutcome(
      { lines, stderr, end },
      { schemaHandedNatively: schema !== undefined },
    );
    if (outcome.kind === "failure") {
      return yield* Effect.fail(failSession(outcome.failure, failed));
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
      structured: stampedStructured(outcome.structured, schema),
    };
  });
}
