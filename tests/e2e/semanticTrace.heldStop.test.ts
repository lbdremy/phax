/**
 * Doctrine §15 — proof-preserving iteration, for a held stop.
 *
 * This test drives a three-phase plan run with `--hold phase-02` end to end:
 * `phax run` builds phase-02 headless, commits it and stops it held, the
 * person corrects the worktree, and `phax resume` closes the stop with a
 * review commit and runs phase-03 to review. It snapshots the
 * SemanticTraceSnapshot projection of each invocation, next to the declared
 * stop's in semanticTrace.declaredStop.test.ts. Future refactors that alter
 * either event sequence must update these baselines intentionally with
 * `--update-snapshot`. See docs/observability.md for the doctrine.
 *
 * Real git on a temporary repository and the real file system; the provider
 * turns are played by a fake backend, so no real provider binary is required.
 *
 * Gate: set PHAX_E2E_RUN=1 to run.
 */

import { boundedOutput, GIT_BOUND_MS } from "../helpers/boundedSpawn.js";
import { testHome } from "../helpers/testHome.js";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Effect, Result, Layer } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { withRunLock } from "../../src/app/lock.js";
import { inspectResumeOnDisk } from "../helpers/inspectResume.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeShortName, type ClaudeSessionId, type RunId } from "../../src/domain/branded.js";
import { AgentInvocationError, AwaitingReviewStopError } from "../../src/domain/errors.js";
import { clearPlan } from "../helpers/clearPlan.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeLock } from "../../src/infra/fakes/lock.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { persistSessionId } from "../../src/infra/providers/sessionWriter.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { Backend, type AgentRunOptions, type BackendOps } from "../../src/ports/backend.js";
import { Shell } from "../../src/ports/shell.js";
import { unexpectedRunPipe } from "../../src/infra/fakes/shell.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import type { PhaxPlan, PhaxPlanPhase } from "../../src/schemas/phaxPlan.js";
import type { RunHold } from "../../src/schemas/status.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { withTelemetryCapture } from "./helpers/telemetry.js";
import { processOutput } from "../helpers/processOutput.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";

const UNSTABLE_FIELD_NAMES = ["timestamp", "traceId", "spanId", "durationMs"] as const;

const shouldRun = process.env["PHAX_E2E_RUN"] === "1";

const NAMESPACE = "example";
const SHORT = "ledger-formatters";

const HOLD: RunHold = { selection: "listed", phases: ["phase-02"] };

const CLOSING_ANSWER = JSON.stringify({
  $schema: currentSchemaUrl("interactive-handoff"),
  corrections: [
    {
      what: "formatDollar rejects non-integer cents",
      guard: { kind: "none", reason: "No test runs in this made-up plan." },
    },
  ],
  patternFromNowOn: ["Formatters reject non-integer cents"],
  nextPhasesNeedToKnow: ["phase-03 copies the corrected formatter"],
});

const CORRECTED_DOLLAR =
  "export const formatDollar = (cents: number): string => {\n" +
  "  if (!Number.isInteger(cents)) throw new RangeError('cents');\n" +
  "  return `$${(cents / 100).toFixed(2)}`;\n" +
  "};\n";

const handoffOf = (phaseId: string): string =>
  [
    "## What was delivered",
    `- ${phaseId} delivered its file.`,
    "## Key decisions and why",
    "- None.",
    "## Exact locations (file paths and exported names)",
    `- src/${phaseId}.ts`,
    "## What the next phase needs to know",
    "- Ready to proceed.",
    "",
  ].join("\n");

const TITLES = ["Euro formatter", "Dollar formatter", "Pound formatter"] as const;

const idOf = (index: number): string => `phase-${String(index + 1).padStart(2, "0")}`;

function planOf(): { plan: PhaxPlan; planMd: string } {
  const plan = {
    run: {
      shortName: SHORT,
      title: "Ledger formatters",
      branch: `phax/${SHORT}`,
      requiredCommands: [],
      gateProfile: "standard",
    },
    phases: TITLES.map((title, i): PhaxPlanPhase => ({
      id: idOf(i),
      title,
      model: "claude-sonnet-5-5",
      effort: "medium",
      planMarkdownAnchor: `#${idOf(i)}`,
      plannedFilesToCreate: [`src/${idOf(i)}.ts`],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
      mode: "headless",
      acceptance: null,
      testLines: [],
      commit: { subject: `feat(ledger): ${title.toLowerCase()}`, body: "Made-up body." },
    })) as unknown as PhaxPlan["phases"],
  } satisfies PhaxPlan;
  const planMd = [
    "# Ledger formatters",
    "",
    "## Required commands",
    "",
    "- (none)",
    "",
    ...plan.phases.flatMap((phase) => [
      `## ${phase.id} — ${phase.title} {#${phase.id}}`,
      "",
      `**Recommended model:** ${phase.model}`,
      `**Recommended effort:** ${phase.effort}`,
      "",
      "### Detailed instructions",
      "",
      `Write src/${phase.id}.ts.`,
      "",
    ]),
  ].join("\n");
  return { plan, planMd };
}

