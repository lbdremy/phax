import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Effect, Layer, Result } from "effect";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { loadConfig } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { decodeRunId, decodeShortName } from "../../src/domain/branded.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { readPhaxPlanFile } from "../../src/schemas/persisted.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import {
  BASE_FILES,
  HANDOFF,
  fieldAt,
  runBeforeGateCase,
  type BeforeGateOutcome,
  type BeforeGateStepEntry,
} from "../helpers/beforeGateRun.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { makeFakeProviderCli } from "../helpers/fakeProviderCli.js";
import { processOutput } from "../helpers/processOutput.js";
import { storelessNodeBackendLayer } from "../helpers/providerStoreRoots.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { checkedHome, testHome } from "../helpers/testHome.js";

// The before-gate runner inside a phase's gate (spec gate-tolerances §5.2,
// §5.21, §5.26): a gate step that writes beside no writer and beside one, an
// agent's protected edit stopped before any step, and a refused writer's pause
// that a resume runs again. Each case runs one phase end to end through
// executePlan over a temporary repository (tests/helpers/beforeGateRun.ts).

const FMT: BeforeGateStepEntry = { id: "fmt", command: "node tools/fmt.mjs" };
const PRUNE_DEBT: BeforeGateStepEntry = {
  id: "prune-debt",
  command: "node tools/prune-debt.mjs",
  protectedWrites: ["debt-baseline.json"],
  runsFrom: ["tools/prune-debt.mjs"],
};
const GATE = "node tools/gate.mjs";
const GEN_CHECK = "node gen-check.mjs";

const UNFORMATTED = "export   const total =   42 ;\n";
const FORMATTED = "export const total = 42;\n";
const PRUNED_TOTALS = "export const total = 42; // debt paid\n";
const PRUNED_DEBT = '{"debt":["src/legacy.ts"]}\n';
const RULES = '{"rules":[]}\n';
const COMMIT_SUBJECT = "feat(totals): print order totals";

/** The phase turn: the agent's change and its handoff. */
const PHASE_TURN = {
  files: { "src/totals.ts": UNFORMATTED, ".phax-context/phase-handoff.md": HANDOFF },
};

/** A file's content at a commit of the phase worktree. */
function fileAt(worktree: string, commit: string, path: string): string {
  return boundedOutput("git", ["show", `${commit}:${path}`], {
    boundMs: GIT_BOUND_MS,
    cwd: worktree,
  });
}

describe("a gate step that rewrites a file that is not protected (§5.2)", () => {
  /** One phase whose only gate step stamps `src/generated.ts` at each run. */
  const genCheckCase = (profileBeforeGate: readonly BeforeGateStepEntry[]) =>
    runBeforeGateCase({
      beforeGate: [],
      profileBeforeGate,
      gate: [GEN_CHECK],
      files: { "src/generated.ts": "// generated\n" },
      scripts: {
        "tools/prune-debt.mjs": { logs: "prune-debt" },
        "gen-check.mjs": { logs: "gen-check", stamps: ["src/generated.ts"] },
      },
      turns: [PHASE_TURN, {}],
    });

  it(
    "passes in a profile with no protected writer, and the file is in the phase commit",
    { timeout: 60_000 },
    async () => {
      const outcome = await genCheckCase([]);

      expect(Result.isSuccess(outcome.result), String(outcome.error)).toBe(true);
      expect(outcome.stepLog).toEqual(["gen-check"]);
      expect(outcome.attempts).toHaveLength(1);
      // No writer in the run order: no gate-write check ran.
      expect(outcome.attempts[0]).toMatchObject({ beforeGate: [], gateWrites: null });
      expect(outcome.runLog.map((entry) => entry.subject)).toEqual([
        COMMIT_SUBJECT,
        "chore: start",
      ]);
      expect(fileAt(outcome.worktree, "HEAD", "src/generated.ts")).toBe("// generated at run 1\n");
    },
  );

  // The spec's paired case: the same gate step, the same change, beside a writer.
  it(
    "fails the same step beside a protected writer, naming the command and the path",
    { timeout: 60_000 },
    async () => {
      const outcome = await genCheckCase([PRUNE_DEBT]);

      expect(Result.isFailure(outcome.result)).toBe(true);
      expect(outcome.attempts[0]).toMatchObject({
        beforeGate: [{ id: "prune-debt", outcome: "accepted" }],
        steps: [{ command: GEN_CHECK, result: "fail" }],
        gateWrites: { result: "fail", command: GEN_CHECK, changed: ["src/generated.ts"] },
      });
      const fixPrompt = outcome.prompts[1] ?? "";
      expect(fixPrompt).toContain(GEN_CHECK);
      expect(fixPrompt).toContain("src/generated.ts");
      expect(fixPrompt).toContain(
        "a gate only reads in a profile with a protected writer; move this step to beforeGate",
      );
      expect(outcome.runLog.map((entry) => entry.subject)).toEqual(["chore: start"]);
    },
  );
});

