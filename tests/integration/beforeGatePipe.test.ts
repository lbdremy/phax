import {
  existsSync,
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
  runBeforeGateSteps,
  type BeforeGateRun,
  type BeforeGateRunStep,
} from "../../src/app/beforeGate.js";
import { runGatesWithFixLoop } from "../../src/app/fixLoop.js";
import { serializeGateRequest, type GateRunStep } from "../../src/app/gates.js";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { GateAttemptsExhaustedError } from "../../src/domain/errors.js";
import { makeGateRequest } from "../../src/domain/gate/gateRequest.js";
import type { PipeCommand } from "../../src/domain/gate/stepCommand.js";
import type { SecurityPolicy } from "../../src/domain/security/types.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeSystemTelemetry } from "../../src/infra/fakes/systemTelemetry.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { runStatusFile } from "../helpers/runStatusFixture.js";

// A pipe in a before-gate step (spec piped-writers §5.2, §5.5 to §5.12),
// run by `runBeforeGateSteps` with the real shell, file system and git over a
// temporary repository. The step scripts live outside the repository, so the
// worktree changes only by what they write into it.

const BASELINE = "baseline.json";
const BASELINE_AT_BASE = '{"debt":["a","b"]}\n';
const MISSING = "phax-missing-tool-7f3a9c";

let root: string;
let repo: string;
let tools: string;
let phaseFolder: string;
let restoreGit: () => void;

const git = (...args: string[]) => boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repo });

function tool(name: string, body: string): void {
  writeFileSync(join(tools, name), body);
}

/** `node <the tool>` followed by its arguments, as a step command string. */
function node(name: string, ...args: readonly (string | number)[]): string {
  return ["node", join(tools, name), ...args.map(String)].join(" ");
}

beforeEach(() => {
  restoreGit = isolateGit();
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-before-gate-pipe-")));
  repo = join(root, "repo");
  tools = join(root, "tools");
  phaseFolder = join(root, "runs", "my-run", "phase-01");
  for (const dir of [repo, tools, join(root, "markers"), phaseFolder]) {
    mkdirSync(dir, { recursive: true });
  }
  git("init", "--initial-branch=main");
  disableGitAutoMaintenance(repo);
  git("config", "--local", "user.email", "ada@example.test");
  git("config", "--local", "user.name", "Ada Example");
  writeFileSync(join(repo, BASELINE), BASELINE_AT_BASE);
  git("add", "-A");
  git("commit", "-q", "-m", "chore: start");

  // Prints REPORT on stdout and warn on stderr, then exits with its argument.
  tool(
    "report.cjs",
    `process.stdout.write("REPORT\\n"); process.stderr.write("warn\\n"); process.exitCode = Number(process.argv[2]);`,
  );
  // Writes its stdin into the file it names, prints done and note, then exits with its second argument.
  tool(
    "baseline.cjs",
    [
      "const chunks = [];",
      `process.stdin.on("data", (chunk) => chunks.push(chunk));`,
      `process.stdin.on("end", () => {`,
      `  require("node:fs").writeFileSync(process.argv[2], Buffer.concat(chunks));`,
      `  process.stdout.write("done\\n");`,
      `  process.stderr.write("note\\n");`,
      "  process.exitCode = Number(process.argv[3]);",
      "});",
    ].join("\n"),
  );
  // Reads its stdin to the end, prints nothing, then exits with its argument.
  tool(
    "drain.cjs",
    `process.stdin.resume(); process.stdin.on("end", () => { process.exitCode = Number(process.argv[2]); });`,
  );
  // Rewrites the file it names in lower case: the formatter after the pipe.
  tool(
    "fmt.cjs",
    `const fs = require("node:fs"); fs.writeFileSync(process.argv[2], fs.readFileSync(process.argv[2], "utf8").toLowerCase());`,
  );
  // Leaves the file it names behind, to show it ran.
  tool("marker.cjs", `require("node:fs").writeFileSync(process.argv[2], "ran");`);
  // Prints a line, then kills itself with SIGKILL.
  tool(
    "kill.cjs",
    `process.stdout.write("partial\\n", () => process.kill(process.pid, "SIGKILL"));`,
  );
  // Writes the baseline without the pipe: a writer that runs before the pipe.
  tool("prune.cjs", `require("node:fs").writeFileSync("${BASELINE}", '{"debt":["a"]}\\n');`);
});

