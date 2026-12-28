import { isAbsolute, relative, sep } from "node:path";
import { shellQuote } from "./interactive/commandLine.js";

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

/** What a dirty path is, in the words the cleanup stop shows. */
export type DirtyPathKind = "modified" | "deleted" | "staged" | "untracked";

/** One path left dirty in a worktree, with its kind. */
export interface DirtyPath {
  readonly kind: DirtyPathKind;
  readonly path: string;
}

/**
 * The kind of a dirty path from its two-letter `git status --porcelain` code (index letter, then
 * work-tree letter): `??` is untracked, a work-tree `D` is deleted, a work-tree `M` or `T` is
 * modified, and any other change, which the index alone holds, is staged.
 */
export function dirtyPathKind(status: string): DirtyPathKind {
  if (status === "??") return "untracked";
  const worktreeLetter = status.charAt(1);
  if (worktreeLetter === "D") return "deleted";
  if (worktreeLetter === "M" || worktreeLetter === "T") return "modified";
  return "staged";
}

interface DirtyWorktreeInput {
  readonly worktreePath: string;
  readonly shortName: string;
  readonly dirtyPaths: ReadonlyArray<DirtyPath>;
}

/**
 * The git commands that put a worktree left dirty after the phase commit back to that commit:
 * `reset --hard HEAD` when a path is modified, deleted or staged, and `clean -fd` when a path is
 * untracked. It is never a checkout: a new file staged after the commit survives a checkout, and
 * the next cleanup would stop on it again.
 */
export function dirtyRestoreCommands(
  input: Omit<DirtyWorktreeInput, "shortName">,
): readonly string[] {
  const git = `git -C ${shellQuote(input.worktreePath)}`;
  const hasTracked = input.dirtyPaths.some((p) => p.kind !== "untracked");
  const hasUntracked = input.dirtyPaths.some((p) => p.kind === "untracked");
  return [
    ...(hasTracked ? [`${git} reset --hard HEAD`] : []),
    ...(hasUntracked ? [`${git} clean -fd`] : []),
  ];
}

/** The lines of the cleanup stop on a dirty worktree: where it is, each dirty path with its kind,
 *  and the help that restores the worktree and resumes. */
export function dirtyWorktreeLines(input: DirtyWorktreeInput): readonly string[] {
  const labels = input.dirtyPaths.map((p) => `${p.kind}:`);
  const width = labels.reduce((widest, label) => Math.max(widest, label.length), 0) + 2;
  return [
    `  at: ${input.worktreePath}`,
    ...input.dirtyPaths.map((p, i) => `  ${(labels[i] ?? "").padEnd(width)}${p.path}`),
    "help: put the worktree back to the phase commit, then resume:",
    ...dirtyRestoreCommands(input).map((command) => `  ${command}`),
    `  phax resume ${input.shortName} --yes`,
  ];
}
