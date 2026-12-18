// The run-folder files phax wrote before `$schema` and stamps since the
// stamped-run-files spec: all seven of its files. Each
// pre-schema shape is phax's frozen module under src/schemas/history/, read by
// every file written without `$schema`; each current shape, named by
// `CURRENT_SHAPES` (`next` until a release renames it), is phax's own file
// schema and decoder, and refuses a key it does not name, `version` included.
// Each has no released shape, except model resolution: its 0.47.0 shape, which
// knew seven families and not mistral-flash or mistral-nano, is listed as a
// release.
// The adjust-plan session record `phax adjust-plan` keeps follows the same
// pattern, since the stamped-run-files-follow-up spec.
import {
  AdjustPlanSessionFileSchema,
  decodeAdjustPlanSessionFile,
  type AdjustPlanSession,
  type AdjustPlanSessionFile,
} from "../../../../src/schemas/adjustPlanSession.js";
import {
  AdjustPlanSessionPreSchemaSchema,
  decodeAdjustPlanSessionPreSchema,
  type AdjustPlanSessionPreSchema,
} from "../../../../src/schemas/history/adjust-plan-session/pre-schema.js";
import {
  CodeReviewSessionFileSchema,
  decodeCodeReviewSessionFile,
  type CodeReviewSession,
  type CodeReviewSessionFile,
} from "../../../../src/schemas/codeReviewSession.js";
import {
  CodeReviewSessionPreSchemaSchema,
  decodeCodeReviewSessionPreSchema,
  type CodeReviewSessionPreSchema,
} from "../../../../src/schemas/history/code-review-session/pre-schema.js";
import {
  PublicationPreSchemaSchema,
  decodePublicationPreSchema,
  type PublicationPreSchema,
} from "../../../../src/schemas/history/publication/pre-schema.js";
import {
  PublicationFileSchema,
  decodePublicationFile,
  type Publication,
  type PublicationFile,
} from "../../../../src/schemas/publication.js";
import {
  AgentBindingPreSchemaSchema,
  decodeAgentBindingPreSchema,
  type AgentBindingPreSchema,
} from "../../../../src/schemas/history/agent-binding/pre-schema.js";
import {
  AgentBindingFileSchema,
  decodeAgentBindingFile,
  type AgentBindingFile,
  type PhaseAgentBinding,
} from "../../../../src/schemas/phaseAgentBinding.js";
import {
  ModelResolutionPreSchemaSchema,
  decodeModelResolutionPreSchema,
  type ModelResolutionPreSchema,
} from "../../../../src/schemas/history/model-resolution/pre-schema.js";
import {
  ModelResolutionV0_47_0Schema,
  decodeModelResolutionV0_47_0,
  type ModelResolutionV0_47_0,
} from "../../../../src/schemas/history/model-resolution/0.47.0.js";
import {
  ModelResolutionFileSchema,
  decodeModelResolutionFile,
  type ModelResolution,
  type ModelResolutionFile,
} from "../../../../src/schemas/modelResolution.js";
import {
  GlobalFileReconciliationPreSchemaSchema,
  decodeGlobalFileReconciliationPreSchema,
  type GlobalFileReconciliationPreSchema,
} from "../../../../src/schemas/history/global-file-reconciliation/pre-schema.js";
import {
  GlobalFileReconciliationFileSchema,
  decodeGlobalFileReconciliationFile,
  type GlobalFileEntry,
  type GlobalFileReconciliation,
  type GlobalFileReconciliationFile,
} from "../../../../src/schemas/globalReconciliation.js";
import {
  ConfigSnapshotPreSchemaSchema,
  decodeConfigSnapshotPreSchema,
  type ConfigSnapshotPreSchema,
} from "../../../../src/schemas/history/config-snapshot/pre-schema.js";
import {
  ConfigSnapshotFileSchema,
  decodeConfigSnapshotFile,
  type ConfigSnapshot,
  type ConfigSnapshotFile,
} from "../../../../src/schemas/configSnapshot.js";
import {
  SecurityPosturePreSchemaSchema,
  decodeSecurityPosturePreSchema,
  type SecurityPosturePreSchema,
} from "../../../../src/schemas/history/security-posture/pre-schema.js";
import {
  SecurityPostureFileSchema,
  decodeSecurityPostureFile,
  type SecurityPostureFile,
  type SecurityPosture,
} from "../../../../src/schemas/securityPosture.js";
import { CURRENT_SHAPES } from "../generated/index.js";
import type { ParsedShape } from "../parsed.js";
import { UNKNOWN, defineFormat, type CurrentShapeName, type Unknown } from "../shapes.js";

