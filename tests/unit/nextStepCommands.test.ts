/**
 * Every command line phax prints for its reader to run next, in order to act, carries `--yes`
 * (spec agent-cli-ergonomics): `phax resume`, `phax reset-phase`, `phax prune` and
 * `phax agent setup providers` refuse with exit 15 without it, so a printed next step without
 * `--yes` would send the reader into that refusal. None names the retired `--write`.
 *
 * (1) A table over the pause and stop scenarios, through the next-step builders
 *     (buildWhatsNext / renderWhatsNext and buildResumeInstructions).
 * (2) Examples: the reset-phase preview and result through the CLI runner, its use cases faked,
 *     and loadProviderConfig's refusals of an obsolete providers.json.
 * (3) A source scan: no string literal in src/ prints such a command with an interpolated run
 *     name and without `--yes`.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { Effect, Layer, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildResumeInstructions,
  type ResumeInstructionsInput,
} from "../../src/app/resumeInstructions.js";
import { loadProviderConfig } from "../../src/app/loadRouting.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { phaxHomeFile } from "../../src/domain/phaxHome.js";
import { DEFAULT_PROVIDER_CONFIG } from "../../src/domain/routing/defaults.js";
import {
  buildWhatsNext,
  renderWhatsNext,
  type WhatsNextScenario,
} from "../../src/domain/whatsNext.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeLock } from "../../src/infra/fakes/lock.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { resumeRetryCommand } from "../../src/cli/commands/sessionFailureOutput.js";
import {
  makeResetPhaseCommand,
  type ResetPhaseLayers,
} from "../../src/cli/definitions/resetPhase.js";
import { runnerCall } from "../helpers/runnerCall.js";
import { checkedHome } from "../helpers/testHome.js";

// The reset-phase definition's configuration, run reference and use cases, faked: the test
// reads only what the definition renders from their answers.
vi.mock("../../src/app/loadConfig.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/app/loadConfig.js")>()),
  loadConfig: vi.fn(() => Result.succeed({ repoRoot: "/repo", stateRoot: "/state" })),
}));
vi.mock("../../src/app/resolveRunRef.js", () => ({
  resolveRunRef: vi.fn(() =>
    Result.succeed({ namespace: "example", shortName: "invoice-export", crossProject: false }),
  ),
}));
const fakeReset = vi.hoisted(() => ({
  preview: undefined as unknown,
  reset: undefined as unknown,
}));
vi.mock("../../src/app/resetPhase.js", async (importOriginal) => {
  const { Effect: E } = await import("effect");
  return {
    ...(await importOriginal<typeof import("../../src/app/resetPhase.js")>()),
    previewResetPhase: vi.fn(() => E.succeed(fakeReset.preview)),
    resetPhase: vi.fn(() => E.succeed(fakeReset.reset)),
  };
});

const SHORT = "hello-world.greet";
const NOW = new Date("2026-06-19T12:00:00.000Z");
const FUTURE = "2026-06-19T13:00:00.000Z";

const CONFIRMING = /phax (?:resume|reset-phase|prune|agent setup providers)\b/;

/**
 * Each command line in `text` that a reader runs to act: a confirming command followed by the
 * run `shortName` (or, for provider setup, by anything), up to the end of its line, its closing
 * backtick or the colon that ends it. Prose that names a command alone (`phax resume` re-runs
 * …) is not a command line and is not returned.
 */
function actingCommandLines(text: string, shortName: string): string[] {
  const escaped = shortName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const command = new RegExp(
    `phax (?:(?:resume|reset-phase|prune) ${escaped}|agent setup providers)[^\`\\n:]*`,
    "g",
  );
  return [...text.matchAll(command)].map((m) => m[0]);
}

function expectEveryCommandConfirmed(text: string, shortName: string): string[] {
  const commands = actingCommandLines(text, shortName);
  for (const command of commands) {
    expect(command, command).toMatch(/ --yes\b/);
    expect(command, command).not.toContain("--write");
  }
  expect(text).not.toContain("--write");
  return commands;
}

const BASE: ResumeInstructionsInput = {
  runPath: `/state/runs/${SHORT}`,
  shortName: SHORT,
  reason: "Rate limit",
  phaseId: "phase-02",
  worktreePath: "/worktrees/phase-02",
  now: NOW,
  platform: "darwin",
};

const whatsNext = (scenario: WhatsNextScenario): string =>
  renderWhatsNext(buildWhatsNext(scenario, NOW));

const instructions = (input: Partial<ResumeInstructionsInput>): string =>
  buildResumeInstructions({ ...BASE, ...input });

const refusal = {
  command: "pnpm test",
  reason: "the acceptance test file changed",
  remedy: "put the acceptance test back as it was authored",
};

