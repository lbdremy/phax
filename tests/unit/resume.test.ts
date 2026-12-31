import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Effect, Result } from "effect";
import { decodeShortName } from "../../src/domain/branded.js";
import {
  findNextResumablePhase,
  inspectResumeOfRun,
  readOwedHandoffs,
  readRunHold,
} from "../../src/app/resume.js";
import type { RunReviewInfo } from "../../src/domain/runReviewInfo.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { FsError } from "../../src/ports/fs.js";
import { inspectResumeOnDisk } from "../helpers/inspectResume.js";
import { buildResumeInstructions } from "../../src/app/resumeInstructions.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { phaseStatus, phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";
import type { PhaseStatus, RunHold } from "../../src/schemas/status.js";

/** The four sections of a Markdown handoff an earlier release recorded. */
const LEGACY_SECTIONS = [
  "## What was delivered",
  "## Key decisions and why",
  "## Exact locations (file paths and exported names)",
  "## What the next phase needs to know",
] as const;

/** A Markdown handoff holding `sections`, each with one made-up fact. */
const markdownHandoff = (sections: readonly string[]): string =>
  `${sections.map((s) => `${s}\n\n- A made-up fact.`).join("\n\n")}\n`;

/** An accepted `phase-handoff` document's text, `overrides` laid over it. */
const handoffDocument = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify({
    $schema: currentSchemaUrl("phase-handoff"),
    delivered: ["src/app/exportInvoices.ts: the CSV export use case"],
    decisions: [],
    locations: [{ path: "src/app/exportInvoices.ts", names: ["exportInvoices"] }],
    mustKnow: [],
    deviations: [],
    deviationJustifications: [],
    ...overrides,
  });

function unwrap<T>(e: Result.Result<T, unknown>): T {
  if (Result.isFailure(e)) throw new Error("decode failed");
  return e.success;
}

const shortName = unwrap(decodeShortName("test-run"));
const now = new Date().toISOString();

function makeRunStatus(state: string, extra: Record<string, unknown> = {}): object {
  return {
    $schema: currentSchemaUrl("run-status"),
    namespace: "test-project",
    shortName: "test-run",
    runId: "test-run-123",
    state,
    createdAt: now,
    updatedAt: now,
    phasesCount: 1,
    hold: { selection: "none" },
    ...RECORDED_RUN,
    fix: null,
    ...extra,
  };
}

function makePhaseStatus(state: PhaseStatus["state"]): object {
  return phaseStatusFile({
    phaseId: "phase-01",
    phaseIndex: 0,
    state,
    model: "claude-sonnet-4-6",
    effort: "low",
    branchName: "ai/test-run--phase-01",
    base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    createdAt: now,
    updatedAt: now,
  });
}

function makePlanPhase(id: string) {
  return {
    id,
    title: `${id} title`,
    model: "claude-sonnet-4-6",
    effort: "low",
    planMarkdownAnchor: `#${id}`,
    plannedFilesToCreate: [],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    commit: { subject: `feat: ${id}`, body: `${id} body` },
  };
}

describe("buildResumeInstructions", () => {
  const base = {
    runPath: "/runs/my-run",
    shortName: "my-run",
    reason: "Gate checks failed",
    kind: "gates_exhausted" as const,
    phaseId: "phase-03",
    worktreePath: "/worktrees/my-run--phase-03",
    sessionId: "sess-abc123",
    now: new Date("2026-06-19T12:00:00.000Z"),
    platform: "other" as const,
  };

  it("gate-exhaustion body mentions re-running the gate and phax resume", () => {
    const md = buildResumeInstructions(base);
    expect(md).toContain("gate");
    expect(md).toContain("phax resume my-run");
  });

  it("gate-exhaustion body mentions phax reset-phase", () => {
    const md = buildResumeInstructions(base);
    expect(md).toContain("phax reset-phase my-run phase-03");
  });

  it("gate-exhaustion body does not include a reset time", () => {
    const md = buildResumeInstructions(base);
    expect(md).not.toContain("Reset time");
    expect(md).not.toContain("retry later");
  });

  it("rate-limit body is unchanged (no regression)", () => {
    const md = buildResumeInstructions({
      runPath: "/runs/my-run",
      shortName: "my-run",
      reason: "Rate limit",
      kind: "rate_limit",
      resetAt: "2026-06-12T00:00:00Z",
      phaseId: "phase-01",
      now: new Date("2026-06-19T12:00:00.000Z"),
      platform: "other",
    });
    expect(md).toContain("Reset time");
    expect(md).toContain("2026-06-12T00:00:00Z");
    expect(md).not.toContain("phax reset-phase");
  });
});