// ── code review session

export type CodeReviewSessionShapes = { "pre-schema": CodeReviewSessionPreSchema } & {
  [K in CurrentShapeName<"code-review-session">]: CodeReviewSessionFile;
};

/** The id of every code review session shape the package reads. */
export type CodeReviewSessionShape = keyof CodeReviewSessionShapes;

export const codeReviewSessionFormat = defineFormat<CodeReviewSessionShapes>({
  id: "code-review-session",
  label: "code review session",
  preSchema: {
    schema: CodeReviewSessionPreSchemaSchema,
    decode: decodeCodeReviewSessionPreSchema,
  },
  releases: [],
  current: {
    name: CURRENT_SHAPES["code-review-session"],
    shape: { schema: CodeReviewSessionFileSchema, decode: decodeCodeReviewSessionFile },
  },
});

/** Reads a run's `code-review-session.json`. Never throws. */
export const parseCodeReviewSession: (input: unknown) => ParsedShape<CodeReviewSessionShapes> =
  codeReviewSessionFormat.parse;

/** The latest code review session: phax's in-memory value, with no `version` and no `$schema`. */
export type LatestCodeReviewSession = CodeReviewSession;

/** Upgrades a parsed code review session in memory: drops `$schema` or `version`, keeps every other fact. */
export function toLatestCodeReviewSession(
  value: CodeReviewSessionPreSchema | CodeReviewSessionFile,
): LatestCodeReviewSession {
  const { shortName, runId, provider, sessionId, worktreePath, createdAt, updatedAt } = value;
  return { shortName, runId, provider, sessionId, worktreePath, createdAt, updatedAt };
}

// ── publication record

export type PublicationShapes = { "pre-schema": PublicationPreSchema } & {
  [K in CurrentShapeName<"publication">]: PublicationFile;
};

/** The id of every publication record shape the package reads. */
export type PublicationShape = keyof PublicationShapes;

export const publicationFormat = defineFormat<PublicationShapes>({
  id: "publication",
  label: "publication record",
  preSchema: { schema: PublicationPreSchemaSchema, decode: decodePublicationPreSchema },
  releases: [],
  current: {
    name: CURRENT_SHAPES.publication,
    shape: { schema: PublicationFileSchema, decode: decodePublicationFile },
  },
});

/** Reads a run's `publication.json`. Never throws. */
export const parsePublication: (input: unknown) => ParsedShape<PublicationShapes> =
  publicationFormat.parse;

/** The latest publication record: phax's in-memory value, with no `version` and no `$schema`. */
export type LatestPublication = Publication;

/** Upgrades a parsed publication record in memory: drops `$schema` or `version`, keeps every other fact. */
export function toLatestPublication(
  value: PublicationPreSchema | PublicationFile,
): LatestPublication {
  const { enabled, provider, remote, branch, pushStatus, prStatus, createdAt } = value;
  return {
    enabled,
    provider,
    remote,
    branch,
    ...(value.baseBranch === undefined ? {} : { baseBranch: value.baseBranch }),
    pushStatus,
    prStatus,
    ...(value.pullRequestUrl === undefined ? {} : { pullRequestUrl: value.pullRequestUrl }),
    createdAt,
    ...(value.failureReason === undefined ? {} : { failureReason: value.failureReason }),
  };
}

