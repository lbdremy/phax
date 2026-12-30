import { describe, expect, it } from "vitest";
import {
  assembleRecord,
  selectRecordArtifacts,
  type AssembleRecordInput,
} from "../../src/domain/records/assemble.js";
import { UNAVAILABLE_TOKEN_USAGE } from "../../src/schemas/runRecord.js";

const baseInput: AssembleRecordInput = {
  runId: "entire-checkpoint-spike-1786807559589",
  phaseId: "phase-01",
  files: ["prompt.md", "diff.patch", "status.json", "output.jsonl"],
  transcriptEnabled: true,
  model: "claude-sonnet-5",
  effort: "high",
  gateProfile: "standard",
  finish: { id: null },
  provider: "claude-code",
  outcome: "committed",
  usage: UNAVAILABLE_TOKEN_USAGE,
  verifiedSurfaces: [],
  acceptance: null,
  mode: "headless",
  stop: null,
};

const HELD_STOP = {
  cause: "held",
  outcome: "corrected",
  reviewCommit: "2".repeat(40),
  closedBy: { name: "Ada Example", email: "ada@example.test" },
  sessions: [
    {
      provider: "codex-cli",
      model: "gpt-5.5",
      effort: "high",
      sessionId: "X0",
      origin: "builder",
      transcript: { status: "captured", sha256: "a".repeat(64) },
    },
  ],
} as const;

// A stopped phase's folder: the agent's work beside the stop's files,
// interactive-transcripts/ included.
const STOPPED_FILES = [
  "agent-binding.json",
  "closing-turn-01.jsonl",
  "correction-handoff.md",
  "diff.patch",
  "first-turn-01.jsonl",
  "interactive-session.json",
  "interactive-transcripts",
  "output.jsonl",
  "phase-handoff.md",
  "review-seed.md",
];

describe("assembleRecord", () => {
  it("assembles a full record when transcript is enabled and output.jsonl is present", () => {
    const { manifest, artifactPaths } = assembleRecord(baseInput);
    expect(manifest.shape).toBe("full");
    expect(artifactPaths).toContain("output.jsonl");
  });

  it("assembles a skeleton when transcript is disabled, even if output.jsonl is present", () => {
    const { manifest, artifactPaths } = assembleRecord({ ...baseInput, transcriptEnabled: false });
    expect(manifest.shape).toBe("skeleton");
    expect(artifactPaths).not.toContain("output.jsonl");
  });

  it("assembles a skeleton when the provider produced no output.jsonl, whatever the toggle", () => {
    const files = baseInput.files.filter((f) => f !== "output.jsonl");
    const { manifest, artifactPaths } = assembleRecord({
      ...baseInput,
      transcriptEnabled: true,
      files,
    });
    expect(manifest.shape).toBe("skeleton");
    expect(artifactPaths).not.toContain("output.jsonl");
  });

  it("carries an archived failure's log only with transcripts on, and never its archived transcript", () => {
    const files = [...baseInput.files, "agent-error.failed-01.log", "output.failed-01.jsonl"];
    const on = assembleRecord({ ...baseInput, files, transcriptEnabled: true }).artifactPaths;
    expect(on).toContain("agent-error.failed-01.log");
    expect(on).not.toContain("output.failed-01.jsonl");
    const off = assembleRecord({ ...baseInput, files, transcriptEnabled: false }).artifactPaths;
    expect(off).not.toContain("agent-error.failed-01.log");
    expect(off).not.toContain("output.failed-01.jsonl");
  });

  const SEVERAL_ATTEMPTS = [
    "prompt.md",
    "diff.patch",
    "status.json",
    "checks-attempt-01.log",
    "checks-attempt-02.log",
    "checks-attempt-03.log",
  ];

  it("carries every checks-attempt-NN.log from a phase that took several fix-loop attempts, with transcripts on", () => {
    const { artifactPaths, manifest } = assembleRecord({
      ...baseInput,
      files: SEVERAL_ATTEMPTS,
      transcriptEnabled: true,
    });
    expect(artifactPaths).toEqual([
      "checks-attempt-01.log",
      "checks-attempt-02.log",
      "checks-attempt-03.log",
      "diff.patch",
      "prompt.md",
      "status.json",
    ]);
    // No output.jsonl: the shape stays skeleton, but the toggle keeps the logs.
    expect(manifest.shape).toBe("skeleton");
  });

  it("carries no checks-attempt-NN.log with transcripts off", () => {
    const { artifactPaths } = assembleRecord({
      ...baseInput,
      files: SEVERAL_ATTEMPTS,
      transcriptEnabled: false,
    });
    expect(artifactPaths).toEqual(["diff.patch", "prompt.md", "status.json"]);
  });

  it("carries none of a vibe turn's export directories", () => {
    const { artifactPaths } = assembleRecord({
      ...baseInput,
      files: [
        ...baseInput.files,
        "output.vibe-export",
        "fix-attempt-01.jsonl",
        "fix-attempt-01.vibe-export",
      ],
    });
    expect(artifactPaths).toEqual([
      "diff.patch",
      "fix-attempt-01.jsonl",
      "output.jsonl",
      "prompt.md",
      "status.json",
    ]);
  });

  it("records the source sha as a back-reference when the phase committed", () => {
    const { manifest } = assembleRecord({ ...baseInput, sourceSha: "a726aff" });
    expect(manifest.sourceSha).toBe("a726aff");
  });

  it("omits the source sha for a phase that ended without a commit", () => {
    const { manifest } = assembleRecord({ ...baseInput, outcome: "failed" });
    expect(manifest.sourceSha).toBeUndefined();
  });

  it("carries the runId and phaseId as the record key", () => {
    const { manifest } = assembleRecord(baseInput);
    expect(manifest.runId).toBe(baseInput.runId);
    expect(manifest.phaseId).toBe(baseInput.phaseId);
  });

  it("carries the declared-unavailable usage through unchanged", () => {
    const { manifest } = assembleRecord(baseInput);
    expect(manifest.usage).toEqual(UNAVAILABLE_TOKEN_USAGE);
  });

  it("copies verifiedSurfaces verbatim into the manifest", () => {
    const { manifest } = assembleRecord({
      ...baseInput,
      verifiedSurfaces: ["local", "product"],
    });
    expect(manifest.verifiedSurfaces).toEqual(["local", "product"]);
  });

  it("carries none of a stop's files, so a held phase's record holds only the agent's work", () => {
    const files = [
      "agent-binding.json",
      "checks-attempt-01.log",
      "closing-turn-01.jsonl",
      "closing-turn-01-retry.jsonl",
      "correction-handoff.md",
      "correction-reconciliation.json",
      "correction-reconciliation.md",
      "diff.patch",
      "file-reconciliation.json",
      "gate-attribution.json",
      "interactive-session.json",
      "output.jsonl",
      "phase-handoff.md",
      "refused-turn-01",
      "review-diff.patch",
      "review-gate",
      "review-seed.md",
      "review-stop.closing.json",
    ];
    const { artifactPaths, manifest } = assembleRecord({ ...baseInput, files });
    expect(artifactPaths).toEqual([
      "agent-binding.json",
      "checks-attempt-01.log",
      "diff.patch",
      "file-reconciliation.json",
      "gate-attribution.json",
      "output.jsonl",
      "phase-handoff.md",
    ]);
    expect(manifest.shape).toBe("full");
  });

  it.each([
    [true, "full", ["agent-binding.json", "diff.patch", "output.jsonl", "phase-handoff.md"]],
    [false, "skeleton", ["agent-binding.json", "diff.patch", "phase-handoff.md"]],
  ] as const)(
    "with transcripts %s, decides only about output.jsonl and never carries interactive-transcripts/ or another stop file",
    (transcriptEnabled, shape, expected) => {
      const { artifactPaths, manifest } = assembleRecord({
        ...baseInput,
        files: STOPPED_FILES,
        transcriptEnabled,
        stop: HELD_STOP,
      });
      expect(artifactPaths).toEqual(expected);
      expect(manifest.shape).toBe(shape);
    },
  );

  it("writes the phase's mode and stop into the manifest, after its acceptance role", () => {
    const { manifest } = assembleRecord({ ...baseInput, stop: HELD_STOP });
    expect(manifest.mode).toBe("headless");
    expect(manifest.stop).toEqual(HELD_STOP);
    const keys = Object.keys(manifest);
    expect(keys.slice(keys.indexOf("acceptance"))).toEqual(["acceptance", "mode", "stop"]);
    expect(assembleRecord({ ...baseInput, mode: "interactive" }).manifest).toMatchObject({
      mode: "interactive",
      stop: null,
    });
  });

  it("does not mutate the input files array", () => {
    const files = ["b.log", "a.log"];
    const frozen = Object.freeze([...files]);
    expect(() =>
      assembleRecord({ ...baseInput, files: frozen, transcriptEnabled: false }),
    ).not.toThrow();
  });
});

