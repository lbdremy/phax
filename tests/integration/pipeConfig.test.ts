/**
 * Acceptance tests for pipes in the configuration (spec piped-writers §8):
 * what `loadConfig` (the entry `phax validate`, `phax run` and `phax resume`
 * share) accepts and refuses, the agent's grant a run resolves from a gate
 * pipe, and `phax plans lint`'s commands check over it. Each case writes a
 * made-up project into a temporary git repository.
 *
 * A refusal is judged by the step it names and the offending key or word,
 * never by its sentence, so the wording stays the rules' own. Each refusal
 * case first loads the same configuration with a well-formed pipe in its
 * place, so the refusal is shown to come from what is wrong with the pipe.
 *
 * Every test carries `it.fails` until phax.json accepts a pipe (passed by
 * phase-05): today `loadConfig` refuses every pipe, the well-formed ones too.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { lintPlan } from "../../src/app/lintPlan.js";
import { loadConfig } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { ConfigValidationError } from "../../src/domain/errors.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import type { ResolvedConfig } from "../../src/schemas/phaxConfig.js";
import { HANDOFF, fieldAt, runBeforeGateCase, type PipeEntry } from "../helpers/beforeGateRun.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { checkedHome } from "../helpers/testHome.js";

const PRODUCER = "oxlint -f json .";
const CONSUMER = "holdline oxlint prune --from HEAD";
const CHECKER = "holdline oxlint check";

/** The well-formed pipe each refusal case breaks. */
const WELL_FORMED: PipeEntry = { pipe: [PRODUCER, CONSUMER], exit: "last" };

const GATE_STEP = { command: "pnpm test", surface: "local", firing: "every-phase" };

/** The tracked file a writer runs from. */
const LINT_CONFIG = "lint.config.json";

/** A phax.json in the object shape: a global `beforeGate` and a `standard` profile. */
function project(
  layers: {
    readonly beforeGate?: readonly unknown[];
    readonly steps?: readonly unknown[];
  } = {},
) {
  return {
    $schema: currentSchemaUrl("phax-config"),
    name: "demo",
    beforeGate: layers.beforeGate ?? [],
    gateProfiles: {
      standard: {
        protectedPaths: [],
        beforeGate: [],
        steps: layers.steps ?? [GATE_STEP],
      },
    },
  };
}

/** phax.json whose global before-gate step `prune-lint` runs `command`. */
const withStep = (command: unknown) => project({ beforeGate: [{ id: "prune-lint", command }] });

/** A phax.local.json replacing the `standard` profile. */
function localProfile(profile: { beforeGate?: readonly unknown[]; steps?: readonly unknown[] }) {
  return {
    $schema: currentSchemaUrl("phax-user-overlay"),
    gateProfiles: {
      standard: {
        protectedPaths: [],
        beforeGate: profile.beforeGate ?? [],
        steps: profile.steps ?? [GATE_STEP],
      },
    },
  };
}

let repoDir: string;
let homeDir: string;
let restoreGit: () => void;

const git = (...args: string[]): string =>
  boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repoDir });

beforeEach(() => {
  restoreGit = isolateGit();
  repoDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-pipe-config-repo-")));
  git("init", "--initial-branch=main");
  disableGitAutoMaintenance(repoDir);
  writeFileSync(join(repoDir, LINT_CONFIG), "{}\n");
  writeFileSync(join(repoDir, ".gitignore"), "phax.local.json\n");
  git("add", "-A");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "code");
  homeDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-pipe-config-home-")));
  mkdirSync(join(homeDir, ".phax"), { recursive: true });
});

afterEach(() => {
  restoreGit();
  removeTempDir(repoDir);
  removeTempDir(homeDir);
});

const home = () => checkedHome(phaxHomeOf({}, homeDir));

/** Loads `config` with `local` as phax.local.json (none when absent). */
function load(config: unknown, local?: unknown): Result.Result<ResolvedConfig, unknown> {
  writeFileSync(join(repoDir, "phax.json"), JSON.stringify(config));
  const localPath = join(repoDir, "phax.local.json");
  if (local === undefined) {
    rmSync(localPath, { force: true });
  } else {
    writeFileSync(localPath, JSON.stringify(local));
  }
  return loadConfig(repoDir, home());
}

