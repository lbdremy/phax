/**
 * The prune use case: delete archived runs of the current namespace for real.
 *
 * Prune does not go through `dispatch` or the RunState machine. An archived
 * run is already in its last state; prune deletes it rather than
 * transitioning it, after re-checking `state: archived` from the registry.
 *
 * Before anything is deleted, the whole command is refused when a named run is
 * unknown, not archived or in another namespace (PruneRefusedError), or when a
 * selected run holds an active lock (LockConflictError). The git facts are
 * gathered once and each run is planned (prune, or keep). A named run brings its archived fix runs
 * (those whose run-status.json names it as `fix.root`) into the selection.
 *
 * Prune never asks a person. A call with neither --yes nor --dry-run
 * (`required`) whose plan would prune a run answers `confirmation-required`
 * before anything is deleted; one whose selected runs would all be kept answers
 * them as kept, built from the plan without the apply step. Only a `dry-run` or
 * `yes` call hands the plan to `onPreview`, and only a `yes` call applies it.
 *
 * Before deleting anything of a run, prune keeps its cost ledger: an archived
 * `runs/cost-ledger.json` is copied byte for byte to
 * `<stateRoot>/cost-ledgers/<namespace>.<short-name>.<run-id>.json`, and a
 * failed copy keeps the run (part `cost ledger`).
 *
 * Deletion order per run: the archive folder, then the worktree metadata, then
 * the local branches (`git branch -D`), and the registry entry last — so the
 * name stays held until every other part is gone. An absent part counts as
 * removed. The first part that cannot be removed stops that run, which is kept
 * with reason `removal-failed`; the next run proceeds. A re-run finishes it.
 *
 * Prune keeps the cost ledgers it copied, and never touches remote refs, tags,
 * `phax/records/v1` or any branch outside the selected runs' expected
 * branches, and never contacts a remote.
 */
import { Data, Effect, Result } from "effect";
import { join } from "node:path";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import { Lock } from "../ports/lock.js";
import type { BranchName, WorktreePath } from "../domain/branded.js";
import type { Confirmation } from "../domain/confirmation.js";
import {
  LockConflictError,
  PruneRefusedError,
  type RegistryCorruptionError,
} from "../domain/errors.js";
import {
  decideRun,
  describePruneRefusal,
  expectedRunBranches,
  isUnderRoot,
  keptRunReport,
  makePrunePlan,
  pruneTotals,
  remoteTrackingRefsFor,
  runOwnedWorktreeRoots,
  selectPruneRuns,
  type PrunePart,
  type PrunePlan,
  type PrunePlannedRun,
  type PruneResult,
  type PruneRunReport,
  type PruneSelection,
  type UnpreservedBranch,
} from "../domain/prune.js";
import { runKey } from "../domain/runRef.js";
import { COST_LEDGER_FILE } from "./costLedger.js";
import { fixRunsOf, readRegistry, removeRun } from "./registry.js";

/** Where prune keeps a pruned run's cost ledger, under the state root. */
export const COST_LEDGERS_DIR = "cost-ledgers";

export type { PruneResult } from "../domain/prune.js";

export interface PruneInput {
  readonly namespace: string;
  readonly stateRoot: string;
  readonly repoRoot: string;
  readonly selection: PruneSelection;
  readonly force: boolean;
  /** `dry-run` previews, `yes` previews then applies, `required` previews nothing (see above). */
  readonly confirmation: Confirmation;
  /** Called once with the plan, before any deletion, on a `dry-run` or `yes` call only. */
  readonly onPreview: (plan: PrunePlan) => Effect.Effect<void>;
}

const HEADS = "refs/heads/";

function shortHeads(refs: readonly string[]): readonly string[] {
  return refs.filter((ref) => ref.startsWith(HEADS)).map((ref) => ref.slice(HEADS.length));
}

function firstLine(message: string): string {
  return message.split("\n", 1)[0] ?? "";
}

/** A removal step that failed, carrying the part it addressed. Internal to the apply loop. */
class RemovalFailed extends Data.TaggedError("RemovalFailed")<{
  part: PrunePart;
  message: string;
}> {}

