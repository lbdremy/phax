// The answers of the commands behind the Claude Code mod, born at 0.34.0 with
// `$schema`: the artifact status `phax artifact status --json` prints, the plan
// overview `phax plans overview --json` prints and the plan lint
// `phax plans lint --json` prints, and the finding list
// `phax finding list --json` prints. phax never saves one. Each has no
// pre-schema shape, and a document without `$schema` is unreadable. Each has
// frozen releases, none of which carries `next`: the artifact status's and the
// plan overview's 0.34.0, the plan lint's 0.34.0 (before the `gate-profile`
// check) and 0.43.0, and the finding list's 0.40.0 (before a finding's
// `landed` and the run's `baseBranch`) and 0.44.0. Each refuses a key it does
// not name. Its current shape, named by `CURRENT_SHAPES`, is phax's own file
// schema and decoder. The `toLatest` of a current document drops `$schema`; an
// older one lifts to a `Lifted…` type of its own, whose `next` is `Unknown`: it
// did not say what follows, which an empty list would claim to know.
import {
  ArtifactStatusFileSchema,
  decodeArtifactStatusFile,
  type ArtifactStatusDocument,
  type ArtifactStatusFile,
} from "../../../../src/schemas/artifactStatusDocument.js";
import {
  FindingListFileSchema,
  decodeFindingListFile,
  type FindingListDocument,
  type FindingListFile,
} from "../../../../src/schemas/findingList.js";
import {
  ArtifactStatusV0_34_0Schema,
  decodeArtifactStatusV0_34_0,
  type ArtifactStatusV0_34_0,
} from "../../../../src/schemas/history/artifact-status/0.34.0.js";
import {
  FindingListV0_40_0Schema,
  decodeFindingListV0_40_0,
  type FindingListV0_40_0,
} from "../../../../src/schemas/history/finding-list/0.40.0.js";
import {
  FindingListV0_44_0Schema,
  decodeFindingListV0_44_0,
  type FindingListV0_44_0,
} from "../../../../src/schemas/history/finding-list/0.44.0.js";
import {
  PlanLintV0_34_0Schema,
  decodePlanLintV0_34_0,
  type PlanLintV0_34_0,
} from "../../../../src/schemas/history/plan-lint/0.34.0.js";
import {
  PlanLintV0_43_0Schema,
  decodePlanLintV0_43_0,
  type PlanLintV0_43_0,
} from "../../../../src/schemas/history/plan-lint/0.43.0.js";
import {
  PlanOverviewV0_34_0Schema,
  decodePlanOverviewV0_34_0,
  type PlanOverviewV0_34_0,
} from "../../../../src/schemas/history/plan-overview/0.34.0.js";
import {
  PlanLintFileSchema,
  decodePlanLintFile,
  type PlanLintDocument,
  type PlanLintFile,
} from "../../../../src/schemas/planLint.js";
import {
  PlanOverviewFileSchema,
  decodePlanOverviewFile,
  type PlanOverviewDocument,
  type PlanOverviewFile,
} from "../../../../src/schemas/planOverview.js";
import { CURRENT_SHAPES } from "../generated/index.js";
import type { ParsedShape } from "../parsed.js";
import { UNKNOWN, defineFormat, type CurrentShapeName, type Unknown } from "../shapes.js";

// ── artifact status

export type ArtifactStatusShapes = {
  "0.34.0": ArtifactStatusV0_34_0;
} & {
  [K in CurrentShapeName<"artifact-status">]: ArtifactStatusFile;
};

/** The id of every artifact status shape the package reads. */
export type ArtifactStatusShape = keyof ArtifactStatusShapes;

export const artifactStatusFormat = defineFormat<ArtifactStatusShapes>({
  id: "artifact-status",
  label: "artifact status",
  preSchema: null,
  releases: [
    ["0.34.0", { schema: ArtifactStatusV0_34_0Schema, decode: decodeArtifactStatusV0_34_0 }],
  ],
  current: {
    name: CURRENT_SHAPES["artifact-status"],
    shape: { schema: ArtifactStatusFileSchema, decode: decodeArtifactStatusFile },
  },
});

/** Reads what `phax artifact status --json` printed. Never throws. */
export const parseArtifactStatus: (input: unknown) => ParsedShape<ArtifactStatusShapes> =
  artifactStatusFormat.parse;

/** The latest artifact status: phax's in-memory value, with no `$schema`. */
export type LatestArtifactStatus = ArtifactStatusDocument;

/**
 * An artifact status older than its next steps (0.34.0), upgraded under a type
 * of its own: every recorded fact kept, and `next` `Unknown`.
 */
export type LiftedArtifactStatus = Omit<LatestArtifactStatus, "next"> & { readonly next: Unknown };

