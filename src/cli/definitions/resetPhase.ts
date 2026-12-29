// `phax reset-phase <short-name> [phase-id]` as the runner reads it. With --dry-run it previews
// what the reset would discard and takes no lock; with --yes (or -y) it archives the phase folder
// and removes its worktree and branch under the run lock. With neither, once the preview found
// the phase to reset, the call is refused with exit 15 and a sentence naming both flags, nothing
// on stdout: it never waits on a person, so it declares no `prompts`. The answer names the run,
// whether it is another project's, and the preview or the reset; its text is the `Target:` line
// of another project's run, then today's lines. A failure is a declared error with today's
// sentence: 7 for a held lock (its fields the run's short name and the holder's pid), 15 for an
// unconfirmed call, 2 for a run an earlier phax started (refused before the preview, so before
// the 15), 1 otherwise, its `Target:` line first on stdout when the run is another project's.
import { Data, Effect, Result, Layer } from "effect";
import * as Schema from "effect/Schema";
import { resolveRunRef } from "../../app/resolveRunRef.js";
import { previewResetPhase, resetPhase } from "../../app/resetPhase.js";
import { decodeShortName } from "../../domain/branded.js";
import { confirmationOf } from "../../domain/confirmation.js";
import {
  LegacyRunRefusedError,
  LockConflictError as DomainLockConflictError,
  problemTextOf,
} from "../../domain/errors.js";
import type { UsableHome } from "../../app/phaxHome.js";
import { runKey } from "../../domain/runRef.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { makeNodeLockLayer } from "../../infra/lock.js";
import { NodeShellLayer } from "../../infra/shell.js";
import type { FileSystem } from "../../ports/fs.js";
import type { Git } from "../../ports/git.js";
import type { Lock } from "../../ports/lock.js";
import type { Shell } from "../../ports/shell.js";
import type { SystemTelemetry } from "../../ports/systemTelemetry.js";
import { phaseResetSteps, resetPreviewSteps } from "../../domain/nextSteps/lifecycleSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { stepRef } from "../../domain/nextSteps/runRef.js";
import { NextStep } from "../../schemas/nextStep.js";
import type { ResolvedConfig } from "../../schemas/phaxConfig.js";
import { AliasAnnotationId, noSteps, reject, withSteps } from "../commandLibrary/contract/index.js";
import {
  makeGlobalTelemetryJournalLayerOrNoop,
  makeRepoRootedFileSystemLayer,
} from "../commands/runLayers.js";
import { resetConfigRefused, resetFailed, ResetPhaseFailedError } from "./resetPhaseErrors.js";
import {
  confirmationErrors,
  confirmationExits,
  confirmationNext,
  confirmationRequired,
  confirmationTexts,
  configured,
  exposeMessage,
  legacyRunErrors,
  legacyRunExits,
  legacyRunNext,
  legacyRunTexts,
  MessageFields,
  problemText,
  usableHomeOf,
  ShortNameArg,
  defineHomeCommand,
} from "./shared.js";

/** The layers a test swaps: the program instance gets the real ones. */
export interface ResetPhaseLayers {
  /** The services the preview and the reset read and write, for the repository's configuration. */
  readonly build?: (
    config: ResolvedConfig,
    home: UsableHome,
  ) => Layer.Layer<FileSystem | Git | Shell | SystemTelemetry>;
  /** The run lock the reset takes. */
  readonly lock?: (config: ResolvedConfig) => Layer.Layer<Lock>;
}

function realLayer(
  config: ResolvedConfig,
  home: UsableHome,
): Layer.Layer<FileSystem | Git | Shell | SystemTelemetry> {
  return Layer.mergeAll(
    makeRepoRootedFileSystemLayer(config),
    makeNodeGitLayer({ repoRoot: config.repoRoot }),
    NodeShellLayer,
    makeGlobalTelemetryJournalLayerOrNoop(home),
  );
}

/** The run reference was refused: the resolver's sentence. */
class ResetPhaseRunRefError extends Data.TaggedError("ResetPhaseRunRefError")<{
  readonly message: string;
}> {}

/** The steps the refusal was built with. */
const ownNext = (error: { readonly next: ReadonlyArray<NextStep> }): ReadonlyArray<NextStep> =>
  error.next;

/** Another process holds the run's lock: its short name and the holder's pid. */
class LockConflictError extends Data.TaggedError("LockConflictError")<{
  readonly message: string;
  readonly run: string;
  readonly pid: number;
  readonly qualifiedName: string;
  readonly crossProject: boolean;
}> {}

const ChangedPath = Schema.Struct({
  status: Schema.Literals(["A", "M", "D", "T"]),
  path: Schema.String,
});

