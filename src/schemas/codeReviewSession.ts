// The `code-review-session` document: `<run folder>/code-review-session.json`,
// the session record `phax review-code` writes beside the review, so a later
// review resumes the same provider session. Written with `$schema` and no
// `version`; every key is required and any other key is refused. A file
// written before `$schema` is read by the frozen pre-schema module, through
// the bridge (src/schemas/persisted.ts) only.
import { Schema } from "effect";
import { ProviderIdSchema } from "./providerId.js";
import { schemaUrlField } from "./schemaUrl.js";

export const CodeReviewSessionFileSchema = Schema.Struct({
  $schema: schemaUrlField("code-review-session"),
  shortName: Schema.NonEmptyString,
  runId: Schema.NonEmptyString,
  provider: ProviderIdSchema,
  sessionId: Schema.NonEmptyString,
  worktreePath: Schema.NonEmptyString,
  createdAt: Schema.NonEmptyString,
  updatedAt: Schema.NonEmptyString,
});

export type CodeReviewSessionFile = Schema.Schema.Type<typeof CodeReviewSessionFileSchema>;

/** The session record in memory: the file without its `$schema`. */
export type CodeReviewSession = Omit<CodeReviewSessionFile, "$schema">;

export const decodeCodeReviewSessionFile = Schema.decodeUnknownResult(CodeReviewSessionFileSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

export const encodeCodeReviewSessionFile = Schema.encodeSync(CodeReviewSessionFileSchema);
