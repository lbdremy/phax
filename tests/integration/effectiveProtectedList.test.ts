import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { checkedHome, testHome } from "../helpers/testHome.js";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect, Layer, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { loadConfig } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeShortName } from "../../src/domain/branded.js";
import { GateAttemptsExhaustedError } from "../../src/domain/errors.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import type { ResolvedConfig } from "../../src/schemas/phaxConfig.js";
import type { PhaxPlan, PhaxPlanPhase } from "../../src/schemas/phaxPlan.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { makeFakeProviderCli, type FakeProviderCli } from "../helpers/fakeProviderCli.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { processOutput } from "../helpers/processOutput.js";
import { storelessNodeBackendLayer } from "../helpers/providerStoreRoots.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";

// The declaration protects (spec gate-tolerances §5.14, criterion "A runsFrom
// file is protected without being listed"): phax.json's `standard` profile
// holds the protected writer `prune-debt`, which runs from
// `tools/prune-debt.mjs`; a phax.local.json replaces `standard` with a profile
// without that step. The config is loaded by loadConfig from the temporary
// repository, and the phase runs end to end through executePlan with the real
// backend, the real git adapter and the fake Codex CLI. The agent's edit of
// the writer's code still fails the attempt as a protected-paths failure, with
// the origin `beforeGate:prune-debt`.

const NAMESPACE = "example";
const SHORT = "invoice-export";
const SESSION = "3f2b9c1e-6a4d-4e8f-9b21-7c5d0e8a1f42";
const WRITER_CODE = "tools/prune-debt.mjs";
const RUNS_FROM_ENTRY = "gateProfiles.standard.beforeGate[0].runsFrom[0]";

const PASS = { command: "node scripts/pass.js", surface: "local", firing: "every-phase" };
const PRUNE_DEBT = {
  id: "prune-debt",
  command: `node ${WRITER_CODE}`,
  protectedWrites: ["debt-baseline.json"],
  runsFrom: [WRITER_CODE],
};

let root: string;
let repoRoot: string;
let stateRoot: string;
let homeDir: string;
let cli: FakeProviderCli;
let restoreGit: () => void;

function repoFiles(): Readonly<Record<string, string>> {
  return {
    ".gitignore": ".phax-context/\nphax.local.json\n",
    "src/keep.ts": "export const keep = 1;\n",
    "scripts/pass.js": "\n",
    [WRITER_CODE]: "export {};\n",
    "debt-baseline.json": "{}\n",
    "phax.json": JSON.stringify({
      $schema: currentSchemaUrl("phax-config"),
      name: NAMESPACE,
      state: { root: stateRoot },
      beforeGate: [],
      gateProfiles: {
        standard: { protectedPaths: [], beforeGate: [PRUNE_DEBT], steps: [PASS] },
      },
    }),
  };
}

beforeEach(() => {
  restoreGit = isolateGit();
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-effective-list-test-")));
  repoRoot = join(root, "repo");
  stateRoot = join(root, "state");
  homeDir = join(root, "home");
  mkdirSync(repoRoot, { recursive: true });
  mkdirSync(stateRoot, { recursive: true });
  mkdirSync(join(homeDir, ".phax"), { recursive: true });
  const git = (...args: string[]) =>
    boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repoRoot });
  git("init", "--initial-branch=main");
  disableGitAutoMaintenance(repoRoot);
  git("config", "--local", "user.email", "ada@example.test");
  git("config", "--local", "user.name", "Ada Example");
  for (const [path, content] of Object.entries(repoFiles())) {
    mkdirSync(dirname(join(repoRoot, path)), { recursive: true });
    writeFileSync(join(repoRoot, path), content);
  }
  git("add", "-A");
  git("commit", "-m", "chore: start");
  // The overlay replaces `standard` with a profile that has no before-gate step.
  writeFileSync(
    join(repoRoot, "phax.local.json"),
    JSON.stringify({
      $schema: currentSchemaUrl("phax-user-overlay"),
      gateProfiles: { standard: { protectedPaths: [], beforeGate: [], steps: [PASS] } },
    }),
  );

  cli = makeFakeProviderCli(root);
  for (const [name, value] of Object.entries(cli.env)) vi.stubEnv(name, value);
});

