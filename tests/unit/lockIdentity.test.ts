import { Effect, Result } from "effect";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withRunLock } from "../../src/app/lock.js";
import { makeNodeLockLayer } from "../../src/infra/lock.js";
import { Lock, decodeLockFile, type ProcessProbe } from "../../src/ports/lock.js";

type PidSignal = Effect.Success<ReturnType<ProcessProbe["signal"]>>;

const KEY = "run-key";

function freshRoot(): string {
  return mkdtempSync(join(tmpdir(), "phax-lock-identity-"));
}

function writeLock(root: string, lock: Record<string, unknown>): string {
  mkdirSync(join(root, "locks"), { recursive: true });
  const path = join(root, "locks", `${KEY}.lock`);
  writeFileSync(path, JSON.stringify(lock, null, 2), "utf8");
  return path;
}

function fakeProbe(
  signals: ReadonlyMap<number, PidSignal>,
  readings: ReadonlyMap<number, string | null>,
  fallbackReading: string | null = null,
): ProcessProbe {
  return {
    signal: (pid) => Effect.succeed(signals.get(pid) ?? "absent"),
    startedAt: (pid) =>
      Effect.succeed(readings.has(pid) ? (readings.get(pid) ?? null) : fallbackReading),
  };
}

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function newFormat(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    runKey: KEY,
    pid: process.pid,
    pidStartedAt: "start-A",
    owner: "owner-other",
    status: "active",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function conflictMessage(failure: unknown): string {
  expect(failure).toMatchObject({ _tag: "LockConflictError" });
  if (typeof failure !== "object" || failure === null || !("message" in failure)) {
    throw new Error("the failure carries no message");
  }
  return String(failure.message);
}

describe("run lock process identity", () => {
  it("ac-lock-live-old: a live process keeps a 31-minute-old lock", async () => {
    const root = freshRoot();
    const old = minutesAgo(31);
    const path = writeLock(root, newFormat({ createdAt: old, updatedAt: old }));
    const before = readFileSync(path, "utf8");
    const standIn = join(root, "worktree");
    mkdirSync(standIn);
    const probe = fakeProbe(
      new Map([[process.pid, "running"]]),
      new Map([[process.pid, "start-A"]]),
    );
    const result = await Effect.runPromise(
      withRunLock(
        KEY,
        Effect.sync(() => rmSync(standIn, { recursive: true, force: true })),
      ).pipe(Effect.provide(makeNodeLockLayer(root, { probe })), Effect.result),
    );
    if (!Result.isFailure(result)) throw new Error("expected the acquire to fail");
    expect(conflictMessage(result.failure)).toContain(String(process.pid));
    expect(readFileSync(path, "utf8")).toBe(before);
    expect(existsSync(standIn)).toBe(true);
  });

  it("ac-lock-reused: a reused pid loses the lock", async () => {
    const root = freshRoot();
    const path = writeLock(root, newFormat({ pidStartedAt: "start-old", owner: "owner-old" }));
    const probe = fakeProbe(new Map([[process.pid, "running"]]), new Map(), "start-new");
    await Effect.runPromise(
      Effect.gen(function* () {
        const lock = yield* Lock;
        yield* lock.acquire(KEY);
      }).pipe(Effect.provide(makeNodeLockLayer(root, { probe }))),
    );
    const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
    expect(Result.isSuccess(decodeLockFile(raw))).toBe(true);
    if (typeof raw !== "object" || raw === null) throw new Error("lock file is not an object");
    const written: Record<string, unknown> = { ...raw };
    expect(written["pid"]).toBe(process.pid);
    expect(written["pidStartedAt"]).toBe("start-new");
    const owner = written["owner"];
    expect(typeof owner).toBe("string");
    expect(owner).not.toBe("");
    expect(owner).not.toBe("owner-old");
  });

  it("ac-lock-eperm: a pid that answers denied is active", async () => {
    const root = freshRoot();
    writeLock(root, newFormat({ pid: 2_000_000_000, pidStartedAt: "start-A" }));
    const probe = fakeProbe(
      new Map<number, PidSignal>([[2_000_000_000, "denied"]]),
      new Map([[2_000_000_000, "start-A"]]),
    );
    const status = await Effect.runPromise(
      Effect.gen(function* () {
        const lock = yield* Lock;
        return yield* lock.status(KEY);
      }).pipe(Effect.provide(makeNodeLockLayer(root, { probe }))),
    );
    expect(status.kind).toBe("active");
  });

  it("ac-lock-release: release leaves a foreign lock in place", async () => {
    const root = freshRoot();
    const path = writeLock(root, newFormat({ owner: "owner-other" }));
    const before = readFileSync(path, "utf8");
    const probe = fakeProbe(
      new Map([[process.pid, "running"]]),
      new Map([[process.pid, "start-A"]]),
    );
    await Effect.runPromise(
      Effect.gen(function* () {
        const lock = yield* Lock;
        yield* lock.release(KEY);
      }).pipe(Effect.provide(makeNodeLockLayer(root, { probe }))),
    );
    expect(existsSync(path)).toBe(true);
    expect(readFileSync(path, "utf8")).toBe(before);
  });

  it.each([
    { name: "no recorded start time", recorded: null, current: "start-A" },
    { name: "no current start time", recorded: "start-A", current: null },
    { name: "no start time on either side", recorded: null, current: null },
  ])(
    "ac-lock-live-old: a lock with $name and a live pid is refused naming the lock file",
    async ({ recorded, current }) => {
      const root = freshRoot();
      const path = writeLock(root, newFormat({ pidStartedAt: recorded }));
      const before = readFileSync(path, "utf8");
      const probe = fakeProbe(
        new Map([[process.pid, "running"]]),
        new Map([[process.pid, current]]),
      );
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const lock = yield* Lock;
          yield* lock.acquire(KEY);
        }).pipe(Effect.provide(makeNodeLockLayer(root, { probe })), Effect.result),
      );
      if (!Result.isFailure(result)) throw new Error("expected the acquire to fail");
      expect(conflictMessage(result.failure)).toBe(
        [
          `run \`${KEY}\` is locked by process ${process.pid}, which is running, but phax cannot compare its start time with the lock's, so it cannot tell whether that process took the lock.`,
          `If that process is not phax, delete ${path} and retry.`,
        ].join("\n"),
      );
      expect(readFileSync(path, "utf8")).toBe(before);
    },
  );

  it("ac-lock-legacy: an old-format lock with a running pid is refused", async () => {
    const root = freshRoot();
    const old = minutesAgo(31);
    const path = writeLock(root, {
      runKey: KEY,
      pid: process.pid,
      status: "active",
      createdAt: old,
      updatedAt: old,
    });
    const before = readFileSync(path, "utf8");
    const probe = fakeProbe(
      new Map([[process.pid, "running"]]),
      new Map([[process.pid, "start-A"]]),
    );
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const lock = yield* Lock;
        yield* lock.acquire(KEY);
      }).pipe(Effect.provide(makeNodeLockLayer(root, { probe })), Effect.result),
    );
    if (!Result.isFailure(result)) throw new Error("expected the acquire to fail");
    const message = conflictMessage(result.failure);
    expect(message).toContain(path);
    expect(message).toContain("delete");
    expect(readFileSync(path, "utf8")).toBe(before);
  });
});
