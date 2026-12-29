// The steps that follow from reading plans: what `plans status` says of the stale ones and what
// `plans estimate` says of one. A path is one a command run from the invocation directory takes.
import type { NextStep } from "../../schemas/nextStep.js";
import type { EstimateReport } from "../cost/estimate.js";
import type { ArtifactStatus } from "../artifact/status.js";
import { approveAgainSteps, planLintStep, settledPlanSteps } from "./artifactSteps.js";
import { phaxStep, unwrittenStep } from "./step.js";

// ── plans status ────────────────────────────────────────────────────────────

interface StalePlans {
  /** The stale plans, in the report's order. */
  readonly paths: readonly string[];
  /** The call was `--apply`, which has marked them already. */
  readonly applied: boolean;
}

const stalePlanSteps = (path: string): readonly NextStep[] => [
  unwrittenStep(
    "Adjust the plan to what a landed run changed",
    ["adjust-plan", path, "--landed", [{ missing: "landed", named: "the landed run" }]],
    "none",
  ),
  planLintStep(path, "Or, when it still holds, check it before it is approved again."),
  ...approveAgainSteps(path, null, "once the operator agrees."),
];

/** Each stale plan's adjustment, lint and approval, then marking them all as Stale. */
export const staleReportSteps = ({ paths, applied }: StalePlans): readonly NextStep[] => [
  ...paths.flatMap(stalePlanSteps),
  ...(applied
    ? []
    : [phaxStep(["plans", "status", "--apply"], "Mark the stale plans as Stale.", "none")]),
];

/** A report with no stale plan. */
export const freshReportSteps = (_fresh: true): readonly NextStep[] => [];

/** Which builder gives what follows a staleness report whose stale plans are `paths`. */
export function statusStatesOf(paths: readonly string[], applied: boolean) {
  return paths.length > 0 ? { stale: { paths, applied } } : { fresh: true as const };
}

// ── plans estimate ──────────────────────────────────────────────────────────

/** An Approved plan the estimate lets go: running it. */
export const estimatedApprovedPlanSteps = (path: string): readonly NextStep[] => [
  phaxStep(["run", "--plan", path], "Run the approved plan.", "none"),
];

/** A Draft the estimate lets go: checking it, reading it, then approving it. */
export const estimatedDraftPlanSteps = (path: string): readonly NextStep[] =>
  settledPlanSteps({ path, by: null });

/** A pause is expected: waiting for the window is no command. */
export const expectedPauseSteps = (_wait: true): readonly NextStep[] => [];

const backfillStep = (why: string): readonly NextStep[] => [
  phaxStep(["cost", "backfill"], why, "none"),
];

export const missingLedgersSteps = (_missing: true): readonly NextStep[] =>
  backfillStep("Add the cost ledgers that kept runs lack, so that later estimates read them.");

export const failedBackfillSteps = (_failed: true): readonly NextStep[] =>
  backfillStep("Backfill the cost ledgers again, once the cause is fixed.");

interface Estimated {
  readonly path: string;
  /** The plan's lifecycle status, or null for a plan that is no artifact. */
  readonly status: ArtifactStatus | null;
  readonly verdict: EstimateReport["verdict"];
  readonly unledgeredRuns: number;
  readonly backfillFailed: boolean;
}

/** What the plan itself calls for. A plan that is no artifact needs no approval to run. A Stale
 *  or finished plan gets no step. */
function planStatesOf({ path, status, verdict }: Estimated) {
  if (verdict === "wait") return { wait: true as const };
  if (status === "Draft") return { "go/draft": path };
  if (status === "Approved" || status === null) return { "go/approved": path };
  return {};
}

/** At most one of the two ledger states: a failed backfill says why ledgers are missing. */
function ledgerStatesOf({ unledgeredRuns, backfillFailed }: Estimated) {
  if (backfillFailed) return { "backfill-failed": true as const };
  return unledgeredRuns > 0 ? { "ledgers-missing": true as const } : {};
}

/** Which builders give what follows an estimate: the plan's state, then the ledgers'. */
export function estimateStatesOf(estimated: Estimated) {
  return { ...planStatesOf(estimated), ...ledgerStatesOf(estimated) };
}
