import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Fake `claude` and `codex` executables for tests that drive the real
 * backend. Each is a Node script in a temporary bin directory that:
 * - appends `{ executable, argv, cwd }` as one JSON line to the file named by
 *   `PHAX_FAKE_CLI_LOG`, plus `outputSchema` (the content of the file named by
 *   `--output-schema`, read while it runs, since the adapter removes the file
 *   once the process ends) when it was given that flag;
 * - reads its stdin (the prompt) to the end;
 * - follows the JSON script file named by `PHAX_FAKE_CLI_SCRIPT`: optionally
 *   writes a file in its cwd; when its cwd's `.phax-context/` then holds both a
 *   Markdown handoff (`phase-handoff.md`) and the draft phax prepared for the
 *   handoff turn (`handoff.json`), fills the draft as the `phax handoff`
 *   commands would, the Markdown as its one delivered entry and one
 *   justification naming every deviation; then prints a canned stream (Claude's
 *   stream-json init, assistant message and result; codex's `--json` thread,
 *   item and turn events) carrying the script's final text and session id,
 *   or reports a rate limit and exits 1, or replays the script's raw
 *   `stream`; then writes its `stderr` and ends on its `signal` or
 *   `exitCode`, or, with `keepAlive`, stays alive until it is signalled;
 * - appends the lines it printed to its session store under `$HOME`, as the
 *   real CLI keeps its transcript: Claude to
 *   `.claude/projects/<slug of its cwd>/<id>.jsonl`, codex to
 *   `.codex/sessions/<UTC YYYY>/<MM>/<DD>/rollout-<timestamp>-<id>.jsonl`. A
 *   resume of the same id appends to the same file;
 * - appends `{ executable, stdin, env }` (the prompt it was given and its whole
 *   environment) as one JSON line to the file named by `PHAX_FAKE_CLI_TRACE`.
 *
 * `setScripts` plays one script per invocation, in order, the last one for any
 * invocation past the end.
 *
 * phax spawns `claude` by name, so a test prepends `binDir` to PATH (see
 * `env`); codex runs from its provider entry's `executable`, `codexPath`.
 * `env` also points HOME at a temporary directory, so no test reads ~/.phax
 * and the stores land under the test's own HOME.
 */
interface FakeCliScript {
  readonly sessionId: string;
  readonly finalText: string;
  /** A file the CLI writes, relative to its cwd, before it answers. */
  readonly writeFile?: { readonly path: string; readonly content: string };
  /** Report a rate limit instead of answering. */
  readonly rateLimit?: boolean;
  /**
   * Claude only: printed on the result event as `structured_output`, as Claude
   * Code does when it was given `--json-schema`. Absent by default.
   */
  readonly structuredOutput?: unknown;
  /**
   * Claude only: the result event's own text. `finalText` (the assistant
   * message's text) by default; `""` is an empty result and `null` leaves the
   * result key out.
   */
  readonly resultText?: string | null;
  /**
   * Claude only: end with an error result of this subtype instead of a
   * success (`is_error: true`, exit code 1), e.g.
   * `error_max_structured_output_retries`.
   */
  readonly errorResult?: {
    readonly subtype: string;
    readonly text?: string;
    readonly errors?: readonly string[];
  };
  /** False keeps the session out of the store, as a provider that lost it would. Default true. */
  readonly keepStore?: boolean;
  /** The usage of the assistant message Claude prints; a few tokens by default. */
  readonly assistantUsage?: Readonly<Record<string, number>>;
  /**
   * The `modelUsage` of Claude's result, by model id, as Claude Code reports it
   * (`inputTokens`, `outputTokens`, `cacheReadInputTokens`,
   * `cacheCreationInputTokens`, `costUSD`); a result with none by default.
   */
  readonly resultModelUsage?: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** Claude Code's version in the init event, e.g. `2.1.302`; none by default. */
  readonly claudeCodeVersion?: string;
  /**
   * A raw stream to replay instead of the canned one: each entry is printed
   * as one line, a string as is and anything else as JSON.
   */
  readonly stream?: readonly unknown[];
  /** Written to stderr once the stream is printed. */
  readonly stderr?: string;
  /** The exit code to end with once the stream is printed; 0 by default. */
  readonly exitCode?: number;
  /** A signal the CLI sends itself once the stream is printed, ending on it (e.g. `SIGTERM`). */
  readonly signal?: string;
  /**
   * True keeps the CLI alive once the stream (and `stderr`) is printed, until
   * it is signalled, as a provider that never ends its turn would; `exitCode`
   * and `signal` are then ignored. Unsignalled, it exits 1 after 30 s, so a
   * failing test leaves no process behind. False by default.
   */
  readonly keepAlive?: boolean;
  /**
   * True makes the CLI ignore SIGTERM, as a provider stuck in its own retry
   * loop may: only SIGKILL (or the 30 s bound of `keepAlive`) ends it. False
   * by default.
   */
  readonly ignoreSigterm?: boolean;
}