afterEach(() => {
  restoreGit();
  removeTempDir(root);
});

const attemptLogPath = () => join(phaseFolder, "checks-attempt-01.log");

function runSteps(steps: readonly BeforeGateRunStep[]): Promise<BeforeGateRun> {
  return Effect.runPromise(
    runBeforeGateSteps({ steps, cwd: repo, attemptLogPath: attemptLogPath(), list: null }).pipe(
      Effect.provide(Layer.mergeAll(NodeShellLayer, NodeFileSystemLayer, NodeGitLayer)),
    ),
  );
}

/** The one step of a run, which must have run. */
async function runOne(step: BeforeGateRunStep) {
  const run = await runSteps([step]);
  expect(run.steps).toHaveLength(1);
  const [only] = run.steps;
  if (only === undefined) throw new Error("no step ran");
  return { run, step: only, log: readFileSync(only.logPath, "utf8") };
}

/** The files beside the attempt log: no producer copy is left behind. */
function phaseFolderFiles(): readonly string[] {
  return readdirSync(phaseFolder).toSorted();
}

const pipe = (producer: string, consumer: string, exit: PipeCommand["exit"]): PipeCommand => ({
  pipe: [producer, consumer],
  exit,
});

describe("a protected writer prunes from a piped report", () => {
  it(
    "runs the pipe then the formatter, splices the copy into the log and records the pipe",
    { timeout: 30_000 },
    async () => {
      const report = pipe(node("report.cjs", 1), node("baseline.cjs", BASELINE, 0), "last");
      const command: BeforeGateRunStep["command"] = [report, node("fmt.cjs", BASELINE)];
      const { run, step, log } = await runOne({
        id: "prune-lint",
        command,
        protectedWrites: [BASELINE],
      });

      // Under `last` the producer's exit 1 does not decide: the step is accepted.
      expect(run.stoppedAt).toBeNull();
      expect(step.failedCommand).toBeNull();
      expect(step.entry).toMatchObject({
        id: "prune-lint",
        command,
        exitCode: 0,
        changed: [BASELINE],
        outcome: "accepted",
      });
      // The producer's whole stdout reached the consumer, then the formatter ran.
      expect(readFileSync(join(repo, BASELINE), "utf8")).toBe("report\n");

      expect(log).toBe(
        [
          `$ ${report.pipe[0]} | ${report.pipe[1]}`,
          `[producer] ${report.pipe[0]}`,
          "[producer stdout]",
          "REPORT",
          "",
          "[producer stderr]",
          "warn",
          "[producer] exit 1",
          `[consumer] ${report.pipe[1]}`,
          "done",
          "note",
          "exit 0",
          "",
          `$ ${node("fmt.cjs", BASELINE)}`,
          "exit 0",
          "",
        ].join("\n"),
      );
      expect(phaseFolderFiles()).toEqual(["checks-attempt-01.before-gate.prune-lint.log"]);
    },
  );
});

describe("first-failure takes the failing command's exit (§5.7, §5.8)", () => {
  it("fails with the producer's exit and names it when the producer fails", async () => {
    const producer = node("report.cjs", 3);
    const { step, log } = await runOne({
      id: "check",
      command: pipe(producer, node("drain.cjs", 0), "first-failure"),
    });
    expect(step.entry).toMatchObject({ outcome: "fail", exitCode: 3 });
    expect(step.failedCommand).toBe(producer);
    expect(log).toContain("[producer] exit 3\n");
    expect(log.trimEnd().split("\n").at(-1)).toBe(`failed: ${producer}`);
  });

  it("gives the producer's exit when both fail: pipe order", async () => {
    const producer = node("report.cjs", 3);
    const { step } = await runOne({
      id: "check",
      command: pipe(producer, node("drain.cjs", 2), "first-failure"),
    });
    expect(step.entry).toMatchObject({ outcome: "fail", exitCode: 3 });
    expect(step.failedCommand).toBe(producer);
  });

  it("fails with the consumer's exit and names it when only the consumer fails", async () => {
    const consumer = node("drain.cjs", 2);
    const { step, log } = await runOne({
      id: "check",
      command: pipe(node("report.cjs", 0), consumer, "first-failure"),
    });
    expect(step.entry).toMatchObject({ outcome: "fail", exitCode: 2 });
    expect(step.failedCommand).toBe(consumer);
    expect(log.trimEnd().split("\n").at(-1)).toBe(`failed: ${consumer}`);
  });

  it("passes with exit 0 when both exit 0", async () => {
    const { step, log } = await runOne({
      id: "check",
      command: pipe(node("report.cjs", 0), node("drain.cjs", 0), "first-failure"),
    });
    expect(step.entry).toMatchObject({ outcome: "pass", exitCode: 0 });
    expect(step.failedCommand).toBeNull();
    expect(log).not.toContain("failed:");
  });
});