/** The configuration `config` resolves to; a refusal fails the test here, with its message. */
function loads(config: unknown, local?: unknown): ResolvedConfig {
  const result = load(config, local);
  if (Result.isFailure(result)) {
    const message = result.failure instanceof Error ? result.failure.message : String(result);
    expect.fail(`expected the configuration to load, but it was refused:\n${message}`);
  }
  return result.success;
}

/** The message `config` is refused with; a load that succeeds fails the test here. */
function refusal(config: unknown, local?: unknown): string {
  const result = load(config, local);
  if (Result.isSuccess(result)) {
    return expect.fail("expected the configuration to be refused, but it loaded");
  }
  expect(result.failure).toBeInstanceOf(ConfigValidationError);
  return result.failure instanceof Error ? result.failure.message : "";
}

/** The before-gate step `prune-lint`, by its id or by its place in phax.json. */
const NAMES_PRUNE_LINT = /prune-lint|beforeGate(\[0\]|\.0\b)/;

/** No phase worktree: the repository still has its main checkout only. */
function expectNoWorktree(): void {
  const listed = git("worktree", "list", "--porcelain")
    .split("\n")
    .filter((line) => line.startsWith("worktree "));
  expect(listed).toEqual([`worktree ${repoDir}`]);
}

describe("a malformed pipe is refused at load time", () => {
  // ac-malformed
  it.each([
    ["three commands", { pipe: [PRODUCER, CONSUMER, "holdline oxlint fmt"], exit: "last" }],
    ["a command of only whitespace", { pipe: [PRODUCER, "  "], exit: "last" }],
    ["a third key from", { ...WELL_FORMED, from: "HEAD" }],
    ["no exit", { pipe: [PRODUCER, CONSUMER] }],
    ['"exit": "any"', { pipe: [PRODUCER, CONSUMER], exit: "any" }],
  ])("refuses a pipe with %s, naming the step and the pipe, before any worktree", (_case, bad) => {
    loads(withStep(WELL_FORMED));
    loads(withStep([WELL_FORMED, "pnpm exec oxfmt lint-baseline.json"]));

    const message = refusal(withStep(bad));
    expect(message).toMatch(NAMES_PRUNE_LINT);
    expect(message).toMatch(/pipe/);
    // As a list element too.
    const inList = refusal(withStep([bad, "pnpm exec oxfmt lint-baseline.json"]));
    expect(inList).toMatch(NAMES_PRUNE_LINT);
    expect(inList).toMatch(/pipe/);
    expectNoWorktree();
  });
});

describe("shell syntax and placeholders in a pipe are refused", () => {
  // ac-shell-syntax
  it.each([
    ["2>&1", `${PRODUCER} 2>&1`],
    ["<report>", "<report>"],
  ])("refuses a producer holding %s, naming the step and the word", (word, producer) => {
    loads(withStep(WELL_FORMED));

    const message = refusal(withStep({ pipe: [producer, CONSUMER], exit: "last" }));
    expect(message).toMatch(NAMES_PRUNE_LINT);
    expect(message).toContain(word);
  });
});

describe("a piped gate step takes no gate request", () => {
  // ac-gate-request
  it('refuses a gate pipe declaring input: "gate-request", naming the step', () => {
    const check = { pipe: [PRODUCER, CHECKER], exit: "last" };
    const step = { command: check, surface: "local", firing: "every-phase" };
    loads(project({ steps: [GATE_STEP, step] }));

    const message = refusal(project({ steps: [GATE_STEP, { ...step, input: "gate-request" }] }));
    // The second step of the `standard` profile, by its place or its position.
    expect(message).toContain("standard");
    expect(message).toMatch(/steps(\[1\]|\.1\b)|step 2\b/);
    expect(message).toMatch(/gate-request/);
  });
});

