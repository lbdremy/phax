/**
 * The run-status store (src/app/runStatusStore.ts): a run an earlier phax started is refused by
 * every writer, whatever shape it was written in, and nothing is written to it; a run in the
 * current shape, or one being made, is read and written (spec run-state-truth, ac-legacy-refused).
 */
import { Effect, Result } from "effect";
import { describe, expect, it, vi } from "vitest";
import {
  readRunStatusForWrite,
  refuseLegacyRun,
  type SyncRunStatusFiles,
  writeRunStatus,
  writeRunStatusSync,
} from "../../src/app/runStatusStore.js";
import { LegacyRunRefusedError } from "../../src/domain/errors.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { type FileSystem, FsError } from "../../src/ports/fs.js";
import { readRunStatusFile } from "../../src/schemas/persisted.js";
import { PHAX_RELEASE } from "../../src/schemas/release.js";
import { runStatus, runStatusFile } from "../helpers/runStatusFixture.js";

const runPath = "/state/runs/acme.foo";
const statusPath = `${runPath}/run-status.json`;
const url = (release: string): string => `https://docs.phax.run/schemas/run-status/${release}.json`;

const FIELDS = {
  namespace: "acme",
  shortName: "foo",
  runId: "foo-2026-12-08",
  state: "rate_limited",
  createdAt: "2026-12-08T10:00:00.000Z",
  updatedAt: "2026-12-08T10:05:00.000Z",
  phasesCount: 4,
  currentPhaseIndex: 2,
} as const;

/** The run's status in the current shape, as this phax writes it. */
const current = runStatusFile(FIELDS);
const {
  $schema: _schema,
  security: _security,
  providerPriority: _priority,
  hold,
  ...facts
} = current;

/** The same run, as each earlier phax wrote it: `stamp` names the shape it reads in. */
const LEGACY = [
  { written: "0.33.0", stamp: "0.33.0", document: { $schema: url("0.33.0"), ...facts, hold } },
  { written: "0.26.0", stamp: "0.26.0", document: { $schema: url("0.26.0"), ...facts, hold } },
  { written: "0.17.0", stamp: "0.17.0", document: { $schema: url("0.17.0"), ...facts } },
  { written: "0.1.0", stamp: "0.17.0", document: { $schema: url("0.1.0"), ...facts } },
  { written: "pre-schema", stamp: "pre-schema", document: { version: 1, ...facts } },
] as const;

const legacySentence = (stamp: string): string =>
  [
    `phax ${PHAX_RELEASE} does not write the run state of \`acme.foo\`, because an earlier phax started it`,
    `  its run-status is ${stamp}, and phax 0.46 is the last release that writes it`,
    "help: finish or archive the run with phax 0.46, or start the plan again",
  ].join("\n");

const text = (document: unknown): string => JSON.stringify(document, null, 2);

/** A fake file system holding `content` as the run's run-status.json, unless undefined. */
function filesWith(content: string | undefined) {
  const fs = makeFakeFileSystem();
  if (content !== undefined) fs.impl.setFile(statusPath, content);
  return fs;
}

function run<A, E>(
  effect: Effect.Effect<A, E, FileSystem>,
  fs: ReturnType<typeof makeFakeFileSystem>,
): Promise<Result.Result<A, E>> {
  return Effect.runPromise(Effect.result(effect).pipe(Effect.provide(fs.layer)));
}

function expectLegacyRefusal(result: Result.Result<unknown, unknown>, stamp: string): void {
  if (Result.isSuccess(result)) throw new Error("expected the legacy refusal, got a success");
  const failure = result.failure;
  if (!(failure instanceof LegacyRunRefusedError)) {
    throw new Error(`expected the legacy refusal, got ${String(failure)}`);
  }
  expect(failure).toMatchObject({ run: "acme.foo", stamp, release: PHAX_RELEASE });
  expect(failure.message).toBe(legacySentence(stamp));
}

/** The synchronous files a signal handler gives `writeRunStatusSync`, over a map. */
function syncFiles(content: string | undefined) {
  const files = new Map<string, string>();
  if (content !== undefined) files.set(statusPath, content);
  const writeText = vi.fn((path: string, written: string) => {
    files.set(path, written);
  });
  const ops: SyncRunStatusFiles = { readText: (path) => files.get(path), writeText };
  return { files, ops, writeText };
}

describe("the legacy refusal", () => {
  it("names the run, its stamp, this release and the last release that writes it", () => {
    const error = new LegacyRunRefusedError({
      run: "acme.foo",
      stamp: "0.33.0",
      release: "0.47.0",
    });
    expect(error.message).toBe(
      [
        "phax 0.47.0 does not write the run state of `acme.foo`, because an earlier phax started it",
        "  its run-status is 0.33.0, and phax 0.46 is the last release that writes it",
        "help: finish or archive the run with phax 0.46, or start the plan again",
      ].join("\n"),
    );
  });

  // Not the release before the running one: under 0.48.0 a 0.33.0 run is still finished with 0.46.
  it.each(["0.33.0", "0.26.0", "0.17.0", "pre-schema"] as const)(
    "names phax 0.46 for a %s run under a later release",
    (stamp) => {
      const error = new LegacyRunRefusedError({ run: "acme.foo", stamp, release: "0.48.0" });
      expect(error.message).toContain("phax 0.46 is the last release that writes it");
    },
  );
});

