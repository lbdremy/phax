// Whitespace helpers over agent text. They still use the regexes that reportText.ts and revision.ts
// used before, which are quadratic on a long run of spaces; the implementation phase makes them linear.

/**
 * Replaces each maximal run of JS whitespace (`\s`) that contains a line break
 * with one space, and leaves every other run unchanged. A line break is `\r` or
 * `\n` for `"cr-or-lf"`, and `\n` for `"lf"`.
 */
export function collapseLineBreakRuns(text: string, breaks: "cr-or-lf" | "lf"): string {
  return breaks === "cr-or-lf"
    ? text.replace(/\s*[\r\n]+\s*/g, " ")
    : text.replace(/\s*\n+\s*/g, " ");
}

/** Removes trailing JS whitespace. */
export function trimTrailingWhitespace(text: string): string {
  return text.replace(/\s+$/, "");
}
