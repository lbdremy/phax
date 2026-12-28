// What the artifact family answers as next steps, through the CLI run from source. Each test has
// its own temporary git repository, phax home and fake `claude`. Every spec, question, verdict and
// grant is made up.
//
// A verdict always comes from the operator: phax refuses `artifact decide --verdicts … --by
// machine:<grant>` before any session. So both ways to decide are the operator's (operator's
// decision of 2026-12-28, which corrects the spec's machine variant of decide), and
// ac-decide-approve, decide called by a machine grant, has no answer that could carry `next`.
// approve and reopen keep their machine variant.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Result, Schema } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serializeSidecar } from "../../src/domain/artifact/sidecar.js";
import { renderSpecBody } from "../../src/domain/authoring/renderSpec.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { decodeSpecDocumentFile } from "../../src/schemas/specDocument.js";
import {
  type BoundedExit,
  boundedOutput,
  boundedSpawn,
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  cliArgs,
  GIT_BOUND_MS,
} from "../helpers/boundedSpawn.js";
import { type FakeProviderCli, makeFakeProviderCli } from "../helpers/fakeProviderCli.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome, phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

const SPEC_PATH = "docs/specs/2611011200-garden-sync.md";
const VERDICTS_PATH = "verdicts.json";
const WRITER_SESSION = "7d3e9b10-aaaa-4bbb-8ccc-0123456789ab";
const OPERATOR_MARK = "A person must agree first.";

const QUESTION = {
  id: "q-cadence",
  question: "How often does the garden sync?",
  options: [
    { id: "hourly", label: "Every hour", abandons: "a quiet network" },
    { id: "daily", label: "Every day", abandons: "a fresh view" },
  ],
  recommendation: "daily",
  rationale: "A garden changes slowly, so a daily sync is enough.",
};

// Read from text: an acceptance criterion's `then` key is data, never awaited.
const CRITERION: unknown = JSON.parse(
  '{"id":"AC-1","name":"A changed bed is copied","given":"a garden with one bed","when":"the bed changes","then":"the second description shows the change","refs":["5.1"]}',
);

const SPEC_DOCUMENT = {
  $schema: currentSchemaUrl("spec-document"),
  kind: "spec",
  title: "Garden sync",
  ground: [{ path: "docs/ideas/garden-sync.md", note: "the idea this spec makes precise" }],
  context: "A garden is described in two places.",
  problem: "The two descriptions drift apart.",
  productGoal: {
    statement: "Keep the two descriptions alike.",
    guidingRule: "One description is the source.",
  },
  terminology: [{ term: "bed", definition: "one planted area" }],
  requirements: [
    {
      id: "5.1",
      title: "Sync",
      pattern: "event",
      statement: "WHEN a bed changes THE system SHALL copy it to the second description.",
    },
  ],
  surface: [
    {
      surface: "file: the second description",
      summary: "A reader finds every bed of the garden in it.",
      binding: "normative",
      before: null,
      after: "beds: [north, south]",
    },
  ],
  nonGoals: ["planning what to plant"],
  acceptanceCriteria: [CRITERION],
  openQuestions: [QUESTION],
  arbitratedQuestions: [],
  planningNote: { settled: [], open: [], constraints: [] },
  docsPage: { kind: "none", why: "there is nothing to document" },
};

/** The writer's answer to the verdicts file: the one open question, arbitrated as recommended. */
const WRITER_ANSWER = {
  ...SPEC_DOCUMENT,
  openQuestions: [],
  arbitratedQuestions: [
    {
      ...QUESTION,
      verdict: {
        kind: "decided",
        chosen: "daily",
        abandoned: ["hourly"],
        why: "A daily sync is enough.",
        advocate: "An hourly sync shows a change sooner.",
        principles: ["S1"],
        reversibility: "cheap",
        by: { kind: "operator", name: "Ada Example" },
        at: "2026-11-01T12:00:00.000Z",
        revised: [],
      },
      history: [],
    },
  ],
};

const VERDICTS = JSON.stringify({
  $schema: currentSchemaUrl("decide-verdicts"),
  artifact: SPEC_PATH,
  verdicts: [{ question: "q-cadence", chosen: "daily", note: null }],
});

