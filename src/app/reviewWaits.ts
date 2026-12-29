// What a run waits for, read again from its files. For a run in review: the code-review findings
// that are open, and the plan of a linked run. `phax run` knows both when it reaches review; a
// later `phax resume` or `phax session-info` answers the same steps from here. For any run:
// `readRecordedRun`, what its files record of where it stands.
import { join, resolve } from "node:path";
import { Effect } from "effect";
import type { ReviewFindings } from "../domain/nextSteps/findingSteps.js";
import type { RunReviewInfo } from "../domain/runReviewInfo.js";
import type { ProcessPlan, RecordedRun } from "../domain/whatsNext.js";
import { FileSystem } from "../ports/fs.js";
import type { Git } from "../ports/git.js";
import { readRunStatusFile, runStatusView } from "../schemas/persisted.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import { listRunFindings } from "./findingList.js";
import { readPhaseAttribution } from "./gateAttribution.js";
import type { UsableHome } from "./phaxHome.js";
import { type PlanLink, resolvePlanLink } from "./planLink.js";
import { readPullRequestUrl } from "./resolveRunInfo.js";
import { CODE_REVIEW_SESSION_FILENAME, readExistingCodeReviewSession } from "./reviewCode.js";
import type { StopInfo } from "./stopInfo.js";

/** Says a warning: what cannot be read of a run never fails the command that reads it. */
type Warn = (text: string) => Effect.Effect<void>;

/** The code-review findings of the run `ref` that are open, with the review's session, or null
 *  when none is. Fails with the reason, as a sentence, when they cannot be read. */
function openFindings(input: {
  readonly ref: string;
  readonly runPath: string;
  readonly config: ResolvedConfig;
  readonly home: UsableHome;
}): Effect.Effect<ReviewFindings | null, string, FileSystem | Git> {
  return Effect.gen(function* () {
    const { document } = yield* listRunFindings(input).pipe(
      Effect.mapError((error) => error.message),
    );
    const ids = document.findings.flatMap(({ id, source, fate }) =>
      source === "code-review" && fate === "open" ? [id] : [],
    );
    if (ids.length === 0) return null;
    const recorded = yield* readExistingCodeReviewSession(
      join(input.runPath, CODE_REVIEW_SESSION_FILENAME),
    );
    return { ids, session: recorded.kind === "record" ? recorded.session : null };
  });
}

/** The open code-review findings of a run in review. Findings that cannot be read are a warning. */
export function readOpenFindings(
  input: Parameters<typeof openFindings>[0],
  warn: Warn,
): Effect.Effect<ReviewFindings | undefined, never, FileSystem | Git> {
  return openFindings(input).pipe(
    Effect.map((findings) => findings ?? undefined),
    Effect.catch((reason) =>
      Effect.as(
        warn(`Warning: the run's findings could not be read, so no step names them: ${reason}`),
        undefined,
      ),
    ),
  );
}

/** The plan where it lives when it is linked, or undefined for a loose one. */
export const processPlanOf = (link: PlanLink): ProcessPlan | undefined =>
  link.kind === "linked" ? { root: link.processRoot, path: link.planPath } : undefined;

/** Where the plan of a linked run lives, derived again from the path its run-status.json recorded,
 *  which leaves this repository; undefined for a loose plan and for a run that recorded none. A
 *  link that cannot be read is a warning. */
export function readProcessPlan(
  repoRoot: string,
  planRepoRelPath: string | undefined,
  warn: Warn,
): Effect.Effect<ProcessPlan | undefined, never, FileSystem | Git> {
  if (planRepoRelPath === undefined) return Effect.succeed(undefined);
  return resolvePlanLink({
    runRepoRoot: repoRoot,
    planAbsolute: resolve(repoRoot, planRepoRelPath),
  }).pipe(
    Effect.map(processPlanOf),
    Effect.catch((error) =>
      Effect.as(
        warn(
          `Warning: the plan's process repository could not be read, so the artifact complete command is not printed: ${error.message}`,
        ),
        undefined,
      ),
    ),
  );
}

/** The path of its plan that a run recorded, relative to its repository; undefined when it
 *  recorded none, or when its run-status.json cannot be read. */
function readPlanRepoRelPath(
  runPath: string,
): Effect.Effect<string | undefined, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = join(runPath, "run-status.json");
    const text = yield* fs.readText(path);
    const parsed = yield* Effect.try((): unknown => JSON.parse(text));
    return runStatusView(yield* Effect.fromResult(readRunStatusFile(path, parsed))).planRepoRelPath;
  }).pipe(Effect.orElseSucceed(() => undefined));
}

interface RecordedRunInput {
  /** The run as its steps name it. */
  readonly runRef: string;
  /** The run as the call named it. */
  readonly ref: string;
  readonly info: RunReviewInfo;
  /** The stop the run waits at, as `readStopInfo` gives it. */
  readonly stop: StopInfo | null;
  /** The configuration of the main checkout, which a resume reads the same waits with; undefined
   *  outside a project. */
  readonly config: ResolvedConfig | undefined;
  readonly home: UsableHome;
  readonly warn: Warn;
}

/** What a run in review waits for. */
function readReview({
  ref,
  info,
  config,
  home,
  warn,
}: RecordedRunInput): Effect.Effect<RecordedRun["review"], never, FileSystem | Git> {
  return Effect.gen(function* () {
    const { runPath } = info;
    const prUrl = readPullRequestUrl(runPath);
    if (config === undefined) {
      yield* warn(
        "Warning: the run's findings and its plan are not read outside a phax project, so no step names them.",
      );
      return { prUrl, findings: undefined, processPlan: undefined };
    }
    return {
      prUrl,
      findings: yield* readOpenFindings({ ref, runPath, config, home }, warn),
      processPlan: yield* readProcessPlan(
        config.repoRoot,
        yield* readPlanRepoRelPath(runPath),
        warn,
      ),
    };
  });
}

/** What the files of a run record of where it stands: its run and phase statuses, the last gate
 *  attempt of a phase paused at its gate, its review stop, and what it waits for in review. */
export function readRecordedRun(
  input: RecordedRunInput,
): Effect.Effect<RecordedRun, never, FileSystem | Git> {
  return Effect.gen(function* () {
    const { info, stop, runRef } = input;
    const last = info.phaseStatuses.toSorted((a, b) => b.phaseIndex - a.phaseIndex)[0];
    return {
      runRef,
      state: info.runState,
      stoppedReason: info.stoppedReason,
      lastPhase: last === undefined ? null : { id: last.phaseId, state: last.state },
      gate:
        last?.state === "gates_exhausted"
          ? yield* readPhaseAttribution(info.runPath, last.phaseId)
          : undefined,
      stop:
        stop === null
          ? null
          : { commands: stop.reviewStop.commands, lastClose: stop.reviewStop.lastClose },
      review: info.runState === "review_open" ? yield* readReview(input) : null,
    };
  });
}
