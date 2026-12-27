import { Effect } from "effect";
import { posix, win32 } from "node:path";
import { type DoctrineKind, projectDoctrinePath } from "../domain/doctrine/kinds.js";
import type { DoctrineInForce, SessionDoctrineFile } from "../domain/doctrine/instructions.js";
import { DoctrineRefusedError } from "../domain/errors.js";
import { FileSystem, type EntryKind } from "../ports/fs.js";

// The doctrine a session follows, decided once before any agent starts: the
// project's `.phax/doctrine/<kind>.md` when the working tree holds one, else
// the kind's default doctrine skill, then the `--doctrine` file when one was
// given. No file outside the repository is ever read as a doctrine: a symbolic
// link on either path is refused, never followed, and so is a `--doctrine`
// path that leaves the repository.

/**
 * Where the project doctrine is read from. Today only the working tree; the
 * review reads it from the run base's tree in git, a second variant.
 */
type DoctrineLocation = { readonly kind: "working-tree" };

interface ResolveSessionDoctrineInput {
  readonly kind: DoctrineKind;
  /** The kind's default doctrine skill, by name, with its text verbatim: what stands without a project doctrine. */
  readonly defaultDoctrine: { readonly name: string; readonly text: string };
  /** The `--doctrine` path, repository-relative (POSIX separators), or null without one. */
  readonly sessionFile: string | null;
  /** Where the project doctrine is read from: the working tree, the only place today. */
  readonly at: DoctrineLocation;
}

/** The doctrine in force and the session doctrine file, ready for `sessionInstructions`. */
interface ResolvedSessionDoctrine {
  readonly doctrine: DoctrineInForce;
  readonly sessionFile: SessionDoctrineFile | null;
}

const PROJECT_HELP = (path: string): string =>
  `help: make \`${path}\` a regular file that holds the doctrine, or delete it to follow phax's default doctrine`;

function projectRefusal(
  path: string,
  reason: DoctrineRefusedError["reason"],
  why: string,
): DoctrineRefusedError {
  return new DoctrineRefusedError({
    path,
    reason,
    message: `the doctrine \`${path}\` ${why}\n${PROJECT_HELP(path)}`,
  });
}

function fileRefusal(
  path: string,
  reason: DoctrineRefusedError["reason"],
  why: string,
  help: string,
): DoctrineRefusedError {
  return new DoctrineRefusedError({
    path,
    reason,
    message: `the doctrine file \`${path}\` ${why}\nhelp: ${help}`,
  });
}

const messageOf = (error: { readonly message: string }): string => error.message;

/** Whether `text` holds nothing but whitespace. */
const isBlank = (text: string): boolean => text.trim() === "";

/** The kind of entry at `path`, lstat'ed; an lstat that fails is the reason it cannot be read. */
function lstat(
  path: string,
  unreadable: (cause: string) => DoctrineRefusedError,
): Effect.Effect<EntryKind, DoctrineRefusedError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    return yield* fs.entryKind(path).pipe(Effect.mapError((e) => unreadable(messageOf(e))));
  });
}

/** The text of the regular file at `path`, refused when it cannot be read or holds only whitespace. */
function readDoctrineText(
  path: string,
  refuse: {
    readonly unreadable: (cause: string) => DoctrineRefusedError;
    readonly empty: () => DoctrineRefusedError;
  },
): Effect.Effect<string, DoctrineRefusedError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const text = yield* fs
      .readText(path)
      .pipe(Effect.mapError((e) => refuse.unreadable(messageOf(e))));
    if (isBlank(text)) return yield* Effect.fail(refuse.empty());
    return text;
  });
}

/**
 * The project doctrine of `kind` in the working tree, or null when the place is
 * absent. `.phax`, `.phax/doctrine` and the place are each lstat'ed: a symbolic
 * link at any of them is refused, never followed, and so is a place that is a
 * folder or any other entry that is not a regular file.
 */
function projectDoctrineInWorkingTree(
  kind: DoctrineKind,
): Effect.Effect<DoctrineInForce | null, DoctrineRefusedError, FileSystem> {
  return Effect.gen(function* () {
    const place = projectDoctrinePath(kind);
    const unreadable = (cause: string) =>
      projectRefusal(place, "unreadable", `cannot be read: ${cause}`);
    for (const folder of [".phax", ".phax/doctrine"]) {
      const entry = yield* lstat(folder, unreadable);
      if (entry.kind === "symlink") {
        return yield* Effect.fail(
          projectRefusal(
            place,
            "not-regular",
            `is not a regular file: \`${folder}\` is a symbolic link`,
          ),
        );
      }
      // Nothing there, or no folder to hold it: the place is absent.
      if (entry.kind !== "directory") return null;
    }
    const entry = yield* lstat(place, unreadable);
    switch (entry.kind) {
      case "absent":
        return null;
      case "file":
        break;
      case "symlink":
        return yield* Effect.fail(
          projectRefusal(place, "not-regular", "is not a regular file: it is a symbolic link"),
        );
      case "directory":
        return yield* Effect.fail(
          projectRefusal(place, "not-regular", "is not a regular file: it is a folder"),
        );
      case "other":
        return yield* Effect.fail(projectRefusal(place, "not-regular", "is not a regular file"));
    }
    const text = yield* readDoctrineText(place, {
      unreadable,
      empty: () => projectRefusal(place, "empty", "is empty"),
    });
    return { kind: "project", path: place, text };
  });
}

