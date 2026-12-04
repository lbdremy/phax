import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  runGates,
  serializeGateRequest,
  type GateRunStep,
  type GateWriteWatch,
} from "../../src/app/gates.js";
import { GateFailedError, GateStepWroteError } from "../../src/domain/errors.js";
import { makeGateRequest } from "../../src/domain/gate/gateRequest.js";
import type { PipeCommand } from "../../src/domain/gate/stepCommand.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { currentSchemaUrl, readGateAttributionFile } from "../../src/schemas/persisted.js";
import { removeTempDir } from "../helpers/tempGit.js";

// A pipe as a gate step's command (spec piped-writers §5.3, §5.18), run by
// `runGates` with the real shell and file system: its exit rule gives the
// step's result, the attempt log splices in the producer's copy, and the
// record holds the pipe object.

const MISSING = "phax-missing-tool-7f3a9c";

let root: string;
let cwd: string;
let tools: string;
let phaseFolder: string;

function tool(name: string, body: string): void {
  writeFileSync(join(tools, name), body);
}

function node(name: string, ...args: readonly (string | number)[]): string {
  return ["node", join(tools, name), ...args.map(String)].join(" ");
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-gate-pipe-")));
  cwd = join(root, "worktree");
  tools = join(root, "tools");
  phaseFolder = join(root, "runs", "my-run", "phase-01");
  for (const dir of [cwd, tools, phaseFolder]) mkdirSync(dir, { recursive: true });
  // Prints a report line on stdout and warn on stderr, then exits with its argument.
  tool(
    "lint.cjs",
    `process.stdout.write("REPORT\\n"); process.stderr.write("warn\\n"); process.exitCode = Number(process.argv[2]);`,
  );
  // Reads its stdin, prints how many bytes it read, then exits with its argument.
  tool(
    "check.cjs",
    [
      "let bytes = 0;",
      `process.stdin.on("data", (chunk) => { bytes += chunk.length; });`,
      `process.stdin.on("end", () => { process.stdout.write("checked " + bytes + "\\n"); process.exitCode = Number(process.argv[2]); });`,
    ].join("\n"),
  );
  // Reads its stdin, then prints the file it names and exits with its second argument.
  tool(
    "print.cjs",
    [
      `process.stdin.resume();`,
      `process.stdin.on("end", () => { process.stdout.write(require("node:fs").readFileSync(process.argv[2])); process.exitCode = Number(process.argv[3]); });`,
    ].join("\n"),
  );
});

afterEach(() => {
  removeTempDir(root);
});

const attemptLogPath = () => join(phaseFolder, "checks-attempt-01.log");
const attributionPath = () => join(phaseFolder, "gate-attribution.json");

const gateRequest = serializeGateRequest(
  makeGateRequest({
    phaseId: "phase-01",
    base: "0123456789abcdef0123456789abcdef01234567",
    terminal: true,
    phases: [{ id: "phase-01", plannedFilesToCreate: [], plannedFilesToEdit: [] }],
  }),
);

const pipe = (producer: string, consumer: string, exit: PipeCommand["exit"]): PipeCommand => ({
  pipe: [producer, consumer],
  exit,
});

function step(command: PipeCommand | string, output: "log" | "gate-report" = "log"): GateRunStep {
  return { command, surface: "local", firing: "every-phase", output };
}

function gate(steps: readonly GateRunStep[], gateOnlyReads?: GateWriteWatch) {
  return Effect.runPromise(
    Effect.result(
      runGates({
        steps,
        cwd,
        attemptLogPath: attemptLogPath(),
        attributionPath: attributionPath(),
        phaseId: "phase-01",
        gateRequest,
        ...(gateOnlyReads === undefined ? {} : { gateOnlyReads }),
      }).pipe(Effect.provide(Layer.mergeAll(NodeShellLayer, NodeFileSystemLayer))),
    ),
  );
}

/** The phase's gate-attribution.json, read through the format's reader. */
function attribution() {
  const read = readGateAttributionFile(
    attributionPath(),
    JSON.parse(readFileSync(attributionPath(), "utf8")) as unknown,
  );
  if (Result.isFailure(read)) throw new Error(read.failure.message);
  return read.success;
}

function failureOf<A, E>(result: Result.Result<A, E>): E {
  if (Result.isSuccess(result)) throw new Error("the gate passed");
  return result.failure;
}

/** The phase folder's files: no producer copy is left behind. */
const phaseFolderFiles = () => readdirSync(phaseFolder).toSorted();

