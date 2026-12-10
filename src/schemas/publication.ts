// The `publication` document: `<run folder>/publication.json`, the record
// `phax publish-pr` (and a run's automatic publication) writes of the branch it
// pushed and the pull request it opened or found. Written with `$schema` and no
// `version`; any key it does not name is refused. A file written before
// `$schema` is read by the frozen pre-schema module, through the bridge
// (src/schemas/persisted.ts) only. Its agreement with the domain's
// `PublicationRecord` is checked in tests/type/runFileShapes.ts.
import { Schema } from "effect";
import { schemaUrlField } from "./schemaUrl.js";

const PushStatusSchema = Schema.Union([
  Schema.Literal("not_attempted"),
  Schema.Literal("pushed"),
  Schema.Literal("failed"),
]);

const PrStatusSchema = Schema.Union([
  Schema.Literal("not_attempted"),
  Schema.Literal("created"),
  Schema.Literal("exists"),
  Schema.Literal("failed"),
]);

export const PublicationFileSchema = Schema.Struct({
  $schema: schemaUrlField("publication"),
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

export type PublicationFile = Schema.Schema.Type<typeof PublicationFileSchema>;

/** The publication record in memory: the file without its `$schema`. */
export type Publication = Omit<PublicationFile, "$schema">;

export const decodePublicationFile = Schema.decodeUnknownResult(PublicationFileSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

export const encodePublicationFile = Schema.encodeSync(PublicationFileSchema);
