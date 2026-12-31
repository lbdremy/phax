// A fix run's landing on its root run (spec finding-fix-runs §5.10–§5.24, §5.39): once the fix's
// gate is green and its reviews have run, under the root run's own lock, phax checks the fix's own
// code review, reads the root's pull request again, rebases the fix onto a root tip that moved and
// gates the rebased tree, fast-forwards the root's final branch and worktree, records each finding
// fixed by the landed commit, pushes and comments as the applied publication level allows, and
// completes the fix run. A hold or a stop lands nothing and records no fate.
//
// Each step is written to run-status `fix.landing` before the next runs, through the
// FixLandingRecorded and FixRunLanded events, so that a landing goes on from where it stopped
// (`landingStart`): a fate is never written twice and a comment is posted at most once. `phax
// resume` goes on through `resumeLanding`, which retries a held, stopped or cut-short landing. The
// fix's own code review is asked while the landing is `waiting`, whoever lands it: past that
// status it was asked already, so a landing that was held or stopped is never held again. Every
// read and write goes through a port.
import { randomUUID } from "node:crypto";
import { join, relative } from "node:path";
import { Data, Effect, Result } from "effect";
import { decodeRunId } from "../domain/branded.js";
import {
  GateFailedError,
  GateStepRefusedError,
  GateStepWroteError,
  type LegacyRunRefusedError,
  LockConflictError,
  problemTextOf,
  type RegistryCorruptionError,
  type SetupCommandFailedError,
} from "../domain/errors.js";
import type { PhaxEvent } from "../domain/events.js";
import { pathClassesOf } from "../domain/findings/pathClass.js";
import { withoutFateKey } from "../domain/findings/landed.js";
import {
  type FixReview,
  type LandingHold,
  landingHold,
  landingStart,
  needsGate,
} from "../domain/fixRun/landing.js";
import { makeGateRequest } from "../domain/gate/gateRequest.js";
import { selectGateSteps } from "../domain/gate/selectSteps.js";
import { lastRecordedAttemptLogName } from "../domain/gate/attemptFiles.js";
import { runKey } from "../domain/runRef.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import { GitHub } from "../ports/github.js";
import { Lock } from "../ports/lock.js";
import type { OutputPort } from "../ports/output.js";
import type { Shell, ShellError } from "../ports/shell.js";
import type { SystemTelemetry } from "../ports/systemTelemetry.js";
import type { CodeReviewFindingEntry } from "../schemas/findingList.js";
import type { FindingFateEntry } from "../schemas/findingFateRecord.js";
import { readDoRequestFile, readPhaxPlanFile } from "../schemas/persisted.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import type { FixRecord, Landing, RunStatus } from "../schemas/status.js";
import { dispatch } from "./dispatcher.js";
import {
  fateRecordDestination,
  type FindingRecordsOffError,
  type FindingRecordsUnavailableError,
  readRunFateRecords,
  writeFateRecord,
} from "./findingFateRecords.js";
import { listRunFindings, resolveFindingRun, type ResolvedFindingRun } from "./findingList.js";
import {
  type FindingPullRequestNotUpdatedError,
  type PullRequestPosted,
  pullRequestNotUpdated,
  pushAndComment,
  pushRunBranch,
  readRunPullRequest,
} from "./findingPullRequest.js";
import { resolveGateProfile, runGates, serializeGateRequest } from "./gates.js";
import type { UsableHome } from "./phaxHome.js";
import { setRunStatus } from "./registry.js";
import { readRunReviews } from "./runReviews.js";
import { readRunStatusForWrite } from "./runStatusStore.js";
import { gitFailureLine } from "./writeReviewRecord.js";

/** A landing that cannot go on for a reason no stop records: what is missing, as a sentence. */
class FixLandingError extends Data.TaggedError("FixLandingError")<{
  readonly message: string;
}> {}

interface LandFixRunInput {
  /** The fix run's run folder. */
  readonly runFolder: string;
  readonly config: ResolvedConfig;
  /** The command's phax home (resolveFindingRun's). */
  readonly home: UsableHome;
  /** Set when the fix run has just reached review: the tree of its tip is recorded green, the
   *  gate log of its final phase with it, before anything else. */
  readonly reachedReview: { readonly finalPhaseId: string } | null;
  /** Where the wait for the root's lock is said, once. */
  readonly output: OutputPort;
}

