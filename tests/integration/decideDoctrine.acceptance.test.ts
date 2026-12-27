// Acceptance criteria of the spec `customizable-authoring-skills` for `phax artifact decide`: a
// project decide doctrine that is not a regular file is refused before any agent starts, the
// citable ids come from the project doctrine, a doctrine without ids lets a verdict cite nothing
// and refuses one that cites an id, and a decision made with no project doctrine records the
// default decide doctrine by name and sha256. Frozen until phase-11 passes them; each carries
// vitest's `.fails` marker.
//
// Every test runs the real CLI (src/cli/main.ts through tsx) in a temporary git repository with
// the fake `claude` of tests/helpers/fakeProviderCli.ts on PATH: the verdicts file names what the
// operator chose, and the fake writer answers the document that carries those decisions and cites
// principles, as a writer session would. HOME, PHAX_HOME, GIT_CONFIG_GLOBAL and GIT_CONFIG_NOSYSTEM
// point into the test's temporary directory, so no real ~/.phax, ~/.claude or global git
// configuration is read. The tests judge only what the command prints, its exit code, the fake
// CLI's log, the files and commits it left, and the records branch.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renderCurrent, serializeSidecar } from "../../src/domain/artifact/sidecar.js";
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
import { childEnvUnder } from "../helpers/providerStoreRoots.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";
import {
  ANSWER_FOLLOW,
  ANSWER_PLAN_PHASE_02,
  FILE_VALID,
  PLAN,
  SPEC,
  SPEC_PATH,
} from "../unit/decide/verdictsFixtures.js";

const RECORDS_BRANCH = "phax/records/v1";
const SPEC_JSON = SPEC_PATH.replace(/\.md$/, ".json");
const PLAN_PATH = "docs/plans/2610250930-log-rotation-plan.md";
const PLAN_JSON = PLAN_PATH.replace(/\.md$/, ".json");
const SESSION = "7d3e9b10-aaaa-4bbb-8ccc-0123456789ab";

const SPEC_FRONTMATTER =
  "---\nstatus: Draft\ndate: 2026-10-25\naudience: maintainers\nscope: logs\n---\n";
const PLAN_FRONTMATTER = `---\nstatus: Draft\nsource-spec: ${SPEC_PATH}\ncompletes-spec: true\n---\n`;

/** A project plan doctrine whose list items open with two ids no bundled doctrine defines. */
const PLAN_DOCTRINE = [
  "# Our plan decisions",
  "",
  "- `H1` Prefer the smaller change.",
  "- `H2` Name what each option costs.",
  "",
].join("\n");

/** A project spec doctrine with prose and no list item that opens with a backticked id. */
const SPEC_DOCTRINE_NO_IDS =
  "Adopt the recommendation unless the spec says otherwise.\n\nCite no id: this doctrine defines none.\n";

const sha256Of = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

/** A bundled skill's SKILL.md, read from the checkout as the bundle holds it. */
function bundledSkill(name: string): Buffer {
  return readFileSync(resolve(import.meta.dirname, "../../.claude/skills", name, "SKILL.md"));
}

/** What a decision record's `doctrine` array is decoded as: the members the tests judge. */
const RecordedDoctrine = Schema.Struct({
  doctrine: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        kind: Schema.String,
        name: Schema.optionalKey(Schema.String),
        path: Schema.optionalKey(Schema.String),
        sha256: Schema.String,
      }),
    ),
  ),
});

/** The verdicts of an artifact's sidecar the tests read: the principles each one cites. */
const SidecarVerdicts = Schema.Struct({
  arbitratedQuestions: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  preamble: Schema.optionalKey(
    Schema.Struct({ arbitratedQuestions: Schema.Array(Schema.Unknown) }),
  ),
});
const CitedVerdict = Schema.Struct({
  id: Schema.String,
  verdict: Schema.Struct({ principles: Schema.Array(Schema.String) }),
});

let base: string;
let repo: string;
let home: string;
let fake: FakeProviderCli;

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
  return boundedOutput("git", args, { cwd: repo, boundMs: GIT_BOUND_MS, env: childEnv() });
}

function runCli(...args: string[]): BoundedExit {
  return boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
    boundMs: CLI_BOUND_MS,
    cwd: repo,
    env: { ...childEnv(), HOME: home },
  });
}

