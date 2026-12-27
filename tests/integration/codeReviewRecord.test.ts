import { unfilteredRouting } from "../../src/domain/routing/resolve.js";
// The headless code review keeps its code-review.json as a review entry on
// phax/records/v1 (spec headless-code-review §5.23): one commit under the run's
// `code-review` key beside the phase records, replaced by a later review with
// the first still in the branch's history, and nothing at all with records off.
// Real git in a temporary repository; nothing reaches GitHub or a provider.
import { Effect, Layer, Result } from "effect";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { defaultReviewDoctrine, reviewInstructions } from "../helpers/doctrineRecord.js";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RECORDS_BRANCH_NAME } from "../../src/app/recordPlumbing.js";
import { reviewCodeAndRecord } from "../../src/app/reviewCode.js";
import { reviewEntryNotice, reviewEntryWarnings } from "../../src/app/reviewEntry.js";
import { writeReviewRecord } from "../../src/app/writeReviewRecord.js";
import type { BranchName, ClaudeSessionId } from "../../src/domain/branded.js";
import type { RoutingResolution } from "../../src/domain/routing/types.js";
import type { RunReviewInfo } from "../../src/domain/runReviewInfo.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import { currentSchemaUrl, readRecordManifestFile } from "../../src/schemas/persisted.js";
import type { ResolvedRecordsConfig } from "../../src/schemas/recordsConfig.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import type { ResolvedSecurityConfig } from "../../src/schemas/securityConfig.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { resolvedModel, withProviderEnabled } from "../helpers/resolution.js";
import { directRouting } from "../helpers/routingRecord.js";
import { phaseStatus } from "../helpers/phaseStatusFixture.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

const ML4 = "mistral-large-4-0";
const RUN_ID = "2610270900-by-hand";
/** The skill the review is handed as the bundled one, and so the doctrine its record names. */
const BUNDLED_REVIEW_SKILL = "# phax review\n";
const KEY = `${RUN_ID}/code-review`;

