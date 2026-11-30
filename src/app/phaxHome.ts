// The one point that resolves phax's home: PHAX_HOME when it is set, else ~/.phax. It reads the
// environment and the user's home on every call; nothing is cached at module load, so a moved
// HOME or PHAX_HOME is seen by the next call.
import { statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Effect, Result } from "effect";
import { ConfigValidationError } from "../domain/errors.js";
import { type PhaxHome, invalidPhaxHomeMessage } from "../domain/phaxHome.js";
import { FileSystem } from "../ports/fs.js";
import { decodePhaxHomeVariable, type PhaxHomeVariables } from "../schemas/phaxHome.js";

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
 * ConfigValidationError on path `PHAX_HOME`. The default home is not checked.
 */
export function checkPhaxHome(
  home: PhaxHome,
): Effect.Effect<void, ConfigValidationError, FileSystem> {
  if (home.from === "default") return Effect.void;
  const refused = new ConfigValidationError({
    message: invalidPhaxHomeMessage(home.path),
    path: "PHAX_HOME",
  });
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    let path = home.path;
    for (let hop = 0; hop <= MAX_LINK_HOPS; hop += 1) {
      const entry = yield* fs.entryKind(path).pipe(Effect.mapError(() => refused));
      if (entry.kind === "absent" || entry.kind === "directory") return;
      if (entry.kind !== "symlink") break;
      path = resolve(dirname(path), entry.target);
    }
    yield* Effect.fail(refused);
  });
}

/**
 * phax's home for this call. Unset PHAX_HOME gives `<user home>/.phax`. A set PHAX_HOME must be
 * an absolute path; one that exists must be a directory (symlinks followed). One that does not
 * exist yet is accepted: it is created on first write. Anything else is a ConfigValidationError
 * on path `PHAX_HOME`.
 */
export function resolvePhaxHome(
  env: NodeJS.ProcessEnv = process.env,
  userHome: string = homedir(),
): Result.Result<PhaxHome, ConfigValidationError> {
  const raw = env["PHAX_HOME"];
  const decoded = decodePhaxHomeVariable(raw);
  if (Result.isFailure(decoded)) return refuse(raw ?? "");
  const variable = decoded.success;
  if (variable.kind === "unset")
    return Result.succeed({ path: join(userHome, ".phax"), from: "default" });
  let isDirectoryOrAbsent: boolean;
  try {
    const stat = statSync(variable.path, { throwIfNoEntry: false });
    isDirectoryOrAbsent = stat === undefined || stat.isDirectory();
  } catch {
    // ENOTDIR (a parent is a file), EACCES, ELOOP: not a usable directory.
    isDirectoryOrAbsent = false;
  }
  if (!isDirectoryOrAbsent) return refuse(variable.path);
  return Result.succeed({ path: variable.path, from: "PHAX_HOME" });
}

function refuse(value: string): Result.Result<never, ConfigValidationError> {
  return Result.fail(
    new ConfigValidationError({ message: invalidPhaxHomeMessage(value), path: "PHAX_HOME" }),
  );
}
