// `phax finding post <run> <id>…` (spec finding-ids-and-fates §5.23, §5.24): posts, on the pull
// request the run's publication.json names (for a fix run that landed, the publication.json of the
// run it landed on), one comment per named finding naming its fate, after pushing
// the run branch when a named finding is fixed. It writes no record, so it is the retry when a
// fate command could not update the pull request, and it never records a fate twice. It ignores
// `publish.auto`: it is an explicit request to post. A call naming a fixed finding first asks
// GitHub the pull request's state: closed, it is refused; merged, it posts without pushing when
// every named fix is found on the base branch, and is refused otherwise, naming the `--commit`
// retry (spec finding-fix-identity §5.13, §5.14). Every refusal comes before any push or comment;
// only that state query precedes one.
import { Effect } from "effect";
import type { RegistryCorruptionError } from "../domain/errors.js";
import type { UsableHome } from "./phaxHome.js";
import { isFindingId } from "../domain/findings/fixCall.js";
import { fixCommitStep, NAME_THE_COMMIT } from "../domain/nextSteps/findingSteps.js";
import { type FindingPostRefusedError, postRefused, unknownFindings } from "./findingRefusals.js";
import type { FileSystem, FsError } from "../ports/fs.js";
import type { Git, GitError } from "../ports/git.js";
import type { GitHub } from "../ports/github.js";
import type { PrFinding } from "../domain/publish/prFindings.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import {
  type FindingFateRecordUnreadableError,
  listRunFindings,
  type FindingReviewUnreadableError,
  type FindingRunRefError,
  resolveFindingRun,
  resolveFixesHolder,
  type ResolvedFindingRun,
} from "./findingList.js";
import {
  type FindingPullRequestNotUpdatedError,
  type PullRequestPosted,
  pullRequestStateBeforeFix,
  pushAndComment,
  readRunPullRequest,
} from "./findingPullRequest.js";

export interface FindingPostAnswer {
  readonly run: {
    readonly namespace: string;
    readonly shortName: string;
    readonly runId: string;
    readonly state: ResolvedFindingRun["state"];
  };
  readonly pullRequest: PullRequestPosted;
  /**
   * The pull request's state, as GitHub answered before a fixed comment reached it; null when
   * no fixed finding was named, so no state was asked.
   */
  readonly pullRequestState: "open" | "merged" | null;
  /** The named findings, in the order named. */
  readonly findings: readonly PrFinding[];
}

export type FindingPostError =
  | FindingPostRefusedError
  | FindingPullRequestNotUpdatedError
  | FindingRunRefError
  | FindingReviewUnreadableError
  | FindingFateRecordUnreadableError
  | GitError
  | FsError
  | RegistryCorruptionError;

const refuse = (refusal: Parameters<typeof postRefused>[0]) => Effect.fail(postRefused(refusal));

const short = (sha: string) => sha.slice(0, 7);

/**
 * Why a fixed finding's comment cannot reach a merged pull request: its fix is not found on the
 * base branch `base` (spec finding-fix-identity §5.13). Null for a finding that is not fixed, or
 * whose fix is found on `base`.
 */
function notOnBase(finding: PrFinding, base: string, shortName: string): string | null {
  if (finding.fate !== "fixed") return null;
  const { landed } = finding;
  if (landed !== null && landed.status === "found" && landed.branch === base) return null;
  const latest = finding.history.at(-1);
  const recorded = landed?.recorded ?? (latest?.fate === "fixed" ? latest.commit : "");
  const head = `${finding.id} of ${shortName} is fixed by ${short(recorded)}`;
  if (landed === null) return `${head}, not found on ${base}`;
  if (landed.status === "found") return `${head}, found on ${landed.branch} but not on ${base}`;
  if (landed.status === "ambiguous") {
    return `${head}, and ${landed.commits.length} commits of ${landed.branch} match it: ${landed.commits.map(short).join(", ")}`;
  }
  const [first = base, second] = landed.branches;
  return second === undefined
    ? `${head}, not found on ${first}`
    : `${head}, found on neither ${first} nor ${second}`;
}

