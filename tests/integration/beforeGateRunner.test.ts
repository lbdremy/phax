import { existsSync } from "node:fs";
import { join } from "node:path";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import {
  HANDOFF,
  blobIdOf,
  fieldAt,
  runBeforeGateCase,
  type BeforeGateStepEntry,
  type StepScript,
} from "../helpers/beforeGateRun.js";

// How an attempt runs its before-gate steps (spec gate-tolerances §5.6, §5.7,
// §5.9, §5.22, §5.23, §5.30), frozen at executePlan's entry. Each case runs
// one phase end to end over a temporary repository whose step scripts append
// their name to a log outside the worktree.
//
// Acceptance tests: each carries `it.fails` until the before-gate runner lands.

const FMT: BeforeGateStepEntry = { id: "fmt", command: "node tools/fmt.mjs" };
const PRUNE_DEBT: BeforeGateStepEntry = {
  id: "prune-debt",
  command: "node tools/prune-debt.mjs",
  protectedWrites: ["debt-baseline.json"],
  runsFrom: ["tools/prune-debt.mjs"],
};
const GATE = "node tools/gate.mjs";

const UNFORMATTED = "export   const total =   42 ;\n";
const FORMATTED = "export const total = 42;\n";
const PRUNED_DEBT = '{"debt":["src/legacy.ts"]}\n';

const fmtScript = (script: Omit<StepScript, "logs"> = {}): StepScript => ({
  logs: "fmt",
  ...script,
});
const pruneDebtScript = (script: Omit<StepScript, "logs"> = {}): StepScript => ({
  logs: "prune-debt",
  ...script,
});
const gateScript = (script: Omit<StepScript, "logs"> = {}): StepScript => ({
  logs: "gate",
  ...script,
});

/** The phase turn: the agent's change and its handoff. */
const PHASE_TURN = {
  files: { "src/totals.ts": UNFORMATTED, ".phax-context/phase-handoff.md": HANDOFF },
};

const hex = expect.stringMatching(/^[0-9a-f]{7,64}$/);
const measured = expect.objectContaining({ kind: "measured" });

describe("the order of an attempt's steps (§5.9)", () => {
  it.fails(
    "runs the global step, then the profile's, and only then the first gate step",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [FMT],
        profileBeforeGate: [PRUNE_DEBT],
        gate: [GATE],
        scripts: {
          "tools/fmt.mjs": fmtScript(),
          "tools/prune-debt.mjs": pruneDebtScript(),
          "tools/gate.mjs": gateScript(),
        },
        turns: [PHASE_TURN],
      });

      expect(outcome.stepLog).toEqual(["fmt", "prune-debt", "gate"]);
    },
  );
});

describe("a step whose command is a list (§5.6)", () => {
  const OTHER = "other-baseline.json";
  const AFTER_PRUNE = '{"other":["b"]}\n';
  const AFTER_FORMAT = '{ "other": ["b"] }\n';

  it.fails(
    "runs each command in order with the step's rights and checks once, after the last",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [],
        profileBeforeGate: [
          {
            id: "prune-other",
            command: ["node a.mjs", "node b.mjs"],
            protectedWrites: [OTHER],
            runsFrom: ["a.mjs", "b.mjs"],
          },
        ],
        gate: [GATE],
        files: { [OTHER]: '{"other":["a","b"]}\n' },
        scripts: {
          // Stand for the spec's `other-tool prune` then `oxfmt other-baseline.json`.
          "a.mjs": { logs: "other-tool prune", writes: { [OTHER]: AFTER_PRUNE } },
          "b.mjs": { logs: "oxfmt other-baseline.json", writes: { [OTHER]: AFTER_FORMAT } },
          "tools/gate.mjs": gateScript(),
        },
        turns: [PHASE_TURN],
      });

      expect(outcome.stepLog).toEqual(["other-tool prune", "oxfmt other-baseline.json", "gate"]);
      // Neither command's write to its own protected file failed the attempt.
      expect(Result.isSuccess(outcome.result)).toBe(true);
      expect(outcome.attempts).toHaveLength(1);
      expect(outcome.file(OTHER)).toBe(AFTER_FORMAT);
      // One entry for the step: its changes were judged once, after its last command.
      expect(outcome.attempts[0]).toMatchObject({
        beforeGate: [
          {
            id: "prune-other",
            command: ["node a.mjs", "node b.mjs"],
            exitCode: 0,
            changed: [OTHER],
            outcome: "accepted",
          },
        ],
      });
    },
  );
});

