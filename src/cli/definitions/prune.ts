// `phax prune [short-name...]` as the runner reads it: delete archived runs of the current
// namespace for real. Under `--json` it answers today's prune document (namespace, dryRun, runs,
// totals), its keys in today's order, for nothing to prune, a preview (`--dry-run`) and an applied
// prune; the text is a view of that document. On --dry-run and --yes the preview is said before
// anything is deleted, line by line, as it was printed. It never asks a person: with neither flag,
// a call that would delete a run is refused with exit 15 and a sentence naming both flags, nothing
// said on stdout, terminal or not and under --json alike; one whose selected runs would all be
// kept answers them as kept. Exit 3 when an applied prune kept a run; 7 for a locked run.
import { Data, Effect, Result, Layer, absurd } from "effect";
import * as Schema from "effect/Schema";
import { prune } from "../../app/prune.js";
import { confirmationOf } from "../../domain/confirmation.js";
import {
  LockConflictError,
  PruneRefusedError,
  RegistryCorruptionError,
} from "../../domain/errors.js";
import {
  keptRunsSteps,
  pruneDeletableSteps,
  prunedRunsSteps,
  pruneSelectionSteps,
} from "../../domain/nextSteps/lifecycleSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { stepRef } from "../../domain/nextSteps/runRef.js";
import {
  formatBytes,
  parsePruneSelection,
  type PruneKept,
  type PrunePlan,
} from "../../domain/prune.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { makeNodeLockLayer } from "../../infra/lock.js";
import type { FileSystem } from "../../ports/fs.js";
import type { Git } from "../../ports/git.js";
import type { Lock } from "../../ports/lock.js";
import { NextStep } from "../../schemas/nextStep.js";
import type { ResolvedConfig } from "../../schemas/phaxConfig.js";
import { makeRepoRootedFileSystemLayer } from "../commands/runLayers.js";
import { AliasAnnotationId, noSteps, reject, withSteps } from "../commandLibrary/contract/index.js";
import {
  confirmationErrors,
  confirmationExits,
  confirmationNext,
  confirmationRequired,
  confirmationTexts,
  configured,
  exposeMessage,
  MessageFields,
  ownNext,
  problemText,
  usableHomeOf,
  defineHomeCommand,
} from "./shared.js";
import {
  pruneConfigRefused,
  pruneLocked,
  pruneRefused,
  pruneSelectionRefused,
} from "./lifecycleErrors.js";

/** The layers a test swaps: the program instance gets the real ones. */
export interface PruneLayers {
  /** The layers of the services prune needs, for the repository's configuration. */
  readonly build: (config: ResolvedConfig) => Layer.Layer<FileSystem | Git | Lock>;
}

/** The real adapters, built when the command runs. */
const REAL_PRUNE_LAYERS: PruneLayers = {
  build: (config) =>
    Layer.mergeAll(
      makeRepoRootedFileSystemLayer(config),
      makeNodeGitLayer(),
      makeNodeLockLayer(config.stateRoot),
    ),
};

function firstLine(message: string): string {
  return message.split("\n", 1)[0] ?? "";
}

// ── Errors ───────────────────────────────────────────────────────────────────────

/** The registry is corrupt (exit 10). */
class PruneRegistryError extends Data.TaggedError("PruneRegistryError")<{
  readonly message: string;
}> {}

/** Anything else: the first line of the error's message. */
class PruneFailed extends Data.TaggedError("PruneFailed")<{ readonly message: string }> {}

const LinesFields = Schema.Struct({
  message: Schema.String,
  lines: Schema.Array(Schema.String),
});

// ── The answer ───────────────────────────────────────────────────────────────────

const Branches = Schema.Array(
  Schema.Struct({ branch: Schema.String, unpreservedCommits: Schema.Number }),
);

const Kept = Schema.Union([
  Schema.Struct({ reason: Schema.Literal("unpreserved-commits"), branches: Branches }),
  Schema.Struct({
    reason: Schema.Literal("branch-checked-out"),
    worktrees: Schema.Array(Schema.Struct({ branch: Schema.String, worktreePath: Schema.String })),
  }),
  Schema.Struct({
    reason: Schema.Literal("removal-failed"),
    part: Schema.String,
    message: Schema.String,
  }),
]);

