import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { reconcile, reconcileReview } from "../../../src/domain/reconciliation/reconcile.js";
import type { NameStatusEntry, PlannedFiles } from "../../../src/domain/reconciliation/types.js";
import type { Deviation } from "../../../src/schemas/deviation.js";

const planned: PlannedFiles = {
  create: ["src/new.ts", "src/other.ts"],
  edit: ["src/existing.ts"],
  optional: ["src/maybe.ts"],
};

describe("reconcile", () => {
  it("reports no review corrections: only a closed stop fills them", () => {
    const result = reconcile(planned, [{ status: "added", path: "src/new.ts" }]);
    expect(result.reviewCorrections).toEqual([]);
  });

  it("identifies files created as planned", () => {
    const entries: NameStatusEntry[] = [
      { status: "added", path: "src/new.ts" },
      { status: "added", path: "src/other.ts" },
      { status: "modified", path: "src/existing.ts" },
    ];
    const result = reconcile(planned, entries);
    expect(result.createdAsPlanned).toEqual(["src/new.ts", "src/other.ts"]);
    expect(result.missingPlannedCreate).toEqual([]);
    expect(result.editedAsPlanned).toEqual(["src/existing.ts"]);
    expect(result.missingPlannedEdit).toEqual([]);
    expect(result.unplannedCreated).toEqual([]);
    expect(result.unplannedEdited).toEqual([]);
    expect(result.hasDeviations).toBe(false);
  });

  it("reports missing planned creates", () => {
    const entries: NameStatusEntry[] = [
      { status: "added", path: "src/new.ts" },
      { status: "modified", path: "src/existing.ts" },
    ];
    const result = reconcile(planned, entries);
    expect(result.missingPlannedCreate).toEqual(["src/other.ts"]);
    expect(result.hasDeviations).toBe(true);
  });

  it("reports missing planned edits", () => {
    const entries: NameStatusEntry[] = [
      { status: "added", path: "src/new.ts" },
      { status: "added", path: "src/other.ts" },
    ];
    const result = reconcile(planned, entries);
    expect(result.missingPlannedEdit).toEqual(["src/existing.ts"]);
    expect(result.hasDeviations).toBe(true);
  });

  it("reports unplanned created files", () => {
    const entries: NameStatusEntry[] = [
      { status: "added", path: "src/new.ts" },
      { status: "added", path: "src/other.ts" },
      { status: "added", path: "src/surprise.ts" },
      { status: "modified", path: "src/existing.ts" },
    ];
    const result = reconcile(planned, entries);
    expect(result.unplannedCreated).toEqual(["src/surprise.ts"]);
    expect(result.hasDeviations).toBe(true);
  });

  it("reports unplanned edited files", () => {
    const entries: NameStatusEntry[] = [
      { status: "added", path: "src/new.ts" },
      { status: "added", path: "src/other.ts" },
      { status: "modified", path: "src/existing.ts" },
      { status: "modified", path: "src/unplanned-edit.ts" },
    ];
    const result = reconcile(planned, entries);
    expect(result.unplannedEdited).toEqual(["src/unplanned-edit.ts"]);
    expect(result.hasDeviations).toBe(true);
  });

  it("touching an optional file is never a deviation", () => {
    const entries: NameStatusEntry[] = [
      { status: "added", path: "src/new.ts" },
      { status: "added", path: "src/other.ts" },
      { status: "modified", path: "src/existing.ts" },
      { status: "modified", path: "src/maybe.ts" },
    ];
    const result = reconcile(planned, entries);
    expect(result.optionalTouched).toEqual(["src/maybe.ts"]);
    expect(result.unplannedEdited).toEqual([]);
    expect(result.hasDeviations).toBe(false);
  });

  it("records deletions as deviations", () => {
    const entries: NameStatusEntry[] = [
      { status: "added", path: "src/new.ts" },
      { status: "added", path: "src/other.ts" },
      { status: "modified", path: "src/existing.ts" },
      { status: "deleted", path: "src/gone.ts" },
    ];
    const result = reconcile(planned, entries);
    expect(result.deletions).toEqual(["src/gone.ts"]);
    expect(result.hasDeviations).toBe(true);
  });

  it("records renames as deviations", () => {
    const entries: NameStatusEntry[] = [
      { status: "added", path: "src/new.ts" },
      { status: "added", path: "src/other.ts" },
      { status: "modified", path: "src/existing.ts" },
      { status: "renamed", path: "src/after.ts", oldPath: "src/before.ts" },
    ];
    const result = reconcile(planned, entries);
    expect(result.renames).toEqual([{ from: "src/before.ts", to: "src/after.ts" }]);
    expect(result.hasDeviations).toBe(true);
  });

  it("hasDeviations is false when everything matches exactly", () => {
    const entries: NameStatusEntry[] = [
      { status: "added", path: "src/new.ts" },
      { status: "added", path: "src/other.ts" },
      { status: "modified", path: "src/existing.ts" },
    ];
    const result = reconcile(planned, entries);
    expect(result.hasDeviations).toBe(false);
  });

  it("handles empty planned and empty entries", () => {
    const result = reconcile({ create: [], edit: [], optional: [] }, []);
    expect(result.hasDeviations).toBe(false);
    expect(result.createdAsPlanned).toEqual([]);
    expect(result.editedAsPlanned).toEqual([]);
    expect(result.createdButPlannedEdit).toEqual([]);
    expect(result.editedButPlannedCreate).toEqual([]);
  });

  it("preserves input order for stable output", () => {
    const entries: NameStatusEntry[] = [
      { status: "added", path: "src/z.ts" },
      { status: "added", path: "src/a.ts" },
    ];
    const p: PlannedFiles = { create: ["src/z.ts", "src/a.ts"], edit: [], optional: [] };
    const result = reconcile(p, entries);
    expect(result.createdAsPlanned).toEqual(["src/z.ts", "src/a.ts"]);
  });

  describe("action mismatch tolerance", () => {
    it("planned-to-edit file that was created → createdButPlannedEdit, not missingPlannedEdit", () => {
      const entries: NameStatusEntry[] = [
        { status: "added", path: "src/new.ts" },
        { status: "added", path: "src/other.ts" },
        { status: "added", path: "src/existing.ts" }, // planned-to-edit but actually created
      ];
      const result = reconcile(planned, entries);
      expect(result.createdButPlannedEdit).toEqual(["src/existing.ts"]);
      expect(result.missingPlannedEdit).toEqual([]);
      expect(result.editedAsPlanned).toEqual([]);
      expect(result.hasDeviations).toBe(false);
    });

    it("planned-to-create file that was modified → editedButPlannedCreate, not missingPlannedCreate", () => {
      const entries: NameStatusEntry[] = [
        { status: "modified", path: "src/new.ts" }, // planned-to-create but actually modified
        { status: "added", path: "src/other.ts" },
        { status: "modified", path: "src/existing.ts" },
      ];
      const result = reconcile(planned, entries);
      expect(result.editedButPlannedCreate).toEqual(["src/new.ts"]);
      expect(result.missingPlannedCreate).toEqual([]);
      expect(result.createdAsPlanned).toEqual(["src/other.ts"]);
      expect(result.hasDeviations).toBe(false);
    });

    it("a truly untouched planned file still appears in missingPlanned*", () => {
      const entries: NameStatusEntry[] = [
        // src/other.ts and src/existing.ts not touched at all
        { status: "added", path: "src/new.ts" },
      ];
      const result = reconcile(planned, entries);
      expect(result.missingPlannedCreate).toEqual(["src/other.ts"]);
      expect(result.missingPlannedEdit).toEqual(["src/existing.ts"]);
      expect(result.createdButPlannedEdit).toEqual([]);
      expect(result.editedButPlannedCreate).toEqual([]);
      expect(result.hasDeviations).toBe(true);
    });

    it("action mismatch alone does not set hasDeviations", () => {
      const entries: NameStatusEntry[] = [
        { status: "added", path: "src/new.ts" },
        { status: "added", path: "src/other.ts" },
        { status: "added", path: "src/existing.ts" }, // mismatch only
      ];
      const result = reconcile(planned, entries);
      expect(result.hasDeviations).toBe(false);
    });
  });
});

