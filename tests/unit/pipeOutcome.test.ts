import { describe, expect, it } from "vitest";
import {
  logWrites,
  pipeLog,
  pipeOutcome,
  type LogEntry,
} from "../../src/domain/gate/pipeOutcome.js";
import type { PipeCommand } from "../../src/domain/gate/stepCommand.js";
import type { PipeEnd, ShellPipeResult } from "../../src/ports/shell.js";

// A pipe's exit and its log (spec piped-writers §5.5 to §5.12).

type ConsumerEnd = ShellPipeResult["consumer"]["end"];

const exited = (exitCode: number) => ({ kind: "exited", exitCode }) as const;
const signaled = (signal: string, signalNumber: number) =>
  ({ kind: "signaled", signal, signalNumber }) as const;
const unspawnable = { kind: "unspawnable", message: "spawn missing-tool ENOENT" } as const;
const notRun = { kind: "not-run" } as const;

const SIGKILL = signaled("SIGKILL", 9);
const SIGPIPE = signaled("SIGPIPE", 13);
const SIGTERM = signaled("SIGTERM", 15);

type Row = readonly [
  name: string,
  producer: PipeEnd,
  consumer: ConsumerEnd,
  last: readonly [number, "producer" | "consumer" | null],
  firstFailure: readonly [number, "producer" | "consumer" | null],
];

// Each row: the two commands' ends, then the outcome under `last`, then under `first-failure`.
const TABLE: readonly Row[] = [
  ["both exit 0", exited(0), exited(0), [0, null], [0, null]],
  ["the consumer exits 2", exited(0), exited(2), [2, "consumer"], [2, "consumer"]],
  ["the producer exits 3", exited(3), exited(0), [0, null], [3, "producer"]],
  ["both exit non-zero: pipe order", exited(3), exited(2), [2, "consumer"], [3, "producer"]],
  ["SIGKILL ends the producer", SIGKILL, exited(0), [137, "producer"], [137, "producer"]],
  ["SIGKILL, and the consumer exits 2", SIGKILL, exited(2), [137, "producer"], [137, "producer"]],
  ["SIGPIPE ends the producer", SIGPIPE, exited(0), [0, null], [0, null]],
  ["SIGPIPE, and the consumer exits 2", SIGPIPE, exited(2), [2, "consumer"], [2, "consumer"]],
  ["the producer cannot be spawned", unspawnable, exited(0), [127, "producer"], [127, "producer"]],
  [
    "the producer cannot be spawned, the consumer exits 2",
    unspawnable,
    exited(2),
    [127, "producer"],
    [127, "producer"],
  ],
  ["the consumer cannot be spawned", notRun, unspawnable, [127, "consumer"], [127, "consumer"]],
  ["SIGTERM ends the consumer", exited(0), SIGTERM, [143, "consumer"], [143, "consumer"]],
  [
    "the producer exits 3, SIGTERM ends the consumer",
    exited(3),
    SIGTERM,
    [143, "consumer"],
    [3, "producer"],
  ],
];

describe("pipeOutcome", () => {
  it.each(TABLE)("%s", (_name, producer, consumer, last, firstFailure) => {
    expect(pipeOutcome("last", producer, consumer)).toEqual({
      exitCode: last[0],
      failed: last[1],
    });
    expect(pipeOutcome("first-failure", producer, consumer)).toEqual({
      exitCode: firstFailure[0],
      failed: firstFailure[1],
    });
  });
});

const PIPE: PipeCommand = { pipe: ["node producer.mjs", "node consumer.mjs"], exit: "last" };
const COPY = "/runs/r/phase-01/checks-attempt-01.before-gate.lint.log.producer-1.tmp";

function run(input: {
  readonly producer: PipeEnd;
  readonly consumer: ConsumerEnd;
  readonly producerStderr?: string;
  readonly stdout?: string;
  readonly stderr?: string;
}): ShellPipeResult {
  return {
    producer: { end: input.producer, stderr: input.producerStderr ?? "" },
    consumer: {
      end: input.consumer,
      stdout: input.stdout ?? "",
      stderr: input.stderr ?? "",
      stdoutEncoding: "utf8",
    },
  };
}

function logOf(command: PipeCommand, result: ShellPipeResult) {
  const outcome = pipeOutcome(command.exit, result.producer.end, result.consumer.end);
  return pipeLog({ command, run: result, outcome, copyPath: COPY });
}

// The spec's log criterion: the producer prints REPORT (in the copy) and warn
// and exits 1; the consumer prints done and note.
const spec = run({
  producer: exited(1),
  consumer: exited(0),
  producerStderr: "warn\n",
  stdout: "done\n",
  stderr: "note\n",
});

