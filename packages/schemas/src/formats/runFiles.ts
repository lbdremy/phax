// The run-folder files phax wrote before `$schema` and stamps since the
// stamped-run-files spec: of its seven files, those registered so far. Each
// pre-schema shape is phax's frozen module under src/schemas/history/, read by
// every file written without `$schema`; each current shape, named by
// `CURRENT_SHAPES` (`next` until a release renames it), is phax's own file
// schema and decoder, and refuses a key it does not name, `version` included.
// No release has written `$schema` for them yet, so each has no released shape.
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
import { CURRENT_SHAPES } from "../generated/index.js";
import type { ParsedShape } from "../parsed.js";
import { defineFormat, type CurrentShapeName } from "../shapes.js";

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
