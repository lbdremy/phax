/**
 * What `phax do` does once its task is cleared (prepareDoTask.ts): it warns about each open run of
 * the project that plans one of the task's files, names the run (its short name bumped past the
 * names its namespace holds), says `Run: <qualified name>` (and for a fix run its warnings and its
 * start line, then creates its run branch at the root's final tip), then runs exactly `phax run`'s path:
 * `withRunLock(createRunFolder(…, task) then executePlan({ …, runKind: "do" }))`, the run loose
 * (no plan path). createRunFolder keeps do-task.json and do-request.json in the run folder and the
 * phase folder before the phase starts. On review it reads the phase's accepted handoff and its
 * gaps for the answer. It answers the run it named and how the run ended; the caller maps a pause
 * or a stop as `phax run` maps them. Every read and write goes through a port.
 */
import { join } from "node:path";
import { Data, Effect, type Layer, Result } from "effect";
import type { ReviewInstructions } from "../domain/doctrine/instructions.js";
import type { RunId, ShortName } from "../domain/branded.js";
import type { LockConflictError, RegistryCorruptionError } from "../domain/errors.js";
import { openRunsOf, overlappingRuns, overlapWarning } from "../domain/doTask/overlap.js";
import { taskFiles } from "../domain/doTask/footprint.js";
import { runKey } from "../domain/runRef.js";
import type { Backend } from "../ports/backend.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Git } from "../ports/git.js";
import type { GitHub } from "../ports/github.js";
import type { Lock } from "../ports/lock.js";
import type { OutputPort } from "../ports/output.js";
import type { ProviderStoreRoots } from "../ports/providerStores.js";
import type { Shell } from "../ports/shell.js";
import type { SystemTelemetry } from "../ports/systemTelemetry.js";
import type { HandoffFindings } from "../schemas/handoffFindings.js";
import {
  currentSchemaUrl,
  readHandoffFindingsFile,
  readPhaseHandoffFile,
  readPhaxPlanFile,
  readRegistryFile,
  withSchemaUrl,
} from "../schemas/persisted.js";
import type { PhaseHandoffFile } from "../schemas/phaseHandoff.js";
import type { PhaxPlan } from "../schemas/phaxPlan.js";
import { fixStartLine } from "../domain/fixRun/fixTask.js";
import { type ExecutePlanError, type ExecutePlanResult, executePlan } from "./executePlan.js";
import type { FixTarget } from "./fixTarget.js";
import { type LandFixRunError, type LandingAnswer, landFixRun } from "./landFixRun.js";
import type { UsableHome } from "./phaxHome.js";
import { withRunLock } from "./lock.js";
import { availableShortName, type PreparedTask } from "./prepareDoTask.js";
import { createRunFolder, DO_TASK_FILE } from "./runFolder.js";

/** What `phax do` hands its run beside the prepared task. */
interface DoRunContext {
  readonly home: UsableHome;
  /** Where the overlap warning and the run's warnings go; `log` says `Run: <qualified name>`. */
  readonly output: OutputPort;
  /** The review contract and the default review doctrine, as `phax run` reads them from the bundle. */
  readonly reviewInstructions: ReviewInstructions | undefined;
  readonly phaxVersion: string;
  readonly verbose: boolean;
  /** The run's telemetry, once the run folder and the short name are known. */
  readonly telemetryFor: (runFolder: string, runId: RunId) => Layer.Layer<SystemTelemetry>;
  /** Called once the run is named, before anything is written: `phax run`'s interrupt context. */
  readonly onNamed: (named: DoRunNamed) => Effect.Effect<void>;
}

/** The run `phax do` named. */
interface DoRunNamed {
  readonly shortName: ShortName;
  readonly qualifiedName: string;
  readonly runFolder: string;
}

/** The phase's accepted handoff and the gaps it was accepted with, as a do run answers them. */
export interface DoHandoffAnswer {
  readonly handoff: PhaseHandoffFile;
  readonly handoffGaps: ReadonlyArray<HandoffFindings["findings"][number]>;
}

/** A do run in review: executePlan's result, with the phase's handoff and its gaps. */
interface DoRunReview {
  readonly result: ExecutePlanResult;
  readonly answer: DoHandoffAnswer;
}

/** The accepted handoff of a do run's phase in review does not read. */
export class DoHandoffUnreadableError extends Data.TaggedError("DoHandoffUnreadableError")<{
  readonly message: string;
}> {}

/** How the run ended: in review, or with executePlan's (or the folder's, or the lock's) error. */
type DoRunError =
  | ExecutePlanError
  | FsError
  | RegistryCorruptionError
  | LockConflictError
  | DoHandoffUnreadableError
  | LandFixRunError;

interface DoRunDone {
  readonly named: DoRunNamed;
  readonly outcome: Result.Result<DoRunReview, DoRunError>;
  /** How a fix run's landing ended once it reached review; null for any other do run, and for a
   *  run that did not reach review. */
  readonly landing: LandingAnswer | null;
}

