import { Effect, Result } from "effect";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { makeNodeLockLayer } from "../../src/infra/lock.js";
import { Lock, type LockStatus, type ProcessProbe } from "../../src/ports/lock.js";

type PidSignal = Effect.Success<ReturnType<ProcessProbe["signal"]>>;

const KEY = "run-key";
const OTHER_PID = 4_000_000;

function freshRoot(): string {
  return mkdtempSync(join(tmpdir(), "phax-lock-classification-"));
}

function lockPathOf(root: string): string {
  return join(root, "locks", `${KEY}.lock`);
}

function writeLock(root: string, lock: Record<string, unknown>): void {
  mkdirSync(join(root, "locks"), { recursive: true });
  writeFileSync(lockPathOf(root), JSON.stringify(lock), "utf8");
}

function probeOf(signal: PidSignal, reading: string | null): ProcessProbe {
  return { signal: () => Effect.succeed(signal), startedAt: () => Effect.succeed(reading) };
}

const stamps = {
  createdAt: "2020-01-01T00:00:00.000Z",
  updatedAt: "2020-01-01T00:00:00.000Z",
};

function currentLock(recorded: string | null): Record<string, unknown> {
  return {
    runKey: KEY,
    pid: OTHER_PID,
    pidStartedAt: recorded,
    owner: "owner-other",
    status: "active",
    ...stamps,
  };
}

function legacyLock(): Record<string, unknown> {
  return { runKey: KEY, pid: OTHER_PID, status: "active", ...stamps };
}

function statusOf(root: string, probe: ProcessProbe): Promise<LockStatus> {
  return Effect.runPromise(
    Effect.gen(function* () {
      const lock = yield* Lock;
      return yield* lock.status(KEY);
    }).pipe(Effect.provide(makeNodeLockLayer(root, { probe }))),
  );
}

/** Takes the lock as a process whose probe finds the other holder running, started at `t1`. */
function acquireResult(root: string) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const lock = yield* Lock;
      yield* lock.acquire(KEY);
    }).pipe(
      Effect.provide(makeNodeLockLayer(root, { probe: probeOf("running", "t1") })),
      Effect.result,
    ),
  );
}