/** Today's document, key for key. */
const PruneOutput = Schema.Struct({
  namespace: Schema.String,
  dryRun: Schema.Boolean,
  runs: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      runId: Schema.String,
      outcome: Schema.String,
      archiveBytes: Schema.Number,
      branchesDeleted: Schema.Array(Schema.String),
      branchesDiscarded: Branches,
      alreadyAbsent: Schema.Array(Schema.String),
      remoteBranchesKept: Schema.Array(Schema.String),
      kept: Schema.NullOr(Kept),
    }),
  ),
  totals: Schema.Struct({
    pruned: Schema.Number,
    kept: Schema.Number,
    bytesFreed: Schema.Number,
  }),
  next: Schema.Array(NextStep),
});

type PruneOutput = typeof PruneOutput.Type;

/** The states a prune's answer ends in, each with the function that builds its steps. */
const pruneAnswers = withSteps([
  ["dry-run/deletable", pruneDeletableSteps],
  ["dry-run/kept", keptRunsSteps],
  ["pruned", prunedRunsSteps],
]);

/** The runs of a preview that `prune <runs> --yes` deletes: not those that only `--force` would,
 *  since it discards their commits. */
function deletableRuns(plan: PrunePlan): readonly string[] {
  return plan.runs
    .filter((run) => run.outcome === "would-prune" && run.branchesDiscarded.length === 0)
    .map((run) =>
      stepRef({ shortName: run.shortName, qualifiedName: run.qualifiedName, crossProject: false }),
    );
}

function planDocument(plan: PrunePlan, dryRun: boolean): Omit<PruneOutput, "next"> {
  return {
    namespace: plan.namespace,
    dryRun,
    runs: plan.runs.map((run) => ({
      name: run.qualifiedName,
      runId: run.runId,
      outcome: run.outcome,
      archiveBytes: run.archiveBytes,
      branchesDeleted: run.outcome === "would-prune" ? run.branches : [],
      branchesDiscarded: run.branchesDiscarded,
      alreadyAbsent: [],
      remoteBranchesKept: run.remoteBranchesKept,
      kept: run.kept,
    })),
    totals: plan.totals,
  };
}

// ── Today's text ─────────────────────────────────────────────────────────────────

function describeUnpreserved(
  branches: ReadonlyArray<{ readonly branch: string; readonly unpreservedCommits: number }>,
): string {
  return branches
    .map((b) => `${b.branch} holds ${b.unpreservedCommits} unpreserved commit(s)`)
    .join(", ");
}

function describeKept(kept: PruneKept): string {
  switch (kept.reason) {
    case "unpreserved-commits":
      return describeUnpreserved(kept.branches);
    case "branch-checked-out":
      return kept.worktrees
        .map((w) => `${w.branch} is checked out in ${w.worktreePath}`)
        .join(", ");
    case "removal-failed":
      return `could not remove ${kept.part}: ${kept.message}`;
    default:
      return absurd(kept);
  }
}

/** The lines of the preview, printed before the confirmation. */
function previewLines(plan: PrunePlan): string[] {
  const lines = [`Prune from namespace "${plan.namespace}":`];
  const width = Math.max(...plan.runs.map((run) => run.qualifiedName.length));
  for (const run of plan.runs) {
    const head = `  ${run.qualifiedName.padEnd(width)}  ${run.outcome === "would-prune" ? "prune" : "keep "}  ${formatBytes(run.archiveBytes)}`;
    if (run.kept === null) {
      const branches = run.branches.length > 0 ? run.branches.join(", ") : "none";
      lines.push(`${head}  branches: ${branches} (${run.branches.length})`);
    } else if (run.kept.reason === "unpreserved-commits") {
      lines.push(`${head}  ${describeKept(run.kept)} (--force discards them)`);
    } else {
      lines.push(`${head}  ${describeKept(run.kept)}`);
    }
  }
  return lines;
}

/** The lines of an applied prune, from the document alone: the short name of a run is its
 *  qualified name after the namespace, and the bytes it freed are its archive's unless the
 *  folder was already absent. */
