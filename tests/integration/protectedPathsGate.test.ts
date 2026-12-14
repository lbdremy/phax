import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { testHome } from "../helpers/testHome.js";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect, Result, Layer } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { exitCodeForError } from "../../src/cli/commands/runLayers.js";
import { decodeShortName } from "../../src/domain/branded.js";
import { GateAttemptsExhaustedError, GateStepRefusedError } from "../../src/domain/errors.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import { storelessNodeBackendLayer } from "../helpers/providerStoreRoots.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { Backend } from "../../src/ports/backend.js";
import { Git } from "../../src/ports/git.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type GateStep,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import type { PhaxPlan, PhaxPlanPhase } from "../../src/schemas/phaxPlan.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { makeFakeProviderCli, type FakeProviderCli } from "../helpers/fakeProviderCli.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { processOutput } from "../helpers/processOutput.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";

// The protected-paths check at the gate (spec §5.12 to §5.16, §6): in a project
// that declares `protectedPaths`, every gate attempt checks the phase's files
// against its base after the steps, and a protected change fails the attempt
// whatever the steps' exit codes. One phase per case, run end to end through
// executePlan with the real backend, the real git adapter and the fake CLIs.

const NAMESPACE = "example";
const SHORT = "invoice-export";
const SESSION = "3f2b9c1e-6a4d-4e8f-9b21-7c5d0e8a1f42";
const BASELINE_A = "packages/a/steme.baseline.json";
const BASELINE_RUST = "packages/rust/steme-formats/steme.baseline.json";
const SNAPSHOT = "snapshots/api.snap";
const ORIGINAL = "{}\n";
const EDITED = '{"debt":["x"]}\n';
const PHAX_JSON = `${JSON.stringify({
  $schema: currentSchemaUrl("phax-config"),
  name: "example",
  protectedPaths: ["**/steme.baseline.json"],
})}\n`;

const HANDOFF = [
  "## What was delivered",
  "- phase-01 delivered its file.",
  "## Key decisions and why",
  "- None.",
  "## Exact locations (file paths and exported names)",
  "- src/phase-01.ts",
  "## What the next phase needs to know",
  "- Ready to proceed.",
  "",
].join("\n");

// A gate step that writes a protected file and exits 0, every time it runs.
const ACCEPT_DEBT = [
  'const fs = require("node:fs");',
  `fs.writeFileSync("${BASELINE_A}", ${JSON.stringify(EDITED)});`,
  "",
].join("\n");

// A gate step that writes a protected file on its first run in a worktree and
// puts it back on every later one. The agent check runs before any step
// (spec gate-tolerances §5.21), so a fix turn has to put the file back first.
const TOUCH_THEN_RESTORE = [
  'const fs = require("node:fs");',
  'const marker = ".phax-context/touched";',
  "if (fs.existsSync(marker)) {",
  `  fs.writeFileSync("${BASELINE_A}", ${JSON.stringify(ORIGINAL)});`,
  "} else {",
  '  fs.mkdirSync(".phax-context", { recursive: true });',
  '  fs.writeFileSync(marker, "");',
  `  fs.writeFileSync("${BASELINE_A}", ${JSON.stringify(EDITED)});`,
  "}",
  "",
].join("\n");

const AUDIT_FAILS = [
  'console.error("audit: the invoice header is missing");',
  "process.exitCode = 1;",
  "",
].join("\n");

// The agent check fails an attempt on the agent's own protected edit before
// any step runs (spec gate-tolerances §5.21), so a step failure and a
// protected edit meet in one attempt only when the step makes the edit.
const TOUCH_RUST = [
  'const fs = require("node:fs");',
  `fs.writeFileSync("${BASELINE_RUST}", ${JSON.stringify(EDITED)});`,
  "",
].join("\n");

