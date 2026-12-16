// The draft operations: justify names explicit deviation paths (refusing unknown, covered and
// twice-named ones; --replace moves paths), add appends to a section, and the deviation lines.
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import {
  addToDraft,
  justify,
  type JustifyCall,
  renderDeviationLines,
  renderJustifyRefusal,
} from "../../../src/domain/handoff/draft.js";
import type { Deviation } from "../../../src/schemas/deviation.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import type { PhaseHandoffDraft } from "../../../src/schemas/phaseHandoff.js";

const A_CSV = "tests/fixtures/invoices/a.csv";
const B_CSV = "tests/fixtures/invoices/b.csv";
const RENAMED = "src/app/csv.ts";
const RENAMED_FROM = "src/legacy/csv.ts";
const DELETED = "src/legacy/format.ts";
const EXPORT_DOC = "docs/export.md";

const DEVIATIONS: ReadonlyArray<Deviation> = [
  { kind: "renamed", path: RENAMED, from: RENAMED_FROM },
  { kind: "deleted", path: DELETED },
  { kind: "unplanned-created", path: A_CSV },
  { kind: "unplanned-created", path: B_CSV },
  { kind: "missing-edit", path: EXPORT_DOC },
];

const DRAFT: PhaseHandoffDraft = {
  $schema: currentSchemaUrl("phase-handoff"),
  delivered: [],
  decisions: [],
  locations: [],
  mustKnow: [],
  deviations: DEVIATIONS,
  deviationJustifications: [],
};

const withJustifications = (
  deviationJustifications: PhaseHandoffDraft["deviationJustifications"],
): PhaseHandoffDraft => ({ ...DRAFT, deviationJustifications });

const call = (
  paths: readonly [string, ...string[]],
  why: string,
  replace = false,
): JustifyCall => ({ paths, why, replace });

describe("justify", () => {
  it("adds one justification, last, naming exactly the given paths", () => {
    const first = withJustifications([{ paths: [DELETED], why: "removed" }]);
    const result = justify(first, DEVIATIONS, call([A_CSV, B_CSV], "fixtures"));
    expect(result).toEqual(
      Result.succeed(
        withJustifications([
          { paths: [DELETED], why: "removed" },
          { paths: [A_CSV, B_CSV], why: "fixtures" },
        ]),
      ),
    );
  });

  it("refuses a path another justification covers, naming it and its justification", () => {
    const draft = withJustifications([{ paths: [A_CSV], why: "a fixture" }]);
    const result = justify(draft, DEVIATIONS, call([A_CSV, EXPORT_DOC], "kept"));
    expect(result).toEqual(
      Result.fail({ kind: "paths", refused: [{ kind: "covered", path: A_CSV, justification: 0 }] }),
    );
    if (Result.isFailure(result)) {
      expect(renderJustifyRefusal(result.failure)).toBe(
        [
          `✗ \`${A_CSV}\` is already covered by \`deviationJustifications[0]\``,
          "  the draft is unchanged",
          "help: `--replace` moves a path that is already covered",
        ].join("\n"),
      );
    }
  });

  it("refuses a rename's old path, naming the new path to give instead", () => {
    const result = justify(DRAFT, DEVIATIONS, call([RENAMED_FROM], "moved"));
    expect(result).toEqual(
      Result.fail({
        kind: "paths",
        refused: [{ kind: "unknown", path: RENAMED_FROM, renamedTo: RENAMED }],
      }),
    );
    if (Result.isFailure(result)) {
      expect(renderJustifyRefusal(result.failure)).toBe(
        [
          `✗ \`${RENAMED_FROM}\` is not a deviation of this phase, because it is the old path of the rename to \`${RENAMED}\``,
          "  the draft is unchanged",
          `help: name \`${RENAMED}\``,
        ].join("\n"),
      );
    }
  });

  it("refuses every refused path of a call, one line each, in the call's order", () => {
    const draft = withJustifications([{ paths: [A_CSV], why: "a fixture" }]);
    const result = justify(draft, DEVIATIONS, call(["src/app/extra.ts", A_CSV, B_CSV], "x"));
    expect(
      Result.isFailure(result) ? renderJustifyRefusal(result.failure).split("\n") : [],
    ).toEqual([
      "✗ `src/app/extra.ts` is not a deviation of this phase",
      `✗ \`${A_CSV}\` is already covered by \`deviationJustifications[0]\``,
      "  the draft is unchanged",
      "help: `phax handoff deviations` lists the deviations of this phase",
      "help: `--replace` moves a path that is already covered",
    ]);
  });

  it("refuses a path given twice in one call as a refused call", () => {
    const result = justify(DRAFT, DEVIATIONS, call([A_CSV, B_CSV, A_CSV], "fixtures"));
    expect(result).toEqual(Result.fail({ kind: "call", path: A_CSV }));
  });

  it("--replace moves a named path into the new justification, keeping the others", () => {
    const draft = withJustifications([
      { paths: [A_CSV, B_CSV], why: "fixtures" },
      { paths: [DELETED], why: "removed" },
    ]);
    const result = justify(draft, DEVIATIONS, call([A_CSV, EXPORT_DOC], "the export", true));
    expect(result).toEqual(
      Result.succeed(
        withJustifications([
          { paths: [B_CSV], why: "fixtures" },
          { paths: [DELETED], why: "removed" },
          { paths: [A_CSV, EXPORT_DOC], why: "the export" },
        ]),
      ),
    );
  });

  it("--replace drops a justification left with no path", () => {
    const draft = withJustifications([
      { paths: [DELETED], why: "removed" },
      { paths: [A_CSV, B_CSV], why: "fixtures" },
    ]);
    const result = justify(draft, DEVIATIONS, call([DELETED], "removed with git rm", true));
    expect(result).toEqual(
      Result.succeed(
        withJustifications([
          { paths: [A_CSV, B_CSV], why: "fixtures" },
          { paths: [DELETED], why: "removed with git rm" },
        ]),
      ),
    );
  });

  it("--replace still refuses an unknown path, and the draft is not changed", () => {
    const draft = withJustifications([{ paths: [A_CSV], why: "a fixture" }]);
    const result = justify(draft, DEVIATIONS, call([A_CSV, "src/unknown.ts"], "x", true));
    expect(result).toEqual(
      Result.fail({
        kind: "paths",
        refused: [{ kind: "unknown", path: "src/unknown.ts", renamedTo: null }],
      }),
    );
  });
});

