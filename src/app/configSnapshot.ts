/**
 * The run's configuration snapshot, `<run folder>/config-snapshot.json`: the layers `phax run`
 * read from the main checkout, written once the run folder exists and read back by every
 * `phax resume`, which resolves the run's configuration from it without reading any config file.
 * `phax resume --reload-config` replaces it and appends to its `reloads`.
 *
 * Reads and writes through the FileSystem port only.
 */
import { join, relative, sep } from "node:path";
import { Data, Effect, Result, type Schema } from "effect";
import { ConfigSnapshotUnreadableError, helpWith } from "../domain/errors.js";
import { UPGRADE_CONFIG_STEP } from "../domain/nextSteps/configSteps.js";
import { commandLine } from "../domain/nextSteps/render.js";
import { phaxStep } from "../domain/nextSteps/step.js";
import type { NextStep } from "../schemas/nextStep.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { type ConfigSnapshot, encodeConfigSnapshotFile } from "../schemas/configSnapshot.js";
import { currentShapeOnly, readConfigSnapshotFile, withSchemaUrl } from "../schemas/persisted.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";
import {
  type ConfigLayerKind,
  type ConfigLayers,
  type ConfigRoots,
  type LoadConfigError,
  type LoadedConfig,
  layersAt,
  olderConfigLayers,
  resolveConfigLayers,
} from "./loadConfig.js";
import type { UsableHome } from "./phaxHome.js";

const CONFIG_SNAPSHOT_FILE = "config-snapshot.json";

/** What a snapshot keeps of a loaded configuration: its layers and the files they were read from. */
type ReadLayers = Pick<LoadedConfig, "layers" | "files">;

/** Where a run folder keeps its configuration snapshot. */
export function configSnapshotPath(runPath: string): string {
  return join(runPath, CONFIG_SNAPSHOT_FILE);
}

// `path` relative to `root`, in POSIX form.
function repoRelative(root: string, path: string): string {
  return relative(root, path).split(sep).join("/");
}

/**
 * A first snapshot of a loaded configuration, taken at `takenAt`, with no reload. phax.json and
 * phax.local.json are named relative to `configRoot` (the main checkout they were read in), the
 * global overlay by its absolute path.
 */
export function takeConfigSnapshot(
  loaded: ReadLayers,
  configRoot: string,
  takenAt: string,
): ConfigSnapshot {
  return {
    takenAt,
    sources: {
      project: repoRelative(configRoot, loaded.files.project),
      localOverlay:
        loaded.files.localOverlay === null
          ? null
          : repoRelative(configRoot, loaded.files.localOverlay),
      globalOverlay: loaded.files.globalOverlay,
    },
    layers: loaded.layers,
    reloads: [],
  };
}

// A JSON value with every object's keys sorted, so two layers that differ only in key order
// compare equal.
function canonical(value: Schema.Json): Schema.Json {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => [key, canonical(entry)]),
  );
}

function canonicalLayers(layers: ConfigLayers): string {
  return JSON.stringify({
    project: canonical(layers.project),
    localOverlay: canonical(layers.localOverlay),
    globalOverlay: canonical(layers.globalOverlay),
  });
}

/**
 * The snapshot a reload writes in place of `previous`: the reloaded layers, taken at `at`, with
 * `previous`'s reloads kept and `{ at, changed }` appended. `changed` compares the canonical JSON
 * of the three layers (key order aside).
 */
export function reloadConfigSnapshot(
  previous: ConfigSnapshot,
  loaded: ReadLayers,
  configRoot: string,
  at: string,
): ConfigSnapshot {
  const changed = canonicalLayers(previous.layers) !== canonicalLayers(loaded.layers);
  return {
    ...takeConfigSnapshot(loaded, configRoot, at),
    reloads: [...previous.reloads, { at, changed }],
  };
}

/** Writes the snapshot to `<runPath>/config-snapshot.json`, `$schema` first, replacing any. */
export function writeConfigSnapshot(
  runPath: string,
  snapshot: ConfigSnapshot,
): Effect.Effect<void, FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const file = encodeConfigSnapshotFile(withSchemaUrl("config-snapshot", snapshot));
    yield* fs.writeAtomic(configSnapshotPath(runPath), `${JSON.stringify(file, null, 2)}\n`);
  });
}

/**
 * The run folder's snapshot, in its current shape; null when the run has none (a run started
 * before config-snapshot.json existed). It is read through the bridge and only in its current
 * shape: a snapshot written before `$schema` is refused by name (`currentShapeOnly`), never
 * lifted. A file that does not read, parse or decode, or is stamped by a newer phax, is refused
 * with the bridge's message. Writes nothing.
 */
