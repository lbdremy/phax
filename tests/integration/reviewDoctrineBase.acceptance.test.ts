// Acceptance criteria of the spec `customizable-authoring-skills` for the headless code review:
// the review follows the project review doctrine as the run's base holds it, never as a phase of
// the run rewrote it, says which doctrine it followed, warns when the run changed it, and its
// record names the base and the sha256 of the text followed. A doctrine the run added is not
// followed. Frozen until phase-09 passes them; each carries vitest's `.fails` marker.
//
// Each test builds a real run through the real CLI (`phax run --plan plan.md`, src/cli/main.ts
// through tsx) in a temporary git repository: the base commit holds the project's files, the
// phase's session writes `.phax/doctrine/review.md` on the final phase's branch, and the fake
// `claude` of tests/helpers/fakeProviderCli.ts answers every session. Then `phax review-code
// foo --headless` runs through the real CLI and the fake `claude` answers a valid code review.
// HOME, PHAX_HOME, GIT_CONFIG_GLOBAL and GIT_CONFIG_NOSYSTEM point into the test's temporary
// directory, so no real ~/.phax, ~/.claude or global git configuration is read. The tests judge
// only what the command prints, the prompt the fake provider received and the records branch.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import {
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  GIT_BOUND_MS,
  boundedOutput,
  boundedSpawn,
  cliArgs,
  type BoundedExit,
} from "../helpers/boundedSpawn.js";
import { makeFakeProviderCli, type FakeProviderCli } from "../helpers/fakeProviderCli.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { childEnvUnder } from "../helpers/providerStoreRoots.js";
import { removeTempDir } from "../helpers/tempGit.js";
import {
  createPreflightRepo,
  removePreflightRepo,
  type PreflightRepo,
} from "./helpers/preflightRepo.js";

const RECORDS_BRANCH = "phax/records/v1";
const DOCTRINE_PATH = ".phax/doctrine/review.md";
const SESSION = "6a1c0e52-bbbb-4ccc-8ddd-0123456789ab";

const TEXT_A = "Amber rule: report every finding in the voice of a ship's log.\n";
const TEXT_B = "Bronze rule: report every finding as a haiku.\n";
const TEXT_C = "Copper rule: report every finding as a limerick.\n";

const HANDOFF = [
  "## What was delivered",
  "- The phase wrote the review doctrine.",
  "## Key decisions and why",
  "- None.",
  "## Exact locations (file paths and exported names)",
  "- .phax/doctrine/review.md",
  "## What the next phase needs to know",
  "- Nothing.",
  "",
].join("\n");

const REVIEW_ANSWER = JSON.stringify({
  $schema: currentSchemaUrl("code-review-answer"),
  findings: [],
});

const sha256Of = (text: string): string => createHash("sha256").update(text).digest("hex");

/** What a code-review record's `doctrine` array is decoded as: the members the tests judge. */
const RecordedDoctrine = Schema.Struct({
  doctrine: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        kind: Schema.String,
        path: Schema.optionalKey(Schema.String),
        base: Schema.optionalKey(Schema.String),
        sha256: Schema.String,
      }),
    ),
  ),
});

let base: string;
let home: string;
let fake: FakeProviderCli;
let restoreGit: () => void;
let fixture: PreflightRepo | undefined;

function repo(): string {
  if (fixture === undefined) throw new Error("the repository was not created");
  return fixture.repo;
}

function childEnv(): NodeJS.ProcessEnv {
  const env = childEnvUnder(home, {
    ...fake.env,
    HOME: home,
    PHAX_HOME: join(home, ".phax"),
    GIT_CONFIG_GLOBAL: join(base, "gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
  });
  for (const key of [
    "GIT_AUTHOR_NAME",
    "GIT_AUTHOR_EMAIL",
    "GIT_COMMITTER_NAME",
    "GIT_COMMITTER_EMAIL",
  ]) {
    delete env[key];
  }
  return env;
}

function git(...args: string[]): string {
  return boundedOutput("git", args, { cwd: repo(), boundMs: GIT_BOUND_MS, env: childEnv() });
}

function runCli(...args: string[]): BoundedExit {
  return boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
    boundMs: CLI_BOUND_MS,
    cwd: repo(),
    env: { ...childEnv(), HOME: home },
  });
}

/** The prompt of the last invocation of the fake provider, as it read it on stdin. */
function lastPrompt(): string {
  const trace = fake.traces().at(-1);
  if (trace === undefined) throw new Error("the fake provider was never invoked");
  return trace.stdin;
}

/**
 * Start the run `foo` (one phase) of the repository, whose first session writes `phaseWrites` as
 * `.phax/doctrine/review.md`, and leave it open for review. Answers the run base's full sha.
 */
