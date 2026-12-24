import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { withoutMentions } from "../../../src/domain/publish/markdownSafe.js";

// ac-mention: no mention survives outside a code span that an equal-length backtick run closes.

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

function bareMentions(text: string): number[] {
  const spans = codeSpans(text);
  const bare: number[] = [];
  for (const m of text.matchAll(/(?<![\w])@[\w-]+(?:\/[\w.-]*[\w-])?/g)) {
    if (!spans.some(([start, end]) => m.index >= start && m.index < end)) bare.push(m.index);
  }
  return bare;
}

describe("withoutMentions properties", () => {
  it("keeps the span of `a` @victim and neutralises the mention", () => {
    expect(withoutMentions("`a` @victim")).toBe("`a` `@victim`");
  });

  it("leaves no @name outside an equal-length code span", () => {
    const piece = fc.constantFrom("`", "``", "```", " ", "a", "b", "@", "/", "@victim", "@a/b");
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 14 }), (pieces) => {
        const output = withoutMentions(pieces.join(""));
        expect(bareMentions(output)).toEqual([]);
      }),
      { seed: 20261224, numRuns: 500 },
    );
  });
});
