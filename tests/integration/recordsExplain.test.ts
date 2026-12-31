import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Effect, Predicate, Result, Layer } from "effect";
import { runner } from "../../src/cli/commandLibrary/commander/index.js";
import type { ExitCode } from "../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram as guardedProgram } from "../../src/cli/definitions/program.js";
import { withoutGuard } from "../helpers/runnerCall.js";

// The phase guard reads the process's cwd, which may be a phase worktree: proved on its own.
const phaxProgram = withoutGuard(guardedProgram);
import { memoryIo } from "../unit/commandLibrary/commander/support/memoryIo.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { NodeShellLayer } from "../../src/infra/shell.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import {
  writeAuthoringRecord,
  type WriteAuthoringRecordInput,
} from "../../src/app/writeAuthoringRecord.js";
import {
  writeDecisionRecord,
  type WriteDecisionRecordInput,
} from "../../src/app/writeDecisionRecord.js";
import { writeRevisionRecord, type RevisionRecordEnd } from "../../src/app/writeRevisionRecord.js";
import { reviseCommitMessage } from "../../src/domain/revise/revision.js";
import { Git, type GitError } from "../../src/ports/git.js";
import { Shell, type ShellError } from "../../src/ports/shell.js";
import { decodeBranchName, type BranchName } from "../../src/domain/branded.js";
import { explainRecord, gateArtifactsInOrder } from "../../src/app/recordsExplain.js";
import { stepCommitMessage } from "../../src/domain/gate/stepCommit.js";
import { listRecords } from "../../src/app/recordsList.js";
import { computeRecordsPending } from "../../src/app/recordsStatus.js";
import { writeReviewRecord } from "../../src/app/writeReviewRecord.js";
import { encodeRunRecordManifest, type RunRecordManifest } from "../../src/schemas/runRecord.js";
import { currentSchemaUrl, withSchemaUrl } from "../../src/schemas/persisted.js";
import {
  encodeGateAttributionFile,
  type GateAttribution,
} from "../../src/schemas/gateAttribution.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import type { ResolvedRecordsConfig } from "../../src/schemas/recordsConfig.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { defaultDoctrine } from "../helpers/doctrineRecord.js";
import { directRouting } from "../helpers/routingRecord.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

// A temporary home for the modules that compute their ~/.phax paths at import.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

const RECORDS_BRANCH: BranchName = Result.getOrThrow(decodeBranchName("phax/records/v1"));
const LAYER = Layer.mergeAll(NodeGitLayer, NodeShellLayer);

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function execGit(args: readonly string[], cwd: string): string {
  return boundedOutput("git", [...args], { boundMs: GIT_BOUND_MS, cwd });
}

function run<A>(effect: Effect.Effect<A, GitError | ShellError, Git | Shell>): Promise<A> {
  return Effect.runPromise(Effect.provide(effect, LAYER));
}

function runGitOnly<A>(effect: Effect.Effect<A, GitError, Git>): Promise<A> {
  return Effect.runPromise(Effect.provide(effect, NodeGitLayer));
}

const IN_REPO_CONFIG: ResolvedRecordsConfig = {
  enabled: true,
  transcript: true,
  destination: { kind: "in-repo" },
  autoPush: true,
};

function commitWithTrailers(repo: string, runId: string, phaseId: string): string {
  const body = [
    "Do the thing.",
    "",
    "---",
    "",
    `Run-Id: ${runId}`,
    "Short-Name: test-run",
    `Phase-Id: ${phaseId}`,
    "Phase-Title: Test phase",
    "Model: claude-sonnet-5",
    "Effort: high",
  ].join("\n");
  execGit(["commit", "--allow-empty", "-m", `feat: ${phaseId}`, "-m", body], repo);
  return execGit(["rev-parse", "HEAD"], repo).trim();
}

/** Commits `document` as `<key>/record.json`, as written, beside `extraFiles`. */
function writeRecordDocumentCommit(
  repo: string,
  key: string,
  document: unknown,
  message: string,
  extraFiles: Record<string, string>,
): Promise<string> {
  const files = Object.entries(extraFiles).map(([name, content]) => ({
    path: `${key}/${name}`,
    content: new TextEncoder().encode(content),
  }));
  files.push({
    path: `${key}/record.json`,
    content: new TextEncoder().encode(`${JSON.stringify(document, null, 2)}\n`),
  });
  return runGitOnly(
    Effect.flatMap(Git, (g) =>
      Effect.flatMap(g.resolveRef(repo, `refs/heads/${RECORDS_BRANCH}`), (tip) =>
        g.writeTreeCommit({
          repo,
          branch: RECORDS_BRANCH,
          message,
          files,
          parent: tip,
          expectedTip: tip,
        }),
      ),
    ),
  );
}

function phaseRecordMessage(runId: string, phaseId: string, outcome: string, shape: string) {
  return [
    `records(${phaseId}): ${outcome}`,
    "",
    `Run-Id: ${runId}`,
    `Phase-Id: ${phaseId}`,
    `Shape: ${shape}`,
  ].join("\n");
}

function writeFullRecordCommit(
  repo: string,
  manifest: RunRecordManifest,
  extraFiles: Record<string, string>,
): Promise<string> {
  return writeRecordDocumentCommit(
    repo,
    `${manifest.runId}/${manifest.phaseId}`,
    encodeRunRecordManifest(withSchemaUrl("phase-record-manifest", manifest)),
    phaseRecordMessage(manifest.runId, manifest.phaseId, manifest.outcome, manifest.shape),
    extraFiles,
  );
}

/** Runs `phax records <args>` through the command runner over a memory Io, in-process; returns
 *  its exit code and the lines it wrote on each stream. */
async function records(args: readonly string[]) {
  const memory = memoryIo({ argv: ["records", ...args] });
  const code = await Effect.runPromise(
    runner.run(phaxProgram, memory.io) as Effect.Effect<ExitCode>,
  );
  const stdout = memory.out.join("");
  const logs = stdout === "" ? [] : stdout.replace(/\n$/, "").split("\n");
  const errors = memory.err
    .join("")
    .split("\n")
    .filter((line) => line !== "");
  return { code, logs, errors, text: logs.join("\n") };
}

function attribution(phase: string, result: "pass" | "fail" | "skipped"): string {
  const measured = { kind: "measured", startedAt: "2026-01-01T09:00:00.000Z", durationMs: 1500 };
  return JSON.stringify(
    withSchemaUrl("gate-attribution", {
      phase,
      time: measured,
      beforeGate: [],
      steps: [
        { command: "pnpm test", surface: "local", result: "pass", time: measured },
        {
          command: "node tools/acceptance.mjs",
          surface: "acceptance",
          result,
          time: result === "skipped" ? { kind: "not-run" } : measured,
        },
      ],
      gateWrites: null,
      protectedPaths: null,
    }),
  );
}

// A phase manifest as phax wrote it before `$schema`: version 2, no `$schema`.
function preSchemaPhaseManifest(runId: string, phaseId: string, sourceSha: string): object {
  return {
    version: 2,
    runId,
    phaseId,
    shape: "skeleton",
    sourceSha,
    model: "claude-sonnet-5",
    effort: "high",
    provider: "claude-code",
    outcome: "committed",
    usage: { available: false },
    verifiedSurfaces: ["local"],
  };
}