let root: string;
let repoRoot: string;
let stateRoot: string;

function configOf(): ResolvedConfig {
  return {
    raw: {
      version: 1,
      name: NAMESPACE,
      state: { root: stateRoot },
      beforeGate: [],
      gateProfiles: {
        standard: {
          protectedPaths: [],
          beforeGate: [],
          steps: [
            { command: "pnpm typecheck", surface: "local", firing: "every-phase", output: "log" },
          ],
        },
      },
    },
    stateRoot,
    namespace: NAMESPACE,
    repoRoot,
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low",
    fileReconciliationMode: "report_only",
    records: {
      enabled: true,
      transcript: false,
      destination: { kind: "in-repo" },
      autoPush: false,
    },
    security: {
      profile: "unsafe",
      filesystem: { allowRead: [], allowWrite: [] },
      network: { profile: "provider-only" },
      mcp: { mode: "disabled", allow: [] },
      agentCommands: [],
    },
    publish: resolvePublishConfig(undefined),
    complianceReview: resolveComplianceReviewConfig(undefined),
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
  } as ResolvedConfig;
}

const unused = () => Effect.fail(new AgentInvocationError({ message: "not played by this test" }));

const stream = (options: AgentRunOptions): void => {
  if (options.outputJsonlPath !== undefined) writeFileSync(options.outputJsonlPath, "");
};

const phaseOf = (options: AgentRunOptions): string =>
  basename(options.phaseFolderPath ?? options.cwd);

// A headless phase writes its planned file and reports its builder session, then
// writes its handoff when phax resumes it for one. A read-only resume is the
// closing turn of a held stop and answers its closing handoff.
const backend: BackendOps = {
  runAgent: (_prompt, options) => {
    const phase = phaseOf(options);
    const sessionId = `sess-${phase}` as ClaudeSessionId;
    return Effect.promise(async () => {
      writeFileSync(
        join(options.cwd, "src", `${phase}.ts`),
        `export const ${phase.replace("-", "")} = 1;\n`,
      );
      if (options.phaseFolderPath !== undefined) {
        await persistSessionId(sessionId, options.phaseFolderPath);
      }
      return { sessionId, outputPath: "", finalText: "", structured: null };
    });
  },
  resumeAgentSession: (sessionId, _prompt, options) => {
    if (options.readOnly === true) {
      stream(options);
      return Effect.succeed({
        sessionId,
        outputPath: "",
        finalText: CLOSING_ANSWER,
        structured: null,
      });
    }
    const phase = phaseOf(options);
    return Effect.sync(() => {
      writeFileSync(join(options.cwd, ".phax-context", "phase-handoff.md"), handoffOf(phase));
      return { sessionId, outputPath: "", finalText: "", structured: null };
    });
  },
  complete: unused,
  confinementRefusal: () => Effect.succeed(null),
  probe: unused,
  // The held builder's session has a transcript in the provider's store; the
  // close copies it into the run folder.
  captureTranscript: (request) =>
    Effect.succeed(
      request.sessionId === "sess-phase-02"
        ? { status: "found", bytes: new TextEncoder().encode('{"type":"summary"}\n') }
        : { status: "missing", reason: "not-found", detail: "not played by this test" },
    ),
};

const realShell = Effect.runSync(Effect.provide(Shell, NodeShellLayer));

// The `pnpm typecheck` gate step passes without running; every other command runs.
const shell = Layer.succeed(Shell, {
  runPipe: unexpectedRunPipe,
  run: (options) =>
    options.command[0] === "pnpm"
      ? Effect.succeed({ exitCode: 0, stdout: "", stderr: "", stdoutEncoding: "utf8" as const })
      : realShell.run(options),
});

// The projection carries the temporary root and git object names, which change
// on every run: replace them so the baseline holds.
function stable(snapshot: unknown): unknown {
  const text = JSON.stringify(snapshot)
    .replaceAll(root, "<root>")
    .replace(/\b[0-9a-f]{40}\b/g, "<sha>");
  return JSON.parse(text);
}

