/**
 * Acceptance tests for pipes in a run (spec piped-writers §8). Each case writes
 * a made-up project whose phax.json (or phax.local.json) holds a pipe into a
 * temporary repository and runs its one phase end to end through the
 * before-gate harness: `loadConfig`, then `executePlan` with the real shell,
 * git and file system and the fake provider CLI. The fixture tools are node
 * scripts committed at the base (tests/helpers/pipeScripts.ts); a record a
 * tool keeps outside the worktree lands in the case's own temporary folder.
 *
 * Only what an operator sees is judged: the step's outcome and exit code in
 * the attempt's gate attribution, the step's log, the fix prompt the provider
 * received, the step commit, gate-attribution.json and `phax records explain`.
 * Log lines are judged by their content and order; the only prefixes asserted
 * are those the spec shows (`$ `, `[producer]`, `exit N`).
 *
 * Every test carries `it.fails` until phax.json accepts a pipe (passed by
 * phase-05): today the harness's `loadConfig` refuses the case's configuration.
 */
import { mkdtempSync, readFileSync, readdirSync, realpathSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Result } from "effect";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { ExitCode } from "../../src/cli/commandLibrary/contract/index.js";
import { runner } from "../../src/cli/commandLibrary/commander/index.js";
import { phaxProgram as guardedProgram } from "../../src/cli/definitions/program.js";
import { memoryIo } from "../unit/commandLibrary/commander/support/memoryIo.js";
import {
  BASE_FILES,
  HANDOFF,
  fieldAt,
  gateStepEntry,
  runBeforeGateCase,
  type BeforeGateCase,
  type BeforeGateOutcome,
  type PipeEntry,
} from "../helpers/beforeGateRun.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { MISSING_TOOL, SIGPIPE_PRODUCER, pipeScripts } from "../helpers/pipeScripts.js";
import { withoutGuard } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";

// `phax records explain` reads the phax home through `homedir()`: a temporary one per test.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

// The phase guard reads the process's cwd, which may be a phase worktree: proved on its own.
const phaxProgram = withoutGuard(guardedProgram);

const RUN_TIMEOUT = { timeout: 60_000 };

/** A gate step that passes: the harness's own step script, logging `gate`. */
const GATE = "node tools/gate.mjs";
const GATE_SCRIPT = { "tools/gate.mjs": { logs: "gate" } } as const;

const PHASE_SUBJECT = "feat(totals): print order totals";
/** The agent's phase turn: its change and its handoff, so no handoff turn is needed. */
const PHASE_TURN = {
  files: {
    "src/totals.ts": "export const total = 42;\n",
    ".phax-context/phase-handoff.md": HANDOFF,
  },
};

/** A tool's JSON report, as a linter would print it. */
const REPORT = { diagnostics: [{ rule: "no-unused", file: "src/legacy.ts" }] };
const REPORT_TEXT = JSON.stringify(REPORT);

const BASELINE = "lint-baseline.json";
const BASELINE_AT_BASE = '{"diagnostics":[]}\n';
/** The tracked config the writer runs from (`runsFrom`). */
const LINT_CONFIG = "lint.config.json";

const pipe = (producer: string, consumer: string, exit: PipeEntry["exit"]): PipeEntry => ({
  pipe: [producer, consumer],
  exit,
});

/** A folder outside the worktree for the records a tool keeps, removed when the test ends. */
function outsideDir(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "phax-pipe-run-outside-")));
  onTestFinished(() => removeTempDir(dir));
  return dir;
}

/** A case with one plain before-gate step `check` and the passing gate. */
function plainCase(
  command: BeforeGateCase["beforeGate"][number]["command"],
  files: Readonly<Record<string, string>>,
  turns: BeforeGateCase["turns"] = [PHASE_TURN, {}],
): BeforeGateCase {
  return {
    beforeGate: [{ id: "check", command }],
    profileBeforeGate: [],
    gate: [GATE],
    scripts: GATE_SCRIPT,
    files,
    turns,
  };
}

/** The before-gate entry `id` of attempt `attempt` (1-based), read raw. */
function beforeGateEntry(outcome: BeforeGateOutcome, attempt: number, id: string): unknown {
  const entries = fieldAt(outcome.attempts[attempt - 1], "beforeGate");
  if (!Array.isArray(entries)) return undefined;
  return entries.find((entry: unknown) => fieldAt(entry, "id") === id);
}