// ── agent binding

export type AgentBindingShapes = { "pre-schema": AgentBindingPreSchema } & {
  [K in CurrentShapeName<"agent-binding">]: AgentBindingFile;
};

/** The id of every agent binding shape the package reads. */
export type AgentBindingShape = keyof AgentBindingShapes;

export const agentBindingFormat = defineFormat<AgentBindingShapes>({
  id: "agent-binding",
  label: "agent binding",
  preSchema: { schema: AgentBindingPreSchemaSchema, decode: decodeAgentBindingPreSchema },
  releases: [],
  current: {
    name: CURRENT_SHAPES["agent-binding"],
    shape: { schema: AgentBindingFileSchema, decode: decodeAgentBindingFile },
  },
});

/** Reads a phase's `agent-binding.json`. Never throws. */
export const parseAgentBinding: (input: unknown) => ParsedShape<AgentBindingShapes> =
  agentBindingFormat.parse;

/** The latest agent binding: phax's in-memory value, with no `version` and no `$schema`. */
export type LatestAgentBinding = PhaseAgentBinding;

/** Upgrades a parsed agent binding in memory: drops `$schema` or `version`, keeps every other fact. */
export function toLatestAgentBinding(
  value: AgentBindingPreSchema | AgentBindingFile,
): LatestAgentBinding {
  const {
    shortName,
    runId,
    phaseId,
    phaseIndex,
    phaseName,
    provider,
    adapter,
    model,
    effort,
    sessionId,
    sessionHandle,
    worktreePath,
    cwd,
    launchedAt,
    status,
  } = value;
  return {
    shortName,
    runId,
    phaseId,
    phaseIndex,
    phaseName,
    provider,
    adapter,
    model,
    effort,
    sessionId,
    sessionHandle,
    worktreePath,
    cwd,
    launchedAt,
    status,
  };
}

// ── model resolution

export type ModelResolutionShapes = {
  "pre-schema": ModelResolutionPreSchema;
  "0.47.0": ModelResolutionV0_47_0;
} & {
  [K in CurrentShapeName<"model-resolution">]: ModelResolutionFile;
};

/** The id of every model resolution shape the package reads. */
export type ModelResolutionShape = keyof ModelResolutionShapes;

export const modelResolutionFormat = defineFormat<ModelResolutionShapes>({
  id: "model-resolution",
  label: "model resolution",
  preSchema: { schema: ModelResolutionPreSchemaSchema, decode: decodeModelResolutionPreSchema },
  releases: [
    ["0.47.0", { schema: ModelResolutionV0_47_0Schema, decode: decodeModelResolutionV0_47_0 }],
  ],
  current: {
    name: CURRENT_SHAPES["model-resolution"],
    shape: { schema: ModelResolutionFileSchema, decode: decodeModelResolutionFile },
  },
});

/** Reads a phase's `model-resolution.json`. Never throws. */
export const parseModelResolution: (input: unknown) => ParsedShape<ModelResolutionShapes> =
  modelResolutionFormat.parse;

/**
 * The latest model resolution: phax's in-memory value, with no `$schema`. Its
 * `route` is `Unknown` for a resolution phax wrote before 0.45.0, which
 * recorded none.
 */
export type LatestModelResolution = Omit<ModelResolution, "route"> & {
  readonly route: ModelResolution["route"] | Unknown;
};

/**
 * Upgrades a parsed model resolution in memory: drops `$schema` and keeps every
 * other fact. A 0.47.0 resolution's seven families are a subset of the latest
 * ones, so its facts are kept as read. A resolution written before 0.45.0 has
 * no route: its `route` is `Unknown`. Its `normalizedTier` (before 0.6.0), the
 * retired tier scale's tier, has no place in the latest resolution and is left
 * out.
 */
