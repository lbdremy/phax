import { Context, Effect, Schema } from "effect";
import type { FsError } from "./fs.js";
import type { LockConflictError } from "../domain/errors.js";

const LockFileSchema = Schema.Struct({
  runKey: Schema.NonEmptyString,
  pid: Schema.Int,
  /** The holder's start time as the probe read it, or null when it could not be read. */
  pidStartedAt: Schema.NullOr(Schema.NonEmptyString),
  /** A random token only the acquiring layer knows; release removes only a lock that carries it. */
  owner: Schema.NonEmptyString,
  status: Schema.Literal("active"),
  createdAt: Schema.NonEmptyString,
  updatedAt: Schema.NonEmptyString,
});

export type LockFile = Schema.Schema.Type<typeof LockFileSchema>;

export const decodeLockFile = Schema.decodeUnknownResult(LockFileSchema, { reportInput: true });

/** The lock file before process tracking: it names a pid and nothing else that identifies the holder. */
const LegacyLockFileSchema = Schema.Struct({
  runKey: Schema.NonEmptyString,
  pid: Schema.Int,
  status: Schema.Literal("active"),
  createdAt: Schema.NonEmptyString,
  updatedAt: Schema.NonEmptyString,
});

/** Reads an old-format lock, only to name the pid that holds it. */
export const decodeLegacyLockFile = Schema.decodeUnknownResult(LegacyLockFileSchema, {
  reportInput: true,
});

/**
 * Whether phax could tell that the live process holding a lock is the one that took it: `verified`
 * when the start time the lock recorded matches the process's, `unverified` when either reading is
 * missing, as with a lock written before process tracking. Only an operator clears an unverified
 * lock.
 */
type LockHolder = "verified" | "unverified";

export type LockStatus =
  | { readonly kind: "none" }
  | {
      readonly kind: "active";
      readonly pid: number;
      readonly updatedAt: string;
      readonly holder: LockHolder;
    }
  | { readonly kind: "stale"; readonly pid: number; readonly reason: "pid_dead" | "pid_reused" };

/** The answer to signal 0 for a pid. `denied` (EPERM) means the process exists, so it counts as alive. */
export type PidSignal = "running" | "absent" | "denied";

/** What the lock adapter asks the operating system about a process. */
export interface ProcessProbe {
  /** The answer to signal 0 for `pid`. */
  readonly signal: (pid: number) => Effect.Effect<PidSignal>;
  /** An opaque reading of the process start time, compared only for equality, or null when it cannot be read. */
  readonly startedAt: (pid: number) => Effect.Effect<string | null>;
}

export interface LockOps {
  acquire(key: string): Effect.Effect<void, LockConflictError | FsError>;
  /** Removes the lock this layer acquired; a lock held under another owner stays in place. */
  release(key: string): Effect.Effect<void, FsError>;
  /** Removes the lock whoever holds it: `phax unlock`, once the operator has decided the lock is not wanted. */
  remove(key: string): Effect.Effect<void, FsError>;
  status(key: string): Effect.Effect<LockStatus, FsError>;
}

export class Lock extends Context.Service<Lock, LockOps>()("phax/Lock") {}
