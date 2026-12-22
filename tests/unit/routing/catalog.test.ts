import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import {
  effortsFor,
  entryFor,
  equivalentFor,
  familyOfId,
  isClaudeFamily,
  isDeprecated,
  nearestEfforts,
} from "../../../src/domain/routing/catalog.js";
import type { ProviderConfig } from "../../../src/schemas/providerConfig.js";
import type { ModelRouting } from "../../../src/schemas/modelRouting.js";

const providerCfgWithDeprecated: ProviderConfig = {
  providers: {
    ...DEFAULT_PROVIDER_CONFIG.providers,
    "claude-code": {
      ...DEFAULT_PROVIDER_CONFIG.providers["claude-code"]!,
      families: {
        ...DEFAULT_PROVIDER_CONFIG.providers["claude-code"]!.families,
        "claude-opus": {
          models: [
            {
              id: "claude-opus-4-8",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultracode"],
              status: "active",
            },
            {
              id: "claude-opus-4-7",
              efforts: ["low", "medium", "high", "xhigh", "max"],
              status: "deprecated",
            },
          ],
        },
      },
    },
  },
};

// The built-in catalog with mistral-medium-3.5 still active, as a providers.json
// written before the 2026-12-01 refresh lists it: the Vibe hub → spoke edges
// below are exercised on it, since the refreshed built-in has no active Vibe
// spoke.
const providerCfgWithActiveMedium: ProviderConfig = {
  providers: {
    ...DEFAULT_PROVIDER_CONFIG.providers,
    "mistral-vibe": {
      enabled: false,
      executable: "vibe",
      families: {
        "mistral-medium": {
          models: [{ id: "mistral-medium-3.5", efforts: ["off", "high"], status: "active" }],
        },
      },
    },
  },
};

describe("familyOfId", () => {
  it("returns the family for a Claude id in the catalog", () => {
    expect(familyOfId("claude-sonnet-4-6", DEFAULT_PROVIDER_CONFIG)).toBe("claude-sonnet");
    expect(familyOfId("claude-sonnet-5-5", DEFAULT_PROVIDER_CONFIG)).toBe("claude-sonnet");
    expect(familyOfId("claude-opus-4-8", DEFAULT_PROVIDER_CONFIG)).toBe("claude-opus");
    expect(familyOfId("claude-haiku-4-5-20251001", DEFAULT_PROVIDER_CONFIG)).toBe("claude-haiku");
    expect(familyOfId("claude-haiku-5-5", DEFAULT_PROVIDER_CONFIG)).toBe("claude-haiku");
    expect(familyOfId("claude-fable-5-1", DEFAULT_PROVIDER_CONFIG)).toBe("claude-fable");
    expect(familyOfId("claude-opus-5", DEFAULT_PROVIDER_CONFIG)).toBe("claude-opus");
    expect(familyOfId("claude-opus-5-5", DEFAULT_PROVIDER_CONFIG)).toBe("claude-opus");
    expect(familyOfId("claude-opus-5-6", DEFAULT_PROVIDER_CONFIG)).toBe("claude-opus");
    expect(familyOfId("claude-sonnet-5-6", DEFAULT_PROVIDER_CONFIG)).toBe("claude-sonnet");
  });

  it("returns the family for a spoke id", () => {
    expect(familyOfId("gpt-5.5", DEFAULT_PROVIDER_CONFIG)).toBe("openai-gpt");
    expect(familyOfId("gpt-6-sol", DEFAULT_PROVIDER_CONFIG)).toBe("openai-gpt");
    expect(familyOfId("gpt-6-luna", DEFAULT_PROVIDER_CONFIG)).toBe("openai-gpt");
    expect(familyOfId("mistral-medium-3.5", DEFAULT_PROVIDER_CONFIG)).toBe("mistral-medium");
    expect(familyOfId("mistral-large-4-0", DEFAULT_PROVIDER_CONFIG)).toBe("mistral-large");
    expect(familyOfId("gpt-6.2-sol", DEFAULT_PROVIDER_CONFIG)).toBe("openai-gpt");
  });

  it("returns undefined for an id not in the catalog", () => {
    expect(familyOfId("does-not-exist", DEFAULT_PROVIDER_CONFIG)).toBeUndefined();
  });

  it("finds a coexisting deprecated version alongside its active peer", () => {
    expect(familyOfId("claude-opus-4-7", providerCfgWithDeprecated)).toBe("claude-opus");
  });
});