const ResetPhaseOutcome = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("preview"),
    /** The phase id the call named, or null for the stuck phase. */
    requestedPhaseId: Schema.NullOr(Schema.String),
    phaseId: Schema.String,
    atStop: Schema.Boolean,
    phaseCommit: Schema.NullOr(Schema.String),
    /** The phase commit's subject, or null when it is not read. */
    phaseCommitSubject: Schema.NullOr(Schema.String),
    /** The step commits after the phase commit, oldest first, which the reset discards with it. */
    stepCommits: Schema.Array(
      Schema.Struct({ commit: Schema.String, step: Schema.String, subject: Schema.String }),
    ),
    corrections: Schema.Array(ChangedPath),
    personHandoff: Schema.NullOr(Schema.String),
    worktree: Schema.NullOr(Schema.String),
    next: Schema.Array(NextStep),
  }),
  Schema.Struct({
    kind: Schema.Literal("reset"),
    phaseId: Schema.String,
    archivedPath: Schema.NullOr(Schema.String),
    worktreeRemoved: Schema.Boolean,
    branchDeleted: Schema.Boolean,
    wasStopped: Schema.Boolean,
    next: Schema.Array(NextStep),
  }),
]);

/** The states a reset's answer ends in, each with the function that builds its steps. */
const resetPhaseAnswers = withSteps([
  ["preview", resetPreviewSteps],
  ["reset", phaseResetSteps],
]);

const ResetPhaseOutput = Schema.Struct({
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
  outcome: ResetPhaseOutcome,
});

type ResetPhaseOutput = typeof ResetPhaseOutput.Type;

const TargetedFields = Schema.Struct({
  message: Schema.String,
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
});

/** An error's text: its sentence, after the `Target:` line of another project's run. */
function targeted(error: {
  readonly qualifiedName: string;
  readonly crossProject: boolean;
  readonly message: string;
}) {
  const text = problemTextOf(error);
  return error.crossProject ? { out: `Target: ${error.qualifiedName}`, err: text } : text;
}

/** Today's lines: the `Target:` line of another project's run, then the preview's or the reset's. */
function renderResetPhase(value: ResetPhaseOutput): string {
  const q = value.qualifiedName;
  const lines: string[] = value.crossProject ? [`Target: ${q}`] : [];
  const outcome = value.outcome;
  if (outcome.kind === "preview") {
    const phaseHint = outcome.requestedPhaseId !== null ? ` \`${outcome.requestedPhaseId}\`` : "";
    lines.push(
      `Would reset phase${phaseHint} of run \`${q}\`, ` +
        `which archives the phase folder and removes its worktree and branch.`,
    );
    if (outcome.atStop && outcome.phaseCommit !== null && outcome.stepCommits.length > 0) {
      // The phase commit and each step commit after it, by short hash and subject.
      lines.push(`This discards the commit of \`${outcome.phaseId}\` and its step commits:`);
      lines.push(
        `  ${outcome.phaseCommit.slice(0, 7)} ${outcome.phaseCommitSubject ?? "(subject not read)"}`,
      );
      for (const step of outcome.stepCommits) {
        lines.push(`  ${step.commit.slice(0, 7)} ${step.subject}`);
      }
      lines.push(
        `and ${outcome.corrections.length} uncommitted review corrections in ${outcome.worktree ?? "its worktree"}:`,
      );
    } else if (outcome.atStop && outcome.phaseCommit !== null) {
      lines.push(
        `This discards the commit ${outcome.phaseCommit.slice(0, 7)} of \`${outcome.phaseId}\` and ${outcome.corrections.length} uncommitted review corrections in ${outcome.worktree ?? "its worktree"}:`,
      );
    }
    if (outcome.atStop && outcome.phaseCommit !== null) {
      for (const change of outcome.corrections) lines.push(`  ${change.status} ${change.path}`);
      if (outcome.personHandoff !== null) {
        lines.push(`The reset also discards your handoff file: ${outcome.personHandoff}`);
      }
      lines.push(
        `Once it is reset, a resume runs \`${outcome.phaseId}\` again from its start and holds it again.`,
      );
    } else if (outcome.atStop) {
      lines.push(
        outcome.corrections.length === 0
          ? `\`${outcome.phaseId}\` is the stopped phase, and its worktree holds no uncommitted correction.`
          : `\`${outcome.phaseId}\` is the stopped phase, and its worktree holds ${outcome.corrections.length} uncommitted correction(s) that the reset discards:`,
      );
      for (const change of outcome.corrections) lines.push(`  ${change.status} ${change.path}`);
      if (outcome.personHandoff !== null) {
        lines.push(`The reset also discards your handoff file: ${outcome.personHandoff}`);
      }
      lines.push("Once it is reset, a resume sets the phase up again and stops there.");
    }
    return [...lines, stepList(outcome.next)].join("\n");
  }
  lines.push(`Phase \`${outcome.phaseId}\` of run \`${q}\` has been reset.`);
  if (outcome.archivedPath !== null) lines.push(`  Artifacts archived to: ${outcome.archivedPath}`);
  if (outcome.worktreeRemoved) lines.push(`  Worktree removed.`);
  if (outcome.branchDeleted) lines.push(`  Branch deleted.`);
  lines.push(
    outcome.wasStopped
      ? "The run is now resumable: a resume sets the phase up again and stops there."
      : "The run is now resumable.",
  );
  return [...lines, stepList(outcome.next)].join("\n");
}

