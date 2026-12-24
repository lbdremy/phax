import { unfilteredRouting } from "../../../src/domain/routing/resolve.js";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import { resolvedModel } from "../../helpers/resolution.js";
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

describe("same-family passthrough preserves Sonnet for sonnet requests", () => {
  it("claude-only resolution keeps Sonnet for sonnet/low", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "low" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.selected.family).not.toBe("claude-haiku");
    expect(result.selected.thinking).toBe("low");
    expect(result.relationship).toBe("exact");
  });

  it("clean-install default keeps Sonnet for sonnet/low even with mistral+codex first", () => {
    // Both non-Claude providers are disabled by default; the walk falls
    // through to claude-code native.
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "low" },
      DEFAULT_MODEL_ROUTING,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.selected.family).not.toBe("claude-haiku");
  });
});

describe("same-family passthrough preserves Opus for opus requests", () => {
  it("claude-only resolution keeps Opus for opus/low", () => {
    const result = resolvedModel(
      { model: "claude-opus-4-8", effort: "low" },
      claudeOnly,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.family).toBe("claude-opus");
    expect(result.selected.family).not.toBe("claude-sonnet");
    expect(result.selected.thinking).toBe("low");
    expect(result.selected.concreteModel).toBe("claude-opus-4-8");
    expect(result.relationship).toBe("exact");
  });

  it("every Opus effort resolves natively on claude-code (exact)", () => {
    const efforts = ["low", "medium", "high", "xhigh", "max", "ultracode"] as const;
    for (const effort of efforts) {
      const result = resolvedModel(
        { model: "claude-opus-4-8", effort },
        claudeOnly,
        DEFAULT_PROVIDER_CONFIG,
        unfilteredRouting("catalog-preflight"),
      );
      expect(result.selected.family).toBe("claude-opus");
      expect(result.selected.thinking).toBe(effort);
      expect(result.selected.concreteModel).toBe("claude-opus-4-8");
      expect(result.relationship).toBe("exact");
    }
  });
});

describe("claude-haiku-5-5 reaches gpt-6-luna when codex comes first, never Vibe", () => {
  const efforts = ["low", "medium", "high", "xhigh", "max"] as const;

  for (const [name, routing] of [
    ["mistral", mistralPriority],
    ["codex", codexPriority],
  ] as const) {
    it(`every effort up to max reaches gpt-6-luna with ${name} priority and all providers enabled`, () => {
      for (const effort of efforts) {
        const result = resolvedModel(
          { model: "claude-haiku-5-5", effort },
          routing,
          allEnabled,
          unfilteredRouting("catalog-preflight"),
        );
        expect(result.selected.provider).toBe("codex-cli");
        expect(result.selected.family).toBe("openai-gpt");
        expect(result.selected.concreteModel).toBe("gpt-6-luna");
        expect(result.selected.thinking).toBe(effort);
        expect(result.relationship).toBe("downgrade");
      }
    });

    it(`ultracode stays on claude-code with ${name} priority and all providers enabled`, () => {
      const result = resolvedModel(
        { model: "claude-haiku-5-5", effort: "ultracode" },
        routing,
        allEnabled,
        unfilteredRouting("catalog-preflight"),
      );
      expect(result.selected.provider).toBe("claude-code");
      expect(result.selected.concreteModel).toBe("claude-haiku-5-5");
      expect(result.selected.thinking).toBe("ultracode");
      expect(result.relationship).toBe("exact");
    });
  }

  it("stays on claude-code at every effort when allowDowngrade is false (Luna sits below Haiku 5.5)", () => {
    for (const effort of [...efforts, "ultracode"] as const) {
      const result = resolvedModel(
        { model: "claude-haiku-5-5", effort },
        { ...codexPriority, allowDowngrade: false },
        allEnabled,
        unfilteredRouting("catalog-preflight"),
      );
      expect(result.selected.provider).toBe("claude-code");
      expect(result.selected.concreteModel).toBe("claude-haiku-5-5");
      expect(result.relationship).toBe("exact");
    }
  });

  it("claude-haiku-4-5-20251001/none no longer routes to the deprecated Vibe off alias", () => {
    const result = resolvedModel(
      { model: "claude-haiku-4-5-20251001", effort: "none" },
      mistralPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.concreteModel).toBe("claude-haiku-4-5-20251001");
    expect(result.relationship).toBe("exact");
  });
});