describe("entryFor", () => {
  it("returns the provider, family, and entry for an id", () => {
    const loc = entryFor("gpt-5.5", DEFAULT_PROVIDER_CONFIG);
    expect(loc?.provider).toBe("codex-cli");
    expect(loc?.family).toBe("openai-gpt");
    expect(loc?.entry.id).toBe("gpt-5.5");
  });

  it("returns undefined for an id not in the catalog", () => {
    expect(entryFor("nope", DEFAULT_PROVIDER_CONFIG)).toBeUndefined();
  });
});

describe("effortsFor", () => {
  it("returns per-entry efforts (not per family)", () => {
    expect(effortsFor("claude-opus-4-8", DEFAULT_PROVIDER_CONFIG)).toEqual([
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
      "ultracode",
    ]);
    expect(effortsFor("claude-sonnet-4-6", DEFAULT_PROVIDER_CONFIG)).toEqual([
      "low",
      "medium",
      "high",
      "max",
    ]);
    expect(effortsFor("gpt-5.5", DEFAULT_PROVIDER_CONFIG)).toEqual([
      "low",
      "medium",
      "high",
      "xhigh",
    ]);
  });

  it("distinguishes efforts across coexisting versions of one family", () => {
    // 4-7 lost ultracode support; 4-8 has it. Efforts are per entry.
    expect(effortsFor("claude-opus-4-8", providerCfgWithDeprecated)).toContain("ultracode");
    expect(effortsFor("claude-opus-4-7", providerCfgWithDeprecated)).not.toContain("ultracode");
  });

  it("returns undefined for an unknown id", () => {
    expect(effortsFor("nope", DEFAULT_PROVIDER_CONFIG)).toBeUndefined();
  });
});

describe("isDeprecated", () => {
  it("returns false for an active entry", () => {
    expect(isDeprecated("claude-opus-4-8", providerCfgWithDeprecated)).toBe(false);
  });

  it("returns true for a deprecated entry", () => {
    expect(isDeprecated("claude-opus-4-7", providerCfgWithDeprecated)).toBe(true);
  });

  it("returns false for an unknown id (missing is not deprecated)", () => {
    expect(isDeprecated("nope", DEFAULT_PROVIDER_CONFIG)).toBe(false);
  });

  it("marks the GPT-5.6 variants deprecated in the shipped catalog", () => {
    expect(isDeprecated("gpt-5.6-sol", DEFAULT_PROVIDER_CONFIG)).toBe(true);
    expect(isDeprecated("gpt-5.6-terra", DEFAULT_PROVIDER_CONFIG)).toBe(true);
    expect(isDeprecated("gpt-5.6-luna", DEFAULT_PROVIDER_CONFIG)).toBe(true);
  });

  it("marks gpt-5.5 and mistral-medium-3.5 deprecated in the shipped catalog", () => {
    expect(isDeprecated("gpt-5.5", DEFAULT_PROVIDER_CONFIG)).toBe(true);
    expect(isDeprecated("mistral-medium-3.5", DEFAULT_PROVIDER_CONFIG)).toBe(true);
  });
});

describe("nearestEfforts", () => {
  it("returns the exact effort first when supported", () => {
    const near = nearestEfforts("claude-sonnet-4-6", "medium", DEFAULT_PROVIDER_CONFIG);
    expect(near[0]).toBe("medium");
  });

  it("orders by ordinal distance to the requested effort", () => {
    // claude-sonnet-4-6 lacks xhigh; nearest is high, then max.
    const near = nearestEfforts("claude-sonnet-4-6", "xhigh", DEFAULT_PROVIDER_CONFIG);
    expect(near[0]).toBe("high");
    expect(near[1]).toBe("max");
  });

  it("returns [] for an unknown id", () => {
    expect(nearestEfforts("nope", "medium", DEFAULT_PROVIDER_CONFIG)).toEqual([]);
  });
});

