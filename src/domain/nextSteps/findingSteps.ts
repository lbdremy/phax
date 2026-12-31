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
const findingStep = (
  run: string,
  id: string,
  lead = `Fix ${id}, then commit and record it`,
): NextStep =>
  unwrittenStep(
    lead,
    ["finding", "fix", run, id, "--by", [WHO], "--", [{ missing: "paths" }]],
    "none",
  );

/** Fixing one finding with a fix run, gated and landed on the run in review that `run` reviewed or
 *  fixed: phax does not know who fixes it. */
const fixRunStep = (run: string, id: string): NextStep =>
  unwrittenStep(`Fix ${id} under a gate`, ["do", "--fixes", run, id, "--by", [WHO]], "none");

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

// ── A run's list of findings ───────────────────────────────────────────────

/** Findings of a run, in the list's order. */
interface RunFindings {
  readonly run: string;
  readonly ids: readonly string[];
}

/** Open code review findings of a run in review: for each, a fix run, then a fix by hand. */
export const openCodeReviewSteps = ({ run, ids }: RunFindings): readonly NextStep[] =>
  ids.flatMap((id) => [
    fixRunStep(run, id),
    findingStep(run, id, "Or fix it by hand, then commit and record it"),
  ]);

/** Open code review findings of a completed fix run: a new fix run for each, which lands on the
 *  run in review the fix run landed on. `phax finding fix` takes only a run in review. */
export const openFixRunSteps = ({ run, ids }: RunFindings): readonly NextStep[] =>
  ids.map((id) => fixRunStep(run, id));

/** Open code review findings of a run that is no longer in review: phax commits a fix only on a run
 *  in review, so each finding is recorded with the commit that fixed it. */
export const openAfterReviewSteps = ({ run, ids }: RunFindings): readonly NextStep[] =>
  ids.map((id) => fixCommitStep(run, [id], `Once ${id} is fixed, record the commit that fixes it`));

const COMPLIANCE_FINDINGS = { missing: "findings", named: "the ids of the findings" } as const;

/** Open compliance findings: dismissing some, deferring others. phax does not know which. */
export const openComplianceSteps = (run: string): readonly NextStep[] => [
  unwrittenStep(
    "Dismiss the compliance findings that need nothing",
    [
      "finding",
      "dismiss",
      run,
      [COMPLIANCE_FINDINGS],
      "--by",
      "operator",
      "--why",
      [{ missing: "reason" }],
    ],
    "operator",
  ),
  unwrittenStep(
    "Or defer the ones to take up later",
    [
      "finding",
      "defer",
      run,
      [COMPLIANCE_FINDINGS],
      "--by",
      "operator",
      "--to",
      [{ missing: "file", named: "the file that takes them over" }],
      "--why",
      [{ missing: "reason" }],
    ],
    "operator",
  ),
];

/** Fixes found on no branch, or found twice: naming the commit of each. */
export const lostFixSteps = ({ run, ids }: RunFindings): readonly NextStep[] =>
  ids.map((id) => fixCommitStep(run, [id], `Name the commit that carries the fix of ${id}`));

export const noFindingWaitsSteps = (_settled: true): readonly NextStep[] => [];

/** What of a listed finding its next steps depend on. */
interface ListedFinding {
  readonly id: string;
  readonly source: "code-review" | "compliance-review";
  readonly fate: string;
  readonly landed: { readonly status: "found" | "ambiguous" | "not-found" } | null;
}

/**
 * Where a run stands for its open findings: `in-review`, the only stage in which phax commits a
 * fix; `fix-not-landed`, a fix run in review, which lands or is given up before anything fixes its
 * findings; `fix-landed`, a fix run that landed, whose findings a new fix run takes; or `over`.
 */
export type FindingStage = "in-review" | "fix-not-landed" | "fix-landed" | "over";

/** Which builders give what follows the list of the run's findings. */
export function findingListStatesOf(
  run: string,
  findings: readonly ListedFinding[],
  stage: FindingStage,
) {
  const open = findings.filter(({ fate }) => fate === "open");
  const toFix = open.filter(({ source }) => source === "code-review").map(({ id }) => id);
  const toSettle = open.some(({ source }) => source === "compliance-review");
  const lost = findings
    .filter(({ landed }) => landed !== null && landed.status !== "found")
    .map(({ id }) => id);
  if (toFix.length === 0 && !toSettle && lost.length === 0) return { "all-settled": true as const };
  const fixes = { run, ids: toFix };
  const fixable = toFix.length > 0;
  return {
    ...(fixable && stage === "in-review" ? { "open/code-review": fixes } : {}),
    ...(fixable && stage === "fix-not-landed" ? { "open/code-review-fix-not-landed": run } : {}),
    ...(fixable && stage === "fix-landed" ? { "open/code-review-fix-run": fixes } : {}),
    ...(fixable && stage === "over" ? { "open/code-review-no-longer-in-review": fixes } : {}),
    ...(toSettle ? { "open/compliance": run } : {}),
    ...(lost.length > 0 ? { "fix-lost": { run, ids: lost } } : {}),
  };
}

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
export const trailersMissingSteps = ({ run, ids }: RunFindings): readonly NextStep[] => [
  recordRebasedStep(run, ids),
];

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

