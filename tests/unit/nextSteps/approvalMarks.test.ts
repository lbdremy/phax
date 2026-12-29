// Which steps a person must agree to first (spec next-steps-as-data §5.24). Each builder sets its
// own mark, so this table is what holds them to the spec's list. A phase that adds a builder adds
// its rows.
import { describe, expect, it } from "vitest";
import {
  approveSteps,
  decidedStatesOf,
  decideSteps,
  MIGRATE_APPROVALS_STEP,
  MIGRATE_DOCUMENTS_STEP,
  migrateAgainSteps,
  planLintStep,
  reopenSteps,
  rerunStep,
} from "../../../src/domain/nextSteps/artifactSteps.js";
import {
  configCreatedSteps,
  configUpgradedSteps,
  INIT_STEP,
  providersDifferSteps,
  setupPreviewChangesSteps,
  SETUP_PROVIDERS_STEP,
  UPGRADE_CONFIG_STEP,
  VALIDATE_CONFIG_STEP,
} from "../../../src/domain/nextSteps/configSteps.js";
import {
  type FateFollowUps,
  fateStatesOf,
  findingPostStep,
  fixAgainStep,
  publishAgainStep,
  publishedWithOpenFindingsSteps,
  reviewAgainStep,
  reviewFindingSteps,
  settleAgainStep,
} from "../../../src/domain/nextSteps/findingSteps.js";
import {
  archiveFirstStep,
  closeStopStep,
  HANDOFF_DEVIATIONS_STEP,
  phaseResetSteps,
  pruneSelectionSteps,
  resetPreviewSteps,
  resumeCloseStep,
  unlockStep,
} from "../../../src/domain/nextSteps/lifecycleSteps.js";
import {
  recordsDisabledSteps,
  RECORDS_REPLAY_STEP,
  RECORDS_STATUS_STEP,
  RECORDS_SYNC_STEP,
  RECORDS_SYNC_THEN_PUSH_STEP,
} from "../../../src/domain/nextSteps/recordSteps.js";
import { stopPhaxCommands } from "../../../src/domain/interactive/reviewStop.js";
import {
  buildWhatsNext,
  failedSteps,
  interruptedSteps,
  phaseLeftSteps,
  resumePreviewSteps,
  runPreviewSteps,
  taskPreviewSteps,
} from "../../../src/domain/whatsNext.js";
import type { NextStep } from "../../../src/schemas/nextStep.js";
import { declaredSteps } from "../../helpers/declaredSteps.js";

const PATH = "docs/plans/2609091413-plan-prune-plan.md";
const GRANT = { kind: "machine", grant: "roadmap-loop" } as const;

