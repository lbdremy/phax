/**
 * The preflight refusals of `phax run` and `phax resume`, as they read before the
 * preflight-proofs migration: the exact stderr, the exit code and, under --json, the kind of the
 * line the refusal is written as (with its error tag, exit and message). The expected values are
 * literals recorded once from the code as it stood and written in by hand; no snapshot, so no
 * `-u` can move them. Later phases keep this file unedited.
 *
 * Each case runs phax's whole program through the runner, from a temporary git repository with a
 * separate temporary state root (tests/integration/helpers/preflightRepo.ts). The phax home is a
 * temporary folder the runner's Io hands as PHAX_HOME, never the process's environment (HOME is
 * moved to a temporary folder too, so nothing reaches the developer's dotfiles). The routing
 * loader is the real one: the routing case writes a model-routing.json under that home that does
 * not parse, and every other case gets the defaults from a home holding no routing file. The
 * provider backend is a fake, so no provider CLI is reachable. Temporary paths are normalised to
 * <repo>, <state> and <home> before the comparison.
 */
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../src/app/loadConfig.js";
import { loadOrExtractPlan } from "../../src/app/loadOrExtractPlan.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { setRunStatus } from "../../src/app/registry.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeShortName } from "../../src/domain/branded.js";
import { approveSteps, planLintStep } from "../../src/domain/nextSteps/artifactSteps.js";
import { RECORDS_SYNC_STEP } from "../../src/domain/nextSteps/recordSteps.js";
import { helpLines } from "../../src/domain/nextSteps/render.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import type { NextStep } from "../../src/schemas/nextStep.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { messageLines } from "../helpers/messageLines.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";
import {
  createPreflightRepo,
  type Fixture,
  FIXTURE_EFFORT,
  FIXTURE_MODEL,
  git,
  type PreflightRepo,
  removePreflightRepo,
  writeFixtureFile,
} from "./helpers/preflightRepo.js";
import { checkedHome } from "../helpers/testHome.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
// No case may reach a real provider CLI, whether through extraction fallback or phase work.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const fakes = await import("../../src/infra/fakes/backend.js");
  return { ...actual, makeNodeBackendLayer: vi.fn(() => fakes.makeFakeBackend().layer) };
});
// A deterministic extraction always locates its phases and always slugifies its short name, so
// the phase-sections and invalid-short-name cases stand for a model extraction through this
// pass-through spy.
vi.mock("../../src/app/loadOrExtractPlan.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadOrExtractPlan.js")>();
  return { ...actual, loadOrExtractPlan: vi.fn(actual.loadOrExtractPlan) };
});

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const SKILL_FILE = ".claude/skills/foo/SKILL.md";
const RECORDS_REMOTE = "git@records.example:acme/records.git";
const UNKNOWN_MODEL = "claude-nope-9";
const ORACLE_LINES = ["**Acceptance phase:** yes", "**Acceptance test files:** `src/step-01.ts`"];
const STALE_PLAN = "docs/plans/2612011200-foo-plan.md";
const RUN_PLAN = ["run", "--plan", "plan.md"] as const;

/** The world one case runs in. */
interface World {
  readonly roots: PreflightRepo;
  /** The temporary phax home the runner's PHAX_HOME names. */
  readonly home: string;
}

interface Golden {
  readonly exit: number;
  /** The refusal's error tag on its --json line. */
  readonly tag: string;
  /** The refusal's sentence, line by line: the --json message, and stderr after the home note
   *  unless `text` says otherwise. */
  readonly message: ReadonlyArray<string>;
  /** stderr after the home note, when steps replace the sentence's help line. */
  readonly text?: ReadonlyArray<string>;
  /** The --json line's steps; none when absent. */
  readonly next?: ReadonlyArray<NextStep>;
}

/** A refusal whose last `replaced` lines are printed as `next`'s help lines. */
const stepped = (base: Golden, replaced: number, next: ReadonlyArray<NextStep>): Golden => ({
  ...base,
  text: [...base.message.slice(0, -replaced), ...helpLines(next).split("\n")],
  next,
});

const LINT_PLAN = planLintStep("plan.md", "Check the plan, once it is fixed.");

