/**
 * The preflight-before-naming order guard (spec §5.10) and its acceptance suite.
 *
 * Drives the real `runRun` against a temporary git repository and a separate
 * temporary state root: real config loading, extraction, git, filesystem,
 * registry, lock and run-folder code. Only the HOME-derived loaders (telemetry
 * config, routing/provider config) and the provider backend are replaced.
 *
 * SCENARIOS is keyed by FreshRunPreflightStep, so a new preflight step without
 * a refusal scenario fails `pnpm test:type`; a step moved back after naming
 * fails its scenario's no-trace assertions.
 */
import { mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Result, Layer } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { resolveGateProfileById } from "../../src/domain/gate/gateProfile.js";
import { loadModelRouting, loadProviderConfig } from "../../src/app/loadRouting.js";
import { DEFAULT_PROVIDER_CONFIG } from "../../src/domain/routing/defaults.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { loadOrExtractPlan } from "../../src/app/loadOrExtractPlan.js";
import { reconcileRecordsSync } from "../../src/app/recordsSync.js";
import type { FreshRunPreflightStep } from "../../src/app/runPreflight.js";
import { ConfigValidationError } from "../../src/domain/errors.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { lintPlan } from "../../src/app/lintPlan.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { printedRefusal } from "../helpers/printedRefusal.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import {
  createPreflightRepo,
  type Fixture,
  git,
  type PreflightRepo,
  recordingOutput,
  removePreflightRepo,
  snapshotRepo,
  writeFixtureFile,
} from "./helpers/preflightRepo.js";
import { checkedHome } from "../helpers/testHome.js";

/** `phax run --plan <plan>` through phax's program; stdout lands in `port.log` and stderr in
 *  `port.error` (the runner no longer tells a warning from an error). */
async function runRun(
  opts: {
    plan: string;
    shortName?: string;
    trace?: boolean;
    allowSkillEdits?: boolean;
    dryRun?: boolean;
  },
  port: ReturnType<typeof recordingOutput>["port"],
): Promise<number> {
  const result = await phaxCall([
    "run",
    ...(opts.shortName === undefined ? [] : [opts.shortName]),
    "--plan",
    opts.plan,
    ...(opts.allowSkillEdits === true ? ["--allow-skill-edits"] : []),
    ...(opts.trace === true ? ["--trace"] : []),
    ...(opts.dryRun === true ? ["--dry-run"] : []),
  ]);
  // One message per write: a multi-line sentence is one write.
  for (const write of result.writes) {
    (write.stream === "out" ? port.log : port.error)(write.text.replace(/\n$/, ""));
  }
  return result.code;
}

// A temporary home for the modules that compute their ~/.phax paths at import.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
// Telemetry on, so a run that got as far as executePlan would leave a
// semantic.jsonl (with --trace) under its run folder.
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: true })) };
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
// No test may reach a real provider CLI, whether through extraction fallback
// or phase work.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const fakes = await import("../../src/infra/fakes/backend.js");
  return { ...actual, makeNodeBackendLayer: vi.fn(() => fakes.makeFakeBackend().layer) };
});
// The plan checks refuse an undefined declared profile before the shared set,
// so the gate-profile scenario forces the shared set's own refusal through this
// pass-through spy: the plan checks' resolution passes, the shared set's fails.
vi.mock("../../src/domain/gate/gateProfile.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/domain/gate/gateProfile.js")>();
  return { ...actual, resolveGateProfileById: vi.fn(actual.resolveGateProfileById) };
});
// A deterministically parsed phase is always locatable, so the phase-sections
// scenario simulates a model-extracted plan through this pass-through spy.
vi.mock("../../src/app/loadOrExtractPlan.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadOrExtractPlan.js")>();
  return { ...actual, loadOrExtractPlan: vi.fn(actual.loadOrExtractPlan) };
});

