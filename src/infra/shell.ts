import { Effect, Layer } from "effect";
import { Buffer, isUtf8 } from "node:buffer";
import { type ChildProcess, spawn } from "node:child_process";
import type { WriteStream } from "node:fs";
import { mkdir, open } from "node:fs/promises";
import { constants } from "node:os";
import { dirname } from "node:path";
import type { Readable, Writable } from "node:stream";
import {
  type PipeEnd,
  Shell,
  ShellError,
  type ShellPipeOptions,
  type ShellPipeResult,
  type ShellRunResult,
} from "../ports/shell.js";

// Grace between asking a timed-out child to stop and forcing it, so a process
// that ignores SIGTERM never outlives the CLI.
const SIGKILL_GRACE_MS = 5_000;

function spawnCommand(
  command: readonly [string, ...string[]],
  cwd: string,
  stdin?: string,
  timeoutMs?: number,
): Promise<ShellRunResult> {
  return new Promise((resolve, reject) => {
    const [executable, ...args] = command;
    const proc =
      stdin !== undefined
        ? spawn(executable, args, { cwd, stdio: ["pipe", "pipe", "pipe"] })
        : spawn(executable, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });

    // Raw chunks, decoded once on `close`: a multi-byte character split across
    // two chunks would otherwise become two replacement characters.
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];

    proc.stdout.on("data", (chunk: Buffer) => {
      stdoutChunks.push(chunk);
    });
    proc.stderr.on("data", (chunk: Buffer) => {
      stderrChunks.push(chunk);
    });

    // Rejecting on the timer rather than waiting for `close` means a child that
    // ignores SIGTERM still frees the caller; the later `close` lands on an
    // already-settled promise and is a no-op.
    // The grace timer is unref'd so it never holds the CLI open, and the CLI
    // exits as soon as its command ends: the `exit` hook kills the child then,
    // or it would be orphaned and, ignoring SIGTERM, never end.
    const forceKill = (): void => {
      proc.kill("SIGKILL");
    };
    const killTimer =
      timeoutMs !== undefined
        ? setTimeout(() => {
            proc.kill("SIGTERM");
            process.once("exit", forceKill);
            setTimeout(forceKill, SIGKILL_GRACE_MS).unref();
            reject(new Error(`timed out after ${timeoutMs}ms: ${command.join(" ")}`));
          }, timeoutMs)
        : undefined;

    proc.on("close", (code) => {
      clearTimeout(killTimer);
      process.off("exit", forceKill);
      const stdoutBytes = Buffer.concat(stdoutChunks);
      // `toString("utf8")` keeps a leading BOM, unlike a default `TextDecoder`.
      resolve({
        exitCode: code ?? 1,
        stdout: stdoutBytes.toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
        stdoutEncoding: isUtf8(stdoutBytes) ? "utf8" : "invalid-utf8",
      });
    });

    proc.on("error", (err) => {
      clearTimeout(killTimer);
      process.off("exit", forceKill);
      reject(err);
    });

    if (stdin !== undefined) {
      // A child that exits before draining stdin makes the write fail with
      // EPIPE. An unhandled `error` on this stream is an uncaught exception —
      // it never reaches the caller — so swallow it and let the `close`
      // handler report the real exit code instead.
      proc.stdin!.on("error", () => {});
      proc.stdin!.write(stdin);
      proc.stdin!.end();
    }
  });
}

/** How a command that ran ended. */
type ClosedEnd = Extract<PipeEnd, { readonly kind: "exited" | "signaled" }>;

type Started<C extends ChildProcess> =
  | { readonly ok: true; readonly child: C; readonly closed: Promise<ClosedEnd> }
  | { readonly ok: false; readonly message: string };

function endOf(code: number | null, signal: NodeJS.Signals | null): ClosedEnd {
  if (signal !== null) {
    return { kind: "signaled", signal, signalNumber: constants.signals[signal] };
  }
  return { kind: "exited", exitCode: code ?? 1 };
}