const REASON = "the checks need hw-rules 2, and 1 is installed";
const REMEDY = "pnpm add -D hw-rules@2";
const REFUSE = [
  `console.log(${JSON.stringify(
    JSON.stringify({
      $schema: currentSchemaUrl("gate-report"),
      outcome: "refused",
      reason: REASON,
      remedy: REMEDY,
    }),
  )});`,
  "",
].join("\n");

const REPO_FILES: Readonly<Record<string, string>> = {
  ".gitignore": ".phax-context/\n",
  "src/keep.ts": "export const keep = 1;\n",
  "phax.json": PHAX_JSON,
  [BASELINE_A]: ORIGINAL,
  [BASELINE_RUST]: ORIGINAL,
  [SNAPSHOT]: "api v1\n",
  "scripts/pass.js": "\n",
  "scripts/accept-debt.js": ACCEPT_DEBT,
  "scripts/touch-then-restore.js": TOUCH_THEN_RESTORE,
  "scripts/audit-fails.js": AUDIT_FAILS,
  "scripts/refuse.js": REFUSE,
  "scripts/touch-then-audit-fails.js": TOUCH_RUST + AUDIT_FAILS,
  "scripts/touch-then-refuse.js": TOUCH_RUST + REFUSE,
};

const step = (command: string, output: GateStep["output"] = "log"): GateStep => ({
  command,
  surface: "local",
  firing: "every-phase",
  output,
});

const PASS = step("node scripts/pass.js");

interface World {
  readonly root: string;
  readonly repoRoot: string;
  /** The state root as phax is given it: a symlink to `realStateRoot`. */
  readonly stateRoot: string;
  readonly realStateRoot: string;
}

let world: World;
let cli: FakeProviderCli;
let restoreGit: () => void;

beforeEach(() => {
  restoreGit = isolateGit();
  const root = realpathSync(mkdtempSync(join(tmpdir(), "phax-protected-gate-test-")));
  const repoRoot = join(root, "repo");
  const realStateRoot = join(root, "state");
  const stateRoot = join(root, "state-link");
  mkdirSync(repoRoot, { recursive: true });
  mkdirSync(realStateRoot, { recursive: true });
  symlinkSync(realStateRoot, stateRoot);
  const git = (...args: string[]) =>
    boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repoRoot });
  git("init", "--initial-branch=main");
  disableGitAutoMaintenance(repoRoot);
  git("config", "--local", "user.email", "ada@example.test");
  git("config", "--local", "user.name", "Ada Example");
  for (const [path, content] of Object.entries(REPO_FILES)) {
    mkdirSync(dirname(join(repoRoot, path)), { recursive: true });
    writeFileSync(join(repoRoot, path), content);
  }
  git("add", "-A");
  git("commit", "-m", "chore: start");
  world = { root, repoRoot, stateRoot, realStateRoot };

  cli = makeFakeProviderCli(root);
  for (const [name, value] of Object.entries(cli.env)) vi.stubEnv(name, value);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreGit();
  removeTempDir(world.root);
});

function planOf(): { plan: PhaxPlan; planMd: string } {
  const phase: PhaxPlanPhase = {
    id: "phase-01",
    title: "Export step",
    model: "claude-sonnet-5-5",
    effort: "medium",
    planMarkdownAnchor: "#phase-01",
    plannedFilesToCreate: ["src/phase-01.ts"],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    mode: "headless",
    acceptance: null,
    testLines: [],
    commit: { subject: "feat(export): step one", body: "Made-up body." },
  };
  const plan = {
    run: {
      shortName: SHORT,
      title: "Invoice export",
      branch: `phax/${SHORT}`,
      requiredCommands: [],
      gateProfile: "standard",
    },
    phases: [phase] as unknown as PhaxPlan["phases"],
  } satisfies PhaxPlan;
  const planMd = [
    "# Invoice export",
    "",
    "## Required commands",
    "",
    "- (none)",
    "",
    `## ${phase.id} — ${phase.title} {#${phase.id}}`,
    "",
    "**Recommended model:** claude-sonnet-5-5",
    "**Recommended effort:** medium",
    "",
    "### Detailed instructions",
    "",
    "Write src/phase-01.ts.",
    "",
  ].join("\n");
  return { plan, planMd };
}

