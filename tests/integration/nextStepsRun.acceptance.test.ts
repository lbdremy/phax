// What `phax run` and `phax resume` answer as next steps when a run pauses, stops for review or
// reaches review, through the CLI run from source. Each test makes its run with `phax run --plan`
// in its own temporary git repository, state root and phax home, with a fake `claude` and a `gh`
// that always fails. Every plan is made up. The plan's title is `Foo`, so the run is `foo`.
//
// A stop's reset step is the review-stop's reset argv followed by `--yes` (q-stopped-reset,
// file-wins).
import { chmodSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Schema } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import {
  type BoundedExit,
  boundedSpawn,
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  cliArgs,
} from "../helpers/boundedSpawn.js";
import { type FakeProviderCli, makeFakeProviderCli } from "../helpers/fakeProviderCli.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome, phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { removeTempDir } from "../helpers/tempGit.js";
import {
  createPreflightRepo,
  type Fixture,
  type PreflightRepo,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";

const SESSION = "7d3e9b10-aaaa-4bbb-8ccc-0123456789ab";
const OPERATOR_MARK = "A person must agree first.";
const RESUME = ["phax", "resume", "foo", "--yes"];
const SKIP_ACCEPTANCE = [...RESUME, "--skip-acceptance"];
const PUBLISH_PR = ["phax", "publish-pr", "foo"];

// ── The world ──────────────────────────────────────────────────────────────

let restoreGit: (() => void) | undefined;
let restoreHome: (() => void) | undefined;
let cliRoot: string;
let cli: FakeProviderCli;
let repos: PreflightRepo[] = [];

beforeEach(() => {
  restoreGit = isolateGit();
  restoreHome = isolatePhaxHome().restore;
  cliRoot = realpathSync(mkdtempSync(join(tmpdir(), "phax-next-steps-run-cli-")));
  cli = makeFakeProviderCli(cliRoot);
  // No test reaches GitHub: a `gh` found first on PATH finds no pull request.
  const gh = join(cli.binDir, "gh");
  writeFileSync(gh, `#!${process.execPath}\nprocess.exitCode = 1;\n`);
  chmodSync(gh, 0o755);
});

afterEach(() => {
  for (const repo of repos) removePreflightRepo(repo);
  repos = [];
  removeTempDir(cliRoot);
  restoreHome?.();
  restoreGit?.();
});

/** Runs `phax` with the test's own phax home and the fake providers on PATH. */
function runPhax(repo: string, args: readonly string[]): BoundedExit {
  const own = phaxHomeEnv();
  return boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
    boundMs: CLI_BOUND_MS,
    cwd: repo,
    env: { ...own, ...cli.env, HOME: own["HOME"] },
  });
}

interface ProjectOptions {
  /** The one configured gate step; `true` passes. */
  readonly gate?: string;
  /** An acceptance provider that finds fault with every phase it judges. */
  readonly acceptance?: boolean;
}

const ACCEPTANCE_PROVIDER = `process.stdin.resume();
process.stdin.on("end", () => {
  console.log(JSON.stringify({
    $schema: ${JSON.stringify(currentSchemaUrl("gate-report"))},
    outcome: "checked",
    findings: [{
      id: "oracle-marker tests/step.test.ts",
      rule: "a passed test keeps no marker",
      location: { file: "tests/step.test.ts", lines: [1, 1] },
      message: "the test is still marked",
      related: [],
      guide: null,
    }],
    review: [],
  }));
});
`;

/** A committed repository holding phax.json and the plan `Foo` at plan.md. */
function newProject(plan: Fixture["plan"] = {}, options: ProjectOptions = {}): PreflightRepo {
  const phaxJson = {
    $schema: currentSchemaUrl("phax-config"),
    name: "acme",
    beforeGate: [],
    gateProfiles: {
      standard: {
        protectedPaths: [],
        beforeGate: [],
        steps: [{ command: options.gate ?? "true", surface: "local", firing: "every-phase" }],
      },
    },
    publish: { auto: false },
    review: { compliance: { enabled: false } },
    ...(options.acceptance === true
      ? { acceptance: { command: "node scripts/acceptance.mjs" } }
      : {}),
  };
  const repo = createPreflightRepo({
    plan,
    files: {
      "phax.json": `${JSON.stringify(phaxJson, null, 2)}\n`,
      ".gitignore": ".phax-context/\n",
      "scripts/acceptance.mjs": ACCEPTANCE_PROVIDER,
    },
  });
  repos.push(repo);
  return repo;
}

