import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { resolveDecideModel, resolveVerdictsModel } from "../../../src/domain/decide/model.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import type { ModelRouting } from "../../../src/schemas/modelRouting.js";
import {
  DEFAULT_DECIDE_EFFORT,
  DEFAULT_DECIDE_MODEL,
  DEFAULT_VERDICTS_EFFORT,
  DEFAULT_VERDICTS_MODEL,
} from "../../../src/schemas/phaxConfig.js";
import type { ProviderConfig } from "../../../src/schemas/providerConfig.js";
import { securityFilterFor } from "../../../src/domain/security/capabilities.js";

// An unsafe-mode policy admits every provider, so these tests stay about the catalog.
const OPEN_FILTER = securityFilterFor({
  mode: "unsafe",
  filesystem: { allowRead: [], allowWrite: [] },
  network: { profile: "provider-only" },
  mcp: { mode: "disabled", allow: [] },
  agentCommands: [],
  failClosed: false,
});

function verdictsModel(
  flagModel: string | undefined,
  flagEffort: string | undefined,
  routing: ModelRouting,
  providerConfig: ProviderConfig,
) {
  return resolveVerdictsModel(flagModel, flagEffort, routing, providerConfig, OPEN_FILTER);
}

// Spec artifact-decide §5.3 and the plan's arbitration: decide runs on Claude
// Code only, from its flags, else the built-in default.

describe("resolveDecideModel", () => {
  it("falls back to the catalog default, claude-opus-5-6 at high", () => {
    expect(DEFAULT_DECIDE_MODEL).toBe("claude-opus-5-6");
    expect(DEFAULT_DECIDE_EFFORT).toBe("high");
    expect(resolveDecideModel(undefined, undefined)).toEqual(
      Result.succeed({
        model: "claude-opus-5-6",
        effort: "high",
        modelSource: "catalog default",
        effortSource: "catalog default",
      }),
    );
  });

  it("takes --model and --effort when given", () => {
    expect(resolveDecideModel("claude-sonnet-5-5", "medium")).toEqual(
      Result.succeed({
        model: "claude-sonnet-5-5",
        effort: "medium",
        modelSource: "flag",
        effortSource: "flag",
      }),
    );
  });

  it("names each source on its own", () => {
    const resolved = resolveDecideModel(undefined, "xhigh");
    expect(Result.getOrThrow(resolved)).toMatchObject({
      model: "claude-opus-5-6",
      effort: "xhigh",
      modelSource: "catalog default",
      effortSource: "flag",
    });
  });

  it("refuses a model outside the Claude Code catalog, naming Claude Code", () => {
    for (const model of ["gpt-6-sol", "mistral-medium-3.5", "opus", "claude-opus-9"]) {
      const resolved = resolveDecideModel(model, undefined);
      expect(Result.isFailure(resolved), model).toBe(true);
      if (Result.isFailure(resolved)) {
        expect(resolved.failure).toContain(`\`--model\` \`${model}\` is not a Claude Code model`);
        expect(resolved.failure).toContain("decide runs on Claude Code only");
      }
    }
  });

  it("refuses an effort the Claude entry does not list", () => {
    const resolved = resolveDecideModel("claude-sonnet-4-6", "xhigh");
    expect(Result.isFailure(resolved)).toBe(true);
    if (Result.isFailure(resolved)) {
      expect(resolved.failure).toContain("`--effort` `xhigh`");
      expect(resolved.failure).toContain("`low`, `medium`, `high`, `max`");
    }
  });
});

// Spec artifact-decide-verdicts: the writer's model is routed like headless
// authoring's, from its flags, else claude-sonnet-5-6 at medium.

const ROUTING = DEFAULT_MODEL_ROUTING;
const CODEX_ENABLED: ProviderConfig = {
  providers: {
    ...DEFAULT_PROVIDER_CONFIG.providers,
    "codex-cli": {
      ...DEFAULT_PROVIDER_CONFIG.providers["codex-cli"]!,
      enabled: true,
    },
  },
};