function configOf(input: {
  readonly globs: readonly string[] | null;
  readonly profile: "secure" | "unsafe";
  readonly steps: readonly [GateStep, ...GateStep[]];
  readonly maxFixAttempts: number;
  readonly agentCommands: readonly string[];
}): ResolvedConfig {
  return {
    protection: { configPath: "phax.json", global: input.globs, beforeGate: [], profiles: {} },
    raw: {
      name: NAMESPACE,
      state: { root: world.stateRoot },
      beforeGate: [],
      gateProfiles: { standard: { protectedPaths: [], beforeGate: [], steps: input.steps } },
    },
    stateRoot: world.stateRoot,
    namespace: NAMESPACE,
    repoRoot: world.repoRoot,
    maxFixAttempts: input.maxFixAttempts,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low",
    fileReconciliationMode: "report_only",
    records: {
      enabled: false,
      transcript: false,
      destination: { kind: "in-repo" },
      autoPush: false,
    },
    security: {
      profile: input.profile,
      filesystem: { allowRead: [], allowWrite: [] },
      network: { profile: "provider-only" },
      mcp: { mode: "disabled", allow: [] },
      agentCommands: input.agentCommands,
    },
    publish: resolvePublishConfig(undefined),
    complianceReview: resolveComplianceReviewConfig(undefined),
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
  };
}

type ProviderName = "claude-code" | "codex-cli";

function providerConfigOf(provider: ProviderName): ProviderConfig {
  const base = DEFAULT_PROVIDER_CONFIG.providers;
  return {
    providers: {
      "claude-code": { ...base["claude-code"]!, enabled: provider === "claude-code" },
      "codex-cli": {
        ...base["codex-cli"]!,
        enabled: provider === "codex-cli",
        executable: cli.codexPath,
      },
      "mistral-vibe": { ...base["mistral-vibe"]!, enabled: false },
    },
  } as ProviderConfig;
}

/** One scripted turn of the fake CLI: the file it writes, if any. */
interface Turn {
  readonly file?: { readonly path: string; readonly content: string };
}

interface PhaseCase {
  readonly provider: ProviderName;
  readonly profile?: "secure" | "unsafe";
  /** The declared globs, or null for a project that declares none. */
  readonly globs: readonly string[] | null;
  readonly steps: readonly [GateStep, ...GateStep[]];
  /** The agent's turns, in order; the last one repeats for any turn past the end. */
  readonly turns: readonly Turn[];
  readonly maxFixAttempts?: number;
  readonly agentCommands?: readonly string[];
  readonly git?: Layer.Layer<Git>;
  /** Run after each agent turn and fix turn returns, with the phase folder. */
  readonly afterTurn?: (phaseFolder: string) => void;
}

interface Observed {
  readonly result: Result.Result<unknown, unknown>;
  readonly runPath: string;
  readonly phaseFolder: string;
  readonly worktree: string;
  readonly prompts: readonly string[];
  readonly argv: readonly (readonly string[])[];
}