describe("addToDraft", () => {
  it("appends to delivered, decisions, locations and mustKnow", () => {
    const steps = [
      { field: "delivered", value: "the CSV export use case" },
      { field: "decision", value: "Amounts in minor units", why: "the ledger stores cents" },
      {
        field: "location",
        value: "src/app/exportInvoices.ts",
        names: "exportInvoices, ExportError",
      },
      { field: "must-know", value: "At most 10 000 invoices per call" },
    ] as const;
    let draft = DRAFT;
    for (const step of steps) {
      const result = addToDraft(draft, step);
      if (Result.isFailure(result)) throw new Error(result.failure.message);
      draft = result.success;
    }
    expect(draft).toEqual({
      ...DRAFT,
      delivered: ["the CSV export use case"],
      decisions: [{ decision: "Amounts in minor units", why: "the ledger stores cents" }],
      locations: [{ path: "src/app/exportInvoices.ts", names: ["exportInvoices", "ExportError"] }],
      mustKnow: ["At most 10 000 invoices per call"],
    });
  });

  const refused: ReadonlyArray<{
    readonly name: string;
    readonly call: Parameters<typeof addToDraft>[1];
    readonly message: string;
  }> = [
    {
      name: "a decision without --why",
      call: { field: "decision", value: "Amounts in minor units" },
      message: [
        "✗ `add decision` has no `--why`",
        "  the draft is unchanged",
        "help: give the decision's reason with `--why <text>`",
      ].join("\n"),
    },
    {
      name: "a location without --names",
      call: { field: "location", value: "src/a.ts" },
      message: [
        "✗ `add location` has no `--names`",
        "  the draft is unchanged",
        "help: give the names a reader uses there with `--names <a,b>`",
      ].join("\n"),
    },
    {
      name: "a location with an empty name",
      call: { field: "location", value: "src/a.ts", names: "a,,b" },
      message: [
        '✗ `--names "a,,b"` holds an empty name',
        "  the draft is unchanged",
        "help: give a name between each pair of commas in `--names`",
      ].join("\n"),
    },
    {
      name: "a location whose names are all blank",
      call: { field: "location", value: "src/a.ts", names: " , " },
      message: [
        '✗ `--names " , "` holds an empty name',
        "  the draft is unchanged",
        "help: give a name between each pair of commas in `--names`",
      ].join("\n"),
    },
  ];
  for (const { name, call: added, message } of refused) {
    it(`refuses ${name} as a refused call`, () => {
      expect(addToDraft(DRAFT, added)).toEqual(Result.fail({ kind: "call", message }));
    });
  }
});

describe("renderDeviationLines", () => {
  it("prints each kind and path aligned, a rename with its old path, then the paths as JSON", () => {
    expect(renderDeviationLines(DEVIATIONS)).toBe(
      [
        "renamed            src/app/csv.ts  (from src/legacy/csv.ts)",
        "deleted            src/legacy/format.ts",
        "unplanned-created  tests/fixtures/invoices/a.csv",
        "unplanned-created  tests/fixtures/invoices/b.csv",
        "missing-edit       docs/export.md",
        "",
        '["src/app/csv.ts", "src/legacy/format.ts", "tests/fixtures/invoices/a.csv", "tests/fixtures/invoices/b.csv", "docs/export.md"]',
      ].join("\n"),
    );
  });

  it("says there is none, then an empty array", () => {
    expect(renderDeviationLines([])).toBe("(no deviations)\n\n[]");
  });
});