interface FakeCliInvocation {
  readonly executable: "claude" | "codex";
  readonly argv: readonly string[];
  readonly cwd: string;
  /** Codex only: the content of the `--output-schema` file at the time of the spawn. */
  readonly outputSchema?: string;
}

/** What an invocation was given besides its argv: the prompt on stdin and its environment. */
interface FakeCliTrace {
  readonly executable: "claude" | "codex";
  readonly stdin: string;
  readonly env: Readonly<Record<string, string>>;
}

export interface FakeProviderCli {
  readonly binDir: string;
  readonly claudePath: string;
  readonly codexPath: string;
  /** The variables to merge over `process.env`: PATH, HOME and the three files. */
  readonly env: Readonly<Record<string, string>>;
  setScript(script: FakeCliScript): void;
  /** One script per invocation, in order; the last one plays for any invocation past the end. */
  setScripts(scripts: readonly FakeCliScript[]): void;
  invocations(): readonly FakeCliInvocation[];
  /** The prompt and environment of each invocation, in order. */
  traces(): readonly FakeCliTrace[];
}

const SHARED = `
const fs = require("node:fs");
const path = require("node:path");
const executable = path.basename(process.argv[1]);
const schemaFlag = process.argv.indexOf("--output-schema");
const outputSchema = schemaFlag >= 0 ? fs.readFileSync(process.argv[schemaFlag + 1], "utf8") : undefined;
fs.appendFileSync(
  process.env.PHAX_FAKE_CLI_LOG,
  JSON.stringify({ executable, argv: process.argv.slice(2), cwd: process.cwd(), outputSchema }) + "\\n",
);
const scripted = JSON.parse(fs.readFileSync(process.env.PHAX_FAKE_CLI_SCRIPT, "utf8"));
// A list of scripts plays one per invocation, counting this one (just logged).
const nth = fs.readFileSync(process.env.PHAX_FAKE_CLI_LOG, "utf8").split("\\n").filter(Boolean).length;
const script = Array.isArray(scripted) ? scripted[Math.min(nth, scripted.length) - 1] : scripted;
const printed = [];
const print = (event) => {
  const line = JSON.stringify(event);
  printed.push(line);
  process.stdout.write(line + "\\n");
};
// Append what was printed to the session's store file, chosen by \`storeFile\`
// once the process exits, whichever way it exits.
function keepInStore(storeFile) {
  process.on("exit", () => {
    if (script.keepStore === false || printed.length === 0) return;
    const file = storeFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, printed.join("\\n") + "\\n");
  });
}
// An agent that left its phase's handoff as Markdown in .phax-context/phase-handoff.md also
// fills the draft phax prepared for the handoff turn, .phax-context/handoff.json, as the phax
// handoff commands would: the Markdown as its one delivered entry, and one justification naming
// every deviation the draft lists. Neither is read unless it is a regular file.
function fillHandoffDraft() {
  const context = path.join(process.cwd(), ".phax-context");
  const read = (name) => {
    try {
      const file = path.join(context, name);
      return fs.lstatSync(file).isFile() ? fs.readFileSync(file, "utf8") : undefined;
    } catch {
      return undefined;
    }
  };
  const markdown = read("phase-handoff.md");
  const text = read("handoff.json");
  if (markdown === undefined || text === undefined) return;
  let draft;
  try {
    draft = JSON.parse(text);
  } catch {
    return;
  }
  const paths = Array.isArray(draft.deviations) ? draft.deviations.map((deviation) => deviation.path) : [];
  draft.delivered = [markdown];
  draft.deviationJustifications = paths.length === 0 ? [] : [{ paths, why: "fake handoff" }];
  fs.writeFileSync(path.join(context, "handoff.json"), JSON.stringify(draft, null, 2) + "\\n");
}
// Replay the script's raw stream instead of the canned one, when it has one.
// Then write its stderr and end on its signal or exit code, whichever stream
// was printed.
function answer(stream) {
  if (script.writeFile) {
    const target = path.join(process.cwd(), script.writeFile.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, script.writeFile.content);
  }
  fillHandoffDraft();
  if (script.stream !== undefined) {
    for (const entry of script.stream) {
      const line = typeof entry === "string" ? entry : JSON.stringify(entry);
      printed.push(line);
      process.stdout.write(line + "\\n");
    }
  } else {
    stream();
  }
  if (script.stderr !== undefined) process.stderr.write(script.stderr);
  if (script.ignoreSigterm === true) process.on("SIGTERM", () => {});
  if (script.keepAlive === true) {
    // Hang until signalled: the default SIGTERM handling ends the process. A
    // test that never signals it (a broken watchdog) leaves no process behind
    // past this bound.
    setTimeout(() => process.exit(1), 30_000);
    return;
  }
  if (script.signal !== undefined) {
    process.stdout.write("", () => process.kill(process.pid, script.signal));
    return;
  }
  if (script.exitCode !== undefined) process.exitCode = script.exitCode;
}
let stdin = "";
process.stdin.on("data", (chunk) => { stdin += chunk; });
process.stdin.on("end", () => {
  if (process.env.PHAX_FAKE_CLI_TRACE === undefined) return;
  fs.appendFileSync(
    process.env.PHAX_FAKE_CLI_TRACE,
    JSON.stringify({ executable, stdin, env: process.env }) + "\\n",
  );
});
`;

