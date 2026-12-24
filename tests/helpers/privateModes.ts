import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";

// The private state root (§5.11): every folder phax writes there is 0700 and every file 0600. A
// test runs the write under umask 022, so a write that leaves the mode to the umask shows up as
// 0755 or 0644 whatever the developer's own umask is.

/** The permission bits of the entry at `path`, its symlink unfollowed. */
export function modeOf(path: string): number {
  return lstatSync(path).mode & 0o777;
}

/** Every entry at or under `path` whose mode is not the private one for its kind, with its mode. */
export function privateModeOffenders(path: string): string[] {
  const stats = lstatSync(path);
  const want = stats.isDirectory() ? 0o700 : 0o600;
  const found: string[] = [];
  const mode = stats.mode & 0o777;
  if (!stats.isSymbolicLink() && mode !== want) found.push(`${path} 0o${mode.toString(8)}`);
  if (stats.isDirectory()) {
    for (const name of readdirSync(path)) found.push(...privateModeOffenders(join(path, name)));
  }
  return found;
}

/** Run `body` under umask 022 and put the previous umask back when it settles. */
export async function underUmask022<T>(body: () => Promise<T>): Promise<T> {
  const previous = process.umask(0o022);
  try {
    return await body();
  } finally {
    process.umask(previous);
  }
}