/** Write a file of the repository, creating its folders. */
function put(path: string, text: string): void {
  const target = join(repo, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
}

function commitAll(message: string): void {
  git("add", "-A");
  git("commit", "--quiet", "-m", message);
}

function writeConfig(records: boolean): void {
  put(
    "phax.json",
    JSON.stringify({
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
      ...(records
        ? { records: { transcript: false, destination: { kind: "in-repo" }, autoPush: false } }
        : {}),
    }),
  );
}

/** The spec `log-rotation` (q-keep, q-scope, q-names open) with its sidecar, and a verdicts file. */
function seedSpec(): void {
  put(SPEC_PATH, SPEC_FRONTMATTER + renderCurrent(SPEC));
  put(SPEC_JSON, serializeSidecar(SPEC));
  put("verdicts.json", FILE_VALID);
}

/** The plan `log-rotation` (Q1 and Q2 open) with its sidecar, and a verdicts file deciding Q1. */
function seedPlan(): void {
  put(PLAN_PATH, PLAN_FRONTMATTER + renderCurrent(PLAN));
  put(PLAN_JSON, serializeSidecar(PLAN));
  put(
    "verdicts.json",
    JSON.stringify({
      $schema: currentSchemaUrl("decide-verdicts"),
      artifact: PLAN_PATH,
      verdicts: [{ question: "Q1", chosen: "one-pass", note: null }],
    }),
  );
}

/**
 * The writer's answer with every `principles` list it holds (one per decided question, at the
 * top of a spec answer and in the preamble of a plan answer) replaced by exactly `ids`.
 */
function citing(answer: unknown, ids: readonly string[]): unknown {
  if (Array.isArray(answer)) return answer.map((item: unknown) => citing(item, ids));
  if (typeof answer === "object" && answer !== null) {
    return Object.fromEntries(
      Object.entries(answer).map(([key, value]: [string, unknown]) => [
        key,
        key === "principles" ? [...ids] : citing(value, ids),
      ]),
    );
  }
  return answer;
}

/** The fake provider answers every invocation with `document`, the writer's turn and its retry. */
function answers(document: unknown): void {
  fake.setScripts([{ sessionId: SESSION, finalText: JSON.stringify(document) }]);
}

/** `phax artifact decide <path> --verdicts verdicts.json --by operator`, its output joined. */
function decide(path: string): { readonly result: BoundedExit; readonly output: string } {
  const result = runCli(
    "artifact",
    "decide",
    path,
    "--verdicts",
    "verdicts.json",
    "--by",
    "operator",
  );
  return { result, output: `${result.stdout}\n${result.stderr}` };
}

/** The principles each decided question of the committed sidecar cites, by question id. */
function citedPrinciples(sidecarPath: string): Readonly<Record<string, readonly string[]>> {
  const sidecar = Schema.decodeUnknownSync(SidecarVerdicts)(
    JSON.parse(readFileSync(join(repo, sidecarPath), "utf8")),
  );
  const decided = sidecar.arbitratedQuestions ?? sidecar.preamble?.arbitratedQuestions ?? [];
  const cited: Record<string, readonly string[]> = {};
  for (const entry of decided) {
    const question = Schema.decodeUnknownSync(CitedVerdict)(entry);
    cited[question.id] = question.verdict.principles;
  }
  return cited;
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "phax-decide-doctrine-")));
  repo = join(base, "repo");
  fake = makeFakeProviderCli(base);
  home = fake.env["HOME"] ?? join(base, "home");
  mkdirSync(join(home, ".phax"), { recursive: true });
  writeFileSync(join(base, "gitconfig"), "");
  initTestRepo(repo, {
    initialBranch: "main",
    identity: { name: "Test", email: "test@example.invalid" },
  });
  put(".gitignore", ".phax-context/\n");
});

afterEach(() => {
  removeTempDir(base);
});