const CLAUDE = `${SHARED}
keepInStore(() =>
  path.join(
    process.env.HOME,
    ".claude",
    "projects",
    process.cwd().replace(/[^A-Za-z0-9]/g, "-"),
    script.sessionId + ".jsonl",
  ),
);
process.stdin.on("end", () => answer(() => {
  const id = script.sessionId;
  print({
    type: "system",
    subtype: "init",
    session_id: id,
    model: "claude-sonnet-5-5",
    tools: [],
    ...(script.claudeCodeVersion === undefined ? {} : { claude_code_version: script.claudeCodeVersion }),
  });
  if (script.rateLimit) {
    // Claude Code ends a refused request with a synthetic API-error message
    // and an error result of subtype "success".
    print({
      type: "assistant",
      session_id: id,
      message: { model: "<synthetic>", role: "assistant", type: "message", content: [{ type: "text", text: "API Error: rate limit exceeded" }] },
      error: "rate_limit",
      is_api_error_message: true,
    });
    print({
      type: "result",
      subtype: "success",
      is_error: true,
      terminal_reason: "api_error",
      api_error_status: 429,
      result: "API Error: rate limit exceeded",
      session_id: id,
    });
    process.exit(1);
  }
  print({
    type: "assistant",
    session_id: id,
    message: {
      id: "msg_01",
      type: "message",
      role: "assistant",
      model: "claude-sonnet-5-5",
      content: [{ type: "text", text: script.finalText }],
      usage: script.assistantUsage ?? { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    },
  });
  if (script.errorResult !== undefined) {
    print({
      type: "result",
      subtype: script.errorResult.subtype,
      is_error: true,
      ...(script.errorResult.text === undefined ? {} : { result: script.errorResult.text }),
      ...(script.errorResult.errors === undefined ? {} : { errors: script.errorResult.errors }),
      session_id: id,
    });
    process.exitCode = 1;
    return;
  }
  const resultText = script.resultText === undefined ? script.finalText : script.resultText;
  print({
    type: "result",
    subtype: "success",
    is_error: false,
    ...(resultText === null ? {} : { result: resultText }),
    ...("structuredOutput" in script ? { structured_output: script.structuredOutput } : {}),
    session_id: id,
    ...(script.resultModelUsage === undefined ? {} : { modelUsage: script.resultModelUsage, duration_ms: 1000 }),
  });
}));
`;

