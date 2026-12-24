import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { withoutMentions } from "../../../src/domain/publish/markdownSafe.js";

// ac-mention: no mention survives in the text that GitHub renders outside a code span.

const ASCII_PUNCTUATION = new Set("!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~");

/**
 * The text GitHub renders outside code spans, by CommonMark's rules, with each code span replaced
 * by one space. Outside a code span, a backslash before an ASCII punctuation character is an
 * escape: the backslash disappears and the character is literal, so an escaped backtick opens no
 * span. A backtick run opens a span only when a later run of the same length closes it, and inside
 * a span a backslash is literal.
 */
function renderedOutsideSpans(text: string): string {
  const runLength = (at: number): number => {
    let j = at;
    while (text[j] === "`") j += 1;
    return j - at;
  };
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === undefined) throw new Error("index out of range");
    const next = text[i + 1];
    if (ch === "\\" && next !== undefined && ASCII_PUNCTUATION.has(next)) {
      out += next;
      i += 2;
      continue;
    }
    if (ch !== "`") {
      out += ch;
      i += 1;
      continue;
    }
    const length = runLength(i);
    let closeEnd = -1;
    for (let k = i + length; k < text.length;) {
      if (text[k] !== "`") {
        k += 1;
        continue;
      }
      const candidate = runLength(k);
      if (candidate === length) {
        closeEnd = k + candidate;
        break;
      }
      k += candidate;
    }
    if (closeEnd === -1) {
      out += "`".repeat(length);
      i += length;
    } else {
      out += " ";
      i = closeEnd;
    }
  }
  return out;
}

/** The mentions in the rendered text: an `@` after no word character, then a login, which starts
 *  with a letter or a digit. */
function bareMentions(text: string): string[] {
  return [...renderedOutsideSpans(text).matchAll(/(?<!\w)@[A-Za-z0-9][\w-]*/g)].map((m) => m[0]);
}

describe("withoutMentions properties", () => {
  it("keeps the span of `a` @victim and neutralises the mention", () => {
    expect(withoutMentions("`a` @victim")).toBe("`a` `@victim`");
  });

  it.each([
    "\\`@victim`",
    "\\@victim",
    "a \\@victim",
    "\\\\@victim",
    "\\\\\\@victim",
    "\\``@victim``",
    "`\\`@victim`",
  ])("leaves no @victim in the rendered text of %s", (input) => {
    const output = withoutMentions(input);
    expect(output).toContain("@victim");
    expect(bareMentions(output)).toEqual([]);
  });

  it("leaves no @name in the rendered text outside a code span", () => {
    const piece = fc.constantFrom(
      "`",
      "``",
      "```",
      "\\",
      " ",
      "a",
      "b",
      "@",
      "/",
      "@victim",
      "@a/b",
    );
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 14 }), (pieces) => {
        const output = withoutMentions(pieces.join(""));
        expect(bareMentions(output)).toEqual([]);
      }),
      { seed: 20261224, numRuns: 1000 },
    );
  });
});
