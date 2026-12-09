// A phase's deviations: the entries of its file reconciliation a handoff must
// justify, one per path, each of one kind. This module is in the schemas
// package's closure and is the one derivation of deviations: phax's `reconcile`,
// phax's reader of file-reconciliation.json and the package's
// `toLatestPhaseFileReconciliation` all derive them here, so a reconciliation
// the package lifts never disagrees with one phax computes. Imports only effect
// and the refusal adapter, already in the closure.
import { Schema, SchemaTransformation } from "effect";
import { refusalOverride } from "./refusal/adapter.js";

/** Every deviation kind, in the order a reconciliation lists its deviations. */
export const DEVIATION_KINDS = [
  "renamed",
  "deleted",
  "unplanned-created",
  "unplanned-edited",
  "missing-create",
  "missing-edit",
] as const;

type DeviationKind = (typeof DEVIATION_KINDS)[number];

// A deviation refuses any key it does not name, although file-reconciliation.json
// allows unknown keys: every other name is a rest of `never`, refused as the
// unexpected key it is, on the encoded side only, and the JSON Schema names its
// keys (as a stop does in status.ts).
function closed<S extends Schema.Struct<Schema.Struct.Fields>>(struct: S) {
  const keys = Object.keys(struct.fields);
  const expected = keys.map((key) => JSON.stringify(key)).join(" | ");
  const otherKey = Schema.String.check(
    Schema.makeFilter((key: string) => !keys.includes(key), {
      toJsonSchema: () => ({ not: { enum: keys } }),
    }),
  );
  const unexpected = Schema.Never.annotate(
    refusalOverride(() => `is unexpected, expected: ${expected}`),
  );
  const namesItsKeys = Schema.makeFilter(() => true, {
    toJsonSchema: () => ({ propertyNames: { enum: keys } }),
  });
  return Schema.StructWithRest(struct, [Schema.Record(otherKey, unexpected)])
    .check(namesItsKeys)
    .pipe(
      // The value passes unchanged: the rest refused every other key.
      Schema.decodeTo(struct, SchemaTransformation.passthrough({ strict: false })),
    );
}

const RenamedDeviationSchema = closed(
  Schema.Struct({
    kind: Schema.Literal("renamed"),
    path: Schema.NonEmptyString.annotate({ description: "The renamed file's new path." }),
    from: Schema.NonEmptyString.annotate({ description: "The renamed file's old path." }),
  }),
);

// One member per kind, each tagged by a single literal, so that a refused kind
// names every kind (a refusal lists a union's single-literal tags).
function pathDeviation<K extends Exclude<DeviationKind, "renamed">>(kind: K) {
  return closed(Schema.Struct({ kind: Schema.Literal(kind), path: Schema.NonEmptyString }));
}

/**
 * One deviation: `renamed` is named by its new path and carries its old one in
 * `from`; every other kind is named by its path alone.
 */
export const DeviationSchema = Schema.Union([
  RenamedDeviationSchema,
  pathDeviation("deleted"),
  pathDeviation("unplanned-created"),
  pathDeviation("unplanned-edited"),
  pathDeviation("missing-create"),
  pathDeviation("missing-edit"),
]).annotate({
  description:
    "One deviation of the phase: renamed (by its new path, with from), deleted, unplanned-created, unplanned-edited, missing-create or missing-edit.",
});

export type Deviation = Schema.Schema.Type<typeof DeviationSchema>;

/** The lists of a file reconciliation that deviations are derived from. */
interface ReconciliationLists {
  readonly createdAsPlanned: readonly string[];
  readonly editedAsPlanned: readonly string[];
  readonly missingPlannedCreate: readonly string[];
  readonly missingPlannedEdit: readonly string[];
  readonly createdButPlannedEdit: readonly string[];
  readonly editedButPlannedCreate: readonly string[];
  readonly unplannedCreated: readonly string[];
  readonly unplannedEdited: readonly string[];
  readonly optionalTouched: readonly string[];
  readonly deletions: readonly string[];
  readonly renames: readonly { readonly from: string; readonly to: string }[];
}

