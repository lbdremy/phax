import { Effect } from "effect";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { Shell, type ShellPipeOptions, type ShellPipeResult } from "../../src/ports/shell.js";
import { removeTempDir } from "../helpers/tempGit.js";

// The Node adapter's `runPipe` against real processes: node scripts written
// into a temporary folder, and POSIX tools present on macOS and Linux.

let dir: string;
let copyStdin: string;
let stdinReport: string;
let argvPrinter: string;
let marker: string;

beforeAll(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "phax-shell-pipe-")));
  // Copies its stdin to the file named by its argument, then says how many bytes it read.
  copyStdin = script(
    "copy-stdin.cjs",
    [
      `const out = require("node:fs").createWriteStream(process.argv[2]);`,
      "let bytes = 0;",
      `process.stdin.on("data", (chunk) => { bytes += chunk.length; });`,
      "process.stdin.pipe(out);",
      `out.on("finish", () => process.stdout.write("received " + bytes + "\\n"));`,
    ].join("\n"),
  );
  // Prints what its stdin is: a FIFO, a socket, a terminal, and how many bytes one read gets.
  stdinReport = script(
    "stdin-report.cjs",
    [
      `const fs = require("node:fs");`,
      "let report;",
      "try {",
      "  const stats = fs.fstatSync(0);",
      "  const buffer = Buffer.alloc(1024);",
      '  report = { fifo: stats.isFIFO(), socket: stats.isSocket(), tty: require("node:tty").isatty(0), bytes: fs.readSync(0, buffer, 0, 1024, null) };',
      "} catch (err) {",
      "  report = { closed: err.code };",
      "}",
      "process.stdout.write(JSON.stringify(report));",
    ].join("\n"),
  );
  // Prints its arguments joined with nothing between them.
  argvPrinter = script("argv.cjs", `process.stdout.write(process.argv.slice(2).join(""));`);
  // Leaves a file behind to show it ran.
  marker = script(
    "marker.cjs",
    `require("node:fs").writeFileSync(process.argv[2], "ran"); process.stdout.write("x\\n");`,
  );
});

afterAll(() => {
  removeTempDir(dir);
});

function script(name: string, body: string): string {
  const path = join(dir, name);
  writeFileSync(path, body);
  return path;
}

const node = (...args: string[]): readonly [string, ...string[]] => [process.execPath, ...args];

let runs = 0;

/** Runs the pipe in `dir`, its copy at a fresh path, and answers the result with that path. */
async function runPipe(
  producer: readonly [string, ...string[]],
  consumer: readonly [string, ...string[]],
): Promise<{ readonly result: ShellPipeResult; readonly copyPath: string }> {
  runs += 1;
  const options: ShellPipeOptions = {
    producer,
    consumer,
    cwd: dir,
    producerCopyPath: join(dir, `run-${runs}`, "step.log.producer-1.tmp"),
  };
  const result = await Effect.runPromise(
    Effect.flatMap(Shell, (shell) => shell.runPipe(options)).pipe(Effect.provide(NodeShellLayer)),
  );
  return { result, copyPath: options.producerCopyPath };
}

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

describe("NodeShellLayer.runPipe without a shell", () => {
  it("passes $HOME, * and %s to the producer as literal words", async () => {
    const out = join(dir, "argv.out");

    const { result, copyPath } = await runPipe(
      node(argvPrinter, "%s", "$HOME", "*"),
      node(copyStdin, out),
    );

    expect(readFileSync(out, "utf8")).toBe("%s$HOME*");
    expect(readFileSync(copyPath, "utf8")).toBe("%s$HOME*");
    expect(result.producer.end).toEqual({ kind: "exited", exitCode: 0 });
    expect(result.consumer.end).toEqual({ kind: "exited", exitCode: 0 });
    expect(result.consumer.stdout).toBe("received 8\n");
  });

  it("gives the producer no stdin to read: not a pipe, a socket nor a terminal, and empty", async () => {
    const out = join(dir, "stdin-report.out");

    const { result } = await runPipe(node(stdinReport), node(copyStdin, out));

    expect(result.producer.end).toEqual({ kind: "exited", exitCode: 0 });
    expect(JSON.parse(readFileSync(out, "utf8"))).toEqual({
      fifo: false,
      socket: false,
      tty: false,
      bytes: 0,
    });
  });
});

