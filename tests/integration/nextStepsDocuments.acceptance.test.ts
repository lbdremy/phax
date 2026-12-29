// What the published documents of `phax artifact status`, `plans lint`, `plans overview` and
// `finding list` hold as next steps, through the CLI run from source. Each test has its own
// temporary git repository, state root and phax home, with a fake `claude` and a `gh` that always
// fails. Every spec, plan and finding is made up.
//   ac-specs-plans, ac-published-docs and ac-text-same.
//
// Frozen before these documents carry `next`: each test is expected to fail until they do.
//
// A document's release is read from its `$schema`, not from package.json: a format's stamp moves
// only when the format changes, so it stays behind the release once a later one opens.
import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Result, Schema } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serializeSidecar } from "../../src/domain/artifact/sidecar.js";
import { renderSpecBody } from "../../src/domain/authoring/renderSpec.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { decodeSpecDocumentFile } from "../../src/schemas/specDocument.js";
import { WIDGET_PLAN_REL, widgetPlanMd } from "../fixtures/commandAnswers/before.js";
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

/** The first release at which the four documents carry `next`. */
const FIRST_RELEASE = [0, 53, 0] as const;
const SPEC_PATH = "docs/specs/2611011200-garden-sync.md";
const SESSION = "7d3e9b10-aaaa-4bbb-8ccc-0123456789ab";
const PHASE_FILE = "src/step-01.ts";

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

// ── The world ──────────────────────────────────────────────────────────────

let restoreGit: (() => void) | undefined;
let restoreHome: (() => void) | undefined;
let cliRoot: string;
let cli: FakeProviderCli;
let repos: PreflightRepo[] = [];

beforeEach(() => {
  restoreGit = isolateGit();
  restoreHome = isolatePhaxHome().restore;
  cliRoot = realpathSync(mkdtempSync(join(tmpdir(), "phax-next-steps-documents-cli-")));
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
function runPhax(project: PreflightRepo, args: readonly string[]): BoundedExit {
  const own = phaxHomeEnv();
  return boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
    boundMs: CLI_BOUND_MS,
    cwd: project.repo,
    env: { ...own, ...cli.env, HOME: own["HOME"] },
  });
}

/** Runs a `phax` call that must succeed: a failure is a broken setup, not the contract. */
function succeed(project: PreflightRepo, args: readonly string[]): BoundedExit {
  const call = runPhax(project, args);
  if (call.status !== 0) {
    throw new Error(
      `phax ${args.join(" ")} exited ${call.status}:\n${call.stdout}\n${call.stderr}`,
    );
  }
  return call;
}

/** A committed repository holding phax.json and the given files. */
function newProject(files: Readonly<Record<string, string>> = {}): PreflightRepo {
  const project = createPreflightRepo({ files });
  repos.push(project);
  return project;
}

// ── The states ─────────────────────────────────────────────────────────────

/** A project whose Draft plan lints without error. */
const draftPlanProject = (): PreflightRepo => newProject({ [WIDGET_PLAN_REL]: widgetPlanMd() });

/** A project whose plan lints without error and was approved through phax. */
function approvedPlanProject(): PreflightRepo {
  const project = draftPlanProject();
  succeed(project, ["artifact", "approve", WIDGET_PLAN_REL, "--by", "operator"]);
  return project;
}

/** A project holding a headless Draft spec with the open question `q-cadence`. */
function draftSpecProject(): PreflightRepo {
  const document = Result.getOrThrow(decodeSpecDocumentFile(SPEC_DOCUMENT));
  return newProject({
    [SPEC_PATH]:
      "---\nstatus: Draft\ndate: 2026-11-01\naudience: maintainers\nscope: garden\n---\n" +
      renderSpecBody(document),
    [SPEC_PATH.replace(/\.md$/, ".json")]: serializeSidecar({ kind: "spec", document }),
  });
}

/** A run `foo` in review whose code review, at the run's end, reported one finding. */
function reviewedRunProject(): PreflightRepo {
  cli.setScripts([
    {
      sessionId: SESSION,
      finalText: "",
      writeFile: { path: PHASE_FILE, content: "export const step = 1;\n" },
    },
    // The handoff turn: the Markdown handoff the fake fills phax's draft from.
    {
      sessionId: SESSION,
      finalText: "",
      writeFile: {
        path: ".phax-context/phase-handoff.md",
        content: "- phase-01 delivered its step.\n",
      },
    },
    {
      sessionId: SESSION,
      finalText: JSON.stringify({
        $schema: schemaUrl("code-review-answer", CURRENT_STAMPS["code-review-answer"]),
        findings: [
          {
            severity: "bug",
            file: PHASE_FILE,
            line: 1,
            message: "The step is never read.",
            lens: "core",
            escape: "omission",
            criterion: null,
            suggestion: "Cover it with a test.",
          },
        ],
      }),
    },
  ]);
  const project = newProject({
    "phax.json": JSON.stringify({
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
      review: { compliance: { enabled: false }, code: { enabled: true } },
    }),
    ".gitignore": ".phax-context/\n",
  });
  succeed(project, ["run", "--plan", "plan.md", "--json"]);
  return project;
}

