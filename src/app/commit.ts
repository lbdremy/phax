import { Effect, Result } from "effect";
import { randomUUID } from "node:crypto";
import { isAbsolute, join, relative } from "node:path";
import type { ClaudeSessionId, PhaseId, RunId, WorktreePath } from "../domain/branded.js";
import {
  type LegacyRunRefusedError,
  PhaseHadNoChangesError,
  PhaseMadeNoPlannedChangesError,
  type RegistryCorruptionError,
  type SetupCommandFailedError,
} from "../domain/errors.js";
import type { PhaxEvent } from "../domain/events.js";
import { stepRecordPathFor } from "../domain/gate/attemptFiles.js";
import {
  isPhaseCommitMessage,
  stepCommitMessage,
  stepOfCommitMessage,
} from "../domain/gate/stepCommit.js";
import type { NameStatusEntry } from "../domain/reconciliation/types.js";
import type { ProtectedChange } from "../domain/security/protectedPaths.js";
import { Git, GitError } from "../ports/git.js";
import type { Shell, ShellError } from "../ports/shell.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { SystemTelemetry } from "../ports/systemTelemetry.js";
import type { BeforeGateEntry } from "../schemas/gateAttribution.js";
import { readGateAttributionFile } from "../schemas/persisted.js";
import type { PhaxPlanPhase } from "../schemas/phaxPlan.js";
import { dispatch } from "./dispatcher.js";
import type { GateOutcome } from "./gates.js";

export interface CommitPhaseOptions {
  readonly phase: PhaxPlanPhase;
  readonly worktreePath: WorktreePath;
  readonly phaseFolderPath: string;
  readonly runId: string;
  readonly shortName: string;
  readonly sessionId: ClaudeSessionId;
  /** The log of the gate attempt that let the commit through, or null when no
   *  attempt is recorded; null is written as `Gate-Log: none`. */
  readonly gateLogPath: string | null;
  readonly repoRoot: string;
  /** Run folder; the dispatcher reads run-status.json from here. */
  readonly runPath: string;
  /** `do` for a `phax do` run: the body ends with a `Run-Kind: do` trailer. Absent for a plan's run. */
  readonly runKind?: "do" | undefined;
  /**
   * A fix run's fate key, as its run-status `fix` records it: every commit's `Short-Name` is the
   * root run's, and the phase commit ends with `Finding-Run: <reviewed run id>` and one
   * `Finding: <id>` per finding, in order. Absent for any other run.
   */
  readonly fix?:
    | {
        readonly rootShortName: string;
        readonly reviewedRunId: string;
        readonly findings: readonly string[];
      }
    | undefined;
}

/** The `Short-Name` trailer of a run's commits: the run's own, or a fix run's root's. */
const shortNameTrailer = (opts: Pick<CommitPhaseOptions, "shortName" | "fix">): string =>
  opts.fix?.rootShortName ?? opts.shortName;

export interface CommitResult {
  readonly committed: true;
  readonly commitHash: string;
  /** What `commitHash` changes over its parent, read together with its patch. */
  readonly changes: readonly NameStatusEntry[];
}

/**
 * The `Gate-Log` trailer value: the log's POSIX path relative to the run
 * folder, or `none` for no log, a path that is not absolute (never resolved
 * against the working directory) or one outside the run folder.
 */
export function gateLogTrailerValue(runPath: string, gateLogPath: string | null): string {
  if (gateLogPath === null || !isAbsolute(gateLogPath)) return "none";
  const rel = relative(runPath, gateLogPath);
  if (
    rel === "" ||
    isAbsolute(rel) ||
    rel === ".." ||
    rel.startsWith("../") ||
    rel.startsWith("..\\")
  ) {
    return "none";
  }
  return rel.replaceAll("\\", "/");
}

/**
 * Reads a `Gate-Log` trailer back to the absolute log path: null for null or
 * `none`, an absolute value (written by an older version) as is, any other
 * value joined onto the run folder.
 */
export function resolveGateLogTrailer(runPath: string, value: string | null): string | null {
  if (value === null || value === "none") return null;
  if (isAbsolute(value)) return value;
  return join(runPath, value);
}