function startRun(phaseWrites: string): string {
  const runBase = git("rev-parse", "HEAD").trim();
  fake.setScripts([
    {
      sessionId: SESSION,
      finalText: "done",
      writeFile: { path: DOCTRINE_PATH, content: phaseWrites },
    },
    {
      sessionId: SESSION,
      finalText: "handoff filled",
      writeFile: { path: ".phax-context/phase-handoff.md", content: HANDOFF },
    },
  ]);
  const started = runCli("run", "--plan", "plan.md");
  if (started.status !== 0) {
    throw new Error(`the run did not finish (exit ${started.status}):\n${started.stderr}`);
  }
  return runBase;
}

/** `phax review-code foo --headless`, the fake provider answering a review with no finding. */
function reviewHeadless(): { readonly result: BoundedExit; readonly output: string } {
  fake.setScripts([{ sessionId: SESSION, finalText: REVIEW_ANSWER }]);
  const result = runCli("review-code", "foo", "--headless");
  return { result, output: `${result.stdout}\n${result.stderr}` };
}

/** The `doctrine` array of the run's code-review entry on the records branch. */
function recordedDoctrine(): ReadonlyArray<{ readonly kind: string; readonly sha256: string }> {
  const names = git("ls-tree", "-r", "--name-only", RECORDS_BRANCH)
    .split("\n")
    .filter((name) => name.endsWith("/code-review/record.json"));
  const [name] = names;
  if (name === undefined) throw new Error(`no code-review record on ${RECORDS_BRANCH}`);
  const manifest = Schema.decodeUnknownSync(RecordedDoctrine)(
    JSON.parse(git("show", `${RECORDS_BRANCH}:${name}`)),
  );
  if (manifest.doctrine === undefined) throw new Error(`record ${name} carries no doctrine`);
  return manifest.doctrine;
}

beforeEach(() => {
  restoreGit = isolateGit();
  base = realpathSync(mkdtempSync(join(tmpdir(), "phax-review-doctrine-base-")));
  fake = makeFakeProviderCli(base);
  home = fake.env["HOME"] ?? join(base, "home");
  mkdirSync(join(home, ".phax"), { recursive: true });
  writeFileSync(join(base, "gitconfig"), "");
});

afterEach(() => {
  removePreflightRepo(fixture);
  fixture = undefined;
  removeTempDir(base);
  restoreGit();
});

/** A repository whose one phase plans `phaseFile`, as `creates` or as an edit, with records on. */
function createRepo(
  files: Readonly<Record<string, string>>,
  phase: { readonly creates: boolean },
): void {
  fixture = createPreflightRepo({
    config: {
      security: { profile: "unsafe" },
      records: { transcript: false, destination: { kind: "in-repo" }, autoPush: false },
    },
    plan: {
      phases: [
        phase.creates
          ? { plannedFilesToCreate: [DOCTRINE_PATH], plannedFilesToEdit: [] }
          : { plannedFilesToCreate: [], plannedFilesToEdit: [DOCTRINE_PATH] },
      ],
    },
    files: { ".gitignore": ".phax-context/\n", ...files },
  });
}

describe("the code review follows the review doctrine as the run base holds it", () => {
  it.fails(
    "ac-review-base: the base's project doctrine is followed, not the phase's rewrite",
    { timeout: 180_000 },
    () => {
      createRepo({ [DOCTRINE_PATH]: TEXT_A }, { creates: false });
      const runBase = startRun(TEXT_B);
      // The harness: the phase's branch rewrote the doctrine, and the worktree holds that rewrite.
      const worktrees = git("worktree", "list", "--porcelain");
      expect(worktrees).toContain("worktree ");
      expect(git("show", `${runBase}:${DOCTRINE_PATH}`)).toBe(TEXT_A);

      const { result, output } = reviewHeadless();

      expect(result.status).toBe(0);
      const prompt = lastPrompt();
      expect(prompt).toContain(TEXT_A);
      expect(prompt).not.toContain(TEXT_B);
      expect(output).toContain(
        `review doctrine: project, as of base ${runBase.slice(0, 7)} (${DOCTRINE_PATH})`,
      );
      expect(output).toContain(
        `! this run changed ${DOCTRINE_PATH}; the review follows the base copy`,
      );
      expect(recordedDoctrine()).toEqual([
        { kind: "project", path: DOCTRINE_PATH, base: runBase, sha256: sha256Of(TEXT_A) },
      ]);
    },
  );

  it.fails(
    "ac-review-added: a doctrine the run added is not followed, and the review warns",
    { timeout: 180_000 },
    () => {
      createRepo({ "README.md": "# fixture\n" }, { creates: true });
      const runBase = startRun(TEXT_C);
      // The harness: the base holds no doctrine, and the phase's branch added one.
      expect(git("ls-tree", "--name-only", runBase, ".phax/")).toBe("");

      const { result, output } = reviewHeadless();

      expect(result.status).toBe(0);
      const prompt = lastPrompt();
      expect(prompt.length).toBeGreaterThan(0);
      expect(prompt).not.toContain(TEXT_C);
      expect(output).toMatch(/review doctrine: default/);
      expect(output).toContain(`! this run changed ${DOCTRINE_PATH}`);
      const sources = recordedDoctrine();
      expect(sources).toHaveLength(1);
      expect(sources[0]?.kind).toBe("default");
    },
  );
});