/** The path of the before-gate step `id`'s log in attempt `attempt` (1-based). */
function stepLogPath(outcome: BeforeGateOutcome, attempt: number, id: string): string {
  const prefix = `checks-attempt-${String(attempt).padStart(2, "0")}`;
  const name = readdirSync(outcome.phaseFolder).find(
    (file) =>
      file.startsWith(prefix) &&
      file.includes("before-gate") &&
      file.includes(id) &&
      file.endsWith(".log"),
  );
  expect(name, `the log of before-gate step ${id} in attempt ${attempt}`).toBeDefined();
  return join(outcome.phaseFolder, name ?? "");
}

function logLines(path: string): readonly string[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim().length > 0);
}

/** The log's last line: the one that names the command that gave a failed pipe its exit. */
const lastLine = (lines: readonly string[]): string => lines.at(-1) ?? "";

/** Asserts that each of `expected` matches a line of `lines`, in that order. */
function expectInOrder(lines: readonly string[], expected: readonly (string | RegExp)[]): void {
  let from = 0;
  for (const want of expected) {
    const at = lines.findIndex(
      (line, index) =>
        index >= from && (typeof want === "string" ? line === want : want.test(line)),
    );
    expect(
      at,
      `${String(want)} after line ${from} of:\n${lines.join("\n")}`,
    ).toBeGreaterThanOrEqual(0);
    from = at + 1;
  }
}

/** The fix prompt's lines that do not come from the step's log, which the prompt quotes. */
function promptOwnLines(prompt: string, log: readonly string[]): readonly string[] {
  const quoted = new Set(log);
  return prompt.split("\n").filter((line) => !quoted.has(line));
}

/** The worktree's tree as git would commit it now: every file not ignored. */
function worktreeTree(worktree: string, scratch: string): string {
  const env = { ...process.env, GIT_INDEX_FILE: join(scratch, "tree-index") };
  const git = (...args: string[]) =>
    boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: worktree, env });
  git("add", "-A");
  return git("write-tree").trim();
}

const gitIn = (cwd: string, ...args: string[]): string =>
  boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd });

/** The last paragraph of a commit body: its trailers. */
const trailersOf = (body: string): string =>
  body
    .trim()
    .split(/\n\s*\n/)
    .at(-1) ?? "";

// ac-writer-pipe, ac-trailers: the spec's writer, `prune-lint`, piping a
// linter's report into the tool that writes the baseline, then a formatter.
function writerPipeCase(outside: string) {
  const tools = pipeScripts();
  const producer = tools.jsonReport(REPORT, 1);
  const consumer = tools.toFile(BASELINE, 0);
  const formatLog = join(outside, "format.log");
  const formatter = tools.formatter(formatLog, BASELINE);
  const report = pipe(producer, consumer, "last");
  const command = [report, formatter] as const;
  const input: BeforeGateCase = {
    beforeGate: [],
    profileBeforeGate: [
      {
        id: "prune-lint",
        command,
        protectedWrites: [BASELINE],
        runsFrom: [LINT_CONFIG],
      },
    ],
    gate: [GATE],
    scripts: GATE_SCRIPT,
    files: { ...tools.files, [LINT_CONFIG]: "{}\n", [BASELINE]: BASELINE_AT_BASE },
    turns: [PHASE_TURN],
  };
  return { input, producer, consumer, formatLog, command };
}

describe("a protected writer prunes from a piped report", () => {
  // ac-writer-pipe
  it(
    "writes exactly the producer's report, accepted with exit 0 although the producer exited 1, then formats and commits it",
    RUN_TIMEOUT,
    async () => {
      const outside = outsideDir();
      const { input, formatLog, command } = writerPipeCase(outside);
      const outcome = await runBeforeGateCase(input);

      expect(Result.isSuccess(outcome.result)).toBe(true);
      expect(beforeGateEntry(outcome, 1, "prune-lint")).toMatchObject({
        command,
        outcome: "accepted",
        exitCode: 0,
        changed: [BASELINE],
      });
      // The producer did exit 1: its log line says so, and the step still passed.
      expect(logLines(stepLogPath(outcome, 1, "prune-lint"))).toContain("[producer] exit 1");
      // The formatter ran once, after the pipe: it saw the baseline the pipe wrote.
      expect(logLines(formatLog).map((line): unknown => JSON.parse(line))).toEqual([
        { formatted: BASELINE, saw: REPORT_TEXT },
      ]);
      // The writer's step commit holds the baseline, byte for byte the producer's report.
      const [stepCommit] = outcome.runLog;
      expect(stepCommit?.subject).toBe("chore(phax): prune-lint after phase-01");
      expect(gitIn(outcome.worktree, "diff", "--name-only", "HEAD~1", "HEAD")).toBe(
        `${BASELINE}\n`,
      );
      expect(gitIn(outcome.worktree, "show", `HEAD:${BASELINE}`)).toBe(REPORT_TEXT);
      expect(gitIn(outcome.worktree, "show", `HEAD~1:${BASELINE}`)).toBe(BASELINE_AT_BASE);
    },
  );
});

