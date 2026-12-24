import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import { resolveModel, unfilteredRouting } from "../../../src/domain/routing/resolve.js";
import { resolvedModel, withProviderEnabled } from "../../helpers/resolution.js";
import type { ModelRouting } from "../../../src/schemas/modelRouting.js";
import type { ProviderConfig } from "../../../src/schemas/providerConfig.js";

const claudeOnly: ModelRouting = {
  ...DEFAULT_MODEL_ROUTING,
  providerPriority: ["claude-code"],
};

const mistralPriority: ModelRouting = {
  ...DEFAULT_MODEL_ROUTING,
  providerPriority: ["mistral-vibe", "codex-cli", "claude-code"],
};

const codexPriority: ModelRouting = {
  ...DEFAULT_MODEL_ROUTING,
  providerPriority: ["codex-cli", "claude-code"],
};

const allEnabled: ProviderConfig = {
  providers: {
    ...DEFAULT_PROVIDER_CONFIG.providers,
    "mistral-vibe": { ...DEFAULT_PROVIDER_CONFIG.providers["mistral-vibe"]!, enabled: true },
    "codex-cli": { ...DEFAULT_PROVIDER_CONFIG.providers["codex-cli"]!, enabled: true },
  },
};

// Every provider enabled, with mistral-medium-3.5 still active as a providers.json
// written before the 2026-12-01 refresh lists it: the built-in catalog has no
// active Vibe spoke, so Claude → Vibe translation is exercised on this one.
const allEnabledActiveMedium: ProviderConfig = {
  providers: {
    ...allEnabled.providers,
    "mistral-vibe": {
      enabled: true,
      executable: "vibe",
      families: {
        "mistral-medium": {
          models: [{ id: "mistral-medium-3.5", efforts: ["off", "high"], status: "active" }],
        },
      },
    },
  },
};

describe("resolveModel — native same-family passthrough", () => {
  it("Claude request on claude-code runs the versioned id directly (exact)", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "medium" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.requested.family).toBe("claude-sonnet");
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.selected.concreteModel).toBe("claude-sonnet-4-6");
    expect(result.selected.thinking).toBe("medium");
    expect(result.relationship).toBe("exact");
  });

  it("Opus request on claude-code preserves the requested effort (exact)", () => {
    const result = resolvedModel(
      { model: "claude-opus-4-8", effort: "ultracode" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-opus");
    expect(result.selected.concreteModel).toBe("claude-opus-4-8");
    expect(result.selected.thinking).toBe("ultracode");
    expect(result.relationship).toBe("exact");
  });

  it("clamps a Sonnet request whose effort is not in the entry's efforts (equivalent)", () => {
    // claude-sonnet-4-6 supports low/medium/high/max but not xhigh; nearest is high.
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "xhigh" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.selected.thinking).toBe("high");
    expect(result.relationship).toBe("equivalent");
  });

  it("clean-install default resolves same-family Claude natively (mistral/codex disabled)", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "medium" },
      DEFAULT_MODEL_ROUTING,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.relationship).toBe("exact");
  });

  it("resolves a spoke id on its own spoke provider natively (exact)", () => {
    const result = resolvedModel(
      { model: "gpt-6-luna", effort: "medium" },
      codexPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("codex-cli");
    expect(result.selected.family).toBe("openai-gpt");
    expect(result.selected.concreteModel).toBe("gpt-6-luna");
    expect(result.selected.thinking).toBe("medium");
    expect(result.relationship).toBe("exact");
  });
});

