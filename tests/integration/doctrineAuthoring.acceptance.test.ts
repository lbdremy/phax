// Acceptance criteria of the spec `customizable-authoring-skills` for headless spec and plan
// authoring and revision: a project doctrine replaces the default whole, an empty one is refused
// before any agent starts, the `--doctrine` file follows the doctrine in force, and both records
// name their sources. Frozen until phase-07 passes them; each carries vitest's `.fails` marker.
//
// Every test runs the real CLI (src/cli/main.ts through tsx) in a temporary git repository with
// the fake `claude` of tests/helpers/fakeProviderCli.ts on PATH. HOME, PHAX_HOME, GIT_CONFIG_GLOBAL
// and GIT_CONFIG_NOSYSTEM point into the test's temporary directory, so no real ~/.phax, ~/.claude
// or global git configuration is read. The tests judge only what the command prints, its exit code,
// the prompt the fake provider received, the files and commits it left, and the records branch.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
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
import { childEnvUnder } from "../helpers/providerStoreRoots.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

const RECORDS_BRANCH = "phax/records/v1";
const BRIEF = "Prune archived runs.\nFree their slugs.\n";
const AMENDMENT = "Say in the context that the prune is manual.\n";

/** The spec's one criterion, parsed from text: its `then` key is data, which an object literal
 *  would make look like a thenable. */
const CRITERION: unknown = JSON.parse(
  '{"id":"AC-1","name":"Prune frees the slug","given":"an archived run usage-cli","when":"`phax prune usage-cli` runs","then":"the slug is free","refs":["5.1"]}',
);

/** A made-up spec document, as the headless spec session answers it. */
const SPEC_DOCUMENT = {
  $schema: currentSchemaUrl("spec-document"),
  kind: "spec",
  title: "Plan Prune",
  ground: [{ path: "docs/ideas/plan-prune.md", note: "the idea this spec makes precise" }],
  context: "A slug is held forever by its archived run.",
  problem: "The `-2` habit is the visible symptom.",
  productGoal: {
    statement: "Free a slug once its run is archived.",
    guidingRule: "A slug is held only by a live run.",
  },
  terminology: [{ term: "live run", definition: "a run that is not archived" }],
  requirements: [
    {
      id: "5.1",
      title: "Prune eligibility",
      pattern: "event",
      statement: "WHEN a run is archived THE system SHALL make it eligible to prune.",
    },
  ],
  surface: [
    {
      surface: "cli: `phax prune <run>`",
      summary: "An operator can free the slug of an archived run.",
      binding: "normative",
      before: null,
      after: "phax prune usage-cli\n  pruned usage-cli\n  $? = 0",
    },
  ],
  nonGoals: ["pruning a run that is not archived"],
  acceptanceCriteria: [CRITERION],
  openQuestions: [
    {
      id: "Q1",
      question: "Is pruning manual or automatic past `keep`?",
      options: [
        { id: "manual", label: "an explicit `phax prune`", abandons: "self-shrinking" },
        { id: "auto", label: "prune at archive time", abandons: "later inspection" },
      ],
      recommendation: "manual",
      rationale: "records already keep the trajectory",
    },
  ],
  arbitratedQuestions: [],
  planningNote: { settled: ["manual prune"], open: [], constraints: ["no new state"] },
  docsPage: { kind: "none", why: "the CLI reference covers it" },
};

/** The same spec, its context carrying the amendment: what the revision session answers. */
const SPEC_DOCUMENT_REVISED = {
  ...SPEC_DOCUMENT,
  context: "A slug is held forever by its archived run. The prune is manual.",
};

/** A made-up plan document with no source spec, as the headless plan session answers it. */
const PLAN_DOCUMENT = {
  $schema: currentSchemaUrl("plan-document"),
  kind: "plan",
  sourceSpec: null,
  completesSpec: null,
  run: {
    shortName: "plan-prune",
    title: "Plan prune",
    requiredCommands: [],
    gateProfile: "fast",
  },
  preamble: {
    summary: "One phase: the prune command.",
    requiredCommandsNote: "No extra commands.",
    technicalArbitrations: [],
    openQuestions: [],
    arbitratedQuestions: [],
  },
  phases: [
    {
      id: "phase-01",
      title: "Prune command",
      assignmentReason: null,
      model: "claude-sonnet-5",
      effort: "high",
      planMarkdownAnchor: "#phase-01-prune-command",
      plannedFilesToCreate: ["src/app/prune.ts"],
      plannedFilesToEdit: ["src/cli/main.ts"],
      optionalFilesToEdit: [],
      mode: "headless",
      acceptance: null,
      commit: { subject: "feat(cli): phax prune", body: "Add `phax prune`." },
      objective: "Free a slug once its run is archived.",
      detailedInstructions: ["Add the use case."],
      boundaryContracts: null,
      testStrategy: [
        {
          guarantee: "Pruning an archived run frees its slug",
          size: "medium",
          technique: "example",
          oracle: "the registry after pruning",
          loop: "in-phase",
          criterion: null,
        },
      ],
      implementationOrder: ["Use case", "CLI"],
      excludedScope: [],
      verification: "The `fast` gate profile.",
      expectedHandoff: "The command's exit codes.",
    },
  ],
};

