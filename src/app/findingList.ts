// `phax finding list <run>`: every finding of a run's reviews with its id and fate (spec
// finding-ids-and-fates §5.8). The run is named like `phax path` names one. A live run reads its
// run folder and the records of its own project; an archived run, which the resolver no longer
// finds under the state root, is resolved from its registry entry and read from
// `<archivePath>/runs` (`<stateRoot>/archive/<key>/runs` when the entry names no archive path).
// A finding's fate is that of its latest fate record (`findingFateRecords.ts`), its history every
// record oldest first. A git failure on the records branch is no failure: the records are `unavailable`.
// A fixed finding's latest fix is resolved where it landed (`findingLanded.ts`, spec
// finding-fix-identity), and a git failure there fails the call. Local only: no fetch, no
// GitHub, no network, and nothing written.
import { join } from "node:path";
import { Data, Effect, Result, Schema } from "effect";
import type { Landed } from "../domain/findings/landed.js";
import {
  findingFate,
  groupFateRecords,
  numberRunFindings,
  type RunFinding,
} from "../domain/findings/runFindings.js";
import type { FindingStage } from "../domain/nextSteps/findingSteps.js";
import type { FindingFateEntry } from "../schemas/findingFateRecord.js";
import { parseRunRef, runKey } from "../domain/runRef.js";
import type { RegistryCorruptionError } from "../domain/errors.js";
import type { UsableHome } from "./phaxHome.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import type { Git, GitError } from "../ports/git.js";
import type {
  CodeReviewFindingEntry,
  ComplianceFindingEntry,
  FindingListDocument,
} from "../schemas/findingList.js";
import { readRunStatusFile, runStatusView } from "../schemas/persisted.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import { type FixRecord, RunStateSchema } from "../schemas/status.js";
import { runFolderOf } from "./costBackfill.js";
import { readRunFateRecords } from "./findingFateRecords.js";
import { resolveRunLandings } from "./findingLanded.js";
import { RECORDS_BRANCH_NAME } from "./recordPlumbing.js";
import { readRegistry } from "./registry.js";
import { resolveRunRef } from "./resolveRunRef.js";
import {
  reviewRecordTargetFor,
  runEndReviewRecordTarget,
  type ReviewRecordTarget,
  type ReviewRecordUnresolved,
} from "./reviewEntry.js";
import { readRunReviews, reviewSourceOf, type RunReviewSource } from "./runReviews.js";

/** The run reference was refused: the resolver's sentence. */
export class FindingRunRefError extends Data.TaggedError("FindingRunRefError")<{
  readonly message: string;
}> {}

/** A review document of the run could not be read: its name and why. */
export class FindingReviewUnreadableError extends Data.TaggedError("FindingReviewUnreadableError")<{
  readonly message: string;
}> {}

/** A fate record of the run could not be read: its name and why. */
export class FindingFateRecordUnreadableError extends Data.TaggedError(
  "FindingFateRecordUnreadableError",
)<{
  readonly message: string;
}> {}

/** What listing a run's findings answers. */
export interface FindingListResult {
  /** The published document without its next steps, which `phax finding list` adds. */
  readonly document: Omit<FindingListDocument, "next">;
  /** Message lines for stderr: records off or unreadable, or an archive folder that is gone. */
  readonly notes: readonly string[];
  /** Where the run stands for its open findings. */
  readonly stage: FindingStage;
}

/** The first line of a list refused by an unreadable review or fate record. */
const cannotList = (run: { readonly namespace: string; readonly shortName: string }): string =>
  `the findings of \`${runKey(run.namespace, run.shortName)}\` cannot be listed`;

const RECORDS_OFF_NOTE =
  "records are off for this project: only the reviews in the run folder are listed";

/**
 * The run as the list reads it: its identity, state, run folder and where its records are, plus
 * where a fate is written (`target`) and, for a live run, its final worktree and branch. The
 * fate commands share it.
 */
