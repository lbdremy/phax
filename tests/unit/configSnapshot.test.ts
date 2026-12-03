// config-snapshot.json: its shape decodes what it encodes, a malformed file is refused with a
// typed error, and a reload keeps and extends the reload record.
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { Effect, Layer, Result, type Schema } from "effect";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  configSnapshotPath,
  readConfigSnapshot,
  reloadConfigSnapshot,
  takeConfigSnapshot,
  writeConfigSnapshot,
} from "../../src/app/configSnapshot.js";
import type { LoadedConfig } from "../../src/app/loadConfig.js";
import { ConfigSnapshotUnreadableError } from "../../src/domain/errors.js";
import { FakeFileSystemImpl } from "../../src/infra/fakes/fs.js";
import { FileSystem } from "../../src/ports/fs.js";
import {
  type ConfigSnapshot,
  decodeConfigSnapshot,
  encodeConfigSnapshot,
} from "../../src/schemas/configSnapshot.js";
import { checkProperty, propertyTimeout } from "../helpers/property/harness.js";

const repoRoot = "/repo";
const runPath = "/state/runs/acme.my-run";

const instant = fc
  .integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2030, 0, 1) })
  .map((ms) => new Date(ms).toISOString());

// Any JSON value a layer file may hold.
const { json } = fc.letrec<{ json: Schema.Json }>((tie) => ({
  json: fc.oneof(
    { depthSize: "small" },
    fc.constant(null),
    fc.boolean(),
    fc.integer(),
    fc.double({ noNaN: true, noDefaultInfinity: true }),
    fc.string({ unit: "grapheme" }),
    fc.array(tie("json"), { maxLength: 4 }),
    fc.dictionary(fc.string(), tie("json"), { maxKeys: 4 }),
  ),
}));

const snapshot: fc.Arbitrary<ConfigSnapshot> = fc.record({
  version: fc.constant(1 as const),
  takenAt: instant,
  sources: fc.record({
    project: fc.constantFrom("phax.json", "packages/app/phax.json"),
    localOverlay: fc.option(fc.constantFrom("phax.local.json", "packages/app/phax.local.json"), {
      nil: null,
    }),
    globalOverlay: fc.option(fc.constant("/home/me/.phax/config.json"), { nil: null }),
  }),
  layers: fc.record({
    project: json,
    localOverlay: json,
    globalOverlay: json,
  }),
  reloads: fc.array(fc.record({ at: instant, changed: fc.boolean() }), { maxLength: 4 }),
});

function loaded(
  project: Schema.Json,
  local: Schema.Json = null,
): Pick<LoadedConfig, "layers" | "files"> {
  return {
    layers: { project, localOverlay: local, globalOverlay: null },
    files: {
      project: join(repoRoot, "phax.json"),
      localOverlay: local === null ? null : join(repoRoot, "phax.local.json"),
      globalOverlay: null,
    },
  };
}

function withFile(text: string | undefined): Layer.Layer<FileSystem> {
  const fake = new FakeFileSystemImpl();
  if (text !== undefined) fake.setFile(configSnapshotPath(runPath), text);
  return Layer.succeed(FileSystem, fake);
}

describe("config-snapshot.json shape", () => {
  it(
    "decodes what it encodes, through the file's JSON text",
    () => {
      checkProperty(snapshot, (value) => {
        const text = JSON.stringify(encodeConfigSnapshot(value));
        // The file's JSON, as a reader parses it (plain objects; -0 written as 0).
        const reread: unknown = JSON.parse(text);
        const decoded = decodeConfigSnapshot(reread);
        return (
          Result.isSuccess(decoded) &&
          isDeepStrictEqual(decoded.success, reread) &&
          JSON.stringify(encodeConfigSnapshot(decoded.success)) === text
        );
      });
    },
    propertyTimeout(),
  );

  it("refuses an unknown version, an extra key and a missing reload record", () => {
    const good = takeConfigSnapshot(loaded({ name: "acme" }), repoRoot, "2026-12-03T10:00:00.000Z");
    expect(Result.isSuccess(decodeConfigSnapshot(encodeConfigSnapshot(good)))).toBe(true);
    expect(Result.isFailure(decodeConfigSnapshot({ ...good, version: 2 }))).toBe(true);
    expect(Result.isFailure(decodeConfigSnapshot({ ...good, extra: true }))).toBe(true);
    const { reloads: _reloads, ...withoutReloads } = good;
    expect(Result.isFailure(decodeConfigSnapshot(withoutReloads))).toBe(true);
    expect(Result.isFailure(decodeConfigSnapshot({ ...good, takenAt: "yesterday" }))).toBe(true);
  });
});

