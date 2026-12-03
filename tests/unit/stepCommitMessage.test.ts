import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { buildCommitBody, gateLogTrailerValue, sequenceFromRecord } from "../../src/app/commit.js";
import { decodeClaudeSessionId, decodeWorktreePath } from "../../src/domain/branded.js";
import {
  isPhaseCommitMessage,
  stepCommitMessage,
  stepOfCommitMessage,
} from "../../src/domain/gate/stepCommit.js";
import type { BeforeGateEntry } from "../../src/schemas/gateAttribution.js";

// A protected writer's step commit message (spec gate-tolerances §5.29, §6
// step-commit surface): its subject, the body naming the files it wrote, and
// its trailers in order, never Phase-Id.

const RUN_PATH = "/work/state/runs/2612031200-totals";

const options = {
  stepId: "prune-debt",
  phase: { id: "p2", title: "Print order totals" },
  runId: "2612031200-totals",
  shortName: "totals",
  gateLog: gateLogTrailerValue(RUN_PATH, `${RUN_PATH}/phases/p2/checks-attempt-02.log`),
  written: ["debt-baseline.json", "src/totals.ts"],
};

const full = (message: { readonly subject: string; readonly body: string }) =>
  `${message.subject}\n\n${message.body}\n`;

describe("stepCommitMessage", () => {
  it("names the step and the phase in its subject, the files it wrote in its body, then the trailers in order", () => {
    const message = stepCommitMessage(options);

    expect(message.subject).toBe("chore(phax): prune-debt after p2");
    expect(message.body).toBe(
      [
        "Files written by the before-gate step prune-debt: debt-baseline.json, src/totals.ts",
        "",
        "---",
        "",
        "Run-Id: 2612031200-totals",
        "Short-Name: totals",
        "Phase-Title: Print order totals",
        "Phax-Before-Gate: prune-debt",
        "Gate-Log: phases/p2/checks-attempt-02.log",
      ].join("\n"),
    );
  });

  it("never carries Phase-Id, so no reader takes it for the phase's own commit", () => {
    const { body } = stepCommitMessage(options);

    expect(body).not.toMatch(/^Phase-Id:/m);
    expect(body).not.toMatch(/^(Model|Effort|Session-Id):/m);
  });
});

describe("reading a commit message back", () => {
  const phaseMessage = {
    subject: "feat(totals): print order totals",
    body: buildCommitBody({
      phase: {
        id: "p2",
        title: "Print order totals",
        model: "claude-sonnet-5-5",
        effort: "medium",
        planMarkdownAnchor: "#p2",
        plannedFilesToCreate: [],
        plannedFilesToEdit: [],
        optionalFilesToEdit: [],
        mode: "headless",
        acceptance: null,
        testLines: [],
        commit: { subject: "feat(totals): print order totals", body: "Made-up body." },
      },
      worktreePath: Result.getOrThrow(decodeWorktreePath("/work/wt")),
      phaseFolderPath: `${RUN_PATH}/p2`,
      runId: "2612031200-totals",
      shortName: "totals",
      sessionId: Result.getOrThrow(decodeClaudeSessionId("3f2b9c1e-6a4d-4e8f-9b21-7c5d0e8a1f42")),
      gateLogPath: null,
      repoRoot: "/work/shop",
      runPath: RUN_PATH,
    }),
  };

  it("reads the step a step commit of the run names", () => {
    expect(stepOfCommitMessage(full(stepCommitMessage(options)), "2612031200-totals")).toBe(
      "prune-debt",
    );
  });

  it("reads no step from another run's step commit, nor from the phase commit", () => {
    expect(stepOfCommitMessage(full(stepCommitMessage(options)), "2612031300-other")).toBeNull();
    expect(stepOfCommitMessage(full(phaseMessage), "2612031200-totals")).toBeNull();
  });

  it("tells the phase commit of the run's phase from its step commits", () => {
    expect(isPhaseCommitMessage(full(phaseMessage), "2612031200-totals", "p2")).toBe(true);
    expect(isPhaseCommitMessage(full(phaseMessage), "2612031200-totals", "p3")).toBe(false);
    expect(isPhaseCommitMessage(full(stepCommitMessage(options)), "2612031200-totals", "p2")).toBe(
      false,
    );
  });
});

describe("sequenceFromRecord", () => {
  const time = { kind: "measured", startedAt: "2026-12-03T12:00:00.000Z", durationMs: 10 } as const;
  const tree = (n: number) => String(n).repeat(40);

  it("takes the first writer's tree as the phase tree, and each writer's tree after from the next one's tree before", () => {
    const entries: BeforeGateEntry[] = [
      { id: "fmt", command: "fmt", exitCode: 0, changed: ["src/totals.ts"], time, outcome: "pass" },
      {
        id: "prune-a",
        command: "prune a",
        exitCode: 0,
        changed: ["a-baseline.json"],
        time,
        outcome: "accepted",
        treeBefore: tree(1),
        written: [{ path: "a-baseline.json", blob: tree(7) }],
      },
      {
        id: "prune-b",
        command: "prune b",
        exitCode: 0,
        changed: [],
        time,
        outcome: "accepted",
        treeBefore: tree(2),
        written: [],
      },
      {
        id: "prune-c",
        command: "prune c",
        exitCode: 0,
        changed: ["c-baseline.json"],
        time,
        outcome: "accepted",
        treeBefore: tree(2),
        written: [{ path: "c-baseline.json", blob: null }],
      },
    ];

    expect(sequenceFromRecord(entries)).toEqual({
      phaseTree: tree(1),
      steps: [
        { id: "prune-a", tree: tree(2), written: ["a-baseline.json"] },
        { id: "prune-c", tree: null, written: ["c-baseline.json"] },
      ],
    });
  });

  it("answers null when no writer ran", () => {
    expect(
      sequenceFromRecord([
        { id: "fmt", command: "fmt", exitCode: 0, changed: [], time, outcome: "pass" },
      ]),
    ).toBeNull();
  });
});