describe("NodeShellLayer.runPipe reports", () => {
  it("runs the consumer on an empty input when the producer prints nothing and exits 1", async () => {
    const out = join(dir, "empty.out");

    const { result, copyPath } = await runPipe(node("-e", "process.exit(1)"), node(copyStdin, out));

    expect(result.producer.end).toEqual({ kind: "exited", exitCode: 1 });
    expect(result.consumer.end).toEqual({ kind: "exited", exitCode: 0 });
    expect(result.consumer.stdout).toBe("received 0\n");
    expect(readFileSync(out)).toHaveLength(0);
    expect(readFileSync(copyPath)).toHaveLength(0);
  });

  it("streams an 8 MiB report whole into the consumer and byte-identical into the copy", async () => {
    const size = 8 * 1024 * 1024;
    const source = join(dir, "report.bin");
    const bytes = randomBytes(size);
    writeFileSync(source, bytes);
    const out = join(dir, "report.out");

    const { result, copyPath } = await runPipe(["cat", source], node(copyStdin, out));

    expect(result.producer.end).toEqual({ kind: "exited", exitCode: 0 });
    expect(result.consumer.end).toEqual({ kind: "exited", exitCode: 0 });
    expect(result.consumer.stdout).toBe(`received ${size}\n`);
    const received = readFileSync(out);
    const copied = readFileSync(copyPath);
    expect(received).toHaveLength(size);
    expect(copied).toHaveLength(size);
    expect(sha256(received)).toBe(sha256(bytes));
    expect(sha256(copied)).toBe(sha256(bytes));
  });

  // libuv resets every signal to its default in a spawned child, so `yes`
  // meets SIGPIPE (and dies of it) once phax stops reading after `head` exits,
  // even though phax's own process ignores SIGPIPE.
  it("reports a producer ended by SIGPIPE when the consumer stops reading", async () => {
    const started = Date.now();

    const { result } = await runPipe(["yes"], ["head", "-n", "1"]);

    expect(result.producer.end).toEqual({
      kind: "signaled",
      signal: "SIGPIPE",
      signalNumber: constants.signals.SIGPIPE,
    });
    expect(result.consumer.end).toEqual({ kind: "exited", exitCode: 0 });
    expect(result.consumer.stdout).toBe("y\n");
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("reports a producer that kills itself with SIGKILL, by name and number", async () => {
    const out = join(dir, "killed.out");

    const { result } = await runPipe(
      node("-e", `process.kill(process.pid, "SIGKILL")`),
      node(copyStdin, out),
    );

    expect(result.producer.end).toEqual({ kind: "signaled", signal: "SIGKILL", signalNumber: 9 });
    expect(result.consumer.end).toEqual({ kind: "exited", exitCode: 0 });
  });

  it("reports a missing producer unspawnable, the consumer ending on an empty input", async () => {
    const missing = join(dir, "no-such-producer");
    const out = join(dir, "orphan.out");

    const { result, copyPath } = await runPipe([missing], node(copyStdin, out));

    expect(result.producer.end).toEqual({
      kind: "unspawnable",
      message: expect.stringContaining("ENOENT"),
    });
    expect(result.consumer.end).toEqual({ kind: "exited", exitCode: 0 });
    expect(result.consumer.stdout).toBe("received 0\n");
    expect(readFileSync(out)).toHaveLength(0);
    expect(readFileSync(copyPath)).toHaveLength(0);
  });

  it("reports a missing consumer unspawnable and leaves the producer not run", async () => {
    const missing = join(dir, "no-such-consumer");
    const ran = join(dir, "producer-ran");

    const { result, copyPath } = await runPipe(node(marker, ran), [missing, "--check"]);

    expect(result).toEqual({
      producer: { end: { kind: "not-run" }, stderr: "" },
      consumer: {
        end: { kind: "unspawnable", message: expect.stringContaining("ENOENT") },
        stdout: "",
        stderr: "",
        stdoutEncoding: "utf8",
      },
    });
    expect(existsSync(ran)).toBe(false);
    expect(readFileSync(copyPath)).toHaveLength(0);
  });
});
