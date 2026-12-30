// The manifests (`record.json`) on phax/records/v1: a phase record's, an
// authoring session's, a decide session's and a review entry's, and the reader
// that tells them apart. Each pre-schema
// and released shape that is no longer current is phax's frozen module under
// src/schemas/history/; each current shape, named by `CURRENT_SHAPES` (`next`
// until a release renames it), is phax's own file schema and decoder. The
// package declares none of its own.
import { Schema } from "effect";
import {
  AuthoringRecordManifestFileSchema,
  decodeAuthoringRecordManifestFile,
  withUnrecordedAuthoringDoctrine,
  withUnrecordedAuthoringRouting,
  type AuthoringRecordManifest,
  type AuthoringRecordManifestFile,
} from "../../../../src/schemas/authoringRecord.js";
import {
  DecisionRecordManifestFileSchema,
  decodeDecisionRecordManifestFile,
  liftFrozenDecisionDoctrine,
  liftFrozenDecisionManifest,
  type DecisionRecordManifest,
  type DecisionRecordManifestFile,
} from "../../../../src/schemas/decisionRecord.js";
import {
  FindingFateRecordManifestFileSchema,
  decodeFindingFateRecordManifestFile,
  type FindingFateRecordManifest,
  type FindingFateRecordManifestFile,
} from "../../../../src/schemas/findingFateRecord.js";
import {
  ReviewRecordManifestFileSchema,
  decodeReviewRecordManifestFile,
  withUnrecordedReviewDoctrine,
  type ReviewRecordManifest,
  type ReviewRecordManifestFile,
} from "../../../../src/schemas/reviewRecord.js";
import {
  RevisionRecordManifestFileSchema,
  decodeRevisionRecordManifestFile,
  withUnrecordedRevisionDoctrine,
  withUnrecordedRevisionRouting,
  type RevisionRecordManifest,
  type RevisionRecordManifestFile,
} from "../../../../src/schemas/revisionRecord.js";
import {
  ReviewRecordManifestV0_29_0Schema,
  decodeReviewRecordManifestV0_29_0,
  type ReviewRecordManifestV0_29_0,
} from "../../../../src/schemas/history/review-record-manifest/0.29.0.js";
import {
  ReviewRecordManifestV0_45_0Schema,
  decodeReviewRecordManifestV0_45_0,
  type ReviewRecordManifestV0_45_0,
} from "../../../../src/schemas/history/review-record-manifest/0.45.0.js";
import {
  RevisionRecordManifestV0_45_0Schema,
  decodeRevisionRecordManifestV0_45_0,
  type RevisionRecordManifestV0_45_0,
} from "../../../../src/schemas/history/revision-record-manifest/0.45.0.js";
import {
  RevisionRecordManifestV0_38_0Schema,
  decodeRevisionRecordManifestV0_38_0,
  type RevisionRecordManifestV0_38_0,
} from "../../../../src/schemas/history/revision-record-manifest/0.38.0.js";
import {
  DecisionRecordManifestV0_25_0Schema,
  decodeDecisionRecordManifestV0_25_0,
  type DecisionRecordManifestV0_25_0,
} from "../../../../src/schemas/history/decision-record-manifest/0.25.0.js";
import {
  DecisionRecordManifestV0_28_0Schema,
  decodeDecisionRecordManifestV0_28_0,
  type DecisionRecordManifestV0_28_0,
} from "../../../../src/schemas/history/decision-record-manifest/0.28.0.js";
import {
  DecisionRecordManifestV0_30_0Schema,
  decodeDecisionRecordManifestV0_30_0,
  type DecisionRecordManifestV0_30_0,
} from "../../../../src/schemas/history/decision-record-manifest/0.30.0.js";
import {
  DecisionRecordManifestV0_34_0Schema,
  decodeDecisionRecordManifestV0_34_0,
  type DecisionRecordManifestV0_34_0,
} from "../../../../src/schemas/history/decision-record-manifest/0.34.0.js";
import {
  AuthoringRecordManifestV0_17_0Schema,
  decodeAuthoringRecordManifestV0_17_0,
  type AuthoringRecordManifestV0_17_0,
} from "../../../../src/schemas/history/authoring-record-manifest/0.17.0.js";
import {
  AuthoringRecordManifestV0_23_0Schema,
  decodeAuthoringRecordManifestV0_23_0,
  type AuthoringRecordManifestV0_23_0,
} from "../../../../src/schemas/history/authoring-record-manifest/0.23.0.js";
import {
  AuthoringRecordManifestV0_30_0Schema,
  decodeAuthoringRecordManifestV0_30_0,
  type AuthoringRecordManifestV0_30_0,
} from "../../../../src/schemas/history/authoring-record-manifest/0.30.0.js";
import {
  AuthoringRecordManifestV0_45_0Schema,
  decodeAuthoringRecordManifestV0_45_0,
  type AuthoringRecordManifestV0_45_0,
} from "../../../../src/schemas/history/authoring-record-manifest/0.45.0.js";
import {
  AuthoringRecordManifestPreSchemaSchema,
  decodeAuthoringRecordManifestPreSchema,
  type AuthoringRecordManifestPreSchema,
} from "../../../../src/schemas/history/authoring-record-manifest/pre-schema.js";
import {
  PhaseRecordManifestV0_17_0Schema,
  decodePhaseRecordManifestV0_17_0,
  type PhaseRecordManifestV0_17_0,
} from "../../../../src/schemas/history/phase-record-manifest/0.17.0.js";
import {
  PhaseRecordManifestV0_26_0Schema,
  decodePhaseRecordManifestV0_26_0,
  type PhaseRecordManifestV0_26_0,
} from "../../../../src/schemas/history/phase-record-manifest/0.26.0.js";
import {
  PhaseRecordManifestV0_30_0Schema,
  decodePhaseRecordManifestV0_30_0,
  type PhaseRecordManifestV0_30_0,
} from "../../../../src/schemas/history/phase-record-manifest/0.30.0.js";
import {
  PhaseRecordManifestV0_33_0Schema,
  decodePhaseRecordManifestV0_33_0,
  type PhaseRecordManifestV0_33_0,
} from "../../../../src/schemas/history/phase-record-manifest/0.33.0.js";
import {
  PhaseRecordManifestV0_34_0Schema,
  decodePhaseRecordManifestV0_34_0,
  type PhaseRecordManifestV0_34_0,
} from "../../../../src/schemas/history/phase-record-manifest/0.34.0.js";
import {
  PhaseRecordManifestV0_43_0Schema,
  decodePhaseRecordManifestV0_43_0,
  type PhaseRecordManifestV0_43_0,
} from "../../../../src/schemas/history/phase-record-manifest/0.43.0.js";
import { liftRecordRole, liftVerifiedSurfaces } from "../../../../src/schemas/acceptanceLift.js";
import {
  PhaseRecordManifestPreSchemaSchema,
  decodePhaseRecordManifestPreSchema,
  type PhaseRecordManifestPreSchema,
} from "../../../../src/schemas/history/phase-record-manifest/pre-schema.js";
import {
  RunRecordManifestFileSchema,
  decodeRunRecordManifestFile,
  liftFrozenTokenUsage,
  withLoadedUserConfig,
  withUnrecordedFinish,
  withUnrecordedGateProfile,
  type RunRecordManifest,
  type RunRecordManifestFile,
} from "../../../../src/schemas/runRecord.js";
import { isFormatId, parseSchemaUrl } from "../../../../src/schemas/schemaUrl.js";
import { CURRENT_SHAPES } from "../generated/index.js";
import { failure, type ParsedDocument, type ParsedShape } from "../parsed.js";
import {
  defineFormat,
  isDocumentObject,
  malformedSchemaUrlMessage,
  notAnObjectMessage,
  unknownFormatMessage,
  type CurrentShapeName,
  type FormatDefinition,
} from "../shapes.js";