export interface ResolvedFindingRun {
  readonly namespace: string;
  readonly shortName: string;
  readonly runId: string;
  readonly state: typeof RunStateSchema.Type;
  readonly runFolder: string | null;
  readonly source: RunReviewSource;
  /** Where a fate record of this run is written: its project's records, or why it cannot be. */
  readonly target: ReviewRecordTarget | ReviewRecordUnresolved;
  /** The run's final worktree; null for an archived run. */
  readonly worktreePath: string | null;
  /** The run's final-phase branch; null for an archived run. */
  readonly runBranch: string | null;
  /**
   * When the run started: a live run's `createdAt` in its run-status.json, an archived run's in
   * its registry entry. Null when it cannot be read or is not an instant.
   */
  readonly startedAt: string | null;
  /** Message lines the run itself owes: its archive folder is gone. */
  readonly notes: readonly string[];
}

const isRunState = Schema.is(RunStateSchema);

const RUN_STATUS_FILENAME = "run-status.json";

// An ISO-8601 instant with its offset: what phax writes as a run's `createdAt`.
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** `value` when it is an instant, else null. */
function instantOrNull(value: string): string | null {
  return INSTANT.test(value) && Number.isFinite(Date.parse(value)) ? value : null;
}

/** A live run's `createdAt`, read from its run-status.json; null when it cannot be read. */
function readRunStart(runFolder: string): Effect.Effect<string | null, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = join(runFolder, RUN_STATUS_FILENAME);
    const text = yield* fs.readText(path);
    const parsed = yield* Effect.try((): unknown => JSON.parse(text));
    const status = runStatusView(yield* Effect.fromResult(readRunStatusFile(path, parsed)));
    return instantOrNull(status.createdAt);
  }).pipe(Effect.orElseSucceed(() => null));
}

/** What a fix run records in its run-status.json, or null for any other run and for a
 *  run-status.json that cannot be read. */
function readFixRecord(
  run: ResolvedFindingRun,
): Effect.Effect<FixRecord | null, never, FileSystem> {
  const { runFolder } = run;
  if (runFolder === null) return Effect.succeed(null);
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = join(runFolder, RUN_STATUS_FILENAME);
    const text = yield* fs.readText(path);
    const parsed = yield* Effect.try((): unknown => JSON.parse(text));
    const read = yield* Effect.fromResult(readRunStatusFile(path, parsed));
    return read.kind === "current" ? read.status.fix : null;
  }).pipe(Effect.orElseSucceed(() => null));
}

/** Where `run` stands for its open findings: in review, over, or a fix run and its landing. */
function findingStageOf(run: ResolvedFindingRun): Effect.Effect<FindingStage, never, FileSystem> {
  return Effect.gen(function* () {
    const isFixRun = (yield* readFixRecord(run)) !== null;
    if (run.state === "review_open") return isFixRun ? "fix-not-landed" : "in-review";
    return run.state === "completed" && isFixRun ? "fix-landed" : "over";
  });
}

/**
 * The run whose final branch and pull request hold the fixes of `run`'s findings: `run` itself,
 * except for a fix run that landed, whose findings are fixed on the run it landed on.
 */
export function resolveFixesHolder(
  run: ResolvedFindingRun,
  config: ResolvedConfig,
  home: UsableHome,
): Effect.Effect<ResolvedFindingRun, never, FileSystem> {
  return Effect.gen(function* () {
    const fix = yield* readFixRecord(run);
    if (fix?.landing.status !== "landed") return run;
    return yield* resolveFindingRun(fix.root.qualifiedName, config, home).pipe(
      Effect.orElseSucceed(() => run),
    );
  });
}

const RUN_START_UNREADABLE_NOTE =
  "the run's start time could not be read: fixes are looked for only by their recorded commit";

