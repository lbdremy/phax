import { Context, Data, Effect } from "effect";

export class ShellError extends Data.TaggedError("ShellError")<{
  message: string;
  cause?: unknown;
  exitCode?: number;
  argv?: readonly string[];
  stderrExcerpt?: string;
  expected?: string;
}> {}

export interface ShellRunOptions {
  readonly command: readonly [string, ...string[]];
  readonly cwd: string;
  readonly stdin?: string;
  /**
   * Wall-clock cap on the child. Unset means no cap, which is the right default
   * for gate commands — a build or a test suite is legitimately slow. Set it
   * only where a wedged child would wedge a command the user expects to be
   * quick, and the adapter reports the expiry as a `ShellError`.
   */
  readonly timeoutMs?: number;
}

export interface ShellRunResult {
  readonly exitCode: number;
  /** Decoded once, from every byte the child printed, after it closed. */
  readonly stdout: string;
  /** Decoded once, from every byte the child printed, after it closed. */
  readonly stderr: string;
  /**
   * Whether stdout's bytes were valid UTF-8. On `"invalid-utf8"`, `stdout` is a
   * lossy decode (invalid sequences become U+FFFD) and no longer the bytes as printed.
   */
  readonly stdoutEncoding: "utf8" | "invalid-utf8";
}

/**
 * Two commands run as a pipe, with no shell: each word list is spawned as is,
 * so no word is expanded, globbed or split again.
 */
export interface ShellPipeOptions {
  /** Spawned second, with no stdin; its stdout feeds the consumer. */
  readonly producer: readonly [string, ...string[]];
  /** Spawned first; its stdin is the producer's stdout. */
  readonly consumer: readonly [string, ...string[]];
  readonly cwd: string;
  /**
   * Where every byte read from the producer's stdout is copied as it streams,
   * the file created or truncated before either command is spawned. After a
   * successful `runPipe` it exists, empty when the producer never ran.
   */
  readonly producerCopyPath: string;
}

/** How one command of a pipe ended. */
export type PipeEnd =
  | { readonly kind: "exited"; readonly exitCode: number }
  /** Ended by a signal: its name (`SIGPIPE`) and its number on this platform. */
  | { readonly kind: "signaled"; readonly signal: string; readonly signalNumber: number }
  /** The command could not be spawned (a missing executable, a missing cwd). */
  | { readonly kind: "unspawnable"; readonly message: string }
  /** Never started, because the consumer could not be spawned. */
  | { readonly kind: "not-run" };

/** A consumer is spawned first, so it always runs or cannot be spawned. */
type ConsumerEnd = Exclude<PipeEnd, { readonly kind: "not-run" }>;

export interface ShellPipeResult {
  readonly producer: {
    readonly end: PipeEnd;
    /** Decoded once, from every byte the producer printed on stderr. */
    readonly stderr: string;
  };
  readonly consumer: {
    readonly end: ConsumerEnd;
    /** Decoded once, from every byte the consumer printed, after it closed. */
    readonly stdout: string;
    /** Decoded once, from every byte the consumer printed, after it closed. */
    readonly stderr: string;
    /** As `ShellRunResult.stdoutEncoding`, for the consumer's stdout. */
    readonly stdoutEncoding: "utf8" | "invalid-utf8";
  };
}

export interface ShellOps {
  run(options: ShellRunOptions): Effect.Effect<ShellRunResult, ShellError>;
  /**
   * Runs `producer | consumer` with no shell: the consumer first, then the
   * producer once the consumer is running, the producer's stdout streamed into
   * the consumer's stdin and teed into `producerCopyPath`. Answers when both
   * have closed (or one never ran) and the copy is written. A command that
   * cannot be spawned is reported in the result; a `ShellError` is phax's own
   * fault only, such as the copy file failing to open or write.
   */
  runPipe(options: ShellPipeOptions): Effect.Effect<ShellPipeResult, ShellError>;
}

export class Shell extends Context.Service<Shell, ShellOps>()("phax/Shell") {}