function appliedLines(value: PruneOutput): string[] {
  const lines: string[] = [];
  for (const run of value.runs) {
    if (run.kept !== null) {
      lines.push(`○ ${run.name} kept — ${describeKept(run.kept as PruneKept)}`);
      continue;
    }
    const freed = run.alreadyAbsent.includes("archive folder") ? 0 : run.archiveBytes;
    lines.push(
      `✓ ${run.name} pruned — ${formatBytes(freed)} freed, ${run.branchesDeleted.length} local branches deleted`,
    );
    if (run.branchesDiscarded.length > 0) {
      lines.push(`  discarded: ${describeUnpreserved(run.branchesDiscarded)}`);
    }
    if (run.alreadyAbsent.length > 0) {
      lines.push(`  already absent: ${run.alreadyAbsent.join(", ")}`);
    }
    if (run.remoteBranchesKept.length > 0) {
      const shortName = run.name.slice(value.namespace.length + 1);
      lines.push(
        `  ! remote branches kept: ${run.remoteBranchesKept.join(", ")} — a future run named ${shortName} will meet them at publish-pr`,
      );
    }
  }
  lines.push(
    `Pruned ${value.totals.pruned} of ${value.runs.length} runs, ${formatBytes(value.totals.bytesFreed)} freed.`,
  );
  return lines;
}

function renderPrune(value: PruneOutput): string {
  if (value.dryRun) {
    const sentence = "Dry run: nothing deleted.";
    return value.next.length === 0 ? sentence : `${sentence}\n${stepList(value.next)}`;
  }
  if (value.runs.length === 0) return "Nothing to prune: no archived run in this namespace.";
  return appliedLines(value).join("\n");
}

