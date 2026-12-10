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
