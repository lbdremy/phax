// The one owner of the steps of a run's findings and reviews: fixing each finding of a code review
// or reopening its session, what follows a recorded fate, and what repairs a refused finding or
// review command. `run` is the run as its caller names it: a short name, or a qualified name for a
// run of another project.
import type { NextStep } from "../../schemas/nextStep.js";
import type { ProviderId } from "../routing/types.js";
import { getSessionAdapter } from "../session/index.js";
import { phaxStep, type RunnableStep, type TemplateWord, unwrittenStep } from "./step.js";

/** The recorded session of a code review. */
interface ReviewSession {
  readonly provider: ProviderId;
  readonly sessionId: string;
  readonly worktreePath: string;
}

/** The open findings a code review reported, in its order, and its session. */
export interface ReviewFindings {
  readonly ids: readonly string[];
  /** Null when no session is recorded any more. */
  readonly session: ReviewSession | null;
}

const WHO = { missing: "who", named: "who fixes it" } as const;

// ── A code review with findings ────────────────────────────────────────────

/** Fixing one finding: phax knows neither who fixes it nor which paths they change. */
const findingStep = (run: string, id: string): NextStep =>
  unwrittenStep(
    `Fix ${id}, then commit and record it`,
    ["finding", "fix", run, id, "--by", [WHO], "--", [{ missing: "paths" }]],
    "none",
  );

const IN_THE_SESSION = "Or fix the findings in the review session";

/** Reopening the review's session, or why phax cannot reopen it. */
function sessionStep(run: string, session: ReviewSession): NextStep {
  const invocation = getSessionAdapter(session.provider).buildPrePromptedInvocation({
    cwd: session.worktreePath,
    sessionId: session.sessionId,
    initialPrompt: null,
  });
  return "unsupported" in invocation
    ? { argv: null, why: `${IN_THE_SESSION}. ${invocation.unsupported}`, approval: "none" }
    : phaxStep(["review-code", run], `${IN_THE_SESSION}.`, "none");
}

/** A review that reported findings: one step per finding in the review's order, then its session
 *  when one is recorded. */
export const reviewedWithFindingsSteps = ({
  run,
  ids,
  session,
}: ReviewFindings & { readonly run: string }): readonly NextStep[] => [
  ...ids.map((id) => findingStep(run, id)),
  ...(session === null ? [] : [sessionStep(run, session)]),
];

/** A review that reported no finding: the run's own steps already cover a run in review. */
export const reviewedWithoutFindingSteps = (_run: string): readonly NextStep[] => [];

/** What follows a review of the run, by whether it has open findings. */
export const reviewFindingSteps = (
  run: string,
  openIds: readonly string[],
  session: ReviewSession | null,
): readonly NextStep[] =>
  openIds.length === 0
    ? reviewedWithoutFindingSteps(run)
    : reviewedWithFindingsSteps({ run, ids: openIds, session });

// ── After a recorded fate ──────────────────────────────────────────────────

export const publishPrStep = (run: string): RunnableStep =>
  phaxStep(["publish-pr", run], "Publish a pull request for review.", "operator");

export const findingListStep = (run: string, why: string): RunnableStep =>
  phaxStep(["finding", "list", run], why, "none");

/** Recording the findings as fixed by a commit phax does not know, by `by` when the call named
 *  someone. */
export function fixCommitStep(
  run: string,
  ids: readonly string[],
  lead: string,
  by?: string,
): NextStep {
  const who: TemplateWord = by ?? [WHO];
  return unwrittenStep(
    lead,
    ["finding", "fix", run, ...ids, "--commit", [{ missing: "sha" }], "--by", who],
    "none",
  );
}

/** Recording the commit a rebase made of one that lacks the findings' trailers. */
export const recordRebasedStep = (run: string, ids: readonly string[]): NextStep =>
  fixCommitStep(run, ids, "After a rebase that changes this commit's diff, record the new commit");

/** Where the run and its pull request stand once a fate is recorded. */
export interface FateFollowUps {
  /** The findings whose recorded commit a rebase could lose, for want of their trailers. */
  readonly untrailered: readonly string[];
  /** Whether a code review finding of the run is still open. */
  readonly openCodeReviewFindings: boolean;
  /** Whether the run has a pull request. */
  readonly pullRequest: boolean;
  /** Whether the run is in review: `publish-pr` refuses any other. */
  readonly inReview: boolean;
}

/** The recorded commit could be lost by a rebase: `ids` are the findings it lacks the trailers of. */
export const trailersMissingSteps = ({
  run,
  ids,
}: {
  readonly run: string;
  readonly ids: readonly string[];
}): readonly NextStep[] => [recordRebasedStep(run, ids)];

export const findingsOpenSteps = (run: string): readonly NextStep[] => [
  findingListStep(run, "See the findings that are still open."),
];