describe("an agent edit of a writer's protected file (§5.21)", () => {
  it(
    "fails the attempt before any before-gate or gate step runs, and the fix prompt names the path",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [FMT],
        profileBeforeGate: [PRUNE_DEBT],
        gate: [GATE],
        scripts: {
          "tools/fmt.mjs": { logs: "fmt", writes: { "src/totals.ts": FORMATTED } },
          "tools/prune-debt.mjs": { logs: "prune-debt" },
          "tools/gate.mjs": { logs: "gate" },
        },
        turns: [{ files: { ...PHASE_TURN.files, "debt-baseline.json": PRUNED_DEBT } }, {}],
      });

      expect(outcome.error).toMatchObject({
        failure: {
          failedStep: "protected-paths",
          protectedChanges: [
            expect.objectContaining({
              path: "debt-baseline.json",
              kind: "edited",
              origin: "beforeGate:prune-debt",
            }),
          ],
        },
      });
      // No step ran, in either attempt.
      expect(outcome.stepLog).toEqual([]);
      expect(outcome.turns[1]?.stepLog).toEqual([]);
      expect(outcome.attempts[0]).toMatchObject({
        beforeGate: [],
        steps: [],
        gateWrites: null,
        protectedPaths: {
          result: "fail",
          changes: [expect.objectContaining({ path: "debt-baseline.json", kind: "edited" })],
        },
      });
      const fixPrompt = outcome.prompts[1] ?? "";
      expect(fixPrompt).toContain("**Failed step:** protected paths");
      expect(fixPrompt).toContain("- debt-baseline.json — edited");
      expect(fixPrompt).toContain("origin beforeGate:prune-debt");
    },
  );
});

/** The main checkout of the case's repository, from its phase worktree. */
function mainCheckoutOf(worktree: string): string {
  const common = boundedOutput("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    boundMs: GIT_BOUND_MS,
    cwd: worktree,
  }).trim();
  return dirname(common);
}

/** Codex alone, run from `codexPath`, as the case's harness routes it. */
function codexOnly(codexPath: string): ProviderConfig {
  const entry = (id: string) => {
    const found = DEFAULT_PROVIDER_CONFIG.providers[id];
    if (found === undefined) throw new Error(`no default entry for ${id}`);
    return found;
  };
  return {
    providers: {
      "claude-code": { ...entry("claude-code"), enabled: false },
      "codex-cli": { ...entry("codex-cli"), enabled: true, executable: codexPath },
      "mistral-vibe": { ...entry("mistral-vibe"), enabled: false },
    },
  };
}

/**
 * `phax resume <run> --yes` over a paused case, in process: the configuration
 * read from the main checkout (the case's run saved no snapshot, so a resume
 * takes one from there), the run folder's plan, and executePlan over the same
 * run, with a fresh fake Codex CLI whose every turn changes nothing.
 */
