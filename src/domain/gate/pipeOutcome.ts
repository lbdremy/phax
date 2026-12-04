/**
 * A pipe's exit, its lines in the step's log, and how a log that splices in a
 * copy of a producer's output reaches its file (spec piped-writers §5.5 to
 * §5.12). Pure: the runners run the pipe through the Shell port and hand its
 * result here.
 *
 * - `pipeOutcome(exit, producer, consumer)`: the pipe's exit code and the
 *   command that gave it, or null when it is 0.
 * - `pipeLog(...)`: the pipe's entries in the step's log, the producer's
 *   output standing as a copy marker the caller splices without reading.
 * - `logWrites(entries)`: the writes that put a log on disk, one atomic write
 *   when it holds no copy.
 */
import { displayStepCommand, type PipeCommand, type PipeExit } from "./stepCommand.js";

/**
 * How one command of a pipe ended, as the Shell port's `PipeEnd` reports it.
 * Mirrored here, since the domain imports no port.
 */
type PipeEnd =
  | { readonly kind: "exited"; readonly exitCode: number }
  | { readonly kind: "signaled"; readonly signal: string; readonly signalNumber: number }
  | { readonly kind: "unspawnable"; readonly message: string }
  | { readonly kind: "not-run" };

/** A consumer is spawned first, so it always runs or cannot be spawned. */
type ConsumerEnd = Exclude<PipeEnd, { readonly kind: "not-run" }>;

/** One command of a pipe: the producer, first, or the consumer. */
export type PipeSide = "producer" | "consumer";

/** The pipe's exit code, and the command that gave it when it is not 0. */
interface PipeOutcome {
  readonly exitCode: number;
  readonly failed: PipeSide | null;
}

/** What a POSIX shell reports for a command it cannot spawn. */
const UNSPAWNABLE_EXIT = 127;
/** A POSIX shell reports a command a signal ended as 128 + the signal's number. */
const SIGNAL_EXIT_BASE = 128;
/** The signal a producer gets when the consumer stopped reading: never a failure (§5.10). */
const SIGPIPE = "SIGPIPE";

/**
 * The pipe's exit code and the command that gave it. Under either rule, a
 * command that cannot be spawned fails with 127, and a producer ended by a
 * signal other than SIGPIPE with 128 + its number, naming that command.
 * Under `last` the consumer's exit decides; under `first-failure` the
 * producer's non-zero exit wins over the consumer's (pipe order), a producer
 * ended by SIGPIPE counting as 0. A consumer ended by a signal exits 128 + its
 * number under both rules.
 */
export function pipeOutcome(exit: PipeExit, producer: PipeEnd, consumer: ConsumerEnd): PipeOutcome {
  if (producer.kind === "unspawnable") return { exitCode: UNSPAWNABLE_EXIT, failed: "producer" };
  if (consumer.kind === "unspawnable") return { exitCode: UNSPAWNABLE_EXIT, failed: "consumer" };
  if (producer.kind === "signaled" && producer.signal !== SIGPIPE) {
    return { exitCode: SIGNAL_EXIT_BASE + producer.signalNumber, failed: "producer" };
  }
  if (exit === "first-failure") {
    // A producer left `not-run` goes only with a consumer that cannot be
    // spawned, judged above; a SIGPIPE is no failure.
    const producerExit = producer.kind === "exited" ? producer.exitCode : 0;
    if (producerExit !== 0) return { exitCode: producerExit, failed: "producer" };
  }
  const consumerExit =
    consumer.kind === "exited" ? consumer.exitCode : SIGNAL_EXIT_BASE + consumer.signalNumber;
  return { exitCode: consumerExit, failed: consumerExit === 0 ? null : "consumer" };
}

/**
 * One entry of a log: text, joined to the next entry by a line break, or the
 * file at `copy` spliced in as its bytes are, unread.
 */
export type LogEntry = string | { readonly copy: string };

/** A pipe's run, as the Shell port's `ShellPipeResult` reports it. */
interface PipeRun {
  readonly producer: { readonly end: PipeEnd; readonly stderr: string };
  readonly consumer: {
    readonly end: ConsumerEnd;
    readonly stdout: string;
    readonly stderr: string;
  };
}