describe("a command list whose first command exits 1 (§5.7)", () => {
  it.fails(
    "runs no later command or step, and the fix prompt names the step and its log",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [],
        profileBeforeGate: [
          {
            id: "prune-other",
            command: ["node a.mjs", "node b.mjs"],
            protectedWrites: ["other-baseline.json"],
            runsFrom: ["a.mjs", "b.mjs"],
          },
          PRUNE_DEBT,
        ],
        gate: [GATE],
        files: { "other-baseline.json": '{"other":["a","b"]}\n' },
        scripts: {
          "a.mjs": { logs: "other-tool prune", exit: 1 },
          "b.mjs": { logs: "oxfmt other-baseline.json" },
          "tools/prune-debt.mjs": pruneDebtScript(),
          "tools/gate.mjs": gateScript(),
        },
        turns: [PHASE_TURN, {}],
      });

      // The fix turn started after the first command alone had run.
      expect(outcome.turns[1]?.stepLog).toEqual(["other-tool prune"]);
      const fixPrompt = outcome.prompts[1] ?? "";
      expect(fixPrompt).toContain("prune-other");
      expect(fixPrompt).toContain("checks-attempt-01.before-gate.prune-other.log");
      expect(
        existsSync(join(outcome.phaseFolder, "checks-attempt-01.before-gate.prune-other.log")),
      ).toBe(true);
    },
  );
});

describe("a before-gate step that exits 1 (§5.23)", () => {
  it.fails(
    "fails the attempt into the fix loop with no later step run, naming the step and its log",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [FMT],
        profileBeforeGate: [PRUNE_DEBT],
        gate: [GATE],
        scripts: {
          "tools/fmt.mjs": fmtScript({ exit: 1 }),
          "tools/prune-debt.mjs": pruneDebtScript(),
          "tools/gate.mjs": gateScript(),
        },
        turns: [PHASE_TURN, {}],
      });

      // The fix turn started after `fmt` alone had run.
      expect(outcome.turns[1]?.stepLog).toEqual(["fmt"]);
      const fixPrompt = outcome.prompts[1] ?? "";
      expect(fixPrompt).toMatch(/\bfmt\b/);
      expect(fixPrompt).toContain("checks-attempt-01.before-gate.fmt.log");
      expect(existsSync(join(outcome.phaseFolder, "checks-attempt-01.before-gate.fmt.log"))).toBe(
        true,
      );
    },
  );
});

describe("a plain step that writes a protected file (§5.22)", () => {
  it.fails(
    "fails the attempt as a protected-paths failure naming the step and the path",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [FMT],
        profileBeforeGate: [],
        gate: [GATE],
        scripts: {
          "tools/fmt.mjs": fmtScript({ writes: { ".ruleset.json": '{"rules":[]}\n' } }),
          "tools/gate.mjs": gateScript(),
        },
        turns: [PHASE_TURN, {}],
      });

      expect(Result.isFailure(outcome.result)).toBe(true);
      expect(outcome.error).toMatchObject({
        failure: {
          failedStep: "protected-paths",
          protectedChanges: [expect.objectContaining({ path: ".ruleset.json", kind: "edited" })],
        },
      });
      // Attempt 1 judged `fmt`'s own change as a protected write.
      expect(outcome.attempts[0]).toMatchObject({
        beforeGate: [{ id: "fmt", exitCode: 0, changed: [".ruleset.json"], outcome: "protected" }],
      });
      const fixPrompt = outcome.prompts[1] ?? "";
      expect(fixPrompt).toContain(".ruleset.json");
      expect(fixPrompt).toMatch(/\bfmt\b/);
    },
  );
});

describe("the record of a phase passing on attempt 2 (§5.30)", () => {
  it.fails(
    "lists each before-gate step per attempt, and the writer with its tree and a blob per written path",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [FMT],
        profileBeforeGate: [PRUNE_DEBT],
        gate: [GATE],
        scripts: {
          "tools/fmt.mjs": fmtScript({ writes: { "src/totals.ts": FORMATTED } }),
          "tools/prune-debt.mjs": pruneDebtScript({
            writes: { "debt-baseline.json": PRUNED_DEBT },
          }),
          // The gate fails once, so the phase passes on attempt 2.
          "tools/gate.mjs": gateScript({ exit: "first-run" }),
        },
        turns: [PHASE_TURN, { files: { "src/totals.ts": UNFORMATTED } }],
      });

      expect(Result.isSuccess(outcome.result)).toBe(true);
      expect(outcome.attempts).toHaveLength(2);
      const blob = blobIdOf(PRUNED_DEBT);
      for (const attempt of outcome.attempts) {
        expect(attempt).toMatchObject({
          beforeGate: [
            {
              id: "fmt",
              command: "node tools/fmt.mjs",
              exitCode: 0,
              changed: ["src/totals.ts"],
              time: measured,
              outcome: "pass",
            },
            {
              id: "prune-debt",
              command: "node tools/prune-debt.mjs",
              exitCode: 0,
              changed: ["debt-baseline.json"],
              time: measured,
              outcome: "accepted",
              treeBefore: hex,
              written: [{ path: "debt-baseline.json", blob: hex }],
            },
          ],
        });
        const written = fieldAt(attempt, "beforeGate", 1, "written", 0, "blob");
        // The recorded blob is the pruned content's, in full or abbreviated.
        expect(typeof written === "string" && blob.startsWith(written)).toBe(true);
      }
    },
  );
});
