// The one point that resolves phax's home: PHAX_HOME as the runner decoded it from the program's
// variables when it is set, else ~/.phax. It never reads the process environment: the program
// preflight checks the home once per call (checkPhaxHome) and hands its UsableHome to the command's
// run, which hands it to every loader that needs it.
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Effect } from "effect";
import { ConfigValidationError } from "../domain/errors.js";
import { type PhaxHome, invalidPhaxHomeMessage } from "../domain/phaxHome.js";
import { FileSystem } from "../ports/fs.js";
import type { PhaxHomeVariables } from "../schemas/phaxHome.js";
import { definePreflight, type Proof } from "./proof.js";

/** The proof that a home was checked: the home checkPhaxHome checked, as it checked it. Every app
 *  function that reads or writes under the home takes one, so none reads an unchecked home. */
export type UsableHome = Proof<PhaxHome, "UsableHome">;

/** How root help, the catalogue and the usage spec name the default home. */
export const PHAX_HOME_DEFAULT_NOTE = "~/.phax";

/** The most symbolic links checkPhaxHome follows from a PHAX_HOME path, as the kernel's ELOOP. */
const MAX_LINK_HOPS = 40;

/**
 * phax's home from its program variables as the runner decoded them: an unset PHAX_HOME gives
 * `<user home>/.phax` from default, a set one its path from PHAX_HOME. The decode has already
 * refused an empty or relative value; whether the path is usable is checkPhaxHome's to say. The
 * one place that reads the decoded PHAX_HOME field.
 */
export function phaxHomeOf(
  env: (typeof PhaxHomeVariables)["Type"],
  userHome: string = homedir(),
): PhaxHome {
  const chosen = env["PHAX_HOME"];
  return chosen === undefined
    ? { path: join(userHome, ".phax"), from: "default" }
    : { path: chosen, from: "PHAX_HOME" };
}

/**
 * Checks a home PHAX_HOME chose: what is there, symbolic links followed (a relative target read
 * from the link's folder, at most 40 hops), must be nothing yet (it is created on first write) or
 * a directory. A file, anything else, a longer chain of links or an unreadable path is a
 * ConfigValidationError on path `PHAX_HOME`. The default home is not checked. Succeeds with the
 * home it checked, as a UsableHome: the only way to one.
 */
export const checkPhaxHome = definePreflight<PhaxHome, "UsableHome">()((
  home: PhaxHome,
): Effect.Effect<PhaxHome, ConfigValidationError, FileSystem> => {
  if (home.from === "default") return Effect.succeed(home);
  const refused = new ConfigValidationError({
    message: invalidPhaxHomeMessage(home.path),
    path: "PHAX_HOME",
  });
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    let path = home.path;
    for (let hop = 0; hop <= MAX_LINK_HOPS; hop += 1) {
      const entry = yield* fs.entryKind(path).pipe(Effect.mapError(() => refused));
      if (entry.kind === "absent" || entry.kind === "directory") return home;
      if (entry.kind !== "symlink") break;
      path = resolve(dirname(path), entry.target);
    }
    return yield* Effect.fail(refused);
  });
});