describe("findNextResumablePhase — the run's hold", () => {
  const planPhases = ["phase-01", "phase-02", "phase-03"].map((id) => ({ id, title: id }));
  const listed: RunHold = { selection: "listed", phases: ["phase-02"] };
  const none: RunHold = { selection: "none" };
  const statusOf = (
    phaseId: string,
    phaseIndex: number,
    state: PhaseStatus["state"],
    stop: PhaseStatus["stop"] = null,
  ): PhaseStatus =>
    phaseStatus({
      phaseId,
      phaseIndex,
      state,
      model: "gpt-6-luna",
      effort: "medium",
      branchName: `phax/invoice-export--${phaseId}`,
      base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      createdAt: now,
      updatedAt: now,
      stop,
    });

  it.each([
    {
      name: "a committed held phase whose stop is owed",
      phase02: statusOf("phase-02", 1, "committed"),
      hold: listed,
      expected: "phase-02",
    },
    {
      name: "a committed phase outside the hold: what follows its handoff is owed",
      phase02: statusOf("phase-02", 1, "committed"),
      hold: none,
      expected: "phase-02",
    },
    {
      name: "a committed held phase whose stop is closed: its cleanup is owed",
      phase02: statusOf("phase-02", 1, "committed", {
        cause: "held",
        status: "closed",
        outcome: "unchanged",
        closedBy: { name: "Ada Example", email: "ada@example.com" },
      }),
      hold: listed,
      expected: "phase-02",
    },
    {
      name: "a committed declared phase whose stop is closed: its cleanup is owed",
      phase02: statusOf("phase-02", 1, "committed", {
        cause: "declared",
        status: "closed",
        outcome: "unchanged",
        closedBy: { name: "Ada Example", email: "ada@example.com" },
      }),
      hold: none,
      expected: "phase-02",
    },
    {
      name: "a cleaned-up held phase",
      phase02: statusOf("phase-02", 1, "cleaned_up"),
      hold: listed,
      expected: "phase-03",
    },
  ])("$name → $expected", ({ phase02, hold, expected }) => {
    const statuses = [statusOf("phase-01", 0, "cleaned_up"), phase02];
    expect(findNextResumablePhase(statuses, planPhases, hold, new Set())?.phaseId).toBe(expected);
  });

  it("never holds the final phase: a committed final phase is resumable as before", () => {
    const statuses = [
      statusOf("phase-01", 0, "cleaned_up"),
      statusOf("phase-02", 1, "cleaned_up"),
      statusOf("phase-03", 2, "committed"),
    ];
    const all: RunHold = { selection: "listed", phases: ["phase-03"] };
    expect(findNextResumablePhase(statuses, planPhases, all, new Set())?.phaseId).toBe("phase-03");
  });

  it.each([
    {
      name: "a committed phase owing its handoff",
      owed: ["phase-02"],
      hold: none,
      expected: { phaseId: "phase-02", owedStep: "handoff" },
    },
    {
      name: "a committed phase whose handoff is valid, its record and cleanup owed",
      owed: [],
      hold: none,
      expected: { phaseId: "phase-02", owedStep: "post-handoff" },
    },
    {
      name: "a committed held phase whose handoff is valid: its stop, not its cleanup, is owed",
      owed: [],
      hold: listed,
      expected: { phaseId: "phase-02", owedStep: "none" },
    },
    {
      name: "a later phase owing its handoff",
      owed: ["phase-03"],
      hold: none,
      expected: { phaseId: "phase-02", owedStep: "post-handoff" },
    },
  ])("$name → $expected.phaseId", ({ owed, hold, expected }) => {
    const statuses = [statusOf("phase-01", 0, "cleaned_up"), statusOf("phase-02", 1, "committed")];
    expect(findNextResumablePhase(statuses, planPhases, hold, new Set(owed))).toMatchObject(
      expected,
    );
  });

  // An older phax read a non-final `committed` phase as finished and resumed
  // past it, leaving it `committed` while later phases ran: it owes nothing.
  it.each([
    {
      name: "a valid handoff, the next phase rate-limited",
      owed: [],
      phase02: statusOf("phase-02", 1, "rate_limited"),
      expected: "phase-02",
    },
    {
      name: "a missing handoff, the next phase rate-limited",
      owed: ["phase-01"],
      phase02: statusOf("phase-02", 1, "rate_limited"),
      expected: "phase-02",
    },
    {
      name: "a valid handoff, the next phase cleaned up",
      owed: [],
      phase02: statusOf("phase-02", 1, "cleaned_up"),
      expected: "phase-03",
    },
  ])(
    "a committed phase left behind by an older phax, $name → $expected, owing nothing",
    ({ owed, phase02, expected }) => {
      const statuses = [statusOf("phase-01", 0, "committed"), phase02];
      expect(findNextResumablePhase(statuses, planPhases, none, new Set(owed))).toMatchObject({
        phaseId: expected,
        owedStep: "none",
      });
    },
  );

  it("a committed final phase owes nothing after its handoff: completion re-enters it", () => {
    const statuses = [
      statusOf("phase-01", 0, "cleaned_up"),
      statusOf("phase-02", 1, "cleaned_up"),
      statusOf("phase-03", 2, "committed"),
    ];
    expect(findNextResumablePhase(statuses, planPhases, none, new Set())).toMatchObject({
      phaseId: "phase-03",
      owedStep: "none",
    });
  });

  it("an owed handoff makes only a committed phase resumable", () => {
    const statuses = [statusOf("phase-01", 0, "cleaned_up"), statusOf("phase-02", 1, "cleaned_up")];
    expect(
      findNextResumablePhase(statuses, planPhases, none, new Set(["phase-01", "phase-02"]))
        ?.phaseId,
    ).toBe("phase-03");
  });
});