const RESET_PHASE_HELP =
  "phax reset-phase archives the folder of a stuck or failed phase and removes its worktree and branch. The run then becomes resumable, so phax resume starts the phase over. It also takes a skipped phase, one that made no changes and was skipped on resume: the phase goes back to pending, and phax resume runs it. It refuses a skipped phase while a later phase has started, names that phase and its state, and gives the reset of that phase as the first step. --dry-run previews what the reset would discard and exits 0 without changing anything, and --yes resets. Without either flag, a call that would reset asks nothing, on a terminal or not, and exits 15 with a sentence that names both.";

const RESET_PHASE_TOPICS = [
  {
    name: "review-stop",
    text: "A run in awaiting_review (stopped at a declared interactive phase or a held one) can reset only the stopped phase: the preview lists the uncommitted corrections in its worktree and the person's .phax-context/correction-handoff.md when it exists, the reset discards review-stop.json, and phax resume then runs the phase again from the start, first turn included. At a held stop the preview names the phase commit it discards, and the phase is held again when it commits. A phase of an acceptance pair whose closed stop ran the authored step is not reset once the pair's passing phase has started, like the acceptance phase itself: the passing phase judges the pair's latest authored commit. An earlier phase is committed work the stop sits on, and a later one has not started, so both are refused.",
  },
  {
    name: "lock",
    text: "The reset takes the run lock: while a run, a resume or an enter-phase --new-session turn holds it, the reset is refused with exit 7 and nothing changes.",
  },
];

