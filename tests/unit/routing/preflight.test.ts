import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import { preflightPhaseModels } from "../../../src/domain/routing/preflight.js";
import type { ModelRouting } from "../../../src/schemas/modelRouting.js";
import type { ProviderConfig } from "../../../src/schemas/providerConfig.js";

// Minimal catalog: one active claude-sonnet entry
const minimalProviderConfig: ProviderConfig = {
  providers: {
    "claude-code": {
      enabled: true,
      executable: "claude",
      families: {
        "claude-sonnet": {
          models: [
            {
              id: "claude-sonnet-4-6",
              efforts: ["low", "medium", "high", "max"],
              status: "active",
            },
          ],
        },
      },
    },
  },
};

const minimalRouting: ModelRouting = {
  version: 2,
  providerPriority: ["claude-code"],
  allowDowngrade: true,
  equivalence: {},
  requestedModelNormalization: {},
};

describe("preflightPhaseModels — no failures", () => {
  it("returns empty failures for a valid model and effort", () => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "claude-sonnet-4-6", effort: "medium" }],
      minimalRouting,
      minimalProviderConfig,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(0);
  });

  it("returns empty failures for all default catalog entries with supported efforts", () => {
    const result = preflightPhaseModels(
      [
        { id: "phase-01", model: "claude-sonnet-4-6", effort: "high" },
        { id: "phase-02", model: "claude-opus-4-8", effort: "xhigh" },
        { id: "phase-03", model: "claude-haiku-4-5-20251001", effort: "none" },
      ],
      DEFAULT_MODEL_ROUTING,
      DEFAULT_PROVIDER_CONFIG,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(0);
  });

  it("validates multiple phases and only reports failures", () => {
    const result = preflightPhaseModels(
      [
        { id: "phase-01", model: "claude-sonnet-4-6", effort: "low" },
        { id: "phase-02", model: "not-in-catalog", effort: "medium" },
      ],
      minimalRouting,
      minimalProviderConfig,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]?.phaseId).toBe("phase-02");
  });
});

describe("preflightPhaseModels — id not found", () => {
  it("reports id-not-found when the model is not in the catalog", () => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "unknown-model-99", effort: "medium" }],
      minimalRouting,
      minimalProviderConfig,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(1);
    const failure = result.failures[0]!;
    expect(failure.phaseId).toBe("phase-01");
    expect(failure.model).toBe("unknown-model-99");
    expect(failure.reasons).toHaveLength(1);
    expect(failure.reasons[0]).toContain("not found in catalog");
    expect(failure.alternatives).toHaveLength(0);
  });

  it("stops further checks when id is not found", () => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "ghost-model", effort: "ultracode" }],
      minimalRouting,
      minimalProviderConfig,
      "/phax-home/providers.json",
    );
    expect(result.failures[0]?.reasons).toHaveLength(1);
    expect(result.failures[0]?.reasons[0]).toContain("not found in catalog");
  });
});

describe("preflightPhaseModels — retired Mistral aliases", () => {
  it("refuses every phax alias id, against the built-in catalog", () => {
    const result = preflightPhaseModels(
      [
        { id: "phase-01", model: "phax-mistral-medium-3.5-low", effort: "low" },
        { id: "phase-02", model: "phax-mistral-medium-3.5-medium", effort: "medium" },
        { id: "phase-03", model: "phax-mistral-medium-3.5-max", effort: "max" },
        { id: "phase-04", model: "phax-mistral-medium-3.5-high", effort: "high" },
        { id: "phase-05", model: "phax-mistral-medium-3.5-off", effort: "off" },
        { id: "phase-06", model: "mistral-large-4-0", effort: "low" },
        { id: "phase-07", model: "mistral-large-4-0", effort: "high" },
      ],
      DEFAULT_MODEL_ROUTING,
      { providers: { ...DEFAULT_PROVIDER_CONFIG.providers, "mistral-vibe": vibeEnabled() } },
      "/phax-home/providers.json",
    );
    // Each alias contains `mistral`, so its failure also names the catalogued Mistral ids.
    const ids =
      "catalogued Mistral ids: mistral-5-0-flash, mistral-5-0-nano, mistral-large-4-0, mistral-medium-3.5";
    expect(result.failures.map((f) => [f.phaseId, f.reasons])).toEqual([
      ["phase-01", ['model id "phax-mistral-medium-3.5-low" not found in catalog', ids]],
      ["phase-02", ['model id "phax-mistral-medium-3.5-medium" not found in catalog', ids]],
      ["phase-03", ['model id "phax-mistral-medium-3.5-max" not found in catalog', ids]],
      ["phase-04", ['model id "phax-mistral-medium-3.5-high" not found in catalog', ids]],
      ["phase-05", ['model id "phax-mistral-medium-3.5-off" not found in catalog', ids]],
    ]);
  });

  it("refuses an effort mistral-medium-3.5 does not serve, offering off and high", () => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "mistral-medium-3.5", effort: "medium" }],
      DEFAULT_MODEL_ROUTING,
      { providers: { ...DEFAULT_PROVIDER_CONFIG.providers, "mistral-vibe": vibeEnabled() } },
      "/phax-home/providers.json",
    );
    expect(result.failures[0]?.reasons[0]).toBe(
      'effort "medium" is not supported by mistral-medium-3.5 (supports: off, high)',
    );
  });
});