describe("step commit trailers do not change", () => {
  // ac-trailers
  it(
    "gives the pipe writer's step commit exactly the five trailers, naming neither command",
    RUN_TIMEOUT,
    async () => {
      const outside = outsideDir();
      const { input, producer, consumer } = writerPipeCase(outside);
      const outcome = await runBeforeGateCase(input);

      expect(Result.isSuccess(outcome.result)).toBe(true);
      expect(outcome.runLog.map((entry) => entry.subject)).toEqual([
        "chore(phax): prune-lint after phase-01",
        PHASE_SUBJECT,
        "chore: start",
      ]);
      const [stepCommit] = outcome.runLog;
      const trailers = trailersOf(stepCommit?.body ?? "").split("\n");
      expect(trailers.map((line) => line.split(":")[0])).toEqual([
        "Run-Id",
        "Short-Name",
        "Phase-Title",
        "Phax-Before-Gate",
        "Gate-Log",
      ]);
      expect(trailers).toContain("Phax-Before-Gate: prune-lint");
      const message = `${stepCommit?.subject ?? ""}\n${stepCommit?.body ?? ""}`;
      expect(message).not.toContain(producer);
      expect(message).not.toContain(consumer);
    },
  );
});

describe("an empty output still reaches the consumer", () => {
  // ac-empty-report
  it(
    "runs the consumer on an empty input when the producer prints nothing and exits 1, and passes",
    RUN_TIMEOUT,
    async () => {
      const outside = outsideDir();
      const tools = pipeScripts();
      const count = join(outside, "bytes.txt");
      const outcome = await runBeforeGateCase(
        plainCase(pipe(tools.silent(1), tools.countBytes(count), "last"), tools.files, [
          PHASE_TURN,
        ]),
      );

      expect(Result.isSuccess(outcome.result)).toBe(true);
      expect(readFileSync(count, "utf8")).toBe("0");
      expect(beforeGateEntry(outcome, 1, "check")).toMatchObject({ outcome: "pass", exitCode: 0 });
    },
  );
});

describe("first-failure takes the failing command's exit", () => {
  // ac-first-failure
  it(
    "fails with the producer's 3 and names the producer in the step's log and the fix prompt",
    RUN_TIMEOUT,
    async () => {
      const outside = outsideDir();
      const tools = pipeScripts();
      const producer = tools.jsonReport(REPORT, 3);
      const consumer = tools.toFile(join(outside, "report.json"), 0);
      const outcome = await runBeforeGateCase(
        plainCase(pipe(producer, consumer, "first-failure"), tools.files),
      );

      expect(beforeGateEntry(outcome, 1, "check")).toMatchObject({ outcome: "fail", exitCode: 3 });
      const log = logLines(stepLogPath(outcome, 1, "check"));
      expect(lastLine(log)).toContain(producer);
      expect(lastLine(log)).not.toContain(consumer);
      // The fix prompt names the producer in a line of its own, not only in the quoted log.
      expect(outcome.prompts).toHaveLength(2);
      const named = promptOwnLines(outcome.prompts[1] ?? "", log).filter(
        (line) => line.includes(producer) && !line.includes(consumer),
      );
      expect(named).not.toEqual([]);
    },
  );

  // ac-first-failure-consumer
  it(
    "fails with the consumer's 2 and names the consumer in the step's log and the fix prompt",
    RUN_TIMEOUT,
    async () => {
      const outside = outsideDir();
      const tools = pipeScripts();
      const producer = tools.jsonReport(REPORT, 0);
      const consumer = tools.toFile(join(outside, "report.json"), 2);
      const outcome = await runBeforeGateCase(
        plainCase(pipe(producer, consumer, "first-failure"), tools.files),
      );

      expect(beforeGateEntry(outcome, 1, "check")).toMatchObject({ outcome: "fail", exitCode: 2 });
      const log = logLines(stepLogPath(outcome, 1, "check"));
      expect(lastLine(log)).toContain(consumer);
      expect(lastLine(log)).not.toContain(producer);
      expect(outcome.prompts).toHaveLength(2);
      const named = promptOwnLines(outcome.prompts[1] ?? "", log).filter(
        (line) => line.includes(consumer) && !line.includes(producer),
      );
      expect(named).not.toEqual([]);
    },
  );

  // ac-first-failure-consumer
  it("passes with exit 0 when both commands exit 0", RUN_TIMEOUT, async () => {
    const outside = outsideDir();
    const tools = pipeScripts();
    const outcome = await runBeforeGateCase(
      plainCase(
        pipe(
          tools.jsonReport(REPORT, 0),
          tools.toFile(join(outside, "report.json"), 0),
          "first-failure",
        ),
        tools.files,
        [PHASE_TURN],
      ),
    );

    expect(Result.isSuccess(outcome.result)).toBe(true);
    expect(outcome.attempts).toHaveLength(1);
    expect(beforeGateEntry(outcome, 1, "check")).toMatchObject({ outcome: "pass", exitCode: 0 });
  });
});

