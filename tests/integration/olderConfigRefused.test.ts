/**
 * Acceptance tests of the older-shape refusals (spec stamped-phax-json §5.8, §5.19, §6), frozen by
 * phase-04 and passed by phase-05.
 *
 * ac-older-refused: a project whose phax.json and phax.local.json are in the 0.47 shape (an integer
 * `version`, `$schema` naming the local phax.schema.json or none) stops `phax validate`,
 * `phax plans lint` and `phax run` with exit 2 before any other check: one message names each older
 * layer and `phax schema upgrade`, never the stamped global overlay nor the pipe the project also
 * gets wrong, and nothing is written. Each command is spawned as a process (`tsx src/cli/main.ts`)
 * in its own temporary repository, PHAX_HOME and HOME.
 *
 * ac-snapshot-older: a paused run whose config-snapshot.json holds a project layer in the 0.47
 * shape is not resumed: `phax resume --yes` exits 2 naming config-snapshot.json, its project layer
 * and `--reload-config`, and leaves the run folder as it was; `--reload-config` then resumes and
 * stamps the reloaded project layer. The run is a current run made by `phax run`
 * (tests/helpers/recordedRunFixture.ts), driven in process with the fixture's fake provider.
 *
 * Today the 0.47 layers are still read (the transitional read of phases 01 to 04): the project
 * is refused for its pipe instead, and the snapshot resumes. Every test carries `it.fails` until
 * phase-05 refuses them. Only exit codes, named files and commands, and the absence of writes are
 * asserted, never a sentence.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import {
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  GIT_BOUND_MS,
  boundedOutput,
  boundedSpawn,
  cliArgs,
} from "../helpers/boundedSpawn.js";
import { stampedOverlay } from "../helpers/configLayers.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome, phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { parseJsonObject } from "../helpers/legacyRunFixture.js";
import { createRecordedRun, type RecordedRun } from "../helpers/recordedRunFixture.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// No provider CLI is reachable in process: every session is played by the fixture's fake provider.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const { Layer } = await import("effect");
  const { Backend } = await import("../../src/ports/backend.js");
  const { recordedRunBackend } = await import("../helpers/recordedRunFixture.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn(() => Layer.succeed(Backend, recordedRunBackend())),
  };
});

/** The producer of the before-gate pipe phax refuses: `<report>` is a placeholder, never a word
 *  of a command. */
const REFUSED_PRODUCER = "oxlint -f json <report>";

/** A 0.47 phax.json, frozen with this file: `$schema` names the local phax.schema.json and
 *  `version` is 1. Its before-gate step `prune-lint` pipes a producer phax refuses. */
function olderPhaxJson(namespace: string): string {
  return (
    JSON.stringify(
      {
        $schema: "./phax.schema.json",
        version: 1,
        name: namespace,
        beforeGate: [
          {
            id: "prune-lint",
            command: {
              pipe: [REFUSED_PRODUCER, "holdline oxlint prune --from HEAD"],
              exit: "last",
            },
          },
        ],
        gateProfiles: {
          standard: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "true", surface: "local", firing: "every-phase" }],
          },
        },
        publish: { auto: false },
        review: { compliance: { enabled: false } },
      },
      null,
      2,
    ) + "\n"
  );
}

/** A 0.47 phax.local.json, frozen with this file: no `$schema`. */
function olderLocalJson(stateRoot: string): string {
  return JSON.stringify({ state: { root: stateRoot } }, null, 2) + "\n";
}

const APPROVED_PLAN = [
  "---",
  "status: Approved",
  "source-spec: null",
  "---",
  "# Garden sync",
  "",
  "## Gate profile",
  "",
  "`standard`",
  "",
  "## Required commands",
  "",
  "- (none)",
  "",
  "## phase-01 — Sync the beds {#phase-01-sync}",
  "",
  "**Recommended model:** claude-opus-5-5",
  "**Recommended effort:** medium",
  "",
  "### Planned files to create",
  "",
  "- `src/beds.ts`",
  "",
  "### Planned files to edit",
  "",
  "- (none)",
  "",
  "### Optional files that may be edited",
  "",
  "- (none)",
  "",
  "### Commit subject",
  "",
  "`feat: sync the beds`",
  "",
  "### Commit body",
  "",
  "Syncs the beds.",
  "",
].join("\n");

/** Every file under `dir`, by its path relative to `dir`, with the sha256 of its content. */
function hashedTree(dir: string): Readonly<Record<string, string>> {
  const hashes: Record<string, string> = {};
  const walk = (folder: string): void => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) walk(path);
      else
        hashes[relative(dir, path)] = createHash("sha256").update(readFileSync(path)).digest("hex");
    }
  };
  walk(dir);
  return hashes;
}