describe("records explain and list (real git)", () => {
  let repoDir: string;
  let home: ReturnType<typeof isolatePhaxHome>;

  beforeEach(() => {
    home = isolatePhaxHome();
    repoDir = mkdtempSync(join(tmpdir(), "phax-records-explain-repo-"));
    initTestRepo(repoDir, { identity: { name: "phax test", email: "test@phax.test" } });
    execGit(["commit", "--allow-empty", "-m", "chore: initial commit"], repoDir);
  });

  afterEach(async () => {
    removeTempDir(repoDir);
    home.restore();
  });

  it("resolves a record through the commit's Run-Id/Phase-Id trailers, surviving a rebase", async () => {
    const runId = "run-rebase-1786800000000";
    const phaseId = "phase-01";
    const original = commitWithTrailers(repoDir, runId, phaseId);

    const manifest: RunRecordManifest = {
      runId,
      phaseId,
      shape: "full",
      sourceSha: original,
      model: "claude-sonnet-5",
      effort: "high",
      provider: "claude-code",
      userConfig: "loaded",
      gateProfile: "standard",
      finish: { id: null },
      outcome: "committed",
      usage: {
        available: true,
        usage: {
          provider: "claude-code",
          inputTokens: 41203,
          cacheCreationInputTokens: 0,
          cacheReadInputTokens: 0,
          outputTokens: 8117,
          totalCostUsd: 1.23,
        },
      },
      verifiedSurfaces: ["local", "product"],
      acceptance: null,
      mode: "headless",
      stop: null,
    };
    await writeFullRecordCommit(repoDir, manifest, {
      "prompt.md": "a".repeat(100),
      "diff.patch": [
        "diff --git a/x.ts b/x.ts",
        "--- a/x.ts",
        "+++ b/x.ts",
        "+added line",
        "-removed line",
      ].join("\n"),
      "phase-handoff.md": "handoff content",
      "checks-attempt-01.log": "gate log 1",
      "checks-attempt-02.log": "gate log 2",
      "output.jsonl": '{"type":"result"}\n',
    });

    // Simulate a rebase: a new commit with the same trailers, a different sha.
    const rebased = commitWithTrailers(repoDir, runId, phaseId);
    expect(rebased).not.toBe(original);

    const outcome = await run(
      explainRecord({
        sha: rebased,
        repoRoot: repoDir,
        records: IN_REPO_CONFIG,
        publishRemote: "origin",
      }),
    );

    expect(outcome.kind).toBe("found");
    if (outcome.kind !== "found") throw new Error("expected found");
    expect(outcome.record.runId).toBe(runId);
    expect(outcome.record.phaseId).toBe(phaseId);
    expect(outcome.record.manifest.shape).toBe("full");
    expect(outcome.record.checksAttemptCount).toBe(2);
    expect(outcome.record.handoff).toEqual({ kind: "legacy" });
    expect(outcome.record.promptByteLength).toBe(100);
    expect(outcome.record.diffStat).toEqual({ files: 1, insertions: 1, deletions: 1 });
    // The manifest's own back-reference is the original commit, still reachable here.
    expect(outcome.record.sourceCommitReachable).toBe(true);
    expect(outcome.record.manifest.verifiedSurfaces).toEqual(["local", "product"]);
  });

  it("explains a protected writer's step commit as the step's commit after its phase, from that phase's record", async () => {
    const runId = "2612031200-totals";
    const phaseId = "p2";
    const phaseCommit = commitWithTrailers(repoDir, runId, phaseId);
    const step = stepCommitMessage({
      stepId: "prune-debt",
      phase: { id: phaseId, title: "Print order totals" },
      runId,
      shortName: "totals",
      gateLog: "none",
      written: ["debt-baseline.json"],
    });
    execGit(["commit", "--allow-empty", "-m", step.subject, "-m", step.body], repoDir);
    const stepCommit = execGit(["rev-parse", "HEAD"], repoDir).trim();
    const manifest: RunRecordManifest = {
      runId,
      phaseId,
      shape: "skeleton",
      sourceSha: phaseCommit,
      model: "claude-sonnet-5",
      effort: "high",
      provider: "claude-code",
      userConfig: "loaded",
      gateProfile: "standard",
      finish: { id: null },
      outcome: "committed",
      usage: { available: false },
      verifiedSurfaces: ["local"],
      acceptance: null,
      mode: "headless",
      stop: null,
    };
    await writeFullRecordCommit(repoDir, manifest, { "checks-attempt-01.log": "gate log" });

    const outcome = await run(
      explainRecord({
        sha: stepCommit,
        repoRoot: repoDir,
        records: IN_REPO_CONFIG,
        publishRemote: "origin",
      }),
    );

    expect(outcome.kind).toBe("found");
    if (outcome.kind !== "found") throw new Error("expected found");
    expect(outcome.record).toMatchObject({
      runId,
      phaseId,
      addressedBy: "step-commit",
      beforeGateStep: "prune-debt",
    });
    // The record is the phase's, whose own commit is the phase commit.
    expect(outcome.record.manifest.sourceSha).toBe(phaseCommit);

    // The command, as the operator runs it from the repository.
    writeFileSync(
      join(repoDir, "phax.json"),
      JSON.stringify({
        $schema: currentSchemaUrl("phax-config"),
        name: "test",
        beforeGate: [],
        gateProfiles: {
          fast: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
          },
        },
        records: { transcript: false, destination: { kind: "in-repo" }, autoPush: false },
      }),
    );
    const originalCwd = process.cwd();
    process.chdir(repoDir);
    const { code, text } = await records(["explain", stepCommit]).finally(() =>
      process.chdir(originalCwd),
    );
    expect(code).toBe(0);
    expect(text).toContain(
      `the before-gate step prune-debt's commit after phase ${phaseId} of run ${runId}; the record below is ${phaseId}'s`,
    );

    // The phase commit itself is explained as the phase's own.
    const own = await run(
      explainRecord({
        sha: phaseCommit,
        repoRoot: repoDir,
        records: IN_REPO_CONFIG,
        publishRemote: "origin",
      }),
    );
    expect(own.kind === "found" && own.record.addressedBy).toBe("phase-commit");
  });

  it("reports a hand-written commit with no trailers as not produced by a phax phase", async () => {
    execGit(["commit", "--allow-empty", "-m", "manual: hotfix, no trailers"], repoDir);
    const sha = execGit(["rev-parse", "HEAD"], repoDir).trim();

    const outcome = await run(
      explainRecord({
        sha,
        repoRoot: repoDir,
        records: IN_REPO_CONFIG,
        publishRemote: "origin",
      }),
    );

    expect(outcome.kind).toBe("not-phax-commit");
  });

  it("reports a local miss with an unreachable remote as offline, never as absence", async () => {
    const runId = "run-offline-1786800000001";
    const phaseId = "phase-02";
    const sha = commitWithTrailers(repoDir, runId, phaseId);
    // No record commit is ever written on this repo's own records branch.
    execGit(
      ["remote", "add", "origin", join(tmpdir(), "phax-records-explain-no-such-remote")],
      repoDir,
    );

    const outcome = await run(
      explainRecord({
        sha,
        repoRoot: repoDir,
        records: IN_REPO_CONFIG,
        publishRemote: "origin",
      }),
    );

    expect(outcome.kind).toBe("not-found");
    if (outcome.kind !== "not-found") throw new Error("expected not-found");
    expect(outcome.remoteConsulted).toBe(false);
  });

  it("reports a skeleton record's shape and a vibe phase's captured usage", async () => {
    const runId = "run-vibe-1786800000002";
    const phaseId = "phase-03";
    const sha = commitWithTrailers(repoDir, runId, phaseId);

    const manifest: RunRecordManifest = {
      runId,
      phaseId,
      shape: "skeleton",
      sourceSha: sha,
      model: "mistral-large",
      effort: "medium",
      provider: "mistral-vibe",
      userConfig: "loaded",
      gateProfile: "standard",
      finish: { id: null },
      outcome: "committed",
      usage: {
        available: true,
        usage: {
          provider: "mistral-vibe",
          inputTokens: 5000,
          cachedInputTokens: 1200,
          outputTokens: 900,
          costUsd: 0.42,
        },
      },
      verifiedSurfaces: [],
      acceptance: null,
      mode: "headless",
      stop: null,
    };
    await writeFullRecordCommit(repoDir, manifest, {
      "prompt.md": "prompt",
      "diff.patch": "diff --git a/y.ts b/y.ts\n",
      "checks-attempt-01.log": "gate log",
    });

    const outcome = await run(
      explainRecord({
        sha,
        repoRoot: repoDir,
        records: IN_REPO_CONFIG,
        publishRemote: "origin",
      }),
    );

    expect(outcome.kind).toBe("found");
    if (outcome.kind !== "found") throw new Error("expected found");
    expect(outcome.record.manifest.shape).toBe("skeleton");
    expect(outcome.record.artifacts.has("output.jsonl")).toBe(false);
    expect(outcome.record.manifest.usage).toEqual(manifest.usage);
  });

  it("records list shows a failed phase's record", async () => {
    const runId = "run-list-1786800000003";
    const failedManifest: RunRecordManifest = {
      runId,
      phaseId: "phase-04",
      shape: "skeleton",
      model: "claude-sonnet-5",
      effort: "high",
      provider: "claude-code",
      userConfig: "loaded",
      gateProfile: "standard",
      finish: { id: null },
      outcome: "failed",
      usage: { available: false },
      verifiedSurfaces: [],
      acceptance: null,
      mode: "headless",
      stop: null,
    };
    await writeFullRecordCommit(repoDir, failedManifest, {
      "checks-attempt-01.log": "log",
      "checks-attempt-02.log": "log",
      "checks-attempt-03.log": "log",
    });

    const committedManifest: RunRecordManifest = {
      ...failedManifest,
      phaseId: "phase-05",
      outcome: "committed",
      sourceSha: commitWithTrailers(repoDir, runId, "phase-05"),
    };
    await writeFullRecordCommit(repoDir, committedManifest, { "checks-attempt-01.log": "log" });

    const result = await run(
      listRecords({
        records: IN_REPO_CONFIG,
        repoRoot: repoDir,
        publishRemote: "origin",
        runId,
      }),
    );

    expect(result.kind).toBe("listed");
    if (result.kind !== "listed") throw new Error("expected listed");
    const byPhase = new Map(
      result.records.flatMap((r) => (r.kind === "phase" ? [[r.phaseId, r] as const] : [])),
    );
    expect(byPhase.get("phase-04")?.outcome).toBe("failed");
    expect(byPhase.get("phase-05")?.outcome).toBe("committed");
    expect(byPhase.get("phase-04")?.verifiedSurfaces).toEqual([]);
  });

  it("explains and lists a phase manifest written before $schema", async () => {
    const runId = "run-legacy-1786800000005";
    const phaseId = "phase-01";
    const sha = commitWithTrailers(repoDir, runId, phaseId);
    await writeRecordDocumentCommit(
      repoDir,
      `${runId}/${phaseId}`,
      preSchemaPhaseManifest(runId, phaseId, sha),
      phaseRecordMessage(runId, phaseId, "committed", "skeleton"),
      { "prompt.md": "p" },
    );

    const outcome = await run(
      explainRecord({ sha, repoRoot: repoDir, records: IN_REPO_CONFIG, publishRemote: "origin" }),
    );
    expect(outcome.kind).toBe("found");
    if (outcome.kind !== "found") throw new Error("expected found");
    expect(outcome.record.manifest).not.toHaveProperty("version");
    expect(outcome.record.manifest.sourceSha).toBe(sha);
    expect(outcome.record.manifest.verifiedSurfaces).toEqual(["local"]);

    const listed = await run(
      listRecords({ records: IN_REPO_CONFIG, repoRoot: repoDir, publishRemote: "origin", runId }),
    );
    if (listed.kind !== "listed") throw new Error("expected listed");
    expect(listed.records).toMatchObject([{ kind: "phase", phaseId, outcome: "committed" }]);
  });

  it("orders gate artifacts by attempt: a log, its request, then its reports in step order", () => {
    const artifacts = new Map<string, Uint8Array>([
      ["checks-attempt-10.log", bytes("ten")],
      ["checks-attempt-10.report-01.json", bytes("{}")],
      ["checks-attempt-02.report-03.json", bytes("{}")],
      ["checks-attempt-02.log", bytes("two")],
      ["checks-attempt-02.report-01.json", bytes("{}")],
      ["checks-attempt-02.request.json", bytes("{}")],
      ["checks-attempt-01.log", bytes("one")],
      // A retired gate file an older record may still carry: never printed.
      ["checks-attempt-01.diagnostics.json", bytes("{}")],
      ["prompt.md", bytes("p")],
    ]);
    expect(gateArtifactsInOrder(artifacts).map(([name]) => name)).toEqual([
      "checks-attempt-01.log",
      "checks-attempt-02.log",
      "checks-attempt-02.request.json",
      "checks-attempt-02.report-01.json",
      "checks-attempt-02.report-03.json",
      "checks-attempt-10.log",
      "checks-attempt-10.report-01.json",
    ]);
  });

  it("prints each attempt once, with only its own files, and never a step record", () => {
    // Made-up attempts 01–03 of one phase, across two entries, each with its step record.
    const artifacts = new Map<string, Uint8Array>([
      ["checks-attempt-03.attribution.json", bytes("{}")],
      ["checks-attempt-03.log", bytes("three")],
      ["checks-attempt-03.report-02.json", bytes("{}")],
      ["checks-attempt-02.attribution.json", bytes("{}")],
      ["checks-attempt-02.log", bytes("two")],
      ["checks-attempt-02.request.json", bytes("{}")],
      ["checks-attempt-02.report-01.json", bytes("{}")],
      ["checks-attempt-01.attribution.json", bytes("{}")],
      ["checks-attempt-01.log", bytes("one")],
      ["fix-attempt-01.jsonl", bytes("{}")],
      ["fix-attempt-02.jsonl", bytes("{}")],
      ["gate-attribution.json", bytes("{}")],
    ]);
    expect(gateArtifactsInOrder(artifacts).map(([name]) => name)).toEqual([
      "checks-attempt-01.log",
      "checks-attempt-02.log",
      "checks-attempt-02.request.json",
      "checks-attempt-02.report-01.json",
      "checks-attempt-03.log",
      "checks-attempt-03.report-02.json",
    ]);
  });

  describe("records commands on a record carrying a file this release never writes", () => {
    let originalCwd: string;

    beforeEach(() => {
      originalCwd = process.cwd();
      writeFileSync(
        join(repoDir, "phax.json"),
        JSON.stringify({
          $schema: currentSchemaUrl("phax-config"),
          name: "test",
          beforeGate: [],
          gateProfiles: {
            fast: {
              protectedPaths: [],
              beforeGate: [],
              steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
            },
          },
          records: { transcript: false, destination: { kind: "in-repo" }, autoPush: false },
        }),
      );
      process.chdir(repoDir);
    });

    afterEach(() => {
      process.chdir(originalCwd);
      vi.restoreAllMocks();
    });

    it("prints brief records in number order under --briefs and counts them in the summary", async () => {
      const runId = "run-briefs-1786800000012";
      const phaseId = "phase-01";
      const sha = commitWithTrailers(repoDir, runId, phaseId);
      const manifest: RunRecordManifest = {
        runId,
        phaseId,
        shape: "skeleton",
        sourceSha: sha,
        model: "claude-sonnet-5",
        effort: "high",
        provider: "claude-code",
        userConfig: "loaded",
        gateProfile: "standard",
        finish: { id: null },
        outcome: "committed",
        usage: { available: false },
        verifiedSurfaces: ["local"],
        acceptance: null,
        mode: "headless",
        stop: null,
      };
      await writeFullRecordCommit(repoDir, manifest, {
        "brief-10.json": '{"n":10}',
        "brief-02.json": '{"n":2}',
        "brief-00.json": '{"n":0}',
        "brief-01.json": '{"n":1}',
        "checks-attempt-01.request.json": '{"attempt":1}',
        "checks-attempt-01.log": "gate log one",
      });

      const plain = await records(["explain", sha]);
      expect(plain.logs.join("\n")).toContain("briefs   4 (--briefs prints them)");

      const withBriefs = await records(["explain", sha, "--briefs"]);
      expect(withBriefs.code).toBe(0);
      const briefLines = withBriefs.logs.slice(withBriefs.logs.indexOf("--- brief-00.json ---"));
      expect(briefLines).toEqual([
        "--- brief-00.json ---",
        '{"n":0}',
        "--- brief-01.json ---",
        '{"n":1}',
        "--- brief-02.json ---",
        '{"n":2}',
        "--- brief-10.json ---",
        '{"n":10}',
      ]);
    });

    it("shows no briefs line and a none-message for a record without brief files", async () => {
      const runId = "run-nobriefs-1786800000013";
      const phaseId = "phase-01";
      const sha = commitWithTrailers(repoDir, runId, phaseId);
      const manifest: RunRecordManifest = {
        runId,
        phaseId,
        shape: "skeleton",
        sourceSha: sha,
        model: "claude-sonnet-5",
        effort: "high",
        provider: "claude-code",
        userConfig: "loaded",
        gateProfile: "standard",
        finish: { id: null },
        outcome: "committed",
        usage: { available: false },
        verifiedSurfaces: ["local"],
        acceptance: null,
        mode: "headless",
        stop: null,
      };
      await writeFullRecordCommit(repoDir, manifest, { "checks-attempt-01.log": "gate log one" });

      const plain = await records(["explain", sha]);
      expect(plain.logs.join("\n")).not.toContain("briefs ");
      const withBriefs = await records(["explain", sha, "--briefs"]);
      expect(withBriefs.logs).toContain("(no brief records in this record)");
    });

    it("prints the run's finish right after the profile line, and answers it under --json", async () => {
      const base = (runId: string, sha: string): RunRecordManifest => ({
        runId,
        phaseId: "phase-01",
        shape: "skeleton",
        sourceSha: sha,
        model: "claude-sonnet-5",
        effort: "high",
        provider: "claude-code",
        userConfig: "loaded",
        gateProfile: "standard",
        finish: { id: "light" },
        outcome: "committed",
        usage: { available: false },
        verifiedSurfaces: ["local"],
        acceptance: null,
        mode: "headless",
        stop: null,
      });
      const lineAfterProfile = (logs: ReadonlyArray<string>) =>
        logs[logs.indexOf("profile  standard") + 1];

      // A run under a finish names it.
      const lightSha = commitWithTrailers(repoDir, "run-finish-1786800000020", "phase-01");
      await writeFullRecordCommit(repoDir, base("run-finish-1786800000020", lightSha), {});
      const light = await records(["explain", lightSha]);
      expect(light.code).toBe(0);
      expect(lineAfterProfile(light.logs)).toBe("finish   light");
      const lightJson = await records(["explain", lightSha, "--json"]);
      expect(lightJson.code).toBe(0);
      expect(JSON.parse(lightJson.text)).toHaveProperty("finish", { id: "light" });

      // A run without --finish says none.
      const noneSha = commitWithTrailers(repoDir, "run-finish-1786800000021", "phase-01");
      await writeFullRecordCommit(
        repoDir,
        { ...base("run-finish-1786800000021", noneSha), finish: { id: null } },
        {},
      );
      const none = await records(["explain", noneSha]);
      expect(lineAfterProfile(none.logs)).toBe("finish   none");
      const noneJson = await records(["explain", noneSha, "--json"]);
      expect(JSON.parse(noneJson.text)).toHaveProperty("finish", { id: null });

      // A record of the frozen 0.43.0 shape recorded no finish: not recorded, never guessed.
      const frozenSha = commitWithTrailers(repoDir, "run-finish-1786800000022", "phase-01");
      const { finish: _finish, ...frozen } = base("run-finish-1786800000022", frozenSha);
      await writeRecordDocumentCommit(
        repoDir,
        "run-finish-1786800000022/phase-01",
        { $schema: schemaUrl("phase-record-manifest", "0.43.0"), ...frozen },
        phaseRecordMessage("run-finish-1786800000022", "phase-01", "committed", "skeleton"),
        {},
      );
      const older = await records(["explain", frozenSha]);
      expect(older.code).toBe(0);
      expect(lineAfterProfile(older.logs)).toBe("finish   (not recorded)");
      const olderJson = await records(["explain", frozenSha, "--json"]);
      expect(JSON.parse(olderJson.text)).toHaveProperty("finish", null);
    });

    it("prints each attempt's gate request directly after its log, in attempt order", async () => {
      const runId = "run-gates-1786800000011";
      const phaseId = "phase-01";
      const sha = commitWithTrailers(repoDir, runId, phaseId);
      const manifest: RunRecordManifest = {
        runId,
        phaseId,
        shape: "skeleton",
        sourceSha: sha,
        model: "claude-sonnet-5",
        effort: "high",
        provider: "claude-code",
        userConfig: "loaded",
        gateProfile: "standard",
        finish: { id: null },
        outcome: "committed",
        usage: { available: false },
        verifiedSurfaces: ["local"],
        acceptance: null,
        mode: "headless",
        stop: null,
      };
      await writeFullRecordCommit(repoDir, manifest, {
        "checks-attempt-02.request.json": '{"attempt":2}',
        "checks-attempt-02.log": "gate log two",
        "checks-attempt-01.request.json": '{"attempt":1}',
        "checks-attempt-01.log": "gate log one",
        // A retired gate file an older record may still carry: never printed.
        "checks-attempt-01.diagnostics.json": '{"diagnostics":[]}',
      });

      const withGates = await records(["explain", sha, "--gates"]);
      expect(withGates.code).toBe(0);
      const gateLines = withGates.logs.slice(
        withGates.logs.indexOf("--- checks-attempt-01.log ---"),
      );
      expect(gateLines).toEqual([
        "--- checks-attempt-01.log ---",
        "gate log one",
        "--- checks-attempt-01.request.json ---",
        '{"attempt":1}',
        "--- checks-attempt-02.log ---",
        "gate log two",
        "--- checks-attempt-02.request.json ---",
        '{"attempt":2}',
      ]);
    });

    describe("gate attempt times", () => {
      const at = (startedAt: string, durationMs: number) =>
        ({ kind: "measured", startedAt, durationMs }) as const;
      // An attempt that ran no before-gate step and so no gate-write check.
      const timedRecord = (
        fields: Omit<GateAttribution, "phase" | "beforeGate" | "gateWrites">,
      ): string =>
        JSON.stringify(
          encodeGateAttributionFile(
            withSchemaUrl("gate-attribution", {
              phase: "phase-01",
              beforeGate: [],
              gateWrites: null,
              ...fields,
            }),
          ),
        );
      const gatesBlock = (logs: readonly string[]): readonly string[] => {
        const start = logs.findIndex((line) => line.startsWith("gates    "));
        const end = logs.findIndex((line) => line.startsWith("source   "));
        return logs.slice(start, end);
      };

      async function phaseRecord(runId: string, files: Record<string, string>) {
        const sha = commitWithTrailers(repoDir, runId, "phase-01");
        await writeFullRecordCommit(
          repoDir,
          {
            runId,
            phaseId: "phase-01",
            shape: "skeleton",
            sourceSha: sha,
            model: "claude-sonnet-5",
            effort: "high",
            provider: "claude-code",
            userConfig: "loaded",
            gateProfile: "standard",
            finish: { id: null },
            outcome: "committed",
            usage: { available: false },
            verifiedSurfaces: ["local", "structural"],
            acceptance: null,
            mode: "headless",
            stop: null,
          },
          files,
        );
        return sha;
      }

      // ac-explain
      it("lists each attempt's duration, then its steps and protected paths, in text and --json", async () => {
        const sha = await phaseRecord("run-times-1786800000020", {
          "checks-attempt-01.log": "log one",
          "checks-attempt-01.attribution.json": timedRecord({
            time: at("2026-11-23T10:04:11.020Z", 192613),
            steps: [
              {
                command: "pnpm typecheck",
                surface: "local",
                result: "pass",
                time: at("2026-11-23T10:04:11.040Z", 700),
              },
              {
                command: "pnpm test",
                surface: "local",
                result: "fail",
                time: at("2026-11-23T10:04:11.760Z", 191344),
              },
            ],
            protectedPaths: {
              result: "fail",
              changes: [{ path: "phax.json", kind: "edited", entry: "phax.json" }],
              time: at("2026-11-23T10:07:23.600Z", 100),
            },
          }),
          "checks-attempt-02.log": "log two",
          "checks-attempt-02.attribution.json": timedRecord({
            time: at("2026-11-23T10:12:00.000Z", 195000),
            steps: [
              {
                command: "pnpm typecheck",
                surface: "local",
                result: "pass",
                time: at("2026-11-23T10:12:00.010Z", 700),
              },
              {
                command: "pnpm test",
                surface: "local",
                result: "pass",
                time: at("2026-11-23T10:12:00.720Z", 190400),
              },
              {
                command: "pnpm lint",
                surface: "structural",
                result: "pass",
                time: at("2026-11-23T10:15:11.130Z", 2400),
              },
            ],
            protectedPaths: null,
          }),
        });

        const text = await records(["explain", sha]);
        expect(text.code).toBe(0);
        expect(gatesBlock(text.logs)).toEqual([
          "gates    committed after 2 attempt(s)   surfaces  local, structural",
          "  attempt 01   192.6 s",
          "    pnpm typecheck     local        pass     700 ms",
          "    pnpm test          local        fail    191.3 s",
          "    protected paths                 fail     100 ms",
          "  attempt 02   195.0 s",
          "    pnpm typecheck     local        pass     700 ms",
          "    pnpm test          local        pass    190.4 s",
          "    pnpm lint          structural   pass      2.4 s",
        ]);

        const json = await records(["explain", sha, "--json"]);
        expect(json.code).toBe(0);
        const value: unknown = JSON.parse(json.text);
        expect(value).toHaveProperty("gateAttempts", [
          {
            attempt: 1,
            stepRecord: "read",
            time: at("2026-11-23T10:04:11.020Z", 192613),
            beforeGate: [],
            steps: [
              {
                command: "pnpm typecheck",
                surface: "local",
                result: "pass",
                time: at("2026-11-23T10:04:11.040Z", 700),
              },
              {
                command: "pnpm test",
                surface: "local",
                result: "fail",
                time: at("2026-11-23T10:04:11.760Z", 191344),
              },
            ],
            protectedPaths: { result: "fail", time: at("2026-11-23T10:07:23.600Z", 100) },
          },
          {
            attempt: 2,
            stepRecord: "read",
            time: at("2026-11-23T10:12:00.000Z", 195000),
            beforeGate: [],
            steps: [
              {
                command: "pnpm typecheck",
                surface: "local",
                result: "pass",
                time: at("2026-11-23T10:12:00.010Z", 700),
              },
              {
                command: "pnpm test",
                surface: "local",
                result: "pass",
                time: at("2026-11-23T10:12:00.720Z", 190400),
              },
              {
                command: "pnpm lint",
                surface: "structural",
                result: "pass",
                time: at("2026-11-23T10:15:11.130Z", 2400),
              },
            ],
            protectedPaths: null,
          },
        ]);
      });

      // ac-attribution-stamp
      it("prints a recorded pipe as <producer> | <consumer>, and a 0.45.0 record as before", async () => {
        const piped = JSON.parse(
          timedRecord({
            time: at("2026-11-23T10:04:11.020Z", 4000),
            steps: [
              {
                command: "pnpm typecheck",
                surface: "local",
                result: "pass",
                time: at("2026-11-23T10:04:11.040Z", 700),
              },
              {
                command: {
                  pipe: ["pnpm exec vitest run --reporter=json", "node tools/judge.mjs"],
                  exit: "first-failure",
                },
                surface: "local",
                result: "fail",
                time: at("2026-11-23T10:04:11.760Z", 3200),
              },
            ],
            protectedPaths: null,
          }),
        );
        expect(piped.$schema).toBe(currentSchemaUrl("gate-attribution"));
        const older = JSON.stringify({
          $schema: schemaUrl("gate-attribution", "0.45.0"),
          phase: "phase-01",
          time: at("2026-11-23T10:12:00.000Z", 1500),
          beforeGate: [],
          steps: [
            {
              command: "pnpm test",
              surface: "local",
              result: "pass",
              time: at("2026-11-23T10:12:00.010Z", 1400),
            },
          ],
          gateWrites: null,
          protectedPaths: null,
        });
        const sha = await phaseRecord("run-piped-1786800000022", {
          "checks-attempt-01.log": "log one",
          "checks-attempt-01.attribution.json": JSON.stringify(piped),
          "checks-attempt-02.log": "log two",
          "checks-attempt-02.attribution.json": older,
        });

        const text = await records(["explain", sha]);
        expect(text.code).toBe(0);
        expect(gatesBlock(text.logs)).toEqual([
          "gates    committed after 2 attempt(s)   surfaces  local, structural",
          "  attempt 01   4.0 s",
          "    pnpm typecheck                                                 local        pass    700 ms",
          "    pnpm exec vitest run --reporter=json | node tools/judge.mjs    local        fail     3.2 s",
          "  attempt 02   1.5 s",
          "    pnpm test                                                      local        pass     1.4 s",
        ]);

        const json = await records(["explain", sha, "--json"]);
        expect(json.code).toBe(0);
        const value: unknown = JSON.parse(json.text);
        expect(value).toHaveProperty("gateAttempts", [
          expect.objectContaining({
            attempt: 1,
            steps: [
              expect.objectContaining({ command: "pnpm typecheck" }),
              // The machine answer keeps the pipe as recorded, exit rule included.
              expect.objectContaining({
                command: {
                  pipe: ["pnpm exec vitest run --reporter=json", "node tools/judge.mjs"],
                  exit: "first-failure",
                },
              }),
            ],
          }),
          expect.objectContaining({
            attempt: 2,
            steps: [expect.objectContaining({ command: "pnpm test" })],
          }),
        ]);
      });

      // ac-display: a before-gate step's command, a pipe joined, a list joined by `; `.
      it("prints each attempt's before-gate steps, a pipe as <producer> | <consumer>", async () => {
        const writerCommand = [
          { pipe: ["oxlint -f json .", "holdline oxlint prune --from HEAD"], exit: "last" },
          "pnpm exec oxfmt oxlint-baseline.json",
        ] as const;
        const checkCommand = {
          pipe: ["node tools/report.mjs", "node tools/checker.mjs"],
          exit: "first-failure",
        } as const;
        const TREE = "0123456789abcdef0123456789abcdef01234567";
        const writer = (startedAt: string) => ({
          id: "prune-lint",
          command: writerCommand,
          exitCode: 0,
          changed: [],
          time: at(startedAt, 900),
          outcome: "accepted" as const,
          treeBefore: TREE,
          written: [],
        });
        const check = (startedAt: string, outcome: "pass" | "fail") => ({
          id: "check",
          command: checkCommand,
          exitCode: outcome === "pass" ? 0 : 1,
          changed: [],
          time: at(startedAt, 300),
          outcome,
        });
        const attemptRecord = (fields: Omit<GateAttribution, "phase" | "gateWrites">): string =>
          JSON.stringify(
            encodeGateAttributionFile(
              withSchemaUrl("gate-attribution", { phase: "phase-01", gateWrites: null, ...fields }),
            ),
          );
        const sha = await phaseRecord("run-before-gate-1786800000023", {
          "checks-attempt-01.log": "log one",
          "checks-attempt-01.attribution.json": attemptRecord({
            time: at("2026-11-23T10:04:11.020Z", 1300),
            beforeGate: [
              writer("2026-11-23T10:04:11.030Z"),
              check("2026-11-23T10:04:11.940Z", "fail"),
            ],
            steps: [],
            protectedPaths: null,
          }),
          "checks-attempt-02.log": "log two",
          "checks-attempt-02.attribution.json": attemptRecord({
            time: at("2026-11-23T10:12:00.000Z", 2700),
            beforeGate: [
              writer("2026-11-23T10:12:00.010Z"),
              check("2026-11-23T10:12:00.920Z", "pass"),
            ],
            steps: [
              {
                command: "pnpm test",
                surface: "local",
                result: "pass",
                time: at("2026-11-23T10:12:01.230Z", 1400),
              },
            ],
            protectedPaths: null,
          }),
        });

        const text = await records(["explain", sha]);
        expect(text.code).toBe(0);
        const writerLine =
          "    before-gate  prune-lint  accepted  oxlint -f json . | holdline oxlint prune --from HEAD; pnpm exec oxfmt oxlint-baseline.json";
        expect(gatesBlock(text.logs)).toEqual([
          "gates    committed after 2 attempt(s)   surfaces  local, structural",
          "  attempt 01   1.3 s",
          writerLine,
          "    before-gate  check       fail      node tools/report.mjs | node tools/checker.mjs",
          "  attempt 02   2.7 s",
          writerLine,
          "    before-gate  check       pass      node tools/report.mjs | node tools/checker.mjs",
          "    pnpm test          local        pass    1.4 s",
        ]);

        const json = await records(["explain", sha, "--json"]);
        expect(json.code).toBe(0);
        const value: unknown = JSON.parse(json.text);
        expect(value).toHaveProperty("gateAttempts", [
          expect.objectContaining({
            attempt: 1,
            beforeGate: [
              { id: "prune-lint", command: writerCommand, outcome: "accepted" },
              { id: "check", command: checkCommand, outcome: "fail" },
            ],
            steps: [],
          }),
          expect.objectContaining({
            attempt: 2,
            beforeGate: [
              { id: "prune-lint", command: writerCommand, outcome: "accepted" },
              { id: "check", command: checkCommand, outcome: "pass" },
            ],
          }),
        ]);
      });

      // ac-explain-unknown
      it("shows time unknown, not run and steps unknown, never a figure, and exits 0", async () => {
        const untimed = (result: "pass" | "skipped") =>
          JSON.stringify({
            $schema: schemaUrl("gate-attribution", "0.33.0"),
            phase: "phase-01",
            steps: [
              { command: "pnpm test", surface: "local", result: "pass" },
              { command: "node tools/acceptance.mjs", surface: "acceptance", result },
            ],
            protectedPaths: { result: "pass", changes: [] },
          });
        const sha = await phaseRecord("run-untimed-1786800000021", {
          "prompt.md": "p",
          "checks-attempt-01.log": "log one",
          "checks-attempt-01.attribution.json": untimed("skipped"),
          "checks-attempt-02.log": "log two",
          // attempt 02 has no step record; attempt 03's is not JSON.
          "checks-attempt-03.log": "log three",
          "checks-attempt-03.attribution.json": "{ not json",
          // The phase's own attribution is never read in place of a missing step record.
          "gate-attribution.json": untimed("pass"),
        });

        const text = await records(["explain", sha]);
        expect(text.code).toBe(0);
        expect(gatesBlock(text.logs)).toEqual([
          "gates    committed after 3 attempt(s)   surfaces  local, structural",
          "  attempt 01   time unknown",
          "    pnpm test                    local        pass    time unknown",
          "    node tools/acceptance.mjs    acceptance   skipped      not run",
          "    protected paths                           pass    time unknown",
          "  attempt 02   steps unknown",
          "  attempt 03   steps unknown",
        ]);
        expect(text.logs).toContain(`source   ${sha} (reachable)`);
        expect(text.logs).toContain("prompt   1 bytes   diff  absent   handoff  absent");

        const json = await records(["explain", sha, "--json"]);
        expect(json.code).toBe(0);
        const value: unknown = JSON.parse(json.text);
        expect(value).toHaveProperty("gateAttempts", [
          {
            attempt: 1,
            stepRecord: "read",
            time: { kind: "unknown" },
            beforeGate: [],
            steps: [
              { command: "pnpm test", surface: "local", result: "pass", time: { kind: "unknown" } },
              {
                command: "node tools/acceptance.mjs",
                surface: "acceptance",
                result: "skipped",
                time: { kind: "not-run" },
              },
            ],
            protectedPaths: { result: "pass", time: { kind: "unknown" } },
          },
          { attempt: 2, stepRecord: "absent" },
          { attempt: 3, stepRecord: "unreadable" },
        ]);
      });

      it("shows steps unknown for a step record that is not JSON, and exits 0", async () => {
        const sha = await phaseRecord("run-notjson-1786800000022", {
          "checks-attempt-01.log": "log one",
          "checks-attempt-01.attribution.json": "not json at all",
        });

        const text = await records(["explain", sha]);
        expect(text.code).toBe(0);
        expect(gatesBlock(text.logs)).toEqual([
          "gates    committed after 1 attempt(s)   surfaces  local, structural",
          "  attempt 01   steps unknown",
        ]);
      });
    });

    describe("the handoff line", () => {
      // Five deviations justified in three entries, docs/export.md left uncovered.
      const structuredHandoff = JSON.stringify(
        withSchemaUrl("phase-handoff", {
          delivered: ["The invoice export."],
          decisions: [],
          locations: [],
          mustKnow: [],
          deviations: [
            { kind: "renamed", path: "src/app/csv.ts", from: "src/legacy/csv.ts" },
            { kind: "deleted", path: "src/legacy/format.ts" },
            { kind: "unplanned-created", path: "tests/fixtures/invoices/a.csv" },
            { kind: "unplanned-created", path: "tests/fixtures/invoices/b.csv" },
            { kind: "missing-edit", path: "docs/export.md" },
          ],
          deviationJustifications: [
            {
              paths: ["tests/fixtures/invoices/a.csv", "tests/fixtures/invoices/b.csv"],
              why: "fixtures the plan named by folder",
            },
            { paths: ["src/app/csv.ts"], why: "moved from src/legacy/ so the export owns it" },
            { paths: ["src/legacy/format.ts"], why: "format.ts deleted with git rm" },
          ],
        }),
      );
      const findings = JSON.stringify(
        withSchemaUrl("handoff-findings", {
          phaseId: "phase-02",
          findings: [
            {
              kind: "uncovered",
              path: "docs/export.md",
              deviation: "missing-edit",
              message: "covered by no justification",
            },
          ],
        }),
      );

      async function handoffRecord(
        runId: string,
        stop: RunRecordManifest["stop"],
        files: Record<string, string>,
      ): Promise<string> {
        const sha = commitWithTrailers(repoDir, runId, "phase-02");
        await writeFullRecordCommit(
          repoDir,
          {
            runId,
            phaseId: "phase-02",
            shape: "skeleton",
            sourceSha: sha,
            model: "claude-sonnet-5",
            effort: "high",
            provider: "claude-code",
            userConfig: "loaded",
            gateProfile: "standard",
            finish: { id: null },
            outcome: "committed",
            usage: { available: false },
            verifiedSurfaces: ["local"],
            acceptance: null,
            mode: stop === null ? "headless" : "interactive",
            stop,
          },
          { "prompt.md": "p", ...files },
        );
        return sha;
      }

      async function handoffOf(sha: string): Promise<{ line: string; json: unknown }> {
        const text = await records(["explain", sha]);
        expect(text.code).toBe(0);
        const json = await records(["explain", sha, "--json"]);
        expect(json.code).toBe(0);
        const value: unknown = JSON.parse(json.text);
        return {
          line: text.logs.find((l) => l.startsWith("prompt   ")) ?? "",
          json: Predicate.hasProperty(value, "handoff") ? value.handoff : undefined,
        };
      }

      // ac-explain
      it("reports a structured handoff with its deviation, justification and gap counts", async () => {
        const sha = await handoffRecord("run-structured-1786800000030", null, {
          "phase-handoff.json": structuredHandoff,
          "phase-handoff.md": "## What was delivered\n\n- The invoice export.\n",
          "phase-handoff-findings.json": findings,
        });
        const { line, json } = await handoffOf(sha);
        expect(line).toBe(
          "prompt   1 bytes   diff  absent   handoff  structured · 5 deviations, 3 justifications, 1 gap",
        );
        expect(json).toEqual({ kind: "structured", deviations: 5, justifications: 3, gaps: 1 });
      });

      it("reports no gap for a structured handoff without a findings file", async () => {
        const sha = await handoffRecord("run-nogaps-1786800000031", null, {
          "phase-handoff.json": structuredHandoff,
          "phase-handoff.md": "## What was delivered\n\n- The invoice export.\n",
        });
        const { line, json } = await handoffOf(sha);
        expect(line).toContain("handoff  structured · 5 deviations, 3 justifications, 0 gaps");
        expect(json).toEqual({ kind: "structured", deviations: 5, justifications: 3, gaps: 0 });
      });

      // ac-explain
      it("reports a handoff an earlier release wrote as Markdown alone as legacy", async () => {
        const sha = await handoffRecord("run-legacy-1786800000032", null, {
          "phase-handoff.md": "## What was delivered\n\nThe invoice export.\n",
        });
        const { line, json } = await handoffOf(sha);
        expect(line).toBe("prompt   1 bytes   diff  absent   handoff  legacy");
        expect(json).toEqual({ kind: "legacy" });
      });

      it("reports a phase-handoff.json that does not decode as unreadable, never as legacy", async () => {
        const sha = await handoffRecord("run-unreadable-1786800000034", null, {
          "phase-handoff.json": JSON.stringify({ delivered: ["The invoice export."] }),
          "phase-handoff.md": "## What was delivered\n\nThe invoice export.\n",
        });
        const { line, json } = await handoffOf(sha);
        expect(line).toBe("prompt   1 bytes   diff  absent   handoff  unreadable");
        expect(json).toEqual({ kind: "unreadable" });
      });

      it("reports a declared stop's handoff as interactive", async () => {
        const sha = await handoffRecord(
          "run-interactive-1786800000033",
          {
            cause: "declared",
            outcome: "unchanged",
            closedBy: { name: "Ada Example", email: "ada@example.com" },
            sessions: [],
          },
          { "phase-handoff.md": "## What was reviewed\n\nThe export.\n" },
        );
        const { line, json } = await handoffOf(sha);
        expect(line).toBe("prompt   1 bytes   diff  absent   handoff  interactive");
        expect(json).toEqual({ kind: "interactive" });
      });

      it("reports a record without a handoff as absent, and null in --json", async () => {
        const sha = await handoffRecord("run-absent-1786800000034", null, {});
        const { line, json } = await handoffOf(sha);
        expect(line).toBe("prompt   1 bytes   diff  absent   handoff  absent");
        expect(json).toBeNull();
      });
    });

    describe("the origin line", () => {
      // A task from a task file naming four files, asked for by a machine.
      const doTask = JSON.stringify(
        withSchemaUrl("do-task", {
          title: "Export invoices as CSV",
          intent: "Add a CSV export to the billing page.",
          gateProfile: "standard",
          model: null,
          effort: null,
          plannedFilesToCreate: ["src/billing/csv.ts", "tests/billing/csv.test.ts"],
          plannedFilesToEdit: ["src/billing/page.ts"],
          optionalFilesToEdit: ["docs/billing.md"],
          commit: { subject: "feat(billing): export invoices as CSV", body: "The export." },
        }),
        null,
        2,
      );
      const doRequest = (requester: unknown): string =>
        JSON.stringify(
          withSchemaUrl("do-request", {
            input: "task-file",
            requester,
            model: "claude-sonnet-5",
            effort: "high",
            modelSource: "catalog",
            effortSource: "task",
            fixes: null,
            testFirst: null,
          }),
        );

      async function originRecord(runId: string, files: Record<string, string>): Promise<string> {
        const sha = commitWithTrailers(repoDir, runId, "phase-01");
        await writeFullRecordCommit(
          repoDir,
          {
            runId,
            phaseId: "phase-01",
            shape: "skeleton",
            sourceSha: sha,
            model: "claude-sonnet-5",
            effort: "high",
            provider: "claude-code",
            userConfig: "loaded",
            gateProfile: "standard",
            finish: { id: null },
            outcome: "committed",
            usage: { available: false },
            verifiedSurfaces: ["local"],
            acceptance: null,
            mode: "headless",
            stop: null,
          },
          { "prompt.md": "p", ...files },
        );
        return sha;
      }

      async function originOf(
        sha: string,
      ): Promise<{ lines: readonly string[]; origin: string | undefined; json: unknown }> {
        const text = await records(["explain", sha]);
        expect(text.code).toBe(0);
        const json = await records(["explain", sha, "--json"]);
        expect(json.code).toBe(0);
        const value: unknown = JSON.parse(json.text);
        return {
          lines: text.logs,
          origin: text.logs.find((l) => l.startsWith("origin ")),
          json: Predicate.hasProperty(value, "origin") ? value.origin : undefined,
        };
      }

      // ac-explain
      it("shows a do record's title, file count, input and requester, before the prompt line", async () => {
        const sha = await originRecord("run-do-1786800000040", {
          "do-task.json": doTask,
          "do-request.json": doRequest({ kind: "machine", grant: "orchestrator" }),
        });
        const { lines, origin, json } = await originOf(sha);
        expect(origin).toBe(
          'origin   phax do · "Export invoices as CSV" · 4 files · from a task file · by machine:orchestrator',
        );
        const at = lines.findIndex((l) => l.startsWith("origin "));
        expect(lines[at + 1]).toMatch(/^prompt {3}/);
        expect(json).toEqual({
          kind: "do",
          title: "Export invoices as CSV",
          files: 4,
          input: "task-file",
          requester: { kind: "machine", grant: "orchestrator" },
        });
      });

      it("names an operator who asked by name", async () => {
        const sha = await originRecord("run-do-operator-1786800000041", {
          "do-task.json": doTask,
          "do-request.json": doRequest({
            kind: "operator",
            name: "Ada Example",
            email: "ada@example.com",
          }),
        });
        const { origin } = await originOf(sha);
        expect(origin).toBe(
          'origin   phax do · "Export invoices as CSV" · 4 files · from a task file · by operator (Ada Example)',
        );
      });

      // ac-explain
      it("answers a plan's record as plan, with no origin line", async () => {
        const sha = await originRecord("run-plan-1786800000042", {});
        const { origin, json } = await originOf(sha);
        expect(origin).toBeUndefined();
        expect(json).toEqual({ kind: "plan" });
      });

      it("answers a do record whose do-request.json does not decode as unreadable, never as a plan's run", async () => {
        const sha = await originRecord("run-do-broken-1786800000043", {
          "do-task.json": doTask,
          "do-request.json": JSON.stringify(
            withSchemaUrl("do-request", { input: "task-file", requester: { kind: "robot" } }),
          ),
        });
        const { origin, json } = await originOf(sha);
        expect(origin).toBe("origin   unreadable");
        expect(json).toEqual({ kind: "unreadable" });
      });

      it("answers a record carrying do-task.json alone as unreadable", async () => {
        const sha = await originRecord("run-do-half-1786800000044", { "do-task.json": doTask });
        const { json } = await originOf(sha);
        expect(json).toEqual({ kind: "unreadable" });
      });
    });

    it("names a phase's oracle role, its counterpart and its last oracle-step result", async () => {
      const runId = "run-oracle-1786800000012";
      const base = {
        runId,
        shape: "skeleton" as const,
        model: "claude-sonnet-5",
        effort: "high" as const,
        provider: "claude-code" as const,
        userConfig: "loaded" as const,
        gateProfile: "standard" as const,
        finish: { id: null },
        outcome: "committed" as const,
        usage: { available: false as const },
        verifiedSurfaces: ["acceptance", "local"] as const,
        mode: "headless" as const,
        stop: null,
      };
      const authoredSha = commitWithTrailers(repoDir, runId, "phase-02");
      await writeFullRecordCommit(
        repoDir,
        {
          ...base,
          phaseId: "phase-02",
          sourceSha: authoredSha,
          verifiedSurfaces: [...base.verifiedSurfaces],
          acceptance: { role: "acceptance", passedBy: "phase-03" },
        },
        { "gate-attribution.json": attribution("phase-02", "pass") },
      );
      const dischargedSha = commitWithTrailers(repoDir, runId, "phase-03");
      await writeFullRecordCommit(
        repoDir,
        {
          ...base,
          phaseId: "phase-03",
          sourceSha: dischargedSha,
          verifiedSurfaces: ["local"],
          acceptance: { role: "passing", acceptancePhase: "phase-02" },
        },
        { "gate-attribution.json": attribution("phase-03", "skipped") },
      );
      const ordinarySha = commitWithTrailers(repoDir, runId, "phase-04");
      await writeFullRecordCommit(
        repoDir,
        {
          ...base,
          phaseId: "phase-04",
          sourceSha: ordinarySha,
          verifiedSurfaces: ["local"],
          acceptance: null,
        },
        {},
      );

      const authored = await records(["explain", authoredSha]);
      expect(authored.logs).toContain(
        "acceptance   acceptance phase, passed by phase-03 — node tools/acceptance.mjs: pass",
      );
      const discharged = await records(["explain", dischargedSha]);
      expect(discharged.logs).toContain(
        "acceptance   passes phase-02 — node tools/acceptance.mjs: skipped",
      );
      const ordinary = await records(["explain", ordinarySha]);
      expect(ordinary.text).not.toContain("acceptance   ");
    });

    it("explains the passing phase of a record written by 0.32.0 under the acceptance words", async () => {
      const runId = "run-old-1786800000013";
      const sha = commitWithTrailers(repoDir, runId, "phase-04");
      // Raw JSON in the frozen shapes of phase-record-manifest 0.30.0 and
      // gate-attribution 0.31.0, bypassing the current encoder.
      const manifest = {
        $schema: "https://docs.phax.run/schemas/phase-record-manifest/0.30.0.json",
        runId,
        phaseId: "phase-04",
        shape: "skeleton",
        sourceSha: sha,
        model: "claude-sonnet-5",
        effort: "high",
        provider: "claude-code",
        outcome: "committed",
        usage: { available: false },
        verifiedSurfaces: ["local", "oracle"],
        oracle: { role: "discharging", oraclePhase: "phase-03" },
        mode: "headless",
        stop: null,
      };
      const oldAttribution = {
        $schema: "https://docs.phax.run/schemas/gate-attribution/0.31.0.json",
        phase: "phase-04",
        steps: [
          { command: "pnpm test", surface: "local", result: "pass" },
          { command: "node tools/oracles.mjs", surface: "oracle", result: "pass" },
        ],
        protectedPaths: null,
      };
      await writeRecordDocumentCommit(
        repoDir,
        `${runId}/phase-04`,
        manifest,
        phaseRecordMessage(runId, "phase-04", "committed", "skeleton"),
        { "gate-attribution.json": JSON.stringify(oldAttribution) },
      );

      const explained = await records(["explain", sha]);
      expect(explained.logs).toContain(
        "acceptance   passes phase-03 — node tools/oracles.mjs: pass",
      );
      expect(explained.text).toContain("surfaces  acceptance, local");
      expect(explained.text).not.toMatch(/oracle(?!s\.mjs)/);
    });

    it("lists the acceptance request right after the attempt's request under --gates", () => {
      const artifacts = new Map<string, Uint8Array>([
        ["checks-attempt-01.acceptance-request.json", bytes("{}")],
        ["checks-attempt-01.report-02.json", bytes("{}")],
        ["checks-attempt-01.request.json", bytes("{}")],
        ["checks-attempt-01.log", bytes("one")],
      ]);
      expect(gateArtifactsInOrder(artifacts).map(([name]) => name)).toEqual([
        "checks-attempt-01.log",
        "checks-attempt-01.request.json",
        "checks-attempt-01.acceptance-request.json",
        "checks-attempt-01.report-02.json",
      ]);
    });

    it("still lists the oracle request of a record written by 0.32.0 or before", () => {
      const artifacts = new Map<string, Uint8Array>([
        ["checks-attempt-01.oracle-request.json", bytes("{}")],
        ["checks-attempt-01.report-02.json", bytes("{}")],
        ["checks-attempt-01.request.json", bytes("{}")],
        ["checks-attempt-01.log", bytes("one")],
      ]);
      expect(gateArtifactsInOrder(artifacts).map(([name]) => name)).toEqual([
        "checks-attempt-01.log",
        "checks-attempt-01.request.json",
        "checks-attempt-01.oracle-request.json",
        "checks-attempt-01.report-02.json",
      ]);
    });

    it("prints each attempt's gate reports after its log and request, as stored", async () => {
      const runId = "run-reports-1786800000014";
      const phaseId = "phase-01";
      const sha = commitWithTrailers(repoDir, runId, phaseId);
      const manifest: RunRecordManifest = {
        runId,
        phaseId,
        shape: "skeleton",
        sourceSha: sha,
        model: "claude-sonnet-5",
        effort: "high",
        provider: "claude-code",
        userConfig: "loaded",
        gateProfile: "standard",
        finish: { id: null },
        outcome: "committed",
        usage: { available: false },
        verifiedSurfaces: ["local"],
        acceptance: null,
        mode: "headless",
        stop: null,
      };
      // Made-up reports, pretty-printed with a trailing newline as a step
      // might print them; explain shows the stored bytes unchanged.
      const checked = `${JSON.stringify(
        {
          $schema: currentSchemaUrl("gate-report"),
          outcome: "checked",
          findings: [],
          review: [{ owner: "hw-maintainers", note: "whether the greeting reads well" }],
        },
        null,
        2,
      )}\n`;
      const refused = `${JSON.stringify(
        {
          $schema: currentSchemaUrl("gate-report"),
          outcome: "refused",
          reason: "the checks need hw-rules 2, and 1 is installed",
          remedy: "pnpm add -D hw-rules@2",
        },
        null,
        2,
      )}\n`;
      await writeFullRecordCommit(repoDir, manifest, {
        "checks-attempt-02.report-01.json": checked,
        "checks-attempt-02.log": "gate log two",
        "checks-attempt-01.report-01.json": refused,
        "checks-attempt-01.request.json": '{"attempt":1}',
        "checks-attempt-01.log": "gate log one",
      });

      const withGates = await records(["explain", sha, "--gates"]);
      expect(withGates.code).toBe(0);
      // The runner writes one stream: the gate artifacts are read from its text, each artifact
      // ending where the next header begins.
      const gateText = withGates.text.slice(
        withGates.text.indexOf("--- checks-attempt-01.log ---"),
      );
      expect(gateText).toBe(
        [
          "--- checks-attempt-01.log ---",
          "gate log one",
          "--- checks-attempt-01.request.json ---",
          '{"attempt":1}',
          "--- checks-attempt-01.report-01.json ---",
          refused,
          "--- checks-attempt-02.log ---",
          "gate log two",
          "--- checks-attempt-02.report-01.json ---",
          checked,
        ].join("\n"),
      );
    });

    it("lists and explains the record, prints its prompt, diff and gates, and leaves the extra file intact", async () => {
      const runId = "run-extra-1786800000010";
      const phaseId = "phase-01";
      const sha = commitWithTrailers(repoDir, runId, phaseId);
      const legacyNote = '{\n  "note": "made-up file from another release"\n}\n';
      const prompt = "# Recorded prompt\n\nDo the made-up thing.";
      const diff = ["diff --git a/y.ts b/y.ts", "--- a/y.ts", "+++ b/y.ts", "+new line"].join("\n");
      const manifest: RunRecordManifest = {
        runId,
        phaseId,
        shape: "skeleton",
        sourceSha: sha,
        model: "claude-sonnet-5",
        effort: "high",
        provider: "claude-code",
        userConfig: "loaded",
        gateProfile: "standard",
        finish: { id: null },
        outcome: "committed",
        usage: { available: false },
        verifiedSurfaces: ["local"],
        acceptance: null,
        mode: "headless",
        stop: null,
      };
      await writeFullRecordCommit(repoDir, manifest, {
        "prompt.md": prompt,
        "diff.patch": diff,
        "checks-attempt-01.log": "gate log one",
        "legacy-note.json": legacyNote,
      });
      const recordsTip = execGit(["rev-parse", RECORDS_BRANCH], repoDir).trim();

      const listed = await records(["list"]);
      expect(listed.code).toBe(0);
      expect(listed.errors).toEqual([]);
      expect(listed.text).toContain(`${runId}  ${phaseId}  skeleton  committed`);

      const plain = await records(["explain", sha]);
      expect(plain.code).toBe(0);
      expect(plain.errors).toEqual([]);
      expect(plain.text).toContain(`${phaseId} · claude-code (claude-sonnet-5, high)`);
      expect(plain.text).toContain("gates    committed after 1 attempt(s)   surfaces  local");
      expect(plain.text).toContain(`prompt   ${prompt.length} bytes   diff  1 files, +1 -0`);

      const withPrompt = await records(["explain", sha, "--prompt"]);
      expect(withPrompt.code).toBe(0);
      // The runner writes one stream, so a multi-line artifact is read from its text.
      expect(withPrompt.text).toContain(prompt);

      const withDiff = await records(["explain", sha, "--diff"]);
      expect(withDiff.code).toBe(0);
      expect(withDiff.text).toContain(diff);

      const withGates = await records(["explain", sha, "--gates"]);
      expect(withGates.code).toBe(0);
      expect(withGates.logs).toContain("--- checks-attempt-01.log ---");
      expect(withGates.logs).toContain("gate log one");

      // Reading never rewrites the record: the tip and the extra file are unchanged.
      expect(execGit(["rev-parse", RECORDS_BRANCH], repoDir).trim()).toBe(recordsTip);
      expect(
        execGit(["show", `${RECORDS_BRANCH}:${runId}/${phaseId}/legacy-note.json`], repoDir),
      ).toBe(legacyNote);
    });
  });

  it("reports a version-1 phase manifest as unsupported and leaves it out of the list", async () => {
    const runId = "run-v1-1786800000006";
    const phaseId = "phase-01";
    const sha = commitWithTrailers(repoDir, runId, phaseId);
    const { verifiedSurfaces: _surfaces, ...versionOne } = preSchemaPhaseManifest(
      runId,
      phaseId,
      sha,
    ) as Record<string, unknown>;
    await writeRecordDocumentCommit(
      repoDir,
      `${runId}/${phaseId}`,
      { ...versionOne, version: 1 },
      phaseRecordMessage(runId, phaseId, "committed", "skeleton"),
      {},
    );

    const outcome = await run(
      Effect.result(
        explainRecord({ sha, repoRoot: repoDir, records: IN_REPO_CONFIG, publishRemote: "origin" }),
      ),
    );
    if (Result.isSuccess(outcome)) throw new Error("expected a failure");
    expect(outcome.failure.message).toContain(`${runId}/${phaseId}/record.json`);
    expect(outcome.failure.message).toContain(
      "phase record manifest without $schema is not in the pre-schema shape — older than the first release that writes $schema, or damaged",
    );

    const listed = await run(
      listRecords({ records: IN_REPO_CONFIG, repoRoot: repoDir, publishRemote: "origin", runId }),
    );
    if (listed.kind !== "listed") throw new Error("expected listed");
    expect(listed.records).toEqual([]);
  });

  describe("authoring records", () => {
    let sessionFolder: string;

    beforeEach(() => {
      sessionFolder = mkdtempSync(join(tmpdir(), "phax-records-explain-session-"));
    });

    afterEach(() => {
      removeTempDir(sessionFolder);
    });

    // An artifact commit as `artifact new --headless` makes it: the draft plus
    // its sidecar, with the Artifact and Authoring-Id trailers.
    function commitArtifact(authoringId: string, artifact: string): string {
      writeFileSync(join(repoDir, artifact.replaceAll("/", "_")), `${authoringId}\n`);
      execGit(["add", "."], repoDir);
      execGit(
        [
          "commit",
          "-m",
          `docs(specs): draft ${authoringId}`,
          "-m",
          `Authored headless.\n\nArtifact: ${artifact}\nAuthoring-Id: ${authoringId}`,
        ],
        repoDir,
      );
      return execGit(["rev-parse", "HEAD"], repoDir).trim();
    }

    async function recordSession(
      authoringId: string,
      artifact: string,
      overrides: Partial<WriteAuthoringRecordInput> = {},
    ): Promise<void> {
      writeFileSync(join(sessionFolder, "brief.md"), "the brief\n");
      writeFileSync(join(sessionFolder, "prompt.md"), "p".repeat(64));
      writeFileSync(join(sessionFolder, "document.json"), '{"kind":"spec"}\n');
      writeFileSync(join(sessionFolder, "output.jsonl"), '{"type":"result"}\n');
      const fakeGitHub = makeFakeGitHub();
      await Effect.runPromise(
        Effect.provide(
          writeAuthoringRecord({
            repoRoot: repoDir,
            sessionFolder,
            authoringId,
            artifact,
            artifactKind: "spec",
            provider: "claude-code",
            model: "claude-opus-5-5",
            effort: "high",
            routing: directRouting(),
            doctrine: defaultDoctrine(),
            outcome: "committed",
            retry: "none",
            records: IN_REPO_CONFIG,
            publishRemote: "origin",
            ...overrides,
          }),
          Layer.mergeAll(NodeFileSystemLayer, NodeGitLayer, fakeGitHub.layer),
        ),
      );
    }

    it("resolves an authoring record through the artifact commit's Authoring-Id trailer", async () => {
      const artifact = "docs/specs/2609230835-plan-prune.md";
      const sha = commitArtifact("2609230835-plan-prune", artifact);
      await recordSession("2609230835-plan-prune", artifact, { sourceSha: sha });

      const outcome = await run(
        explainRecord({ sha, repoRoot: repoDir, records: IN_REPO_CONFIG, publishRemote: "origin" }),
      );

      expect(outcome.kind).toBe("found-authoring");
      if (outcome.kind !== "found-authoring") throw new Error("expected found-authoring");
      expect(outcome.record.authoringId).toBe("2609230835-plan-prune");
      expect(outcome.record.manifest.artifact).toBe(artifact);
      expect(outcome.record.manifest.outcome).toBe("committed");
      expect(outcome.record.manifest.sourceSha).toBe(sha);
      expect(outcome.record.sourceCommitReachable).toBe(true);
      expect(outcome.record.foundVia).toBe("local");
      expect(outcome.record.briefByteLength).toBe("the brief\n".length);
      expect(outcome.record.promptByteLength).toBe(64);
      expect(outcome.record.documentPresent).toBe(true);
      expect(outcome.record.artifacts.has("output.jsonl")).toBe(true);
    });

    it("--briefs on an authoring record says it carries no provider briefs", async () => {
      const artifact = "docs/specs/2609230835-plan-prune.md";
      const sha = commitArtifact("2609230835-plan-prune", artifact);
      await recordSession("2609230835-plan-prune", artifact, { sourceSha: sha });
      writeFileSync(
        join(repoDir, "phax.json"),
        JSON.stringify({
          $schema: currentSchemaUrl("phax-config"),
          name: "test",
          beforeGate: [],
          gateProfiles: {
            fast: {
              protectedPaths: [],
              beforeGate: [],
              steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
            },
          },
          records: { transcript: false, destination: { kind: "in-repo" }, autoPush: false },
        }),
      );
      const originalCwd = process.cwd();
      process.chdir(repoDir);
      try {
        const withBriefs = await records(["explain", sha, "--briefs"]);
        expect(withBriefs.code).toBe(0);
        expect(withBriefs.logs).toContain("(an authoring record carries no provider briefs)");
        // The authoring brief's size line stays: it is the person-written brief.
        expect(withBriefs.text).toContain(`brief    ${"the brief\n".length} bytes`);
        // The doctrine the session followed, on its own line and under --json.
        const sources = defaultDoctrine();
        expect(withBriefs.logs.filter((line) => line.startsWith("doctrine "))).toEqual([
          `doctrine default phax-spec-doctrine   ${sources[0]?.sha256}`,
        ]);
        const json = await records(["explain", sha, "--json"]);
        expect(JSON.parse(json.text)).toMatchObject({ kind: "authoring", doctrine: sources });
      } finally {
        process.chdir(originalCwd);
      }
    });

    it("explains an authoring manifest written before $schema", async () => {
      const authoringId = "2609230835-legacy";
      const artifact = "docs/specs/2609230835-legacy.md";
      const sha = commitArtifact(authoringId, artifact);
      await writeRecordDocumentCommit(
        repoDir,
        `authoring/${authoringId}`,
        {
          version: 1,
          kind: "authoring",
          authoringId,
          artifact,
          artifactKind: "spec",
          shape: "skeleton",
          sourceSha: sha,
          provider: "claude-code",
          model: "claude-opus-5-5",
          effort: "high",
          outcome: "committed",
          usage: { available: false },
        },
        [`records(authoring): committed`, "", `Authoring-Id: ${authoringId}`].join("\n"),
        { "brief.md": "the brief\n" },
      );

      const outcome = await run(
        explainRecord({ sha, repoRoot: repoDir, records: IN_REPO_CONFIG, publishRemote: "origin" }),
      );

      expect(outcome.kind).toBe("found-authoring");
      if (outcome.kind !== "found-authoring") throw new Error("expected found-authoring");
      expect(outcome.record.manifest).not.toHaveProperty("version");
      expect(outcome.record.manifest.artifact).toBe(artifact);
      expect(outcome.record.manifest.sourceSha).toBe(sha);
    });

    it("an id that is a prefix of a newer record's id still resolves its own record", async () => {
      const shortSha = commitArtifact("2609230835-plan", "docs/specs/2609230835-plan.md");
      await recordSession("2609230835-plan", "docs/specs/2609230835-plan.md", {
        sourceSha: shortSha,
      });
      const longSha = commitArtifact(
        "2609230835-plan-prune",
        "docs/specs/2609230835-plan-prune.md",
      );
      await recordSession("2609230835-plan-prune", "docs/specs/2609230835-plan-prune.md", {
        sourceSha: longSha,
      });

      const outcome = await run(
        explainRecord({
          sha: shortSha,
          repoRoot: repoDir,
          records: IN_REPO_CONFIG,
          publishRemote: "origin",
        }),
      );

      expect(outcome.kind).toBe("found-authoring");
      if (outcome.kind !== "found-authoring") throw new Error("expected found-authoring");
      expect(outcome.record.manifest.artifact).toBe("docs/specs/2609230835-plan.md");
    });

    it("an artifact commit without a record is not found under its authoring key", async () => {
      const sha = commitArtifact("2609230835-orphan", "docs/specs/2609230835-orphan.md");
      execGit(
        ["remote", "add", "origin", join(tmpdir(), "phax-records-explain-no-such-remote")],
        repoDir,
      );

      const outcome = await run(
        explainRecord({ sha, repoRoot: repoDir, records: IN_REPO_CONFIG, publishRemote: "origin" }),
      );

      expect(outcome).toMatchObject({ kind: "not-found", key: "authoring/2609230835-orphan" });
    });

    it("records list shows an authoring record beside phase records", async () => {
      const runId = "run-mixed-1786800000004";
      await writeFullRecordCommit(
        repoDir,
        {
          runId,
          phaseId: "phase-01",
          shape: "skeleton",
          model: "claude-sonnet-5",
          effort: "high",
          provider: "claude-code",
          userConfig: "loaded",
          gateProfile: "standard",
          finish: { id: null },
          outcome: "committed",
          usage: { available: false },
          verifiedSurfaces: ["local"],
          acceptance: null,
          mode: "headless",
          stop: null,
        },
        { "prompt.md": "p" },
      );
      await recordSession("2609230835-plan-prune", "docs/specs/2609230835-plan-prune.md", {
        outcome: "failed",
      });

      const all = await run(
        listRecords({ records: IN_REPO_CONFIG, repoRoot: repoDir, publishRemote: "origin" }),
      );

      if (all.kind !== "listed") throw new Error("expected listed");
      expect(all.records.map((r) => r.kind)).toEqual(["authoring", "phase"]);
      expect(all.records[0]).toMatchObject({
        kind: "authoring",
        authoringId: "2609230835-plan-prune",
        artifact: "docs/specs/2609230835-plan-prune.md",
        artifactKind: "spec",
        outcome: "failed",
        shape: "full",
      });

      // Filtering by run keeps only that run's phase records.
      const byRun = await run(
        listRecords({ records: IN_REPO_CONFIG, repoRoot: repoDir, publishRemote: "origin", runId }),
      );
      if (byRun.kind !== "listed") throw new Error("expected listed");
      expect(byRun.records.map((r) => r.kind)).toEqual(["phase"]);
    });
  });

  describe("decision records", () => {
    const DECISION_ID = "2610160930-log-rotation/01";
    const ARTIFACT = "docs/specs/2610160930-log-rotation.md";
    const SKILL_FINGERPRINT = "d".repeat(64);
    let decisionFolder: string;

    beforeEach(() => {
      decisionFolder = mkdtempSync(join(tmpdir(), "phax-records-explain-decision-"));
    });

    afterEach(() => {
      removeTempDir(decisionFolder);
    });

    // A decide commit as `artifact decide` makes it: the artifact, with the
    // Artifact, Decided-By and Decision-Id trailers.
    function commitDecision(decisionId: string): string {
      writeFileSync(join(repoDir, "decided.md"), `${decisionId}\n`);
      execGit(["add", "."], repoDir);
      execGit(
        [
          "commit",
          "-m",
          "docs(specs): decide log-rotation Q1, Q2",
          "-m",
          `Decided in an interactive session.\n\nArtifact: ${ARTIFACT}\nDecided-By: operator (Ada Lovelace)\nDecision-Id: ${decisionId}`,
        ],
        repoDir,
      );
      return execGit(["rev-parse", "HEAD"], repoDir).trim();
    }

    async function recordDecision(
      decisionId: string,
      overrides: Partial<Extract<WriteDecisionRecordInput, { mode: "interactive" }>> = {},
    ): Promise<void> {
      writeFileSync(join(decisionFolder, "prompt.md"), "the decide prompt\n");
      writeFileSync(join(decisionFolder, "document.json"), '{"kind":"spec"}\n');
      writeFileSync(join(decisionFolder, "body.diff"), "-old line\n+new line\n");
      writeFileSync(join(decisionFolder, "output.jsonl"), '{"type":"result"}\n');
      await Effect.runPromise(
        Effect.provide(
          writeDecisionRecord({
            mode: "interactive",
            repoRoot: repoDir,
            records: IN_REPO_CONFIG,
            publishRemote: "origin",
            folder: decisionFolder,
            decisionId,
            artifact: ARTIFACT,
            artifactKind: "spec",
            session: "new",
            doctrine: [
              {
                kind: "project",
                path: ".claude/skills/phax-decide-spec/SKILL.md",
                sha256: SKILL_FINGERPRINT,
              },
            ],
            questions: ["Q1", "Q2"],
            arbitrated: 2,
            departed: 1,
            sourceSha: execGit(["rev-parse", "HEAD"], repoDir).trim(),
            provider: "claude-code",
            model: "claude-opus-5-5",
            effort: "high",
            end: { outcome: "committed", commit: execGit(["rev-parse", "HEAD"], repoDir).trim() },
            retried: false,
            sessionIds: [],
            ...overrides,
          }),
          Layer.mergeAll(NodeFileSystemLayer, NodeGitLayer, makeFakeGitHub().layer),
        ),
      );
    }

    it("resolves a decision record through the decide commit's Decision-Id trailer", async () => {
      const sha = commitDecision(DECISION_ID);
      await recordDecision(DECISION_ID);

      const outcome = await run(
        explainRecord({ sha, repoRoot: repoDir, records: IN_REPO_CONFIG, publishRemote: "origin" }),
      );

      expect(outcome.kind).toBe("found-decision");
      if (outcome.kind !== "found-decision") throw new Error("expected found-decision");
      expect(outcome.record.decisionId).toBe(DECISION_ID);
      expect(outcome.record.manifest).toMatchObject({
        kind: "decision",
        artifact: ARTIFACT,
        questions: ["Q1", "Q2"],
        arbitrated: 2,
        departed: 1,
        outcome: "committed",
        commit: sha,
      });
      expect(outcome.record.files).toEqual([
        "body.diff",
        "document.json",
        "output.jsonl",
        "prompt.md",
      ]);
      expect(outcome.record.sourceCommitReachable).toBe(true);
    });

    it("picks the record naming the explained commit when two share a Decision-Id", async () => {
      // Two machines decided under the same `<stamp>-<slug>/<NN>`; the newer
      // record is the other machine's.
      const first = commitDecision(DECISION_ID);
      await recordDecision(DECISION_ID);
      writeFileSync(join(repoDir, "elsewhere.md"), "another machine's decide\n");
      const second = commitDecision(DECISION_ID);
      await recordDecision(DECISION_ID);
      writeFileSync(join(repoDir, "unrecorded.md"), "a decide with no record\n");
      const third = commitDecision(DECISION_ID);

      const explain = (sha: string) =>
        run(
          explainRecord({
            sha,
            repoRoot: repoDir,
            records: IN_REPO_CONFIG,
            publishRemote: "origin",
          }),
        );

      const firstOutcome = await explain(first);
      if (firstOutcome.kind !== "found-decision") throw new Error("expected found-decision");
      expect(firstOutcome.record.manifest).toMatchObject({ commit: first });
      const secondOutcome = await explain(second);
      if (secondOutcome.kind !== "found-decision") throw new Error("expected found-decision");
      expect(secondOutcome.record.manifest).toMatchObject({ commit: second });
      expect(await explain(third)).toMatchObject({ kind: "not-found", sourceSha: third });
    });

    it("resolves a decision record after its decide commit is rebased", async () => {
      const original = commitDecision(DECISION_ID);
      await recordDecision(DECISION_ID);
      // Simulate a rebase: the decide commit replayed onto another parent,
      // with the same trailers and a different sha; the original is gone from
      // the branch.
      execGit(["reset", "--hard", "HEAD~1"], repoDir);
      writeFileSync(join(repoDir, "upstream.md"), "a commit landed upstream\n");
      execGit(["add", "."], repoDir);
      execGit(["commit", "-m", "chore: upstream"], repoDir);
      const rebased = commitDecision(DECISION_ID);
      expect(rebased).not.toBe(original);

      const outcome = await run(
        explainRecord({
          sha: rebased,
          repoRoot: repoDir,
          records: IN_REPO_CONFIG,
          publishRemote: "origin",
        }),
      );

      expect(outcome.kind).toBe("found-decision");
      if (outcome.kind !== "found-decision") throw new Error("expected found-decision");
      expect(outcome.record.decisionId).toBe(DECISION_ID);
      expect(outcome.record.manifest).toMatchObject({ commit: original });
    });

    it("renders the decision's facts, and prints its body diff under --diff", async () => {
      const sha = commitDecision(DECISION_ID);
      await recordDecision(DECISION_ID);
      writeFileSync(
        join(repoDir, "phax.json"),
        JSON.stringify({
          $schema: currentSchemaUrl("phax-config"),
          name: "test",
          beforeGate: [],
          gateProfiles: {
            fast: {
              protectedPaths: [],
              beforeGate: [],
              steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
            },
          },
          records: { transcript: true, destination: { kind: "in-repo" }, autoPush: false },
        }),
      );
      const originalCwd = process.cwd();
      process.chdir(repoDir);
      try {
        const explained = await records(["explain", sha, "--diff"]);
        expect(explained.code).toBe(0);
        expect(explained.logs[0]).toBe(
          `decision ${DECISION_ID} · claude-code (claude-opus-5-5, high)`,
        );
        expect(explained.text).toContain(`outcome  committed   commit  ${sha}`);
        expect(explained.text).toContain("questions Q1, Q2   arbitrated: 2   departed: 1");
        expect(explained.text).toContain(
          `doctrine project .claude/skills/phax-decide-spec/SKILL.md   ${SKILL_FINGERPRINT}`,
        );
        expect(explained.text).toContain(
          `prompt   decision/${DECISION_ID}/prompt.md   document  decision/${DECISION_ID}/document.json`,
        );
        expect(explained.text).toContain("tokens unavailable");
        expect(explained.text).toContain("+new line");
      } finally {
        process.chdir(originalCwd);
      }
    });

    it("names each doctrine source on its own line, and as a member under --json", async () => {
      const sha = commitDecision(DECISION_ID);
      await recordDecision(DECISION_ID, {
        doctrine: [
          { kind: "default", name: "phax-decide-spec", sha256: "a".repeat(64) },
          {
            kind: "project",
            path: ".claude/skills/phax-decide-spec/SKILL.md",
            sha256: "b".repeat(64),
          },
          { kind: "file", path: "docs/doctrine/spec.md", sha256: "c".repeat(64) },
        ],
      });
      writeFileSync(
        join(repoDir, "phax.json"),
        JSON.stringify({
          $schema: currentSchemaUrl("phax-config"),
          name: "test",
          beforeGate: [],
          gateProfiles: {
            fast: {
              protectedPaths: [],
              beforeGate: [],
              steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
            },
          },
          records: { transcript: true, destination: { kind: "in-repo" }, autoPush: false },
        }),
      );
      const originalCwd = process.cwd();
      process.chdir(repoDir);
      try {
        const text = await records(["explain", sha]);
        expect(text.code).toBe(0);
        expect(text.logs.filter((line) => line.startsWith("doctrine "))).toEqual([
          `doctrine default phax-decide-spec   ${"a".repeat(64)}`,
          `doctrine project .claude/skills/phax-decide-spec/SKILL.md   ${"b".repeat(64)}`,
          `doctrine file docs/doctrine/spec.md   ${"c".repeat(64)}`,
        ]);
        expect(text.text).not.toContain("fingerprint");

        const json = await records(["explain", sha, "--json"]);
        expect(json.code).toBe(0);
        expect(JSON.parse(json.text)).toMatchObject({
          doctrine: [
            { kind: "default", name: "phax-decide-spec", sha256: "a".repeat(64) },
            {
              kind: "project",
              path: ".claude/skills/phax-decide-spec/SKILL.md",
              sha256: "b".repeat(64),
            },
            { kind: "file", path: "docs/doctrine/spec.md", sha256: "c".repeat(64) },
          ],
        });
      } finally {
        process.chdir(originalCwd);
      }
    });

    it("reports an authoring manifest under a decision key as malformed", async () => {
      const sha = commitDecision(DECISION_ID);
      await writeRecordDocumentCommit(
        repoDir,
        `decision/${DECISION_ID}`,
        {
          version: 1,
          kind: "authoring",
          authoringId: "2610160930-log-rotation",
          artifact: ARTIFACT,
          artifactKind: "spec",
          shape: "skeleton",
          provider: "claude-code",
          model: "claude-opus-5-5",
          effort: "high",
          outcome: "committed",
          usage: { available: false },
        },
        [`records(decision): committed`, "", `Decision-Id: ${DECISION_ID}`].join("\n"),
        {},
      );

      const outcome = await Effect.runPromise(
        Effect.result(
          explainRecord({
            sha,
            repoRoot: repoDir,
            records: IN_REPO_CONFIG,
            publishRemote: "origin",
          }).pipe(Effect.provide(LAYER)),
        ),
      );

      expect(Result.isFailure(outcome)).toBe(true);
      if (Result.isFailure(outcome)) {
        expect(outcome.failure.message).toContain("an authoring manifest under a decision key");
      }
    });

    it("records list shows a decision record by its id and artifact", async () => {
      await recordDecision(DECISION_ID, { end: { outcome: "declined", commit: null } });

      const all = await run(
        listRecords({ records: IN_REPO_CONFIG, repoRoot: repoDir, publishRemote: "origin" }),
      );

      if (all.kind !== "listed") throw new Error("expected listed");
      expect(all.records).toEqual([
        expect.objectContaining({
          kind: "decision",
          decisionId: DECISION_ID,
          artifact: ARTIFACT,
          artifactKind: "spec",
          outcome: "declined",
          shape: "full",
        }),
      ]);
    });
  });

  describe("revision records", () => {
    const REVISION_ID = "2611130900-log-rotation/01";
    const ARTIFACT = "docs/specs/2611130900-log-rotation.md";
    // An amendment whose own lines are shaped like trailers of other records.
    const AMENDMENT = [
      "Rotate daily, not weekly.",
      "",
      "Authoring-Id: 2601010000-other",
      "Run-Id: x",
      "Decision-Id: 2601010000-other/01",
    ].join("\n");
    let revisionFolder: string;

    beforeEach(() => {
      revisionFolder = mkdtempSync(join(tmpdir(), "phax-records-explain-revision-"));
    });

    afterEach(() => {
      removeTempDir(revisionFolder);
    });

    // A revise commit as `artifact revise` makes it, from the real message builder.
    function commitRevision(revisionId: string): string {
      const message = reviseCommitMessage({
        kind: "spec",
        slug: "log-rotation",
        path: ARTIFACT,
        amendment: AMENDMENT,
        model: "claude-opus-5-5",
        effort: "high",
        provider: "claude-code",
        requester: { kind: "operator", name: "Ada Lovelace" },
        revisionId,
      });
      writeFileSync(join(repoDir, "revised.md"), `${revisionId}\n`);
      execGit(["add", "."], repoDir);
      execGit(["commit", "-m", message.subject, "-m", message.body], repoDir);
      return execGit(["rev-parse", "HEAD"], repoDir).trim();
    }

    async function recordRevision(
      revisionId: string,
      end: RevisionRecordEnd,
      newQuestions: readonly string[] = ["Q3"],
    ): Promise<void> {
      writeFileSync(join(revisionFolder, "amendment.md"), `${AMENDMENT}\n`);
      writeFileSync(join(revisionFolder, "prompt.md"), "the revise prompt\n");
      writeFileSync(join(revisionFolder, "document.json"), '{"kind":"spec"}\n');
      writeFileSync(join(revisionFolder, "body.diff"), "-old line\n+new line\n");
      writeFileSync(join(revisionFolder, "output.jsonl"), '{"type":"result"}\n');
      await Effect.runPromise(
        Effect.provide(
          writeRevisionRecord({
            repoRoot: repoDir,
            records: IN_REPO_CONFIG,
            publishRemote: "origin",
            folder: revisionFolder,
            revisionId,
            artifact: ARTIFACT,
            artifactKind: "spec",
            session: "resumed-authoring",
            requester: { kind: "operator", name: "Ada Lovelace" },
            newQuestions,
            sourceSha: execGit(["rev-parse", "HEAD"], repoDir).trim(),
            provider: "claude-code",
            model: "claude-opus-5-5",
            requestedModel: "claude-opus-5-5",
            effort: "high",
            routing: directRouting(),
            doctrine: defaultDoctrine(),
            end,
            retried: false,
            turnSessionIds: [],
            sessionIds: [],
          }),
          Layer.mergeAll(NodeFileSystemLayer, NodeGitLayer, makeFakeGitHub().layer),
        ),
      );
    }

    const explain = (sha: string) =>
      run(
        explainRecord({ sha, repoRoot: repoDir, records: IN_REPO_CONFIG, publishRemote: "origin" }),
      );

    it("resolves a revise commit to its revision record even when its amendment holds trailer-shaped lines", async () => {
      const sha = commitRevision(REVISION_ID);
      await recordRevision(REVISION_ID, { outcome: "committed", commit: sha });

      const outcome = await explain(sha);

      expect(outcome.kind).toBe("found-revision");
      if (outcome.kind !== "found-revision") throw new Error("expected found-revision");
      expect(outcome.record.revisionId).toBe(REVISION_ID);
      expect(outcome.record.manifest).toMatchObject({
        kind: "revision",
        artifact: ARTIFACT,
        session: "resumed-authoring",
        newQuestions: ["Q3"],
        outcome: "committed",
        commit: sha,
      });
      const entries = execGit(
        ["ls-tree", "-r", "--name-only", "refs/heads/phax/records/v1"],
        repoDir,
      );
      expect(entries).toContain(`revision/${REVISION_ID}/record.json`);
      const manifestText = execGit(
        ["show", `${outcome.record.recordCommitSha}:revision/${REVISION_ID}/record.json`],
        repoDir,
      );
      expect(JSON.parse(manifestText)).toMatchObject({
        $schema: expect.stringContaining("revision-record-manifest") as unknown,
      });
      expect(JSON.parse(manifestText).$schema).toBe(currentSchemaUrl("revision-record-manifest"));
      expect(outcome.record.files).toEqual([
        "amendment.md",
        "body.diff",
        "document.json",
        "output.jsonl",
        "prompt.md",
      ]);
      expect(outcome.record.sourceCommitReachable).toBe(true);
    });

    it("names the doctrine the writer followed, as a line and under --json", async () => {
      const sha = commitRevision(REVISION_ID);
      await recordRevision(REVISION_ID, { outcome: "committed", commit: sha });
      writeFileSync(
        join(repoDir, "phax.json"),
        JSON.stringify({
          $schema: currentSchemaUrl("phax-config"),
          name: "test",
          beforeGate: [],
          gateProfiles: {
            fast: {
              protectedPaths: [],
              beforeGate: [],
              steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
            },
          },
          records: { transcript: true, destination: { kind: "in-repo" }, autoPush: false },
        }),
      );
      const sources = defaultDoctrine();
      const originalCwd = process.cwd();
      process.chdir(repoDir);
      try {
        const text = await records(["explain", sha]);
        expect(text.logs.filter((line) => line.startsWith("doctrine "))).toEqual([
          `doctrine default phax-spec-doctrine   ${sources[0]?.sha256}`,
        ]);
        const json = await records(["explain", sha, "--json"]);
        expect(JSON.parse(json.text)).toMatchObject({ kind: "revision", doctrine: sources });
      } finally {
        process.chdir(originalCwd);
      }
    });

    it("names revision/<id> when a revise commit has no record", async () => {
      const sha = commitRevision(REVISION_ID);

      expect(await explain(sha)).toMatchObject({
        kind: "not-found",
        key: `revision/${REVISION_ID}`,
        sourceSha: sha,
      });
    });

    it("names revision/<id> when the only record under its Revision-Id is a failed revision's", async () => {
      const sha = commitRevision(REVISION_ID);
      // Another session under the same id that committed nothing: never this commit's record.
      await recordRevision(
        REVISION_ID,
        {
          outcome: "failed",
          commit: null,
          failure: "answer-refused",
        },
        [],
      );

      expect(await explain(sha)).toMatchObject({
        kind: "not-found",
        key: `revision/${REVISION_ID}`,
        sourceSha: sha,
      });
    });

    it("still resolves an authoring commit and a decision commit as before", async () => {
      writeFileSync(join(repoDir, "authored.md"), "x\n");
      execGit(["add", "."], repoDir);
      execGit(
        [
          "commit",
          "-m",
          "docs(specs): author",
          "-m",
          "Authored.\n\nAuthoring-Id: 2611130900-log-rotation",
        ],
        repoDir,
      );
      const authored = execGit(["rev-parse", "HEAD"], repoDir).trim();
      expect(await explain(authored)).toMatchObject({
        kind: "not-found",
        key: "authoring/2611130900-log-rotation",
      });

      writeFileSync(join(repoDir, "decided.md"), "x\n");
      execGit(["add", "."], repoDir);
      execGit(
        [
          "commit",
          "-m",
          "docs(specs): decide",
          "-m",
          "Decided.\n\nDecision-Id: 2611130900-log-rotation/01",
        ],
        repoDir,
      );
      const decided = execGit(["rev-parse", "HEAD"], repoDir).trim();
      expect(await explain(decided)).toMatchObject({
        kind: "not-found",
        key: "decision/2611130900-log-rotation/01",
      });
    });
  });

  describe("review records", () => {
    const RUN_ID = "run-review-1786800000020";
    const OTHER_RUN_ID = "run-other-1786800000021";
    let runFolder: string;
    let originalCwd: string;

    beforeEach(() => {
      originalCwd = process.cwd();
      runFolder = mkdtempSync(join(tmpdir(), "phax-records-explain-review-"));
      writeFileSync(
        join(repoDir, "phax.json"),
        JSON.stringify({
          $schema: currentSchemaUrl("phax-config"),
          name: "test",
          beforeGate: [],
          gateProfiles: {
            fast: {
              protectedPaths: [],
              beforeGate: [],
              steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
            },
          },
          records: { transcript: false, destination: { kind: "in-repo" }, autoPush: false },
        }),
      );
      process.chdir(repoDir);
    });

    afterEach(() => {
      process.chdir(originalCwd);
      removeTempDir(runFolder);
      vi.restoreAllMocks();
    });

    async function recordReview(runId: string): Promise<string> {
      writeFileSync(join(runFolder, "compliance-review.json"), `{"run":"${runId}"}\n`);
      const status = await Effect.runPromise(
        Effect.provide(
          writeReviewRecord({
            repoRoot: repoDir,
            records: { ...IN_REPO_CONFIG, transcript: false },
            publishRemote: "origin",
            runId,
            runPath: runFolder,
            review: "compliance-review",
            routing: directRouting(),
          }),
          Layer.mergeAll(NodeFileSystemLayer, NodeGitLayer, makeFakeGitHub().layer),
        ),
      );
      if (status.kind !== "written") throw new Error(`expected written, got ${status.kind}`);
      return status.commitSha;
    }

    async function recordPhase(runId: string): Promise<string> {
      const sourceSha = commitWithTrailers(repoDir, runId, "phase-01");
      await writeFullRecordCommit(
        repoDir,
        {
          runId,
          phaseId: "phase-01",
          shape: "skeleton",
          sourceSha,
          model: "claude-sonnet-5",
          effort: "high",
          provider: "claude-code",
          userConfig: "loaded",
          gateProfile: "standard",
          finish: { id: null },
          outcome: "committed",
          usage: { available: false },
          verifiedSurfaces: ["local"],
          acceptance: null,
          mode: "headless",
          stop: null,
        },
        { "prompt.md": "# prompt" },
      );
      return sourceSha;
    }

    it("records list shows the entry under its run, with and without --run", async () => {
      await recordPhase(RUN_ID);
      const reviewSha = await recordReview(RUN_ID);
      await recordReview(OTHER_RUN_ID);

      const all = await run(
        listRecords({ records: IN_REPO_CONFIG, repoRoot: repoDir, publishRemote: "origin" }),
      );
      if (all.kind !== "listed") throw new Error("expected listed");
      expect(all.records).toContainEqual({
        kind: "review",
        runId: RUN_ID,
        review: "compliance-review",
        recordCommitSha: reviewSha,
        file: "compliance-review.json",
      });
      expect(all.records.filter((entry) => entry.kind === "review")).toHaveLength(2);

      const scoped = await run(
        listRecords({
          records: IN_REPO_CONFIG,
          repoRoot: repoDir,
          publishRemote: "origin",
          runId: RUN_ID,
        }),
      );
      if (scoped.kind !== "listed") throw new Error("expected listed");
      expect(scoped.records.map((entry) => entry.kind).toSorted()).toEqual(["phase", "review"]);
      expect(
        scoped.records.every((entry) => entry.kind !== "review" || entry.runId === RUN_ID),
      ).toBe(true);

      const cli = await records(["list", "--run", RUN_ID]);
      expect(cli.code).toBe(0);
      expect(cli.errors).toEqual([]);
      expect(cli.logs).toContain(
        `${RUN_ID}  compliance-review  -  -  ${reviewSha.slice(0, 8)}  compliance-review.json`,
      );
      expect(cli.text).toContain(`${RUN_ID}  phase-01  skeleton  committed`);
      expect(cli.text).not.toContain(OTHER_RUN_ID);
    });

    it("records status lists the entry as pending under its run", async () => {
      await recordPhase(RUN_ID);
      await recordReview(RUN_ID);

      const status = await run(
        computeRecordsPending({
          records: IN_REPO_CONFIG,
          repoRoot: repoDir,
          publishRemote: "origin",
        }),
      );

      expect(status.pending).toContainEqual({ runId: RUN_ID, phaseId: "compliance-review" });
      expect(status.pending).toContainEqual({ runId: RUN_ID, phaseId: "phase-01" });
    });

    it("records explain of a phase commit still finds the phase record beside a review entry", async () => {
      const sourceSha = await recordPhase(RUN_ID);
      await recordReview(RUN_ID);

      const outcome = await run(
        explainRecord({
          sha: sourceSha,
          repoRoot: repoDir,
          records: IN_REPO_CONFIG,
          publishRemote: "origin",
        }),
      );

      expect(outcome.kind).toBe("found");
      if (outcome.kind !== "found") throw new Error("expected found");
      expect(outcome.record.phaseId).toBe("phase-01");
      expect(outcome.record.manifest.shape).toBe("skeleton");
    });

    it("records explain points at a review entry's own commit instead of refusing it", async () => {
      const reviewSha = await recordReview(RUN_ID);

      const outcome = await run(
        explainRecord({
          sha: reviewSha.slice(0, 8),
          repoRoot: repoDir,
          records: IN_REPO_CONFIG,
          publishRemote: "origin",
        }),
      );
      expect(outcome).toEqual({
        kind: "review-entry",
        resolvedSha: reviewSha,
        runId: RUN_ID,
        review: "compliance-review",
        path: `${RUN_ID}/compliance-review/compliance-review.json`,
      });

      const cli = await records(["explain", reviewSha.slice(0, 8)]);
      expect(cli.code).toBe(0);
      expect(cli.errors).toEqual([]);
      expect(cli.text).toContain(`the compliance-review entry of run ${RUN_ID}`);
      expect(cli.text).toContain(
        `git show ${reviewSha.slice(0, 8)}:${RUN_ID}/compliance-review/compliance-review.json`,
      );
    });

    it("records explain refuses a review manifest found under a phase key", async () => {
      const sourceSha = commitWithTrailers(repoDir, RUN_ID, "phase-01");
      await writeRecordDocumentCommit(
        repoDir,
        `${RUN_ID}/phase-01`,
        {
          $schema: currentSchemaUrl("review-record-manifest"),
          kind: "review",
          runId: RUN_ID,
          review: "compliance-review",
          routing: directRouting(),
        },
        phaseRecordMessage(RUN_ID, "phase-01", "committed", "skeleton"),
        {},
      );

      const outcome = await Effect.runPromise(
        Effect.result(
          Effect.provide(
            explainRecord({
              sha: sourceSha,
              repoRoot: repoDir,
              records: IN_REPO_CONFIG,
              publishRemote: "origin",
            }),
            LAYER,
          ),
        ),
      );

      expect(Result.isFailure(outcome)).toBe(true);
      if (Result.isFailure(outcome)) {
        expect(outcome.failure.message).toContain("a review manifest under a phase key");
      }
    });
  });
});
