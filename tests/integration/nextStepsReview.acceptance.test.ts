// What `phax review-code --headless`, the code review at a run's end and `phax finding fix` answer
// as next steps, through the CLI run from source. Each test makes its run with `phax run --plan`
// in its own temporary git repository, state root and phax home, with fake `claude` and `codex`
// executables and a made-up `gh`. A run with an open pull request is one `publish.auto` published
// into a bare `origin`, so its publication.json is the one phax wrote. Every plan and finding is
// made up. The plan's title is `Foo`, so the run is `foo`.
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Schema } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_PROVIDER_CONFIG } from "../../src/domain/routing/defaults.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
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
import { messageLines } from "../helpers/messageLines.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import {
  createPreflightRepo,
  git,
  type PreflightRepo,
  removePreflightRepo,
  writeFixtureFile,
} from "./helpers/preflightRepo.js";

const SESSION = "7d3e9b10-aaaa-4bbb-8ccc-0123456789ab";
const PULL_REQUEST = "https://github.com/owner/repo/pull/1";
const PHASE_FILE = "src/step-01.ts";
const PUBLISH_PR = ["phax", "publish-pr", "foo"];
const FINDING_LIST = ["phax", "finding", "list", "foo"];
const REVIEW_SESSION = ["phax", "review-code", "foo"];
const OPERATOR_MARK = "A person must agree first.";

/** The command a finding step's why gives for a finding of the run. */
const fixCommand = (id: string): string => `phax finding fix foo ${id} --by <who> -- <paths>`;

// ── The world ──────────────────────────────────────────────────────────────

let restoreGit: (() => void) | undefined;
let restoreHome: (() => void) | undefined;
let cliRoot: string;
let cli: FakeProviderCli;
let repos: PreflightRepo[] = [];
let remotes: string[] = [];

/** A GitHub that has no pull request for any branch, opens one on request and keeps it open. */
const FAKE_GH = `
const args = process.argv.slice(2);
const [group, verb] = args;
const say = (text) => process.stdout.write(text + "\\n");
if (group === "--version" || group === "auth") process.exitCode = 0;
else if (group === "repo" && verb === "view") {
  if (args.includes("visibility")) say("PRIVATE");
  else if (args.includes("defaultBranchRef")) say("main");
  else if (args.includes("url")) say(JSON.stringify({ url: "https://github.com/owner/repo" }));
} else if (group === "pr" && verb === "list") say("[]");
else if (group === "pr" && verb === "create") say(${JSON.stringify(PULL_REQUEST)});
else if (group === "pr" && verb === "view") say(JSON.stringify({ state: "OPEN" }));
else if (group === "pr" && verb === "comment") say(args[2] + "#issuecomment-1");
else process.exitCode = 1;
`;

beforeEach(() => {
  restoreGit = isolateGit();
  restoreHome = isolatePhaxHome().restore;
  cliRoot = realpathSync(mkdtempSync(join(tmpdir(), "phax-next-steps-review-cli-")));
  cli = makeFakeProviderCli(cliRoot);
  const gh = join(cli.binDir, "gh");
  writeFileSync(gh, `#!${process.execPath}\n${FAKE_GH}`);
  chmodSync(gh, 0o755);
});

afterEach(() => {
  for (const repo of repos) removePreflightRepo(repo);
  for (const remote of remotes) removeTempDir(remote);
  repos = [];
  remotes = [];
  removeTempDir(cliRoot);
  restoreHome?.();
  restoreGit?.();
});

/** Runs `phax` with the test's own phax home and the fake executables on PATH. */
function runPhax(repo: string, args: readonly string[]): BoundedExit {
  const own = phaxHomeEnv();
  return boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
    boundMs: CLI_BOUND_MS,
    cwd: repo,
    env: { ...own, ...cli.env, HOME: own["HOME"] },
  });
}

interface ProjectOptions {
  /** `publish.auto` with a bare `origin`: the run reaching review opens a pull request. */
  readonly pullRequest?: boolean;
  /** `review.code.enabled`: the run reviews its code at its end. */
  readonly endReview?: boolean;
}