// ── The world ──────────────────────────────────────────────────────────────

let tempDirs: string[] = [];
let restoreGit: (() => void) | undefined;
let restoreHome: (() => void) | undefined;
let cli: FakeProviderCli;

function tempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  tempDirs.push(dir);
  return dir;
}

beforeEach(() => {
  restoreGit = isolateGit();
  restoreHome = isolatePhaxHome().restore;
  cli = makeFakeProviderCli(tempDir("phax-next-steps-cli-"));
});

afterEach(() => {
  for (const dir of tempDirs) removeTempDir(dir);
  tempDirs = [];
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

interface RepoOptions {
  /** The `records` block of phax.json; none leaves records off. */
  readonly records?: unknown;
  /** A space in the repository directory's name. */
  readonly spaced?: boolean;
}

/** A committed repository holding phax.json and the given files. */
function newRepo(files: Readonly<Record<string, string>>, options: RepoOptions = {}): string {
  const repo = tempDir(options.spaced === true ? "phax next steps repo-" : "phax-next-steps-repo-");
  initTestRepo(repo, { initialBranch: "main" });
  const all = {
    ...files,
    "phax.json": JSON.stringify({
      $schema: currentSchemaUrl("phax-config"),
      name: "made-up",
      beforeGate: [],
      gateProfiles: {
        fast: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "true", surface: "local", firing: "every-phase" }],
        },
      },
      ...(options.records === undefined ? {} : { records: options.records }),
    }),
  };
  for (const [path, content] of Object.entries(all)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  }
  const git = { boundMs: GIT_BOUND_MS, cwd: repo };
  boundedOutput("git", ["add", "-A"], git);
  boundedOutput("git", ["commit", "-q", "-m", "seed"], git);
  return repo;
}

/** The files of a headless Draft spec with the open question `q-cadence`. */
function draftSpec(): Readonly<Record<string, string>> {
  const document = Result.getOrThrow(decodeSpecDocumentFile(SPEC_DOCUMENT));
  return {
    [SPEC_PATH]:
      "---\nstatus: Draft\ndate: 2026-11-01\naudience: maintainers\nscope: garden\n---\n" +
      renderSpecBody(document),
    [SPEC_PATH.replace(/\.md$/, ".json")]: serializeSidecar({ kind: "spec", document }),
  };
}

// An artifact's file name is `<stamp>-<slug>.md`, so it holds no space. A call gives a path with
// a space by naming the spec by its absolute path, in a repository whose directory has one.

interface SpecCall {
  /** A space in the repository directory's name, and the spec named by its absolute path. */
  readonly spaced?: boolean;
}

/** The spec's path as the call gives it. */
function givenPath(repo: string, call: SpecCall): string {
  return call.spaced === true ? join(repo, SPEC_PATH) : SPEC_PATH;
}

// ── The three situations ───────────────────────────────────────────────────

interface Situation {
  readonly repo: string;
  readonly args: readonly string[];
}

/** An approval of a Draft spec that still has an open question. */
function refusedApproval(call: SpecCall = {}): Situation & { readonly path: string } {
  const repo = newRepo(draftSpec(), call);
  const path = givenPath(repo, call);
  return { repo, path, args: ["artifact", "approve", path, "--by", "operator"] };
}

/** A decide whose verdicts file answers the spec's last open question. */
function lastVerdict(call: SpecCall = {}): Situation {
  cli.setScript({ sessionId: WRITER_SESSION, finalText: JSON.stringify(WRITER_ANSWER) });
  const repo = newRepo({ ...draftSpec(), [VERDICTS_PATH]: VERDICTS }, call);
  const path = givenPath(repo, call);
  return {
    repo,
    args: ["artifact", "decide", path, "--verdicts", VERDICTS_PATH, "--by", "operator"],
  };
}