describe("no shell between the commands", () => {
  // ac-no-shell
  it(
    "hands the producer %s, $HOME and * as written, with its stdin not connected",
    RUN_TIMEOUT,
    async () => {
      const outside = outsideDir();
      const tools = pipeScripts();
      const received = join(outside, "argv.json");
      const outcome = await runBeforeGateCase(
        plainCase(
          pipe(tools.argv("%s", "$HOME", "*"), tools.toFile(received, 0), "last"),
          tools.files,
          [PHASE_TURN],
        ),
      );

      expect(beforeGateEntry(outcome, 1, "check")).toMatchObject({ outcome: "pass", exitCode: 0 });
      expect(JSON.parse(readFileSync(received, "utf8"))).toEqual({
        argv: ["%s", "$HOME", "*"],
        stdin: { fifo: false, socket: false, tty: false, bytes: 0 },
      });
    },
  );
});

describe("a gate step checks a piped report", () => {
  // ac-gate-pipe
  it(
    "fails while the report holds a finding, passes once it holds none, and records the pipe as written",
    RUN_TIMEOUT,
    async () => {
      const tools = pipeScripts();
      const check = pipe(tools.printFile("report.json", 0), tools.checker(), "last");
      const outcome = await runBeforeGateCase({
        beforeGate: [],
        profileBeforeGate: [],
        gate: [check],
        scripts: {},
        files: { ...tools.files, "report.json": '{"findings":[{"rule":"no-unused"}]}\n' },
        // The fix turn clears the finding the checker reads.
        turns: [PHASE_TURN, { files: { "report.json": '{"findings":[]}\n' } }],
      });

      expect(Result.isSuccess(outcome.result)).toBe(true);
      expect(outcome.attempts).toHaveLength(2);
      expect(fieldAt(outcome.attempts[0], "steps")).toEqual([
        expect.objectContaining({ command: check, result: "fail" }),
      ]);
      expect(fieldAt(outcome.attempts[1], "steps")).toEqual([
        expect.objectContaining({ command: check, result: "pass" }),
      ]);
      const attribution: unknown = JSON.parse(
        readFileSync(join(outcome.phaseFolder, "gate-attribution.json"), "utf8"),
      );
      expect(fieldAt(attribution, "steps", 0, "command")).toEqual(check);
    },
  );
});

describe("a failing consumer fails the step", () => {
  // ac-consumer-fails
  it(
    "fails with the consumer's 2 under last, runs no later command and reaches the fix loop naming the step and its log",
    RUN_TIMEOUT,
    async () => {
      const outside = outsideDir();
      const tools = pipeScripts();
      const marks = join(outside, "second.log");
      const outcome = await runBeforeGateCase(
        plainCase(
          [
            pipe(tools.jsonReport(REPORT, 0), tools.doneNote(2), "last"),
            tools.formatter(marks, BASELINE),
          ],
          tools.files,
        ),
      );

      expect(beforeGateEntry(outcome, 1, "check")).toMatchObject({ outcome: "fail", exitCode: 2 });
      expect(existsSync(marks)).toBe(false);
      expect(outcome.prompts).toHaveLength(2);
      const prompt = outcome.prompts[1] ?? "";
      expect(prompt).toContain("check");
      expect(prompt).toContain(stepLogPath(outcome, 1, "check"));
    },
  );
});