interface RefusalCase {
  readonly fixture?: Fixture;
  /** Runs after the fixture commit. */
  readonly arrange?: (world: World) => void | Promise<void>;
  readonly argv: ReadonlyArray<string>;
  readonly golden: Golden;
}

/** The note the program writes first when PHAX_HOME chose the home. */
const HOME_NOTE = "phax home: <home> (PHAX_HOME)";

const golden = (exit: number, tag: string, ...message: string[]): Golden => ({
  exit,
  tag,
  message,
});

let world: World | undefined;
let origCwd: string;
let isolation: ReturnType<typeof isolatePhaxHome>;

function normalise(text: string, w: World): string {
  return text
    .replaceAll(w.roots.stateRoot, "<state>")
    .replaceAll(w.roots.repo, "<repo>")
    .replaceAll(w.home, "<home>");
}

function enter(fixture: Fixture | undefined): World {
  const roots = createPreflightRepo(fixture);
  const home = realpathSync(mkdtempSync(join(tmpdir(), "phax-goldens-home-")));
  world = { roots, home };
  process.chdir(roots.repo);
  return world;
}

/** Wraps the next extraction's plan in `edit`, the extraction itself unchanged. */
function editNextExtraction(
  edit: (
    plan: Effect.Success<ReturnType<typeof loadOrExtractPlan>>["plan"],
  ) => Effect.Success<ReturnType<typeof loadOrExtractPlan>>["plan"],
): void {
  const passThrough = vi.mocked(loadOrExtractPlan).getMockImplementation();
  if (passThrough === undefined) throw new Error("loadOrExtractPlan is not spied");
  vi.mocked(loadOrExtractPlan).mockImplementationOnce((opts) =>
    passThrough(opts).pipe(
      Effect.map((extracted) => ({ ...extracted, plan: edit(extracted.plan) })),
    ),
  );
}

/** The paused two-phase run `phax resume foo` picks up at phase-02: phase-01 committed and
 *  cleaned up, no phase skipped. Built with the real createRunFolder. */
async function pauseAfterPhase01(w: World): Promise<void> {
  const { roots } = w;
  const config = Result.getOrThrow(
    loadConfig(roots.repo, checkedHome(phaxHomeOf({ PHAX_HOME: w.home }))),
  );
  const planMdPath = join(roots.repo, "plan.md");
  const planMd = readFileSync(planMdPath, "utf8");
  const { plan } = await Effect.runPromise(
    loadOrExtractPlan({
      planMdPath,
      model: config.extractPlanModel,
      effort: config.extractPlanEffort,
      stateRoot: config.stateRoot,
      nowIso: new Date().toISOString(),
    }).pipe(Effect.provide(Layer.merge(NodeFileSystemLayer, makeFakeBackend().layer))),
  );
  const shortName = Result.getOrThrow(decodeShortName(plan.run.shortName));
  const { runPath } = await Effect.runPromise(
    createRunFolder(shortName, planMd, plan, config, RECORDED_RUN, "plan.md").pipe(
      Effect.provide(NodeFileSystemLayer),
    ),
  );
  const now = new Date().toISOString();
  const phase01 = join(runPath, "phase-01");
  await mkdir(phase01, { recursive: true });
  await writeFile(
    join(phase01, "status.json"),
    JSON.stringify(
      phaseStatusFile({
        phaseId: "phase-01",
        phaseIndex: 0,
        state: "cleaned_up",
        model: FIXTURE_MODEL,
        effort: FIXTURE_EFFORT,
        branchName: `${plan.run.branch}--phase-01`,
        base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
        createdAt: now,
        updatedAt: now,
        worktreePath: join(roots.stateRoot, "worktrees", `${roots.namespace}.foo`, "phase-01"),
        commitHash: "aabbccdd11223344",
      }),
    ),
  );
  await writeFile(
    join(phase01, "phase-handoff.md"),
    [
      "## What was delivered",
      "Step 01.",
      "## Key decisions and why",
      "None.",
      "## Exact locations (file paths and exported names)",
      "src/step-01.ts",
      "## What the next phase needs to know",
      "Nothing.",
    ].join("\n"),
  );
  const statusPath = join(runPath, "run-status.json");
  const runStatus = readJsonObject(statusPath);
  await writeFile(
    statusPath,
    JSON.stringify({
      ...runStatus,
      state: "interrupted",
      currentPhaseIndex: 1,
      gateProfileId: "standard",
      updatedAt: now,
    }),
  );
  await Effect.runPromise(
    setRunStatus(roots.stateRoot, roots.namespace, shortName, { state: "interrupted" }).pipe(
      Effect.provide(NodeFileSystemLayer),
    ),
  );
}

