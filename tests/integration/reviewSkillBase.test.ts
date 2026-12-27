// SEC-09: the code review reads the project review doctrine, `.phax/doctrine/review.md`, from the
// run base's tree, never from the run's worktree or a phase's branch, so no phase can change the
// doctrine that reviews it. Each entry at that place in the base resolves to the default
// doctrine, the project doctrine or a refusal, and the run's change to it is reported. Real git
// in a temporary repository; the fake backend captures the reviewer's prompt.
import { chmodSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { reviewCodeHeadless } from "../../src/app/reviewCode.js";
import { decodeBranchName, decodeClaudeSessionId } from "../../src/domain/branded.js";
import type { RoutingResolution } from "../../src/domain/routing/types.js";
import type { RunReviewInfo } from "../../src/domain/runReviewInfo.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import type { ResolvedSecurityConfig } from "../../src/schemas/securityConfig.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { reviewInstructions } from "../helpers/doctrineRecord.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { phaseStatus } from "../helpers/phaseStatusFixture.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

const DOCTRINE_DIR = ".phax/doctrine";
const DOCTRINE = `${DOCTRINE_DIR}/review.md`;
const DEFAULT_TEXT = "# Default doctrine\n";
const DEFAULT_HEADING = "# Doctrine — default (`phax-review-doctrine`)";
const PROJECT_HEADING = `# Doctrine — project (\`${DOCTRINE}\`)`;
const doctrineText = (marker: string) => `# Doctrine ${marker}\n`;
const nowIso = "2026-10-27T12:00:00.000Z";

const security = {
  mode: "secure" as const,
  config: {
    profile: "secure",
    filesystem: { allowRead: [], allowWrite: [] },
    network: { profile: "provider-only" },
    mcp: { mode: "disabled", allow: [] },
    agentCommands: [],
  } satisfies ResolvedSecurityConfig,
};

const resolution: RoutingResolution = {
  requested: { model: "claude-opus-5-5", family: "claude-opus", effort: "high" },
  selected: {
    provider: "claude-code",
    family: "claude-opus",
    concreteModel: "claude-opus-5-5",
    thinking: "high",
  },
  relationship: "exact",
  route: { kind: "direct" },
  reason: "exact match",
};

const answer = JSON.stringify({
  $schema: schemaUrl("code-review-answer", CURRENT_STAMPS["code-review-answer"]),
  findings: [],
});

function git(cwd: string, ...args: string[]): string {
  return boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd });
}

