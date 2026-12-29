// The `next` of `phax unlock`, `phax archive`, `phax prune` and `phax handoff add`, through the
// CLI run from source. The run is one `phax run` made in a temporary git repository, state root and
// phax home, with a fake `claude` and a `gh` that always fails. Every plan is made up. A plan's
// title is `Foo`, so its run is `foo`, of the project `acme`. Tags stand for the merge of its
// branches, so that `phax prune` would delete it.
import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Schema } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commandLine } from "../../src/domain/nextSteps/render.js";
import { NextStep } from "../../src/schemas/nextStep.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { makePhaseWorktree } from "../fixtures/handoff/phaseWorktree.js";
import {
  type BoundedExit,
  boundedSpawn,
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  cliArgs,
} from "../helpers/boundedSpawn.js";
import { declaredSteps } from "../helpers/declaredSteps.js";
import { type FakeProviderCli, makeFakeProviderCli } from "../helpers/fakeProviderCli.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome, phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { expectTextNamesSteps } from "../helpers/nextStepsText.js";
import { removeTempDir } from "../helpers/tempGit.js";
import {
  createPreflightRepo,
  git,
  type PreflightRepo,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";

const SESSION = "7d3e9b10-aaaa-4bbb-8ccc-0123456789ab";

const decodeAnswer = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ next: Schema.Array(NextStep) })),
);

/** Each step as its command line, with its mark. */
const said = (steps: ReadonlyArray<NextStep>) =>
  steps.map(({ argv, why, approval }) => [argv === null ? why : commandLine(argv), approval]);

describe("the next of the lifecycle and handoff commands", { timeout: 180_000 }, () => {
  let restoreGit: () => void;
  let restoreHome: () => void;
  let cliRoot: string;
  let cli: FakeProviderCli;
  /** Its run `foo` is in review, its branches kept by tags. */
  let project: PreflightRepo;

  /** Runs `phax` with the test's own phax home and the fake executables on PATH. */
  const runPhax = (cwd: string, ...args: readonly string[]): BoundedExit => {
    const own = phaxHomeEnv();
    return boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
      boundMs: CLI_BOUND_MS,
      cwd,
      env: { ...own, ...cli.env, HOME: own["HOME"] },
    });
  };

  const succeeds = (...args: readonly string[]): BoundedExit => {
    const call = runPhax(project.repo, ...args);
    expect(call.status, call.stderr).toBe(0);
    return call;
  };

  const nextOf = (...args: readonly string[]) =>
    decodeAnswer(succeeds(...args, "--json").stdout).next;

  beforeEach(() => {
    restoreGit = isolateGit();
    restoreHome = isolatePhaxHome().restore;
    cliRoot = realpathSync(mkdtempSync(join(tmpdir(), "phax-next-lifecycle-")));
    cli = makeFakeProviderCli(cliRoot);
    const gh = join(cli.binDir, "gh");
    writeFileSync(gh, `#!${process.execPath}\nprocess.exitCode = 1;\n`);
    chmodSync(gh, 0o755);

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
    project = createPreflightRepo({
      files: {
        "phax.json": `${JSON.stringify(phaxJson, null, 2)}\n`,
        ".gitignore": ".phax-context/\n",
      },
    });
    cli.setScripts([
      {
        sessionId: SESSION,
        finalText: "",
        writeFile: { path: "src/step-01.ts", content: "export const step = 1;\n" },
      },
      {
        sessionId: SESSION,
        finalText: "",
        writeFile: { path: ".phax-context/phase-handoff.md", content: "- Delivered its step.\n" },
      },
    ]);
    succeeds("run", "--plan", "plan.md");
    const branches = git(
      ["for-each-ref", "--format=%(refname:short)", "refs/heads/phax"],
      project.repo,
    )
      .split("\n")
      .filter((branch) => branch !== "");
    branches.forEach((branch, at) => git(["tag", `kept-${at}`, branch], project.repo));
  }, 180_000);

  afterEach(() => {
    removePreflightRepo(project);
    removeTempDir(cliRoot);
    restoreHome();
    restoreGit();
  });

  it("answers an unlock with where the run stands, and nothing when there was no lock", () => {
    expect(nextOf("unlock", "foo")).toEqual([]);
    expect(nextOf("unlock", "foo", "--force")).toEqual(declaredSteps("unlock", { removed: "foo" }));
  });

  it("answers an archive with the preview of its prune, and that preview with the prune", () => {
    expect(nextOf("archive", "foo")).toEqual(
      declaredSteps("archive", { archived: { run: "foo" } }),
    );

    const preview = ["prune", "foo", "--dry-run"];
    const next = nextOf(...preview);
    expect(said(next)).toEqual([["phax prune foo --yes", "operator"]]);
    expect(next[0]?.argv).not.toContain("--force");
    // The qualified name of a run answers the same step as its short name.
    expect(nextOf("prune", "acme.foo", "--dry-run")).toEqual(next);
    const { stdout, stderr } = succeeds(...preview);
    expectTextNamesSteps(`${stdout}\n${stderr}`, next);
  });

  it("answers a handoff entry, inside a phase worktree, with the handoff check", () => {
    const world = makePhaseWorktree();
    try {
      const call = runPhax(world.worktree, "handoff", "add", "delivered", "x", "--json");
      expect(call.status, call.stderr).toBe(0);
      expect(said(decodeAnswer(call.stdout).next)).toEqual([["phax handoff check", "none"]]);
    } finally {
      world.remove();
    }
  });
});