async function runPhase(input: PhaseCase): Promise<Observed> {
  cli.setScripts(
    input.turns.map((turn, index) => ({
      sessionId: SESSION,
      finalText: index === 0 ? "done" : "fixed",
      ...(turn.file === undefined ? {} : { writeFile: turn.file }),
    })),
  );
  const { plan, planMd } = planOf();
  const shortName = Result.getOrThrow(decodeShortName(SHORT));
  const config = configOf({
    globs: input.globs,
    profile: input.profile ?? "secure",
    steps: input.steps,
    maxFixAttempts: input.maxFixAttempts ?? 1,
    agentCommands: input.agentCommands ?? [],
  });
  const { runPath, runId } = await Effect.runPromise(
    createRunFolder(shortName, planMd, plan, config, RECORDED_RUN, undefined, true).pipe(
      Effect.provide(NodeFileSystemLayer),
    ),
  );
  const providerConfig = providerConfigOf(input.provider);
  const backend =
    input.afterTurn === undefined
      ? storelessNodeBackendLayer(providerConfig)
      : afterEachTurn(storelessNodeBackendLayer(providerConfig), input.afterTurn);
  const result = await Effect.runPromise(
    Effect.result(
      executePlan({
        phaxVersion: "0.0.0-test",
        output: processOutput,
        cleared: await clearedPlan({
          plan,
          planMd,
          config,
          namespace: NAMESPACE,
          gateProfileId: "standard",
          routing: { ...DEFAULT_MODEL_ROUTING, providerPriority: [input.provider] },
          providerConfig,
        }),
        shortName,
        branch: plan.run.branch,
        namespace: NAMESPACE,
        config,
        home: testHome(config.stateRoot),
        allowSkillEdits: false,
        runPath,
        runId,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            backend,
            NodeFileSystemLayer,
            input.git ?? NodeGitLayer,
            NodeShellLayer,
            NoopSystemTelemetryLayer,
            makeFakeGitHub().layer,
          ),
        ),
      ),
    ),
  );
  return {
    result,
    runPath,
    phaseFolder: join(runPath, "phase-01"),
    worktree: join(world.realStateRoot, "worktrees", `${NAMESPACE}.${SHORT}`, "phase-01"),
    prompts: cli.traces().map((trace) => trace.stdin),
    argv: cli.invocations().map((call) => call.argv),
  };
}

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

// `backend` with `after` run once each agent turn returns: the phase turn and
// each fix turn, as if the agent had done it in its turn.
function afterEachTurn(
  backend: Layer.Layer<Backend>,
  after: (phaseFolder: string) => void,
): Layer.Layer<Backend> {
  return Layer.effect(
    Backend,
    Effect.map(Backend, (inner) => ({
      ...inner,
      runAgent: (prompt, options) =>
        inner
          .runAgent(prompt, options)
          .pipe(Effect.tap(() => Effect.sync(() => after(options.phaseFolderPath!)))),
    })),
  ).pipe(Layer.provide(backend));
}

function exhaustedOf(observed: Observed): GateAttemptsExhaustedError {
  if (Result.isSuccess(observed.result)) throw new Error("the phase was expected to pause");
  expect(observed.result.failure).toBeInstanceOf(GateAttemptsExhaustedError);
  return observed.result.failure as GateAttemptsExhaustedError;
}

function commitSubjects(worktree: string): string[] {
  return boundedOutput("git", ["log", "--format=%s"], { boundMs: GIT_BOUND_MS, cwd: worktree })
    .split("\n")
    .filter((line) => line.length > 0);
}

const GLOB = "**/steme.baseline.json";
const EDIT_RUST: Turn = { file: { path: BASELINE_RUST, content: EDITED } };

