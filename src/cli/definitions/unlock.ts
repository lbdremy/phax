// `phax unlock <short-name>` as the runner reads it: remove a run's lock when its holder is gone
// or its pid went to another process, or whatever its state with `--force`. The answer names the
// run and what was removed (`stale`: the holder's process is gone or its pid was reused, `forced`,
// or `none`: there was no lock); the text is a view of that answer. A lock held by a live process is a declared error, as is a
// configuration that does not load.
import { Data, Effect, Result, absurd } from "effect";
import * as Schema from "effect/Schema";
import { resolveRunRef } from "../../app/resolveRunRef.js";
import { lockRemovedSteps, noLockSteps } from "../../domain/nextSteps/lifecycleSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { stepRef } from "../../domain/nextSteps/runRef.js";
import { runKey } from "../../domain/runRef.js";
import { makeNodeLockLayer } from "../../infra/lock.js";
import { Lock } from "../../ports/lock.js";
import { NextStep } from "../../schemas/nextStep.js";
import { noSteps, reject, withSteps } from "../commandLibrary/contract/index.js";
import {
  configured,
  exposeMessage,
  MessageFields,
  ownNext,
  problemText,
  usableHomeOf,
  ShortNameArg,
  defineHomeCommand,
} from "./shared.js";
import { unlockConfigRefused } from "./lifecycleErrors.js";

/** The run reference was refused: the resolver's sentence. */
class UnlockRunRefError extends Data.TaggedError("UnlockRunRefError")<{
  readonly message: string;
}> {}

/** The lock could not be read or released. */
class UnlockFailedError extends Data.TaggedError("UnlockFailedError")<{
  readonly message: string;
}> {}

/** A live process holds the lock. */
class LockHeldError extends Data.TaggedError("LockHeldError")<{
  readonly message: string;
  readonly qualifiedName: string;
  readonly pid: number;
}> {}

const UnlockOutput = Schema.Struct({
  shortName: Schema.String,
  removed: Schema.Literals(["stale", "forced", "none"]),
  qualifiedName: Schema.String,
  next: Schema.Array(NextStep),
});

type UnlockOutput = typeof UnlockOutput.Type;

/** The states an unlock's answer ends in, each with the function that builds its steps. */
const unlockAnswers = withSteps([
  ["removed", lockRemovedSteps],
  ["no-lock", noLockSteps],
]);

/** Today's sentence for an answer. */
function unlockSentence(value: UnlockOutput): string {
  switch (value.removed) {
    case "none":
      return `No lock found for "${value.qualifiedName}".`;
    case "forced":
      return `Lock for "${value.qualifiedName}" forcibly removed.`;
    case "stale":
      return `Stale lock for "${value.qualifiedName}" removed (process no longer running).`;
    default:
      return absurd(value.removed);
  }
}

export const unlockCommand = defineHomeCommand({
  name: "unlock",
  summary: "Remove a stale run lock, or any lock with --force",
  input: {
    args: reject(Schema.Tuple([ShortNameArg])),
    flags: reject(
      Schema.Struct({
        force: Schema.optionalKey(
          Schema.Boolean.annotate({ description: "Remove the lock regardless of staleness" }),
        ),
      }),
    ),
  },
  output: reject(UnlockOutput),
  answers: unlockAnswers,
  run: ({ input, nextFor, preflight }) =>
    Effect.gen(function* () {
      const config = yield* configured(yield* usableHomeOf(preflight, "unlock")).pipe(
        Effect.mapError(unlockConfigRefused),
      );
      const resolved = resolveRunRef(input.args[0], config, config.stateRoot);
      if (Result.isFailure(resolved)) {
        return yield* Effect.fail(new UnlockRunRefError({ message: resolved.failure.message }));
      }
      const { namespace, shortName, crossProject } = resolved.success;
      const qualifiedName = runKey(namespace, shortName);
      const run = stepRef({ shortName, qualifiedName, crossProject });
      const removing = (removed: UnlockOutput["removed"]): UnlockOutput => ({
        shortName,
        removed,
        qualifiedName,
        next: unlockAnswers.steps(
          removed === "none" ? { "no-lock": true } : { removed: run },
          nextFor,
        ),
      });

      return yield* Effect.gen(function* () {
        const lock = yield* Lock;
        if (input.flags.force === true) {
          yield* lock.remove(qualifiedName);
          return removing("forced");
        }
        const status = yield* lock.status(qualifiedName);
        if (status.kind === "none") return removing("none");
        if (status.kind === "active") {
          const message =
            status.holder === "verified"
              ? `the lock of run \`${qualifiedName}\` is held by pid ${status.pid}\nhelp: pass \`--force\` to remove it anyway`
              : `the lock of run \`${qualifiedName}\` is held by pid ${status.pid}, which is running, but phax cannot compare its start time with the lock's, so it cannot tell whether that process took the lock\nhelp: if that process is not phax, pass \`--force\` to remove the lock`;
          return yield* Effect.fail(new LockHeldError({ message, qualifiedName, pid: status.pid }));
        }
        yield* lock.remove(qualifiedName);
        return removing("stale");
      }).pipe(
        Effect.provide(makeNodeLockLayer(config.stateRoot)),
        Effect.catchIf(
          (error) => !(error instanceof LockHeldError),
          (error) =>
            Effect.fail(new UnlockFailedError({ message: `the unlock failed: ${error.message}` })),
        ),
      );
    }).pipe(Effect.mapError(exposeMessage)),
  exits: { UnlockConfigError: 1, UnlockRunRefError: 1, UnlockFailedError: 1, LockHeldError: 1 },
  errors: {
    UnlockConfigError: MessageFields,
    UnlockRunRefError: MessageFields,
    UnlockFailedError: MessageFields,
    LockHeldError: Schema.Struct({
      message: Schema.String,
      qualifiedName: Schema.String,
      pid: Schema.Number,
    }),
  },
  next: {
    UnlockConfigError: ownNext,
    UnlockRunRefError: noSteps,
    UnlockFailedError: noSteps,
    LockHeldError: noSteps,
  },
  texts: {
    UnlockConfigError: problemText,
    UnlockRunRefError: (error) => error.message,
    UnlockFailedError: (error) => error.message,
    LockHeldError: (error) => error.message,
  },
  render: (value) =>
    value.next.length === 0
      ? unlockSentence(value)
      : `${unlockSentence(value)}\n${stepList(value.next)}`,
});