/**
 * The ordered deviations of a reconciliation's lists. A rename whose new path
 * the lists count as delivered (created as planned, created but planned to
 * edit, or an optional file touched) reports its old path as `deleted`; any
 * other rename is one `renamed` deviation by its new path. Every deletion is
 * `deleted`, and the unplanned and missing lists give their own kinds. Kinds
 * follow `DEVIATION_KINDS`; within a kind, `deleted` lists `deletions` then the
 * delivered renames' old paths, every other kind its list's order. A path
 * appears once: the first kind wins.
 */
export function deviationsOf(lists: ReconciliationLists): Deviation[] {
  const delivered = new Set([
    ...lists.createdAsPlanned,
    ...lists.createdButPlannedEdit,
    ...lists.optionalTouched,
  ]);
  const byKind: Record<DeviationKind, Deviation[]> = {
    renamed: lists.renames
      .filter((rename) => !delivered.has(rename.to))
      .map((rename) => ({ kind: "renamed", path: rename.to, from: rename.from })),
    deleted: [
      ...lists.deletions,
      ...lists.renames.filter((rename) => delivered.has(rename.to)).map((rename) => rename.from),
    ].map((path) => ({ kind: "deleted", path })),
    "unplanned-created": lists.unplannedCreated.map((path) => ({
      kind: "unplanned-created",
      path,
    })),
    "unplanned-edited": lists.unplannedEdited.map((path) => ({ kind: "unplanned-edited", path })),
    "missing-create": lists.missingPlannedCreate.map((path) => ({ kind: "missing-create", path })),
    "missing-edit": lists.missingPlannedEdit.map((path) => ({ kind: "missing-edit", path })),
  };
  const seen = new Set<string>();
  const deviations: Deviation[] = [];
  for (const kind of DEVIATION_KINDS) {
    for (const deviation of byKind[kind]) {
      if (seen.has(deviation.path)) continue;
      seen.add(deviation.path);
      deviations.push(deviation);
    }
  }
  return deviations;
}

/**
 * A reconciliation written by phax 0.26.0 or older, brought to the current
 * rules: a missing planned path that a rename delivered moves to
 * `createdAsPlanned` (planned to create) or `createdButPlannedEdit` (planned to
 * edit), appended after the list's own entries; a missing planned path that was
 * renamed away or deleted leaves the missing lists. Then `deviations` and
 * `hasDeviations` are derived from the lifted lists. `renames` and `deletions`
 * stay as recorded. An older file does not name its optional files, so a rename
 * into an optional path that no list names reads as a `renamed` deviation.
 */
export function liftMovedPlannedFiles<L extends ReconciliationLists>(
  lists: L,
): Omit<L, "deviations" | "hasDeviations"> & {
  readonly deviations: readonly Deviation[];
  readonly hasDeviations: boolean;
} {
  const renamedInto = new Set(lists.renames.map((rename) => rename.to));
  const movedAway = new Set([...lists.deletions, ...lists.renames.map((rename) => rename.from)]);
  const lifted = {
    ...lists,
    createdAsPlanned: [
      ...lists.createdAsPlanned,
      ...lists.missingPlannedCreate.filter((path) => renamedInto.has(path)),
    ],
    createdButPlannedEdit: [
      ...lists.createdButPlannedEdit,
      ...lists.missingPlannedEdit.filter((path) => renamedInto.has(path)),
    ],
    missingPlannedCreate: lists.missingPlannedCreate.filter(
      (path) => !renamedInto.has(path) && !movedAway.has(path),
    ),
    missingPlannedEdit: lists.missingPlannedEdit.filter(
      (path) => !renamedInto.has(path) && !movedAway.has(path),
    ),
  };
  const deviations = deviationsOf(lifted);
  return { ...lifted, deviations, hasDeviations: deviations.length > 0 };
}
