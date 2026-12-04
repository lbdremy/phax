import { Effect, Result } from "effect";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { fakePipeKey, makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import {
  Shell,
  ShellError,
  type ShellOps,
  type ShellPipeOptions,
  type ShellPipeResult,
} from "../../src/ports/shell.js";
import { removeTempDir } from "../helpers/tempGit.js";

// One suite, run against the fake and the Node adapter: the shape of what
// `runPipe` answers, each command's end, and the copy of the producer's
// stdout left at `producerCopyPath`. The fake is scripted with what the real
// commands do; the Node adapter runs them.

interface Scenario {
  readonly producer: readonly [string, ...string[]];
  readonly consumer: readonly [string, ...string[]];
  /** Every byte the producer prints on stdout: what the copy must hold. */
  readonly producerOutput: string;
  readonly expected: ShellPipeResult;
}

interface PipeWorld {
  readonly ops: ShellOps;
  /** Tells a fake what the scenario's commands do; the Node adapter runs them. */
  readonly script: (scenario: Scenario) => void;
}

function fakeWorld(): PipeWorld {
  const { impl } = makeFakeShell();
  return {
    ops: impl,
    script: (scenario) =>
      impl.setPipeResponse(fakePipeKey(scenario), {
        result: scenario.expected,
        producerOutput: scenario.producerOutput,
      }),
  };
}

function nodeWorld(): PipeWorld {
  return {
    ops: Effect.runSync(
      Effect.flatMap(Shell, (shell) => Effect.succeed(shell)).pipe(Effect.provide(NodeShellLayer)),
    ),
    script: () => {},
  };
}

// Made when the module loads: the scenarios name these scripts while the
// suite is collected, before any hook runs.
const dir = realpathSync(mkdtempSync(join(tmpdir(), "phax-pipe-contract-")));

afterAll(() => {
  removeTempDir(dir);
});

function script(name: string, body: string): string {
  const path = join(dir, name);
  writeFileSync(path, body);
  return path;
}

// Reads its stdin whole, then says how many bytes it read.
const countStdin = script(
  "count.cjs",
  [
    "let bytes = 0;",
    `process.stdin.on("data", (chunk) => { bytes += chunk.length; });`,
    `process.stdin.on("end", () => process.stdout.write("read " + bytes + " bytes\\n"));`,
  ].join("\n"),
);
// Reads its stdin whole, then refuses it on stderr with exit 2.
const rejectStdin = script(
  "reject.cjs",
  [
    "let bytes = 0;",
    `process.stdin.on("data", (chunk) => { bytes += chunk.length; });`,
    `process.stdin.on("end", () => { process.stderr.write("rejected " + bytes + " bytes\\n"); process.exitCode = 2; });`,
  ].join("\n"),
);
// Leaves a file behind to show it ran.
const marker = script("marker.cjs", `require("node:fs").writeFileSync(process.argv[2], "ran");`);

const node = (...args: string[]): readonly [string, ...string[]] => [process.execPath, ...args];
const printing = (code: string): readonly [string, ...string[]] => node("-e", code);

const exited = (exitCode: number) => ({ kind: "exited", exitCode }) as const;

const scenarios: readonly (readonly [string, Scenario])[] = [
  [
    "a pass: both commands exit 0, the consumer's stdout answered",
    {
      producer: printing(`process.stdout.write("report\\n")`),
      consumer: node(countStdin),
      producerOutput: "report\n",
      expected: {
        producer: { end: exited(0), stderr: "" },
        consumer: { end: exited(0), stdout: "read 7 bytes\n", stderr: "", stdoutEncoding: "utf8" },
      },
    },
  ],
  [
    "a consumer failure: its exit code and stderr answered, the producer's exit 0",
    {
      producer: printing(`process.stdout.write("finding: bad\\n")`),
      consumer: node(rejectStdin),
      producerOutput: "finding: bad\n",
      expected: {
        producer: { end: exited(0), stderr: "" },
        consumer: {
          end: exited(2),
          stdout: "",
          stderr: "rejected 13 bytes\n",
          stdoutEncoding: "utf8",
        },
      },
    },
  ],
  [
    "an unspawnable consumer: reported with its message, the producer not run, the copy empty",
    {
      producer: node(marker, join(dir, "producer-ran")),
      consumer: [join(dir, "no-such-consumer")],
      producerOutput: "",
      expected: {
        producer: { end: { kind: "not-run" }, stderr: "" },
        consumer: {
          end: { kind: "unspawnable", message: `spawn ${join(dir, "no-such-consumer")} ENOENT` },
          stdout: "",
          stderr: "",
          stdoutEncoding: "utf8",
        },
      },
    },
  ],
  [
    "a producer copy: its stdout copied whole, its stderr answered apart",
    {
      producer: printing(
        `process.stdout.write("one\\n"); process.stderr.write("warn\\n"); process.stdout.write("two\\n")`,
      ),
      consumer: node(countStdin),
      producerOutput: "one\ntwo\n",
      expected: {
        producer: { end: exited(0), stderr: "warn\n" },
        consumer: { end: exited(0), stdout: "read 8 bytes\n", stderr: "", stdoutEncoding: "utf8" },
      },
    },
  ],
];

let runs = 0;
const copyPath = (): string => {
  runs += 1;
  return join(dir, `run-${runs}`, "step.log.producer-1.tmp");
};

describe.each([
  ["fake", fakeWorld],
  ["node", nodeWorld],
])("Shell.runPipe (%s)", (_name, make) => {
  it.each(scenarios)("answers %s", async (_title, scenario) => {
    const world = make();
    world.script(scenario);
    const producerCopyPath = copyPath();

    const result = await Effect.runPromise(
      world.ops.runPipe({
        producer: scenario.producer,
        consumer: scenario.consumer,
        cwd: dir,
        producerCopyPath,
      }),
    );

    expect(result).toEqual(scenario.expected);
    expect(readFileSync(producerCopyPath, "utf8")).toBe(scenario.producerOutput);
    expect(existsSync(join(dir, "producer-ran"))).toBe(false);
  });

  it("fails with a ShellError, running neither command, when the copy cannot be written", async () => {
    const world = make();
    const blocker = join(dir, "a-file");
    writeFileSync(blocker, "");
    const consumerRan = join(dir, "consumer-ran");

    const result = await Effect.runPromise(
      Effect.result(
        world.ops.runPipe({
          producer: node(marker, join(dir, "producer-ran")),
          consumer: node(marker, consumerRan),
          cwd: dir,
          producerCopyPath: join(blocker, "copy.tmp"),
        }),
      ),
    );

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ShellError);
      expect(result.failure.message).toContain("could not open the producer's copy");
    }
    expect(existsSync(consumerRan)).toBe(false);
    expect(existsSync(join(dir, "producer-ran"))).toBe(false);
  });
});

