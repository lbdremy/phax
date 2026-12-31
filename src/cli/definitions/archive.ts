// `phax archive <short-name>` as the runner reads it: archive a run that is not running, with
// `--force` for an unfinished one. The answer names the run and whether it is another project's;
// its text is the `Target:` line of another project's run, then the success sentence. A refusal
// or a failure of the use case is a declared error with exit 1, its text preceded on stdout by the
// `Target:` line when the run is another project's, as it was printed before the archive began.
// A run an earlier phax started is refused with exit 2 and its sentence, before anything moves.
import { Data, Effect, Result, Layer } from "effect";
import * as Schema from "effect/Schema";
import { archive } from "../../app/archive.js";
import { resolveRunRef } from "../../app/resolveRunRef.js";
import { decodeShortName } from "../../domain/branded.js";
import {
  ArchiveBlockedByFixRunError,
  ArchiveRefusedError,
  LegacyRunRefusedError,
} from "../../domain/errors.js";
import { archivedSteps } from "../../domain/nextSteps/lifecycleSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { stepRef } from "../../domain/nextSteps/runRef.js";
import { runKey } from "../../domain/runRef.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { makeNodeLockLayer } from "../../infra/lock.js";
import { NodeShellLayer } from "../../infra/shell.js";
import { NextStep } from "../../schemas/nextStep.js";
import { noSteps, reject, withSteps } from "../commandLibrary/contract/index.js";
import {
  makeGlobalTelemetryJournalLayerOrNoop,
  makeRepoRootedFileSystemLayer,
} from "../commands/runLayers.js";
import {
  configured,
  exposeMessage,
  legacyRunErrors,
  legacyRunExits,
  legacyRunNext,
  legacyRunTexts,
  MessageFields,
  ownNext,
  problemText,
  usableHomeOf,
  ShortNameArg,
  defineHomeCommand,
} from "./shared.js";
import {
  archiveConfigRefused,
  ArchiveFailed,
  archiveFailed,
  type ArchiveRefused,
  archiveRefused,
} from "./lifecycleErrors.js";

/** The run reference was refused: the resolver's sentence. */
class ArchiveRunRefError extends Data.TaggedError("ArchiveRunRefError")<{
  readonly message: string;
}> {}

const ArchiveOutput = Schema.Struct({
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
  /** The completed fix runs archived with the run, by qualified name. */
  fixRuns: Schema.Array(Schema.String),
  next: Schema.Array(NextStep),
});

/** The states an archive's answer ends in, each with the function that builds its steps. */
const archiveAnswers = withSteps([["archived", archivedSteps]]);

const TargetedFields = Schema.Struct({
  message: Schema.String,
  qualifiedName: Schema.String,
  crossProject: Schema.Boolean,
});

/** An error's text: its sentence, after the `Target:` line of another project's run. */
function targeted(error: ArchiveRefused | ArchiveFailed, sentence: string) {
  return error.crossProject ? { out: `Target: ${error.qualifiedName}`, err: sentence } : sentence;
}