/** A committed repository holding phax.json, records on, and the one-phase plan `Foo`. */
function newProject(options: ProjectOptions = {}): PreflightRepo {
  const phaxJson = {
    $schema: currentSchemaUrl("phax-config"),
    name: "acme",
    records: { transcript: false, destination: { kind: "in-repo" }, autoPush: false },
    beforeGate: [],
    gateProfiles: {
      standard: {
        protectedPaths: [],
        beforeGate: [],
        steps: [{ command: "true", surface: "local", firing: "every-phase" }],
      },
    },
    publish: { auto: options.pullRequest === true },
    review: {
      compliance: { enabled: false },
      code: { enabled: options.endReview === true },
    },
  };
  const repo = createPreflightRepo({
    files: {
      "phax.json": `${JSON.stringify(phaxJson, null, 2)}\n`,
      ".gitignore": ".phax-context/\n",
    },
  });
  repos.push(repo);
  if (options.pullRequest === true) {
    const remote = realpathSync(mkdtempSync(join(tmpdir(), "phax-next-steps-review-remote-")));
    remotes.push(remote);
    git(["init", "-q", "--bare", "-b", "main"], remote);
    disableGitAutoMaintenance(remote);
    git(["remote", "add", "origin", remote], repo.repo);
    git(["push", "-q", "origin", "main"], repo.repo);
  }
  return repo;
}

// ── The fake providers ─────────────────────────────────────────────────────