describe("run lock classification", () => {
  type Row = {
    readonly name: string;
    readonly lock: Record<string, unknown>;
    readonly signal: PidSignal;
    readonly current: string | null;
    readonly expected: LockStatus["kind"];
    readonly reason?: "pid_dead" | "pid_reused";
    readonly holder?: "verified" | "unverified";
  };
  const rows: ReadonlyArray<Row> = [
    {
      name: "current format, pid absent",
      lock: currentLock("t1"),
      signal: "absent",
      current: null,
      expected: "stale",
      reason: "pid_dead",
    },
    {
      name: "current format, running, same start time",
      lock: currentLock("t1"),
      signal: "running",
      current: "t1",
      expected: "active",
      holder: "verified",
    },
    {
      name: "current format, running, different start time",
      lock: currentLock("t1"),
      signal: "running",
      current: "t2",
      expected: "stale",
      reason: "pid_reused",
    },
    {
      name: "current format, denied, different start time",
      lock: currentLock("t1"),
      signal: "denied",
      current: "t2",
      expected: "stale",
      reason: "pid_reused",
    },
    {
      name: "current format, running, current reading null",
      lock: currentLock("t1"),
      signal: "running",
      current: null,
      expected: "active",
      holder: "unverified",
    },
    {
      name: "current format, running, recorded reading null",
      lock: currentLock(null),
      signal: "running",
      current: "t2",
      expected: "active",
      holder: "unverified",
    },
    {
      name: "current format, running, both readings null",
      lock: currentLock(null),
      signal: "running",
      current: null,
      expected: "active",
      holder: "unverified",
    },
    {
      name: "legacy format, pid absent",
      lock: legacyLock(),
      signal: "absent",
      current: null,
      expected: "stale",
      reason: "pid_dead",
    },
    {
      name: "legacy format, running",
      lock: legacyLock(),
      signal: "running",
      current: "t2",
      expected: "active",
      holder: "unverified",
    },
    {
      name: "legacy format, denied",
      lock: legacyLock(),
      signal: "denied",
      current: "t2",
      expected: "active",
      holder: "unverified",
    },
  ];

  it.each(rows)("$name is $expected", async (row) => {
    const root = freshRoot();
    writeLock(root, row.lock);
    const status = await statusOf(root, probeOf(row.signal, row.current));
    expect(status.kind).toBe(row.expected);
    if (status.kind === "stale") expect(status.reason).toBe(row.reason);
    if (status.kind === "active") expect(status.holder).toBe(row.holder);
  });

  it("answers none when there is no lock file", async () => {
    const status = await statusOf(freshRoot(), probeOf("absent", null));
    expect(status.kind).toBe("none");
  });

  it("removes the lock file when the layer that acquired it releases it", async () => {
    const root = freshRoot();
    const probe = probeOf("running", "t1");
    await Effect.runPromise(
      Effect.gen(function* () {
        const lock = yield* Lock;
        yield* lock.acquire(KEY);
        expect(existsSync(lockPathOf(root))).toBe(true);
        yield* lock.release(KEY);
      }).pipe(Effect.provide(makeNodeLockLayer(root, { probe }))),
    );
    expect(existsSync(lockPathOf(root))).toBe(false);
  });

  it("records the start time it read for its own pid", async () => {
    const root = freshRoot();
    await Effect.runPromise(
      Effect.gen(function* () {
        const lock = yield* Lock;
        yield* lock.acquire(KEY);
      }).pipe(Effect.provide(makeNodeLockLayer(root, { probe: probeOf("running", "t-own") }))),
    );
    expect(JSON.parse(readFileSync(lockPathOf(root), "utf8"))).toMatchObject({
      pidStartedAt: "t-own",
      pid: process.pid,
    });
  });

  it("takes over an old-format lock whose pid is absent", async () => {
    const root = freshRoot();
    writeLock(root, legacyLock());
    await Effect.runPromise(
      Effect.gen(function* () {
        const lock = yield* Lock;
        yield* lock.acquire(KEY);
      }).pipe(Effect.provide(makeNodeLockLayer(root, { probe: probeOf("absent", null) }))),
    );
    expect(JSON.parse(readFileSync(lockPathOf(root), "utf8"))).toMatchObject({
      pid: process.pid,
      owner: expect.any(String),
    });
  });

  it("refuses to take a lock whose current start time could not be read", async () => {
    const root = freshRoot();
    writeLock(root, currentLock("t1"));
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const lock = yield* Lock;
        yield* lock.acquire(KEY);
      }).pipe(
        Effect.provide(makeNodeLockLayer(root, { probe: probeOf("running", null) })),
        Effect.result,
      ),
    );
    expect(Result.isFailure(result)).toBe(true);
    expect(JSON.parse(readFileSync(lockPathOf(root), "utf8"))).toMatchObject({
      owner: "owner-other",
    });
  });

  it("refuses to take a lock whose recorded start time could not be read", async () => {
    const root = freshRoot();
    writeLock(root, currentLock(null));
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const lock = yield* Lock;
        yield* lock.acquire(KEY);
      }).pipe(
        Effect.provide(makeNodeLockLayer(root, { probe: probeOf("running", "t2") })),
        Effect.result,
      ),
    );
    expect(Result.isFailure(result)).toBe(true);
    expect(existsSync(lockPathOf(root))).toBe(true);
  });

  it("names the holder of a lock file it first read empty, before its holder had written it", async () => {
    const root = freshRoot();
    mkdirSync(join(root, "locks"), { recursive: true });
    writeFileSync(lockPathOf(root), "", "utf8");
    setTimeout(() => writeLock(root, currentLock("t1")), 60);
    const result = await acquireResult(root);
    expect(result).toMatchObject({ _tag: "Failure", failure: { lockingPid: OTHER_PID } });
  });

  it("takes a lock released while its file was still empty", async () => {
    const root = freshRoot();
    mkdirSync(join(root, "locks"), { recursive: true });
    writeFileSync(lockPathOf(root), "", "utf8");
    setTimeout(() => rmSync(lockPathOf(root)), 60);
    const result = await acquireResult(root);
    expect(Result.isSuccess(result)).toBe(true);
    expect(JSON.parse(readFileSync(lockPathOf(root), "utf8"))).toMatchObject({ pid: process.pid });
  });

  it("refuses a lock file that stays unreadable, and leaves it in place", async () => {
    const root = freshRoot();
    mkdirSync(join(root, "locks"), { recursive: true });
    writeFileSync(lockPathOf(root), "", "utf8");
    const result = await acquireResult(root);
    expect(result).toMatchObject({
      _tag: "Failure",
      failure: {
        message: `run \`${KEY}\` is locked, and its lock file cannot be read`,
        lockingPid: -1,
      },
    });
    expect(readFileSync(lockPathOf(root), "utf8")).toBe("");
  });
});
