import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { Effect, Layer, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { loadConfig } from "../../src/app/loadConfig.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { runsFromPreflight } from "../../src/app/runPreflight.js";
import { decodeShortName } from "../../src/domain/branded.js";
import { RunsFromMissingError } from "../../src/domain/errors.js";
import { HANDOFF_AGENT_COMMANDS } from "../../src/domain/security/agentCommands.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { Git } from "../../src/ports/git.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import type { ResolvedConfig } from "../../src/schemas/phaxConfig.js";
import {
  currentSchemaUrl,
  currentShapeOnly,
  readSecurityPostureFile,
} from "../../src/schemas/persisted.js";
import type { SecurityPosture } from "../../src/schemas/securityPosture.js";
import type { PhaxPlan, PhaxPlanPhase } from "../../src/schemas/phaxPlan.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import {
  type BoundedExit,
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  GIT_BOUND_MS,
  boundedOutput,
  boundedSpawn,
  cliArgs,
} from "../helpers/boundedSpawn.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { makeFakeProviderCli, type FakeProviderCli } from "../helpers/fakeProviderCli.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome, phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { processOutput } from "../helpers/processOutput.js";
import { storelessNodeBackendLayer } from "../helpers/providerStoreRoots.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { testHome } from "../helpers/testHome.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";

// The protection a before-gate configuration makes visible (spec §5.14, §5.17,
// §5.35, §5.36 and the §6 surfaces), on the spec's §6 phax.json example in a
// made-up repository: security.json's origins, `phax validate`'s lines, the
// agent's commands, Claude Code's native deny rules and the runsFrom check.
// The gate's own steps are replaced by one committed script that passes, and
// the example's before-gate tools (`npm`, `other-tool`, `oxfmt`), which every
// attempt now runs, by stubs on PATH that change nothing and exit 0.

const NAMESPACE = "shop";
const SHORT = "totals";
const SESSION = "5c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";

const HANDOFF = [
  "## What was delivered",
  "- phase-01 printed the totals.",
  "## Key decisions and why",
  "- None.",
  "## Exact locations (file paths and exported names)",
  "- src/totals.ts",
  "## What the next phase needs to know",
  "- Ready to proceed.",
  "",
].join("\n");

const PRUNE_DEBT = {
  id: "prune-debt",
  command: "node tools/prune-debt.mjs",
  protectedWrites: ["debt-baseline.json"],
  runsFrom: ["tools/prune-debt.mjs", "tools/debt/**"],
};
const PRUNE_OTHER = {
  id: "prune-other",
  command: ["other-tool prune", "oxfmt other-baseline.json"],
  protectedWrites: ["other-baseline.json"],
  runsFrom: ["tools/other-tool.config.json"],
};

/** The files the example's globs name, committed at the base. */
const TRACKED: Readonly<Record<string, string>> = {
  ".gitignore": ".phax-context/\n",
  ".ruleset.json": "{}\n",
  "debt-baseline.json": "{}\n",
  "other-baseline.json": "{}\n",
  "tools/prune-debt.mjs": "// prunes the debt baseline\n",
  "tools/debt/rules.json": "{}\n",
  "tools/other-tool.config.json": "{}\n",
  "scripts/gate.mjs": 'console.log("gate: pass");\n',
  "src/keep.ts": "export const keep = 1;\n",
};

let root: string;
let repo: string;
let cli: FakeProviderCli;
let home: ReturnType<typeof isolatePhaxHome>;
let restoreGit: () => void;

const git = (...args: string[]) => boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repo });

function writeFile(path: string, content: string): void {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), content);
}

beforeEach(() => {
  restoreGit = isolateGit();
  home = isolatePhaxHome();
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-before-gate-surfaces-test-")));
  repo = join(root, "repo");
  mkdirSync(repo, { recursive: true });
  git("init", "--initial-branch=main");
  disableGitAutoMaintenance(repo);
  git("config", "--local", "user.email", "ada@example.test");
  git("config", "--local", "user.name", "Ada Example");
  for (const [path, content] of Object.entries(TRACKED)) writeFile(path, content);
  writeFile(
    "phax.json",
    JSON.stringify(
      {
        $schema: currentSchemaUrl("phax-config"),
        name: NAMESPACE,
        state: { root: join(root, "state") },
        protectedPaths: [".ruleset.json"],
        beforeGate: [{ id: "fmt", command: "npm run fmt" }],
        gateProfiles: {
          standard: {
            protectedPaths: [],
            beforeGate: [PRUNE_DEBT, PRUNE_OTHER],
            steps: [{ command: "node scripts/gate.mjs", surface: "local", firing: "every-phase" }],
          },
        },
        publish: { auto: false },
        review: { compliance: { enabled: false } },
      },
      null,
      2,
    ) + "\n",
  );
  git("add", "-A");
  git("commit", "-q", "-m", "chore: start");

  cli = makeFakeProviderCli(root);
  for (const [name, value] of Object.entries(cli.env)) vi.stubEnv(name, value);
  const stubs = join(root, "tool-stubs");
  mkdirSync(stubs, { recursive: true });
  for (const tool of ["npm", "other-tool", "oxfmt"]) {
    writeFileSync(join(stubs, tool), "#!/bin/sh\nexit 0\n");
    chmodSync(join(stubs, tool), 0o755);
  }
  vi.stubEnv("PATH", `${stubs}${delimiter}${process.env["PATH"] ?? ""}`);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  home.restore();
  restoreGit();
  removeTempDir(root);
});