describe("resolveModel — cross-family translation via the Claude hub", () => {
  it("claude-sonnet-5-5/medium translates to codex-cli/gpt-6.1-terra/medium (upgrade)", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-5-5", effort: "medium" },
      codexPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("codex-cli");
    expect(result.selected.family).toBe("openai-gpt");
    expect(result.selected.concreteModel).toBe("gpt-6.1-terra");
    expect(result.selected.thinking).toBe("medium");
    expect(result.relationship).toBe("upgrade");
  });

  it("claude-sonnet/high with mistral priority selects mistral's high alias (equivalent)", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "high" },
      mistralPriority,
      allEnabledActiveMedium,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("mistral-vibe");
    expect(result.selected.family).toBe("mistral-medium");
    expect(result.selected.concreteModel).toBe("mistral-medium-3.5");
    expect(result.selected.thinking).toBe("high");
    expect(result.relationship).toBe("equivalent");
  });

  it("claude-sonnet/medium with mistral priority never shifts onto mistral's high alias", () => {
    // q-hub-exact, exact-only: mistral-medium-3.5 has no edge on Sonnet 4.6 at medium.
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "medium" },
      mistralPriority,
      allEnabledActiveMedium,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.concreteModel).toBe("claude-sonnet-4-6");
    expect(result.selected.thinking).toBe("medium");
    expect(result.relationship).toBe("exact");
  });

  it("claude-sonnet-4-6 reaches no spoke on the built-in catalog: its spokes are deprecated", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "high" },
      mistralPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.concreteModel).toBe("claude-sonnet-4-6");
    expect(result.relationship).toBe("exact");
  });

  it("claude-opus/medium translates to codex-cli/gpt-6.2-sol/medium via the hub (upgrade)", () => {
    const result = resolvedModel(
      { model: "claude-opus-5-5", effort: "medium" },
      codexPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("codex-cli");
    expect(result.selected.family).toBe("openai-gpt");
    expect(result.selected.concreteModel).toBe("gpt-6.2-sol");
    expect(result.selected.thinking).toBe("medium");
    expect(result.relationship).toBe("upgrade");
  });

  it("gpt-5.5/medium with codex-cli disabled runs claude-sonnet-4-6/medium through its anchor", () => {
    // gpt-5.5 medium is anchored to claude-sonnet-4-6/medium (equivalent).
    const codexOff = withProviderEnabled(allEnabled, "codex-cli", false);
    const result = resolvedModel(
      { model: "gpt-5.5", effort: "medium" },
      claudeOnly,
      codexOff,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.selected.concreteModel).toBe("claude-sonnet-4-6");
    expect(result.selected.thinking).toBe("medium");
    // spoke→hub inverts the stored relation; equivalent is self-inverse.
    expect(result.relationship).toBe("equivalent");
    expect(result.route).toEqual({
      kind: "anchor",
      anchor: { model: "claude-sonnet-4-6", effort: "medium" },
      toAnchor: "equivalent",
      fromAnchor: "exact",
    });
  });

  it("gpt-5.5/medium with codex-cli enabled runs on codex-cli whatever the priority says", () => {
    // A spoke request whose own provider is enabled runs there natively: gpt-5.5 is
    // deprecated, so its family's first active entry is picked.
    const result = resolvedModel(
      { model: "gpt-5.5", effort: "medium" },
      claudeOnly,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("codex-cli");
    expect(result.route).toEqual({ kind: "direct" });
  });
});

