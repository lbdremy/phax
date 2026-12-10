// The `config-snapshot` document: `<run folder>/config-snapshot.json`, the
// configuration layers `phax run` read from the main checkout, kept in the run
// folder so every `phax resume` resolves the run's configuration from them and
// never from a phax.json. A published format of the schemas package, written
// with `$schema` and no `version`; every key is required and any other key is
// refused, at the top level and in `sources`, `layers` and `reloads`. The
// layers' content stays any JSON until the stamped-phax-json spec stamps
// phax.json: it is re-validated on use through the rules loadConfig runs. A
// file written before `$schema` is read by the frozen pre-schema module,
// through the bridge (src/schemas/persisted.ts) only.
import { Schema } from "effect";
import { TimestampSchema } from "./questions.js";
import { schemaUrlField } from "./schemaUrl.js";

export const ConfigSnapshotFileSchema = Schema.Struct({
  $schema: schemaUrlField("config-snapshot"),
  /** When the layers were read: at run start, or at the last `--reload-config`. */
  takenAt: TimestampSchema,
  /**
   * Where each layer was read: phax.json and phax.local.json relative to the main checkout's
   * root, the global overlay as an absolute path (it lives in the phax home). Null for an overlay
   * that was absent.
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

export type ConfigSnapshotFile = Schema.Schema.Type<typeof ConfigSnapshotFileSchema>;

/** The snapshot in memory: the file without its `$schema`. */
export type ConfigSnapshot = Omit<ConfigSnapshotFile, "$schema">;

export const decodeConfigSnapshotFile = Schema.decodeUnknownResult(ConfigSnapshotFileSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

export const encodeConfigSnapshotFile = Schema.encodeSync(ConfigSnapshotFileSchema);