/**
 * Drops `$schema` from a parsed artifact status and keeps every other fact. A
 * 0.34.0 one becomes a `LiftedArtifactStatus`.
 */
export function toLatestArtifactStatus(value: ArtifactStatusFile): LatestArtifactStatus;
export function toLatestArtifactStatus(value: ArtifactStatusV0_34_0): LiftedArtifactStatus;
export function toLatestArtifactStatus(
  value: ArtifactStatusFile | ArtifactStatusV0_34_0,
): LatestArtifactStatus | LiftedArtifactStatus;
export function toLatestArtifactStatus(
  value: ArtifactStatusFile | ArtifactStatusV0_34_0,
): LatestArtifactStatus | LiftedArtifactStatus {
  const { $schema: _schema, ...recorded } = value;
  return "next" in recorded ? recorded : { ...recorded, next: UNKNOWN };
}

// ── plan overview

export type PlanOverviewShapes = {
  "0.34.0": PlanOverviewV0_34_0;
} & {
  [K in CurrentShapeName<"plan-overview">]: PlanOverviewFile;
};

/** The id of every plan overview shape the package reads. */
export type PlanOverviewShape = keyof PlanOverviewShapes;

export const planOverviewFormat = defineFormat<PlanOverviewShapes>({
  id: "plan-overview",
  label: "plan overview",
  preSchema: null,
  releases: [["0.34.0", { schema: PlanOverviewV0_34_0Schema, decode: decodePlanOverviewV0_34_0 }]],
  current: {
    name: CURRENT_SHAPES["plan-overview"],
    shape: { schema: PlanOverviewFileSchema, decode: decodePlanOverviewFile },
  },
});

/** Reads what `phax plans overview --json` printed. Never throws. */
export const parsePlanOverview: (input: unknown) => ParsedShape<PlanOverviewShapes> =
  planOverviewFormat.parse;

/** The latest plan overview: phax's in-memory value, with no `$schema`. */
export type LatestPlanOverview = PlanOverviewDocument;

/**
 * A plan overview older than its next steps (0.34.0), upgraded under a type of
 * its own: every recorded fact kept, and `next` `Unknown`.
 */
export type LiftedPlanOverview = Omit<LatestPlanOverview, "next"> & { readonly next: Unknown };

/**
 * Drops `$schema` from a parsed plan overview and keeps every other fact. A
 * 0.34.0 one becomes a `LiftedPlanOverview`.
 */
export function toLatestPlanOverview(value: PlanOverviewFile): LatestPlanOverview;
export function toLatestPlanOverview(value: PlanOverviewV0_34_0): LiftedPlanOverview;
export function toLatestPlanOverview(
  value: PlanOverviewFile | PlanOverviewV0_34_0,
): LatestPlanOverview | LiftedPlanOverview;
export function toLatestPlanOverview(
  value: PlanOverviewFile | PlanOverviewV0_34_0,
): LatestPlanOverview | LiftedPlanOverview {
  const { $schema: _schema, ...recorded } = value;
  return "next" in recorded ? recorded : { ...recorded, next: UNKNOWN };
}

// ── plan lint

export type PlanLintShapes = {
  "0.34.0": PlanLintV0_34_0;
  "0.43.0": PlanLintV0_43_0;
} & {
  [K in CurrentShapeName<"plan-lint">]: PlanLintFile;
};

/** The id of every plan lint shape the package reads. */
export type PlanLintShape = keyof PlanLintShapes;

export const planLintFormat = defineFormat<PlanLintShapes>({
  id: "plan-lint",
  label: "plan lint",
  preSchema: null,
  releases: [
    ["0.34.0", { schema: PlanLintV0_34_0Schema, decode: decodePlanLintV0_34_0 }],
    ["0.43.0", { schema: PlanLintV0_43_0Schema, decode: decodePlanLintV0_43_0 }],
  ],
  current: {
    name: CURRENT_SHAPES["plan-lint"],
    shape: { schema: PlanLintFileSchema, decode: decodePlanLintFile },
  },
});

/** Reads what `phax plans lint --json` printed. Never throws. */
export const parsePlanLint: (input: unknown) => ParsedShape<PlanLintShapes> = planLintFormat.parse;

/** The latest plan lint: phax's in-memory value, with no `$schema`. */
export type LatestPlanLint = PlanLintDocument;

/**
 * A plan lint older than its next steps (0.34.0 or 0.43.0), upgraded under a
 * type of its own: every recorded fact kept, and `next` `Unknown`.
 */
export type LiftedPlanLint = Omit<LatestPlanLint, "next"> & { readonly next: Unknown };

/**
 * Drops `$schema` from a parsed plan lint and keeps every other fact. A 0.34.0
 * or 0.43.0 one becomes a `LiftedPlanLint`: the check names of 0.34.0 are a
 * subset of the current ones (it predates `gate-profile`).
 */
