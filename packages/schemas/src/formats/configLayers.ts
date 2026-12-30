// The configuration layers the stamped-phax-json spec registers: phax.json,
// the `phax-config` format. Its pre-schema shape is phax's frozen module under
// src/schemas/history/, the 0.47 phax.json: `version: 1`, and a `$schema` that
// is absent or names the local editor schema (`./phax.schema.json`), so a
// `$schema` outside https://docs.phax.run/schemas/ reads as pre-schema too.
// Its 0.48.0 shape is the frozen module of the phax.json phax 0.48.0 up to the
// release before the one that admits `do` wrote, read for a stamp from 0.48.0
// from 0.48.0 below 0.51.0. Its 0.51.0 shape is the frozen module of the
// phax.json phax 0.51.0 up to the release before the one that admits
// `finishes` wrote, read for a stamp from 0.51.0 below the current one. Its current shape, named by `CURRENT_SHAPES` (`next` until a release renames
// it), is phax's own file schema and decoder: `$schema` required, and any key
// it does not name refused, `version` included. The user overlays
// (phax.local.json, the phax home's config.json) are the `phax-user-overlay`
// format: its pre-schema shape is the 0.47 overlay, read only for a document
// without `$schema` (phax 0.47 refused an overlay with any `$schema`), and its
// current shape requires `$schema`, every other key optional.
import {
  PhaxConfigFileSchema,
  PhaxUserOverlayFileSchema,
  decodePhaxConfigFile,
  decodePhaxUserOverlayFile,
  type PhaxConfig,
  type PhaxConfigFile,
  type PhaxUserOverlay,
  type PhaxUserOverlayFile,
} from "../../../../src/schemas/phaxConfigFormat.js";
import {
  PhaxConfigPreSchemaSchema,
  decodePhaxConfigPreSchema,
  type PhaxConfigPreSchema,
} from "../../../../src/schemas/history/phax-config/pre-schema.js";
import {
  PhaxConfigV0_48_0Schema,
  decodePhaxConfigV0_48_0,
  type PhaxConfigV0_48_0,
} from "../../../../src/schemas/history/phax-config/0.48.0.js";
import {
  PhaxConfigV0_51_0Schema,
  decodePhaxConfigV0_51_0,
  type PhaxConfigV0_51_0,
} from "../../../../src/schemas/history/phax-config/0.51.0.js";
import {
  PhaxUserOverlayPreSchemaSchema,
  decodePhaxUserOverlayPreSchema,
  type PhaxUserOverlayPreSchema,
} from "../../../../src/schemas/history/phax-user-overlay/pre-schema.js";
import { CURRENT_SHAPES } from "../generated/index.js";
import type { ParsedShape } from "../parsed.js";
import { defineFormat, type CurrentShapeName } from "../shapes.js";

// ── phax.json

export type PhaxConfigShapes = {
  "pre-schema": PhaxConfigPreSchema;
  "0.48.0": PhaxConfigV0_48_0;
  "0.51.0": PhaxConfigV0_51_0;
} & {
  [K in CurrentShapeName<"phax-config">]: PhaxConfigFile;
};

/** The id of every phax.json shape the package reads. */
export type PhaxConfigShape = keyof PhaxConfigShapes;

export const phaxConfigFormat = defineFormat<PhaxConfigShapes>({
  id: "phax-config",
  label: "phax.json",
  preSchema: { schema: PhaxConfigPreSchemaSchema, decode: decodePhaxConfigPreSchema },
  foreignSchemaIsPreSchema: true,
  releases: [
    ["0.48.0", { schema: PhaxConfigV0_48_0Schema, decode: decodePhaxConfigV0_48_0 }],
    ["0.51.0", { schema: PhaxConfigV0_51_0Schema, decode: decodePhaxConfigV0_51_0 }],
  ],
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
 * current one beside those two, the 0.48.0 shape the same keys as the
 * current one but the optional `do` and `finishes`, and the 0.51.0 shape the
 * same keys but the optional `finishes`, so all three lift unchanged.
 */
export function toLatestPhaxConfig(
  value: PhaxConfigPreSchema | PhaxConfigV0_48_0 | PhaxConfigV0_51_0 | PhaxConfigFile,
): LatestPhaxConfig {
  if ("version" in value) {
    const { $schema: _schema, version: _version, ...config } = value;
    return config;
  }
  const { $schema: _schema, ...config } = value;
  return config;
}

// ── phax.local.json and the phax home's config.json

export type PhaxUserOverlayShapes = { "pre-schema": PhaxUserOverlayPreSchema } & {
  [K in CurrentShapeName<"phax-user-overlay">]: PhaxUserOverlayFile;
};

/** The id of every user overlay shape the package reads. */
export type PhaxUserOverlayShape = keyof PhaxUserOverlayShapes;

export const phaxUserOverlayFormat = defineFormat<PhaxUserOverlayShapes>({
  id: "phax-user-overlay",
  label: "configuration overlay",
  preSchema: { schema: PhaxUserOverlayPreSchemaSchema, decode: decodePhaxUserOverlayPreSchema },
  releases: [],
  current: {
    name: CURRENT_SHAPES["phax-user-overlay"],
    shape: { schema: PhaxUserOverlayFileSchema, decode: decodePhaxUserOverlayFile },
  },
});

/** Reads a user overlay: phax.local.json, or config.json in the phax home. Never throws. */
export const parsePhaxUserOverlay: (input: unknown) => ParsedShape<PhaxUserOverlayShapes> =
  phaxUserOverlayFormat.parse;

/** The latest user overlay: phax's in-memory value, with no `$schema`. */
export type LatestPhaxUserOverlay = PhaxUserOverlay;

/**
 * Upgrades a parsed user overlay in memory: drops `$schema` and keeps every
 * other key as read. Neither shape holds `version`, and the 0.47 shape holds
 * the same keys as the current one beside `$schema`.
 */
export function toLatestPhaxUserOverlay(
  value: PhaxUserOverlayPreSchema | PhaxUserOverlayFile,
): LatestPhaxUserOverlay {
  if ("$schema" in value) {
    const { $schema: _schema, ...overlay } = value;
    return overlay;
  }
  return value;
}
