// The configuration layers the stamped-phax-json spec registers: phax.json,
// the `phax-config` format. Its pre-schema shape is phax's frozen module under
// src/schemas/history/, the 0.47 phax.json: `version: 1`, and a `$schema` that
// is absent or names the local editor schema (`./phax.schema.json`), so a
// `$schema` outside https://docs.phax.run/schemas/ reads as pre-schema too.
// Its current shape, named by `CURRENT_SHAPES` (`next` until a release renames
// it), is phax's own file schema and decoder: `$schema` required, and any key
// it does not name refused, `version` included.
import {
  PhaxConfigFileSchema,
  decodePhaxConfigFile,
  type PhaxConfig,
  type PhaxConfigFile,
} from "../../../../src/schemas/phaxConfigFormat.js";
import {
  PhaxConfigPreSchemaSchema,
  decodePhaxConfigPreSchema,
  type PhaxConfigPreSchema,
} from "../../../../src/schemas/history/phax-config/pre-schema.js";
import { CURRENT_SHAPES } from "../generated/index.js";
import type { ParsedShape } from "../parsed.js";
import { defineFormat, type CurrentShapeName } from "../shapes.js";

// ── phax.json

export type PhaxConfigShapes = { "pre-schema": PhaxConfigPreSchema } & {
  [K in CurrentShapeName<"phax-config">]: PhaxConfigFile;
};

/** The id of every phax.json shape the package reads. */
export type PhaxConfigShape = keyof PhaxConfigShapes;

export const phaxConfigFormat = defineFormat<PhaxConfigShapes>({
  id: "phax-config",
  label: "phax.json",
  preSchema: { schema: PhaxConfigPreSchemaSchema, decode: decodePhaxConfigPreSchema },
  foreignSchemaIsPreSchema: true,
  releases: [],
  current: {
    name: CURRENT_SHAPES["phax-config"],
    shape: { schema: PhaxConfigFileSchema, decode: decodePhaxConfigFile },
  },
});

/** Reads a project's `phax.json`. Never throws. */
export const parsePhaxConfig: (input: unknown) => ParsedShape<PhaxConfigShapes> =
  phaxConfigFormat.parse;

/** The latest phax.json: phax's in-memory value, with no `$schema` and no `version`. */
export type LatestPhaxConfig = PhaxConfig;

/**
 * Upgrades a parsed phax.json in memory: drops `$schema` and `version`, and
 * keeps every other key as read. The 0.47 shape holds the same keys as the
 * current one beside those two.
 */
export function toLatestPhaxConfig(value: PhaxConfigPreSchema | PhaxConfigFile): LatestPhaxConfig {
  if ("version" in value) {
    const { $schema: _schema, version: _version, ...config } = value;
    return config;
  }
  const { $schema: _schema, ...config } = value;
  return config;
}