describe("a producer killed by a signal fails the step", () => {
  // ac-producer-signal
  it.each(["last", "first-failure"] as const)(
    "fails under %s and names the signal on the producer's line",
    async (exit) => {
      const outside = outsideDir();
      const tools = pipeScripts();
      const outcome = await runBeforeGateCase(
        plainCase(
          pipe(tools.selfKill(), tools.toFile(join(outside, "out.txt"), 0), exit),
          tools.files,
        ),
      );

      expect(beforeGateEntry(outcome, 1, "check")).toMatchObject({ outcome: "fail" });
      expect(beforeGateEntry(outcome, 1, "check")).not.toMatchObject({ exitCode: 0 });
      const producerLines = logLines(stepLogPath(outcome, 1, "check")).filter((line) =>
        line.startsWith("[producer]"),
      );
      expect(producerLines.filter((line) => line.includes("SIGKILL"))).toHaveLength(1);
    },
    RUN_TIMEOUT.timeout,
  );
});

describe("a consumer that stops reading early does not fail the step", () => {
  // ac-producer-sigpipe
  it.each(["last", "first-failure"] as const)(
    "passes with exit 0 under %s when the producer is ended by SIGPIPE",
    async (exit) => {
      const tools = pipeScripts();
      const outcome = await runBeforeGateCase(
        plainCase(pipe(SIGPIPE_PRODUCER, tools.oneLine(), exit), tools.files, [PHASE_TURN]),
      );

      expect(Result.isSuccess(outcome.result)).toBe(true);
      expect(beforeGateEntry(outcome, 1, "check")).toMatchObject({ outcome: "pass", exitCode: 0 });
    },
    RUN_TIMEOUT.timeout,
  );
});

describe("an unspawnable command fails the step", () => {
  // ac-spawn-failure
  it.each([
    ["last", "producer"],
    ["last", "consumer"],
    ["first-failure", "producer"],
    ["first-failure", "consumer"],
  ] as const)(
    "under %s, a %s that cannot be spawned after a writer ran: fails, names it, reaches the fix loop and puts the tree back",
    async (exit, side) => {
      const outside = outsideDir();
      const tools = pipeScripts();
      const other = tools.toFile(join(outside, "out.txt"), 0);
      const command =
        side === "producer"
          ? pipe(MISSING_TOOL, other, exit)
          : pipe(tools.jsonReport(REPORT, 0), MISSING_TOOL, exit);
      const outcome = await runBeforeGateCase({
        beforeGate: [],
        profileBeforeGate: [
          {
            id: "prune-debt",
            command: "node tools/prune-debt.mjs",
            protectedWrites: ["debt-baseline.json"],
            runsFrom: ["tools/prune-debt.mjs"],
          },
          { id: "prune-lint", command, protectedWrites: [BASELINE], runsFrom: [LINT_CONFIG] },
        ],
        gate: [GATE],
        scripts: {
          ...GATE_SCRIPT,
          "tools/prune-debt.mjs": {
            logs: "prune-debt",
            writes: { "debt-baseline.json": '{"debt":["src/legacy.ts"]}\n' },
          },
        },
        files: { ...tools.files, [LINT_CONFIG]: "{}\n", [BASELINE]: BASELINE_AT_BASE },
        turns: [PHASE_TURN, {}],
        watch: ["debt-baseline.json"],
      });

      // The first writer ran and was accepted; the pipe writer failed.
      expect(beforeGateEntry(outcome, 1, "prune-debt")).toMatchObject({ outcome: "accepted" });
      expect(beforeGateEntry(outcome, 1, "prune-lint")).toMatchObject({ outcome: "fail" });
      expect(beforeGateEntry(outcome, 1, "prune-lint")).not.toMatchObject({ exitCode: 0 });
      const log = logLines(stepLogPath(outcome, 1, "prune-lint"));
      expect(lastLine(log)).toContain(MISSING_TOOL);
      expect(lastLine(log)).not.toContain(other);
      // The attempt went to the fix loop, and the fix turn found prune-debt's change undone.
      expect(outcome.prompts).toHaveLength(2);
      expect(outcome.turns[1]?.files["debt-baseline.json"]).toBe(BASE_FILES["debt-baseline.json"]);
      // After the last attempt, the worktree holds the tree it held before its first writer ran.
      const lastAttempt = outcome.attempts.length;
      expect(lastAttempt).toBeGreaterThan(0);
      expect(worktreeTree(outcome.worktree, outside)).toBe(
        fieldAt(beforeGateEntry(outcome, lastAttempt, "prune-debt"), "treeBefore"),
      );
    },
    RUN_TIMEOUT.timeout,
  );
});

