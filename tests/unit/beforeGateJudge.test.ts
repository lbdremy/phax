import { describe, expect, it } from "vitest";
import {
  GATE_ONLY_READS,
  hasProtectedWriter,
  judgeStepChanges,
  stepProtectedChanges,
  type StepJudgement,
} from "../../src/domain/gate/beforeGate.js";
import type { ProtectedList } from "../../src/domain/security/protectedPaths.js";
import type { BeforeGateStep } from "../../src/schemas/phaxConfig.js";

// How phax judges one before-gate step by the paths it changed (spec
// gate-tolerances §5.22, §5.24, §5.25): a plain step may change no protected
// path; a protected writer may change its own protectedWrites and any path
// that is not protected, and is refused for any other protected path.

/** The spec's §6 example list: the global glob, then each writer's own paths. */
const LIST: ProtectedList = [
  { glob: ".ruleset.json", entry: "protectedPaths[0]", origin: "global" },
  {
    glob: "tools/prune-debt.mjs",
    entry: "gateProfiles.standard.beforeGate[0].runsFrom[0]",
    origin: "beforeGate:prune-debt",
  },
  {
    glob: "debt-baseline.json",
    entry: "gateProfiles.standard.beforeGate[0].protectedWrites[0]",
    origin: "beforeGate:prune-debt",
  },
  {
    glob: "other-baseline.json",
    entry: "gateProfiles.standard.beforeGate[1].protectedWrites[0]",
    origin: "beforeGate:prune-other",
  },
  { glob: "phax.json", entry: "phax.json", origin: "config" },
];

const PLAIN: BeforeGateStep = { id: "fmt", command: "pnpm format" };
const PRUNE_DEBT: BeforeGateStep = {
  id: "prune-debt",
  command: "node tools/prune-debt.mjs",
  protectedWrites: ["debt-baseline.json"],
  runsFrom: ["tools/prune-debt.mjs"],
};

describe("judgeStepChanges", () => {
  const table: ReadonlyArray<{
    readonly label: string;
    readonly step: BeforeGateStep;
    readonly changed: readonly string[];
    readonly list: ProtectedList | null;
    readonly judged: StepJudgement;
  }> = [
    {
      label: "a plain step that changes nothing passes",
      step: PLAIN,
      changed: [],
      list: LIST,
      judged: { outcome: "pass" },
    },
    {
      label: "a plain step that changes unprotected paths passes",
      step: PLAIN,
      changed: ["src/totals.ts", "src/legacy.ts"],
      list: LIST,
      judged: { outcome: "pass" },
    },
    {
      label: "a plain step that changes a protected path is a protected-paths failure (§5.22)",
      step: PLAIN,
      changed: ["src/totals.ts", ".ruleset.json"],
      list: LIST,
      judged: { outcome: "protected", atFault: [".ruleset.json"] },
    },
    {
      label: "a plain step's write to a writer's own path is protected too",
      step: PLAIN,
      changed: ["debt-baseline.json", "phax.json"],
      list: LIST,
      judged: { outcome: "protected", atFault: ["debt-baseline.json", "phax.json"] },
    },
    {
      label: "with no protected list, a plain step passes whatever it changes",
      step: PLAIN,
      changed: [".ruleset.json"],
      list: null,
      judged: { outcome: "pass" },
    },
    {
      label: "a writer that changes nothing is accepted",
      step: PRUNE_DEBT,
      changed: [],
      list: LIST,
      judged: { outcome: "accepted" },
    },
    {
      label: "a writer that changes its own protectedWrites is accepted (§5.25)",
      step: PRUNE_DEBT,
      changed: ["debt-baseline.json"],
      list: LIST,
      judged: { outcome: "accepted" },
    },
    {
      label: "a writer that also changes an unprotected path is accepted (§5.25)",
      step: PRUNE_DEBT,
      changed: ["debt-baseline.json", "src/totals.ts"],
      list: LIST,
      judged: { outcome: "accepted" },
    },
    {
      label: "a writer's own path matches whatever its case",
      step: PRUNE_DEBT,
      changed: ["Debt-Baseline.json"],
      list: LIST,
      judged: { outcome: "accepted" },
    },
    {
      label: "a writer that changes a global protected path is refused (§5.24)",
      step: PRUNE_DEBT,
      changed: ["debt-baseline.json", ".ruleset.json", "src/totals.ts"],
      list: LIST,
      judged: { outcome: "refused", atFault: [".ruleset.json"] },
    },
    {
      label: "a writer that changes the code it runs from is refused",
      step: PRUNE_DEBT,
      changed: ["tools/prune-debt.mjs"],
      list: LIST,
      judged: { outcome: "refused", atFault: ["tools/prune-debt.mjs"] },
    },
    {
      label: "a writer that changes another writer's own path is refused",
      step: PRUNE_DEBT,
      changed: ["other-baseline.json", "phax.json"],
      list: LIST,
      judged: { outcome: "refused", atFault: ["other-baseline.json", "phax.json"] },
    },
    {
      label: "with no protected list, a writer is accepted whatever it changes",
      step: PRUNE_DEBT,
      changed: [".ruleset.json"],
      list: null,
      judged: { outcome: "accepted" },
    },
  ];

  it.each(table)("$label", ({ step, changed, list, judged }) => {
    expect(judgeStepChanges(step, changed, list)).toEqual(judged);
  });
});

describe("hasProtectedWriter", () => {
  it("finds a writer among the run order's steps, and none in a list of plain steps", () => {
    expect(hasProtectedWriter([])).toBe(false);
    expect(hasProtectedWriter([PLAIN])).toBe(false);
    expect(hasProtectedWriter([PLAIN, PRUNE_DEBT])).toBe(true);
  });
});

describe("stepProtectedChanges", () => {
  it("names each path at fault with its kind, entry, glob and origin", () => {
    expect(
      stepProtectedChanges(
        [
          { status: "M", path: ".ruleset.json" },
          { status: "A", path: "phax.json" },
          { status: "D", path: "other-baseline.json" },
          { status: "M", path: "src/totals.ts" },
        ],
        [".ruleset.json", "phax.json", "other-baseline.json"],
        LIST,
      ),
    ).toEqual([
      {
        path: ".ruleset.json",
        kind: "edited",
        entry: "protectedPaths[0]",
        glob: ".ruleset.json",
        origin: "global",
      },
      {
        path: "phax.json",
        kind: "created",
        entry: "phax.json",
        glob: "phax.json",
        origin: "config",
      },
      {
        path: "other-baseline.json",
        kind: "deleted",
        entry: "gateProfiles.standard.beforeGate[1].protectedWrites[0]",
        glob: "other-baseline.json",
        origin: "beforeGate:prune-other",
      },
    ]);
  });
});

describe("GATE_ONLY_READS", () => {
  it("says a gate only reads beside a protected writer, and where the step belongs", () => {
    expect(GATE_ONLY_READS).toBe(
      "a gate only reads in a profile with a protected writer; move this step to beforeGate",
    );
  });
});