function vibeEnabled(): ProviderConfig["providers"][string] {
  return { ...DEFAULT_PROVIDER_CONFIG.providers["mistral-vibe"]!, enabled: true };
}

describe("preflightPhaseModels — unsupported effort", () => {
  it("reports unsupported effort with alternatives listing supported efforts", () => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "claude-sonnet-4-6", effort: "ultracode" }],
      minimalRouting,
      minimalProviderConfig,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(1);
    const failure = result.failures[0]!;
    expect(failure.reasons[0]).toContain("ultracode");
    expect(failure.reasons[0]).toContain("not supported");
    expect(failure.alternatives).toHaveLength(1);
    expect(failure.alternatives[0]?.id).toBe("claude-sonnet-4-6");
    expect(failure.alternatives[0]?.efforts).toContain("medium");
  });

  it("includes the supported efforts in the reason message", () => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "claude-sonnet-4-6", effort: "xhigh" }],
      minimalRouting,
      minimalProviderConfig,
      "/phax-home/providers.json",
    );
    const reason = result.failures[0]?.reasons[0] ?? "";
    expect(reason).toContain("low, medium, high, max");
  });
});

describe("preflightPhaseModels — deprecated model", () => {
  const configWithDeprecated: ProviderConfig = {
    providers: {
      "claude-code": {
        enabled: true,
        executable: "claude",
        families: {
          "claude-sonnet": {
            models: [
              {
                id: "claude-sonnet-4-6",
                efforts: ["low", "medium", "high", "max"],
                status: "active",
              },
              {
                id: "claude-sonnet-4-5",
                efforts: ["low", "medium", "high"],
                status: "deprecated",
              },
            ],
          },
        },
      },
    },
  };

  it("reports deprecated model and lists active alternatives", () => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "claude-sonnet-4-5", effort: "medium" }],
      minimalRouting,
      configWithDeprecated,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(1);
    const failure = result.failures[0]!;
    expect(failure.reasons.some((r) => r.includes("deprecated"))).toBe(true);
    expect(failure.alternatives.some((a) => a.id === "claude-sonnet-4-6")).toBe(true);
  });

  it("omits deprecated entries from alternatives", () => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "claude-sonnet-4-5", effort: "medium" }],
      minimalRouting,
      configWithDeprecated,
      "/phax-home/providers.json",
    );
    const altIds = result.failures[0]?.alternatives.map((a) => a.id) ?? [];
    expect(altIds).not.toContain("claude-sonnet-4-5");
  });

  it("only lists active alternatives that support the requested effort", () => {
    const configNoMatch: ProviderConfig = {
      providers: {
        "claude-code": {
          enabled: true,
          executable: "claude",
          families: {
            "claude-sonnet": {
              models: [
                {
                  id: "claude-sonnet-4-6",
                  efforts: ["low", "medium"],
                  status: "active",
                },
                {
                  id: "claude-sonnet-4-5",
                  efforts: ["high"],
                  status: "deprecated",
                },
              ],
            },
          },
        },
      },
    };
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "claude-sonnet-4-5", effort: "high" }],
      minimalRouting,
      configNoMatch,
      "/phax-home/providers.json",
    );
    // claude-sonnet-4-6 only has low/medium, not high → no alternatives
    const altIds = result.failures[0]?.alternatives.map((a) => a.id) ?? [];
    expect(altIds).not.toContain("claude-sonnet-4-6");
  });
});

