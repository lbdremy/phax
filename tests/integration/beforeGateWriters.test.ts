import { Result } from "effect";
import { describe, expect, it } from "vitest";
import {
  BASE_FILES,
  HANDOFF,
  fieldAt,
  runBeforeGateCase,
  type BeforeGateStepEntry,
} from "../helpers/beforeGateRun.js";

// What a protected writer may do, and what a gate step may not do beside one
// (spec gate-tolerances §5.2, §5.24, §5.26, §5.27), frozen at executePlan's
// entry. Each case runs one phase end to end over a temporary repository
// whose step scripts append their name to a log outside the worktree.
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
const PRUNED_TOTALS = "export const total = 42; // debt paid\n";
const PRUNED_DEBT = '{"debt":["src/legacy.ts"]}\n';

/** The phase turn: the agent's change and its handoff. */
const PHASE_TURN = {
  files: { "src/totals.ts": UNFORMATTED, ".phax-context/phase-handoff.md": HANDOFF },
};

describe("a gate step that writes, in a profile with a protected writer (§5.2)", () => {
  it(
    "fails the attempt naming the command and the path, and saying to move it to beforeGate",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [],
        profileBeforeGate: [PRUNE_DEBT],
        gate: ["node gen-check.mjs"],
        files: { "src/generated.ts": "// generated\n" },
        scripts: {
          "tools/prune-debt.mjs": { logs: "prune-debt" },
          "gen-check.mjs": { logs: "gen-check", stamps: ["src/generated.ts"] },
        },
        turns: [PHASE_TURN, {}],
      });

      expect(Result.isFailure(outcome.result)).toBe(true);
      const fixPrompt = outcome.prompts[1] ?? "";
      expect(fixPrompt).toContain("node gen-check.mjs");
      expect(fixPrompt).toContain("src/generated.ts");
      expect(fixPrompt).toContain("beforeGate");
      // The attempt's record holds the failed gate-write check.
      const gateWrites = JSON.stringify(fieldAt(outcome.attempts[0], "gateWrites") ?? null);
      expect(gateWrites).toContain("node gen-check.mjs");
      expect(gateWrites).toContain("src/generated.ts");
    },
  );
});

describe("a writer that changes a protected path outside its protectedWrites (§5.24, §5.26)", () => {
  it(
    "is refused and undone, and the phase pauses with no fix attempt counted",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [FMT],
        profileBeforeGate: [PRUNE_DEBT],
        gate: [GATE],
        scripts: {
          "tools/fmt.mjs": { logs: "fmt", writes: { "src/totals.ts": FORMATTED } },
          "tools/prune-debt.mjs": {
            logs: "prune-debt",
            writes: {
              "debt-baseline.json": PRUNED_DEBT,
              ".ruleset.json": '{"rules":[]}\n',
              "src/totals.ts": PRUNED_TOTALS,
            },
          },
          "tools/gate.mjs": { logs: "gate" },
        },
        turns: [PHASE_TURN, {}],
        maxFixAttempts: 3,
      });

      expect(Result.isFailure(outcome.result)).toBe(true);
      // The pause a refused gate step gives (tests/integration/gateRefusal.test.ts).
      expect(outcome.exitCode).toBe(4);
      expect(outcome.runStatus).toMatchObject({
        state: "interrupted",
        stoppedReason: "gate_refused",
        lastError: expect.stringMatching(/^Before-gate step /),
      });
      expect(outcome.phaseStatus).toMatchObject({ state: "gates_exhausted" });
      // The phase turn only: no fix prompt, no fix attempt.
      expect(outcome.prompts).toHaveLength(1);
      // The worktree is as it was before the step: after `fmt`, before `prune-debt`.
      expect(outcome.file(".ruleset.json")).toBe(BASE_FILES[".ruleset.json"]);
      expect(outcome.file("debt-baseline.json")).toBe(BASE_FILES["debt-baseline.json"]);
      expect(outcome.file("src/totals.ts")).toBe(FORMATTED);
      // What the operator reads names the step and the path.
      const told = [
        outcome.error instanceof Error ? outcome.error.message : "",
        ...outcome.output,
        outcome.resumeInstructions ?? "",
      ].join("\n");
      expect(told).toContain("prune-debt");
      expect(told).toContain(".ruleset.json");
    },
  );
});

