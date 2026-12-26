import { unfilteredRouting } from "../../../src/domain/routing/resolve.js";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import { resolvedModel } from "../../helpers/resolution.js";
import { ThinkingLevelSchema } from "../../../src/schemas/modelRouting.js";
import { E2E_PROVIDERS } from "../../e2e/helpers/providers.js";

// The real e2e forces each provider with `--provider-priority <id>` on the
// minimal-repo fixture, its phases recommending the suite's `phaseModel`. A pair
// the forced provider does not serve falls back to Claude Code, so the suite
// silently stops exercising that provider. This keeps each suite on its own.

const decodeEffort = Schema.decodeUnknownSync(ThinkingLevelSchema);

const allEnabled = {
  ...DEFAULT_PROVIDER_CONFIG,
  providers: Object.fromEntries(
    Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([id, entry]) => [
      id,
      { ...entry, enabled: true },
    ]),
  ),
};

describe("the real e2e suites' phase models", () => {
  for (const provider of E2E_PROVIDERS) {
    it(`${provider.id}'s phase model resolves to ${provider.id} when it is forced`, () => {
      const routing = { ...DEFAULT_MODEL_ROUTING, providerPriority: [provider.id] as const };
      const request = {
        model: provider.phaseModel.model,
        effort: decodeEffort(provider.phaseModel.effort),
      };
      const resolution = resolvedModel(
        request,
        routing,
        allEnabled,
        unfilteredRouting("catalog-preflight"),
      );
      expect(resolution.selected.provider, resolution.reason).toBe(provider.id);
    });
  }

  it("codex runs gpt-6-luna, the model any ChatGPT-account Codex serves", () => {
    const codex = E2E_PROVIDERS.find((p) => p.id === "codex-cli");
    expect(codex?.phaseModel).toEqual({ model: "claude-haiku-5-5", effort: "medium" });
    const routing = { ...DEFAULT_MODEL_ROUTING, providerPriority: ["codex-cli"] as const };
    const resolution = resolvedModel(
      { model: codex?.phaseModel.model ?? "", effort: decodeEffort(codex?.phaseModel.effort) },
      routing,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(resolution.selected.concreteModel).toBe("gpt-6-luna");
    expect(resolution.selected.thinking).toBe("medium");
  });

  it("vibe runs mistral-large-4-0 at medium, named directly", () => {
    const vibe = E2E_PROVIDERS.find((p) => p.id === "mistral-vibe");
    expect(vibe?.phaseModel).toEqual({ model: "mistral-large-4-0", effort: "medium" });
    const routing = { ...DEFAULT_MODEL_ROUTING, providerPriority: ["mistral-vibe"] as const };
    const resolution = resolvedModel(
      { model: vibe?.phaseModel.model ?? "", effort: decodeEffort(vibe?.phaseModel.effort) },
      routing,
      allEnabled,
      unfilteredRouting("catalog-preflight"),
    );
    expect(resolution.selected.concreteModel).toBe("mistral-large-4-0");
    expect(resolution.selected.thinking).toBe("medium");
    expect(resolution.relationship).toBe("exact");
  });
});