/** The turn that writes the phase's planned file. */
const PHASE_TURN = {
  sessionId: SESSION,
  finalText: "",
  writeFile: { path: PHASE_FILE, content: "export const step = 1;\n" },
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

/** The reviewer's turn: a code-review answer of one finding per message, in order. */
const reviewTurn = (messages: readonly string[]) => ({
  sessionId: SESSION,
  finalText: JSON.stringify({
    $schema: schemaUrl("code-review-answer", CURRENT_STAMPS["code-review-answer"]),
    findings: messages.map((message) => ({
      severity: "bug",
      file: PHASE_FILE,
      line: 1,
      message,
      lens: "core",
      escape: "omission",
      criterion: null,
      suggestion: "Cover it with a test.",
    })),
  }),
});

const TWO_FINDINGS = ["The step is never read.", "The step is never tested."];
const ONE_FINDING = ["The step is never read."];

/** One script per invocation from now on. The fake counts the test's invocations, so a second run
 *  in a test skips those the first one already made. */
function playFromNow(...scripts: Parameters<FakeProviderCli["setScript"]>[0][]): void {
  const [first] = scripts;
  if (first === undefined) throw new Error("no script to play");
  const made = cli.invocations().map(() => first);
  cli.setScripts([...made, ...scripts]);
}

/** Lets the review run on Codex, which is off in the built-in catalog. */
function enableCodex(): void {
  const home = phaxHomeEnv()["HOME"];
  if (home === undefined) throw new Error("no phax home");
  const codex = DEFAULT_PROVIDER_CONFIG.providers["codex-cli"];
  if (codex === undefined) throw new Error("the built-in catalog has no codex-cli");
  mkdirSync(join(home, ".phax"), { recursive: true });
  writeFileSync(
    join(home, ".phax", "providers.json"),
    JSON.stringify({
      providers: {
        ...DEFAULT_PROVIDER_CONFIG.providers,
        "codex-cli": { ...codex, enabled: true, executable: cli.codexPath },
      },
    }),
  );
}

// ── The runs ───────────────────────────────────────────────────────────────

/** `phax run` of the plan `Foo`, which reaches review. */
function reviewOpenRun(project: PreflightRepo, ...flags: readonly string[]): BoundedExit {
  const call = runPhax(project.repo, ["run", "--plan", "plan.md", ...flags]);
  expect(call.status, call.stderr).toBe(0);
  return call;
}

/** A run in review whose next provider invocation is a review reporting `messages`. */
function runAwaitingReview(
  messages: readonly string[],
  options: ProjectOptions = {},
): PreflightRepo {
  playFromNow(PHASE_TURN, HANDOFF_TURN, reviewTurn(messages));
  const project = newProject(options);
  const run = reviewOpenRun(project, "--json");
  const outcome = outcomeOf(run, "review_open");
  if ((outcome["pullRequest"] !== null) !== (options.pullRequest === true)) {
    throw new Error(`unexpected pull request of the run:\n${run.stdout}\n${run.stderr}`);
  }
  return project;
}

const reviewHeadless = (project: PreflightRepo, ...flags: readonly string[]): BoundedExit =>
  runPhax(project.repo, ["review-code", "foo", "--headless", ...flags]);

/** A run in review whose findings `messages` a headless code review recorded. */
function reviewedRun(messages: readonly string[], options: ProjectOptions = {}): PreflightRepo {
  const project = runAwaitingReview(messages, options);
  const review = reviewHeadless(project, "--json");
  expect(review.status, review.stderr).toBe(0);
  return project;
}

/** The run's final worktree. */
function worktreeOf(project: PreflightRepo): string {
  const entry = git(["worktree", "list", "--porcelain"], project.repo)
    .split("\n\n")
    .find((block) => /^branch refs\/heads\/.*foo--phase-01$/m.test(block));
  const path = /^worktree (.+)$/m.exec(entry ?? "")?.[1];
  if (path === undefined) throw new Error("the run has no final worktree");
  return path;
}

/** A commit made with git, without fix trailers, in `root`; its full sha. */
function commitByHand(root: string, path: string, content: string): string {
  writeFixtureFile(root, path, content);
  git(["add", "--", path], root);
  git(["commit", "-q", "-m", "fix: by hand"], root);
  return git(["rev-parse", "HEAD"], root).trim();
}

const fixByCommit = (
  project: PreflightRepo,
  sha: string,
  ...flags: readonly string[]
): BoundedExit =>
  runPhax(project.repo, [
    "finding",
    "fix",
    "foo",
    "F1",
    "--commit",
    sha,
    "--by",
    "operator",
    ...flags,
  ]);

/** `finding fix F1` committing a change of the phase's file in the run's worktree. */
function fixByPath(project: PreflightRepo): BoundedExit {
  writeFixtureFile(worktreeOf(project), PHASE_FILE, "export const step = 2;\n");
  const call = runPhax(project.repo, [
    "finding",
    "fix",
    "foo",
    "F1",
    "--by",
    "operator",
    "--json",
    "--",
    PHASE_FILE,
  ]);
  expect(call.status, call.stderr).toBe(0);
  return call;
}

/** The texts of the note lines a call wrote under `--json`. */
function notesOf(call: BoundedExit): ReadonlyArray<string> {
  return messageLines(call.stderr).flatMap((line) =>
    line["kind"] === "note" && typeof line["text"] === "string" ? [line["text"]] : [],
  );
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

/** The one answer on stdout. */
const answerOf = (call: BoundedExit): Readonly<Record<string, unknown>> =>
  recordOf(JSON.parse(call.stdout) as unknown, "the answer");

/** The outcome of the answer on stdout, of the kind the test expects. */
function outcomeOf(call: BoundedExit, kind: string): Readonly<Record<string, unknown>> {
  const outcome = recordOf(answerOf(call)["outcome"], "the outcome");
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

/** The steps of an answer's `next`, which holds nothing but steps. */
function nextOf(answer: Readonly<Record<string, unknown>>): ReadonlyArray<Step> {
  const next = answer["next"];
  expect(next, "the answer's next").toBeInstanceOf(Array);
  const steps = stepsOf(next);
  expect(steps).toHaveLength(arrayOf(next, "next").length);
  return steps;
}

/** Holds a step to the finding step of the finding `id`. */
function expectFindingStep(step: Step | undefined, id: string): void {
  expect.soft(step?.argv, `the finding step of ${id} has no argv`).toBeNull();
  expect.soft(step?.approval).toBe("none");
  const why = step?.why ?? "";
  expect.soft(why).toContain(`\`${fixCommand(id)}\``);
  // What follows the command names the two values phax does not know.
  const missing = why.slice(why.indexOf(fixCommand(id)) + fixCommand(id).length);
  expect.soft(missing, `the missing values of ${id}`).toMatch(/who/i);
  expect.soft(missing, `the missing values of ${id}`).toMatch(/paths/i);
}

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

  let fromText = 0;
  let fromLine = 0;
  for (const step of steps) {
    const at = text.indexOf(step.why, fromText);
    expect.soft(at, `${situation}: the why "${step.why}", in order, in\n${text}`).not.toBe(-1);
    if (at !== -1) fromText = at + step.why.length;
    if (step.argv !== null) {
      const command = shellLine(step.argv);
      const line = lines.indexOf(command, fromLine);
      expect.soft(line, `${situation}: \`${command}\`, in order, in\n${text}`).not.toBe(-1);
      if (line !== -1) fromLine = line + 1;
    }
  }
  expect
    .soft(text.split(OPERATOR_MARK).length - 1, `${situation}: marks in\n${text}`)
    .toBe(steps.filter((step) => step.approval === "operator").length);

  const named = [
    ...[...text.matchAll(/`(phax [^`]*)`/g)].map((match) => match[1] ?? ""),
    // A command on a line of its own, or after a colon or a dash of a sentence.
    ...[...text.matchAll(/(?:^|: |— )[ \t]*(phax [a-z][^`\n]*)$/gm)].map((match) => match[1] ?? ""),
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