describe("a failed attempt in which a writer ran (§5.27)", () => {
  it(
    "puts back the tightening before the fix turn, and the next attempt runs the steps in order",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [FMT],
        profileBeforeGate: [PRUNE_DEBT],
        gate: [GATE],
        scripts: {
          "tools/fmt.mjs": { logs: "fmt", writes: { "src/totals.ts": FORMATTED } },
          "tools/prune-debt.mjs": {
            logs: "prune-debt",
            writes: { "debt-baseline.json": PRUNED_DEBT, "src/totals.ts": PRUNED_TOTALS },
          },
          // The gate fails on attempt 1 only.
          "tools/gate.mjs": { logs: "gate", exit: "first-run" },
        },
        turns: [PHASE_TURN, {}],
        watch: ["debt-baseline.json", "src/totals.ts"],
      });

      const fixTurn = outcome.turns[1];
      // Attempt 1 ran every step before the fix turn started.
      expect(fixTurn?.stepLog).toEqual(["fmt", "prune-debt", "gate"]);
      // The fix turn sees the phase base's baseline, and src/totals.ts as `fmt` left it.
      expect(fixTurn?.files).toEqual({
        "debt-baseline.json": BASE_FILES["debt-baseline.json"],
        "src/totals.ts": FORMATTED,
      });
      // Attempt 2 runs the steps again, in order, then the gate.
      expect(outcome.stepLog).toEqual(["fmt", "prune-debt", "gate", "fmt", "prune-debt", "gate"]);
    },
  );
});

describe("an attempt in which a writer ran, ended by a fault of the run (§5.27)", () => {
  it(
    "undoes the writer's tightening when a later before-gate command cannot be spawned",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [],
        profileBeforeGate: [
          PRUNE_DEBT,
          {
            id: "prune-rules",
            command: "phax-test-no-such-tool prune",
            protectedWrites: ["rules-baseline.json"],
            runsFrom: ["tools/rules.cfg"],
          },
        ],
        gate: [GATE],
        files: { "tools/rules.cfg": "made-up\n", "rules-baseline.json": "{}\n" },
        scripts: {
          "tools/prune-debt.mjs": {
            logs: "prune-debt",
            writes: { "debt-baseline.json": PRUNED_DEBT, "src/totals.ts": PRUNED_TOTALS },
          },
          "tools/gate.mjs": { logs: "gate" },
        },
        turns: [PHASE_TURN, {}],
      });

      // The command that cannot be spawned is a fault of the run: it goes up.
      expect(Result.isFailure(outcome.result)).toBe(true);
      expect(outcome.stepLog).toEqual(["prune-debt"]);
      // The worktree is back to the tree it held before the first writer ran:
      // the agent's change, with no tightening.
      expect(outcome.file("debt-baseline.json")).toBe(BASE_FILES["debt-baseline.json"]);
      expect(outcome.file("src/totals.ts")).toBe(UNFORMATTED);
    },
  );

  it(
    "undoes the writer's tightening when a gate command cannot be spawned",
    { timeout: 60_000 },
    async () => {
      const outcome = await runBeforeGateCase({
        beforeGate: [],
        profileBeforeGate: [PRUNE_DEBT],
        gate: ["phax-test-no-such-gate check"],
        scripts: {
          "tools/prune-debt.mjs": {
            logs: "prune-debt",
            writes: { "debt-baseline.json": PRUNED_DEBT, "src/totals.ts": PRUNED_TOTALS },
          },
        },
        turns: [PHASE_TURN, {}],
      });

      expect(Result.isFailure(outcome.result)).toBe(true);
      expect(outcome.stepLog).toEqual(["prune-debt"]);
      expect(outcome.file("debt-baseline.json")).toBe(BASE_FILES["debt-baseline.json"]);
      expect(outcome.file("src/totals.ts")).toBe(UNFORMATTED);
    },
  );
});