describe("decide follows the decide doctrine of the project", { timeout: 120_000 }, () => {
  it.fails("ac-non-regular: a project decide-spec doctrine that is a directory stops decide before any agent", () => {
    writeConfig(false);
    seedSpec();
    // A directory holds a file, so that git commits it.
    put(".phax/doctrine/decide-spec.md/NOTES", "not a doctrine\n");
    commitAll("a directory where the doctrine goes");
    const head = git("rev-parse", "HEAD");
    answers(ANSWER_FOLLOW);

    const { result, output } = decide(SPEC_PATH);

    expect(result.status, output).not.toBe(0);
    expect(output).toContain(".phax/doctrine/decide-spec.md");
    expect(fake.invocations()).toEqual([]);
    expect(git("rev-parse", "HEAD")).toBe(head);
  });

  it.fails("ac-principles-project: the citable ids are the project doctrine's, not the bundled ones", () => {
    writeConfig(false);
    seedPlan();
    put(".phax/doctrine/decide-plan.md", PLAN_DOCTRINE);
    commitAll("project plan doctrine");
    const seeded = git("rev-parse", "HEAD").trim();

    // A verdict citing H1, which the project doctrine defines, is accepted and recorded.
    answers(citing(ANSWER_PLAN_PHASE_02, ["H1"]));
    const accepted = decide(PLAN_PATH);
    expect(accepted.result.status, accepted.output).toBe(0);
    expect(citedPrinciples(PLAN_JSON)["Q1"]).toEqual(["H1"]);

    // The same verdict citing S1, which only the bundled doctrine defines, is refused.
    git("reset", "--hard", seeded);
    answers(citing(ANSWER_PLAN_PHASE_02, ["S1"]));
    const refused = decide(PLAN_PATH);
    expect(refused.result.status, refused.output).not.toBe(0);
    expect(refused.output).toContain("S1");
    expect(refused.output).toContain("`H1`");
    expect(refused.output).toContain("`H2`");
    expect(git("rev-parse", "HEAD").trim()).toBe(seeded);
  });

  it.fails("ac-no-ids: a project doctrine without ids lets a verdict cite nothing and refuses one citing S1", () => {
    writeConfig(false);
    seedSpec();
    put(".phax/doctrine/decide-spec.md", SPEC_DOCTRINE_NO_IDS);
    commitAll("project spec doctrine without ids");
    const seeded = git("rev-parse", "HEAD").trim();

    // Citing nothing is recorded.
    answers(citing(ANSWER_FOLLOW, []));
    const recorded = decide(SPEC_PATH);
    expect(recorded.result.status, recorded.output).toBe(0);
    expect(citedPrinciples(SPEC_JSON)).toEqual({ "q-keep": [], "q-scope": [] });

    // Citing S1 is refused, saying the loaded doctrine has no ids.
    git("reset", "--hard", seeded);
    answers(citing(ANSWER_FOLLOW, ["S1"]));
    const refused = decide(SPEC_PATH);
    expect(refused.result.status, refused.output).not.toBe(0);
    expect(refused.output).toContain("S1");
    expect(refused.output).toMatch(/ids are none|no (principle )?ids?\b/);
    expect(git("rev-parse", "HEAD").trim()).toBe(seeded);
  });

  it.fails("ac-record-default: with no project doctrine the record names the default decide-spec doctrine and its sha256", () => {
    writeConfig(true);
    seedSpec();
    commitAll("spec to decide");
    answers(ANSWER_FOLLOW);

    const { result, output } = decide(SPEC_PATH);

    expect(result.status, output).toBe(0);
    const key = git("ls-tree", "-r", "--name-only", RECORDS_BRANCH)
      .split("\n")
      .find((name) => /^decision\/.+\/record\.json$/.test(name));
    if (key === undefined) throw new Error(`no decision record on ${RECORDS_BRANCH}:\n${output}`);
    const manifest = Schema.decodeUnknownSync(RecordedDoctrine)(
      JSON.parse(git("show", `${RECORDS_BRANCH}:${key}`)),
    );
    const sources = manifest.doctrine;
    if (sources === undefined) throw new Error(`record ${key} carries no doctrine`);
    expect(sources).toHaveLength(1);
    const [source] = sources;
    if (source === undefined) throw new Error("the record names no doctrine source");
    expect(source.kind).toBe("default");
    // The name comes before the file is read: today that skill does not exist.
    expect(source.name).toBe("phax-decide-spec-doctrine");
    expect(source.sha256).toBe(sha256Of(bundledSkill("phax-decide-spec-doctrine")));
  });
});
