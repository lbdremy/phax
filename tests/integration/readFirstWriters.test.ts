import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makePublishPrCommand } from "../../src/cli/definitions/publishPr.js";
import { makeReviewHandoffCommand } from "../../src/cli/definitions/review.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import type { BackendOps } from "../../src/ports/backend.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { PHAX_RELEASE } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { stampedPhaxJson } from "../helpers/configLayers.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { phaxPlanJson } from "../helpers/costHistory.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { phaseReconciliationFile } from "../helpers/reconciliationFixture.js";
import { runStatusFile } from "../helpers/runStatusFixture.js";
import { phaxCall, runnerCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { validDocuments } from "../unit/schemasPackage/documents.js";
import {
  createPreflightRepo,
  type PreflightRepo,
  removePreflightRepo,
  snapshotRepo,
} from "./helpers/preflightRepo.js";

// Acceptance tests (spec stamped-run-files follow-up): a writer of a stamped run file that does
// not read first refuses a file stamped by a newer phax and writes nothing. Publishing, the
// review handoff and a fresh phase entry, each through its command, with the fake Git, GitHub and
// provider, in a temporary repository and PHAX home.

/**
 * What the fake provider of `phax run` shares with the tests: every session it was asked for, as
 * `run <phase>` or `resume <phase>`, and the agent-binding.json text phase-01's session writes
 * into phase-02's run folder (the seam that puts it there before phase-02 is entered).
 */
const provider = vi.hoisted(() => ({
  sessions: [] as string[],
  seedPhase02Binding: null as string | null,
}));

// A temporary home for the modules that compute their ~/.phax paths at import.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// Every session of `phax run` is played by this fake provider: a first session writes the
// phase's planned file (`src/step-NN.ts`), and phase-01's also writes `provider.seedPhase02Binding`
// as phase-02/agent-binding.json in the run folder; a resumed session writes the phase's handoff.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const { Effect, Layer, Result } = await import("effect");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { Backend } = await import("../../src/ports/backend.js");
  const { decodeClaudeSessionId } = await import("../../src/domain/branded.js");
  const { AgentInvocationError } = await import("../../src/domain/errors.js");
  const { fillHandoffDraftIn } = await import("../../src/infra/fakes/backend.js");
  type Options = Parameters<BackendOps["runAgent"]>[1];
  const handoff = [
    "## What was delivered",
    "- The step.",
    "## Key decisions and why",
    "- None.",
    "## Exact locations (file paths and exported names)",
    "- src/",
    "## What the next phase needs to know",
    "- Nothing.",
    "",
  ].join("\n");
  const phaseOf = (options: Options): string =>
    path.basename(options.phaseFolderPath ?? options.cwd);
  const unused = () => Effect.fail(new AgentInvocationError({ message: "not played here" }));
  const backend: BackendOps = {
    runAgent: (_prompt, options) => {
      const phase = phaseOf(options);
      provider.sessions.push(`run ${phase}`);
      return Effect.sync(() => {
        const n = phase.slice("phase-".length);
        fs.mkdirSync(path.join(options.cwd, "src"), { recursive: true });
        fs.writeFileSync(
          path.join(options.cwd, "src", `step-${n}.ts`),
          `export const step = ${n};\n`,
        );
        if (phase === "phase-01" && provider.seedPhase02Binding !== null) {
          if (options.phaseFolderPath === undefined) throw new Error("no phase folder path");
          const phase02 = path.join(path.dirname(options.phaseFolderPath), "phase-02");
          fs.mkdirSync(phase02, { recursive: true });
          fs.writeFileSync(path.join(phase02, "agent-binding.json"), provider.seedPhase02Binding);
        }
        return {
          sessionId: Result.getOrThrow(decodeClaudeSessionId(`S-${n}`)),
          outputPath: "",
          finalText: "",
          structured: null,
        };
      });
    },
    resumeAgentSession: (sessionId, _prompt, options) => {
      provider.sessions.push(`resume ${phaseOf(options)}`);
      return Effect.sync(() => {
        fillHandoffDraftIn(options.cwd, handoff);
        return { sessionId, outputPath: "", finalText: "", structured: null };
      });
    },
    complete: unused,
    confinementRefusal: () => Effect.succeed(null),
    probe: unused,
    captureTranscript: () =>
      Effect.succeed({ status: "missing", reason: "not-found", detail: "not played here" }),
  };
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn(() => Layer.succeed(Backend, backend)),
  };
});