async function resumeYes(paused: BeforeGateOutcome) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "phax-before-gate-resume-")));
  onTestFinished(() => removeTempDir(root));
  const home = join(root, "home");
  mkdirSync(join(home, ".phax"), { recursive: true });
  const cli = makeFakeProviderCli(root);
  for (const [name, value] of Object.entries(cli.env)) vi.stubEnv(name, value);
  cli.setScripts([{ sessionId: "3f2b9c1e-6a4d-4e8f-9b21-7c5d0e8a1f42", finalText: "fixed" }]);

  const loaded = loadConfig(mainCheckoutOf(paused.worktree), checkedHome(phaxHomeOf({}, home)));
  if (Result.isFailure(loaded)) throw new Error(loaded.failure.message);
  const config = loaded.success;
  const planRead = readPhaxPlanFile(
    "phax-plan.json",
    JSON.parse(readFileSync(join(paused.runPath, "phax-plan.json"), "utf8")) as unknown,
  );
  if (Result.isFailure(planRead) || planRead.success.shape !== "current") {
    throw new Error("the run's phax-plan.json does not read in the current shape");
  }
  const plan = planRead.success.plan;
  const planMd = readFileSync(join(paused.runPath, "plan.md"), "utf8");
  const runId = Result.getOrThrow(decodeRunId(fieldAt(paused.runStatus, "runId")));
  const providerConfig = codexOnly(cli.codexPath);
  const result = await Effect.runPromise(
    Effect.result(
      executePlan({
        phaxVersion: "0.0.0-test",
        output: processOutput,
        cleared: await clearedPlan({
          plan,
          planMd,
          config,
          namespace: config.namespace,
          gateProfileId: "standard",
          routing: { ...DEFAULT_MODEL_ROUTING, providerPriority: ["codex-cli"] },
          providerConfig,
        }),
        shortName: Result.getOrThrow(decodeShortName(plan.run.shortName)),
        branch: plan.run.branch,
        namespace: config.namespace,
        config,
        home: testHome(config.stateRoot),
        allowSkillEdits: false,
        runPath: paused.runPath,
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
  /** Each attempt's step record, read raw, by attempt number. */
  const attempt = (n: number): unknown =>
    JSON.parse(
      readFileSync(
        join(paused.phaseFolder, `checks-attempt-${String(n).padStart(2, "0")}.attribution.json`),
        "utf8",
      ),
    );
  return { result, prompts: cli.traces().map((trace) => trace.stdin), attempt };
}

describe("a phase paused on a refused writer (§5.26)", () => {
  it(
    "runs the agent check, the before-gate steps and the gate again on resume, with a fresh fix budget",
    { timeout: 120_000 },
    async () => {
      const paused = await runBeforeGateCase({
        beforeGate: [FMT],
        profileBeforeGate: [PRUNE_DEBT],
        gate: [GATE],
        scripts: {
          "tools/fmt.mjs": { logs: "fmt", writes: { "src/totals.ts": FORMATTED } },
          "tools/prune-debt.mjs": {
            logs: "prune-debt",
            writes: {
              "debt-baseline.json": PRUNED_DEBT,
              ".ruleset.json": RULES,
              "src/totals.ts": PRUNED_TOTALS,
            },
          },
          // Red on its first run only, which comes after the resume.
          "tools/gate.mjs": { logs: "gate", exit: "first-run" },
        },
        turns: [PHASE_TURN, {}],
        maxFixAttempts: 1,
      });

      // The pause: no fix prompt, no fix attempt, the refused step undone.
      expect(paused.exitCode).toBe(4);
      expect(paused.prompts).toHaveLength(1);
      expect(paused.stepLog).toEqual(["fmt", "prune-debt"]);
      expect(paused.file(".ruleset.json")).toBe(BASE_FILES[".ruleset.json"]);
      expect(paused.attempts).toEqual([
        expect.objectContaining({
          beforeGate: [
            expect.objectContaining({ id: "fmt", outcome: "pass" }),
            expect.objectContaining({
              id: "prune-debt",
              outcome: "refused",
              changed: [".ruleset.json", "debt-baseline.json", "src/totals.ts"],
            }),
          ],
          steps: [],
        }),
      ]);
      expect(paused.resumeInstructions).toContain(
        "runs the agent check, the before-gate steps and the gate again",
      );
      // A plain resume reads the run's snapshot: the phax.json fix needs --reload-config.
      expect(paused.resumeInstructions).toContain("--yes --reload-config");

      // The operator takes the refusal's remedy: names the path in the
      // writer's protectedWrites in the main checkout's phax.json.
      const phaxJsonPath = join(mainCheckoutOf(paused.worktree), "phax.json");
      const phaxJson: unknown = JSON.parse(readFileSync(phaxJsonPath, "utf8"));
      const writes = fieldAt(
        phaxJson,
        "gateProfiles",
        "standard",
        "beforeGate",
        0,
        "protectedWrites",
      );
      if (!Array.isArray(writes)) throw new Error("the writer declares no protectedWrites");
      writes.push(".ruleset.json");
      writeFileSync(phaxJsonPath, `${JSON.stringify(phaxJson, null, 2)}\n`);

      const resumed = await resumeYes(paused);

      expect(
        Result.isSuccess(resumed.result),
        String(Result.isFailure(resumed.result) ? resumed.result.failure : ""),
      ).toBe(true);
      // Attempt 02: the agent check passed, both steps ran and the writer was
      // accepted; the gate failed on its first run.
      expect(resumed.attempt(2)).toMatchObject({
        beforeGate: [
          { id: "fmt", outcome: "pass" },
          { id: "prune-debt", outcome: "accepted" },
        ],
        steps: [{ command: GATE, result: "fail" }],
        gateWrites: { result: "pass" },
      });
      // A fresh budget: the one fix attempt the configuration allows, then
      // attempt 03 passed and phax asked for the handoff.
      const fixPrompts = resumed.prompts.filter((prompt) => prompt.includes("**Failed command:**"));
      expect(fixPrompts).toHaveLength(1);
      expect(fixPrompts[0]).toContain(`**Failed command:** \`${GATE}\``);
      expect(resumed.attempt(3)).toMatchObject({
        beforeGate: [
          { id: "fmt", outcome: "pass" },
          { id: "prune-debt", outcome: "accepted" },
        ],
        steps: [{ command: GATE, result: "pass" }],
        gateWrites: { result: "pass" },
      });
    },
  );
});