export function buildCommitBody(opts: CommitPhaseOptions): string {
  const lines: string[] = [
    opts.phase.commit.body,
    "",
    "---",
    "",
    `Run-Id: ${opts.runId}`,
    `Short-Name: ${shortNameTrailer(opts)}`,
    `Phase-Id: ${opts.phase.id}`,
    `Phase-Title: ${opts.phase.title}`,
    `Model: ${opts.phase.model}`,
    `Effort: ${opts.phase.effort}`,
    `Gate-Log: ${gateLogTrailerValue(opts.runPath, opts.gateLogPath)}`,
    ...(opts.runKind === "do" ? ["Run-Kind: do"] : []),
    ...(opts.fix === undefined
      ? []
      : [
          `Finding-Run: ${opts.fix.reviewedRunId}`,
          ...opts.fix.findings.map((id) => `Finding: ${id}`),
        ]),
  ];
  return lines.join("\n");
}

export interface InteractiveCommitBodyOptions {
  readonly phase: Pick<PhaxPlanPhase, "id" | "title" | "commit">;
  readonly runId: string;
  readonly shortName: string;
  /** Run folder: the `Gate-Log` trailer is written relative to it. */
  readonly runPath: string;
  /** The log of the closing gate attempt whose tree the commit holds: its `Gate-Log` trailer. */
  readonly gateLogPath: string;
}

/**
 * The body of a declared interactive phase's commit: the plan's body, then
 * the trailers. No `Model`, `Effort` or `Session-Id`: no agent session wrote
 * the correction. `Phase-Id` stays, as `phax records explain` finds a phase's
 * commits by it. Trailers written, in order: `Run-Id`, `Short-Name`,
 * `Phase-Id`, `Phase-Title`, `Interactive-Phase`, `Gate-Log` (relative to the
 * run folder, or `none`). None names a path outside the run.
 */
export function buildInteractiveCommitBody(opts: InteractiveCommitBodyOptions): string {
  return [
    opts.phase.commit.body,
    "",
    "---",
    "",
    `Run-Id: ${opts.runId}`,
    `Short-Name: ${opts.shortName}`,
    `Phase-Id: ${opts.phase.id}`,
    `Phase-Title: ${opts.phase.title}`,
    `Interactive-Phase: ${opts.phase.id}`,
    `Gate-Log: ${gateLogTrailerValue(opts.runPath, opts.gateLogPath)}`,
  ].join("\n");
}

/**
 * The body of a held stop's review commit: one line saying a person corrected
 * the phase, then the trailers. No `Phase-Id`, `Model`, `Effort` or
 * `Session-Id`: the review commit names neither a record nor an agent, and
 * the phase commit it sits on keeps its own trailers. Trailers written, in
 * order: `Run-Id`, `Short-Name`, `Phase-Title`, `Held-Phase`, `Gate-Log`
 * (relative to the run folder, or `none`). None names a path outside the run.
 */
export function buildHeldReviewCommitBody(opts: InteractiveCommitBodyOptions): string {
  return [
    `Review corrections to ${opts.phase.id} (${opts.phase.title}), made by a person at a held stop.`,
    "",
    "---",
    "",
    `Run-Id: ${opts.runId}`,
    `Short-Name: ${opts.shortName}`,
    `Phase-Title: ${opts.phase.title}`,
    `Held-Phase: ${opts.phase.id}`,
    `Gate-Log: ${gateLogTrailerValue(opts.runPath, opts.gateLogPath)}`,
  ].join("\n");
}

/** One step commit found in git: its sha, the step it names and its subject. */
export interface StepCommit {
  readonly sha: string;
  readonly step: string;
  readonly subject: string;
}

const subjectOf = (message: string): string => message.trim().split("\n")[0] ?? "";

/**
 * The commits of `commits` (oldest first) that are step commits of `runId`,
 * from the first one on, up to the first commit that is not one.
 */
function leadingStepCommits(
  worktree: string,
  commits: readonly string[],
  runId: string,
): Effect.Effect<readonly StepCommit[], GitError, Git> {
  return Effect.gen(function* () {
    const git = yield* Git;
    const found: StepCommit[] = [];
    for (const sha of commits) {
      const message = yield* git.commitMessage(worktree, sha);
      const step = stepOfCommitMessage(message, runId);
      if (step === null) break;
      found.push({ sha, step, subject: subjectOf(message) });
    }
    return found;
  });
}

