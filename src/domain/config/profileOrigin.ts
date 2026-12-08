/**
 * Where a configuration's `security.profile` is set: the highest layer that sets it, in the order
 * mergeConfigLayers reads them (phax.local.json over the global overlay over phax.json), or none
 * when no layer does and the default applies. Pure: it reads a configuration snapshot's layers
 * (the JSON each file held) and the names it keeps for them.
 */
import type { Schema } from "effect";
import type { ConfigSnapshot } from "../../schemas/configSnapshot.js";
import type { SecurityMode } from "../security/types.js";

/** The profile a configuration's layers give, and the file it is set in (null: the default). */
export interface ProfileOrigin {
  readonly profile: SecurityMode;
  /** The file the profile is set in, as the snapshot names it; null when no layer sets it. */
  readonly file: string | null;
}

const MODES: ReadonlyArray<SecurityMode> = ["secure", "unsafe", "isolated"];

function isRecord(value: unknown): value is { readonly [key: string]: unknown } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The `security.profile` a layer sets, or undefined when it sets none. */
function profileOfLayer(layer: Schema.Json | null): SecurityMode | undefined {
  if (!isRecord(layer)) return undefined;
  const security = layer["security"];
  if (!isRecord(security)) return undefined;
  const profile = security["profile"];
  return MODES.find((mode) => mode === profile);
}

/**
 * The profile `snapshot`'s layers give and the file that sets it: phax.local.json, then the global
 * overlay, then phax.json; `defaultProfile` with no file when none sets it.
 */
export function profileOrigin(
  snapshot: Pick<ConfigSnapshot, "sources" | "layers">,
  defaultProfile: SecurityMode,
): ProfileOrigin {
  const { sources, layers } = snapshot;
  const ordered: ReadonlyArray<readonly [Schema.Json | null, string | null]> = [
    [layers.localOverlay, sources.localOverlay],
    [layers.globalOverlay, sources.globalOverlay],
    [layers.project, sources.project],
  ];
  for (const [layer, file] of ordered) {
    const profile = profileOfLayer(layer);
    if (profile !== undefined && file !== null) return { profile, file };
  }
  return { profile: defaultProfile, file: null };
}
