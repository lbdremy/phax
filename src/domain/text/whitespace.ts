// Whitespace helpers and heading parsers over agent text. Each runs in time linear in the text: a
// greedy run match never backtracks into failure, and the parsers walk the text a bounded number of
// times. The regexes they replace put an optional whitespace run before a lazy or a following token,
// which is quadratic on a long run of spaces.

const WHITESPACE = /\s/;
// What `.` does not match without the `s` flag.
const LINE_TERMINATOR = /[\n\r\u2028\u2029]/;

/**
 * Replaces each maximal run of JS whitespace (`\s`) that contains a line break
 * with one space, and leaves every other run unchanged. A line break is `\r` or
 * `\n` for `"cr-or-lf"`, and `\n` for `"lf"`.
 */
export function collapseLineBreakRuns(text: string, breaks: "cr-or-lf" | "lf"): string {
  const hasBreak =
    breaks === "cr-or-lf"
      ? (run: string): boolean => run.includes("\n") || run.includes("\r")
      : (run: string): boolean => run.includes("\n");
  return text.replace(/\s+/g, (run) => (hasBreak(run) ? " " : run));
}

/** Removes trailing JS whitespace: the same set `\s` matches. */
export function trimTrailingWhitespace(text: string): string {
  return text.trimEnd();
}

function skipWhitespace(text: string, from: number): number {
  let i = from;
  while (i < text.length && WHITESPACE.test(text.charAt(i))) i++;
  return i;
}

function whitespaceStartBefore(text: string, end: number): number {
  let i = end;
  while (i > 0 && WHITESPACE.test(text.charAt(i - 1))) i--;
  return i;
}

/**
 * The title of a `## <title>` heading line: the regex it replaces took a lazy
 * one-or-more-characters title followed by trailing whitespace to the end. It is
 * null when the line is not one: it starts `## `, has a character after it, and
 * the title (the text without trailing whitespace, at least one character)
 * holds no line terminator.
 */
export function parseH2Title(line: string): string | null {
  if (!line.startsWith("## ")) return null;
  const rest = line.slice(3);
  if (rest.length === 0) return null;
  const title = rest.slice(0, Math.max(1, rest.trimEnd().length));
  return LINE_TERMINATOR.test(title) ? null : title;
}

/**
 * The id and the title (untrimmed) of a plan phase heading: `##`, whitespace, a
 * case-insensitive `phase-NN`, an optional whitespace run, one of three dashes,
 * a lazy title, and a final `{#…}` with only whitespace after it. Null when the
 * heading is not one. It captures what the regex it replaces did.
 */
export function parsePhaseHeading(source: string): { id: string; title: string } | null {
  if (!source.startsWith("##")) return null;
  let i = skipWhitespace(source, 2);
  if (i === 2) return null;
  const id = source.slice(i, i + 8);
  if (!/^phase-\d{2}$/i.test(id)) return null;
  i = skipWhitespace(source, i + 8);
  if (i >= source.length || !"—–-".includes(source.charAt(i))) return null;
  const dashEnd = i + 1;
  const titleStart = skipWhitespace(source, dashEnd);

  // The `{#…}` ends at the last character that is not whitespace, which must be `}`; its `{#` is
  // one with no `}` between it and that brace.
  const trimmed = source.trimEnd();
  if (!trimmed.endsWith("}")) return null;
  const close = trimmed.length - 1;
  const previousClose = trimmed.lastIndexOf("}", close - 1);
  const lastStart = close - 2;
  const anchorFrom = (from: number): number => {
    const found = source.indexOf("{#", Math.max(from, previousClose + 1));
    return found !== -1 && found <= lastStart ? found : -1;
  };

  // The greedy `\s*` before the title takes all the whitespace; the lazy title then ends where the
  // whitespace before the first anchor that leaves it a character begins.
  const anchor = anchorFrom(titleStart + 1);
  if (anchor !== -1) {
    const end = Math.max(titleStart + 1, whitespaceStartBefore(source, anchor));
    const title = source.slice(titleStart, end);
    if (!LINE_TERMINATOR.test(title)) return { id, title };
  }
  // Otherwise the `\s*` gives characters back, and the title is the last one that is not a
  // line terminator, before an anchor that starts where the whitespace ended.
  if (
    titleStart <= lastStart &&
    titleStart > previousClose &&
    source.startsWith("{#", titleStart)
  ) {
    for (let from = titleStart - 1; from >= dashEnd; from--) {
      const char = source.charAt(from);
      if (!LINE_TERMINATOR.test(char)) return { id, title: char };
    }
  }
  return null;
}
