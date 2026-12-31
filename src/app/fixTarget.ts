// What a fix run fixes: the run named by `--fixes` and its code-review findings, resolved before
// anything is written (spec finding-fix-runs §5.6–§5.9). A run in `review_open` is both the
// reviewed run and the root whose final branch receives the fix; a completed fix run is the
// reviewed run, and its root is the run it landed on, which must still be in review. Every
// refusal is a `FixTargetRefusedError`, which `phax do` exits 11 with; a pull request whose state cannot be read is a
// warning. Every read goes through a port: the run folders through FileSystem, the final branch
// through Git, the pull request's state through GitHub.
import { join } from "node:path";
import { Data, Effect, Result } from "effect";
import type { FixTaskTarget } from "../domain/fixRun/fixTask.js";
import { problemTextOf } from "../domain/errors.js";
import { runKey } from "../domain/runRef.js";
import { FileSystem } from "../ports/fs.js";
import { Git, GitError } from "../ports/git.js";
import { GitHub } from "../ports/github.js";
import type { CodeReviewFindingEntry } from "../schemas/findingList.js";
import type { NextStep } from "../schemas/nextStep.js";
import { readPhaxPlanFile, readRunStatusFile, runStatusView } from "../schemas/persisted.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import type { RunStatus } from "../schemas/status.js";
import { fateRecordDestination } from "./findingFateRecords.js";
import { listRunFindings, resolveFindingRun, type ResolvedFindingRun } from "./findingList.js";
import { readRunPullRequest } from "./findingPullRequest.js";
import { unknownFindings } from "./findingRefusals.js";
import type { UsableHome } from "./phaxHome.js";
import { gitFailureLine } from "./writeReviewRecord.js";

/** A fix run's target, resolved: what the projection reads, and where the fix starts. */
export interface FixTarget extends FixTaskTarget {
  /** The named findings, as `phax finding list` reads them. */
  readonly findings: ReadonlyArray<CodeReviewFindingEntry>;
  /** The root's final worktree. */
  readonly worktree: string;
  /** The full sha of the root's final branch when the call was resolved. */
  readonly startTip: string;
  /** Said before the run starts: a pull request whose state could not be read. */
  readonly warnings: ReadonlyArray<string>;
}

/** A fix the call cannot make, refused before anything is written: `phax do` exits 11 with it. */
export class FixTargetRefusedError extends Data.TaggedError("FixTargetRefusedError")<{
  readonly lines: ReadonlyArray<string>;
  /** Set when a line names a phax command: the lines without it, and its step. */
  readonly problem?: ReadonlyArray<string> | undefined;
  readonly steps?: ReadonlyArray<NextStep> | undefined;
}> {}

const refusal = (
  lines: ReadonlyArray<string>,
  extra?: { readonly problem: ReadonlyArray<string>; readonly steps: ReadonlyArray<NextStep> },
) => Effect.fail(new FixTargetRefusedError({ lines, ...extra }));

const refused = (line: string) => refusal([`phax do refused: ${line}`]);

/** A refusal's message, split into the lines of a `phax do` refusal. */
const refusedWith = (message: string) => {
  const [first = "", ...rest] = message.split("\n");
  return refusal([`phax do refused: ${first}`, ...rest]);
};

const qualifiedOf = (run: Pick<ResolvedFindingRun, "namespace" | "shortName">): string =>
  runKey(run.namespace, run.shortName);

/** A run as a fix run names it: its qualified name, its short name and its run id. */
const nameOf = (run: ResolvedFindingRun) => ({
  qualifiedName: qualifiedOf(run),
  shortName: run.shortName,
  runId: run.runId,
});

/** The run's run-status.json, read in whatever shape: its `fix` (null for a legacy shape) and its
 *  recorded gate profile. */
function readRunFacts(
  run: ResolvedFindingRun,
): Effect.Effect<
  { readonly fix: RunStatus["fix"]; readonly gateProfileId: string | null },
  FixTargetRefusedError,
  FileSystem
