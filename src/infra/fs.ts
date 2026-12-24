import { Effect, Layer, Predicate } from "effect";
import {
  open,
  mkdir,
  access,
  rm,
  rename as nodeRename,
  readFile,
  writeFile,
  appendFile,
  readdir,
  lstat,
  readlink,
  stat,
  chmod,
} from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { type EntryKind, FileSystem, type FileSystemOps, FsError } from "../ports/fs.js";
import {
  PRIVATE_FILE_MODE,
  isAtOrUnder,
  mkdirPrivate,
  tightenFolder,
  tightenTree,
  writeFilePrivate,
} from "./privateFiles.js";

function wrapFsError(cause: unknown): FsError {
  return new FsError({
    message: cause instanceof Error ? cause.message : String(cause),
    cause,
  });
}

// Sum the lstat sizes of the regular files at or under `path`. Symlinks are
// lstat'ed, not followed, and count for nothing; an absent path is 0.
async function apparentSizeOf(path: string): Promise<number> {
  let stats;
  try {
    stats = await lstat(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw err;
  }
  if (stats.isFile()) return stats.size;
  if (!stats.isDirectory()) return 0;
  let total = 0;
  for (const name of await readdir(path)) {
    total += await apparentSizeOf(join(path, name));
  }
  return total;
}

// The lstat size of a regular file; anything else, or nothing, is 0.
async function fileSizeOf(path: string): Promise<number> {
  try {
    const stats = await lstat(path);
    return stats.isFile() ? stats.size : 0;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return 0;
    throw err;
  }
}

// What lstat finds at a path; a symlink's target is read, never followed.
async function entryKindOf(path: string): Promise<EntryKind> {
  let stats;
  try {
    stats = await lstat(path);
  } catch (err) {
    const code = Predicate.hasProperty(err, "code") ? err.code : undefined;
    if (code === "ENOENT" || code === "ENOTDIR") return { kind: "absent" };
    throw err;
  }
  if (stats.isSymbolicLink()) return { kind: "symlink", target: await readlink(path) };
  if (stats.isDirectory()) return { kind: "directory" };
  if (stats.isFile()) return { kind: "file" };
  return { kind: "other" };
}

// Stream `source`'s bytes onto the end of `target`. The source is opened
// first, so a missing source fails before `target` is created or touched.
async function appendFileFrom(
  target: string,
  source: string,
  privateRoot: string | undefined,
): Promise<void> {
  const handle = await open(source, "r");
  try {
    if (privateRoot === undefined) await mkdir(dirname(target), { recursive: true });
    else await mkdirPrivate(dirname(target), privateRoot);
    await pipeline(
      handle.createReadStream({ autoClose: false }),
      createWriteStream(target, {
        flags: "a",
        ...(privateRoot === undefined ? {} : { mode: PRIVATE_FILE_MODE }),
      }),
    );
    if (privateRoot !== undefined) await chmod(target, PRIVATE_FILE_MODE);
  } finally {
    await handle.close();
  }
}

// Write through a temporary sibling renamed into place. A given mode is set on
// the temporary file before any byte lands, so the file is never readable
// wider than asked.
async function writeAtomicFile(
  resolved: string,
  content: string | Uint8Array,
  mode: number | undefined,
  privateRoot: string | undefined,
): Promise<void> {
  if (privateRoot === undefined) await mkdir(dirname(resolved), { recursive: true });
  else await mkdirPrivate(dirname(resolved), privateRoot);
  const rand = randomBytes(6).toString("hex");
  const tmpPath = `${resolved}.tmp.${rand}`;
  const fileMode = mode ?? (privateRoot === undefined ? undefined : PRIVATE_FILE_MODE);
  const handle = await open(tmpPath, "w", fileMode);
  try {
    if (fileMode !== undefined) await handle.chmod(fileMode);
    await handle.writeFile(content);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await nodeRename(tmpPath, resolved);
}

// `privateRoot` is a resolved path, or undefined for a filesystem with none. Whatever a write
// operation creates at or under it is private (folders 0700, files 0600, set by chmod); paths
// outside it behave as they would without a private root.
function makeNodeFileSystemOps(
  resolvePath: (path: string) => string,
  privateRoot?: string,
): FileSystemOps {
  // The private root a write at `resolved` is held to, or undefined when it lies outside it.
  const privateRootFor = (resolved: string): string | undefined =>
    privateRoot !== undefined && isAtOrUnder(privateRoot, resolved) ? privateRoot : undefined;
  return {
    readText: (path) =>
      Effect.tryPromise({
        try: () => readFile(resolvePath(path), "utf8"),
        catch: wrapFsError,
      }),

    readBytes: (path) =>
      Effect.tryPromise({
        try: async () => new Uint8Array(await readFile(resolvePath(path))),
        catch: wrapFsError,
      }),

    writeAtomic: (path, content) =>
      Effect.tryPromise({
        try: () => {
          const resolved = resolvePath(path);
          return writeAtomicFile(resolved, content, undefined, privateRootFor(resolved));
        },
        catch: wrapFsError,
      }),

    writeAtomicBytes: (path, bytes, options) =>
      Effect.tryPromise({
        try: () => {
          const resolved = resolvePath(path);
          return writeAtomicFile(resolved, bytes, options?.mode, privateRootFor(resolved));
        },
        catch: wrapFsError,
      }),

    createExclusive: (path, content) =>
      Effect.tryPromise({
        try: async () => {
          try {
            const resolved = resolvePath(path);
            if (privateRootFor(resolved) === undefined) {
              await writeFile(resolved, content, { encoding: "utf8", flag: "wx" });
            } else {
              await writeFilePrivate(resolved, content, "wx");
            }
            return true;
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
            throw err;
          }
        },
        catch: wrapFsError,
      }),

    appendLine: (path, line) =>
      Effect.tryPromise({
        try: async () => {
          const resolved = resolvePath(path);
          const dir = dirname(resolved);
          const root = privateRootFor(resolved);
          if (root === undefined) {
            await mkdir(dir, { recursive: true });
            await appendFile(resolved, line + "\n", "utf8");
            return;
          }
          await mkdirPrivate(dir, root);
          await appendFile(resolved, line + "\n", { encoding: "utf8", mode: PRIVATE_FILE_MODE });
          await chmod(resolved, PRIVATE_FILE_MODE);
        },
        catch: wrapFsError,
      }),

    appendFrom: (target, source) =>
      Effect.tryPromise({
        try: () => {
          const resolvedTarget = resolvePath(target);
          return appendFileFrom(
            resolvedTarget,
            resolvePath(source),
            privateRootFor(resolvedTarget),
          );
        },
        catch: wrapFsError,
      }),

    mkdirp: (path, options) =>
      Effect.tryPromise({
        try: async () => {
          const resolved = resolvePath(path);
          const root = privateRootFor(resolved);
          if (root === undefined) await mkdir(resolved, { recursive: true });
          else await mkdirPrivate(resolved, root);
          if (options?.mode !== undefined) await chmod(resolved, options.mode);
        },
        catch: wrapFsError,
      }),

    exists: (path) =>
      Effect.tryPromise({
        try: () =>
          access(resolvePath(path))
            .then(() => true)
            .catch(() => false),
        catch: wrapFsError,
      }),

    entryKind: (path) =>
      Effect.tryPromise({
        try: () => entryKindOf(resolvePath(path)),
        catch: wrapFsError,
      }),

    remove: (path) =>
      Effect.tryPromise({
        try: () => rm(resolvePath(path), { recursive: true, force: true }),
        catch: wrapFsError,
      }),

    rename: (from, to) =>
      Effect.tryPromise({
        try: () => nodeRename(resolvePath(from), resolvePath(to)),
        catch: wrapFsError,
      }),

    list: (path) =>
      Effect.tryPromise({
        try: () => readdir(resolvePath(path)),
        catch: wrapFsError,
      }),

    apparentSize: (path) =>
      Effect.tryPromise({
        try: () => apparentSizeOf(resolvePath(path)),
        catch: wrapFsError,
      }),

    fileSize: (path) =>
      Effect.tryPromise({
        try: () => fileSizeOf(resolvePath(path)),
        catch: wrapFsError,
      }),

    modifiedAt: (path) =>
      Effect.tryPromise({
        try: async () => (await stat(resolvePath(path))).mtime.toISOString(),
        catch: wrapFsError,
      }),

    tightenPrivate: (path) =>
      Effect.tryPromise({
        try: async () => {
          const resolved = resolvePath(path);
          const tightened = await tightenTree(resolved);
          // The private root itself, when the folder lies beneath it.
          const rootTightened =
            privateRoot !== undefined && privateRootFor(resolved) !== undefined
              ? await tightenFolder(privateRoot)
              : false;
          return tightened || rootTightened;
        },
        catch: wrapFsError,
      }),

    rootedAt: (root) =>
      makeNodeFileSystemOps(
        (path) => resolvePath(isAbsolute(path) ? path : join(root, path)),
        privateRoot,
      ),
  };
}

export const NodeFileSystemLayer = Layer.succeed(
  FileSystem,
  makeNodeFileSystemOps((path) => path),
);

/**
 * Build a FileSystem layer whose relative paths resolve against `root` instead
 * of the process working directory. Absolute paths pass through unchanged, so a
 * consumer handing down an already-absolute path (a stateRoot, the phax home)
 * is unaffected. This is the composition-root primitive for rooting phax at
 * `config.repoRoot` so its FileSystem side keeps git's work-from-anywhere
 * contract; see `makeRepoRootedFileSystemLayer` in the CLI layer.
 */
export function makeRootedNodeFileSystemLayer(
  root: string,
  options?: { readonly privateRoot?: string },
): Layer.Layer<FileSystem> {
  const privateRoot = options?.privateRoot === undefined ? undefined : resolve(options.privateRoot);
  return Layer.succeed(
    FileSystem,
    makeNodeFileSystemOps((path) => path, privateRoot).rootedAt(root),
  );
}
