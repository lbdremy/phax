import { Context, Effect, Schema } from "effect";
import type { FsError } from "./fs.js";
import type { LockConflictError } from "../domain/errors.js";

const LockFileSchema = Schema.Struct({
  runKey: Schema.NonEmptyString,
  pid: Schema.Int,
  status: Schema.Literal("active"),
  createdAt: Schema.NonEmptyString,
  updatedAt: Schema.NonEmptyString,
});

export type LockFile = Schema.Schema.Type<typeof LockFileSchema>;

export const decodeLockFile = Schema.decodeUnknownResult(LockFileSchema, { reportInput: true });

export type LockStatus =
  | { readonly kind: "none" }
  | { readonly kind: "active"; readonly pid: number; readonly updatedAt: string }
  | { readonly kind: "stale"; readonly pid: number; readonly reason: "pid_dead" | "expired" };

/** The answer to signal 0 for a pid. `denied` (EPERM) means the process exists, so it counts as alive. */
type PidSignal = "running" | "absent" | "denied";

/** What the lock adapter asks the operating system about a process. */
export interface ProcessProbe {
  /** The answer to signal 0 for `pid`. */
  readonly signal: (pid: number) => Effect.Effect<PidSignal>;
  /** An opaque reading of the process start time, compared only for equality, or null when it cannot be read. */
  readonly startedAt: (pid: number) => Effect.Effect<string | null>;
}

export interface LockOps {
  acquire(key: string): Effect.Effect<void, LockConflictError | FsError>;
  renew(key: string): Effect.Effect<void, FsError>;
  release(key: string): Effect.Effect<void, FsError>;
  status(key: string): Effect.Effect<LockStatus, FsError>;
}

export class Lock extends Context.Service<Lock, LockOps>()("phax/Lock") {}
