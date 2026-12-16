// The handoff judge: decoder findings first (every issue, alone when the document does not read
// even as a draft), then the list findings, the uncovered deviations, and the unknown and
// twice-named paths in document order. Coverage comes from the justifications' paths alone.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type DraftRead,
  type HandoffFinding,
  judgeHandoff,
  readDraft,
  renderFindingLine,
} from "../../../src/domain/handoff/judge.js";
import type { Deviation } from "../../../src/schemas/deviation.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import { checkProperty, propertyTimeout } from "../../helpers/property/harness.js";

const A_CSV = "tests/fixtures/invoices/a.csv";
const B_CSV = "tests/fixtures/invoices/b.csv";
const RENAMED = "src/app/csv.ts";
const RENAMED_FROM = "src/legacy/csv.ts";
const DELETED = "src/legacy/format.ts";
const EXPORT_DOC = "docs/export.md";

/** The spec's five deviations, in the reconciliation's order. */
const DEVIATIONS: ReadonlyArray<Deviation> = [
  { kind: "renamed", path: RENAMED, from: RENAMED_FROM },
  { kind: "deleted", path: DELETED },
  { kind: "unplanned-created", path: A_CSV },
  { kind: "unplanned-created", path: B_CSV },
  { kind: "missing-edit", path: EXPORT_DOC },
];

/** The draft as phax writes it. */
const DRAFT = {
  $schema: currentSchemaUrl("phase-handoff"),
  delivered: [] as string[],
  decisions: [] as { decision: string; why: string }[],
  locations: [] as { path: string; names: string[] }[],
  mustKnow: [] as string[],
  deviations: DEVIATIONS,
  deviationJustifications: [] as { paths: string[]; why: string }[],
};

const FILLED = {
  ...DRAFT,
  delivered: ["src/app/exportInvoices.ts: the CSV export use case"],
  decisions: [{ decision: "Amounts in minor units", why: "the ledger stores cents" }],
  locations: [{ path: "src/app/exportInvoices.ts", names: ["exportInvoices"] }],
  mustKnow: ["An export reads at most 10 000 invoices per call"],
};

const COVERING = [
  { paths: [A_CSV, B_CSV], why: "fixtures the plan named by folder" },
  { paths: [RENAMED, DELETED, EXPORT_DOC], why: "the legacy module moved" },
];

const text = (document: unknown): DraftRead => ({
  kind: "text",
  text: JSON.stringify(document),
});

const lines = (findings: ReadonlyArray<HandoffFinding>): ReadonlyArray<string> =>
  findings.map(renderFindingLine);

describe("judgeHandoff: the document as read", () => {
  const table: ReadonlyArray<{ readonly read: DraftRead; readonly line: string }> = [
    { read: { kind: "absent" }, line: ".phax-context/handoff.json: is missing" },
    {
      read: { kind: "linked", target: "/elsewhere/handoff.json" },
      line: ".phax-context/handoff.json: is a symbolic link to `/elsewhere/handoff.json`, which phax does not read",
    },
    { read: { kind: "not-a-file" }, line: ".phax-context/handoff.json: is not a regular file" },
    { read: { kind: "text", text: "{ not json" }, line: ".phax-context/handoff.json: is not JSON" },
  ];
  for (const { read, line } of table) {
    it(`refuses a ${read.kind} document with one file finding`, () => {
      const judgment = judgeHandoff(read, DEVIATIONS);
      expect(judgment.kind).toBe("undecodable");
      expect(lines(judgment.findings)).toEqual([line]);
    });
  }

  it("names the document as it is called", () => {
    expect(lines(judgeHandoff({ kind: "absent" }, DEVIATIONS, "stdin").findings)).toEqual([
      "stdin: is missing",
    ]);
  });
});