// A manifest without `$schema` is read by its frozen pre-schema module as
// shape `pre-schema`; a `$schema` manifest stamped at a release the format
// lists is read by that release's frozen module; any other `$schema` manifest
// is read by phax's decoder as the current shape, named by `CURRENT_SHAPES`:
// `next` until a release renames it, then that release.

// ── phase record manifest

/** A phase record's `record.json` (format id `phase-record-manifest`), as phax writes it. */
export const PhaseRecordManifestSchema = RunRecordManifestFileSchema;
export type PhaseRecordManifest = RunRecordManifestFile;

export type PhaseRecordManifestShapes = {
  "pre-schema": PhaseRecordManifestPreSchema;
  "0.17.0": PhaseRecordManifestV0_17_0;
  "0.26.0": PhaseRecordManifestV0_26_0;
  "0.30.0": PhaseRecordManifestV0_30_0;
  "0.33.0": PhaseRecordManifestV0_33_0;
  "0.34.0": PhaseRecordManifestV0_34_0;
  "0.43.0": PhaseRecordManifestV0_43_0;
} & {
  [K in CurrentShapeName<"phase-record-manifest">]: PhaseRecordManifest;
};

/** The id of every phase record manifest shape the package reads. */
export type PhaseRecordManifestShape = keyof PhaseRecordManifestShapes;

