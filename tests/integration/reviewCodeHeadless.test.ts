// The headless code review (spec headless-code-review §5.20–§5.22): one read-only
// session answers with its final message; an accepted answer becomes
// code-review.json and the run's review session, any other outcome writes
// neither, and a session that changed the worktree has it put back. Driven through the use case with the fake file
// system, backend, git and GitHub.
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";
import { reviewCodeAndRecord, reviewCodeHeadless } from "../../src/app/reviewCode.js";
import type { ClaudeSessionId } from "../../src/domain/branded.js";
import type { RoutingResolution } from "../../src/domain/routing/types.js";
import type { RunReviewInfo } from "../../src/domain/runReviewInfo.js";
import { CODE_REVIEW_AGENT_COMMANDS } from "../../src/domain/security/agentCommands.js";
import { resolveReviewSecurityPolicy } from "../../src/domain/security/resolveReviewPolicy.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { phaseStatus } from "../helpers/phaseStatusFixture.js";
import { reviewInstructions } from "../helpers/doctrineRecord.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import type { BranchName } from "../../src/domain/branded.js";
import type { ResolvedRecordsConfig } from "../../src/schemas/recordsConfig.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import type { ResolvedSecurityConfig } from "../../src/schemas/securityConfig.js";

const stateRoot = "/fake-state";
const runPath = `${stateRoot}/runs/my-run`;
const worktreePath = "/fake/worktrees/my-run--phase-01";
const reviewPath = `${runPath}/code-review.json`;
const sessionPath = `${runPath}/code-review-session.json`;
const streamPath = `${runPath}/code-review.session.jsonl`;
const retryStreamPath = `${runPath}/code-review-retry.session.jsonl`;
const nowIso = "2026-10-27T12:00:00.000Z";
const bundled = reviewInstructions("# Bundled doctrine\n");

const info: RunReviewInfo = {
  namespace: "test-project",
  shortName: "my-run",
  runId: "my-run-001",
  runState: "review_open",
  branch: "feature/my-run",
  runTitle: "My Run",
  finalPhaseBranch: "feature/my-run--phase-01" as BranchName,
  stateRoot,
  runPath,
  finalPhaseId: "phase-01",
  finalPhaseTitle: "Phase 01",
  worktreePath,
  claudeSessionId: undefined,
  gateProfileId: "full",
  phaseStatuses: [],
  planPhases: [{ id: "phase-01", title: "Phase 01" }],
  updatedAt: "2026-10-27T11:00:00.000Z",
  stoppedReason: undefined,
  lastError: undefined,
};

const config = { enabled: false, model: "claude-opus-5-5", effort: "high" } as const;

function resolutionOn(provider: "claude-code" | "codex-cli" | "mistral-vibe"): RoutingResolution {
  return {
    requested: { model: "claude-opus-5-5", family: "claude-opus", effort: "high" },
    selected: {
      provider,
      family: "claude-opus",
      concreteModel: "claude-opus-5-5",
      thinking: "high",
    },
    relationship: "exact",
    route: { kind: "direct" },
    reason: "exact match",
  };
}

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

const finding = (overrides: Record<string, unknown> = {}) => ({
  severity: "bug",
  file: "src/a.ts",
  line: 12,
  message: "The flag is ignored.",
  lens: "surface",
  escape: "wrong-oracle",
  criterion: "ac-1",
  suggestion: "Read the flag.",
  ...overrides,
});

const answerOf = (...findings: unknown[]) =>
  JSON.stringify({
    $schema: schemaUrl("code-review-answer", CURRENT_STAMPS["code-review-answer"]),
    findings,
  });

const CLAUDE_STREAM = [
  JSON.stringify({ type: "system", subtype: "init", session_id: "session-a" }),
  JSON.stringify({
    type: "result",
    session_id: "session-a",
    duration_ms: 900,
    modelUsage: { "claude-opus-5-5": { inputTokens: 10, outputTokens: 20, costUSD: 0.5 } },
  }),
].join("\n");