describe("a failing consumer fails the step (§5.5, §5.2)", () => {
  it("stops the list at the pipe with the consumer's exit under last", async () => {
    const marker = join(root, "markers", "second.txt");
    const consumer = node("drain.cjs", 2);
    const { run, step } = await runOne({
      id: "check",
      command: [pipe(node("report.cjs", 0), consumer, "last"), node("marker.cjs", marker)],
    });
    expect(run.stoppedAt?.id).toBe("check");
    expect(step.entry).toMatchObject({ outcome: "fail", exitCode: 2 });
    expect(step.failedCommand).toBe(consumer);
    expect(existsSync(marker)).toBe(false);
  });

  it("stops the run order at the step", async () => {
    const marker = join(root, "markers", "next-step.txt");
    const run = await runSteps([
      { id: "check", command: pipe(node("report.cjs", 0), node("drain.cjs", 2), "last") },
      { id: "next", command: node("marker.cjs", marker) },
    ]);
    expect(run.steps.map((step) => step.id)).toEqual(["check"]);
    expect(existsSync(marker)).toBe(false);
  });
});

describe("a producer killed by a signal fails the step (§5.9)", () => {
  it.each(["last", "first-failure"] as const)(
    "fails under %s and names the signal on the producer's line",
    async (exit) => {
      const producer = node("kill.cjs");
      const { step, log } = await runOne({
        id: "check",
        command: pipe(producer, node("drain.cjs", 0), exit),
      });
      expect(step.entry).toMatchObject({ outcome: "fail", exitCode: 128 + 9 });
      expect(step.failedCommand).toBe(producer);
      expect(log).toContain("[producer] killed by SIGKILL\n");
    },
  );
});

describe("a consumer that stops reading early does not fail the step (§5.10)", () => {
  it.each(["last", "first-failure"] as const)("passes under %s", async (exit) => {
    const { step, log } = await runOne({ id: "head", command: pipe("yes", "head -n 1", exit) });
    expect(step.entry).toMatchObject({ outcome: "pass", exitCode: 0 });
    expect(log).toContain("[producer] ended by SIGPIPE (not a failure)\n");
    expect(log).toContain("[consumer] head -n 1\ny\nexit 0\n");
  });
});

describe("an unspawnable command fails the step, as no fault of the run (§5.11)", () => {
  it.each(["last", "first-failure"] as const)(
    "fails with 127 naming a producer that cannot be spawned, under %s",
    async (exit) => {
      const { step, log } = await runOne({
        id: "check",
        command: pipe(MISSING, node("drain.cjs", 0), exit),
      });
      expect(step.entry).toMatchObject({ outcome: "fail", exitCode: 127 });
      expect(step.failedCommand).toBe(MISSING);
      expect(log).toMatch(/\[producer\] could not be spawned: .*ENOENT/);
      expect(log.trimEnd().split("\n").at(-1)).toBe(`failed: ${MISSING}`);
    },
  );

  it.each(["last", "first-failure"] as const)(
    "fails with 127 naming a consumer that cannot be spawned, its producer not run, under %s",
    async (exit) => {
      const marker = join(root, "markers", "producer.txt");
      const { step, log } = await runOne({
        id: "check",
        command: pipe(node("marker.cjs", marker), MISSING, exit),
      });
      expect(step.entry).toMatchObject({ outcome: "fail", exitCode: 127 });
      expect(step.failedCommand).toBe(MISSING);
      expect(log).toContain("[producer] not run\n");
      expect(log).toMatch(new RegExp(`\\[consumer\\] ${MISSING}\\ncould not be spawned: .*ENOENT`));
      expect(existsSync(marker)).toBe(false);
      expect(phaseFolderFiles()).toEqual(["checks-attempt-01.before-gate.check.log"]);
    },
  );
});