describe("opus/ultracode has no default spoke equivalent", () => {
  it("resolves to claude-code/claude-opus/ultracode with mistral priority enabled", () => {
    const result = resolvedModel(
      { model: "claude-opus-4-8", effort: "ultracode" },
      mistralPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-opus");
    expect(result.selected.thinking).toBe("ultracode");
    expect(result.selected.concreteModel).toBe("claude-opus-4-8");
    expect(result.relationship).toBe("exact");
  });

  it("never silently downgrades ultracode to a non-Claude provider in the default routing", () => {
    const result = resolvedModel(
      { model: "claude-opus-4-8", effort: "ultracode" },
      mistralPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).not.toBe("mistral-vibe");
    expect(result.selected.provider).not.toBe("codex-cli");
    expect(result.selected.family).not.toBe("mistral-medium");
    expect(result.selected.family).not.toBe("openai-gpt");
  });

  it("never silently downgrades claude-fable-5-1/ultracode to a non-Claude provider", () => {
    const result = resolvedModel(
      { model: "claude-fable-5-1", effort: "ultracode" },
      mistralPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-fable");
    expect(result.selected.thinking).toBe("ultracode");
  });

  it("never silently downgrades claude-sonnet-5-5/ultracode to a non-Claude provider", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-5-5", effort: "ultracode" },
      mistralPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.selected.concreteModel).toBe("claude-sonnet-5-5");
    expect(result.selected.thinking).toBe("ultracode");
  });

  it("never silently downgrades claude-sonnet-5/ultracode to a non-Claude provider", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-5", effort: "ultracode" },
      mistralPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.selected.thinking).toBe("ultracode");
  });

  it("never silently downgrades claude-fable-5-1/ultracode to codex-cli even with codex first and enabled", () => {
    const result = resolvedModel(
      { model: "claude-fable-5-1", effort: "ultracode" },
      codexPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-fable");
    expect(result.selected.thinking).toBe("ultracode");
  });

  it("never silently downgrades claude-sonnet-5-5/ultracode to codex-cli even with codex first and enabled", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-5-5", effort: "ultracode" },
      codexPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.selected.concreteModel).toBe("claude-sonnet-5-5");
    expect(result.selected.thinking).toBe("ultracode");
  });

  it("gpt-6-sol/ultra falls back to claude-opus-5/max, never to ultracode", () => {
    const result = resolvedModel(
      { model: "gpt-6-sol", effort: "ultra" },
      mistralPriority,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-opus");
    expect(result.selected.concreteModel).toBe("claude-opus-5");
    expect(result.selected.thinking).toBe("max");
    expect(result.selected.thinking).not.toBe("ultracode");
  });

  it("gpt-6.3-astra/ultra falls back to claude-fable-5-2/max, never to ultracode", () => {
    const result = resolvedModel(
      { model: "gpt-6.3-astra", effort: "ultra" },
      mistralPriority,
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-fable");
    expect(result.selected.concreteModel).toBe("claude-fable-5-2");
    expect(result.selected.thinking).toBe("max");
    expect(result.selected.thinking).not.toBe("ultracode");
  });

  it.each(["claude-opus-5-6", "claude-sonnet-5-6"])(
    "keeps %s/ultracode on claude-code with every provider enabled",
    (model) => {
      for (const priority of [mistralPriority, codexPriority]) {
        const result = resolvedModel(
          { model, effort: "ultracode" },
          priority,
          allEnabled,
          unfilteredRouting("catalog-preflight"),
        );
        expect(result.selected.provider).toBe("claude-code");
        expect(result.selected.concreteModel).toBe(model);
        expect(result.selected.thinking).toBe("ultracode");
      }
    },
  );

  it("never silently downgrades claude-opus-5-5/ultracode to a non-Claude provider", () => {
    const result = resolvedModel(
      { model: "claude-opus-5-5", effort: "ultracode" },
      mistralPriority,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-opus");
    expect(result.selected.concreteModel).toBe("claude-opus-5-5");
    expect(result.selected.thinking).toBe("ultracode");
  });
});