/** `value` as a JSON object; anything else is a broken fixture. */
function asObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`expected a JSON object, got ${JSON.stringify(value)}`);
  }
  return Object.fromEntries(Object.entries(value));
}

/** The JSON object the file at `path` holds. */
function readJsonObject(path: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  return asObject(parsed);
}

function runFolder(w: World): string {
  return join(w.roots.stateRoot, "runs", `${w.roots.namespace}.foo`);
}

/** Rewrites the paused run's run-status.json through `edit`. */
function editRunStatus(w: World, edit: (status: Record<string, unknown>) => unknown): void {
  const path = join(runFolder(w), "run-status.json");
  writeFileSync(path, JSON.stringify(edit(readJsonObject(path))));
}

/** Gives the paused run's phase-02 a model the catalog does not hold, in its phax-plan.json. */
function removePhase02ModelFromCatalog(w: World): void {
  const path = join(runFolder(w), "phax-plan.json");
  const plan = readJsonObject(path);
  const phases: unknown = plan["phases"];
  if (!Array.isArray(phases)) throw new Error("phax-plan.json has no phases");
  const edited = phases.map((phase: unknown, index) =>
    index === 1 ? { ...asObject(phase), model: UNKNOWN_MODEL } : phase,
  );
  writeFileSync(path, JSON.stringify({ ...plan, phases: edited }, null, 2));
}

/** Rewrites the committed plan.md through `edit`, and commits it: the tree stays clean. */
function editPlanMd(w: World, edit: (planMd: string) => string): void {
  const path = join(w.roots.repo, "plan.md");
  writeFileSync(path, edit(readFileSync(path, "utf8")));
  git(["commit", "-qam", "chore: edit the plan"], w.roots.repo);
}

/** An Approved plan.md under docs/plans/ that deterministic extraction parses, with no approval
 *  record: its approval does not match it. */
function approvedDocsPlanMd(): string {
  return [
    "---",
    "status: Approved",
    "source-spec: null",
    "---",
    "# Foo",
    "",
    "## Gate profile",
    "",
    "`standard`",
    "",
    "## Required commands",
    "",
    "- (none)",
    "",
    "## phase-01 — Step 01 {#phase-01-step}",
    "",
    `**Recommended model:** ${FIXTURE_MODEL}`,
    `**Recommended effort:** ${FIXTURE_EFFORT}`,
    "",
    "### Planned files to create",
    "",
    "- `src/step-01.ts`",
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
    "`feat: step 01`",
    "",
    "### Commit body",
    "",
    "Adds step 01.",
    "",
  ].join("\n");
}

const TWO_PHASES: Fixture = { plan: { phases: [{}, {}] } };

// ---------------------------------------------------------------------------
// Cases: the shared run preflight set, under `phax run`
// ---------------------------------------------------------------------------