export interface PhaseCommitsInput {
  /** The phase worktree, whose HEAD is read. */
  readonly worktree: string;
  /** The phase commit, as the phase's status notes it. */
  readonly phaseCommit: string;
  /** The run's id, as the commits' `Run-Id` trailer carries it. */
  readonly runId: string;
}

/**
 * The step commits that follow the phase commit on the worktree's branch,
 * oldest first: read from git (`<phase commit>..HEAD`), never from status.
 * Each carries this run's `Run-Id` and a `Phax-Before-Gate` trailer and no
 * `Phase-Id`; the first commit that is not one ends the list, so a held
 * phase's review commit, or anything after it, is never one.
 */
export function stepCommitsAfter(
  input: PhaseCommitsInput,
): Effect.Effect<readonly StepCommit[], GitError, Git> {
  return Effect.gen(function* () {
    const git = yield* Git;
    const head = yield* git.headCommit(input.worktree);
    if (head === input.phaseCommit) return [];
    const range = yield* git.listCommitFiles(input.worktree, head, input.phaseCommit);
    return yield* leadingStepCommits(
      input.worktree,
      range.map((commit) => commit.sha),
      input.runId,
    );
  });
}

/**
 * The phase's last commit (spec §5.33): its last step commit when it has one,
 * else the phase commit. The handoff check, a held phase's re-entry check and
 * a held stop's close base all judge against it.
 */
export function lastPhaseCommit(input: PhaseCommitsInput): Effect.Effect<string, GitError, Git> {
  return stepCommitsAfter(input).pipe(
    Effect.map((steps) => steps.at(-1)?.sha ?? input.phaseCommit),
  );
}

/**
 * The phase's commits as a commit sequence makes them: phax commits the tree
 * before the first protected writer as the phase commit, then one step commit
 * per writer that changed anything, in run order. The last commit always
 * holds the worktree's tree as it stands, so the index equals the worktree
 * once it is made.
 */
export interface CommitSequence {
  /** The worktree's tree just before the first protected writer ran. */
  readonly phaseTree: string;
  readonly steps: readonly {
    readonly id: string;
    /** The tree the writer left, or null for the worktree's tree (the last writer of a record). */
    readonly tree: string | null;
    /** The paths it changed, never empty. */
    readonly written: readonly string[];
  }[];
}

/** The sequence a passing attempt asks for, or null when no writer ran (one commit of the whole worktree). */
export function sequenceFromGate(beforeGate: GateOutcome["beforeGate"]): CommitSequence | null {
  if (beforeGate.phaseTree === null) return null;
  return {
    phaseTree: beforeGate.phaseTree,
    steps: beforeGate.writers
      .filter((writer) => writer.changed.length > 0)
      .map((writer) => ({ id: writer.id, tree: writer.treeAfter, written: writer.changed })),
  };
}

type WriterEntry = Extract<BeforeGateEntry, { readonly treeBefore: string }>;

const writersOf = (entries: readonly BeforeGateEntry[]): readonly WriterEntry[] =>
  entries.filter((entry): entry is WriterEntry => "treeBefore" in entry);

/**
 * The sequence a passing attempt's record asks for, or null when no writer
 * ran. Writers run last and back to back, so a writer's tree after is the next
 * writer's tree before, and the last writer's is the worktree's tree.
 */
export function sequenceFromRecord(entries: readonly BeforeGateEntry[]): CommitSequence | null {
  const writers = writersOf(entries);
  const first = writers[0];
  if (first === undefined) return null;
  return {
    phaseTree: first.treeBefore,
    steps: writers.flatMap((writer, i) =>
      writer.changed.length === 0
        ? []
        : [{ id: writer.id, tree: writers[i + 1]?.treeBefore ?? null, written: writer.changed }],
    ),
  };
}

/** Each path a passing attempt's writers wrote, with its recorded blob id (null: deleted). */
export function recordedWrites(
  entries: readonly BeforeGateEntry[],
): ReadonlyMap<string, string | null> {
  const writes = new Map<string, string | null>();
  for (const writer of writersOf(entries)) {
    if (writer.outcome !== "accepted") continue;
    for (const write of writer.written) writes.set(write.path, write.blob);
  }
  return writes;
}

/**
 * The before-gate entries of the attempt whose log is `attemptLogPath`, read
 * from its step record; none when the record is absent or refused.
 */
