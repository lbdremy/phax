// GitHub Markdown safety for model text placed in a pull request body or comment. Pure.

/**
 * `text` as an inline code span. The fence is one backtick longer than the longest backtick
 * run inside the text (CommonMark), padded with a space on each side when the text holds a
 * backtick.
 */
export function codeSpan(text: string): string {
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longestRun + 1);
  return longestRun === 0 ? `${fence}${text}${fence}` : `${fence} ${text} ${fence}`;
}

// Model text in the body: `@scope/pkg` or `@name` outside a code span would
// mention a GitHub user or team and notify them, so each such token is
// rendered as code. A linear left-to-right scan that follows CommonMark. Outside
// a code span, a backslash before an ASCII punctuation character escapes it, so
// an escaped backtick opens no span and an escaped `@` still renders as `@`. A
// backtick run opens a code span only when a later run of the same length
// closes it, and that text, where a backslash is literal, is kept as it is.
// Everything else is text, where an `@` after a word character (an email) is
// left alone and a backtick before `@` protects nothing.
// A chain such as `@a@b` or `@a\@b` is one token: the second `@` follows a word character, so it
// is no mention until the first is wrapped, and it must not become one then. Inside the code
// span a backslash is literal, so the chain loses the backslashes that escaped its `@`s.
const MENTION = /@[\w-]+(?:\/[\w.-]*[\w-])?(?:\\?@[\w-]+(?:\/[\w.-]*[\w-])?)*/y;
const WORD = /\w/;
const ASCII_PUNCTUATION = /^[!-/:-@[-`{-~]$/;

/** Whether a backslash at `i` escapes the character after it (outside a code span). */
function escapesNext(text: string, i: number): boolean {
  return text[i] === "\\" && ASCII_PUNCTUATION.test(text[i + 1] ?? "");
}

interface Run {
  readonly start: number;
  readonly length: number;
}

function backtickRuns(text: string): Run[] {
  const runs: Run[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "`") {
      i += 1;
      continue;
    }
    let j = i;
    while (text[j] === "`") j += 1;
    runs.push({ start: i, length: j - i });
    i = j;
  }
  return runs;
}

/**
 * For openers met left to right, the first run after run `after` whose length is `length`, or
 * undefined. A cursor per length only moves forward, so all the lookups of one text are linear.
 */
function closerFinder(runs: readonly Run[]): (after: number, length: number) => Run | undefined {
  const byLength = new Map<number, number[]>();
  runs.forEach((run, r) => {
    const list = byLength.get(run.length) ?? [];
    list.push(r);
    byLength.set(run.length, list);
  });
  const cursor = new Map<number, number>();
  return (after, length) => {
    const list = byLength.get(length);
    if (list === undefined) return undefined;
    let c = cursor.get(length) ?? 0;
    while (c < list.length && (list[c] ?? Number.POSITIVE_INFINITY) <= after) c += 1;
    cursor.set(length, c);
    const index = list[c];
    return index === undefined ? undefined : runs[index];
  };
}

/**
 * `mention` rendered as code, fenced by `fence`, to stand between the characters `prev` and
 * `next`. A space keeps the fence from merging into a backtick run beside it.
 */
function wrapped(
  mention: string,
  prev: string | undefined,
  next: string | undefined,
  fence: string,
) {
  const before = prev === "`" ? " " : "";
  const after = next === "`" ? " " : "";
  return `${before}${fence}${mention}${fence}${after}`;
}

/**
 * `text[from, to)`, a stretch outside every code span, with each mention rendered as code. An
 * escaped `@` loses its backslash, which would otherwise escape the opening fence. A backslash
 * left in front of a fence is always one that an escape pair has already used.
 */
function neutralised(text: string, from: number, to: number, fence: string): string {
  let out = "";
  let plainFrom = from;
  let i = from;
  while (i < to) {
    const escaped = escapesNext(text, i);
    const at = escaped ? i + 1 : i;
    if (text[at] === "@" && !WORD.test(text[i - 1] ?? "")) {
      MENTION.lastIndex = at;
      const m = MENTION.exec(text);
      if (m !== null) {
        const end = at + m[0].length;
        const mention = m[0].replaceAll("\\@", "@");
        out += text.slice(plainFrom, i) + wrapped(mention, text[i - 1], text[end], fence);
        i = end;
        plainFrom = i;
        continue;
      }
    }
    i += escaped ? 2 : 1;
  }
  return out + text.slice(plainFrom, to);
}

export function withoutMentions(text: string): string {
  const runs = backtickRuns(text);
  const runEndingAt = new Map(runs.map((run, r) => [run.start + run.length, r] as const));
  const closerOf = closerFinder(runs);
  // The code spans, left to right. An escaped backtick is literal, so the rest of its run is the
  // opener. A run opens a span only when a later run of equal length closes it.
  const spans: Array<readonly [number, number]> = [];
  let literalRun = false;
  let i = 0;
  while (i < text.length) {
    if (escapesNext(text, i)) {
      i += 2;
      continue;
    }
    if (text[i] !== "`") {
      i += 1;
      continue;
    }
    let j = i;
    while (text[j] === "`") j += 1;
    const closing = closerOf(runEndingAt.get(j) ?? -1, j - i);
    if (closing === undefined) {
      literalRun = true;
      i = j;
      continue;
    }
    spans.push([i, closing.start + closing.length]);
    i = closing.start + closing.length;
  }
  // A run no equal-length run closes stays literal text, but a fence of the same length could pair
  // with it. With one present, the fence is longer than every run, so it pairs only with itself.
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 0);
  const fence = "`".repeat(literalRun ? longest + 1 : 1);
  let out = "";
  let pos = 0;
  for (const [start, end] of spans) {
    out += neutralised(text, pos, start, fence) + text.slice(start, end);
    pos = end;
  }
  return out + neutralised(text, pos, text.length, fence);
}