describe("preflightPhaseModels — disabled provider", () => {
  const disabledProviderConfig: ProviderConfig = {
    providers: {
      "codex-cli": {
        enabled: false,
        executable: "codex",
        families: {
          "openai-gpt": {
            models: [
              {
                id: "gpt-5.5",
                efforts: ["low", "medium", "high", "xhigh"],
                status: "active",
              },
            ],
          },
        },
      },
    },
  };

  const routingNoEquivalence: ModelRouting = {
    version: 2,
    providerPriority: ["codex-cli"],
    allowDowngrade: true,
    equivalence: {},
    requestedModelNormalization: {},
  };

  it("fails with the refusal's lines when the provider is disabled and nothing else serves it", () => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "gpt-5.5", effort: "medium" }],
      routingNoEquivalence,
      disabledProviderConfig,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]!.reasons).toEqual([
      "✗ `gpt-5.5 @ medium` cannot run, because no enabled provider serves it",
      "`codex-cli` serves it, and is disabled",
    ]);
    expect(result.failures[0]?.help).toBe(
      'help: enable one with `"enabled": true` under `"providers"` in `/phax-home/providers.json`',
    );
  });

  it("passes when the provider is disabled but an equivalence route exists", () => {
    // gpt-6-luna has equivalence to claude-haiku-5-5 in DEFAULT_MODEL_ROUTING,
    // and claude-code is enabled in DEFAULT_PROVIDER_CONFIG.
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "gpt-6-luna", effort: "medium" }],
      DEFAULT_MODEL_ROUTING,
      DEFAULT_PROVIDER_CONFIG,
      "/phax-home/providers.json",
    );
    // codex-cli is disabled in DEFAULT_PROVIDER_CONFIG, but there's an equivalence
    // route to claude-code which is enabled → no failure
    expect(result.failures).toHaveLength(0);
  });

  it("passes when allowDowngrade blocks the anchor but claude-code, enabled, is the terminal", () => {
    // relation: "upgrade" means the spoke (gpt-5.5) is BETTER than the Claude hub.
    // Routing from disabled codex-cli to its anchor inverts the relation: upgrade → downgrade.
    // allowDowngrade: false blocks the anchor, but claude-code is enabled, so its terminal
    // default serves the phase (no_equivalent), as execution routes it: no failure.
    const routingWithDowngrade: ModelRouting = {
      version: 2,
      providerPriority: ["codex-cli", "claude-code"],
      allowDowngrade: false,
      equivalence: {
        "gpt-5.5": {
          medium: { claude: "claude-sonnet-4-6", effort: "medium", relation: "upgrade" },
        },
      },
      requestedModelNormalization: {},
    };
    const configWithClaude: ProviderConfig = {
      providers: {
        "codex-cli": {
          enabled: false,
          executable: "codex",
          families: {
            "openai-gpt": {
              models: [{ id: "gpt-5.5", efforts: ["medium"], status: "active" }],
            },
          },
        },
        "claude-code": {
          enabled: true,
          executable: "claude",
          families: {
            "claude-sonnet": {
              models: [
                {
                  id: "claude-sonnet-4-6",
                  efforts: ["low", "medium", "high", "max"],
                  status: "active",
                },
              ],
            },
          },
        },
      },
    };
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "gpt-5.5", effort: "medium" }],
      routingWithDowngrade,
      configWithClaude,
      "/phax-home/providers.json",
    );
    expect(result.failures).toEqual([]);
  });

  it("passes when allowDowngrade is false but the equivalence is equivalent (not downgrade)", () => {
    const routingEquiv: ModelRouting = {
      version: 2,
      providerPriority: ["codex-cli", "claude-code"],
      allowDowngrade: false,
      equivalence: {
        "gpt-5.5": {
          medium: { claude: "claude-sonnet-4-6", effort: "medium", relation: "equivalent" },
        },
      },
      requestedModelNormalization: {},
    };
    const configWithClaude: ProviderConfig = {
      providers: {
        "codex-cli": {
          enabled: false,
          executable: "codex",
          families: {
            "openai-gpt": {
              models: [{ id: "gpt-5.5", efforts: ["medium"], status: "active" }],
            },
          },
        },
        "claude-code": {
          enabled: true,
          executable: "claude",
          families: {
            "claude-sonnet": {
              models: [
                {
                  id: "claude-sonnet-4-6",
                  efforts: ["low", "medium", "high", "max"],
                  status: "active",
                },
              ],
            },
          },
        },
      },
    };
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "gpt-5.5", effort: "medium" }],
      routingEquiv,
      configWithClaude,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(0);
  });

  it("fails a phase naming the deprecated gpt-5.6-terra", () => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "gpt-5.6-terra", effort: "high" }],
      DEFAULT_MODEL_ROUTING,
      DEFAULT_PROVIDER_CONFIG,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]?.reasons.some((r) => r.includes("deprecated"))).toBe(true);
  });

  it("fails a claude-fable-5 phase when only codex is enabled: its only codex anchor is deprecated", () => {
    const codexOnly: ProviderConfig = {
      providers: {
        ...DEFAULT_PROVIDER_CONFIG.providers,
        "claude-code": { ...DEFAULT_PROVIDER_CONFIG.providers["claude-code"]!, enabled: false },
        "codex-cli": { ...DEFAULT_PROVIDER_CONFIG.providers["codex-cli"]!, enabled: true },
      },
    };
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "claude-fable-5", effort: "high" }],
      DEFAULT_MODEL_ROUTING,
      codexOnly,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]?.reasons).toEqual([
      "✗ `claude-fable-5 @ high` cannot run, because no enabled provider serves it",
      "`claude-code` serves it, and is disabled",
    ]);
    expect(result.failures[0]?.help).toBe(
      'help: enable one with `"enabled": true` under `"providers"` in `/phax-home/providers.json`',
    );
  });

  it("passes a claude-fable-5-2 phase when only codex is enabled (gpt-6.2-astra route)", () => {
    const codexOnly: ProviderConfig = {
      providers: {
        ...DEFAULT_PROVIDER_CONFIG.providers,
        "claude-code": { ...DEFAULT_PROVIDER_CONFIG.providers["claude-code"]!, enabled: false },
        "codex-cli": { ...DEFAULT_PROVIDER_CONFIG.providers["codex-cli"]!, enabled: true },
      },
    };
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "claude-fable-5-2", effort: "high" }],
      DEFAULT_MODEL_ROUTING,
      codexOnly,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(0);
  });

  it("passes for gpt-6-astra/ultra when codex is disabled and allowDowngrade is false (spoke→hub is an upgrade)", () => {
    const routing: ModelRouting = {
      ...DEFAULT_MODEL_ROUTING,
      allowDowngrade: false,
    };
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "gpt-6-astra", effort: "ultra" }],
      routing,
      DEFAULT_PROVIDER_CONFIG,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(0);
  });
});

