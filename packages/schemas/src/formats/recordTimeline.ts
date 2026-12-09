// A phase record's timeline files: its gate attribution, its file
// reconciliation, and each fix-loop attempt's gate request.
// Each pre-schema and released shape that is no longer
// current is phax's frozen module under src/schemas/history/; each current
// shape, named by `CURRENT_SHAPES` (`next` until a release renames it), is
// phax's own file schema and decoder. The package declares none of its own.
import {
  GateAttributionFileSchema,
  decodeGateAttributionFile,
  type GateAttribution,
  type GateAttributionFile,
} from "../../../../src/schemas/gateAttribution.js";
import {
  GateRequestFileSchema,
  decodeGateRequestFile,
  type GateRequest,
  type GateRequestFile,
} from "../../../../src/schemas/gateRequest.js";
import {
  GateAttributionPreSchemaSchema,
  decodeGateAttributionPreSchema,
  type GateAttributionPreSchema,
} from "../../../../src/schemas/history/gate-attribution/pre-schema.js";
import {
  GateAttributionV0_17_0Schema,
  decodeGateAttributionV0_17_0,
  type GateAttributionV0_17_0,
} from "../../../../src/schemas/history/gate-attribution/0.17.0.js";
import {
  GateAttributionV0_20_0Schema,
  decodeGateAttributionV0_20_0,
  type GateAttributionV0_20_0,
} from "../../../../src/schemas/history/gate-attribution/0.20.0.js";
import {
  GateAttributionV0_21_0Schema,
  decodeGateAttributionV0_21_0,
  type GateAttributionV0_21_0,
} from "../../../../src/schemas/history/gate-attribution/0.21.0.js";
import {
  GateAttributionV0_26_0Schema,
  decodeGateAttributionV0_26_0,
  type GateAttributionV0_26_0,
} from "../../../../src/schemas/history/gate-attribution/0.26.0.js";
import {
  GateAttributionV0_31_0Schema,
  decodeGateAttributionV0_31_0,
  type GateAttributionV0_31_0,
} from "../../../../src/schemas/history/gate-attribution/0.31.0.js";
import {
  GateAttributionV0_33_0Schema,
  decodeGateAttributionV0_33_0,
  type GateAttributionV0_33_0,
} from "../../../../src/schemas/history/gate-attribution/0.33.0.js";
import {
  GateAttributionV0_43_0Schema,
  decodeGateAttributionV0_43_0,
  type GateAttributionV0_43_0,
} from "../../../../src/schemas/history/gate-attribution/0.43.0.js";
import {
  GateAttributionV0_45_0Schema,
  decodeGateAttributionV0_45_0,
  type GateAttributionV0_45_0,
} from "../../../../src/schemas/history/gate-attribution/0.45.0.js";
import { liftGateStep } from "../../../../src/schemas/acceptanceLift.js";
import {
  liftBeforeGatelessAttribution,
  liftUntimedGateAttribution,
} from "../../../../src/schemas/gateTimeLift.js";
import {
  PhaseFileReconciliationV0_17_0Schema,
  decodePhaseFileReconciliationV0_17_0,
  type PhaseFileReconciliationV0_17_0,
} from "../../../../src/schemas/history/phase-file-reconciliation/0.17.0.js";
import {
  PhaseFileReconciliationV0_26_0Schema,
  decodePhaseFileReconciliationV0_26_0,
  type PhaseFileReconciliationV0_26_0,
} from "../../../../src/schemas/history/phase-file-reconciliation/0.26.0.js";
import { liftMovedPlannedFiles } from "../../../../src/schemas/deviation.js";
import {
  PhaseFileReconciliationPreSchemaSchema,
  decodePhaseFileReconciliationPreSchema,
  type PhaseFileReconciliationPreSchema,
} from "../../../../src/schemas/history/phase-file-reconciliation/pre-schema.js";
import {
  PhaseFileReconciliationFileSchema,
  decodePhaseFileReconciliationFile,
  type PhaseFileReconciliation,
  type PhaseFileReconciliationFile,
} from "../../../../src/schemas/reconciliation.js";
import { compareReleases, parseSchemaUrl } from "../../../../src/schemas/schemaUrl.js";
import { CURRENT_SHAPES } from "../generated/index.js";
import type { ParsedShape } from "../parsed.js";
import { defineFormat, type CurrentShapeName } from "../shapes.js";