function removing<A, R>(
  part: PrunePart,
  effect: Effect.Effect<A, FsError | GitError | RegistryCorruptionError, R>,
): Effect.Effect<A, RemovalFailed, R> {
  return Effect.mapError(
    effect,
    (error) => new RemovalFailed({ part, message: firstLine(error.message) }),
  );
}

export function prune(
  input: PruneInput,
): Effect.Effect<
  PruneResult,
  PruneRefusedError | LockConflictError | FsError | GitError | RegistryCorruptionError,
  FileSystem | Git | Lock
> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const git = yield* Git;
    const lock = yield* Lock;
    const { namespace, stateRoot, repoRoot } = input;

    // 1. Select, then refuse the whole command before deleting anything.
    const registry = yield* readRegistry(stateRoot);
    const selected = selectPruneRuns(registry.runs, namespace, input.selection);
    if (Result.isFailure(selected)) {
      return yield* Effect.fail(
        new PruneRefusedError({
          message: selected.failure.map(describePruneRefusal).join("\n"),
          refusals: selected.failure,
        }),
      );
    }
    // A named run takes its archived fix runs with it, in the same preview and confirmation.
    const entries = [...selected.success];
    if (input.selection.kind === "names") {
      for (const root of selected.success) {
        for (const { entry } of yield* fixRunsOf(stateRoot, namespace, root.shortName)) {
          const listed = entries.some(({ shortName }) => shortName === entry.shortName);
          if (entry.state === "archived" && !listed) entries.push(entry);
        }
      }
    }
    if (entries.length === 0) return { kind: "nothing-to-prune" } as const;

    const locked: { key: string; shortName: string; pid: number }[] = [];
    for (const entry of entries) {
      const key = runKey(entry.namespace, entry.shortName);
      const status = yield* lock.status(key);
      if (status.kind === "active") {
        locked.push({ key, shortName: entry.shortName, pid: status.pid });
      }
    }
    const [firstLocked] = locked;
    if (firstLocked !== undefined) {
      return yield* Effect.fail(
        new LockConflictError({
          message: locked
            .map(
              (l) =>
                `Run "${l.key}" is locked by pid ${l.pid}; release the lock first: phax unlock ${l.shortName}`,
            )
            .join("\n"),
          shortName: firstLocked.key,
          lockPath: join(stateRoot, "locks", `${firstLocked.key}.lock`),
          lockingPid: firstLocked.pid,
          lockedRuns: locked,
        }),
      );
    }

    // 2. Gather the facts once and plan every run.
    const localBranches = shortHeads(yield* git.listRefs(repoRoot, HEADS));
    const localSet = new Set(localBranches);
    const remoteRefs = yield* git.listRefs(repoRoot, "refs/remotes/");
    const worktrees = yield* git.listWorktrees(repoRoot);

    const gathered: {
      entry: (typeof entries)[number];
      archivePath: string;
      archiveBytes: number;
      expected: readonly BranchName[];
      present: readonly BranchName[];
    }[] = [];
    for (const entry of entries) {
      const archivePath =
        entry.archivePath ?? join(stateRoot, "archive", runKey(entry.namespace, entry.shortName));
      const archiveBytes = yield* fs.apparentSize(archivePath);
      const expected = expectedRunBranches(entry, localBranches);
      const present = expected.filter((branch) => localSet.has(branch));
      gathered.push({ entry, archivePath, archiveBytes, expected, present });
    }
    // Neither a run's own branches nor another selected run's preserve its commits.
    const deleting = Array.from(new Set(gathered.flatMap((run) => run.present)));

    const planned: PrunePlannedRun[] = [];
    for (const run of gathered) {
      const unpreserved: UnpreservedBranch[] = [];
      for (const branch of run.present) {
        const unpreservedCommits = yield* git.countUnpreservedCommits(repoRoot, branch, deleting);
        unpreserved.push({ branch, unpreservedCommits });
      }
      planned.push(
        decideRun(
          {
            entry: run.entry,
            archivePath: run.archivePath,
            archiveBytes: run.archiveBytes,
            expectedBranches: run.expected,
            presentBranches: run.present,
            unpreserved,
            worktrees,
            ownedWorktreeRoots: runOwnedWorktreeRoots(
              stateRoot,
              run.entry.namespace,
              run.entry.shortName,
              run.archivePath,
            ),
            remoteBranchesKept: remoteTrackingRefsFor(run.expected, remoteRefs),
          },
          input.force,
        ),
      );
    }
    const plan = makePrunePlan(namespace, planned);

    // 3. Confirm: an unconfirmed call that would delete a run is refused; one that would delete
    //    nothing answers every run kept, without the apply step.
    if (input.confirmation === "required") {
      if (plan.totals.pruned > 0) return { kind: "confirmation-required", plan } as const;
      const kept = plan.runs.map(keptRunReport);
      return {
        kind: "applied",
        plan,
        report: { runs: kept, totals: pruneTotals(kept) },
      } as const;
    }
    yield* input.onPreview(plan);
    if (input.confirmation === "dry-run") return { kind: "previewed", plan } as const;

    // 4. Apply, run by run, in plan order.
    const reports: PruneRunReport[] = [];
    for (const run of plan.runs) {
      const base = {
        qualifiedName: run.qualifiedName,
        shortName: run.shortName,
        runId: run.runId,
        archiveBytes: run.archiveBytes,
        remoteBranchesKept: run.remoteBranchesKept,
      };
      if (run.outcome === "would-keep") {
        reports.push(keptRunReport(run));
        continue;
      }

      const alreadyAbsent: PrunePart[] = [];
      const branchesDeleted: BranchName[] = [];
      let bytesFreed = 0;
      const applied = yield* Effect.gen(function* () {
        // Before anything is deleted, keep the run's cost ledger, byte for byte.
        const ledgerPath = join(run.archivePath, "runs", COST_LEDGER_FILE);
        if (yield* removing("cost ledger", fs.exists(ledgerPath))) {
          const ledger = yield* removing("cost ledger", fs.readText(ledgerPath));
          const keptDir = join(stateRoot, COST_LEDGERS_DIR);
          yield* removing("cost ledger", fs.mkdirp(keptDir));
          yield* removing(
            "cost ledger",
            fs.writeAtomic(join(keptDir, `${run.qualifiedName}.${run.runId}.json`), ledger),
          );
        }

        // (a) The archive folder.
        const folderExists = yield* removing("archive folder", fs.exists(run.archivePath));
        if (folderExists) {
          yield* removing("archive folder", fs.remove(run.archivePath));
          bytesFreed = run.archiveBytes;
        } else {
          alreadyAbsent.push("archive folder");
        }

        // (b) The worktree metadata.
        const isOwned = (path: string) => run.ownedWorktreeRoots.some((r) => isUnderRoot(path, r));
        const before = yield* removing("worktree metadata", git.listWorktrees(repoRoot));
        if (!before.some((worktree) => isOwned(worktree.path))) {
          alreadyAbsent.push("worktree metadata");
        } else {
          yield* removing("worktree metadata", git.pruneWorktrees(repoRoot));
          const after = yield* removing("worktree metadata", git.listWorktrees(repoRoot));
          for (const worktree of after.filter((w) => isOwned(w.path))) {
            yield* removing(
              "worktree metadata",
              git.removeWorktree(worktree.path as WorktreePath, true, repoRoot),
            );
          }
        }

        // (c) The local branches.
        const heads = new Set(
          shortHeads(yield* removing("local branches", git.listRefs(repoRoot, HEADS))),
        );
        for (const branch of run.expectedBranches) {
          if (!heads.has(branch)) {
            alreadyAbsent.push(`branch ${branch}`);
            continue;
          }
          yield* removing(`branch ${branch}`, git.deleteBranch(branch, true, repoRoot));
          branchesDeleted.push(branch);
        }

        // (d) The registry entry, last.
        yield* removing("registry entry", removeRun(stateRoot, namespace, run.shortName));
      }).pipe(
        Effect.as(null),
        Effect.catchTag("RemovalFailed", (failure) => Effect.succeed(failure)),
      );

      reports.push({
        ...base,
        outcome: applied === null ? "pruned" : "kept",
        bytesFreed,
        branchesDeleted,
        branchesDiscarded: run.branchesDiscarded.filter((b) => branchesDeleted.includes(b.branch)),
        alreadyAbsent,
        kept:
          applied === null
            ? null
            : { reason: "removal-failed", part: applied.part, message: applied.message },
      });
    }

    return {
      kind: "applied",
      plan,
      report: { runs: reports, totals: pruneTotals(reports) },
    } as const;
  });
}
