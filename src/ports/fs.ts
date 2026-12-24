import { Context, Data, Effect } from "effect";

export class FsError extends Data.TaggedError("FsError")<{
  message: string;
  cause?: unknown;
}> {}

/** Permissions for a file or folder phax creates, such as 0o600 or 0o700. */
export interface WriteModeOptions {
  readonly mode?: number | undefined;
}

/**
 * What sits at a path, read without following a symbolic link at the path
 * itself (lstat). A path under a file, or under nothing, is `absent`.
 */
export type EntryKind =
  | { readonly kind: "absent" }
  | { readonly kind: "directory" }
  | { readonly kind: "file" }
  | { readonly kind: "symlink"; readonly target: string }
  | { readonly kind: "other" };

export interface FileSystemOps {
  readText(path: string): Effect.Effect<string, FsError>;
  /** The file's bytes exactly, whatever their encoding. */
  readBytes(path: string): Effect.Effect<Uint8Array, FsError>;
  writeAtomic(path: string, content: string): Effect.Effect<void, FsError>;
  /**
   * Writes `bytes` exactly at `path`, through a temporary file renamed into
   * place. `mode`, when given, is the written file's permissions.
   */
  writeAtomicBytes(
    path: string,
    bytes: Uint8Array,
    options?: WriteModeOptions,
  ): Effect.Effect<void, FsError>;
  /**
   * Writes `content` at `path` only when nothing exists there yet, and says
   * whether it did: false means something was already there, left untouched.
   * Never overwrites, so concurrent callers can each claim a distinct name.
   */
  createExclusive(path: string, content: string): Effect.Effect<boolean, FsError>;
  appendLine(path: string, line: string): Effect.Effect<void, FsError>;
  /**
   * Appends the bytes of the file at `source` to the end of `target`, creating
   * `target` when absent. Streams the bytes, never holding the whole file in
   * memory. A missing `source` is an FsError and leaves `target` untouched.
   */
  appendFrom(target: string, source: string): Effect.Effect<void, FsError>;
  /** `mode`, when given, is set on the folder at `path`, whether or not it existed. */
  mkdirp(path: string, options?: WriteModeOptions): Effect.Effect<void, FsError>;
  exists(path: string): Effect.Effect<boolean, FsError>;
  /**
   * The kind of entry at `path`, lstat'ed: a symbolic link is reported as
   * `symlink` with its link target (readlink), never as what it points at.
   */
  entryKind(path: string): Effect.Effect<EntryKind, FsError>;
  remove(path: string): Effect.Effect<void, FsError>;
  rename(from: string, to: string): Effect.Effect<void, FsError>;
  list(path: string): Effect.Effect<readonly string[], FsError>;
  /**
   * The sum of the lstat sizes of the regular files at or under `path`, with
   * symlinks not followed, or 0 when `path` does not exist.
   */
  apparentSize(path: string): Effect.Effect<number, FsError>;
  /**
   * The lstat size of the regular file at `path`, or 0 when `path` does not
   * exist or is not a regular file: a directory, a symlink, or a path under a
   * file.
   */
  fileSize(path: string): Effect.Effect<number, FsError>;
  /** The ISO-8601 instant of the last modification of the file at `path`. */
  modifiedAt(path: string): Effect.Effect<string, FsError>;
  /**
   * Tightens the folder at `path` and every entry beneath it, and the filesystem's private root
   * itself, when the folder grants group or other access: folders to 0700, regular files to 0600,
   * symbolic links never followed. Answers whether it changed anything: false when the folder is
   * absent, is not a folder, or already grants no group or other access.
   */
  tightenPrivate(path: string): Effect.Effect<boolean, FsError>;
  /**
   * Returns a view of the same filesystem whose relative paths resolve
   * against `root` instead of the process cwd. Absolute paths passed to the
   * returned ops pass through unchanged. Rooting a rooted view composes.
   */
  rootedAt(root: string): FileSystemOps;
}

export class FileSystem extends Context.Service<FileSystem, FileSystemOps>()("phax/FileSystem") {}
