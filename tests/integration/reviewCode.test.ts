import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Result, Layer } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prepareCodeReviewSession } from "../../src/app/reviewCode.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import type { RunReviewInfo } from "../../src/domain/runReviewInfo.js";
import type { BranchName } from "../../src/domain/branded.js";
import type { ResolvedCodeReviewConfig } from "../../src/schemas/phaxConfig.js";
import { encodeAgentBindingFile } from "../../src/schemas/phaseAgentBinding.js";
import {
  encodeCodeReviewSessionFile,
  type CodeReviewSession,
} from "../../src/schemas/codeReviewSession.js";
import { CODE_REVIEW_PROMPT_FILENAME } from "../../src/domain/review/codeReviewPrompt.js";
import { resolveRun } from "../../src/app/resolveRunInfo.js";
import { decodeShortName } from "../../src/domain/branded.js";
import { currentSchemaUrl, withSchemaUrl } from "../../src/schemas/persisted.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { phaseStatus, phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { reviewInstructions } from "../helpers/doctrineRecord.js";

const stateRoot = "/fake-state";
const shortName = "test-run";
const runPath = `${stateRoot}/runs/${shortName}`;
const worktreePath = "/fake/worktrees/test-run--phase-02";
const phaxContextPath = `${worktreePath}/.phax-context`;
const finalPhaseId = "phase-02";
const finalPhaseFolder = `${runPath}/${finalPhaseId}`;
const bindingPath = `${finalPhaseFolder}/agent-binding.json`;
const sessionRecordPath = `${runPath}/code-review-session.json`;

/** A session record as phax writes it: stamped, with no version. */
function stampedSession(session: CodeReviewSession) {
  return encodeCodeReviewSessionFile(withSchemaUrl("code-review-session", session));
}
const promptFilePath = `${phaxContextPath}/${CODE_REVIEW_PROMPT_FILENAME}`;
const nowIso = "2026-06-26T10:00:00.000Z";
const bundled = reviewInstructions("# Bundled review doctrine\n");

function makeInfo(overrides: Partial<RunReviewInfo> = {}): RunReviewInfo {
  return {
    namespace: "test-project",
    shortName,
    runId: "test-run-999",
    runState: "review_open",
    branch: "feature/test-run",
    runTitle: "My Run Title",
    finalPhaseBranch: "feature/test-run--phase-02" as BranchName,
    stateRoot,
    runPath,
    finalPhaseId,
    finalPhaseTitle: "Final Phase",
    worktreePath,
    claudeSessionId: undefined,
    gateProfileId: "full",
    phaseStatuses: [],
    planPhases: [
      { id: "phase-01", title: "First Phase" },
      { id: "phase-02", title: "Final Phase" },
    ],
    updatedAt: "2026-06-26T09:00:00.000Z",
    stoppedReason: undefined,
    lastError: undefined,
    ...overrides,
  };
}

const defaultConfig: ResolvedCodeReviewConfig = {
  enabled: false,
  model: "claude-opus-4-8",
  effort: "high",
};

const claudeBinding = encodeAgentBindingFile(
  withSchemaUrl("agent-binding", {
    shortName,
    runId: "test-run-999",
    phaseId: finalPhaseId,
    phaseIndex: 1,
    phaseName: "Final Phase",
    provider: "claude-code",
    adapter: "claude",
    model: "claude-sonnet-4-6",
    effort: "medium",
    sessionId: "existing-session-111",
    sessionHandle: null,
    worktreePath,
    cwd: worktreePath,
    launchedAt: "2026-06-26T08:00:00.000Z",
    status: "completed",
  }),
);

const codexBinding = encodeAgentBindingFile(
  withSchemaUrl("agent-binding", {
    shortName,
    runId: "test-run-999",
    phaseId: finalPhaseId,
    phaseIndex: 1,
    phaseName: "Final Phase",
    provider: "codex-cli",
    adapter: "codex",
    model: "codex-mini",
    effort: "medium",
    sessionId: null,
    sessionHandle: null,
    worktreePath,
    cwd: worktreePath,
    launchedAt: "2026-06-26T08:00:00.000Z",
    status: "completed",
  }),
);