export function toLatestPlanLint(value: PlanLintFile): LatestPlanLint;
export function toLatestPlanLint(value: PlanLintV0_34_0 | PlanLintV0_43_0): LiftedPlanLint;
export function toLatestPlanLint(
  value: PlanLintFile | PlanLintV0_34_0 | PlanLintV0_43_0,
): LatestPlanLint | LiftedPlanLint;
export function toLatestPlanLint(
  value: PlanLintFile | PlanLintV0_34_0 | PlanLintV0_43_0,
): LatestPlanLint | LiftedPlanLint {
  const { $schema: _schema, ...recorded } = value;
  return "next" in recorded ? recorded : { ...recorded, next: UNKNOWN };
}

// ── finding list

export type FindingListShapes = {
  "0.40.0": FindingListV0_40_0;
  "0.44.0": FindingListV0_44_0;
} & {
  [K in CurrentShapeName<"finding-list">]: FindingListFile;
};

/** The id of every finding list shape the package reads. */
export type FindingListShape = keyof FindingListShapes;

export const findingListFormat = defineFormat<FindingListShapes>({
  id: "finding-list",
  label: "finding list",
  preSchema: null,
  releases: [
    ["0.40.0", { schema: FindingListV0_40_0Schema, decode: decodeFindingListV0_40_0 }],
    ["0.44.0", { schema: FindingListV0_44_0Schema, decode: decodeFindingListV0_44_0 }],
  ],
  current: {
    name: CURRENT_SHAPES["finding-list"],
    shape: { schema: FindingListFileSchema, decode: decodeFindingListFile },
  },
});

/** Reads what `phax finding list --json` printed. Never throws. */
export const parseFindingList: (input: unknown) => ParsedShape<FindingListShapes> =
  findingListFormat.parse;

/** The latest finding list: phax's in-memory value, with no `$schema`. */
export type LatestFindingList = FindingListDocument;

type LatestFindingEntry = LatestFindingList["findings"][number];

/** A finding of a lifted list: every recorded fact, and `landed` as the lift reads it. */
type LiftedFindingEntry = LatestFindingEntry extends infer E
  ? E extends LatestFindingEntry
    ? Omit<E, "landed"> & { readonly landed: E["landed"] | Unknown }
    : never
  : never;

/**
 * A finding list older than its next steps (0.40.0 or 0.44.0), upgraded under
 * a type of its own: every recorded fact kept, and `next` `Unknown`. A 0.44.0
 * list keeps its `landed` and its `baseBranch` as recorded. A 0.40.0 list is
 * also older than the resolution of fixes: a fixed finding's `landed` is
 * `Unknown`, since it did not record where a fix landed, and so is the run's
 * `baseBranch`, since it did not name the branch it searched. Every other
 * finding's `landed` is null, as the current shape defines it from its fate.
 * It is never a `LatestFindingList`.
 */
export interface LiftedFindingList {
  readonly run: Omit<LatestFindingList["run"], "baseBranch"> & {
    readonly baseBranch: LatestFindingList["run"]["baseBranch"] | Unknown;
  };
  readonly records: LatestFindingList["records"];
  readonly findings: readonly LiftedFindingEntry[];
  readonly next: Unknown;
}

/**
 * Upgrades a parsed finding list in memory and keeps every recorded fact. A
 * current list drops its `$schema` and becomes a `LatestFindingList`. A 0.40.0
 * or 0.44.0 list becomes a `LiftedFindingList`: neither its next steps nor a
 * resolution it lacks is ever invented.
 */
export function toLatestFindingList(value: FindingListFile): LatestFindingList;
export function toLatestFindingList(
  value: FindingListV0_40_0 | FindingListV0_44_0,
): LiftedFindingList;
export function toLatestFindingList(
  value: FindingListFile | FindingListV0_40_0 | FindingListV0_44_0,
): LatestFindingList | LiftedFindingList;
export function toLatestFindingList(
  value: FindingListFile | FindingListV0_40_0 | FindingListV0_44_0,
): LatestFindingList | LiftedFindingList {
  if ("next" in value) {
    const { $schema: _schema, ...recorded } = value;
    return recorded;
  }
  if (namesBaseBranch(value)) {
    const { $schema: _schema, ...recorded } = value;
    return { ...recorded, next: UNKNOWN };
  }
  const { $schema: _schema, run, records, findings } = value;
  return {
    run: { ...run, baseBranch: UNKNOWN },
    records,
    findings: findings.map((finding) => ({
      ...finding,
      landed: finding.fate === "fixed" ? UNKNOWN : null,
    })),
    next: UNKNOWN,
  };
}

function namesBaseBranch(
  value: FindingListV0_40_0 | FindingListV0_44_0,
): value is FindingListV0_44_0 {
  return "baseBranch" in value.run;
}