describe("resolveVerdictsModel", () => {
  it("defaults to claude-sonnet-5-6 at medium, built-in default, routed to claude-code", () => {
    expect(DEFAULT_VERDICTS_MODEL).toBe("claude-sonnet-5-6");
    expect(DEFAULT_VERDICTS_EFFORT).toBe("medium");
    expect(
      Result.getOrThrow(verdictsModel(undefined, undefined, ROUTING, DEFAULT_PROVIDER_CONFIG)),
    ).toMatchObject({
      model: "claude-sonnet-5-6",
      effort: "medium",
      modelSource: "built-in default",
      effortSource: "built-in default",
      provider: "claude-code",
      concreteModel: "claude-sonnet-5-6",
      relationship: "exact",
      thinking: "medium",
    });
  });

  it("stays on claude-code with codex enabled, since Sonnet 5.6 has no Codex edge", () => {
    expect(
      Result.getOrThrow(verdictsModel(undefined, undefined, ROUTING, CODEX_ENABLED)),
    ).toMatchObject({
      model: "claude-sonnet-5-6",
      provider: "claude-code",
      concreteModel: "claude-sonnet-5-6",
    });
  });

  it.each([
    { model: "claude-opus-5-5", effort: "high" },
    { model: "claude-haiku-5-5", effort: "low" },
  ])("takes --model $model and --effort $effort, each source a flag", (c) => {
    expect(
      Result.getOrThrow(verdictsModel(c.model, c.effort, ROUTING, DEFAULT_PROVIDER_CONFIG)),
    ).toMatchObject({
      model: c.model,
      effort: c.effort,
      modelSource: "flag",
      effortSource: "flag",
      provider: "claude-code",
      concreteModel: c.model,
      relationship: "exact",
    });
  });

  it("names each source on its own", () => {
    expect(
      Result.getOrThrow(verdictsModel(undefined, "high", ROUTING, DEFAULT_PROVIDER_CONFIG)),
    ).toMatchObject({ modelSource: "built-in default", effortSource: "flag" });
  });

  it("routes to the provider routing selects: gpt-6-luna goes to codex-cli once it is enabled", () => {
    const resolved = Result.getOrThrow(
      verdictsModel("gpt-6-luna", undefined, ROUTING, CODEX_ENABLED),
    );
    expect(resolved).toMatchObject({
      model: "gpt-6-luna",
      provider: "codex-cli",
      concreteModel: "gpt-6-luna",
    });
  });

  it("runs a model with no equivalent on the fallback, keeping the model asked for", () => {
    const routing: ModelRouting = {
      ...ROUTING,
      requestedModelNormalization: { "mystery-1": "openai-gpt" },
    };
    const resolved = Result.getOrThrow(
      verdictsModel("mystery-1", "medium", routing, DEFAULT_PROVIDER_CONFIG),
    );
    expect(resolved).toMatchObject({
      model: "mystery-1",
      provider: "claude-code",
      relationship: "no_equivalent",
    });
    expect(resolved.concreteModel).toMatch(/^claude-sonnet/);
  });

  it("does not refuse an unknown model id: it routes", () => {
    const resolved = verdictsModel("claude-opus-9", undefined, ROUTING, DEFAULT_PROVIDER_CONFIG);
    expect(Result.isSuccess(resolved)).toBe(true);
  });

  it("resolves a model routing sends to mistral-vibe, which holds a session read-only", () => {
    const vibeEnabled: ProviderConfig = {
      providers: {
        ...DEFAULT_PROVIDER_CONFIG.providers,
        "mistral-vibe": { ...DEFAULT_PROVIDER_CONFIG.providers["mistral-vibe"]!, enabled: true },
      },
    };
    for (const model of ["claude-sonnet-4-6", "mistral-medium-3.5"]) {
      const resolved = verdictsModel(model, "medium", ROUTING, vibeEnabled);
      expect(Result.isSuccess(resolved), model).toBe(true);
    }
    expect(
      Result.getOrThrow(verdictsModel("mistral-medium-3.5", "medium", ROUTING, vibeEnabled))
        .provider,
    ).toBe("mistral-vibe");
    // The built-in default still routes to Claude Code with Vibe enabled.
    expect(
      Result.getOrThrow(verdictsModel(undefined, undefined, ROUTING, vibeEnabled)).provider,
    ).toBe("claude-code");
  });

  it("refuses an effort outside low, medium and high, naming the effort and the allowed values", () => {
    for (const effort of ["xhigh", "max", "ultra", "loud"]) {
      const resolved = verdictsModel(undefined, effort, ROUTING, DEFAULT_PROVIDER_CONFIG);
      expect(Result.isFailure(resolved), effort).toBe(true);
      if (Result.isFailure(resolved)) {
        expect(resolved.failure.kind).toBe("effort");
        const message = resolved.failure.kind === "effort" ? resolved.failure.message : "";
        expect(message).toContain(`\`--effort\` \`${effort}\``);
        expect(message).toContain("`low`, `medium`, `high`");
      }
    }
  });
});