describe("a 0.47 project is refused before any other check (ac-older-refused)", () => {
  let restoreGit: () => void;
  let isolation: ReturnType<typeof isolatePhaxHome>;
  const dirs: string[] = [];

  const tempDir = (prefix: string): string => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
    dirs.push(dir);
    return dir;
  };

  beforeEach(() => {
    restoreGit = isolateGit();
    isolation = isolatePhaxHome();
  });

  afterEach(() => {
    isolation.restore();
    restoreGit();
    for (const dir of dirs.splice(0)) removeTempDir(dir);
  });

  interface OlderProject {
    readonly repo: string;
    readonly stateRoot: string;
    readonly phaxHome: string;
  }

  /** A garden project committed with a 0.47 phax.json and an Approved plan, a 0.47
   *  phax.local.json (excluded), and a PHAX_HOME whose config.json is stamped. */
  function olderProject(): OlderProject {
    const repo = tempDir("phax-older-config-repo-");
    const stateRoot = tempDir("phax-older-config-state-");
    const phaxHome = tempDir("phax-older-config-home-");
    const git = (...args: string[]) =>
      boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repo });
    initTestRepo(repo, {
      initialBranch: "main",
      identity: { name: "Gardener", email: "gardener@example.test" },
    });
    writeFileSync(join(repo, "phax.json"), olderPhaxJson("garden"));
    writeFileSync(join(repo, "plan.md"), APPROVED_PLAN);
    writeFileSync(join(repo, "phax.local.json"), olderLocalJson(stateRoot));
    writeFileSync(join(repo, ".git", "info", "exclude"), "phax.local.json\n");
    git("add", "-A");
    git("commit", "-q", "-m", "chore: garden");
    writeFileSync(
      join(phaxHome, "config.json"),
      `${JSON.stringify(stampedOverlay({}), null, 2)}\n`,
    );
    return { repo, stateRoot, phaxHome };
  }

  /** What the repository and the state roots hold, so a command is shown to write nothing. */
  function state(p: OlderProject) {
    const git = (...args: string[]) =>
      boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: p.repo });
    return {
      phaxJson: readFileSync(join(p.repo, "phax.json")),
      localJson: readFileSync(join(p.repo, "phax.local.json")),
      repoPhax: existsSync(join(p.repo, ".phax")),
      stateRuns: existsSync(join(p.stateRoot, "runs")),
      homeRuns: existsSync(join(p.phaxHome, "runs")),
      branches: git("branch", "--list", "phax/*"),
      worktrees: git("worktree", "list", "--porcelain")
        .split("\n")
        .filter((line) => line.startsWith("worktree ")),
      status: git("status", "--porcelain"),
    };
  }

  /** Runs `phax <argv>` on a fresh 0.47 project: exit 2 naming the older layers and
   *  `phax schema upgrade`, and nothing written. */
  function expectOlderRefused(argv: readonly string[]): void {
    const p = olderProject();
    const before = state(p);

    const result = boundedSpawn(CLI_LAUNCHER, cliArgs(...argv), {
      boundMs: CLI_BOUND_MS,
      cwd: p.repo,
      env: { ...phaxHomeEnv(), PHAX_HOME: p.phaxHome },
    });
    const message = `${result.stdout}\n${result.stderr}`;

    expect(result.status, message).toBe(2);
    expect(message).toContain("phax schema upgrade");
    expect(message).toContain(join(p.repo, "phax.json"));
    expect(message).toContain(join(p.repo, "phax.local.json"));
    expect(message).not.toContain(join(p.phaxHome, "config.json"));
    // The pipe refusal never ran: the older layers are refused first.
    expect(message).not.toContain("<report>");
    expect(message).not.toContain("prune-lint");

    const after = state(p);
    expect(after.worktrees).toEqual([`worktree ${p.repo}`]);
    expect(after.branches).toBe("");
    expect(after.repoPhax).toBe(false);
    expect(after.stateRuns).toBe(false);
    expect(after.homeRuns).toBe(false);
    expect(after.phaxJson.equals(before.phaxJson)).toBe(true);
    expect(after.localJson.equals(before.localJson)).toBe(true);
    expect(after.status).toBe(before.status);
  }

  it("phax validate exits 2 naming the older layers and phax schema upgrade, writing nothing", () => {
    expectOlderRefused(["validate"]);
  });

  it("phax plans lint exits 2 naming the older layers and phax schema upgrade, writing nothing", () => {
    expectOlderRefused(["plans", "lint", "plan.md"]);
  });

  it("phax run exits 2 naming the older layers and phax schema upgrade, with no run folder, branch or worktree", () => {
    expectOlderRefused(["run", "--plan", "plan.md"]);
  });

  // ac-refusal-form: each command that wrapped a configuration error in its own `Config error:`
  // text prints the refusal in the error type's order, the problem first, each older layer by its
  // path, then the remedy naming phax schema upgrade. Each keeps its own exit code.
  it.each([
    [["adjust-plan", "plan.md", "--landed", "garden"], 1],
    [["archive", "garden"], 1],
    [["artifact", "decide", "plan.md"], 1],
    [["artifact", "migrate-documents"], 2],
    [["artifact", "new", "spec", "garden", "--headless", "--brief", "plan.md"], 1],
    [["artifact", "revise", "plan.md", "--amendment", "plan.md"], 1],
    [["cost", "backfill"], 2],
    [["ls"], 2],
    [["plans", "estimate", "plan.md"], 1],
    [["plans", "lint", "plan.md"], 2],
    [["plans", "overlap", "plan.md"], 2],
    [["plans", "overview", "plan.md"], 2],
    [["plans", "status"], 2],
    [["report", "garden"], 1],
    [["review-code", "garden"], 1],
    [["unlock", "garden"], 1],
  ] as const)("phax %j prints the older-configuration refusal problem first", (argv, exit) => {
    const p = olderProject();
    const result = boundedSpawn(CLI_LAUNCHER, cliArgs(...argv), {
      boundMs: CLI_BOUND_MS,
      cwd: p.repo,
      env: { ...phaxHomeEnv(), PHAX_HOME: p.phaxHome },
    });
    const lines = result.stderr.split("\n").filter((line) => !line.startsWith("phax home: "));
    const first = lines.indexOf(
      "error: configuration written for phax 0.47 or earlier is not read",
    );
    expect(first, result.stderr).toBeGreaterThanOrEqual(0);
    const problem = [
      "error: configuration written for phax 0.47 or earlier is not read",
      expect.stringContaining(`  ${join(p.repo, "phax.json")}: `),
      expect.stringContaining(`  ${join(p.repo, "phax.local.json")}: `),
    ];
    // These commands give the upgrade as a next step, which comes after the whole text.
    const remedy =
      argv[0] === "artifact" ||
      argv[0] === "review-code" ||
      argv[0] === "cost" ||
      argv[0] === "plans" ||
      argv[0] === "report"
        ? [
            "more: docs/upgrading.md",
            "help: phax schema upgrade",
            "      Upgrade the configuration, then review the change and commit `phax.json`.",
          ]
        : [
            "help: run `phax schema upgrade`, review the change, then commit `phax.json`",
            "more: docs/upgrading.md",
          ];
    const expected = [...problem, ...remedy];
    expect(lines.slice(first, first + expected.length)).toEqual(expected);
    expect(result.status, result.stderr).toBe(exit);
  });
});