export const phaseRecordManifestFormat = defineFormat<PhaseRecordManifestShapes>({
  id: "phase-record-manifest",
  label: "phase record manifest",
  preSchema: {
    schema: PhaseRecordManifestPreSchemaSchema,
    decode: decodePhaseRecordManifestPreSchema,
  },
  releases: [
    [
      "0.17.0",
      { schema: PhaseRecordManifestV0_17_0Schema, decode: decodePhaseRecordManifestV0_17_0 },
    ],
    [
      "0.26.0",
      { schema: PhaseRecordManifestV0_26_0Schema, decode: decodePhaseRecordManifestV0_26_0 },
    ],
    [
      "0.30.0",
      { schema: PhaseRecordManifestV0_30_0Schema, decode: decodePhaseRecordManifestV0_30_0 },
    ],
    [
      "0.33.0",
      { schema: PhaseRecordManifestV0_33_0Schema, decode: decodePhaseRecordManifestV0_33_0 },
    ],
    [
      "0.34.0",
      { schema: PhaseRecordManifestV0_34_0Schema, decode: decodePhaseRecordManifestV0_34_0 },
    ],
    [
      "0.43.0",
      { schema: PhaseRecordManifestV0_43_0Schema, decode: decodePhaseRecordManifestV0_43_0 },
    ],
  ],
  current: {
    name: CURRENT_SHAPES["phase-record-manifest"],
    shape: { schema: RunRecordManifestFileSchema, decode: decodeRunRecordManifestFile },
  },
});

/** Reads a phase record manifest. Never throws. */
export const parsePhaseRecordManifest: (input: unknown) => ParsedShape<PhaseRecordManifestShapes> =
  phaseRecordManifestFormat.parse;

/** The latest phase record manifest: phax's in-memory value, with no `version` and no `$schema`. */
export type LatestPhaseRecordManifest = RunRecordManifest;

/**
 * Upgrades a parsed manifest in memory. Keeps every recorded fact; never
 * invents one: a shape older than the role, `mode` and `stop` gets
 * `acceptance: null`, `mode: "headless"` and `stop: null`, because no phax
 * that wrote it could run an oracle phase or stop a phase. The 0.26.0 and
 * 0.30.0 shapes' `oracle` role is lifted to the `acceptance` role
 * (`liftRecordRole`) and their verified surfaces lifted and sorted again
 * (`liftVerifiedSurfaces`), as phax's reader does. A shape older than 0.34.0
 * recorded no `userConfig`: it gets `userConfig: "loaded"` after `provider`,
 * because every phax that wrote one loaded the user layer for every provider.
 * No shape older than the current one recorded the run's gate profile: every
 * one gets `gateProfile: null` (not recorded) after `userConfig`, as phax's
 * reader gives it, never a guessed id. No shape older than the current one
 * recorded the run's finish: every one gets `finish: null` (not recorded)
 * after `gateProfile`. A Vibe usage a shape older than 0.30.0
 * recorded counted a whole session from the session's `meta.json`: it becomes
 * `{ available: false }`.
 */
