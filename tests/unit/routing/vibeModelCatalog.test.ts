import { unfilteredRouting } from "../../../src/domain/routing/resolve.js";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { loadModelRouting, loadProviderConfig } from "../../../src/app/loadRouting.js";
import { phaxHomeFile } from "../../../src/domain/phaxHome.js";
import { testHome } from "../../helpers/testHome.js";

// The phax home the loaders are handed, on the fake file system.
const HOME = testHome("/phax-home");
import { ConfigValidationError } from "../../../src/domain/errors.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import { resolvedModel } from "../../helpers/resolution.js";
import { makeFakeFileSystem } from "../../../src/infra/fakes/fs.js";

describe("Vibe catalog: mistral-large-4-0 by name, mistral-medium-3.5 deprecated (acceptance)", () => {
  it("no Claude request reaches Large 4 or Medium 3.5; Large 4 runs when named", async () => {
    const { layer } = makeFakeFileSystem();
    const routing = await Effect.runPromise(loadModelRouting(HOME).pipe(Effect.provide(layer)));
    const loaded = await Effect.runPromise(loadProviderConfig(HOME).pipe(Effect.provide(layer)));
    const providers = {
      ...loaded,
      providers: {
        ...loaded.providers,
        "mistral-vibe": { ...loaded.providers["mistral-vibe"]!, enabled: true },
      },
    };
    expect(routing.providerPriority[0]).toBe("mistral-vibe");

    // mistral-medium-3.5 is deprecated: its anchors no longer draw Claude requests.
    const high = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "high" },
      routing,
      providers,
      unfilteredRouting("catalog-preflight"),
    );
    expect(high.selected.provider).toBe("claude-code");
    expect(high.selected.concreteModel).toBe("claude-sonnet-4-6");

    const off = resolvedModel(
      { model: "claude-haiku-4-5-20251001", effort: "none" },
      routing,
      providers,
      unfilteredRouting("catalog-preflight"),
    );
    expect(off.selected.provider).toBe("claude-code");
    expect(off.selected.concreteModel).toBe("claude-haiku-4-5-20251001");

    // mistral-large-4-0 is by-name: named, it runs natively on Vibe.
    const large = resolvedModel(
      { model: "mistral-large-4-0", effort: "low" },
      routing,
      providers,
      unfilteredRouting("catalog-preflight"),
    );
    expect(large.selected.provider).toBe("mistral-vibe");
    expect(large.selected.family).toBe("mistral-large");
    expect(large.selected.concreteModel).toBe("mistral-large-4-0");
    expect(large.selected.thinking).toBe("low");
    expect(large.relationship).toBe("exact");

    expect(DEFAULT_PROVIDER_CONFIG.providers["mistral-vibe"]?.families).toEqual({
      "mistral-flash": {
        models: [{ id: "mistral-5-0-flash", efforts: ["low", "high", "max"], status: "active" }],
      },
      "mistral-nano": {
        models: [{ id: "mistral-5-0-nano", efforts: ["low", "high", "max"], status: "by-name" }],
      },
      "mistral-large": {
        models: [
          { id: "mistral-large-4-0", efforts: ["low", "medium", "high"], status: "by-name" },
        ],
      },
      "mistral-medium": {
        models: [{ id: "mistral-medium-3.5", efforts: ["off", "high"], status: "deprecated" }],
      },
    });
  });

  it("the built-in equivalence keeps mistral-medium-3.5's edges and anchors Large 4 on Haiku 5.5", () => {
    const equivalence: Record<string, unknown> = DEFAULT_MODEL_ROUTING.equivalence;
    expect(equivalence["mistral-medium-3.5"]).toEqual({
      off: { claude: "claude-haiku-4-5-20251001", effort: "none", relation: "equivalent" },
      high: { claude: "claude-sonnet-4-6", effort: "high", relation: "equivalent" },
    });
    expect(equivalence["mistral-large-4-0"]).toEqual({
      low: { claude: "claude-haiku-5-5", effort: "low", relation: "downgrade" },
      medium: { claude: "claude-haiku-5-5", effort: "medium", relation: "downgrade" },
      high: { claude: "claude-haiku-5-5", effort: "high", relation: "downgrade" },
    });
    expect(
      Object.keys(DEFAULT_MODEL_ROUTING.equivalence).filter((k) =>
        k.startsWith("phax-mistral-medium-3.5"),
      ),
    ).toEqual([]);
  });

  it("a providers.json listing the phax alias ids is refused", async () => {
    const { impl, layer } = makeFakeFileSystem();
    const file = {
      ...DEFAULT_PROVIDER_CONFIG,
      providers: {
        "claude-code": DEFAULT_PROVIDER_CONFIG.providers["claude-code"],
        "mistral-vibe": {
          enabled: true,
          executable: "vibe",
          defaultAgent: "auto-approve",
          families: {
            "mistral-medium": {
              models: [
                { id: "phax-mistral-medium-3.5-off", efforts: ["off"], status: "active" },
                { id: "phax-mistral-medium-3.5-high", efforts: ["high"], status: "active" },
              ],
            },
          },
        },
      },
    };
    const PROVIDER_CONFIG_PATH = phaxHomeFile(HOME, "providers.json");
    impl.setFile(PROVIDER_CONFIG_PATH, JSON.stringify(file));
    const err = await Effect.runPromise(
      Effect.flip(loadProviderConfig(HOME).pipe(Effect.provide(layer))),
    );
    expect(err).toBeInstanceOf(ConfigValidationError);
    expect(err.path).toBe(PROVIDER_CONFIG_PATH);
    expect(err.message).toContain("phax-mistral-medium-3.5-off");
    expect(err.message).toContain("phax-mistral-medium-3.5-high");
    expect(err.message).toContain("phax agent setup providers --yes");
  });
});