// None of these files has ever carried a `version`. A file without `$schema`
// is read by its frozen pre-schema module as shape `pre-schema`; a file phax
// writes starts with `$schema` and is read by phax's file decoder as the
// current shape, named by `CURRENT_SHAPES`: `next` until a release renames
// it. Each latest value is phax's in-memory value, with no `$schema`. A
// timeline file is identified by where it lives in the record folder; an
// attempt's order comes from its file name, which the reader supplies.

// ── gate attribution

export type GateAttributionShapes = {
  "pre-schema": GateAttributionPreSchema;
  "0.17.0": GateAttributionV0_17_0;
  "0.20.0": GateAttributionV0_20_0;
  "0.21.0": GateAttributionV0_21_0;
  "0.26.0": GateAttributionV0_26_0;
  "0.31.0": GateAttributionV0_31_0;
  "0.33.0": GateAttributionV0_33_0;
  "0.43.0": GateAttributionV0_43_0;
  "0.45.0": GateAttributionV0_45_0;
} & {
  [K in CurrentShapeName<"gate-attribution">]: GateAttributionFile;
};

/** The id of every gate attribution shape the package reads. */
export type GateAttributionShape = keyof GateAttributionShapes;

export const gateAttributionFormat = defineFormat<GateAttributionShapes>({
  id: "gate-attribution",
  label: "gate attribution",
  preSchema: { schema: GateAttributionPreSchemaSchema, decode: decodeGateAttributionPreSchema },
  releases: [
    ["0.17.0", { schema: GateAttributionV0_17_0Schema, decode: decodeGateAttributionV0_17_0 }],
    ["0.20.0", { schema: GateAttributionV0_20_0Schema, decode: decodeGateAttributionV0_20_0 }],
    ["0.21.0", { schema: GateAttributionV0_21_0Schema, decode: decodeGateAttributionV0_21_0 }],
    ["0.26.0", { schema: GateAttributionV0_26_0Schema, decode: decodeGateAttributionV0_26_0 }],
    ["0.31.0", { schema: GateAttributionV0_31_0Schema, decode: decodeGateAttributionV0_31_0 }],
    ["0.33.0", { schema: GateAttributionV0_33_0Schema, decode: decodeGateAttributionV0_33_0 }],
    ["0.43.0", { schema: GateAttributionV0_43_0Schema, decode: decodeGateAttributionV0_43_0 }],
    ["0.45.0", { schema: GateAttributionV0_45_0Schema, decode: decodeGateAttributionV0_45_0 }],
  ],
  current: {
    name: CURRENT_SHAPES["gate-attribution"],
    shape: { schema: GateAttributionFileSchema, decode: decodeGateAttributionFile },
  },
});

/** Reads a phase's `gate-attribution.json`. Never throws. */
export const parseGateAttribution: (input: unknown) => ParsedShape<GateAttributionShapes> =
  gateAttributionFormat.parse;

/** The latest gate attribution: phax's in-memory value, with no `$schema`. */
export type LatestGateAttribution = GateAttribution;

/**
 * Upgrades a parsed gate attribution in memory: drops `$schema`, keeps every
 * other fact. The current shape and the 0.45.0 one (the ones with
 * `beforeGate`; 0.45.0 records every command as a string) become the latest
 * value as they are, and so do the 0.43.0, 0.33.0, 0.31.0 and 0.26.0 shapes, as
 * phax's reader lifts them: the 0.43.0 one (the one with a top-level `time`)
 * gets no before-gate step and `gateWrites: null`
 * (`liftBeforeGatelessAttribution`); in the older ones
 * an `oracle` step surface becomes `acceptance` (`liftGateStep`), a 0.26.0
 * one, which ran no protected-paths check, gets `protectedPaths: null`, and
 * every time is `unknown`, a skipped acceptance step's `not-run`
 * (`liftUntimedGateAttribution`). A shape older than 0.26.0
 * keeps its recorded value, under its own type, and is never mapped onto the
 * latest: its steps can be `pending`.
 */