export function toLatestModelResolution(
  value: ModelResolutionPreSchema | ModelResolutionV0_47_0 | ModelResolutionFile,
): LatestModelResolution {
  const { requested, selected, relationship, reason } = value;
  return {
    requested: { model: requested.model, family: requested.family, effort: requested.effort },
    selected: {
      provider: selected.provider,
      family: selected.family,
      ...(selected.thinking === undefined ? {} : { thinking: selected.thinking }),
      concreteModel: selected.concreteModel,
    },
    relationship,
    route: "route" in value ? value.route : UNKNOWN,
    reason,
    ...(value.skippedForSecurity === undefined
      ? {}
      : { skippedForSecurity: value.skippedForSecurity }),
  };
}

// ── global file reconciliation

export type GlobalFileReconciliationShapes = {
  "pre-schema": GlobalFileReconciliationPreSchema;
} & {
  [K in CurrentShapeName<"global-file-reconciliation">]: GlobalFileReconciliationFile;
};

/** The id of every global file reconciliation shape the package reads. */
export type GlobalFileReconciliationShape = keyof GlobalFileReconciliationShapes;

export const globalFileReconciliationFormat = defineFormat<GlobalFileReconciliationShapes>({
  id: "global-file-reconciliation",
  label: "global file reconciliation",
  preSchema: {
    schema: GlobalFileReconciliationPreSchemaSchema,
    decode: decodeGlobalFileReconciliationPreSchema,
  },
  releases: [],
  current: {
    name: CURRENT_SHAPES["global-file-reconciliation"],
    shape: {
      schema: GlobalFileReconciliationFileSchema,
      decode: decodeGlobalFileReconciliationFile,
    },
  },
});

/** Reads a run's `global-file-reconciliation.json`. Never throws. */
export const parseGlobalFileReconciliation: (
  input: unknown,
) => ParsedShape<GlobalFileReconciliationShapes> = globalFileReconciliationFormat.parse;

/** The latest global file reconciliation: phax's in-memory value, with no `$schema`. */
export type LatestGlobalFileReconciliation = GlobalFileReconciliation;

type AnyGlobalFileEntry =
  | GlobalFileReconciliationFile["files"][number]
  | GlobalFileReconciliationPreSchema["files"][number];

/** One entry as the latest shape holds it: one written before review corrections gets `reviewCorrectedInPhases: []`. */
function latestGlobalFileEntry(entry: AnyGlobalFileEntry): GlobalFileEntry {
  const {
    path,
    plannedInPhases,
    touchedInPhases,
    optionalInPhases,
    expectedActions,
    actualActions,
    planned,
    unplanned,
    missing,
    extraTouch,
    attention,
    status,
  } = entry;
  return {
    path,
    plannedInPhases,
    touchedInPhases,
    optionalInPhases,
    expectedActions,
    actualActions,
    planned,
    unplanned,
    missing,
    extraTouch,
    attention,
    reviewCorrectedInPhases:
      "reviewCorrectedInPhases" in entry ? entry.reviewCorrectedInPhases : [],
    status,
  };
}

/**
 * Upgrades a parsed global file reconciliation in memory: drops `$schema`, and
 * gives an entry written before review corrections `reviewCorrectedInPhases: []`,
 * as phax's reader does.
 */
export function toLatestGlobalFileReconciliation(
  value: GlobalFileReconciliationPreSchema | GlobalFileReconciliationFile,
): LatestGlobalFileReconciliation {
  return {
    files: value.files.map(latestGlobalFileEntry),
    unplanned: value.unplanned.map(latestGlobalFileEntry),
    missing: value.missing.map(latestGlobalFileEntry),
    attentionPoints: value.attentionPoints.map(latestGlobalFileEntry),
  };
}

// ── config snapshot

export type ConfigSnapshotShapes = { "pre-schema": ConfigSnapshotPreSchema } & {
  [K in CurrentShapeName<"config-snapshot">]: ConfigSnapshotFile;
};