/** The findings `finding list` reads for the run, with its run id. */
function findingList(project: PreflightRepo): {
  readonly runId: string;
  readonly fates: ReadonlyArray<readonly [unknown, unknown]>;
} {
  const call = runPhax(project.repo, ["finding", "list", "foo", "--json"]);
  expect(call.status, call.stderr).toBe(0);
  const listed = answerOf(call);
  const runId = recordOf(listed["run"], "run")["runId"];
  if (typeof runId !== "string") throw new Error("finding list names no run id");
  const fates = arrayOf(listed["findings"], "findings")
    .map((finding) => recordOf(finding, "a finding"))
    .map((finding) => [finding["id"], finding["fate"]] as const);
  return { runId, fates };
}

/** What differs between two runs of one state: its paths, its run id and what else it names. */
const ownValues = (project: PreflightRepo, ...more: readonly string[]): readonly string[] => [
  project.repo,
  project.stateRoot,
  findingList(project).runId,
  ...more,
];

/** The text of one run, read with another run's values in place of its own. */
const textIn = (text: string, own: readonly string[], other: readonly string[]): string =>
  own.reduce((said, value, i) => said.replaceAll(value, other[i] ?? value), text);

/** The names of the output a command publishes, per variant when it is a union. */
function outputVariants(
  repo: string,
  command: readonly string[],
): ReadonlyArray<Readonly<Record<string, unknown>>> {
  const call = runPhax(repo, [...command, "--json-schema"]);
  expect(call.status, call.stderr).toBe(0);
  const entry = recordOf(JSON.parse(call.stdout) as unknown, "the contract");
  const output = recordOf(entry["output"], "output");
  const variants = Array.isArray(output["anyOf"]) ? output["anyOf"] : [output];
  return variants.map((variant) => recordOf(variant, "a variant"));
}

