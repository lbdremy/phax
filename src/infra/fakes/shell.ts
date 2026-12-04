import { Effect, Layer } from "effect";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  Shell,
  ShellError,
  type ShellOps,
  type ShellPipeOptions,
  type ShellPipeResult,
  type ShellRunOptions,
  type ShellRunResult,
} from "../../ports/shell.js";

export interface FakeShellResponse {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface FakeShellPipeResponse {
  readonly result: ShellPipeResult;
  /**
   * The producer's stdout, written to `producerCopyPath` through node fs as
   * the adapter's copy would be: an empty copy when the producer printed
   * nothing or never ran.
   */
  readonly producerOutput: string;
}

const PASSING_PIPE: FakeShellPipeResponse = {
  result: {
    producer: { end: { kind: "exited", exitCode: 0 }, stderr: "" },
    consumer: {
      end: { kind: "exited", exitCode: 0 },
      stdout: "",
      stderr: "",
      stdoutEncoding: "utf8",
    },
  },
  producerOutput: "",
};

/** The key `setPipeResponse` scripts a pipe under: each side's words joined by a space, then `a | b`. */
export const fakePipeKey = (options: Pick<ShellPipeOptions, "producer" | "consumer">): string =>
  `${options.producer.join(" ")} | ${options.consumer.join(" ")}`;

/**
 * The `runPipe` of a hand-built Shell whose test runs plain commands only: a
 * pipe reaching it is a defect of the test, so it dies naming the pipe.
 */
export const unexpectedRunPipe: ShellOps["runPipe"] = (options) =>
  Effect.die(
    new Error(`unexpected pipe in a shell scripted for plain commands: ${fakePipeKey(options)}`),
  );

export class FakeShellImpl implements ShellOps {
  readonly calls: ShellRunOptions[] = [];
  readonly responses = new Map<string, FakeShellResponse>();
  defaultResponse: FakeShellResponse = { exitCode: 0, stdout: "", stderr: "" };
  readonly queue: FakeShellResponse[] = [];
  private readonly failures = new Map<string, string>();

  setResponse(command: string, response: FakeShellResponse): void {
    this.responses.set(command, response);
  }

  setDefaultResponse(response: FakeShellResponse): void {
    this.defaultResponse = response;
  }

  enqueue(...responses: FakeShellResponse[]): void {
    this.queue.push(...responses);
  }

  /** Makes `run` fail with a `ShellError` for this command, as a timeout or spawn failure does. */
  setFailure(command: string, message: string): void {
    this.failures.set(command, message);
  }

  run(options: ShellRunOptions): Effect.Effect<ShellRunResult, ShellError> {
    this.calls.push(options);
    const key = options.command.join(" ");
    const failure = this.failures.get(key);
    if (failure !== undefined) {
      return Effect.fail(new ShellError({ message: failure, argv: options.command }));
    }
    // A fake holds whole strings, which are valid UTF-8 by construction.
    const response =
      this.queue.length > 0
        ? this.queue.shift()!
        : (this.responses.get(key) ?? this.defaultResponse);
    return Effect.succeed({ ...response, stdoutEncoding: "utf8" });
  }

  readonly pipeCalls: ShellPipeOptions[] = [];
  readonly pipeResponses = new Map<string, FakeShellPipeResponse>();
  defaultPipeResponse: FakeShellPipeResponse = PASSING_PIPE;
  readonly pipeQueue: FakeShellPipeResponse[] = [];

  /** Scripts `runPipe` for the pipe whose `fakePipeKey` is `pipe`, such as `"gen --json | check"`. */
  setPipeResponse(pipe: string, response: FakeShellPipeResponse): void {
    this.pipeResponses.set(pipe, response);
  }

  setDefaultPipeResponse(response: FakeShellPipeResponse): void {
    this.defaultPipeResponse = response;
  }

  /** Answers the next `runPipe` calls in order, whatever their commands, before any keyed response. */
  enqueuePipe(...responses: FakeShellPipeResponse[]): void {
    this.pipeQueue.push(...responses);
  }

  // Writes the scripted copy as the adapter does, so a caller splicing it finds it on disk.
  runPipe(options: ShellPipeOptions): Effect.Effect<ShellPipeResult, ShellError> {
    this.pipeCalls.push(options);
    const response =
      this.pipeQueue.length > 0
        ? this.pipeQueue.shift()!
        : (this.pipeResponses.get(fakePipeKey(options)) ?? this.defaultPipeResponse);
    return Effect.try({
      try: () => {
        mkdirSync(dirname(options.producerCopyPath), { recursive: true });
        writeFileSync(options.producerCopyPath, response.producerOutput);
        return response.result;
      },
      catch: (err): ShellError =>
        new ShellError({
          message: `could not open the producer's copy at ${options.producerCopyPath}: ${err instanceof Error ? err.message : String(err)}`,
          cause: err,
        }),
    });
  }
}

export const makeFakeShell = () => {
  const impl = new FakeShellImpl();
  const layer = Layer.succeed(Shell, impl);
  return { impl, layer } as const;
};
