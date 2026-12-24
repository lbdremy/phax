/**
 * What phax writes under its state root is private to the user: every folder is 0700 and every
 * file 0600. The modes are set by an explicit chmod after each folder or file is created, so the
 * umask never matters, and a file that already existed with a wider mode ends private as well.
 * Everything under the state root that phax itself writes goes through here, either by the node
 * FileSystem adapter's private root or directly (the lock, the agent error log, the provider
 * transcripts, the session writer). Files that git or the agent write inside worktrees keep their
 * own modes.
 */
import {
  chmodSync,
  closeSync,
  createWriteStream,
  fchmodSync,
  lstatSync,
  mkdirSync,
  openSync,
  writeFileSync,
  type WriteStream,
} from "node:fs";
import { Predicate } from "effect";
import { chmod, lstat, mkdir, open, readdir } from "node:fs/promises";
import { dirname, join, relative, resolve, isAbsolute, sep } from "node:path";

const PRIVATE_DIR_MODE = 0o700;
export const PRIVATE_FILE_MODE = 0o600;

/** The group and other permission bits a private entry grants none of. */
const GROUP_OTHER_BITS = 0o077;

/** The `code` of a Node system error, read off whatever was thrown. */
function errnoCode(err: unknown): unknown {
  return Predicate.hasProperty(err, "code") ? err.code : undefined;
}

/** Whether `path` is `root` or lies beneath it, compared as resolved paths. */
export function isAtOrUnder(root: string, path: string): boolean {
  const rel = relative(resolve(root), resolve(path));
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** The directories `path` needs created, outermost first: those that do not exist yet. */
function missingDirsOf(path: string, exists: (dir: string) => boolean): string[] {
  const missing: string[] = [];
  let current = resolve(path);
  while (!exists(current)) {
    missing.unshift(current);
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return missing;
}

function dirExistsSync(dir: string): boolean {
  try {
    return lstatSync(dir) !== undefined;
  } catch {
    return false;
  }
}

async function dirExists(dir: string): Promise<boolean> {
  try {
    await lstat(dir);
    return true;
  } catch {
    return false;
  }
}

/** Whether the entry at `path` grants group or other access. */
function grantsOthersSync(path: string): boolean {
  try {
    return (lstatSync(path).mode & GROUP_OTHER_BITS) !== 0;
  } catch {
    return false;
  }
}

async function grantsOthers(path: string): Promise<boolean> {
  try {
    return ((await lstat(path)).mode & GROUP_OTHER_BITS) !== 0;
  } catch {
    return false;
  }
}

/**
 * Creates `path` and each missing folder above it, one level at a time, and sets each folder it
 * created to 0700. A folder that already existed keeps its mode, except `root` (when given):
 * it is set to 0700 when it grants group or other access.
 */
export async function mkdirPrivate(path: string, root?: string): Promise<void> {
  const missing: string[] = [];
  let current = resolve(path);
  for (;;) {
    if (await dirExists(current)) break;
    missing.unshift(current);
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  for (const dir of missing) {
    try {
      await mkdir(dir);
    } catch (err) {
      // Another writer made it first: private it anyway.
      if (errnoCode(err) !== "EEXIST") throw err;
    }
    await chmod(dir, PRIVATE_DIR_MODE);
  }
  if (root !== undefined && (await grantsOthers(root)))
    await chmod(resolve(root), PRIVATE_DIR_MODE);
}

/** `mkdirPrivate`, synchronously. */
export function mkdirPrivateSync(path: string, root?: string): void {
  for (const dir of missingDirsOf(path, dirExistsSync)) {
    try {
      mkdirSync(dir);
    } catch (err) {
      if (errnoCode(err) !== "EEXIST") throw err;
    }
    chmodSync(dir, PRIVATE_DIR_MODE);
  }
  if (root !== undefined && grantsOthersSync(root)) chmodSync(resolve(root), PRIVATE_DIR_MODE);
}

/**
 * Writes `content` at `path`, creating its folders private, with the file at 0600 whether it
 * existed or not. `flag` is the open flag (`w` by default, `wx` to refuse an existing file).
 */
export async function writeFilePrivate(
  path: string,
  content: string | Uint8Array,
  flag: "w" | "wx" = "w",
): Promise<void> {
  const handle = await open(path, flag, PRIVATE_FILE_MODE);
  try {
    await handle.chmod(PRIVATE_FILE_MODE);
    await handle.writeFile(content);
  } finally {
    await handle.close();
  }
}

/** `writeFilePrivate`, synchronously. */
export function writeFilePrivateSync(path: string, content: string | Uint8Array): void {
  const fd = openSync(path, "w", PRIVATE_FILE_MODE);
  try {
    fchmodSync(fd, PRIVATE_FILE_MODE);
    writeFileSync(fd, content);
  } finally {
    closeSync(fd);
  }
}

/**
 * A write stream over `path`, truncating it, whose file is 0600 even when it already existed with
 * a wider mode. Creates the folders above it private. Throws when the file cannot be opened.
 */
export function createPrivateWriteStream(path: string): WriteStream {
  mkdirPrivateSync(dirname(path));
  const fd = openSync(path, "w", PRIVATE_FILE_MODE);
  try {
    fchmodSync(fd, PRIVATE_FILE_MODE);
  } catch (err) {
    closeSync(fd);
    throw err;
  }
  return createWriteStream(path, { fd });
}

async function tightenEntry(path: string): Promise<void> {
  const stats = await lstat(path);
  // A symlink is neither followed nor chmodded: its target is not phax's to change.
  if (stats.isSymbolicLink()) return;
  if (stats.isDirectory()) {
    await chmod(path, PRIVATE_DIR_MODE);
    for (const name of await readdir(path)) await tightenEntry(join(path, name));
  } else if (stats.isFile()) {
    await chmod(path, PRIVATE_FILE_MODE);
  }
}

/**
 * Tightens the folder at `path` and everything beneath it when the folder grants group or other
 * access: folders to 0700, regular files to 0600. Answers whether it changed anything: false for
 * something that is not a folder, and for a folder that already grants no group or other access.
 * Symbolic links are never followed or chmodded.
 */
export async function tightenTree(path: string): Promise<boolean> {
  let stats;
  try {
    stats = await lstat(path);
  } catch (err) {
    const code = errnoCode(err);
    if (code === "ENOENT" || code === "ENOTDIR") return false;
    throw err;
  }
  if (!stats.isDirectory() || (stats.mode & GROUP_OTHER_BITS) === 0) return false;
  await tightenEntry(path);
  return true;
}

/**
 * Sets the folder at `path` (not what is beneath it) to 0700 when it grants group or other access.
 * Answers whether it did; false for an absent path, a symlink or a file.
 */
export async function tightenFolder(path: string): Promise<boolean> {
  try {
    const stats = await lstat(path);
    if (!stats.isDirectory() || (stats.mode & GROUP_OTHER_BITS) === 0) return false;
    await chmod(path, PRIVATE_DIR_MODE);
    return true;
  } catch (err) {
    const code = errnoCode(err);
    if (code === "ENOENT" || code === "ENOTDIR") return false;
    throw err;
  }
}