const propertiesOf = (
  variant: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> => recordOf(variant["properties"], "properties");

// ── The tests ──────────────────────────────────────────────────────────────

describe("the next steps of code review findings and finding fix", { timeout: 180_000 }, () => {
  // ac-review-findings
  it.fails("a headless review names a finding step per finding, then the session step", () => {
    const project = runAwaitingReview(TWO_FINDINGS);

    const review = reviewHeadless(project, "--json");

    expect(review.status, review.stderr).toBe(0);
    const answer = answerOf(review);
    expect.soft(answer).not.toHaveProperty("fixHint");
    const steps = nextOf(answer);
    expect(steps).toHaveLength(3);
    expectFindingStep(steps[0], "F1");
    expectFindingStep(steps[1], "F2");
    expect(steps[2]?.argv).toStrictEqual(REVIEW_SESSION);
    expect(steps[2]?.approval).toBe("none");
  });

  // ac-review-session-closed
  it.fails("a session phax cannot reopen is a step with no argv that says why", () => {
    const project = runAwaitingReview(ONE_FINDING);
    enableCodex();

    // phax reopens no Codex session: `codeReviewFixHint` answers its adapter's `unsupported`.
    const review = reviewHeadless(project, "--model", "gpt-6-luna", "--effort", "medium", "--json");

    expect(review.status, review.stderr).toBe(0);
    expect(cli.invocations().at(-1)?.executable).toBe("codex");
    const steps = nextOf(answerOf(review));
    expect(steps).toHaveLength(2);
    expectFindingStep(steps[0], "F1");
    expect(steps[1]?.argv).toBeNull();
    expect(steps[1]?.approval).toBe("none");
    expect(steps[1]?.why).toMatch(/codex/i);
    expect(steps[1]?.why).toMatch(/does not support interactive resume/i);
  });

  // ac-review-empty
  it.fails("a review without findings answers next as the empty list", () => {
    const project = runAwaitingReview([]);

    const review = reviewHeadless(project, "--json");

    expect(review.status, review.stderr).toBe(0);
    const answer = answerOf(review);
    expect.soft(answer).not.toHaveProperty("fixHint");
    expect(answer["next"]).toStrictEqual([]);
  });

  // ac-review-open-findings
  it.fails("a run in review lists its end review's finding before publish-pr", () => {
    playFromNow(PHASE_TURN, HANDOFF_TURN, reviewTurn(ONE_FINDING));

    const run = reviewOpenRun(newProject({ endReview: true }), "--json");

    const reviewed = outcomeOf(run, "review_open");
    expect(reviewed["pullRequest"]).toBeNull();
    const [project] = repos;
    if (project === undefined) throw new Error("the test made no project");
    expect(findingList(project).fates).toStrictEqual([["F1", "open"]]);
    const steps = nextOf(reviewed);
    const publish = steps.findIndex(
      (step) => JSON.stringify(step.argv) === JSON.stringify(PUBLISH_PR),
    );
    expect(publish, "the publish-pr step").not.toBe(-1);
    const finding = steps.findIndex(
      (step) => step.argv === null && step.why.includes(fixCommand("F1")),
    );
    expect(finding, "the finding step of F1").not.toBe(-1);
    expect(finding).toBeLessThan(publish);
    expectFindingStep(steps[finding], "F1");
  });

  // ac-fix-commit-untrailered
  it.fails("recording a commit a rebase could lose warns, records and answers the step", () => {
    const project = reviewedRun(ONE_FINDING, { pullRequest: true });
    const sha = commitByHand(worktreeOf(project), PHASE_FILE, "export const step = 2;\n");

    const fixed = fixByCommit(project, sha, "--json");

    expect(fixed.status, fixed.stderr).toBe(0);
    const answer = answerOf(fixed);
    expect(recordOf(answer["pullRequest"], "pullRequest")["kind"]).toBe("posted");
    expect(findingList(project).fates).toStrictEqual([["F1", "fixed"]]);

    const warnings = notesOf(fixed).filter((text) => /rebase/i.test(text));
    expect.soft(warnings, "the missing-trailer warning").toHaveLength(1);
    const [warning = ""] = warnings;
    expect.soft(warning).toContain(sha.slice(0, 7));
    expect.soft(warning).toContain("F1");
    expect.soft(warning).toMatch(/lose|lost/i);

    const steps = nextOf(answer);
    expect(steps).toHaveLength(1);
    expect(steps[0]?.argv).toBeNull();
    expect(steps[0]?.approval).toBe("none");
    expect(steps[0]?.why).toContain("phax finding fix foo F1 --commit");
    expect(steps[0]?.why).toMatch(/\bsha\b/i);
  });

  // ac-fix-commit-phax-made
  it.fails("a commit phax made with its trailers suggests nothing once a pull request is open", () => {
    const project = reviewedRun(ONE_FINDING, { pullRequest: true });

    const fixed = fixByPath(project);

    expect(notesOf(fixed).filter((text) => /rebase|trailer/i.test(text))).toStrictEqual([]);
    expect(answerOf(fixed)["next"]).toStrictEqual([]);
  });

  // ac-fix-commit-open-findings
  it.fails("a fix that leaves a finding open suggests finding list", () => {
    const project = reviewedRun(TWO_FINDINGS);

    const fixed = fixByPath(project);

    const steps = nextOf(answerOf(fixed));
    expect(steps).toStrictEqual([
      { argv: FINDING_LIST, why: expect.any(String), approval: "none" },
    ]);
  });

  // ac-fix-commit-publish
  it.fails("the last fix of a run with no pull request suggests publish-pr to the operator", () => {
    const project = reviewedRun(ONE_FINDING);

    const fixed = fixByPath(project);

    const steps = nextOf(answerOf(fixed));
    expect(steps).toStrictEqual([
      { argv: PUBLISH_PR, why: expect.any(String), approval: "operator" },
    ]);
  });

  // ac-fix-commit-on-base
  it.fails("a commit already on the base branch is not warned about", () => {
    const project = reviewedRun(ONE_FINDING, { pullRequest: true });
    const sha = commitByHand(project.repo, "notes.md", "# Notes\n");

    const fixed = fixByCommit(project, sha, "--json");

    expect(fixed.status, fixed.stderr).toBe(0);
    expect(notesOf(fixed).filter((text) => /rebase|trailer/i.test(text))).toStrictEqual([]);
    expect(answerOf(fixed)["next"]).toStrictEqual([]);
  });

  // ac-contract
  it.fails("the review-code and finding fix contracts list next and no fixHint", () => {
    const { repo } = newProject();

    const review = outputVariants(repo, ["review-code"]);
    const headless = review.find((variant) => "findings" in propertiesOf(variant));
    if (headless === undefined) throw new Error("review-code has no headless outcome");
    expect.soft(Object.keys(propertiesOf(headless))).toContain("next");
    expect.soft(headless["required"]).toContain("next");
    expect.soft(JSON.stringify(review)).not.toContain("fixHint");

    const [fix] = outputVariants(repo, ["finding", "fix"]);
    if (fix === undefined) throw new Error("finding fix publishes no output");
    expect.soft(Object.keys(propertiesOf(fix))).toContain("next");
    expect.soft(fix["required"]).toContain("next");
  });

  // ac-text-same
  it.fails("the text of a review with findings and of a warned fix names the steps of next", () => {
    // A review numbers its findings and a fix records a fate once, so each form of each call
    // gets a run of its own.
    const reviewedJson = runAwaitingReview(TWO_FINDINGS);
    const reviewJson = reviewHeadless(reviewedJson, "--json");
    const reviewedText = runAwaitingReview(TWO_FINDINGS);
    const reviewText = reviewHeadless(reviewedText);
    expect(reviewText.status, reviewText.stderr).toBe(0);
    expectTextOf(
      "review with findings",
      textIn(textOf(reviewText), ownValues(reviewedText), ownValues(reviewedJson)),
      stepsOf(answerOf(reviewJson)["next"]),
    );

    const warnedFix = (...flags: readonly string[]) => {
      const project = reviewedRun(ONE_FINDING, { pullRequest: true });
      const sha = commitByHand(worktreeOf(project), PHASE_FILE, "export const step = 2;\n");
      const call = fixByCommit(project, sha, ...flags);
      expect(call.status, call.stderr).toBe(0);
      return { call, values: ownValues(project, sha, sha.slice(0, 7)) };
    };
    const fixedJson = warnedFix("--json");
    const fixedText = warnedFix();
    expect.soft(fixedText.call.stderr, "the missing-trailer warning").toMatch(/rebase/i);
    expectTextOf(
      "warned fix",
      textIn(textOf(fixedText.call), fixedText.values, fixedJson.values),
      stepsOf(answerOf(fixedJson.call)["next"]),
    );
  });
});