// ── The fake provider ──────────────────────────────────────────────────────

/** The turn that writes the first phase's planned file. */
const PHASE_TURN = {
  sessionId: SESSION,
  finalText: "",
  writeFile: { path: "src/step-01.ts", content: "export const step = 1;\n" },
};

/** The handoff turn: the Markdown handoff the fake fills phax's draft from. */
const HANDOFF_TURN = {
  sessionId: SESSION,
  finalText: "",
  writeFile: {
    path: ".phax-context/phase-handoff.md",
    content: "- phase-01 delivered its step.\n",
  },
};

const NETWORK_OUTAGE = {
  sessionId: SESSION,
  finalText: "",
  errorResult: {
    subtype: "error_during_execution",
    text: "API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)",
  },
};

/** One script per invocation from now on. The fake counts the test's invocations, so a second run
 *  in a test skips those the first one already made. */
function playFromNow(...scripts: Parameters<FakeProviderCli["setScript"]>[0][]): void {
  const [first] = scripts;
  if (first === undefined) throw new Error("no script to play");
  const made = cli.invocations().map(() => first);
  cli.setScripts([...made, ...scripts]);
}

// ── The runs ───────────────────────────────────────────────────────────────

interface Run {
  readonly project: PreflightRepo;
  readonly call: BoundedExit;
}

const startRun = (project: PreflightRepo, ...flags: readonly string[]): Run => ({
  project,
  call: runPhax(project.repo, ["run", "--plan", "plan.md", ...flags]),
});

const resume = (run: Run, ...flags: readonly string[]): BoundedExit =>
  runPhax(run.project.repo, ["resume", "foo", "--yes", ...flags]);

/** A run paused because its phase's provider session lost the network. */
function networkPausedRun(): Run {
  cli.setScript(NETWORK_OUTAGE);
  const run = startRun(newProject(), "--json");
  expect(run.call.status, run.call.stderr).toBe(14);
  return run;
}

/** A run paused because the acceptance step failed after every fix attempt. */
function acceptancePausedRun(): Run {
  cli.setScript(PHASE_TURN);
  const plan = {
    phases: [
      {
        headerLines: [
          "**Acceptance phase:** passed by phase-02",
          "**Acceptance test files:** `tests/step.test.ts`",
        ],
        plannedFilesToCreate: ["src/step-01.ts", "tests/step.test.ts"],
      },
      {},
    ],
  };
  const run = startRun(newProject(plan, { acceptance: true }), "--json");
  expect(run.call.status, run.call.stderr).toBe(4);
  return run;
}

/** A run paused on a rate limit: the answer of this pause names no phase. */
function limitPausedRun(): Run {
  cli.setScript({ sessionId: SESSION, finalText: "", rateLimit: true });
  const run = startRun(newProject(), "--json");
  expect(run.call.status, run.call.stderr).toBe(8);
  return run;
}

/** `phax run` of a plan whose second phase is declared interactive: the run stops there. */
function stoppedRun(...flags: readonly string[]): Run {
  // The last script is the stop's read-only first turn.
  playFromNow(PHASE_TURN, HANDOFF_TURN, { sessionId: SESSION, finalText: "Nothing to add." });
  const plan = {
    phases: [{}, { headerLines: ["**Mode:** interactive"], plannedFilesToCreate: [] }, {}],
  };
  const run = startRun(newProject(plan), ...flags);
  expect(run.call.status, run.call.stderr).toBe(13);
  return run;
}

/** `phax run` of a one-phase plan that reaches review, with no pull request. */
function reviewRun(...flags: readonly string[]): Run {
  playFromNow(PHASE_TURN, HANDOFF_TURN);
  const run = startRun(newProject(), ...flags);
  expect(run.call.status, run.call.stderr).toBe(0);
  return run;
}

// ── Reading what phax wrote ────────────────────────────────────────────────

const isRecord = Schema.is(Schema.Record(Schema.String, Schema.Unknown));