const RECORDS: ResolvedRecordsConfig = {
  enabled: true,
  transcript: false,
  destination: { kind: "in-repo" },
  autoPush: false,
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

function answerOf(messages: readonly string[]): string {
  return JSON.stringify({
    $schema: schemaUrl("code-review-answer", CURRENT_STAMPS["code-review-answer"]),
    findings: messages.map((message) => ({
      severity: "concern",
      file: "src/example.ts",
      line: 7,
      message,
      lens: "core",
      escape: "omission",
      criterion: null,
      suggestion: "Cover it with a test.",
    })),
  });
}

function runGit(args: readonly string[], cwd: string): string {
  return boundedOutput("git", [...args], { cwd, boundMs: GIT_BOUND_MS });
}

describe("code review entry (real git)", () => {
  let restoreGit: () => void;
  let repoDir: string;
  let runPath: string;
  let worktreePath: string;
  const fakeGitHub = makeFakeGitHub();

  beforeEach(async () => {
    restoreGit = isolateGit();
    fakeGitHub.impl.setVisibility("private");
    repoDir = mkdtempSync(join(tmpdir(), "phax-code-review-repo-"));
    initTestRepo(repoDir, { identity: { name: "phax test", email: "test@phax.test" } });
    await writeFile(join(repoDir, "README.md"), "# test\n");
    runGit(["add", "."], repoDir);
    runGit(["commit", "-m", "chore: initial commit"], repoDir);

    runPath = mkdtempSync(join(tmpdir(), "phax-code-review-run-"));
    // The review snapshots its worktree before and after the session.
    worktreePath = mkdtempSync(join(tmpdir(), "phax-code-review-wt-"));
    runGit(["worktree", "add", "-b", "phax/by-hand", worktreePath], repoDir);
  });

  afterEach(() => {
    for (const dir of [repoDir, runPath, worktreePath]) removeTempDir(dir);
    restoreGit();
  });

  /** The run's info; with a `base`, its first phase was cut from that commit. */
  function info(base: string | null = null): RunReviewInfo {
    return {
      namespace: "test-project",
      shortName: "by-hand",
      runId: RUN_ID,
      runState: "review_open",
      branch: "feature/by-hand",
      runTitle: "By Hand",
      finalPhaseBranch: "feature/by-hand--phase-01" as BranchName,
      stateRoot: "/unused",
      runPath,
      finalPhaseId: "phase-01",
      finalPhaseTitle: "Phase One",
      worktreePath,
      claudeSessionId: undefined,
      gateProfileId: "full",
      phaseStatuses:
        base === null
          ? []
          : [
              phaseStatus({
                phaseId: "phase-01",
                phaseIndex: 0,
                state: "review_open",
                model: "example-model",
                effort: "medium",
                createdAt: "2026-10-27T12:00:00.000Z",
                updatedAt: "2026-10-27T12:00:00.000Z",
                branchName: "feature/by-hand--phase-01",
                base,
                worktreePath,
              }),
            ],
      planPhases: [{ id: "phase-01", title: "Phase One" }],
      updatedAt: "2026-10-27T12:00:00.000Z",
      stoppedReason: undefined,
      lastError: undefined,
    };
  }

  function review(message: string, records: ResolvedRecordsConfig = RECORDS) {
    return reviewAnswering([message], records);
  }

  function reviewAnswering(
    messages: readonly string[],
    records: ResolvedRecordsConfig = RECORDS,
    warnings: string[] = [],
    ranOn: RoutingResolution = resolution,
    base: string | null = null,
  ) {
    const backend = makeFakeBackend();
    backend.impl.addRunResponse({
      sessionId: `session-${messages.join("-")}` as ClaudeSessionId,
      outputPath: "",
      finalText: answerOf(messages),
    });
    const layers = Layer.mergeAll(
      backend.layer,
      NodeFileSystemLayer,
      NodeGitLayer,
      NoopSystemTelemetryLayer,
      fakeGitHub.layer,
    );
    return Effect.runPromise(
      reviewCodeAndRecord(
        info(base),
        { enabled: false, model: ranOn.requested.model, effort: "high" },
        ranOn,
        security,
        { kind: "project", records, repoRoot: repoDir, publishRemote: "origin", push: null },
        {
          reviewInstructions: reviewInstructions(BUNDLED_REVIEW_SKILL),
          nowIso: "2026-10-27T12:30:00.000Z",
          output: { log() {}, warn: (m: string) => void warnings.push(m), error() {} },
        },
      ).pipe(Effect.provide(layers)),
    );
  }

  async function idsOfRunFile(): Promise<readonly string[]> {
    const file = JSON.parse(await readFile(join(runPath, "code-review.json"), "utf8")) as {
      findings: ReadonlyArray<{ id: string }>;
    };
    return file.findings.map((f) => f.id);
  }

  // AC-rereview-continues (numbering): an empty review between two does not
  // restart the numbering, though the run folder held it when the third began.
  it("continues the numbering across a review with no finding", async () => {
    await reviewAnswering(["one", "two", "three"]);
    await reviewAnswering([]);
    expect(await idsOfRunFile()).toEqual([]);
    await reviewAnswering(["four", "five"]);
    expect(await idsOfRunFile()).toEqual(["F4", "F5"]);
  });

  it("numbers after an older, id-less review held on the records branch", async () => {
    const older = {
      $schema: schemaUrl("code-review", "0.32.0"),
      findings: [1, 2, 3].map((n) => ({
        severity: "concern",
        file: "src/example.ts",
        line: n,
        message: `older ${n}`,
        lens: "core",
        escape: "omission",
        criterion: null,
        suggestion: "Cover it with a test.",
      })),
    };
    const olderRun = mkdtempSync(join(tmpdir(), "phax-code-review-older-"));
    try {
      await writeFile(join(olderRun, "code-review.json"), JSON.stringify(older));
      await Effect.runPromise(
        writeReviewRecord({
          repoRoot: repoDir,
          records: RECORDS,
          publishRemote: "origin",
          runId: RUN_ID,
          runPath: olderRun,
          review: "code-review",
          routing: directRouting(),
          doctrine: defaultReviewDoctrine(),
        }).pipe(
          Effect.provide(Layer.mergeAll(NodeFileSystemLayer, NodeGitLayer, fakeGitHub.layer)),
        ),
      );
    } finally {
      removeTempDir(olderRun);
    }
    await reviewAnswering(["next"]);
    expect(await idsOfRunFile()).toEqual(["F4"]);
  });

  it("with records off, numbers after the run folder's file and warns nothing about records", async () => {
    const off = { ...RECORDS, enabled: false };
    const warnings: string[] = [];
    await reviewAnswering(["one", "two"], off, warnings);
    await reviewAnswering(["three"], off, warnings);
    expect(await idsOfRunFile()).toEqual(["F3"]);
    expect(warnings).toEqual([]);
  });

  it("commits the run's code-review.json byte for byte under the run's code-review key", async () => {
    const outcome = await review("first");
    expect(outcome.review.kind).toBe("accepted");
    expect(outcome.record.kind).toBe("written");
    expect(outcome.push.kind).toBe("left-to-publish");

    const runFile = await readFile(join(runPath, "code-review.json"), "utf8");
    expect(runGit(["show", `${RECORDS_BRANCH_NAME}:${KEY}/code-review.json`], repoDir)).toBe(
      runFile,
    );
    const manifest = JSON.parse(
      runGit(["show", `${RECORDS_BRANCH_NAME}:${KEY}/record.json`], repoDir),
    ) as { review?: string };
    expect(manifest.review).toBe("code-review");
    expect(reviewEntryNotice(outcome)).toMatch(new RegExp(`^Recorded: ${KEY} \\(`));
    expect(reviewEntryWarnings(outcome, "code-review", "phax review-code by-hand")).toEqual([]);
  });

  // AC-ids-assigned: phax gives each finding its F<n> id when it persists the
  // review, the session never writes one, and the numbering continues.
  it("gives the findings F1, F2, F3 in answer order, the record holds the same bytes, and a second review continues at F4", async () => {
    const first = await reviewAnswering(["one", "two", "three"]);
    expect(first.review.kind).toBe("accepted");
    expect(first.record.kind).toBe("written");

    const firstText = await readFile(join(runPath, "code-review.json"), "utf8");
    const firstFile = JSON.parse(firstText) as {
      $schema: string;
      findings: ReadonlyArray<{ id: string; message: string }>;
    };
    expect(firstFile.$schema).toBe(currentSchemaUrl("code-review"));
    expect(firstFile.findings.map((f) => [f.id, f.message])).toEqual([
      ["F1", "one"],
      ["F2", "two"],
      ["F3", "three"],
    ]);
    expect(Object.keys(firstFile.findings[0] ?? {})[0]).toBe("id");
    expect(runGit(["show", `${RECORDS_BRANCH_NAME}:${KEY}/code-review.json`], repoDir)).toBe(
      firstText,
    );

    const second = await reviewAnswering(["four", "five"]);
    expect(second.review.kind).toBe("accepted");
    const secondFile = JSON.parse(await readFile(join(runPath, "code-review.json"), "utf8")) as {
      findings: ReadonlyArray<{ id: string; message: string }>;
    };
    expect(secondFile.findings.map((f) => [f.id, f.message])).toEqual([
      ["F4", "four"],
      ["F5", "five"],
    ]);
  });

  it("numbers after the ids a file written before ids would lift to, and warns of an unreadable file", async () => {
    const warnings: string[] = [];
    const output = { log() {}, warn: (m: string) => void warnings.push(m), error() {} };
    const older = {
      $schema: schemaUrl("code-review", "0.32.0"),
      findings: [1, 2].map((n) => ({
        severity: "concern",
        file: "src/example.ts",
        line: n,
        message: `older ${n}`,
        lens: "core",
        escape: "omission",
        criterion: null,
        suggestion: "Cover it with a test.",
      })),
    };
    await writeFile(join(runPath, "code-review.json"), JSON.stringify(older));
    await reviewAnswering(["next"]);
    const lifted = JSON.parse(await readFile(join(runPath, "code-review.json"), "utf8")) as {
      findings: ReadonlyArray<{ id: string }>;
    };
    expect(lifted.findings.map((f) => f.id)).toEqual(["F3"]);

    await writeFile(join(runPath, "code-review.json"), "{ not json");
    const backend = makeFakeBackend();
    backend.impl.addRunResponse({
      sessionId: "session-damaged" as ClaudeSessionId,
      outputPath: "",
      finalText: answerOf(["after damage"]),
    });
    const outcome = await Effect.runPromise(
      reviewCodeAndRecord(
        info(),
        { enabled: false, model: "claude-opus-5-5", effort: "high" },
        resolution,
        security,
        {
          kind: "project",
          records: RECORDS,
          repoRoot: repoDir,
          publishRemote: "origin",
          push: null,
        },
        {
          reviewInstructions: reviewInstructions("# phax review\n"),
          nowIso: "2026-10-27T12:30:00.000Z",
          output,
        },
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            backend.layer,
            NodeFileSystemLayer,
            NodeGitLayer,
            NoopSystemTelemetryLayer,
            fakeGitHub.layer,
          ),
        ),
      ),
    );
    expect(outcome.review.kind).toBe("accepted");
    expect(warnings.some((w) => w.includes("code-review.json"))).toBe(true);
    const restarted = JSON.parse(await readFile(join(runPath, "code-review.json"), "utf8")) as {
      findings: ReadonlyArray<{ id: string }>;
    };
    // The damaged run folder file is skipped; the readable review recorded
    // before it (F3) still sets the numbering.
    expect(restarted.findings.map((f) => f.id)).toEqual(["F4"]);
  });

  it("replaces the entry on a second review and keeps the first in the branch's history", async () => {
    await review("first");
    await review("second");

    const commits = runGit(["rev-list", "--reverse", RECORDS_BRANCH_NAME], repoDir)
      .trim()
      .split("\n");
    expect(commits).toHaveLength(2);
    const messageAt = (commit: string): string =>
      (
        JSON.parse(runGit(["show", `${commit}:${KEY}/code-review.json`], repoDir)) as {
          findings: ReadonlyArray<{ message: string }>;
        }
      ).findings[0]?.message ?? "";
    expect(messageAt(commits[0] ?? "")).toBe("first");
    expect(messageAt(commits[1] ?? "")).toBe("second");
    expect(JSON.parse(await readFile(join(runPath, "code-review.json"), "utf8")).findings).toEqual([
      expect.objectContaining({ message: "second" }),
    ]);
  });

  /** The review entry's record.json on the records branch, read as phax reads it. */
  function recordedManifest(): unknown {
    const text = runGit(["show", `${RECORDS_BRANCH_NAME}:${KEY}/record.json`], repoDir);
    const read = readRecordManifestFile(`${KEY}/record.json`, JSON.parse(text));
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    return read.success;
  }

  it("names the routing the review ran on: a direct route records the model asked for and the one selected", async () => {
    const outcome = await review("direct");
    expect(outcome.record.kind).toBe("written");
    expect(recordedManifest()).toEqual({
      kind: "review",
      runId: RUN_ID,
      review: "code-review",
      doctrine: defaultReviewDoctrine(BUNDLED_REVIEW_SKILL),
      routing: {
        requested: { model: "claude-opus-5-5", effort: "high" },
        route: { kind: "direct" },
        selected: { provider: "claude-code", model: "claude-opus-5-5", effort: "high" },
        relationship: "exact",
      },
    });
  });

  it("names the project doctrine at the run base, by its full sha, when the review followed it", async () => {
    const skillPath = ".phax/doctrine/review.md";
    const projectSkill = "# Our review doctrine\n";
    await mkdir(join(repoDir, ".phax/doctrine"), { recursive: true });
    await writeFile(join(repoDir, skillPath), projectSkill);
    runGit(["add", "."], repoDir);
    runGit(["commit", "-m", "chore: project review doctrine"], repoDir);
    const base = runGit(["rev-parse", "HEAD"], repoDir).trim();
    expect(base).toMatch(/^[0-9a-f]{40}$/);

    const outcome = await reviewAnswering(["on our doctrine"], RECORDS, [], resolution, base);
    expect(outcome.record.kind).toBe("written");
    // Only the project doctrine is named: the default doctrine was not followed.
    expect(recordedManifest()).toMatchObject({
      review: "code-review",
      doctrine: [
        {
          kind: "project",
          path: skillPath,
          base,
          sha256: createHash("sha256").update(projectSkill).digest("hex"),
        },
      ],
    });
  });

  // ac-mistral-via-anchor-to-codex: Large 4 asked for, Vibe off, Codex reached through the
  // Claude anchor; the record names each step.
  it("a review on Large 4 with Vibe off records Large 4, its anchor claude-haiku-5-5 at high, the Codex model selected and each step's relationship", async () => {
    const vibeOffCodexOn = withProviderEnabled(
      withProviderEnabled(DEFAULT_PROVIDER_CONFIG, "mistral-vibe", false),
      "codex-cli",
      true,
    );
    const ranOn = resolvedModel(
      { model: ML4, effort: "high" },
      DEFAULT_MODEL_ROUTING,
      vibeOffCodexOn,
      unfilteredRouting("catalog-preflight"),
    );
    const outcome = await reviewAnswering(["via the anchor"], RECORDS, [], ranOn);
    expect(outcome.record.kind).toBe("written");
    // Large 4 → Haiku 5.5 is an upgrade from the spoke's side; Haiku 5.5 → GPT-6 Luna is the
    // hub → spoke edge's own relation; `relationship` is the two steps composed.
    expect(recordedManifest()).toEqual({
      kind: "review",
      runId: RUN_ID,
      review: "code-review",
      doctrine: defaultReviewDoctrine(BUNDLED_REVIEW_SKILL),
      routing: {
        requested: { model: ML4, effort: "high" },
        route: {
          kind: "anchor",
          anchor: { model: "claude-haiku-5-5", effort: "high" },
          toAnchor: "upgrade",
          fromAnchor: "downgrade",
        },
        selected: { provider: "codex-cli", model: "gpt-6-luna", effort: "high" },
        relationship: "downgrade",
      },
    });
  });

  // ac-claude-terminal: Large 4 asked for, only Claude enabled; claude-code runs the anchor
  // itself, through the edge whose relation is downgrade (upgrade from the spoke's side).
  it("a review on Large 4 with only Claude enabled records the substitution onto claude-haiku-5-5 through its anchor", async () => {
    const claudeOnly = withProviderEnabled(
      withProviderEnabled(DEFAULT_PROVIDER_CONFIG, "mistral-vibe", false),
      "codex-cli",
      false,
    );
    const ranOn = resolvedModel(
      { model: ML4, effort: "high" },
      DEFAULT_MODEL_ROUTING,
      claudeOnly,
      unfilteredRouting("catalog-preflight"),
    );
    const outcome = await reviewAnswering(["on Claude"], RECORDS, [], ranOn);
    expect(outcome.record.kind).toBe("written");
    expect(recordedManifest()).toEqual({
      kind: "review",
      runId: RUN_ID,
      review: "code-review",
      doctrine: defaultReviewDoctrine(BUNDLED_REVIEW_SKILL),
      routing: {
        requested: { model: ML4, effort: "high" },
        route: {
          kind: "anchor",
          anchor: { model: "claude-haiku-5-5", effort: "high" },
          toAnchor: "upgrade",
          fromAnchor: "exact",
        },
        selected: { provider: "claude-code", model: "claude-haiku-5-5", effort: "high" },
        relationship: "upgrade",
      },
    });
  });

  it("records nothing with records off: only the run folder holds the review", async () => {
    const outcome = await review("off", { ...RECORDS, enabled: false });
    expect(outcome.review.kind).toBe("accepted");
    expect(outcome.record.kind).toBe("records-off");
    expect(runGit(["branch", "--list", RECORDS_BRANCH_NAME], repoDir).trim()).toBe("");
    expect((await readFile(join(runPath, "code-review.json"), "utf8")).length).toBeGreaterThan(0);
  });

  it("records no entry for a refused answer", async () => {
    const backend = makeFakeBackend();
    backend.impl.addRunResponse({
      sessionId: "session-bad" as ClaudeSessionId,
      outputPath: "",
      finalText: '{"version":1}',
    });
    backend.impl.addResumeResponse({
      sessionId: "session-bad" as ClaudeSessionId,
      outputPath: "",
      finalText: '{"version":1}',
    });
    const outcome = await Effect.runPromise(
      reviewCodeAndRecord(
        info(),
        { enabled: false, model: "claude-opus-5-5", effort: "high" },
        resolution,
        security,
        {
          kind: "project",
          records: RECORDS,
          repoRoot: repoDir,
          publishRemote: "origin",
          push: null,
        },
        {
          reviewInstructions: reviewInstructions("# phax review\n"),
          nowIso: "2026-10-27T12:30:00.000Z",
          output: { log() {}, warn() {}, error() {} },
        },
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            backend.layer,
            NodeFileSystemLayer,
            NodeGitLayer,
            NoopSystemTelemetryLayer,
            fakeGitHub.layer,
          ),
        ),
      ),
    );
    expect(outcome.review.kind).toBe("failed");
    expect(outcome.record.kind).toBe("no-entry");
    expect(outcome.push.kind).toBe("no-record");
    expect(runGit(["branch", "--list", RECORDS_BRANCH_NAME], repoDir).trim()).toBe("");
  });
});
