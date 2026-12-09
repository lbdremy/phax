// A phase handoff document as Markdown: the phase-handoff.md phax writes beside
// phase-handoff.json, and what every reader is given. It holds the document's
// facts and nothing else, under five headings in a fixed order, and names no
// next phase: it reads the same for a phase that has none. Pure.
import type { PhaseHandoff } from "../../schemas/phaseHandoff.js";

/** A list item: `- ` then the text, its following lines indented under the item. */
function item(text: string): string {
  return `- ${text.split("\n").join("\n  ")}`;
}

/** A path as a code span, fenced by more backticks than it holds. */
function codeSpan(path: string): string {
  const longest = Math.max(0, ...[...path.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = "`".repeat(longest + 1);
  const padded = longest > 0 ? ` ${path} ` : path;
  return `${fence}${padded}${fence}`;
}

/** One section: its heading, a blank line, then its items, or `- (none)` when it has none. */
function section(heading: string, items: ReadonlyArray<string>): string[] {
  return [`## ${heading}`, "", ...(items.length === 0 ? ["- (none)"] : items.map(item)), ""];
}

/**
 * The document as Markdown: what was delivered, the key decisions with their
 * reasons, the exact locations with their names, what a reader needs to know,
 * and each justification's reason followed by the deviation paths it covers.
 * An empty section reads `- (none)`.
 */
export function renderHandoffMarkdown(document: PhaseHandoff): string {
  return [
    ...section("What was delivered", document.delivered),
    ...section(
      "Key decisions and why",
      document.decisions.map(({ decision, why }) => `${decision} — ${why}`),
    ),
    ...section(
      "Exact locations (file paths and exported names)",
      document.locations.map(({ path, names }) => `${path} — ${names.join(", ")}`),
    ),
    ...section("What a reader needs to know", document.mustKnow),
    ...section(
      "Deviations and their justifications",
      document.deviationJustifications.map(
        ({ paths, why }) => `${why} — ${paths.map(codeSpan).join(", ")}`,
      ),
    ),
  ].join("\n");
}
