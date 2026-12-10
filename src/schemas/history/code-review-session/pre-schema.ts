// The frozen pre-schema shape of `code-review-session`: the version 1 session
// record phax wrote from the first `phax review-code` until the release that
// stamps it with `$schema`. Never edit this module:
// packages/schemas/history.lock.json pins its bytes. In phax, only
// src/schemas/persisted.ts may import it. The schemas package re-exports its
// schema and type.
import { Schema } from "effect";

// The provider ids phax wrote in a session record without `$schema`.
const ProviderIdSchema = Schema.Union([
  Schema.Literal("claude-code"),
  Schema.Literal("codex-cli"),
  Schema.Literal("mistral-vibe"),
]);

export const CodeReviewSessionPreSchemaSchema = Schema.Struct({
  version: Schema.Literal(1),
  shortName: Schema.NonEmptyString,
  runId: Schema.NonEmptyString,
  provider: ProviderIdSchema,
  sessionId: Schema.NonEmptyString,
  worktreePath: Schema.NonEmptyString,
  createdAt: Schema.NonEmptyString,
  updatedAt: Schema.NonEmptyString,
});

export type CodeReviewSessionPreSchema = Schema.Schema.Type<
  typeof CodeReviewSessionPreSchemaSchema
>;

export const decodeCodeReviewSessionPreSchema = Schema.decodeUnknownResult(
  CodeReviewSessionPreSchemaSchema,
  { onExcessProperty: "error", reportInput: true },
);