const SKILL_FILE = ".claude/skills/foo/SKILL.md";
const RECORDS_REMOTE = "git@records.example:acme/records.git";
const RECORDS_CONFIG = {
  transcript: false,
  destination: { kind: "repo", remote: RECORDS_REMOTE },
  autoPush: false,
};
const UNKNOWN_MODEL = "claude-nope-9";
// An mcp.allow file declaring a remote server, which no Codex session can be given.
const REMOTE_ALLOW = "mcp/remote.json";
const REMOTE_ALLOW_FILE = JSON.stringify({
  mcpServers: { remote: { type: "http", url: "https://mcp.example/" } },
});
// The built-in provider config with codex-cli enabled.
const BUILT_IN_CODEX = DEFAULT_PROVIDER_CONFIG.providers["codex-cli"];
if (BUILT_IN_CODEX === undefined) throw new Error("the built-in provider config has no codex-cli");
const CODEX_PROVIDER_CONFIG: ProviderConfig = {
  ...DEFAULT_PROVIDER_CONFIG,
  providers: {
    ...DEFAULT_PROVIDER_CONFIG.providers,
    "codex-cli": { ...BUILT_IN_CODEX, enabled: true },
  },
};
const STALE_PLAN = "docs/plans/2612011200-foo-plan.md";
const ROUTING_PARSE_ERROR = `Failed to parse "/fixture-home/.phax/model-routing.json": SyntaxError: Unexpected token`;

const REQUIRED_COMMANDS_MESSAGE = [
  `Security preflight failed: the plan requires 1 command(s) that the frozen set does not cover`,
  `  missing: "make deploy"`,
  "help: add the missing commands to `security.agentCommands` in `phax.json` before running",
].join("\n");

const INTERACTIVE_LINE = "**Mode:** interactive";
const ORACLE_LINES = ["**Acceptance phase:** yes", "**Acceptance test files:** `src/step-01.ts`"];
const LINT_HINT = "help: fix the plan, then check it with `phax plans lint plan.md`";
// A plan whose last phase is interactive and plans nothing: one placement error.
const LAST_INTERACTIVE_PHASES = [
  {},
  { headerLines: [INTERACTIVE_LINE], plannedFilesToCreate: [] },
] as const;
const INTERACTIVE_MESSAGE = [
  "Interactive preflight failed: the plan has 1 error(s)",
  "  phase-02  an interactive phase cannot be the last phase (the final phase is already kept open)",
  LINT_HINT,
].join("\n");
const NO_PROVIDER_ROW =
  '  phase-01  acceptance phase declared, but no "acceptance" provider is configured (phax.json, phax.local.json or ~/.phax/config.json)';
const ORACLE_MESSAGE = [
  "Acceptance preflight failed: the plan has 1 error(s)",
  NO_PROVIDER_ROW,
  LINT_HINT,
].join("\n");
// The same text lint prints for the label error, under the model preflight header.
const MODEL_REASON_MESSAGE = [
  "Model preflight failed: 1 phase(s) have a model configuration that phax cannot run",
  "\n  phase-01 (claude-opus-5-5/medium):",
  "    - `**Model reason:**` is no longer read, so write `**Assignment reason:**` instead",
].join("\n");

// Made-up assignment bounds over the fixture's phase-01, which creates
// src/step-01.ts at claude-opus-5-5 / medium: both name another model.
const BOUND_EFFORT = { min: "medium", max: "high" };
const STEP_BOUND = {
  kind: "globs",
  globs: ["src/step-01.ts"],
  model: "claude-sonnet-5-5",
  effort: BOUND_EFFORT,
};
const STEPS_PART_BOUND = {
  kind: "part",
  part: "steps",
  model: "claude-sonnet-5-5",
  effort: BOUND_EFFORT,
};
/** A committed architecture provider: reads its request, prints a report with a `steps` part. */
const ARCHITECTURE_PROVIDER = [
  "for await (const _chunk of process.stdin);",
  `process.stdout.write(${JSON.stringify(
    JSON.stringify({
      $schema: schemaUrl("architecture-report", CURRENT_STAMPS["architecture-report"]),
      body: "# Architecture — acme",
      parts: [{ id: "steps", name: "steps", description: "The steps.", globs: ["src/**"] }],
    }),
  )});`,
].join("\n");

function assignmentRefusal(covers: string): string {
  return [
    "Assignment preflight failed: the assignment bounds report 1 error(s)",
    "",
    "  phase-01 (claude-opus-5-5/medium):",
    `    - outside assignments[0] (${covers}: claude-sonnet-5-5, medium–high) with no **Assignment reason:** line`,
    "",
    "help: check the plan with `phax plans lint plan.md`",
  ].join("\n");
}

interface RefusalScenario {
  /** Committed fixture content; the tree is clean unless `arrange` dirties it. */
  readonly fixture?: Fixture;
  /** Runs after the fixture commit and before the snapshot. */
  readonly arrange?: (roots: PreflightRepo) => void;
  /** The plan `phax run --plan` is given; plan.md when absent. */
  readonly plan?: string;
  readonly exitCode: number;
  /** Extra `phax run` flags, and the short-name argument. */
  readonly flags?: { readonly allowSkillEdits?: boolean; readonly shortName?: string };
  /** The single error line `phax run` prints: the unchanged message and prefix. */
  readonly errorLine: (roots: PreflightRepo) => string;
}

