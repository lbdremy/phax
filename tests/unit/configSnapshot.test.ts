// config-snapshot.json: its shape decodes what it encodes, a malformed file is refused with a
// typed error, and a reload keeps and extends the reload record.
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { Effect, Layer, Result, type Schema } from "effect";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ConfigSnapshotOlderLayersError,
  configSnapshotPath,
  olderSnapshotRefusal,
  readConfigSnapshot,
  reloadConfigSnapshot,
  resolveConfigSnapshot,
  takeConfigSnapshot,
  writeConfigSnapshot,
} from "../../src/app/configSnapshot.js";
import type { LoadedConfig } from "../../src/app/loadConfig.js";
import { ConfigSnapshotUnreadableError, OlderConfigLayersError } from "../../src/domain/errors.js";
import { FakeFileSystemImpl } from "../../src/infra/fakes/fs.js";
import { FileSystem } from "../../src/ports/fs.js";
import { type ConfigSnapshot, encodeConfigSnapshotFile } from "../../src/schemas/configSnapshot.js";
import {
  currentSchemaUrl,
  readConfigSnapshotFile,
  withSchemaUrl,
} from "../../src/schemas/persisted.js";
import { PHAX_RELEASE } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { stampedOverlay } from "../helpers/configLayers.js";
import { checkProperty, propertyTimeout } from "../helpers/property/harness.js";
import { testHome } from "../helpers/testHome.js";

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

/** The snapshot as written: `$schema` first, at the format's current stamp. */
function fileOf(value: ConfigSnapshot): ReturnType<typeof encodeConfigSnapshotFile> {
  return encodeConfigSnapshotFile(withSchemaUrl("config-snapshot", value));
}

const readFile = (input: unknown) => readConfigSnapshotFile(configSnapshotPath(runPath), input);