const SHARED_SET: Record<string, RefusalCase> = {
  "required commands": {
    fixture: { plan: { requiredCommands: ["make deploy"] } },
    argv: RUN_PLAN,
    golden: golden(
      11,
      "PreflightRefusedError",
      "phax run failed: Security preflight failed: the plan requires 1 command(s) that the frozen set does not cover",
      '  missing: "make deploy"',
      "help: add the missing commands to `security.agentCommands` in `phax.json` before running",
    ),
  },
  "skill-edit consent": {
    fixture: { plan: { phases: [{ plannedFilesToCreate: [SKILL_FILE] }] } },
    argv: RUN_PLAN,
    golden: golden(
      11,
      "PreflightRefusedError",
      "Security preflight failed: the plan edits skill files, which requires --allow-skill-edits.",
      "  phase-01: .claude/skills/foo/SKILL.md",
      "Re-run with --allow-skill-edits to grant exactly these files.",
    ),
  },
  "mcp.allow": {
    fixture: { config: { security: { mcp: { mode: "allowlist", allow: ["mcp/missing.json"] } } } },
    argv: RUN_PLAN,
    golden: golden(
      11,
      "PreflightRefusedError",
      "phax run failed: Security preflight failed: 1 `mcp.allow` entry does not resolve to a readable file",
      // The entry is resolved against the main checkout before the preflight reads it (spec §5.25).
      '  missing: "<repo>/mcp/missing.json"',
      "help: give each `mcp.allow` entry as the path to an MCP server config file, not as a server name",
    ),
  },
  "records destination": {
    fixture: {
      config: {
        records: {
          transcript: false,
          destination: { kind: "repo", remote: RECORDS_REMOTE },
          autoPush: false,
        },
      },
    },
    argv: RUN_PLAN,
    golden: stepped(
      golden(
        11,
        "PreflightRefusedError",
        "phax run failed: records destination `git@records.example:acme/records.git` has no local clone",
        "  at: <state>/records/acme",
        "help: run `phax records sync` before starting this run",
      ),
      1,
      [RECORDS_SYNC_STEP],
    ),
  },
  "phase models": {
    fixture: { plan: { phases: [{ model: UNKNOWN_MODEL }] } },
    argv: RUN_PLAN,
    golden: golden(
      11,
      "PreflightRefusedError",
      "phax run failed: Model preflight failed: 1 phase(s) have a model configuration that phax cannot run",
      "",
      "  phase-01 (claude-nope-9/medium):",
      '    - model id "claude-nope-9" not found in catalog',
    ),
  },
  "phase sections": {
    // The extraction returns a second phase that plan.md has no section for.
    arrange: () =>
      editNextExtraction((plan) => {
        const [first] = plan.phases;
        if (first === undefined) throw new Error("the fixture plan has no phase");
        const second = {
          ...first,
          id: "phase-02",
          title: "Step 02",
          planMarkdownAnchor: "#phase-02-step",
          plannedFilesToCreate: ["src/step-02.ts"],
        };
        return { ...plan, phases: [first, second] };
      }),
    argv: RUN_PLAN,
    golden: stepped(
      golden(
        11,
        "PreflightRefusedError",
        "phax run failed: Plan preflight failed: phase-02 has no section in plan.md",
        '  a "## phase-02 — …" heading is expected',
        "help: fix the plan, then check it with `phax plans lint plan.md`",
      ),
      1,
      [LINT_PLAN],
    ),
  },
  "assignment bounds": {
    fixture: {
      config: {
        assignments: [
          {
            kind: "globs",
            globs: ["src/step-01.ts"],
            model: "claude-sonnet-5-5",
            effort: { min: "medium", max: "high" },
          },
        ],
      },
    },
    argv: RUN_PLAN,
    golden: stepped(
      golden(
        11,
        "PreflightRefusedError",
        "phax run failed: Assignment preflight failed: the assignment bounds report 1 error(s)",
        "",
        "  phase-01 (claude-opus-5-5/medium):",
        "    - outside assignments[0] (globs src/step-01.ts: claude-sonnet-5-5, medium–high) with no **Assignment reason:** line",
        "",
        "help: check the plan with `phax plans lint plan.md`",
      ),
      2,
      [LINT_PLAN],
    ),
  },
  "acceptance phases": {
    fixture: { plan: { phases: [{ headerLines: ORACLE_LINES }, {}] } },
    argv: RUN_PLAN,
    golden: stepped(
      golden(
        11,
        "PreflightRefusedError",
        "phax run failed: Acceptance preflight failed: the plan has 1 error(s)",
        '  phase-01  acceptance phase declared, but no "acceptance" provider is configured (phax.json, phax.local.json or ~/.phax/config.json)',
        "help: fix the plan, then check it with `phax plans lint plan.md`",
      ),
      1,
      [LINT_PLAN],
    ),
  },
  "interactive phases": {
    fixture: {
      plan: { phases: [{}, { headerLines: ["**Mode:** interactive"], plannedFilesToCreate: [] }] },
    },
    argv: RUN_PLAN,
    golden: stepped(
      golden(
        11,
        "PreflightRefusedError",
        "phax run failed: Interactive preflight failed: the plan has 1 error(s)",
        "  phase-02  an interactive phase cannot be the last phase (the final phase is already kept open)",
        "help: fix the plan, then check it with `phax plans lint plan.md`",
      ),
      1,
      [LINT_PLAN],
    ),
  },
};

