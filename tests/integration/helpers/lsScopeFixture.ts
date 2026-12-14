/**
 * A made-up world for the acceptance tests of `phax ls` scoping.
 *
 * One temporary directory holds a made-up phax home (isolatePhaxHome) whose registry,
 * `<home>/.phax/registry.json`, lists runs of several namespaces, and the temporary git
 * repositories a call starts from. No phax.json sets `state.root`, so every project resolves
 * the made-up phax home as its state root and reads that one registry; with
 * `stateRootInHomeConfig`, the home's own config.json sets `state.root` to `<root>/elsewhere`
 * instead, and the registry is written there. The runs have no run
 * folder: `phax ls` reads each row from its registry entry alone. Git is isolated from the
 * person's configuration (isolateGit); nothing reads ~/.phax.
 *
 * Layouts (directories under `root`):
 * - `garden/` — a project, phax.json `name: "garden"`, no `code.root`.
 * - `garden-process/` — a process repository (`name: "garden-process"`) whose `code.root`
 *   is `code-checkout`: an ignored, untracked clone of `garden/` (a valid link).
 * - `orchard-process/` — a process repository (`name: "orchard-process"`) whose `code.root`
 *   is `broken-code`: an ignored, untracked repository whose phax.json is not valid JSON.
 * - `meadow/` — a project (`name: "meadow"`) with no `code.root`.
 * - `cracked/` — a git repository whose phax.json is not valid JSON.
 * - `<home>/.phax/worktrees/garden.lawn-care/phase-02` — a phase worktree of garden's
 *   `lawn-care` run: a linked worktree of `garden/` with `.phax-context/` at its root.
 * - `outside/` — a directory in no git repository.
 */
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import { boundedOutput, GIT_BOUND_MS } from "../../helpers/boundedSpawn.js";
import { stampedOverlay } from "../../helpers/configLayers.js";
import { isolateGit } from "../../helpers/isolateGit.js";
import { isolatePhaxHome } from "../../helpers/isolatePhaxHome.js";
import { disableGitAutoMaintenance, removeTempDir } from "../../helpers/tempGit.js";

type RunState = "created" | "running" | "failed" | "review_open" | "completed" | "archived";

interface LsRegistryRun {
  readonly namespace: string;
  readonly shortName: string;
  readonly state: RunState;
}

/**
 * The full registry. Failed runs: `garden.seed-beds` and `demo.demo-tour`; garden-process
 * has none of its own.
 */
const LS_RUNS: readonly LsRegistryRun[] = [
  { namespace: "garden", shortName: "lawn-care", state: "running" },
  { namespace: "garden", shortName: "seed-beds", state: "failed" },
  { namespace: "garden", shortName: "hedge-trim", state: "review_open" },
  { namespace: "garden-process", shortName: "plan-beds", state: "review_open" },
  { namespace: "garden-process", shortName: "plan-paths", state: "created" },
  { namespace: "orchard-process", shortName: "prune-trees", state: "running" },
  { namespace: "meadow", shortName: "wildflowers", state: "created" },
  { namespace: "demo", shortName: "demo-tour", state: "failed" },
  { namespace: "demo", shortName: "demo-intro", state: "review_open" },
  { namespace: "refunds", shortName: "refund-batch", state: "completed" },
];

export interface LsScopeOptions {
  /** Leave garden's failed run out of the registry. Default false. */
  readonly withoutGardenFailure?: boolean;
  /** Set `state.root` to `<root>/elsewhere` in the home's config.json and write the registry
   *  there, leaving none in the home. Default false. */
  readonly stateRootInHomeConfig?: boolean;
}

export interface LsScopeWorld {
  /** Real path of the temporary directory holding every layout. */
  readonly root: string;
  /** The made-up phax home (HOME). */
  readonly home: string;
  /** The state root holding the registry: `<home>/.phax`, or `<root>/elsewhere` with
   *  `stateRootInHomeConfig`. */
  readonly stateRoot: string;
  /** The runs written to the registry. */
  readonly runs: readonly LsRegistryRun[];
  readonly garden: string;
  readonly gardenProcess: string;
  /** `<gardenProcess>/code-checkout`, the valid linked checkout of garden. */
  readonly gardenCheckout: string;
  readonly orchardProcess: string;
  /** `<orchardProcess>/broken-code`, the linked repository whose phax.json is invalid. */
  readonly brokenCode: string;
  readonly meadow: string;
  readonly cracked: string;
  /** The phase worktree of `garden.lawn-care`'s phase-02. */
  readonly phaseWorktree: string;
  readonly outside: string;
  /** The runs of `namespace` in the registry, by short name, sorted. */
  readonly shortNamesOf: (namespace: string) => readonly string[];
  /** Remove everything and put HOME and git back. */
  readonly dispose: () => void;
}

function git(cwd: string, args: readonly string[]): string {
  return boundedOutput("git", [...args], { boundMs: GIT_BOUND_MS, cwd }).trim();
}