describe("code review doctrine from the run base (real git)", () => {
  let restoreGit: () => void;
  let repo: string;
  let runPath: string;

  beforeEach(() => {
    restoreGit = isolateGit();
    repo = mkdtempSync(join(tmpdir(), "phax-review-doctrine-repo-"));
    runPath = mkdtempSync(join(tmpdir(), "phax-review-doctrine-run-"));
    initTestRepo(repo, {
      initialBranch: "main",
      identity: { name: "phax test", email: "test@phax.test" },
    });
  });

  afterEach(() => {
    removeTempDir(repo);
    removeTempDir(runPath);
    restoreGit();
  });

  function commit(message: string): string {
    git(repo, "add", "-A");
    git(repo, "commit", "--allow-empty", "-m", message);
    return git(repo, "rev-parse", "HEAD").trim();
  }

  function writeDoctrine(text: string): void {
    mkdirSync(join(repo, DOCTRINE_DIR), { recursive: true });
    writeFileSync(join(repo, DOCTRINE), text);
  }

  function linkDoctrine(): void {
    mkdirSync(join(repo, DOCTRINE_DIR), { recursive: true });
    writeFileSync(join(repo, "elsewhere.md"), "# Elsewhere\n");
    symlinkSync("../../elsewhere.md", join(repo, DOCTRINE));
  }

  /**
   * Review the run whose base is `base`. As in a real run, the run branch stays at the base
   * and the phases' commits sit on the final phase's branch (here `main`, the repo's HEAD).
   */
  async function review(base: string) {
    // The all-zero base of the unreadable case names no commit: there is nothing to branch from.
    if (!/^0+$/.test(base)) {
      git(repo, "branch", "-f", "phax/my-run", base);
    }
    const backend = makeFakeBackend();
    backend.impl.addRunResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId("session-a")),
      outputPath: join(runPath, "code-review.session.jsonl"),
      finalText: answer,
    });
    const info: RunReviewInfo = {
      namespace: "test-project",
      shortName: "my-run",
      runId: "my-run-001",
      runState: "review_open",
      branch: "phax/my-run",
      runTitle: "My Run",
      finalPhaseBranch: Result.getOrThrow(decodeBranchName("main")),
      stateRoot: runPath,
      runPath,
      finalPhaseId: "phase-01",
      finalPhaseTitle: "Phase 01",
      worktreePath: repo,
      claudeSessionId: undefined,
      gateProfileId: "full",
      phaseStatuses: [
        phaseStatus({
          phaseId: "phase-01",
          phaseIndex: 0,
          state: "review_open",
          model: "example-model",
          effort: "medium",
          createdAt: nowIso,
          updatedAt: nowIso,
          branchName: "main",
          base,
          worktreePath: repo,
        }),
      ],
      planPhases: [{ id: "phase-01", title: "Phase 01" }],
      updatedAt: nowIso,
      stoppedReason: undefined,
      lastError: undefined,
    };
    const layer = Layer.mergeAll(
      NodeFileSystemLayer,
      NodeGitLayer,
      backend.layer,
      makeFakeGitHub().layer,
      NoopSystemTelemetryLayer,
    );
    const result = await Effect.runPromise(
      reviewCodeHeadless(
        info,
        { enabled: false, model: "claude-opus-5-5", effort: "high" },
        resolution,
        security,
        {
          reviewInstructions: reviewInstructions(DEFAULT_TEXT),
          nowIso,
          output: { log() {}, warn() {}, error() {} },
          findingsAfter: 0,
        },
      ).pipe(Effect.provide(layer)),
    );
    return { result, prompt: backend.impl.runCalls[0]?.prompt ?? "" };
  }

  /** The fact of an accepted review; fails the test on any other outcome. */
  function factOf(result: Awaited<ReturnType<typeof review>>["result"]) {
    if (result.kind === "failed") throw new Error(`review failed: ${result.reason}`);
    if (result.kind === "doctrine-refused") throw new Error(`review refused: ${result.message}`);
    return result.doctrineFact;
  }

  it("a doctrine the run rewrote is not read: the prompt carries the base copy", async () => {
    writeDoctrine(doctrineText("A"));
    const base = commit("base");
    writeDoctrine(doctrineText("B"));
    commit("phase rewrites the doctrine");

    const { result, prompt } = await review(base);

    expect(prompt).toContain("Doctrine A");
    expect(prompt).not.toContain("Doctrine B");
    expect(prompt).toContain(PROJECT_HEADING);
    expect(factOf(result)).toEqual({
      source: "project",
      baseShort: base.slice(0, 7),
      changedByRun: true,
      baseReadable: true,
    });
  });

  it("a doctrine the run added is not read: the default doctrine is followed", async () => {
    writeFileSync(join(repo, "README.md"), "# repo\n");
    const base = commit("base");
    writeDoctrine(doctrineText("B"));
    commit("phase adds a doctrine");

    const { result, prompt } = await review(base);

    expect(prompt).toContain(DEFAULT_TEXT);
    expect(prompt).toContain(DEFAULT_HEADING);
    expect(prompt).not.toContain("Doctrine B");
    expect(factOf(result)).toEqual({
      source: "default",
      baseShort: base.slice(0, 7),
      changedByRun: true,
      baseReadable: true,
    });
  });

  it("a doctrine the run removed is still followed as the base holds it, and the change is reported", async () => {
    writeDoctrine(doctrineText("A"));
    const base = commit("base");
    rmSync(join(repo, DOCTRINE));
    commit("phase removes the doctrine");

    const { result, prompt } = await review(base);

    expect(prompt).toContain("Doctrine A");
    expect(factOf(result)).toEqual({
      source: "project",
      baseShort: base.slice(0, 7),
      changedByRun: true,
      baseReadable: true,
    });
  });

  it("a mode change by the run is a change: the base copy is followed and the change reported", async () => {
    writeDoctrine(doctrineText("A"));
    const base = commit("base");
    chmodSync(join(repo, DOCTRINE), 0o755);
    git(repo, "update-index", "--chmod=+x", DOCTRINE);
    commit("phase makes the doctrine executable");
    expect(git(repo, "ls-tree", "HEAD", DOCTRINE)).toMatch(/^100755 /);

    const { result, prompt } = await review(base);

    expect(prompt).toContain("Doctrine A");
    expect(factOf(result)).toEqual({
      source: "project",
      baseShort: base.slice(0, 7),
      changedByRun: true,
      baseReadable: true,
    });
  });

  it("an executable doctrine at the base is a regular file: it is followed", async () => {
    writeDoctrine(doctrineText("A"));
    chmodSync(join(repo, DOCTRINE), 0o755);
    git(repo, "add", "-A");
    git(repo, "update-index", "--chmod=+x", DOCTRINE);
    const base = commit("base with an executable doctrine");

    const { result, prompt } = await review(base);

    expect(prompt).toContain("Doctrine A");
    expect(factOf(result).source).toBe("project");
  });

  it("a symbolic link the run added is not read: the default doctrine is followed", async () => {
    writeFileSync(join(repo, "README.md"), "# repo\n");
    const base = commit("base");
    linkDoctrine();
    commit("phase adds a link");

    const { result, prompt } = await review(base);

    expect(prompt).toContain(DEFAULT_HEADING);
    expect(prompt).not.toContain("# Elsewhere");
    expect(factOf(result)).toMatchObject({ source: "default", changedByRun: true });
  });

  it("an untouched project doctrine is followed, with no change reported", async () => {
    writeDoctrine(doctrineText("A"));
    const base = commit("base");
    writeFileSync(join(repo, "other.txt"), "other\n");
    commit("phase touches something else");

    const { result, prompt } = await review(base);

    expect(prompt).toContain("Doctrine A");
    expect(prompt).toContain(PROJECT_HEADING);
    expect(factOf(result)).toEqual({
      source: "project",
      baseShort: base.slice(0, 7),
      changedByRun: false,
      baseReadable: true,
    });
  });

  it("a symbolic link at the place in the base is refused, never followed", async () => {
    linkDoctrine();
    const base = commit("base with a link");
    writeFileSync(join(repo, "other.txt"), "other\n");
    commit("phase touches something else");

    const { result, prompt } = await review(base);

    expect(prompt).toBe("");
    expect(result).toMatchObject({ kind: "doctrine-refused" });
    if (result.kind === "doctrine-refused") {
      expect(result.message).toContain(`the doctrine \`${DOCTRINE}\` is not a regular file`);
      expect(result.message).toContain("a symbolic link");
    }
  });

  it("a symbolic link at .phax/doctrine in the base is refused", async () => {
    mkdirSync(join(repo, "real-doctrine"), { recursive: true });
    writeFileSync(join(repo, "real-doctrine", "review.md"), "# Elsewhere\n");
    mkdirSync(join(repo, ".phax"), { recursive: true });
    symlinkSync("../real-doctrine", join(repo, DOCTRINE_DIR));
    const base = commit("base with a linked folder");

    const { result, prompt } = await review(base);

    expect(prompt).toBe("");
    expect(result).toMatchObject({ kind: "doctrine-refused" });
    if (result.kind === "doctrine-refused") {
      expect(result.message).toContain(`\`${DOCTRINE_DIR}\` is a symbolic link`);
    }
  });

  it("a folder at the place in the base is refused", async () => {
    mkdirSync(join(repo, DOCTRINE), { recursive: true });
    writeFileSync(join(repo, DOCTRINE, "inner.md"), "# Inner\n");
    const base = commit("base with a folder");

    const { result } = await review(base);

    expect(result).toMatchObject({ kind: "doctrine-refused" });
    if (result.kind === "doctrine-refused") expect(result.message).toContain("it is a folder");
  });

  it("a doctrine of only whitespace in the base is refused as empty", async () => {
    writeDoctrine(" \n\t\n");
    const base = commit("base with an empty doctrine");

    const { result } = await review(base);

    expect(result).toMatchObject({ kind: "doctrine-refused" });
    if (result.kind === "doctrine-refused") {
      expect(result.message).toContain(
        `the doctrine \`${DOCTRINE}\` is empty at the run base ${base.slice(0, 7)}`,
      );
      // An edit of the working tree changes nothing for this run: the help must not advise one.
      expect(result.message).toContain("changing the file now does not help this run");
      expect(result.message).toContain("start a new run");
    }
  });

  it("a doctrine the base's tree lists but git cannot read is refused: the default never replaces it", async () => {
    writeDoctrine(doctrineText("A"));
    const base = commit("base");
    const oid = git(repo, "rev-parse", `${base}:${DOCTRINE}`).trim();
    rmSync(join(repo, ".git", "objects", oid.slice(0, 2), oid.slice(2)), { force: true });

    const { result, prompt } = await review(base);

    expect(prompt).toBe("");
    expect(result).toMatchObject({ kind: "doctrine-refused" });
    if (result.kind === "doctrine-refused") {
      expect(result.message).toContain(
        `the doctrine \`${DOCTRINE}\` cannot be read at the run base ${base.slice(0, 7)}`,
      );
    }
  });

  it("a base the review cannot read is reported, not taken for a project without a doctrine", async () => {
    writeDoctrine(doctrineText("A"));
    commit("base");

    const { result, prompt } = await review("0".repeat(40));

    expect(prompt).toContain(DEFAULT_HEADING);
    expect(prompt).not.toContain("Doctrine A");
    expect(factOf(result)).toEqual({
      source: "default",
      baseShort: "0000000",
      changedByRun: false,
      baseReadable: false,
    });
  });
});