describe("a gate step checks a piped report (§5.3)", () => {
  it("passes with its checker and records the pipe object", async () => {
    const lint = pipe(node("lint.cjs", 1), node("check.cjs", 0), "last");
    const result = await gate([step(lint), step(node("check.cjs", 0))]);

    expect(Result.isSuccess(result)).toBe(true);
    const record = attribution();
    expect(record.steps.map((s) => [s.command, s.result])).toEqual([
      [lint, "pass"],
      [node("check.cjs", 0), "pass"],
    ]);
    expect(readFileSync(attemptLogPath(), "utf8")).toBe(
      [
        `$ ${lint.pipe[0]} | ${lint.pipe[1]}`,
        `[producer] ${lint.pipe[0]}`,
        "[producer stdout]",
        "REPORT",
        "",
        "[producer stderr]",
        "warn",
        "[producer] exit 1",
        `[consumer] ${lint.pipe[1]}`,
        "checked 7",
        "exit 0",
        "",
        `$ ${node("check.cjs", 0)}`,
        "checked 0",
        "exit 0",
        "",
      ].join("\n"),
    );
    expect(phaseFolderFiles()).toEqual([
      "checks-attempt-01.attribution.json",
      "checks-attempt-01.log",
      "gate-attribution.json",
    ]);
  });

  it("fails with its checker, naming the consumer, and records the pipe object", async () => {
    const lint = pipe(node("lint.cjs", 0), node("check.cjs", 2), "last");
    const failure = failureOf(await gate([step(lint), step(node("check.cjs", 0))]));

    expect(failure).toBeInstanceOf(GateFailedError);
    expect(failure).toMatchObject({
      command: `${lint.pipe[0]} | ${lint.pipe[1]}`,
      exitCode: 2,
      failedStep: "configured",
      failedPipeCommand: { side: "consumer", command: lint.pipe[1] },
    });
    expect(attribution().steps).toEqual([
      expect.objectContaining({ command: lint, result: "fail" }),
    ]);
    expect(readFileSync(attemptLogPath(), "utf8")).toContain(`exit 2\nfailed: ${lint.pipe[1]}\n`);
    expect(phaseFolderFiles()).not.toContain("checks-attempt-01.log.producer-1.tmp");
  });

  it("fails with the producer's exit under first-failure, naming it", async () => {
    const lint = pipe(node("lint.cjs", 3), node("check.cjs", 0), "first-failure");
    const failure = failureOf(await gate([step(lint)]));

    expect(failure).toMatchObject({
      exitCode: 3,
      failedPipeCommand: { side: "producer", command: lint.pipe[0] },
    });
    expect(attribution().steps).toEqual([
      expect.objectContaining({ command: lint, result: "fail" }),
    ]);
  });

  it("fails, as no fault of the run, when a command cannot be spawned", async () => {
    const lint = pipe(MISSING, node("check.cjs", 0), "last");
    const failure = failureOf(await gate([step(lint)]));

    expect(failure).toBeInstanceOf(GateFailedError);
    expect(failure).toMatchObject({
      exitCode: 127,
      failedPipeCommand: { side: "producer", command: MISSING },
    });
    expect(readFileSync(attemptLogPath(), "utf8")).toMatch(
      /\[producer\] could not be spawned: .*ENOENT/,
    );
  });
});

describe("a pipe as a gate-report step", () => {
  function report(findings: readonly object[]): string {
    const path = join(root, `report-${findings.length}.json`);
    writeFileSync(
      path,
      JSON.stringify({
        $schema: currentSchemaUrl("gate-report"),
        outcome: "checked",
        findings,
        review: [],
      }),
    );
    return path;
  }

  it("reads its report from the consumer's stdout and names it in the log", async () => {
    const reportPath = report([]);
    const lint = pipe(node("lint.cjs", 1), node("print.cjs", reportPath, 0), "last");
    const result = await gate([step(lint, "gate-report")]);

    expect(Result.isSuccess(result)).toBe(true);
    expect(readFileSync(join(phaseFolder, "checks-attempt-01.report-01.json"), "utf8")).toBe(
      readFileSync(reportPath, "utf8"),
    );
    const log = readFileSync(attemptLogPath(), "utf8");
    // The copy stays: only the consumer's stdout, the report, is named in its place.
    expect(log).toContain("[producer stdout]\nREPORT\n");
    expect(log).toContain(
      `[consumer] ${lint.pipe[1]}\nreport: checks-attempt-01.report-01.json\nexit 0\n`,
    );
    expect(attribution().steps).toEqual([
      expect.objectContaining({ command: lint, result: "pass" }),
    ]);
  });

  it("fails on a finding in the consumer's report", async () => {
    const reportPath = report([
      {
        id: "no-debt src/a.ts",
        rule: "a made-up rule",
        location: { file: "src/a.ts", lines: null },
        message: "found debt",
        related: [],
        guide: null,
      },
    ]);
    const lint = pipe(node("lint.cjs", 0), node("print.cjs", reportPath, 1), "last");
    const failure = failureOf(await gate([step(lint, "gate-report")]));

    expect(failure).toBeInstanceOf(GateFailedError);
    expect(failure).toMatchObject({
      command: `${lint.pipe[0]} | ${lint.pipe[1]}`,
      exitCode: 1,
      reportFindings: { step: 1, findings: [expect.objectContaining({ id: "no-debt src/a.ts" })] },
    });
  });
});

describe("a pipe beside a protected writer only reads", () => {
  it("fails the step that changed the worktree and records the pipe object", async () => {
    const trees = ["tree-a", "tree-b"];
    const watch: GateWriteWatch = {
      tree: () => Effect.succeed(trees.shift() ?? "tree-b"),
      changed: () => Effect.succeed(["notes.txt"]),
    };
    const lint = pipe(node("lint.cjs", 0), node("check.cjs", 0), "last");
    const failure = failureOf(await gate([step(lint)], watch));

    expect(failure).toBeInstanceOf(GateStepWroteError);
    expect(failure).toMatchObject({ command: `${lint.pipe[0]} | ${lint.pipe[1]}` });
    const record = attribution();
    expect(record.gateWrites).toEqual({ result: "fail", command: lint, changed: ["notes.txt"] });
    expect(record.steps).toEqual([expect.objectContaining({ command: lint, result: "fail" })]);
  });
});
