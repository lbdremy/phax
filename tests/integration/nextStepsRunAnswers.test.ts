// The `next` of the commands that report where a run stands, through the CLI run from source: the
// dry run of `phax run`, `phax reset-phase` and `phax session-info`. Every run is one `phax run`
// made in a temporary git repository, state root and phax home, with a fake `claude` and a `gh`
// that always fails. Every plan and finding is made up. A plan's title is `Foo`, so its run is
// `foo`, of the project `acme`.
import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Schema } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commandLine } from "../../src/domain/nextSteps/render.js";
import { NextStep } from "../../src/schemas/nextStep.js";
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
import { expectTextNamesSteps } from "../helpers/nextStepsText.js";
import { removeTempDir } from "../helpers/tempGit.js";
import {
  createPreflightRepo,
  type PreflightRepo,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";

const SESSION = "7d3e9b10-aaaa-4bbb-8ccc-0123456789ab";
const PHASE_FILE = "src/step-01.ts";

const decodeAnswer = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ next: Schema.Array(NextStep) })),
);
const decodeOutcome = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({ outcome: Schema.Struct({ next: Schema.Array(NextStep) }) }),
  ),
);

/** Each step as its command line, or its why when it has none, with its mark. */
const said = (steps: ReadonlyArray<NextStep>) =>
  steps.map(({ argv, why, approval }) => [argv === null ? why : commandLine(argv), approval]);

describe("the next of the commands that report a run", { timeout: 180_000 }, () => {
  let restoreGit: () => void;
  let restoreHome: () => void;
  let cliRoot: string;
  let cli: FakeProviderCli;
  /** Its run `foo` failed: the phase made none of its planned changes. */
  let failed: PreflightRepo;
  /** Its run `foo` is in review, with one open finding. */
  let reviewed: PreflightRepo;

  const newProject = (): PreflightRepo => {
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
      publish: { auto: false },
      review: { compliance: { enabled: false }, code: { enabled: false } },
    };
    return createPreflightRepo({
      files: {
        "phax.json": `${JSON.stringify(phaxJson, null, 2)}\n`,
        ".gitignore": ".phax-context/\n",
      },
    });
  };

  /** Runs `phax` with the test's own phax home and the fake executables on PATH. */
  const runPhax = (project: PreflightRepo, ...args: readonly string[]): BoundedExit => {
    const own = phaxHomeEnv();
    return boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
      boundMs: CLI_BOUND_MS,
      cwd: project.repo,
      env: { ...own, ...cli.env, HOME: own["HOME"] },
    });
  };

  const succeeds = (project: PreflightRepo, ...args: readonly string[]): BoundedExit => {
    const call = runPhax(project, ...args);
    expect(call.status, call.stderr).toBe(0);
    return call;
  };

  const nextOf = (project: PreflightRepo, ...args: readonly string[]) =>
    decodeAnswer(succeeds(project, ...args, "--json").stdout).next;
  const outcomeNextOf = (project: PreflightRepo, ...args: readonly string[]) =>
    decodeOutcome(succeeds(project, ...args, "--json").stdout).outcome.next;

  /** Holds the text of a call to the steps of its `--json` answer, which it returns. */
  const answersInText = (
    project: PreflightRepo,
    steps: ReadonlyArray<NextStep>,
    ...args: readonly string[]
  ): ReadonlyArray<NextStep> => {
    const { stdout, stderr } = succeeds(project, ...args);
    expectTextNamesSteps(`${stdout}\n${stderr}`, steps);
    return steps;
  };

  beforeAll(() => {
    restoreGit = isolateGit();
    restoreHome = isolatePhaxHome().restore;
    cliRoot = realpathSync(mkdtempSync(join(tmpdir(), "phax-next-run-answers-")));
    cli = makeFakeProviderCli(cliRoot);
    const gh = join(cli.binDir, "gh");
    writeFileSync(gh, `#!${process.execPath}\nprocess.exitCode = 1;\n`);
    chmodSync(gh, 0o755);

    failed = newProject();
    cli.setScript({ sessionId: SESSION, finalText: "Nothing to change." });
    expect(runPhax(failed, "run", "--plan", "plan.md").status).not.toBe(0);

    reviewed = newProject();
    const phaseTurn = {
      sessionId: SESSION,
      finalText: "",
      writeFile: { path: PHASE_FILE, content: "export const step = 1;\n" },
    };
    cli.setScripts([
      // The fake counts every invocation: those the failed run made are skipped.
      ...cli.invocations().map(() => phaseTurn),
      phaseTurn,
      {
        sessionId: SESSION,
        finalText: "",
        writeFile: { path: ".phax-context/phase-handoff.md", content: "- Delivered its step.\n" },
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
    succeeds(reviewed, "run", "--plan", "plan.md");
    succeeds(reviewed, "review-code", "foo", "--headless");
  }, 180_000);

  afterAll(() => {
    removePreflightRepo(failed);
    removePreflightRepo(reviewed);
    removeTempDir(cliRoot);
    restoreHome();
    restoreGit();
  });

  it("answers a dry run with the run it previews", () => {
    const project = newProject();
    try {
      const dryRun = ["run", "--plan", "plan.md", "--dry-run"];
      const next = outcomeNextOf(project, ...dryRun);

      expect(said(next)).toEqual([["phax run --plan plan.md", "none"]]);
      answersInText(project, next, ...dryRun);
    } finally {
      removePreflightRepo(project);
    }
  });

  it("answers the preview of a reset with that reset, which a person must agree to", () => {
    const preview = ["reset-phase", "foo", "phase-01", "--dry-run"];
    const next = outcomeNextOf(failed, ...preview);

    expect(said(next)).toEqual([["phax reset-phase foo phase-01 --yes", "operator"]]);
    answersInText(failed, next, ...preview);
  });

  it("answers a failed run with its reset, its resume and its session", () => {
    const next = nextOf(failed, "session-info", "foo");

    expect(said(next)).toEqual([
      ["phax reset-phase foo phase-01 --yes", "operator"],
      ["phax resume foo --yes", "none"],
      ["phax enter-phase foo phase-01", "none"],
    ]);
    answersInText(failed, next, "session-info", "foo");
  });

  it("answers a run in review with the steps its resume answers, its open finding first", () => {
    const next = nextOf(reviewed, "session-info", "foo");

    expect(next).toEqual(outcomeNextOf(reviewed, "resume", "foo"));
    expect(next[0]?.why).toContain("phax finding fix foo F1 ");
    answersInText(reviewed, next, "session-info", "foo");
  });

  it("answers the same steps to the short and to the qualified name of a run", () => {
    expect(nextOf(failed, "session-info", "acme.foo")).toEqual(
      nextOf(failed, "session-info", "foo"),
    );
    expect(nextOf(reviewed, "session-info", "acme.foo")).toEqual(
      nextOf(reviewed, "session-info", "foo"),
    );
  });
});
