// renderHandoffMarkdown: the phase-handoff.md phax writes from an accepted document. The spec's
// example renders each of its five sections in order, the justifications with their reasons and
// paths, and nothing about a next phase.
import { describe, expect, it } from "vitest";
import { renderHandoffMarkdown } from "../../../src/domain/handoff/render.js";
import type { PhaseHandoff } from "../../../src/schemas/phaseHandoff.js";

const EXAMPLE: PhaseHandoff = {
  delivered: ["src/app/exportInvoices.ts: the CSV export use case"],
  decisions: [{ decision: "Amounts in minor units", why: "the ledger stores cents" }],
  locations: [{ path: "src/app/exportInvoices.ts", names: ["exportInvoices", "ExportError"] }],
  mustKnow: ["An export reads at most 10 000 invoices per call"],
  deviations: [
    { kind: "renamed", path: "src/app/csv.ts", from: "src/legacy/csv.ts" },
    { kind: "unplanned-created", path: "tests/fixtures/invoices/a.csv" },
    { kind: "unplanned-created", path: "tests/fixtures/invoices/b.csv" },
  ],
  deviationJustifications: [
    {
      paths: ["tests/fixtures/invoices/a.csv", "tests/fixtures/invoices/b.csv"],
      why: "fixtures the plan named by folder",
    },
    { paths: ["src/app/csv.ts"], why: "moved from src/legacy/ so the export owns it" },
  ],
};

const EMPTY: PhaseHandoff = {
  delivered: ["the one artifact"],
  decisions: [],
  locations: [],
  mustKnow: [],
  deviations: [],
  deviationJustifications: [],
};

describe("renderHandoffMarkdown", () => {
  it("renders the spec's example: every section in order, each justification with its paths", () => {
    expect(renderHandoffMarkdown(EXAMPLE)).toBe(
      [
        "## What was delivered",
        "",
        "- src/app/exportInvoices.ts: the CSV export use case",
        "",
        "## Key decisions and why",
        "",
        "- Amounts in minor units — the ledger stores cents",
        "",
        "## Exact locations (file paths and exported names)",
        "",
        "- src/app/exportInvoices.ts — exportInvoices, ExportError",
        "",
        "## What a reader needs to know",
        "",
        "- An export reads at most 10 000 invoices per call",
        "",
        "## Deviations and their justifications",
        "",
        "- fixtures the plan named by folder — `tests/fixtures/invoices/a.csv`, `tests/fixtures/invoices/b.csv`",
        "- moved from src/legacy/ so the export owns it — `src/app/csv.ts`",
        "",
      ].join("\n"),
    );
  });

  it("says nothing about a next phase", () => {
    for (const document of [EXAMPLE, EMPTY]) {
      expect(renderHandoffMarkdown(document).toLowerCase()).not.toContain("next phase");
    }
  });

  it("renders an empty section as `- (none)`", () => {
    expect(renderHandoffMarkdown(EMPTY)).toBe(
      [
        "## What was delivered",
        "",
        "- the one artifact",
        "",
        "## Key decisions and why",
        "",
        "- (none)",
        "",
        "## Exact locations (file paths and exported names)",
        "",
        "- (none)",
        "",
        "## What a reader needs to know",
        "",
        "- (none)",
        "",
        "## Deviations and their justifications",
        "",
        "- (none)",
        "",
      ].join("\n"),
    );
  });

  it("keeps a multi-line entry inside its list item, and fences a path holding a backtick", () => {
    const rendered = renderHandoffMarkdown({
      ...EMPTY,
      delivered: ["first line\nsecond line"],
      deviations: [{ kind: "deleted", path: "docs/a`b.md" }],
      deviationJustifications: [{ paths: ["docs/a`b.md"], why: "removed" }],
    });
    expect(rendered).toContain("- first line\n  second line\n");
    expect(rendered).toContain("- removed — `` docs/a`b.md ``\n");
  });

  it("shows the deviations through their justifications alone: an unjustified one is not listed", () => {
    const rendered = renderHandoffMarkdown({ ...EMPTY, deviations: EXAMPLE.deviations });
    expect(rendered).not.toContain("src/app/csv.ts");
    expect(rendered).not.toContain("src/legacy/csv.ts");
  });
});
