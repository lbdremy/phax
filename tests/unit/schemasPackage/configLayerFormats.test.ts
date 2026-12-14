// The configuration layers the stamped-phax-json spec registers in the schemas
// package (§5.6, §5.7): phax.json as phax-config, read at its current shape when
// stamped and as pre-schema in its 0.47 shape, both upgraded to the same value.
import { describe, expect, it } from "vitest";
import { CURRENT_SHAPES } from "../../../packages/schemas/src/generated/index.js";
import {
  parseDocument,
  parsePhaxConfig,
  toLatestPhaxConfig,
} from "../../../packages/schemas/src/index.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";

const PROFILES = {
  standard: {
    protectedPaths: [],
    beforeGate: [],
    steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
  },
};

// The spec's §6 phax.json, before and after.
const BEFORE = {
  $schema: "./phax.schema.json",
  version: 1,
  name: "garden",
  beforeGate: [],
  gateProfiles: PROFILES,
};

const AFTER = {
  $schema: currentSchemaUrl("phax-config"),
  name: "garden",
  beforeGate: [],
  gateProfiles: PROFILES,
};

describe("parsePhaxConfig", () => {
  it("reads a stamped phax.json at the current shape", () => {
    expect(parsePhaxConfig(AFTER)).toMatchObject({
      ok: true,
      shape: CURRENT_SHAPES["phax-config"],
      value: { $schema: AFTER.$schema, name: "garden" },
    });
  });

  it("reads the 0.47 phax.json as pre-schema, a local $schema and all", () => {
    expect(parsePhaxConfig(BEFORE)).toMatchObject({ ok: true, shape: "pre-schema" });
    const { $schema: _schema, ...unnamed } = BEFORE;
    expect(parsePhaxConfig(unnamed)).toMatchObject({ ok: true, shape: "pre-schema" });
  });

  it("upgrades both to the same value, without $schema or version", () => {
    const before = parsePhaxConfig(BEFORE);
    const after = parsePhaxConfig(AFTER);
    if (!before.ok || !after.ok) throw new Error("both read");
    const latest = toLatestPhaxConfig(after.value);
    expect(toLatestPhaxConfig(before.value)).toEqual(latest);
    expect(Object.hasOwn(latest, "$schema")).toBe(false);
    expect(Object.hasOwn(latest, "version")).toBe(false);
  });
});

describe("parseDocument", () => {
  it("identifies a stamped phax.json as phax-config", () => {
    expect(parseDocument(AFTER)).toMatchObject({
      ok: true,
      format: "phax-config",
      shape: CURRENT_SHAPES["phax-config"],
    });
  });
});