describe("judgeHandoff: decoder findings", () => {
  it("refuses the draft as written: delivered, then each deviation uncovered by path and kind", () => {
    const judgment = judgeHandoff(text(DRAFT), DEVIATIONS);
    expect(judgment.kind).toBe("undecodable");
    expect(lines(judgment.findings)).toEqual([
      "delivered: must not be empty",
      `deviation \`${RENAMED}\` (renamed from \`${RENAMED_FROM}\`) is covered by no justification`,
      `deviation \`${DELETED}\` (deleted) is covered by no justification`,
      `deviation \`${A_CSV}\` (unplanned-created) is covered by no justification`,
      `deviation \`${B_CSV}\` (unplanned-created) is covered by no justification`,
      `deviation \`${EXPORT_DOC}\` (missing-edit) is covered by no justification`,
    ]);
  });

  it("gives decoder findings alone, one per key, for a document lacking mustKnow and carrying notes", () => {
    const { mustKnow: _mustKnow, ...rest } = { ...FILLED, deviationJustifications: COVERING };
    const judgment = judgeHandoff(text({ ...rest, notes: ["x"] }), DEVIATIONS);
    expect(judgment.kind).toBe("undecodable");
    expect(judgment.findings).toEqual([
      { kind: "field", field: "notes", message: "is an unknown key" },
      { kind: "field", field: "mustKnow", message: "is missing" },
    ]);
  });

  it("lists every decoder issue, not the first only", () => {
    const judgment = judgeHandoff(
      text({
        ...FILLED,
        decisions: [{ decision: "", why: 3 }],
        locations: [{ path: "src/a.ts", names: [] }],
        deviationJustifications: [
          { paths: [A_CSV], why: "" },
          { paths: [], why: "nothing" },
        ],
      }),
      DEVIATIONS,
    );
    expect(judgment.kind).toBe("undecodable");
    expect(lines(judgment.findings)).toEqual([
      "decisions[0].decision: must not be empty",
      "decisions[0].why: Expected string, actual 3",
      "locations[0].names: must not be empty",
      "deviationJustifications[0].why: must not be empty",
      "deviationJustifications[1].paths: must not be empty",
    ]);
  });

  it("names the document itself when it is not an object", () => {
    expect(lines(judgeHandoff(text([]), DEVIATIONS).findings)).toEqual([
      "the document: Expected an object, actual []",
    ]);
  });

  it("refuses a $schema that names another stamp", () => {
    const judgment = judgeHandoff(text({ ...FILLED, $schema: "x" }), DEVIATIONS);
    expect(judgment.kind).toBe("undecodable");
    expect(judgment.findings.map((finding) => finding.kind)).toEqual(["field"]);
    expect(lines(judgment.findings)[0]).toMatch(/^\$schema: /);
  });
});

describe("judgeHandoff: an accepted document", () => {
  it("accepts a filled draft covering every deviation once, carrying the reconciliation's list", () => {
    const judgment = judgeHandoff(
      text({ ...FILLED, deviationJustifications: COVERING }),
      DEVIATIONS,
    );
    expect(judgment.kind).toBe("decoded");
    expect(judgment.findings).toEqual([]);
    if (judgment.kind !== "decoded") return;
    expect(judgment.document.deviations).toEqual(DEVIATIONS);
    expect(judgment.document.deviationJustifications).toEqual(COVERING);
  });

  it("records the reconciliation's deviations in place of an altered list", () => {
    const judgment = judgeHandoff(
      text({
        ...FILLED,
        deviations: DEVIATIONS.slice(1),
        deviationJustifications: COVERING,
      }),
      DEVIATIONS,
    );
    expect(judgment.kind).toBe("decoded");
    if (judgment.kind !== "decoded") return;
    expect(judgment.document.deviations).toEqual(DEVIATIONS);
    expect(judgment.findings.map((finding) => finding.kind)).toEqual(["dropped"]);
  });

  it("says a real deviation listed twice is listed twice, not that it is no deviation", () => {
    const judgment = judgeHandoff(
      text({
        ...FILLED,
        deviations: [...DEVIATIONS, DEVIATIONS[1]],
        deviationJustifications: COVERING,
      }),
      DEVIATIONS,
    );
    expect(judgment.kind).toBe("decoded");
    if (judgment.kind !== "decoded") return;
    expect(judgment.findings).toEqual([
      { kind: "added", field: "deviations[5]", listed: DEVIATIONS[1], first: "deviations[1]" },
    ]);
    expect(lines(judgment.findings)).toEqual([
      `deviations[5]: \`${DELETED}\` (deleted) is listed twice, because deviations[1] already lists it`,
    ]);
    // The recorded document carries the reconciliation's list, once each.
    expect(judgment.document.deviations).toEqual(DEVIATIONS);
  });
});

