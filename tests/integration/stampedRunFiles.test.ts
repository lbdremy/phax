import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Result } from "effect";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { lsCommand } from "../../src/cli/definitions/ls.js";
import { makePublishPrCommand } from "../../src/cli/definitions/publishPr.js";
import { makeResumeCommand } from "../../src/cli/definitions/resume.js";
import {
  makeReviewCodeCommand,
  makeReviewHandoffCommand,
} from "../../src/cli/definitions/review.js";
import { sessionInfoCommand } from "../../src/cli/definitions/sessionInfo.js";
import { makeAdjustPlanCommand } from "../../src/cli/definitions/adjustPlan.js";
import { makeEnterCommand, makeEnterPhaseCommand } from "../../src/cli/definitions/sessions.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeSession } from "../../src/infra/fakes/session.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { CURRENT_STAMPS, PHAX_RELEASE } from "../../src/schemas/release.js";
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
import { createLegacyRun, parseJsonObject, type LegacyRun } from "../helpers/legacyRunFixture.js";
import {
  createPreflightRepo,
  type PreflightRepo,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";

// A temporary home for the modules that compute their ~/.phax paths at import.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
// The legacy-run fixture's mocks: telemetry off, and every session of `phax run` played by
// the fixture's fake provider. The other tests pass their own fake layers.
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const effect = await import("effect");
  const { Backend } = await import("../../src/ports/backend.js");
  const { legacyRunBackend } = await import("../helpers/legacyRunFixture.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn(() => effect.Layer.succeed(Backend, legacyRunBackend())),
  };
});

// The run files phax stamps with `$schema` (spec stamped-run-files), through the commands
// that write them: the command runner over the definition factories, with the fake
// backend, git, GitHub and session, in a temporary repository and PHAX home. No real
// agent, `gh` or terminal.

const SHORT_NAME = "garden-sync";
const RUN_ID = "garden-sync-1234";
const NOW = "2026-12-10T11:20:00.000Z";
const [major = 0, minor = 0] = PHAX_RELEASE.split(".").map(Number);
/** One minor release above the running phax. */
const NEWER_RELEASE = `${major}.${minor + 1}.0`;

