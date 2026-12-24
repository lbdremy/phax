/**
 * The one read-for-write entry of a run's run-status.json, and its one writer.
 *
 * A run an earlier phax started (its run-status.json stamped 0.33.0, 0.26.0, 0.17.0 or
 * pre-schema) is finished with the release that started it: this phax reads it by its own frozen
 * shape and never writes it. A command that writes a run's status reads it here first, before any
 * lock, preview or write, and is refused with LegacyRunRefusedError (exit 2) for a legacy run.
 * Every write of run-status.json goes through `writeRunStatus` (or `writeRunStatusSync`, in a
 * signal handler), which reads the file on disk again and refuses a legacy one, so no path writes
 * a legacy run even when its command forgot the check. Only `createRunFolder` writes a new run's
 * first status without it.
 *
 * The writer takes the document as its caller built it, `$schema` first: the status encoders
 * stay with the modules the single-writer guard names.
 */
import { basename, join } from "node:path";
import { Effect, Result } from "effect";
import { LegacyRunRefusedError } from "../domain/errors.js";
import { runKey } from "../domain/runRef.js";
import { FileSystem, FsError } from "../ports/fs.js";
import {
  legacyRunStatusStampOf,
  type PersistedReadError,
  readRunStatusFile,
  type LegacyRunStatusStamp,
} from "../schemas/persisted.js";
import { PHAX_RELEASE } from "../schemas/release.js";
import type { RunStatus, RunStatusFile } from "../schemas/status.js";

const RUN_STATUS_FILE = "run-status.json";

/** The run-status.json of the run whose folder is `runPath`. */
function runStatusPathOf(runPath: string): string {
  return join(runPath, RUN_STATUS_FILE);
}

/** The qualified name a legacy document names, else the run folder's name (`<namespace>.<short name>`). */
function qualifiedNameOf(runPath: string, input: unknown): string {
  if (typeof input === "object" && input !== null && "namespace" in input && "shortName" in input) {
    const { namespace, shortName } = input;
    if (typeof namespace === "string" && typeof shortName === "string") {
      return runKey(namespace, shortName);
    }
  }
  return basename(runPath);
}

function legacyRefusal(
  runPath: string,
  input: unknown,
  stamp: LegacyRunStatusStamp,
): LegacyRunRefusedError {
  return new LegacyRunRefusedError({
    run: qualifiedNameOf(runPath, input),
    stamp,
    release: PHAX_RELEASE,
  });
}

/**
 * A parsed run-status.json as a writer takes it: the current status, the legacy refusal for one an
 * earlier phax wrote (by its stamp, even when its shape is damaged), or the reader's error.
 */
export function runStatusForWrite(
  runPath: string,
  input: unknown,
): Result.Result<RunStatus, LegacyRunRefusedError | PersistedReadError> {
  const stamp = legacyRunStatusStampOf(input);
  if (stamp !== null) return Result.fail(legacyRefusal(runPath, input, stamp));
  const read = readRunStatusFile(runStatusPathOf(runPath), input);
  if (Result.isFailure(read)) return Result.fail(read.failure);
  if (read.success.kind === "legacy") {
    return Result.fail(legacyRefusal(runPath, input, read.success.stamp));
  }
  return Result.succeed(read.success.status);
}

/**
 * The run's current status, read through the FileSystem port for a command that will write it:
 * LegacyRunRefusedError for a run an earlier phax started, an FsError when the file does not read,
 * parse or decode.
 */
export function readRunStatusForWrite(
  runPath: string,
): Effect.Effect<RunStatus, LegacyRunRefusedError | FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    // A run an earlier phax made may be readable by others: the first writing command that opens it
    // tightens its folder before reading. Whether it changed anything does not matter here.
    yield* fs.tightenPrivate(runPath).pipe(Effect.ignore);
    const path = runStatusPathOf(runPath);
    const text = yield* fs.readText(path);
    const input = yield* Effect.try({
      try: (): unknown => JSON.parse(text),
      catch: () => new FsError({ message: `${path}: not valid JSON` }),
    });
    const status = runStatusForWrite(runPath, input);
    if (Result.isSuccess(status)) return status.success;
    const failure = status.failure;
    return yield* Effect.fail(
      failure instanceof LegacyRunRefusedError
        ? failure
        : new FsError({ message: failure.message }),
    );
  });
}

/**
 * A writing command's entry check, before any lock, preview, branch, worktree, move or registry
 * change: `readRunStatusForWrite`, failing only with LegacyRunRefusedError. A run-status.json
 * that is absent or does not read, parse or decode is left to the command's own reading, which
 * refuses it as it always did.
 */
export function refuseLegacyRun(
  runPath: string,
): Effect.Effect<void, LegacyRunRefusedError, FileSystem> {
  return readRunStatusForWrite(runPath).pipe(
    Effect.asVoid,
    Effect.catchTag("FsError", () => Effect.void),
  );
}

/** The legacy refusal when the run-status.json text on disk was written by an earlier phax. */
function refusalOnDisk(runPath: string, text: string): LegacyRunRefusedError | null {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    // Not a document any phax wrote whole: nothing to refuse it for.
    return null;
  }
  const stamp = legacyRunStatusStampOf(input);
  return stamp === null ? null : legacyRefusal(runPath, input, stamp);
}

/**
 * Writes `document`, the run's run-status.json as its caller built it (`$schema` first), once the
 * file on disk is read again: a legacy one is refused with LegacyRunRefusedError and nothing is
 * written. A file not on disk (a run folder being made) is written.
 */
export function writeRunStatus(
  runPath: string,
  document: RunStatusFile,
): Effect.Effect<void, LegacyRunRefusedError | FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = runStatusPathOf(runPath);
    if (yield* fs.exists(path)) {
      const refusal = refusalOnDisk(runPath, yield* fs.readText(path));
      if (refusal !== null) return yield* Effect.fail(refusal);
    }
    yield* fs.writeAtomic(path, JSON.stringify(document, null, 2));
    return undefined;
  });
}

/** The synchronous file operations a signal handler gives `writeRunStatusSync`. */
export interface SyncRunStatusFiles {
  /** The file's text, or undefined when there is no file. */
  readonly readText: (path: string) => string | undefined;
  readonly writeText: (path: string, content: string) => void;
}

/**
 * `writeRunStatus` for a signal handler, where no Effect runs: the same refusal of a legacy file on
 * disk, through the synchronous operations the handler gives it. Throws what they throw.
 */
export function writeRunStatusSync(
  files: SyncRunStatusFiles,
  runPath: string,
  document: RunStatusFile,
): Result.Result<void, LegacyRunRefusedError> {
  const path = runStatusPathOf(runPath);
  const text = files.readText(path);
  const refusal = text === undefined ? null : refusalOnDisk(runPath, text);
  if (refusal !== null) return Result.fail(refusal);
  files.writeText(path, JSON.stringify(document, null, 2));
  return Result.void;
}
