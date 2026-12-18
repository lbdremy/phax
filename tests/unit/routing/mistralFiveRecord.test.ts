// ac-catalog-record: the catalog docs keep Mistral 5 Flash and Nano in step with the code —
// docs/model-catalog.md lists each with its status, the 2026-12-18 real calls, and says when
// claude-sonnet-5-5 reaches Flash; docs/model-catalog-record.md §3 names each Claude anchor, which
// agrees with DEFAULT_MODEL_ROUTING.equivalence.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL_ROUTING } from "../../../src/domain/routing/defaults.js";

const REPO = join(import.meta.dirname, "../../..");
const readRepoFile = (path: string): string => readFileSync(join(REPO, path), "utf8");

/** The lines of `doc` from the first line starting with `from` up to the next starting with `to`. */
function sectionOf(doc: string, from: string, to: string): string {
  const start = doc.indexOf(`\n${from}`);
  const end = doc.indexOf(`\n${to}`, start + 1);
  expect(start, from).toBeGreaterThanOrEqual(0);
  expect(end, to).toBeGreaterThan(start);
  return doc.slice(start, end);
}

/** A markdown table's rows whose first cell is a backticked id, keyed by that id. */
function rowsById(section: string): ReadonlyMap<string, readonly string[]> {
  const rows = new Map<string, readonly string[]>();
  for (const line of section.split("\n")) {
    const match = /^\|\s*`([^`]+)`\s*\|/.exec(line);
    if (!match?.[1]) continue;
    rows.set(
      match[1],
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
  }
  return rows;
}

describe("ac-catalog-record: Mistral 5 Flash and Nano in the catalog docs", () => {
  const catalogRows = rowsById(
    sectionOf(readRepoFile("docs/model-catalog.md"), "### mistral-vibe", "## 3."),
  );
  const anchorRows = rowsById(
    sectionOf(readRepoFile("docs/model-catalog-record.md"), "## 3.", "## 4."),
  );

  it("lists mistral-5-0-flash active, naming 2026-12-18 and the real calls", () => {
    // Columns: id, family, efforts, status, read from, real call, since.
    const row = catalogRows.get("mistral-5-0-flash");
    expect(row?.[3]).toBe("`active`");
    expect(row?.[5]).toContain("2026-12-18");
    expect(row?.[5]).toContain("real calls");
    expect(row?.[6]).toContain("2026-12-18");
  });

  it("lists mistral-5-0-nano by-name, naming 2026-12-18 and the real calls", () => {
    const row = catalogRows.get("mistral-5-0-nano");
    expect(row?.[3]).toBe("`by-name`");
    expect(row?.[5]).toContain("2026-12-18");
    expect(row?.[5]).toContain("real calls");
    expect(row?.[6]).toContain("2026-12-18");
  });

  it("names each anchor and downgrade, agreeing with DEFAULT_MODEL_ROUTING.equivalence", () => {
    // Columns: spoke, anchor, edges, basis, since.
    for (const id of ["mistral-5-0-flash", "mistral-5-0-nano"] as const) {
      const row = anchorRows.get(id);
      const edges = DEFAULT_MODEL_ROUTING.equivalence[id];
      expect(edges, id).toBeDefined();
      const anchorClaude = new Set(Object.values(edges ?? {}).map((edge) => edge.claude));
      expect(anchorClaude.size, id).toBe(1);
      expect(row?.[1], id).toBe(`\`${[...anchorClaude][0]}\``);
      expect(row?.[2], id).toContain("downgrade");
      for (const edge of Object.values(edges ?? {})) {
        expect(edge.relation, id).toBe("downgrade");
      }
    }
  });

  it("docs/model-catalog.md §3 says claude-sonnet-5-5 reaches Flash at low, high and max", () => {
    const section = sectionOf(readRepoFile("docs/model-catalog.md"), "## 3.", "## 4.");
    expect(section).toContain("claude-sonnet-5-5");
    expect(section).toContain("mistral-5-0-flash");
    expect(section).toContain("`low`, `high` and `max`");
  });
});
