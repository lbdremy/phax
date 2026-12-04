import { Effect, Result } from "effect";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { FileSystem, type FileSystemOps, FsError } from "../../src/ports/fs.js";
import { removeTempDir } from "../helpers/tempGit.js";

// One suite, run against the fake and the real filesystem: `appendFrom` puts
// a file's bytes, exactly, at the end of another, creating it when absent,
// refuses a missing source without touching the target, and resolves both of
// its paths against the root of a rooted view.

interface World {
  readonly root: string;
  readonly ops: FileSystemOps;
  readonly write: (path: string, bytes: Uint8Array) => void;
  /** The file's bytes, or undefined when nothing is there. */
  readonly read: (path: string) => Uint8Array | undefined;
  readonly dispose: () => void;
}

function fakeWorld(): World {
  const { impl } = makeFakeFileSystem();
  impl.addDir("/w");
  return {
    root: "/w",
    ops: impl,
    write: (path, bytes) => Effect.runSync(impl.writeAtomicBytes(path, bytes)),
    read: (path) => {
      const result = Effect.runSync(Effect.result(impl.readBytes(path)));
      return Result.isSuccess(result) ? result.success : undefined;
    },
    dispose: () => {},
  };
}

function nodeWorld(): World {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "phax-append-from-")));
  return {
    root,
    ops: Effect.runSync(
      Effect.flatMap(FileSystem, (fs) => Effect.succeed(fs)).pipe(
        Effect.provide(NodeFileSystemLayer),
      ),
    ),
    write: (path, bytes) => writeFileSync(path, bytes),
    read: (path) => (existsSync(path) ? new Uint8Array(readFileSync(path)) : undefined),
    dispose: () => removeTempDir(root),
  };
}

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

let world: World | undefined;

afterEach(() => {
  world?.dispose();
  world = undefined;
});

describe.each([
  ["fake", fakeWorld],
  ["node", nodeWorld],
])("FileSystem.appendFrom (%s)", (_name, make) => {
  it("appends the source's bytes to the end of an existing target", async () => {
    world = make();
    const target = join(world.root, "step.log");
    const source = join(world.root, "step.log.producer-1.tmp");
    world.write(target, text("$ gen | check\n"));
    world.write(source, text("report line 1\nreport line 2\n"));

    await Effect.runPromise(world.ops.appendFrom(target, source));

    expect(world.read(target)).toEqual(text("$ gen | check\nreport line 1\nreport line 2\n"));
    expect(world.read(source)).toEqual(text("report line 1\nreport line 2\n"));
  });

  it("creates an absent target holding the source's bytes", async () => {
    world = make();
    const target = join(world.root, "logs", "step.log");
    const source = join(world.root, "copy.tmp");
    world.write(source, text("whole report"));

    await Effect.runPromise(world.ops.appendFrom(target, source));

    expect(world.read(target)).toEqual(text("whole report"));
  });

  it("leaves an existing target as it was, and creates an absent one empty, for an empty source", async () => {
    world = make();
    const existing = join(world.root, "existing.log");
    const absent = join(world.root, "absent.log");
    const source = join(world.root, "empty.tmp");
    world.write(existing, text("kept\n"));
    world.write(source, new Uint8Array());

    await Effect.runPromise(world.ops.appendFrom(existing, source));
    await Effect.runPromise(world.ops.appendFrom(absent, source));

    expect(world.read(existing)).toEqual(text("kept\n"));
    expect(world.read(absent)).toEqual(new Uint8Array());
  });

  it("copies bytes that are not UTF-8 exactly", async () => {
    world = make();
    const target = join(world.root, "step.log");
    const source = join(world.root, "copy.tmp");
    world.write(target, Uint8Array.from([0x41, 0x0a]));
    world.write(source, Uint8Array.from([0xff, 0xfe, 0xc3, 0x00, 0x42]));

    await Effect.runPromise(world.ops.appendFrom(target, source));

    expect(world.read(target)).toEqual(Uint8Array.from([0x41, 0x0a, 0xff, 0xfe, 0xc3, 0x00, 0x42]));
  });

  it("refuses a missing source with an FsError, leaving the target untouched", async () => {
    world = make();
    const existing = join(world.root, "existing.log");
    const absent = join(world.root, "absent.log");
    const missing = join(world.root, "missing.tmp");
    world.write(existing, text("kept\n"));

    const onExisting = await Effect.runPromise(
      Effect.result(world.ops.appendFrom(existing, missing)),
    );
    const onAbsent = await Effect.runPromise(Effect.result(world.ops.appendFrom(absent, missing)));

    for (const result of [onExisting, onAbsent]) {
      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) expect(result.failure).toBeInstanceOf(FsError);
    }
    expect(world.read(existing)).toEqual(text("kept\n"));
    expect(world.read(absent)).toBeUndefined();
  });

  it("resolves both relative paths against the root of a rooted view", async () => {
    world = make();
    world.write(join(world.root, "step.log"), text("head\n"));
    world.write(join(world.root, "copy.tmp"), text("tail\n"));
    const rooted = world.ops.rootedAt(world.root);

    await Effect.runPromise(rooted.appendFrom("step.log", "copy.tmp"));

    expect(world.read(join(world.root, "step.log"))).toEqual(text("head\ntail\n"));
  });

  // The rooted view confines a relative path as every other method does: it
  // reads under its root only, never a same-named file beside it.
  it("refuses, in a rooted view, a relative source found only outside the root", async () => {
    world = make();
    const nested = join(world.root, "nested");
    world.write(join(world.root, "copy.tmp"), text("outside\n"));
    const rooted = world.ops.rootedAt(nested);
    await Effect.runPromise(world.ops.mkdirp(nested));

    const result = await Effect.runPromise(
      Effect.result(rooted.appendFrom("step.log", "copy.tmp")),
    );

    expect(Result.isFailure(result)).toBe(true);
    expect(world.read(join(nested, "step.log"))).toBeUndefined();
    expect(world.read(join(world.root, "copy.tmp"))).toEqual(text("outside\n"));
  });
});