function setup() {
  const fs = makeFakeFileSystem();
  const backend = makeFakeBackend();
  const git = makeFakeGit();
  const github = makeFakeGitHub();
  const layer = Layer.mergeAll(
    fs.layer,
    backend.layer,
    git.layer,
    github.layer,
    NoopSystemTelemetryLayer,
  );
  /** The next session: answers `answer` as its final message (none when undefined). */
  const session = (sessionId: string, answer: string | undefined, stream?: string) => {
    backend.impl.setOnRunAgent((_prompt, options) => {
      if (stream !== undefined) fs.impl.setFile(options.outputJsonlPath ?? streamPath, stream);
    });
    backend.impl.addRunResponse({
      sessionId: sessionId as ClaudeSessionId,
      outputPath: streamPath,
      finalText: answer ?? "",
    });
  };
  /** The corrective resume: answers `answer` as its final message (none when undefined). */
  const retry = (sessionId: string, answer: string | undefined) => {
    backend.impl.addResumeResponse({
      sessionId: sessionId as ClaudeSessionId,
      outputPath: retryStreamPath,
      finalText: answer ?? "",
    });
  };
  /** What the use case printed through the output port. */
  const warnings: string[] = [];
  const output = { log() {}, warn: (m: string) => void warnings.push(m), error() {} };
  const review = (
    provider: "claude-code" | "codex-cli" | "mistral-vibe" = "claude-code",
    runInfo: RunReviewInfo = info,
  ) =>
    Effect.runPromise(
      reviewCodeHeadless(runInfo, config, resolutionOn(provider), security, {
        reviewInstructions: bundled,
        nowIso,
        output,
        findingsAfter: 0,
      }).pipe(Effect.provide(layer)),
    );
  return { fs, backend, git, github, layer, session, retry, review, warnings, output };
}