describe("the pipe in the step's log", () => {
  // ac-log
  it.each([0, 2])(
    "holds the joined line, REPORT, warn and the producer's exit 1, then done, note and the consumer's exit %s",
    async (consumerExit) => {
      const tools = pipeScripts();
      const producer = tools.reportAndWarn();
      const consumer = tools.doneNote(consumerExit);
      const outcome = await runBeforeGateCase(
        plainCase(
          pipe(producer, consumer, "last"),
          tools.files,
          consumerExit === 0 ? [PHASE_TURN] : [PHASE_TURN, {}],
        ),
      );

      const log = logLines(stepLogPath(outcome, 1, "check"));
      const joined = `${producer} | ${consumer}`;
      expect(log.filter((line) => line.includes(joined))).toEqual([`$ ${joined}`]);
      expectInOrder(log, [
        `$ ${joined}`,
        "REPORT",
        "warn",
        "[producer] exit 1",
        "done",
        "note",
        new RegExp(`^(?!\\[producer\\]).*\\bexit ${consumerExit}$`),
      ]);
    },
    RUN_TIMEOUT.timeout,
  );
});

describe("a failing pipe with a large report", () => {
  // F3 of the code review: the step's log keeps the whole copy of the
  // producer's report, while the fix prompt quotes a bounded excerpt of it
  // (its first 8 KiB and last 24 KiB) and names the full log.
  const PROMPT_BOUND = 40 * 1024;
  const findings = Array.from(
    { length: 20_000 },
    (_, index) => `{"rule":"no-unused","file":"src/module-${index}.ts","line":${index}}`,
  );
  // One finding a line: about 1 MB of valid JSON the checker fails on.
  const largeReport = `{"findings":[\n${findings.join(",\n")}\n]}\n`;

  it.each(["before-gate", "gate"] as const)(
    "a %s pipe: the log keeps the whole report, the fix prompt a bounded excerpt naming the log",
    async (where) => {
      expect(largeReport.length).toBeGreaterThan(1_000_000);
      const tools = pipeScripts();
      const check = pipe(tools.printFile("report.json", 0), tools.checker(), "last");
      const outcome = await runBeforeGateCase({
        beforeGate: where === "before-gate" ? [{ id: "check", command: check }] : [],
        profileBeforeGate: [],
        gate: where === "gate" ? [check] : [GATE],
        scripts: where === "gate" ? {} : GATE_SCRIPT,
        files: { ...tools.files, "report.json": largeReport },
        turns: [PHASE_TURN, { files: { "report.json": '{"findings":[]}\n' } }],
      });

      expect(Result.isSuccess(outcome.result)).toBe(true);
      const log =
        where === "before-gate"
          ? stepLogPath(outcome, 1, "check")
          : join(outcome.phaseFolder, "checks-attempt-01.log");
      expect(readFileSync(log, "utf8")).toContain(largeReport);

      // The phase prompt, then the fix prompt.
      const prompt = outcome.prompts[1] ?? "";
      expect(prompt.startsWith("# Gate checks failed")).toBe(true);
      expect(prompt.length).toBeLessThan(PROMPT_BOUND);
      const named = prompt
        .split("\n")
        .filter((line) => line.startsWith("[phax: ") && line.endsWith(`the full log is ${log}]`));
      expect(named).toHaveLength(1);
    },
    RUN_TIMEOUT.timeout,
  );
});