describe.each(LEGACY)("a run-status.json written as $written", ({ stamp, document }) => {
  it(`reads in the ${stamp} shape, never lifted`, () => {
    const read = readRunStatusFile(statusPath, document);
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    expect(read.success).toMatchObject({ kind: "legacy", stamp });
  });

  // ac-legacy-refused
  it("is refused by readRunStatusForWrite with the legacy sentence", async () => {
    const result = await run(readRunStatusForWrite(runPath), filesWith(text(document)));
    expectLegacyRefusal(result, stamp);
  });

  it("is refused by refuseLegacyRun", async () => {
    const result = await run(refuseLegacyRun(runPath), filesWith(text(document)));
    expectLegacyRefusal(result, stamp);
  });

  // ac-legacy-refused
  it("is refused by writeRunStatus, which writes nothing", async () => {
    const fs = filesWith(text(document));
    const result = await run(writeRunStatus(runPath, current), fs);
    expectLegacyRefusal(result, stamp);
    expect(fs.impl.getFile(statusPath)).toBe(text(document));
  });

  it("is refused by writeRunStatusSync, which writes nothing", () => {
    const sync = syncFiles(text(document));
    const result = writeRunStatusSync(sync.ops, runPath, current);
    expectLegacyRefusal(result, stamp);
    expect(sync.writeText).not.toHaveBeenCalled();
    expect(sync.files.get(statusPath)).toBe(text(document));
  });
});

describe("a legacy run-status.json whose shape is damaged", () => {
  const damaged = { $schema: url("0.33.0"), namespace: "acme", shortName: "foo" };

  it("is still refused by its stamp, not reported as unreadable", async () => {
    const result = await run(readRunStatusForWrite(runPath), filesWith(text(damaged)));
    expectLegacyRefusal(result, "0.33.0");
  });

  it("names the run by its folder when the file names none", async () => {
    const result = await run(writeRunStatus(runPath, current), filesWith(text({ version: 1 })));
    expectLegacyRefusal(result, "pre-schema");
  });
});

describe("a run-status.json in the current shape", () => {
  it("is read for a write as the status it holds", async () => {
    const result = await run(readRunStatusForWrite(runPath), filesWith(text(current)));
    expect(result).toEqual(Result.succeed(runStatus(FIELDS)));
  });

  it("passes refuseLegacyRun", async () => {
    const result = await run(refuseLegacyRun(runPath), filesWith(text(current)));
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("is written by writeRunStatus", async () => {
    const fs = filesWith(text(current));
    const next = runStatusFile({ ...FIELDS, state: "running" });
    const result = await run(writeRunStatus(runPath, next), fs);
    expect(Result.isSuccess(result)).toBe(true);
    expect(fs.impl.getFile(statusPath)).toBe(text(next));
  });

  it("is written by writeRunStatusSync", () => {
    const sync = syncFiles(text(current));
    const next = runStatusFile({ ...FIELDS, state: "interrupted" });
    expect(Result.isSuccess(writeRunStatusSync(sync.ops, runPath, next))).toBe(true);
    expect(sync.files.get(statusPath)).toBe(text(next));
  });

  it("without the mode it ran in is unreadable for a write, not legacy", async () => {
    const { security: _missing, ...withoutSecurity } = current;
    const result = await run(readRunStatusForWrite(runPath), filesWith(text(withoutSecurity)));
    if (Result.isSuccess(result)) throw new Error("expected a failure");
    expect(result.failure).toBeInstanceOf(FsError);
  });
});

describe("a run with no readable run-status.json", () => {
  it("is written by writeRunStatus when the file is absent (a run folder being made)", async () => {
    const fs = filesWith(undefined);
    const result = await run(writeRunStatus(runPath, current), fs);
    expect(Result.isSuccess(result)).toBe(true);
    expect(fs.impl.getFile(statusPath)).toBe(text(current));
  });

  it("is written by writeRunStatusSync when the file is absent", () => {
    const sync = syncFiles(undefined);
    expect(Result.isSuccess(writeRunStatusSync(sync.ops, runPath, current))).toBe(true);
    expect(sync.files.get(statusPath)).toBe(text(current));
  });

  it("fails readRunStatusForWrite with an FsError when absent or not JSON", async () => {
    for (const content of [undefined, "{ not json"]) {
      const result = await run(readRunStatusForWrite(runPath), filesWith(content));
      if (Result.isSuccess(result)) throw new Error("expected a failure");
      expect(result.failure).toBeInstanceOf(FsError);
    }
  });

  it("passes refuseLegacyRun, leaving the refusal to the command's own reading", async () => {
    for (const content of [undefined, "{ not json", text({ $schema: current.$schema })]) {
      const result = await run(refuseLegacyRun(runPath), filesWith(content));
      expect(Result.isSuccess(result)).toBe(true);
    }
  });
});