describe("inspectResume", () => {
  let stateRoot: string;
  let runPath: string;

  beforeEach(() => {
    stateRoot = mkdtempSync(join(tmpdir(), "phax-resume-test-"));
    runPath = join(stateRoot, "runs", "test-project.test-run");
    mkdirSync(runPath, { recursive: true });
    mkdirSync(join(runPath, "phase-01"), { recursive: true });
  });

  afterEach(() => {
    rmSync(stateRoot, { recursive: true, force: true });
  });

  // A committed phase whose handoff turn finished: its run-folder copy has
  // every required section.
  function writeValidHandoff(phaseId: string): void {
    writeFileSync(join(runPath, phaseId, "phase-handoff.md"), markdownHandoff(LEGACY_SECTIONS));
  }

  it("refuses runs in created state with reason=created", async () => {
    writeFileSync(join(runPath, "run-status.json"), JSON.stringify(makeRunStatus("created")));
    writeFileSync(
      join(runPath, "phase-01", "status.json"),
      JSON.stringify(makePhaseStatus("pending")),
    );

    const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isSuccess(result)) throw new Error("expected refusal");
    expect(result.failure.reason).toBe("created");
    expect(result.failure.message).toContain("test-run");
    expect(result.failure.message).toContain("not been started");
  });

  it("refuses runs in failed state with reason=failed", async () => {
    writeFileSync(
      join(runPath, "run-status.json"),
      JSON.stringify(makeRunStatus("failed", { lastError: "gate check failed" })),
    );
    writeFileSync(
      join(runPath, "phase-01", "status.json"),
      JSON.stringify(makePhaseStatus("failed")),
    );

    const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isSuccess(result)) throw new Error("expected refusal");
    expect(result.failure.reason).toBe("failed");
    expect(result.failure.message).toContain("test-run");
    expect(result.failure.message).toContain("failed");
    expect(result.failure.message).toContain("phax reset-phase test-run");
  });

  it("names the failed phase's reset, then the resume, when one phase failed", async () => {
    writeFileSync(
      join(runPath, "run-status.json"),
      JSON.stringify(
        makeRunStatus("failed", {
          stoppedReason: "planned_no_changes",
          lastError: "phase `phase-01` planned file changes and made none",
        }),
      ),
    );
    writeFileSync(
      join(runPath, "phase-01", "status.json"),
      JSON.stringify(makePhaseStatus("failed")),
    );

    const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

    if (Result.isSuccess(result)) throw new Error("expected refusal");
    expect(result.failure.message).toBe(
      [
        "run `test-run` failed and cannot be resumed",
        "help: run `phax reset-phase test-run phase-01 --yes`, then `phax resume test-run --yes`",
      ].join("\n"),
    );
  });

  it("refuses runs in review_open state with reason=review_open", async () => {
    writeFileSync(join(runPath, "run-status.json"), JSON.stringify(makeRunStatus("review_open")));
    writeFileSync(
      join(runPath, "phase-01", "status.json"),
      JSON.stringify(makePhaseStatus("review_open")),
    );

    const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isSuccess(result)) throw new Error("expected refusal");
    expect(result.failure.reason).toBe("review_open");
    // What to run next is the answer's steps, not the sentence.
    expect(result.failure.message).toBe(`run \`${shortName}\` is open for review`);
  });

  it("allows runs in rate_limited state", async () => {
    writeFileSync(join(runPath, "run-status.json"), JSON.stringify(makeRunStatus("rate_limited")));
    writeFileSync(
      join(runPath, "phase-01", "status.json"),
      JSON.stringify(makePhaseStatus("rate_limited")),
    );

    const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result)) throw new Error("expected decision");
    expect(result.success.fromState).toBe("rate_limited");
    expect(result.success.nextPhaseId).toBe("phase-01");
  });

  it("phase-01 skipped + phase-02 not yet on disk → resumes from phase-02", async () => {
    // Scenario: phase-01 had no changes (skipped), phase-02 folder doesn't exist yet.
    // The plan lists both phases; inspectResume should find phase-02 as the next resumable.
    const plan = {
      version: 1,
      run: {
        shortName: "test-run",
        title: "Test run",
        branch: "ai/test-run",
        requiredCommands: [],
      },
      phases: [
        {
          id: "phase-01",
          title: "Phase 01",
          model: "claude-sonnet-4-6",
          effort: "low",
          planMarkdownAnchor: "#phase-01",
          plannedFilesToCreate: [],
          plannedFilesToEdit: [],
          optionalFilesToEdit: [],
          commit: { subject: "feat: phase-01", body: "Phase 01 body" },
        },
        {
          id: "phase-02",
          title: "Phase 02",
          model: "claude-sonnet-4-6",
          effort: "low",
          planMarkdownAnchor: "#phase-02",
          plannedFilesToCreate: [],
          plannedFilesToEdit: [],
          optionalFilesToEdit: [],
          commit: { subject: "feat: phase-02", body: "Phase 02 body" },
        },
      ],
    };
    writeFileSync(join(runPath, "phax-plan.json"), JSON.stringify(plan));
    writeFileSync(
      join(runPath, "run-status.json"),
      JSON.stringify(makeRunStatus("interrupted", { stoppedReason: "no_changes", phasesCount: 2 })),
    );
    // phase-01 is skipped (terminal); phase-02 folder doesn't exist
    writeFileSync(
      join(runPath, "phase-01", "status.json"),
      JSON.stringify({ ...makePhaseStatus("skipped"), phaseId: "phase-01", phaseIndex: 0 }),
    );

    const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result))
      throw new Error(`expected decision, got: ${result.failure.message}`);
    expect(result.success.nextPhaseId).toBe("phase-02");
    expect(result.success.nextPhaseIndex).toBe(1);
    expect(result.success.skippedPhaseIds).toContain("phase-01");
  });

  it("phase-01 skipped + phase-02 skipped + phase-03 not yet on disk → resumes from phase-03", async () => {
    const plan = {
      version: 1,
      run: {
        shortName: "test-run",
        title: "Test run",
        branch: "ai/test-run",
        requiredCommands: [],
      },
      phases: [makePlanPhase("phase-01"), makePlanPhase("phase-02"), makePlanPhase("phase-03")],
    };
    writeFileSync(join(runPath, "phax-plan.json"), JSON.stringify(plan));
    writeFileSync(
      join(runPath, "run-status.json"),
      JSON.stringify(makeRunStatus("interrupted", { stoppedReason: "no_changes", phasesCount: 3 })),
    );

    const makeSkippedStatus = (id: string, index: number) =>
      JSON.stringify(
        phaseStatusFile({
          phaseId: id,
          phaseIndex: index,
          state: "skipped",
          model: "claude-sonnet-4-6",
          effort: "low",
          branchName: `ai/test-run--${id}`,
          base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
          createdAt: now,
          updatedAt: now,
        }),
      );

    mkdirSync(join(runPath, "phase-02"), { recursive: true });
    writeFileSync(join(runPath, "phase-01", "status.json"), makeSkippedStatus("phase-01", 0));
    writeFileSync(join(runPath, "phase-02", "status.json"), makeSkippedStatus("phase-02", 1));
    // phase-03 folder does not exist

    const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result))
      throw new Error(`expected decision, got: ${result.failure.message}`);
    expect(result.success.nextPhaseId).toBe("phase-03");
    expect(result.success.nextPhaseIndex).toBe(2);
    expect(result.success.skippedPhaseIds).toEqual(["phase-01", "phase-02"]);
  });

  it("final phase left committed on an interrupted run (artifact-completion pause) → resumes from it", async () => {
    // ArtifactCompletionFailed leaves the run `interrupted` and the FINAL phase
    // `committed` (commit + handoff already landed; only the completion step
    // remains). `committed` is terminal for non-final phases, so the resume scan
    // must special-case the final phase or the pause is unreachable.
    const plan = {
      version: 1,
      run: {
        shortName: "test-run",
        title: "Test run",
        branch: "ai/test-run",
        requiredCommands: [],
      },
      phases: [makePlanPhase("phase-01")],
    };
    writeFileSync(join(runPath, "phax-plan.json"), JSON.stringify(plan));
    writeFileSync(
      join(runPath, "run-status.json"),
      JSON.stringify(
        makeRunStatus("interrupted", {
          stoppedReason: "artifact_completion_failed",
          lastError: 'Artifact completion failed for phase "phase-01": boom',
        }),
      ),
    );
    writeFileSync(
      join(runPath, "phase-01", "status.json"),
      JSON.stringify({ ...makePhaseStatus("committed"), commitHash: "abc1234" }),
    );
    writeValidHandoff("phase-01");

    const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result))
      throw new Error(`expected decision, got: ${result.failure.message}`);
    expect(result.success.fromState).toBe("interrupted");
    expect(result.success.nextPhaseId).toBe("phase-01");
    expect(result.success.nextPhaseIndex).toBe(0);
  });

  it("a non-final committed phase with a valid handoff → resumes from it, owing its record and cleanup", async () => {
    // A non-final phase moves on to its cleanup in the invocation that
    // validates its handoff, so a persisted `committed` one outside the hold
    // had its handoff written by hand: its record and cleanup never ran.
    const plan = {
      version: 1,
      run: {
        shortName: "test-run",
        title: "Test run",
        branch: "ai/test-run",
        requiredCommands: [],
      },
      phases: [makePlanPhase("phase-01"), makePlanPhase("phase-02")],
    };
    writeFileSync(join(runPath, "phax-plan.json"), JSON.stringify(plan));
    writeFileSync(
      join(runPath, "run-status.json"),
      JSON.stringify(makeRunStatus("interrupted", { phasesCount: 2 })),
    );
    // phase-01 committed (non-final) with no worktree recorded; phase-02
    // folder does not exist.
    writeFileSync(
      join(runPath, "phase-01", "status.json"),
      JSON.stringify({ ...makePhaseStatus("committed"), phaseId: "phase-01", phaseIndex: 0 }),
    );
    writeValidHandoff("phase-01");

    const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isFailure(result))
      throw new Error(`expected decision, got: ${result.failure.message}`);
    expect(result.success.nextPhaseId).toBe("phase-01");
    expect(result.success.nextPhaseIndex).toBe(0);
    expect(result.success.owedStep).toBe("post-handoff");
  });

  it("a non-final committed phase with a valid handoff and a gone worktree is resumed, not refused", async () => {
    // Its cleanup has nothing left to clean, so the gone worktree is no
    // reason to refuse.
    const plan = {
      version: 1,
      run: {
        shortName: "test-run",
        title: "Test run",
        branch: "ai/test-run",
        requiredCommands: [],
      },
      phases: [makePlanPhase("phase-01"), makePlanPhase("phase-02")],
    };
    writeFileSync(join(runPath, "phax-plan.json"), JSON.stringify(plan));
    writeFileSync(
      join(runPath, "run-status.json"),
      JSON.stringify(makeRunStatus("running", { phasesCount: 2 })),
    );
    writeFileSync(
      join(runPath, "phase-01", "status.json"),
      JSON.stringify({
        ...makePhaseStatus("committed"),
        worktreePath: join(stateRoot, "worktrees", "test-run--phase-01"),
      }),
    );
    writeValidHandoff("phase-01");

    const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

    if (Result.isFailure(result))
      throw new Error(`expected decision, got: ${result.failure.message}`);
    expect(result.success).toMatchObject({ nextPhaseId: "phase-01", owedStep: "post-handoff" });
  });

  it("a non-final committed phase of the recorded hold, its stop owed → resumes from it", async () => {
    const plan = {
      version: 1,
      run: {
        shortName: "test-run",
        title: "Test run",
        branch: "ai/test-run",
        requiredCommands: [],
      },
      phases: [makePlanPhase("phase-01"), makePlanPhase("phase-02")],
    };
    writeFileSync(join(runPath, "phax-plan.json"), JSON.stringify(plan));
    writeFileSync(
      join(runPath, "run-status.json"),
      JSON.stringify(
        makeRunStatus("interrupted", {
          phasesCount: 2,
          stoppedReason: "hold_point_failed",
          hold: { selection: "listed", phases: ["phase-01"] },
        }),
      ),
    );
    writeFileSync(
      join(runPath, "phase-01", "status.json"),
      JSON.stringify({ ...makePhaseStatus("committed"), phaseId: "phase-01", phaseIndex: 0 }),
    );
    writeValidHandoff("phase-01");

    const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

    if (Result.isFailure(result))
      throw new Error(`expected decision, got: ${result.failure.message}`);
    expect(result.success.nextPhaseId).toBe("phase-01");
    expect(result.success.nextPhaseIndex).toBe(0);
  });

  describe("a committed phase owing its handoff", () => {
    // phase-01 of two committed on a running run, its handoff turn cut short.
    function writeOwingRun(
      phases: readonly string[],
      owing: { worktreePath?: string; claudeSessionId?: string },
    ): void {
      const plan = {
        version: 1,
        run: {
          shortName: "test-run",
          title: "Test run",
          branch: "ai/test-run",
          requiredCommands: [],
        },
        phases: phases.map(makePlanPhase),
      };
      writeFileSync(join(runPath, "phax-plan.json"), JSON.stringify(plan));
      writeFileSync(
        join(runPath, "run-status.json"),
        JSON.stringify(makeRunStatus("running", { phasesCount: phases.length })),
      );
      writeFileSync(
        join(runPath, "phase-01", "status.json"),
        JSON.stringify({
          ...makePhaseStatus("committed"),
          commitHash: "abc1234",
          ...owing,
        }),
      );
    }

    it("resumes from it when its worktree and session are recorded", async () => {
      const worktree = mkdtempSync(join(stateRoot, "wt-"));
      writeOwingRun(["phase-01", "phase-02"], {
        worktreePath: worktree,
        claudeSessionId: "sess-1",
      });

      const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

      if (Result.isFailure(result))
        throw new Error(`expected decision, got: ${result.failure.message}`);
      expect(result.success.nextPhaseId).toBe("phase-01");
      expect(result.success.owedStep).toBe("handoff");
    });

    it("a handoff lacking a section is still owed", async () => {
      const worktree = mkdtempSync(join(stateRoot, "wt-"));
      writeOwingRun(["phase-01", "phase-02"], {
        worktreePath: worktree,
        claudeSessionId: "sess-1",
      });
      writeFileSync(join(runPath, "phase-01", "phase-handoff.md"), "## What was delivered\n");

      const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

      if (Result.isFailure(result))
        throw new Error(`expected decision, got: ${result.failure.message}`);
      expect(result.success.nextPhaseId).toBe("phase-01");
    });

    it("refuses with the git worktree add remedy when its worktree is gone", async () => {
      const gone = join(stateRoot, "worktrees", "test-run--phase-01");
      writeOwingRun(["phase-01", "phase-02"], { worktreePath: gone, claudeSessionId: "sess-1" });

      const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

      if (Result.isSuccess(result)) throw new Error("expected refusal");
      expect(result.failure).toMatchObject({
        reason: "handoff_unrecoverable",
        message: [
          "phase `phase-01` of run `test-run` committed, but its handoff turn did not finish",
          `  its worktree \`${gone}\` no longer exists`,
          `help: restore it with \`git worktree prune\` then \`git worktree add ${gone} ai/test-run--phase-01\`, then run \`phax resume test-run --yes\`, and phax writes the handoff itself`,
        ].join("\n"),
      });
    });

    it("refuses naming the file to write by hand when its session id is gone", async () => {
      const worktree = mkdtempSync(join(stateRoot, "wt-"));
      writeOwingRun(["phase-01", "phase-02"], { worktreePath: worktree });

      const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

      if (Result.isSuccess(result)) throw new Error("expected refusal");
      expect(result.failure).toMatchObject({
        reason: "handoff_unrecoverable",
        message: [
          "phase `phase-01` of run `test-run` committed, but its handoff turn did not finish",
          "  no session id is recorded for it",
          `help: write \`${join(runPath, "phase-01", "phase-handoff.json")}\` by hand as a \`phase-handoff\` document (${currentSchemaUrl("phase-handoff")})`,
          "  then run `phax resume test-run --yes`",
        ].join("\n"),
      });
    });

    it("a final phase with both gone also names the git worktree add step", async () => {
      const gone = join(stateRoot, "worktrees", "test-run--phase-01");
      writeOwingRun(["phase-01"], { worktreePath: gone });

      const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

      if (Result.isSuccess(result)) throw new Error("expected refusal");
      expect(result.failure).toMatchObject({
        reason: "handoff_unrecoverable",
        message: [
          "phase `phase-01` of run `test-run` committed, but its handoff turn did not finish",
          `  its worktree \`${gone}\` no longer exists`,
          "  no session id is recorded for it",
          `help: write \`${join(runPath, "phase-01", "phase-handoff.json")}\` by hand as a \`phase-handoff\` document (${currentSchemaUrl("phase-handoff")})`,
          `  restore its worktree too, because completing the run needs it: \`git worktree prune\` then \`git worktree add ${gone} ai/test-run--phase-01\``,
          "  then run `phax resume test-run --yes`",
        ].join("\n"),
      });
    });

    it("a non-final phase with both gone names only the file", async () => {
      const gone = join(stateRoot, "worktrees", "test-run--phase-01");
      writeOwingRun(["phase-01", "phase-02"], { worktreePath: gone });

      const result = await inspectResumeOnDisk("test-project", shortName, stateRoot);

      if (Result.isSuccess(result)) throw new Error("expected refusal");
      expect(result.failure.reason).toBe("handoff_unrecoverable");
      expect(result.failure.message).not.toContain("git worktree add");
    });
  });
});