/** The id of every config snapshot shape the package reads. */
export type ConfigSnapshotShape = keyof ConfigSnapshotShapes;

export const configSnapshotFormat = defineFormat<ConfigSnapshotShapes>({
  id: "config-snapshot",
  label: "config snapshot",
  preSchema: { schema: ConfigSnapshotPreSchemaSchema, decode: decodeConfigSnapshotPreSchema },
  releases: [],
  current: {
    name: CURRENT_SHAPES["config-snapshot"],
    shape: { schema: ConfigSnapshotFileSchema, decode: decodeConfigSnapshotFile },
  },
});

/** Reads a run's `config-snapshot.json`. Never throws. */
export const parseConfigSnapshot: (input: unknown) => ParsedShape<ConfigSnapshotShapes> =
  configSnapshotFormat.parse;

/**
 * The latest config snapshot: phax's in-memory value, with no `version` and no
 * `$schema`. Its layers are any JSON, as read.
 */
export type LatestConfigSnapshot = ConfigSnapshot;

/**
 * Upgrades a parsed config snapshot in memory: drops `$schema` or `version`,
 * keeps every other fact, and the layers as read.
 */
export function toLatestConfigSnapshot(
  value: ConfigSnapshotPreSchema | ConfigSnapshotFile,
): LatestConfigSnapshot {
  const { takenAt, sources, layers, reloads } = value;
  return { takenAt, sources, layers, reloads };
}

// ── security posture

export type SecurityPostureShapes = { "pre-schema": SecurityPosturePreSchema } & {
  [K in CurrentShapeName<"security-posture">]: SecurityPostureFile;
};

/** The id of every security posture shape the package reads. */
export type SecurityPostureShape = keyof SecurityPostureShapes;

export const securityPostureFormat = defineFormat<SecurityPostureShapes>({
  id: "security-posture",
  label: "security posture",
  preSchema: { schema: SecurityPosturePreSchemaSchema, decode: decodeSecurityPosturePreSchema },
  releases: [],
  current: {
    name: CURRENT_SHAPES["security-posture"],
    shape: { schema: SecurityPostureFileSchema, decode: decodeSecurityPostureFile },
  },
});

/** Reads a phase's `security.json`. Never throws. */
export const parseSecurityPosture: (input: unknown) => ParsedShape<SecurityPostureShapes> =
  securityPostureFormat.parse;

type CurrentAgentCommand = SecurityPosture["agentCommands"][number];
type CurrentProtectedPaths = NonNullable<SecurityPosture["protectedPaths"]>;
type CurrentProtectedGlob = CurrentProtectedPaths["globs"][number];

/** A protected glob of the latest posture: its origin is `Unknown` where version 3 kept none. */
type LatestProtectedGlob = {
  readonly glob: CurrentProtectedGlob["glob"];
  readonly origin: CurrentProtectedGlob["origin"] | Unknown;
};

/**
 * The latest security posture: the posture with no `version` and no `$schema`.
 * Each fact an older version did not record is `Unknown`:
 * - `stop` in version 1, before a stop could close;
 * - `protectedPaths` in versions 1 and 2, before protected paths;
 * - each protected glob's `origin` in version 3, which kept the glob alone;
 * - `skillEditGrants` in a version 1 file written before 0.16.0.
 * An agent command's `source` may be `orient`, the grant of `phax orient pull`,
 * which version 1 recorded from 0.7.0 until 0.20.0 removed the command.
 */
export type LatestSecurityPosture = Omit<
  SecurityPosture,
  "agentCommands" | "skillEditGrants" | "protectedPaths" | "stop"
