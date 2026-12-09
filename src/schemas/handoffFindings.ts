// The handoff findings: the gaps an accepted phase handoff leaves, written to
// a phase folder's phase-handoff-findings.json. A finding is a deviation no
// justification covers (`uncovered`), a deviation's path named a second time
// (`twice`), or a justified path that is no deviation of the phase
// (`unknown`, with `deviation: null`). Born with `$schema`; every key is
// required and any other key is refused. Imports only effect,
// ./schemaUrl.js, ./strictString.js and ./deviation.js, so the schemas
// package can carry it.
import { Schema } from "effect";
import { DEVIATION_KINDS } from "./deviation.js";
import { schemaUrlField } from "./schemaUrl.js";
import { NonEmptyString } from "./strictString.js";

const DeviationKindSchema = Schema.Literals(DEVIATION_KINDS).annotate({
  description: "The kind of the deviation at that path.",
});

const path = NonEmptyString.annotate({ description: "The path the finding names." });
const message = NonEmptyString.annotate({ description: "What is wrong with the path." });

const HandoffFindingSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("uncovered").annotate({
      description: "A deviation no justification covers.",
    }),
    path,
    deviation: DeviationKindSchema,
    message,
  }),
  Schema.Struct({
    kind: Schema.Literal("twice").annotate({
      description: "A deviation's path named again after its first occurrence.",
    }),
    path,
    deviation: DeviationKindSchema,
    message,
  }),
  Schema.Struct({
    kind: Schema.Literal("unknown").annotate({
      description: "A justified path that is no deviation of the phase.",
    }),
    path,
    deviation: Schema.Null.annotate({ description: "No deviation: the path is none." }),
    message,
  }),
]);

/**
 * A `handoff-findings` document: the phase and the gaps its accepted handoff
 * leaves, at least one. Exactly these keys; any other is refused.
 */
export const HandoffFindingsFileSchema = Schema.Struct({
  $schema: schemaUrlField("handoff-findings"),
  phaseId: NonEmptyString.annotate({ description: "The phase whose handoff left the gaps." }),
  findings: Schema.NonEmptyArray(HandoffFindingSchema).annotate({
    description: "The gaps, in the order the handoff's judgment lists them.",
  }),
});

export type HandoffFindingsFile = Schema.Schema.Type<typeof HandoffFindingsFileSchema>;

/** Handoff findings, without `$schema`. */
export type HandoffFindings = Omit<HandoffFindingsFile, "$schema">;

export const decodeHandoffFindingsFile = Schema.decodeUnknownResult(HandoffFindingsFileSchema, {
  errors: "all",
  onExcessProperty: "error",
  reportInput: true,
});

/** Handoff findings as phase-handoff-findings.json holds them: `$schema` first. */
export const encodeHandoffFindingsFile = Schema.encodeSync(HandoffFindingsFileSchema);
