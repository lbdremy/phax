// The `next` of the setup, records, review and publication commands, through the CLI run from
// source. Each test works in its own temporary repository and phax home. The run that
// `review-compliance` and `publish-pr` read is one `phax run` made with a fake `claude`; `gh` is a
// script that opens no pull request anywhere. Every plan is made up. A plan's title is `Foo`, so its
// run is `foo`, of the project `acme`.
//   ac-setup, ac-review-compliance and ac-text-same.
import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Schema } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commandLine } from "../../src/domain/nextSteps/render.js";
import { NextStep } from "../../src/schemas/nextStep.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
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
import { initTestRepo } from "../helpers/testRepo.js";
import {
  createPreflightRepo,
  git,
  type PreflightRepo,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";

const SESSION = "7d3e9b10-aaaa-4bbb-8ccc-0123456789ab";
const PR_URL = "https://github.com/owner/repo/pull/7";

/** A 0.47 phax.json: `$schema` names the local schema and `version` is 1. */
const OLDER_PHAX_JSON = `{
  "$schema": "./phax.schema.json",
  "version": 1,
  "name": "garden",
  "beforeGate": [],
  "gateProfiles": {
    "standard": {
      "protectedPaths": [],
      "beforeGate": [],
      "steps": [{ "command": "true", "surface": "local", "firing": "every-phase" }]
    }
  },
  "publish": { "auto": false }
}
`;

const COMPLIANCE_ANSWER = JSON.stringify({
  $schema: schemaUrl("compliance-review-answer", CURRENT_STAMPS["compliance-review-answer"]),
  verdict: "conformant-with-deviations",
  summary: "One deviation.",
  perPhase: [
    {
      phaseId: "phase-01",
      verdict: "conformant-with-deviations",
      findings: [{ dimension: "files", severity: "deviation", message: "An extra file." }],
    },
  ],
  unplannedChanges: [],
  unmetPromises: [],
  attentionPoints: [],
  pointers: [],
});

const decodeAnswer = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ next: Schema.Array(NextStep) })),
);

const commands = (steps: ReadonlyArray<NextStep>) =>
  steps.map(({ argv }) => (argv === null ? null : commandLine(argv)));