/** A JSON file through the FileSystem port, parsed, or null when it is absent or not JSON. */
function readJson(path: string): Effect.Effect<unknown, never, FileSystem> {
  return Effect.gen(function* () {
    const text = yield* (yield* FileSystem).readText(path).pipe(Effect.orElseSucceed(() => null));
    if (text === null) return null;
    return yield* Effect.try((): unknown => JSON.parse(text)).pipe(
      Effect.orElseSucceed(() => null),
    );
  });
}

/** Every path a plan names, created, edited or optional, in any phase. */
const plannedPaths = (plan: {
  readonly phases: ReadonlyArray<
    Pick<
      PhaxPlan["phases"][number],
      "plannedFilesToCreate" | "plannedFilesToEdit" | "optionalFilesToEdit"
    >
  >;
}): ReadonlyArray<string> =>
  plan.phases.flatMap((phase) => [
    ...phase.plannedFilesToCreate,
    ...phase.plannedFilesToEdit,
    ...phase.optionalFilesToEdit,
  ]);

/**
 * The warning lines for the open runs of `namespace` that plan one of `taskPaths`: the registry's
 * runs neither archived nor completed, each read from its run folder's phax-plan.json. The run a
 * fix lands on (`landsOn`) is left out: the fix starts from its tip and never merges beside it. A run whose
 * plan does not read is skipped silently; another project's runs are never read.
 */
function overlapWarnings(
  stateRoot: string,
  namespace: string,
  taskPaths: ReadonlyArray<string>,
  landsOn: string | null,
): Effect.Effect<ReadonlyArray<string>, never, FileSystem> {
  return Effect.gen(function* () {
    const registryPath = join(stateRoot, "registry.json");
    const registry = readRegistryFile(registryPath, yield* readJson(registryPath));
    if (Result.isFailure(registry)) return [];
    const open = [];
    for (const run of openRunsOf(namespace, registry.success.runs)) {
      const qualifiedName = runKey(namespace, run.shortName);
      if (qualifiedName === landsOn) continue;
      const planPath = join(stateRoot, "runs", qualifiedName, "phax-plan.json");
      const plan = readPhaxPlanFile(planPath, yield* readJson(planPath));
      if (Result.isFailure(plan)) continue;
      open.push({ qualifiedName, plannedPaths: plannedPaths(plan.success.plan) });
    }
    return overlappingRuns(taskPaths, open).map(overlapWarning);
  });
}

/**
 * What a fix run writes of its target: do-request `fixes` (the reviewed run, its findings and the
 * start tip) and run-status `fix`, which starts on the start tip with no gate and its landing
 * waiting.
 */
function fixedBy(target: FixTarget) {
  const [first, ...rest] = target.findings.map((finding) => finding.id);
  if (first === undefined) {
    // resolveFixTarget answers a finding for each id, and a fix names one at least.
    return Effect.die(new Error("phax do: a fix run fixes one finding at least"));
  }
  const findings: readonly [string, ...string[]] = [first, ...rest];
  return Effect.succeed({
    request: {
      run: target.reviewed.qualifiedName,
      runId: target.reviewed.runId,
      findings,
      startTip: target.startTip,
    },
    record: {
      reviewed: target.reviewed,
      root: target.root,
      findings,
      startTip: target.startTip,
      onto: target.startTip,
      gates: [],
      landing: { status: "waiting" as const },
    },
  });
}

/** Whether `runFolder` is a do run's: it holds do-task.json. */
export function isDoRunFolder(runFolder: string): Effect.Effect<boolean, never, FileSystem> {
  return Effect.flatMap(FileSystem, (fs) =>
    fs.exists(join(runFolder, DO_TASK_FILE)).pipe(Effect.orElseSucceed(() => false)),
  );
}

/**
 * The accepted handoff of `phaseId` and its gaps, as a do run answers them in review: the phase's
 * phase-handoff.json (`$schema` included) and the findings of its phase-handoff-findings.json,
 * `[]` when it has none. `phax do` and `phax resume` of a do run read it alike.
 */
export function readDoHandoffAnswer(
  runFolder: string,
  phaseId: string,
): Effect.Effect<DoHandoffAnswer, DoHandoffUnreadableError, FileSystem> {
  return Effect.gen(function* () {
    const phaseFolder = join(runFolder, phaseId);
    const handoffPath = join(phaseFolder, "phase-handoff.json");
    const handoff = readPhaseHandoffFile(handoffPath, yield* readJson(handoffPath));
    if (Result.isFailure(handoff)) {
      return yield* Effect.fail(
        new DoHandoffUnreadableError({
          message: `the accepted handoff ${handoffPath} does not read: ${handoff.failure.message}`,
        }),
      );
    }
    const findingsPath = join(phaseFolder, "phase-handoff-findings.json");
    const exists = yield* (yield* FileSystem)
      .exists(findingsPath)
      .pipe(Effect.orElseSucceed(() => false));
    let handoffGaps: DoHandoffAnswer["handoffGaps"] = [];
    if (exists) {
      const findings = readHandoffFindingsFile(findingsPath, yield* readJson(findingsPath));
      if (Result.isFailure(findings)) {
        return yield* Effect.fail(
          new DoHandoffUnreadableError({
            message: `the handoff findings ${findingsPath} do not read: ${findings.failure.message}`,
          }),
        );
      }
      handoffGaps = findings.success.findings;
    }
    return { handoff: withSchemaUrl("phase-handoff", handoff.success), handoffGaps };
  });
}