/** Posts the comments of the findings the call names, already settled, on the run's pull request. */
export function postFindings(input: {
  readonly ref: string;
  readonly operands: readonly string[];
  readonly config: ResolvedConfig;
  /** The command's phax home (resolveFindingRun's). */
  readonly home: UsableHome;
}): Effect.Effect<FindingPostAnswer, FindingPostError, FileSystem | Git | GitHub> {
  return Effect.gen(function* () {
    const { config, home } = input;

    // 1. The ids.
    const bad = input.operands.filter((operand) => !isFindingId(operand));
    if (bad.length > 0) {
      return yield* refuse(`${bad.join(", ")} is not a finding id (F2, C1)`);
    }
    const ids = [...new Set(input.operands)];
    if (ids.length === 0) {
      return yield* refuse("no finding named: give one or more finding ids (F2, C1) after the run");
    }

    // 2. The run, 3. its findings.
    const run = yield* resolveFindingRun(input.ref, config, home);
    const listed = yield* listRunFindings({ ref: input.ref, config, home });
    const byId = new Map(listed.document.findings.map((finding) => [finding.id, finding]));
    const unknown = ids.filter((id) => !byId.has(id));
    if (unknown.length > 0) {
      return yield* refuse(unknownFindings(input.ref, run.shortName, unknown));
    }
    const findings = ids.flatMap((id) => {
      const found = byId.get(id);
      return found === undefined ? [] : [found];
    });
    for (const finding of findings) {
      if (finding.fate === "open" || finding.fate === "unrecorded") {
        return yield* refuse(`${finding.id} is ${finding.fate}: it has no fate to post`);
      }
    }

    // 4. The pull request: a landed fix run's is the one of the run it landed on.
    const holder = yield* resolveFixesHolder(run, config, home);
    const pullRequest = yield* readRunPullRequest(holder.runFolder).pipe(
      Effect.catch((newer) => refuse(newer.message)),
    );
    if (pullRequest === null) {
      return yield* refuse(
        `${holder.shortName} has no recorded pull request (no publication.json with its URL in the run folder): nothing to post`,
      );
    }

    // 5. A fixed finding reaches an open pull request, or a merged one when its fix is found on
    // the base branch.
    const repoRoot = run.target.kind === "project" ? run.target.repoRoot : config.repoRoot;
    const fixed = findings.filter((finding) => finding.fate === "fixed").map((f) => f.id);
    let pullRequestState: FindingPostAnswer["pullRequestState"] = null;
    if (fixed.length > 0) {
      const state = yield* pullRequestStateBeforeFix({
        ref: input.ref,
        run: holder,
        pullRequest,
        ids,
        recorded: [],
        commit: null,
        repoRoot,
      });
      if (state === "closed") {
        const others = findings.filter((finding) => finding.fate !== "fixed").map((f) => f.id);
        return yield* refuse(
          `${pullRequest} is ${state}: phax pushes nothing to it and posts no fixed comment on it (${fixed.join(", ")} ${fixed.length === 1 ? "is" : "are"} fixed); nothing was pushed or commented` +
            (others.length > 0 ? `. Name only ${others.join(", ")} to post the rest` : ""),
        );
      }
      if (state === "merged") {
        const base = listed.document.run.baseBranch;
        const missing = findings.flatMap((finding) => {
          const clause = notOnBase(finding, base, run.shortName);
          return clause === null
            ? []
            : [
                {
                  problem: `${clause}: nothing was commented.`,
                  step: fixCommitStep(input.ref, [finding.id], NAME_THE_COMMIT),
                },
              ];
        });
        // phax never fetches: a pull request merged on the forge reaches a local base branch only
        // once it is pulled, and until then no --commit names a commit of it either.
        if (missing.length > 0) {
          const pull = `If the pull request was merged on the forge, update ${base} first (for example with git pull), then post again`;
          return yield* refuse({
            message: [...missing.map(({ problem, step }) => `${problem} ${step.why}`), pull].join(
              " ",
            ),
            problem: [...missing.map(({ problem }) => problem), pull].join(" "),
            next: missing.map(({ step }) => step),
          });
        }
      }
      pullRequestState = state;
    }

    // 6. and 7. Push when a finding is fixed and the pull request is open, then comment.
    const posted = yield* pushAndComment({
      ref: input.ref,
      // The comment names the run whose findings they are.
      run: { ...holder, runId: run.runId },
      pullRequest,
      findings,
      push: config.publish.pushBranch && pullRequestState === "open",
      remote: config.publish.remote,
      recorded: [],
      commit: null,
      repoRoot,
      config,
      home,
    });
    return {
      run: {
        namespace: run.namespace,
        shortName: run.shortName,
        runId: run.runId,
        state: run.state,
      },
      pullRequest: posted,
      pullRequestState,
      findings,
    };
  });
}