const commandOf = ({ argv, why }: NextStep): string =>
  argv === null ? (/`([^`]*)`/.exec(why)?.[1] ?? why) : argv.join(" ");

const PAUSED = { shortName: "paused", phaseId: "phase-02" } as const;
const runSteps = (scenario: Parameters<typeof buildWhatsNext>[0]): readonly NextStep[] =>
  buildWhatsNext(scenario, new Date(0)).steps;

const afterAFix = (run: string, state: FateFollowUps): readonly NextStep[] =>
  declaredSteps("finding fix", fateStatesOf(run, state));

const built: readonly NextStep[] = [
  ...approveSteps(PATH, null),
  ...approveSteps(PATH, GRANT),
  ...reopenSteps(PATH, null),
  ...reopenSteps(PATH, GRANT),
  ...decideSteps(PATH),
  ...declaredSteps("artifact decide", decidedStatesOf("plan", PATH, [], null)),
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
  INIT_STEP,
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
    processPlan: { root: "/home/ada/billing", path: PATH },
  }),
  // Where a run stands, and the previews.
  ...interruptedSteps("cut"),
  ...failedSteps({ shortName: "broken", phaseId: "phase-01" }),
  ...phaseLeftSteps("left"),
  ...resetPreviewSteps({ run: "previewed", phaseId: "phase-01" }),
  ...phaseResetSteps("reset"),
  ...runPreviewSteps({ plan: PATH, options: [] }),
  ...taskPreviewSteps({
    task: { kind: "given", intent: "tidy" },
    options: [],
    requester: "known",
  }),
  ...resumePreviewSteps({ run: "previewed", options: [], closesStop: false }),
  ...resumePreviewSteps({ run: "previewed", options: ["--skip-acceptance"], closesStop: false }),
  ...resumePreviewSteps({ run: "halted", options: [], closesStop: true }),
  // The findings of the run `found`.
  ...reviewFindingSteps("found", ["F1"], {
    provider: "claude-code",
    sessionId: "session-cr",
    worktreePath: "/wt",
  }),
  ...afterAFix("found", {
    untrailered: ["F1"],
    openCodeReviewFindings: true,
    pullRequest: false,
    inReview: true,
  }),
  ...afterAFix("settled", {
    untrailered: [],
    openCodeReviewFindings: false,
    pullRequest: false,
    inReview: true,
  }),
  fixAgainStep("found", ["F1"], "abc1234", "operator"),
  settleAgainStep("found", ["F2"], { verb: "dismiss", why: "wrong", by: "operator" }),
  settleAgainStep("found", ["F3"], { verb: "defer", to: "a.md", why: "later", by: undefined }),
  findingPostStep("found", ["F1"]),
  reviewAgainStep("code-review", "found"),
  reviewAgainStep("compliance-review", "found"),
  publishAgainStep("found"),
  // What follows a publication, a setup answer and a records answer.
  ...publishedWithOpenFindingsSteps("merged"),
  ...configCreatedSteps(true),
  ...configUpgradedSteps(true),
  ...providersDifferSteps(true),
  ...setupPreviewChangesSteps({ prune: false, withRouting: false }),
  ...recordsDisabledSteps(true),
  // The refusals of the lifecycle and handoff commands.
  ...pruneSelectionSteps({ names: ["old"], delete: true }),
  ...pruneSelectionSteps({ names: [], delete: false }),
  ...declaredSteps("prune", { "dry-run/deletable": ["old"] }),
  unlockStep("paused"),
  resumeCloseStep("halted"),
  closeStopStep("halted"),
  archiveFirstStep("old"),
  HANDOFF_DEVIATIONS_STEP,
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
        "phax reset-phase broken phase-01 --yes",
        "phax reset-phase previewed phase-01 --yes",
        "phax resume previewed --yes --skip-acceptance",
        "phax publish-pr reviewed",
        "phax publish-pr settled",
        "phax publish-pr found",
        "phax finding dismiss found F2 --why wrong --by operator",
        "phax finding defer found F3 --to a.md --why later",
        "phax prune --all --yes",
        "phax prune old --yes",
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
        "phax agent setup providers --dry-run",
        "phax archive merged",
        "phax finding list merged",
        "phax records init",
        "phax records status",
        "phax records sync",
        "phax records sync --replay",
        "phax schema upgrade",
        "phax validate",
        "phax init",
        "phax resume paused --yes",
        "phax resume paused --yes --reload-config",
        "phax enter-phase paused phase-02",
        "phax enter-phase halted phase-02",
        "phax resume cut --yes",
        "phax resume broken --yes",
        "phax enter-phase broken phase-01",
        "phax resume left --yes",
        "phax resume reset --yes",
        "phax resume previewed --yes",
        `phax run --plan ${PATH}`,
        "phax do tidy",
        "phax open reviewed",
        "phax shell reviewed",
        "phax enter reviewed",
        "phax archive reviewed",
        `phax artifact complete ${PATH}`,
        "phax finding fix found F1 --by <who> -- <paths>",
        "phax finding fix found F1 --commit <sha> --by <who>",
        "phax finding fix found F1 --commit abc1234 --by operator",
        "phax finding list found",
        "phax finding post found F1",
        "phax review-code found",
        "phax review-code found --headless",
        "phax review-compliance found",
        "phax prune --all --dry-run",
        "phax prune <run> --dry-run",
        "phax unlock paused",
        "phax archive old",
        "phax handoff deviations",
      ].toSorted(),
    );
  });
});