const NAMESPACE = "example";
const SHORT_NAME = "garden-sync";
const RUN_ID = "garden-sync-1234";
const NOW = "2026-12-10T11:20:00.000Z";
const [major = 0, minor = 0] = PHAX_RELEASE.split(".").map(Number);
/** One minor release above the running phax. */
const NEWER_RELEASE = `${major}.${minor + 1}.0`;

/** A valid current document of `format`, stamped one minor above the running phax; its text. */
function newerDocument(
  format: "publication" | "global-file-reconciliation" | "agent-binding",
): string {
  const current = validDocuments[format];
  if (current["$schema"] !== currentSchemaUrl(format)) {
    throw new Error(`the ${format} test document is not at its current stamp`);
  }
  return `${JSON.stringify({ ...current, $schema: schemaUrl(format, NEWER_RELEASE) }, null, 2)}\n`;
}

/** The text of `path`, or null when it does not exist. */
function bytesOf(path: string): string | null {
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

describe("read-first writers over a run in review", () => {
  let repoRoot: string;
  let stateRoot: string;
  let runPath: string;
  let worktreePath: string;
  let origCwd: string;
  let home: ReturnType<typeof isolatePhaxHome>;
  let restoreGit: () => void;

  beforeEach(() => {
    home = isolatePhaxHome();
    restoreGit = isolateGit();
    repoRoot = mkdtempSync(join(tmpdir(), "phax-read-first-writers-"));
    stateRoot = join(repoRoot, ".phax-state");
    runPath = join(stateRoot, "runs", `${NAMESPACE}.${SHORT_NAME}`);
    worktreePath = join(stateRoot, "worktrees", SHORT_NAME, "phase-01");
    boundedOutput("git", ["init", "-q"], { boundMs: GIT_BOUND_MS, cwd: repoRoot });
    boundedOutput("git", ["config", "user.name", "Garden Test"], {
      boundMs: GIT_BOUND_MS,
      cwd: repoRoot,
    });
    boundedOutput("git", ["config", "user.email", "garden-test@example.com"], {
      boundMs: GIT_BOUND_MS,
      cwd: repoRoot,
    });
    writeFileSync(
      join(repoRoot, "phax.json"),
      JSON.stringify(
        stampedPhaxJson({
          name: NAMESPACE,
          state: { root: stateRoot },
          beforeGate: [],
          gateProfiles: {
            fast: {
              protectedPaths: [],
              beforeGate: [],
              steps: [
                { command: "pnpm test", surface: "local", firing: "every-phase", output: "log" },
              ],
            },
          },
        }),
      ),
    );
    origCwd = process.cwd();
    process.chdir(repoRoot);
  });

  afterEach(() => {
    process.chdir(origCwd);
    removeTempDir(repoRoot);
    restoreGit();
    home.restore();
  });

  /**
   * The one-phase run garden-sync in review, as the running phax writes it, registered, with the
   * phase's reconciliation and handoff the review handoff reads.
   */
  function seedRun(): void {
    const phaseDir = join(runPath, "phase-01");
    mkdirSync(phaseDir, { recursive: true });
    mkdirSync(worktreePath, { recursive: true });
    writeFileSync(
      join(runPath, "run-status.json"),
      JSON.stringify(
        runStatusFile({
          namespace: NAMESPACE,
          shortName: SHORT_NAME,
          runId: RUN_ID,
          state: "review_open",
          createdAt: NOW,
          updatedAt: NOW,
          phasesCount: 1,
          gateProfileId: "fast",
        }),
      ),
    );
    writeFileSync(
      join(phaseDir, "status.json"),
      JSON.stringify(
        phaseStatusFile({
          phaseId: "phase-01",
          phaseIndex: 0,
          state: "committed",
          model: "claude-sonnet-4-6",
          effort: "low",
          branchName: `feature/${SHORT_NAME}--phase-01`,
          base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
          createdAt: NOW,
          updatedAt: NOW,
          worktreePath,
          claudeSessionId: "sess-garden",
        }),
      ),
    );
    writeFileSync(join(runPath, "plan.md"), "# Plan\n");
    writeFileSync(join(runPath, "phax-plan.json"), phaxPlanJson([{ id: "phase-01" }]));
    writeFileSync(
      join(phaseDir, "file-reconciliation.json"),
      JSON.stringify(phaseReconciliationFile("phase-01")),
    );
    writeFileSync(join(phaseDir, "file-reconciliation.md"), "No deviation.\n");
    writeFileSync(join(phaseDir, "phase-handoff.md"), "Garden handoff.\n");
    writeFileSync(
      join(stateRoot, "registry.json"),
      JSON.stringify({
        $schema: currentSchemaUrl("registry"),
        runs: [
          {
            namespace: NAMESPACE,
            shortName: SHORT_NAME,
            runId: RUN_ID,
            state: "review_open",
            branch: `phax/${SHORT_NAME}`,
            projectName: NAMESPACE,
            phasesCount: 1,
            createdAt: NOW,
            updatedAt: NOW,
          },
        ],
      }),
    );
  }

  describe("publishing a run whose publication.json is newer", () => {
    it("publish-pr fails naming publication.json, pushes nothing, opens or updates no pull request, and leaves publication.json and final-report.md byte for byte", async () => {
      seedRun();
      writeFileSync(join(runPath, "review-handoff.md"), "# Review Handoff\n");
      const publicationPath = join(runPath, "publication.json");
      const reportPath = join(runPath, "final-report.md");
      writeFileSync(publicationPath, newerDocument("publication"));
      writeFileSync(reportPath, "# Final report\n\nGarden beds published before.\n");
      const before = { publication: bytesOf(publicationPath), report: bytesOf(reportPath) };
      const git = makeFakeGit();
      git.impl.addExistingBranch(`feature/${SHORT_NAME}--phase-01`);
      git.impl.addExistingRemote("origin");
      const github = makeFakeGitHub();
      github.impl.setCreatedPrUrl("https://github.com/example/garden/pull/42");

      const result = await runnerCall(
        [makePublishPrCommand({ gitLayer: git.layer, githubLayer: github.layer })],
        ["publish-pr", SHORT_NAME],
      );

      expect(git.impl.calls.filter((call) => call.method === "pushBranch")).toEqual([]);
      expect(
        github.impl.calls.filter(
          (call) => call.method === "createPullRequest" || call.method === "commentOnPullRequest",
        ),
      ).toEqual([]);
      expect({ publication: bytesOf(publicationPath), report: bytesOf(reportPath) }).toEqual(
        before,
      );
      expect(result.code).not.toBe(0);
      expect(result.err).toContain("publication.json");
      expect(result.err).toContain("upgrade phax");
    });
  });

  describe("regenerating the review handoff over a newer reconciliation", () => {
    it("review-handoff fails naming global-file-reconciliation.json and leaves its .json, its .md, review-handoff.md and final-report.md byte for byte", async () => {
      seedRun();
      const paths = {
        json: join(runPath, "global-file-reconciliation.json"),
        md: join(runPath, "global-file-reconciliation.md"),
        handoff: join(runPath, "review-handoff.md"),
        report: join(runPath, "final-report.md"),
      };
      writeFileSync(paths.json, newerDocument("global-file-reconciliation"));
      writeFileSync(paths.md, "# Global file reconciliation\n\nWritten by a newer phax.\n");
      writeFileSync(paths.handoff, "# Run Review Handoff\n\nWritten by a newer phax.\n");
      writeFileSync(paths.report, "# Final report\n\nWritten by a newer phax.\n");
      const bytes = () => ({
        json: bytesOf(paths.json),
        md: bytesOf(paths.md),
        handoff: bytesOf(paths.handoff),
        report: bytesOf(paths.report),
      });
      const before = bytes();

      const result = await runnerCall([makeReviewHandoffCommand()], ["review-handoff", SHORT_NAME]);

      expect(bytes()).toEqual(before);
      expect(result.code).not.toBe(0);
      expect(result.err).toContain("global-file-reconciliation.json");
      expect(result.err).toContain("upgrade phax");
    });
  });
});

// A fresh phase entry through `phax run` itself: a two-phase plan in a temporary repository,
// every session played by the file's fake provider, with a temporary PHAX_HOME, CODEX_HOME and
// VIBE_HOME. phase-01's session writes a newer agent-binding.json into phase-02's run folder, so
// it is there before phase-02 is entered.
describe("entering phase-02 fresh over a newer agent-binding.json", { timeout: 120_000 }, () => {
  let repo: PreflightRepo | undefined;
  let homes: string;
  let env: Readonly<Record<string, string>>;
  let origCwd: string;
  let home: ReturnType<typeof isolatePhaxHome>;
  let restoreGit: () => void;

  beforeEach(() => {
    restoreGit = isolateGit();
    home = isolatePhaxHome();
    origCwd = process.cwd();
    homes = realpathSync(mkdtempSync(join(tmpdir(), "phax-read-first-homes-")));
    env = {
      PHAX_HOME: join(homes, "phax"),
      CODEX_HOME: join(homes, "codex"),
      VIBE_HOME: join(homes, "vibe"),
    };
    for (const dir of Object.values(env)) mkdirSync(dir, { recursive: true });
    repo = createPreflightRepo({
      plan: { phases: [{}, {}] },
      // A setup command, so each phase entry that runs setup leaves its setup.log.
      config: { commands: { setup: ["true"] } },
      files: { ".gitignore": ".phax-context/\n" },
    });
    process.chdir(repo.repo);
    provider.sessions.length = 0;
    provider.seedPhase02Binding = null;
  });

  afterEach(() => {
    provider.seedPhase02Binding = null;
    process.chdir(origCwd);
    removePreflightRepo(repo);
    repo = undefined;
    removeTempDir(homes);
    home.restore();
    restoreGit();
  });

  it("phax run starts no phase-02 session, writes no model-resolution.json or security.json, leaves the binding byte for byte and fails naming phase-02/agent-binding.json", async () => {
    if (repo === undefined) throw new Error("no repository");
    const newer = newerDocument("agent-binding");
    provider.seedPhase02Binding = newer;
    const phase02 = join(repo.stateRoot, "runs", `${repo.namespace}.foo`, "phase-02");

    const result = await phaxCall(["run", "--plan", "plan.md"], { env });

    // The seam held: phase-01's session ran and wrote the binding before phase-02's entry.
    expect(provider.sessions).toContain("run phase-01");
    expect(provider.sessions.filter((session) => session.endsWith("phase-02"))).toEqual([]);
    expect(readFileSync(join(phase02, "agent-binding.json"), "utf8")).toBe(newer);
    expect(existsSync(join(phase02, "model-resolution.json"))).toBe(false);
    expect(existsSync(join(phase02, "security.json"))).toBe(false);
    // Refused before the entry's branch, status, worktree, setup and prompt: phase-01's setup ran.
    expect(existsSync(join(phase02, "..", "phase-01", "setup.log"))).toBe(true);
    expect(existsSync(join(phase02, "setup.log"))).toBe(false);
    expect(existsSync(join(phase02, "status.json"))).toBe(false);
    expect(existsSync(join(phase02, "prompt.md"))).toBe(false);
    const after = snapshotRepo(repo);
    expect(after.worktrees).not.toContain("phase-02");
    expect(after.phaxBranches).not.toContain("phase-02");
    expect(result.code).not.toBe(0);
    expect(result.err).toContain("phase-02/agent-binding.json");
    expect(result.err).toContain("upgrade phax");
  });
});