describe("reconcile: renames and deletions as deviation kinds", () => {
  // Every planned file delivered, so each case's own entry is the only deviation.
  const delivered: NameStatusEntry[] = [
    { status: "added", path: "src/new.ts" },
    { status: "added", path: "src/other.ts" },
    { status: "modified", path: "src/existing.ts" },
  ];

  it.each<{
    readonly name: string;
    readonly planned: PlannedFiles;
    readonly entries: NameStatusEntry[];
    readonly missingPlannedEdit: string[];
    readonly deviations: Deviation[];
  }>([
    {
      name: "a planned edit renamed by git is one renamed deviation by its new path",
      planned: { create: [], edit: ["src/legacy/csv.ts"], optional: [] },
      entries: [{ status: "renamed", path: "src/app/csv.ts", oldPath: "src/legacy/csv.ts" }],
      missingPlannedEdit: [],
      deviations: [{ kind: "renamed", path: "src/app/csv.ts", from: "src/legacy/csv.ts" }],
    },
    {
      name: "a planned edit removed with git rm is one deleted deviation",
      planned: { create: [], edit: ["src/legacy/format.ts"], optional: [] },
      entries: [{ status: "deleted", path: "src/legacy/format.ts" }],
      missingPlannedEdit: [],
      deviations: [{ kind: "deleted", path: "src/legacy/format.ts" }],
    },
    {
      name: "a planned edit left untouched is one missing-edit deviation",
      planned: { create: [], edit: ["docs/export.md"], optional: [] },
      entries: [],
      missingPlannedEdit: ["docs/export.md"],
      deviations: [{ kind: "missing-edit", path: "docs/export.md" }],
    },
  ])("$name", ({ planned: phasePlan, entries, missingPlannedEdit, deviations }) => {
    const result = reconcile(phasePlan, entries);
    expect(result.missingPlannedEdit).toEqual(missingPlannedEdit);
    expect(result.missingPlannedCreate).toEqual([]);
    expect(result.deviations).toEqual(deviations);
    expect(result.hasDeviations).toBe(true);
  });

  it("a deletion of a file no list of the phase names is a deleted deviation", () => {
    const result = reconcile(planned, [...delivered, { status: "deleted", path: "src/gone.ts" }]);
    expect(result.deletions).toEqual(["src/gone.ts"]);
    expect(result.deviations).toEqual([{ kind: "deleted", path: "src/gone.ts" }]);
  });

  it("a planned create renamed away is not missing: its new path is renamed", () => {
    const result = reconcile({ create: ["src/a.ts"], edit: [], optional: [] }, [
      { status: "renamed", path: "src/b.ts", oldPath: "src/a.ts" },
    ]);
    expect(result.missingPlannedCreate).toEqual([]);
    expect(result.deviations).toEqual([{ kind: "renamed", path: "src/b.ts", from: "src/a.ts" }]);
  });

  it.each<{
    readonly name: string;
    readonly planned: PlannedFiles;
    readonly createdAsPlanned: string[];
    readonly createdButPlannedEdit: string[];
    readonly optionalTouched: string[];
  }>([
    {
      name: "planned to create counts as created as planned",
      planned: { create: ["src/app/csv.ts"], edit: [], optional: [] },
      createdAsPlanned: ["src/app/csv.ts"],
      createdButPlannedEdit: [],
      optionalTouched: [],
    },
    {
      name: "planned to edit counts as created but planned to edit",
      planned: { create: [], edit: ["src/app/csv.ts"], optional: [] },
      createdAsPlanned: [],
      createdButPlannedEdit: ["src/app/csv.ts"],
      optionalTouched: [],
    },
    {
      name: "optional counts as an optional file touched",
      planned: { create: [], edit: [], optional: ["src/app/csv.ts"] },
      createdAsPlanned: [],
      createdButPlannedEdit: [],
      optionalTouched: ["src/app/csv.ts"],
    },
  ])("a rename into a path $name; its old path is deleted", (row) => {
    const result = reconcile(row.planned, [
      { status: "renamed", path: "src/app/csv.ts", oldPath: "src/legacy/csv.ts" },
    ]);
    expect(result.createdAsPlanned).toEqual(row.createdAsPlanned);
    expect(result.createdButPlannedEdit).toEqual(row.createdButPlannedEdit);
    expect(result.optionalTouched).toEqual(row.optionalTouched);
    expect(result.missingPlannedCreate).toEqual([]);
    expect(result.missingPlannedEdit).toEqual([]);
    expect(result.renames).toEqual([{ from: "src/legacy/csv.ts", to: "src/app/csv.ts" }]);
    expect(result.deviations).toEqual([{ kind: "deleted", path: "src/legacy/csv.ts" }]);
    expect(result.hasDeviations).toBe(true);
  });

  it("a rename into an unplanned path is one renamed deviation", () => {
    const result = reconcile(planned, [
      ...delivered,
      { status: "renamed", path: "src/after.ts", oldPath: "src/before.ts" },
    ]);
    expect(result.deviations).toEqual([
      { kind: "renamed", path: "src/after.ts", from: "src/before.ts" },
    ]);
  });

  it("lists the spec's example commit's five deviations in order", () => {
    const result = reconcile(
      {
        create: [],
        edit: ["src/legacy/csv.ts", "src/legacy/format.ts", "docs/export.md"],
        optional: [],
      },
      [
        { status: "renamed", path: "src/app/csv.ts", oldPath: "src/legacy/csv.ts" },
        { status: "deleted", path: "src/legacy/format.ts" },
        { status: "added", path: "tests/fixtures/invoices/a.csv" },
        { status: "added", path: "tests/fixtures/invoices/b.csv" },
      ],
    );
    expect(result.missingPlannedEdit).toEqual(["docs/export.md"]);
    expect(result.unplannedCreated).toEqual([
      "tests/fixtures/invoices/a.csv",
      "tests/fixtures/invoices/b.csv",
    ]);
    expect(result.deviations).toEqual([
      { kind: "renamed", path: "src/app/csv.ts", from: "src/legacy/csv.ts" },
      { kind: "deleted", path: "src/legacy/format.ts" },
      { kind: "unplanned-created", path: "tests/fixtures/invoices/a.csv" },
      { kind: "unplanned-created", path: "tests/fixtures/invoices/b.csv" },
      { kind: "missing-edit", path: "docs/export.md" },
    ]);
  });

  const KIND_ORDER = [
    "renamed",
    "deleted",
    "unplanned-created",
    "unplanned-edited",
    "missing-create",
    "missing-edit",
  ];
  const path = fc.constantFrom("a.ts", "b.ts", "c.ts", "d.ts", "e.ts", "f.ts", "g.ts");
  const entry: fc.Arbitrary<NameStatusEntry> = fc.oneof(
    fc.record({ status: fc.constantFrom("added", "modified", "deleted"), path }),
    fc.record({ status: fc.constant("renamed"), path, oldPath: path }),
  );
  // git reports each path once: an entry whose path an earlier one named is dropped.
  const entries = fc.array(entry, { maxLength: 8 }).map((list) => {
    const seen = new Set<string>();
    return list.filter((e) => {
      const named = [e.path, ...(e.oldPath === undefined ? [] : [e.oldPath])];
      if (e.path === e.oldPath || named.some((p) => seen.has(p))) return false;
      for (const p of named) seen.add(p);
      return true;
    });
  });
  // A path is planned at most once, in one list.
  const plannedFiles: fc.Arbitrary<PlannedFiles> = fc
    .array(fc.tuple(path, fc.constantFrom("create", "edit", "optional", "none")), {
      maxLength: 7,
    })
    .map((pairs) => {
      const lists: Record<string, string[]> = { create: [], edit: [], optional: [] };
      const seen = new Set<string>();
      for (const [p, list] of pairs) {
        if (seen.has(p) || list === "none") continue;
        seen.add(p);
        lists[list]?.push(p);
      }
      return {
        create: lists["create"] ?? [],
        edit: lists["edit"] ?? [],
        optional: lists["optional"] ?? [],
      };
    });

  it("names each path once, follows the kind order, and hasDeviations iff any", () => {
    fc.assert(
      fc.property(plannedFiles, entries, (phasePlan, list) => {
        const result = reconcile(phasePlan, list);
        const paths = result.deviations.map((d) => d.path);
        expect(new Set(paths).size).toBe(paths.length);
        const ranks = result.deviations.map((d) => KIND_ORDER.indexOf(d.kind));
        expect(ranks).toEqual(ranks.toSorted((a, b) => a - b));
        expect(result.hasDeviations).toBe(result.deviations.length > 0);
      }),
      { seed: 20_261_209, numRuns: 500 },
    );
  });
});