/** A stopped landing, as run-status `fix.landing` records it. */
type LandingStop = Extract<Landing, { readonly status: "stopped" }>;

/** A bug of the fix's own code review that holds its landing. */
interface HeldBug {
  readonly id: string;
  readonly file: string;
  readonly line: number | null;
  readonly message: string;
}

/** The push of a root with no pull request failed, once the fix landed and its fates were
 *  recorded: `phax finding post` has no pull request to retry it on. */
export class FixBranchNotPushedError extends Data.TaggedError("FixBranchNotPushedError")<{
  readonly message: string;
  readonly branch: string;
  readonly remote: string;
  /** The root run's short name: the branch is pushed from its final worktree. */
  readonly root: string;
}> {}

/** What failed after a landing: its landing and its fates stay. */
type LandingFailure = FindingPullRequestNotUpdatedError | FixBranchNotPushedError;

/** How a landing ended. */
export type LandingAnswer =
  | {
      readonly kind: "landed";
      /** The root run, its final branch and the run whose findings were fixed. */
      readonly root: string;
      readonly reviewed: string;
      /** The reviewed run as a command of this project names it: its short name here, else its
       *  qualified name. */
      readonly reviewedRef: string;
      readonly branch: string;
      /** The commits the fast-forward brought onto the root's final branch. */
      readonly commits: number;
      readonly from: string;
      readonly to: string;
      /** The landed commit that carries the fate key: each finding is recorded fixed by it. */
      readonly commit: string;
      readonly findings: ReadonlyArray<string>;
      /** The fix run's applied publication level. */
      readonly publication: "none" | "push" | "pull-request";
      /** The root's pull request, or null when it has none. */
      readonly pullRequest: string | null;
      readonly pushed: PullRequestPosted["pushed"];
      /** The comments posted by this call, and every id left unposted. */
      readonly posted: ReadonlyArray<{ readonly finding: string; readonly url: string }>;
      readonly unposted: ReadonlyArray<string>;
      /** The push or a comment that failed after the landing: raised once the run is completed. */
      readonly failure: LandingFailure | null;
    }
  | {
      readonly kind: "held";
      readonly hold: LandingHold;
      /** Each bug of the hold, as the fix's own code review gave it; none for a failed review. */
      readonly bugs: ReadonlyArray<HeldBug>;
    }
  | {
      readonly kind: "stopped";
      readonly stop: LandingStop;
      readonly root: { readonly qualifiedName: string; readonly shortName: string };
      /** The fix run's branch, which keeps its commits. */
      readonly fixBranch: string;
    };

export type LandFixRunError =
  | FixLandingError
  | FindingRecordsOffError
  | FindingRecordsUnavailableError
  | GitError
  | FsError
  | ShellError
  | SetupCommandFailedError
  | RegistryCorruptionError
  | LegacyRunRefusedError;

const WAIT = "5 seconds";
const LANDING_FOLDER = "landing";
const GATE_LOG = /^gate-attempt-(\d{2})\.log$/;

const fail = (message: string) => Effect.fail(new FixLandingError({ message }));

/** `resolveFindingRun`, its refusals a FixLandingError. */
function resolveRun(ref: string, config: ResolvedConfig, home: UsableHome) {
  return resolveFindingRun(ref, config, home).pipe(
    Effect.catchTag("FindingRunRefError", (error) => fail(error.message)),
  );
}

/**
 * Takes the root's run lock for `body`: a lock another process holds is waited for, polling every
 * five seconds, and said once; a stale lock is taken over as the Lock port takes one over.
 */