function recordOf(value: unknown, what: string): Readonly<Record<string, unknown>> {
  if (!isRecord(value)) throw new Error(`expected ${what} to be an object`);
  return value;
}

function arrayOf(value: unknown, what: string): ReadonlyArray<unknown> {
  if (!Array.isArray(value)) throw new Error(`expected ${what} to be an array`);
  return value;
}

/** The outcome of the answer on stdout, of the kind the test expects. */
function outcomeOf(call: BoundedExit, kind: string): Readonly<Record<string, unknown>> {
  const answer = recordOf(JSON.parse(call.stdout) as unknown, "the answer");
  const outcome = recordOf(answer["outcome"], "the outcome");
  if (outcome["kind"] !== kind) throw new Error(`expected a ${kind} outcome:\n${call.stdout}`);
  return outcome;
}

interface Step {
  readonly argv: ReadonlyArray<string> | null;
  readonly why: string;
  readonly approval: string;
}

/** The entries of `next` that read as steps; none when there is no `next`. */
function stepsOf(next: unknown): ReadonlyArray<Step> {
  if (!Array.isArray(next)) return [];
  return next.filter(isRecord).flatMap((step): Step[] => {
    const { argv, why, approval } = step;
    if (typeof why !== "string" || typeof approval !== "string") return [];
    if (argv === null) return [{ argv, why, approval }];
    if (!Array.isArray(argv) || !argv.every((word) => typeof word === "string")) return [];
    return [{ argv, why, approval }];
  });
}

const sameWords = (argv: unknown, words: ReadonlyArray<string>): boolean =>
  JSON.stringify(argv) === JSON.stringify(words);

/** An argv as one shell line: a word with a space in single quotes, every other word bare. */
function shellLine(argv: ReadonlyArray<string>): string {
  return argv.map((word) => (word.includes(" ") ? `'${word}'` : word)).join(" ");
}

/** A line of a text without its indent, its bullet or label, and the backticks around it. */
const bareLine = (line: string): string =>
  line
    .trim()
    .replace(/^(?:help: |or: |• |\$ )/, "")
    .replace(/^`(.*)`$/, "$1");

/**
 * Holds a text to the steps of the same state under `--json`: every step in order, with its why
 * and its command shell-quoted on a line of its own, the mark on the operator's steps alone, and no
 * `phax` command named as a next step that the steps do not carry.
 */
function expectTextOf(situation: string, text: string, steps: ReadonlyArray<Step>): void {
  expect.soft(steps.length, `${situation}: --json carries steps`).toBeGreaterThan(0);
  const lines = text.split("\n").map(bareLine);

  const whyAt: number[] = [];
  let fromText = 0;
  let fromLine = 0;
  for (const step of steps) {
    const at = text.indexOf(step.why, fromText);
    expect.soft(at, `${situation}: the why "${step.why}", in order, in\n${text}`).not.toBe(-1);
    if (at !== -1) {
      whyAt.push(at);
      fromText = at + step.why.length;
    }
    if (step.argv !== null) {
      const command = shellLine(step.argv);
      const line = lines.indexOf(command, fromLine);
      expect.soft(line, `${situation}: \`${command}\`, in order, in\n${text}`).not.toBe(-1);
      if (line !== -1) fromLine = line + 1;
    }
  }

  // What follows a step's why, up to the next step's, holds the mark exactly for an operator step.
  if (whyAt.length === steps.length) {
    for (const [i, step] of steps.entries()) {
      const said = text.slice(whyAt[i], whyAt[i + 1] ?? text.length);
      expect
        .soft(said.includes(OPERATOR_MARK), `${situation}: the mark of "${step.why}" in\n${text}`)
        .toBe(step.approval === "operator");
    }
  }
  expect
    .soft(text.split(OPERATOR_MARK).length - 1, `${situation}: marks in\n${text}`)
    .toBe(steps.filter((step) => step.approval === "operator").length);

  const named = [
    ...[...text.matchAll(/`(phax [^`]*)`/g)].map((match) => match[1] ?? ""),
    ...lines.filter((line) => line.startsWith("phax ")),
  ];
  const commands = steps.map((step) => (step.argv === null ? step.why : shellLine(step.argv)));
  for (const command of named) {
    expect
      .soft(
        commands.some((carried) => carried === command || carried.includes(`\`${command}\``)),
        `${situation}: \`${command}\` is a step of next`,
      )
      .toBe(true);
  }
}