export const settledUnpublishedSteps = (run: string): readonly NextStep[] => [publishPrStep(run)];

/** The pull request already shows the fates, and merging it happens on GitHub. */
export const settledPublishedSteps = (_run: string): readonly NextStep[] => [];

/** `publish-pr` refuses a run that is not in review. */
export const settledNoLongerInReviewSteps = (_run: string): readonly NextStep[] => [];

/** The states a recorded fate leaves the run in, by their id, each with the input of its builder.
 *  The ids are those `finding fix`, `dismiss` and `defer` declare (`answers`). */
export interface FateStates {
  readonly "trailers-missing"?: Parameters<typeof trailersMissingSteps>[0];
  readonly "findings-open"?: string;
  readonly "all-settled/no-pull-request"?: string;
  readonly "all-settled/pull-request"?: string;
  readonly "all-settled/no-longer-in-review"?: string;
}

/** Which builders give what follows `finding fix`, `dismiss` and `defer` on the run. */
export function fateStatesOf(run: string, state: FateFollowUps): FateStates {
  const { untrailered } = state;
  const lost = untrailered.length === 0 ? {} : { "trailers-missing": { run, ids: untrailered } };
  if (state.openCodeReviewFindings) return { ...lost, "findings-open": run };
  if (state.pullRequest) return { ...lost, "all-settled/pull-request": run };
  return state.inReview
    ? { ...lost, "all-settled/no-pull-request": run }
    : { ...lost, "all-settled/no-longer-in-review": run };
}

// ── A refused or failed finding or review command ──────────────────────────

/** Why a call that names a finding the run does not have lists them. */
export const FIND_THE_IDS = "List the findings of the run, with their ids.";

/** The lead of `fixCommitStep` when the commit phax was given, or recorded, cannot stand. */
export const NAME_THE_COMMIT = "Name the commit that carries the fix";

const RECORD_THE_REST = "Record the fates that are missing, once the cause is fixed.";

const byWords = (by: string | undefined): readonly string[] =>
  by === undefined ? [] : ["--by", by];

/** Recording the findings of a fix whose commit landed without their records. */
export const fixAgainStep = (
  run: string,
  ids: readonly string[],
  sha: string,
  by: string | undefined,
): RunnableStep =>
  phaxStep(
    ["finding", "fix", run, ...ids, "--commit", sha, ...byWords(by)],
    RECORD_THE_REST,
    "none",
  );

/** Dismissing or deferring the findings that were not recorded, as the call did. */
export function settleAgainStep(
  run: string,
  ids: readonly string[],
  call: {
    readonly verb: "dismiss" | "defer";
    readonly to?: string | undefined;
    readonly why: string;
    readonly by: string | undefined;
  },
): RunnableStep {
  const to = call.to === undefined ? [] : ["--to", call.to];
  return phaxStep(
    ["finding", call.verb, run, ...ids, ...to, "--why", call.why, ...byWords(call.by)],
    RECORD_THE_REST,
    "operator",
  );
}

/** Posting the comments that did not reach the pull request. */
export const findingPostStep = (run: string, ids: readonly string[]): RunnableStep =>
  phaxStep(
    ["finding", "post", run, ...ids],
    "Post what is missing on the pull request, once the cause is fixed.",
    "none",
  );

const REVIEW_AGAIN = "Run the review again, once the cause is fixed.";

/** The words of the command that runs a review of the run without a person. */
export const reviewWords = (
  review: "code-review" | "compliance-review",
  run: string,
): readonly string[] =>
  review === "code-review" ? ["review-code", run, "--headless"] : ["review-compliance", run];

/** Running a failed review again. */
export const reviewAgainStep = (
  review: "code-review" | "compliance-review",
  run: string,
): RunnableStep => phaxStep(reviewWords(review, run), REVIEW_AGAIN, "none");

/** Publishing again after a failed publication. */
export const publishAgainStep = (run: string): RunnableStep =>
  phaxStep(["publish-pr", run], "Publish it again, once the cause is fixed.", "operator");

// ── After a publication or a compliance review ─────────────────────────────

const archiveMergedStep = (run: string): RunnableStep =>
  phaxStep(["archive", run], "Archive the run once its work is merged.", "none");

/** A published run whose code review findings are still open: listing them, then archiving. */
export const publishedWithOpenFindingsSteps = (run: string): readonly NextStep[] => [
  ...findingsOpenSteps(run),
  archiveMergedStep(run),
];

export const publishedSettledSteps = (run: string): readonly NextStep[] => [archiveMergedStep(run)];

/** A compliance review that reported no finding: the run's own steps already cover a run in
 *  review. */
export const complianceWithoutFindingSteps = (_run: string): readonly NextStep[] => [];
