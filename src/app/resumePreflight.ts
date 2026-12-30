/**
 * The resume preflight: every check `phax resume` makes on the world before it says where a run
 * resumes. It answers a ResumableRun, the proof that the run was located, its status read, its
 * plan reread and its recorded gate profile still defined, with the resume decision: the next
 * phase and the step it owes, or the run already in review. A run that resumes is then cleared
 * from its next phase (clearResumedRun). checkResume (resumeCheck.ts) runs both, read-only and
 * before any lock, so a preview (--dry-run) or a refusal for want of --yes answers only once
 * every check the resume itself would make has passed: exit 15 means the resume would go ahead.
 *
 * Every refusal is a typed error carrying the sentence `phax resume` prints; the interface gives
 * each its exit.
 */
import { join } from "node:path";
import { Effect, Result } from "effect";
import { decodeRunId, decodeShortName, type RunId, type ShortName } from "../domain/branded.js";
import {
  type ConfigValidationError,
  FinishDroppedOnReloadError,
  helpWith,
  InvalidRunIdError,
  LegacyRunRefusedError,
  PlanMdUnreadableError,
  RecordedGateProfileMissingError,
  RecordedGateProfileUndefinedError,
  ResumeRefusedError,
  RunPhasesUnreadableError,
  RunPlanUnloadableError,
  RunRefUnresolvedError,
  type RunsFromMissingError,
  RunStatusUnreadableError,
  SkipAcceptanceRefusedError,
} from "../domain/errors.js";
import { Git, type GitError } from "../ports/git.js";
import { resolveGateProfileById, undefinedGateProfileMessage } from "../domain/gate/gateProfile.js";
import {
  acceptanceSkipRefusal,
  stopSkipAcceptanceRefusal,
} from "../domain/plan/acceptancePairs.js";
import type { AppliedFinish } from "../domain/finish/resolveFinish.js";
import { phaxStep } from "../domain/nextSteps/step.js";
import { type ResumeRecorded, resumeRecorded } from "../domain/resumeRecorded.js";
import type { NonEmptyArray } from "../domain/routing/priorityOverride.js";
import type { ProviderId } from "../domain/routing/types.js";
import { runKey } from "../domain/runRef.js";
import type { RunReviewInfo } from "../domain/runReviewInfo.js";
import { FileSystem } from "../ports/fs.js";
import type { Shell } from "../ports/shell.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import type { PhaxPlan } from "../schemas/phaxPlan.js";
import { readPublicationFile } from "../schemas/persisted.js";
import type { RunStatus } from "../schemas/status.js";
import { loadPlan } from "./loadPlan.js";
import { loadModelRouting } from "./loadRouting.js";
import type { UsableHome } from "./phaxHome.js";
import { definePreflight, type Proof } from "./proof.js";
import { resolveRunRef } from "./resolveRunRef.js";
import { inspectResumeOfRun, type ResumeConfigProfile, type ResumeInspection } from "./resume.js";
import { runStatusForWrite } from "./runStatusStore.js";
import {
  appliedWithoutFinish,
  type ClearedPlan,
  resolveCallFinish,
  type RunPreflightError,
  runPreflights,
  runsFromPreflight,
} from "./runPreflight.js";

export interface ResumePreflightInput {
  /** The run reference `phax resume` was given, qualified or not. */
  readonly runRef: string;
  /** The main checkout's configuration: it locates the run (its namespace and state root). */
  readonly config: ResolvedConfig;
  /**
   * The run's own configuration (resolved from its snapshot, or reloaded): the recorded gate
   * profile must still be defined in it. Defaults to `config`.
   */
  readonly runConfig?: ResolvedConfig;
  /**
   * `--reload-config`: the run's configuration was read again from the main checkout, so the
   * finish the run recorded is re-applied over it. Defaults to false.
   */
  readonly reloaded?: boolean;
  readonly stateRoot: string;
  /** `--skip-acceptance`: refused at a phase with no acceptance step to skip. */
  readonly skipAcceptance: boolean;
}

/** The run the reference names, located. Unbranded: no proof of its own in this migration. */
export interface LocatedRun {
  readonly namespace: string;
  readonly shortName: ShortName;
  readonly info: RunReviewInfo;
  /** True when the run's namespace is not the current project's. */
  readonly crossProject: boolean;
  /** `<namespace>.<short name>`. */
  readonly qualifiedName: string;
  /** The run's folder under the state root. */
  readonly runPath: string;
}