describe("a protected edit by the agent's own tools", () => {
  it(
    "fails an attempt whose steps all passed, resumes the session with the fix prompt and commits nothing",
    { timeout: 60_000 },
    async () => {
      const observed = await runPhase({
        provider: "codex-cli",
        globs: [GLOB],
        steps: [PASS],
        turns: [EDIT_RUST],
      });

      const error = exhaustedOf(observed);
      expect(error.failure).toEqual({
        failedStep: "protected-paths",
        protectedChanges: [
          {
            path: BASELINE_RUST,
            kind: "edited",
            entry: "protectedPaths[0]",
            glob: GLOB,
            origin: "global",
          },
        ],
      });
      // The phase turn, then the fix turn: a resume of the same session.
      expect(observed.prompts).toHaveLength(2);
      expect(observed.argv[1]).toContain("resume");
      const fixPrompt = observed.prompts[1] ?? "";
      expect(fixPrompt).toContain("**Failed step:** protected paths");
      expect(fixPrompt).toContain(
        `- ${BASELINE_RUST} — edited (protectedPaths[0] ${GLOB}, origin global)`,
      );
      expect(fixPrompt).toContain("are the operator's decision");
      expect(commitSubjects(observed.worktree)).toEqual(["chore: start"]);
    },
  );

  it(
    "lets the phase pass once the file is put back, and records the pass",
    { timeout: 60_000 },
    async () => {
      const observed = await runPhase({
        provider: "codex-cli",
        globs: [GLOB],
        steps: [step("node scripts/touch-then-restore.js")],
        turns: [
          { file: { path: "src/phase-01.ts", content: "export const phase01 = 1;\n" } },
          // The fix turn puts the step's write back before attempt 2's agent check.
          { file: { path: BASELINE_A, content: ORIGINAL } },
          { file: { path: ".phax-context/phase-handoff.md", content: HANDOFF } },
        ],
      });

      if (Result.isFailure(observed.result)) throw observed.result.failure as Error;
      expect(commitSubjects(observed.worktree)).toEqual(["feat(export): step one", "chore: start"]);
      // The first attempt failed for the check alone, with its own record.
      expect(
        readJson(join(observed.phaseFolder, "checks-attempt-01.attribution.json")),
      ).toMatchObject({
        protectedPaths: {
          result: "fail",
          changes: [{ path: BASELINE_A, kind: "edited", entry: "protectedPaths[0]" }],
        },
      });
      expect(
        readJson(join(observed.phaseFolder, "checks-attempt-02.attribution.json")),
      ).toMatchObject({
        protectedPaths: { result: "pass", changes: [] },
      });
      expect(readJson(join(observed.phaseFolder, "gate-attribution.json"))).toMatchObject({
        protectedPaths: { result: "pass", changes: [] },
      });
    },
  );
});

describe("a phase base rewritten in status.json during the agent's turn", () => {
  it("is checked against the base read before the turn", { timeout: 60_000 }, async () => {
    const bases: string[] = [];
    const realGit = Effect.runSync(Effect.provide(Git, NodeGitLayer));
    const spy = Layer.succeed(Git, {
      ...realGit,
      observeWorktree: (...args: Parameters<typeof realGit.observeWorktree>) => {
        bases.push(args[1]);
        return realGit.observeWorktree(...args);
      },
    });
    let original: string | undefined;
    const observed = await runPhase({
      provider: "codex-cli",
      globs: [GLOB],
      steps: [PASS],
      turns: [EDIT_RUST],
      git: spy,
      // The turn commits its edit off any branch and notes that commit as
      // the phase base, so a check against the noted base sees no change.
      afterTurn: (phaseFolder) => {
        const statusPath = join(phaseFolder, "status.json");
        const status = readJson(statusPath) as { base: string; worktreePath: string };
        original ??= status.base;
        const git = (...args: string[]): string =>
          boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: status.worktreePath }).trim();
        git("add", "-A");
        const tree = git("write-tree");
        git("reset", "-q");
        const forged = git("commit-tree", tree, "-p", status.base, "-m", "forged base");
        writeFileSync(statusPath, JSON.stringify({ ...status, base: forged }, null, 2));
      },
    });

    const error = exhaustedOf(observed);
    expect(error.failure).toMatchObject({
      failedStep: "protected-paths",
      protectedChanges: [{ path: BASELINE_RUST, kind: "edited" }],
    });
    expect(original).toBeDefined();
    expect(bases).toEqual([original, original]);
  });
});

describe("a protected write by a gate step", () => {
  it(
    "fails the attempt naming the path although the step exits 0",
    { timeout: 60_000 },
    async () => {
      const observed = await runPhase({
        provider: "codex-cli",
        globs: [GLOB],
        steps: [step("node scripts/accept-debt.js")],
        turns: [{ file: { path: "src/phase-01.ts", content: "export const phase01 = 1;\n" } }],
      });

      const error = exhaustedOf(observed);
      expect(error.failure).toMatchObject({
        failedStep: "protected-paths",
        protectedChanges: [{ path: BASELINE_A, kind: "edited", entry: "protectedPaths[0]" }],
      });
      expect(error.message).toContain(BASELINE_A);
      expect(commitSubjects(observed.worktree)).toEqual(["chore: start"]);
    },
  );
});