/** Commits plan.md's copy under docs/plans/ with no approval record: a stale repo-tracked plan. */
function commitStalePlan(roots: PreflightRepo): void {
  writeFixtureFile(roots.repo, STALE_PLAN, readFileSync(join(roots.repo, "plan.md"), "utf8"));
  git(["add", "-A"], roots.repo);
  git(["commit", "-q", "-m", "chore: a repo-tracked plan"], roots.repo);
}

/** Declares the `nightly` gate profile, which phax.json does not define, in plan.md, committed. */
function declareUndefinedGateProfile(roots: PreflightRepo): void {
  const path = join(roots.repo, "plan.md");
  writeFixtureFile(
    roots.repo,
    "plan.md",
    readFileSync(path, "utf8").replace("`standard`", "`nightly`"),
  );
  git(["commit", "-q", "-am", "chore: declare an undefined gate profile"], roots.repo);
}

// The plan checks: the dry run runs them too.
const PLAN_CHECK_SCENARIOS = {
  "plan-staleness": {
    arrange: commitStalePlan,
    plan: STALE_PLAN,
    exitCode: 12,
    errorLine: () =>
      [
        `\`${STALE_PLAN}\` is stale: no approval record exists for this plan`,
        `help: re-approve it with \`phax artifact approve ${STALE_PLAN} --by operator\``,
      ].join("\n"),
  },
  "short-name": {
    flags: { shortName: "bar" },
    exitCode: 2,
    errorLine: () =>
      "the short name `bar` does not match the plan's short name `foo`\nhelp: give `foo` as the short name",
  },
  "declared-gate-profile": {
    arrange: declareUndefinedGateProfile,
    exitCode: 2,
    errorLine: () =>
      [
        'gate profile "nightly" is not defined in phax.json (defined: standard)',
        "  the plan declares it under ## Gate profile; no worktree was created",
      ].join("\n"),
  },
} satisfies Record<"plan-staleness" | "short-name" | "declared-gate-profile", RefusalScenario>;

/** Gives the standard profile a protected writer whose `tools/debt/**` names no committed file. */
function declareWriterWithMissingCode(roots: PreflightRepo): void {
  const writer = {
    id: "prune-debt",
    command: "node tools/prune-debt.mjs",
    protectedWrites: ["debt-baseline.json"],
    runsFrom: ["tools/prune-debt.mjs", "tools/debt/**"],
  };
  // The standard profile's own beforeGate, the one followed by its steps.
  const profileSteps = '"beforeGate": [],\n      "steps"';
  const text = readFileSync(join(roots.repo, "phax.json"), "utf8");
  if (!text.includes(profileSteps)) throw new Error("the fixture phax.json changed shape");
  writeFixtureFile(
    roots.repo,
    "phax.json",
    text.replace(profileSteps, `"beforeGate": ${JSON.stringify([writer])},\n      "steps"`),
  );
  writeFixtureFile(roots.repo, "tools/prune-debt.mjs", "// prunes the debt baseline\n");
  git(["add", "-A"], roots.repo);
  git(["commit", "-q", "-m", "chore: a writer whose code is missing"], roots.repo);
}