describe("judgeHandoff: the finding order", () => {
  const table: ReadonlyArray<{
    readonly name: string;
    readonly document: unknown;
    readonly findings: ReadonlyArray<string>;
  }> = [
    {
      name: "a path quoted only in text stays uncovered",
      document: {
        ...FILLED,
        decisions: [{ decision: "The page waits", why: `${EXPORT_DOC} waits for the notes` }],
        mustKnow: [`${EXPORT_DOC} is left for later`],
        deviationJustifications: [
          { paths: [A_CSV, B_CSV], why: "fixtures" },
          { paths: [RENAMED, DELETED], why: `moved; ${EXPORT_DOC} too` },
        ],
      },
      findings: [`deviation \`${EXPORT_DOC}\` (missing-edit) is covered by no justification`],
    },
    {
      name: "the spec's check example: uncovered, then the rename hint, then twice",
      document: {
        ...FILLED,
        deviationJustifications: [
          { paths: [A_CSV, B_CSV], why: "fixtures" },
          { paths: [RENAMED_FROM, DELETED, EXPORT_DOC], why: "moved" },
          { paths: [A_CSV], why: "again" },
        ],
      },
      findings: [
        `deviation \`${RENAMED}\` (renamed from \`${RENAMED_FROM}\`) is covered by no justification`,
        `deviationJustifications[1].paths[0]: \`${RENAMED_FROM}\` is not a deviation of this phase, because it is the old path of the rename to \`${RENAMED}\`, so name \`${RENAMED}\``,
        `deviationJustifications[2].paths[0]: \`${A_CSV}\` is also named by deviationJustifications[0].paths[0]`,
      ],
    },
    {
      name: "dropped, changed and added come first, then uncovered, then unknown and twice in document order",
      document: {
        ...FILLED,
        deviations: [
          { kind: "deleted", path: RENAMED },
          { kind: "deleted", path: DELETED },
          { kind: "unplanned-created", path: A_CSV },
          { kind: "unplanned-created", path: "src/extra.ts" },
          { kind: "unplanned-created", path: A_CSV },
        ],
        deviationJustifications: [
          { paths: [A_CSV, "src/app/extra.ts", A_CSV], why: "fixtures" },
          { paths: [DELETED, A_CSV], why: "moved" },
        ],
      },
      findings: [
        `deviations: \`${B_CSV}\` (unplanned-created) was dropped from the list, so list it as the reconciliation does`,
        `deviations: \`${EXPORT_DOC}\` (missing-edit) was dropped from the list, so list it as the reconciliation does`,
        `deviations[0]: \`${RENAMED}\` was changed to deleted, but the reconciliation lists it as renamed from \`${RENAMED_FROM}\``,
        "deviations[3]: `src/extra.ts` (unplanned-created) was added to the list, but it is not a deviation of this phase",
        `deviations[4]: \`${A_CSV}\` (unplanned-created) is listed twice, because deviations[2] already lists it`,
        `deviation \`${RENAMED}\` (renamed from \`${RENAMED_FROM}\`) is covered by no justification`,
        `deviation \`${B_CSV}\` (unplanned-created) is covered by no justification`,
        `deviation \`${EXPORT_DOC}\` (missing-edit) is covered by no justification`,
        "deviationJustifications[0].paths[1]: `src/app/extra.ts` is not a deviation of this phase",
        `deviationJustifications[0].paths[2]: \`${A_CSV}\` is also named by deviationJustifications[0].paths[0]`,
        `deviationJustifications[1].paths[1]: \`${A_CSV}\` is also named by deviationJustifications[0].paths[0]`,
      ],
    },
    {
      name: "a draft that reads only as a draft gives the decoder finding before the coverage ones",
      document: {
        ...DRAFT,
        deviationJustifications: [
          { paths: [...DEVIATIONS.map((d) => d.path), "x.ts"], why: "all" },
        ],
      },
      findings: [
        "delivered: must not be empty",
        "deviationJustifications[0].paths[5]: `x.ts` is not a deviation of this phase",
      ],
    },
  ];
  for (const { name, document, findings } of table) {
    it(name, () => {
      expect(lines(judgeHandoff(text(document), DEVIATIONS).findings)).toEqual(findings);
    });
  }

  it("carries each finding's path, kind and fields as data", () => {
    const judgment = judgeHandoff(
      text({
        ...FILLED,
        deviationJustifications: [
          { paths: [RENAMED_FROM, A_CSV], why: "moved" },
          { paths: [A_CSV, B_CSV, DELETED, EXPORT_DOC], why: "rest" },
        ],
      }),
      DEVIATIONS,
    );
    expect(judgment.findings).toEqual([
      { kind: "uncovered", path: RENAMED, deviation: "renamed", from: RENAMED_FROM },
      {
        kind: "unknown",
        field: "deviationJustifications[0].paths[0]",
        path: RENAMED_FROM,
        renamedTo: RENAMED,
      },
      {
        kind: "twice",
        field: "deviationJustifications[1].paths[0]",
        path: A_CSV,
        deviation: "unplanned-created",
        first: "deviationJustifications[0].paths[1]",
      },
    ]);
  });
});