export function readAttemptBeforeGate(
  attemptLogPath: string,
): Effect.Effect<readonly BeforeGateEntry[], never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = stepRecordPathFor(attemptLogPath);
    if (!(yield* fs.exists(path))) return [];
    const text = yield* fs.readText(path);
    const parsed = yield* Effect.try(() => JSON.parse(text) as unknown);
    const read = readGateAttributionFile(path, parsed);
    return Result.isSuccess(read) ? read.success.beforeGate : [];
  }).pipe(Effect.orElseSucceed((): readonly BeforeGateEntry[] => []));
}

/**
 * The protected changes a commit-only resume refuses (spec §5.31): every one
 * but a change to a path a writer of the passing attempt recorded whose
 * content in the worktree is the recorded blob (a recorded deletion: no file).
 * A rename, a symbolic link or a nested repository is never admitted.
 */
export function unadmittedChanges(input: {
  readonly worktree: string;
  readonly changes: readonly ProtectedChange[];
  readonly writes: ReadonlyMap<string, string | null>;
}): Effect.Effect<readonly ProtectedChange[], GitError, Git> {
  return Effect.gen(function* () {
    const candidates = input.changes.filter(
      (change) =>
        input.writes.has(change.path) &&
        (change.kind === "edited" || change.kind === "created" || change.kind === "deleted"),
    );
    if (candidates.length === 0) return input.changes;
    const git = yield* Git;
    const tree = yield* git.worktreeTree(input.worktree);
    const blobs = yield* git.blobIds(
      input.worktree,
      tree,
      candidates.map((change) => change.path),
    );
    const admitted = new Set(
      candidates
        .filter((change) => (blobs[change.path] ?? null) === input.writes.get(change.path))
        .map((change) => change.path),
    );
    return input.changes.filter((change) => !admitted.has(change.path));
  });
}

/**
 * The paths a commit-only resume of a phase whose passing attempt ran a
 * protected writer refuses: every path where the worktree now differs from
 * the tree the attempt's last writer left (the tree it ran on, with the
 * writes it recorded). The commits are built from the recorded trees, so an
 * edit made since the pause would land in the last step commit, under the
 * writer's name, rather than in the phase commit. None when no writer ran.
 */
export function unrecordedWorktreeChanges(input: {
  readonly worktree: string;
  readonly entries: readonly BeforeGateEntry[];
}): Effect.Effect<readonly string[], GitError, Git> {
  return Effect.gen(function* () {
    const last = writersOf(input.entries).at(-1);
    if (last === undefined) return [];
    const git = yield* Git;
    const now = yield* git.worktreeTree(input.worktree);
    const changed =
      now === last.treeBefore
        ? []
        : (yield* git.changedPathsBetween(input.worktree, last.treeBefore, now)).map(
            (change) => change.path,
          );
    const written = new Map(last.written.map((write) => [write.path, write.blob]));
    const candidates = changed.filter((path) => written.has(path));
    const blobs =
      candidates.length === 0 ? {} : yield* git.blobIds(input.worktree, now, candidates);
    const differs = changed.filter(
      (path) => !written.has(path) || (blobs[path] ?? null) !== written.get(path),
    );
    // A recorded write the worktree no longer holds differs too.
    const undone = [...written.keys()].filter((path) => !changed.includes(path));
    return [...differs, ...undone].toSorted();
  });
}

/**
 * The phase's planned file changes: its files to create, then its files to
 * edit, deduplicated in plan order. Optional files are never planned changes.
 */
function plannedFileChanges(
  phase: Pick<PhaxPlanPhase, "plannedFilesToCreate" | "plannedFilesToEdit">,
): readonly string[] {
  return [...new Set([...phase.plannedFilesToCreate, ...phase.plannedFilesToEdit])];
}

/**
 * A phase that made no changes, the event then the error. One that planned
 * file changes fails the phase and the run (`PhaseMadeNoPlannedChanges`), its
 * error naming the planned files and the reset-then-resume recovery; any other
 * takes the resumable no-changes pause (`PhaseHadNoChanges`).
 */
