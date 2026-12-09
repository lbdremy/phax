import { deviationsOf } from "../../schemas/deviation.js";
import type { NameStatusEntry, PlannedFiles, ReconciliationResult } from "./types.js";

/**
 * Reconciles a phase commit's name-status entries against the phase's planned
 * files. A rename delivers its new path: planned to create, it is created as
 * planned; planned to edit, created but planned to edit; optional, an optional
 * file touched. A planned path renamed away or deleted is not missing: it is a
 * deviation of its own (see `deviationsOf`). `renames` and `deletions` stay as
 * git reported them.
 */
export function reconcile(
  planned: PlannedFiles,
  entries: readonly NameStatusEntry[],
): ReconciliationResult {
  const created = new Set<string>();
  const edited = new Set<string>();
  const deleted: string[] = [];
  const renames: { from: string; to: string }[] = [];

  for (const entry of entries) {
    if (entry.status === "added") {
      created.add(entry.path);
    } else if (entry.status === "modified") {
      edited.add(entry.path);
    } else if (entry.status === "deleted") {
      deleted.push(entry.path);
    } else if (entry.status === "renamed" && entry.oldPath) {
      renames.push({ from: entry.oldPath, to: entry.path });
    }
  }

  const planSet = new Set([...planned.create, ...planned.edit, ...planned.optional]);
  const optionalSet = new Set(planned.optional);
  const renamedInto = new Set(renames.map((rename) => rename.to));
  // A path that now exists through an add or a rename.
  const arrived = (f: string): boolean => created.has(f) || renamedInto.has(f);
  // A path git reports gone: deleted, or the old path of a rename.
  const movedAway = new Set([...deleted, ...renames.map((rename) => rename.from)]);

  const createdAsPlanned = planned.create.filter(arrived);
  // planned-to-edit but actually created (action mismatch, file was still delivered)
  const createdButPlannedEdit = planned.edit.filter((f) => arrived(f) && !edited.has(f));
  const createdButPlannedEditSet = new Set(createdButPlannedEdit);
  const editedAsPlanned = planned.edit.filter((f) => edited.has(f));
  // planned-to-create but actually modified (action mismatch, file was still delivered)
  const editedButPlannedCreate = planned.create.filter((f) => edited.has(f) && !arrived(f));
  const editedButPlannedCreateSet = new Set(editedButPlannedCreate);

  // truly untouched: neither the expected action nor the other action was applied,
  // and the path was neither renamed away nor deleted
  const missingPlannedCreate = planned.create.filter(
    (f) => !arrived(f) && !editedButPlannedCreateSet.has(f) && !movedAway.has(f),
  );
  const missingPlannedEdit = planned.edit.filter(
    (f) => !edited.has(f) && !createdButPlannedEditSet.has(f) && !movedAway.has(f),
  );

  const unplannedCreated = [...created].filter((f) => !planSet.has(f));
  const unplannedEdited = [...edited].filter((f) => !planSet.has(f));
  const optionalTouched = [...optionalSet].filter((f) => arrived(f) || edited.has(f));

  const lists = {
    createdAsPlanned,
    editedAsPlanned,
    missingPlannedCreate,
    missingPlannedEdit,
    createdButPlannedEdit,
    editedButPlannedCreate,
    unplannedCreated,
    unplannedEdited,
    optionalTouched,
    deletions: deleted,
    renames,
  };
  // action mismatches are informational and are not deviations
  const deviations = deviationsOf(lists);

  return {
    ...lists,
    deviations,
    reviewCorrections: [],
    hasDeviations: deviations.length > 0,
  };
}

/**
 * The reconciliation of a closed interactive stop: every changed path (both
 * paths of a rename) is a review correction, in first-seen order, and none is
 * a deviation. The planned and unplanned lists stay empty.
 */
export function reconcileReview(entries: readonly NameStatusEntry[]): ReconciliationResult {
  const corrections = new Set<string>();
  for (const entry of entries) {
    if (entry.oldPath !== undefined) corrections.add(entry.oldPath);
    corrections.add(entry.path);
  }
  return {
    createdAsPlanned: [],
    editedAsPlanned: [],
    missingPlannedCreate: [],
    missingPlannedEdit: [],
    createdButPlannedEdit: [],
    editedButPlannedCreate: [],
    unplannedCreated: [],
    unplannedEdited: [],
    optionalTouched: [],
    deletions: [],
    renames: [],
    deviations: [],
    reviewCorrections: [...corrections],
    hasDeviations: false,
  };
}