describe("preflightPhaseModels — multiple failures per phase", () => {
  it("accumulates multiple reasons for the same phase", () => {
    const configWithDeprecatedAndBadEffort: ProviderConfig = {
      providers: {
        "claude-code": {
          enabled: true,
          executable: "claude",
          families: {
            "claude-sonnet": {
              models: [
                {
                  id: "claude-sonnet-4-5",
                  efforts: ["low", "medium"],
                  status: "deprecated",
                },
                {
                  id: "claude-sonnet-4-6",
                  efforts: ["low", "medium", "high", "max"],
                  status: "active",
                },
              ],
            },
          },
        },
      },
    };
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "claude-sonnet-4-5", effort: "xhigh" }],
      minimalRouting,
      configWithDeprecatedAndBadEffort,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(1);
    const failure = result.failures[0]!;
    expect(failure.reasons.length).toBeGreaterThanOrEqual(2);
    expect(failure.reasons.some((r) => r.includes("xhigh"))).toBe(true);
    expect(failure.reasons.some((r) => r.includes("deprecated"))).toBe(true);
  });
});

describe("preflightPhaseModels — empty phases", () => {
  it("returns empty failures for an empty phase list", () => {
    const result = preflightPhaseModels(
      [],
      minimalRouting,
      minimalProviderConfig,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(0);
  });
});

describe("preflightPhaseModels — by-name entries", () => {
  const mistralConfig: ProviderConfig = {
    providers: {
      "claude-code": {
        enabled: true,
        executable: "claude",
        families: {
          "claude-sonnet": {
            models: [
              { id: "claude-sonnet-4-6", efforts: ["low", "medium", "high"], status: "active" },
            ],
          },
        },
      },
      "mistral-vibe": {
        enabled: true,
        executable: "vibe",
        families: {
          "mistral-large": {
            models: [
              { id: "mistral-large-4-0", efforts: ["off", "high"], status: "by-name" },
              { id: "mistral-large-old", efforts: ["off"], status: "deprecated" },
            ],
          },
          "mistral-medium": {
            models: [
              { id: "mistral-medium-3.6", efforts: ["high"], status: "active" },
              { id: "mistral-medium-3.5", efforts: ["off", "high"], status: "deprecated" },
            ],
          },
        },
      },
    },
  };

  it("accepts a by-name entry like an active one", () => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "mistral-large-4-0", effort: "high" }],
      minimalRouting,
      mistralConfig,
      "/phax-home/providers.json",
    );
    expect(result.failures).toEqual([]);
  });

  it("offers the provider's non-deprecated entries of other families for a deprecated model", () => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "mistral-medium-3.5", effort: "off" }],
      minimalRouting,
      mistralConfig,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]?.reasons).toEqual(['model "mistral-medium-3.5" is deprecated']);
    // mistral-medium-3.6 does not serve `off`, so the same family offers nothing.
    // The by-name Large entry comes with all its efforts; a deprecated entry never.
    expect(result.failures[0]?.alternatives).toEqual([
      { id: "mistral-large-4-0", family: "mistral-large", efforts: ["off", "high"] },
    ]);
  });

  it("lists the same-family active entries before the other families", () => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "mistral-medium-3.5", effort: "high" }],
      minimalRouting,
      mistralConfig,
      "/phax-home/providers.json",
    );
    expect(result.failures[0]?.alternatives.map((a) => a.id)).toEqual([
      "mistral-medium-3.6",
      "mistral-large-4-0",
    ]);
  });
});
