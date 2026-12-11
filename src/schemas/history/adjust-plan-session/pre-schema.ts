// The frozen pre-schema shape of `adjust-plan-session`: the version 1 session
// record phax wrote from the first `phax adjust-plan` until the release that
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

export const AdjustPlanSessionPreSchemaSchema = Schema.Struct({
  version: Schema.Literal(1),
  planPath: Schema.NonEmptyString,
  landedRunKey: Schema.NonEmptyString,
  provider: ProviderIdSchema,
  sessionId: Schema.NonEmptyString,
  cwd: Schema.NonEmptyString,
  createdAt: Schema.NonEmptyString,
  updatedAt: Schema.NonEmptyString,
});

export type AdjustPlanSessionPreSchema = Schema.Schema.Type<
  typeof AdjustPlanSessionPreSchemaSchema
>;

export const decodeAdjustPlanSessionPreSchema = Schema.decodeUnknownResult(
  AdjustPlanSessionPreSchemaSchema,
  { onExcessProperty: "error", reportInput: true },
);
