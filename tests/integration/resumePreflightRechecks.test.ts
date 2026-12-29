/**
 * `phax resume` re-checks the run-independent inputs that can change between
 * two invocations (spec preflight-before-naming) before it creates any
 * worktree for the next phase.
 *
 * Drives the real `runResume` against a temporary git repository and a
 * separate temporary state root. The paused run is built with the real
 * `createRunFolder`, then phase-01 is marked committed and the run interrupted,
 * following the fixtures in skillEditConsent.test.ts and resumeFrom*.test.ts.
 * Only the HOME-derived loaders and the provider backend are replaced.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Effect, Result, Layer } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { printedRefusal } from "../helpers/printedRefusal.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { loadConfig } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { loadOrExtractPlan } from "../../src/app/loadOrExtractPlan.js";
import { loadProviderConfig } from "../../src/app/loadRouting.js";
import { setRunStatus } from "../../src/app/registry.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeShortName } from "../../src/domain/branded.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import { type FakeBackendImpl, makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import {
  createPreflightRepo,
  FIXTURE_EFFORT,
  FIXTURE_MODEL,
  git,
  type PreflightRepo,
  recordingOutput,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { checkedHome } from "../helpers/testHome.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";

/** `phax resume <ref> --yes`, or `--dry-run` without `yes`, through the runner: stdout lines to
 *  `port.log`, stderr (notes and a declared error's sentence alike) to `port.error` as one
 *  entry. */
async function runResume(
  ref: string,
  opts: { yes?: boolean },
  port: { log(m: string): void; error(m: string): void },
): Promise<number> {
  const result = await phaxCall(["resume", ref, opts.yes === true ? "--yes" : "--dry-run"]);
  for (const line of result.outLines) port.log(line);
  if (result.err !== "") port.error(result.err.replace(/\n$/, ""));
  return result.code;
}

// A temporary home for the modules that compute their ~/.phax paths at import.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
// Telemetry off: resume's run telemetry is not under test here.
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// The routing loaders read ~/.phax; serve the built-in defaults instead.
vi.mock("../../src/app/loadRouting.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadRouting.js")>();
  const effect = await import("effect");
  const defaults = await import("../../src/domain/routing/defaults.js");
  return {
    ...actual,
    loadModelRouting: vi.fn(() => effect.Effect.succeed(defaults.DEFAULT_MODEL_ROUTING)),
    loadProviderConfig: vi.fn(() => effect.Effect.succeed(defaults.DEFAULT_PROVIDER_CONFIG)),
  };
});
/** Every fake provider the run layers built: their calls are the agent sessions started. */
const backends = vi.hoisted(() => [] as FakeBackendImpl[]);

// No test may reach a real provider CLI.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const fakes = await import("../../src/infra/fakes/backend.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn(() => {
      const backend = fakes.makeFakeBackend();
      backends.push(backend.impl);
      return backend.layer;
    }),
  };
});

const MCP_FILE = "mcp/server.json";
const RECORDS_REMOTE = "git@records.example:acme/records.git";

const HANDOFF_CONTENT = [
  "## What was delivered",
  "Step 01.",
  "## Key decisions and why",
  "None.",
  "## Exact locations (file paths and exported names)",
  "src/step-01.ts",
  "## What the next phase needs to know",
  "Nothing.",
].join("\n");

/** Every provider disabled: no phase model has a provider or a permitted route. */
const ALL_PROVIDERS_DISABLED: ProviderConfig = {
  ...DEFAULT_PROVIDER_CONFIG,
  providers: Object.fromEntries(
    Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([id, entry]) => [
      id,
      { ...entry, enabled: false },
    ]),
  ),
};

/**
 * Create a two-phase run with the real createRunFolder, then pause it after
 * phase-01 committed and was cleaned up, so `phax resume` picks it up at
 * phase-02.
 */