interface RunRead {
  readonly located: LocatedRun;
  /** The run's run-status.json, decoded. */
  readonly runStatus: RunStatus;
}

/** A run already in review: nothing to resume, and what the recap names. */
interface InReviewRun extends RunRead {
  readonly kind: "in-review";
  /** Why the run is not resumed. */
  readonly message: string;
  /** The run's phases that committed. */
  readonly completedPhaseCount: number;
  /** The pull request publication.json names, or null when none does. */
  readonly pullRequestUrl: string | null;
}

/** A run that resumes: from where, owing what, with the plan reread and the profile it gates with. */
interface ResumeFromRun extends RunRead {
  readonly kind: "resume";
  /** The next phase, its index, the step it owes and the phases skipped before it. */
  readonly decision: Result.Result.Success<ResumeInspection["decision"]>;
  /** The run's phax-plan.json, reread in the current shape. */
  readonly plan: PhaxPlan;
  /** The gate profile the run recorded, still defined in phax.json. */
  readonly gateProfileId: string;
  /**
   * The finish the resume applies: the one run-status.json recorded, or, after a reload, the
   * recorded finish re-applied over the reloaded project settings.
   */
  readonly finish: AppliedFinish;
  /** The finish to write to run-status.json once the resume is cleared; null when the record stands. */
  readonly finishToRecord: AppliedFinish | null;
}

/**
 * The proof that a run may be resumed, or is already in review: the run located, its status
 * read, and the resume decision. A run that resumes also carries its plan, reread, and the gate
 * profile it recorded, still defined. Minted only by resumePreflight.
 */
type ResumableRun = Proof<InReviewRun | ResumeFromRun, "ResumableRun">;

/** A ResumableRun that resumes: the only kind clearResumedRun clears. */
export type ResumingRun = Extract<ResumableRun, { readonly kind: "resume" }>;

export type ResumePreflightRefusal =
  | RunRefUnresolvedError
  | RunStatusUnreadableError
  | LegacyRunRefusedError
  | RunPhasesUnreadableError
  | ResumeRefusedError
  | RunPlanUnloadableError
  | RecordedGateProfileMissingError
  | RecordedGateProfileUndefinedError
  | FinishDroppedOnReloadError
  | SkipAcceptanceRefusedError;

function locate(input: ResumePreflightInput): Effect.Effect<LocatedRun, RunRefUnresolvedError> {
  return Effect.suspend(() => {
    const resolved = resolveRunRef(input.runRef, input.config, input.stateRoot);
    if (Result.isFailure(resolved)) {
      return Effect.fail(new RunRefUnresolvedError({ message: resolved.failure.message }));
    }
    const { namespace, info, crossProject } = resolved.success;
    // resolveRunRef already validated the short name.
    const shortName = decodeShortName(resolved.success.shortName);
    if (Result.isFailure(shortName)) {
      return Effect.fail(
        new RunRefUnresolvedError({
          message: `internal error: the resolved short name \`${resolved.success.shortName}\` does not decode`,
        }),
      );
    }
    const qualifiedName = runKey(namespace, shortName.success);
    return Effect.succeed({
      namespace,
      shortName: shortName.success,
      info,
      crossProject,
      qualifiedName,
      runPath: join(input.stateRoot, "runs", qualifiedName),
    });
  });
}

/**
 * The run's run-status.json, read for the write a resume makes: through the run-status store,
 * so a run an earlier phax started is refused (LegacyRunRefusedError) before any lock, preview
 * or confirmation refusal.
 */
function readRunStatus(
  runPath: string,
): Effect.Effect<RunStatus, RunStatusUnreadableError | LegacyRunRefusedError, FileSystem> {
  const path = join(runPath, "run-status.json");
  const unreadable = (cause: unknown) =>
    new RunStatusUnreadableError({
      path,
      message: `run-status.json cannot be read: ${cause instanceof Error ? cause.message : String(cause)}`,
    });
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const text = yield* fs.readText(path).pipe(Effect.mapError(unreadable));
    const raw = yield* Effect.try({ try: (): unknown => JSON.parse(text), catch: unreadable });
    const status = runStatusForWrite(runPath, raw);
    if (Result.isFailure(status)) {
      const failure = status.failure;
      return yield* Effect.fail(
        failure instanceof LegacyRunRefusedError
          ? failure
          : new RunStatusUnreadableError({ path, message: failure.message }),
      );
    }
    return status.success;
  });
}