describe("config-snapshot.json shape", () => {
  it(
    "reads back what it writes, through the file's JSON text, in its current shape",
    () => {
      checkProperty(snapshot, (value) => {
        const text = JSON.stringify(fileOf(value));
        // The file's JSON, as a reader parses it (plain objects; -0 written as 0).
        const reread: unknown = JSON.parse(text);
        const read = readFile(reread);
        if (Result.isFailure(read) || read.success.shape !== "current") return false;
        return (
          isDeepStrictEqual(withSchemaUrl("config-snapshot", read.success.value), reread) &&
          JSON.stringify(fileOf(read.success.value)) === text
        );
      });
    },
    propertyTimeout(),
  );

  it("writes $schema first and no version", () => {
    const good = takeConfigSnapshot(loaded({ name: "acme" }), repoRoot, "2026-12-03T10:00:00.000Z");
    const file = fileOf(good);
    expect(Object.keys(file)).toEqual(["$schema", "takenAt", "sources", "layers", "reloads"]);
    expect(file.$schema).toBe(currentSchemaUrl("config-snapshot"));
  });

  it("refuses a stamped version, an extra key, a missing reload record and a bad instant", () => {
    const good = fileOf(
      takeConfigSnapshot(loaded({ name: "acme" }), repoRoot, "2026-12-03T10:00:00.000Z"),
    );
    expect(Result.isSuccess(readFile(good))).toBe(true);
    expect(Result.isFailure(readFile({ ...good, version: 1 }))).toBe(true);
    expect(Result.isFailure(readFile({ ...good, extra: true }))).toBe(true);
    const { reloads: _reloads, ...withoutReloads } = good;
    expect(Result.isFailure(readFile(withoutReloads))).toBe(true);
    expect(Result.isFailure(readFile({ ...good, takenAt: "yesterday" }))).toBe(true);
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

  it("refuses a snapshot written before $schema, naming the file and its pre-schema shape", () => {
    const { $schema: _schema, ...facts } = fileOf(
      takeConfigSnapshot(loaded({ name: "acme" }), repoRoot, "2026-12-03T10:00:00.000Z"),
    );
    const result = read(withFile(JSON.stringify({ version: 1, ...facts })));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ConfigSnapshotUnreadableError);
      expect(result.failure.path).toBe(configSnapshotPath(runPath));
      expect(result.failure.message).toBe(
        `${configSnapshotPath(runPath)}: a config snapshot written before $schema (pre-schema, version 1) is read only as a record — finish this run with the phax that started it`,
      );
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

// ac-snapshot-older: a snapshot holding a layer in the 0.47 shape is not resolved; the resume
// names the snapshot, each such layer with its source, and `phax resume <run> --reload-config`.
describe("resolveConfigSnapshot on a layer in the 0.47 shape", () => {
  const home = testHome("/home/gardener/.phax");
  const roots = { repoRoot, configRoot: repoRoot };
  const snapshotFile = configSnapshotPath(runPath);
  const stampedProject = {
    $schema: currentSchemaUrl("phax-config"),
    name: "garden",
    beforeGate: [],
    gateProfiles: {},
  };
  const olderProject = { $schema: "./phax.schema.json", version: 1, name: "garden" };

  function snapshotOf(layers: ConfigSnapshot["layers"]): ConfigSnapshot {
    return {
      takenAt: "2026-12-03T10:00:00.000Z",
      sources: {
        project: "phax.json",
        localOverlay: layers.localOverlay === null ? null : "phax.local.json",
        globalOverlay: layers.globalOverlay === null ? null : "/home/gardener/.phax/config.json",
      },
      layers,
      reloads: [],
    };
  }

  function refusal(layers: ConfigSnapshot["layers"]): ConfigSnapshotOlderLayersError {
    const resolved = resolveConfigSnapshot(snapshotOf(layers), roots, home);
    if (
      Result.isSuccess(resolved) ||
      !(resolved.failure instanceof ConfigSnapshotOlderLayersError)
    ) {
      throw new Error("expected the snapshot's older-shape refusal");
    }
    return resolved.failure;
  }

  it("refuses an older project layer, naming the snapshot, the layer, its source and --reload-config", () => {
    const refused = refusal({
      project: olderProject,
      localOverlay: stampedOverlay({}),
      globalOverlay: null,
    });
    expect(refused.layers).toEqual([
      {
        kind: "project",
        source: "phax.json",
        reason: '"version": 1, and $schema "./phax.schema.json" names no published format',
      },
    ]);
    const { message } = olderSnapshotRefusal(refused, snapshotFile, "garden-sync");
    expect(message).toContain(`${snapshotFile}: its project layer, read from phax.json,`);
    expect(message).toContain("phax schema upgrade");
    expect(message).toContain("phax resume garden-sync --yes --reload-config");
  });

  it("names every older layer, overlays without $schema included", () => {
    const refused = refusal({
      project: stampedProject,
      localOverlay: { agent: { maxFixAttempts: 2 } },
      globalOverlay: { agent: { maxFixAttempts: 3 } },
    });
    expect(refused.layers).toEqual([
      { kind: "localOverlay", source: "phax.local.json", reason: "no $schema" },
      {
        kind: "globalOverlay",
        source: "/home/gardener/.phax/config.json",
        reason: "no $schema",
      },
    ]);
    const { message } = olderSnapshotRefusal(refused, snapshotFile, "garden-sync");
    expect(message).toContain("its local overlay layer, read from phax.local.json,");
    expect(message).toContain(
      "its global overlay layer, read from /home/gardener/.phax/config.json,",
    );
  });

  it("refuses a layer stamped newer than this phax with the bridge's error, before the older ones", () => {
    const [major = 0, minor = 0] = PHAX_RELEASE.split(".").map(Number);
    const newer = `${String(major)}.${String(minor + 1)}.0`;
    const resolved = resolveConfigSnapshot(
      snapshotOf({
        project: olderProject,
        localOverlay: { $schema: schemaUrl("phax-user-overlay", newer) },
        globalOverlay: null,
      }),
      roots,
      home,
    );
    if (Result.isSuccess(resolved)) throw new Error("expected a refusal");
    expect(resolved.failure).not.toBeInstanceOf(ConfigSnapshotOlderLayersError);
    expect(resolved.failure).not.toBeInstanceOf(OlderConfigLayersError);
    expect(resolved.failure.message).toContain(join(repoRoot, "phax.local.json"));
    expect(resolved.failure.message).toContain("upgrade phax");
  });
});