describe("reviewCodeHeadless", () => {
  it("writes code-review.json in the answer's order and the session that ran the review", async () => {
    const t = setup();
    t.session("session-a", answerOf(finding(), finding({ severity: "info", line: 3 })));

    const result = await t.review();

    expect(result.kind).toBe("accepted");
    const file = JSON.parse(t.fs.impl.getFile(reviewPath) ?? "") as {
      $schema: string;
      findings: ReadonlyArray<{ severity: string }>;
    };
    expect(Object.keys(file)).toEqual(["$schema", "findings"]);
    expect(file.$schema).toMatch(/\/code-review\//);
    expect(file.findings.map((f) => f.severity)).toEqual(["bug", "info"]);
    const sessionText = t.fs.impl.getFile(sessionPath) ?? "";
    expect(Object.keys(JSON.parse(sessionText))[0]).toBe("$schema");
    expect(JSON.parse(sessionText)).toEqual({
      $schema: schemaUrl("code-review-session", CURRENT_STAMPS["code-review-session"]),
      shortName: "my-run",
      runId: "my-run-001",
      provider: "claude-code",
      sessionId: "session-a",
      worktreePath,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  });

  it("records the provider the routing resolution selected", async () => {
    const t = setup();
    t.session("session-x", answerOf());

    await t.review("codex-cli");

    expect(JSON.parse(t.fs.impl.getFile(sessionPath) ?? "").provider).toBe("codex-cli");
    expect(t.backend.impl.runCalls[0]?.options.provider).toBe("codex-cli");
  });

  it.each([
    ["a refused answer", answerOf(finding({ lens: "everything" })), /lens/],
    ["text that is not JSON", "not json at all", /the session's final message is not JSON/],
    // An empty answer is the not-JSON refusal, like any other text that does not parse.
    ["a session that gave no answer", undefined, /the session's final message is not JSON/],
  ])(
    "%s, refused twice, fails naming both refusals and leaves both files as they were",
    async (_name, answer, reason) => {
      const t = setup();
      t.fs.impl.setFile(reviewPath, "previous review");
      t.fs.impl.setFile(sessionPath, "previous session");
      t.session("session-b", answer);
      t.retry("session-b", answer);

      const result = await t.review();

      expect(result.kind).toBe("failed");
      if (result.kind !== "failed") return;
      expect(result.reason).toMatch(/^code-review answer rejected twice — first answer: /);
      expect(result.reason).toMatch(reason);
      expect(result.reason).toContain("; retry: ");
      expect(t.backend.impl.resumeCalls).toHaveLength(1);
      expect(t.fs.impl.getFile(reviewPath)).toBe("previous review");
      expect(t.fs.impl.getFile(sessionPath)).toBe("previous session");
    },
  );

  it("refuses an answer whose finding carries an id, naming findings[0].id, and writes no code-review.json", async () => {
    const t = setup();
    const withId = answerOf(finding({ id: "F1" }));
    t.session("session-a", withId);
    t.retry("session-a", withId);

    const result = await t.review();

    expect(result.kind).toBe("failed");
    if (result.kind !== "failed") return;
    expect(result.reason).toMatch(/^code-review answer rejected twice — first answer: /);
    expect(result.reason).toContain("findings[0].id");
    expect(result.reason).toContain("unexpected");
    expect(t.backend.impl.resumeCalls).toHaveLength(1);
    expect(t.fs.impl.getFile(reviewPath)).toBeUndefined();
  });

  it.each([
    ["message", 4000],
    ["suggestion", 4000],
    ["file", 1024],
  ])(
    "refuses a finding %s over its cap, naming the field and the limit, and writes no code-review.json",
    async (field, limit) => {
      const t = setup();
      const overCap = answerOf(finding(), finding({ [field]: "x".repeat(limit + 1) }));
      t.session("session-a", overCap);
      t.retry("session-a", overCap);

      const result = await t.review();

      expect(result.kind).toBe("failed");
      if (result.kind !== "failed") return;
      expect(result.reason).toMatch(/^code-review answer rejected twice — first answer: /);
      expect(result.reason).toContain(
        `findings[1].${field}: longer than ${limit} characters (limit ${limit})`,
      );
      expect(t.backend.impl.resumeCalls).toHaveLength(1);
      expect(t.fs.impl.getFile(reviewPath)).toBeUndefined();
    },
  );

  it("resumes the first session once when its answer is refused, and keeps the retry's", async () => {
    const t = setup();
    t.session("session-a", answerOf(finding({ lens: "security" })));
    t.retry("session-r", answerOf(finding({ message: "from the retry" })));

    const result = await t.review();

    expect(result.kind).toBe("accepted");
    expect(t.warnings).toHaveLength(1);
    expect(t.warnings[0]).toMatch(/^code-review answer refused — .*lens/);
    expect(t.warnings[0]).toContain("resuming the session once to ask for the whole answer again");
    expect(t.backend.impl.runCalls).toHaveLength(1);
    expect(t.backend.impl.resumeCalls).toHaveLength(1);
    const resume = t.backend.impl.resumeCalls[0];
    expect(resume?.sessionId).toBe("session-a");
    expect(resume?.prompt).toContain("Your last answer was refused");
    expect(resume?.options.readOnly).toBe(true);
    expect(resume?.options.agentCommands).toEqual(CODE_REVIEW_AGENT_COMMANDS);
    expect(resume?.options.outputJsonlPath).toBe(retryStreamPath);
    const file = JSON.parse(t.fs.impl.getFile(reviewPath) ?? "") as {
      findings: ReadonlyArray<{ message: string }>;
    };
    expect(file.findings.map((f) => f.message)).toEqual(["from the retry"]);
    expect(JSON.parse(t.fs.impl.getFile(sessionPath) ?? "").sessionId).toBe("session-r");
  });

  it("refuses an unstamped answer naming the missing $schema and the unexpected version, then resumes once", async () => {
    const t = setup();
    t.session("session-a", JSON.stringify({ version: 1, findings: [] }));
    t.retry("session-a", answerOf());

    const result = await t.review();

    expect(result.kind).toBe("accepted");
    expect(t.warnings[0]).toContain("$schema");
    expect(t.warnings[0]).toContain("version");
    expect(t.backend.impl.resumeCalls.map((c) => c.sessionId)).toEqual(["session-a"]);
  });

  it("resumes a Mistral Vibe review whose first answer is empty", async () => {
    const t = setup();
    t.session("session-v", undefined);
    t.retry("session-v", answerOf(finding()));

    const result = await t.review("mistral-vibe");

    expect(result.kind).toBe("accepted");
    expect(t.warnings[0]).toMatch(
      /^code-review answer refused — the session's final message is not JSON/,
    );
    expect(t.backend.impl.resumeCalls).toHaveLength(1);
    expect(t.backend.impl.resumeCalls[0]?.options.provider).toBe("mistral-vibe");
    expect(JSON.parse(t.fs.impl.getFile(reviewPath) ?? "").findings).toHaveLength(1);
  });

  it("reports a failed resume as a session failure, never as a refusal", async () => {
    const t = setup();
    t.session("session-a", "not json at all");
    // No queued resume response: the fake backend fails the call.

    const result = await t.review();

    expect(result.kind).toBe("failed");
    if (result.kind !== "failed") return;
    expect(result.reason).toMatch(/^the session failed: /);
    expect(t.fs.impl.getFile(reviewPath)).toBeUndefined();
  });

  it("puts back what the resume changed and fails", async () => {
    const t = setup();
    const a = "a".repeat(40);
    const b = "b".repeat(40);
    const c = "c".repeat(40);
    t.git.impl.enqueueSnapshots(worktreePath, a, a, b, c);
    t.git.impl.setTreeChanges(b, c, [{ status: "M", path: "src/r.ts" }]);
    t.session("session-a", "not json at all");
    t.retry("session-a", answerOf(finding()));

    const result = await t.review();

    expect(result).toEqual({
      kind: "failed",
      reason: "the session changed the worktree (put back): src/r.ts",
    });
    expect(t.git.impl.calls).toContainEqual({
      method: "restorePaths",
      path: worktreePath,
      tree: b,
      paths: ["src/r.ts"],
    });
    expect(t.fs.impl.getFile(reviewPath)).toBeUndefined();
  });

  it("a failed session says so and writes neither file on a run with no review files", async () => {
    const t = setup();
    // No queued response: the fake backend fails the call.
    const result = await t.review();

    expect(result.kind).toBe("failed");
    if (result.kind !== "failed") return;
    expect(result.reason).toMatch(/^the session failed: /);
    expect(t.fs.impl.getFile(reviewPath)).toBeUndefined();
    expect(t.fs.impl.getFile(sessionPath)).toBeUndefined();
  });

  it("a second accepted review replaces both files with only its own", async () => {
    const t = setup();
    t.session("session-1", answerOf(finding({ message: "first" })));
    await t.review();
    t.session("session-2", answerOf(finding({ message: "second" })));
    await t.review();

    const file = JSON.parse(t.fs.impl.getFile(reviewPath) ?? "") as {
      findings: ReadonlyArray<{ message: string }>;
    };
    expect(file.findings.map((f) => f.message)).toEqual(["second"]);
    expect(JSON.parse(t.fs.impl.getFile(sessionPath) ?? "").sessionId).toBe("session-2");
  });

  it("reads an answer wrapped in a json fence", async () => {
    const t = setup();
    t.session("session-c", "```json\n" + answerOf(finding()) + "\n```");

    const result = await t.review();

    expect(result.kind).toBe("accepted");
  });

  it("puts back what a session changed in the worktree and refuses its answer", async () => {
    const t = setup();
    t.fs.impl.setFile(reviewPath, "previous review");
    t.git.impl.enqueueSnapshots(worktreePath, "a".repeat(40), "b".repeat(40));
    t.git.impl.setTreeChanges("a".repeat(40), "b".repeat(40), [
      { status: "M", path: "src/b.ts" },
      { status: "A", path: "src/a.ts" },
    ]);
    t.session("session-w", "not json at all");

    const result = await t.review();

    expect(result).toEqual({
      kind: "failed",
      reason: "the session changed the worktree (put back): src/a.ts, src/b.ts",
    });
    expect(t.backend.impl.resumeCalls).toHaveLength(0);
    expect(t.git.impl.calls).toContainEqual({
      method: "restorePaths",
      path: worktreePath,
      tree: "a".repeat(40),
      paths: ["src/a.ts", "src/b.ts"],
    });
    expect(t.fs.impl.getFile(reviewPath)).toBe("previous review");
    expect(t.fs.impl.getFile(sessionPath)).toBeUndefined();
  });

  it("leaves both files as they were when the session record cannot be written", async () => {
    const t = setup();
    t.fs.impl.setFile(reviewPath, "previous review");
    t.fs.impl.setFile(sessionPath, "previous session");
    t.fs.impl.failWriteAtomic(sessionPath, "EACCES: permission denied");
    t.session("session-k", answerOf(finding()));

    const result = await t.review();

    expect(result).toEqual({
      kind: "failed",
      reason: "the review could not be kept: EACCES: permission denied",
    });
    expect(t.fs.impl.getFile(reviewPath)).toBe("previous review");
    expect(t.fs.impl.getFile(sessionPath)).toBe("previous session");
  });

  it("removes a first review file when its session record cannot be written", async () => {
    const t = setup();
    t.fs.impl.failWriteAtomic(sessionPath, "ENOSPC: no space left on device");
    t.session("session-l", answerOf(finding()));

    const result = await t.review();

    expect(result.kind).toBe("failed");
    expect(t.fs.impl.getFile(reviewPath)).toBeUndefined();
    expect(t.fs.impl.getFile(sessionPath)).toBeUndefined();
  });

  it("carries the bundled doctrine, the closed ids and the final-message answer", async () => {
    const t = setup();
    t.session("session-d", answerOf());

    await t.review();

    const prompt = t.backend.impl.runCalls[0]?.prompt ?? "";
    expect(prompt).toContain("Bundled doctrine");
    expect(prompt).toContain("# Doctrine — default (`phax-review-doctrine`)");
    expect(prompt).toContain("Your final message is your answer");
    expect(prompt).toContain("`git log`");
    expect(prompt).toContain("`wrong-oracle`");
    expect(prompt).toContain("`architecture`");
  });

  it("prefers the project's review doctrine at the run base", async () => {
    const t = setup();
    const skillPath = ".phax/doctrine/review.md";
    const base = t.git.impl.addFakeCommit({ parent: null, paths: [skillPath] });
    const tree = t.git.impl.fakeCommits.get(base)?.tree ?? "";
    const oid = t.git.impl.fakeTrees.get(tree)?.[0]?.oid ?? "";
    t.git.impl.fakeBlobs.set(oid, new TextEncoder().encode("# Project doctrine\n"));
    t.git.impl.fakeRefs.set("refs/heads/feature/my-run", base);
    // A rewrite in the worktree is never read.
    t.fs.impl.setFile(`${worktreePath}/${skillPath}`, "# Rewritten in the worktree\n");
    t.session("session-e", answerOf());

    await t.review("claude-code", {
      ...info,
      phaseStatuses: [
        phaseStatus({
          phaseId: "phase-01",
          phaseIndex: 0,
          state: "review_open",
          model: "example-model",
          effort: "medium",
          createdAt: nowIso,
          updatedAt: nowIso,
          branchName: "phax/my-run--phase-01",
          base,
          worktreePath,
        }),
      ],
    });

    const prompt = t.backend.impl.runCalls[0]?.prompt ?? "";
    expect(prompt).toContain("Project doctrine");
    expect(prompt).toContain("# Doctrine — project (`.phax/doctrine/review.md`)");
    expect(prompt).not.toContain("Bundled doctrine");
    expect(prompt).not.toContain("Rewritten in the worktree");
  });

  it("carries the files the reconciliation flagged and the compliance findings", async () => {
    const t = setup();
    t.fs.impl.setFile(
      `${runPath}/global-file-reconciliation.json`,
      JSON.stringify({
        files: [],
        unplanned: [],
        missing: [],
        attentionPoints: [
          {
            path: "src/flagged.ts",
            plannedInPhases: [],
            touchedInPhases: ["phase-01"],
            optionalInPhases: [],
            expectedActions: [],
            actualActions: [],
            status: "unplanned",
            planned: false,
            unplanned: true,
            missing: false,
            extraTouch: false,
            attention: "review",
          },
        ],
      }),
    );
    t.session("session-f", answerOf());

    await t.review();

    const prompt = t.backend.impl.runCalls[0]?.prompt ?? "";
    expect(prompt).toContain("src/flagged.ts");
    expect(prompt).toContain("No compliance findings are available");
  });

  it("runs read-only, with read-only git, under the review policy for the same worktree", async () => {
    const t = setup();
    t.session("session-g", answerOf());

    await t.review();

    const options = t.backend.impl.runCalls[0]?.options;
    expect(options?.security).toEqual({
      ...resolveReviewSecurityPolicy({ mode: "secure", worktreePath, config: security.config }),
      agentCommands: [...CODE_REVIEW_AGENT_COMMANDS],
    });
    expect(options?.readOnly).toBe(true);
    expect(options?.agentCommands).toEqual(CODE_REVIEW_AGENT_COMMANDS);
    expect(options?.agentCommands).not.toContain("git");
    expect(options?.cwd).toBe(worktreePath);
    expect(options?.outputJsonlPath).toBe(streamPath);
  });

  it("adds one cost ledger entry with role code-review and no phase", async () => {
    const t = setup();
    t.session("session-a", answerOf(), CLAUDE_STREAM);

    await t.review();

    const ledger = JSON.parse(t.fs.impl.getFile(`${runPath}/cost-ledger.json`) ?? "") as {
      entries: ReadonlyArray<{ role: string; phase: string | null }>;
    };
    const last = ledger.entries.at(-1);
    expect(last?.role).toBe("code-review");
    expect(last?.phase).toBeNull();
  });
});

describe("reviewCodeAndRecord", () => {
  const recordsOff: ResolvedRecordsConfig = {
    enabled: false,
    transcript: false,
    destination: { kind: "in-repo" },
    autoPush: false,
  };

  it("makes no pull request call for a run that has an open pull request", async () => {
    const t = setup();
    t.github.impl.existingPrs.set("feature/my-run", "https://github.com/o/r/pull/9");
    t.session("session-h", answerOf(finding()));

    const outcome = await Effect.runPromise(
      reviewCodeAndRecord(
        info,
        config,
        resolutionOn("claude-code"),
        security,
        {
          kind: "project",
          records: recordsOff,
          repoRoot: "/repo",
          publishRemote: "origin",
          push: null,
        },
        { reviewInstructions: bundled, nowIso, output: t.output },
      ).pipe(Effect.provide(t.layer)),
    );

    expect(outcome.review.kind).toBe("accepted");
    expect(outcome.record.kind).toBe("records-off");
    expect(t.github.impl.calls).toEqual([]);
  });

  it("reports a failed review as no entry and no push", async () => {
    const t = setup();
    t.session("session-i", undefined);
    t.retry("session-i", undefined);

    const outcome = await Effect.runPromise(
      reviewCodeAndRecord(
        info,
        config,
        resolutionOn("claude-code"),
        security,
        {
          kind: "project",
          records: recordsOff,
          repoRoot: "/repo",
          publishRemote: "origin",
          push: null,
        },
        { reviewInstructions: bundled, nowIso, output: t.output },
      ).pipe(Effect.provide(t.layer)),
    );

    expect(outcome.review.kind).toBe("failed");
    expect(outcome.record).toEqual({ kind: "no-entry" });
    expect(outcome.push).toEqual({ kind: "no-record" });
  });

  it("reports an unresolved project without writing an entry", async () => {
    const t = setup();
    t.session("session-j", answerOf());

    const outcome = await Effect.runPromise(
      reviewCodeAndRecord(
        info,
        config,
        resolutionOn("claude-code"),
        security,
        { kind: "unresolved", reason: "no project" },
        { reviewInstructions: bundled, nowIso, output: t.output },
      ).pipe(Effect.provide(t.layer)),
    );

    expect(outcome.review.kind).toBe("accepted");
    expect(outcome.record).toEqual({ kind: "unresolved", reason: "no project" });
  });
});