/** The same plan, its summary carrying the amendment: what the revision session answers. */
const PLAN_DOCUMENT_REVISED = {
  ...PLAN_DOCUMENT,
  preamble: { ...PLAN_DOCUMENT.preamble, summary: "One phase: the manual prune command." },
};

/** A bundled skill's SKILL.md, read from the checkout as the bundle holds it. */
function bundledSkill(name: string): string {
  return readFileSync(
    resolve(import.meta.dirname, "../../.claude/skills", name, "SKILL.md"),
    "utf8",
  );
}

/** The non-blank lines of a text, trimmed. */
const linesOf = (text: string): readonly string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

const sha256Of = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

/** What a record's `doctrine` array is decoded as: the members the tests judge. */
const RecordedDoctrine = Schema.Struct({
  doctrine: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        kind: Schema.String,
        path: Schema.optionalKey(Schema.String),
        sha256: Schema.String,
      }),
    ),
  ),
});
type RecordedSource = NonNullable<typeof RecordedDoctrine.Type.doctrine>[number];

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

const SESSION = "7d3e9b10-aaaa-4bbb-8ccc-0123456789ab";

/** The fake provider answers each invocation with the next document, the last one for any more. */
function answers(...documents: readonly unknown[]): void {
  fake.setScripts(
    documents.map((document) => ({
      sessionId: SESSION,
      finalText: JSON.stringify(document),
    })),
  );
}

/** The prompt of the nth invocation of the fake provider, as it read it on stdin. */
function promptOf(nth: number): string {
  const trace = fake.traces()[nth];
  if (trace === undefined) throw new Error(`the fake provider was not invoked ${nth + 1} times`);
  return trace.stdin;
}

/** The files a command's output reports for the artifact it committed: the .md and its sidecar. */
function committedArtifact(directory: "specs" | "plans"): string {
  const names = git("ls-tree", "-r", "--name-only", "HEAD", `docs/${directory}/`)
    .split("\n")
    .filter((name) => name.endsWith(".md"));
  const [name] = names;
  if (name === undefined) throw new Error(`no ${directory} artifact was committed`);
  return name;
}

/** The key a command's `record …` line names. */
function recordKeyOf(output: string, family: "authoring" | "revision"): string {
  const match = new RegExp(`^record\\s+(${family}/\\S+)$`, "m").exec(output);
  const key = match?.[1];
  if (key === undefined) throw new Error(`no ${family} record line in:\n${output}`);
  return key;
}

function recordedDoctrine(key: string): readonly RecordedSource[] {
  const manifest = Schema.decodeUnknownSync(RecordedDoctrine)(
    JSON.parse(git("show", `${RECORDS_BRANCH}:${key}/record.json`)),
  );
  if (manifest.doctrine === undefined) throw new Error(`record ${key} carries no doctrine`);
  return manifest.doctrine;
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "phax-doctrine-authoring-")));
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
  put("brief.md", BRIEF);
  put("amendment.md", AMENDMENT);
});

afterEach(() => {
  removeTempDir(base);
});

