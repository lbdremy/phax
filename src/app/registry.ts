import { Effect, Result } from "effect";
import { join } from "node:path";
import { FileSystem, type FsError } from "../ports/fs.js";
import { RegistryCorruptionError } from "../domain/errors.js";
import { readRegistryFile, withSchemaUrl } from "../schemas/persisted.js";
import { encodeRegistryFile, type Registry, type RegistryEntry } from "../schemas/registry.js";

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