const CODEX = `${SHARED}
// The session's existing rollout, so a resume appends to it; else a new one
// filed under today's UTC date.
function rolloutFile() {
  const sessions = path.join(process.env.HOME, ".codex", "sessions");
  const suffix = "-" + script.sessionId + ".jsonl";
  const found = fs.existsSync(sessions)
    ? fs.readdirSync(sessions, { recursive: true }).find((name) => String(name).endsWith(suffix))
    : undefined;
  if (found !== undefined) return path.join(sessions, String(found));
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const day = [now.getUTCFullYear(), pad(now.getUTCMonth() + 1), pad(now.getUTCDate())];
  const stamp = now.toISOString().slice(0, 19).replace(/:/g, "-");
  return path.join(sessions, ...day.map(String), "rollout-" + stamp + suffix);
}
keepInStore(rolloutFile);
process.stdin.on("end", () => answer(() => {
  if (script.rateLimit) {
    print({ type: "error", message: "rate limit exceeded" });
    process.exit(1);
  }
  print({ type: "thread.started", thread_id: script.sessionId });
  print({ type: "turn.started" });
  print({ type: "item.completed", item: { id: "item_0", type: "agent_message", text: script.finalText } });
  print({ type: "turn.completed", usage: { input_tokens: 10, output_tokens: 5 } });
}));
`;

function writeExecutable(path: string, body: string): void {
  writeFileSync(path, `#!${process.execPath}\n${body}`);
  chmodSync(path, 0o755);
}

/** Install the fake CLIs under `root` (a fresh temporary directory). */
export function makeFakeProviderCli(root: string): FakeProviderCli {
  const binDir = join(root, "bin");
  const home = join(root, "home");
  const logPath = join(root, "fake-cli.log.jsonl");
  const scriptPath = join(root, "fake-cli.script.json");
  const tracePath = join(root, "fake-cli.trace.jsonl");
  mkdirSync(binDir, { recursive: true });
  mkdirSync(home, { recursive: true });
  const claudePath = join(binDir, "claude");
  const codexPath = join(binDir, "codex");
  writeExecutable(claudePath, CLAUDE);
  writeExecutable(codexPath, CODEX);
  return {
    binDir,
    claudePath,
    codexPath,
    env: {
      PATH: `${binDir}:${process.env["PATH"] ?? ""}`,
      HOME: home,
      PHAX_FAKE_CLI_LOG: logPath,
      PHAX_FAKE_CLI_SCRIPT: scriptPath,
      PHAX_FAKE_CLI_TRACE: tracePath,
    },
    setScript: (script) => writeFileSync(scriptPath, JSON.stringify(script)),
    setScripts: (scripts) => writeFileSync(scriptPath, JSON.stringify(scripts)),
    invocations: () =>
      existsSync(logPath)
        ? readFileSync(logPath, "utf8")
            .split("\n")
            .filter((line) => line.length > 0)
            .map((line) => JSON.parse(line) as FakeCliInvocation)
        : [],
    traces: () =>
      existsSync(tracePath)
        ? readFileSync(tracePath, "utf8")
            .split("\n")
            .filter((line) => line.length > 0)
            .map((line) => JSON.parse(line) as FakeCliTrace)
        : [],
  };
}