/** A headless authoring session that fails while the dedicated records clone does not exist. */
function failedAuthoring(): Situation {
  cli.setScript({
    sessionId: WRITER_SESSION,
    finalText: "",
    errorResult: { subtype: "error_during_execution" },
  });
  // A dedicated records destination that `phax records sync` never cloned.
  const records = {
    transcript: false,
    destination: { kind: "repo", remote: "ssh://git@example.invalid/records.git" },
    autoPush: false,
  };
  const repo = newRepo({ "brief.md": "Keep the two garden descriptions alike.\n" }, { records });
  return {
    repo,
    args: ["artifact", "new", "spec", "garden-sync", "--headless", "--brief", "brief.md"],
  };
}

// ── Reading what phax wrote ────────────────────────────────────────────────

const isRecord = Schema.is(Schema.Record(Schema.String, Schema.Unknown));

/** The one `error` line among the message lines of stderr. */
function errorLine(stderr: string): Readonly<Record<string, unknown>> {
  const lines: unknown[] = stderr
    .split("\n")
    .filter((text) => text !== "")
    .map((text) => JSON.parse(text) as unknown);
  const errors = lines.filter(isRecord).filter((line) => line["kind"] === "error");
  const [error] = errors;
  if (error === undefined || errors.length !== 1) {
    throw new Error(`expected one error line on stderr, got:\n${stderr}`);
  }
  return error;
}

function answerOf(stdout: string): Readonly<Record<string, unknown>> {
  const answer = JSON.parse(stdout) as unknown;
  if (!isRecord(answer)) throw new Error(`expected a JSON object on stdout, got:\n${stdout}`);
  return answer;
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

/** What a `why` says outside the commands it quotes. */
function outsideCommands(why: string): string {
  return why.replaceAll(/`[^`]*`/g, "");
}

/** An argv as one shell line: a word with a space in single quotes, every other word bare. */
function shellLine(argv: ReadonlyArray<string>): string {
  return argv.map((word) => (word.includes(" ") ? `'${word}'` : word)).join(" ");
}

/**
 * Holds a text to the steps of the same call under `--json`: every step in order, its command
 * shell-quoted above its why, the mark on the operator's steps alone, and no `phax` command named
 * as a next step that the steps do not carry.
 */
function expectTextOf(situation: string, text: string, steps: ReadonlyArray<Step>): void {
  expect.soft(steps.length, `${situation}: --json carries steps`).toBeGreaterThan(0);
  const lines = text.split("\n").map((line) => line.trim());
  let from = 0;
  for (const step of steps) {
    const why = step.approval === "operator" ? `${step.why} ${OPERATOR_MARK}` : step.why;
    const block = step.argv === null ? [`help: ${why}`] : [`help: ${shellLine(step.argv)}`, why];
    const at = lines.findIndex(
      (_, i) => i >= from && block.every((line, offset) => lines[i + offset] === line),
    );
    expect.soft(at, `${situation}: the text holds\n${block.join("\n")}\nin\n${text}`).not.toBe(-1);
    if (at !== -1) from = at + block.length;
  }
  expect
    .soft(text.split(OPERATOR_MARK).length - 1, `${situation}: marks in\n${text}`)
    .toBe(steps.filter((step) => step.approval === "operator").length);

  const named = [
    ...[...text.matchAll(/`(phax [^`]*)`/g)].map((match) => match[1] ?? ""),
    ...lines.filter((line) => line.startsWith("help: phax ")).map((line) => line.slice(6)),
  ];
  const carried = steps.map((step) => (step.argv === null ? step.why : shellLine(step.argv)));
  for (const command of named) {
    expect
      .soft(
        carried.some((entry) => entry.includes(command)),
        `${situation}: \`${command}\` is a step of next`,
      )
      .toBe(true);
  }
}

// ── The tests ──────────────────────────────────────────────────────────────

