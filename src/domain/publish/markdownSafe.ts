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
// rendered as code. A linear left-to-right scan: a backtick run opens a code
// span only when a later run of the same length closes it (CommonMark), and
// that text is kept as it is. Everything else is text, where an `@` after a
// word character (an email) is left alone and a backtick before `@` protects
// nothing.
// A chain such as `@a@b` is one token: the second `@` follows a word character, so it is no
// mention until the first is wrapped, and it must not become one then.
const MENTION = /(?:@[\w-]+(?:\/[\w.-]*[\w-])?)+/y;
const WORD = /\w/;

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

/** For each run, the index of the next run of equal length, or -1. One pass, right to left. */
function closers(runs: readonly Run[]): number[] {
  const nextOfLength = new Map<number, number>();
  const closer: number[] = Array.from({ length: runs.length }, () => -1);
  for (let r = runs.length - 1; r >= 0; r -= 1) {
    const run = runs[r];
    if (run === undefined) continue;
    closer[r] = nextOfLength.get(run.length) ?? -1;
    nextOfLength.set(run.length, r);
  }
  return closer;
}

/**
 * `text[from, to)` with each mention rendered as code, fenced by `fence`. A space keeps the
 * fence from merging into a backtick run beside it.
 */
function neutralised(text: string, from: number, to: number, fence: string): string {
  let out = "";
  let plainFrom = from;
  let i = from;
  while (i < to) {
    if (text[i] === "@" && !WORD.test(text[i - 1] ?? "")) {
      MENTION.lastIndex = i;
      const m = MENTION.exec(text);
      if (m !== null) {
        const before = text[i - 1] === "`" ? " " : "";
        const after = text[i + m[0].length] === "`" ? " " : "";
        out += `${text.slice(plainFrom, i)}${before}${fence}${m[0]}${fence}${after}`;
        i += m[0].length;
        plainFrom = i;
        continue;
      }
    }
    i += 1;
  }
  return out + text.slice(plainFrom, to);
}

export function withoutMentions(text: string): string {
  const runs = backtickRuns(text);
  const closer = closers(runs);
  // The code spans, left to right: a run opens one only when a later run of equal length closes it.
  const spans: Array<readonly [number, number]> = [];
  let literalRun = false;
  for (let r = 0; r < runs.length;) {
    const run = runs[r];
    const close = closer[r] ?? -1;
    const closing = close === -1 ? undefined : runs[close];
    if (run === undefined) break;
    if (closing === undefined) {
      literalRun = true;
      r += 1;
      continue;
    }
    spans.push([run.start, closing.start + closing.length]);
    r = close + 1;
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