// ---------------------------------------------------------------------------
// Cases: the fresh run's own checks
// ---------------------------------------------------------------------------

const FRESH_RUN: Record<string, RefusalCase> = {
  "plan staleness": {
    fixture: { files: { [STALE_PLAN]: approvedDocsPlanMd() } },
    argv: ["run", "--plan", STALE_PLAN],
    golden: stepped(
      golden(
        12,
        "ArtifactRefusedError",
        "`docs/plans/2612011200-foo-plan.md` is stale: no approval record exists for this plan",
        "help: re-approve it with `phax artifact approve docs/plans/2612011200-foo-plan.md --by operator`",
      ),
      1,
      approveSteps("docs/plans/2612011200-foo-plan.md", null),
    ),
  },
  "short-name mismatch": {
    argv: ["run", "bar", "--plan", "plan.md"],
    golden: golden(
      2,
      "RunInvalidError",
      "the short name `bar` does not match the plan's short name `foo`",
      "help: give `foo` as the short name",
    ),
  },
  "invalid short name": {
    arrange: () =>
      editNextExtraction((plan) => ({ ...plan, run: { ...plan.run, shortName: "Not A Slug" } })),
    argv: RUN_PLAN,
    golden: golden(
      2,
      "RunInvalidError",
      "the plan's short name `Not A Slug` is not a run name",
      "  a short name matches `^[a-z][a-z0-9-]*$` and has 1 to 64 characters",
      "help: give the plan a short name that matches",
    ),
  },
  "declared gate profile undefined": {
    arrange: (w) => editPlanMd(w, (planMd) => planMd.replace("`standard`", "`nightly`")),
    argv: RUN_PLAN,
    golden: golden(
      2,
      "RunInvalidError",
      'gate profile "nightly" is not defined in phax.json (defined: standard)',
      "  the plan declares it under ## Gate profile; no worktree was created",
    ),
  },
  "routing load": {
    // A routing table that parses but does not decode: its message is phax's, not the engine's.
    arrange: (w) => writeFileSync(join(w.home, "model-routing.json"), "[]\n"),
    argv: RUN_PLAN,
    golden: golden(
      2,
      "RunInvalidError",
      "Failed to load routing config: `<home>/model-routing.json` does not match the model-routing.json format:",
      "  (root): Expected an object, actual []",
    ),
  },
  hold: {
    argv: [...RUN_PLAN, "--hold=phase-01"],
    golden: golden(
      11,
      "PreflightRefusedError",
      "phax run failed: Hold preflight failed: the hold selection has 1 error(s)",
      "  phase-01  is the final phase, which already stays open in `review_open`",
    ),
  },
  "dirty tree": {
    arrange: (w) => writeFixtureFile(w.roots.repo, "README.md", "# fixture, edited\n"),
    argv: RUN_PLAN,
    golden: golden(
      3,
      "UnsafeGitStateError",
      "phax run failed: the working tree is not clean",
      "help: commit or stash the changes, or pass `--allow-dirty`",
    ),
  },
};

// ---------------------------------------------------------------------------
// Cases: the resume's checks, on a run paused after phase-01 with no phase skipped
// ---------------------------------------------------------------------------