export function toLatestPhaseRecordManifest(
  value:
    | PhaseRecordManifestPreSchema
    | PhaseRecordManifestV0_17_0
    | PhaseRecordManifestV0_26_0
    | PhaseRecordManifestV0_30_0
    | PhaseRecordManifestV0_33_0
    | PhaseRecordManifestV0_34_0
    | PhaseRecordManifestV0_43_0
    | PhaseRecordManifest,
): LatestPhaseRecordManifest {
  if ("finish" in value) {
    const { $schema: _schema, ...recorded } = value;
    return recorded;
  }
  if ("gateProfile" in value) {
    const { $schema: _schema, ...recorded } = value;
    return withUnrecordedFinish(recorded);
  }
  if ("userConfig" in value) {
    const { $schema: _schema, ...recorded } = value;
    return withUnrecordedGateProfile(recorded);
  }
  if ("acceptance" in value) {
    const { $schema: _schema, ...recorded } = value;
    return liftUnconfigured(recorded);
  }
  if ("oracle" in value) {
    const { $schema: _schema, usage, verifiedSurfaces, oracle, mode, stop, ...recorded } = value;
    return liftUnconfigured({
      ...recorded,
      usage: liftFrozenTokenUsage(usage),
      verifiedSurfaces: liftVerifiedSurfaces(verifiedSurfaces),
      acceptance: liftRecordRole(oracle),
      mode,
      stop,
    });
  }
  if ("$schema" in value) {
    const { $schema: _schema, usage, ...recorded } = value;
    return liftUnconfigured({
      ...recorded,
      usage: liftFrozenTokenUsage(usage),
      acceptance: null,
      mode: "headless",
      stop: null,
    });
  }
  const { version: _version, usage, ...recorded } = value;
  return liftUnconfigured({
    ...recorded,
    usage: liftFrozenTokenUsage(usage),
    acceptance: null,
    mode: "headless",
    stop: null,
  });
}

/**
 * A manifest of a shape older than 0.34.0: `userConfig: "loaded"` after
 * `provider`, then `gateProfile: null` and `finish: null` after it.
 */
function liftUnconfigured(
  manifest: Omit<RunRecordManifest, "userConfig" | "gateProfile" | "finish">,
): LatestPhaseRecordManifest {
  return withUnrecordedGateProfile(withLoadedUserConfig(manifest));
}

// ── authoring record manifest

export type AuthoringRecordManifestShapes = {
  "pre-schema": AuthoringRecordManifestPreSchema;
  "0.17.0": AuthoringRecordManifestV0_17_0;
  "0.23.0": AuthoringRecordManifestV0_23_0;
  "0.30.0": AuthoringRecordManifestV0_30_0;
  "0.45.0": AuthoringRecordManifestV0_45_0;
} & {
  [K in CurrentShapeName<"authoring-record-manifest">]: AuthoringRecordManifestFile;
};

/** The id of every authoring record manifest shape the package reads. */
export type AuthoringRecordManifestShape = keyof AuthoringRecordManifestShapes;

export const authoringRecordManifestFormat = defineFormat<AuthoringRecordManifestShapes>({
  id: "authoring-record-manifest",
  label: "authoring record manifest",
  preSchema: {
    schema: AuthoringRecordManifestPreSchemaSchema,
    decode: decodeAuthoringRecordManifestPreSchema,
  },
  releases: [
    [
      "0.17.0",
      {
        schema: AuthoringRecordManifestV0_17_0Schema,
        decode: decodeAuthoringRecordManifestV0_17_0,
      },
    ],
    [
      "0.23.0",
      {
        schema: AuthoringRecordManifestV0_23_0Schema,
        decode: decodeAuthoringRecordManifestV0_23_0,
      },
    ],
    [
      "0.30.0",
      {
        schema: AuthoringRecordManifestV0_30_0Schema,
        decode: decodeAuthoringRecordManifestV0_30_0,
      },
    ],
    [
      "0.45.0",
      {
        schema: AuthoringRecordManifestV0_45_0Schema,
        decode: decodeAuthoringRecordManifestV0_45_0,
      },
    ],
  ],
  current: {
    name: CURRENT_SHAPES["authoring-record-manifest"],
    shape: {
      schema: AuthoringRecordManifestFileSchema,
      decode: decodeAuthoringRecordManifestFile,
    },
  },
});

/** Reads an authoring record's `record.json`. Never throws. */
export const parseAuthoringRecordManifest: (
  input: unknown,
) => ParsedShape<AuthoringRecordManifestShapes> = authoringRecordManifestFormat.parse;

/**
 * The latest authoring record manifest: phax's in-memory value, with no
 * `version` and no `$schema`. An absent `sourceSha` stays absent — it records
 * a session that did not commit, not an unknown fact.
 */