function put(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function configFor(name: string, codeRoot: string | null): string {
  return (
    JSON.stringify(
      {
        $schema: currentSchemaUrl("phax-config"),
        name,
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
        ...(codeRoot === null ? {} : { code: { root: codeRoot } }),
      },
      null,
      2,
    ) + "\n"
  );
}

/** A fresh repository at `dir` holding `files`, committed once. */
function initRepo(dir: string, files: Readonly<Record<string, string>>): void {
  mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q", "-b", "main"]);
  configureRepo(dir);
  for (const [rel, text] of Object.entries(files)) put(join(dir, rel), text);
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", "seed"]);
}

function configureRepo(dir: string): void {
  disableGitAutoMaintenance(dir);
  git(dir, ["config", "--local", "user.name", "Ada Example"]);
  git(dir, ["config", "--local", "user.email", "ada@example.test"]);
  git(dir, ["config", "--local", "commit.gpgsign", "false"]);
}

function registryEntry(run: LsRegistryRun, index: number): Record<string, unknown> {
  const day = String(10 + index).padStart(2, "0");
  return {
    namespace: run.namespace,
    shortName: run.shortName,
    runId: `${run.shortName}-run-${index + 1}`,
    state: run.state,
    branch: `phax/${run.shortName}`,
    projectName: run.namespace,
    phasesCount: 3,
    createdAt: `2026-11-${day}T09:00:00.000Z`,
    updatedAt: `2026-11-${day}T09:30:00.000Z`,
  };
}

/** Build every layout and the registry; until `dispose`, HOME is the made-up phax home. */
export function createLsScopeWorld(opts: LsScopeOptions = {}): LsScopeWorld {
  const restoreGit = isolateGit();
  const phaxHome = isolatePhaxHome();
  const root = realpathSync(mkdtempSync(join(tmpdir(), "phax-ls-scope-")));
  const home = realpathSync(phaxHome.home);
  const runs =
    opts.withoutGardenFailure === true
      ? LS_RUNS.filter((run) => !(run.namespace === "garden" && run.state === "failed"))
      : LS_RUNS;

  const stateRoot =
    opts.stateRootInHomeConfig === true ? join(root, "elsewhere") : join(home, ".phax");
  if (opts.stateRootInHomeConfig === true) {
    put(
      join(home, ".phax", "config.json"),
      JSON.stringify(stampedOverlay({ state: { root: stateRoot } }), null, 2) + "\n",
    );
  }
  put(
    join(stateRoot, "registry.json"),
    JSON.stringify(
      {
        $schema: "https://docs.phax.run/schemas/registry/0.26.0.json",
        runs: runs.map(registryEntry),
      },
      null,
      2,
    ),
  );

  const readme = (name: string) => `# ${name}\n`;

  const garden = join(root, "garden");
  initRepo(garden, {
    "phax.json": configFor("garden", null),
    ".gitignore": ".phax-context/\n",
    "README.md": readme("garden"),
  });

  const gardenProcess = join(root, "garden-process");
  initRepo(gardenProcess, {
    "phax.json": configFor("garden-process", "code-checkout"),
    ".gitignore": "/code-checkout/\n",
    "README.md": readme("garden-process"),
  });
  const gardenCheckout = join(gardenProcess, "code-checkout");
  git(root, ["clone", "-q", garden, gardenCheckout]);
  configureRepo(gardenCheckout);

  const orchardProcess = join(root, "orchard-process");
  initRepo(orchardProcess, {
    "phax.json": configFor("orchard-process", "broken-code"),
    ".gitignore": "/broken-code/\n",
    "README.md": readme("orchard-process"),
  });
  const brokenCode = join(orchardProcess, "broken-code");
  initRepo(brokenCode, {
    "phax.json": `{ "$schema": "${currentSchemaUrl("phax-config")}", "name": "orchard",\n`,
    "README.md": readme("orchard"),
  });

  const meadow = join(root, "meadow");
  initRepo(meadow, { "phax.json": configFor("meadow", null), "README.md": readme("meadow") });

  const cracked = join(root, "cracked");
  initRepo(cracked, { "phax.json": "{ not json\n", "README.md": readme("cracked") });

  // As phax lays a phase out: a linked worktree of the project, on the phase's branch, under
  // the state root's worktrees/, with `.phax-context/` at its root.
  const phaseWorktree = join(home, ".phax", "worktrees", "garden.lawn-care", "phase-02");
  mkdirSync(dirname(phaseWorktree), { recursive: true });
  git(garden, ["worktree", "add", "-q", "-b", "phax/lawn-care--phase-02", phaseWorktree, "HEAD"]);
  put(join(phaseWorktree, ".phax-context", "phase-handoff.md"), "## What was delivered\n");

  const outside = join(root, "outside");
  mkdirSync(outside);

  return {
    root,
    home,
    stateRoot,
    runs,
    garden,
    gardenProcess,
    gardenCheckout,
    orchardProcess,
    brokenCode,
    meadow,
    cracked,
    phaseWorktree,
    outside,
    shortNamesOf: (namespace) =>
      runs
        .filter((run) => run.namespace === namespace)
        .map((run) => run.shortName)
        .toSorted(),
    dispose: () => {
      removeTempDir(root);
      phaxHome.restore();
      restoreGit();
    },
  };
}
