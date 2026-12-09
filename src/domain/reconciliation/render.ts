import type { PlannedFiles, ReconciliationResult } from "./types.js";

export function renderReconciliationMarkdown(
  result: ReconciliationResult,
  planned: PlannedFiles,
): string {
  const lines: string[] = [];

  lines.push("## PHAX File Reconciliation");
  lines.push("");

  // Planned creates
  if (planned.create.length > 0) {
    lines.push("### Planned to create");
    for (const f of planned.create) {
      if (result.createdAsPlanned.includes(f)) {
        lines.push(`- [x] ${f}`);
      } else if (result.editedButPlannedCreate.includes(f)) {
        lines.push(`- [x] ${f} _(modified though planned as create)_`);
      } else {
        lines.push(`- [ ] ${f}`);
      }
    }
    lines.push("");
  }

  // Planned edits
  if (planned.edit.length > 0) {
    lines.push("### Planned to edit");
    for (const f of planned.edit) {
      if (result.editedAsPlanned.includes(f)) {
        lines.push(`- [x] ${f}`);
      } else if (result.createdButPlannedEdit.includes(f)) {
        lines.push(`- [x] ${f} _(created though planned as edit)_`);
      } else {
        lines.push(`- [ ] ${f}`);
      }
    }
    lines.push("");
  }

  // Optional touched
  if (result.optionalTouched.length > 0) {
    lines.push("### Optional files touched");
    for (const f of result.optionalTouched) {
      lines.push(`- ${f}`);
    }
    lines.push("");
  }

  // Unplanned created
  if (result.unplannedCreated.length > 0) {
    lines.push("### Unplanned files created");
    for (const f of result.unplannedCreated) {
      lines.push(`- ${f}`);
    }
    lines.push("");
  }

  // Unplanned edited
  if (result.unplannedEdited.length > 0) {
    lines.push("### Unplanned files edited");
    for (const f of result.unplannedEdited) {
      lines.push(`- ${f}`);
    }
    lines.push("");
  }

  // Deletions
  if (result.deletions.length > 0) {
    lines.push("### Deleted files");
    for (const f of result.deletions) {
      lines.push(`- ${f}`);
    }
    lines.push("");
  }

  // Renames
  if (result.renames.length > 0) {
    lines.push("### Renamed files");
    for (const r of result.renames) {
      lines.push(`- ${r.from} → ${r.to}`);
    }
    lines.push("");
  }

  // Review corrections
  if (result.reviewCorrections.length > 0) {
    lines.push("### Review corrections");
    lines.push("> Changed by a person at an interactive stop: not a deviation.");
    for (const f of result.reviewCorrections) {
      lines.push(`- ${f}`);
    }
    lines.push("");
  }

  // Deviations, by kind: what the phase handoff justifies.
  if (result.deviations.length > 0) {
    lines.push("### Deviations");
    lines.push("> Each deviation is justified in the phase handoff with `phax handoff justify`.");
    for (const deviation of result.deviations) {
      const from = deviation.kind === "renamed" ? ` (from ${deviation.from})` : "";
      lines.push(`- ${deviation.kind} ${deviation.path}${from}`);
    }
    lines.push("");
  }

  // Summary
  if (result.hasDeviations) {
    lines.push("**Summary:** Deviations detected — see sections above.");
  } else {
    lines.push("**Summary:** No deviations from the planned file lists.");
  }

  return lines.join("\n");
}
