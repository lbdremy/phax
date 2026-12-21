import { isAbsolute, relative, sep } from "node:path";

/** One entry of the working tree's status: its two-letter status as `git status --porcelain`
 *  prints it (`??` for an untracked file) and its path from the repository's root. */
export interface StatusEntry {
  readonly status: string;
  readonly path: string;
}

/** The path of `file`, an absolute path, from the repository's root `repoRoot`, with POSIX
 *  separators; or null when the file lies outside the repository or is its root. */
export function repositoryPath(repoRoot: string, file: string): string | null {
  const rel = relative(repoRoot, file);
  if (rel === "" || isAbsolute(rel) || rel === ".." || rel.startsWith(`..${sep}`)) return null;
  return rel.split(sep).join("/");
}

/**
 * Whether the working tree counts as clean. Every entry makes it dirty except the caller's input
 * file `untrackedInput`, given by its path from the root, when that file is untracked: `phax do
 * --task <file>` reads its task from a file the person may keep in the repository. A tracked
 * input file that is modified still counts, and null leaves every entry counting.
 */
export function treeIsClean(
  entries: ReadonlyArray<StatusEntry>,
  untrackedInput: string | null,
): boolean {
  return entries.every((entry) => entry.status === "??" && entry.path === untrackedInput);
}