interface WrittenFile {
  readonly path: string;
  readonly format: string | null;
  readonly digest: string;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The `written` list of a command's `--json` answer; throws on any other answer. */
function writtenOf(out: string): WrittenFile[] {
  const value: unknown = JSON.parse(out);
  const written = isRecord(value) ? value["written"] : undefined;
  if (!Array.isArray(written)) throw new Error(`no written list in ${out}`);
  return written.map((file: unknown) => {
    if (
      !isRecord(file) ||
      typeof file["path"] !== "string" ||
      (typeof file["format"] !== "string" && file["format"] !== null) ||
      typeof file["digest"] !== "string"
    ) {
      throw new Error(`not a written file: ${JSON.stringify(file)}`);
    }
    return { path: file["path"], format: file["format"], digest: file["digest"] };
  });
}

describe("stamped run files", () => {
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
    repoRoot = mkdtempSync(join(tmpdir(), "phax-stamped-run-files-"));
    stateRoot = join(repoRoot, ".phax-state");
    runPath = join(stateRoot, "runs", `test.${SHORT_NAME}`);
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
          name: "test",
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
   * A run in review on disk, as the running phax writes it (every file at its current stamp,
   * through the fixture helpers), with the artifacts review-code reads.
   */
  function seedRun(): void {
    const phaseDir = join(runPath, "phase-01");
    mkdirSync(phaseDir, { recursive: true });
    mkdirSync(worktreePath, { recursive: true });
    writeFileSync(
      join(runPath, "run-status.json"),
      JSON.stringify(
        runStatusFile({
          namespace: "test",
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
  }

  /** The registry `phax ls` and `phax session-info` read, listing the seeded run. */
  function seedRegistry(): void {
    writeFileSync(
      join(stateRoot, "registry.json"),
      JSON.stringify({
        $schema: currentSchemaUrl("registry"),
        runs: [
          {
            namespace: "test",
            shortName: SHORT_NAME,
            runId: RUN_ID,
            state: "review_open",
            branch: `phax/${SHORT_NAME}`,
            projectName: "test",
            phasesCount: 1,
            createdAt: NOW,
            updatedAt: NOW,
          },
        ],
      }),
    );
  }

  const codeAnswer = JSON.stringify({
    $schema: schemaUrl("code-review-answer", CURRENT_STAMPS["code-review-answer"]),
    findings: [],
  });

  describe("code-review-session.json", () => {
    it("is written stamped: review-code --headless --json answers its format as the current $schema", async () => {
      seedRun();
      const backend = makeFakeBackend();
      const git = makeFakeGit();
      const github = makeFakeGitHub();
      const session = makeFakeSession();
      backend.impl.addRunResponse({
        sessionId: Result.getOrThrow(decodeClaudeSessionId("session-garden")),
        outputPath: join(runPath, "code-review.session.jsonl"),
        finalText: codeAnswer,
      });

      const result = await runnerCall(
        [
          makeReviewCodeCommand({
            backendLayer: backend.layer,
            gitLayer: git.layer,
            githubLayer: github.layer,
            sessionLayer: session.layer,
          }),
        ],
        ["review-code", SHORT_NAME, "--headless", "--json"],
      );

      expect(result.code).toBe(0);
      const sessionPath = join(runPath, "code-review-session.json");
      const record = writtenOf(result.out).find((file) => file.path === sessionPath);
      expect(record?.format).toBe(currentSchemaUrl("code-review-session"));
      const written: unknown = JSON.parse(readFileSync(sessionPath, "utf8"));
      expect(isRecord(written) ? Object.keys(written)[0] : undefined).toBe("$schema");
      expect(isRecord(written) && "version" in written).toBe(false);
    });

    /** Seed the run and a code-review-session.json stamped above the running phax; its text. */
    function seedNewerSession(sessionPath: string): string {
      seedRun();
      const newer = `${JSON.stringify(
        {
          $schema: schemaUrl("code-review-session", NEWER_RELEASE),
          shortName: SHORT_NAME,
          runId: RUN_ID,
          provider: "claude-code",
          sessionId: "session-garden",
          worktreePath,
          createdAt: NOW,
          updatedAt: NOW,
        },
        null,
        2,
      )}\n`;
      writeFileSync(sessionPath, newer);
      return newer;
    }

    it.each([{ flags: [] }, { flags: ["--new-session"] }, { flags: ["--headless"] }])(
      "stamped above the running phax: review-code $flags refuses it, naming the file, and leaves it unchanged",
      async ({ flags }) => {
        const sessionPath = join(runPath, "code-review-session.json");
        const newer = seedNewerSession(sessionPath);
        const backend = makeFakeBackend();
        const session = makeFakeSession();

        const result = await runnerCall(
          [
            makeReviewCodeCommand({
              backendLayer: backend.layer,
              gitLayer: makeFakeGit().layer,
              githubLayer: makeFakeGitHub().layer,
              sessionLayer: session.layer,
            }),
          ],
          ["review-code", SHORT_NAME, ...flags],
        );

        expect(result.code).toBe(1);
        expect(result.err).toContain(
          `${sessionPath}: code review session ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
        );
        expect(session.impl.invocations).toEqual([]);
        expect(backend.impl.runCalls).toEqual([]);
        expect(readFileSync(sessionPath, "utf8")).toBe(newer);
        expect(existsSync(join(runPath, "code-review.json"))).toBe(false);
      },
    );
  });

  describe("publication.json", () => {
    const PR_URL = "https://github.com/example/garden/pull/42";
    const FINAL_BRANCH = `feature/${SHORT_NAME}--phase-01`;

    /** The `pullRequest` of the seeded run's row in `phax ls --json`. */
    async function listedPullRequest(): Promise<unknown> {
      const result = await runnerCall([lsCommand], ["ls", "--json"]);
      expect(result.code, result.err).toBe(0);
      const list: unknown = JSON.parse(result.out);
      const runs = isRecord(list) ? list["runs"] : undefined;
      if (!Array.isArray(runs)) throw new Error(`no runs in ${result.out}`);
      const row: unknown = runs.find((r: unknown) => isRecord(r) && r["shortName"] === SHORT_NAME);
      return isRecord(row) ? row["pullRequest"] : undefined;
    }

    it("is written stamped by publish-pr, and ls --json answers its pull request URL", async () => {
      seedRun();
      seedRegistry();
      // The review handoff publish-pr regenerates reads the phase's reconciliation and handoff.
      writeFileSync(join(runPath, "review-handoff.md"), "# Review Handoff\n");
      writeFileSync(
        join(runPath, "phase-01", "file-reconciliation.json"),
        JSON.stringify(phaseReconciliationFile("phase-01")),
      );
      writeFileSync(join(runPath, "phase-01", "file-reconciliation.md"), "No deviation.\n");
      writeFileSync(join(runPath, "phase-01", "phase-handoff.md"), "Garden handoff.\n");
      const git = makeFakeGit();
      git.impl.addExistingBranch(FINAL_BRANCH);
      git.impl.addExistingRemote("origin");
      const github = makeFakeGitHub();
      github.impl.setCreatedPrUrl(PR_URL);

      const published = await runnerCall(
        [makePublishPrCommand({ gitLayer: git.layer, githubLayer: github.layer })],
        ["publish-pr", SHORT_NAME],
      );

      expect(published.code, published.err).toBe(0);
      const written: unknown = JSON.parse(readFileSync(join(runPath, "publication.json"), "utf8"));
      if (!isRecord(written)) throw new Error("publication.json holds no JSON object");
      expect(Object.keys(written)[0]).toBe("$schema");
      expect(written["$schema"]).toBe(currentSchemaUrl("publication"));
      expect("version" in written).toBe(false);
      expect(written["pullRequestUrl"]).toBe(PR_URL);
      expect(await listedPullRequest()).toBe(PR_URL);
    });

    it("written before $schema (version 1): ls --json answers its pull request URL", async () => {
      seedRun();
      seedRegistry();
      writeFileSync(
        join(runPath, "publication.json"),
        JSON.stringify({
          version: 1,
          enabled: true,
          provider: "github",
          remote: "origin",
          branch: FINAL_BRANCH,
          baseBranch: "main",
          pushStatus: "pushed",
          prStatus: "created",
          pullRequestUrl: PR_URL,
          createdAt: NOW,
        }),
      );

      expect(await listedPullRequest()).toBe(PR_URL);
    });

    it("written before $schema (version 1): publish-pr replaces it with publication.json at its current stamp", async () => {
      seedRun();
      writeFileSync(join(runPath, "review-handoff.md"), "# Review Handoff\n");
      writeFileSync(
        join(runPath, "phase-01", "file-reconciliation.json"),
        JSON.stringify(phaseReconciliationFile("phase-01")),
      );
      writeFileSync(join(runPath, "phase-01", "file-reconciliation.md"), "No deviation.\n");
      writeFileSync(join(runPath, "phase-01", "phase-handoff.md"), "Garden handoff.\n");
      const publicationPath = join(runPath, "publication.json");
      writeFileSync(
        publicationPath,
        JSON.stringify({
          version: 1,
          enabled: true,
          provider: "github",
          remote: "origin",
          branch: FINAL_BRANCH,
          baseBranch: "main",
          pushStatus: "failed",
          prStatus: "not_attempted",
          failureReason: "the remote refused the push",
          createdAt: NOW,
        }),
      );
      const git = makeFakeGit();
      git.impl.addExistingBranch(FINAL_BRANCH);
      git.impl.addExistingRemote("origin");
      const github = makeFakeGitHub();
      github.impl.setCreatedPrUrl(PR_URL);

      const published = await runnerCall(
        [makePublishPrCommand({ gitLayer: git.layer, githubLayer: github.layer })],
        ["publish-pr", SHORT_NAME],
      );

      expect(published.code, published.err).toBe(0);
      const written: unknown = JSON.parse(readFileSync(publicationPath, "utf8"));
      if (!isRecord(written)) throw new Error("publication.json holds no JSON object");
      expect(Object.keys(written)[0]).toBe("$schema");
      expect(written["$schema"]).toBe(currentSchemaUrl("publication"));
      expect("version" in written).toBe(false);
    });

    it("stamped above the running phax: resume refuses it, naming the file, and leaves it unchanged", async () => {
      seedRun();
      const publicationPath = join(runPath, "publication.json");
      const newer = `${JSON.stringify(
        {
          $schema: schemaUrl("publication", NEWER_RELEASE),
          enabled: true,
          provider: "github",
          remote: "origin",
          branch: FINAL_BRANCH,
          pushStatus: "pushed",
          prStatus: "created",
          pullRequestUrl: PR_URL,
          createdAt: NOW,
        },
        null,
        2,
      )}\n`;
      writeFileSync(publicationPath, newer);

      const result = await runnerCall([makeResumeCommand()], ["resume", SHORT_NAME]);

      expect(result.code).toBe(1);
      expect(result.err).toContain(
        `${publicationPath}: publication record ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
      );
      expect(readFileSync(publicationPath, "utf8")).toBe(newer);
    });

    it("stamped above the running phax: ls --json keeps the run's row and answers its pull request as unknown (null), as for a newer run-status.json", async () => {
      seedRun();
      seedRegistry();
      const publicationPath = join(runPath, "publication.json");
      const newer = `${JSON.stringify({
        $schema: schemaUrl("publication", NEWER_RELEASE),
        enabled: true,
        provider: "github",
        remote: "origin",
        branch: FINAL_BRANCH,
        pushStatus: "pushed",
        prStatus: "created",
        pullRequestUrl: PR_URL,
        createdAt: NOW,
      })}\n`;
      writeFileSync(publicationPath, newer);

      expect(await listedPullRequest()).toBeNull();
      expect(readFileSync(publicationPath, "utf8")).toBe(newer);
    });
  });

  describe("agent-binding.json", () => {
    /** The binding's recorded facts: what session-info answers, without version or $schema. */
    function bindingFacts(): Readonly<Record<string, unknown>> {
      return {
        shortName: SHORT_NAME,
        runId: RUN_ID,
        phaseId: "phase-01",
        phaseIndex: 0,
        phaseName: "Dig the beds",
        provider: "claude-code",
        adapter: "claude",
        model: "claude-sonnet-5-5",
        effort: "high",
        sessionId: "7d2e9a40-1c3b-4f6e-8a5d-0e4b2c9f1a77",
        sessionHandle: null,
        worktreePath,
        cwd: worktreePath,
        launchedAt: NOW,
        status: "completed",
      };
    }

    /** `phax session-info <run> --json --debug`'s answer. */
    async function sessionInfo(): Promise<Readonly<Record<string, unknown>>> {
      const result = await runnerCall(
        [sessionInfoCommand],
        ["session-info", SHORT_NAME, "--json", "--debug"],
      );
      expect(result.code, result.err).toBe(0);
      const answer: unknown = JSON.parse(result.out);
      if (!isRecord(answer)) throw new Error(`session-info answered no object: ${result.out}`);
      return answer;
    }

    function expectRecordedFacts(answer: Readonly<Record<string, unknown>>): void {
      const binding = answer["binding"];
      const debug = answer["debug"];
      const debugBinding = isRecord(debug) ? debug["agentBinding"] : undefined;
      for (const value of [binding, debugBinding]) {
        if (!isRecord(value)) throw new Error(`no binding in ${JSON.stringify(answer)}`);
        expect(value).toEqual(bindingFacts());
        expect("version" in value).toBe(false);
        expect("$schema" in value).toBe(false);
      }
    }

    it("stamped: session-info --json --debug answers its recorded facts without version or $schema", async () => {
      seedRun();
      seedRegistry();
      writeFileSync(
        join(runPath, "phase-01", "agent-binding.json"),
        JSON.stringify({ $schema: currentSchemaUrl("agent-binding"), ...bindingFacts() }, null, 2),
      );

      expectRecordedFacts(await sessionInfo());
    });

    it("written before $schema (version 1): session-info --json --debug answers the same facts, provider and model included", async () => {
      seedRun();
      seedRegistry();
      writeFileSync(
        join(runPath, "phase-01", "agent-binding.json"),
        JSON.stringify({ version: 1, ...bindingFacts() }, null, 2),
      );

      const answer = await sessionInfo();
      expectRecordedFacts(answer);
      const binding = answer["binding"];
      expect(isRecord(binding) ? [binding["provider"], binding["model"]] : []).toEqual([
        "claude-code",
        "claude-sonnet-5-5",
      ]);
    });

    it("stamped above the running phax: review-code refuses it, naming the file, and leaves it unchanged", async () => {
      seedRun();
      const bindingPath = join(runPath, "phase-01", "agent-binding.json");
      const newer = `${JSON.stringify(
        { $schema: schemaUrl("agent-binding", NEWER_RELEASE), ...bindingFacts() },
        null,
        2,
      )}\n`;
      writeFileSync(bindingPath, newer);
      const session = makeFakeSession();

      const result = await runnerCall(
        [
          makeReviewCodeCommand({
            backendLayer: makeFakeBackend().layer,
            gitLayer: makeFakeGit().layer,
            githubLayer: makeFakeGitHub().layer,
            sessionLayer: session.layer,
          }),
        ],
        ["review-code", SHORT_NAME],
      );

      expect(result.code).toBe(1);
      expect(result.err).toContain(
        `${bindingPath}: agent binding ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
      );
      expect(session.impl.invocations).toEqual([]);
      expect(readFileSync(bindingPath, "utf8")).toBe(newer);
    });

    /** A binding stamped above the running phax, written in the seeded run's phase-01; its text. */
    function seedNewerBinding(bindingPath: string): string {
      const newer = `${JSON.stringify(
        { $schema: schemaUrl("agent-binding", NEWER_RELEASE), ...bindingFacts() },
        null,
        2,
      )}\n`;
      writeFileSync(bindingPath, newer);
      return newer;
    }

    /** The refusal the bridge gives the newer binding: the file, and to upgrade phax. */
    const newerBindingRefusal = (bindingPath: string) =>
      `${bindingPath}: agent binding ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`;

    it("stamped above the running phax: session-info --json refuses it, naming the file, rather than answering no binding", async () => {
      seedRun();
      seedRegistry();
      const bindingPath = join(runPath, "phase-01", "agent-binding.json");
      const newer = seedNewerBinding(bindingPath);

      const result = await runnerCall([sessionInfoCommand], ["session-info", SHORT_NAME, "--json"]);

      expect(result.code).toBe(1);
      expect(result.out).toBe("");
      expect(result.err).toContain(newerBindingRefusal(bindingPath));
      expect(readFileSync(bindingPath, "utf8")).toBe(newer);
    });

    it.each([
      { argv: ["enter", SHORT_NAME] },
      { argv: ["adjust-plan", "plan.md", "--landed", SHORT_NAME] },
    ])(
      "stamped above the running phax: $argv.0 refuses it, naming the file, not as no binding found",
      async ({ argv }) => {
        seedRun();
        writeFileSync(join(repoRoot, "plan.md"), "# Plan\n");
        const bindingPath = join(runPath, "phase-01", "agent-binding.json");
        const newer = seedNewerBinding(bindingPath);
        const session = makeFakeSession();

        const result = await runnerCall(
          [
            makeEnterCommand({ sessionLayer: session.layer }),
            makeAdjustPlanCommand({
              sessionLayer: session.layer,
              backendLayer: makeFakeBackend().layer,
            }),
          ],
          argv,
        );

        expect(result.code).toBe(1);
        expect(result.err).toContain(newerBindingRefusal(bindingPath));
        expect(result.err).not.toContain("No agent binding found");
        expect(session.impl.invocations).toEqual([]);
        expect(readFileSync(bindingPath, "utf8")).toBe(newer);
      },
    );

    it("stamped above the running phax: publish-pr refuses it, naming the file, before anything is pushed", async () => {
      seedRun();
      seedRegistry();
      writeFileSync(join(runPath, "review-handoff.md"), "# Review Handoff\n");
      const bindingPath = join(runPath, "phase-01", "agent-binding.json");
      const newer = seedNewerBinding(bindingPath);
      const git = makeFakeGit();
      git.impl.addExistingBranch(`feature/${SHORT_NAME}--phase-01`);
      git.impl.addExistingRemote("origin");
      const github = makeFakeGitHub();

      const result = await runnerCall(
        [makePublishPrCommand({ gitLayer: git.layer, githubLayer: github.layer })],
        ["publish-pr", SHORT_NAME],
      );

      expect(result.code).not.toBe(0);
      expect(result.err).toContain(newerBindingRefusal(bindingPath));
      expect(git.impl.calls.filter((call) => call.method === "pushBranch")).toEqual([]);
      expect(readFileSync(bindingPath, "utf8")).toBe(newer);
    });
  });

  describe("global-file-reconciliation.json", () => {
    it("is written stamped: review-handoff --json answers its format as the current $schema", async () => {
      seedRun();
      writeFileSync(
        join(runPath, "phase-01", "file-reconciliation.json"),
        JSON.stringify(phaseReconciliationFile("phase-01")),
      );
      writeFileSync(join(runPath, "phase-01", "file-reconciliation.md"), "No deviation.\n");
      writeFileSync(join(runPath, "phase-01", "phase-handoff.md"), "Garden handoff.\n");

      const result = await runnerCall(
        [makeReviewHandoffCommand()],
        ["review-handoff", SHORT_NAME, "--json"],
      );

      expect(result.code, result.err).toBe(0);
      const reconciliationPath = join(runPath, "global-file-reconciliation.json");
      const record = writtenOf(result.out).find((file) => file.path === reconciliationPath);
      expect(record?.format).toBe(currentSchemaUrl("global-file-reconciliation"));
      const written: unknown = JSON.parse(readFileSync(reconciliationPath, "utf8"));
      if (!isRecord(written)) throw new Error("global-file-reconciliation.json holds no object");
      expect(Object.keys(written)[0]).toBe("$schema");
      expect("version" in written).toBe(false);
    });

    it("not JSON: review-handoff replaces it with global-file-reconciliation.json at its current stamp", async () => {
      seedRun();
      writeFileSync(
        join(runPath, "phase-01", "file-reconciliation.json"),
        JSON.stringify(phaseReconciliationFile("phase-01")),
      );
      writeFileSync(join(runPath, "phase-01", "file-reconciliation.md"), "No deviation.\n");
      writeFileSync(join(runPath, "phase-01", "phase-handoff.md"), "Garden handoff.\n");
      const reconciliationPath = join(runPath, "global-file-reconciliation.json");
      writeFileSync(reconciliationPath, "garden beds, half written {");

      const result = await runnerCall([makeReviewHandoffCommand()], ["review-handoff", SHORT_NAME]);

      expect(result.code, result.err).toBe(0);
      const written: unknown = JSON.parse(readFileSync(reconciliationPath, "utf8"));
      if (!isRecord(written)) throw new Error("global-file-reconciliation.json holds no object");
      expect(Object.keys(written)[0]).toBe("$schema");
      expect(written["$schema"]).toBe(currentSchemaUrl("global-file-reconciliation"));
    });

    it("stamped above the running phax: plans overlap --landed refuses it, naming the file, and leaves it unchanged", async () => {
      seedRun();
      seedRegistry();
      const reconciliationPath = join(runPath, "global-file-reconciliation.json");
      const newer = `${JSON.stringify(
        {
          $schema: schemaUrl("global-file-reconciliation", NEWER_RELEASE),
          files: [],
          unplanned: [],
          missing: [],
          attentionPoints: [],
        },
        null,
        2,
      )}\n`;
      writeFileSync(reconciliationPath, newer);
      const planPath = join(repoRoot, "next-plan.md");
      writeFileSync(planPath, "# Plan\n");

      const result = await phaxCall(["plans", "overlap", "--landed", SHORT_NAME, planPath]);

      expect(result.code).toBe(1);
      expect(result.err).toContain(
        `${reconciliationPath}: global file reconciliation ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
      );
      expect(readFileSync(reconciliationPath, "utf8")).toBe(newer);
    });
  });

  describe("config-snapshot.json", () => {
    /** The snapshot's recorded facts, without `version` or `$schema`. */
    const snapshotFacts = {
      takenAt: "2026-12-10T09:14:03.000Z",
      sources: { project: "phax.json", localOverlay: null, globalOverlay: null },
      layers: {
        // Deliberately the 0.47 shape: the spec's §6 before example, recorded before $schema;
        // both tests refuse on the snapshot's own stamp before any layer is read.
        project: { version: 1, protectedPaths: ["phax.json"] },
        localOverlay: null,
        globalOverlay: null,
      },
      reloads: [],
    };
    // The spec's §6 before example: the snapshot a run written before $schema holds.
    const preSchemaSnapshot = `${JSON.stringify({ version: 1, ...snapshotFacts }, null, 2)}\n`;

    /** Every file under `root`, by its path, with its bytes. */
    function filesUnder(root: string): Map<string, string> {
      const files = new Map<string, string>();
      for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const path = join(entry.parentPath, entry.name);
        files.set(path, readFileSync(path).toString("base64"));
      }
      return files;
    }

    it("written before $schema (version 1): resume --yes exits 2 naming the file and its pre-schema shape, and writes nothing", async () => {
      seedRun();
      seedRegistry();
      writeFileSync(join(worktreePath, "garden.txt"), "beds: 4\n");
      const snapshotPath = join(runPath, "config-snapshot.json");
      writeFileSync(snapshotPath, preSchemaSnapshot);
      const runBefore = filesUnder(runPath);
      const worktreeBefore = filesUnder(worktreePath);

      const result = await runnerCall([makeResumeCommand()], ["resume", SHORT_NAME, "--yes"]);

      expect(result.code).toBe(2);
      expect(result.err).toContain(
        `${snapshotPath}: a config snapshot written before $schema (pre-schema, version 1) is read only as a record — finish this run with the phax that started it`,
      );
      expect(filesUnder(runPath)).toEqual(runBefore);
      expect(filesUnder(worktreePath)).toEqual(worktreeBefore);
    });

    it("stamped above the running phax: resume --yes refuses it, naming the file and saying to upgrade phax, and writes nothing", async () => {
      seedRun();
      seedRegistry();
      writeFileSync(join(worktreePath, "garden.txt"), "beds: 4\n");
      const snapshotPath = join(runPath, "config-snapshot.json");
      writeFileSync(
        snapshotPath,
        `${JSON.stringify(
          { $schema: schemaUrl("config-snapshot", NEWER_RELEASE), ...snapshotFacts },
          null,
          2,
        )}\n`,
      );
      const runBefore = filesUnder(runPath);
      const worktreeBefore = filesUnder(worktreePath);

      const result = await runnerCall([makeResumeCommand()], ["resume", SHORT_NAME, "--yes"]);

      expect(result.code).toBe(2);
      expect(result.err).toContain(
        `${snapshotPath}: config snapshot ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
      );
      expect(filesUnder(runPath)).toEqual(runBefore);
      expect(filesUnder(worktreePath)).toEqual(worktreeBefore);
    });
  });

  describe("security.json", () => {
    it("written before $schema (version 4): the final report review-handoff writes shows it unreadable, naming its shape", async () => {
      seedRun();
      writeFileSync(
        join(runPath, "phase-01", "file-reconciliation.json"),
        JSON.stringify(phaseReconciliationFile("phase-01")),
      );
      writeFileSync(join(runPath, "phase-01", "file-reconciliation.md"), "No deviation.\n");
      writeFileSync(join(runPath, "phase-01", "phase-handoff.md"), "Garden handoff.\n");
      const securityPath = join(runPath, "phase-01", "security.json");
      const preSchema = `${JSON.stringify(preSchemaPosture(worktreePath), null, 2)}\n`;
      writeFileSync(securityPath, preSchema);

      const result = await runnerCall([makeReviewHandoffCommand()], ["review-handoff", SHORT_NAME]);

      expect(result.code, result.err).toBe(0);
      const report = readFileSync(join(runPath, "final-report.md"), "utf8");
      expect(report).toContain(
        `- phase-01: \`${securityPath}\` is unreadable: a security posture written before $schema (pre-schema, version 4) is read only as a record — finish this run with the phax that started it`,
      );
      expect(readFileSync(securityPath, "utf8")).toBe(preSchema);
    });
  });
});

/** A phase's security.json as a phax before $schema wrote it: the spec's §6 before example at
 *  version 4, confined to `worktree`. */
function preSchemaPosture(worktree: string): Readonly<Record<string, unknown>> {
  return {
    version: 4,
    mode: "secure",
    provider: "claude-code",
    sandboxEnabled: true,
    filesystem: { allowRead: [worktree], allowWrite: [worktree] },
    network: { profile: "provider-only" },
    mcp: { mode: "disabled", allow: [] },
    downgraded: false,
    marks: [],
    agentCommands: [
      {
        command: "pnpm test",
        source: "gate",
        explicit: true,
        requiredByPlan: false,
        enforcement: "exact",
        degraded: false,
      },
    ],
    skillEditGrants: [],
    protectedPaths: { globs: [{ glob: "phax.json", origin: "config" }], enforcement: "enforced" },
    providerSkippedForSecurity: [],
    stop: null,
  };
}

// security.json through `phax run` itself (spec stamped-run-files, ac-security-stamped and
// ac-enter-pre-schema): a two-phase plan in a temporary repository, every session played by the
// suite's fake provider (the legacy-run fixture's backend, whose phase-01 and phase-02 sessions
// write their planned file and handoff), with a temporary PHAX_HOME, CODEX_HOME and VIBE_HOME.
describe("security.json written by phax run", { timeout: 120_000 }, () => {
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
    homes = realpathSync(mkdtempSync(join(tmpdir(), "phax-stamped-security-homes-")));
    env = {
      PHAX_HOME: join(homes, "phax"),
      CODEX_HOME: join(homes, "codex"),
      VIBE_HOME: join(homes, "vibe"),
    };
    for (const dir of Object.values(env)) mkdirSync(dir, { recursive: true });
    repo = createPreflightRepo({
      plan: { phases: [{}, {}] },
      files: { ".gitignore": ".phax-context/\n" },
    });
    process.chdir(repo.repo);
  });

  afterEach(() => {
    process.chdir(origCwd);
    removePreflightRepo(repo);
    repo = undefined;
    removeTempDir(homes);
    home.restore();
    restoreGit();
  });

  /** `phax run --plan plan.md`; answers the run's folder and the name commands are given. */
  async function runPlan(): Promise<{ readonly runPath: string; readonly runRef: string }> {
    if (repo === undefined) throw new Error("no repository");
    await phaxCall(["run", "--plan", "plan.md"], { env });
    const runRef = `${repo.namespace}.foo`;
    const runPath = join(repo.stateRoot, "runs", runRef);
    for (const phase of ["phase-01", "phase-02"]) {
      if (!existsSync(join(runPath, phase, "security.json"))) {
        throw new Error(`phax run did not enter ${phase}`);
      }
    }
    return { runPath, runRef };
  }

  it("phase-01/security.json starts with the security-posture $schema at its current stamp and has no version", async () => {
    const { runPath } = await runPlan();

    const written = parseJsonObject(
      readFileSync(join(runPath, "phase-01", "security.json"), "utf8"),
    );
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written["$schema"]).toBe(currentSchemaUrl("security-posture"));
    expect(Object.hasOwn(written, "version")).toBe(false);
  });

  it("enter-phase on a phase whose security.json holds version 4 and no $schema refuses by name, and opens no session", async () => {
    const { runPath, runRef } = await runPlan();
    const securityPath = join(runPath, "phase-02", "security.json");
    const worktree = parseJsonObject(
      readFileSync(join(runPath, "phase-02", "agent-binding.json"), "utf8"),
    )["worktreePath"];
    const preSchema = `${JSON.stringify(preSchemaPosture(String(worktree)), null, 2)}\n`;
    writeFileSync(securityPath, preSchema);
    const session = makeFakeSession();

    const result = await runnerCall(
      [
        makeEnterPhaseCommand({
          sessionLayer: session.layer,
          backendLayer: makeFakeBackend().layer,
        }),
      ],
      ["enter-phase", runRef, "phase-02"],
      { env },
    );

    expect(result.code).not.toBe(0);
    expect(result.err).toContain(
      `Cannot rebuild the posture of phase "phase-02": ${securityPath}: a security posture written before $schema (pre-schema, version 4) is read only as a record — finish this run with the phax that started it. phax will not open its session unconfined.`,
    );
    expect(session.impl.invocations).toEqual([]);
    expect(readFileSync(securityPath, "utf8")).toBe(preSchema);
  });

  it("enter-phase on a phase whose security.json is stamped above the running phax refuses it, naming the file and saying to upgrade phax, and opens no session", async () => {
    const { runPath, runRef } = await runPlan();
    const securityPath = join(runPath, "phase-02", "security.json");
    const written = parseJsonObject(readFileSync(securityPath, "utf8"));
    const newer = `${JSON.stringify(
      { ...written, $schema: schemaUrl("security-posture", NEWER_RELEASE) },
      null,
      2,
    )}\n`;
    writeFileSync(securityPath, newer);
    const session = makeFakeSession();

    const result = await runnerCall(
      [
        makeEnterPhaseCommand({
          sessionLayer: session.layer,
          backendLayer: makeFakeBackend().layer,
        }),
      ],
      ["enter-phase", runRef, "phase-02"],
      { env },
    );

    expect(result.code).not.toBe(0);
    expect(result.err).toContain(
      `Cannot rebuild the posture of phase "phase-02": ${securityPath}: security posture ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it. phax will not open its session unconfined.`,
    );
    expect(session.impl.invocations).toEqual([]);
    expect(readFileSync(securityPath, "utf8")).toBe(newer);
  });
});

// A live run phax 0.46 started (spec stamped-run-files, ac-reading-older-files): its
// run-status.json stamped 0.33.0 (the legacy-run fixture), its publication.json and
// agent-binding.json holding `"version": 1`, its model-resolution.json without `route`, and
// its global-file-reconciliation.json's entries without `reviewCorrectedInPhases`. The commands
// that only read still answer from those files.
describe("a run started by phax 0.46", { timeout: 120_000 }, () => {
  const PR_URL = "https://github.com/example/garden/pull/46";
  let run: LegacyRun;

  beforeEach(async () => {
    run = await createLegacyRun();
  }, 120_000);

  afterEach(() => {
    run.cleanup();
  });

  /** Rewrite the JSON object at `path` as `rewrite` gives it. */
  function rewrite(
    path: string,
    edit: (document: Record<string, unknown>) => Record<string, unknown>,
  ): void {
    const document = parseJsonObject(readFileSync(path, "utf8"));
    writeFileSync(path, `${JSON.stringify(edit(document), null, 2)}\n`);
  }

  /** An entry as 0.46 wrote it, before review corrections: no reviewCorrectedInPhases. */
  function olderEntry(path: string, phaseId: string): Record<string, unknown> {
    return {
      path,
      plannedInPhases: [phaseId],
      touchedInPhases: [phaseId],
      optionalInPhases: [],
      expectedActions: ["create"],
      actualActions: ["added"],
      status: "matched",
      planned: true,
      unplanned: false,
      missing: false,
      extraTouch: false,
      attention: "ok",
    };
  }

  /** The run's files rewritten as phax 0.46 wrote them; answers the binding's recorded facts. */
  function writeAs046(): Readonly<Record<string, unknown>> {
    const phaseFolder = join(run.runPath, "phase-03");
    const bindingPath = join(phaseFolder, "agent-binding.json");
    rewrite(bindingPath, ({ $schema: _schema, ...binding }) => ({ version: 1, ...binding }));
    rewrite(
      join(phaseFolder, "model-resolution.json"),
      ({ $schema: _schema, route: _route, ...resolution }) => resolution,
    );
    writeFileSync(
      join(run.runPath, "publication.json"),
      `${JSON.stringify(
        {
          version: 1,
          enabled: true,
          provider: "github",
          remote: "origin",
          branch: run.branch,
          baseBranch: "main",
          pushStatus: "pushed",
          prStatus: "created",
          pullRequestUrl: PR_URL,
          createdAt: "2026-12-10T11:20:00.000Z",
        },
        null,
        2,
      )}\n`,
    );
    const entries = [
      olderEntry("src/step-01.ts", "phase-01"),
      olderEntry("src/step-02.ts", "phase-02"),
    ];
    writeFileSync(
      join(run.runPath, "global-file-reconciliation.json"),
      `${JSON.stringify({ files: entries, unplanned: [], missing: [], attentionPoints: [] }, null, 2)}\n`,
    );
    const { version: _version, ...facts } = parseJsonObject(readFileSync(bindingPath, "utf8"));
    return facts;
  }

  it("session-info answers the phase's provider and model from the binding, and ls --json the pull request URL", async () => {
    const binding = writeAs046();
    const before = run.snapshot();

    const info = await run.call(["session-info", run.runRef, "--json"]);
    expect(info.code, info.err).toBe(0);
    const answer = parseJsonObject(info.out);
    const answered = answer["binding"];
    if (!isRecord(answered)) throw new Error(`no binding in ${info.out}`);
    expect([answered["provider"], answered["model"]]).toEqual([
      binding["provider"],
      binding["model"],
    ]);
    expect(answered).toEqual(binding);

    const listed = await run.call(["ls", "--json"]);
    expect(listed.code, listed.err).toBe(0);
    const runs = parseJsonObject(listed.out)["runs"];
    if (!Array.isArray(runs)) throw new Error(`no runs in ${listed.out}`);
    const row: unknown = runs.find((r: unknown) => isRecord(r) && r["shortName"] === run.shortName);
    expect(isRecord(row) ? row["pullRequest"] : undefined).toBe(PR_URL);

    expect(run.snapshot()).toEqual(before);
  });

  it("plans overlap --landed answers the run's landed footprint from entries written before review corrections", async () => {
    writeAs046();
    const before = run.snapshot();

    const result = await run.call([
      "plans",
      "overlap",
      "--landed",
      run.runRef,
      "--json",
      join(run.repo, "plan.md"),
    ]);

    expect(result.code, result.err).toBe(0);
    const answer = parseJsonObject(result.out);
    const impacted = answer["impacted"];
    if (!Array.isArray(impacted)) throw new Error(`no impacted list in ${result.out}`);
    const shared = impacted.flatMap((plan: unknown) =>
      isRecord(plan) && Array.isArray(plan["shared"])
        ? plan["shared"].flatMap((file: unknown) =>
            isRecord(file) && typeof file["path"] === "string" ? [file["path"]] : [],
          )
        : [],
    );
    expect(shared.toSorted((a, b) => a.localeCompare(b))).toEqual([
      "src/step-01.ts",
      "src/step-02.ts",
    ]);
    expect(run.snapshot()).toEqual(before);
  });
});