/** The run of an archived registry entry, or undefined when the registry holds none. */
function resolveArchivedRun(
  ref: string,
  config: ResolvedConfig,
): Effect.Effect<ResolvedFindingRun | undefined, FsError | RegistryCorruptionError, FileSystem> {
  return Effect.gen(function* () {
    const parsed = parseRunRef(ref);
    if (Result.isFailure(parsed)) return undefined;
    const namespace = parsed.success.namespace ?? config.namespace;
    const { shortName } = parsed.success;
    const registry = yield* readRegistry(config.stateRoot);
    const entry = registry.runs.find(
      (run) => run.namespace === namespace && run.shortName === shortName,
    );
    if (entry === undefined || entry.state !== "archived") return undefined;
    const fs = yield* FileSystem;
    const folder = runFolderOf(config.stateRoot, entry);
    const present = yield* fs.exists(folder);
    const crossProject = namespace !== config.namespace;
    const target: ReviewRecordTarget | ReviewRecordUnresolved = crossProject
      ? {
          kind: "unresolved",
          reason: `the run is archived and belongs to the project \`${namespace}\`, whose records cannot be located from here`,
        }
      : runEndReviewRecordTarget(config, namespace);
    return {
      namespace,
      shortName,
      runId: entry.runId,
      state: "archived",
      runFolder: present ? folder : null,
      source: reviewSourceOf(target),
      target,
      worktreePath: null,
      runBranch: null,
      startedAt: instantOrNull(entry.createdAt),
      notes: present ? [] : [`the archive folder ${folder} is gone: only the records are listed`],
    } satisfies ResolvedFindingRun;
  });
}

/**
 * The run named by `ref`, as `phax finding list` resolves one: `resolveRunRef`, then an archived
 * registry entry of the current namespace. A refusal is a `FindingRunRefError`. A run of another
 * project has its config read with the overlay of `home`, the command's phax home.
 */
export function resolveFindingRun(
  ref: string,
  config: ResolvedConfig,
  home: UsableHome,
): Effect.Effect<
  ResolvedFindingRun,
  FindingRunRefError | FsError | RegistryCorruptionError,
  FileSystem
> {
  return Effect.gen(function* () {
    const resolved = resolveRunRef(ref, config, config.stateRoot);
    if (Result.isSuccess(resolved)) {
      const { namespace, shortName, info, crossProject } = resolved.success;
      if (!isRunState(info.runState)) {
        return yield* Effect.fail(
          new FindingRunRefError({
            message: `run \`${runKey(namespace, shortName)}\` is in the unknown state \`${info.runState}\``,
          }),
        );
      }
      const target = reviewRecordTargetFor({ config, namespace, info, crossProject, home });
      return {
        namespace,
        shortName,
        runId: info.runId,
        state: info.runState,
        runFolder: info.runPath,
        source: reviewSourceOf(target),
        target,
        worktreePath: info.worktreePath,
        runBranch: info.finalPhaseBranch,
        startedAt: yield* readRunStart(info.runPath),
        notes: [],
      } satisfies ResolvedFindingRun;
    }
    const archived = yield* resolveArchivedRun(ref, config);
    if (archived !== undefined) return archived;
    return yield* Effect.fail(new FindingRunRefError({ message: resolved.failure.message }));
  });
}

/** The commit a fixed finding's latest record names, or null when its latest record is no fix. */
function latestFix(history: readonly FindingFateEntry[]): string | null {
  const latest = history.at(-1);
  return latest?.fate === "fixed" ? latest.commit : null;
}

function entryOf(
  finding: RunFinding,
  history: readonly FindingFateEntry[],
  landed: Landed | null,
): CodeReviewFindingEntry | ComplianceFindingEntry {
  const fate = findingFate(finding, history);
  if (finding.source === "code-review") {
    return {
      id: finding.id,
      source: "code-review",
      severity: finding.severity,
      file: finding.file,
      line: finding.line,
      message: finding.message,
      lens: finding.lens,
      escape: finding.escape,
      criterion: finding.criterion,
      suggestion: finding.suggestion,
      fate,
      history,
      landed,
    };
  }
  return {
    id: finding.id,
    source: "compliance-review",
    severity: finding.severity,
    phaseId: finding.phaseId,
    dimension: finding.dimension,
    message: finding.message,
    fate,
    history,
    landed,
  };
}