function reconciliationEntry(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    path: "src/x.ts",
    plannedInPhases: [],
    touchedInPhases: [],
    optionalInPhases: [],
    expectedActions: [],
    actualActions: [],
    status: "unplanned",
    planned: false,
    unplanned: true,
    missing: false,
    extraTouch: false,
    attention: "review",
    ...overrides,
  };
}

const attentionPathA = "src/unplanned-a.ts";
const attentionPathB = "src/missing-b.ts";

const validReconciliationJson = JSON.stringify({
  files: [],
  unplanned: [],
  missing: [],
  attentionPoints: [
    reconciliationEntry({
      path: attentionPathA,
      status: "unplanned",
      touchedInPhases: ["phase-01"],
    }),
    reconciliationEntry({
      path: attentionPathB,
      status: "missing",
      plannedInPhases: ["phase-02"],
    }),
  ],
});

const reconciliationJsonPath = `${runPath}/global-file-reconciliation.json`;
const NO_ATTENTION_SENTINEL = "_No attention points recorded._";

const validComplianceJson = JSON.stringify({
  version: 1,
  verdict: "conformant-with-deviations",
  summary: "Mostly good.",
  perPhase: [
    {
      phaseId: "phase-01",
      verdict: "conformant-with-deviations",
      findings: [{ dimension: "files", severity: "deviation", message: "Extra file added" }],
    },
  ],
  attentionPoints: ["Review the extra file in phase-01"],
  pointers: ["Possible bug at src/foo.ts line 42"],
});

function makeLayer(
  fs: ReturnType<typeof makeFakeFileSystem>,
  git: ReturnType<typeof makeFakeGit> = makeFakeGit(),
) {
  return Layer.mergeAll(fs.layer, NoopSystemTelemetryLayer, git.layer);
}

/** A run base commit whose tree holds the project review doctrine, and the run branch at it. */
function seedDoctrineAtBase(git: ReturnType<typeof makeFakeGit>, text: string): RunReviewInfo {
  const skillPath = ".phax/doctrine/review.md";
  const base = git.impl.addFakeCommit({ parent: null, paths: [skillPath] });
  const tree = git.impl.fakeCommits.get(base)?.tree ?? "";
  const oid = git.impl.fakeTrees.get(tree)?.[0]?.oid ?? "";
  git.impl.fakeBlobs.set(oid, new TextEncoder().encode(text));
  git.impl.fakeRefs.set("refs/heads/feature/test-run", base);
  return makeInfo({
    phaseStatuses: [
      phaseStatus({
        phaseId: "phase-01",
        phaseIndex: 0,
        state: "review_open",
        model: "example-model",
        effort: "medium",
        createdAt: nowIso,
        updatedAt: nowIso,
        branchName: "phax/example-run--phase-01",
        base,
        worktreePath,
      }),
    ],
  });
}

