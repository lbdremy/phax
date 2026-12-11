// The `adjust-plan-session` document:
// `<run folder>/adjust-plan-sessions/<plan slug>/session.json`, the session
// record `phax adjust-plan` writes beside its prompt, so a later adjustment of
// the same plan resumes the same provider session. Written with `$schema` and
// no `version`; every key is required and any other key is refused. A file
// written before `$schema` is read by the frozen pre-schema module, through
// the bridge (src/schemas/persisted.ts) only.
import { Schema } from "effect";
import { ProviderIdSchema } from "./providerId.js";
import { schemaUrlField } from "./schemaUrl.js";

export const AdjustPlanSessionFileSchema = Schema.Struct({
  $schema: schemaUrlField("adjust-plan-session"),
  planPath: Schema.NonEmptyString,
  landedRunKey: Schema.NonEmptyString,
  provider: ProviderIdSchema,
  sessionId: Schema.NonEmptyString,
  cwd: Schema.NonEmptyString,
  createdAt: Schema.NonEmptyString,
  updatedAt: Schema.NonEmptyString,
});

export type AdjustPlanSessionFile = Schema.Schema.Type<typeof AdjustPlanSessionFileSchema>;

/** The session record in memory: the file without its `$schema`. */
export type AdjustPlanSession = Omit<AdjustPlanSessionFile, "$schema">;

export const decodeAdjustPlanSessionFile = Schema.decodeUnknownResult(AdjustPlanSessionFileSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

export const encodeAdjustPlanSessionFile = Schema.encodeSync(AdjustPlanSessionFileSchema);