describe("reconcileReview", () => {
  it("lists every changed path as a review correction, with no deviation", () => {
    const result = reconcileReview([
      { status: "modified", path: "src/export/invoiceRow.ts" },
      { status: "added", path: "src/export/labels.ts" },
      { status: "deleted", path: "src/export/legacy.ts" },
    ]);
    expect(result.reviewCorrections).toEqual([
      "src/export/invoiceRow.ts",
      "src/export/labels.ts",
      "src/export/legacy.ts",
    ]);
    expect(result).toMatchObject({
      createdAsPlanned: [],
      editedAsPlanned: [],
      missingPlannedCreate: [],
      missingPlannedEdit: [],
      unplannedCreated: [],
      unplannedEdited: [],
      optionalTouched: [],
      deletions: [],
      renames: [],
      hasDeviations: false,
    });
  });

  it("lists both paths of a rename", () => {
    const result = reconcileReview([
      { status: "renamed", oldPath: "src/export/row.ts", path: "src/export/invoiceRow.ts" },
    ]);
    expect(result.reviewCorrections).toEqual(["src/export/row.ts", "src/export/invoiceRow.ts"]);
    expect(result.renames).toEqual([]);
    expect(result.hasDeviations).toBe(false);
  });

  it("is empty for an unchanged stop", () => {
    const result = reconcileReview([]);
    expect(result.reviewCorrections).toEqual([]);
    expect(result.hasDeviations).toBe(false);
  });
});
