/**
 * Throwaway project fixtures for the confirmation acceptance tests of `phax resume` and
 * `phax reset-phase`.
 *
 * Each fixture is a temporary git repository holding a made-up phax.json (`name: "example"`),
 * a state root beside it (outside the repository, so run folders and locks never dirty the
 * tree) and a made-up phax home (isolatePhaxHome) with git isolated from the person's
 * configuration (isolateGit). The runs are laid out on disk by hand, the way phax writes them:
 * nothing is read from ~/.phax or from another repository.
 *
 * A suite using it declares the hoisted `node:os` mock isolatePhaxHome documents.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { currentSchemaUrl, withSchemaUrl } from "../../../src/schemas/persisted.js";
import type { PhaxPlan, PhaxPlanPhase } from "../../../src/schemas/phaxPlan.js";
import type { PhaseStatus, RunStatus } from "../../../src/schemas/status.js";
import { boundedOutput, boundedSpawn, GIT_BOUND_MS } from "../../helpers/boundedSpawn.js";
import { isolateGit } from "../../helpers/isolateGit.js";
import { isolatePhaxHome } from "../../helpers/isolatePhaxHome.js";
import { phaseStatusFile } from "../../helpers/phaseStatusFixture.js";
import { runStatusFile } from "../../helpers/runStatusFixture.js";
import { disableGitAutoMaintenance, removeTempDir } from "../../helpers/tempGit.js";

const CONFIRM_NAMESPACE = "example";

const CREATED = "2026-11-02T09:00:00.000Z";

/** A complete phase handoff, so a committed phase owes nothing. */
const HANDOFF = [
  "## What was delivered",
  "- The made-up step.",
  "## Key decisions and why",
  "- None.",
  "## Exact locations (file paths and exported names)",
  "- src/",
  "## What the next phase needs to know",
  "- Nothing.",
  "",
].join("\n");

export interface ConfirmRepo {
  /** Real path of the temporary directory holding everything below. */
  readonly root: string;
  /** Real path of the git repository (the main checkout, the working directory of a call). */
  readonly repo: string;
  /** Real path of the state root phax.json names, outside the repository. */
  readonly stateRoot: string;
  /** The made-up phax home (HOME), with an empty `.phax/`. */
  readonly home: string;
  readonly namespace: string;
  /** Remove everything the fixture created and put HOME and git back. */
  cleanup(): void;
}

export interface SeededRun {
  readonly shortName: string;
  /** `<namespace>.<shortName>`. */
  readonly runKey: string;
  /** The run folder, `<stateRoot>/runs/<runKey>`. */
  readonly runPath: string;
  /** The worktree of the run's failed phase, when the run has one. */
  readonly worktree: string | null;
  /** The branch of the run's failed phase, when the run has one. */
  readonly branch: string | null;
}

export interface RunSnapshot {
  /** The bytes of the run's run-status.json. */
  readonly runStatus: string;
  /** Every entry under the run folder, recursively, sorted (phase folders and their files). */
  readonly runFolder: readonly string[];
  /** The failed phase's worktree is on disk (false when the run has none). */
  readonly worktreeExists: boolean;
  /** The failed phase's branch exists in the repository (false when the run has none). */
  readonly branchExists: boolean;
  /** A lock file exists under `<stateRoot>/locks/`. */
  readonly lockExists: boolean;
}

function git(args: readonly string[], cwd: string): string {
  return boundedOutput("git", [...args], { boundMs: GIT_BOUND_MS, cwd }).trim();
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2));
}

/**
 * A fresh temporary repository with a made-up phax.json (`name: "example"`, its state root
 * beside the repository, one `standard` gate profile), one initial commit, a made-up phax
 * home and git isolated, until `cleanup`.
 */