describe("resolveModel — Claude Fable 5.1, Opus 5.5 and Opus 5 native resolution", () => {
  it("claude-opus-5-5/xhigh resolves natively on claude-code (exact)", () => {
    const result = resolvedModel(
      { model: "claude-opus-5-5", effort: "xhigh" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-opus");
    expect(result.selected.concreteModel).toBe("claude-opus-5-5");
    expect(result.selected.thinking).toBe("xhigh");
    expect(result.relationship).toBe("exact");
  });

  it("claude-opus-5/xhigh resolves natively on claude-code (exact)", () => {
    const result = resolvedModel(
      { model: "claude-opus-5", effort: "xhigh" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-opus");
    expect(result.selected.concreteModel).toBe("claude-opus-5");
    expect(result.selected.thinking).toBe("xhigh");
    expect(result.relationship).toBe("exact");
  });

  it("claude-fable-5-1/ultracode resolves natively on claude-code (exact)", () => {
    const result = resolvedModel(
      { model: "claude-fable-5-1", effort: "ultracode" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-fable");
    expect(result.selected.concreteModel).toBe("claude-fable-5-1");
    expect(result.selected.thinking).toBe("ultracode");
    expect(result.relationship).toBe("exact");
  });

  it("claude-opus-4-8/ultracode still resolves to itself by exact id, despite not being first in family order", () => {
    const result = resolvedModel(
      { model: "claude-opus-4-8", effort: "ultracode" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-opus");
    expect(result.selected.concreteModel).toBe("claude-opus-4-8");
    expect(result.selected.thinking).toBe("ultracode");
    expect(result.relationship).toBe("exact");
  });

  it("claude-sonnet-4-6/medium still resolves to itself by exact id, despite not being first in family order", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "medium" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.selected.concreteModel).toBe("claude-sonnet-4-6");
    expect(result.selected.thinking).toBe("medium");
    expect(result.relationship).toBe("exact");
  });
});

describe("resolveModel — alias resolution picks the newest-first entry", () => {
  it.each([
    ["claude-opus-5-6", "claude-opus", "high"],
    ["claude-sonnet-5-6", "claude-sonnet", "medium"],
    ["claude-opus-5-5", "claude-opus", "xhigh"],
    ["claude-sonnet-5-5", "claude-sonnet", "medium"],
  ] as const)("%s/%s resolves exactly to itself on claude-code", (model, family, effort) => {
    const result = resolvedModel(
      { model, effort },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe(family);
    expect(result.selected.concreteModel).toBe(model);
    expect(result.relationship).toBe("exact");
  });

  it("opus/high resolves to claude-opus-5-6 via requestedModelNormalization", () => {
    const result = resolvedModel(
      { model: "opus", effort: "high" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-opus");
    expect(result.selected.concreteModel).toBe("claude-opus-5-6");
    expect(result.selected.thinking).toBe("high");
    expect(result.relationship).toBe("equivalent");
  });

  it("sonnet/medium resolves to claude-sonnet-5-6 via requestedModelNormalization", () => {
    const result = resolvedModel(
      { model: "sonnet", effort: "medium" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.selected.concreteModel).toBe("claude-sonnet-5-6");
    expect(result.selected.thinking).toBe("medium");
    expect(result.relationship).toBe("equivalent");
  });

  it("claude-sonnet-5-5/medium resolves exactly to claude-code claude-sonnet-5-5", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-5-5", effort: "medium" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.selected.concreteModel).toBe("claude-sonnet-5-5");
    expect(result.selected.thinking).toBe("medium");
    expect(result.relationship).toBe("exact");
  });

  it("claude-sonnet-5/medium keeps its own exact resolution after Sonnet 5.5 is added", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-5", effort: "medium" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.concreteModel).toBe("claude-sonnet-5");
    expect(result.selected.thinking).toBe("medium");
    expect(result.relationship).toBe("exact");
  });

  it("haiku/medium resolves to claude-haiku-5-5 via requestedModelNormalization", () => {
    const result = resolvedModel(
      { model: "haiku", effort: "medium" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-haiku");
    expect(result.selected.concreteModel).toBe("claude-haiku-5-5");
    expect(result.selected.thinking).toBe("medium");
    expect(result.relationship).toBe("equivalent");
  });

  it("haiku/none clamps to claude-haiku-5-5 at low (Haiku 5.5 has no none)", () => {
    const result = resolvedModel(
      { model: "haiku", effort: "none" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.concreteModel).toBe("claude-haiku-5-5");
    expect(result.selected.thinking).toBe("low");
    expect(result.relationship).toBe("equivalent");
  });

  it("claude-haiku-5-5/low resolves exactly", () => {
    const result = resolvedModel(
      { model: "claude-haiku-5-5", effort: "low" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.concreteModel).toBe("claude-haiku-5-5");
    expect(result.selected.thinking).toBe("low");
    expect(result.relationship).toBe("exact");
  });

  it("claude-haiku-4-5-20251001/none keeps its own exact resolution after Haiku 5.5 is added", () => {
    const result = resolvedModel(
      { model: "claude-haiku-4-5-20251001", effort: "none" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.concreteModel).toBe("claude-haiku-4-5-20251001");
    expect(result.selected.thinking).toBe("none");
    expect(result.relationship).toBe("exact");
  });

  it("the undated claude-haiku-4-5/none resolves by heuristic to claude-haiku-5-5 at low", () => {
    const result = resolvedModel(
      { model: "claude-haiku-4-5", effort: "none" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.concreteModel).toBe("claude-haiku-5-5");
    expect(result.selected.thinking).toBe("low");
    expect(result.relationship).toBe("equivalent");
  });

  it("fable/high resolves to claude-fable-5-2 via requestedModelNormalization", () => {
    const result = resolvedModel(
      { model: "fable", effort: "high" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-fable");
    expect(result.selected.concreteModel).toBe("claude-fable-5-2");
    expect(result.selected.thinking).toBe("high");
    expect(result.relationship).toBe("equivalent");
  });
});

describe("resolveModel — GPT-6 Astra anchored to Opus 5.5, GPT-6.2 Astra to Fable 5.2", () => {
  it("gpt-6-astra/ultra resolves natively on codex-cli when codex is first and enabled (exact)", () => {
    const result = resolvedModel(
      { model: "gpt-6-astra", effort: "ultra" },
      codexPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("codex-cli");
    expect(result.selected.family).toBe("openai-gpt");
    expect(result.selected.concreteModel).toBe("gpt-6-astra");
    expect(result.selected.thinking).toBe("ultra");
    expect(result.relationship).toBe("exact");
  });

  it("gpt-6-astra/high falls back to claude-opus-5-5/high when codex is disabled (downgrade)", () => {
    const result = resolvedModel(
      { model: "gpt-6-astra", effort: "high" },
      DEFAULT_MODEL_ROUTING,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-opus");
    expect(result.selected.concreteModel).toBe("claude-opus-5-5");
    expect(result.selected.thinking).toBe("high");
    expect(result.relationship).toBe("downgrade");
  });

  it.each([true, false])(
    "claude-fable-5-2/high routes to codex-cli/gpt-6.3-astra/high (equivalent) when allowDowngrade=%s",
    (allowDowngrade) => {
      const routing: ModelRouting = {
        ...DEFAULT_MODEL_ROUTING,
        providerPriority: ["codex-cli", "claude-code"],
        allowDowngrade,
      };
      const result = resolvedModel(
        { model: "claude-fable-5-2", effort: "high" },
        routing,
        allEnabled,
        unfilteredRouting("catalog-preflight"),
      );
      expect(result.selected.provider).toBe("codex-cli");
      expect(result.selected.family).toBe("openai-gpt");
      expect(result.selected.concreteModel).toBe("gpt-6.3-astra");
      expect(result.selected.thinking).toBe("high");
      expect(result.relationship).toBe("equivalent");
    },
  );

  it("claude-fable-5-2/low routes to gpt-6.3-astra (downgrade) when allowDowngrade=true", () => {
    const routing: ModelRouting = {
      ...DEFAULT_MODEL_ROUTING,
      providerPriority: ["codex-cli", "claude-code"],
      allowDowngrade: true,
    };
    const result = resolvedModel(
      { model: "claude-fable-5-2", effort: "low" },
      routing,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("codex-cli");
    expect(result.selected.concreteModel).toBe("gpt-6.3-astra");
    expect(result.selected.thinking).toBe("low");
    expect(result.relationship).toBe("downgrade");
  });

  it("claude-fable-5-2/low stays on claude-code when allowDowngrade=false", () => {
    const routing: ModelRouting = {
      ...DEFAULT_MODEL_ROUTING,
      providerPriority: ["codex-cli", "claude-code"],
      allowDowngrade: false,
    };
    const result = resolvedModel(
      { model: "claude-fable-5-2", effort: "low" },
      routing,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.concreteModel).toBe("claude-fable-5-2");
    expect(result.relationship).toBe("exact");
  });

  it.each([
    ["claude-opus-5-6", "high"],
    ["claude-sonnet-5-6", "medium"],
  ] as const)("%s/%s stays on claude-code exact with codex first", (model, effort) => {
    const routing: ModelRouting = {
      ...DEFAULT_MODEL_ROUTING,
      providerPriority: ["codex-cli", "claude-code"],
      allowDowngrade: true,
    };
    const result = resolvedModel(
      { model, effort },
      routing,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.concreteModel).toBe(model);
    expect(result.relationship).toBe("exact");
  });

  it("gpt-6.3-astra/medium falls back to claude-fable-5-2/medium when codex is disabled (equivalent)", () => {
    const result = resolvedModel(
      { model: "gpt-6.3-astra", effort: "medium" },
      DEFAULT_MODEL_ROUTING,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.concreteModel).toBe("claude-fable-5-2");
    expect(result.selected.thinking).toBe("medium");
    expect(result.relationship).toBe("equivalent");
  });
});

describe("resolveModel — GPT-6.2 Sol, GPT-6.1 Terra, GPT-6 Sol and Luna", () => {
  it("claude-opus-5-5/high routes to codex-cli/gpt-6.2-sol/high when allowDowngrade=true (upgrade)", () => {
    const routing: ModelRouting = {
      ...DEFAULT_MODEL_ROUTING,
      providerPriority: ["codex-cli", "claude-code"],
      allowDowngrade: true,
    };
    const result = resolvedModel(
      { model: "claude-opus-5-5", effort: "high" },
      routing,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("codex-cli");
    expect(result.selected.family).toBe("openai-gpt");
    expect(result.selected.concreteModel).toBe("gpt-6.2-sol");
    expect(result.selected.thinking).toBe("high");
    expect(result.relationship).toBe("upgrade");
  });

  it("claude-opus-5-5/max stays on claude-code when allowDowngrade=false (gpt-6.2-sol is a downgrade)", () => {
    const routing: ModelRouting = {
      ...DEFAULT_MODEL_ROUTING,
      providerPriority: ["codex-cli", "claude-code"],
      allowDowngrade: false,
    };
    const result = resolvedModel(
      { model: "claude-opus-5-5", effort: "max" },
      routing,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-opus");
    expect(result.selected.concreteModel).toBe("claude-opus-5-5");
    expect(result.selected.thinking).toBe("max");
    expect(result.relationship).toBe("exact");
  });

  it("claude-haiku-5-5/medium routes to codex-cli/gpt-6-luna/medium (downgrade)", () => {
    const result = resolvedModel(
      { model: "claude-haiku-5-5", effort: "medium" },
      codexPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("codex-cli");
    expect(result.selected.family).toBe("openai-gpt");
    expect(result.selected.concreteModel).toBe("gpt-6-luna");
    expect(result.selected.thinking).toBe("medium");
    expect(result.relationship).toBe("downgrade");
  });

  it("claude-sonnet-5-5/xhigh routes to codex-cli/gpt-6.1-terra/xhigh when allowDowngrade=true", () => {
    const routing: ModelRouting = {
      ...DEFAULT_MODEL_ROUTING,
      providerPriority: ["codex-cli", "claude-code"],
      allowDowngrade: true,
    };
    const result = resolvedModel(
      { model: "claude-sonnet-5-5", effort: "xhigh" },
      routing,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("codex-cli");
    expect(result.selected.family).toBe("openai-gpt");
    expect(result.selected.concreteModel).toBe("gpt-6.1-terra");
    expect(result.selected.thinking).toBe("xhigh");
    expect(result.relationship).toBe("downgrade");
  });

  it("claude-sonnet-5-5/xhigh stays on claude-code when allowDowngrade=false", () => {
    const routing: ModelRouting = {
      ...DEFAULT_MODEL_ROUTING,
      providerPriority: ["codex-cli", "claude-code"],
      allowDowngrade: false,
    };
    const result = resolvedModel(
      { model: "claude-sonnet-5-5", effort: "xhigh" },
      routing,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.selected.concreteModel).toBe("claude-sonnet-5-5");
    expect(result.selected.thinking).toBe("xhigh");
    expect(result.relationship).toBe("exact");
  });

  it.each([true, false])(
    "claude-sonnet-5-5/high routes to gpt-6.1-terra (equivalent) when allowDowngrade=%s",
    (allowDowngrade) => {
      const routing: ModelRouting = {
        ...DEFAULT_MODEL_ROUTING,
        providerPriority: ["codex-cli", "claude-code"],
        allowDowngrade,
      };
      const result = resolvedModel(
        { model: "claude-sonnet-5-5", effort: "high" },
        routing,
        allEnabled,
        unfilteredRouting("catalog-preflight"),
      );
      expect(result.selected.provider).toBe("codex-cli");
      expect(result.selected.concreteModel).toBe("gpt-6.1-terra");
      expect(result.selected.thinking).toBe("high");
      expect(result.relationship).toBe("equivalent");
    },
  );

  it("claude-sonnet-5-5/medium routes to gpt-6.1-terra even when allowDowngrade=false (upgrade)", () => {
    const routing: ModelRouting = {
      ...DEFAULT_MODEL_ROUTING,
      providerPriority: ["codex-cli", "claude-code"],
      allowDowngrade: false,
    };
    const result = resolvedModel(
      { model: "claude-sonnet-5-5", effort: "medium" },
      routing,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("codex-cli");
    expect(result.selected.family).toBe("openai-gpt");
    expect(result.selected.concreteModel).toBe("gpt-6.1-terra");
    expect(result.selected.thinking).toBe("medium");
    expect(result.relationship).toBe("upgrade");
  });

  it("gpt-6-sol/max falls back to claude-opus-5/max when codex is disabled (equivalent)", () => {
    const result = resolvedModel(
      { model: "gpt-6-sol", effort: "max" },
      DEFAULT_MODEL_ROUTING,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-opus");
    expect(result.selected.concreteModel).toBe("claude-opus-5");
    expect(result.selected.thinking).toBe("max");
    expect(result.relationship).toBe("equivalent");
  });

  it("gpt-6.1-terra/medium falls back to claude-sonnet-5-5/medium when codex is disabled (downgrade)", () => {
    const result = resolvedModel(
      { model: "gpt-6.1-terra", effort: "medium" },
      DEFAULT_MODEL_ROUTING,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.selected.concreteModel).toBe("claude-sonnet-5-5");
    expect(result.selected.thinking).toBe("medium");
    expect(result.relationship).toBe("downgrade");
  });
});

describe("resolveModel — allowDowngrade floor", () => {
  it("skips a downgrade edge when allowDowngrade=false, falling to claude-code native", () => {
    const routing: ModelRouting = {
      ...DEFAULT_MODEL_ROUTING,
      providerPriority: ["codex-cli", "claude-code"],
      allowDowngrade: false,
      equivalence: {
        ...DEFAULT_MODEL_ROUTING.equivalence,
        "gpt-6-astra": {
          ...DEFAULT_MODEL_ROUTING.equivalence["gpt-6-astra"]!,
          xhigh: { claude: "claude-opus-4-8", effort: "max", relation: "downgrade" },
        },
      },
    };
    const result = resolvedModel(
      { model: "claude-opus-4-8", effort: "max" },
      routing,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-opus");
    expect(result.relationship).toBe("exact");
  });

  it("honours a downgrade edge when allowDowngrade=true", () => {
    const routing: ModelRouting = {
      ...DEFAULT_MODEL_ROUTING,
      providerPriority: ["codex-cli", "claude-code"],
      allowDowngrade: true,
      equivalence: {
        ...DEFAULT_MODEL_ROUTING.equivalence,
        "gpt-6-astra": {
          ...DEFAULT_MODEL_ROUTING.equivalence["gpt-6-astra"]!,
          xhigh: { claude: "claude-opus-4-8", effort: "max", relation: "downgrade" },
        },
      },
    };
    const result = resolvedModel(
      { model: "claude-opus-4-8", effort: "max" },
      routing,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("codex-cli");
    expect(result.selected.family).toBe("openai-gpt");
    expect(result.selected.thinking).toBe("xhigh");
    expect(result.relationship).toBe("downgrade");
  });

  it("skips a no_equivalent edge when allowDowngrade=false", () => {
    // Opus/ultracode has no gpt-5.5 anchor in the default table → codex-cli
    // fails to translate and we fall through to claude-code.
    const result = resolvedModel(
      { model: "claude-opus-4-8", effort: "ultracode" },
      { ...codexPriority, allowDowngrade: false },
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-opus");
    expect(result.selected.thinking).toBe("ultracode");
    expect(result.relationship).toBe("exact");
  });
});

describe("resolveModel — claude-code is the terminal only while enabled", () => {
  const claudeOff = withProviderEnabled(DEFAULT_PROVIDER_CONFIG, "claude-code", false);

  it("refuses a Claude request no enabled provider serves, naming claude-code as its own", () => {
    const outcome = resolveModel(
      { model: "claude-sonnet-5-5", effort: "medium" },
      mistralPriority,
      claudeOff,
      unfilteredRouting("catalog-preflight"),
    );
    expect(outcome).toEqual({
      kind: "refused",
      refusal: {
        cause: "disabled",
        requested: { model: "claude-sonnet-5-5", family: "claude-sonnet", effort: "medium" },
        anchor: null,
        blocked: [
          { role: "own", provider: "claude-code", model: "claude-sonnet-5-5", effort: "medium" },
          { role: "linked", provider: "codex-cli", model: "gpt-6.1-terra", effort: "medium" },
        ],
        skippedForSecurity: [],
      },
    });
  });

  it("refuses an alias with claude-code off, naming the family's current entry", () => {
    const outcome = resolveModel(
      { model: "opus", effort: "high" },
      claudeOnly,
      claudeOff,
      unfilteredRouting("catalog-preflight"),
    );
    expect(
      outcome.kind === "refused" &&
        outcome.refusal.cause === "disabled" &&
        outcome.refusal.blocked[0],
    ).toEqual({
      role: "own",
      provider: "claude-code",
      model: "claude-opus-5-6",
      effort: "high",
    });
  });
});

describe("resolveModel — terminal claude-code fallback", () => {
  it("skips a disabled provider even when its family entry exists", () => {
    // mistral-vibe is disabled in DEFAULT_PROVIDER_CONFIG; the walk falls
    // through to claude-code native.
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "medium" },
      mistralPriority,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.relationship).toBe("exact");
  });

  it("falls to claude-code when every non-Claude provider is disabled", () => {
    const result = resolvedModel(
      { model: "claude-opus-4-8", effort: "ultracode" },
      mistralPriority,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-opus");
    expect(result.selected.thinking).toBe("ultracode");
    expect(result.relationship).toBe("exact");
  });

  it("routes unknown ids through the substring heuristic to claude-code", () => {
    const result = resolvedModel(
      { model: "totally-unknown-model", effort: "medium" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    // Unknown id → familyOfId misses, fallback: claude-sonnet, newest-first entry.
    expect(result.requested.family).toBe("claude-sonnet");
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.selected.concreteModel).toBe("claude-sonnet-5-6");
  });

  it("preserves selected family when heuristic matches (e.g., unknown opus id)", () => {
    const result = resolvedModel(
      { model: "claude-opus-9-9", effort: "high" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.requested.family).toBe("claude-opus");
    expect(result.selected.family).toBe("claude-opus");
    // Requested id not in catalog → equivalent (substitution), newest-first entry.
    expect(result.selected.concreteModel).toBe("claude-opus-5-6");
    expect(result.relationship).toBe("equivalent");
  });
});

describe("resolveModel — reason and skippedForSecurity", () => {
  it("mentions the selected provider and family in the reason", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "high" },
      mistralPriority,
      allEnabledActiveMedium,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.reason).toMatch(/mistral-vibe/);
    expect(result.reason).toMatch(/equivalent/);
  });

  it("omits skippedForSecurity when no securityFilter is supplied", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "medium" },
      mistralPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.skippedForSecurity).toBeUndefined();
    expect(result.reason).not.toMatch(/Skipped for security/);
  });
});

describe("resolveModel — by-name entries", () => {
  const byNameConfig = (
    largeStatus: "active" | "by-name",
    mistralEnabled: boolean,
  ): ProviderConfig => ({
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
        enabled: mistralEnabled,
        executable: "vibe",
        families: {
          "mistral-large": {
            models: [
              { id: "mistral-large-4-0", efforts: ["off", "high"], status: largeStatus },
              { id: "mistral-large-3-0", efforts: ["off", "high"], status: "active" },
            ],
          },
        },
      },
    },
  });

  const byNameRouting = (allowDowngrade: boolean): ModelRouting => ({
    version: 2,
    providerPriority: ["mistral-vibe", "claude-code"],
    allowDowngrade,
    equivalence: {
      "mistral-large-4-0": {
        off: { claude: "claude-haiku-5-5", effort: "low", relation: "downgrade" },
        high: { claude: "claude-haiku-5-5", effort: "high", relation: "downgrade" },
      },
    },
    requestedModelNormalization: { large: "mistral-large" },
  });

  const claudeEfforts = ["low", "medium", "high", "max"] as const;
  const cases = claudeEfforts.flatMap((effort) =>
    [true, false].map((allowDowngrade) => ({ effort, allowDowngrade })),
  );

  it.each(cases)(
    "a Claude request at $effort (allowDowngrade $allowDowngrade) never reaches the by-name spoke",
    ({ effort, allowDowngrade }) => {
      const result = resolvedModel(
        { model: "claude-haiku-5-5", effort },
        byNameRouting(allowDowngrade),
        byNameConfig("by-name", true),
        unfilteredRouting("catalog-preflight"),
      );
      expect(result.selected.concreteModel).not.toBe("mistral-large-4-0");
      expect(result.selected.provider).toBe("claude-code");
      expect(result.selected.concreteModel).toBe("claude-haiku-5-5");
    },
  );

  it("the same spoke, active, is reached from Claude (control for the table above)", () => {
    const result = resolvedModel(
      { model: "claude-haiku-5-5", effort: "high" },
      byNameRouting(true),
      byNameConfig("active", true),
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("mistral-vibe");
    expect(result.selected.concreteModel).toBe("mistral-large-4-0");
  });

  it("a by-name entry named by its own id resolves to itself exactly", () => {
    const result = resolvedModel(
      { model: "mistral-large-4-0", effort: "high" },
      byNameRouting(false),
      byNameConfig("by-name", true),
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("mistral-vibe");
    expect(result.selected.family).toBe("mistral-large");
    expect(result.selected.concreteModel).toBe("mistral-large-4-0");
    expect(result.selected.thinking).toBe("high");
    expect(result.relationship).toBe("exact");
  });

  it("a by-name entry falls back to its Claude anchor when its provider is disabled", () => {
    const result = resolvedModel(
      { model: "mistral-large-4-0", effort: "high" },
      byNameRouting(false),
      byNameConfig("by-name", false),
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-haiku");
    expect(result.selected.concreteModel).toBe("claude-haiku-5-5");
    expect(result.selected.thinking).toBe("high");
    expect(result.relationship).toBe("upgrade");
  });

  it("an alias of the family never picks the by-name entry", () => {
    const result = resolvedModel(
      { model: "large", effort: "high" },
      byNameRouting(true),
      byNameConfig("by-name", true),
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.requested.family).toBe("mistral-large");
    expect(result.selected.concreteModel).toBe("mistral-large-3-0");
  });

  it("an uncatalogued Mistral id is refused, naming the catalogued Mistral ids", () => {
    const outcome = resolveModel(
      { model: "mistral-large-9-9", effort: "high" },
      byNameRouting(true),
      byNameConfig("by-name", true),
      unfilteredRouting("catalog-preflight"),
    );
    expect(outcome).toEqual({
      kind: "refused",
      refusal: {
        cause: "uncatalogued",
        requested: { model: "mistral-large-9-9", effort: "high" },
        cataloguedMistralIds: ["mistral-large-4-0", "mistral-large-3-0"],
      },
    });
  });
});