describe(
  "headless authoring and revision follow the doctrine of the project",
  { timeout: 120_000 },
  () => {
    it.fails("ac-replace-whole: a project spec doctrine replaces the default whole", () => {
      writeConfig(false);
      const projectDoctrine =
        "Zebra rule: every requirement names a zebra.\nGiraffe rule: every surface is tall.\n";
      const defaultDoctrine = bundledSkill("phax-spec-doctrine");
      const contract = bundledSkill("phax-spec");
      // The project text shares no line with the default doctrine of the bundle.
      const defaultLines = new Set(linesOf(defaultDoctrine));
      expect(linesOf(projectDoctrine).filter((line) => defaultLines.has(line))).toEqual([]);
      put(".phax/doctrine/spec.md", projectDoctrine);
      commitAll("project doctrine");
      answers(SPEC_DOCUMENT);

      const result = runCli(
        "artifact",
        "new",
        "spec",
        "my-feature",
        "--headless",
        "--brief",
        "brief.md",
      );

      expect(result.status).toBe(0);
      const prompt = promptOf(0);
      expect(prompt).toContain(projectDoctrine);
      // What the default doctrine says and the contract does not is nowhere in the prompt.
      const contractLines = new Set(linesOf(contract));
      const doctrineOnly = linesOf(defaultDoctrine).filter((line) => !contractLines.has(line));
      expect(doctrineOnly.length).toBeGreaterThan(0);
      const promptLines = new Set(linesOf(prompt));
      expect(doctrineOnly.filter((line) => promptLines.has(line))).toEqual([]);
    });

    it.fails("ac-empty-refused: a whitespace-only plan doctrine stops the command before any agent", () => {
      writeConfig(false);
      put(".phax/doctrine/plan.md", "  \n\t\n\n");
      commitAll("empty plan doctrine");
      const head = git("rev-parse", "HEAD");
      answers(PLAN_DOCUMENT);

      const result = runCli(
        "artifact",
        "new",
        "plan",
        "my-feature",
        "--headless",
        "--brief",
        "brief.md",
      );

      expect(result.status).not.toBe(0);
      const output = `${result.stdout}\n${result.stderr}`;
      expect(output).toContain(".phax/doctrine/plan.md");
      expect(output).toMatch(/\bempty\b/);
      expect(fake.invocations()).toEqual([]);
      expect(git("status", "--porcelain")).toBe("");
      expect(git("rev-parse", "HEAD")).toBe(head);
    });

    it.fails("ac-unreadable-flag: a --doctrine file that cannot be read stops the revision before any agent", () => {
      writeConfig(false);
      commitAll("config");
      answers(PLAN_DOCUMENT, PLAN_DOCUMENT_REVISED);
      const authored = runCli(
        "artifact",
        "new",
        "plan",
        "my-feature",
        "--headless",
        "--brief",
        "brief.md",
      );
      expect(authored.status).toBe(0);
      const plan = committedArtifact("plans");
      const invoked = fake.invocations().length;
      const head = git("rev-parse", "HEAD");

      const result = runCli(
        "artifact",
        "revise",
        plan,
        "--amendment",
        "amendment.md",
        "--by",
        "operator",
        "--doctrine",
        "missing.md",
      );

      expect(result.status).not.toBe(0);
      expect(`${result.stdout}\n${result.stderr}`).toContain("missing.md");
      expect(fake.invocations()).toHaveLength(invoked);
      expect(git("rev-parse", "HEAD")).toBe(head);
    });

    it.fails("ac-flag-appended: the --doctrine file follows the project doctrine under a heading naming it", () => {
      writeConfig(false);
      const projectDoctrine = "Zebra rule: every phase names a zebra.\n";
      const sessionDoctrine = "Giraffe note: this feature is tall.\n";
      put(".phax/doctrine/plan.md", projectDoctrine);
      put("notes/this-feature.md", sessionDoctrine);
      commitAll("doctrine and notes");
      answers(PLAN_DOCUMENT);

      const result = runCli(
        "artifact",
        "new",
        "plan",
        "my-feature",
        "--headless",
        "--brief",
        "brief.md",
        "--doctrine",
        "notes/this-feature.md",
      );

      expect(result.status).toBe(0);
      const prompt = promptOf(0);
      const project = prompt.indexOf(projectDoctrine);
      expect(project).toBeGreaterThanOrEqual(0);
      const heading = /^#{1,6} .*notes\/this-feature\.md.*$/m.exec(prompt);
      expect(heading).not.toBeNull();
      const headingAt = heading?.index ?? -1;
      expect(headingAt).toBeGreaterThan(project);
      const file = prompt.indexOf(sessionDoctrine, headingAt);
      expect(file).toBeGreaterThan(headingAt);
    });

    it.fails("ac-record-authoring: the authoring and the revision record name the project doctrine and the session file", () => {
      writeConfig(true);
      const projectDoctrine = Buffer.from("Zebra rule: every requirement names a zebra.\n");
      const sessionDoctrine = Buffer.from("Giraffe note: this feature is tall.\n");
      put(".phax/doctrine/spec.md", projectDoctrine.toString());
      put("notes/x.md", sessionDoctrine.toString());
      commitAll("doctrine and notes");
      answers(SPEC_DOCUMENT, SPEC_DOCUMENT_REVISED);

      /** The record's doctrine: the kinds first, then the paths, then the hashes of the files. */
      const expectBothSources = (key: string): void => {
        const sources = recordedDoctrine(key);
        expect(sources.map((source) => source.kind)).toEqual(["project", "file"]);
        expect(sources.map((source) => source.path)).toEqual([
          ".phax/doctrine/spec.md",
          "notes/x.md",
        ]);
        expect(sources.map((source) => source.sha256)).toEqual([
          sha256Of(projectDoctrine),
          sha256Of(sessionDoctrine),
        ]);
      };

      const authored = runCli(
        "artifact",
        "new",
        "spec",
        "my-feature",
        "--headless",
        "--brief",
        "brief.md",
        "--doctrine",
        "notes/x.md",
      );
      expect(authored.status).toBe(0);
      // Each record is read as soon as its command ends: in this repository the records branch
      // holds only the folder of the latest record.
      expectBothSources(recordKeyOf(authored.stdout, "authoring"));

      const revised = runCli(
        "artifact",
        "revise",
        committedArtifact("specs"),
        "--amendment",
        "amendment.md",
        "--by",
        "operator",
        "--doctrine",
        "notes/x.md",
      );
      expect(revised.status).toBe(0);
      expectBothSources(recordKeyOf(revised.stdout, "revision"));
    });
  },
);