async function pauseAfterPhase01(roots: PreflightRepo): Promise<string> {
  // The default home under the suite's isolated HOME, as `phax resume` uses it.
  const config = Result.getOrThrow(loadConfig(roots.repo, checkedHome(phaxHomeOf({}))));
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
  // What `phax run` records against the suite's home: the built-in routing table's priority, so
  // a resume finds no drift and routes as the home does.
  const recording = {
    ...RECORDED_RUN,
    providerPriority: {
      providers: DEFAULT_MODEL_ROUTING.providerPriority,
      source: "model-routing",
    },
  } as const;
  const { runPath } = await Effect.runPromise(
    createRunFolder(shortName, planMd, plan, config, recording, "plan.md").pipe(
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
  await writeFile(join(phase01, "phase-handoff.md"), HANDOFF_CONTENT);

  const statusPath = join(runPath, "run-status.json");
  const runStatus = JSON.parse(readFileSync(statusPath, "utf8")) as Record<string, unknown>;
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
  return shortName;
}

/** A phase routing refuses with every provider off: the refusal's reasons, without its help line. */
function modelFailure(phaseId: string): string {
  return [
    `\n  ${phaseId} (${FIXTURE_MODEL}/${FIXTURE_EFFORT}):`,
    `    - ✗ \`${FIXTURE_MODEL} @ ${FIXTURE_EFFORT}\` cannot run, because no enabled provider serves it`,
    "    - `claude-code` serves it, and is disabled",
    `    - \`codex-cli\` is linked from \`${FIXTURE_MODEL} @ ${FIXTURE_EFFORT}\`, and is disabled`,
  ].join("\n");
}

/** The routing refusal's help line, printed once after every phase's reasons, naming the
 *  providers.json of the test's phax home (`~/.phax` under the mocked home). */
function modelHelp(): string {
  return `\nhelp: enable one with \`"enabled": true\` under \`"providers"\` in \`${join(homedir(), ".phax", "providers.json")}\``;
}

interface RecheckCase {
  readonly change: (roots: PreflightRepo) => void;
  readonly message: (roots: PreflightRepo) => string;
  /** The refusal leaves the interrupted run's state and last error as they were (spec §5.9). */
  readonly keepsRunState?: true;
}

const CASES: Record<string, RecheckCase> = {
  "the mcp.allow file named in phax.json is deleted": {
    change: (roots) => rmSync(join(roots.repo, MCP_FILE)),
    // The entry is resolved against the main checkout before the preflight reads it (spec §5.25).
    message: (roots) =>
      [
        "Security preflight failed: 1 `mcp.allow` entry does not resolve to a readable file",
        `  missing: "${join(roots.repo, MCP_FILE)}"`,
        "help: give each `mcp.allow` entry as the path to an MCP server config file, not as a server name",
      ].join("\n"),
  },
  "the records clone is removed": {
    change: (roots) =>
      rmSync(join(roots.stateRoot, "records", roots.namespace), { recursive: true, force: true }),
    message: (roots) =>
      [
        `records destination \`${RECORDS_REMOTE}\` has no local clone`,
        `  at: ${join(roots.stateRoot, "records", roots.namespace)}`,
        "help: run `phax records sync` before starting this run",
      ].join("\n"),
  },
  "the provider serving phase-02's model is disabled with no permitted route": {
    change: () => {
      vi.mocked(loadProviderConfig).mockReturnValueOnce(Effect.succeed(ALL_PROVIDERS_DISABLED));
    },
    message: () =>
      [
        `Model preflight failed: 2 phase(s) have a model configuration that phax cannot run`,
        modelFailure("phase-01"),
        modelFailure("phase-02"),
        modelHelp(),
      ].join("\n"),
  },
  "the run folder's plan.md loses phase-02's section": {
    change: (roots) => {
      const planMdPath = runPlanMdPath(roots);
      const planMd = readFileSync(planMdPath, "utf8");
      writeFileSync(planMdPath, planMd.slice(0, planMd.indexOf("## phase-02")));
    },
    message: (roots) =>
      [
        `Plan preflight failed: phase-02 has no section in plan.md`,
        `  a "## phase-02 — …" heading is expected`,
        `help: fix the plan, then check it with \`phax plans lint ${runPlanMdPath(roots)}\``,
      ].join("\n"),
  },
  "the run folder's plan.md gains a Model reason line": {
    change: (roots) => addHeaderLines(roots, ["**Model reason:** old label"]),
    message: () =>
      [
        `Model preflight failed: 1 phase(s) have a model configuration that phax cannot run`,
        `\n  phase-01 (${FIXTURE_MODEL}/${FIXTURE_EFFORT}):`,
        "    - `**Model reason:**` is no longer read, so write `**Assignment reason:**` instead",
      ].join("\n"),
  },
  // The run's phax-plan.json still plans phase-02's file, which the
  // planned-work rule reports once phase-02 reads as interactive.
  "the run folder's plan.md makes its last phase interactive": {
    change: (roots) => addLastPhaseHeaderLines(roots, ["**Mode:** interactive"]),
    message: (roots) =>
      [
        `Interactive preflight failed: the plan has 2 error(s)`,
        `  phase-02  an interactive phase cannot be the last phase (the final phase is already kept open)`,
        `  phase-02  plans src/step-02.ts to create; an interactive phase plans no work`,
        `help: fix the plan, then check it with \`phax plans lint ${runPlanMdPath(roots)}\``,
      ].join("\n"),
    keepsRunState: true,
  },
  "the run folder's plan.md gains an oracle declaration": {
    change: (roots) =>
      addHeaderLines(roots, [
        "**Acceptance phase:** yes",
        "**Acceptance test files:** `src/step-01.ts`",
      ]),
    message: (roots) =>
      [
        `Acceptance preflight failed: the plan has 1 error(s)`,
        `  phase-01  acceptance phase declared, but no "acceptance" provider is configured (phax.json, phax.local.json or ~/.phax/config.json)`,
        `help: fix the plan, then check it with \`phax plans lint ${runPlanMdPath(roots)}\``,
      ].join("\n"),
  },
  "phax.json gains a bound phase-02 departs from": {
    change: (roots) => declareBounds(roots, [STEP_02_BOUND]),
    message: assignmentRefusal,
  },
  // The reason is read from the run folder's plan.md: one added to the
  // repository's plan.md does not reach the resumed run.
  "phax.json gains a bound and only the repository's plan.md states a reason": {
    change: (roots) => {
      declareBounds(roots, [STEP_02_BOUND]);
      stateReasonInRepositoryPlan(roots);
    },
    message: assignmentRefusal,
  },
  "phax.json gains a part bound and no architecture provider": {
    change: (roots) =>
      declareBounds(roots, [
        {
          kind: "part",
          part: "core-decide",
          model: FIXTURE_MODEL,
          effort: { min: "low", max: "high" },
        },
      ]),
    message: (roots) =>
      [
        `Assignment preflight failed: the assignment bounds report 1 error(s)`,
        "",
        `  assignments[0] (part core-decide): unresolved: no architecture provider is configured; no phase was compared with the bounds`,
        "",
        `help: check the plan with \`phax plans lint ${runPlanMdPath(roots)}\``,
      ].join("\n"),
  },
};

// A made-up bound phase-02 departs from (it creates src/step-02.ts at the
// fixture model), declared in phax.json after the stop.
const STEP_02_BOUND = {
  kind: "globs",
  globs: ["src/step-02.ts"],
  model: "claude-sonnet-5-5",
  effort: { min: "medium", max: "high" },
};

function declareBounds(roots: PreflightRepo, assignments: readonly unknown[]): void {
  const path = join(roots.repo, "phax.json");
  const config = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  writeFileSync(path, JSON.stringify({ ...config, assignments }, null, 2));
}

function assignmentRefusal(roots: PreflightRepo): string {
  return [
    `Assignment preflight failed: the assignment bounds report 1 error(s)`,
    "",
    `  phase-02 (${FIXTURE_MODEL}/${FIXTURE_EFFORT}):`,
    `    - outside assignments[0] (globs src/step-02.ts: claude-sonnet-5-5, medium–high) with no **Assignment reason:** line`,
    "",
    `help: check the plan with \`phax plans lint ${runPlanMdPath(roots)}\``,
  ].join("\n");
}

/** Adds a reason line to phase-02 in the repository's plan.md, not the run's copy. */
function stateReasonInRepositoryPlan(roots: PreflightRepo): void {
  const planMdPath = join(roots.repo, "plan.md");
  const planMd = readFileSync(planMdPath, "utf8");
  const effortLine = `**Recommended effort:** ${FIXTURE_EFFORT}`;
  const phase02 = planMd.indexOf("## phase-02");
  writeFileSync(
    planMdPath,
    planMd.slice(0, phase02) +
      planMd
        .slice(phase02)
        .replace(effortLine, `${effortLine}\n**Assignment reason:** Moves one constant.`),
  );
}

/** Adds header lines to phase-01 in the paused run's own plan.md. */
function addHeaderLines(roots: PreflightRepo, lines: readonly string[]): void {
  const planMdPath = runPlanMdPath(roots);
  const effortLine = `**Recommended effort:** ${FIXTURE_EFFORT}`;
  const planMd = readFileSync(planMdPath, "utf8");
  writeFileSync(planMdPath, planMd.replace(effortLine, [effortLine, ...lines].join("\n")));
}

/** `addHeaderLines` on the last phase's header paragraph. */
function addLastPhaseHeaderLines(roots: PreflightRepo, lines: readonly string[]): void {
  const planMdPath = runPlanMdPath(roots);
  const effortLine = `**Recommended effort:** ${FIXTURE_EFFORT}`;
  const planMd = readFileSync(planMdPath, "utf8");
  const at = planMd.lastIndexOf(effortLine);
  writeFileSync(
    planMdPath,
    `${planMd.slice(0, at)}${[effortLine, ...lines].join("\n")}${planMd.slice(at + effortLine.length)}`,
  );
}

/** The paused run's own copy of plan.md, which `phax resume` reads. */
function runPlanMdPath(roots: PreflightRepo): string {
  return join(roots.stateRoot, "runs", `${roots.namespace}.foo`, "plan.md");
}

describe("phax resume — re-checks the inputs that can change before any worktree", () => {
  let roots: PreflightRepo | undefined;
  let origCwd: string;
  let home: ReturnType<typeof isolatePhaxHome>;

  beforeEach(() => {
    origCwd = process.cwd();
    home = isolatePhaxHome();
  });

  afterEach(() => {
    process.chdir(origCwd);
    removePreflightRepo(roots);
    roots = undefined;
    home.restore();
    vi.resetAllMocks();
  });

  it.each(Object.entries(CASES))("refuses when %s", async (_name, recheck) => {
    const r = createPreflightRepo({
      config: {
        security: { mcp: { mode: "allowlist", allow: [MCP_FILE] } },
        records: {
          transcript: false,
          destination: { kind: "repo", remote: RECORDS_REMOTE },
          autoPush: false,
        },
      },
      plan: { phases: [{}, {}] },
      files: { [MCP_FILE]: "{}\n" },
    });
    roots = r;
    process.chdir(r.repo);
    // Guard: every write below must land in the temporary state root.
    const config = loadConfig(r.repo, checkedHome(phaxHomeOf({}, home.home)));
    expect(Result.isSuccess(config) && config.success.stateRoot).toBe(r.stateRoot);
    // The records clone only has to exist for the run preflight to pass.
    await mkdir(join(r.stateRoot, "records", r.namespace), { recursive: true });

    const shortName = await pauseAfterPhase01(r);

    // Resumable at phase-02 while every input is still valid.
    const probe = recordingOutput();
    expect(await runResume(shortName, {}, probe.port)).toBe(0);
    expect(probe.logs.some((l) => l.includes("would resume from phase 2: phase-02"))).toBe(true);
    expect(probe.errors).toEqual([]);

    const worktreesBefore = git(["worktree", "list", "--porcelain"], r.repo);
    const runStatusPath = join(
      r.stateRoot,
      "runs",
      `${r.namespace}.${shortName}`,
      "run-status.json",
    );
    const statusBefore = JSON.parse(readFileSync(runStatusPath, "utf8")) as Record<string, unknown>;
    recheck.change(r);
    const out = recordingOutput();

    const code = await runResume(shortName, { yes: true }, out.port);

    expect(code).toBe(11);
    expect(out.errors.join("\n")).toBe(printedRefusal(`phax resume failed: ${recheck.message(r)}`));
    if (recheck.keepsRunState === true) {
      const statusAfter = JSON.parse(readFileSync(runStatusPath, "utf8")) as Record<
        string,
        unknown
      >;
      expect(statusAfter["state"]).toBe(statusBefore["state"]);
      expect(statusAfter["lastError"]).toBe(statusBefore["lastError"]);
    }
    expect(
      existsSync(join(r.stateRoot, "worktrees", `${r.namespace}.${shortName}`, "phase-02")),
    ).toBe(false);
    expect(git(["worktree", "list", "--porcelain"], r.repo)).toBe(worktreesBefore);
  });

  it("refuses a well-formed oracle run once phax.json loses its acceptance block", async () => {
    const r = createPreflightRepo({
      config: { acceptance: { command: "node tools/oracles.mjs" } },
      plan: {
        phases: [
          {
            headerLines: [
              "**Acceptance phase:** yes",
              "**Acceptance test files:** `src/step-01.ts`",
            ],
          },
          {},
        ],
      },
    });
    roots = r;
    process.chdir(r.repo);
    const config = loadConfig(r.repo, checkedHome(phaxHomeOf({}, home.home)));
    expect(Result.isSuccess(config) && config.success.stateRoot).toBe(r.stateRoot);

    const shortName = await pauseAfterPhase01(r);

    // Resumable at phase-02 while the provider is configured.
    const probe = recordingOutput();
    expect(await runResume(shortName, {}, probe.port)).toBe(0);
    expect(probe.logs.some((l) => l.includes("would resume from phase 2: phase-02"))).toBe(true);
    expect(probe.errors).toEqual([]);

    const worktreesBefore = git(["worktree", "list", "--porcelain"], r.repo);
    const phaxJsonPath = join(r.repo, "phax.json");
    const { acceptance: _acceptance, ...withoutAcceptance } = JSON.parse(
      readFileSync(phaxJsonPath, "utf8"),
    ) as Record<string, unknown>;
    writeFileSync(phaxJsonPath, JSON.stringify(withoutAcceptance, null, 2));
    const out = recordingOutput();

    const code = await runResume(shortName, { yes: true }, out.port);

    expect(code).toBe(11);
    expect(out.errors.join("\n")).toBe(
      printedRefusal(
        `phax resume failed: ${[
          `Acceptance preflight failed: the plan has 1 error(s)`,
          `  phase-01  acceptance phase declared, but no "acceptance" provider is configured (phax.json, phax.local.json or ~/.phax/config.json)`,
          `help: fix the plan, then check it with \`phax plans lint ${runPlanMdPath(r)}\``,
        ].join("\n")}`,
      ),
    );
    expect(
      existsSync(join(r.stateRoot, "worktrees", `${r.namespace}.${shortName}`, "phase-02")),
    ).toBe(false);
    expect(git(["worktree", "list", "--porcelain"], r.repo)).toBe(worktreesBefore);
  });

  // ac-header-old: the run folder's plan.md edited back to the Oracle lines.
  it("refuses an acceptance run whose plan.md was edited back to the Oracle lines, naming both", async () => {
    const r = createPreflightRepo({
      config: { acceptance: { command: "node tools/oracles.mjs" } },
      plan: {
        phases: [
          {
            headerLines: [
              "**Acceptance phase:** yes",
              "**Acceptance test files:** `src/step-01.ts`",
            ],
          },
          {},
        ],
      },
    });
    roots = r;
    process.chdir(r.repo);

    const shortName = await pauseAfterPhase01(r);

    const worktreesBefore = git(["worktree", "list", "--porcelain"], r.repo);
    const planMdPath = runPlanMdPath(r);
    const planMd = readFileSync(planMdPath, "utf8");
    const edited = planMd
      .replace("**Acceptance phase:** yes", "**Oracle phase:** yes")
      .replace("**Acceptance test files:**", "**Oracle files:**");
    expect(edited).not.toBe(planMd);
    writeFileSync(planMdPath, edited);
    const out = recordingOutput();

    const code = await runResume(shortName, { yes: true }, out.port);

    expect(code).toBe(11);
    expect(out.errors.join("\n")).toBe(
      printedRefusal(
        `phax resume failed: ${[
          `Acceptance preflight failed: the plan has 2 error(s)`,
          `  phase-01  **Oracle phase:** is no longer read: write **Acceptance phase:**`,
          `  phase-01  **Oracle files:** is no longer read: write **Acceptance test files:**`,
          `help: fix the plan, then check it with \`phax plans lint ${planMdPath}\``,
        ].join("\n")}`,
      ),
    );
    expect(
      existsSync(join(r.stateRoot, "worktrees", `${r.namespace}.${shortName}`, "phase-02")),
    ).toBe(false);
    expect(git(["worktree", "list", "--porcelain"], r.repo)).toBe(worktreesBefore);
  });
});

/** phase-02's model in the catalog-removal case: in the catalog when the run starts. */
const PHASE_02_MODEL = "claude-sonnet-5-5";

/** The built-in catalog without `model`, in every provider's families; a family left with no
 *  model is dropped. */
function catalogWithout(model: string): ProviderConfig {
  const providers = Object.fromEntries(
    Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([id, entry]) => {
      if (entry.families === undefined) return [id, entry] as const;
      const families = Object.fromEntries(
        Object.entries(entry.families).flatMap(([family, { models }]) => {
          const [first, ...rest] = models.filter((m) => m.id !== model);
          return first === undefined ? [] : [[family, { models: [first, ...rest] }] as const];
        }),
      );
      return [id, { ...entry, families }] as const;
    }),
  );
  return { ...DEFAULT_PROVIDER_CONFIG, providers };
}

/** The branches the temporary repository holds for `phase`. */
function phaseBranches(roots: PreflightRepo, phase: string): string {
  return git(["branch", "--list", `*--${phase}`], roots.repo);
}

/** Every agent session the fake providers were asked to start or resume. */
function sessionsStarted(): number {
  return backends.reduce((n, b) => n + b.runCalls.length + b.resumeCalls.length, 0);
}

describe("phax resume — the resume preflight's decision, previewed then cleared", () => {
  let roots: PreflightRepo | undefined;
  let origCwd: string;
  let home: ReturnType<typeof isolatePhaxHome>;

  beforeEach(() => {
    origCwd = process.cwd();
    home = isolatePhaxHome();
    backends.length = 0;
  });

  afterEach(() => {
    process.chdir(origCwd);
    removePreflightRepo(roots);
    roots = undefined;
    home.restore();
    vi.resetAllMocks();
  });

  /** A two-phase run whose phase-02 uses PHASE_02_MODEL, interrupted after phase-01. */
  async function interruptedRun(): Promise<{ r: PreflightRepo; shortName: string }> {
    const r = createPreflightRepo({ plan: { phases: [{}, { model: PHASE_02_MODEL }] } });
    roots = r;
    process.chdir(r.repo);
    const config = loadConfig(r.repo, checkedHome(phaxHomeOf({}, home.home)));
    expect(Result.isSuccess(config) && config.success.stateRoot).toBe(r.stateRoot);
    return { r, shortName: await pauseAfterPhase01(r) };
  }

  // ac-resume-preview
  it("with --dry-run prints where the run resumes, exits 0 and creates nothing", async () => {
    const { r, shortName } = await interruptedRun();
    const worktreesBefore = git(["worktree", "list", "--porcelain"], r.repo);
    const out = recordingOutput();

    const code = await runResume(shortName, {}, out.port);

    expect(code).toBe(0);
    expect(out.logs).toEqual([
      `Run "${r.namespace}.${shortName}" (state: interrupted) — would resume from phase 2: phase-02`,
      // The run folder was built without a snapshot, so the resume takes one; a preview saves none.
      "configuration: the run had no snapshot; taken now from the main checkout",
      // The mode and priority the run recorded, each with its source.
      "security: secure (recorded at start, from phax.json security.profile)",
      "provider priority: mistral-vibe → codex-cli → claude-code (recorded for this run, from model-routing.json)",
      "",
      "  • Resume the run.",
      `    phax resume ${shortName} --yes`,
    ]);
    expect(out.errors).toEqual([]);
    expect(phaseBranches(r, "phase-02")).toBe("");
    expect(git(["worktree", "list", "--porcelain"], r.repo)).toBe(worktreesBefore);
    expect(sessionsStarted()).toBe(0);
  });

  // ac-resume-rechecks
  it("with --yes refuses with exit 11 once phase-02's model has left the catalog, before any work", async () => {
    const { r, shortName } = await interruptedRun();
    const worktreesBefore = git(["worktree", "list", "--porcelain"], r.repo);
    vi.mocked(loadProviderConfig).mockReturnValueOnce(
      Effect.succeed(catalogWithout(PHASE_02_MODEL)),
    );
    const out = recordingOutput();

    const code = await runResume(shortName, { yes: true }, out.port);

    expect(code).toBe(11);
    expect(out.errors).toEqual([
      [
        "phax resume failed: Model preflight failed: 1 phase(s) have a model configuration that phax cannot run",
        "",
        `  phase-02 (${PHASE_02_MODEL}/${FIXTURE_EFFORT}):`,
        `    - model id "${PHASE_02_MODEL}" not found in catalog`,
      ].join("\n"),
    ]);
    expect(phaseBranches(r, "phase-02")).toBe("");
    expect(
      existsSync(join(r.stateRoot, "worktrees", `${r.namespace}.${shortName}`, "phase-02")),
    ).toBe(false);
    expect(git(["worktree", "list", "--porcelain"], r.repo)).toBe(worktreesBefore);
    expect(sessionsStarted()).toBe(0);
  });
});
