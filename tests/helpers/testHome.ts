// The phax home a test hands a loader or a use case: a value, never a read of the process
// environment. A command takes its home from the program preflight, which checked it; a test that
// calls a loader or a use case directly obtains one here, through the very same check. No test
// builds a UsableHome any other way.
import { Effect, Layer } from "effect";
import { checkPhaxHome, type UsableHome } from "../../src/app/phaxHome.js";
import type { PhaxHome } from "../../src/domain/phaxHome.js";
import { FakeFileSystemImpl } from "../../src/infra/fakes/fs.js";
import { FileSystem } from "../../src/ports/fs.js";

/** `home` as the real checkPhaxHome answers it, checked over an empty fake FileSystem (where a
 *  PHAX_HOME path is absent, which the check accepts; the default home is not read): the home a
 *  test hands a loader, whatever the disk holds at its path. */
export function checkedHome(home: PhaxHome): UsableHome {
  return Effect.runSync(
    checkPhaxHome(home).pipe(Effect.provide(Layer.succeed(FileSystem, new FakeFileSystemImpl()))),
  );
}

/** The phax home at `path`, as PHAX_HOME would name it, checked by checkedHome. */
export function testHome(path: string): UsableHome {
  return checkedHome({ path, from: "PHAX_HOME" });
}