describe("the next of the setup, records and review commands", { timeout: 180_000 }, () => {
  let restoreGit: () => void;
  let restoreHome: () => void;
  let root: string;
  let cli: FakeProviderCli;
  let project: PreflightRepo | undefined;

  /** Runs `phax` with the test's own phax home and the fake executables on PATH. */
  const runPhax = (cwd: string, ...args: readonly string[]): BoundedExit => {
    const own = phaxHomeEnv();
    return boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
      boundMs: CLI_BOUND_MS,
      cwd,
      env: { ...own, ...cli.env, HOME: own["HOME"] },
    });
  };

  const succeeds = (cwd: string, ...args: readonly string[]): BoundedExit => {
    const call = runPhax(cwd, ...args);
    expect(call.status, call.stderr).toBe(0);
    return call;
  };

  const nextOf = (cwd: string, ...args: readonly string[]) =>
    decodeAnswer(succeeds(cwd, ...args, "--json").stdout).next;

  /** A temporary git repository holding only the files given. */
  const scratchRepo = (files: Readonly<Record<string, string>> = {}): string => {
    const repo = realpathSync(mkdtempSync(join(root, "repo-")));
    initTestRepo(repo, {
      initialBranch: "main",
      identity: { name: "phax test", email: "test@phax.test" },
    });
    for (const [path, content] of Object.entries(files)) writeFileSync(join(repo, path), content);
    return repo;
  };

  beforeEach(() => {
    restoreGit = isolateGit();
    restoreHome = isolatePhaxHome().restore;
    root = realpathSync(mkdtempSync(join(tmpdir(), "phax-next-setup-")));
    cli = makeFakeProviderCli(root);
    const gh = join(cli.binDir, "gh");
    writeFileSync(
      gh,
      [
        `#!${process.execPath}`,
        "const [group, verb] = process.argv.slice(2);",
        'if (group === "pr" && verb === "list") process.stdout.write("[]");',
        `if (group === "pr" && verb === "create") process.stdout.write("${PR_URL}\\n");`,
        'if (process.argv.includes("defaultBranchRef")) process.stdout.write("main\\n");',
        "",
      ].join("\n"),
    );
    chmodSync(gh, 0o755);
    project = undefined;
  });

  afterEach(() => {
    removePreflightRepo(project);
    removeTempDir(root);
    restoreHome();
    restoreGit();
  });

  it("answers init with the check of the configuration", () => {
    const next = nextOf(scratchRepo(), "init", "--yes");

    expect(commands(next)).toEqual(["phax validate"]);
    expect(next).toEqual(declaredSteps("init", { created: true }));
  });

  it("answers records status without a local branch with the sync, in its text too", () => {
    project = createPreflightRepo({
      config: {
        records: { transcript: false, destination: { kind: "in-repo" }, autoPush: false },
      },
    });

    const next = nextOf(project.repo, "records", "status");

    expect(commands(next)).toEqual(["phax records sync"]);
    expect(next).toEqual(declaredSteps("records status", { "not-fetched": true }));
    expectTextNamesSteps(succeeds(project.repo, "records", "status").stdout, next);
  });

  it("answers records list without records with their configuration", () => {
    project = createPreflightRepo();

    const next = nextOf(project.repo, "records", "list");

    expect(commands(next)).toEqual(["phax records init"]);
    expectTextNamesSteps(succeeds(project.repo, "records", "list").stdout, next);
  });

  it("answers an upgrade with the check, and a current project with nothing", () => {
    const repo = scratchRepo({ "phax.json": OLDER_PHAX_JSON });

    expect(nextOf(repo, "schema", "upgrade")).toEqual(
      declaredSteps("schema upgrade", { upgraded: true }),
    );
    expect(nextOf(repo, "schema", "upgrade")).toEqual([]);
  });

  it("answers a probe by whether the enabled providers are the installed ones", () => {
    const answer = Schema.decodeUnknownSync(
      Schema.fromJsonString(
        Schema.Struct({
          providers: Schema.Array(
            Schema.Struct({ available: Schema.Boolean, enabled: Schema.Boolean }),
          ),
          next: Schema.Array(NextStep),
        }),
      ),
    )(succeeds(scratchRepo(), "agent", "probe", "--json").stdout);
    const differs = answer.providers.some(({ available, enabled }) => available !== enabled);

    expect(answer.next).toEqual(
      declaredSteps("agent probe", differs ? { differs: true } : { matches: true }),
    );
  });

  it("answers a compliance review with a finding, and a publication, with their steps", () => {
    project = createPreflightRepo({ files: { ".gitignore": ".phax-context/\n" } });
    const { repo } = project;
    const origin = join(root, "origin.git");
    git(["init", "-q", "--bare", origin], root);
    git(["remote", "add", "origin", origin], repo);
    git(["push", "-q", "origin", "main"], repo);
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
    succeeds(repo, "run", "--plan", "plan.md");

    const phaxJson = join(repo, "phax.json");
    writeFileSync(
      phaxJson,
      git(["show", "HEAD:phax.json"], repo).replace(
        /"compliance": \{\s*"enabled": false\s*\}/,
        '"compliance": { "enabled": true }',
      ),
    );
    cli.setScripts([{ sessionId: SESSION, finalText: COMPLIANCE_ANSWER }]);

    const reviewed = nextOf(repo, "review-compliance", "acme.foo");

    expect(commands(reviewed)).toEqual(["phax finding list foo"]);
    expect(reviewed).toEqual(declaredSteps("review-compliance", { findings: "foo" }));

    // A compliance finding is not a code review one: only the archive is left.
    const published = nextOf(repo, "publish-pr", "foo");
    expect(published).toEqual(declaredSteps("publish-pr", { "no-open-finding": "foo" }));
    expectTextNamesSteps(succeeds(repo, "publish-pr", "foo").stdout, published);
  });
});