> & {
  readonly agentCommands: ReadonlyArray<
    Omit<CurrentAgentCommand, "source"> & {
      readonly source: CurrentAgentCommand["source"] | "orient";
    }
  >;
  readonly skillEditGrants: SecurityPosture["skillEditGrants"] | Unknown;
  readonly protectedPaths:
    | {
        readonly globs: readonly [LatestProtectedGlob, ...LatestProtectedGlob[]];
        readonly enforcement: CurrentProtectedPaths["enforcement"];
      }
    | null
    | Unknown;
  readonly stop: SecurityPosture["stop"] | Unknown;
};

/** A glob as the latest posture holds it: version 3's bare glob gets an `Unknown` origin. */
function latestProtectedGlob(glob: string | LatestProtectedGlob): LatestProtectedGlob {
  return typeof glob === "string"
    ? { glob, origin: UNKNOWN }
    : { glob: glob.glob, origin: glob.origin };
}

/**
 * Upgrades a parsed security posture in memory: drops `$schema` or `version`,
 * keeps every recorded fact, and gives `Unknown` for each fact an older
 * version did not record (see `LatestSecurityPosture`). It never invents a value.
 */
export function toLatestSecurityPosture(
  value: SecurityPosturePreSchema | SecurityPostureFile,
): LatestSecurityPosture {
  const {
    mode,
    provider,
    sandboxEnabled,
    filesystem,
    network,
    mcp,
    downgraded,
    marks,
    agentCommands,
    providerSkippedForSecurity,
  } = value;
  let protectedPaths: LatestSecurityPosture["protectedPaths"] = UNKNOWN;
  if ("protectedPaths" in value) {
    const recorded = value.protectedPaths;
    if (recorded === null) {
      protectedPaths = null;
    } else {
      const [first, ...rest] = recorded.globs;
      protectedPaths = {
        globs: [latestProtectedGlob(first), ...rest.map(latestProtectedGlob)],
        enforcement: recorded.enforcement,
      };
    }
  }
  return {
    mode,
    provider,
    sandboxEnabled,
    filesystem,
    network,
    mcp,
    downgraded,
    marks,
    agentCommands,
    skillEditGrants: value.skillEditGrants ?? UNKNOWN,
    protectedPaths,
    providerSkippedForSecurity,
    stop: "stop" in value ? value.stop : UNKNOWN,
  };
}

// ── adjust-plan session

export type AdjustPlanSessionShapes = { "pre-schema": AdjustPlanSessionPreSchema } & {
  [K in CurrentShapeName<"adjust-plan-session">]: AdjustPlanSessionFile;
};

/** The id of every adjust-plan session shape the package reads. */
export type AdjustPlanSessionShape = keyof AdjustPlanSessionShapes;

export const adjustPlanSessionFormat = defineFormat<AdjustPlanSessionShapes>({
  id: "adjust-plan-session",
  label: "adjust-plan session",
  preSchema: {
    schema: AdjustPlanSessionPreSchemaSchema,
    decode: decodeAdjustPlanSessionPreSchema,
  },
  releases: [],
  current: {
    name: CURRENT_SHAPES["adjust-plan-session"],
    shape: { schema: AdjustPlanSessionFileSchema, decode: decodeAdjustPlanSessionFile },
  },
});

/** Reads a run's `adjust-plan-sessions/<plan slug>/session.json`. Never throws. */
export const parseAdjustPlanSession: (input: unknown) => ParsedShape<AdjustPlanSessionShapes> =
  adjustPlanSessionFormat.parse;

/** The latest adjust-plan session: phax's in-memory value, with no `version` and no `$schema`. */
export type LatestAdjustPlanSession = AdjustPlanSession;

/** Upgrades a parsed adjust-plan session in memory: drops `$schema` or `version`, keeps every other fact. */
export function toLatestAdjustPlanSession(
  value: AdjustPlanSessionPreSchema | AdjustPlanSessionFile,
): LatestAdjustPlanSession {
  const { planPath, landedRunKey, provider, sessionId, cwd, createdAt, updatedAt } = value;
  return { planPath, landedRunKey, provider, sessionId, cwd, createdAt, updatedAt };
}