describe("next-step lines carry --yes (table)", () => {
  const scenarios: ReadonlyArray<readonly [string, string]> = [
    [
      "a rate limit (what's next)",
      whatsNext({
        kind: "limit",
        shortName: SHORT,
        resetAt: FUTURE,
        phaseId: "phase-02",
        platform: "darwin",
      }),
    ],
    ["a rate limit (resume instructions)", instructions({ resetAt: FUTURE })],
    [
      "a usage limit (what's next)",
      whatsNext({ kind: "limit", shortName: SHORT, phaseId: "phase-02", platform: "linux" }),
    ],
    [
      "a usage limit (resume instructions)",
      instructions({ reason: "Usage limit", platform: "other" }),
    ],
    [
      "a network failure (what's next)",
      whatsNext({
        kind: "network",
        shortName: SHORT,
        phaseId: "phase-02",
        providerPriority: "claude-code,codex",
      }),
    ],
    [
      "a network failure (resume instructions)",
      instructions({ kind: "network_failure", reason: "Network failure" }),
    ],
    ["a network failure (retry line)", resumeRetryCommand(SHORT, "claude-code")],
    [
      "exhausted gates (what's next)",
      whatsNext({
        kind: "gates_exhausted",
        shortName: SHORT,
        phaseId: "phase-02",
        failedStep: "configured",
        protectedChanges: [],
        lastFixTranscript: null,
      }),
    ],
    [
      "exhausted gates (resume instructions)",
      instructions({ kind: "gates_exhausted", reason: "Gate attempts exhausted" }),
    ],
    [
      "an acceptance-step pause (what's next)",
      whatsNext({
        kind: "gates_exhausted",
        shortName: SHORT,
        phaseId: "phase-02",
        failedStep: "acceptance",
        protectedChanges: [],
        lastFixTranscript: null,
      }),
    ],
    [
      "an acceptance-step refusal (resume instructions)",
      instructions({
        kind: "gate_refused",
        reason: "Gate refused",
        failedStep: "acceptance",
        refusal,
        protectedChanges: [],
      }),
    ],
    [
      "a refused before-gate step (what's next)",
      whatsNext({
        kind: "gate_refused",
        shortName: SHORT,
        phaseId: "phase-02",
        failedStep: "before-gate",
        command: "prune-debt",
        reason: "it changed a protected path",
        remedy: "make the step write only its protectedWrites",
        protectedChanges: [],
      }),
    ],
    [
      "changed protected paths (resume instructions)",
      instructions({ kind: "protected_paths_changed", reason: "Protected paths changed" }),
    ],
    [
      "a held stop (resume instructions)",
      instructions({ kind: "awaiting_review", reason: "Held: --hold" }),
    ],
    [
      "an interactive stop (resume instructions)",
      instructions({
        kind: "awaiting_review",
        reason: "Declared: interactive phase",
        rawMessage: "the gate failed",
      }),
    ],
    [
      "a held stop that could not be reached (resume instructions)",
      instructions({ kind: "hold_point_failed", reason: "Hold point failed" }),
    ],
    [
      "a refused close's record (resume instructions)",
      instructions({ kind: "stop_record_refused", reason: "Records destination refused" }),
    ],
    [
      "a commit failure (resume instructions)",
      instructions({ kind: "commit_failed", reason: "Commit failed" }),
    ],
    [
      "a cleanup failure (resume instructions)",
      instructions({ kind: "cleanup_failed", reason: "Cleanup failed" }),
    ],
    [
      "an artifact completion failure (resume instructions)",
      instructions({ kind: "artifact_completion_failed", reason: "Completion failed" }),
    ],
  ];

  it.each(scenarios)("%s", (_name, text) => {
    const commands = expectEveryCommandConfirmed(text, SHORT);
    // Each scenario prints at least one command to act, so the check is never vacuous.
    expect(commands.length).toBeGreaterThan(0);
    // No line names a confirming command with the run and without --yes.
    for (const line of text.split("\n")) {
      if (CONFIRMING.test(line) && line.includes(SHORT)) expect(line, line).toContain("--yes");
    }
  });
});