export type LatestAuthoringRecordManifest = AuthoringRecordManifest;

/**
 * Upgrades a parsed authoring manifest in memory. Keeps every recorded fact;
 * never invents one: a shape older than `retry` gets `retry: "none"`, because
 * no phax that wrote it ever resumed a headless session. No shape older than
 * 0.45.0 recorded the session's routing: every one gets `routing: null` (not
 * recorded) after `effort`, as phax's reader gives it, never a guessed route.
 * No shape older than the current one recorded the doctrine the session
 * followed: every one gets `doctrine: null` (not recorded) after `routing`,
 * never a guessed source. A Vibe usage a shape older than 0.30.0 recorded
 * counted a whole session from the session's `meta.json`: it becomes
 * `{ available: false }`.
 */
export function toLatestAuthoringRecordManifest(
  value:
    | AuthoringRecordManifestPreSchema
    | AuthoringRecordManifestV0_17_0
    | AuthoringRecordManifestV0_23_0
    | AuthoringRecordManifestV0_30_0
    | AuthoringRecordManifestV0_45_0
    | AuthoringRecordManifestFile,
): LatestAuthoringRecordManifest {
  if ("doctrine" in value) {
    const { $schema: _schema, ...recorded } = value;
    return recorded;
  }
  if ("routing" in value) {
    const { $schema: _schema, ...recorded } = value;
    return withUnrecordedAuthoringDoctrine(recorded);
  }
  if ("retry" in value) {
    const { $schema: _schema, usage, ...recorded } = value;
    return withUnrecordedAuthoringRouting({ ...recorded, usage: liftFrozenTokenUsage(usage) });
  }
  if ("$schema" in value) {
    const { $schema: _schema, usage, ...recorded } = value;
    return withUnrecordedAuthoringRouting({
      ...recorded,
      usage: liftFrozenTokenUsage(usage),
      retry: "none",
    });
  }
  const { version: _version, usage, ...recorded } = value;
  return withUnrecordedAuthoringRouting({
    ...recorded,
    usage: liftFrozenTokenUsage(usage),
    retry: "none",
  });
}

// ── decision record manifest

// Born with `$schema`: no pre-schema shape, and a manifest without `$schema`
// is unreadable. The 0.25.0 shape is frozen: every manifest it describes is an
// interactive record, valid as it is in the current shape but for a Vibe usage.
// The 0.28.0 shape is frozen too, for the Vibe usage alone, and the 0.30.0
// shape for the failure kinds it admits (no `not-authenticated`). The 0.34.0
// shape is frozen for its doctrine sources: a `skill` or a `file`, each with
// a `fingerprint`. Every one of them reads with its sources lifted to
// `default`, `project` and `file` sources with a `sha256`.

export type DecisionRecordManifestShapes = {
  "0.25.0": DecisionRecordManifestV0_25_0;
  "0.28.0": DecisionRecordManifestV0_28_0;
  "0.30.0": DecisionRecordManifestV0_30_0;
  "0.34.0": DecisionRecordManifestV0_34_0;
} & {
  [K in CurrentShapeName<"decision-record-manifest">]: DecisionRecordManifestFile;
};

/** The id of every decision record manifest shape the package reads. */
export type DecisionRecordManifestShape = keyof DecisionRecordManifestShapes;

export const decisionRecordManifestFormat = defineFormat<DecisionRecordManifestShapes>({
  id: "decision-record-manifest",
  label: "decision record manifest",
  preSchema: null,
  releases: [
    [
      "0.25.0",
      { schema: DecisionRecordManifestV0_25_0Schema, decode: decodeDecisionRecordManifestV0_25_0 },
    ],
    [
      "0.28.0",
      { schema: DecisionRecordManifestV0_28_0Schema, decode: decodeDecisionRecordManifestV0_28_0 },
    ],
    [
      "0.30.0",
      { schema: DecisionRecordManifestV0_30_0Schema, decode: decodeDecisionRecordManifestV0_30_0 },
    ],
    [
      "0.34.0",
      { schema: DecisionRecordManifestV0_34_0Schema, decode: decodeDecisionRecordManifestV0_34_0 },
    ],
  ],
  current: {
    name: CURRENT_SHAPES["decision-record-manifest"],
    shape: {
      schema: DecisionRecordManifestFileSchema,
      decode: decodeDecisionRecordManifestFile,
    },
  },
});

