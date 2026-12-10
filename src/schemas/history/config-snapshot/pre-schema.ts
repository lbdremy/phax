// The frozen pre-schema shape of `config-snapshot`: the version 1
// config-snapshot.json phax wrote from the first run that kept its
// configuration layers until the release that stamps it with `$schema`. Every
// key is required and any other key is refused, at the top level and in
// `sources`, `layers` and `reloads`; the layers' content is any JSON. Never
// edit this module: packages/schemas/history.lock.json pins its bytes. In
// phax, only src/schemas/persisted.ts may import it. The schemas package
// re-exports its schema and type.
import { Schema } from "effect";

// `Schema.isPattern` whose JSON Schema is the RegExp's source, whatever its
// flags: Effect 4 exports a pattern only for a RegExp with the `u` flag.
function isExportedPattern(regExp: RegExp, annotations?: Schema.Annotations.Filter) {
  return Schema.isPattern(regExp, {
    toJsonSchema: () => ({ pattern: regExp.source }),
    ...annotations,
  });
}

const TimestampSchema = Schema.String.check(
  isExportedPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/),
).pipe(Schema.annotate({ description: "An ISO-8601 UTC timestamp." }));

export const ConfigSnapshotPreSchemaSchema = Schema.Struct({
  version: Schema.Literal(1),
  /** When the layers were read: at run start, or at the last `--reload-config`. */
  takenAt: TimestampSchema,
  /**
   * Where each layer was read: phax.json and phax.local.json relative to the main checkout's
   * root, the global overlay as an absolute path. Null for an overlay that was absent.
   */
  sources: Schema.Struct({
    project: Schema.NonEmptyString,
    localOverlay: Schema.NullOr(Schema.NonEmptyString),
    globalOverlay: Schema.NullOr(Schema.NonEmptyString),
  }),
  /** Each layer's JSON as read; null for an overlay that was absent. */
  layers: Schema.Struct({
    project: Schema.Json,
    localOverlay: Schema.NullOr(Schema.Json),
    globalOverlay: Schema.NullOr(Schema.Json),
  }),
  /** Every `phax resume --reload-config` that replaced the snapshot, oldest first. */
  reloads: Schema.Array(
    Schema.Struct({
      at: TimestampSchema,
      /** Whether the reloaded layers differ from the ones they replaced. */
      changed: Schema.Boolean,
    }),
  ),
});

export type ConfigSnapshotPreSchema = Schema.Schema.Type<typeof ConfigSnapshotPreSchemaSchema>;

export const decodeConfigSnapshotPreSchema = Schema.decodeUnknownResult(
  ConfigSnapshotPreSchemaSchema,
  { onExcessProperty: "error", reportInput: true },
);
