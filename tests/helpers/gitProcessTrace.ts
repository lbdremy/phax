import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeTempDir } from "./tempGit.js";

// Counts the git processes a piece of code starts, through git's trace2 event
// stream: GIT_TRACE2_EVENT names a file, and every git process (and every git
// a git process starts) appends a `start` event carrying its argv and a session
// id. A process phax itself starts has a session id with no `/`; one git
// started has its parent's id and a `/` in its own. A caller counts `processes`
// and never parses the trace itself.

/** One git process: its argv without the leading `git`, and its signature. */
export interface TracedGitProcess {
  readonly argv: readonly string[];
  /** The subcommand with its leading flags, `-c`/`-C` values left out, e.g. `hash-object -w --stdin`. */
  readonly signature: string;
  /** The event time, as git wrote it (ISO 8601, microseconds). */
  readonly time: string;
  readonly sid: string;
}

export interface GitProcessTrace {
  /** The git processes the code started itself, in start order. */
  readonly processes: readonly TracedGitProcess[];
  /** The processes those started in turn (hooks, helpers), apart. */
  readonly nested: readonly TracedGitProcess[];
}

// Options that take a separate value word before the subcommand.
const VALUE_OPTIONS = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--exec-path",
]);

// Subcommands whose own first word is part of what they do.
const COMPOUND = new Set(["worktree", "remote", "stash", "submodule", "notes", "maintenance"]);

/**
 * The signature of a git argv (without the leading `git`): the subcommand, its
 * action word for a compound one, then the flags that follow directly, up to
 * the first word that is not a flag or is an `--end-of-options` / `--` marker.
 * The values of `-c` and `-C`, which come before the subcommand, are skipped.
 */
export function signatureOf(argv: readonly string[]): string {
  let i = 0;
  let subcommand: string | undefined;
  for (; i < argv.length; i += 1) {
    const word = argv[i];
    if (word === undefined) break;
    if (VALUE_OPTIONS.has(word)) i += 1;
    else if (!word.startsWith("-")) {
      subcommand = word;
      break;
    }
  }
  if (subcommand === undefined) return "(none)";
  const parts = [subcommand];
  const rest = argv.slice(i + 1);
  const action = rest[0];
  if (COMPOUND.has(subcommand) && action !== undefined && !action.startsWith("-")) {
    parts.push(action);
    rest.shift();
  }
  for (const word of rest) {
    if (!word.startsWith("-") || word === "--" || word === "--end-of-options") break;
    parts.push(word);
  }
  return parts.join(" ");
}

interface StartEvent {
  readonly sid: string;
  readonly time: string;
  readonly argv: readonly string[];
}

const asStartEvent = (value: unknown): StartEvent | null => {
  if (typeof value !== "object" || value === null) return null;
  const event: unknown = Reflect.get(value, "event");
  const sid: unknown = Reflect.get(value, "sid");
  const time: unknown = Reflect.get(value, "time");
  const argv: unknown = Reflect.get(value, "argv");
  if (event !== "start" || typeof sid !== "string" || typeof time !== "string") return null;
  if (!Array.isArray(argv)) return null;
  const words: string[] = [];
  for (const word of argv) {
    if (typeof word !== "string") return null;
    words.push(word);
  }
  return { sid, time, argv: words };
};

/** Split the text of a trace2 event file into phax's own processes and the nested ones. */
export function parseTraceEvents(text: string): GitProcessTrace {
  const starts: TracedGitProcess[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    const start = asStartEvent(parsed);
    if (start === null) continue;
    const argv = start.argv.slice(1);
    starts.push({ argv, signature: signatureOf(argv), time: start.time, sid: start.sid });
  }
  // Event times are ISO strings of one width, so they sort as text; the sort is stable.
  const ordered = starts.toSorted((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  return {
    processes: ordered.filter((p) => !p.sid.includes("/")),
    nested: ordered.filter((p) => p.sid.includes("/")),
  };
}

/** Run `run` with git's trace2 events on, and return its result with the git processes it started. */
export async function traceGitProcesses<A>(
  run: () => Promise<A>,
): Promise<GitProcessTrace & { readonly result: A }> {
  const dir = mkdtempSync(join(tmpdir(), "phax-git-trace-"));
  const file = join(dir, "trace2.jsonl");
  const previous = process.env["GIT_TRACE2_EVENT"];
  process.env["GIT_TRACE2_EVENT"] = file;
  try {
    const result = await run();
    const text = existsSync(file) ? readFileSync(file, "utf8") : "";
    return { result, ...parseTraceEvents(text) };
  } finally {
    if (previous === undefined) delete process.env["GIT_TRACE2_EVENT"];
    else process.env["GIT_TRACE2_EVENT"] = previous;
    removeTempDir(dir);
  }
}