/** Everything a call without `--json` wrote for a person. */
const textOf = (call: BoundedExit): string => `${call.stdout}\n${call.stderr}`;

/** The text of a run in one repository, read with another's paths in place of its own. */
const textIn = (run: Run, other: Run): string =>
  textOf(run.call)
    .replaceAll(run.project.repo, other.project.repo)
    .replaceAll(run.project.stateRoot, other.project.stateRoot);

// ── The tests ──────────────────────────────────────────────────────────────

describe("the next steps of a paused, stopped or reviewed run", { timeout: 180_000 }, () => {
  it.fails("a network pause carries the plain resume first and drops resumeCommand", () => {
    const run = networkPausedRun();

    const paused = outcomeOf(resume(run, "--json"), "paused");

    expect(paused["reason"]).toBe("network");
    expect.soft(paused).not.toHaveProperty("resumeCommand");
    expect(stepsOf(paused["next"])[0]?.argv).toStrictEqual(RESUME);
  });

  it.fails("an acceptance pause lists the plain resume first and only marks the skip", () => {
    const run = acceptancePausedRun();

    const paused = outcomeOf(resume(run, "--json"), "paused");

    expect(paused["reason"]).toBe("gates-exhausted");
    const next = arrayOf(paused["next"], "next");
    for (const step of next) {
      expect
        .soft(Object.keys(recordOf(step, "a step")).toSorted())
        .toStrictEqual(["approval", "argv", "why"]);
    }
    const steps = stepsOf(next);
    expect(steps).toHaveLength(next.length);
    expect(steps[0]).toStrictEqual({ argv: RESUME, why: expect.any(String), approval: "none" });
    const skip = steps.findIndex((step) => sameWords(step.argv, SKIP_ACCEPTANCE));
    expect(skip).toBeGreaterThan(0);
    expect(steps[skip]?.approval).toBe("operator");
  });

  it.fails("the text of an acceptance pause gives the same steps and marks only the skip", () => {
    const run = acceptancePausedRun();
    const steps = stepsOf(outcomeOf(resume(run, "--json"), "paused")["next"]);

    const printed = resume(run);

    expect(printed.status, printed.stderr).toBe(4);
    expectTextOf("acceptance pause", textOf(printed), steps);
    const marked = steps.filter((step) => step.approval === "operator").map((step) => step.argv);
    expect(marked).toStrictEqual([SKIP_ACCEPTANCE]);
  });

  it.fails("a pause that names no phase puts no placeholder in an argv", () => {
    const run = limitPausedRun();

    const paused = outcomeOf(resume(run, "--json"), "paused");

    expect(paused["reason"]).toBe("limit");
    const next = arrayOf(paused["next"], "next");
    const steps = stepsOf(next);
    expect(steps).toHaveLength(next.length);
    expect(steps.flatMap((step) => step.argv ?? []).filter((word) => /<[^>]*>/.test(word))).toEqual(
      [],
    );

    // The step that opens the phase: filled with the phase the answer knows, or, when it knows
    // none, a null argv whose why names the phase as the missing value.
    const phase = paused["phase"];
    const enterPhase = steps.find((step) =>
      step.argv === null ? step.why.includes("phax enter-phase ") : step.argv[1] === "enter-phase",
    );
    expect(enterPhase).toStrictEqual(
      typeof phase === "string"
        ? { argv: ["phax", "enter-phase", "foo", phase], why: expect.any(String), approval: "none" }
        : {
            argv: null,
            why: expect.stringMatching(/phax enter-phase foo <phase(?:[ -]id)?>`: the phase/),
            approval: "none",
          },
    );
  });

  it.fails("a stop carries the review-stop's close, enter-phase and reset commands", () => {
    const run = stoppedRun("--json");

    const stopped = outcomeOf(run.call, "stopped");

    const report = recordOf(stopped["report"], "the stop report");
    const path = report["reviewStopPath"];
    if (typeof path !== "string") throw new Error("the report names no review-stop.json");
    const reviewStop = recordOf(JSON.parse(readFileSync(path, "utf8")) as unknown, "review-stop");
    const commands = recordOf(reviewStop["commands"], "commands");
    const argvOf = (name: string): ReadonlyArray<unknown> =>
      arrayOf(recordOf(commands[name], name)["argv"], `${name}.argv`);

    expect(stopped["next"]).toStrictEqual([
      { argv: argvOf("close"), why: expect.any(String), approval: "operator" },
      { argv: argvOf("enterPhase"), why: expect.any(String), approval: "none" },
      { argv: [...argvOf("reset"), "--yes"], why: expect.any(String), approval: "operator" },
    ]);
  });

  it.fails("a run in review with no pull request suggests publish-pr to the operator", () => {
    const run = reviewRun("--json");

    const reviewed = outcomeOf(run.call, "review_open");

    expect(reviewed["pullRequest"]).toBeNull();
    expect(stepsOf(reviewed["next"])).toContainEqual({
      argv: PUBLISH_PR,
      why: expect.any(String),
      approval: "operator",
    });
  });

  it.fails("resume-instructions.md runs the same phax commands as next, in order", () => {
    cli.setScript(PHASE_TURN);
    const run = startRun(newProject({}, { gate: "false" }), "--json");
    expect(run.call.status, run.call.stderr).toBe(4);

    const paused = outcomeOf(run.call, "paused");

    expect(paused["reason"]).toBe("gates-exhausted");
    const path = paused["resumeInstructions"];
    if (typeof path !== "string") throw new Error("the pause names no resume-instructions.md");
    const inBash = [...readFileSync(path, "utf8").matchAll(/```bash\n([\s\S]*?)```/g)]
      .flatMap((block) => (block[1] ?? "").split("\n"))
      .map((line) => line.trim())
      .filter((line) => line.startsWith("phax "));
    expect(inBash.length).toBeGreaterThan(0);
    expect(inBash).toStrictEqual(
      stepsOf(paused["next"]).flatMap((step) => (step.argv === null ? [] : [shellLine(step.argv)])),
    );
  });

  it.fails("the resume contract lists next on the pauses, stops and review outcomes", () => {
    const contract = runPhax(newProject().repo, ["resume", "--json-schema"]);

    expect(contract.status, contract.stderr).toBe(0);
    const entry = recordOf(JSON.parse(contract.stdout) as unknown, "the contract");
    const output = recordOf(entry["output"], "output");
    const outcome = recordOf(recordOf(output["properties"], "properties")["outcome"], "outcome");
    const variants = arrayOf(outcome["anyOf"], "outcome.anyOf").map((variant) =>
      recordOf(variant, "a variant"),
    );
    for (const kind of ["paused", "stopped", "review_open"]) {
      const variant = variants.find((candidate) => {
        const tag = recordOf(recordOf(candidate["properties"], "properties")["kind"], "kind");
        return arrayOf(tag["enum"], "kind.enum").includes(kind);
      });
      if (variant === undefined) throw new Error(`the contract has no ${kind} outcome`);
      expect
        .soft(Object.keys(recordOf(variant["properties"], "properties")), kind)
        .toContain("next");
      expect.soft(variant["required"], kind).toContain("next");
    }
    expect(JSON.stringify(output)).not.toContain("resumeCommand");
  });

  it.fails("the text of a network pause, a stop and a run in review names the steps of next", () => {
    const paused = networkPausedRun();
    const pauseSteps = stepsOf(outcomeOf(resume(paused, "--json"), "paused")["next"]);
    const printedPause = resume(paused);
    expect(printedPause.status, printedPause.stderr).toBe(14);
    expectTextOf("network pause", textOf(printedPause), pauseSteps);

    // A stop and a run in review happen once, so each form gets a run of its own.
    const stoppedJson = stoppedRun("--json");
    const stoppedText = stoppedRun();
    expectTextOf(
      "stop",
      textIn(stoppedText, stoppedJson),
      stepsOf(outcomeOf(stoppedJson.call, "stopped")["next"]),
    );

    const reviewJson = reviewRun("--json");
    const reviewText = reviewRun();
    expectTextOf(
      "run in review",
      textIn(reviewText, reviewJson),
      stepsOf(outcomeOf(reviewJson.call, "review_open")["next"]),
    );
  });
});
