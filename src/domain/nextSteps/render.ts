// The one renderer of a command for a shell: a word is quoted only where a shell needs it.

const SAFE_WORD = /^[A-Za-z0-9_@%+=:,./-]+$/;

/** The word as a POSIX shell reads it back: unchanged when safe, else in single quotes. */
function shellWord(word: string): string {
  if (SAFE_WORD.test(word)) return word;
  return `'${word.replaceAll("'", "'\\''")}'`;
}

/** An argv as one shell command line. */
export function commandLine(argv: readonly string[]): string {
  return argv.map(shellWord).join(" ");
}