describe("readOwedHandoffs — a committed phase owes its handoff unless it holds a readable one", () => {
  const runPath = "/example/runs/test-project.test-run";
  const folder = `${runPath}/phase-01`;
  const committed = { phaseId: "phase-01", state: "committed", stop: null } as const;

  function owes(
    files: Readonly<Record<string, string>>,
    status: Pick<PhaseStatus, "phaseId" | "state" | "stop"> = committed,
  ): boolean {
    const fs = makeFakeFileSystem();
    for (const [name, content] of Object.entries(files))
      fs.impl.setFile(`${folder}/${name}`, content);
    const owed = Effect.runSync(readOwedHandoffs(runPath, [status]).pipe(Effect.provide(fs.layer)));
    return owed.has("phase-01");
  }

  const legacy = markdownHandoff(LEGACY_SECTIONS);

  it.each([
    ["a phase-handoff.json that decodes", { "phase-handoff.json": handoffDocument() }, false],
    [
      "a phase-handoff.json that decodes, beside a Markdown handoff lacking a section",
      { "phase-handoff.json": handoffDocument(), "phase-handoff.md": "## What was delivered\n" },
      false,
    ],
    [
      "no phase-handoff.json and a four-section phase-handoff.md (an earlier release's)",
      { "phase-handoff.md": legacy },
      false,
    ],
    [
      "no phase-handoff.json and a phase-handoff.md lacking a section",
      { "phase-handoff.md": markdownHandoff(LEGACY_SECTIONS.slice(0, 3)) },
      true,
    ],
    ["no handoff at all", {}, true],
    [
      "a phase-handoff.json that is not JSON, beside a four-section phase-handoff.md",
      { "phase-handoff.json": "{", "phase-handoff.md": legacy },
      true,
    ],
    [
      "a phase-handoff.json with an empty delivered, beside a four-section phase-handoff.md",
      { "phase-handoff.json": handoffDocument({ delivered: [] }), "phase-handoff.md": legacy },
      true,
    ],
    [
      "a phase-handoff.json with no $schema",
      { "phase-handoff.json": handoffDocument({ $schema: undefined }) },
      true,
    ],
    [
      "a phase-handoff.json with a key the document does not have",
      { "phase-handoff.json": handoffDocument({ summary: "Done." }) },
      true,
    ],
  ] as const)("%s → owed: %s", (_case, files, owed) => {
    expect(owes(files)).toBe(owed);
  });

  it("a phase that is not committed, or committed at a stop, owes nothing", () => {
    expect(owes({}, { ...committed, state: "cleaned_up" })).toBe(false);
    expect(owes({}, { ...committed, stop: { cause: "declared", status: "waiting" } })).toBe(false);
  });
});