/**
 * The pull request publication.json names; null when it is absent, unreadable or names none. A
 * record stamped by a newer phax is refused (ResumeRefusedError, reason `newer-release`), naming
 * the file.
 */
function readPullRequestUrl(
  runPath: string,
): Effect.Effect<string | null, ResumeRefusedError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = join(runPath, "publication.json");
    const text = yield* fs.readText(path).pipe(
      Effect.map((content): string | null => content),
      Effect.orElseSucceed((): string | null => null),
    );
    if (text === null) return null;
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return null;
    }
    const publication = readPublicationFile(path, raw);
    if (Result.isSuccess(publication)) return publication.success.value.pullRequestUrl ?? null;
    if (publication.failure.reason === "newer-release") {
      return yield* Effect.fail(
        new ResumeRefusedError({ reason: "newer-release", message: publication.failure.message }),
      );
    }
    return null;
  });
}

/** The gate profile the run recorded, refused when absent or no longer defined in the run's
 *  configuration. */
function recordedGateProfile(
  runStatus: RunStatus,
  config: ResolvedConfig,
  qualifiedName: string,
): Effect.Effect<string, RecordedGateProfileMissingError | RecordedGateProfileUndefinedError> {
  const id = runStatus.gateProfileId;
  if (id === undefined) {
    return Effect.fail(new RecordedGateProfileMissingError({ run: qualifiedName }));
  }
  const resolved = resolveGateProfileById(config.raw, id, undefined);
  if (Result.isFailure(resolved)) {
    return Effect.fail(
      new RecordedGateProfileUndefinedError({
        run: qualifiedName,
        id: resolved.failure.id,
        defined: resolved.failure.defined,
        undefinedMessage: undefinedGateProfileMessage(resolved.failure),
      }),
    );
  }
  return Effect.succeed(id);
}

/**
 * The finish a resume applies. Without a reload, the one run-status.json recorded, unchanged.
 * After a reload, the recorded id looked up in the reloaded phax.json's `finishes` and resolved
 * over the reloaded project settings (an id of null resolves with no finish); an id it no longer
 * defines is refused (FinishDroppedOnReloadError), naming the defined ones.
 */
function appliedFinishOfResume(
  runStatus: RunStatus,
  config: ResolvedConfig,
  reloaded: boolean,
  shortName: ShortName,
): Effect.Effect<AppliedFinish, FinishDroppedOnReloadError> {
  if (!reloaded) return Effect.succeed(runStatus.finish);
  if (runStatus.finish.id === null) return Effect.succeed(appliedWithoutFinish(config));
  const resolved = resolveCallFinish(config, runStatus.finish.id);
  if (Result.isSuccess(resolved)) return Effect.succeed(resolved.success);
  const { id, defined } = resolved.failure;
  const resume = phaxStep(
    ["resume", shortName, "--yes"],
    "Resume on the run's snapshot, without reloading the configuration.",
    "none",
  );
  const problem = [
    `the run was started under finish "${id}", which the reloaded phax.json no longer defines (${defined.length === 0 ? "no finish is defined" : `defined: ${defined.join(", ")}`})`,
    "  the run's configuration snapshot is unchanged",
  ];
  return Effect.fail(
    new FinishDroppedOnReloadError({
      id,
      defined,
      message: [
        ...problem,
        helpWith(
          `restore finish "${id}" in \`phax.json\`, or run `,
          resume,
          " to resume with the run's snapshot",
        ),
      ].join("\n"),
      problemText: problem.join("\n"),
      steps: [resume],
    }),
  );
}

/**
 * Decide where a run resumes, or refuse with its first refusal. In order: the run reference
 * resolved (RunRefUnresolvedError), its run-status.json read for a write through the run-status
 * store (RunStatusUnreadableError, or LegacyRunRefusedError for a run an earlier phax started),
 * its phases inspected (RunPhasesUnreadableError), then the decision.
 * A run already in review yields the in-review kind, with the pull request publication.json
 * names. Any other refusal of the decision is a ResumeRefusedError; then the plan is reread
 * (RunPlanUnloadableError), the recorded gate profile checked (RecordedGateProfileMissingError,
 * RecordedGateProfileUndefinedError), the finish the resume applies decided (FinishDroppedOnReloadError
 * after a reload that drops the recorded one) and --skip-acceptance checked
 * (SkipAcceptanceRefusedError).
 * Writes nothing. On success yields the ResumableRun: the only way to one.
 */