afterEach(() => {
  vi.unstubAllEnvs();
  restoreGit();
  removeTempDir(root);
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
  const plan: PhaxPlan = {
    run: {
      shortName: SHORT,
      title: "Invoice export",
      branch: `phax/${SHORT}`,
      requiredCommands: [],
      gateProfile: "standard",
    },
    phases: [phase],
  };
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

function codexOnly(): ProviderConfig {
  const entry = (id: string) => {
    const found = DEFAULT_PROVIDER_CONFIG.providers[id];
    if (found === undefined) throw new Error(`no default entry for ${id}`);
    return found;
  };
  return {
    providers: {
      "claude-code": { ...entry("claude-code"), enabled: false },
      "codex-cli": { ...entry("codex-cli"), enabled: true, executable: cli.codexPath },
      "mistral-vibe": { ...entry("mistral-vibe"), enabled: false },
    },
  };
}

function loaded(): ResolvedConfig {
  const result = loadConfig(repoRoot, checkedHome(phaxHomeOf({}, homeDir)));
  if (Result.isFailure(result)) throw new Error(result.failure.message);
  return result.success;
}

describe("a runsFrom file is protected without being listed (§5.14)", () => {
  it(
    "fails the attempt as a protected-paths failure naming the path with origin beforeGate:prune-debt",
    { timeout: 60_000 },
    async () => {
      const config = loaded();
      // The overlay put a profile without the writer in place.
      expect(config.raw.gateProfiles["standard"]?.beforeGate).toEqual([]);

      cli.setScripts([
        {
          sessionId: SESSION,
          finalText: "done",
          writeFile: { path: WRITER_CODE, content: "export const pruned = true;\n" },
        },
      ]);
      const { plan, planMd } = planOf();
      const shortName = Result.getOrThrow(decodeShortName(SHORT));
      const { runPath, runId } = await Effect.runPromise(
        createRunFolder(shortName, planMd, plan, config, RECORDED_RUN, undefined, true).pipe(
          Effect.provide(NodeFileSystemLayer),
        ),
      );
      const providerConfig = codexOnly();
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
              routing: { ...DEFAULT_MODEL_ROUTING, providerPriority: ["codex-cli"] },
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

      if (Result.isSuccess(result)) throw new Error("the phase was expected to pause");
      const error = result.failure;
      if (!(error instanceof GateAttemptsExhaustedError)) {
        throw new Error(`expected the gate attempts to be exhausted, got ${String(error)}`);
      }
      expect(error.failure).toEqual({
        failedStep: "protected-paths",
        protectedChanges: [
          {
            path: WRITER_CODE,
            kind: "edited",
            entry: RUNS_FROM_ENTRY,
            glob: WRITER_CODE,
            origin: "beforeGate:prune-debt",
          },
        ],
      });

      // The fix prompt names the path and its origin.
      const fixPrompt = cli.traces().map((trace) => trace.stdin)[1] ?? "";
      expect(fixPrompt).toContain(
        `- ${WRITER_CODE} — edited (${RUNS_FROM_ENTRY} ${WRITER_CODE}, origin beforeGate:prune-debt)`,
      );

      // The phase protected the whole declared union, phax.json included.
      const posture = JSON.parse(readFileSync(join(runPath, "phase-01", "security.json"), "utf8"));
      expect(posture.protectedPaths.globs).toEqual([
        { glob: WRITER_CODE, origin: "beforeGate:prune-debt" },
        { glob: "debt-baseline.json", origin: "beforeGate:prune-debt" },
        { glob: "phax.json", origin: "config" },
      ]);
    },
  );
});
