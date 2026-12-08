/**
 * Where a configuration's `security.profile` is set (src/domain/config/profileOrigin.ts): the
 * highest layer that sets it, in mergeConfigLayers' order (phax.local.json over the global overlay
 * over phax.json), or the default with no file. The resume's drift warning names that file.
 */
import type { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { profileOrigin } from "../../src/domain/config/profileOrigin.js";

const GLOBAL = "/home/user/.phax/config.json";

function snapshot(layers: {
  readonly project: Schema.Json;
  readonly localOverlay?: Schema.Json;
  readonly globalOverlay?: Schema.Json;
}) {
  return {
    sources: {
      project: "phax.json",
      localOverlay: layers.localOverlay === undefined ? null : "phax.local.json",
      globalOverlay: layers.globalOverlay === undefined ? null : GLOBAL,
    },
    layers: {
      project: layers.project,
      localOverlay: layers.localOverlay ?? null,
      globalOverlay: layers.globalOverlay ?? null,
    },
  };
}

describe("profileOrigin", () => {
  it("names phax.json when only it sets the profile", () => {
    expect(
      profileOrigin(snapshot({ project: { security: { profile: "unsafe" } } }), "secure"),
    ).toEqual({
      profile: "unsafe",
      file: "phax.json",
    });
  });

  it("names phax.local.json when it overrides phax.json", () => {
    const layers = snapshot({
      project: { security: { profile: "secure" } },
      localOverlay: { security: { profile: "unsafe" } },
      globalOverlay: { security: { profile: "isolated" } },
    });
    expect(profileOrigin(layers, "secure")).toEqual({ profile: "unsafe", file: "phax.local.json" });
  });

  it("names the global overlay when it overrides phax.json and phax.local.json sets none", () => {
    const layers = snapshot({
      project: { security: { profile: "secure" } },
      localOverlay: { agent: { maxFixAttempts: 2 } },
      globalOverlay: { security: { profile: "unsafe" } },
    });
    expect(profileOrigin(layers, "secure")).toEqual({ profile: "unsafe", file: GLOBAL });
  });

  it("answers the default with no file when no layer sets the profile", () => {
    const layers = snapshot({ project: { name: "acme" }, localOverlay: { security: {} } });
    expect(profileOrigin(layers, "secure")).toEqual({ profile: "secure", file: null });
  });
});