describe("a pipe follows its step's layer", () => {
  // ac-layers (the load half; the run half is in pipeRun.test.ts)
  it("loads a phax.local.json gate pipe, and refuses a phax.local.json writer pipe for protectedWrites as without the pipe", () => {
    const check = { pipe: [PRODUCER, CHECKER], exit: "last" };
    const config = loads(
      project(),
      localProfile({ steps: [{ command: check, surface: "local", firing: "every-phase" }] }),
    );
    expect(fieldAt(config.raw, "gateProfiles", "standard", "steps", 0, "command")).toEqual(check);

    const writer = (command: unknown) =>
      localProfile({
        beforeGate: [{ id: "prune-lint", command, protectedWrites: ["lint-baseline.json"] }],
      });
    const withoutPipe = refusal(project(), writer("pnpm prune-lint"));
    expect(withoutPipe).toContain("protectedWrites");
    expect(refusal(project(), writer(WELL_FORMED))).toBe(withoutPipe);
  });
});

/** A plan.md that deterministic extraction parses, requiring `required`, on the `standard` profile. */
function planRequiring(required: string): string {
  return [
    "---",
    "status: Approved",
    "source-spec: null",
    "---",
    "# Lint check",
    "",
    "## Gate profile",
    "",
    "`standard`",
    "",
    "## Required commands",
    "",
    `- \`${required}\``,
    "",
    "## phase-01 — Check the lint {#phase-01-check}",
    "",
    "**Recommended model:** claude-sonnet-5-5",
    "**Recommended effort:** medium",
    "",
    "### Planned files to create",
    "",
    "- (none)",
    "",
    "### Planned files to edit",
    "",
    "- `src/totals.ts`",
    "",
    "### Optional files that may be edited",
    "",
    "- (none)",
    "",
    "### Commit subject",
    "",
    "`fix(lint): check the lint`",
    "",
    "### Commit body",
    "",
    "Checks the lint.",
    "",
  ].join("\n");
}

describe("the agent is granted each command of a gate pipe", () => {
  // ac-grant
  it(
    "grants both commands as gate entries, and a plan requiring the consumer passes the lint's commands check",
    { timeout: 60_000 },
    async () => {
      const check: PipeEntry = { pipe: [PRODUCER, CHECKER], exit: "last" };
      const outcome = await runBeforeGateCase({
        beforeGate: [],
        profileBeforeGate: [],
        gate: [check],
        scripts: {},
        turns: [
          {
            files: {
              "src/totals.ts": "export const total = 42;\n",
              ".phax-context/phase-handoff.md": HANDOFF,
            },
          },
          {},
        ],
      });

      // The grant the run froze into the phase's security posture.
      const posture: unknown = JSON.parse(
        readFileSync(join(outcome.phaseFolder, "security.json"), "utf8"),
      );
      const granted = fieldAt(posture, "agentCommands");
      expect(granted).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ command: PRODUCER, source: "gate" }),
          expect.objectContaining({ command: CHECKER, source: "gate" }),
        ]),
      );

      // `phax plans lint` over the same configuration.
      const config = loads(JSON.parse(readFileSync(join(outcome.repoRoot, "phax.json"), "utf8")));
      const lint = (required: string) => {
        const planPath = join(repoDir, "plan.md");
        writeFileSync(planPath, planRequiring(required));
        return Effect.runPromise(
          lintPlan({
            planMdPath: planPath,
            reportPath: "plan.md",
            repoRelPath: "plan.md",
            config,
            home: home(),
          }).pipe(
            Effect.provide(Layer.mergeAll(NodeFileSystemLayer, NodeShellLayer, NodeGitLayer)),
          ),
        );
      };
      const commandsFindings = async (required: string) =>
        (await lint(required)).findings.filter((finding) => finding.check === "commands");
      expect(await commandsFindings(CHECKER)).toEqual([]);
      // A command no step runs is still reported: the check did judge the plan.
      expect(await commandsFindings("holdline oxlint fmt")).toEqual([
        expect.objectContaining({
          severity: "error",
          message: expect.stringContaining("holdline oxlint fmt"),
        }),
      ]);
    },
  );
});