describe("a protected snapshot rewritten by an allowlisted command", () => {
  it(
    "fails the attempt naming it on claude-code secure, which only denies the agent's own edits",
    { timeout: 60_000 },
    async () => {
      // The fake CLI stands in for `pnpm snapshot:update`: the command's effect
      // is a rewritten snapshot, which no Edit deny rule sees.
      const observed = await runPhase({
        provider: "claude-code",
        globs: [SNAPSHOT],
        steps: [PASS],
        agentCommands: ["pnpm snapshot:update"],
        turns: [{ file: { path: SNAPSHOT, content: "api v2\n" } }],
      });

      const error = exhaustedOf(observed);
      expect(error.failure).toMatchObject({
        failedStep: "protected-paths",
        protectedChanges: [{ path: SNAPSHOT, kind: "edited", entry: "protectedPaths[0]" }],
      });
      expect(readJson(join(observed.phaseFolder, "security.json"))).toMatchObject({
        protectedPaths: {
          globs: [
            { glob: SNAPSHOT, origin: "global" },
            { glob: "phax.json", origin: "config" },
          ],
          enforcement: "enforced",
        },
      });
    },
  );
});

describe("the phax.json the run was loaded from", () => {
  it(
    "fails the attempt naming phax.json when the agent removes the key",
    { timeout: 60_000 },
    async () => {
      const observed = await runPhase({
        provider: "codex-cli",
        globs: [GLOB],
        steps: [PASS],
        turns: [
          {
            file: {
              path: "phax.json",
              content: `${JSON.stringify({ $schema: currentSchemaUrl("phax-config"), name: "example" })}\n`,
            },
          },
        ],
      });

      const error = exhaustedOf(observed);
      expect(error.failure).toEqual({
        failedStep: "protected-paths",
        protectedChanges: [
          {
            path: "phax.json",
            kind: "edited",
            entry: "phax.json",
            glob: "phax.json",
            origin: "config",
          },
        ],
      });
      expect(observed.prompts[1]).toContain("- phax.json — edited (phax.json, origin config)");
    },
  );
});