describe("prepareCodeReviewSession", () => {
  it("new session: writes prompt and session record, returns mode 'new' with claude --session-id", async () => {
    const fs = makeFakeFileSystem();
    fs.impl.setFile(bindingPath, JSON.stringify(claudeBinding));
    fs.impl.setFile(reconciliationJsonPath, validReconciliationJson);

    const result = await Effect.runPromise(
      prepareCodeReviewSession(makeInfo(), defaultConfig, {
        newSession: false,
        nowIso,
        reviewInstructions: bundled,
      }).pipe(Effect.provide(makeLayer(fs))),
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    expect(result.mode).toBe("new");

    // Claude argv: --session-id <id> --model <m> --effort <e> <prompt>
    expect(result.invocation.executable).toBe("claude");
    expect(result.invocation.args[0]).toBe("--session-id");
    expect(result.invocation.args).toContain("--model");
    expect(result.invocation.args).toContain("claude-opus-4-8");
    expect(result.invocation.args).toContain("--effort");
    expect(result.invocation.args).toContain("high");
    expect(result.invocation.cwd).toBe(worktreePath);

    // Prompt file written in worktree
    const promptContent = fs.impl.getFile(promptFilePath);
    expect(promptContent).toBeDefined();
    expect(promptContent).toContain("Code review session");

    // Worklist sourced from the reconciliation JSON — both attention points
    // rendered, empty-worklist sentinel absent
    expect(promptContent).toContain(attentionPathA);
    expect(promptContent).toContain(attentionPathB);
    expect(promptContent).not.toContain(NO_ATTENTION_SENTINEL);

    // Session record written
    const recordRaw = fs.impl.getFile(sessionRecordPath);
    expect(recordRaw).toBeDefined();
    const record = JSON.parse(recordRaw!);
    expect(Object.keys(record)[0]).toBe("$schema");
    expect(record.$schema).toBe(currentSchemaUrl("code-review-session"));
    expect(record).not.toHaveProperty("version");
    expect(record.shortName).toBe(shortName);
    expect(record.provider).toBe("claude-code");
    expect(record.createdAt).toBe(nowIso);
    expect(record.updatedAt).toBe(nowIso);
    expect(typeof record.sessionId).toBe("string");
    expect(record.sessionId.length).toBeGreaterThan(0);
  });

  // validComplianceJson is in the pre-schema shape (version 1, no $schema): a
  // review written by 0.16.0 still feeds the prompt.
  it("new session with compliance present: prompt reflects compliance content", async () => {
    const fs = makeFakeFileSystem();
    fs.impl.setFile(bindingPath, JSON.stringify(claudeBinding));
    fs.impl.setFile(reconciliationJsonPath, validReconciliationJson);
    fs.impl.setFile(`${runPath}/compliance-review.json`, validComplianceJson);

    const result = await Effect.runPromise(
      prepareCodeReviewSession(makeInfo(), defaultConfig, {
        newSession: false,
        nowIso,
        reviewInstructions: bundled,
      }).pipe(Effect.provide(makeLayer(fs))),
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    expect(result.mode).toBe("new");

    const promptContent = fs.impl.getFile(promptFilePath);
    expect(promptContent).toBeDefined();
    expect(promptContent).toContain("Review the extra file in phase-01");
    expect(promptContent).toContain("Possible bug at src/foo.ts line 42");
    expect(promptContent).toContain("Extra file added");
    // Should NOT have the compliance-missing note
    expect(promptContent).not.toContain("phax review-compliance");
  });

  // The worklist reads only the fields every shape carries: a 0.17.0 review
  // (no ledger), a 0.32.0 one (both ledgers) and a current one (also an id on
  // each finding) feed the prompt alike.
  const { version: _version, ...reviewFields } = JSON.parse(validComplianceJson) as Record<
    string,
    unknown
  >;
  it.each([
    ["0.17.0", { $schema: schemaUrl("compliance-review", "0.17.0"), ...reviewFields }],
    [
      "0.32.0",
      {
        $schema: schemaUrl("compliance-review", "0.32.0"),
        ...reviewFields,
        unplannedChanges: [{ phaseId: "phase-01", path: "src/extra.ts", note: "Not in the plan" }],
        unmetPromises: [],
      },
    ],
    [
      "current",
      {
        $schema: currentSchemaUrl("compliance-review"),
        ...reviewFields,
        perPhase: (reviewFields["perPhase"] as { findings: Record<string, unknown>[] }[]).map(
          (phase) => ({
            ...phase,
            findings: phase.findings.map((finding, index) => ({ id: `C${index + 1}`, ...finding })),
          }),
        ),
        unplannedChanges: [{ phaseId: "phase-01", path: "src/extra.ts", note: "Not in the plan" }],
        unmetPromises: [],
      },
    ],
  ])(
    "new session with a %s compliance review phax wrote: prompt reflects it",
    async (_shape, file) => {
      const fs = makeFakeFileSystem();
      fs.impl.setFile(bindingPath, JSON.stringify(claudeBinding));
      fs.impl.setFile(reconciliationJsonPath, validReconciliationJson);
      fs.impl.setFile(`${runPath}/compliance-review.json`, JSON.stringify(file));

      const result = await Effect.runPromise(
        prepareCodeReviewSession(makeInfo(), defaultConfig, {
          newSession: false,
          nowIso,
          reviewInstructions: bundled,
        }).pipe(Effect.provide(makeLayer(fs))),
      );

      expect(result.kind).toBe("ready");
      const promptContent = fs.impl.getFile(promptFilePath);
      expect(promptContent).toContain("Review the extra file in phase-01");
      expect(promptContent).toContain("Extra file added");
      expect(promptContent).not.toContain("phax review-compliance");
    },
  );

  it("new session without compliance: prompt includes compliance-missing tip", async () => {
    const fs = makeFakeFileSystem();
    fs.impl.setFile(bindingPath, JSON.stringify(claudeBinding));
    fs.impl.setFile(reconciliationJsonPath, validReconciliationJson);
    // No compliance-review.json

    const result = await Effect.runPromise(
      prepareCodeReviewSession(makeInfo(), defaultConfig, {
        newSession: false,
        nowIso,
        reviewInstructions: bundled,
      }).pipe(Effect.provide(makeLayer(fs))),
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;

    const promptContent = fs.impl.getFile(promptFilePath);
    expect(promptContent).toContain("phax review-compliance");
  });

  it("new session: the prompt carries the bundled review doctrine", async () => {
    const fs = makeFakeFileSystem();
    fs.impl.setFile(bindingPath, JSON.stringify(claudeBinding));

    const result = await Effect.runPromise(
      prepareCodeReviewSession(makeInfo(), defaultConfig, {
        newSession: false,
        nowIso,
        reviewInstructions: bundled,
      }).pipe(Effect.provide(makeLayer(fs))),
    );

    expect(result.kind).toBe("ready");
    const promptContent = fs.impl.getFile(promptFilePath);
    expect(promptContent).toContain("# Doctrine — default (`phax-review-doctrine`)");
    expect(promptContent).toContain("# Bundled review doctrine");
  });

  it("new session: the run base's project review doctrine replaces the default one", async () => {
    const fs = makeFakeFileSystem();
    const git = makeFakeGit();
    fs.impl.setFile(bindingPath, JSON.stringify(claudeBinding));
    const info = seedDoctrineAtBase(git, "# Project review doctrine\n");
    // A rewrite in the worktree is never read.
    fs.impl.setFile(`${worktreePath}/.phax/doctrine/review.md`, "# Rewritten in the worktree\n");

    const result = await Effect.runPromise(
      prepareCodeReviewSession(info, defaultConfig, {
        newSession: false,
        nowIso,
        reviewInstructions: bundled,
      }).pipe(Effect.provide(makeLayer(fs, git))),
    );

    expect(result.kind).toBe("ready");
    if (result.kind === "ready") {
      expect(result.doctrine).toEqual({
        source: "project",
        baseShort: info.phaseStatuses[0]?.base.slice(0, 7),
        changedByRun: false,
        baseReadable: true,
      });
    }
    const promptContent = fs.impl.getFile(promptFilePath);
    expect(promptContent).toContain("# Doctrine — project (`.phax/doctrine/review.md`)");
    expect(promptContent).toContain("# Project review doctrine");
    expect(promptContent).not.toContain("# Bundled review doctrine");
    expect(promptContent).not.toContain("# Rewritten in the worktree");
  });

  it("new session with no reconciliation JSON: ready with empty worklist", async () => {
    const fs = makeFakeFileSystem();
    fs.impl.setFile(bindingPath, JSON.stringify(claudeBinding));
    // No global-file-reconciliation.json

    const result = await Effect.runPromise(
      prepareCodeReviewSession(makeInfo(), defaultConfig, {
        newSession: false,
        nowIso,
        reviewInstructions: bundled,
      }).pipe(Effect.provide(makeLayer(fs))),
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;

    const promptContent = fs.impl.getFile(promptFilePath);
    expect(promptContent).toContain(NO_ATTENTION_SENTINEL);
  });

  it("new session with malformed reconciliation JSON: ready with empty worklist", async () => {
    const fs = makeFakeFileSystem();
    fs.impl.setFile(bindingPath, JSON.stringify(claudeBinding));
    fs.impl.setFile(reconciliationJsonPath, "{ not valid json");

    const result = await Effect.runPromise(
      prepareCodeReviewSession(makeInfo(), defaultConfig, {
        newSession: false,
        nowIso,
        reviewInstructions: bundled,
      }).pipe(Effect.provide(makeLayer(fs))),
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;

    const promptContent = fs.impl.getFile(promptFilePath);
    expect(promptContent).toContain(NO_ATTENTION_SENTINEL);
  });

  it("resume (no overrides): returns mode 'resume' with --resume, no --model/--effort", async () => {
    const fs = makeFakeFileSystem();
    fs.impl.setFile(bindingPath, JSON.stringify(claudeBinding));

    const existingRecord = stampedSession({
      shortName,
      runId: "test-run-999",
      provider: "claude-code",
      sessionId: "stored-session-abc",
      worktreePath,
      createdAt: "2026-06-25T10:00:00.000Z",
      updatedAt: "2026-06-25T10:00:00.000Z",
    });
    fs.impl.setFile(sessionRecordPath, JSON.stringify(existingRecord));

    const result = await Effect.runPromise(
      prepareCodeReviewSession(makeInfo(), defaultConfig, {
        newSession: false,
        nowIso,
        reviewInstructions: bundled,
      }).pipe(Effect.provide(makeLayer(fs))),
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    expect(result.mode).toBe("resume");

    // Claude argv: --resume <id> with no --model/--effort
    expect(result.invocation.args[0]).toBe("--resume");
    expect(result.invocation.args[1]).toBe("stored-session-abc");
    expect(result.invocation.args).not.toContain("--model");
    expect(result.invocation.args).not.toContain("--effort");
    expect(result.invocation.args.length).toBe(2);

    // updatedAt refreshed in the persisted record
    const updatedRaw = fs.impl.getFile(sessionRecordPath);
    const updated = JSON.parse(updatedRaw!);
    expect(updated.updatedAt).toBe(nowIso);
    expect(updated.createdAt).toBe("2026-06-25T10:00:00.000Z");
    expect(updated.sessionId).toBe("stored-session-abc");
  });

  it("resume with modelOverride: argv contains --model after --resume", async () => {
    const fs = makeFakeFileSystem();
    fs.impl.setFile(bindingPath, JSON.stringify(claudeBinding));

    const existingRecord = stampedSession({
      shortName,
      runId: "test-run-999",
      provider: "claude-code",
      sessionId: "stored-session-abc",
      worktreePath,
      createdAt: "2026-06-25T10:00:00.000Z",
      updatedAt: "2026-06-25T10:00:00.000Z",
    });
    fs.impl.setFile(sessionRecordPath, JSON.stringify(existingRecord));

    const result = await Effect.runPromise(
      prepareCodeReviewSession(makeInfo(), defaultConfig, {
        newSession: false,
        nowIso,
        reviewInstructions: bundled,
        modelOverride: "claude-sonnet-4-6",
      }).pipe(Effect.provide(makeLayer(fs))),
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    expect(result.mode).toBe("resume");

    expect(result.invocation.args[0]).toBe("--resume");
    expect(result.invocation.args[1]).toBe("stored-session-abc");
    expect(result.invocation.args).toContain("--model");
    expect(result.invocation.args).toContain("claude-sonnet-4-6");
    expect(result.invocation.args).not.toContain("--effort");
  });

  it("newSession: true with existing record: regenerates and returns mode 'new'", async () => {
    const fs = makeFakeFileSystem();
    fs.impl.setFile(bindingPath, JSON.stringify(claudeBinding));
    fs.impl.setFile(reconciliationJsonPath, validReconciliationJson);

    const existingRecord = stampedSession({
      shortName,
      runId: "test-run-999",
      provider: "claude-code",
      sessionId: "old-session-xyz",
      worktreePath,
      createdAt: "2026-06-25T10:00:00.000Z",
      updatedAt: "2026-06-25T10:00:00.000Z",
    });
    fs.impl.setFile(sessionRecordPath, JSON.stringify(existingRecord));

    const result = await Effect.runPromise(
      prepareCodeReviewSession(makeInfo(), defaultConfig, {
        newSession: true,
        nowIso,
        reviewInstructions: bundled,
      }).pipe(Effect.provide(makeLayer(fs))),
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    expect(result.mode).toBe("new");

    // New session id should be different
    expect(result.invocation.args[0]).toBe("--session-id");
    expect(result.invocation.args[1]).not.toBe("old-session-xyz");

    // Session record overwritten
    const updatedRaw = fs.impl.getFile(sessionRecordPath);
    const updated = JSON.parse(updatedRaw!);
    expect(updated.sessionId).not.toBe("old-session-xyz");
    expect(updated.createdAt).toBe(nowIso);
  });

  describe("after a headless review", () => {
    const reviewJsonPath = `${runPath}/code-review.json`;
    const headlessRecord = JSON.stringify(
      stampedSession({
        shortName,
        runId: "test-run-999",
        provider: "claude-code",
        sessionId: "headless-session-1",
        worktreePath,
        createdAt: "2026-06-25T10:00:00.000Z",
        updatedAt: "2026-06-25T10:00:00.000Z",
      }),
    );

    // A record an earlier phax wrote before $schema (version 1) still resumes,
    // and the refreshed record is written stamped, without a version.
    it("resumes a session record written before $schema and rewrites it stamped", async () => {
      const fs = makeFakeFileSystem();
      const recorded = {
        shortName,
        runId: "test-run-999",
        provider: "claude-code",
        sessionId: "headless-session-1",
        worktreePath,
        createdAt: "2026-06-25T10:00:00.000Z",
        updatedAt: "2026-06-25T10:00:00.000Z",
      };
      fs.impl.setFile(sessionRecordPath, JSON.stringify({ version: 1, ...recorded }));

      const result = await Effect.runPromise(
        prepareCodeReviewSession(makeInfo(), defaultConfig, {
          newSession: false,
          nowIso,
          reviewInstructions: bundled,
        }).pipe(Effect.provide(makeLayer(fs))),
      );

      expect(result.kind).toBe("ready");
      if (result.kind !== "ready") return;
      expect(result.mode).toBe("resume");
      expect(result.invocation.args).toEqual(["--resume", "headless-session-1"]);
      const rewritten: unknown = JSON.parse(fs.impl.getFile(sessionRecordPath) ?? "");
      expect(rewritten).toEqual({
        $schema: currentSchemaUrl("code-review-session"),
        ...recorded,
        updatedAt: nowIso,
      });
    });

    it("resumes the recorded session on the recorded provider, not the final phase's", async () => {
      const fs = makeFakeFileSystem();
      fs.impl.setFile(bindingPath, JSON.stringify(codexBinding));
      fs.impl.setFile(sessionRecordPath, headlessRecord);

      const result = await Effect.runPromise(
        prepareCodeReviewSession(makeInfo(), defaultConfig, {
          newSession: false,
          nowIso,
          reviewInstructions: bundled,
        }).pipe(Effect.provide(makeLayer(fs))),
      );

      expect(result.kind).toBe("ready");
      if (result.kind !== "ready") return;
      expect(result.mode).toBe("resume");
      expect(result.invocation.executable).toBe("claude");
      expect(result.invocation.args).toEqual(["--resume", "headless-session-1"]);
    });

    it("resumes without reading the final phase's binding", async () => {
      const fs = makeFakeFileSystem();
      fs.impl.setFile(sessionRecordPath, headlessRecord);

      const result = await Effect.runPromise(
        prepareCodeReviewSession(makeInfo(), defaultConfig, {
          newSession: false,
          nowIso,
          reviewInstructions: bundled,
        }).pipe(Effect.provide(makeLayer(fs))),
      );

      expect(result.kind).toBe("ready");
    });

    it("--new-session records a new session and leaves code-review.json as it was", async () => {
      const fs = makeFakeFileSystem();
      fs.impl.setFile(bindingPath, JSON.stringify(claudeBinding));
      fs.impl.setFile(sessionRecordPath, headlessRecord);
      fs.impl.setFile(reviewJsonPath, '{"findings":[]}');

      const result = await Effect.runPromise(
        prepareCodeReviewSession(makeInfo(), defaultConfig, {
          newSession: true,
          nowIso,
          reviewInstructions: bundled,
        }).pipe(Effect.provide(makeLayer(fs))),
      );

      expect(result.kind).toBe("ready");
      if (result.kind !== "ready") return;
      expect(result.mode).toBe("new");
      const recorded = JSON.parse(fs.impl.getFile(sessionRecordPath)!);
      expect(recorded.sessionId).toBe(result.invocation.args[1]);
      expect(recorded.sessionId).not.toBe("headless-session-1");
      expect(fs.impl.getFile(reviewJsonPath)).toBe('{"findings":[]}');
    });
  });

  it("unsupported provider for new session: returns kind 'unsupported', no session record", async () => {
    const fs = makeFakeFileSystem();
    fs.impl.setFile(bindingPath, JSON.stringify(codexBinding));
    fs.impl.setFile(reconciliationJsonPath, validReconciliationJson);

    const result = await Effect.runPromise(
      prepareCodeReviewSession(makeInfo(), defaultConfig, {
        newSession: false,
        nowIso,
        reviewInstructions: bundled,
      }).pipe(Effect.provide(makeLayer(fs))),
    );

    expect(result.kind).toBe("unsupported");
    if (result.kind !== "unsupported") return;
    expect(result.message).toMatch(/codex-cli/i);
    expect(result.message).toMatch(/does not support/i);

    // No session record persisted
    expect(fs.impl.getFile(sessionRecordPath)).toBeUndefined();
    // No prompt file leaked to the worktree on the unsupported path
    expect(fs.impl.getFile(promptFilePath)).toBeUndefined();
  });

  it("missing agent binding: returns kind 'refused'", async () => {
    const fs = makeFakeFileSystem();
    // No binding file

    const result = await Effect.runPromise(
      prepareCodeReviewSession(makeInfo(), defaultConfig, {
        newSession: false,
        nowIso,
        reviewInstructions: bundled,
      }).pipe(Effect.provide(makeLayer(fs))),
    );

    expect(result.kind).toBe("refused");
    if (result.kind !== "refused") return;
    expect(result.message).toMatch(/agent binding/i);
    expect(result.message).toContain(shortName);
  });
});

// A run directory written before phax wrote `$schema`: its phax-plan.json
// (version 1) still gives run info the branch, the title and the phases the
// review uses. Every document here is made up.
function legacyPlanPhase(id: string, title: string): Record<string, unknown> {
  return {
    id,
    title,
    model: "example-model",
    effort: "medium",
    planMarkdownAnchor: `#${id}`,
    plannedFilesToCreate: [],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    commit: { subject: `feat: ${id}`, body: "Example body." },
  };
}

describe("review info from a phax-plan.json written before $schema", () => {
  let legacyStateRoot: string;

  beforeEach(() => {
    legacyStateRoot = mkdtempSync(join(tmpdir(), "phax-legacy-review-"));
    const legacyRunPath = join(legacyStateRoot, "runs", "example.example-run");
    mkdirSync(join(legacyRunPath, "phase-02"), { recursive: true });
    const write = (path: string, doc: unknown) =>
      writeFileSync(join(legacyRunPath, path), JSON.stringify(doc, null, 2));
    write("run-status.json", {
      version: 1,
      namespace: "example",
      shortName: "example-run",
      runId: "run-0001",
      state: "review_open",
      createdAt: nowIso,
      updatedAt: nowIso,
      phasesCount: 2,
    });
    // A phase status written before $schema never noted its branch's base and
    // is refused, so the phase status here is a current one.
    write(
      "phase-02/status.json",
      phaseStatusFile({
        phaseId: "phase-02",
        phaseIndex: 1,
        state: "review_open",
        model: "example-model",
        effort: "medium",
        createdAt: nowIso,
        updatedAt: nowIso,
        branchName: "phax/example-run--phase-02",
        base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
        worktreePath: "/work/example-repo/worktrees/phase-02",
      }),
    );
    write("phax-plan.json", {
      version: 1,
      run: {
        shortName: "example-run",
        title: "Example Run",
        branch: "phax/example-run",
        requiredCommands: [],
      },
      phases: [legacyPlanPhase("phase-01", "First"), legacyPlanPhase("phase-02", "Second")],
    });
  });

  afterEach(() => {
    rmSync(legacyStateRoot, { recursive: true, force: true });
  });

  it("loads the plan's branch, title and phases", () => {
    const shortNameValue = Result.getOrThrow(decodeShortName("example-run"));
    const result = resolveRun("example", shortNameValue, legacyStateRoot);
    if (Result.isFailure(result)) throw new Error(result.failure);
    expect(result.success.branch).toBe("phax/example-run");
    expect(result.success.runTitle).toBe("Example Run");
    expect(result.success.planPhases).toEqual([
      { id: "phase-01", title: "First" },
      { id: "phase-02", title: "Second" },
    ]);
  });
});