/** Reads a decide session's `record.json`. Never throws. */
export const parseDecisionRecordManifest: (
  input: unknown,
) => ParsedShape<DecisionRecordManifestShapes> = decisionRecordManifestFormat.parse;

/** The latest decision record manifest: phax's in-memory value, with no `$schema`. */
export type LatestDecisionRecordManifest = DecisionRecordManifest;

/**
 * Upgrades a parsed decision manifest in memory: drops `$schema`, keeps every
 * other fact. A 0.25.0 manifest is an interactive record. A Vibe usage a shape
 * older than 0.30.0 recorded counted a whole session from the session's
 * `meta.json`: it becomes `{ available: false }`. Every frozen shape recorded
 * its doctrine sources as `skill` and `file` sources with a `fingerprint`:
 * a bundled skill becomes a `default` source, a project copy a `project`
 * source at `.claude/skills/<name>/SKILL.md`, and each fingerprint the
 * `sha256` it was.
 */
export function toLatestDecisionRecordManifest(
  value:
    | DecisionRecordManifestFile
    | DecisionRecordManifestV0_25_0
    | DecisionRecordManifestV0_28_0
    | DecisionRecordManifestV0_30_0
    | DecisionRecordManifestV0_34_0,
): LatestDecisionRecordManifest {
  if (isCurrentDecisionManifestFile(value)) {
    const { $schema: _current, ...current } = value;
    return current;
  }
  const { $schema: _schema, ...recorded } = value;
  // A failed record of 0.30.0 or later already names its failure; an older one never does.
  if ("failure" in recorded) {
    return { ...recorded, doctrine: liftFrozenDecisionDoctrine(recorded.doctrine) };
  }
  return liftFrozenDecisionManifest(recorded);
}

/** Whether a decision manifest is the current shape: its doctrine sources carry a `sha256`. */
const isCurrentDecisionManifestFile = Schema.is(DecisionRecordManifestFileSchema);

// ── review record manifest

// Born with `$schema`: a manifest without `$schema` is unreadable. The 0.29.0
// shape the format was born with is frozen: it recorded no routing. The 0.45.0
// shape is frozen too: it recorded no doctrine.

export type ReviewRecordManifestShapes = {
  "0.29.0": ReviewRecordManifestV0_29_0;
  "0.45.0": ReviewRecordManifestV0_45_0;
} & {
  [K in CurrentShapeName<"review-record-manifest">]: ReviewRecordManifestFile;
};

/** The id of every review record manifest shape the package reads. */
export type ReviewRecordManifestShape = keyof ReviewRecordManifestShapes;

export const reviewRecordManifestFormat = defineFormat<ReviewRecordManifestShapes>({
  id: "review-record-manifest",
  label: "review record manifest",
  preSchema: null,
  releases: [
    [
      "0.29.0",
      { schema: ReviewRecordManifestV0_29_0Schema, decode: decodeReviewRecordManifestV0_29_0 },
    ],
    [
      "0.45.0",
      { schema: ReviewRecordManifestV0_45_0Schema, decode: decodeReviewRecordManifestV0_45_0 },
    ],
  ],
  current: {
    name: CURRENT_SHAPES["review-record-manifest"],
    shape: {
      schema: ReviewRecordManifestFileSchema,
      decode: decodeReviewRecordManifestFile,
    },
  },
});

/** Reads a review entry's `record.json`. Never throws. */
export const parseReviewRecordManifest: (
  input: unknown,
) => ParsedShape<ReviewRecordManifestShapes> = reviewRecordManifestFormat.parse;

/** The latest review record manifest: phax's in-memory value, with no `$schema`. */
export type LatestReviewRecordManifest = ReviewRecordManifest;

/**
 * Upgrades a parsed review manifest in memory: drops `$schema`, keeps every
 * other fact. A 0.29.0 manifest recorded no routing: it gets `routing: null`
 * (not recorded), as phax's reader gives it, never a guessed route. A 0.29.0 or
 * 0.45.0 code-review entry recorded no doctrine: it gets `doctrine: null` (not
 * recorded), never a guessed source; a compliance-review entry follows no
 * doctrine and gets none.
 */