export const resumePreflight = definePreflight<InReviewRun | ResumeFromRun, "ResumableRun">()(
  (
    input: ResumePreflightInput,
  ): Effect.Effect<InReviewRun | ResumeFromRun, ResumePreflightRefusal, FileSystem> =>
    Effect.gen(function* () {
      const located = yield* locate(input);
      // Read before the decision: the run's recorded hold names a held phase whose stop is
      // still owed.
      const runStatus = yield* readRunStatus(located.runPath);

      const inspection = yield* inspectResumeOfRun(located.info, runStatus.hold).pipe(
        Effect.mapError((e) => new RunPhasesUnreadableError({ reason: e.message })),
      );
      const { decision, completedPhaseCount } = inspection;
      if (Result.isFailure(decision)) {
        const refusal = decision.failure;
        if (refusal.reason === "review_open") {
          const inReview: InReviewRun = {
            kind: "in-review",
            located,
            runStatus,
            message: refusal.message,
            completedPhaseCount,
            pullRequestUrl: yield* readPullRequestUrl(located.info.runPath),
          };
          return inReview;
        }
        return yield* Effect.fail(new ResumeRefusedError(refusal));
      }
      const next = decision.success;

      // The plan is reread before any line promises a resume: a phax-plan.json this phax
      // refuses (an older shape) is refused on the preview too.
      const planPath = join(located.runPath, "phax-plan.json");
      const plan = loadPlan(planPath, { run: located.qualifiedName });
      if (Result.isFailure(plan)) {
        return yield* Effect.fail(
          new RunPlanUnloadableError({ path: planPath, reason: plan.failure.message }),
        );
      }

      // Resume gates with the profile the run recorded, never one from the plan or the first
      // one phax.json lists.
      const gateProfileId = yield* recordedGateProfile(
        runStatus,
        input.runConfig ?? input.config,
        located.qualifiedName,
      );

      // Resume applies the finish the run recorded; a reload re-applies it over the reloaded
      // settings, and refuses here, before any write, when phax.json no longer defines it.
      const reloaded = input.reloaded === true;
      const finish = yield* appliedFinishOfResume(
        runStatus,
        input.runConfig ?? input.config,
        reloaded,
        located.shortName,
      );

      if (input.skipAcceptance) {
        const skipRefusal =
          runStatus.state === "awaiting_review"
            ? stopSkipAcceptanceRefusal(plan.success.phases, located.shortName, next.nextPhaseId)
            : acceptanceSkipRefusal(plan.success.phases, next.nextPhaseId);
        if (skipRefusal !== null) {
          return yield* Effect.fail(new SkipAcceptanceRefusedError({ message: skipRefusal }));
        }
      }

      const resuming: ResumeFromRun = {
        kind: "resume",
        located,
        runStatus,
        decision: next,
        plan: plan.success,
        gateProfileId,
        finish,
        finishToRecord: reloaded ? finish : null,
      };
      return resuming;
    }),
);

export interface ClearResumedRunOptions {
  /** The command's phax home: the routing table and provider catalog are read from it. */
  readonly home: UsableHome;
  /** The run's configuration (its snapshot, or reloaded). */
  readonly config: ResolvedConfig;
  /** Where its `security.profile` is set, and the run's snapshot's profile before this resume. */
  readonly configProfile: ResumeConfigProfile;
  /**
   * The resume's `--provider-priority`: it replaces the run's recorded priority when it differs
   * from it (resumeRecorded), and changes nothing when it is the recorded list.
   */
  readonly priorityOverride?: NonEmptyArray<ProviderId> | undefined;
  readonly workspaceId?: string | undefined;
}

/**
 * A resumed run cleared to go on: the plan cleared from its next phase, routed by the effective
 * priority; the run's id; and what the resume runs with, owes run-status.json and reports.
 */