describe("the pipe in the step's log (§5.12)", () => {
  it.each([
    ["last", 0, null],
    ["last", 2, "consumer"],
  ] as const)(
    "holds the joined line, the copy, both stderrs and both ends: exit %s, consumer %s",
    async (exit, consumerExit, failed) => {
      const report = pipe(
        node("report.cjs", 1),
        node("baseline.cjs", BASELINE, consumerExit),
        exit,
      );
      const { log } = await runOne({ id: "check", command: report });
      expect(log).toBe(
        [
          `$ ${report.pipe[0]} | ${report.pipe[1]}`,
          `[producer] ${report.pipe[0]}`,
          "[producer stdout]",
          "REPORT",
          "",
          "[producer stderr]",
          "warn",
          "[producer] exit 1",
          `[consumer] ${report.pipe[1]}`,
          "done",
          "note",
          `exit ${consumerExit}`,
          ...(failed === null ? [] : [`failed: ${report.pipe[1]}`]),
          "",
        ].join("\n"),
      );
    },
  );
});

// The fix loop over a before-gate pipe (§5.8, §5.11, gate-tolerances §5.27).

const runPath = () => join(root, "runs", "my-run");
const sessionId = Result.getOrThrow(decodeClaudeSessionId("sess-pipe"));
/** What the fake backend answers a fix turn with. */
const fixed = () => ({
  sessionId: Result.getOrThrow(decodeClaudeSessionId("sess-fixed")),
  outputPath: join(phaseFolder, "fix-attempt-01.jsonl"),
  finalText: "Fixed.",
});

const security: SecurityPolicy = {
  mode: "unsafe",
  filesystem: { allowRead: [], allowWrite: [] },
  network: { profile: "open" },
  mcp: { mode: "provider-default", allow: [] },
  agentCommands: [],
  failClosed: false,
};

function seedStatusFiles(): void {
  const now = new Date().toISOString();
  writeFileSync(
    join(phaseFolder, "status.json"),
    JSON.stringify(
      phaseStatusFile({
        phaseId: "phase-01",
        phaseIndex: 0,
        state: "running",
        model: "claude-sonnet-4-6",
        effort: "low",
        branchName: "ai/my-run--phase-01",
        base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
        createdAt: now,
        updatedAt: now,
      }),
    ),
  );
  writeFileSync(
    join(runPath(), "run-status.json"),
    JSON.stringify(
      runStatusFile({
        namespace: "test-project",
        shortName: "my-run",
        runId: "my-run-2026-12-04",
        state: "running",
        createdAt: now,
        updatedAt: now,
        phasesCount: 1,
        currentPhaseIndex: 0,
      }),
    ),
  );
}

function runFixLoop(
  beforeGate: readonly BeforeGateRunStep[],
  maxFixAttempts: number,
  gateCommand: GateRunStep["command"] = node("drain.cjs", 0),
) {
  seedStatusFiles();
  const backend = makeFakeBackend();
  const layer = Layer.mergeAll(
    NodeShellLayer,
    NodeFileSystemLayer,
    NodeGitLayer,
    backend.layer,
    makeFakeSystemTelemetry().layer,
  );
  const outcome = Effect.runPromise(
    Effect.result(
      runGatesWithFixLoop({
        steps: [{ command: gateCommand, surface: "local", firing: "every-phase", output: "log" }],
        beforeGate,
        cwd: repo,
        phaseFolderPath: phaseFolder,
        sessionId,
        agentOptions: {
          provider: "claude-code",
          model: "claude-sonnet-4-6",
          effort: "medium",
          cwd: repo,
          security,
          phaseFolderPath: phaseFolder,
        },
        maxFixAttempts,
        run: "my-run",
        phaseId: "phase-01",
        runPath: runPath(),
        gateRequest: serializeGateRequest(
          makeGateRequest({
            phaseId: "phase-01",
            base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
            terminal: true,
            phases: [{ id: "phase-01", plannedFilesToCreate: [], plannedFilesToEdit: [] }],
          }),
        ),
        protectedPaths: null,
      }).pipe(Effect.provide(layer)),
    ),
  );
  return { backend, outcome };
}