describe("next-step lines carry --yes (examples)", () => {
  let home: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "phax-next-steps-home-"));
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  // The use cases are faked, so the fake services they are handed are never read.
  const fakeLayers: ResetPhaseLayers = {
    build: () =>
      Layer.mergeAll(
        makeFakeFileSystem().layer,
        makeFakeGit().layer,
        makeFakeShell().layer,
        NoopSystemTelemetryLayer,
      ),
    lock: () => makeFakeLock().layer,
  };

  const resetCall = (argv: string[]) =>
    runnerCall([makeResetPhaseCommand(fakeLayers)], ["reset-phase", ...argv], {
      env: { PHAX_HOME: home },
    });

  const preview = (opts: { phaseCommit: string | null }) => ({
    phaseId: "phase-02",
    atStop: true,
    corrections: [{ status: "M", path: "src/invoiceRow.ts" }],
    personHandoff: null,
    worktree: "/worktrees/phase-02",
    phaseCommit: opts.phaseCommit,
    phaseCommitSubject: opts.phaseCommit === null ? null : "feat: invoice rows",
    stepCommits: [],
  });

  it.each([
    ["a held stop", "abcdef1234567890"],
    ["an interactive stop", null],
  ] as const)("the reset-phase preview at %s names phax resume with --yes", async (_n, commit) => {
    fakeReset.preview = preview({ phaseCommit: commit });
    const call = await resetCall(["invoice-export", "--dry-run"]);
    expect(call.code).toBe(0);
    expect(expectEveryCommandConfirmed(call.out, "example.invoice-export")).toHaveLength(1);
  });

  it.each([true, false])(
    "the reset-phase result (stopped: %s) names phax resume with --yes",
    async (wasStopped) => {
      fakeReset.reset = {
        shortName: "invoice-export",
        phaseId: "phase-02",
        archivedPath: "/state/runs/example.invoice-export/phase-02.reset-1",
        worktreeRemoved: true,
        branchDeleted: true,
        wasStopped,
      };
      const call = await resetCall(["invoice-export", "--yes"]);
      expect(call.code).toBe(0);
      expect(expectEveryCommandConfirmed(call.out, "example.invoice-export")).toHaveLength(1);
    },
  );

  const vibe = DEFAULT_PROVIDER_CONFIG.providers["mistral-vibe"];
  it.each([
    ["an obsolete field", { ...vibe, modelEnvVar: "VIBE_ACTIVE_MODEL" }],
    [
      "a retired model id",
      {
        enabled: true,
        executable: "vibe",
        defaultAgent: "auto-approve",
        families: {
          "mistral-medium": {
            models: [{ id: "phax-mistral-medium-3.5-off", efforts: ["off"], status: "active" }],
          },
        },
      },
    ],
  ] as const)(
    "loadProviderConfig's refusal of %s names provider setup with --yes",
    async (_name, mistralVibe) => {
      const phaxHome = checkedHome(phaxHomeOf({}));
      const { impl, layer } = makeFakeFileSystem();
      impl.setFile(
        phaxHomeFile(phaxHome, "providers.json"),
        JSON.stringify({
          ...DEFAULT_PROVIDER_CONFIG,
          providers: { ...DEFAULT_PROVIDER_CONFIG.providers, "mistral-vibe": mistralVibe },
        }),
      );
      const err = await Effect.runPromise(
        Effect.flip(loadProviderConfig(phaxHome).pipe(Effect.provide(layer))),
      );
      expect(
        expectEveryCommandConfirmed(err.message, "").filter((c) =>
          c.startsWith("phax agent setup providers"),
        ),
      ).toEqual(["phax agent setup providers --yes"]);
    },
  );
});

// ---------------------------------------------------------------------------
// (3) Source scan
// ---------------------------------------------------------------------------

const SRC = join(import.meta.dirname, "..", "..", "src");

/**
 * Files and literals the scan lets through, each with its reason.
 * - src/app/fixLoop.ts: belongs to the parallel `piped-writers` plan, which this plan keeps out
 *   of; its 'followed by phax reset-phase' is prose naming no run, not a command line.
 */
const ALLOWED_FILES: ReadonlySet<string> = new Set(["src/app/fixLoop.ts"]);

/**
 * Literals that name a confirming command with an interpolated value but are not a command to
 * act. Help texts describe a flag and examples show `--dry-run`: a literal holding `--dry-run`
 * previews, so it is let through by the rule below rather than listed here. None today.
 */
const ALLOWED_LITERALS: ReadonlyArray<{ readonly file: string; readonly literal: string }> = [];

const COMMAND_LITERAL =
  /phax (?:resume|reset-phase|prune|agent setup providers) \$\{(?:[^`\\\n]|\\[^`])*/g;

function sourceFiles(): string[] {
  const entries = readdirSync(SRC, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith(".ts"))
    .map((e) => join(e.parentPath, e.name))
    .toSorted();
}

describe("source scan: printed confirming commands carry --yes", () => {
  it("no literal in src/ prints phax resume/reset-phase/prune/agent setup providers ${…} without --yes", () => {
    const offenders: string[] = [];
    let seen = 0;
    for (const path of sourceFiles()) {
      const file = relative(join(SRC, ".."), path);
      if (ALLOWED_FILES.has(file)) continue;
      const lines = readFileSync(path, "utf8").split("\n");
      lines.forEach((line, index) => {
        for (const match of line.matchAll(COMMAND_LITERAL)) {
          seen += 1;
          const literal = match[0];
          if (/ --yes\b/.test(literal) || literal.includes("--dry-run")) continue;
          if (ALLOWED_LITERALS.some((a) => a.file === file && a.literal === literal)) continue;
          offenders.push(`${file}:${index + 1}: ${literal}`);
        }
      });
    }
    expect(seen).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });

  it("no literal in src/ names provider setup with the retired --write", () => {
    const offenders: string[] = [];
    for (const path of sourceFiles()) {
      const file = relative(join(SRC, ".."), path);
      readFileSync(path, "utf8")
        .split("\n")
        .forEach((line, index) => {
          if (line.includes("providers --write")) offenders.push(`${file}:${index + 1}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});
