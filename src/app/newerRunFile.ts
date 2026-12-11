// The one place a writer of a stamped run file asks whether a newer phax wrote it.
//
// A writer that does not otherwise read its file first calls this before writing: only a file
// whose `$schema` names a release newer than this phax changes what the writer does (it refuses,
// writing nothing). An absent, unreadable, not-JSON, undecodable, pre-schema or current file
// answers null, and the writer replaces it as it always has.
import { Effect, Result } from "effect";
import { FileSystem } from "../ports/fs.js";
import type { PersistedReadError } from "../schemas/persisted.js";

/**
 * The bridge reader's message when the file at `path` was stamped by a newer phax, else null.
 * `read` is the format's `read<Format>File` reader from src/schemas/persisted.ts.
 */
export function newerRunFileMessage(
  path: string,
  read: (file: string, input: unknown) => Result.Result<unknown, PersistedReadError>,
): Effect.Effect<string | null, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const text = yield* Effect.result(fs.readText(path));
    if (Result.isFailure(text)) return null;
    let json: unknown;
    try {
      json = JSON.parse(text.success);
    } catch {
      return null;
    }
    const outcome = read(path, json);
    if (Result.isFailure(outcome) && outcome.failure.reason === "newer-release") {
      return outcome.failure.message;
    }
    return null;
  });
}