> {
  return Effect.gen(function* () {
    const path = run.runFolder === null ? null : join(run.runFolder, "run-status.json");
    const unreadable = (why: string) =>
      refused(`the run status of ${qualifiedOf(run)} does not read: ${why}`);
    if (path === null) return yield* unreadable("its run folder is gone");
    const fs = yield* FileSystem;
    const text = yield* fs
      .readText(path)
      .pipe(Effect.catch((error) => unreadable(`${path}: ${error.message}`)));
    const parsed = yield* Effect.try((): unknown => JSON.parse(text)).pipe(
      Effect.catch(() => unreadable(`${path}: not valid JSON`)),
    );
    const read = readRunStatusFile(path, parsed);
    if (Result.isFailure(read)) return yield* unreadable(read.failure.message);
    return {
      fix: read.success.kind === "current" ? read.success.status.fix : null,
      gateProfileId: runStatusView(read.success).gateProfileId ?? null,
    };
  });
}

/** The acceptance test files of the run's plan, every phase's. */
function readAcceptanceFiles(
  run: ResolvedFindingRun,
): Effect.Effect<ReadonlySet<string>, FixTargetRefusedError, FileSystem> {
  return Effect.gen(function* () {
    const path = join(run.runFolder ?? "", "phax-plan.json");
    const unreadable = (why: string) =>
      refused(`the plan of ${qualifiedOf(run)} does not read: ${why}`);
    const fs = yield* FileSystem;
    const text = yield* fs
      .readText(path)
      .pipe(Effect.catch((error) => unreadable(`${path}: ${error.message}`)));
    const parsed = yield* Effect.try((): unknown => JSON.parse(text)).pipe(
      Effect.catch(() => unreadable(`${path}: not valid JSON`)),
    );
    const read = readPhaxPlanFile(path, parsed);
    if (Result.isFailure(read)) return yield* unreadable(read.failure.message);
    const files = new Set<string>();
    for (const phase of read.success.plan.phases) {
      const acceptance = "acceptance" in phase ? phase.acceptance : null;
      for (const file of acceptance?.files ?? []) files.add(file);
    }
    return files;
  });
}

/** `resolveFindingRun`, its refusals made `phax do`'s. */
function resolveRun(
  ref: string,
  config: ResolvedConfig,
  home: UsableHome,
): Effect.Effect<ResolvedFindingRun, FixTargetRefusedError, FileSystem> {
  return resolveFindingRun(ref, config, home).pipe(
    Effect.catch((error) => refusedWith(error.message)),
  );
}

/**
 * Resolve the run `ref` names and the findings `ids` names, for a fix run, or refuse (exit 11):
 * a run neither in `review_open` nor a completed fix run whose root is in `review_open`, a
 * compliance id, an id the run's reviews do not hold, a project whose records cannot take a fate, a finding at an acceptance test file of the
 * root's plan, a root with no recorded gate profile when the call names none (`gateGiven`), and a
 * root pull request GitHub reports merged or closed. A state GitHub cannot report is a warning.
 * Writes nothing.
 */