// ── A fix run's landing ────────────────────────────────────────────────────

/** A fix run that landed and posted all it had to: nothing waits. */
export const fixLandedSteps = (_landed: true): readonly NextStep[] => [];

/** A fix run that landed and recorded its fates, whose push or comments did not reach the
 *  reviewed run's pull request: posting them, on the reviewed run `run`. */
export const fixNotPostedSteps = ({ run, ids }: RunFindings): readonly NextStep[] => [
  findingPostStep(run, ids),
];

/** A fix run that landed on a run with no pull request, whose push failed: phax has no command that
 *  pushes the final branch alone. */
export const fixNotPushedSteps = (push: {
  readonly run: string;
  readonly branch: string;
  readonly remote: string;
}): readonly NextStep[] => [
  {
    argv: null,
    why: `Push the final branch from the final worktree of ${push.run} with \`git push ${push.remote} ${push.branch}\`, once the cause is fixed.`,
    approval: "none",
  },
];

/** Giving a fix run up: its branch and worktree leave with it, and its findings stay open. */
const archiveFixStep = (fixRun: string): RunnableStep =>
  phaxStep(["archive", fixRun], "Give the fix up; its findings stay open.", "operator");

/** Landing a stopped fix run again once its cause is gone, which a caller may do alone. */
const landAgainStep = (fixRun: string): RunnableStep =>
  phaxStep(["resume", fixRun, "--yes"], "Land the fix again, once the cause is gone.", "none");

/** A landing held by a `bug` in the fix's own code review, or by a review that failed: landing it
 *  all the same is a person's call, since its review did not clear it. */
export const fixHeldSteps = (fixRun: string): readonly NextStep[] => [
  phaxStep(
    ["resume", fixRun, "--yes"],
    "Land the fix all the same, once a person has read its review.",
    "operator",
  ),
  archiveFixStep(fixRun),
];

/** A landing stopped by a rebase that conflicts: rebasing by hand onto the reviewed run's tip
 *  `tip`, in the fix run's worktree, then landing again. */
export const fixConflictSteps = ({
  fixRun,
  tip,
}: {
  readonly fixRun: string;
  readonly tip: string;
}): readonly NextStep[] => [
  {
    argv: null,
    why: `Rebase the fix onto ${tip} in the fix run's worktree, resolving the conflicts.`,
    approval: "none",
  },
  landAgainStep(fixRun),
  archiveFixStep(fixRun),
];

/** A landing stopped by a red gate: correcting the tree in the fix run's worktree in a commit, since
 *  a landing takes commits only, then landing again. */
export const fixRedGateSteps = (fixRun: string): readonly NextStep[] => [
  {
    argv: null,
    why: "Correct the fix in the fix run's worktree, and commit the correction.",
    approval: "none",
  },
  landAgainStep(fixRun),
  archiveFixStep(fixRun),
];

/** A landing stopped by changes of the fix run's own worktree that no commit holds: committing or
 *  removing them, then landing again. */
export const fixUncommittedSteps = (fixRun: string): readonly NextStep[] => [
  {
    argv: null,
    why: "Commit the changes in the fix run's worktree, or remove them.",
    approval: "none",
  },
  landAgainStep(fixRun),
  archiveFixStep(fixRun),
];

/** A landing stopped because the reviewed run's final worktree is not on its final branch
 *  `branch`: checking it out there again, then landing again. */
export const fixOffBranchSteps = ({
  fixRun,
  branch,
}: {
  readonly fixRun: string;
  readonly branch: string;
}): readonly NextStep[] => [
  {
    argv: null,
    why: `Check out ${branch} again in the reviewed run's final worktree, once any rebase there is over.`,
    approval: "none",
  },
  landAgainStep(fixRun),
  archiveFixStep(fixRun),
];

/** A landing stopped by an uncommitted change in the way: landing again once the change is moved
 *  away. */
export const fixStoppedSteps = (fixRun: string): readonly NextStep[] => [
  landAgainStep(fixRun),
  archiveFixStep(fixRun),
];

/** A landing stopped because the reviewed run's pull request is merged or closed: a resume would
 *  stop again, so only giving the fix up is left. */
export const fixPullRequestStoppedSteps = (fixRun: string): readonly NextStep[] => [
  archiveFixStep(fixRun),
];