export function toLatestReviewRecordManifest(
  value: ReviewRecordManifestV0_29_0 | ReviewRecordManifestV0_45_0 | ReviewRecordManifestFile,
): LatestReviewRecordManifest {
  const { $schema: _schema, ...recorded } = value;
  if ("doctrine" in recorded) return recorded;
  if ("routing" in recorded) return withUnrecordedReviewDoctrine(recorded);
  return withUnrecordedReviewDoctrine({ ...recorded, routing: null });
}

// ── revision record manifest

// Born with `$schema`: a manifest without `$schema` is unreadable. The 0.38.0
// shape the format was born with is frozen: it recorded no routing. The 0.45.0
// shape is frozen too: it recorded no doctrine.

export type RevisionRecordManifestShapes = {
  "0.38.0": RevisionRecordManifestV0_38_0;
  "0.45.0": RevisionRecordManifestV0_45_0;
} & {
  [K in CurrentShapeName<"revision-record-manifest">]: RevisionRecordManifestFile;
};

/** The id of every revision record manifest shape the package reads. */
export type RevisionRecordManifestShape = keyof RevisionRecordManifestShapes;

export const revisionRecordManifestFormat = defineFormat<RevisionRecordManifestShapes>({
  id: "revision-record-manifest",
  label: "revision record manifest",
  preSchema: null,
  releases: [
    [
      "0.38.0",
      { schema: RevisionRecordManifestV0_38_0Schema, decode: decodeRevisionRecordManifestV0_38_0 },
    ],
    [
      "0.45.0",
      { schema: RevisionRecordManifestV0_45_0Schema, decode: decodeRevisionRecordManifestV0_45_0 },
    ],
  ],
  current: {
    name: CURRENT_SHAPES["revision-record-manifest"],
    shape: {
      schema: RevisionRecordManifestFileSchema,
      decode: decodeRevisionRecordManifestFile,
    },
  },
});

/** Reads a revise writer session's `record.json`. Never throws. */
export const parseRevisionRecordManifest: (
  input: unknown,
) => ParsedShape<RevisionRecordManifestShapes> = revisionRecordManifestFormat.parse;

/** The latest revision record manifest: phax's in-memory value, with no `$schema`. */
export type LatestRevisionRecordManifest = RevisionRecordManifest;

/**
 * Upgrades a parsed revision manifest in memory: drops `$schema`, keeps every
 * other fact. A 0.38.0 manifest recorded no routing: it gets `routing: null`
 * (not recorded) after `effort`, as phax's reader gives it, never a guessed
 * route. A 0.38.0 or 0.45.0 manifest recorded no doctrine: it gets
 * `doctrine: null` (not recorded) after `routing`, never a guessed source.
 */
export function toLatestRevisionRecordManifest(
  value: RevisionRecordManifestV0_38_0 | RevisionRecordManifestV0_45_0 | RevisionRecordManifestFile,
): LatestRevisionRecordManifest {
  if ("doctrine" in value) {
    const { $schema: _schema, ...recorded } = value;
    return recorded;
  }
  if ("routing" in value) {
    const { $schema: _schema, ...recorded } = value;
    return withUnrecordedRevisionDoctrine(recorded);
  }
  const { $schema: _schema, ...recorded } = value;
  return withUnrecordedRevisionRouting(recorded);
}

// ── finding fate record manifest

// Born with `$schema`, with no older shape. Not a member of the record manifest
// union below: `parseRecordManifest` does not read it, so a reader of every
// `record.json` calls `parseFindingFateRecordManifest` for a fate record.

export type FindingFateRecordManifestShapes = {
  [K in CurrentShapeName<"finding-fate-record-manifest">]: FindingFateRecordManifestFile;
};

/** The id of every finding fate record manifest shape the package reads. */
export type FindingFateRecordManifestShape = keyof FindingFateRecordManifestShapes;

export const findingFateRecordManifestFormat = defineFormat<FindingFateRecordManifestShapes>({
  id: "finding-fate-record-manifest",
  label: "finding fate record manifest",
  preSchema: null,
  releases: [],
  current: {
    name: CURRENT_SHAPES["finding-fate-record-manifest"],
    shape: {
      schema: FindingFateRecordManifestFileSchema,
      decode: decodeFindingFateRecordManifestFile,
    },
  },
});