export interface ClearedResumedRun {
  readonly cleared: ClearedPlan;
  readonly runId: RunId;
  /**
   * The mode and priority the resume runs with, each with its source, the priority owed to
   * run-status.json, and the drift and replaced-priority facts the command reports.
   */
  readonly recorded: ResumeRecorded;
}

/** Every refusal clearResumedRun answers. */
export type ClearResumedRunError =
  | PlanMdUnreadableError
  | InvalidRunIdError
  | RunPreflightError
  | ConfigValidationError
  | RunsFromMissingError
  | GitError;

/**
 * Clear a resumable run's plan again from its next phase, before any work: the configuration may
 * have changed since the run started. Reads the run folder's plan.md through the FileSystem port
 * (PlanMdUnreadableError), decodes the run id run-status.json records (InvalidRunIdError), reads
 * the home's model-routing.json and decides what the resume runs with (resumeRecorded: the
 * recorded mode and priority, or the priority the resume's flag gives), then runs the shared run
 * preflight set from the decision's next phase, routed by that priority whatever model-routing.json
 * now lists, with the recorded gate profile and the skill edit consent the run recorded (given
 * only at `phax run`), then checks the run order's `runsFrom` globs at the run branch's tip
 * (RunsFromMissingError). A routing configuration that does not load fails with the loader's
 * ConfigValidationError. Writes nothing: a priority owed to run-status.json is only answered.
 * Mints no proof of its own: the ClearedPlan is runPreflights'.
 */
export function clearResumedRun(
  resumable: ResumingRun,
  options: ClearResumedRunOptions,
): Effect.Effect<ClearedResumedRun, ClearResumedRunError, FileSystem | Shell | Git> {
  return Effect.gen(function* () {
    const { located, runStatus } = resumable;
    const planMdPath = join(located.runPath, "plan.md");
    const fs = yield* FileSystem;
    const planMd = yield* fs
      .readText(planMdPath)
      .pipe(
        Effect.mapError((e) => new PlanMdUnreadableError({ path: planMdPath, reason: e.message })),
      );

    const runId = decodeRunId(runStatus.runId);
    if (Result.isFailure(runId)) {
      return yield* Effect.fail(new InvalidRunIdError({ runId: runStatus.runId }));
    }

    // The resume runs with the mode and priority the run recorded: the configuration's profile
    // and model-routing.json's list are read only to report drift, and the resume's flag
    // replaces the recorded priority only when it differs from it.
    const routing = yield* loadModelRouting(options.home);
    const recorded = resumeRecorded({
      recordedSecurity: runStatus.security,
      recordedPriority: runStatus.providerPriority,
      configProfile: options.config.security.profile,
      configProfileFile: options.configProfile.file,
      snapshotProfile: options.configProfile.snapshotProfile,
      routingPriority: routing.providerPriority,
      flagPriority: options.priorityOverride,
    });

    const cleared = yield* runPreflights({
      plan: resumable.plan,
      planMd,
      planPath: planMdPath,
      config: options.config,
      gateProfileId: resumable.gateProfileId,
      // The finish the run recorded, or re-applied over the reloaded settings.
      finish: resumable.finish,
      workspaceId: options.workspaceId,
      namespace: located.namespace,
      // Skill edit consent is given only at `phax run`; resume inherits it.
      allowSkillEdits: runStatus.allowSkillEdits === true,
      startIndex: resumable.decision.nextPhaseIndex,
      home: options.home,
      // Always the effective priority, so an edited model-routing.json cannot reorder the
      // routing that clears the resume and every phase and run-end review it runs.
      priorityOverride: recorded.providerPriority.providers,
      // The mode every session of the resume runs with, whatever the configuration now says.
      securityMode: recorded.security.mode,
    });

    // The run's base: the run branch's tip, which the next phase branches from,
    // or the main checkout's HEAD when the run branch was never created.
    const repo = options.config.repoRoot;
    const base = Effect.gen(function* () {
      const git = yield* Git;
      return (
        (yield* git.resolveRef(repo, resumable.plan.run.branch)) ?? (yield* git.headCommit(repo))
      );
    });
    yield* runsFromPreflight({
      config: options.config,
      gateProfileId: resumable.gateProfileId,
      workspaceId: options.workspaceId,
      base,
    });
    return { cleared, runId: runId.success, recorded };
  });
}