function makePruneCommand(layers: PruneLayers) {
  return defineHomeCommand({
    name: "prune",
    summary:
      "Delete archived runs of the current namespace for real, to free their names and disk space",
    help: "phax prune deletes each selected archived run of the current namespace for real, so that its name and disk space come back. It deletes the run's archive folder under ~/.phax/archive/<namespace>.<short-name>/, its worktree metadata in the current repository, its local branches <branch> and <branch>--phase-NN and, last, its registry entry. Before that, it keeps the run's cost ledger by copying runs/cost-ledger.json byte for byte to ~/.phax/cost-ledgers/<namespace>.<short-name>.<run-id>.json, and a failed copy keeps the run.\n\nSelect runs by short or <namespace>.<short-name> name, or with --all. Only archived runs of the current namespace can be pruned, so an unknown, non-archived or other-namespace name refuses the whole command. It never touches records on phax/records/v1, remote branches, remote-tracking refs or pull requests, and it never contacts a remote.\n\nIt writes under ~/.phax/cost-ledgers/, deletes under ~/.phax/archive/, deletes local branches and stale worktree metadata, and updates ~/.phax/registry.json.",
    topics: [
      {
        name: "kept-runs",
        text: "A run whose local branches hold commits that no other branch, tag or remote-tracking ref keeps is kept whole unless --force is set, which discards those commits. A branch checked out in a worktree keeps the run even with --force. A locked run refuses the whole command (exit 7).",
      },
      {
        name: "confirmation",
        text: "--dry-run prints the preview and deletes nothing; --yes prints the preview, then deletes. Without either, a call that would delete a run exits 15 with a sentence naming both and deletes nothing, asking nothing, on a terminal or not and under --json alike; a call whose selected runs would all be kept answers them as kept. --json prints one JSON document. Exits 0 when every selected run was pruned, 3 when at least one run was kept, 15 when a deletion was not confirmed.",
      },
    ],
    examples: ["phax prune old-idea --yes", "phax prune --all --dry-run", "phax prune --all --yes"],
    input: {
      args: reject(
        Schema.Array(
          Schema.String.annotate({
            identifier: "short-name",
            description: "Archived run short name, such as old-idea",
          }),
        ),
      ),
      flags: reject(
        Schema.Struct({
          all: Schema.optionalKey(
            Schema.Boolean.annotate({
              description: "Prune every archived run of the current namespace",
            }),
          ),
          force: Schema.optionalKey(
            Schema.Boolean.annotate({
              description:
                "Prune runs whose branches hold unpreserved commits too, discarding those commits",
            }),
          ),
          dryRun: Schema.optionalKey(
            Schema.Boolean.annotate({
              description: "Print what would be deleted, and delete nothing",
            }),
          ),
          yes: Schema.optionalKey(Schema.Boolean).annotateKey({
            description:
              "Delete the selected runs. Without --yes or --dry-run, a call that would delete exits 15",
            [AliasAnnotationId]: "y",
          }),
        }),
      ),
    },
    output: reject(PruneOutput),
    answers: pruneAnswers,
    verdicts: {
      // An applied prune that kept a run.
      3: (value) => !value.dryRun && value.runs.some((run) => run.outcome === "kept"),
    },
    run: ({ input, say, nextFor, preflight }) =>
      Effect.gen(function* () {
        const config = yield* configured(yield* usableHomeOf(preflight, "prune")).pipe(
          Effect.mapError(pruneConfigRefused),
        );
        const selection = parsePruneSelection(input.args, input.flags.all === true);
        if (Result.isFailure(selection)) {
          return yield* Effect.fail(pruneSelectionRefused(selection.failure, input.args));
        }
        const confirmation = confirmationOf({
          dryRun: input.flags.dryRun === true,
          yes: input.flags.yes === true,
        });
        const result = yield* prune({
          namespace: config.namespace,
          stateRoot: config.stateRoot,
          repoRoot: config.repoRoot,
          selection: selection.success,
          force: input.flags.force === true,
          confirmation,
          onPreview: (plan) =>
            Effect.forEach(previewLines(plan), (line) => say(line), { discard: true }),
        }).pipe(
          Effect.provide(layers.build(config)),
          Effect.mapError((error) => {
            if (error instanceof PruneRefusedError) return pruneRefused(error.refusals);
            if (error instanceof LockConflictError) return pruneLocked(error);
            const failed = `✗ prune failed: ${firstLine(error instanceof Error ? error.message : String(error))}`;
            return error instanceof RegistryCorruptionError
              ? new PruneRegistryError({ message: failed })
              : new PruneFailed({ message: failed });
          }),
        );
        switch (result.kind) {
          case "confirmation-required": {
            const names = result.plan.runs
              .filter((run) => run.outcome === "would-prune")
              .map((run) => run.qualifiedName)
              .join(", ");
            return yield* Effect.fail(confirmationRequired("prune", `delete ${names}`));
          }
          case "nothing-to-prune":
            return {
              namespace: config.namespace,
              dryRun: false,
              runs: [],
              totals: { pruned: 0, kept: 0, bytesFreed: 0 },
              next: [],
            } satisfies PruneOutput;
          case "previewed": {
            const deletable = deletableRuns(result.plan);
            return {
              ...planDocument(result.plan, true),
              next: pruneAnswers.steps(
                deletable.length === 0
                  ? { "dry-run/kept": true }
                  : { "dry-run/deletable": deletable },
                nextFor,
              ),
            } satisfies PruneOutput;
          }
          case "applied":
            return {
              namespace: result.plan.namespace,
              dryRun: false,
              runs: result.report.runs.map((run) => ({
                name: run.qualifiedName,
                runId: run.runId,
                outcome: run.outcome,
                archiveBytes: run.archiveBytes,
                branchesDeleted: run.branchesDeleted,
                branchesDiscarded: run.branchesDiscarded,
                alreadyAbsent: run.alreadyAbsent,
                remoteBranchesKept: run.remoteBranchesKept,
                kept: run.kept,
              })),
              totals: result.report.totals,
              next: pruneAnswers.steps({ pruned: true }, nextFor),
            } satisfies PruneOutput;
          default:
            return absurd<never>(result);
        }
      }).pipe(Effect.mapError(exposeMessage)),
    exits: {
      PruneConfigError: 1,
      PruneSelectionError: 1,
      PruneRefused: 1,
      PruneLocked: 7,
      PruneRegistryError: 10,
      PruneFailed: 1,
      ...confirmationExits,
    },
    errors: {
      PruneConfigError: MessageFields,
      PruneSelectionError: MessageFields,
      PruneRefused: LinesFields,
      PruneLocked: LinesFields,
      PruneRegistryError: MessageFields,
      PruneFailed: MessageFields,
      ...confirmationErrors,
    },
    next: {
      PruneConfigError: ownNext,
      PruneSelectionError: (_error, input) =>
        pruneSelectionSteps({
          names: input.args,
          delete: input.flags.yes === true && input.flags.dryRun !== true,
        }),
      PruneRefused: ownNext,
      PruneLocked: ownNext,
      PruneRegistryError: noSteps,
      PruneFailed: noSteps,
      ...confirmationNext,
    },
    texts: {
      PruneConfigError: problemText,
      PruneSelectionError: problemText,
      PruneRefused: problemText,
      PruneLocked: problemText,
      PruneRegistryError: (error) => error.message,
      PruneFailed: (error) => error.message,
      ...confirmationTexts,
    },
    render: renderPrune,
  });
}

export const pruneCommand = makePruneCommand(REAL_PRUNE_LAYERS);