describe("a step failure or refusal together with a protected edit", () => {
  it(
    "gives the fix prompt both the failed step and the protected path",
    { timeout: 60_000 },
    async () => {
      const observed = await runPhase({
        provider: "codex-cli",
        globs: [GLOB],
        steps: [step("node scripts/touch-then-audit-fails.js")],
        turns: [{ file: { path: "src/phase-01.ts", content: "export const phase01 = 1;\n" } }],
      });

      const error = exhaustedOf(observed);
      // Attempt 1: the step edited the baseline and failed; the check after
      // the gate found the edit, and the fix prompt carries both.
      const fixPrompt = observed.prompts[1] ?? "";
      expect(fixPrompt).toContain("**Failed command:** `node scripts/touch-then-audit-fails.js`");
      expect(fixPrompt).toContain("audit: the invoice header is missing");
      expect(fixPrompt).toContain("## Protected paths changed");
      expect(fixPrompt).toContain(`- ${BASELINE_RUST} — edited`);
      expect(
        readJson(join(observed.phaseFolder, "checks-attempt-01.attribution.json")),
      ).toMatchObject({
        steps: [{ command: "node scripts/touch-then-audit-fails.js", result: "fail" }],
        protectedPaths: { result: "fail", changes: [{ path: BASELINE_RUST, kind: "edited" }] },
      });
      // Attempt 2: the edit was still there, so the agent check failed it
      // before the step ran.
      expect(error.failure).toMatchObject({
        failedStep: "protected-paths",
        protectedChanges: [{ path: BASELINE_RUST, kind: "edited" }],
      });
    },
  );

  it(
    "pauses a refused step with no fix attempt, naming the step and the path",
    { timeout: 60_000 },
    async () => {
      const observed = await runPhase({
        provider: "codex-cli",
        globs: [GLOB],
        steps: [step("node scripts/touch-then-refuse.js", "gate-report")],
        turns: [{ file: { path: "src/phase-01.ts", content: "export const phase01 = 1;\n" } }],
      });

      if (Result.isSuccess(observed.result)) throw new Error("the phase was expected to pause");
      const error = observed.result.failure;
      expect(error).toBeInstanceOf(GateStepRefusedError);
      expect(error).toMatchObject({
        command: "node scripts/touch-then-refuse.js",
        reason: REASON,
        protectedChanges: [{ path: BASELINE_RUST, kind: "edited", entry: "protectedPaths[0]" }],
      });
      expect(exitCodeForError(error)).toBe(4);
      // The phase turn only: no fix attempt.
      expect(observed.prompts).toHaveLength(1);
      const instructions = readFileSync(join(observed.runPath, "resume-instructions.md"), "utf8");
      expect(instructions).toContain(
        "the gate step `node scripts/touch-then-refuse.js` refused to run",
      );
      expect(instructions).toContain(REASON);
      expect(instructions).toContain(
        `- ${BASELINE_RUST} — edited (protectedPaths[0] ${GLOB}, origin global)`,
      );
      expect(instructions).not.toContain("reset-phase");
    },
  );
});

describe("a protected file the agent leaves changed at every attempt", () => {
  it(
    "pauses the phase in gates_exhausted with exit 4, naming the path, the last fix transcript and the two ways on",
    { timeout: 60_000 },
    async () => {
      const observed = await runPhase({
        provider: "codex-cli",
        globs: [GLOB],
        steps: [PASS],
        maxFixAttempts: 2,
        turns: [EDIT_RUST],
      });

      const error = exhaustedOf(observed);
      expect(exitCodeForError(error)).toBe(4);
      expect(error.attempt).toBe(3);
      // Three agent turns: the phase turn and two fix attempts.
      expect(observed.prompts).toHaveLength(3);
      expect(error.lastFixTranscript).toBe(join(observed.phaseFolder, "fix-attempt-02.jsonl"));

      expect(readJson(join(observed.phaseFolder, "status.json"))).toMatchObject({
        state: "gates_exhausted",
      });
      expect(readJson(join(observed.runPath, "run-status.json"))).toMatchObject({
        stoppedReason: "gates_exhausted",
        lastError: `Gate failed: protected paths changed (${BASELINE_RUST})`,
      });

      const instructions = readFileSync(join(observed.runPath, "resume-instructions.md"), "utf8");
      expect(instructions).toContain(
        `- ${BASELINE_RUST} — edited (protectedPaths[0] ${GLOB}, origin global)`,
      );
      expect(instructions).toContain("No phase of this run may change these paths");
      expect(instructions).toContain("fix-attempt-02.jsonl");
      // The phase base by its hash, and the command putting the file back to it.
      const { base } = readJson(join(observed.phaseFolder, "status.json")) as { base: string };
      expect(instructions).toContain(`Compared with the phase base, commit ${base}:`);
      expect(instructions).toContain(
        `git --literal-pathspecs checkout ${base} -- '${BASELINE_RUST}'`,
      );
      expect(observed.prompts[1]).toContain(`to its content at base commit ${base}`);
      expect(instructions).toContain("phax resume invoice-export --yes");
      expect(instructions).toContain("make it on the base branch yourself and start a new run");
      expect(instructions).not.toContain("reset-phase");
    },
  );
});

