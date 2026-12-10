// The frozen pre-schema shape of `publication`: the version 1 publication
// record phax wrote from the first `phax publish-pr` until the release that
// stamps it with `$schema`. Never edit this module:
// packages/schemas/history.lock.json pins its bytes. In phax, only
// src/schemas/persisted.ts may import it. The schemas package re-exports its
// schema and type.
import { Schema } from "effect";

// The push statuses phax wrote in a publication record without `$schema`.
const PushStatusSchema = Schema.Union([
  Schema.Literal("not_attempted"),
  Schema.Literal("pushed"),
  Schema.Literal("failed"),
]);

// The pull request statuses phax wrote in a publication record without `$schema`.
const PrStatusSchema = Schema.Union([
  Schema.Literal("not_attempted"),
  Schema.Literal("created"),
  Schema.Literal("exists"),
  Schema.Literal("failed"),
]);

export const PublicationPreSchemaSchema = Schema.Struct({
  version: Schema.Literal(1),
  enabled: Schema.Boolean,
  provider: Schema.Literal("github"),
  remote: Schema.NonEmptyString,
  branch: Schema.NonEmptyString,
  baseBranch: Schema.optionalKey(Schema.NonEmptyString),
  pushStatus: PushStatusSchema,
  prStatus: PrStatusSchema,
  pullRequestUrl: Schema.optionalKey(Schema.NonEmptyString),
  createdAt: Schema.NonEmptyString,
  failureReason: Schema.optionalKey(Schema.String),
});

export type PublicationPreSchema = Schema.Schema.Type<typeof PublicationPreSchemaSchema>;

// Extra keys are ignored, as phax's reader before `$schema` ignored them.
export const decodePublicationPreSchema = Schema.decodeUnknownResult(PublicationPreSchemaSchema, {
  reportInput: true,
});
