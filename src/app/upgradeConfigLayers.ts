// `phax schema upgrade`'s use case: stamp the configuration layers still in the 0.47 shape. It
// reads phax.json, the phax.local.json beside it and the phax home's config.json (only config.json
// outside a project) without loading the configuration, classifies each through its bridge reader,
// and refuses before writing anything when one is unreadable, newer or another format. Each layer
// in the 0.47 shape is then rewritten through stampLayerText: `$schema` names its format's current
// stamp, `version` is gone, and every other byte is kept.
import { dirname, join } from "node:path";
import { Data, Effect, Result } from "effect";
import { stampLayerText } from "../domain/config/stampLayerText.js";
import { phaxHomeFile } from "../domain/phaxHome.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import {
  currentSchemaUrl,
  readPhaxConfigFile,
  readPhaxUserOverlayFile,
} from "../schemas/persisted.js";
import { locatePhaxConfig } from "./loadConfig.js";
import type { UsableHome } from "./phaxHome.js";

/** The two configuration layer formats. */
type ConfigLayerFormat = "phax-config" | "phax-user-overlay";

/** One layer the upgrade rewrote: its absolute path and its format. */
interface UpgradedLayer {
  readonly path: string;
  readonly format: ConfigLayerFormat;
}

/** What the upgrade did: `upgraded` with the layers it rewrote, or `current` with none. */
interface UpgradeConfigLayersResult {
  readonly kind: "upgraded" | "current";
  readonly files: readonly UpgradedLayer[];
}

/** A layer the upgrade cannot stamp: unreadable, newer than this phax, or another format. Nothing
 *  was written. `message` starts with the file. */
class ConfigLayerUpgradeRefusedError extends Data.TaggedError("ConfigLayerUpgradeRefusedError")<{
  readonly message: string;
  readonly file: string;
}> {}

/** One layer to stamp: its path, its format and its new text. */
interface PendingStamp extends UpgradedLayer {
  readonly text: string;
}

/** The layers the upgrade reads from `cwd` and `home`, strongest first; present or not. */
function layerPaths(cwd: string, home: UsableHome): readonly UpgradedLayer[] {
  const global: UpgradedLayer = {
    path: phaxHomeFile(home, "config.json"),
    format: "phax-user-overlay",
  };
  const configPath = locatePhaxConfig(cwd);
  if (configPath === undefined) return [global];
  return [
    { path: configPath, format: "phax-config" },
    { path: join(dirname(configPath), "phax.local.json"), format: "phax-user-overlay" },
    global,
  ];
}

function refused(file: string, message: string): ConfigLayerUpgradeRefusedError {
  return new ConfigLayerUpgradeRefusedError({ file, message });
}

function parsedJson(
  file: string,
  text: string,
): Result.Result<unknown, ConfigLayerUpgradeRefusedError> {
  try {
    return Result.succeed(JSON.parse(text));
  } catch (error) {
    return Result.fail(refused(file, `${file}: not valid JSON (${String(error)})`));
  }
}

/** The new text of `layer` when it is in the 0.47 shape, null when it is current, or its refusal. */
function stampOf(
  layer: UpgradedLayer,
  text: string,
): Result.Result<PendingStamp | null, ConfigLayerUpgradeRefusedError> {
  const { path, format } = layer;
  const parsed = parsedJson(path, text);
  if (Result.isFailure(parsed)) return Result.fail(parsed.failure);
  const read =
    format === "phax-config"
      ? Result.map(readPhaxConfigFile(path, parsed.success), (value) => value.shape)
      : Result.map(readPhaxUserOverlayFile(path, parsed.success), (value) => value.shape);
  if (Result.isFailure(read)) return Result.fail(refused(path, read.failure.message));
  if (read.success === "current") return Result.succeed(null);
  const stamped = stampLayerText(text, currentSchemaUrl(format));
  if (Result.isFailure(stamped)) {
    return Result.fail(refused(path, `${path}: ${stamped.failure.message}`));
  }
  return Result.succeed({ path, format, text: stamped.success });
}

/**
 * Stamps the configuration layers of `cwd`'s project and of `home` still in the 0.47 shape. Every
 * present layer is read and classified before any is written: one unreadable, stamped newer than
 * this phax or naming another format fails with a `ConfigLayerUpgradeRefusedError` naming it, and
 * nothing is written. Each layer in the 0.47 shape is then rewritten atomically. Loads no
 * configuration and needs no phax.json: outside a project the home's config.json is the only
 * layer.
 */
export function upgradeConfigLayers(input: {
  readonly cwd: string;
  readonly home: UsableHome;
}): Effect.Effect<UpgradeConfigLayersResult, ConfigLayerUpgradeRefusedError | FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const pending: PendingStamp[] = [];
    for (const layer of layerPaths(input.cwd, input.home)) {
      if (!(yield* fs.exists(layer.path))) continue;
      const text = yield* fs
        .readText(layer.path)
        .pipe(
          Effect.mapError((error) =>
            refused(layer.path, `${layer.path}: cannot be read (${error.message})`),
          ),
        );
      const stamp = stampOf(layer, text);
      if (Result.isFailure(stamp)) return yield* Effect.fail(stamp.failure);
      if (stamp.success !== null) pending.push(stamp.success);
    }
    for (const stamp of pending) yield* fs.writeAtomic(stamp.path, stamp.text);
    return {
      kind: pending.length > 0 ? "upgraded" : "current",
      files: pending.map(({ path, format }) => ({ path, format })),
    };
  });
}