describe("a pipe follows its step's layer", () => {
  // ac-layers (the run half; the load half is in pipeConfig.test.ts)
  it("runs the pipe gate step phax.local.json's profile declares", RUN_TIMEOUT, async () => {
    const outside = outsideDir();
    const tools = pipeScripts();
    const received = join(outside, "report.json");
    const check = pipe(tools.jsonReport(REPORT, 1), tools.toFile(received, 0), "last");
    const outcome = await runBeforeGateCase({
      beforeGate: [],
      profileBeforeGate: [],
      gate: [GATE],
      scripts: GATE_SCRIPT,
      files: tools.files,
      local: {
        gateProfiles: {
          standard: { protectedPaths: [], beforeGate: [], steps: [gateStepEntry(check)] },
        },
      },
      turns: [PHASE_TURN],
    });

    expect(Result.isSuccess(outcome.result)).toBe(true);
    // The local profile replaced phax.json's: its pipe ran, phax.json's gate step did not.
    expect(fieldAt(outcome.attempts[0], "steps")).toEqual([
      expect.objectContaining({ command: check, result: "pass" }),
    ]);
    expect(readFileSync(received, "utf8")).toBe(REPORT_TEXT);
    expect(outcome.stepLog).not.toContain("gate");
  });
});

/** `phax records explain <args>` through phax's program, from `cwd`. */
async function recordsExplain(cwd: string, args: readonly string[]) {
  const home = isolatePhaxHome();
  const original = process.cwd();
  process.chdir(cwd);
  try {
    const memory = memoryIo({ argv: ["records", "explain", ...args] });
    const code: ExitCode = await Effect.runPromise(runner.run(phaxProgram, memory.io));
    return { code, out: memory.out.join(""), err: memory.err.join("") };
  } finally {
    process.chdir(original);
    home.restore();
  }
}

describe("a pipe is printed as producer | consumer", () => {
  // ac-display. The run's gate step is a pipe too: explain prints both.
  it(
    "prints a failed before-gate pipe as <producer> | <consumer> in the fix prompt and in records explain",
    RUN_TIMEOUT,
    async () => {
      const tools = pipeScripts();
      const producer = tools.printFile("report.json", 0);
      const consumer = tools.checker();
      const joined = `${producer} | ${consumer}`;
      const gate = pipe(tools.jsonReport({ findings: [] }, 0), tools.checker(), "last");
      const gateJoined = `${gate.pipe[0]} | ${gate.pipe[1]}`;
      const outcome = await runBeforeGateCase({
        beforeGate: [{ id: "check", command: pipe(producer, consumer, "last") }],
        profileBeforeGate: [],
        gate: [gate],
        scripts: {},
        files: { ...tools.files, "report.json": '{"findings":[{"rule":"no-unused"}]}\n' },
        // The fix turn clears the finding, so the phase commits and leaves its record.
        turns: [PHASE_TURN, { files: { "report.json": '{"findings":[]}\n' } }],
        records: true,
      });

      expect(Result.isSuccess(outcome.result)).toBe(true);
      expect(beforeGateEntry(outcome, 1, "check")).toMatchObject({ outcome: "fail" });
      // The before-gate fix prompt prints the pipe in its own lines, not only
      // in the step's log it quotes, and names the side that gave the exit,
      // as a gate step's prompt does.
      const own = promptOwnLines(
        outcome.prompts[1] ?? "",
        logLines(stepLogPath(outcome, 1, "check")),
      );
      expect(own).toContain(`**Failed command:** \`${joined}\``);
      expect(own).toContain(`**Command that gave the exit:** the consumer, \`${consumer}\``);

      expect(outcome.runLog[0]?.subject).toBe(PHASE_SUBJECT);
      const phaseCommit = gitIn(outcome.worktree, "rev-parse", "HEAD").trim();
      const explained = await recordsExplain(outcome.repoRoot, [phaseCommit]);
      expect(explained.err).toBe("");
      expect(explained.code).toBe(0);
      const lines = explained.out.split("\n");
      // Each attempt's `before-gate  <id>  <outcome>  <command>` line, split on its column gaps.
      const beforeGateRows = lines
        .filter((line) => line.trimStart().startsWith("before-gate "))
        .map((line) => line.trim().split(/\s{2,}/));
      expect(beforeGateRows).toEqual([
        ["before-gate", "check", "fail", joined],
        ["before-gate", "check", "pass", joined],
      ]);
      expect(lines.filter((line) => line.includes(gateJoined))).toEqual([
        expect.stringMatching(/\bpass\b/),
      ]);
    },
  );
});