export function resolveFixTarget(input: {
  readonly ref: string;
  readonly ids: ReadonlyArray<string>;
  readonly config: ResolvedConfig;
  readonly home: UsableHome;
  /** The gate profile the call names, `--gate`'s or its `--task` document's, if any. */
  readonly gateGiven: string | null;
}): Effect.Effect<FixTarget, FixTargetRefusedError | GitError, FileSystem | Git | GitHub> {
  return Effect.gen(function* () {
    const { ref, config, home } = input;
    const ids = [...new Set(input.ids)];

    const named = yield* resolveRun(ref, config, home);
    const namedFacts = yield* readRunFacts(named);
    let root = named;
    let rootFacts = namedFacts;
    if (named.state === "review_open") {
      if (namedFacts.fix !== null) {
        return yield* refused(
          `run ${qualifiedOf(named)} is a fix run whose landing on ${namedFacts.fix.root.qualifiedName} has not ended: its findings are fixed once it has landed and is completed`,
        );
      }
    } else if (named.state === "completed" && namedFacts.fix !== null) {
      root = yield* resolveRun(namedFacts.fix.root.qualifiedName, config, home);
      rootFacts = yield* readRunFacts(root);
      if (root.state !== "review_open") {
        return yield* refused(
          `run ${qualifiedOf(named)} fixed ${qualifiedOf(root)}, which is \`${root.state}\`: only a run in \`review_open\` takes a fix`,
        );
      }
    } else {
      return yield* refused(
        `run ${qualifiedOf(named)} is \`${named.state}\`: only a run in \`review_open\`, or a completed fix run, has findings to fix`,
      );
    }

    const compliance = ids.filter((id) => id.startsWith("C"));
    if (compliance.length > 0) {
      return yield* refused(
        `${compliance.join(", ")} ${compliance.length === 1 ? "is a compliance finding" : "are compliance findings"} of ${qualifiedOf(named)}: a fix run fixes code-review findings, and compliance findings are fixed with \`phax finding fix\``,
      );
    }

    const listed = yield* listRunFindings({ ref, config, home }).pipe(
      Effect.catch((error): Effect.Effect<never, FixTargetRefusedError | GitError> =>
        error instanceof GitError ? Effect.fail(error) : refusedWith(error.message),
      ),
    );
    const codeFindings = listed.document.findings.flatMap((finding) =>
      finding.source === "code-review" ? [finding] : [],
    );
    const unknown = ids.filter((id) => !codeFindings.some((finding) => finding.id === id));
    if (unknown.length > 0) {
      const refusalOf = unknownFindings(ref, named.shortName, unknown);
      const [first = "", ...rest] = refusalOf.message.split("\n");
      return yield* refusal([`phax do refused: ${first}`, ...rest], {
        problem: [`phax do refused: ${refusalOf.problem}`],
        steps: refusalOf.next,
      });
    }
    const findings = ids.flatMap((id) => codeFindings.filter((finding) => finding.id === id));

    // The landing records each finding fixed: a project where it cannot is refused before the
    // agent, the gate and the reviews are paid for.
    yield* fateRecordDestination(named.target).pipe(
      Effect.catch((error) => {
        const lines = (text: string): ReadonlyArray<string> => {
          const [first = "", ...rest] = text.split("\n");
          return [`phax do refused: ${first}`, ...rest];
        };
        return refusal(
          lines(error.message),
          error._tag === "FindingRecordsUnavailableError" && error.next.length > 0
            ? { problem: lines(problemTextOf(error)), steps: error.next }
            : undefined,
        );
      }),
    );

    const acceptanceFiles = yield* readAcceptanceFiles(root);
    const atAcceptance = findings.filter((finding) => acceptanceFiles.has(finding.file));
    if (atAcceptance.length > 0) {
      return yield* refused(
        `${atAcceptance.map((finding) => `${finding.id} is about ${finding.file}`).join(", ")}, an acceptance test file of ${qualifiedOf(root)}'s plan: a finding about an acceptance test goes back to the spec, not to a fix run`,
      );
    }

    const gateProfile = rootFacts.gateProfileId ?? input.gateGiven;
    if (gateProfile === null) {
      return yield* refused(
        `run ${qualifiedOf(root)} recorded no gate profile: name the fix run's with --gate <profile>`,
      );
    }

    const finalBranch = root.runBranch;
    const worktree = root.worktreePath;
    if (finalBranch === null || worktree === null || worktree === "") {
      return yield* refused(`run ${qualifiedOf(root)} has no final worktree to land a fix on`);
    }
    const git = yield* Git;
    const startTip = yield* git.resolveRef(config.repoRoot, `refs/heads/${finalBranch}`);
    if (startTip === null) {
      return yield* refused(
        `the final branch ${finalBranch} of ${qualifiedOf(root)} does not exist`,
      );
    }

    const pullRequest = yield* readRunPullRequest(root.runFolder).pipe(
      Effect.catch((error) => refusedWith(error.message)),
    );
    const warnings: string[] = [];
    if (pullRequest !== null) {
      const fs = yield* FileSystem;
      const worktreeExists = yield* fs.exists(worktree).pipe(Effect.orElseSucceed(() => false));
      const state = yield* Effect.result(
        (yield* GitHub).pullRequestState({
          pullRequest,
          repo: worktreeExists ? worktree : config.repoRoot,
        }),
      );
      if (Result.isFailure(state)) {
        const { stderr, message } = state.failure;
        warnings.push(
          `could not read the state of pull request ${pullRequest} of ${qualifiedOf(root)}: ${gitFailureLine(stderr !== undefined && stderr !== "" ? stderr : message)}; going on`,
        );
      } else if (state.success !== "open") {
        return yield* refused(
          `the pull request ${pullRequest} of ${qualifiedOf(root)} is ${state.success}: a fix run lands only on a run whose pull request is open`,
        );
      }
    }

    return {
      reviewed: nameOf(named),
      root: nameOf(root),
      findings,
      finalBranch,
      worktree,
      startTip,
      pullRequest,
      gateProfile,
      warnings,
    };
  });
}
