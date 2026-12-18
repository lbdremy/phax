// Acceptance tests for the Mistral 5 catalog (phase-02, passed by phase-03): the built-in
// mistral-vibe catalog lists Mistral 5 Flash (`mistral-5-0-flash`, family `mistral-flash`,
// active) and Mistral 5 Nano (`mistral-5-0-nano`, family `mistral-nano`, by-name) at low, high
// and max; the run-start preflight (which `phax plans lint` shares) accepts them at those levels,
// refuses every other level naming the supported ones, and refuses an uncatalogued Mistral id
// naming the catalogued ones.
import { describe, expect, it } from "vitest";
import { entryFor } from "../../../src/domain/routing/catalog.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import { preflightPhaseModels } from "../../../src/domain/routing/preflight.js";
import type { ThinkingLevel } from "../../../src/domain/routing/types.js";
import type { ProviderConfig } from "../../../src/schemas/providerConfig.js";

const FLASH = "mistral-5-0-flash";
const NANO = "mistral-5-0-nano";
const CATALOGUED_MISTRAL = [FLASH, NANO, "mistral-large-4-0", "mistral-medium-3.5"] as const;
const PROVIDERS_PATH = "/phax-home/providers.json";

/** The built-in provider config with mistral-vibe enabled. */
function withVibeEnabled(): ProviderConfig {
  const providers = { ...DEFAULT_PROVIDER_CONFIG.providers };
  const vibe = providers["mistral-vibe"];
  if (vibe !== undefined) providers["mistral-vibe"] = { ...vibe, enabled: true };
  return { ...DEFAULT_PROVIDER_CONFIG, providers };
}

function preflight(model: string, effort: ThinkingLevel) {
  return preflightPhaseModels(
    [{ id: "phase-01", model, effort }],
    DEFAULT_MODEL_ROUTING,
    withVibeEnabled(),
    PROVIDERS_PATH,
  ).failures;
}

describe("the built-in mistral-vibe catalog", () => {
  it.fails("lists mistral-5-0-flash first in mistral-flash at low, high, max, active (ac-flash-entry)", () => {
    const family = DEFAULT_PROVIDER_CONFIG.providers["mistral-vibe"]?.families?.["mistral-flash"];
    expect(family?.models[0]).toEqual({
      id: FLASH,
      efforts: ["low", "high", "max"],
      status: "active",
    });
    expect(entryFor(FLASH, DEFAULT_PROVIDER_CONFIG)).toMatchObject({
      provider: "mistral-vibe",
      family: "mistral-flash",
    });
  });

  it.fails("lists mistral-5-0-nano in mistral-nano at low, high, max, by-name (ac-nano-entry)", () => {
    const family = DEFAULT_PROVIDER_CONFIG.providers["mistral-vibe"]?.families?.["mistral-nano"];
    expect(family?.models ?? []).toContainEqual({
      id: NANO,
      efforts: ["low", "high", "max"],
      status: "by-name",
    });
    expect(entryFor(NANO, DEFAULT_PROVIDER_CONFIG)).toMatchObject({
      provider: "mistral-vibe",
      family: "mistral-nano",
      entry: { id: NANO, efforts: ["low", "high", "max"], status: "by-name" },
    });
  });
});

describe("the run-start preflight and plans lint on Mistral 5", () => {
  it.fails("accepts Flash at high and Nano at max (ac-lint-preflight)", () => {
    const { failures } = preflightPhaseModels(
      [
        { id: "phase-01", model: FLASH, effort: "high" },
        { id: "phase-02", model: NANO, effort: "max" },
      ],
      DEFAULT_MODEL_ROUTING,
      withVibeEnabled(),
      PROVIDERS_PATH,
    );
    expect(failures).toEqual([]);
  });

  const unsupported: readonly ThinkingLevel[] = [
    "none",
    "off",
    "medium",
    "xhigh",
    "ultracode",
    "ultra",
  ];
  for (const model of [FLASH, NANO]) {
    it.fails(`refuses ${model} at every level outside low, high, max, naming them (ac-preflight-effort)`, () => {
      for (const effort of unsupported) {
        const failures = preflight(model, effort);
        expect(failures).toHaveLength(1);
        expect(failures[0]?.reasons.join("\n")).toContain(
          `effort "${effort}" is not supported by ${model} (supports: low, high, max)`,
        );
      }
    });
  }

  it.fails("refuses the uncatalogued mistral-5-flash, naming the catalogued Mistral ids (ac-heuristic)", () => {
    const failures = preflight("mistral-5-flash", "high");
    expect(failures).toHaveLength(1);
    const reasons = failures[0]?.reasons.join("\n") ?? "";
    for (const id of CATALOGUED_MISTRAL) expect(reasons).toContain(id);
  });
});
