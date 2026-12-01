// Acceptance for the usable home: the home check succeeds with the home it checked, its path and
// origin, for the default home (read from nothing on disk), a PHAX_HOME naming an existing
// directory and a PHAX_HOME naming a path that does not exist yet. Marked as expected failures
// until the home check returns its proof (phase-04).
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";
import { checkPhaxHome, phaxHomeOf } from "../../src/app/phaxHome.js";
import { FakeFileSystemImpl } from "../../src/infra/fakes/fs.js";
import { type EntryKind, FileSystem, type FsError } from "../../src/ports/fs.js";

/** The fake FileSystem, recording every path the home check asks the kind of. */
class EntryKindRecordingFileSystem extends FakeFileSystemImpl {
  readonly entryKindCalls: string[] = [];
  override entryKind(path: string): Effect.Effect<EntryKind, FsError> {
    this.entryKindCalls.push(path);
    return super.entryKind(path);
  }
}

const USER_HOME = "/u";

function recordingFs(): {
  readonly fs: EntryKindRecordingFileSystem;
  readonly layer: Layer.Layer<FileSystem>;
} {
  const fs = new EntryKindRecordingFileSystem();
  return { fs, layer: Layer.succeed(FileSystem, fs) };
}

describe("checkPhaxHome yields a usable home", () => {
  it.fails("the default home is usable as <user home>/.phax, with no disk read", async () => {
    const { fs, layer } = recordingFs();
    const home = phaxHomeOf({}, USER_HOME);
    const usable = await Effect.runPromise(checkPhaxHome(home).pipe(Effect.provide(layer)));
    expect(usable).toEqual({ path: "/u/.phax", from: "default" });
    expect(fs.entryKindCalls).toEqual([]);
  });

  it.fails("a PHAX_HOME naming an existing directory is usable as that path", async () => {
    const { fs, layer } = recordingFs();
    const directory = "/srv/phax-home";
    fs.addDir(directory);
    const home = phaxHomeOf({ PHAX_HOME: directory }, USER_HOME);
    const usable = await Effect.runPromise(checkPhaxHome(home).pipe(Effect.provide(layer)));
    expect(usable).toEqual({ path: directory, from: "PHAX_HOME" });
    expect(fs.entryKindCalls).toEqual([directory]);
  });

  it.fails("a PHAX_HOME naming an absent path is usable as that path", async () => {
    const { fs, layer } = recordingFs();
    const absent = "/srv/not-yet-created";
    const home = phaxHomeOf({ PHAX_HOME: absent }, USER_HOME);
    const usable = await Effect.runPromise(checkPhaxHome(home).pipe(Effect.provide(layer)));
    expect(usable).toEqual({ path: absent, from: "PHAX_HOME" });
    expect(fs.entryKindCalls).toEqual([absent]);
  });
});
