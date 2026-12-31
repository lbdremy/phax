import { Effect, Result } from "effect";
import { join } from "node:path";
import { FileSystem, type FsError } from "../ports/fs.js";
import { RegistryCorruptionError } from "../domain/errors.js";
import { runKey } from "../domain/runRef.js";
import { readRegistryFile, readRunStatusFile, withSchemaUrl } from "../schemas/persisted.js";
import { encodeRegistryFile, type Registry, type RegistryEntry } from "../schemas/registry.js";
import type { RunStatus } from "../schemas/status.js";

function registryPath(stateRoot: string): string {
  return join(stateRoot, "registry.json");
}

export function readRegistry(
  stateRoot: string,
): Effect.Effect<Registry, FsError | RegistryCorruptionError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = registryPath(stateRoot);
    const exists = yield* fs.exists(path);
    if (!exists) {
      return { runs: [] };
    }
    const raw = yield* fs.readText(path);
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return yield* Effect.fail(
        new RegistryCorruptionError({
          message: "`registry.json` does not parse as JSON",
          registryPath: path,
        }),
      );
    }
    const decoded = readRegistryFile(path, parsed);
    if (Result.isFailure(decoded)) {
      return yield* Effect.fail(
        new RegistryCorruptionError({
          message: decoded.failure.message,
          registryPath: path,
        }),
      );
    }
    return decoded.success;
  });
}

/** A fix run whose run-status.json names a given run as its root, with the state it records. */
type FixRunOfRoot = {
  readonly entry: RegistryEntry;
  readonly state: RunStatus["state"];
};

/** The run-status.json of a registry entry: under the runs folder, or its archive's once archived. */
function runStatusPathOf(stateRoot: string, entry: RegistryEntry): string {
  const key = runKey(entry.namespace, entry.shortName);
  if (entry.state !== "archived") return join(stateRoot, "runs", key, "run-status.json");
  return join(entry.archivePath ?? join(stateRoot, "archive", key), "runs", "run-status.json");
}

/** The `fix` of a run's run-status.json; null for a run that is no fix run, for an older shape and
 *  for a file that cannot be read. */
function readFixOf(
  path: string,
): Effect.Effect<
  { readonly fix: RunStatus["fix"]; readonly state: RunStatus["state"] } | null,
  never,
  FileSystem
> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const text = yield* fs.readText(path);
    const parsed = yield* Effect.try((): unknown => JSON.parse(text));
    const read = yield* Effect.fromResult(readRunStatusFile(path, parsed));
    return read.kind === "current" ? { fix: read.status.fix, state: read.status.state } : null;
  }).pipe(Effect.orElseSucceed(() => null));
}

/**
 * The fix runs of the run `<namespace>.<rootShortName>`, live or archived, in registry order: the
 * other runs of the namespace whose run-status.json names it as `fix.root`. A chained fix run
 * names the same root, so it is among them. A run-status.json that cannot be read names no root.
 */
export function fixRunsOf(
  stateRoot: string,
  namespace: string,
  rootShortName: string,
): Effect.Effect<readonly FixRunOfRoot[], FsError | RegistryCorruptionError, FileSystem> {
  return Effect.gen(function* () {
    const registry = yield* readRegistry(stateRoot);
    const root = runKey(namespace, rootShortName);
    const found: FixRunOfRoot[] = [];
    for (const entry of registry.runs) {
      if (entry.namespace !== namespace || entry.shortName === rootShortName) continue;
      const read = yield* readFixOf(runStatusPathOf(stateRoot, entry));
      if (read?.fix?.root.qualifiedName === root) found.push({ entry, state: read.state });
    }
    return found;
  });
}

export function upsertRun(
  stateRoot: string,
  entry: RegistryEntry,
): Effect.Effect<void, FsError | RegistryCorruptionError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const registry = yield* readRegistry(stateRoot);
    const idx = registry.runs.findIndex(
      (r) => r.namespace === entry.namespace && r.shortName === entry.shortName,
    );
    const runs =
      idx === -1 ? [...registry.runs, entry] : registry.runs.map((r, i) => (i === idx ? entry : r));
    yield* fs.writeAtomic(
      registryPath(stateRoot),
      JSON.stringify(encodeRegistryFile(withSchemaUrl("registry", { runs })), null, 2),
    );
  });
}

/**
 * Drop one entry and write the registry exactly as `upsertRun` does. Every
 * other entry is written back unchanged (no `updatedAt` bump). No-op when the
 * entry is absent.
 */
export function removeRun(
  stateRoot: string,
  namespace: string,
  shortName: string,
): Effect.Effect<void, FsError | RegistryCorruptionError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const registry = yield* readRegistry(stateRoot);
    const runs = registry.runs.filter(
      (r) => !(r.namespace === namespace && r.shortName === shortName),
    );
    if (runs.length === registry.runs.length) return;
    yield* fs.writeAtomic(
      registryPath(stateRoot),
      JSON.stringify(encodeRegistryFile(withSchemaUrl("registry", { runs })), null, 2),
    );
  });
}

export function setRunStatus(
  stateRoot: string,
  namespace: string,
  shortName: string,
  update: Partial<RegistryEntry>,
): Effect.Effect<void, FsError | RegistryCorruptionError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const registry = yield* readRegistry(stateRoot);
    const idx = registry.runs.findIndex(
      (r) => r.namespace === namespace && r.shortName === shortName,
    );
    if (idx === -1) return;
    const current = registry.runs[idx]!;
    const updated: RegistryEntry = {
      ...current,
      ...update,
      updatedAt: new Date().toISOString(),
    };
    const runs = registry.runs.map((r, i) => (i === idx ? updated : r));
    yield* fs.writeAtomic(
      registryPath(stateRoot),
      JSON.stringify(encodeRegistryFile(withSchemaUrl("registry", { runs })), null, 2),
    );
  });
}