export function createConfirmRepo(): ConfirmRepo {
  const restoreGit = isolateGit();
  const phaxHome = isolatePhaxHome();
  const root = realpathSync(mkdtempSync(join(tmpdir(), "phax-confirm-")));
  const repo = join(root, "repo");
  const stateRoot = join(root, "state");
  mkdirSync(repo, { recursive: true });
  mkdirSync(stateRoot, { recursive: true });

  git(["init", "-q", "-b", "main"], repo);
  disableGitAutoMaintenance(repo);
  git(["config", "--local", "user.email", "ada@example.test"], repo);
  git(["config", "--local", "user.name", "Ada Example"], repo);
  git(["config", "--local", "commit.gpgsign", "false"], repo);
  writeFileSync(
    join(repo, "phax.json"),
    JSON.stringify(
      {
        $schema: currentSchemaUrl("phax-config"),
        name: CONFIRM_NAMESPACE,
        state: { root: stateRoot },
        beforeGate: [],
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
    ) + "\n",
  );
  writeFileSync(join(repo, ".gitignore"), ".phax-context/\n");
  mkdirSync(join(repo, "src"));
  writeFileSync(join(repo, "src", "garden.ts"), "export const beds = 3;\n");
  git(["add", "-A"], repo);
  git(["commit", "-q", "-m", "feat(garden): beds"], repo);

  return {
    root,
    repo,
    stateRoot,
    home: phaxHome.home,
    namespace: CONFIRM_NAMESPACE,
    cleanup: () => {
      removeTempDir(root);
      phaxHome.restore();
      restoreGit();
    },
  };
}

function planPhase(id: string, title: string): PhaxPlanPhase {
  return {
    id,
    title,
    model: "claude-opus-5-5",
    effort: "medium",
    planMarkdownAnchor: `#${id}`,
    plannedFilesToCreate: [],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    mode: "headless",
    acceptance: null,
    testLines: [],
    commit: { subject: `feat(garden): ${title.toLowerCase()}`, body: "Made up." },
  };
}

const PHASES: PhaxPlan["phases"] = [
  planPhase("phase-01", "Bed layout"),
  planPhase("phase-02", "Watering schedule"),
  planPhase("phase-03", "Sync the beds"),
  planPhase("phase-04", "Harvest log"),
];

interface PhaseSeed {
  readonly id: string;
  readonly state: PhaseStatus["state"];
  /** Give the phase a real worktree and branch. */
  readonly withWorktree?: boolean;
}

/** The run folder's plan.md: one section per phase of PHASES, with its model and effort, in the
 *  shape the run preflight reads, with `phase03HeaderLines` under phase-03's header. */
function planMarkdown(phase03HeaderLines: readonly string[]): string {
  const sections = PHASES.map((phase) =>
    [
      `## ${phase.id} — ${phase.title} {${phase.planMarkdownAnchor}}`,
      "",
      `**Recommended model:** ${phase.model}`,
      `**Recommended effort:** ${phase.effort}`,
      ...(phase.id === "phase-03" ? phase03HeaderLines : []),
      "",
      "### Planned files to create",
      "",
      "- (none)",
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
      `\`${phase.commit.subject}\``,
      "",
      "### Commit body",
      "",
      phase.commit.body,
      "",
      "---",
      "",
    ].join("\n"),
  );
  return [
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
    ...sections,
  ].join("\n");
}

/** How a seeded run's folder departs from a run phax would resume. */
interface SeedOptions {
  /** Lines added under phase-03's header in the run folder's plan.md. */
  readonly phase03HeaderLines?: readonly string[];
  /** Leave the run folder without its plan.md. */
  readonly withoutPlanMd?: boolean;
}

function seedRun(
  fixture: ConfirmRepo,
  shortName: string,
  runState: RunStatus["state"],
  phases: readonly PhaseSeed[],
  options: SeedOptions = {},
): SeededRun {
  const runKey = `${fixture.namespace}.${shortName}`;
  const runPath = join(fixture.stateRoot, "runs", runKey);
  const base = git(["rev-parse", "HEAD"], fixture.repo);
  let worktree: string | null = null;
  let branch: string | null = null;

  const plan: PhaxPlan = {
    run: {
      shortName,
      title: "Garden sync",
      branch: `phax/${shortName}`,
      requiredCommands: [],
      gateProfile: "standard",
    },
    phases: PHASES,
  };
  writeJson(join(runPath, "phax-plan.json"), withSchemaUrl("phax-plan", plan));
  if (options.withoutPlanMd !== true) {
    writeFileSync(join(runPath, "plan.md"), planMarkdown(options.phase03HeaderLines ?? []));
  }

  const lastIndex = phases.length - 1;
  writeJson(
    join(runPath, "run-status.json"),
    runStatusFile({
      namespace: fixture.namespace,
      shortName,
      runId: `${shortName}-1793610000000`,
      state: runState,
      createdAt: CREATED,
      updatedAt: CREATED,
      phasesCount: PHASES.length,
      currentPhaseIndex: lastIndex,
      gateProfileId: "standard",
      ...(runState === "failed" ? { lastError: "gate failed: pnpm test" } : {}),
    }),
  );

  for (const [index, phase] of phases.entries()) {
    const phaseBranch = `phax/${shortName}--${phase.id}`;
    let worktreePath: string | undefined;
    if (phase.withWorktree === true) {
      worktreePath = join(fixture.stateRoot, "worktrees", runKey, phase.id);
      mkdirSync(dirname(worktreePath), { recursive: true });
      git(["worktree", "add", "-q", "-b", phaseBranch, worktreePath, "HEAD"], fixture.repo);
      worktree = worktreePath;
      branch = phaseBranch;
    }
    writeJson(
      join(runPath, phase.id, "status.json"),
      phaseStatusFile({
        phaseId: phase.id,
        phaseIndex: index,
        state: phase.state,
        model: "claude-opus-5-5",
        effort: "medium",
        branchName: phaseBranch,
        base,
        ...(phase.state === "cleaned_up" ? { commitHash: base } : {}),
        ...(worktreePath === undefined ? {} : { worktreePath }),
        createdAt: CREATED,
        updatedAt: CREATED,
      }),
    );
    if (phase.state === "cleaned_up") {
      writeFileSync(join(runPath, phase.id, "phase-handoff.md"), HANDOFF);
    }
  }

  return { shortName, runKey, runPath, worktree, branch };
}

/**
 * `garden-sync`, interrupted after phase-01 and phase-02 finished (committed, handed off and
 * cleaned up): `phax resume` would resume it from phase-03. `options` breaks the run folder so
 * the resume's own checks refuse it.
 */
export function seedInterruptedRun(fixture: ConfirmRepo, options: SeedOptions = {}): SeededRun {
  return seedRun(
    fixture,
    "garden-sync",
    "interrupted",
    [
      { id: "phase-01", state: "cleaned_up" },
      { id: "phase-02", state: "cleaned_up" },
    ],
    options,
  );
}

/**
 * `garden-sync`, failed at phase-02 (gates exhausted), whose phase folder, worktree and branch
 * all exist: `phax reset-phase garden-sync phase-02` would discard them.
 */
export function seedFailedPhaseRun(fixture: ConfirmRepo): SeededRun {
  return seedRun(fixture, "garden-sync", "failed", [
    { id: "phase-01", state: "cleaned_up" },
    { id: "phase-02", state: "gates_exhausted", withWorktree: true },
  ]);
}

/** `done`, every phase finished and the run open for review: `phax resume` has nothing to do. */
export function seedInReviewRun(fixture: ConfirmRepo): SeededRun {
  return seedRun(fixture, "done", "review_open", [
    { id: "phase-01", state: "cleaned_up" },
    { id: "phase-02", state: "cleaned_up" },
    { id: "phase-03", state: "cleaned_up" },
    { id: "phase-04", state: "review_open" },
  ]);
}

/** What a call may change of `run`, to compare before and after. */
export function snapshotRun(fixture: ConfirmRepo, run: SeededRun): RunSnapshot {
  const locks = join(fixture.stateRoot, "locks");
  const branchExists =
    run.branch !== null &&
    boundedSpawn("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${run.branch}`], {
      boundMs: GIT_BOUND_MS,
      cwd: fixture.repo,
    }).status === 0;
  return {
    runStatus: readFileSync(join(run.runPath, "run-status.json"), "utf8"),
    runFolder: readdirSync(run.runPath, { recursive: true, encoding: "utf8" }).toSorted(),
    worktreeExists: run.worktree !== null && existsSync(run.worktree),
    branchExists,
    lockExists: existsSync(locks) && readdirSync(locks).some((name) => name.endsWith(".lock")),
  };
}
