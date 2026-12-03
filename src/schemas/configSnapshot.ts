// config-snapshot.json: the configuration layers `phax run` read from the main checkout, kept in
// the run folder so every `phax resume` resolves the run's configuration from them and never from
// a phax.json. Versioned inline (`version: 1`) like security.json; not a published format of the
// schemas package. The layers are kept as the JSON read, and re-validated on use through the
// rules loadConfig runs, so they are decoded here only as JSON values.
import { Schema } from "effect";
import { TimestampSchema } from "./questions.js";

const LayerSchema = Schema.Json;

const ConfigSnapshotSchema = Schema.Struct({
  version: Schema.Literal(1),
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
    project: LayerSchema,
    localOverlay: Schema.NullOr(LayerSchema),
    globalOverlay: Schema.NullOr(LayerSchema),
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

export type ConfigSnapshot = Schema.Schema.Type<typeof ConfigSnapshotSchema>;

export const decodeConfigSnapshot = Schema.decodeUnknownResult(ConfigSnapshotSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

const encodeSync = Schema.encodeSync(ConfigSnapshotSchema);

/** The snapshot as written to disk. */
export function encodeConfigSnapshot(snapshot: ConfigSnapshot): unknown {
  return encodeSync(snapshot);
}
