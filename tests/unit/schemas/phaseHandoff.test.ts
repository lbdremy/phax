// The phase-handoff format: strict (every key required, any other refused,
// every issue reported), and the spec's example document reads and round-trips.
import { Result, Schema, SchemaIssue } from "effect";
import { describe, expect, it } from "vitest";
import { parsePhaseHandoff } from "../../../packages/schemas/src/index.js";
import { CURRENT_SHAPES } from "../../../packages/schemas/src/generated/index.js";
import {
  PhaseHandoffFileSchema,
  decodePhaseHandoffFile,
} from "../../../src/schemas/phaseHandoff.js";
import { CURRENT_STAMPS } from "../../../src/schemas/release.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";

const STAMP = schemaUrl("phase-handoff", CURRENT_STAMPS["phase-handoff"]);

// The spec's after-example, at the current stamp.
const example = {
  $schema: STAMP,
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

function issues(input: unknown): ReadonlyArray<{ path: string; message: string }> {
  const decoded = decodePhaseHandoffFile(input);
  if (Result.isSuccess(decoded)) throw new Error("expected a refusal");
  return SchemaIssue.makeFormatterStandardSchemaV1()(decoded.failure.issue).issues.map((issue) => ({
    path: (issue.path ?? [])
      .map((segment) => (typeof segment === "object" ? String(segment.key) : String(segment)))
      .join("."),
    message: issue.message,
  }));
}

describe("phase-handoff", () => {
  it("refuses a document lacking mustKnow and carrying notes with one issue each", () => {
    const { mustKnow: _mustKnow, ...rest } = example;
    const found = issues({ ...rest, notes: ["a note"] });
    expect(found.map(({ path }) => path).toSorted()).toEqual(["mustKnow", "notes"]);
    expect(found.find(({ path }) => path === "mustKnow")?.message).toMatch(/missing/i);
    expect(found.find(({ path }) => path === "notes")?.message).toMatch(/unexpected/i);
  });

  it("decodes the spec's example and round-trips it through encode and decode", () => {
    const decoded = decodePhaseHandoffFile(example);
    if (Result.isFailure(decoded)) throw new Error(String(decoded.failure));
    expect(decoded.success).toEqual(example);
    const encoded = Schema.encodeSync(PhaseHandoffFileSchema)(decoded.success);
    expect(encoded).toEqual(example);
    const again = decodePhaseHandoffFile(JSON.parse(JSON.stringify(encoded)));
    expect(Result.isSuccess(again) && again.success).toEqual(example);
  });

  it("is read by the package as its current shape", () => {
    expect(parsePhaseHandoff(example)).toEqual({
      ok: true,
      shape: CURRENT_SHAPES["phase-handoff"],
      value: example,
    });
  });

  // Effect reports an empty non-empty array as its missing first element.
  it("refuses an empty delivered at delivered", () => {
    expect(issues({ ...example, delivered: [] })).toEqual([
      { path: "delivered.0", message: expect.stringMatching(/missing/i) },
    ]);
  });
});
