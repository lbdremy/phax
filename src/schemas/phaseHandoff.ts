// The phase handoff: the document a headless phase hands back, what it
// delivered, its decisions and their reasons, the exact locations, what a
// reader must know, the phase's deviations and the justifications that name
// them. Born with `$schema`, a strict answer: its `$schema` is a const naming
// the current stamp (`answerSchemaUrlField`), its strings are `strictString`'s
// pattern, every key is required and any other key is refused. Imports only
// effect, ./answerStamp.js, ./strictString.js and ./deviation.js, so the
// schemas package can carry it.
import { Schema } from "effect";
import { answerSchemaUrlField } from "./answerStamp.js";
import { DeviationSchema } from "./deviation.js";
import { NonEmptyString } from "./strictString.js";

/**
 * A `phase-handoff` document: exactly these seven keys, `$schema` first; any
 * other key is refused.
 */
export const PhaseHandoffFileSchema = Schema.Struct({
  $schema: answerSchemaUrlField("phase-handoff"),
  delivered: Schema.NonEmptyArray(NonEmptyString).annotate({
    description:
      "One sentence per significant artifact: what exists now that did not before. Name files and exported symbols; do not restate the phase objective.",
  }),
  decisions: Schema.Array(
    Schema.Struct({
      decision: NonEmptyString.annotate({
        description:
          "A decision a reader would find surprising, or one that constrains later work. Omit decisions the code makes obvious.",
      }),
      why: NonEmptyString.annotate({ description: "The reason for the decision." }),
    }),
  ).annotate({ description: "The decisions a reader needs, each with its reason." }),
  locations: Schema.Array(
    Schema.Struct({
      path: NonEmptyString.annotate({ description: "A file path, relative to the repository." }),
      names: Schema.NonEmptyArray(NonEmptyString).annotate({
        description:
          "The exported names at that path a reader uses (a page's title for a file that exports nothing).",
      }),
    }),
  ).annotate({ description: "Every file and exported name a reader imports or reads." }),
  mustKnow: Schema.Array(NonEmptyString).annotate({
    description:
      "Facts not derivable from reading the code: invariants, known gaps, ordering constraints, deliberate non-implementations, and workarounds that look odd but are intentional.",
  }),
  deviations: Schema.Array(DeviationSchema).annotate({
    description:
      "The phase's deviations from its planned files, by kind and path, as its file reconciliation lists them.",
  }),
  deviationJustifications: Schema.Array(
    Schema.Struct({
      paths: Schema.NonEmptyArray(NonEmptyString).annotate({
        description:
          "The paths of the deviations this justification covers, each named once in the document.",
      }),
      why: NonEmptyString.annotate({ description: "Why these deviations were needed." }),
    }),
  ).annotate({
    description: "The reasons for the deviations; together they name every deviation's path once.",
  }),
});

export type PhaseHandoffFile = Schema.Schema.Type<typeof PhaseHandoffFileSchema>;

/** A phase handoff, without `$schema`. */
export type PhaseHandoff = Omit<PhaseHandoffFile, "$schema">;

export const decodePhaseHandoffFile = Schema.decodeUnknownResult(PhaseHandoffFileSchema, {
  errors: "all",
  onExcessProperty: "error",
  reportInput: true,
});

/**
 * The handoff draft phax writes before the handoff turn and the `phax handoff`
 * commands fill: the document's keys and types, but `delivered` may still be
 * empty. Not published: the published schema is the accepted document's.
 */
const PhaseHandoffDraftSchema = Schema.Struct({
  ...PhaseHandoffFileSchema.fields,
  delivered: Schema.Array(NonEmptyString),
});

export type PhaseHandoffDraft = Schema.Schema.Type<typeof PhaseHandoffDraftSchema>;

export const decodePhaseHandoffDraft = Schema.decodeUnknownResult(PhaseHandoffDraftSchema, {
  errors: "all",
  onExcessProperty: "error",
  reportInput: true,
});

/** A draft as the file holds it: `$schema` first, then the document's keys in order. */
export const encodePhaseHandoffDraft = Schema.encodeSync(PhaseHandoffDraftSchema);

/** An accepted document as phase-handoff.json holds it: `$schema` first, then its keys in
 *  order. */
export const encodePhaseHandoffFile = Schema.encodeSync(PhaseHandoffFileSchema);
