// The linear helpers and parsers give the same results as the regexes they replaced. The originals
// are written here, applied to the same generated strings, with a fixed seed.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  collapseLineBreakRuns,
  parseH2Title,
  parsePhaseHeading,
  trimTrailingWhitespace,
} from "../../../src/domain/text/whitespace.js";

const SEED = 20_261_224;
const NUM_RUNS = 3000;

const CHARS = [" ", "\t", "\r", "\n", "\u2028", "\u00a0", "a", "b", "x"] as const;
const shortText = fc.string({ unit: fc.constantFrom(...CHARS), maxLength: 40 });

const assertEquivalent = <T>(arbitrary: fc.Arbitrary<T>, check: (value: T) => void): void =>
  fc.assert(fc.property(arbitrary, check), { seed: SEED, numRuns: NUM_RUNS });

describe("collapseLineBreakRuns", () => {
  it("equals the original regex replacement for cr-or-lf, in both spellings of it", () => {
    assertEquivalent(shortText, (text) => {
      const collapsed = collapseLineBreakRuns(text, "cr-or-lf");
      expect(collapsed).toBe(text.replace(/\s*[\r\n]+\s*/g, " "));
      expect(collapsed).toBe(text.replace(/\s*(?:\r\n?|\n)\s*/g, " "));
    });
  });

  it("equals the original regex replacement for lf, with and without the optional carriage return", () => {
    assertEquivalent(shortText, (text) => {
      const collapsed = collapseLineBreakRuns(text, "lf");
      expect(collapsed).toBe(text.replace(/\s*\n+\s*/g, " "));
      expect(collapsed).toBe(text.replace(/\s*\r?\n\s*/g, " "));
    });
  });

  it("keeps the trimmed result of every site that trims after it", () => {
    assertEquivalent(shortText, (text) => {
      expect(collapseLineBreakRuns(text, "cr-or-lf").trim()).toBe(
        text.replace(/\s*(?:\r\n?|\n)\s*/g, " ").trim(),
      );
      expect(collapseLineBreakRuns(text, "lf").trim()).toBe(
        text.replace(/\s*\r?\n\s*/g, " ").trim(),
      );
    });
  });
});

describe("trimTrailingWhitespace", () => {
  it("equals the original regex replacement", () => {
    assertEquivalent(shortText, (text) => {
      expect(trimTrailingWhitespace(text)).toBe(text.replace(/\s+$/, ""));
    });
  });
});

describe("parseH2Title", () => {
  const original = (line: string): string | null => /^## (.+?)\s*$/.exec(line)?.[1] ?? null;

  it("equals the title the original regex captures, or null when it does not match", () => {
    assertEquivalent(shortText, (rest) => {
      expect(parseH2Title(`## ${rest}`)).toBe(original(`## ${rest}`));
      expect(parseH2Title(rest)).toBe(original(rest));
    });
  });

  it("agrees on lines that carry a line break in the middle", () => {
    assertEquivalent(
      fc.tuple(shortText, fc.constantFrom("\r", "\u2028", "\u2029", "\n"), shortText),
      ([before, terminator, after]) => {
        const line = `## ${before}${terminator}${after}`;
        expect(parseH2Title(line)).toBe(original(line));
      },
    );
  });
});

describe("parsePhaseHeading", () => {
  const original = (source: string): { id: string; title: string } | null => {
    const match = /^##\s+(phase-\d{2})\s*[—–-]\s*(.+?)\s*\{#[^}]*\}\s*$/i.exec(source);
    return match === null ? null : { id: match[1] ?? "", title: match[2] ?? "" };
  };

  // Tokens that make a heading, and ones that break it, in any order.
  const TOKENS = [
    "##",
    "phase-01",
    "PHASE-02",
    "phase-3",
    "—",
    "–",
    "-",
    "{#",
    "}",
    "{#a}",
    " ",
    "\t",
    "\r",
    "\n",
    "\u2028",
    "\u00a0",
    "a",
    "b",
  ] as const;
  const anyTokens = fc
    .array(fc.constantFrom(...TOKENS), { maxLength: 14 })
    .map((tokens) => tokens.join(""));

  const whitespace = fc.string({
    unit: fc.constantFrom(" ", "\t", "\r", "\n", "\u2028"),
    maxLength: 4,
  });
  const title = fc.string({
    unit: fc.constantFrom("a", "b", " ", "\n", "\r", "{", "#", "}", "\u2028"),
    maxLength: 12,
  });
  const shaped = fc
    .tuple(
      fc.constantFrom("##", "#"),
      whitespace,
      fc.constantFrom("phase-01", "Phase-12", "PHASE-07", "phase-1"),
      whitespace,
      fc.constantFrom("—", "–", "-", ":"),
      whitespace,
      title,
      whitespace,
      fc.constantFrom("{#phase-01}", "{#}", "{#a", "{# }"),
      whitespace,
    )
    .map((parts) => parts.join(""));

  it("equals the id and title the original regex captures on headings built from tokens", () => {
    assertEquivalent(anyTokens, (source) => {
      expect(parsePhaseHeading(source)).toEqual(original(source));
    });
  });

  it("equals the id and title the original regex captures on near-valid headings", () => {
    assertEquivalent(shaped, (source) => {
      expect(parsePhaseHeading(source)).toEqual(original(source));
    });
  });

  it("reads the heading of a plan as the regex did", () => {
    const source = "## phase-02 — Make whitespace handling linear {#phase-02-linear}";
    expect(parsePhaseHeading(source)).toEqual({
      id: "phase-02",
      title: "Make whitespace handling linear",
    });
    expect(parsePhaseHeading(source)).toEqual(original(source));
  });
});