describe("the next steps of the artifact commands", { timeout: 180_000 }, () => {
  it("an approval refused for open questions carries the two decide steps", () => {
    const { repo, args } = refusedApproval();

    const { status, stdout, stderr } = runPhax(repo, [...args, "--json"]);

    expect(status).toBe(12);
    expect(stdout).toBe("");
    const { next } = errorLine(stderr);
    expect(next).toStrictEqual([
      {
        argv: ["phax", "artifact", "decide", SPEC_PATH],
        why: expect.any(String),
        approval: "operator",
      },
      {
        argv: null,
        why: expect.stringContaining("--verdicts <verdicts> --by operator"),
        approval: "operator",
      },
    ]);
    expect(outsideCommands(stepsOf(next)[1]?.why ?? "")).toContain("verdicts");
  });

  it("the first step's argv runs as is, for a spec whose path holds a space", () => {
    const { repo, path, args } = refusedApproval({ spaced: true });
    expect(path).toContain(" ");

    const refused = runPhax(repo, [...args, "--json"]);
    const [first] = stepsOf(errorLine(refused.stderr)["next"]);
    // The path as the call gave it, one unquoted element.
    expect(first?.argv).toStrictEqual(["phax", "artifact", "decide", path]);

    // No shell: each element after `phax` is one argument of the CLI, from the same directory.
    const run = runPhax(repo, first?.argv?.slice(1) ?? []);

    // Without a terminal, decide refuses only once it has read the spec at that path and found
    // an open question in it.
    expect(run.status).toBe(12);
    expect(run.stderr).toContain("interactive decide needs one");
  });

  it("decide called by the operator offers the operator's approval, then a machine's", () => {
    const { repo, args } = lastVerdict();

    const { status, stdout, stderr } = runPhax(repo, [...args, "--json"]);

    expect(status, stderr).toBe(0);
    const { next } = answerOf(stdout);
    expect(next).toStrictEqual([
      {
        argv: ["phax", "artifact", "approve", SPEC_PATH, "--by", "operator"],
        why: expect.any(String),
        approval: "operator",
      },
      { argv: null, why: expect.stringContaining("--by machine:<grant>"), approval: "none" },
    ]);
    expect(outsideCommands(stepsOf(next)[1]?.why ?? "")).toContain("grant");
  });

  it("a failed headless authoring carries phax records sync after the cause's steps", () => {
    const { repo, args } = failedAuthoring();

    const { status, stderr } = runPhax(repo, [...args, "--json"]);

    expect(status, stderr).toBe(5);
    // The one follow-up of this failure comes after whatever steps the cause has.
    expect(stepsOf(errorLine(stderr)["next"]).at(-1)).toStrictEqual({
      argv: ["phax", "records", "sync"],
      why: expect.any(String),
      approval: "none",
    });
  });

  it("the text of each call renders the steps that --json carries", () => {
    // A refusal writes its text on stderr, an answer on stdout.
    const refusal = refusedApproval({ spaced: true });
    const refusedJson = runPhax(refusal.repo, [...refusal.args, "--json"]);
    const refusedText = runPhax(refusal.repo, refusal.args);
    expect(refusedText.status).toBe(12);
    expectTextOf(
      "approval refused",
      refusedText.stderr,
      stepsOf(errorLine(refusedJson.stderr)["next"]),
    );

    // decide commits, so each form gets a repository of its own. The call names the spec by its
    // absolute path, so the text is read with the other repository's path in place of its own.
    const decidedJson = lastVerdict({ spaced: true });
    const answered = runPhax(decidedJson.repo, [...decidedJson.args, "--json"]);
    expect(answered.status, answered.stderr).toBe(0);
    const decidedText = lastVerdict({ spaced: true });
    const printed = runPhax(decidedText.repo, decidedText.args);
    expect(printed.status, printed.stderr).toBe(0);
    expectTextOf(
      "decide answered",
      `${printed.stdout}\n${printed.stderr}`.replaceAll(decidedText.repo, decidedJson.repo),
      stepsOf(answerOf(answered.stdout)["next"]),
    );

    const authoringJson = failedAuthoring();
    const failedJson = runPhax(authoringJson.repo, [...authoringJson.args, "--json"]);
    const authoringText = failedAuthoring();
    const failedText = runPhax(authoringText.repo, authoringText.args);
    expect(failedText.status).toBe(5);
    expectTextOf(
      "authoring failed",
      failedText.stderr,
      stepsOf(errorLine(failedJson.stderr)["next"]),
    );
  });
});
