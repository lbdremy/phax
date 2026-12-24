import { Effect, Layer } from "effect";
import { LockConflictError, lockHeldMessage } from "../../domain/errors.js";
import { Lock, type LockOps, type LockStatus } from "../../ports/lock.js";

export class FakeLockImpl implements LockOps {
  readonly statuses = new Map<string, LockStatus>();

  setStatus(key: string, status: LockStatus): void {
    this.statuses.set(key, status);
  }

  acquire(key: string): Effect.Effect<void, LockConflictError> {
    const current = this.statuses.get(key) ?? { kind: "none" };
    if (current.kind === "active") {
      return Effect.fail(
        new LockConflictError({
          message: lockHeldMessage(key, current.pid),
          shortName: key,
          lockPath: `/fake/locks/${key}.lock`,
          lockingPid: current.pid,
        }),
      );
    }
    this.statuses.set(key, {
      kind: "active",
      pid: process.pid,
      updatedAt: new Date().toISOString(),
      holder: "verified",
    });
    return Effect.void;
  }

  remove(key: string): Effect.Effect<void> {
    this.statuses.set(key, { kind: "none" });
    return Effect.void;
  }

  release(key: string): Effect.Effect<void> {
    this.statuses.set(key, { kind: "none" });
    return Effect.void;
  }

  status(key: string): Effect.Effect<LockStatus> {
    return Effect.succeed(this.statuses.get(key) ?? { kind: "none" });
  }
}

export const makeFakeLock = () => {
  const impl = new FakeLockImpl();
  const layer = Layer.succeed(Lock, impl);
  return { impl, layer } as const;
};