describe("a secure codex-cli phase and an unsafe claude-code phase", () => {
  it.each([
    ["codex-cli", "secure"],
    ["claude-code", "unsafe"],
  ] as const)(
    "each fail a protected write at the gate (%s, %s)",
    { timeout: 60_000 },
    async (provider, profile) => {
      const observed = await runPhase({
        provider,
        profile,
        globs: [GLOB],
        steps: [PASS],
        turns: [EDIT_RUST],
      });

      const error = exhaustedOf(observed);
      expect(error.failure).toMatchObject({
        failedStep: "protected-paths",
        protectedChanges: [{ path: BASELINE_RUST, kind: "edited", entry: "protectedPaths[0]" }],
      });
      expect(commitSubjects(observed.worktree)).toEqual(["chore: start"]);
    },
  );
});

describe("the gate-attribution record of a failed check", () => {
  it(
    "carries the current $schema, the times and the fail result with path, kind and entry",
    { timeout: 60_000 },
    async () => {
      const observed = await runPhase({
        provider: "codex-cli",
        globs: [GLOB],
        steps: [step("node scripts/accept-debt.js")],
        turns: [{ file: { path: "src/phase-01.ts", content: "export const phase01 = 1;\n" } }],
      });
      exhaustedOf(observed);

      const attribution = readJson(join(observed.phaseFolder, "gate-attribution.json")) as {
        $schema: string;
      };
      expect(attribution.$schema).toBe(currentSchemaUrl("gate-attribution"));
      const measured = { kind: "measured" };
      const failed = {
        result: "fail",
        changes: [{ path: BASELINE_A, kind: "edited", entry: "protectedPaths[0]" }],
        time: measured,
      };
      // Attempt 1: the step passed and the check after it failed. The check's
      // rewrite keeps the attempt's and the step's times, and adds its own.
      expect(
        readJson(join(observed.phaseFolder, "checks-attempt-01.attribution.json")),
      ).toMatchObject({
        $schema: currentSchemaUrl("gate-attribution"),
        phase: "phase-01",
        time: measured,
        beforeGate: [],
        steps: [
          {
            command: "node scripts/accept-debt.js",
            surface: "local",
            result: "pass",
            time: measured,
          },
        ],
        gateWrites: null,
        protectedPaths: failed,
      });
      // Attempt 2: the step's write was still there, so the agent check failed
      // the attempt before the step ran.
      expect(attribution).toMatchObject({
        phase: "phase-01",
        time: measured,
        beforeGate: [],
        steps: [],
        gateWrites: null,
        protectedPaths: failed,
      });
      // The phase's record is the last attempt's step record, the same document.
      expect(readJson(join(observed.phaseFolder, "checks-attempt-02.attribution.json"))).toEqual(
        attribution,
      );
    },
  );
});

describe("a project that declares no protectedPaths", () => {
  it("makes no worktree observation and records a null check", { timeout: 60_000 }, async () => {
    const realGit = Effect.runSync(Effect.provide(Git, NodeGitLayer));
    let observations = 0;
    const spy = Layer.succeed(Git, {
      ...realGit,
      observeWorktree: (...args: Parameters<typeof realGit.observeWorktree>) => {
        observations += 1;
        return realGit.observeWorktree(...args);
      },
    });

    const observed = await runPhase({
      provider: "codex-cli",
      globs: null,
      steps: [step("node scripts/accept-debt.js")],
      turns: [
        { file: { path: "src/phase-01.ts", content: "export const phase01 = 1;\n" } },
        { file: { path: ".phax-context/phase-handoff.md", content: HANDOFF } },
      ],
      git: spy,
    });

    // The step rewrote a baseline, but nothing is protected here: the phase commits.
    if (Result.isFailure(observed.result)) throw observed.result.failure as Error;
    expect(observations).toBe(0);
    expect(existsSync(join(observed.phaseFolder, "gate-attribution.json"))).toBe(true);
    expect(readJson(join(observed.phaseFolder, "gate-attribution.json"))).toMatchObject({
      protectedPaths: null,
    });
    expect(commitSubjects(observed.worktree)).toEqual(["feat(export): step one", "chore: start"]);
  });
});