describe("pipeLog", () => {
  it("names both commands, stands the copy, then each one's output and end", () => {
    const log = logOf(PIPE, spec);
    expect(log.entries).toEqual([
      "$ node producer.mjs | node consumer.mjs",
      "[producer] node producer.mjs",
      "[producer stdout]",
      { copy: COPY },
      "[producer stderr]",
      "warn",
      "[producer] exit 1",
      "[consumer] node consumer.mjs",
      "done",
      "note",
      "exit 0",
    ]);
    expect(log.entries[log.consumerStdout]).toBe("done");
  });

  it("ends a failing pipe with the command that gave its exit", () => {
    const consumerFails = run({ ...spec, producer: exited(1), consumer: exited(2) });
    expect(logOf(PIPE, consumerFails).entries.slice(-2)).toEqual([
      "exit 2",
      "failed: node consumer.mjs",
    ]);
    expect(logOf({ ...PIPE, exit: "first-failure" }, spec).entries.slice(-2)).toEqual([
      "exit 0",
      "failed: node producer.mjs",
    ]);
  });

  it("leaves out a stream that printed nothing", () => {
    const log = logOf(PIPE, run({ producer: exited(0), consumer: exited(0) }));
    expect(log.entries).toEqual([
      "$ node producer.mjs | node consumer.mjs",
      "[producer] node producer.mjs",
      "[producer stdout]",
      { copy: COPY },
      "[producer] exit 0",
      "[consumer] node consumer.mjs",
      "exit 0",
    ]);
  });

  it.each([
    ["a signal", SIGKILL, exited(0), "[producer] killed by SIGKILL", "exit 0"],
    ["SIGPIPE", SIGPIPE, exited(0), "[producer] ended by SIGPIPE (not a failure)", "exit 0"],
    [
      "a producer that cannot be spawned",
      unspawnable,
      exited(0),
      "[producer] could not be spawned: spawn missing-tool ENOENT",
      "exit 0",
    ],
    [
      "a consumer that cannot be spawned",
      notRun,
      unspawnable,
      "[producer] not run",
      "could not be spawned: spawn missing-tool ENOENT",
    ],
    ["a consumer a signal ended", exited(0), SIGTERM, "[producer] exit 0", "killed by SIGTERM"],
  ] as const)("says how each command ended: %s", (_name, producer, consumer, first, second) => {
    const entries = logOf(PIPE, run({ producer, consumer })).entries;
    expect(entries).toContain(first);
    expect(entries[entries.indexOf("[consumer] node consumer.mjs") + 1]).toBe(second);
  });

  it("names the producer when it gave the exit, under either rule", () => {
    for (const exit of ["last", "first-failure"] as const) {
      const entries = logOf(
        { ...PIPE, exit },
        run({ producer: SIGKILL, consumer: exited(0) }),
      ).entries;
      expect(entries.at(-1)).toBe("failed: node producer.mjs");
    }
  });
});

/** Plays `logWrites` as the FileSystem port would: an atomic write, appended lines, spliced files. */
function render(entries: readonly LogEntry[], files: Readonly<Record<string, string>>): string {
  let text = "";
  for (const write of logWrites(entries)) {
    if (write.kind === "create") text = write.text;
    else if (write.kind === "append-line") text += `${write.line}\n`;
    else text += files[write.copy] ?? "<missing>";
  }
  return text;
}

describe("logWrites", () => {
  it("writes a log of strings alone in one piece, as their lines joined", () => {
    const entries = ["$ pnpm lint", "ok", "exit 0", "", "$ pnpm fmt", "exit 1", ""];
    expect(logWrites(entries)).toEqual([{ kind: "create", text: entries.join("\n") }]);
    // A log cut short by a fault ends with no line break, as before.
    expect(logWrites(["$ missing"])).toEqual([{ kind: "create", text: "$ missing" }]);
  });

  it("splices the copy as its bytes are, on the lines after its header", () => {
    const entries = [...logOf(PIPE, spec).entries, ""];
    expect(render(entries, { [COPY]: "REPORT" })).toBe(
      [
        "$ node producer.mjs | node consumer.mjs",
        "[producer] node producer.mjs",
        "[producer stdout]",
        "REPORT",
        "[producer stderr]",
        "warn",
        "[producer] exit 1",
        "[consumer] node consumer.mjs",
        "done",
        "note",
        "exit 0",
        "",
      ].join("\n"),
    );
  });

  it("follows a copy with a line break, so a copy ending in one shows a blank line", () => {
    const entries: LogEntry[] = ["[producer stdout]", { copy: "a" }, "[producer] exit 0", ""];
    expect(render(entries, { a: "REPORT\n" })).toBe(
      "[producer stdout]\nREPORT\n\n[producer] exit 0\n",
    );
    expect(render(entries, { a: "" })).toBe("[producer stdout]\n\n[producer] exit 0\n");
  });

  it("splices each copy of a list in its place", () => {
    const entries: LogEntry[] = ["x", { copy: "a" }, "y", "", "z", { copy: "b" }, "w", ""];
    expect(render(entries, { a: "A", b: "B" })).toBe("x\nA\ny\n\nz\nB\nw\n");
    const adjacent: LogEntry[] = [{ copy: "a" }, { copy: "b" }];
    expect(render(adjacent, { a: "A", b: "B" })).toBe("A\nB");
  });

  it("ends a log holding a copy with a line break, whatever its last entry", () => {
    const entries: LogEntry[] = ["x", { copy: "a" }, "y", "", "$ missing"];
    expect(render(entries, { a: "A" })).toBe("x\nA\ny\n\n$ missing\n");
  });
});