/** Whether a repository-relative path leaves the repository: absolute, or `..` first once normalized. */
function leavesRepository(normalized: string): boolean {
  return (
    posix.isAbsolute(normalized) ||
    win32.isAbsolute(normalized) ||
    normalized === ".." ||
    normalized.startsWith("../")
  );
}

/**
 * The `--doctrine` file at the repository-relative `given`. A path that leaves
 * the repository is refused. Each component of the path is lstat'ed from the
 * repository root: a symbolic link anywhere on it is refused, never followed,
 * and so is a last component that is not a regular file. Then it is read and
 * checked as the project doctrine is.
 */
function sessionDoctrineFile(
  given: string,
): Effect.Effect<SessionDoctrineFile, DoctrineRefusedError, FileSystem> {
  return Effect.gen(function* () {
    const path = posix.normalize(given);
    if (leavesRepository(path)) {
      return yield* Effect.fail(
        fileRefusal(
          given,
          "outside-repository",
          "is outside the repository",
          "copy the file into the repository and pass its path there, since the record names it by its repository path",
        ),
      );
    }
    const unreadable = (cause: string) =>
      fileRefusal(
        path,
        "unreadable",
        `cannot be read: ${cause}`,
        "pass the path of a readable file in the repository",
      );
    const notRegular = (why: string) =>
      fileRefusal(
        path,
        "not-regular",
        `is not a regular file: ${why}`,
        "pass the path of the regular file itself, with no symbolic link on it",
      );
    const components = path.split("/").filter((part) => part !== "" && part !== ".");
    if (components.length === 0) {
      return yield* Effect.fail(notRegular("it is the repository's root folder"));
    }
    for (let index = 0; index < components.length; index++) {
      const at = components.slice(0, index + 1).join("/");
      const last = index === components.length - 1;
      const entry = yield* lstat(at, unreadable);
      if (entry.kind === "absent") {
        return yield* Effect.fail(
          unreadable(last ? "it does not exist" : `\`${at}\` does not exist`),
        );
      }
      if (entry.kind === "symlink") {
        return yield* Effect.fail(
          notRegular(last ? "it is a symbolic link" : `\`${at}\` is a symbolic link`),
        );
      }
      if (!last && entry.kind !== "directory") {
        return yield* Effect.fail(unreadable(`\`${at}\` is not a folder`));
      }
      if (last && entry.kind === "directory") {
        return yield* Effect.fail(notRegular("it is a folder"));
      }
      if (last && entry.kind === "other") {
        return yield* Effect.fail(notRegular("it is neither a regular file nor a folder"));
      }
    }
    const text = yield* readDoctrineText(path, {
      unreadable,
      empty: () =>
        fileRefusal(
          path,
          "empty",
          "is empty",
          "write the doctrine in it, or leave out `--doctrine`",
        ),
    });
    return { path, text };
  });
}

/**
 * The doctrine a session of `kind` follows, decided before any agent starts,
 * over a `FileSystem` rooted at the repository: the project's
 * `.phax/doctrine/<kind>.md` when the working tree holds one, else the default
 * doctrine; then the `--doctrine` file when one was given. Fails with
 * `DoctrineRefusedError` when either is empty, not a regular file (a symbolic
 * link on its path included), cannot be read, or, for the `--doctrine` file,
 * lies outside the repository. Reads nothing else and writes nothing.
 */
export function resolveSessionDoctrine(
  input: ResolveSessionDoctrineInput,
): Effect.Effect<ResolvedSessionDoctrine, DoctrineRefusedError, FileSystem> {
  return Effect.gen(function* () {
    const project = yield* projectDoctrineInWorkingTree(input.kind);
    const doctrine: DoctrineInForce = project ?? {
      kind: "default",
      name: input.defaultDoctrine.name,
      text: input.defaultDoctrine.text,
    };
    const sessionFile =
      input.sessionFile === null ? null : yield* sessionDoctrineFile(input.sessionFile);
    return { doctrine, sessionFile };
  });
}