const SCENARIOS = {
  ...PLAN_CHECK_SCENARIOS,
  "runs-from": {
    arrange: declareWriterWithMissingCode,
    exitCode: 2,
    errorLine: () =>
      `gateProfiles.standard.beforeGate[0].runsFrom[1]: "tools/debt/**" matches no file at the run's base`,
  },
  "skill-edit-consent": {
    fixture: { plan: { phases: [{ plannedFilesToCreate: [SKILL_FILE] }] } },
    exitCode: 11,
    errorLine: () =>
      [
        "Security preflight failed: the plan edits skill files, which requires --allow-skill-edits.",
        `  phase-01: ${SKILL_FILE}`,
        "Re-run with --allow-skill-edits to grant exactly these files.",
      ].join("\n"),
  },
  "routing-config": {
    arrange: () => {
      vi.mocked(loadModelRouting).mockReturnValueOnce(
        Effect.fail(
          new ConfigValidationError({
            message: ROUTING_PARSE_ERROR,
            path: "/fixture-home/.phax/model-routing.json",
          }),
        ),
      );
    },
    exitCode: 2,
    errorLine: () => `Failed to load routing config: ${ROUTING_PARSE_ERROR}`,
  },
  "gate-profile": {
    arrange: () => {
      const spy = vi.mocked(resolveGateProfileById);
      const actual = spy.getMockImplementation();
      if (actual === undefined) throw new Error("resolveGateProfileById is not spied");
      spy
        .mockImplementationOnce(actual)
        .mockImplementationOnce((_config, id) => Result.fail({ id, defined: [] }));
    },
    exitCode: 2,
    // On a fresh run the shared set resolves the profile the plan declares, as the plan checks
    // did, so its refusal reads as the declared profile's.
    errorLine: () =>
      [
        'gate profile "standard" is not defined in phax.json (defined: none)',
        "  the plan declares it under ## Gate profile; no worktree was created",
      ].join("\n"),
  },
  "required-commands": {
    fixture: { plan: { requiredCommands: ["make deploy"] } },
    exitCode: 11,
    errorLine: () => `phax run failed: ${REQUIRED_COMMANDS_MESSAGE}`,
  },
  "mcp-allow": {
    fixture: { config: { security: { mcp: { mode: "allowlist", allow: ["mcp/missing.json"] } } } },
    exitCode: 11,
    // The entry is resolved against the main checkout before the preflight reads it (spec §5.25).
    errorLine: (roots) =>
      `phax run failed: ${[
        "Security preflight failed: 1 `mcp.allow` entry does not resolve to a readable file",
        `  missing: "${join(roots.repo, "mcp/missing.json")}"`,
        "help: give each `mcp.allow` entry as the path to an MCP server config file, not as a server name",
      ].join("\n")}`,
  },
  "codex-mcp-allow": {
    fixture: {
      config: { security: { mcp: { mode: "allowlist", allow: [REMOTE_ALLOW] } } },
      files: { [REMOTE_ALLOW]: REMOTE_ALLOW_FILE },
      plan: { phases: [{ model: "gpt-6.2-sol", effort: "high" }] },
    },
    arrange: () => {
      vi.mocked(loadProviderConfig).mockReturnValue(Effect.succeed(CODEX_PROVIDER_CONFIG));
    },
    exitCode: 11,
    errorLine: (roots) =>
      [
        'phax run failed: Security preflight failed: `phase-01` routes to `codex-cli` under `mcp.mode` "allowlist"',
        `  server \`remote\` of \`${join(roots.repo, REMOTE_ALLOW)}\` is not a local command that Codex can be given, because only \`command\`, \`args\` and \`env\` are passed to Codex`,
      ].join("\n"),
  },
  "records-destination": {
    fixture: { config: { records: RECORDS_CONFIG } },
    exitCode: 11,
    errorLine: (roots) =>
      [
        `phax run failed: records destination \`${RECORDS_REMOTE}\` has no local clone`,
        `  at: ${join(roots.stateRoot, "records", roots.namespace)}`,
        "help: run `phax records sync` before starting this run",
      ].join("\n"),
  },
  "phase-models": {
    fixture: { plan: { phases: [{ model: UNKNOWN_MODEL }] } },
    exitCode: 11,
    errorLine: () =>
      `phax run failed: ${[
        `Model preflight failed: 1 phase(s) have a model configuration that phax cannot run`,
        `\n  phase-01 (${UNKNOWN_MODEL}/medium):`,
        `    - model id "${UNKNOWN_MODEL}" not found in catalog`,
      ].join("\n")}`,
  },
  "phase-sections": {
    // The extraction returns a second phase that plan.md has no section for.
    arrange: () => {
      const passThrough = vi.mocked(loadOrExtractPlan).getMockImplementation()!;
      vi.mocked(loadOrExtractPlan).mockImplementationOnce((opts) =>
        passThrough(opts).pipe(
          Effect.map((extracted) => {
            const [first] = extracted.plan.phases;
            const second = {
              ...first,
              id: "phase-02",
              title: "Step 02",
              planMarkdownAnchor: "#phase-02-step",
              plannedFilesToCreate: ["src/step-02.ts"],
            };
            return {
              ...extracted,
              plan: { ...extracted.plan, phases: [first, second] },
            } as typeof extracted;
          }),
        ),
      );
    },
    exitCode: 11,
    errorLine: () =>
      `phax run failed: ${[
        "Plan preflight failed: phase-02 has no section in plan.md",
        '  a "## phase-02 — …" heading is expected',
        "help: fix the plan, then check it with `phax plans lint plan.md`",
      ].join("\n")}`,
  },
  "assignment-bounds": {
    fixture: { config: { assignments: [STEP_BOUND] } },
    exitCode: 11,
    errorLine: () => `phax run failed: ${assignmentRefusal("globs src/step-01.ts")}`,
  },
  "interactive-phases": {
    fixture: { plan: { phases: LAST_INTERACTIVE_PHASES } },
    exitCode: 11,
    errorLine: () => `phax run failed: ${INTERACTIVE_MESSAGE}`,
  },
  "acceptance-phases": {
    fixture: { plan: { phases: [{ headerLines: ORACLE_LINES }, {}] } },
    exitCode: 11,
    errorLine: () => `phax run failed: ${ORACLE_MESSAGE}`,
  },
  "clean-tree": {
    arrange: (roots) => writeFixtureFile(roots.repo, "README.md", "# fixture, edited\n"),
    exitCode: 3,
    errorLine: () =>
      "phax run failed: the working tree is not clean\nhelp: commit or stash the changes, or pass `--allow-dirty`",
  },
  // No "hold" scenario: a scenario passes no --hold. tests/integration/holdCli.test.ts
  // drives its refusals through `runRun --hold`, and holdPreflight.test.ts through freshRunPreflight.
} satisfies Record<Exclude<FreshRunPreflightStep, "hold">, RefusalScenario>;