/** Reads a finding fate record's `record.json`. Never throws. */
export const parseFindingFateRecordManifest: (
  input: unknown,
) => ParsedShape<FindingFateRecordManifestShapes> = findingFateRecordManifestFormat.parse;

/** The latest finding fate record manifest: phax's in-memory value, with no `$schema`. */
export type LatestFindingFateRecordManifest = FindingFateRecordManifest;

/** Upgrades a parsed fate record in memory: drops `$schema`, keeps every other fact. */
export function toLatestFindingFateRecordManifest(
  value: FindingFateRecordManifestFile,
): LatestFindingFateRecordManifest {
  const { $schema: _schema, ...recorded } = value;
  return recorded;
}

// ── any record manifest

export type RecordManifestShapes = {
  "phase-record-manifest": PhaseRecordManifestShapes;
  "authoring-record-manifest": AuthoringRecordManifestShapes;
  "decision-record-manifest": DecisionRecordManifestShapes;
  "review-record-manifest": ReviewRecordManifestShapes;
  "revision-record-manifest": RevisionRecordManifestShapes;
};

/**
 * The format of a `record.json`: a phase record, an authoring record, a
 * decision record, a review record or a revision record.
 */
export type RecordManifestFormat = keyof RecordManifestShapes;

const recordManifestFormats: {
  readonly [F in RecordManifestFormat]: FormatDefinition<RecordManifestShapes[F]>;
} = {
  "phase-record-manifest": phaseRecordManifestFormat,
  "authoring-record-manifest": authoringRecordManifestFormat,
  "decision-record-manifest": decisionRecordManifestFormat,
  "review-record-manifest": reviewRecordManifestFormat,
  "revision-record-manifest": revisionRecordManifestFormat,
};

function isRecordManifestFormat(id: string): id is RecordManifestFormat {
  return Object.hasOwn(recordManifestFormats, id);
}

function readAs(
  format: RecordManifestFormat,
  input: unknown,
): ParsedDocument<RecordManifestShapes> {
  const result = recordManifestFormats[format].parse(input);
  if (!result.ok) return result;
  return {
    ok: true,
    format,
    shape: result.shape,
    value: result.value,
  } as ParsedDocument<RecordManifestShapes>;
}

/**
 * Reads any `record.json` on phax/records/v1 and names the format it read,
 * except a finding's fate record (`<runId>/finding/<id>/<NN>`), which
 * `parseFindingFateRecordManifest` reads. Never throws. In order:
 * 1. a non-object fails at `""`;
 * 2. a `$schema` naming one of the five manifest formats is read by that
 *    format; another known format fails at `$schema` (`<url> is a <format>
 *    document, not a record manifest`); a malformed URL or an unknown format
 *    fails with the shared messages;
 * 3. `kind: "review"` is read as a review record manifest and `kind:
 *    "decision"` as a decision record manifest and `kind: "revision"` as a
 *    revision record manifest, all born with `$schema` and so failing without
 *    one; `kind: "authoring"` is read as
 *    an authoring record manifest, the rule of phax's
 *    `isAuthoringRecordManifest`;
 * 4. anything else is read as a phase record manifest.
 */
export function parseRecordManifest(input: unknown): ParsedDocument<RecordManifestShapes> {
  if (!isDocumentObject(input)) return failure("", notAnObjectMessage("record manifest", input));
  if (Object.hasOwn(input, "$schema")) {
    const url = input["$schema"];
    const parsed = parseSchemaUrl(url);
    if (parsed === undefined) return failure("$schema", malformedSchemaUrlMessage(url));
    const href = url as string;
    if (!isFormatId(parsed.formatId)) {
      return failure(
        "$schema",
        unknownFormatMessage(href, phaseRecordManifestFormat.packageVersion),
      );
    }
    if (!isRecordManifestFormat(parsed.formatId)) {
      return failure("$schema", `${href} is a ${parsed.formatId} document, not a record manifest`);
    }
    return readAs(parsed.formatId, input);
  }
  if (input["kind"] === "review") return readAs("review-record-manifest", input);
  if (input["kind"] === "decision") return readAs("decision-record-manifest", input);
  if (input["kind"] === "revision") return readAs("revision-record-manifest", input);
  return readAs(
    input["kind"] === "authoring" ? "authoring-record-manifest" : "phase-record-manifest",
    input,
  );
}