const RESUME: Record<string, RefusalCase> = {
  "run not found": {
    argv: ["resume", "nope"],
    golden: golden(1, "RunFailedError", "run `acme.nope` is not found"),
  },
  // The run's lookup reads run-status.json before the resume does, so an unreadable one is
  // refused there, with exit 1: the resume's own `Cannot read run-status.json` (exit 2) is not
  // reached.
  "unreadable run-status.json": {
    fixture: TWO_PHASES,
    arrange: async (w) => {
      await pauseAfterPhase01(w);
      writeFileSync(join(runFolder(w), "run-status.json"), "{ not json\n");
    },
    argv: ["resume", "foo"],
    golden: golden(
      1,
      "RunFailedError",
      "run `acme.foo` is in the registry, but its files cannot be read",
      '  reason: run-status.json at "<state>/runs/acme.foo" is not valid JSON',
      "  the run may have been cleared",
      "help: run the command from the repository that owns the run",
    ),
  },
  "recorded gate profile missing": {
    fixture: TWO_PHASES,
    arrange: async (w) => {
      await pauseAfterPhase01(w);
      editRunStatus(w, ({ gateProfileId: _dropped, ...status }) => status);
    },
    argv: ["resume", "foo"],
    golden: golden(
      2,
      "RunInvalidError",
      "the run recorded no gate profile, because an older phax started it",
      "help: finish it with the phax release that started it, or archive it with `phax archive acme.foo --force` and run its plan again",
    ),
  },
  "recorded gate profile undefined": {
    fixture: TWO_PHASES,
    arrange: async (w) => {
      await pauseAfterPhase01(w);
      editRunStatus(w, (status) => ({ ...status, gateProfileId: "nightly" }));
    },
    argv: ["resume", "foo"],
    golden: golden(
      2,
      "RunInvalidError",
      'gate profile "nightly" is not defined in phax.json (defined: standard)',
      "  the run recorded it when it started",
      "help: restore it in `phax.json`, or archive the run with `phax archive acme.foo --force`",
    ),
  },
  "--skip-acceptance outside any acceptance pair": {
    fixture: TWO_PHASES,
    arrange: pauseAfterPhase01,
    argv: ["resume", "foo", "--skip-acceptance"],
    golden: golden(
      1,
      "RunFailedError",
      "--skip-acceptance: phase-02 is neither an acceptance phase nor a passing phase; it has no acceptance step to skip.",
    ),
  },
  "a phase model removed from the catalog since the run started (--yes)": {
    fixture: TWO_PHASES,
    arrange: async (w) => {
      await pauseAfterPhase01(w);
      removePhase02ModelFromCatalog(w);
    },
    argv: ["resume", "foo", "--yes"],
    golden: golden(
      11,
      "PreflightRefusedError",
      "phax resume failed: Model preflight failed: 1 phase(s) have a model configuration that phax cannot run",
      "",
      "  phase-02 (claude-nope-9/medium):",
      '    - model id "claude-nope-9" not found in catalog',
    ),
  },
};

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

beforeEach(() => {
  origCwd = process.cwd();
  isolation = isolatePhaxHome();
});

afterEach(() => {
  process.chdir(origCwd);
  if (world !== undefined) {
    removePreflightRepo(world.roots);
    removeTempDir(world.home);
  }
  world = undefined;
  isolation.restore();
  vi.mocked(loadOrExtractPlan).mockClear();
});

describe.each([
  ["the shared run preflight set under phax run", SHARED_SET],
  ["the fresh run", FRESH_RUN],
  ["the resume", RESUME],
] as const)("%s", (_group, cases) => {
  it.each(Object.entries(cases))("%s: stderr and exit", async (_name, c) => {
    const w = enter(c.fixture);
    await c.arrange?.(w);

    const result = await phaxCall(c.argv, { env: { PHAX_HOME: w.home } });

    expect(result.code).toBe(c.golden.exit);
    const text = c.golden.text ?? c.golden.message;
    expect(normalise(result.err, w)).toBe([HOME_NOTE, ...text, ""].join("\n"));
  });

  it.each(Object.entries(cases))("%s: --json line kind, tag and exit", async (_name, c) => {
    const w = enter(c.fixture);
    await c.arrange?.(w);

    const result = await phaxCall([...c.argv, "--json"], { env: { PHAX_HOME: w.home } });

    expect(result.code).toBe(c.golden.exit);
    const lines = messageLines(normalise(result.err, w));
    expect(lines[0]).toEqual({ kind: "note", text: HOME_NOTE });
    expect(lines.at(-1)).toEqual({
      kind: "error",
      error: c.golden.tag,
      exit: c.golden.exit,
      fields: { message: c.golden.message.join("\n") },
      next: c.golden.next ?? [],
      written: [],
    });
  });
});
