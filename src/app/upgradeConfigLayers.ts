// `phax schema upgrade`'s use case: stamp the configuration layers still in the 0.47 shape, and a
// phax.json stamped at an older release. It reads phax.json, the phax.local.json beside it and the
// phax home's config.json (only config.json outside a project) without loading the configuration,
// classifies each through its bridge reader, and refuses before writing anything when one is
// unreadable, newer or another format. Each layer to stamp is then rewritten through
// stampLayerText: `$schema` names its format's current stamp, `version` is gone, and every other
// byte is kept. Every new text is staged beside its layer
// before any layer is replaced, so a failed write leaves every layer as it was; a failed
// replacement names the layers already rewritten and those not.
import { dirname, join } from "node:path";
import { Data, Effect, Predicate, Result } from "effect";
import { stampLayerText } from "../domain/config/stampLayerText.js";
import { phaxHomeFile } from "../domain/phaxHome.js";
import { FileSystem } from "../ports/fs.js";
import {
  classifyConfigLayerStamp,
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

/** Writing the stamped layers failed: `file` is the layer whose write failed, `rewritten` the
 *  layers already replaced by their stamped text and `notRewritten` those left as they were.
 *  `message` starts with the file and lists both. */
class ConfigLayerWriteFailedError extends Data.TaggedError("ConfigLayerWriteFailedError")<{
  readonly message: string;
  readonly file: string;
  readonly rewritten: readonly string[];
  readonly notRewritten: readonly string[];
}> {}

/** Layer paths as a write failure lists them: comma-separated, or `none`. */
function listed(paths: readonly string[]): string {
  return paths.length === 0 ? "none" : paths.join(", ");
}

function writeFailed(
  file: string,
  cause: string,
  rewritten: readonly string[],
  notRewritten: readonly string[],
): ConfigLayerWriteFailedError {
  return new ConfigLayerWriteFailedError({
    file,
    rewritten,
    notRewritten,
    message: [
      `${file}: cannot be written (${cause})`,
      `  Rewritten: ${listed(rewritten)}`,
      `  Not rewritten: ${listed(notRewritten)}`,
    ].join("\n"),
  });
}

/** The sibling a layer's stamped text is staged in before it replaces the layer. */
function stagedPath(path: string): string {
  return `${path}.phax-upgrade.tmp`;
}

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

/** Whether a layer is a phax.json stamped at an older release. */
function stampedOlder(format: ConfigLayerFormat, path: string, parsed: unknown): boolean {
  if (format !== "phax-config" || !Predicate.isObject(parsed)) return false;
  const stamp = classifyConfigLayerStamp(format, path, parsed);
  return Result.isSuccess(stamp) && stamp.success === "older";
}

/**
 * The new text of a phax.json stamped at an older release (0.48.0 or 0.51.0 shape), read at the
 * current stamp: the frozen shape refuses a key only a later one takes (`do` below 0.51.0,
 * `finishes` under either), which the restamp is there to allow.
 */
function restampOlder(
  path: string,
  text: string,
): Result.Result<PendingStamp, ConfigLayerUpgradeRefusedError> {
  const stamped = stampLayerText(text, currentSchemaUrl("phax-config"));
  if (Result.isFailure(stamped)) {
    return Result.fail(refused(path, `${path}: ${stamped.failure.message}`));
  }
  const parsed = parsedJson(path, stamped.success);
  if (Result.isFailure(parsed)) return Result.fail(parsed.failure);
  const read = readPhaxConfigFile(path, parsed.success);
  if (Result.isFailure(read)) return Result.fail(refused(path, read.failure.message));
  return Result.succeed({ path, format: "phax-config", text: stamped.success });
}

/**
 * The new text of `layer` when it is in the 0.47 shape or a phax.json stamped at an older release,
 * null when it is current, or its refusal.
 */
function stampOf(
  layer: UpgradedLayer,
  text: string,
): Result.Result<PendingStamp | null, ConfigLayerUpgradeRefusedError> {
  const { path, format } = layer;
  const parsed = parsedJson(path, text);
  if (Result.isFailure(parsed)) return Result.fail(parsed.failure);
  if (stampedOlder(format, path, parsed.success)) return restampOlder(path, text);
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
 * nothing is written. Each layer in the 0.47 shape then has its stamped text staged beside it, and
 * only once every one is staged are they renamed over their layers. A failure to stage or replace
 * fails with a `ConfigLayerWriteFailedError` naming the layers rewritten and not rewritten (none
 * rewritten when staging failed), and removes the staged files left. Loads no configuration and
 * needs no phax.json: outside a project the home's config.json is the only layer.
 */
export function upgradeConfigLayers(input: {
  readonly cwd: string;
  readonly home: UsableHome;
}): Effect.Effect<
  UpgradeConfigLayersResult,
  ConfigLayerUpgradeRefusedError | ConfigLayerWriteFailedError,
  FileSystem
> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const pending: PendingStamp[] = [];
    for (const layer of layerPaths(input.cwd, input.home)) {
      const present = yield* fs
        .exists(layer.path)
        .pipe(
          Effect.mapError((error) =>
            refused(layer.path, `${layer.path}: cannot be read (${error.message})`),
          ),
        );
      if (!present) continue;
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
    const paths = pending.map(({ path }) => path);
    // Best effort: a staged file left behind is only a stray sibling, never a layer.
    const removeStaged = (from: number) =>
      Effect.forEach(paths.slice(from), (path) => fs.remove(stagedPath(path)).pipe(Effect.ignore));
    for (const stamp of pending) {
      const staged = yield* Effect.result(fs.writeAtomic(stagedPath(stamp.path), stamp.text));
      if (Result.isFailure(staged)) {
        yield* removeStaged(0);
        return yield* Effect.fail(writeFailed(stamp.path, staged.failure.message, [], paths));
      }
    }
    for (const [index, stamp] of pending.entries()) {
      const replaced = yield* Effect.result(fs.rename(stagedPath(stamp.path), stamp.path));
      if (Result.isFailure(replaced)) {
        yield* removeStaged(index);
        return yield* Effect.fail(
          writeFailed(
            stamp.path,
            replaced.failure.message,
            paths.slice(0, index),
            paths.slice(index),
          ),
        );
      }
    }
    return {
      kind: pending.length > 0 ? "upgraded" : "current",
      files: pending.map(({ path, format }) => ({ path, format })),
    };
  });
}