function expectNoUnstableFields(snapshot: unknown): void {
  const serialized = JSON.stringify(snapshot);
  for (const field of UNSTABLE_FIELD_NAMES) {
    expect(serialized, `snapshot must not contain unstable field "${field}"`).not.toContain(
      `"${field}"`,
    );
  }
  expect(serialized, "snapshot must not contain raw Unix timestamps").not.toMatch(/\b\d{13,}\b/);
}

describe.skipIf(!shouldRun)("E2E semantic trace — held stop snapshot", () => {
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "phax-e2e-semantic-trace-held-")));
    repoRoot = join(root, "repo");
    stateRoot = join(root, "state");
    mkdirSync(join(repoRoot, "src"), { recursive: true });
    mkdirSync(stateRoot, { recursive: true });
    mkdirSync(join(root, "home"), { recursive: true });
    vi.stubEnv("HOME", join(root, "home"));
    const git = (...args: string[]) =>
      boundedOutput("git", args, { cwd: repoRoot, boundMs: GIT_BOUND_MS });
    git("init", "--initial-branch=main");
    disableGitAutoMaintenance(repoRoot);
    git("config", "--local", "user.email", "ada@example.test");
    git("config", "--local", "user.name", "Ada Example");
    writeFileSync(join(repoRoot, ".gitignore"), ".phax-context/\n");
    writeFileSync(join(repoRoot, "src", "index.ts"), "export {};\n");
    git("add", "-A");
    git("commit", "-m", "chore: start");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    removeTempDir(root);
  });

  it("pins the trace of a run held at phase-02, then of the resume that closes it", async () => {
    const shortName = Result.getOrThrow(decodeShortName(SHORT));
    const { plan, planMd } = planOf();
    const config = configOf();
    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(
        shortName,
        planMd,
        plan,
        config,
        RECORDED_RUN,
        undefined,
        undefined,
        HOLD,
      ).pipe(Effect.provide(NodeFileSystemLayer)),
    );
    const lock = makeFakeLock();

    const execute = (startIndex: number, runIdOf: RunId) => {
      const telemetry = withTelemetryCapture(NoopSystemTelemetryLayer);
      // The plan is cleared from `startIndex` before the lock, as a command clears it.
      const program = Effect.flatMap(
        clearPlan({
          plan,
          planMd,
          config,
          namespace: NAMESPACE,
          gateProfileId: "standard",
          startIndex,
        }),
        (cleared) =>
          withRunLock(
            `${NAMESPACE}.${SHORT}`,
            executePlan({
              phaxVersion: "0.0.0-test",
              output: processOutput,
              cleared,
              shortName,
              branch: plan.run.branch,
              namespace: NAMESPACE,
              config,
              home: testHome(config.stateRoot),
              runPath,
              runId: runIdOf,
            }),
          ),
      );
      const layers = Layer.mergeAll(
        Layer.succeed(Backend, backend),
        NodeFileSystemLayer,
        NodeGitLayer,
        shell,
        telemetry.layer,
        makeFakeGitHub().layer,
        lock.layer,
      );
      return Effect.runPromise(Effect.result(program.pipe(Effect.provide(layers)))).then(
        (result) => ({ result, snapshot: telemetry.impl.getSemanticTraceSnapshot() }),
      );
    };

    // phax run: phase-01 commits, phase-02 commits and stops held.
    const stopped = await execute(0, runId);
    expect(Result.isFailure(stopped.result) && stopped.result.failure).toBeInstanceOf(
      AwaitingReviewStopError,
    );
    expectNoUnstableFields(stopped.snapshot);
    expect(stable(stopped.snapshot)).toMatchSnapshot("held-stop-run-semantic-trace");

    // The person corrects the worktree; phax resume closes the stop and runs phase-03.
    writeFileSync(
      join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT}`, "phase-02", "src", "phase-02.ts"),
      CORRECTED_DOLLAR,
    );
    const decision = await inspectResumeOnDisk(NAMESPACE, shortName, stateRoot);
    if (Result.isFailure(decision)) throw new Error(decision.failure.message);
    const closed = await execute(decision.success.nextPhaseIndex, runId);
    if (Result.isFailure(closed.result)) {
      throw new Error(`the resume failed: ${String(closed.result.failure)}`);
    }
    expectNoUnstableFields(closed.snapshot);
    expect(stable(closed.snapshot)).toMatchSnapshot("held-stop-resume-semantic-trace");
  });
});