describe("the fix loop over a failing before-gate pipe", () => {
  it(
    "names the producer that gave the exit in the fix prompt under first-failure",
    { timeout: 30_000 },
    async () => {
      const producer = node("report.cjs", 1);
      const consumer = node("baseline.cjs", BASELINE, 0);
      const { backend, outcome } = runFixLoop(
        [
          {
            id: "prune-lint",
            command: [pipe(producer, consumer, "first-failure"), node("fmt.cjs", BASELINE)],
            protectedWrites: [BASELINE],
          },
        ],
        1,
      );
      backend.impl.addResumeResponse(fixed());
      const result = await outcome;

      expect(Result.isFailure(result)).toBe(true);
      const prompt = backend.impl.resumeCalls[0]?.prompt ?? "";
      expect(prompt).toContain("**Failed before-gate step:** `prune-lint`");
      // The pipe as printed, then the side that gave the exit, as a gate step's prompt.
      expect(prompt).toContain(
        [
          `**Failed command:** \`${producer} | ${consumer}\``,
          `**Command that gave the exit:** the producer, \`${producer}\``,
          "**Exit code:** 1",
        ].join("\n"),
      );
      expect(prompt).toContain(`failed: ${producer}`);
      expect(prompt).toContain("REPORT");
      expect(prompt).toContain(
        `Full output: ${join(phaseFolder, "checks-attempt-01.before-gate.prune-lint.log")}`,
      );
    },
  );

  it(
    "names a failing gate pipe as printed, then the command that gave its exit",
    { timeout: 30_000 },
    async () => {
      const lint = pipe(node("report.cjs", 1), node("drain.cjs", 2), "last");
      const { backend, outcome } = runFixLoop([], 1, lint);
      backend.impl.addResumeResponse(fixed());
      expect(Result.isFailure(await outcome)).toBe(true);

      const prompt = backend.impl.resumeCalls[0]?.prompt ?? "";
      expect(prompt).toContain(
        [
          `**Failed command:** \`${lint.pipe[0]} | ${lint.pipe[1]}\``,
          `**Command that gave the exit:** the consumer, \`${lint.pipe[1]}\``,
          "**Exit code:** 2",
        ].join("\n"),
      );
      // The gate output holds the copy and both ends.
      expect(prompt).toContain("[producer stdout]\nREPORT\n");
      expect(prompt).toContain(`exit 2\nfailed: ${lint.pipe[1]}`);
    },
  );

  it.each([
    ["a producer", "last", (consumer: string) => pipe(MISSING, consumer, "last")],
    ["a consumer", "first-failure", (consumer: string) => pipe(consumer, MISSING, "first-failure")],
  ] as const)(
    "puts the worktree back before the first writer when %s cannot be spawned (%s)",
    { timeout: 30_000 },
    async (_side, _exit, command) => {
      const check = command(node("drain.cjs", 0));
      const { backend, outcome } = runFixLoop(
        [
          { id: "prune", command: node("prune.cjs"), protectedWrites: [BASELINE] },
          { id: "check", command: check },
        ],
        0,
      );
      const result = await outcome;

      // A step fail, not a fault: the loop judged it and ran out of fixes.
      if (!Result.isFailure(result)) throw new Error("the fix loop passed");
      expect(result.failure).toBeInstanceOf(GateAttemptsExhaustedError);
      // The pipe as printed, as a gate step's failure names its command.
      expect(result.failure.message).toContain(
        `before-gate step \`check\` failed, because \`${check.pipe[0]} | ${check.pipe[1]}\` exited 127`,
      );
      expect(backend.impl.resumeCalls).toHaveLength(0);
      // The writer's change is undone: the worktree holds the base's baseline again.
      expect(readFileSync(join(repo, BASELINE), "utf8")).toBe(BASELINE_AT_BASE);
      expect(git("status", "--porcelain")).toBe("");
    },
  );
});