function loaded(): ResolvedConfig {
  return Result.getOrThrow(loadConfig(repo, testHome(join(root, "no-home"))));
}

function runCli(args: readonly string[]): BoundedExit {
  return boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
    boundMs: CLI_BOUND_MS,
    cwd: repo,
    env: phaxHomeEnv(),
  });
}

function planOf(): { plan: PhaxPlan; planMd: string } {
  const phase: PhaxPlanPhase = {
    id: "phase-01",
    title: "Print order totals",
    model: "claude-sonnet-5-5",
    effort: "medium",
    planMarkdownAnchor: "#phase-01",
    plannedFilesToCreate: ["src/totals.ts"],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    mode: "headless",
    acceptance: null,
    testLines: [],
    commit: { subject: "feat(totals): print order totals", body: "Made-up body." },
  };
  const plan: PhaxPlan = {
    run: {
      shortName: SHORT,
      title: "Order totals",
      branch: `phax/${SHORT}`,
      requiredCommands: [],
      gateProfile: "standard",
    },
    phases: [phase],
  };
  const planMd = [
    "# Order totals",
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
    "Write src/totals.ts.",
    "",
  ].join("\n");
  return { plan, planMd };
}

interface Observed {
  readonly argv: readonly (readonly string[])[];
  readonly prompts: readonly string[];
  readonly phaseFolder: string;
  readonly worktree: string;
}

/** One phase on claude-code in secure mode, through executePlan with the fake Claude CLI. */
async function runPhase(): Promise<Observed> {
  cli.setScripts([
    {
      sessionId: SESSION,
      finalText: "done",
      writeFile: { path: "src/totals.ts", content: "export const totals = 1;\n" },
    },
    {
      sessionId: SESSION,
      finalText: "handoff written",
      writeFile: { path: ".phax-context/phase-handoff.md", content: HANDOFF },
    },
  ]);
  const config = loaded();
  const { plan, planMd } = planOf();
  const shortName = Result.getOrThrow(decodeShortName(SHORT));
  const { runPath, runId } = await Effect.runPromise(
    createRunFolder(shortName, planMd, plan, config, RECORDED_RUN, undefined, true).pipe(
      Effect.provide(NodeFileSystemLayer),
    ),
  );
  const disabled = (id: "codex-cli" | "mistral-vibe") => {
    const provider = DEFAULT_PROVIDER_CONFIG.providers[id];
    if (provider === undefined) throw new Error(`no default ${id}`);
    return { ...provider, enabled: false };
  };
  const providerConfig: ProviderConfig = {
    providers: {
      ...DEFAULT_PROVIDER_CONFIG.providers,
      "codex-cli": disabled("codex-cli"),
      "mistral-vibe": disabled("mistral-vibe"),
    },
  };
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
          routing: { ...DEFAULT_MODEL_ROUTING, providerPriority: ["claude-code"] },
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
            storelessNodeBackendLayer(providerConfig),
            NodeFileSystemLayer,
            NodeGitLayer,
            NodeShellLayer,
            NoopSystemTelemetryLayer,
            makeFakeGitHub().layer,
          ),
        ),
      ),
    ),
  );
  if (Result.isFailure(result)) throw result.failure as Error;
  return {
    argv: cli.invocations().map((call) => call.argv),
    prompts: cli.traces().map((trace) => trace.stdin),
    phaseFolder: join(runPath, "phase-01"),
    worktree: join(config.stateRoot, "worktrees", `${NAMESPACE}.${SHORT}`, "phase-01"),
  };
}

/** The phase's security.json, as its one reader decodes it. */
const readPosture = (phaseFolder: string): SecurityPosture => {
  const file = join(phaseFolder, "security.json");
  const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
  return Result.getOrThrow(
    Result.flatMap(readSecurityPostureFile(file, raw), (read) =>
      currentShapeOnly(read, { file, format: "security-posture", label: "security posture" }),
    ),
  );
};