function failNoChanges(opts: CommitPhaseOptions) {
  return Effect.gen(function* () {
    const plannedFiles = plannedFileChanges(opts.phase);
    const phaseId = opts.phase.id as PhaseId;
    const fields = {
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      run: opts.shortName as RunId,
      phase: phaseId,
      phaseId,
      worktreePath: opts.worktreePath,
      sessionId: opts.sessionId,
    };
    const planned = plannedFiles.length > 0;
    const reason = planned
      ? `phase \`${opts.phase.id}\` planned file changes and made none, because the worktree is clean after the agent finished`
      : `phase \`${opts.phase.id}\` produced no changes, because the worktree is clean after the agent finished`;
    const event: PhaxEvent = planned
      ? { ...fields, type: "PhaseMadeNoPlannedChanges", plannedFiles, reason }
      : { ...fields, type: "PhaseHadNoChanges", reason };
    yield* dispatch(event, {
      runPath: opts.runPath,
      shortName: opts.shortName,
      phaseFolderPath: opts.phaseFolderPath,
      phaseId: opts.phase.id,
    });
    const located = {
      phaseId: opts.phase.id,
      worktreePath: opts.worktreePath as string,
      runPath: opts.runPath,
    };
    return yield* Effect.fail(
      planned
        ? new PhaseMadeNoPlannedChangesError({
            ...located,
            message: [
              reason,
              `  planned: ${plannedFiles.join(", ")}`,
              `help: run \`phax reset-phase ${opts.shortName} ${opts.phase.id} --yes\`, then \`phax resume ${opts.shortName} --yes\``,
            ].join("\n"),
            plannedFiles,
          })
        : new PhaseHadNoChangesError({ ...located, message: reason }),
    );
  });
}

/** `CommitCreated` for the phase commit, then its patch as `diff.patch`; returns its changes. */
function notePhaseCommit(opts: CommitPhaseOptions, commitHash: string) {
  return Effect.gen(function* () {
    const event: PhaxEvent = {
      eventId: randomUUID(),
      occurredAt: new Date().toISOString(),
      run: opts.shortName as RunId,
      phase: opts.phase.id as PhaseId,
      type: "CommitCreated",
      hash: commitHash,
    };
    yield* dispatch(event, {
      runPath: opts.runPath,
      shortName: opts.shortName,
      phaseFolderPath: opts.phaseFolderPath,
      phaseId: opts.phase.id,
    });
    return yield* saveDiffPatch(opts.worktreePath, commitHash, opts.phaseFolderPath);
  });
}

/**
 * The phase's commits already on the worktree's branch since the phase base:
 * the phase commit (this run's `Run-Id` with this phase's `Phase-Id`), or null
 * when none is there, and the step commits that follow it.
 */
function phaseCommitsSince(
  worktree: string,
  base: string,
  runId: string,
  phaseId: string,
): Effect.Effect<
  { readonly phaseCommit: string | null; readonly steps: readonly StepCommit[] },
  GitError,
  Git
> {
  return Effect.gen(function* () {
    const git = yield* Git;
    const head = yield* git.headCommit(worktree);
    if (head === base) return { phaseCommit: null, steps: [] };
    const range = (yield* git.listCommitFiles(worktree, head, base)).map((commit) => commit.sha);
    for (const [index, sha] of range.entries()) {
      const message = yield* git.commitMessage(worktree, sha);
      if (!isPhaseCommitMessage(message, runId, phaseId)) continue;
      const steps = yield* leadingStepCommits(worktree, range.slice(index + 1), runId);
      return { phaseCommit: sha, steps };
    }
    return { phaseCommit: null, steps: [] };
  });
}

/** A tree to commit, checked to be in the object database: a recorded one may have been pruned. */
function presentTree(worktree: string, tree: string, what: string) {
  return Effect.gen(function* () {
    const git = yield* Git;
    if ((yield* git.resolveRef(worktree, `${tree}^{tree}`)) === null) {
      return yield* Effect.fail(
        new GitError({
          message: `the recorded tree \`${tree}\` of ${what} is not in the object database`,
          command: `git rev-parse --verify ${tree}^{tree}`,
        }),
      );
    }
    return tree;
  });
}

/**
 * Commit a phase whose passing attempt ran a protected writer (spec §5.28,
 * §5.32): the phase commit holding `sequence.phaseTree`, then one step commit
 * per writer of `sequence.steps`, in order, each holding the tree that writer
 * left; the last commit holds the worktree's tree as it stands. Only the
 * commits not already on the branch since `phaseBase` are made, found in git
 * by their trailers, so a commit-only resume makes the missing ones only. A
 * tree no longer in the object database fails as a GitError naming it.
 * `CommitCreated` and `diff.patch` name the phase commit, once all are made.
 */