export function toLatestGateAttribution(
  value:
    | GateAttributionFile
    | GateAttributionV0_45_0
    | GateAttributionV0_43_0
    | GateAttributionV0_33_0
    | GateAttributionV0_31_0
    | GateAttributionV0_26_0,
): LatestGateAttribution;
export function toLatestGateAttribution(value: GateAttributionPreSchema): GateAttributionPreSchema;
export function toLatestGateAttribution(
  value: GateAttributionV0_17_0,
): Omit<GateAttributionV0_17_0, "$schema">;
export function toLatestGateAttribution(
  value: GateAttributionV0_20_0,
): Omit<GateAttributionV0_20_0, "$schema">;
export function toLatestGateAttribution(
  value: GateAttributionV0_21_0,
): Omit<GateAttributionV0_21_0, "$schema">;
export function toLatestGateAttribution(
  value:
    | GateAttributionPreSchema
    | GateAttributionV0_17_0
    | GateAttributionV0_20_0
    | GateAttributionV0_21_0
    | GateAttributionV0_26_0
    | GateAttributionV0_31_0
    | GateAttributionV0_33_0
    | GateAttributionV0_43_0
    | GateAttributionV0_45_0
    | GateAttributionFile,
):
  | LatestGateAttribution
  | GateAttributionPreSchema
  | Omit<GateAttributionV0_17_0, "$schema">
  | Omit<GateAttributionV0_20_0, "$schema">
  | Omit<GateAttributionV0_21_0, "$schema">;
export function toLatestGateAttribution(
  value:
    | GateAttributionPreSchema
    | GateAttributionV0_17_0
    | GateAttributionV0_20_0
    | GateAttributionV0_21_0
    | GateAttributionV0_26_0
    | GateAttributionV0_31_0
    | GateAttributionV0_33_0
    | GateAttributionV0_43_0
    | GateAttributionV0_45_0
    | GateAttributionFile,
):
  | LatestGateAttribution
  | GateAttributionPreSchema
  | Omit<GateAttributionV0_17_0, "$schema">
  | Omit<GateAttributionV0_20_0, "$schema">
  | Omit<GateAttributionV0_21_0, "$schema"> {
  if (!("$schema" in value)) return value;
  if ("beforeGate" in value) {
    const { $schema: _schema, ...recorded } = value;
    return recorded;
  }
  if ("time" in value) {
    const { $schema: _schema, ...recorded } = value;
    return liftBeforeGatelessAttribution(recorded);
  }
  if ("protectedPaths" in value) {
    const { $schema: _schema, steps, ...recorded } = value;
    return liftUntimedGateAttribution({ ...recorded, steps: steps.map(liftGateStep) });
  }
  if (isGateAttributionV0_26_0(value)) {
    const { $schema: _schema, steps, ...recorded } = value;
    return liftUntimedGateAttribution({
      ...recorded,
      steps: steps.map(liftGateStep),
      protectedPaths: null,
    });
  }
  const { $schema: _schema, ...recorded } = value;
  return recorded;
}

/**
 * Whether a stamped attribution without `protectedPaths` is of the 0.26.0
 * shape: the format reads every stamp from 0.26.0 below 0.31.0 as it.
 */
function isGateAttributionV0_26_0(
  value:
    | GateAttributionV0_17_0
    | GateAttributionV0_20_0
    | GateAttributionV0_21_0
    | GateAttributionV0_26_0,
): value is GateAttributionV0_26_0 {
  const named = parseSchemaUrl(value.$schema);
  return named !== undefined && compareReleases(named.release, "0.26.0") >= 0;
}

// ── phase file reconciliation

export type PhaseFileReconciliationShapes = {
  "pre-schema": PhaseFileReconciliationPreSchema;
  "0.17.0": PhaseFileReconciliationV0_17_0;
  "0.26.0": PhaseFileReconciliationV0_26_0;
} & {
  [K in CurrentShapeName<"phase-file-reconciliation">]: PhaseFileReconciliationFile;
};