// ── Reading what phax wrote ────────────────────────────────────────────────

const isRecord = Schema.is(Schema.Record(Schema.String, Schema.Unknown));

/** The one document on stdout of a call that succeeded. */
function documentOf(
  project: PreflightRepo,
  args: readonly string[],
): Readonly<Record<string, unknown>> {
  const call = succeed(project, [...args, "--json"]);
  const document = JSON.parse(call.stdout) as unknown;
  if (!isRecord(document))
    throw new Error(`expected a JSON object on stdout, got:\n${call.stdout}`);
  return document;
}

/** The entry at `index` of `next`, or undefined when there is none. */
function stepAt(next: unknown, index: number): unknown {
  return Array.isArray(next) ? (next[index] as unknown) : undefined;
}

/** The argv of each entry of a document's `next`. */
function argvsOf(next: ReadonlyArray<unknown>): ReadonlyArray<{ argv: readonly string[] | null }> {
  return next.map((step) => {
    const argv = isRecord(step) ? step["argv"] : undefined;
    if (argv === null) return { argv };
    if (!Array.isArray(argv) || !argv.every((word) => typeof word === "string")) {
      throw new Error(`a step of next has no argv: ${JSON.stringify(step)}`);
    }
    return { argv };
  });
}

/** Holds a document's `$schema` to its format, at `FIRST_RELEASE` or later. */
function expectPublished(document: Readonly<Record<string, unknown>>, format: string): void {
  const url = document["$schema"];
  if (typeof url !== "string") throw new Error(`the ${format} document has no $schema`);
  const match = /^https:\/\/docs\.phax\.run\/schemas\/([a-z-]+)\/(\d+)\.(\d+)\.(\d+)\.json$/.exec(
    url,
  );
  if (match === null) throw new Error(`not a schema URL: ${url}`);
  expect.soft(match[1], url).toBe(format);
  const release = [Number(match[2]), Number(match[3]), Number(match[4])];
  // Major, then minor, then patch: the first that differs decides.
  const differs = FIRST_RELEASE.findIndex((part, i) => release[i] !== part);
  const atLeast = differs === -1 || (release[differs] ?? 0) > (FIRST_RELEASE[differs] ?? 0);
  expect.soft(atLeast, `${url} is at release ${FIRST_RELEASE.join(".")} or later`).toBe(true);
}

// ── The tests ──────────────────────────────────────────────────────────────

describe("the next steps of the published documents", { timeout: 180_000 }, () => {
  it.fails("plans lint on an Approved plan answers the run alone", () => {
    const project = approvedPlanProject();

    const document = documentOf(project, ["plans", "lint", WIDGET_PLAN_REL]);

    expect(document["next"]).toStrictEqual([
      {
        argv: ["phax", "run", "--plan", WIDGET_PLAN_REL],
        why: expect.any(String),
        approval: "none",
      },
    ]);
  });

  it.fails("artifact status on a Draft spec with an open question answers the two ways to decide", () => {
    const project = draftSpecProject();

    const document = documentOf(project, ["artifact", "status", SPEC_PATH]);

    expectPublished(document, "artifact-status");
    const next = document["next"];
    expect.soft(stepAt(next, 0)).toMatchObject({
      argv: ["phax", "artifact", "decide", SPEC_PATH],
      approval: "operator",
    });
    expect.soft(stepAt(next, 1)).toMatchObject({ argv: null, approval: "operator" });
  });

  it.fails("the plan-overview, plan-lint and finding-list documents carry next", () => {
    const overview = documentOf(draftPlanProject(), ["plans", "overview", WIDGET_PLAN_REL]);
    const lint = documentOf(approvedPlanProject(), ["plans", "lint", WIDGET_PLAN_REL]);
    const findings = documentOf(reviewedRunProject(), ["finding", "list", "foo"]);
    const reported = findings["findings"];
    if (!Array.isArray(reported) || reported.length !== 1) {
      throw new Error(`the run has no single finding: ${JSON.stringify(findings)}`);
    }

    for (const [format, document] of [
      ["plan-overview", overview],
      ["plan-lint", lint],
      ["finding-list", findings],
    ] as const) {
      expect.soft(document["next"], `the next of ${format}`).toBeInstanceOf(Array);
      expectPublished(document, format);
    }
  });

  it.fails("the text of plans lint names exactly the steps of its --json next", () => {
    const project = approvedPlanProject();

    const next = documentOf(project, ["plans", "lint", WIDGET_PLAN_REL])["next"];
    const text = succeed(project, ["plans", "lint", WIDGET_PLAN_REL]);

    expect(next).toBeInstanceOf(Array);
    const steps = argvsOf(Array.isArray(next) ? next : []);
    expect(steps.length).toBeGreaterThan(0);
    expectTextNamesSteps(text.stdout, steps);
  });
});
