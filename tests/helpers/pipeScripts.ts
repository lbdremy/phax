// The fixture tools of the piped-writers acceptance tests (spec piped-writers
// §8). Each writer adds one small node script under `tools/pipe/` to the files
// a case commits at its base (`files`, handed to the before-gate harness, which
// writes them into the case's temporary repository) and answers the command
// string that runs it from the phase worktree: `node tools/pipe/<name>.cjs`
// followed by its arguments. A path argument is taken from the worktree when
// relative; a test passes an absolute path to keep a record outside it.

/** A tool that is on no PATH: a command naming it cannot be spawned. */
export const MISSING_TOOL = "phax-missing-tool-7f3a9c";

/**
 * The producer a consumer ends by SIGPIPE: the POSIX `yes`, which writes
 * without end and is killed by the signal once its reader is gone. A node
 * producer is not ended by SIGPIPE (node ignores the signal).
 */
export const SIGPIPE_PRODUCER = "yes";

export interface PipeScripts {
  /** Every script written so far, by repository path, with its content. */
  readonly files: Readonly<Record<string, string>>;
  /** A producer printing `report` as JSON on stdout, then exiting with `exit`. */
  jsonReport(report: unknown, exit: number): string;
  /** A producer printing `REPORT` on stdout and `warn` on stderr, then exiting 1. */
  reportAndWarn(): string;
  /**
   * A producer printing, as JSON on stdout, the arguments it received after
   * its script (`argv`, here `words` as written in the command string) and
   * what its stdin is (`stdin`: a FIFO, a socket, a terminal, and how many
   * bytes one read gets from it).
   */
  argv(...words: readonly string[]): string;
  /** A producer printing nothing, then exiting with `exit`. */
  silent(exit: number): string;
  /** A producer printing one line, then killing itself with SIGKILL. */
  selfKill(): string;
  /** A producer printing the file at `path` on stdout, then exiting with `exit`. */
  printFile(path: string, exit: number): string;
  /** A consumer writing all of its stdin to `path`, then exiting with `exit`. */
  toFile(path: string, exit: number): string;
  /** A consumer reading its stdin to the end and writing the byte count it read to `path`; exits 0. */
  countBytes(path: string): string;
  /** A consumer reading its stdin to the end, printing `done` on stdout and `note` on stderr, then exiting with `exit`. */
  doneNote(exit: number): string;
  /** A consumer printing the first line of its stdin, then exiting 0 without reading on. */
  oneLine(): string;
  /** A consumer reading a `{ "findings": [...] }` report on stdin: exits 1 when it holds a finding, 0 otherwise. */
  checker(): string;
  /**
   * A formatter: appends one JSON line `{ "formatted": file, "saw": <file's
   * content, or null> }` to the log at `log`, and changes nothing else.
   */
  formatter(log: string, file: string): string;
}

const DIR = "tools/pipe";

// Reads the whole of stdin, then calls `done` with it as a Buffer.
const READ_ALL = [
  "const chunks = [];",
  'process.stdin.on("data", (chunk) => chunks.push(chunk));',
  'process.stdin.on("end", () => done(Buffer.concat(chunks)));',
].join("\n");

const SOURCES = {
  "report-and-warn": [
    'process.stdout.write("REPORT\\n");',
    'process.stderr.write("warn\\n");',
    "process.exitCode = 1;",
  ],
  argv: [
    'const fs = require("node:fs");',
    "let stdin;",
    "try {",
    "  const stats = fs.fstatSync(0);",
    "  const buffer = Buffer.alloc(1024);",
    '  stdin = { fifo: stats.isFIFO(), socket: stats.isSocket(), tty: require("node:tty").isatty(0), bytes: fs.readSync(0, buffer, 0, 1024, null) };',
    "} catch (err) {",
    "  stdin = { closed: err.code };",
    "}",
    "process.stdout.write(JSON.stringify({ argv: process.argv.slice(2), stdin }));",
  ],
  silent: ["process.exitCode = Number(process.argv[2]);"],
  "self-kill": ['process.stdout.write("partial\\n", () => process.kill(process.pid, "SIGKILL"));'],
  "print-file": [
    'process.stdout.write(require("node:fs").readFileSync(process.argv[2]));',
    "process.exitCode = Number(process.argv[3]);",
  ],
  "to-file": [
    "function done(input) {",
    '  require("node:fs").writeFileSync(process.argv[2], input);',
    "  process.exitCode = Number(process.argv[3]);",
    "}",
    READ_ALL,
  ],
  "count-bytes": [
    "function done(input) {",
    '  require("node:fs").writeFileSync(process.argv[2], String(input.length));',
    "}",
    READ_ALL,
  ],
  "done-note": [
    "function done() {",
    '  process.stdout.write("done\\n");',
    '  process.stderr.write("note\\n");',
    "  process.exitCode = Number(process.argv[2]);",
    "}",
    READ_ALL,
  ],
  "one-line": [
    'let seen = "";',
    "let ended = false;",
    'process.stdin.on("data", (chunk) => {',
    "  if (ended) return;",
    "  seen += chunk;",
    '  const end = seen.indexOf("\\n");',
    "  if (end < 0) return;",
    "  ended = true;",
    "  process.stdout.write(seen.slice(0, end + 1), () => process.exit(0));",
    "});",
  ],
  checker: [
    "function done(input) {",
    "  const findings = JSON.parse(input.toString()).findings;",
    "  process.stdout.write(`findings: ${findings.length}\\n`);",
    "  process.exitCode = findings.length > 0 ? 1 : 0;",
    "}",
    READ_ALL,
  ],
  formatter: [
    'const fs = require("node:fs");',
    "const [log, file] = process.argv.slice(2);",
    'const saw = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;',
    'fs.appendFileSync(log, JSON.stringify({ formatted: file, saw }) + "\\n");',
  ],
} as const satisfies Record<string, readonly string[]>;

/** A fresh set of fixture tools: each writer adds its script to `files` and answers its command. */
export function pipeScripts(): PipeScripts {
  const files: Record<string, string> = {};
  let reports = 0;

  const script = (name: string, lines: readonly string[]): string => {
    const path = `${DIR}/${name}.cjs`;
    files[path] = `${lines.join("\n")}\n`;
    return path;
  };
  const command = (path: string, ...args: readonly (string | number)[]): string =>
    ["node", path, ...args.map(String)].join(" ");
  const fixed = (name: keyof typeof SOURCES, ...args: readonly (string | number)[]): string =>
    command(script(name, SOURCES[name]), ...args);

  return {
    files,
    jsonReport: (report, exit) => {
      reports += 1;
      const path = script(`report-${reports}`, [
        `process.stdout.write(${JSON.stringify(JSON.stringify(report))});`,
        "process.exitCode = Number(process.argv[2]);",
      ]);
      return command(path, exit);
    },
    reportAndWarn: () => fixed("report-and-warn"),
    argv: (...words) => fixed("argv", ...words),
    silent: (exit) => fixed("silent", exit),
    selfKill: () => fixed("self-kill"),
    printFile: (path, exit) => fixed("print-file", path, exit),
    toFile: (path, exit) => fixed("to-file", path, exit),
    countBytes: (path) => fixed("count-bytes", path),
    doneNote: (exit) => fixed("done-note", exit),
    oneLine: () => fixed("one-line"),
    checker: () => fixed("checker"),
    formatter: (log, file) => fixed("formatter", log, file),
  };
}