// Spawns a child and waits until it runs or cannot be spawned. A spawn
// failure is data: a missing executable or cwd arrives as an `error` event,
// and a word Node refuses (a NUL byte) as a thrown error.
async function start<C extends ChildProcess>(make: () => C): Promise<Started<C>> {
  let child: C;
  try {
    child = make();
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
  // Listened for before the spawn is awaited, so no end is missed.
  const closed = new Promise<ClosedEnd>((resolve) => {
    child.once("close", (code, signal) => resolve(endOf(code, signal)));
  });
  const failure = await new Promise<string | undefined>((resolve) => {
    child.once("spawn", () => resolve(undefined));
    child.once("error", (err) => resolve(err.message));
  });
  // phax neither kills nor messages these children, so no later `error` is
  // expected; one must still never be an uncaught exception.
  child.on("error", () => {});
  return failure === undefined ? { ok: true, child, closed } : { ok: false, message: failure };
}

/** Raw chunks, decoded once by the caller: a character split across two chunks stays whole. */
function collect(stream: Readable): Buffer[] {
  const chunks: Buffer[] = [];
  stream.on("data", (chunk: Buffer) => {
    chunks.push(chunk);
  });
  return chunks;
}

// Opened before either command is spawned, so a copy that cannot be written
// fails the pipe before anything runs. Resolves `closed` with the first write
// error, once the file is closed. A copy fault is phax's own: thrown, it
// becomes the `ShellError` of `runPipe`.
async function openCopy(
  path: string,
): Promise<{ readonly copy: WriteStream; readonly closed: Promise<Error | undefined> }> {
  let copy: WriteStream;
  try {
    await mkdir(dirname(path), { recursive: true });
    copy = (await open(path, "w")).createWriteStream();
  } catch (err) {
    throw new Error(
      `could not open the producer's copy at ${path}: ${err instanceof Error ? err.message : String(err)}`,
      { cause: err },
    );
  }
  const closed = new Promise<Error | undefined>((resolve) => {
    let failure: Error | undefined;
    copy.on("error", (err) => {
      failure ??= err;
    });
    copy.once("close", () => resolve(failure));
  });
  return { copy, closed };
}

/**
 * Streams `source` chunk by chunk into `sink` and `copy`. `source` pauses
 * while either is full and resumes once both have drained, so the report is
 * never held whole in memory. When `sink` errors or closes before `source`
 * ends (the consumer stopped reading or exited), its error is swallowed and
 * `source` is destroyed: a producer still writing then meets a closed pipe and
 * is ended by SIGPIPE. A failing `copy` winds the pipe down the same way, its
 * error reported by the copy's own `closed`. When `source` ends, so do `sink`
 * and `copy`.
 */
function tee(source: Readable, sink: Writable, copy: Writable): void {
  let sinkOpen = true;
  let sourceDone = false;
  const full = new Set<Writable>();

  const stopReading = (): void => {
    if (!source.destroyed) source.destroy();
  };
  const sinkGone = (): void => {
    if (!sinkOpen || sourceDone) return;
    sinkOpen = false;
    stopReading();
  };
  const drained = (stream: Writable): void => {
    full.delete(stream);
    if (full.size === 0 && !source.destroyed) source.resume();
  };
  const finish = (): void => {
    if (sourceDone) return;
    sourceDone = true;
    if (sinkOpen && !sink.destroyed) sink.end();
    if (!copy.destroyed) copy.end();
  };

  sink.on("error", sinkGone);
  sink.on("close", sinkGone);
  sink.on("drain", () => drained(sink));
  copy.on("drain", () => drained(copy));
  copy.on("error", () => {
    stopReading();
    finish();
  });
  source.on("error", () => {});
  source.on("end", finish);
  source.on("close", finish);
  source.on("data", (chunk: Buffer) => {
    if (!copy.destroyed && !copy.write(chunk)) full.add(copy);
    if (sinkOpen && sink.destroyed) sinkGone();
    if (sinkOpen && !sink.write(chunk)) full.add(sink);
    if (full.size > 0) source.pause();
  });
  // A consumer that exited before the producer was spawned has already closed its stdin.
  if (sink.destroyed) sinkGone();
}

const NO_OUTPUT = { stdout: "", stderr: "", stdoutEncoding: "utf8" } as const;

async function runPipeProcesses(options: ShellPipeOptions): Promise<ShellPipeResult> {
  const { copy, closed: copyClosed } = await openCopy(options.producerCopyPath);
  const { cwd } = options;

  const [consumerExecutable, ...consumerArgs] = options.consumer;
  const consumer = await start(() => {
    const child = spawn(consumerExecutable, consumerArgs, {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
    });
    // EPIPE once the consumer stops reading: swallowed, its end reports what happened.
    child.stdin.on("error", () => {});
    return child;
  });
  if (!consumer.ok) {
    copy.end();
    await settleCopy(copyClosed, options.producerCopyPath);
    return {
      producer: { end: { kind: "not-run" }, stderr: "" },
      consumer: { end: { kind: "unspawnable", message: consumer.message }, ...NO_OUTPUT },
    };
  }
  const consumerStdout = collect(consumer.child.stdout);
  const consumerStderr = collect(consumer.child.stderr);

  const [producerExecutable, ...producerArgs] = options.producer;
  const producer = await start(() =>
    spawn(producerExecutable, producerArgs, { cwd, stdio: ["ignore", "pipe", "pipe"] }),
  );
  let producerEnd: PipeEnd;
  let producerStderr: Buffer[] = [];
  if (producer.ok) {
    producerStderr = collect(producer.child.stderr);
    tee(producer.child.stdout, consumer.child.stdin, copy);
    producerEnd = await producer.closed;
  } else {
    // The consumer sees an empty input and ends on its own.
    consumer.child.stdin.end();
    copy.end();
    producerEnd = { kind: "unspawnable", message: producer.message };
  }
  const consumerEnd = await consumer.closed;
  await settleCopy(copyClosed, options.producerCopyPath);

  const stdoutBytes = Buffer.concat(consumerStdout);
  return {
    producer: { end: producerEnd, stderr: Buffer.concat(producerStderr).toString("utf8") },
    consumer: {
      end: consumerEnd,
      stdout: stdoutBytes.toString("utf8"),
      stderr: Buffer.concat(consumerStderr).toString("utf8"),
      stdoutEncoding: isUtf8(stdoutBytes) ? "utf8" : "invalid-utf8",
    },
  };
}

async function settleCopy(closed: Promise<Error | undefined>, path: string): Promise<void> {
  const failure = await closed;
  if (failure !== undefined) {
    throw new Error(`could not write the producer's copy at ${path}: ${failure.message}`, {
      cause: failure,
    });
  }
}

export const NodeShellLayer = Layer.succeed(Shell, {
  run: (options) =>
    Effect.tryPromise({
      try: () => spawnCommand(options.command, options.cwd, options.stdin, options.timeoutMs),
      catch: (err): ShellError =>
        new ShellError({
          message: err instanceof Error ? err.message : String(err),
          cause: err,
          argv: [...options.command],
        }),
    }),
  runPipe: (options) =>
    Effect.tryPromise({
      try: () => runPipeProcesses(options),
      catch: (err): ShellError =>
        new ShellError({
          message: err instanceof Error ? err.message : String(err),
          cause: err,
        }),
    }),
});