// Refusals that share a step with another scenario above.
const EXTRA_SCENARIOS: Record<string, RefusalScenario> = {
  "skill-edit-consent (a granted skill file a protected glob matches)": {
    fixture: {
      config: { protectedPaths: [".claude/skills/**"] },
      plan: { phases: [{ plannedFilesToCreate: [SKILL_FILE] }] },
    },
    flags: { allowSkillEdits: true },
    exitCode: 11,
    errorLine: () =>
      [
        "Security preflight failed: a skill edit grant names a protected path.",
        `  phase-01: ${SKILL_FILE} (protectedPaths[0] .claude/skills/**)`,
        "Protected paths are the operator's decision: drop the file from the plan, or the glob from protectedPaths in phax.json.",
      ].join("\n"),
  },
  "phase-models (a Model reason line)": {
    fixture: { plan: { phases: [{ headerLines: ["**Model reason:** old label"] }] } },
    exitCode: 11,
    errorLine: () => `phax run failed: ${MODEL_REASON_MESSAGE}`,
  },
  "assignment-bounds (a part bound the provider resolves)": {
    fixture: {
      config: {
        assignments: [STEPS_PART_BOUND],
        architecture: { command: "node acme-guard.mjs" },
      },
      files: { "acme-guard.mjs": ARCHITECTURE_PROVIDER },
    },
    exitCode: 11,
    errorLine: () => `phax run failed: ${assignmentRefusal("part steps")}`,
  },
  "assignment-bounds (an unresolved part bound)": {
    fixture: {
      config: {
        assignments: [STEP_BOUND, STEPS_PART_BOUND],
      },
    },
    exitCode: 11,
    errorLine: () =>
      `phax run failed: ${[
        "Assignment preflight failed: the assignment bounds report 1 error(s)",
        "",
        "  assignments[1] (part steps): unresolved: no architecture provider is configured; no phase was compared with the bounds",
        "",
        "help: check the plan with `phax plans lint plan.md`",
      ].join("\n")}`,
  },
  "assignment-bounds (an invalid bound)": {
    fixture: { config: { assignments: [{ ...STEP_BOUND, model: "claude-opus-9" }] } },
    exitCode: 11,
    errorLine: () =>
      `phax run failed: ${[
        "Assignment preflight failed: the assignment bounds report 1 error(s)",
        "",
        "  assignments[0].model: claude-opus-9 is not in the catalog",
        "",
        "help: check the plan with `phax plans lint plan.md`",
      ].join("\n")}`,
  },
  "acceptance-phases (an interactive last phase declaring an acceptance phase)": {
    fixture: { plan: { phases: [{}, { headerLines: [INTERACTIVE_LINE, ...ORACLE_LINES] }] } },
    exitCode: 11,
    errorLine: () =>
      `phax run failed: ${[
        "Acceptance preflight failed: the plan has 4 error(s)",
        "  phase-02  acceptance phase is passed by the next phase, and phase-02 is the last phase",
        "  phase-02  acceptance test file src/step-01.ts is not among this phase's planned files to create or to edit",
        "  phase-02  an interactive phase takes no acceptance role: it declares an acceptance phase",
        NO_PROVIDER_ROW.replace("phase-01", "phase-02"),
        LINT_HINT,
      ].join("\n")}`,
  },
  "interactive-phases (a malformed Mode line)": {
    fixture: { plan: { phases: [{ headerLines: ["**Mode:** review"] }] } },
    exitCode: 11,
    errorLine: () =>
      `phax run failed: ${[
        "Interactive preflight failed: the plan has 1 error(s)",
        `  phase-01  **Mode:** "review" is not a mode: only an interactive phase carries a Mode line (**Mode:** interactive); a headless phase carries no Mode line`,
        LINT_HINT,
      ].join("\n")}`,
  },
};