describe("the spec's §6 example, made visible", { timeout: 60_000 }, () => {
  it("ac-origin-recorded: phax validate prints the global list and the standard profile's additions with origins", () => {
    const result = runCli(["validate"]);

    expect(result.status).toBe(0);
    const lines = (result.stdout ?? "").split("\n");
    expect(lines).toContain("  protected paths: .ruleset.json (global), phax.json (config)");
    expect(lines).toContain(
      "  protected paths, profile standard: tools/prune-debt.mjs, tools/debt/**, debt-baseline.json (beforeGate:prune-debt), tools/other-tool.config.json, other-baseline.json (beforeGate:prune-other)",
    );
  });

  it("ac-origin-recorded, ac-agent-commands, ac-native-rules: a secure claude-code phase records origins, grants the plain step only and denies every writer path", async () => {
    const observed = await runPhase();
    // Read in its current, stamped shape (readPosture refuses any other).
    const posture = readPosture(observed.phaseFolder);

    // tools/debt/** has no native form, so Claude Code enforces part of the list.
    expect(posture.protectedPaths).toEqual({
      globs: [
        { glob: ".ruleset.json", origin: "global" },
        { glob: "tools/prune-debt.mjs", origin: "beforeGate:prune-debt" },
        { glob: "tools/debt/**", origin: "beforeGate:prune-debt" },
        { glob: "debt-baseline.json", origin: "beforeGate:prune-debt" },
        { glob: "tools/other-tool.config.json", origin: "beforeGate:prune-other" },
        { glob: "other-baseline.json", origin: "beforeGate:prune-other" },
        { glob: "phax.json", origin: "config" },
      ],
      enforcement: "partial",
    });

    // The plain step is granted as gate steps are; no writer's command is. The handoff turn is
    // also granted the phax handoff commands (its argv, below), and once it ends security.json
    // says the phase's posture again.
    expect(posture.agentCommands.map(({ command, source }) => ({ command, source }))).toEqual([
      { command: "node scripts/gate.mjs", source: "gate" },
      { command: "npm run fmt", source: "before-gate" },
    ]);

    const wt = realpathSync(observed.worktree);
    // The work turn and the handoff turn.
    expect(observed.argv).toHaveLength(2);
    for (const [turn, argv] of observed.argv.entries()) {
      const allowed = argv[argv.indexOf("--allowedTools") + 1] ?? "";
      expect(allowed.split(",")).toEqual([
        "Bash(node scripts/gate.mjs:*)",
        "Bash(npm run fmt:*)",
        ...(turn === 1 ? HANDOFF_AGENT_COMMANDS.map((command) => `Bash(${command}:*)`) : []),
      ]);
      for (const writerCommand of [PRUNE_DEBT.command, ...PRUNE_OTHER.command]) {
        expect(allowed).not.toContain(writerCommand);
      }
      const settings: unknown = JSON.parse(argv[argv.indexOf("--settings") + 1] ?? "null");
      // Every glob with a native form, the writers' protectedWrites and runsFrom included;
      // nothing lifted for a writer.
      expect(settings).toHaveProperty("permissions.deny", [
        `Edit(/${wt}/.ruleset.json)`,
        `Edit(/${wt}/tools/prune-debt.mjs)`,
        `Edit(/${wt}/debt-baseline.json)`,
        `Edit(/${wt}/tools/other-tool.config.json)`,
        `Edit(/${wt}/other-baseline.json)`,
        `Edit(/${wt}/phax.json)`,
      ]);
    }

    // The phase prompt's gate section lists the before-gate steps in run order.
    const prompt = observed.prompts[0] ?? "";
    const gate = prompt.slice(prompt.indexOf("## Gate"));
    expect(gate).toContain(
      [
        "After each of your turns and before the gate, phax runs these before-gate steps, in order:",
        "",
        "- fmt: npm run fmt",
        "- prune-debt: run by phax alone; writes debt-baseline.json",
        "- prune-other: run by phax alone; writes other-baseline.json",
        "",
      ].join("\n"),
    );
  });
});

describe("ac-runs-from-missing: the runsFrom check at the run's base (§5.17)", () => {
  async function check() {
    const config = loaded();
    return Effect.runPromise(
      Effect.result(
        runsFromPreflight({
          config,
          gateProfileId: "standard",
          workspaceId: undefined,
          base: Effect.gen(function* () {
            const g = yield* Git;
            return yield* g.headCommit(repo);
          }),
        }).pipe(Effect.provide(NodeGitLayer)),
      ),
    );
  }

  it("passes when every runsFrom glob names a tracked file", async () => {
    expect(Result.isSuccess(await check())).toBe(true);
  });

  it("names each runsFrom entry that matches no tracked file at the base", async () => {
    rmSync(join(repo, "tools", "debt"), { recursive: true });
    rmSync(join(repo, "tools", "other-tool.config.json"));
    git("add", "-A");
    git("commit", "-q", "-m", "chore: drop the writers' code");

    const result = await check();
    expect(Result.isFailure(result) && result.failure).toBeInstanceOf(RunsFromMissingError);
    expect(Result.isFailure(result) && result.failure.message).toBe(
      [
        `gateProfiles.standard.beforeGate[0].runsFrom[1]: "tools/debt/**" matches no file at the run's base`,
        `gateProfiles.standard.beforeGate[1].runsFrom[0]: "tools/other-tool.config.json" matches no file at the run's base`,
      ].join("\n"),
    );
  });

  it("reads the base commit, not the working tree", async () => {
    // Deleted on disk but still tracked at the base: the check passes.
    rmSync(join(repo, "tools", "debt"), { recursive: true });
    expect(Result.isSuccess(await check())).toBe(true);
    // On disk but untracked at the base: the check refuses.
    git("checkout", "--", "tools/debt");
    git("rm", "-q", "--cached", "-r", "tools/debt");
    git("commit", "-q", "-m", "chore: untrack the debt rules");
    expect(Result.isFailure(await check())).toBe(true);
  });
});
