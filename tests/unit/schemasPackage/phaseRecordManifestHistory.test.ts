import { describe, expect, it } from "vitest";
import { CURRENT_SHAPES, PACKAGE_VERSION } from "../../../packages/schemas/src/generated/index.js";
import {
  parsePhaseRecordManifest,
  toLatestPhaseRecordManifest,
  type PhaseRecordManifest,
} from "../../../packages/schemas/src/index.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";
import {
  preSchemaDocuments,
  preSchemaUnsupported,
  validDocuments,
  versionOnePhaseRecordManifest,
  withKey,
  withOracleRole,
  withoutKey,
} from "./documents.js";

const preSchema = preSchemaDocuments["phase-record-manifest"];
const written = validDocuments["phase-record-manifest"];
const CURRENT = CURRENT_SHAPES["phase-record-manifest"];

describe("parsePhaseRecordManifest across shapes (ac-history-read)", () => {
  it("reads a version-2 manifest without $schema as shape pre-schema", () => {
    const result = parsePhaseRecordManifest(preSchema);
    expect(result).toEqual({ ok: true, shape: "pre-schema", value: preSchema });
  });

  it("reads a manifest phax writes, with $schema first, as its current shape", () => {
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written).not.toHaveProperty("version");
    const result = parsePhaseRecordManifest(written);
    expect(result).toEqual({ ok: true, shape: CURRENT, value: written });
    if (result.ok && result.shape === CURRENT) {
      const value: PhaseRecordManifest = result.value;
      expect(value.verifiedSurfaces.length).toBeGreaterThan(0);
    }
  });

  it("fails a version-1 manifest as older than the first supported release, without throwing", () => {
    expect(() => parsePhaseRecordManifest(versionOnePhaseRecordManifest)).not.toThrow();
    const result = parsePhaseRecordManifest(versionOnePhaseRecordManifest);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message.startsWith(preSchemaUnsupported("phase record manifest"))).toBe(
      true,
    );
  });

  it("fails a manifest written by a newer phax, naming the release, without throwing", () => {
    // Derived from the package version, so a release bump never breaks this test.
    const release = `${Number(PACKAGE_VERSION.split(".")[0]) + 1}.0.0`;
    const newer = withKey(written, "$schema", schemaUrl("phase-record-manifest", release));
    expect(() => parsePhaseRecordManifest(newer)).not.toThrow();
    expect(parsePhaseRecordManifest(newer)).toEqual({
      ok: false,
      error: {
        path: "$schema",
        message: `phase-record-manifest ${release} is newer than @lbdremy/phax-schemas ${PACKAGE_VERSION} — upgrade the package`,
      },
    });
  });
});