describe("selectRecordArtifacts", () => {
  const TRANSCRIPTS: ReadonlySet<string> = new Set(["output.jsonl", "retry-output.jsonl"]);
  const RETRIED = ["prompt.md", "retry-output.jsonl", "output.jsonl", "retry-prompt.md"];

  it("keeps every transcript in the set together, and only then is the record full", () => {
    expect(selectRecordArtifacts(RETRIED, true, TRANSCRIPTS)).toEqual({
      shape: "full",
      artifactPaths: ["output.jsonl", "prompt.md", "retry-output.jsonl", "retry-prompt.md"],
    });
  });

  it("drops every transcript in the set together when transcripts are off", () => {
    expect(selectRecordArtifacts(RETRIED, false, TRANSCRIPTS)).toEqual({
      shape: "skeleton",
      artifactPaths: ["prompt.md", "retry-prompt.md"],
    });
  });

  it("is full when any one transcript of the set is present", () => {
    expect(selectRecordArtifacts(["prompt.md", "retry-output.jsonl"], true, TRANSCRIPTS)).toEqual({
      shape: "full",
      artifactPaths: ["prompt.md", "retry-output.jsonl"],
    });
  });

  it("places the acceptance role in the manifest after verifiedSurfaces", () => {
    const acceptance = { role: "acceptance", passedBy: "phase-04" } as const;
    const { manifest } = assembleRecord({ ...baseInput, acceptance });
    expect(manifest.acceptance).toEqual(acceptance);
    const keys = Object.keys(manifest);
    expect(keys.indexOf("acceptance")).toBe(keys.indexOf("verifiedSurfaces") + 1);
    expect(assembleRecord(baseInput).manifest.acceptance).toBeNull();
  });

  it("a phase record carries no retry-output.jsonl, which is outside its allowlist", () => {
    for (const transcriptEnabled of [true, false]) {
      const { artifactPaths } = assembleRecord({
        ...baseInput,
        files: ["output.jsonl", "retry-output.jsonl"],
        transcriptEnabled,
      });
      expect(artifactPaths).toEqual(transcriptEnabled ? ["output.jsonl"] : []);
    }
  });

  it("a phase record's shape is decided by output.jsonl alone", () => {
    const { manifest } = assembleRecord({
      ...baseInput,
      files: ["fix-attempt-01.jsonl", "handoff-generation.jsonl", "prompt.md"],
      transcriptEnabled: true,
    });
    expect(manifest.shape).toBe("skeleton");
  });
});