describe("isClaudeFamily", () => {
  it("recognizes all four Claude families", () => {
    expect(isClaudeFamily("claude-haiku")).toBe(true);
    expect(isClaudeFamily("claude-sonnet")).toBe(true);
    expect(isClaudeFamily("claude-opus")).toBe(true);
    expect(isClaudeFamily("claude-fable")).toBe(true);
  });

  it("returns false for non-Claude families", () => {
    expect(isClaudeFamily("mistral-medium")).toBe(false);
    expect(isClaudeFamily("openai-gpt")).toBe(false);
  });
});

describe("equivalentFor (star lookup)", () => {
  const routing = DEFAULT_MODEL_ROUTING;

  it("hub → spoke: Claude id + effort finds the anchored spoke entry with stored relation", () => {
    // gpt-6.3-astra/medium is anchored to claude-fable-5-2/medium (equivalent),
    // listed ahead of gpt-6.2-astra, so it is the first edge.
    const sub = equivalentFor(
      "claude-fable-5-2",
      "medium",
      "openai-gpt",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub?.id).toBe("gpt-6.3-astra");
    expect(sub?.effort).toBe("medium");
    expect(sub?.relation).toBe("equivalent");
  });

  it("hub → spoke: a deprecated spoke's anchor gets no route (gpt-5.5 on claude-sonnet-4-6)", () => {
    expect(
      equivalentFor("claude-sonnet-4-6", "medium", "openai-gpt", routing, DEFAULT_PROVIDER_CONFIG),
    ).toBeUndefined();
  });

  it("hub → spoke: falls back to undefined when no anchor matches", () => {
    // Opus/ultracode is not anchored by any codex entry in the default table.
    const sub = equivalentFor(
      "claude-opus-4-8",
      "ultracode",
      "openai-gpt",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub).toBeUndefined();
  });

  it("hub → spoke: distinguishes target families (mistral vs openai-gpt)", () => {
    const mistralSub = equivalentFor(
      "claude-sonnet-4-6",
      "high",
      "mistral-medium",
      routing,
      providerCfgWithActiveMedium,
    );
    expect(mistralSub?.id).toBe("mistral-medium-3.5");
    expect(mistralSub?.effort).toBe("high");
    expect(mistralSub?.relation).toBe("equivalent");

    const codexSub = equivalentFor(
      "claude-haiku-5-5",
      "medium",
      "openai-gpt",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(codexSub?.id).toBe("gpt-6-luna");
    expect(
      equivalentFor(
        "claude-haiku-5-5",
        "medium",
        "mistral-large",
        routing,
        DEFAULT_PROVIDER_CONFIG,
      ),
    ).toBeUndefined();
  });

  it("spoke → hub: direct lookup with inverted relation (equivalent is self-inverse)", () => {
    const sub = equivalentFor(
      "gpt-5.5",
      "medium",
      "claude-sonnet",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub?.id).toBe("claude-sonnet-4-6");
    expect(sub?.effort).toBe("medium");
    expect(sub?.relation).toBe("equivalent");
  });

  it("claude-haiku-5-5 reaches gpt-6-luna as a downgrade up to max, and no Vibe spoke", () => {
    for (const effort of ["low", "medium", "high", "xhigh", "max"] as const) {
      expect(
        equivalentFor("claude-haiku-5-5", effort, "openai-gpt", routing, DEFAULT_PROVIDER_CONFIG),
      ).toEqual({ id: "gpt-6-luna", effort, relation: "downgrade" });
    }
    expect(
      equivalentFor(
        "claude-haiku-5-5",
        "ultracode",
        "openai-gpt",
        routing,
        DEFAULT_PROVIDER_CONFIG,
      ),
    ).toBeUndefined();
    for (const effort of ["low", "medium", "high", "xhigh", "max", "ultracode"] as const) {
      for (const family of ["mistral-large", "mistral-medium"] as const) {
        expect(
          equivalentFor("claude-haiku-5-5", effort, family, routing, DEFAULT_PROVIDER_CONFIG),
        ).toBeUndefined();
      }
    }
  });

  it("spoke → hub: the Vibe off alias still anchors claude-haiku-4-5-20251001 at none", () => {
    const sub = equivalentFor(
      "mistral-medium-3.5",
      "off",
      "claude-haiku",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub?.id).toBe("claude-haiku-4-5-20251001");
    expect(sub?.effort).toBe("none");
    expect(sub?.relation).toBe("equivalent");
  });

  it("spoke → hub: inverts downgrade to upgrade", () => {
    const customRouting: ModelRouting = {
      ...routing,
      equivalence: {
        "gpt-5.5": {
          xhigh: { claude: "claude-opus-4-8", effort: "max", relation: "downgrade" },
        },
      },
    };
    const sub = equivalentFor(
      "gpt-5.5",
      "xhigh",
      "claude-opus",
      customRouting,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub?.id).toBe("claude-opus-4-8");
    expect(sub?.effort).toBe("max");
    expect(sub?.relation).toBe("upgrade");
  });

  it("spoke → spoke: routes through the Claude hub and composes relations", () => {
    // gpt-5.5/high → sonnet/high (equivalent inverted = equivalent),
    // sonnet/high → mistral-medium/high (equivalent).
    // Compose: equivalent + equivalent = equivalent.
    const sub = equivalentFor(
      "gpt-5.5",
      "high",
      "mistral-medium",
      routing,
      providerCfgWithActiveMedium,
    );
    expect(sub?.id).toBe("mistral-medium-3.5");
    expect(sub?.effort).toBe("high");
    expect(sub?.relation).toBe("equivalent");
  });

  it("hub → spoke: only an exact (Claude id, effort) edge reaches a spoke, never a neighbouring effort", () => {
    // q-hub-exact, exact-only: Sonnet 4.6 has an edge only at high.
    for (const effort of ["low", "medium", "max"] as const) {
      expect(
        equivalentFor(
          "claude-sonnet-4-6",
          effort,
          "mistral-medium",
          routing,
          providerCfgWithActiveMedium,
        ),
        effort,
      ).toBeUndefined();
    }
    expect(
      equivalentFor(
        "claude-sonnet-4-6",
        "high",
        "mistral-medium",
        routing,
        providerCfgWithActiveMedium,
      ),
    ).toEqual({ id: "mistral-medium-3.5", effort: "high", relation: "equivalent" });
    // Haiku 4.5's only edge is the `off` alias.
    expect(
      equivalentFor(
        "claude-haiku-4-5-20251001",
        "none",
        "mistral-medium",
        routing,
        providerCfgWithActiveMedium,
      ),
    ).toEqual({ id: "mistral-medium-3.5", effort: "off", relation: "equivalent" });
  });

  it("hub → spoke: a Claude id no edge anchors gets no nearest edge", () => {
    expect(
      equivalentFor(
        "claude-sonnet-5-5",
        "medium",
        "mistral-medium",
        routing,
        DEFAULT_PROVIDER_CONFIG,
      ),
    ).toBeUndefined();
  });

  it("returns undefined when source id is not in the catalog", () => {
    const sub = equivalentFor(
      "unknown-id",
      "medium",
      "openai-gpt",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub).toBeUndefined();
  });

  it("returns undefined when source and target families are the same (native, no translation)", () => {
    const sub = equivalentFor(
      "claude-sonnet-4-6",
      "medium",
      "claude-sonnet",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub).toBeUndefined();
  });

  it.each([
    ["low", "downgrade"],
    ["medium", "equivalent"],
    ["high", "equivalent"],
    ["xhigh", "equivalent"],
    ["max", "equivalent"],
  ] as const)(
    "hub → spoke: claude-fable-5-2/%s anchors to gpt-6.3-astra at the same effort (%s)",
    (effort, relation) => {
      const sub = equivalentFor(
        "claude-fable-5-2",
        effort,
        "openai-gpt",
        routing,
        DEFAULT_PROVIDER_CONFIG,
      );
      expect(sub?.id).toBe("gpt-6.3-astra");
      expect(sub?.effort).toBe(effort);
      expect(sub?.relation).toBe(relation);
    },
  );

  it("hub → spoke: claude-fable-5-2/ultracode has no anchor into openai-gpt", () => {
    expect(
      equivalentFor(
        "claude-fable-5-2",
        "ultracode",
        "openai-gpt",
        routing,
        DEFAULT_PROVIDER_CONFIG,
      ),
    ).toBeUndefined();
  });

  it.each(["claude-opus-5-6", "claude-sonnet-5-6"] as const)(
    "hub → spoke: %s has no openai-gpt anchor at any effort",
    (id) => {
      for (const effort of ["low", "medium", "high", "xhigh", "max", "ultracode"] as const) {
        expect(
          equivalentFor(id, effort, "openai-gpt", routing, DEFAULT_PROVIDER_CONFIG),
          `${id}/${effort}`,
        ).toBeUndefined();
      }
    },
  );

  it("spoke → hub: gpt-6.3-astra/ultra anchors to claude-fable-5-2/max (equivalent), never ultracode", () => {
    const sub = equivalentFor(
      "gpt-6.3-astra",
      "ultra",
      "claude-fable",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub?.id).toBe("claude-fable-5-2");
    expect(sub?.effort).toBe("max");
    expect(sub?.relation).toBe("equivalent");
  });

  it("spoke → hub: gpt-6-astra/max inverts its downgrade to claude-opus-5-5/max (upgrade)", () => {
    const sub = equivalentFor(
      "gpt-6-astra",
      "max",
      "claude-opus",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub?.id).toBe("claude-opus-5-5");
    expect(sub?.effort).toBe("max");
    expect(sub?.relation).toBe("upgrade");
  });

  it("spoke → hub: gpt-6.2-astra/ultra anchors to claude-fable-5-2/max, never ultracode", () => {
    const sub = equivalentFor(
      "gpt-6.2-astra",
      "ultra",
      "claude-fable",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub?.id).toBe("claude-fable-5-2");
    expect(sub?.effort).toBe("max");
    expect(sub?.relation).toBe("upgrade");
  });

  it("hub → spoke: claude-fable-5-1 has no codex route now that gpt-6-astra anchors Opus 5.5", () => {
    for (const effort of ["low", "medium", "high", "xhigh", "max"] as const) {
      expect(
        equivalentFor("claude-fable-5-1", effort, "openai-gpt", routing, DEFAULT_PROVIDER_CONFIG),
      ).toBeUndefined();
    }
  });

  it("hub → spoke: claude-fable-5-1/ultracode has no anchor into openai-gpt", () => {
    const sub = equivalentFor(
      "claude-fable-5-1",
      "ultracode",
      "openai-gpt",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub).toBeUndefined();
  });

  it.each([
    ["low", "upgrade"],
    ["medium", "upgrade"],
    ["high", "upgrade"],
    ["xhigh", "downgrade"],
    ["max", "downgrade"],
  ] as const)(
    "hub → spoke: claude-opus-5-5/%s takes gpt-6.2-sol, its first exact edge in table order (%s)",
    (effort, relation) => {
      expect(
        equivalentFor("claude-opus-5-5", effort, "openai-gpt", routing, DEFAULT_PROVIDER_CONFIG),
      ).toEqual({ id: "gpt-6.2-sol", effort, relation });
    },
  );

  it("hub → spoke: claude-opus-5-5/ultracode has no anchor into openai-gpt", () => {
    expect(
      equivalentFor("claude-opus-5-5", "ultracode", "openai-gpt", routing, DEFAULT_PROVIDER_CONFIG),
    ).toBeUndefined();
  });

  it.each([
    ["low", "upgrade"],
    ["medium", "upgrade"],
    ["high", "equivalent"],
    ["xhigh", "downgrade"],
    ["max", "downgrade"],
  ] as const)(
    "hub → spoke: claude-sonnet-5-5/%s anchors to gpt-6.1-terra (%s)",
    (effort, relation) => {
      const sub = equivalentFor(
        "claude-sonnet-5-5",
        effort,
        "openai-gpt",
        routing,
        DEFAULT_PROVIDER_CONFIG,
      );
      expect(sub?.id).toBe("gpt-6.1-terra");
      expect(sub?.effort).toBe(effort);
      expect(sub?.relation).toBe(relation);
    },
  );

  it("hub → spoke: claude-sonnet-5-5/ultracode has no anchor into openai-gpt", () => {
    const sub = equivalentFor(
      "claude-sonnet-5-5",
      "ultracode",
      "openai-gpt",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub).toBeUndefined();
  });

  it("spoke → hub: gpt-6-sol/medium inverts to claude-opus-5/medium (equivalent)", () => {
    const sub = equivalentFor(
      "gpt-6-sol",
      "medium",
      "claude-opus",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub?.id).toBe("claude-opus-5");
    expect(sub?.effort).toBe("medium");
    expect(sub?.relation).toBe("equivalent");
  });

  it("spoke → hub: gpt-6.1-terra/high inverts to claude-sonnet-5-5/high (equivalent)", () => {
    const sub = equivalentFor(
      "gpt-6.1-terra",
      "high",
      "claude-sonnet",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub?.id).toBe("claude-sonnet-5-5");
    expect(sub?.effort).toBe("high");
    expect(sub?.relation).toBe("equivalent");
  });

  it("hub → spoke: claude-sonnet-5 has no codex route: gpt-6-luna re-anchored, gpt-5.6-luna deprecated", () => {
    for (const effort of ["low", "medium", "high", "xhigh", "max"] as const) {
      expect(
        equivalentFor("claude-sonnet-5", effort, "openai-gpt", routing, DEFAULT_PROVIDER_CONFIG),
      ).toBeUndefined();
    }
  });

  it("hub → spoke: claude-fable-5 has no codex route now that gpt-5.6-sol is deprecated", () => {
    const sub = equivalentFor(
      "claude-fable-5",
      "high",
      "openai-gpt",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub).toBeUndefined();
  });

  it("spoke → hub: a deprecated spoke still falls back to its Claude anchor", () => {
    const sub = equivalentFor(
      "gpt-5.6-terra",
      "high",
      "claude-opus",
      routing,
      DEFAULT_PROVIDER_CONFIG,
    );
    expect(sub?.id).toBe("claude-opus-4-8");
    expect(sub?.effort).toBe("high");
    expect(sub?.relation).toBe("equivalent");
  });
});

describe("equivalentFor — by-name spokes", () => {
  const providerCfg: ProviderConfig = {
    providers: {
      "claude-code": {
        enabled: true,
        executable: "claude",
        families: {
          "claude-haiku": {
            models: [
              {
                id: "claude-haiku-5-5",
                efforts: ["low", "medium", "high", "max"],
                status: "active",
              },
            ],
          },
        },
      },
      "mistral-vibe": {
        enabled: true,
        executable: "vibe",
        families: {
          "mistral-large": {
            models: [{ id: "mistral-large-4-0", efforts: ["off", "high"], status: "by-name" }],
          },
        },
      },
    },
  };
  const routing: ModelRouting = {
    version: 2,
    providerPriority: ["mistral-vibe", "claude-code"],
    allowDowngrade: true,
    equivalence: {
      "mistral-large-4-0": {
        off: { claude: "claude-haiku-5-5", effort: "low", relation: "downgrade" },
        high: { claude: "claude-haiku-5-5", effort: "high", relation: "downgrade" },
      },
    },
    requestedModelNormalization: {},
  };

  it.each(["low", "medium", "high", "max"] as const)(
    "hub → spoke: claude-haiku-5-5 at %s never reaches the by-name spoke",
    (effort) => {
      expect(
        equivalentFor("claude-haiku-5-5", effort, "mistral-large", routing, providerCfg),
      ).toBeUndefined();
    },
  );

  it("spoke → hub: a by-name spoke falls back to its Claude anchor", () => {
    expect(
      equivalentFor("mistral-large-4-0", "high", "claude-haiku", routing, providerCfg),
    ).toEqual({ id: "claude-haiku-5-5", effort: "high", relation: "upgrade" });
  });
});