describe(
  "a resume on a snapshot with a 0.47 layer names --reload-config (ac-snapshot-older)",
  { timeout: 120_000 },
  () => {
    let run: RecordedRun | undefined;

    afterEach(() => {
      run?.cleanup();
      run = undefined;
    });

    it("refuses the 0.47 project layer and leaves the run folder as it was, then --reload-config resumes with a stamped layer", async () => {
      run = await createRecordedRun({ profile: "secure", homePriority: ["claude-code"] });
      const snapshotPath = join(run.runPath, "config-snapshot.json");
      const snapshot = parseJsonObject(readFileSync(snapshotPath, "utf8"));
      const layers = snapshot["layers"];
      if (typeof layers !== "object" || layers === null) {
        throw new Error("config-snapshot.json holds no layers");
      }
      const project = parseJsonObject(JSON.stringify(Reflect.get(layers, "project")));
      // The project layer in the 0.47 shape; the snapshot keeps its own `$schema`.
      const { $schema: _stamp, ...body } = project;
      const olderProject = { $schema: "./phax.schema.json", version: 1, ...body };
      writeFileSync(
        snapshotPath,
        JSON.stringify({ ...snapshot, layers: { ...layers, project: olderProject } }, null, 2) +
          "\n",
      );
      const before = hashedTree(run.runPath);

      const refused = await run.call(["resume", run.runRef, "--yes"]);
      expect(refused.code, refused.err).toBe(2);
      const message = `${refused.out}\n${refused.err}`;
      expect(message).toContain("config-snapshot.json");
      expect(message).toMatch(/project/);
      expect(message).toContain("--reload-config");
      expect(hashedTree(run.runPath)).toEqual(before);

      const reloaded = await run.call(["resume", run.runRef, "--yes", "--reload-config"]);
      expect(reloaded.code, reloaded.err).toBe(0);
      const after = parseJsonObject(readFileSync(snapshotPath, "utf8"));
      expect(after["$schema"]).toBe(snapshot["$schema"]);
      expect(after["layers"]).toHaveProperty(
        ["project", "$schema"],
        currentSchemaUrl("phax-config"),
      );
      expect(after["layers"]).not.toHaveProperty(["project", "version"]);
      expect(after["reloads"]).toEqual([expect.objectContaining({ changed: true })]);
    });
  },
);
