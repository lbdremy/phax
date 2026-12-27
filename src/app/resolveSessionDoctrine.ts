import { Effect, Result } from "effect";
import { posix, win32 } from "node:path";
import {
  type DecideKind,
  type DoctrineKind,
  projectDoctrinePath,
} from "../domain/doctrine/kinds.js";
import type { DoctrineInForce, SessionDoctrineFile } from "../domain/doctrine/instructions.js";
import { decidePrincipleIds } from "../domain/doctrine/principles.js";
import { DecideRefusedError, DoctrineRefusedError } from "../domain/errors.js";
import { FileSystem, type EntryKind } from "../ports/fs.js";
import { Git, type GitTreeEntry } from "../ports/git.js";

// The doctrine a session follows, decided once before any agent starts: the
// project's `.phax/doctrine/<kind>.md` when the working tree holds one (or, for
// the review, when the run base's tree does), else the kind's default doctrine
// skill, then the `--doctrine` file when one was given. No file outside the
// repository is ever read as a doctrine: a symbolic link on either path is
// refused, never followed, and so is a `--doctrine` path that leaves the
// repository. The review never reads a worktree, so no phase can change the
// doctrine that reviews it.

/** A spec or plan session: the project doctrine is read from the working tree. */
interface WorkingTreeDoctrineInput {
  readonly kind: Exclude<DoctrineKind, "review" | DecideKind>;
  /** The kind's default doctrine skill, by name, with its text verbatim: what stands without a project doctrine. */
  readonly defaultDoctrine: { readonly name: string; readonly text: string };
  /** The `--doctrine` path, repository-relative (POSIX separators), or null without one. */
  readonly sessionFile: string | null;
  readonly at: { readonly kind: "working-tree" };
}

/**
 * A decide session: the project doctrine is read from the working tree, as for
 * a spec or plan session, and the answer also holds the ids a verdict may cite.
 */
interface DecideDoctrineInput extends Omit<WorkingTreeDoctrineInput, "kind"> {
  readonly kind: DecideKind;
}

/**
 * The code review: the project doctrine is read from the run base's tree in
 * git, never from a worktree or a phase's branch, and a review takes no
 * session doctrine file.
 */
interface RunBaseDoctrineInput {
  readonly kind: "review";
  /** The default review doctrine skill, by name, with its text verbatim. */
  readonly defaultDoctrine: { readonly name: string; readonly text: string };
  readonly at: {
    readonly kind: "run-base";
    /** A directory of the repository, where git runs. */
    readonly cwd: string;
    /** The run base's commit, or null when the run records none. */
    readonly base: string | null;
    /** The final phase's branch, compared with the base to tell whether the run changed the doctrine. */
    readonly tip: string;
  };
}

/** The doctrine in force and the session doctrine file, ready for `sessionInstructions`. */
interface ResolvedSessionDoctrine {
  readonly doctrine: DoctrineInForce;
  readonly sessionFile: SessionDoctrineFile | null;
}

/**
 * A decide session's doctrine: the doctrine in force and the session file, and
 * the ids a verdict may cite — those of the text sent, the doctrine in force's
 * then the session file's.
 */
interface ResolvedDecideDoctrine extends ResolvedSessionDoctrine {
  readonly principleIds: ReadonlySet<string>;
}

/**
 * Which review doctrine a code review follows, and what the operator is told
 * about it. In memory only.
 */
export interface CodeReviewDoctrineFact {
  readonly source: "project" | "default";
  /** The run base's abbreviated sha, or null when the run records no base. */
  readonly baseShort: string | null;
  /** Whether the run added, changed (mode or content) or removed the doctrine between the base and the final phase's branch. */
  readonly changedByRun: boolean;
  /**
   * False when the base's tree could not be read: the default stands, and the
   * operator is told so rather than shown a project without a doctrine.
   */
  readonly baseReadable: boolean;
}