export function makeResetPhaseCommand(layers: ResetPhaseLayers = {}) {
  const build = layers.build ?? realLayer;
  const lock = layers.lock ?? ((config: ResolvedConfig) => makeNodeLockLayer(config.stateRoot));
  return defineHomeCommand({
    name: "reset-phase",
    summary: "Reset a stuck or failed phase so phax resume re-runs it from scratch",
    help: RESET_PHASE_HELP,
    topics: RESET_PHASE_TOPICS,
    examples: [
      "phax reset-phase usage-cli phase-02 --dry-run",
      "phax reset-phase usage-cli phase-02 --yes",
    ],
    input: {
      args: reject(
        Schema.Tuple([
          ShortNameArg,
          Schema.optionalKey(
            Schema.String.annotate({
              identifier: "phase-id",
              description: "Reset this phase, such as phase-02, instead of the stuck phase",
            }),
          ),
        ]),
      ),
      flags: reject(
        Schema.Struct({
          dryRun: Schema.optionalKey(Schema.Boolean).annotateKey({
            description: "Print what the reset would discard, and change nothing",
          }),
          yes: Schema.optionalKey(Schema.Boolean).annotateKey({
            description:
              "Reset the phase and remove its worktree and branch. Without --yes or --dry-run, a call that would reset exits 15",
            [AliasAnnotationId]: "y",
          }),
        }),
      ),
    },
    output: reject(ResetPhaseOutput),
    answers: resetPhaseAnswers,
    run: ({ input, nextFor, preflight }) =>
      Effect.gen(function* () {
        const [shortNameArg, phaseIdArg] = input.args;
        const home = yield* usableHomeOf(preflight, "reset-phase");
        const config = yield* configured(home).pipe(Effect.mapError(resetConfigRefused));
        const resolved = resolveRunRef(shortNameArg, config, config.stateRoot);
        if (Result.isFailure(resolved)) {
          return yield* Effect.fail(
            new ResetPhaseRunRefError({ message: resolved.failure.message }),
          );
        }
        const { namespace, shortName: shortNameStr, crossProject } = resolved.success;
        const qualifiedName = runKey(namespace, shortNameStr);
        const runRef = stepRef({ shortName: shortNameStr, qualifiedName, crossProject });
        // Safe: resolveRunRef already validated the shortName via parseRunRef.
        const decoded = decodeShortName(shortNameStr);
        if (Result.isFailure(decoded)) {
          return yield* Effect.fail(
            new ResetPhaseFailedError({
              message: `internal error: the resolved short name \`${shortNameStr}\` does not decode`,
              qualifiedName,
              crossProject,
              next: [],
            }),
          );
        }
        const shortName = decoded.success;
        const options = {
          namespace,
          shortName,
          phaseId: phaseIdArg,
          stateRoot: config.stateRoot,
          repoRoot: config.repoRoot,
        };
        // A run an earlier phax started keeps its own refusal: exit 2, its sentence.
        const failed = (error: unknown) =>
          error instanceof LegacyRunRefusedError
            ? error
            : error instanceof DomainLockConflictError
              ? new LockConflictError({
                  message: `phax reset-phase failed: ${error.message}`,
                  run: shortNameStr,
                  pid: error.lockingPid,
                  qualifiedName,
                  crossProject,
                })
              : resetFailed(error, { qualifiedName, crossProject }, shortNameArg);

        const confirmation = confirmationOf({
          dryRun: input.flags.dryRun === true,
          yes: input.flags.yes === true,
        });
        if (confirmation !== "yes") {
          // The preview finds the phase and refuses what cannot be reset (exit 1) before an
          // unconfirmed call is refused: nothing on stdout, not even the `Target:` line.
          const preview = yield* previewResetPhase(options).pipe(
            Effect.provide(build(config, home)),
            Effect.mapError((error) =>
              error instanceof LegacyRunRefusedError
                ? error
                : resetFailed(error, { qualifiedName, crossProject }, shortNameArg),
            ),
          );
          if (confirmation === "required") {
            return yield* Effect.fail(
              confirmationRequired(
                "reset-phase",
                `reset phase "${preview.phaseId}" of run "${qualifiedName}"`,
              ),
            );
          }
          const answer: ResetPhaseOutput = {
            qualifiedName,
            crossProject,
            outcome: {
              kind: "preview",
              requestedPhaseId: phaseIdArg ?? null,
              phaseId: preview.phaseId,
              atStop: preview.atStop,
              phaseCommit: preview.phaseCommit,
              phaseCommitSubject: preview.phaseCommitSubject,
              stepCommits: preview.stepCommits.map((step) => ({
                commit: step.sha,
                step: step.step,
                subject: step.subject,
              })),
              corrections: preview.corrections.map((change) => ({
                status: change.status,
                path: change.path,
              })),
              personHandoff: preview.personHandoff,
              worktree: preview.worktree,
              next: resetPhaseAnswers.steps(
                { preview: { run: runRef, phaseId: preview.phaseId } },
                nextFor,
              ),
            },
          };
          return answer;
        }

        const reset = yield* resetPhase(options).pipe(
          Effect.provide(Layer.merge(build(config, home), lock(config))),
          Effect.mapError(failed),
        );
        const answer: ResetPhaseOutput = {
          qualifiedName,
          crossProject,
          outcome: {
            kind: "reset",
            phaseId: reset.phaseId,
            archivedPath: reset.archivedPath ?? null,
            worktreeRemoved: reset.worktreeRemoved,
            branchDeleted: reset.branchDeleted,
            wasStopped: reset.wasStopped,
            next: resetPhaseAnswers.steps({ reset: runRef }, nextFor),
          },
        };
        return answer;
      }).pipe(
        // A held lock's fields are the run, the holder's pid and the target, never its sentence.
        Effect.mapError((error) =>
          error instanceof LockConflictError ? error : exposeMessage(error),
        ),
      ),
    exits: {
      ResetPhaseConfigError: 1,
      ResetPhaseRunRefError: 1,
      ResetPhaseFailedError: 1,
      LockConflictError: 7,
      ...confirmationExits,
      ...legacyRunExits,
    },
    errors: {
      ...confirmationErrors,
      ...legacyRunErrors,
      ResetPhaseConfigError: MessageFields,
      ResetPhaseRunRefError: MessageFields,
      ResetPhaseFailedError: TargetedFields,
      LockConflictError: Schema.Struct({
        run: Schema.String,
        pid: Schema.Number,
        qualifiedName: Schema.String,
        crossProject: Schema.Boolean,
      }),
    },
    next: {
      ResetPhaseConfigError: ownNext,
      ResetPhaseRunRefError: noSteps,
      ResetPhaseFailedError: ownNext,
      LockConflictError: noSteps,
      ...confirmationNext,
      ...legacyRunNext,
    },
    texts: {
      ResetPhaseConfigError: problemText,
      ResetPhaseRunRefError: (error) => error.message,
      ResetPhaseFailedError: (error) => targeted(error),
      LockConflictError: (error) => targeted(error),
      ...confirmationTexts,
      ...legacyRunTexts,
    },
    render: renderResetPhase,
  });
}

export const resetPhaseCommand = makeResetPhaseCommand();