/** How a command ended, as its line in the log says it. */
function endLine(end: PipeEnd): string {
  if (end.kind === "exited") return `exit ${end.exitCode}`;
  if (end.kind === "signaled") {
    return end.signal === SIGPIPE
      ? `ended by ${SIGPIPE} (not a failure)`
      : `killed by ${end.signal}`;
  }
  if (end.kind === "unspawnable") return `could not be spawned: ${end.message}`;
  return "not run";
}

/**
 * The pipe's entries in its step's log, and the index the consumer's stdout
 * takes among them when it printed any:
 *
 *     $ <producer> | <consumer>
 *     [producer] <producer>
 *     [producer stdout]
 *     <the copy, as the producer printed it>
 *     [producer stderr]              (when it printed any)
 *     <its stderr>
 *     [producer] exit N              (or killed by SIG…, ended by SIGPIPE (not a failure),
 *                                     could not be spawned: …, not run)
 *     [consumer] <consumer>
 *     <its stdout>                   (when it printed any)
 *     <its stderr>                   (when it printed any)
 *     exit N                         (or killed by SIG…, could not be spawned: …)
 *     failed: <command>              (when the pipe's exit is not 0)
 *
 * The copy stands as a `{ copy: copyPath }` entry, spliced unread as its bytes
 * are, then a line break: a copy that ends with one is followed by a blank
 * line, an empty copy is an empty line. Printed output is trimmed at its end,
 * as a string command's is.
 */
export function pipeLog(input: {
  readonly command: PipeCommand;
  readonly run: PipeRun;
  readonly outcome: PipeOutcome;
  readonly copyPath: string;
}): { readonly entries: readonly LogEntry[]; readonly consumerStdout: number } {
  const { command, run, outcome, copyPath } = input;
  const [producer, consumer] = command.pipe;
  const head: LogEntry[] = [
    `$ ${displayStepCommand(command)}`,
    `[producer] ${producer}`,
    "[producer stdout]",
    { copy: copyPath },
    ...(run.producer.stderr ? ["[producer stderr]", run.producer.stderr.trimEnd()] : []),
    `[producer] ${endLine(run.producer.end)}`,
    `[consumer] ${consumer}`,
  ];
  const entries: LogEntry[] = [
    ...head,
    ...(run.consumer.stdout ? [run.consumer.stdout.trimEnd()] : []),
    ...(run.consumer.stderr ? [run.consumer.stderr.trimEnd()] : []),
    endLine(run.consumer.end),
    ...(outcome.failed === null
      ? []
      : [`failed: ${outcome.failed === "producer" ? producer : consumer}`]),
  ];
  return { entries, consumerStdout: head.length };
}

/** One write of a log to its file, in order. */
type LogWrite =
  /** Creates the file holding exactly `text`, in one atomic write. */
  | { readonly kind: "create"; readonly text: string }
  /** Appends `line`, then a line break. */
  | { readonly kind: "append-line"; readonly line: string }
  /** Appends the bytes of the file at `copy`, as they are. */
  | { readonly kind: "splice"; readonly copy: string };

/**
 * The writes that put `entries` in a log: the entries joined by line breaks,
 * each copy standing for its file's bytes. A log with no copy is one `create`
 * of `entries.join("\n")`. A log with copies is a `create` of what precedes
 * the first, then each copy spliced and the text after it appended. Appends
 * end with a line break, so such a log ends with one whatever its last entry.
 */
export function logWrites(entries: readonly LogEntry[]): readonly LogWrite[] {
  // The text entries before the first copy, then each copy with those after it.
  const before: string[] = [];
  const spliced: { readonly copy: string; readonly after: string[] }[] = [];
  for (const entry of entries) {
    if (typeof entry === "string") (spliced.at(-1)?.after ?? before).push(entry);
    else spliced.push({ copy: entry.copy, after: [] });
  }
  if (spliced.length === 0) return [{ kind: "create", text: before.join("\n") }];

  const writes: LogWrite[] = [
    { kind: "create", text: before.length === 0 ? "" : `${before.join("\n")}\n` },
  ];
  for (const [index, { copy, after }] of spliced.entries()) {
    writes.push({ kind: "splice", copy });
    // The line break that ends the copy, then the entries up to the next copy.
    const text = after.length === 0 ? "" : `\n${after.join("\n")}`;
    if (index < spliced.length - 1) writes.push({ kind: "append-line", line: text });
    else if (after.length > 0) {
      // The log's end: its last entry's line break is the one the append adds.
      writes.push({ kind: "append-line", line: text.endsWith("\n") ? text.slice(0, -1) : text });
    }
  }
  return writes;
}
