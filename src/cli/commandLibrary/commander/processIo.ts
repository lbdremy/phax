// The port's one process edge: the process as the runner reads it. Listed in the
// CLI_DIRECT_IO_ALLOWLIST of tests/unit/architecturalGuards.test.ts.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { Effect } from "effect";
import { stripControlCharacters } from "../../../domain/text/controlCharacters.js";
import type { Io } from "../contract/index.js";

const readAll = async (stream: NodeJS.ReadableStream): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
};

/** Why a file operation failed, as a phrase: Node's `ENOENT: no such file or directory, open 'x'`
 *  as `no such file or directory`. */
const why = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^[A-Z0-9_]+: /, "").replace(/, [a-z]+ '.*'$/, "");
};

/** Whether a stream is a terminal: Node sets `isTTY` only on one, whatever its type says. */
const isTerminal = (stream: { readonly isTTY?: boolean }): boolean => stream.isTTY === true;

/** The process as the runner reads it: the arguments after the script, stdin read once when a
 *  command declares it, the environment, the terminal, stdout and stderr, and the files. */
export function processIo(process: NodeJS.Process): Io {
  const isTty = isTerminal(process.stdout);
  const columns = process.stdout.columns;
  // Read once, on the first evaluation of `stdin`; every evaluation answers the same text.
  let stdin: Promise<string> | undefined;
  return {
    argv: process.argv.slice(2),
    stdin: Effect.promise(() => (stdin ??= readAll(process.stdin))),
    stdinIsTerminal: isTerminal(process.stdin),
    readFile: (path) =>
      Effect.tryPromise({
        try: async (): Promise<Uint8Array> => new Uint8Array(await readFile(path)),
        catch: why,
      }),
    writeFile: (path, bytes) =>
      Effect.tryPromise({
        try: async () => {
          await mkdir(dirname(path), { recursive: true });
          await writeFile(path, bytes);
        },
        catch: why,
      }),
    env: process.env,
    terminal: {
      columns: isTty && typeof columns === "number" ? columns : 80,
      color: isTty && process.env["NO_COLOR"] === undefined,
    },
    out: (text) =>
      Effect.sync(() => {
        process.stdout.write(text);
      }),
    err: (text) =>
      Effect.sync(() => {
        process.stderr.write(text);
      }),
  };
}

/** Exits once what was written to stdout and stderr is handed off: an exit right after a write
 *  to a pipe can cut it. */
export function exitAfterFlush(process: NodeJS.Process, code: number): void {
  process.stdout.write("", () => {
    process.stderr.write("", () => {
      process.exit(code);
    });
  });
}

/** The line a crash leaves on stderr, stripped of control characters like any text-mode write. */
export function writeDefect(
  process: { readonly stderr: { write(text: string): unknown } },
  error: unknown,
): void {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(stripControlCharacters(`defect: ${message}\n`));
}
