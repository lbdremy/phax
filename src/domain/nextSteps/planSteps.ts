// The steps that follow from reading plans: what `plans status` says of the stale ones, and what
// `plans lint`, `plans overview` and `plans estimate` say of one. A path is one a command run from
// the invocation directory takes.
import type { NextStep } from "../../schemas/nextStep.js";
import type { EstimateReport } from "../cost/estimate.js";
import { type ArtifactStatus, isTerminalStatus } from "../artifact/status.js";
import {
  approveAgainSteps,
  approveSteps,
  overviewStep,
  planLintStep,
  reopenSteps,
  reviseStep,
  settledPlanSteps,
} from "./artifactSteps.js";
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

const runApprovedStep = (path: string): NextStep =>
  phaxStep(["run", "--plan", path], "Run the approved plan.", "none");

/** A plan as a reading of it finds it. */
interface ReadPlan {
  readonly path: string;
  /** The status its frontmatter decodes to, or null when it has none that reads. */
  readonly status: ArtifactStatus | null;
  /** Whether it lives under docs/plans/. phax approves, reopens and revises no other plan, and
   *  runs any Approved one. */
  readonly tracked: boolean;
}

// ── plans lint ──────────────────────────────────────────────────────────────

/** A Draft with no error: reading it, then approving it. */
export const lintedDraftPlanSteps = (path: string): readonly NextStep[] => [
  overviewStep(path),
  ...approveSteps(path, null),
];

/** An Approved plan with no error: running it. */
export const lintedApprovedPlanSteps = (path: string): readonly NextStep[] => [
  runApprovedStep(path),
];

/** Errors in a Draft authored headless: its writer revises it. */
export const refusedHeadlessPlanSteps = (path: string): readonly NextStep[] => [reviseStep(path)];

/** Errors in an Approved or Stale plan authored headless: phax revises only a Draft, so the plan is
 *  reopened first. */
export const refusedSettledPlanSteps = (path: string): readonly NextStep[] => [
  ...reopenSteps(path, null),
  reviseStep(path),
];

/** Errors in a plan written by hand: the remedy is an edit, no command. */
export const refusedHandPlanSteps = (_edit: true): readonly NextStep[] => [];

/** Which builder gives what follows a lint: `errors` is whether a finding is an error, `headless`
 *  whether a sidecar sits beside the plan. A Stale plan without error and a finished plan have
 *  no state. */
export function lintStatesOf({
  path,
  status,
  tracked,
  headless,
  errors,
}: ReadPlan & { readonly headless: boolean; readonly errors: boolean }) {
  if (status !== null && isTerminalStatus(status)) return {};
  if (errors) {
    if (!tracked || !headless || status === null) return { "errors/hand-authored": true as const };
    return status === "Draft" ? { "errors/headless": path } : { "errors/headless-settled": path };
  }
  if (status === "Approved") return { "clean/approved": path };
  return tracked && status === "Draft" ? { "clean/draft": path } : {};
}

// ── plans overview ──────────────────────────────────────────────────────────

/** A Draft the caller has just read: approving it. */
export const readDraftPlanSteps = (path: string): readonly NextStep[] => approveSteps(path, null);

/** An Approved plan: running it, or pricing it first. */
export const readApprovedPlanSteps = (path: string): readonly NextStep[] => [
  runApprovedStep(path),
  phaxStep(["plans", "estimate", path], "Or see first what the run would cost.", "none"),
];

/** A plan whose status calls for no step. */
export const readOtherPlanSteps = (_other: true): readonly NextStep[] => [];

/** Which builder gives what follows an overview. */
export function overviewStatesOf({ path, status, tracked }: ReadPlan) {
  if (status === "Approved") return { approved: path };
  if (tracked && status === "Draft") return { draft: path };
  if (tracked && status === "Stale") return { stale: { path, by: null } };
  return { other: true as const };
}

// ── plans estimate ──────────────────────────────────────────────────────────

/** An Approved plan the estimate lets go: running it. */
export const estimatedApprovedPlanSteps = (path: string): readonly NextStep[] => [
  runApprovedStep(path),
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