/** The id of every phase file reconciliation shape the package reads. */
export type PhaseFileReconciliationShape = keyof PhaseFileReconciliationShapes;

export const phaseFileReconciliationFormat = defineFormat<PhaseFileReconciliationShapes>({
  id: "phase-file-reconciliation",
  label: "phase file reconciliation",
  preSchema: {
    schema: PhaseFileReconciliationPreSchemaSchema,
    decode: decodePhaseFileReconciliationPreSchema,
  },
  releases: [
    [
      "0.17.0",
      {
        schema: PhaseFileReconciliationV0_17_0Schema,
        decode: decodePhaseFileReconciliationV0_17_0,
      },
    ],
    [
      "0.26.0",
      {
        schema: PhaseFileReconciliationV0_26_0Schema,
        decode: decodePhaseFileReconciliationV0_26_0,
      },
    ],
  ],
  current: {
    name: CURRENT_SHAPES["phase-file-reconciliation"],
    shape: {
      schema: PhaseFileReconciliationFileSchema,
      decode: decodePhaseFileReconciliationFile,
    },
  },
});

/** Reads a phase's `file-reconciliation.json`. Never throws. */
export const parsePhaseFileReconciliation: (
  input: unknown,
) => ParsedShape<PhaseFileReconciliationShapes> = phaseFileReconciliationFormat.parse;

/** The latest phase file reconciliation: phax's in-memory value, with no `$schema`. */
export type LatestPhaseFileReconciliation = PhaseFileReconciliation;

/**
 * Upgrades a parsed file reconciliation in memory: drops `$schema`, keeps every
 * other fact. A shape written before `reviewCorrections` gets `[]`, as phax's
 * reader lifts it: no phax before it could run an interactive stop. A shape
 * written before `deviations` is lifted to the current rules by
 * `liftMovedPlannedFiles`, as phax's reader lifts it: a planned file renamed
 * away or deleted leaves the missing lists, and its deviations are derived.
 */
export function toLatestPhaseFileReconciliation(
  value:
    | PhaseFileReconciliationPreSchema
    | PhaseFileReconciliationV0_17_0
    | PhaseFileReconciliationV0_26_0
    | PhaseFileReconciliationFile,
): LatestPhaseFileReconciliation {
  if ("deviations" in value) {
    const { $schema: _schema, ...recorded } = value;
    return recorded;
  }
  if ("reviewCorrections" in value) {
    const { $schema: _schema, ...recorded } = value;
    return liftMovedPlannedFiles(recorded);
  }
  if ("$schema" in value) {
    const { $schema: _schema, ...recorded } = value;
    return liftMovedPlannedFiles({ ...recorded, reviewCorrections: [] });
  }
  return liftMovedPlannedFiles({ ...value, reviewCorrections: [] });
}

// ── gate request

// Born with `$schema`: no pre-schema shape. Unknown keys are refused.
export type GateRequestShapes = {
  [K in CurrentShapeName<"gate-request">]: GateRequestFile;
};

/** The id of every gate request shape the package reads. */
export type GateRequestShape = keyof GateRequestShapes;

export const gateRequestFormat = defineFormat<GateRequestShapes>({
  id: "gate-request",
  label: "gate request",
  preSchema: null,
  releases: [],
  current: {
    name: CURRENT_SHAPES["gate-request"],
    shape: { schema: GateRequestFileSchema, decode: decodeGateRequestFile },
  },
});

/** Reads an attempt's `checks-attempt-NN.request.json`. Never throws. */
export const parseGateRequest: (input: unknown) => ParsedShape<GateRequestShapes> =
  gateRequestFormat.parse;

/** The latest gate request: phax's in-memory value, with no `$schema`. */
export type LatestGateRequest = GateRequest;

/** Upgrades a parsed gate request in memory: drops `$schema`, keeps every other fact. */
export function toLatestGateRequest(value: GateRequestFile): LatestGateRequest {
  const { $schema: _schema, ...recorded } = value;
  return recorded;
}
