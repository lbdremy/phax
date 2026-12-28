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
import type { NextStep } from "../../../src/schemas/nextStep.js";

const PATH = "docs/plans/2609091413-plan-prune-plan.md";
const GRANT = { kind: "machine", grant: "roadmap-loop" } as const;

const commandOf = ({ argv, why }: NextStep): string =>
  argv === null ? (/`([^`]*)`/.exec(why)?.[1] ?? why) : argv.join(" ");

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
      ].toSorted(),
    );
  });
});