export const archiveCommand = defineHomeCommand({
  name: "archive",
  summary: "Archive a run that is not running, with --force when it is unfinished",
  help: "phax archive moves a run's worktrees under ~/.phax/archive/<namespace>.<short-name>/ and marks the run archived in the registry. Nothing is destructively deleted, so every phase's working state is preserved, and the run's stoppedReason and lastError survive archival intact.\n\nA finished run, in review_open or completed, archives by default, but its final worktree must be clean. An unfinished run, in created, failed, interrupted, rate_limited, stopped or awaiting_review, is refused unless --force is set, and the refusal names the run's current state and the flag. With --force, no cleanliness check runs. On a run in awaiting_review, --force removes its review-stop.json and moves its worktrees to the archive with their uncommitted corrections. A run that is running, locked or already archived is never archivable, whatever --force says. The same holds while a fix run targets the run and has not landed, and the refusal names that fix run. When the archive succeeds, it also archives each completed fix run of the run.\n\nIt moves worktrees on the filesystem and updates ~/.phax/runs/.",
  examples: [
    "phax archive usage-cli",
    "phax archive usage-cli --force",
    "phax archive plan-27 --force  # give up an interrupted run",
  ],
  input: {
    args: reject(Schema.Tuple([ShortNameArg])),
    flags: reject(
      Schema.Struct({
        force: Schema.optionalKey(
          Schema.Boolean.annotate({
            description:
              "Archive even if the run is unfinished or a worktree has uncommitted changes",
          }),
        ),
      }),
    ),
  },
  output: reject(ArchiveOutput),
  answers: archiveAnswers,
  run: ({ input, nextFor, say, preflight }) =>
    Effect.gen(function* () {
      const home = yield* usableHomeOf(preflight, "archive");
      const config = yield* configured(home).pipe(Effect.mapError(archiveConfigRefused));
      const resolved = resolveRunRef(input.args[0], config, config.stateRoot);
      if (Result.isFailure(resolved)) {
        return yield* Effect.fail(new ArchiveRunRefError({ message: resolved.failure.message }));
      }
      const { namespace, shortName, crossProject } = resolved.success;
      const qualifiedName = runKey(namespace, shortName);
      const decoded = decodeShortName(shortName);
      if (Result.isFailure(decoded)) {
        return yield* Effect.die(`Internal error: resolved shortName "${shortName}" is invalid.`);
      }
      const options = input.flags.force === true ? { force: true } : {};
      const target = { qualifiedName, crossProject };
      const archived = yield* archive(
        namespace,
        decoded.success,
        config.stateRoot,
        config.repoRoot,
        options,
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            makeRepoRootedFileSystemLayer(config),
            makeNodeGitLayer({ repoRoot: config.repoRoot }),
            makeNodeLockLayer(config.stateRoot),
            NodeShellLayer,
            makeGlobalTelemetryJournalLayerOrNoop(home),
          ),
        ),
        Effect.mapError((error) =>
          // A run an earlier phax started keeps its own refusal: exit 2, its sentence.
          error instanceof LegacyRunRefusedError
            ? error
            : error instanceof ArchiveRefusedError || error instanceof ArchiveBlockedByFixRunError
              ? archiveRefused(target, error)
              : archiveFailed(target, input.args[0], error),
        ),
      );
      for (const warning of archived.warnings) yield* say(`warning: ${warning}`);
      const run = stepRef({ shortName, qualifiedName, crossProject });
      const elsewhere = crossProject ? namespace : undefined;
      return {
        qualifiedName,
        crossProject,
        fixRuns: archived.fixRuns,
        next: archiveAnswers.steps({ archived: { run, elsewhere } }, nextFor),
      };
    }).pipe(Effect.mapError(exposeMessage)),
  exits: {
    ArchiveConfigError: 1,
    ArchiveRunRefError: 1,
    ArchiveRefused: 1,
    ArchiveFailed: 1,
    ...legacyRunExits,
  },
  errors: {
    ArchiveConfigError: MessageFields,
    ArchiveRunRefError: MessageFields,
    ArchiveRefused: TargetedFields,
    ArchiveFailed: TargetedFields,
    ...legacyRunErrors,
  },
  next: {
    ArchiveConfigError: ownNext,
    ArchiveRunRefError: noSteps,
    ArchiveRefused: ownNext,
    ArchiveFailed: ownNext,
    ...legacyRunNext,
  },
  texts: {
    ArchiveConfigError: problemText,
    ArchiveRunRefError: (error) => error.message,
    ArchiveRefused: (error) => targeted(error, problemText(error)),
    ArchiveFailed: (error) => targeted(error, problemText(error)),
    ...legacyRunTexts,
  },
  render: (value) => {
    const target = value.crossProject ? `Target: ${value.qualifiedName}\n` : "";
    const done =
      value.fixRuns.length === 0
        ? `Run "${value.qualifiedName}" archived successfully.`
        : `✓ archived ${value.qualifiedName} with its fix runs ${value.fixRuns.join(", ")}`;
    return `${target}${done}\n${stepList(value.next)}`;
  },
});
