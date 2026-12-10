import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Result } from "effect";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { makeReviewCodeCommand } from "../../src/cli/definitions/review.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeSession } from "../../src/infra/fakes/session.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { CURRENT_STAMPS, PHAX_RELEASE } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { phaxPlanJson } from "../helpers/costHistory.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { runStatusFile } from "../helpers/runStatusFixture.js";
import { runnerCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";

// A temporary home for the modules that compute their ~/.phax paths at import.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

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
      JSON.stringify({
        version: 1,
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

    it("stamped above the running phax: review-code refuses it, naming the file, and leaves it unchanged", async () => {
      seedRun();
      const sessionPath = join(runPath, "code-review-session.json");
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
        `${sessionPath}: code review session ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
      );
      expect(session.impl.invocations).toEqual([]);
      expect(readFileSync(sessionPath, "utf8")).toBe(newer);
    });
  });
});
