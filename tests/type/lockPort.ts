// ac-lock-no-renew: the lock port answers acquire, release and status. A run lock records its
// holder's identity once, so there is no renew to keep it fresh.
import type { LockOps } from "../../src/ports/lock.js";

export function readsNoRenew(ops: LockOps): void {
  // @ts-expect-error the lock port has no renew
  void ops.renew;
  void ops.acquire;
  void ops.release;
  void ops.status;
}
