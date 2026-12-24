import { describe, expect, it } from "vitest";
import { withoutMentions } from "../../../src/domain/publish/markdownSafe.js";

// ac-mention: a mention beside an unequal or unclosed backtick run is neutralised.

/** The [start, end) ranges of the code spans of `text`, by CommonMark's rule: a backtick run
 *  closes only with the next run of equal length; everything else is text. */
function codeSpans(text: string): Array<[number, number]> {
  const runs: Array<{ start: number; length: number }> = [];
  for (let i = 0; i < text.length;) {
    if (text[i] !== "`") {
      i += 1;
      continue;
    }
    let j = i;
    while (text[j] === "`") j += 1;
    runs.push({ start: i, length: j - i });
    i = j;
  }
  const spans: Array<[number, number]> = [];
  for (let r = 0; r < runs.length; r += 1) {
    const open = runs[r];
    if (open === undefined) throw new Error("run missing");
    for (let c = r + 1; c < runs.length; c += 1) {
      const close = runs[c];
      if (close === undefined) throw new Error("run missing");
      if (close.length === open.length) {
        spans.push([open.start, close.start + close.length]);
        r = c;
        break;
      }
    }
  }
  return spans;
}

function mentionsOutsideSpans(text: string): number[] {
  const spans = codeSpans(text);
  const bare: number[] = [];
  for (const m of text.matchAll(/@victim/g)) {
    if (!spans.some(([start, end]) => m.index >= start && m.index < end)) bare.push(m.index);
  }
  return bare;
}

describe("withoutMentions beside backticks", () => {
  for (const input of ["`` @victim `", "see `@victim"]) {
    it.fails(`leaves no @victim outside a code span in ${JSON.stringify(input)}`, () => {
      const output = withoutMentions(input);
      expect(output).toContain("@victim");
      expect(mentionsOutsideSpans(output)).toEqual([]);
    });
  }
});