describe("readRunHold", () => {
  const runPath = "/example/runs/test-project.test-run";
  const statusPath = `${runPath}/run-status.json`;

  function read(content: string) {
    const fs = makeFakeFileSystem();
    fs.impl.setFile(statusPath, content);
    return Effect.runSync(Effect.result(readRunHold(runPath).pipe(Effect.provide(fs.layer))));
  }

  it("reads the recorded hold through the FileSystem port", () => {
    const hold = { selection: "listed", phases: ["phase-02", "phase-04"] };
    expect(read(JSON.stringify(makeRunStatus("interrupted", { hold })))).toEqual(
      Result.succeed(hold),
    );
  });

  it("fails with an FsError naming the file when it is not JSON or not a run status", () => {
    const notJson = read("{");
    expect(Result.isFailure(notJson) && notJson.failure.message).toBe(
      `${statusPath}: not valid JSON`,
    );
    const withoutHold = { ...makeRunStatus("interrupted") } as Record<string, unknown>;
    delete withoutHold["hold"];
    const refused = read(JSON.stringify(withoutHold));
    if (Result.isSuccess(refused)) throw new Error("expected a refusal");
    expect(refused.failure).toBeInstanceOf(FsError);
  });
});

describe("inspectResumeOfRun", () => {
  const runPath = "/example/runs/test-project.test-run";
  const worktree = "/example/worktrees/test-project.test-run/phase-03";
  const statusOf = (phaseId: string, phaseIndex: number, state: PhaseStatus["state"]) =>
    phaseStatus({
      phaseId,
      phaseIndex,
      state,
      model: "claude-sonnet-4-6",
      effort: "low",
      branchName: `ai/test-run--${phaseId}`,
      base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      createdAt: now,
      updatedAt: now,
      ...(phaseId === "phase-03" ? { worktreePath: worktree } : {}),
    });

  function inspect(runState: string, statuses: readonly PhaseStatus[], files: string[] = []) {
    const info: RunReviewInfo = {
      namespace: "test-project",
      shortName: "test-run",
      runId: "test-run-123",
      runState,
      branch: "ai/test-run",
      runTitle: undefined,
      finalPhaseBranch: "ai/test-run--phase-03" as RunReviewInfo["finalPhaseBranch"],
      stateRoot: "/example",
      runPath,
      finalPhaseId: "phase-03",
      finalPhaseTitle: "phase-03",
      worktreePath: worktree,
      claudeSessionId: undefined,
      gateProfileId: "full",
      phaseStatuses: statuses,
      planPhases: ["phase-01", "phase-02", "phase-03"].map((id) => ({ id, title: id })),
      updatedAt: now,
      stoppedReason: undefined,
      lastError: undefined,
    };
    const fs = makeFakeFileSystem();
    for (const file of files) fs.impl.setFile(file, "");
    return Effect.runSync(
      inspectResumeOfRun(info, { selection: "none" }).pipe(Effect.provide(fs.layer)),
    );
  }

  it("counts the run's committed phases with the decision, for a run at review", () => {
    const inspection = inspect("review_open", [
      statusOf("phase-01", 0, "cleaned_up"),
      statusOf("phase-02", 1, "skipped"),
      statusOf("phase-03", 2, "review_open"),
    ]);
    expect(inspection.completedPhaseCount).toBe(2);
    expect(Result.isFailure(inspection.decision) && inspection.decision.failure.reason).toBe(
      "review_open",
    );
  });

  it("reads the worktrees through the FileSystem port: a gone one refuses its phase", () => {
    const statuses = [
      statusOf("phase-01", 0, "cleaned_up"),
      statusOf("phase-02", 1, "cleaned_up"),
      statusOf("phase-03", 2, "running"),
    ];
    const gone = inspect("interrupted", statuses);
    expect(Result.isFailure(gone.decision) && gone.decision.failure.reason).toBe(
      "missing_worktree",
    );
    const present = inspect("interrupted", statuses, [`${worktree}/.phax-context/plan.md`]);
    expect(Result.isSuccess(present.decision) && present.decision.success.nextPhaseId).toBe(
      "phase-03",
    );
  });
});