function withRootLock<A, E, R>(
  key: string,
  output: OutputPort,
  body: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | FsError | LockConflictError, R | Lock> {
  return Effect.gen(function* () {
    const lock = yield* Lock;
    const acquire = Effect.gen(function* () {
      let said = false;
      let taken = yield* Effect.result(lock.acquire(key));
      while (Result.isFailure(taken) && taken.failure instanceof LockConflictError) {
        if (!said) {
          // -1 is a lock whose holder could not be read: the refusal says so.
          const { lockingPid, message } = taken.failure;
          const why = lockingPid === -1 ? message : `its lock is held by pid ${lockingPid}`;
          output.warn(`[phax] waiting for the landing on ${key}: ${why}`);
          said = true;
        }
        yield* Effect.sleep(WAIT);
        taken = yield* Effect.result(lock.acquire(key));
      }
      if (Result.isFailure(taken)) yield* Effect.fail(taken.failure);
    });
    return yield* Effect.acquireUseRelease(
      acquire,
      () => body,
      () => lock.release(key).pipe(Effect.ignore),
    );
  });
}

/** The fix's own code review as the hold reads it, with its findings as they are listed. */
function readFixReview(
  fixRun: ResolvedFindingRun,
  applied: boolean,
  context: { readonly config: ResolvedConfig; readonly home: UsableHome },
) {
  return Effect.gen(function* () {
    const none: { review: FixReview; findings: ReadonlyArray<CodeReviewFindingEntry> } = {
      review: { kind: "none" },
      findings: [],
    };
    if (!applied) return none;
    const reviews = yield* readRunReviews({
      runId: fixRun.runId,
      runFolder: fixRun.runFolder,
      source: fixRun.source,
    });
    if (!reviews.reviews.some(({ review }) => review.source === "code-review")) {
      const failed: FixReview = { kind: "failed" };
      return { ...none, review: failed };
    }
    const listed = yield* listRunFindings({
      ref: runKey(fixRun.namespace, fixRun.shortName),
      ...context,
    }).pipe(Effect.catch((error) => fail(error.message)));
    const findings = listed.document.findings.flatMap((finding) =>
      finding.source === "code-review" ? [finding] : [],
    );
    const review: FixReview = {
      kind: "answered",
      findings: findings.map(({ id, severity }) => ({ id, severity })),
    };
    return { review, findings };
  });
}

/** The fate's `by`: who asked for the fix run, as its do-request.json records it. */
function requesterOf(runFolder: string) {
  return Effect.gen(function* () {
    const path = join(runFolder, "do-request.json");
    const text = yield* (yield* FileSystem).readText(path);
    const parsed = yield* Effect.try({
      try: (): unknown => JSON.parse(text),
      catch: () => new FixLandingError({ message: `${path} is not valid JSON` }),
    });
    const read = readDoRequestFile(path, parsed);
    if (Result.isFailure(read)) return yield* fail(read.failure.message);
    const { requester } = read.success;
    const by: Extract<FindingFateEntry, { fate: "fixed" }>["by"] =
      requester.kind === "operator"
        ? { kind: "operator", name: requester.name }
        : { kind: "machine", grant: requester.grant };
    return by;
  });
}

/** The fix run's plan phases, which the landing gate's request projects. */
function planPhasesOf(runFolder: string) {
  return Effect.gen(function* () {
    const path = join(runFolder, "phax-plan.json");
    const text = yield* (yield* FileSystem).readText(path);
    const parsed = yield* Effect.try({
      try: (): unknown => JSON.parse(text),
      catch: () => new FixLandingError({ message: `${path} is not valid JSON` }),
    });
    const read = readPhaxPlanFile(path, parsed);
    if (Result.isFailure(read)) return yield* fail(read.failure.message);
    return read.success.plan.phases;
  });
}

/**
 * Lands the fix run whose run folder is `input.runFolder`, which is in `review_open` with its run
 * lock held by the caller. Answers `landed`, `held` or `stopped`; a push or a comment that failed
 * after the landing is the landed answer's `failure`, to raise once the run is completed.
 */
export function landFixRun(
  input: LandFixRunInput,
): Effect.Effect<
  LandingAnswer,
  LandFixRunError | LockConflictError,
  FileSystem | Git | GitHub | Shell | Lock | SystemTelemetry
> {
  return Effect.gen(function* () {
    const { config, home, output, runFolder } = input;
    const git = yield* Git;
    const fs = yield* FileSystem;
    const status: RunStatus = yield* readRunStatusForWrite(runFolder);
    const first = status.fix;
    if (first === null) return yield* fail(`${runFolder} is not a fix run's: its \`fix\` is null`);
    const context = { config, home };
    const fixRun = yield* resolveRun(runKey(status.namespace, status.shortName), config, home);
    const root = yield* resolveRun(first.root.qualifiedName, config, home);
    const reviewed =
      first.reviewed.qualifiedName === first.root.qualifiedName
        ? root
        : yield* resolveRun(first.reviewed.qualifiedName, config, home);
    const fixWorktree = fixRun.worktreePath;
    const fixBranch = fixRun.runBranch;
    const rootWorktree = root.worktreePath;
    const rootBranch = root.runBranch;
    if (fixWorktree === null || fixBranch === null) {
      return yield* fail(`the fix run ${fixRun.shortName} has no final worktree to land from`);
    }
    if (rootWorktree === null || rootBranch === null) {
      return yield* fail(`the run ${first.root.qualifiedName} has no final worktree to land on`);
    }
    // The fates are written to the reviewed run's records: checked before anything moves.
    const destination = yield* fateRecordDestination(reviewed.target);
    const repo = config.repoRoot;
    // The reviewed run as a retry names it: by its short name in this project.
    const reviewedRef =
      first.reviewed.qualifiedName === runKey(config.namespace, first.reviewed.shortName)
        ? first.reviewed.shortName
        : first.reviewed.qualifiedName;

    let fix: FixRecord = first;
    const decodedRun = decodeRunId(status.shortName);
    if (Result.isFailure(decodedRun)) {
      return yield* fail(`the fix run's short name ${status.shortName} names no run`);
    }
    const eventRun = decodedRun.success;
    const eventBase = () => ({
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      run: eventRun,
    });
    const ctx = { runPath: runFolder, shortName: status.shortName };
    const send = (event: PhaxEvent, next: FixRecord) =>
      Effect.gen(function* () {
        const sent = yield* dispatch(event, ctx);
        if (sent.disposition !== "Handled") {
          yield* fail(
            `the landing of ${status.shortName} could not be recorded: ${sent.reason ?? sent.disposition}`,
          );
        }
        fix = next;
      });
    /** Writes `next` as the fix run's `fix` before the landing goes on. */
    const record = (next: FixRecord) =>
      send({ ...eventBase(), type: "FixLandingRecorded", fix: next }, next);
    const recordLanding = (landing: Landing) => record({ ...fix, landing });
    const stopped = (stop: LandingStop) =>
      Effect.as(recordLanding(stop), {
        kind: "stopped",
        stop,
        root: { qualifiedName: first.root.qualifiedName, shortName: first.root.shortName },
        fixBranch,
      } satisfies LandingAnswer);
    const rootTip = Effect.gen(function* () {
      const tip = yield* git.resolveRef(repo, `refs/heads/${rootBranch}`);
      if (tip === null) return yield* fail(`the final branch ${rootBranch} does not exist`);
      return tip;
    });

    return yield* withRootLock(
      first.root.qualifiedName,
      output,
      Effect.gen(function* () {
        // 0. The tree the fix run reached review with passed its gate.
        if (input.reachedReview !== null) {
          const tree = yield* git.headTree(fixWorktree);
          if (needsGate(fix.gates, tree)) {
            const phaseFolder = join(runFolder, input.reachedReview.finalPhaseId);
            const names = yield* fs.list(phaseFolder).pipe(Effect.orElseSucceed(() => []));
            const name = lastRecordedAttemptLogName(names);
            const log = name === undefined ? null : `${input.reachedReview.finalPhaseId}/${name}`;
            yield* record({ ...fix, gates: [...fix.gates, { tree, outcome: "green", log }] });
          }
        }

        const tipAtStart = yield* rootTip;
        let start = landingStart(fix.landing, tipAtStart, fix.findings);
        // A landing cut short after its fast-forward, on a root that moved on since: the root
        // holds `to`, so the fast-forward happened and the landing goes on at the fates.
        if (start.step === "moved" && fix.landing.status === "landing") {
          const { from, to } = fix.landing;
          const holdsTo = (yield* git.mergeBase(repo, tipAtStart, to)) === to;
          if (holdsTo) start = { step: "record", from, to };
        }
        if (start.step === "landed") {
          return yield* fail(`the fix run ${status.shortName} has already landed`);
        }

        // 1. The hold, while nothing recorded says that the fix's review was asked. A run cut short
        // in review, before or while its reviews ran, still waits: it is held as a first landing.
        if (fix.landing.status === "waiting") {
          const read = yield* readFixReview(fixRun, status.finish.codeReview.value, context);
          const hold = landingHold(read.review);
          if (hold !== null) {
            yield* recordLanding({ status: "held", ...hold });
            const held: ReadonlyArray<string> = hold.cause === "bug" ? hold.findings : [];
            const bugs = read.findings
              .filter(({ id }) => held.includes(id))
              .map(({ id, file, line, message }) => ({ id, file, line, message }));
            return { kind: "held", hold, bugs } satisfies LandingAnswer;
          }
        }

        // 2. The root's pull request, read again.
        let pullRequestKnown = true;
        const pullRequest = yield* readRunPullRequest(root.runFolder).pipe(
          Effect.catch((newer) =>
            Effect.sync(() => {
              pullRequestKnown = false;
              output.warn(`[phax] Warning: ${newer.message}; no pull request is updated`);
              return null;
            }),
          ),
        );
        // Nothing has moved yet at the fast-forward either: a landing cut short there may resume long
        // after, once the pull request was merged.
        if (
          start.step === "from-start" ||
          start.step === "moved" ||
          start.step === "fast-forward"
        ) {
          if (pullRequest !== null) {
            const state = yield* Effect.result(
              (yield* GitHub).pullRequestState({ pullRequest, repo: rootWorktree }),
            );
            if (Result.isFailure(state)) {
              const { stderr, message } = state.failure;
              output.warn(
                `[phax] Warning: could not read the state of pull request ${pullRequest} of ${first.root.qualifiedName}: ${gitFailureLine(stderr !== undefined && stderr !== "" ? stderr : message)}; going on`,
              );
            } else if (state.success !== "open") {
              return yield* stopped({
                status: "stopped",
                reason: "pull-request",
                url: pullRequest,
                state: state.success,
              });
            }
          }
        }

        // 3. to 5. The fix onto the root's tip, gated, and the fast-forward.
        let range: { readonly from: string; readonly to: string } | null =
          start.step === "fast-forward" || start.step === "record" ? start : null;
        if (
          start.step === "from-start" ||
          start.step === "moved" ||
          start.step === "fast-forward"
        ) {
          // A landing gates the files of the fix run's worktree and lands its HEAD: a change that no
          // commit holds would be gated, then left behind.
          const [uncommitted, ...others] = (yield* git.workingTreeStatus(fixWorktree)).map(
            ({ path }) => path,
          );
          if (uncommitted !== undefined) {
            return yield* stopped({
              status: "stopped",
              reason: "uncommitted",
              paths: [uncommitted, ...others],
            });
          }
          let pending: { readonly from: string; readonly to: string } | null =
            start.step === "fast-forward" ? start : null;
          for (;;) {
            if (pending === null) {
              const tip = yield* rootTip;
              // A fix that already sits on the tip (a person rebased it, resolving a conflict) is
              // not rebased again: only its new base is recorded.
              if (tip !== fix.onto) {
                const base = yield* ownCommitsBase(repo, {
                  onto: fix.onto,
                  tip,
                  head: yield* git.headCommit(fixWorktree),
                });
                const rebased =
                  base === tip
                    ? ({ kind: "rebased" } as const)
                    : yield* git.rebaseOnto(fixWorktree, base, tip);
                if (rebased.kind === "conflict") {
                  const [path, ...paths] = rebased.paths;
                  if (path === undefined) {
                    return yield* fail(`rebasing onto ${tip} conflicted, naming no path`);
                  }
                  return yield* stopped({
                    status: "stopped",
                    reason: "conflict",
                    tip,
                    paths: [path, ...paths],
                  });
                }
                // The landing keeps its status: `waiting` would ask the review again.
                yield* record({ ...fix, onto: tip });
              }
              const to = yield* git.headCommit(fixWorktree);
              const tree = yield* git.headTree(fixWorktree);
              if (needsGate(fix.gates, tree)) {
                const gate = yield* gateTree({
                  runFolder,
                  status,
                  fix,
                  worktree: fixWorktree,
                  config,
                });
                const gates = [...fix.gates, { tree, outcome: gate.outcome, log: gate.log }];
                if (gate.outcome === "red") {
                  const stop: LandingStop = {
                    status: "stopped",
                    reason: "red-gate",
                    tip: to,
                    log: gate.log,
                  };
                  yield* record({ ...fix, gates, landing: stop });
                  return {
                    kind: "stopped",
                    stop,
                    root: {
                      qualifiedName: first.root.qualifiedName,
                      shortName: first.root.shortName,
                    },
                    fixBranch,
                  } satisfies LandingAnswer;
                }
                yield* record({ ...fix, gates });
              }
              yield* recordLanding({ status: "landing", from: tip, to });
              pending = { from: tip, to };
            }
            const moved = yield* git.fastForward(
              rootWorktree,
              rootBranch,
              pending.from,
              pending.to,
            );
            if (moved.kind === "moved") break;
            if (moved.kind === "off-branch") {
              return yield* stopped({
                status: "stopped",
                reason: "off-branch",
                branch: rootBranch,
                checkedOut: moved.checkedOut,
              });
            }
            if (moved.kind === "blocked") {
              const [path, ...paths] = moved.paths;
              if (path === undefined)
                return yield* fail("the fast-forward was blocked, naming no path");
              return yield* stopped({
                status: "stopped",
                reason: "dirty",
                paths: [path, ...paths],
              });
            }
            // Someone committed on the root meanwhile: rebase onto it and gate again.
            pending = null;
          }
          range = pending;
        }

        // 6. The fates, by the landed commit.
        let commit: string;
        if (range !== null) {
          const { from, to } = range;
          commit = yield* landedCommit(repo, from, to, fix);
          yield* writeFates({
            destination,
            reviewed,
            findings: fix.findings,
            commit,
            by: yield* requesterOf(runFolder),
            pathClasses: pathClassesOf(yield* git.commitChangedPaths(repo, commit)),
          });
          yield* recordLanding({ status: "recorded", from, to, commit });
        } else if (start.step === "push" || start.step === "publish") {
          range = start;
          commit = start.commit;
        } else {
          return yield* fail(`the landing of ${status.shortName} cannot go on`);
        }
        const { from, to } = range;

        // 7. The publication, as the applied level allows.
        const publication = status.finish.publish.value;
        let pushed: PullRequestPosted["pushed"] = null;
        const posted: { finding: string; url: string }[] = [];
        let done: ReadonlyArray<string> = start.step === "publish" ? start.posted : [];
        const unposted: string[] = start.step === "publish" ? [...start.notAgain] : [];
        let failure: LandingFailure | null = null;
        const publishing = (current: string | null) =>
          recordLanding({
            status: "publishing",
            from,
            to,
            commit,
            pushed: true,
            posted: [...done],
            current,
          });
        // A root with no pull request still gets its branch pushed; there is nothing to comment on.
        // A pull request phax cannot read may be merged: its branch is left alone.
        if (
          publication !== "none" &&
          pullRequest === null &&
          pullRequestKnown &&
          start.step !== "publish"
        ) {
          const push = yield* Effect.result(pushRunBranch(root, config.publish.remote));
          if (Result.isFailure(push)) {
            const { message, hint } = push.failure;
            failure = new FixBranchNotPushedError({
              message: `✗ final branch not pushed: ${message}; the fates of ${fix.findings.join(", ")} are recorded; ${hint}`,
              branch: rootBranch,
              remote: config.publish.remote,
              root: first.root.shortName,
            });
          } else {
            pushed = push.success;
            yield* publishing(null);
          }
        }
        if (publication !== "none" && pullRequest !== null) {
          const ref = reviewedRef;
          const base = {
            ref,
            pullRequest,
            remote: config.publish.remote,
            recorded: [...fix.findings],
            commit: null,
            repoRoot: repo,
            config,
            home,
          };
          let firstFailure: FindingPullRequestNotUpdatedError | null = null;
          let toPost: ReadonlyArray<string> = start.step === "publish" ? start.post : fix.findings;
          if (start.step !== "publish") {
            const push = yield* Effect.result(
              pushAndComment({ ...base, run: root, findings: [], push: true }),
            );
            if (Result.isFailure(push)) {
              firstFailure = push.failure;
              unposted.push(...fix.findings);
              toPost = [];
            } else {
              pushed = push.success.pushed;
              yield* publishing(null);
            }
          }
          const listed =
            toPost.length === 0
              ? []
              : (yield* listRunFindings({ ref, config, home }).pipe(
                  Effect.catch((error) => fail(error.message)),
                )).document.findings;
          // A comment names the reviewed run's fate key; gh runs in the root's final worktree.
          const commenting = { ...root, runId: reviewed.runId };
          for (const id of toPost) {
            yield* publishing(id);
            const finding = listed.find((each) => each.id === id);
            const comment =
              finding === undefined
                ? null
                : yield* Effect.result(
                    pushAndComment({ ...base, run: commenting, findings: [finding], push: false }),
                  );
            if (comment !== null && Result.isSuccess(comment)) {
              posted.push(...comment.success.comments);
              done = [...done, id];
            } else {
              unposted.push(id);
              if (firstFailure === null && comment !== null) firstFailure = comment.failure;
            }
            yield* publishing(null);
          }
          if (unposted.length > 0) {
            failure = pullRequestNotUpdated({
              ref,
              pullRequest,
              what:
                firstFailure === null
                  ? `the comment of ${unposted.join(", ")} was not posted`
                  : whatFailed(firstFailure),
              recorded: [],
              commit: null,
              pushed: pushed !== null || start.step === "publish",
              posted,
              unposted,
              hint: null,
            });
          }
        }

        // 8. Landed: the fix run completes.
        const next: FixRecord = {
          ...fix,
          landing: {
            status: "landed",
            from,
            to,
            commit,
            posted: [...done],
            unposted: [...unposted],
          },
        };
        yield* send({ ...eventBase(), type: "FixRunLanded", fix: next }, next);
        yield* setRunStatus(config.stateRoot, status.namespace, status.shortName, {
          state: "completed",
        });
        const commits = yield* git.listCommitFiles(repo, to, from);
        return {
          kind: "landed",
          root: first.root.qualifiedName,
          reviewed: first.reviewed.qualifiedName,
          reviewedRef,
          branch: rootBranch,
          commits: commits.length,
          from,
          to,
          commit,
          findings: fix.findings,
          publication,
          pullRequest,
          pushed,
          posted,
          unposted,
          failure,
        } satisfies LandingAnswer;
      }),
    );
  });
}

/** What `phax resume` asks of a run whose lock it holds. */
interface ResumeLandingInput {
  /** The run's run folder. */
  readonly runFolder: string;
  readonly config: ResolvedConfig;
  readonly home: UsableHome;
  /** Set when the resume has just run the fix run's phase to review. Null when the resume finds
   *  the run in review. */
  readonly reachedReview: { readonly finalPhaseId: string } | null;
  readonly output: OutputPort;
}

/** A landing `phax resume` ran, or a run whose resume is not a landing. */
type ResumedLanding =
  | { readonly kind: "landing"; readonly landing: LandingAnswer }
  | { readonly kind: "not-a-landing" };

/**
 * The landing a `phax resume` runs, under the run's lock its caller holds: for a fix run in
 * `review_open`, `landFixRun` from where its recorded landing says (`landingStart`), with no agent
 * phase and no review. A landing that was held or stopped is retried and never held again; one
 * still `waiting` lands as `phax do` lands it, held on the fix's own code review. Any other run
 * (one with no `fix`, or a fix run that is not in review) answers `not-a-landing`, and resumes as
 * any run does.
 */
export function resumeLanding(
  input: ResumeLandingInput,
): Effect.Effect<
  ResumedLanding,
  LandFixRunError | LockConflictError,
  FileSystem | Git | GitHub | Shell | Lock | SystemTelemetry
> {
  return Effect.gen(function* () {
    const status = yield* readRunStatusForWrite(input.runFolder);
    if (status.fix === null || status.state !== "review_open") {
      return { kind: "not-a-landing" } as const;
    }
    const landing = yield* landFixRun({
      runFolder: input.runFolder,
      config: input.config,
      home: input.home,
      reachedReview: input.reachedReview,
      output: input.output,
    });
    return { kind: "landing", landing } as const;
  });
}

/**
 * What a failure of `pushAndComment` says went wrong, its pull request and the notes it adds, as
 * its problem reads after `✗ pull request not updated: <pull request>: `.
 */
function whatFailed(error: FindingPullRequestNotUpdatedError): string {
  const problem = problemTextOf(error);
  const prefix = `✗ pull request not updated: ${error.pullRequest}: `;
  return problem.startsWith(prefix) ? problem.slice(prefix.length) : problem;
}

/**
 * The commit a fix's own commits start after, on `head`: the recorded `onto`, unless a person
 * rebased the fix onto a later commit of the root's branch, whose tip is `tip` now. The root's own
 * commits up to that one are then in `head` too, and replaying them would land them twice.
 */
function ownCommitsBase(
  repo: string,
  at: { readonly onto: string; readonly tip: string; readonly head: string },
) {
  return Effect.gen(function* () {
    const git = yield* Git;
    const shared = yield* git.mergeBase(repo, at.tip, at.head);
    if (shared === null) return at.onto;
    // A root rewritten since shares only an older commit with the fix: `onto` is the later one.
    const ontoInHead = (yield* git.mergeBase(repo, at.onto, at.head)) === at.onto;
    if (!ontoInHead) return shared;
    return (yield* git.mergeBase(repo, at.onto, shared)) === at.onto ? shared : at.onto;
  });
}

/** The commit of `from..to` that carries the fix's fate key, the newest when several do. */
function landedCommit(repo: string, from: string, to: string, fix: FixRecord) {
  return Effect.gen(function* () {
    const git = yield* Git;
    const commits = yield* git.listCommitFiles(repo, to, from);
    for (const { sha } of commits.toReversed()) {
      const message = yield* git.commitMessage(repo, sha);
      if (withoutFateKey(message, fix.reviewed.runId, fix.findings).length === 0) return sha;
    }
    return yield* fail(
      `no commit between ${from.slice(0, 7)} and ${to.slice(0, 7)} carries the fate key of ${fix.findings.join(", ")}`,
    );
  });
}

/** One `fixed` fate per finding, skipped for a finding whose latest fate already names `commit`. */
function writeFates(input: {
  readonly destination: { readonly repo: string; readonly remote: string };
  readonly reviewed: ResolvedFindingRun;
  readonly findings: ReadonlyArray<string>;
  readonly commit: string;
  readonly by: Extract<FindingFateEntry, { fate: "fixed" }>["by"];
  readonly pathClasses: Extract<FindingFateEntry, { fate: "fixed" }>["pathClasses"];
}) {
  return Effect.gen(function* () {
    const { reviewed, commit } = input;
    const read = yield* readRunFateRecords({ runId: reviewed.runId, source: reviewed.source });
    for (const finding of input.findings) {
      const latest = read.records.filter((each) => each.finding === finding).at(-1)?.entry;
      if (latest?.fate === "fixed" && latest.commit === commit) continue;
      yield* writeFateRecord({
        destination: input.destination,
        runId: reviewed.runId,
        finding,
        entry: {
          fate: "fixed",
          commit,
          pathClasses: input.pathClasses,
          by: input.by,
          at: new Date().toISOString(),
        },
      });
    }
  });
}

/**
 * Gates the fix worktree's tree with the run's gate profile, every-phase and terminal steps, once:
 * its log is `landing/gate-attempt-NN.log` in the run folder, numbered past the ones there.
 * Answers the outcome and the log relative to the run folder.
 */
function gateTree(input: {
  readonly runFolder: string;
  readonly status: RunStatus;
  readonly fix: FixRecord;
  readonly worktree: string;
  readonly config: ResolvedConfig;
}): Effect.Effect<
  { readonly outcome: "green" | "red"; readonly log: string },
  FixLandingError | FsError | ShellError | GitError,
  FileSystem | Shell
> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const { runFolder, status } = input;
    const profile = status.gateProfileId;
    if (profile === undefined) {
      return yield* fail(`the fix run ${status.shortName} recorded no gate profile`);
    }
    const steps = yield* Effect.try({
      try: () => selectGateSteps(resolveGateProfile(input.config, profile), true),
      catch: (error) =>
        new FixLandingError({ message: error instanceof Error ? error.message : String(error) }),
    });
    const phases = yield* planPhasesOf(runFolder);
    const final = phases.at(-1);
    if (final === undefined) return yield* fail(`the fix run ${status.shortName} has no phase`);
    const folder = join(runFolder, LANDING_FOLDER);
    yield* fs.mkdirp(folder);
    const names = yield* fs.list(folder);
    const highest = Math.max(0, ...names.map((name) => Number(GATE_LOG.exec(name)?.[1] ?? 0)));
    const log = join(folder, `gate-attempt-${String(highest + 1).padStart(2, "0")}.log`);
    const gateRequest = serializeGateRequest(
      makeGateRequest({ phaseId: final.id, base: input.fix.onto, terminal: true, phases }),
    );
    const outcome = yield* Effect.result(
      runGates({ steps, cwd: input.worktree, attemptLogPath: log, gateRequest }),
    );
    const relativeLog = relative(runFolder, log);
    if (Result.isSuccess(outcome)) return { outcome: "green", log: relativeLog } as const;
    const error = outcome.failure;
    if (
      error instanceof GateFailedError ||
      error instanceof GateStepRefusedError ||
      error instanceof GateStepWroteError
    ) {
      return { outcome: "red", log: relativeLog } as const;
    }
    return yield* Effect.fail(error);
  });
}