export function readConfigSnapshot(
  runPath: string,
): Effect.Effect<ConfigSnapshot | null, ConfigSnapshotUnreadableError, FileSystem> {
  const path = configSnapshotPath(runPath);
  const unreadable = (cause: unknown) =>
    new ConfigSnapshotUnreadableError({
      path,
      message: `\`${CONFIG_SNAPSHOT_FILE}\` cannot be read: ${cause instanceof Error ? cause.message : String(cause)}`,
    });
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const present = yield* fs.exists(path).pipe(Effect.mapError(unreadable));
    if (!present) return null;
    const text = yield* fs.readText(path).pipe(Effect.mapError(unreadable));
    const raw = yield* Effect.try({ try: (): unknown => JSON.parse(text), catch: unreadable });
    const read = Result.flatMap(readConfigSnapshotFile(path, raw), (snapshot) =>
      currentShapeOnly(snapshot, {
        file: path,
        format: "config-snapshot",
        label: "config snapshot",
      }),
    );
    if (Result.isFailure(read)) {
      return yield* Effect.fail(
        new ConfigSnapshotUnreadableError({ path, message: read.failure.message }),
      );
    }
    return read.success;
  });
}

/** A snapshot layer read in the 0.47 shape: which layer, the source it was read from, and why. */
interface OlderSnapshotLayer {
  readonly kind: ConfigLayerKind;
  readonly source: string;
  readonly reason: string;
}

/**
 * A snapshot holding layers in the 0.47 shape, which `phax resume` does not resolve: the run
 * goes on only from layers reloaded from the main checkout once they are upgraded.
 */
export class ConfigSnapshotOlderLayersError extends Data.TaggedError(
  "ConfigSnapshotOlderLayersError",
)<{
  readonly layers: readonly [OlderSnapshotLayer, ...OlderSnapshotLayer[]];
}> {}

const LAYER_NAMES: Readonly<Record<ConfigLayerKind, string>> = {
  project: "project",
  localOverlay: "local overlay",
  globalOverlay: "global overlay",
};

/**
 * The snapshot refusal, for the snapshot at `snapshotPath` of the run `runRef` names: one line per
 * older layer, then the commands that upgrade the layers and reload them, which are its steps.
 */
export function olderSnapshotRefusal(
  error: ConfigSnapshotOlderLayersError,
  snapshotPath: string,
  runRef: string,
): {
  readonly message: string;
  readonly problemText: string;
  readonly steps: ReadonlyArray<NextStep>;
} {
  const problem = [
    "the run's config snapshot holds configuration written for phax 0.47 or earlier",
    ...error.layers.map(
      ({ kind, source, reason }) =>
        `  ${snapshotPath}: its ${LAYER_NAMES[kind]} layer, read from ${source}, is in the 0.47 shape (${reason})`,
    ),
  ];
  // A printed resume carries --yes, as every confirming command phax prints does.
  const resume = phaxStep(
    ["resume", runRef, "--yes", "--reload-config"],
    "Then resume the run on the upgraded layers.",
    "none",
  );
  return {
    message: [
      ...problem,
      helpWith("run ", UPGRADE_CONFIG_STEP, `, commit, then \`${commandLine(resume.argv)}\``),
    ].join("\n"),
    problemText: problem.join("\n"),
    steps: [UPGRADE_CONFIG_STEP, resume],
  };
}

/**
 * The configuration a snapshot resolves to, through every refusal and resolution loadConfig
 * runs, reading no configuration file: phax.json is placed at its recorded path under
 * `roots.configRoot` (the main checkout), and the configuration acts on `roots.repoRoot`. Each
 * layer is first classified as loadConfig classifies it (`olderConfigLayers`): a layer in the
 * 0.47 shape refuses the snapshot (`ConfigSnapshotOlderLayersError`, naming each such layer and
 * its source), and a stamp the bridge refuses is refused as a phax.json would be. Then a snapshot
 * whose layers this phax refuses is refused as a phax.json would be.
 */
export function resolveConfigSnapshot(
  snapshot: ConfigSnapshot,
  roots: ConfigRoots,
  home: UsableHome,
): Result.Result<ResolvedConfig, LoadConfigError | ConfigSnapshotOlderLayersError> {
  const configPath = join(roots.configRoot, snapshot.sources.project);
  const older = olderConfigLayers(layersAt(snapshot.layers, configPath, home));
  if (Result.isFailure(older)) return Result.fail(older.failure);
  const [first, ...rest] = older.success.map(({ kind, reason }) => ({
    kind,
    source: snapshot.sources[kind] ?? "",
    reason,
  }));
  if (first !== undefined) {
    return Result.fail(new ConfigSnapshotOlderLayersError({ layers: [first, ...rest] }));
  }
  return resolveConfigLayers(snapshot.layers, configPath, roots, home);
}