export function commitPhaseSequence(
  opts: CommitPhaseOptions & { readonly sequence: CommitSequence; readonly phaseBase: string },
): Effect.Effect<
  CommitResult,
  | GitError
  | ShellError
  | FsError
  | SetupCommandFailedError
  | RegistryCorruptionError
  | LegacyRunRefusedError
  | PhaseHadNoChangesError
  | PhaseMadeNoPlannedChangesError,
  Git | Shell | FileSystem | SystemTelemetry
> {
  return Effect.gen(function* () {
    const git = yield* Git;
    const worktree = opts.worktreePath as string;
    const existing = yield* phaseCommitsSince(worktree, opts.phaseBase, opts.runId, opts.phase.id);
    if (existing.phaseCommit === null && (yield* git.worktreeIsClean(opts.worktreePath))) {
      return yield* failNoChanges(opts);
    }
    const worktreeTree = yield* git.worktreeTree(worktree);
    const { steps } = opts.sequence;
    const last = steps.length;
    // The tree of commit `index` (0 the phase commit, i the i-th step): the
    // worktree's tree for the last one.
    const treeAt = (index: number, tree: string | null, what: string) =>
      index === last || tree === null || tree === worktreeTree
        ? Effect.succeed(worktreeTree)
        : presentTree(worktree, tree, what);

    let phaseCommit = existing.phaseCommit;
    if (phaseCommit === null) {
      const tree = yield* treeAt(0, opts.sequence.phaseTree, `${opts.phase.id}'s phase commit`);
      phaseCommit = yield* git.commitTree(
        worktree,
        tree,
        opts.phase.commit.subject,
        buildCommitBody(opts),
      );
    }
    const made = new Set(existing.steps.map((commit) => commit.step));
    for (const [i, step] of steps.entries()) {
      if (made.has(step.id)) continue;
      const tree = yield* treeAt(i + 1, step.tree, `the before-gate step ${step.id}`);
      // `Gate-Log` names the same attempt log as the phase commit's.
      const message = stepCommitMessage({
        stepId: step.id,
        phase: opts.phase,
        runId: opts.runId,
        shortName: shortNameTrailer(opts),
        gateLog: gateLogTrailerValue(opts.runPath, opts.gateLogPath),
        written: step.written,
      });
      yield* git.commitTree(worktree, tree, message.subject, message.body);
    }

    const changes = yield* notePhaseCommit(opts, phaseCommit);
    return { committed: true as const, commitHash: phaseCommit, changes };
  });
}

/**
 * Write the phase commit's patch as `diff.patch` and return its changes: one
 * read for both, through the Git port so the worktree guard covers it.
 */
function saveDiffPatch(
  worktreePath: WorktreePath,
  commitHash: string,
  phaseFolderPath: string,
): Effect.Effect<readonly NameStatusEntry[], GitError | FsError, Git | FileSystem> {
  return Effect.gen(function* () {
    const git = yield* Git;
    const fs = yield* FileSystem;
    const { patch, changes } = yield* git.commitDiff(worktreePath as string, commitHash);
    yield* fs.writeAtomic(join(phaseFolderPath, "diff.patch"), patch);
    return changes;
  });
}

export function commitPhase(
  opts: CommitPhaseOptions,
): Effect.Effect<
  CommitResult,
  | GitError
  | ShellError
  | FsError
  | SetupCommandFailedError
  | RegistryCorruptionError
  | LegacyRunRefusedError
  | PhaseHadNoChangesError
  | PhaseMadeNoPlannedChangesError,
  Git | Shell | FileSystem | SystemTelemetry
> {
  return Effect.gen(function* () {
    const git = yield* Git;

    const isClean = yield* git.worktreeIsClean(opts.worktreePath);
    if (isClean) return yield* failNoChanges(opts);

    const body = buildCommitBody(opts);
    yield* git.commit(opts.worktreePath as string, opts.phase.commit.subject, body);

    const commitHash = yield* git.headCommit(opts.worktreePath as string);
    const changes = yield* notePhaseCommit(opts, commitHash);

    return { committed: true as const, commitHash, changes };
  });
}