/**
 * Run a cleared task: warn about the overlapping open runs, name the run, say it, then create its
 * folder with the task's files and run it through executePlan as `phax run` does, marking every
 * phase commit `Run-Kind: do`. Answers the run it named and how it ended.
 */
export function doRun(
  prepared: PreparedTask,
  context: DoRunContext,
): Effect.Effect<
  DoRunDone,
  never,
  Backend | ProviderStoreRoots | FileSystem | Git | GitHub | Shell | Lock
> {
  return Effect.gen(function* () {
    const { config } = prepared.loaded;
    const { namespace, stateRoot } = config;
    const { output } = context;

    for (const warning of yield* overlapWarnings(
      stateRoot,
      namespace,
      taskFiles(prepared.document),
      prepared.fixes?.root.qualifiedName ?? null,
    )) {
      output.warn(warning);
    }

    const shortName = yield* availableShortName(stateRoot, namespace, prepared.shortName);
    const plan: PhaxPlan =
      shortName === prepared.shortName
        ? prepared.plan
        : {
            ...prepared.plan,
            run: { ...prepared.plan.run, shortName, branch: `phax/${shortName}` },
          };
    const qualifiedName = runKey(namespace, shortName);
    const runFolder = join(stateRoot, "runs", qualifiedName);
    const named: DoRunNamed = { shortName, qualifiedName, runFolder };
    output.log(`Run: ${qualifiedName}`);
    const target = prepared.fixes;
    if (target !== null) {
      for (const warning of target.warnings) output.warn(warning);
      output.log(fixStartLine(target, prepared.finish.publish.value));
    }
    yield* context.onNamed(named);

    const { requester } = prepared;
    if (requester.kind === "unresolved") {
      // prepareDoTask leaves the requester unresolved for a dry run only.
      return yield* Effect.die(new Error("phax do: a run's requester is always resolved"));
    }
    const fixed = target === null ? null : yield* fixedBy(target);
    const task = {
      text: prepared.taskText,
      request: {
        $schema: currentSchemaUrl("do-request"),
        input: prepared.input,
        requester,
        model: prepared.assignment.model,
        effort: prepared.assignment.effort,
        modelSource: prepared.assignment.modelSource,
        effortSource: prepared.assignment.effortSource,
        fixes: fixed?.request ?? null,
        testFirst: null,
      },
      fix: fixed?.record ?? null,
    };
    // A fix run's branch starts at the root's final tip, whatever is checked out: phase-01
    // branches from it, so the run's reviews compare from the start tip.
    const startFixBranch =
      target === null
        ? Effect.void
        : Effect.flatMap(Git, (git) =>
            git.updateRef(config.repoRoot, `refs/heads/${plan.run.branch}`, target.startTip, null),
          );

    const { cleared, hold } = prepared.clearance;
    const program = withRunLock(
      qualifiedName,
      createRunFolder(
        shortName,
        prepared.planMd,
        plan,
        config,
        prepared.recording,
        undefined,
        false,
        hold,
        prepared.loaded,
        task,
      ).pipe(
        Effect.tap(() => startFixBranch),
        Effect.flatMap(({ runPath, runId }) =>
          executePlan({
            reviewInstructions: context.reviewInstructions,
            cleared,
            shortName,
            branch: plan.run.branch,
            namespace,
            config,
            home: context.home,
            runPath,
            runId,
            phaxVersion: context.phaxVersion,
            output,
            securityMode: prepared.securityMode,
            allowSkillEdits: false,
            verbose: context.verbose,
            runKind: "do",
          }).pipe(
            Effect.flatMap((result) =>
              Effect.map(readDoHandoffAnswer(runFolder, result.finalPhaseId), (answer) => ({
                result,
                answer,
              })),
            ),
            // A fix run in review lands on its root, under the run's own lock still.
            Effect.flatMap(
              (
                review,
              ): Effect.Effect<
                { readonly review: DoRunReview; readonly landing: LandingAnswer | null },
                LandFixRunError | LockConflictError,
                FileSystem | Git | GitHub | Shell | Lock | SystemTelemetry
              > =>
                target === null
                  ? Effect.succeed({ review, landing: null })
                  : Effect.map(
                      landFixRun({
                        runFolder,
                        config,
                        home: context.home,
                        reachedReview: { finalPhaseId: review.result.finalPhaseId },
                        output,
                      }),
                      (landing) => ({ review, landing }),
                    ),
            ),
            Effect.provide(context.telemetryFor(runPath, runId)),
          ),
        ),
      ),
    );
    const outcome = yield* Effect.result(program);
    return Result.isSuccess(outcome)
      ? { named, outcome: Result.succeed(outcome.success.review), landing: outcome.success.landing }
      : { named, outcome: Result.fail(outcome.failure), landing: null };
  });
}
