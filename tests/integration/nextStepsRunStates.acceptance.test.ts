// One owner per run state: `phax session-info` answers the same next steps as `phax resume` does
// for the same paused run, through the CLI run from source. Each test makes its run with
// `phax run --plan` in its own temporary git repository, state root and phax home, with a fake
// `claude` that loses the network and a `gh` that always fails. Every plan is made up. The plan's
// title is `Foo`, so the run is `foo`.
import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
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
import { expectTextNamesSteps } from "../helpers/nextStepsText.js";
import { removeTempDir } from "../helpers/tempGit.js";
import {
  createPreflightRepo,
  type PreflightRepo,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";

const SESSION = "7d3e9b10-aaaa-4bbb-8ccc-0123456789ab";
const OPERATOR_MARK = "A person must agree first.";

// ── The world ──────────────────────────────────────────────────────────────

let restoreGit: (() => void) | undefined;
let restoreHome: (() => void) | undefined;
let cliRoot: string;
let cli: FakeProviderCli;
let repos: PreflightRepo[] = [];

beforeEach(() => {
  restoreGit = isolateGit();
  restoreHome = isolatePhaxHome().restore;
  cliRoot = realpathSync(mkdtempSync(join(tmpdir(), "phax-next-steps-run-states-cli-")));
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

/** A committed repository holding phax.json and the plan `Foo` at plan.md. */
function newProject(): PreflightRepo {
  const phaxJson = {
    $schema: currentSchemaUrl("phax-config"),
    name: "acme",
    beforeGate: [],
    gateProfiles: {
      standard: {
        protectedPaths: [],
        beforeGate: [],
        steps: [{ command: "true", surface: "local", firing: "every-phase" }],
      },
    },
    publish: { auto: false },
    review: { compliance: { enabled: false } },
  };
  const repo = createPreflightRepo({
    plan: {},
    files: {
      "phax.json": `${JSON.stringify(phaxJson, null, 2)}\n`,
      ".gitignore": ".phax-context/\n",
    },
  });
  repos.push(repo);
  return repo;
}

/**
 * The repository of a run paused because its phase's provider session lost the network, which is
 * still down: every later provider invocation fails the same way.
 */
function networkPausedRepo(): string {
  cli.setScript({
    sessionId: SESSION,
    finalText: "",
    errorResult: {
      subtype: "error_during_execution",
      text: "API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)",
    },
  });
  const { repo } = newProject();
  const started = runPhax(repo, ["run", "--plan", "plan.md", "--json"]);
  expect(started.status, started.stderr).toBe(14);
  return repo;
}

// ── Reading what phax wrote ────────────────────────────────────────────────

const isRecord = Schema.is(Schema.Record(Schema.String, Schema.Unknown));

function recordOf(value: unknown, what: string): Readonly<Record<string, unknown>> {
  if (!isRecord(value)) throw new Error(`expected ${what} to be an object`);
  return value;
}

/** The `next` of the paused outcome `phax resume --json` answers while the network is still down. */
function pausedNextOfResume(repo: string): unknown {
  const call = runPhax(repo, ["resume", "foo", "--yes", "--json"]);
  expect(call.status, call.stderr).toBe(14);
  const answer = recordOf(JSON.parse(call.stdout) as unknown, "the answer of resume");
  const outcome = recordOf(answer["outcome"], "the outcome of resume");
  expect(outcome["kind"], call.stdout).toBe("paused");
  expect(outcome["reason"], call.stdout).toBe("network");
  return outcome["next"];
}

/** The `next` that `phax session-info --json` answers for the run; undefined when it has none. */
function nextOfSessionInfo(repo: string): unknown {
  const call = runPhax(repo, ["session-info", "foo", "--json"]);
  expect(call.status, call.stderr).toBe(0);
  return recordOf(JSON.parse(call.stdout) as unknown, "the answer of session-info")["next"];
}

interface Step {
  readonly argv: ReadonlyArray<string> | null;
  readonly why: string;
  readonly approval: string;
}

/** `next` as a non-empty list of steps, each with exactly the three keys of a step. */
function stepsOf(next: unknown, whose: string): ReadonlyArray<Step> {
  expect(next, `${whose} carries next`).toEqual(expect.any(Array));
  if (!Array.isArray(next)) throw new Error(`expected the next of ${whose} to be an array`);
  expect(next.length, `${whose} carries steps`).toBeGreaterThan(0);
  return next.map((value: unknown): Step => {
    const step = recordOf(value, `a step of ${whose}`);
    expect(Object.keys(step).toSorted(), `the keys of a step of ${whose}`).toStrictEqual([
      "approval",
      "argv",
      "why",
    ]);
    const { argv, why, approval } = step;
    if (typeof why !== "string") throw new Error(`a step of ${whose} has no why`);
    if (typeof approval !== "string") throw new Error(`a step of ${whose} has no approval`);
    if (argv === null) return { argv, why, approval };
    if (!Array.isArray(argv) || !argv.every((word) => typeof word === "string")) {
      throw new Error(`a step of ${whose} has an argv that is no list of words`);
    }
    return { argv, why, approval };
  });
}

// ── The tests ──────────────────────────────────────────────────────────────

describe("the next steps of one run state, asked of two commands", { timeout: 180_000 }, () => {
  it.fails("session-info answers the same next as resume's paused outcome on a network pause", () => {
    const repo = networkPausedRepo();
    const paused = stepsOf(pausedNextOfResume(repo), "the paused outcome of resume");

    const next = nextOfSessionInfo(repo);

    expect(stepsOf(next, "the answer of session-info")).toStrictEqual(paused);
  });

  it.fails("the text of session-info names exactly the steps of its --json next", () => {
    const repo = networkPausedRepo();
    const steps = stepsOf(nextOfSessionInfo(repo), "the answer of session-info");
    expect(steps.map((step) => step.approval)).toStrictEqual(steps.map(() => "none"));

    const printed = runPhax(repo, ["session-info", "foo"]);

    expect(printed.status, printed.stderr).toBe(0);
    const text = `${printed.stdout}\n${printed.stderr}`;
    expectTextNamesSteps(text, steps);
    expect(text).not.toContain(OPERATOR_MARK);
  });
});