describe("readDraft", () => {
  it("reads the draft as written, delivered empty", () => {
    const reading = readDraft(text(DRAFT));
    expect(reading.kind).toBe("draft");
  });

  it("refuses a draft carrying a key the format does not name", () => {
    const reading = readDraft(text({ ...DRAFT, notes: [] }));
    expect(reading).toEqual({
      kind: "unreadable",
      findings: [{ kind: "field", field: "notes", message: "is an unknown key" }],
    });
  });

  it("refuses a linked draft unread", () => {
    expect(readDraft({ kind: "linked", target: "/x" })).toEqual({
      kind: "unreadable",
      findings: [
        { kind: "file", file: ".phax-context/handoff.json", problem: "linked", target: "/x" },
      ],
    });
  });
});

// ── ac-path-in-text-only: text never covers ─────────────────────────────────────

const POOL = [...DEVIATIONS.map((deviation) => deviation.path), RENAMED_FROM, "src/app/extra.ts"];

const someText = fc.oneof(
  fc.string({ minLength: 1, maxLength: 12 }),
  fc.constantFrom(...POOL),
  fc.constantFrom(...POOL).map((path) => `see ${path} and ${path.split("/")[0] ?? ""}/`),
);

const decodableDraft = fc.record({
  delivered: fc.array(someText, { maxLength: 2 }),
  deviations: fc.subarray([...DEVIATIONS]),
  deviationJustifications: fc.array(
    fc.record({
      paths: fc.array(fc.constantFrom(...POOL), { minLength: 1, maxLength: 4 }),
      why: someText,
    }),
    { maxLength: 4 },
  ),
});

const additions = fc.record({
  delivered: fc.array(someText, { maxLength: 3 }),
  decisions: fc.array(fc.record({ decision: someText, why: someText }), { maxLength: 3 }),
  locations: fc.array(
    fc.record({ path: someText, names: fc.array(someText, { minLength: 1, maxLength: 3 }) }),
    { maxLength: 3 },
  ),
  mustKnow: fc.array(someText, { maxLength: 3 }),
});

/** The findings that are not the decoder's: the list and coverage findings. */
const coverage = (read: DraftRead): ReadonlyArray<HandoffFinding> =>
  judgeHandoff(read, DEVIATIONS).findings.filter(
    (finding) => finding.kind !== "file" && finding.kind !== "field",
  );

describe("judgeHandoff: text never covers a deviation", () => {
  it(
    "adding any text to delivered, decisions, locations or mustKnow never changes the coverage findings",
    () => {
      checkProperty(fc.tuple(decodableDraft, additions), ([base, added]) => {
        const before = { ...DRAFT, ...base };
        const after = {
          ...before,
          delivered: [...before.delivered, ...added.delivered],
          decisions: [...before.decisions, ...added.decisions],
          locations: [...before.locations, ...added.locations],
          mustKnow: [...before.mustKnow, ...added.mustKnow],
        };
        expect(coverage(text(after))).toEqual(coverage(text(before)));
        return true;
      });
    },
    propertyTimeout(),
  );
});