describe("FakeShellImpl.runPipe scripting", () => {
  const options = (producerCopyPath: string): ShellPipeOptions => ({
    producer: ["gen", "--json"],
    consumer: ["check", "-"],
    cwd: dir,
    producerCopyPath,
  });
  const failing = (exitCode: number, producerOutput: string) => ({
    result: {
      producer: { end: exited(0), stderr: "" },
      consumer: { end: exited(exitCode), stdout: "", stderr: "", stdoutEncoding: "utf8" as const },
    },
    producerOutput,
  });

  it("records each call and answers a passing pipe with an empty copy when unscripted", async () => {
    const { impl } = makeFakeShell();
    const path = copyPath();

    const result = await Effect.runPromise(impl.runPipe(options(path)));

    expect(impl.pipeCalls).toEqual([options(path)]);
    expect(result.producer.end).toEqual(exited(0));
    expect(result.consumer.end).toEqual(exited(0));
    expect(readFileSync(path, "utf8")).toBe("");
  });

  it("keys a scripted pipe by each side's words joined, as `producer | consumer`", async () => {
    const { impl } = makeFakeShell();
    impl.setPipeResponse("gen --json | check -", failing(3, "keyed"));
    const path = copyPath();

    const result = await Effect.runPromise(impl.runPipe(options(path)));

    expect(fakePipeKey(options(path))).toBe("gen --json | check -");
    expect(result.consumer.end).toEqual(exited(3));
    expect(readFileSync(path, "utf8")).toBe("keyed");
  });

  it("answers its queue first, in order, then a changed default", async () => {
    const { impl } = makeFakeShell();
    impl.setPipeResponse("gen --json | check -", failing(3, "keyed"));
    impl.enqueuePipe(failing(4, "first"), failing(5, "second"));
    impl.setDefaultPipeResponse(failing(6, "default"));
    const other: ShellPipeOptions = { ...options(copyPath()), producer: ["other"] };

    const ends = [];
    for (const call of [options(copyPath()), options(copyPath()), other]) {
      const result = await Effect.runPromise(impl.runPipe(call));
      ends.push([result.consumer.end, readFileSync(call.producerCopyPath, "utf8")]);
    }

    expect(ends).toEqual([
      [exited(4), "first"],
      [exited(5), "second"],
      [exited(6), "default"],
    ]);
  });
});