const SCENARIO_CASES = [...Object.entries(SCENARIOS), ...Object.entries(EXTRA_SCENARIOS)] as [
  string,
  RefusalScenario,
][];

describe("phax run — a preflight refusal precedes naming", () => {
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

  function enter(fixture?: Fixture): PreflightRepo {
    roots = createPreflightRepo(fixture);
    process.chdir(roots.repo);
    // Guard: every write below must land in the temporary state root.
    const config = loadConfig(roots.repo, checkedHome(phaxHomeOf({}, home.home)));
    expect(Result.isSuccess(config) && config.success.stateRoot).toBe(roots.stateRoot);
    return roots;
  }

  it.each(SCENARIO_CASES)(
    "%s: refuses with the unchanged message and leaves no trace",
    async (_step, scenario) => {
      const r = enter(scenario.fixture);
      scenario.arrange?.(r);
      const before = snapshotRepo(r);
      const out = recordingOutput();

      const code = await runRun(
        { plan: scenario.plan ?? "plan.md", trace: true, ...scenario.flags },
        out.port,
      );

      expect(code).toBe(scenario.exitCode);
      expect(out.errors.join("\n")).toBe(printedRefusal(scenario.errorLine(r)));
      expect(out.logs.filter((l) => l.startsWith("Run: "))).toEqual([]);
      expect(out.warnings.filter((w) => w.includes("already exists"))).toEqual([]);

      const after = snapshotRepo(r);
      expect(after.runs).toEqual([]);
      expect(after.runs).toEqual(before.runs);
      expect(after.registry).toEqual(before.registry);
      expect(after.phaxBranches).toBe("");
      expect(after.worktrees).toBe(before.worktrees);
      // Spec §5.7: the clean-tree refusal is read-only — porcelain identical.
      expect(after.status).toBe(before.status);
      expect(after.semanticJsonl).toEqual([]);
    },
  );

  it.each(Object.entries(PLAN_CHECK_SCENARIOS))(
    "%s: a dry run refuses it too, before printing its report",
    async (_step, scenario: RefusalScenario) => {
      const r = enter(scenario.fixture);
      scenario.arrange?.(r);
      const before = snapshotRepo(r);
      const out = recordingOutput();

      const code = await runRun(
        { plan: scenario.plan ?? "plan.md", dryRun: true, ...scenario.flags },
        out.port,
      );

      expect(code).toBe(scenario.exitCode);
      expect(out.errors.join("\n")).toBe(printedRefusal(scenario.errorLine(r)));
      expect(out.logs.filter((l) => l.includes("Dry run:"))).toEqual([]);
      const after = snapshotRepo(r);
      expect(after.runs).toEqual([]);
      expect(after.registry).toEqual(before.registry);
      expect(after.phaxBranches).toBe("");
    },
  );

  it("a records refusal, then `phax records sync`, lets the retry take the bare slug", async () => {
    const remote = realpathSync(mkdtempSync(join(tmpdir(), "phax-preflight-records-remote-")));
    try {
      git(["init", "-q", "--bare"], remote);
      disableGitAutoMaintenance(remote);
      const r = enter({ config: { records: RECORDS_CONFIG } });

      const first = recordingOutput();
      expect(await runRun({ plan: "plan.md" }, first.port)).toBe(11);
      expect(snapshotRepo(r).runs).toEqual([]);
      expect(snapshotRepo(r).registry).toBeNull();

      // The use case behind `phax records sync`, on real git and filesystem
      // layers. phax.json only admits network remotes, so the sync is pointed
      // at a local bare repository standing in for RECORDS_REMOTE.
      const config = Result.getOrThrow(loadConfig(r.repo, checkedHome(phaxHomeOf({}, home.home))));
      const synced = await Effect.runPromise(
        reconcileRecordsSync({
          records: { ...config.records, destination: { kind: "repo", remote } },
          stateRoot: config.stateRoot,
          namespace: config.namespace,
        }).pipe(Effect.provide(Layer.mergeAll(NodeFileSystemLayer, NodeGitLayer))),
      );
      expect(synced.kind).toBe("cloned");

      const second = recordingOutput();
      const code = await runRun({ plan: "plan.md" }, second.port);

      expect(second.logs).toContain(`Run: ${r.namespace}.foo`);
      expect(second.warnings.filter((w) => w.includes("already exists"))).toEqual([]);
      expect(git(["branch", "--list", "phax/foo"], r.repo)).not.toBe("");
      expect(code).not.toBe(11);
    } finally {
      removeTempDir(remote);
    }
  });

  // The plan the assignment-bounds scenario refuses, with a reason line in
  // plan.md: the same extracted plan now starts. Off the policy default in a
  // repository without bounds is a warning too.
  it.each([
    [
      "a stated departure from a bound",
      {
        config: { assignments: [STEP_BOUND] },
        plan: { phases: [{ headerLines: ["**Assignment reason:** Designs the step."] }] },
      },
    ],
    ["a repository without bounds", {}],
  ] satisfies [string, Fixture][])(
    "%s passes the preflight and names the run",
    async (_label, fixture) => {
      const r = enter(fixture);
      const out = recordingOutput();

      const code = await runRun({ plan: "plan.md" }, out.port);

      expect(out.logs).toContain(`Run: ${r.namespace}.foo`);
      expect(out.errors.filter((e) => e.includes("Assignment preflight"))).toEqual([]);
      expect(code).not.toBe(11);
    },
  );

  it("a well-formed oracle pair with a provider passes the preflight and names the run", async () => {
    const r = enter({
      config: { acceptance: { command: "./fake-oracles" } },
      plan: { phases: [{ headerLines: ORACLE_LINES }, {}] },
    });
    const out = recordingOutput();

    const code = await runRun({ plan: "plan.md" }, out.port);

    expect(out.logs).toContain(`Run: ${r.namespace}.foo`);
    expect(out.errors.filter((e) => e.includes("Oracle preflight"))).toEqual([]);
    expect(code).not.toBe(11);
  });

  it("a configured gate step claiming the oracle surface is a config error: exit 2, no run", async () => {
    const r = enter({
      config: { acceptance: { command: "./fake-oracles" } },
      plan: { phases: [{ headerLines: ORACLE_LINES }, {}] },
    });
    const phaxJsonPath = join(r.repo, "phax.json");
    const phaxJson = JSON.parse(readFileSync(phaxJsonPath, "utf8")) as Record<string, unknown>;
    writeFixtureFile(
      r.repo,
      "phax.json",
      JSON.stringify({
        ...phaxJson,
        beforeGate: [],
        gateProfiles: {
          standard: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "./fake-oracles", surface: "oracle", firing: "every-phase" }],
          },
        },
      }),
    );
    const before = snapshotRepo(r);
    const out = recordingOutput();

    const code = await runRun({ plan: "plan.md", trace: true }, out.port);

    expect(code).toBe(2);
    expect(out.errors[0]).toMatch(/^error: \S+phax\.json: invalid phax\.json:\n/);
    expect(out.errors[0]).toContain(
      'gateProfiles.standard.steps.0.surface: Expected "local" | "structural" | "product", actual "oracle"',
    );
    expect(out.logs.filter((l) => l.startsWith("Run: "))).toEqual([]);
    const after = snapshotRepo(r);
    expect(after.runs).toEqual([]);
    expect(after.registry).toEqual(before.registry);
    expect(after.phaxBranches).toBe("");
    expect(after.worktrees).toBe(before.worktrees);
    expect(after.semanticJsonl).toEqual([]);
  });

  // Lint and the run preflight report the same `oracles` error rows for the
  // same plan.md: lint's rows, printed as the preflight prints them, are the
  // rows of the preflight's refusal, in the same order.
  const PROVIDER = { acceptance: { command: "./fake-oracles" } };
  it.each([
    ["no provider", { plan: { phases: [{ headerLines: ORACLE_LINES }, {}] } }],
    [
      "an oracle file the phase does not plan",
      {
        config: PROVIDER,
        plan: {
          phases: [
            {
              headerLines: [
                "**Acceptance phase:** yes",
                "**Acceptance test files:** `src/step-01.ts`, `src/other.ts`",
              ],
            },
            {},
          ],
        },
      },
    ],
    [
      "an oracle last phase",
      { config: PROVIDER, plan: { phases: [{ headerLines: ORACLE_LINES }] } },
    ],
    [
      "a discharging phase that does not exist",
      {
        config: PROVIDER,
        plan: {
          phases: [
            {
              headerLines: [
                "**Acceptance phase:** passed by phase-09",
                "**Acceptance test files:** `src/step-01.ts`",
              ],
            },
            {},
          ],
        },
      },
    ],
    [
      "a malformed Acceptance phase line",
      {
        config: PROVIDER,
        plan: {
          phases: [
            {
              headerLines: [
                "**Acceptance phase:** maybe",
                "**Acceptance test files:** `src/step-01.ts`",
              ],
            },
            {},
          ],
        },
      },
    ],
    [
      "an interactive discharging phase",
      { plan: { phases: [{ headerLines: ORACLE_LINES }, { headerLines: [INTERACTIVE_LINE] }] } },
    ],
  ] satisfies [string, Fixture][])(
    "lint and the run preflight report the same acceptance rows: %s",
    async (_label, fixture) => {
      const r = enter(fixture);
      const config = Result.getOrThrow(loadConfig(r.repo, checkedHome(phaxHomeOf({}, home.home))));
      const report = await Effect.runPromise(
        lintPlan({
          planMdPath: join(r.repo, "plan.md"),
          reportPath: "plan.md",
          repoRelPath: "plan.md",
          config,
          home: checkedHome(phaxHomeOf({}, home.home)),
        }).pipe(
          Effect.provide(
            Layer.mergeAll(NodeFileSystemLayer, makeFakeShell().layer, makeFakeGit().layer),
          ),
        ),
      );
      const lintRows = report.findings
        .filter((f) => f.check === "acceptance" && f.severity === "error")
        .map((f) => `  ${f.phase ?? "-"}  ${f.message}`);
      expect(lintRows.length).toBeGreaterThan(0);
      const out = recordingOutput();

      const code = await runRun({ plan: "plan.md" }, out.port);

      expect(code).toBe(11);
      expect(out.errors.join("\n")).toBe(
        printedRefusal(
          `phax run failed: ${[`Acceptance preflight failed: the plan has ${lintRows.length} error(s)`, ...lintRows, LINT_HINT].join("\n")}`,
        ),
      );
      expect(snapshotRepo(r).runs).toEqual([]);
    },
  );

  it("lint exits with the interactive error the run preflight refuses on", async () => {
    const r = enter({ plan: { phases: LAST_INTERACTIVE_PHASES } });
    const config = Result.getOrThrow(loadConfig(r.repo, checkedHome(phaxHomeOf({}, home.home))));
    const report = await Effect.runPromise(
      lintPlan({
        planMdPath: join(r.repo, "plan.md"),
        reportPath: "plan.md",
        repoRelPath: "plan.md",
        config,
        home: checkedHome(phaxHomeOf({}, home.home)),
      }).pipe(
        Effect.provide(
          Layer.mergeAll(NodeFileSystemLayer, makeFakeShell().layer, makeFakeGit().layer),
        ),
      ),
    );
    const lintRows = report.findings
      .filter((f) => f.check === "interactive" && f.severity === "error")
      .map((f) => `  ${f.phase ?? "-"}  ${f.message}`);
    expect(lintRows).toEqual([INTERACTIVE_MESSAGE.split("\n")[1]]);
    const out = recordingOutput();

    expect(await runRun({ plan: "plan.md" }, out.port)).toBe(11);
    expect(out.errors.join("\n")).toBe(printedRefusal(`phax run failed: ${INTERACTIVE_MESSAGE}`));
    const after = snapshotRepo(r);
    expect(after.runs).toEqual([]);
  });

  it("several refusals at once report only the first, in today's order", async () => {
    const r = enter({
      plan: { requiredCommands: ["make deploy"], phases: [{ model: UNKNOWN_MODEL }] },
    });
    writeFixtureFile(r.repo, "README.md", "# fixture, edited\n");
    const out = recordingOutput();

    const code = await runRun({ plan: "plan.md" }, out.port);

    expect(code).toBe(11);
    expect(out.errors).toEqual([`phax run failed: ${REQUIRED_COMMANDS_MESSAGE}`]);
  });

  it("a refused run leaves the runs list unchanged", async () => {
    enter({ plan: { requiredCommands: ["make deploy"] } });
    const lsBefore = await phaxCall(["ls"]);
    expect(lsBefore.code).toBe(0);

    expect(await runRun({ plan: "plan.md" }, recordingOutput().port)).toBe(11);

    const lsAfter = await phaxCall(["ls"]);
    expect(lsAfter.code).toBe(0);
    expect(lsAfter.out).toEqual(lsBefore.out);
    expect(lsAfter.err).toEqual(lsBefore.err);
  });
});