/**
 * Every finding of the run named by `ref`, numbered across its reviews (the records branch's
 * entries, then the unrecorded reviews kept in the run folder, then the run folder's file when it
 * differs from the newest record), with its fate and its fate history. Refused: a run that cannot
 * be resolved, and a review document or fate record that cannot be read. A records branch git cannot read is no
 * refusal: the answer says `records: "unavailable"` and a note says why.
 */
export function listRunFindings(input: {
  readonly ref: string;
  readonly config: ResolvedConfig;
  /** The command's phax home (resolveFindingRun's). */
  readonly home: UsableHome;
}): Effect.Effect<
  FindingListResult,
  | FindingRunRefError
  | FindingReviewUnreadableError
  | FindingFateRecordUnreadableError
  | GitError
  | FsError
  | RegistryCorruptionError,
  FileSystem | Git
> {
  return Effect.gen(function* () {
    const run = yield* resolveFindingRun(input.ref, input.config, input.home);
    const read = yield* readRunReviews({
      runId: run.runId,
      runFolder: run.runFolder,
      source: run.source,
    });
    const first = read.unreadable[0];
    if (first !== undefined) {
      const named = first.message.includes(first.where)
        ? first.message
        : `${first.where}: ${first.message}`;
      return yield* Effect.fail(
        new FindingReviewUnreadableError({
          message: `${cannotList(run)}\n  ${named}`,
        }),
      );
    }
    const fates = yield* readRunFateRecords({ runId: run.runId, source: run.source });
    const unreadableFate = fates.unreadable[0];
    if (unreadableFate !== undefined) {
      const named = unreadableFate.message.includes(unreadableFate.where)
        ? unreadableFate.message
        : `${unreadableFate.where}: ${unreadableFate.message}`;
      return yield* Effect.fail(
        new FindingFateRecordUnreadableError({
          message:
            `${cannotList(run)}\n  ${named}\n` +
            `  this phax cannot read the fate record \`${unreadableFate.path}\` on \`${RECORDS_BRANCH_NAME}\` ` +
            `(records commit \`${unreadableFate.recordCommit.slice(0, 8)}\`)\n` +
            `help: if a later phax wrote it, upgrade phax and run the command again`,
        }),
      );
    }
    const { findings } = numberRunFindings(read.reviews.map((item) => item.review));
    const { histories, orphans } = groupFateRecords(findings, fates.records);
    const fixes = findings.flatMap((finding) => {
      const recorded = latestFix(histories.get(finding.id) ?? []);
      return recorded === null ? [] : [{ id: finding.id, recorded }];
    });
    const landings = yield* resolveRunLandings({
      repo: run.target.kind === "project" ? run.target.repoRoot : input.config.repoRoot,
      runId: run.runId,
      runBranch: (yield* resolveFixesHolder(run, input.config, input.home)).runBranch,
      startedAt: run.startedAt,
      config: input.config,
      fixes,
    });
    return {
      document: {
        run: {
          namespace: run.namespace,
          shortName: run.shortName,
          runId: run.runId,
          state: run.state,
          baseBranch: landings.baseBranch,
        },
        records: read.records,
        findings: findings.map((finding) =>
          entryOf(
            finding,
            histories.get(finding.id) ?? [],
            landings.landed.get(finding.id) ?? null,
          ),
        ),
      },
      notes: [
        ...run.notes,
        ...(read.records === "off" ? [RECORDS_OFF_NOTE] : []),
        ...read.notes,
        ...fates.notes,
        ...orphans.map(
          (id) => `fate records name ${id}, which no review of the run holds: not listed`,
        ),
        ...(run.startedAt === null && fixes.length > 0 ? [RUN_START_UNREADABLE_NOTE] : []),
      ],
      stage: yield* findingStageOf(run),
    };
  });
}