/** The review doctrine in force, with the fact the review reports about it. */
interface ResolvedRunBaseDoctrine extends ResolvedSessionDoctrine {
  readonly sessionFile: null;
  readonly fact: CodeReviewDoctrineFact;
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

/**
 * A refusal of the review doctrine the run base holds. The review reads the
 * commit the run started from, so no edit of the working tree and no retry
 * changes the answer: the help says what does.
 */
function runBaseRefusal(
  path: string,
  reason: "empty" | "not-regular",
  why: string,
): DoctrineRefusedError {
  return new DoctrineRefusedError({
    path,
    reason,
    message: `the doctrine \`${path}\` ${why}\nhelp: a review reads its doctrine from the commit the run started from, so changing the file now does not help this run; commit a regular file that holds the doctrine, or delete it to follow phax's default doctrine, then start a new run from that commit`,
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

/** A tree entry's mode that is a regular file: the only entry read as a doctrine. */
const isRegularMode = (mode: string): boolean => mode === "100644" || mode === "100755";

/** What a tree entry is, as a refusal says it: git's modes for a link, a submodule or a folder. */
function entryName(mode: string): string {
  if (mode === "120000") return "a symbolic link";
  if (mode === "160000") return "a submodule";
  if (mode === "040000") return "a folder";
  return "not a regular file";
}

/** The base's entry at the place, as the review reads it from the base's tree. */
type BaseEntry =
  | { readonly kind: "unreadable" }
  | { readonly kind: "absent" }
  | { readonly kind: "entry"; readonly entry: GitTreeEntry }
  | { readonly kind: "not-regular"; readonly why: string };

/**
 * The entry at `place` in the tree of `treeish`, or why it is no doctrine. A
 * listing (`git ls-tree -r`) names no folder, so a folder at the place shows as
 * entries under it; a symbolic link or a submodule at `.phax` or
 * `.phax/doctrine` is refused as it is in the working tree.
 */
function baseEntryAt(
  cwd: string,
  treeish: string,
  place: string,
): Effect.Effect<BaseEntry, never, Git> {
  return Effect.gen(function* () {
    const git = yield* Git;
    const listed = yield* Effect.result(git.readTree(cwd, treeish));
    if (Result.isFailure(listed)) return { kind: "unreadable" };
    const entries = listed.success;
    for (const folder of [".phax", ".phax/doctrine"]) {
      const atFolder = entries.find((e) => e.path === folder);
      if (atFolder !== undefined && atFolder.mode !== "040000") {
        return isRegularMode(atFolder.mode)
          ? { kind: "absent" }
          : { kind: "not-regular", why: `\`${folder}\` is ${entryName(atFolder.mode)}` };
      }
    }
    const entry = entries.find((e) => e.path === place);
    if (entry !== undefined) return { kind: "entry", entry };
    if (entries.some((e) => e.path.startsWith(`${place}/`))) {
      return { kind: "not-regular", why: "it is a folder" };
    }
    return { kind: "absent" };
  });
}

/** What stands at the place, to compare the base with the final phase's branch; null when absent. */
function identityOf(read: BaseEntry): string | null {
  if (read.kind === "entry") return `${read.entry.mode} ${read.entry.oid}`;
  if (read.kind === "not-regular") return `not-regular: ${read.why}`;
  return null;
}

/** The review's answer: the doctrine in force, no session file, and the fact naming its source. */
function runBaseAnswer(
  doctrine: DoctrineInForce,
  fact: Omit<CodeReviewDoctrineFact, "source">,
): ResolvedRunBaseDoctrine {
  return { doctrine, sessionFile: null, fact: { source: doctrine.kind, ...fact } };
}

/**
 * The review doctrine as the run base's tree holds it: a regular blob (100644,
 * 100755) at `.phax/doctrine/review.md`, else the default. A symbolic link, a
 * submodule or a folder there is refused, never followed; so is a blob that
 * holds only whitespace or cannot be read. A base whose tree cannot be read
 * leaves the default standing and says so in the fact: phax cannot tell there
 * whether the project has a doctrine. The final phase's branch is read
 * only to report whether the run changed the place. Never reads a worktree.
 */
function projectDoctrineAtRunBase(
  input: RunBaseDoctrineInput,
): Effect.Effect<ResolvedRunBaseDoctrine, DoctrineRefusedError, Git> {
  return Effect.gen(function* () {
    const git = yield* Git;
    const { cwd, base, tip } = input.at;
    const place = projectDoctrinePath("review");
    const defaultDoctrine: DoctrineInForce = { kind: "default", ...input.defaultDoctrine };
    const answer = runBaseAnswer;
    if (base === null || base === "") {
      return answer(defaultDoctrine, { baseShort: null, changedByRun: false, baseReadable: true });
    }
    const baseShort = base.slice(0, 7);
    const atBase = yield* baseEntryAt(cwd, base, place);
    if (atBase.kind === "not-regular") {
      return yield* Effect.fail(
        runBaseRefusal(
          place,
          "not-regular",
          `is not a regular file at the run base ${baseShort}: ${atBase.why}`,
        ),
      );
    }
    const atTip = yield* baseEntryAt(cwd, tip, place);
    const changedByRun =
      atBase.kind !== "unreadable" &&
      atTip.kind !== "unreadable" &&
      identityOf(atBase) !== identityOf(atTip);
    if (atBase.kind === "unreadable") {
      return answer(defaultDoctrine, { baseShort, changedByRun: false, baseReadable: false });
    }
    if (atBase.kind === "absent") {
      return answer(defaultDoctrine, { baseShort, changedByRun, baseReadable: true });
    }
    if (!isRegularMode(atBase.entry.mode)) {
      return yield* Effect.fail(
        runBaseRefusal(
          place,
          "not-regular",
          `is not a regular file at the run base ${baseShort}: it is ${entryName(atBase.entry.mode)}`,
        ),
      );
    }
    const bytes = yield* Effect.result(git.readBlob(cwd, atBase.entry.oid));
    // The tree names the doctrine, so the project has one: the default must not stand in for it.
    if (Result.isFailure(bytes)) {
      return yield* Effect.fail(
        new DoctrineRefusedError({
          path: place,
          reason: "unreadable",
          message: `the doctrine \`${place}\` cannot be read at the run base ${baseShort}: ${messageOf(bytes.failure)}\nhelp: run \`git fsck\` to check the repository's objects, then review the run again`,
        }),
      );
    }
    const text = new TextDecoder().decode(bytes.success);
    if (isBlank(text)) {
      return yield* Effect.fail(
        runBaseRefusal(place, "empty", `is empty at the run base ${baseShort}`),
      );
    }
    return answer(
      { kind: "project", path: place, text },
      {
        baseShort,
        changedByRun,
        baseReadable: true,
      },
    );
  });
}

/**
 * The doctrine a session of `kind` follows, decided before any agent starts.
 *
 * From the working tree (spec, plan, decide), over a `FileSystem` rooted at
 * the repository: the project's `.phax/doctrine/<kind>.md` when the working
 * tree holds one, else the default doctrine; then the `--doctrine` file when
 * one was given. Fails with `DoctrineRefusedError` when either is empty, not a
 * regular file (a symbolic link on its path included), cannot be read, or, for
 * the `--doctrine` file, lies outside the repository.
 *
 * For decide, the answer also holds the ids a verdict may cite
 * (`principleIds`): the doctrine in force's, then the `--doctrine` file's,
 * which must define at least one and redefine none (else `DecideRefusedError`,
 * reason `doctrine`). A spec or plan session's file may define none.
 *
 * From the run base (the review), over the `Git` port: `.phax/doctrine/review.md`
 * as the base's tree holds it, else the default, with the fact the review
 * reports (`projectDoctrineAtRunBase`).
 *
 * Reads nothing else and writes nothing.
 */
export function resolveSessionDoctrine(
  input: DecideDoctrineInput,
): Effect.Effect<ResolvedDecideDoctrine, DoctrineRefusedError | DecideRefusedError, FileSystem>;
export function resolveSessionDoctrine(
  input: WorkingTreeDoctrineInput,
): Effect.Effect<ResolvedSessionDoctrine, DoctrineRefusedError, FileSystem>;
export function resolveSessionDoctrine(
  input: RunBaseDoctrineInput,
): Effect.Effect<ResolvedRunBaseDoctrine, DoctrineRefusedError, Git>;
export function resolveSessionDoctrine(
  input: WorkingTreeDoctrineInput | DecideDoctrineInput | RunBaseDoctrineInput,
): Effect.Effect<
  ResolvedSessionDoctrine,
  DoctrineRefusedError | DecideRefusedError,
  FileSystem | Git
> {
  // Only the working-tree inputs take a session doctrine file: its key tells them apart.
  if (!("sessionFile" in input)) return projectDoctrineAtRunBase(input);
  // `kind` tells a decide input apart: a working-tree input never takes a decide kind.
  return input.kind === "decide-spec" || input.kind === "decide-plan"
    ? decideDoctrine(input)
    : fromWorkingTree(input);
}

/** The doctrine in force from the working tree, then the `--doctrine` file when one was given. */
function fromWorkingTree(
  input: WorkingTreeDoctrineInput | DecideDoctrineInput,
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

/**
 * A decide session's doctrine, with the ids a verdict may cite. A session file
 * that defines no principle id, or redefines one of the doctrine in force's, is
 * refused as decide refuses a doctrine (reason `doctrine`).
 */
function decideDoctrine(
  input: DecideDoctrineInput,
): Effect.Effect<ResolvedDecideDoctrine, DoctrineRefusedError | DecideRefusedError, FileSystem> {
  return Effect.gen(function* () {
    const resolved = yield* fromWorkingTree(input);
    const ids = decidePrincipleIds(resolved);
    if (Result.isFailure(ids)) {
      return yield* Effect.fail(
        new DecideRefusedError({ reason: "doctrine", message: `Decide refused: ${ids.failure}` }),
      );
    }
    return { ...resolved, principleIds: ids.success };
  });
}
