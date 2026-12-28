// Which steps a person must agree to first (spec next-steps-as-data §5.24). Each builder sets its
// own mark, so this table is what holds them to the spec's list. A phase that adds a builder adds
// its rows.
import { describe, expect, it } from "vitest";
import {
  approveSteps,
  decidedSteps,
  decideSteps,
  MIGRATE_APPROVALS_STEP,
  MIGRATE_DOCUMENTS_STEP,
  migrateAgainSteps,
  planLintStep,
  reopenSteps,
  rerunStep,
} from "../../../src/domain/nextSteps/artifactSteps.js";
import {
  SETUP_PROVIDERS_STEP,
  UPGRADE_CONFIG_STEP,
  VALIDATE_CONFIG_STEP,
} from "../../../src/domain/nextSteps/configSteps.js";
import {
  RECORDS_REPLAY_STEP,
  RECORDS_STATUS_STEP,
  RECORDS_SYNC_STEP,
  RECORDS_SYNC_THEN_PUSH_STEP,
} from "../../../src/domain/nextSteps/recordSteps.js";
import { stopPhaxCommands } from "../../../src/domain/interactive/reviewStop.js";
import { buildWhatsNext, type WhatsNextScenario } from "../../../src/domain/whatsNext.js";
import type { NextStep } from "../../../src/schemas/nextStep.js";

const PATH = "docs/plans/2609091413-plan-prune-plan.md";
const GRANT = { kind: "machine", grant: "roadmap-loop" } as const;

const commandOf = ({ argv, why }: NextStep): string =>
  argv === null ? (/`([^`]*)`/.exec(why)?.[1] ?? why) : argv.join(" ");

const PAUSED = { shortName: "paused", phaseId: "phase-02" } as const;
const runSteps = (scenario: WhatsNextScenario): readonly NextStep[] =>
  buildWhatsNext(scenario, new Date(0)).steps;

const built: readonly NextStep[] = [
  ...approveSteps(PATH, null),
  ...approveSteps(PATH, GRANT),
  ...reopenSteps(PATH, null),
  ...reopenSteps(PATH, GRANT),
  ...decideSteps(PATH),
  ...decidedSteps("plan", PATH, [], null),
  planLintStep(PATH, "Check it."),
  MIGRATE_APPROVALS_STEP,
  MIGRATE_DOCUMENTS_STEP,
  ...migrateAgainSteps(false, "standard"),
  ...migrateAgainSteps(true, undefined),
  rerunStep(
    { command: "decide", words: () => ["artifact", "decide", PATH, "--verdicts", "v.json"] },
    "Run it again",
  ),
  rerunStep(
    { command: "revise", words: () => ["artifact", "revise", PATH, "--amendment", "a.md"] },
    "Run it again",
  ),
  rerunStep(
    { command: "new", words: () => ["artifact", "new", "plan", "prune", "--headless"] },
    "Run it again",
  ),
  UPGRADE_CONFIG_STEP,
  SETUP_PROVIDERS_STEP,
  VALIDATE_CONFIG_STEP,
  RECORDS_SYNC_STEP,
  RECORDS_SYNC_THEN_PUSH_STEP,
  RECORDS_REPLAY_STEP,
  RECORDS_STATUS_STEP,
  // The runs `paused`, `halted` (at a stop) and `reviewed`.
  ...runSteps({
    kind: "gates_exhausted",
    ...PAUSED,
    failedStep: "configured",
    protectedChanges: [],
    lastFixTranscript: null,
  }),
  ...runSteps({
    kind: "gates_exhausted",
    ...PAUSED,
    failedStep: "acceptance",
    protectedChanges: [],
    lastFixTranscript: null,
  }),
  ...runSteps({
    kind: "gate_refused",
    ...PAUSED,
    failedStep: "before-gate",
    command: "fmt",
    reason: "r",
    remedy: "m",
    protectedChanges: [],
  }),
  ...runSteps({ kind: "limit", ...PAUSED, platform: "other" }),
  ...runSteps({ kind: "network", ...PAUSED }),
  ...runSteps({ kind: "handoff_turn", ...PAUSED }),
  ...runSteps({ kind: "handoff_refused", ...PAUSED }),
  ...runSteps({ kind: "phase_no_changes", ...PAUSED }),
  ...runSteps({ kind: "stopped", commands: stopPhaxCommands("halted", "phase-02") }),
  ...runSteps({ kind: "close_refused", shortName: "halted", phaseId: "phase-02" }),
  ...runSteps({
    kind: "review_open",
    shortName: "reviewed",
    phaseCount: 2,
    processPlanPath: PATH,
  }),
];

const marked = (approval: NextStep["approval"]): readonly string[] =>
  [...new Set(built.filter((step) => step.approval === approval).map(commandOf))].toSorted();

// ac-approval-marks
describe("the approval marks", () => {
  it("say operator on the steps of the spec's list", () => {
    expect(marked("operator")).toEqual(
      [
        "phax agent setup providers --yes",
        `phax artifact approve ${PATH} --by operator`,
        `phax artifact decide ${PATH}`,
        // Every way to decide is the operator's: phax refuses a verdict credited to a machine.
        `phax artifact decide ${PATH} --verdicts <verdicts> --by operator`,
        `phax artifact decide ${PATH} --verdicts v.json`,
        `phax artifact reopen ${PATH} --by operator`,
        // The resume that closes a stop; the plain resume of a paused run is below.
        "phax resume halted --yes",
        "phax reset-phase halted phase-02 --yes",
        "phax resume paused --yes --skip-acceptance",
        "phax reset-phase paused phase-02 --yes",
        "phax publish-pr reviewed",
      ].toSorted(),
    );
  });

  it("say none on every other step", () => {
    expect(marked("none")).toEqual(
      [
        `phax artifact approve ${PATH} --by machine:<grant>`,
        `phax artifact approve ${PATH} --by machine:roadmap-loop`,
        `phax artifact reopen ${PATH} --by machine:<grant>`,
        `phax artifact reopen ${PATH} --by machine:roadmap-loop`,
        `phax artifact revise ${PATH} --amendment a.md`,
        "phax artifact new plan prune --headless",
        "phax artifact migrate-approvals",
        "phax artifact migrate-documents",
        "phax artifact migrate-documents --gate-profile <profile>",
        "phax artifact migrate-documents --gate-profile standard",
        `phax plans lint ${PATH}`,
        `phax plans overview ${PATH}`,
        "phax records status",
        "phax records sync",
        "phax records sync --replay",
        "phax schema upgrade",
        "phax validate",
        "phax resume paused --yes",
        "phax resume paused --yes --reload-config",
        "phax enter-phase paused phase-02",
        "phax enter-phase halted phase-02",
        "phax open reviewed",
        "phax shell reviewed",
        "phax enter reviewed",
        "phax archive reviewed",
        `phax artifact complete ${PATH}`,
      ].toSorted(),
    );
  });
});