describe("toLatestPhaseRecordManifest (ac-to-latest)", () => {
  it("keeps every field of a pre-schema manifest except version", () => {
    const result = parsePhaseRecordManifest(preSchema);
    if (!result.ok) throw new Error("expected a pre-schema manifest");
    const latest = toLatestPhaseRecordManifest(result.value);
    // Older than the role, `mode`, `stop`, `userConfig`, `gateProfile` and `finish`: lifted with
    // the only values true of it, the gate profile and the finish not recorded.
    expect(latest).toEqual({
      ...withoutKey(preSchema, "version"),
      userConfig: "loaded",
      gateProfile: null,
      finish: null,
      acceptance: null,
      mode: "headless",
      stop: null,
    });
    expect(latest).not.toHaveProperty("version");
  });

  it("lifts a manifest stamped 0.17.0 to acceptance null, mode headless, stop null and userConfig loaded, and keeps its surfaces", () => {
    const stamped = withKey(
      withoutKey(
        withoutKey(
          withoutKey(
            withoutKey(withoutKey(withoutKey(written, "acceptance"), "mode"), "stop"),
            "userConfig",
          ),
          "gateProfile",
        ),
        "finish",
      ),
      "$schema",
      schemaUrl("phase-record-manifest", "0.17.0"),
    );
    const result = parsePhaseRecordManifest(stamped);
    if (!result.ok) throw new Error("expected a 0.17.0 manifest");
    expect(result.shape).toBe("0.17.0");
    const latest = toLatestPhaseRecordManifest(result.value);
    expect(latest).toEqual({
      ...withoutKey(stamped, "$schema"),
      userConfig: "loaded",
      gateProfile: null,
      finish: null,
      acceptance: null,
      mode: "headless",
      stop: null,
    });
  });

  const unfinished = withoutKey(written, "finish");
  const unprofiled = withoutKey(unfinished, "gateProfile");
  it.each([
    ["0.26.0", withOracleRole(withoutKey(unprofiled, "userConfig"))],
    ["0.30.0", withOracleRole(withoutKey(unprofiled, "userConfig"))],
    ["0.33.0", withoutKey(unprofiled, "userConfig")],
  ])(
    "lifts a manifest stamped %s to the latest, with userConfig loaded right after provider and gateProfile null after it",
    (release, document) => {
      const stamped = withKey(document, "$schema", schemaUrl("phase-record-manifest", release));
      const result = parsePhaseRecordManifest(stamped);
      if (!result.ok) throw new Error(`expected a ${release} manifest`);
      expect(result.shape).toBe(release);
      const latest = toLatestPhaseRecordManifest(result.value);
      expect(latest).toEqual({
        ...withoutKey(written, "$schema"),
        userConfig: "loaded",
        gateProfile: null,
        finish: null,
      });
      const keys = Object.keys(latest);
      expect(keys[keys.indexOf("provider") + 1]).toBe("userConfig");
      expect(keys[keys.indexOf("userConfig") + 1]).toBe("gateProfile");
    },
  );

  it.each(["excluded", "loaded"])(
    "lifts a manifest stamped 0.34.0 with userConfig %s to gateProfile null right after it",
    (userConfig) => {
      const stamped = withKey(
        withKey(unprofiled, "userConfig", userConfig),
        "$schema",
        schemaUrl("phase-record-manifest", "0.34.0"),
      );
      const result = parsePhaseRecordManifest(stamped);
      if (!result.ok) throw new Error("expected a 0.34.0 manifest");
      expect(result.shape).toBe("0.34.0");
      const latest = toLatestPhaseRecordManifest(result.value);
      expect(latest).toEqual({
        ...withoutKey(stamped, "$schema"),
        gateProfile: null,
        finish: null,
      });
      const keys = Object.keys(latest);
      expect(keys[keys.indexOf("userConfig") + 1]).toBe("gateProfile");
    },
  );

  it.each(["light", null])(
    "lifts a manifest stamped 0.43.0 with gateProfile %s to finish null right after it",
    (gateProfile) => {
      const stamped = withKey(
        withKey(unfinished, "gateProfile", gateProfile),
        "$schema",
        schemaUrl("phase-record-manifest", "0.43.0"),
      );
      const result = parsePhaseRecordManifest(stamped);
      if (!result.ok) throw new Error("expected a 0.43.0 manifest");
      expect(result.shape).toBe("0.43.0");
      const latest = toLatestPhaseRecordManifest(result.value);
      expect(latest).toEqual({ ...withoutKey(stamped, "$schema"), finish: null });
      const keys = Object.keys(latest);
      expect(keys[keys.indexOf("gateProfile") + 1]).toBe("finish");
    },
  );

  it("refuses a gateProfile in a manifest stamped 0.34.0, where it was never written", () => {
    const stamped = withKey(unfinished, "$schema", schemaUrl("phase-record-manifest", "0.34.0"));
    expect(parsePhaseRecordManifest(stamped).ok).toBe(false);
  });

  it("refuses a finish in a manifest stamped 0.43.0, where it was never written", () => {
    const stamped = withKey(written, "$schema", schemaUrl("phase-record-manifest", "0.43.0"));
    expect(parsePhaseRecordManifest(stamped).ok).toBe(false);
  });

  it("keeps the gate profile a current manifest recorded, a string or null", () => {
    for (const gateProfile of ["light", null]) {
      const result = parsePhaseRecordManifest(withKey(written, "gateProfile", gateProfile));
      if (!result.ok) throw new Error("expected a current manifest");
      expect(toLatestPhaseRecordManifest(result.value)).toMatchObject({ gateProfile });
    }
  });

  it("keeps the userConfig a current manifest recorded", () => {
    for (const userConfig of ["excluded", "loaded"]) {
      const result = parsePhaseRecordManifest(withKey(written, "userConfig", userConfig));
      if (!result.ok) throw new Error("expected a current manifest");
      expect(toLatestPhaseRecordManifest(result.value)).toMatchObject({ userConfig });
    }
  });

  it("refuses a manifest stamped at the current release without mode, stop, userConfig, gateProfile or finish", () => {
    for (const key of ["mode", "stop", "userConfig", "gateProfile", "finish"]) {
      expect(parsePhaseRecordManifest(withoutKey(written, key)).ok).toBe(false);
    }
  });

  it("gives the same value for the pre-schema manifest and the one phax writes, but its gate profile and its finish", () => {
    const before = parsePhaseRecordManifest(preSchema);
    const after = parsePhaseRecordManifest(written);
    if (!before.ok || !after.ok) throw new Error("expected both manifests to parse");
    const latest = toLatestPhaseRecordManifest(after.value);
    expect({ ...latest, gateProfile: null, finish: null }).toEqual(
      toLatestPhaseRecordManifest(before.value),
    );
    expect(latest).not.toHaveProperty("$schema");
  });

  it("never invents a sourceSha a phase never recorded", () => {
    const result = parsePhaseRecordManifest(withoutKey(preSchema, "sourceSha"));
    if (!result.ok) throw new Error("expected a pre-schema manifest");
    expect(toLatestPhaseRecordManifest(result.value)).not.toHaveProperty("sourceSha");
  });
});
