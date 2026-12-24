import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeRootedNodeFileSystemLayer } from "../../src/infra/fs.js";
import { createPrivateWriteStream } from "../../src/infra/privateFiles.js";
import { FileSystem, type FileSystemOps } from "../../src/ports/fs.js";

// What the private state root leaves alone, and how tightening behaves, under umask 022.

let previousUmask = 0;
let base = "";
let stateRoot = "";

beforeEach(() => {
  previousUmask = process.umask(0o022);
  base = realpathSync(mkdtempSync(join(tmpdir(), "phax-private-files-")));
  stateRoot = join(base, "state");
});

afterEach(() => {
  process.umask(previousUmask);
});

function modeOf(path: string): number {
  return lstatSync(path).mode & 0o777;
}

function run<A>(effect: (fs: FileSystemOps) => Effect.Effect<A, unknown>): Promise<A> {
  const layer = makeRootedNodeFileSystemLayer(base, { privateRoot: stateRoot });
  return Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem;
      return yield* effect(fs);
    }).pipe(Effect.provide(layer)),
  );
}

describe("private files", () => {
  it("writes outside the private root keep the umask's modes", async () => {
    const outside = join(base, "elsewhere", "deep");
    await run((fs) =>
      Effect.gen(function* () {
        yield* fs.mkdirp(outside);
        yield* fs.writeAtomic(join(outside, "a.txt"), "a");
        yield* fs.appendLine(join(outside, "b.log"), "b");
        yield* fs.createExclusive(join(outside, "c.txt"), "c");
      }),
    );

    expect(modeOf(join(base, "elsewhere"))).toBe(0o755);
    expect(modeOf(outside)).toBe(0o755);
    expect(modeOf(join(outside, "a.txt"))).toBe(0o644);
    expect(modeOf(join(outside, "b.log"))).toBe(0o644);
    expect(modeOf(join(outside, "c.txt"))).toBe(0o644);
  });

  it("makes a private root that already grants others access private when writing in it", async () => {
    mkdirSync(stateRoot);
    chmodSync(stateRoot, 0o755);

    await run((fs) => fs.writeAtomic(join(stateRoot, "runs", "x.txt"), "x"));

    expect(modeOf(stateRoot)).toBe(0o700);
    expect(modeOf(join(stateRoot, "runs"))).toBe(0o700);
    expect(modeOf(join(stateRoot, "runs", "x.txt"))).toBe(0o600);
  });

  it("answers false and changes nothing for a folder that is already private", async () => {
    const folder = join(stateRoot, "runs", "r1");
    mkdirSync(folder, { recursive: true });
    chmodSync(stateRoot, 0o700);
    chmodSync(folder, 0o700);
    const file = join(folder, "log");
    writeFileSync(file, "x");
    // A loose file inside a private folder is left to the folder's mode: nothing is walked.
    chmodSync(file, 0o644);

    const changed = await run((fs) => fs.tightenPrivate(folder));

    expect(changed).toBe(false);
    expect(modeOf(folder)).toBe(0o700);
    expect(modeOf(file)).toBe(0o644);
  });

  it("answers false for a folder that does not exist", async () => {
    const changed = await run((fs) => fs.tightenPrivate(join(stateRoot, "runs", "absent")));

    expect(changed).toBe(false);
  });

  it("never follows a symlink when it tightens", async () => {
    const folder = join(stateRoot, "runs", "r1");
    mkdirSync(folder, { recursive: true });
    chmodSync(folder, 0o755);
    const outside = join(base, "outside.txt");
    writeFileSync(outside, "secret");
    chmodSync(outside, 0o644);
    symlinkSync(outside, join(folder, "link"));

    const changed = await run((fs) => fs.tightenPrivate(folder));

    expect(changed).toBe(true);
    expect(modeOf(folder)).toBe(0o700);
    expect(modeOf(outside)).toBe(0o644);
  });

  it("ends a transcript stream at 0600 over an existing 0644 file", async () => {
    const folder = join(stateRoot, "runs", "r1");
    mkdirSync(folder, { recursive: true });
    const transcript = join(folder, "output.jsonl");
    writeFileSync(transcript, "old\n");
    chmodSync(transcript, 0o644);

    const stream = createPrivateWriteStream(transcript);
    await new Promise<void>((resolve, reject) => {
      stream.on("error", reject);
      stream.end("new\n", () => resolve());
    });

    expect(modeOf(transcript)).toBe(0o600);
  });
});
