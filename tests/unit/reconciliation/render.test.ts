import { describe, expect, it } from "vitest";
import { renderReconciliationMarkdown } from "../../../src/domain/reconciliation/render.js";
import { reconciliationResult } from "../../helpers/reconciliationFixture.js";
import type { PlannedFiles } from "../../../src/domain/reconciliation/types.js";

const planned: PlannedFiles = {
  create: ["src/new.ts", "src/other.ts"],
  edit: ["src/existing.ts"],
  optional: ["src/maybe.ts"],
};

describe("renderReconciliationMarkdown", () => {
  it("renders the section heading", () => {
    const result = reconciliationResult({
      createdAsPlanned: ["src/new.ts", "src/other.ts"],
      editedAsPlanned: ["src/existing.ts"],
      missingPlannedCreate: [],
      missingPlannedEdit: [],
      createdButPlannedEdit: [],
      editedButPlannedCreate: [],
      unplannedCreated: [],
      unplannedEdited: [],
      optionalTouched: [],
      deletions: [],
      renames: [],
      reviewCorrections: [],
      hasDeviations: false,
    });
    const md = renderReconciliationMarkdown(result, planned);
    expect(md).toContain("## PHAX File Reconciliation");
  });

  it("renders checkbox lists for planned creates and edits", () => {
    const result = reconciliationResult({
      createdAsPlanned: ["src/new.ts"],
      editedAsPlanned: ["src/existing.ts"],
      missingPlannedCreate: ["src/other.ts"],
      missingPlannedEdit: [],
      createdButPlannedEdit: [],
      editedButPlannedCreate: [],
      unplannedCreated: [],
      unplannedEdited: [],
      optionalTouched: [],
      deletions: [],
      renames: [],
      reviewCorrections: [],
      hasDeviations: true,
    });
    const md = renderReconciliationMarkdown(result, planned);
    expect(md).toContain("[x] src/new.ts");
    expect(md).toContain("[ ] src/other.ts");
    expect(md).toContain("[x] src/existing.ts");
  });

  it("lists an unplanned created file among its section and the deviations", () => {
    const result = reconciliationResult({
      createdAsPlanned: [],
      editedAsPlanned: [],
      missingPlannedCreate: [],
      missingPlannedEdit: [],
      createdButPlannedEdit: [],
      editedButPlannedCreate: [],
      unplannedCreated: ["src/surprise.ts"],
      unplannedEdited: [],
      optionalTouched: [],
      deletions: [],
      renames: [],
      reviewCorrections: [],
      hasDeviations: true,
    });
    const md = renderReconciliationMarkdown(result, planned);
    expect(md).toContain("### Unplanned files created\n- src/surprise.ts\n");
    expect(md).toContain("- unplanned-created src/surprise.ts\n");
    expect(md).not.toContain("phase-handoff.md");
  });

  it("lists an unplanned edited file among its section and the deviations", () => {
    const result = reconciliationResult({
      createdAsPlanned: [],
      editedAsPlanned: [],
      missingPlannedCreate: [],
      missingPlannedEdit: [],
      createdButPlannedEdit: [],
      editedButPlannedCreate: [],
      unplannedCreated: [],
      unplannedEdited: ["src/extra.ts"],
      optionalTouched: [],
      deletions: [],
      renames: [],
      reviewCorrections: [],
      hasDeviations: true,
    });
    const md = renderReconciliationMarkdown(result, planned);
    expect(md).toContain("### Unplanned files edited\n- src/extra.ts\n");
    expect(md).toContain("- unplanned-edited src/extra.ts\n");
    expect(md).not.toContain("phase-handoff.md");
  });

  it("lists the deviations by kind, a rename with its old path, each justified with phax handoff justify", () => {
    const md = renderReconciliationMarkdown(
      reconciliationResult({
        createdAsPlanned: ["src/new.ts", "src/other.ts"],
        missingPlannedEdit: ["src/existing.ts"],
        unplannedCreated: ["tests/fixtures/a.csv"],
        deletions: ["src/legacy/format.ts"],
        renames: [{ from: "src/legacy/csv.ts", to: "src/app/csv.ts" }],
        hasDeviations: true,
      }),
      planned,
    );
    expect(md).toContain(
      [
        "### Deviations",
        "> Each deviation is justified in the phase handoff with `phax handoff justify`.",
        "- renamed src/app/csv.ts (from src/legacy/csv.ts)",
        "- deleted src/legacy/format.ts",
        "- unplanned-created tests/fixtures/a.csv",
        "- missing-edit src/existing.ts",
        "",
      ].join("\n"),
    );
    expect(md.indexOf("### Deviations")).toBeLessThan(md.indexOf("**Summary:**"));
  });

  it("renders no Deviations section when there are none", () => {
    expect(renderReconciliationMarkdown(reconciliationResult(), planned)).not.toContain(
      "### Deviations",
    );
  });

  it("renders optional touched section", () => {
    const result = reconciliationResult({
      createdAsPlanned: [],
      editedAsPlanned: [],
      missingPlannedCreate: [],
      missingPlannedEdit: [],
      createdButPlannedEdit: [],
      editedButPlannedCreate: [],
      unplannedCreated: [],
      unplannedEdited: [],
      optionalTouched: ["src/maybe.ts"],
      deletions: [],
      renames: [],
      reviewCorrections: [],
      hasDeviations: false,
    });
    const md = renderReconciliationMarkdown(result, planned);
    expect(md).toContain("src/maybe.ts");
  });

  it("includes a one-line summary", () => {
    const result = reconciliationResult({
      createdAsPlanned: ["src/new.ts", "src/other.ts"],
      editedAsPlanned: ["src/existing.ts"],
      missingPlannedCreate: [],
      missingPlannedEdit: [],
      createdButPlannedEdit: [],
      editedButPlannedCreate: [],
      unplannedCreated: [],
      unplannedEdited: [],
      optionalTouched: [],
      deletions: [],
      renames: [],
      reviewCorrections: [],
      hasDeviations: false,
    });
    const md = renderReconciliationMarkdown(result, planned);
    expect(md).toContain("No deviations");
  });

  it("summary mentions deviations when present", () => {
    const result = reconciliationResult({
      createdAsPlanned: [],
      editedAsPlanned: [],
      missingPlannedCreate: ["src/new.ts"],
      missingPlannedEdit: [],
      createdButPlannedEdit: [],
      editedButPlannedCreate: [],
      unplannedCreated: [],
      unplannedEdited: [],
      optionalTouched: [],
      deletions: [],
      renames: [],
      reviewCorrections: [],
      hasDeviations: true,
    });
    const md = renderReconciliationMarkdown(result, planned);
    expect(md.toLowerCase()).toContain("deviation");
  });

  it("renders a planned-to-edit file that was created as checked with action note", () => {
    const result = reconciliationResult({
      createdAsPlanned: ["src/new.ts", "src/other.ts"],
      editedAsPlanned: [],
      missingPlannedCreate: [],
      missingPlannedEdit: [],
      createdButPlannedEdit: ["src/existing.ts"],
      editedButPlannedCreate: [],
      unplannedCreated: [],
      unplannedEdited: [],
      optionalTouched: [],
      deletions: [],
      renames: [],
      reviewCorrections: [],
      hasDeviations: false,
    });
    const md = renderReconciliationMarkdown(result, planned);
    expect(md).toContain("[x] src/existing.ts");
    expect(md).toContain("created though planned as edit");
  });

  it("renders a planned-to-create file that was modified as checked with action note", () => {
    const result = reconciliationResult({
      createdAsPlanned: ["src/other.ts"],
      editedAsPlanned: ["src/existing.ts"],
      missingPlannedCreate: [],
      missingPlannedEdit: [],
      createdButPlannedEdit: [],
      editedButPlannedCreate: ["src/new.ts"],
      unplannedCreated: [],
      unplannedEdited: [],
      optionalTouched: [],
      deletions: [],
      renames: [],
      reviewCorrections: [],
      hasDeviations: false,
    });
    const md = renderReconciliationMarkdown(result, planned);
    expect(md).toContain("[x] src/new.ts");
    expect(md).toContain("modified though planned as create");
  });

  it("renders a Review corrections section before the summary, as not a deviation", () => {
    const md = renderReconciliationMarkdown(
      reconciliationResult({ reviewCorrections: ["src/invoice.ts", "tests/invoice.test.ts"] }),
      planned,
    );
    expect(md).toContain("### Review corrections");
    expect(md).toContain("> Changed by a person at an interactive stop: not a deviation.");
    expect(md).toContain("- src/invoice.ts");
    expect(md).toContain("- tests/invoice.test.ts");
    expect(md.indexOf("### Review corrections")).toBeLessThan(md.indexOf("**Summary:**"));
    expect(md).toContain("No deviations from the planned file lists.");
  });

  it("renders no Review corrections section when there are none", () => {
    expect(renderReconciliationMarkdown(reconciliationResult(), planned)).not.toContain(
      "Review corrections",
    );
  });
});