describe("readConfigSnapshot", () => {
  const read = (layer: Layer.Layer<FileSystem>) =>
    Effect.runSync(Effect.result(readConfigSnapshot(runPath).pipe(Effect.provide(layer))));

  it("answers null when the run folder holds no snapshot", () => {
    const result = read(withFile(undefined));
    expect(Result.isSuccess(result) && result.success).toBeNull();
  });

  it("refuses a file that is not JSON with a typed error naming the file", () => {
    const result = read(withFile("{ not json"));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ConfigSnapshotUnreadableError);
      expect(result.failure.path).toBe(configSnapshotPath(runPath));
    }
  });

  it("refuses a file that does not decode with a typed error", () => {
    const result = read(withFile(JSON.stringify({ version: 1, takenAt: "2026-12-03T10:00:00Z" })));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ConfigSnapshotUnreadableError);
      expect(result.failure.message).toContain("config-snapshot.json");
    }
  });

  it("reads back what writeConfigSnapshot wrote", () => {
    const fake = new FakeFileSystemImpl();
    const layer = Layer.succeed(FileSystem, fake);
    const written = takeConfigSnapshot(
      loaded({ name: "acme" }, { agent: { maxFixAttempts: 2 } }),
      repoRoot,
      "2026-12-03T10:00:00.000Z",
    );
    const result = Effect.runSync(
      writeConfigSnapshot(runPath, written).pipe(
        Effect.andThen(readConfigSnapshot(runPath)),
        Effect.provide(layer),
      ),
    );
    expect(result).toEqual(written);
    expect(result?.sources).toEqual({
      project: "phax.json",
      localOverlay: "phax.local.json",
      globalOverlay: null,
    });
  });
});

describe("reloadConfigSnapshot", () => {
  const first = takeConfigSnapshot(
    loaded({ name: "acme", beforeGate: [] }),
    repoRoot,
    "2026-12-03T10:00:00.000Z",
  );

  it("records an unchanged reload when only the key order differs", () => {
    const next = reloadConfigSnapshot(
      first,
      loaded({ beforeGate: [], name: "acme" }),
      repoRoot,
      "2026-12-03T11:00:00.000Z",
    );
    expect(next.reloads).toEqual([{ at: "2026-12-03T11:00:00.000Z", changed: false }]);
    expect(next.takenAt).toBe("2026-12-03T11:00:00.000Z");
  });

  it("records a changed reload, replaces the layers and keeps the earlier reloads", () => {
    const once = reloadConfigSnapshot(
      first,
      loaded({ name: "acme", beforeGate: [] }),
      repoRoot,
      "2026-12-03T11:00:00.000Z",
    );
    const edited = { name: "acme", beforeGate: [], protectedPaths: ["secrets/**"] };
    const twice = reloadConfigSnapshot(once, loaded(edited), repoRoot, "2026-12-03T12:00:00.000Z");
    expect(twice.layers.project).toEqual(edited);
    expect(twice.reloads).toEqual([
      { at: "2026-12-03T11:00:00.000Z", changed: false },
      { at: "2026-12-03T12:00:00.000Z", changed: true },
    ]);
  });

  it("counts a local overlay that appears as a change", () => {
    const next = reloadConfigSnapshot(
      first,
      loaded({ name: "acme", beforeGate: [] }, { agent: { maxFixAttempts: 3 } }),
      repoRoot,
      "2026-12-03T11:00:00.000Z",
    );
    expect(next.reloads.at(-1)?.changed).toBe(true);
    expect(next.sources.localOverlay).toBe("phax.local.json");
  });
});
