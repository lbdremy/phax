import { Effect, Predicate, Result, Layer } from "effect";
import { randomUUID } from "node:crypto";
import { open as nodeOpen, readFile, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import {
  Lock,
  decodeLegacyLockFile,
  decodeLockFile,
  type LockFile,
  type LockStatus,
  type ProcessProbe,
} from "../ports/lock.js";
import {
  LockConflictError,
  legacyLockHeldMessage,
  lockHeldMessage,
  unverifiedLockHeldMessage,
} from "../domain/errors.js";
import { FsError } from "../ports/fs.js";
import { PRIVATE_FILE_MODE, mkdirPrivate } from "./privateFiles.js";
import { nodeProcessProbe } from "./processProbe.js";

const UNREADABLE_RETRIES = 25;
const UNREADABLE_WAIT = "20 millis";

function lockFilePath(stateRoot: string, key: string): string {
  return join(stateRoot, "locks", `${key}.lock`);
}

function nowIso(): string {
  return new Date().toISOString();
}

/** The `code` of a Node system error, read off whatever was thrown. */
function errnoCode(err: unknown): unknown {
  return Predicate.hasProperty(err, "code") ? err.code : undefined;
}

function wrapFsError(err: unknown): FsError {
  return new FsError({
    message: err instanceof Error ? err.message : String(err),
    cause: err,
  });
}

/** What a lock file holds: the current format, the format before process tracking, or neither. */
type ReadLock =
  | { readonly format: "current"; readonly lock: LockFile }
  | { readonly format: "legacy"; readonly pid: number }
  | { readonly format: "unreadable" };

async function readLockFile(path: string): Promise<ReadLock> {
  try {
    const raw: unknown = JSON.parse(await readFile(path, "utf8"));
    const current = decodeLockFile(raw);
    if (Result.isSuccess(current)) return { format: "current", lock: current.success };
    const legacy = decodeLegacyLockFile(raw);
    if (Result.isSuccess(legacy)) return { format: "legacy", pid: legacy.success.pid };
    return { format: "unreadable" };
  } catch {
    return { format: "unreadable" };
  }
}

async function writeLockFile(path: string, data: LockFile, stateRoot: string): Promise<void> {
  await mkdirPrivate(dirname(path), stateRoot);
  const handle = await nodeOpen(path, "wx", PRIVATE_FILE_MODE);
  try {
    await handle.chmod(PRIVATE_FILE_MODE);
    await handle.writeFile(JSON.stringify(data, null, 2), "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * Whether a lock is still held, decided from its holder's process alone, never from its age: a pid
 * that is gone is stale; a pid that answers with a different start time than the lock recorded was
 * reused; any other case is active. An active lock whose start time could not be read on either
 * side, or that recorded none, is `unverified`: phax cannot tell its holder from a reused pid.
 */
function classifyLock(probe: ProcessProbe, held: ReadLock & { format: "current" | "legacy" }) {
  const pid = held.format === "current" ? held.lock.pid : held.pid;
  return Effect.gen(function* (): Effect.fn.Return<LockStatus> {
    if ((yield* probe.signal(pid)) === "absent") {
      return { kind: "stale", pid, reason: "pid_dead" };
    }
    if (held.format === "current") {
      const recorded = held.lock.pidStartedAt;
      const current = yield* probe.startedAt(pid);
      if (recorded !== null && current !== null && recorded !== current) {
        return { kind: "stale", pid, reason: "pid_reused" };
      }
      const holder = recorded !== null && current !== null ? "verified" : "unverified";
      return { kind: "active", pid, updatedAt: held.lock.updatedAt, holder };
    }
    return { kind: "active", pid, updatedAt: "", holder: "unverified" };
  });
}

function refuse(message: string, key: string, lockPath: string, pid: number): LockConflictError {
  return new LockConflictError({ message, shortName: key, lockPath, lockingPid: pid });
}

/**
 * Creates the lock file, and answers null, or answers the lock that is already there. Another
 * process creates its lock file and then writes it, so a file read between the two is empty: an
 * unreadable lock is tried again for half a second before it is refused.
 */
function createOrReadHolder(create: Effect.Effect<void, unknown>, key: string, path: string) {
  return Effect.gen(function* () {
    for (let left = UNREADABLE_RETRIES; ; left -= 1) {
      const created = yield* Effect.result(create);
      if (Result.isSuccess(created)) return null;
      if (errnoCode(created.failure) !== "EEXIST") return yield* Effect.fail(created.failure);

      const existing = yield* Effect.promise(() => readLockFile(path));
      if (existing.format !== "unreadable") return existing;
      if (left === 0) {
        return yield* Effect.fail(
          refuse(`run \`${key}\` is locked, and its lock file cannot be read`, key, path, -1),
        );
      }
      yield* Effect.sleep(UNREADABLE_WAIT);
    }
  });
}

export function makeNodeLockLayer(
  stateRoot: string,
  options?: { readonly probe?: ProcessProbe },
): Layer.Layer<Lock> {
  const probe = options?.probe ?? nodeProcessProbe;
  // The owner token of each lock this layer acquired, by key.
  const owned = new Map<string, string>();

  return Layer.succeed(Lock, {
    acquire: (key) => {
      const path = lockFilePath(stateRoot, key);
      return Effect.gen(function* () {
        const owner = randomUUID();
        const newLock: LockFile = {
          runKey: key,
          pid: process.pid,
          pidStartedAt: yield* probe.startedAt(process.pid),
          owner,
          status: "active",
          createdAt: nowIso(),
          updatedAt: nowIso(),
        };
        const create = Effect.tryPromise({
          try: () => writeLockFile(path, newLock, stateRoot),
          catch: (err) => err,
        });

        const existing = yield* createOrReadHolder(create, key, path);
        if (existing !== null) {
          const classified = yield* classifyLock(probe, existing);
          if (classified.kind === "active") {
            const message =
              existing.format === "legacy"
                ? legacyLockHeldMessage(key, classified.pid, path)
                : classified.holder === "unverified"
                  ? unverifiedLockHeldMessage(key, classified.pid, path)
                  : lockHeldMessage(key, classified.pid);
            return yield* Effect.fail(refuse(message, key, path, classified.pid));
          }

          // Stale lock — remove and retry once
          yield* Effect.promise(() => rm(path, { force: true }));
          const retry = yield* Effect.result(create);
          if (Result.isFailure(retry)) {
            if (errnoCode(retry.failure) === "EEXIST") {
              return yield* Effect.fail(
                refuse(
                  `run \`${key}\` was locked by another process while phax cleaned up its stale lock`,
                  key,
                  path,
                  -1,
                ),
              );
            }
            return yield* Effect.fail(retry.failure);
          }
        }
        owned.set(key, owner);
        return undefined;
      }).pipe(
        Effect.mapError((err: unknown): LockConflictError | FsError =>
          err instanceof LockConflictError ? err : wrapFsError(err),
        ),
      );
    },

    release: (key) => {
      const path = lockFilePath(stateRoot, key);
      return Effect.tryPromise({
        try: async () => {
          const token = owned.get(key);
          if (token === undefined) return;
          const held = await readLockFile(path);
          if (held.format === "current" && held.lock.owner === token) {
            await rm(path, { force: true });
          }
          owned.delete(key);
        },
        catch: wrapFsError,
      });
    },

    remove: (key) =>
      Effect.tryPromise({
        try: () => rm(lockFilePath(stateRoot, key), { force: true }),
        catch: wrapFsError,
      }),

    status: (key) => {
      const path = lockFilePath(stateRoot, key);
      return Effect.gen(function* (): Effect.fn.Return<LockStatus> {
        const existing = yield* Effect.promise(() => readLockFile(path));
        if (existing.format === "unreadable") return { kind: "none" };
        return yield* classifyLock(probe, existing);
      }).pipe(Effect.catchCause((cause) => Effect.fail(wrapFsError(cause))));
    },
  });
}
