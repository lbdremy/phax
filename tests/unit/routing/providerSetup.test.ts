import { describe, expect, it } from "vitest";
import type { ProviderConfig } from "../../../src/schemas/providerConfig.js";
import {
  obsoleteProviderFields,
  planProviderConfig,
  providerFlagStatesOf,
  providerSetupWouldWrite,
  retiredEquivalenceKeys,
  withoutObsoleteProviderFields,
  type ProviderProbeResult,
} from "../../../src/domain/routing/providerSetup.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
  RETIRED_MODEL_IDS,
  RETIRED_MODEL_SUCCESSORS,
} from "../../../src/domain/routing/defaults.js";

const BASE_CONFIG: ProviderConfig = {
  providers: {
    "claude-code": {
      enabled: true,
      executable: "claude",
      families: {
        "claude-haiku": {
          models: [{ id: "claude-haiku-4-5-20251001", efforts: ["none"], status: "active" }],
        },
        "claude-sonnet": {
          models: [
            {
              id: "claude-sonnet-4-6",
              efforts: ["low", "medium", "high", "max"],
              status: "active",
            },
          ],
        },
        "claude-opus": {
          models: [
            {
              id: "claude-opus-4-7",
              efforts: ["low", "medium", "high", "xhigh", "max"],
              status: "active",
            },
          ],
        },
      },
    },
    "mistral-vibe": {
      enabled: false,
      executable: "vibe",
      defaultAgent: "auto-approve",
      families: {
        "mistral-medium": {
          models: [{ id: "mistral-medium-3.5", efforts: ["off", "high"], status: "active" }],
        },
      },
    },
    "codex-cli": {
      enabled: false,
      executable: "codex",
      families: {
        "openai-gpt": {
          models: [{ id: "gpt-5.5", efforts: ["low", "medium", "high"], status: "active" }],
        },
      },
    },
  },
};

const probe = (provider: string, available: boolean): ProviderProbeResult => ({
  provider,
  available,
});

/** Options for a config read from the person's providers.json, with no field dropped. */
const noFields = { source: "file", fieldsDropped: [] } as const;

/** BASE_CONFIG with the Vibe family replaced by `models`. */
function withVibeModels(models: ProviderConfig["providers"][string]["families"]): ProviderConfig {
  return {
    providers: {
      ...BASE_CONFIG.providers,
      "mistral-vibe": { ...BASE_CONFIG.providers["mistral-vibe"]!, families: models },
    },
  };
}

// The built-in entry of the retired aliases' successor, deprecated since the 2026-12-01 refresh.
const SUCCESSOR_ENTRY = {
  id: "mistral-medium-3.5",
  efforts: ["off", "high"],
  status: "deprecated",
};

type ProviderEntry = ProviderConfig["providers"][string];

/** The built-in entry of `key`; the test fails here if the built-in catalog lacks it. */
function builtIn(key: string): ProviderEntry {
  const entry = DEFAULT_PROVIDER_CONFIG.providers[key];
  if (entry === undefined) throw new Error(`no built-in provider ${key}`);
  return entry;
}

/** The models `config` lists for `provider` in `family`, in order; none when it lists no such family. */
const modelsOf = (config: ProviderConfig, provider: string, family: string) =>
  config.providers[provider]?.families?.[family]?.models ?? [];

const BUILT_IN_CLAUDE = builtIn("claude-code");
const BUILT_IN_VIBE = builtIn("mistral-vibe");
const BUILT_IN_CODEX = builtIn("codex-cli");
const LARGE_ENTRY = {
  id: "mistral-large-4-0",
  efforts: ["low", "medium", "high"],
  status: "by-name",
} as const;
const FLASH_ENTRY = {
  id: "mistral-5-0-flash",
  efforts: ["low", "high", "max"],
  status: "active",
} as const;
const NANO_ENTRY = {
  id: "mistral-5-0-nano",
  efforts: ["low", "high", "max"],
  status: "by-name",
} as const;

/** Every catalog id of `config`, in config order. */
const idsOf = (config: ProviderConfig): string[] =>
  Object.values(config.providers).flatMap((entry) =>
    Object.values(entry.families ?? {}).flatMap((family) => family.models.map((m) => m.id)),
  );

/** The built-in catalog with the given providers' enabled flags. */
const withFlags = (flags: Record<string, boolean>): ProviderConfig => ({
  providers: Object.fromEntries(
    Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([key, entry]) => [
      key,
      { ...entry, enabled: flags[key] ?? entry.enabled },
    ]),
  ),
});

const UP_TO_ULTRA = ["low", "medium", "high", "xhigh", "max", "ultra"] as const;
const UP_TO_MAX = ["low", "medium", "high", "xhigh", "max"] as const;

// A providers.json written before the 2026-12-01 refresh: no claude-fable-5-2, no mistral-large
// family, mistral-medium-3.5 active, the old Codex list; mistral-vibe on, claude-code off.
const PRE_REFRESH: ProviderConfig = {
  providers: {
    "claude-code": {
      ...BUILT_IN_CLAUDE,
      enabled: false,
      families: {
        ...BUILT_IN_CLAUDE.families,
        "claude-fable": {
          models: [
            { id: "claude-fable-5-1", efforts: ["low", "medium", "high"], status: "active" },
            { id: "claude-fable-5", efforts: ["low", "medium", "high"], status: "active" },
          ],
        },
      },
    },
    "mistral-vibe": {
      enabled: true,
      executable: "vibe",
      defaultAgent: "auto-approve",
      families: {
        "mistral-medium": {
          models: [{ id: "mistral-medium-3.5", efforts: ["off", "high"], status: "active" }],
        },
      },
    },
    "codex-cli": {
      enabled: false,
      executable: "codex",
      families: {
        "openai-gpt": {
          models: [
            { id: "gpt-6-sol", efforts: [...UP_TO_ULTRA], status: "active" },
            { id: "gpt-6-luna", efforts: [...UP_TO_MAX], status: "active" },
            { id: "gpt-6-astra", efforts: [...UP_TO_ULTRA], status: "active" },
            { id: "gpt-5.6-luna", efforts: [...UP_TO_MAX], status: "deprecated" },
            { id: "gpt-5.6-terra", efforts: [...UP_TO_ULTRA], status: "deprecated" },
            { id: "gpt-5.6-sol", efforts: [...UP_TO_ULTRA], status: "deprecated" },
            { id: "gpt-5.5", efforts: ["low", "medium", "high", "xhigh"], status: "active" },
          ],
        },
      },
    },
  },
};

describe("providerFlagStatesOf", () => {
  // source × claude-code (enabled) installed × mistral-vibe (disabled) installed
  it.each([
    ["built-in", true, true, "differs"],
    ["built-in", true, false, "matches"],
    ["built-in", false, true, "enabled-missing"],
    ["file", true, true, "matches"],
    ["file", true, false, "matches"],
    ["file", false, true, "enabled-missing"],
  ] as const)("source %s, claude %s, vibe %s → %s", (source, claude, vibe, state) => {
    const probes = [probe("claude-code", claude), probe("mistral-vibe", vibe)];
    expect(providerFlagStatesOf(BASE_CONFIG, probes, source)).toEqual({ [state]: true });
  });
});

describe("planProviderConfig", () => {
  it("with no file (the built-in catalog), enables an available-but-disabled provider", () => {
    const plan = planProviderConfig(BASE_CONFIG, [probe("mistral-vibe", true)], {
      prune: false,
      ...noFields,
      source: "built-in",
    });

    expect(plan.enabled).toEqual(["mistral-vibe"]);
    expect(plan.disabled).toEqual([]);
    expect(plan.config.providers["mistral-vibe"]!.enabled).toBe(true);
  });

  it("with a providers.json, keeps an available provider the file disables disabled and reports it unchanged", () => {
    const plan = planProviderConfig(
      BASE_CONFIG,
      [probe("claude-code", true), probe("codex-cli", true), probe("mistral-vibe", true)],
      { prune: false, ...noFields },
    );

    expect(plan.enabled).toEqual([]);
    expect(plan.disabled).toEqual([]);
    expect(plan.unchanged).toEqual(["claude-code", "mistral-vibe", "codex-cli"]);
    expect(
      Object.fromEntries(Object.entries(plan.config.providers).map(([k, e]) => [k, e.enabled])),
    ).toEqual({ "claude-code": true, "mistral-vibe": false, "codex-cli": false });
  });

  // source × enabled × available × prune → the provider's new flag, and the list it lands in.
  it.each([
    ["file", true, true, false, true, "unchanged"],
    ["file", true, true, true, true, "unchanged"],
    ["file", true, false, false, true, "unchanged"],
    ["file", true, false, true, false, "disabled"],
    ["file", false, true, false, false, "unchanged"],
    ["file", false, true, true, false, "unchanged"],
    ["file", false, false, false, false, "unchanged"],
    ["file", false, false, true, false, "unchanged"],
    ["built-in", true, true, false, true, "unchanged"],
    ["built-in", true, true, true, true, "unchanged"],
    ["built-in", true, false, false, true, "unchanged"],
    ["built-in", true, false, true, false, "disabled"],
    ["built-in", false, true, false, true, "enabled"],
    ["built-in", false, true, true, true, "enabled"],
    ["built-in", false, false, false, false, "unchanged"],
    ["built-in", false, false, true, false, "unchanged"],
  ] as const)(
    "source %s, enabled %s, available %s, prune %s → enabled %s (%s)",
    (source, enabled, available, prune, nextEnabled, list) => {
      const config: ProviderConfig = {
        providers: { "codex-cli": { enabled, executable: "codex" } },
      };
      const plan = planProviderConfig(config, [probe("codex-cli", available)], {
        source,
        prune,
        fieldsDropped: [],
      });

      // The built-in providers the config lacks are added, unprobed, so they land in `unchanged`.
      expect(plan.config.providers["codex-cli"]?.enabled).toBe(nextEnabled);
      expect(plan.enabled).toEqual(list === "enabled" ? ["codex-cli"] : []);
      expect(plan.disabled).toEqual(list === "disabled" ? ["codex-cli"] : []);
      expect(plan.unchanged.filter((p) => p === "codex-cli")).toEqual(
        list === "unchanged" ? ["codex-cli"] : [],
      );
    },
  );

  it("with prune: true, disables an enabled-but-unavailable provider", () => {
    const plan = planProviderConfig(BASE_CONFIG, [probe("claude-code", false)], {
      prune: true,
      ...noFields,
    });

    expect(plan.disabled).toEqual(["claude-code"]);
    expect(plan.enabled).toEqual([]);
    expect(plan.config.providers["claude-code"]!.enabled).toBe(false);
  });

  it("with prune: false, leaves an enabled-but-unavailable provider untouched", () => {
    const plan = planProviderConfig(BASE_CONFIG, [probe("claude-code", false)], {
      prune: false,
      ...noFields,
    });

    expect(plan.disabled).toEqual([]);
    expect(plan.unchanged).toContain("claude-code");
    expect(plan.config.providers["claude-code"]!.enabled).toBe(true);
  });

  it("preserves custom entry fields verbatim", () => {
    const customConfig: ProviderConfig = {
      providers: {
        "mistral-vibe": {
          enabled: false,
          executable: "/usr/local/bin/vibe",
          defaultAgent: "custom-agent",
          families: {
            "mistral-medium": {
              models: [{ id: "mistral-medium-3.5", efforts: ["high"], status: "active" }],
            },
          },
        },
      },
    };

    const plan = planProviderConfig(customConfig, [probe("mistral-vibe", true)], {
      prune: false,
      ...noFields,
      source: "built-in",
    });

    const entry = plan.config.providers["mistral-vibe"]!;
    expect(entry.enabled).toBe(true);
    expect(entry.executable).toBe("/usr/local/bin/vibe");
    expect(entry.defaultAgent).toBe("custom-agent");
    // The catalog entries are the built-in ones: setup overwrites a hand edit to a built-in entry.
    expect(entry.families).toEqual(BUILT_IN_VIBE.families);
  });

  it.each(["file", "built-in"] as const)(
    "is idempotent (first source %s) — running the plan's config back through as the file yields no changes",
    (source) => {
      const probes: ProviderProbeResult[] = [
        probe("claude-code", true),
        probe("mistral-vibe", true),
        probe("codex-cli", false),
      ];

      const first = planProviderConfig(BASE_CONFIG, probes, {
        prune: false,
        ...noFields,
        source,
      });
      const second = planProviderConfig(first.config, probes, { prune: false, ...noFields });

      expect(second.enabled).toEqual([]);
      expect(second.disabled).toEqual([]);
      expect(second.unchanged).toContain("claude-code");
      expect(second.unchanged).toContain("mistral-vibe");
      expect(second.unchanged).toContain("codex-cli");
      expect(second.config).toEqual(first.config);
    },
  );

  it("reports a provider with no probe result as unchanged", () => {
    const plan = planProviderConfig(BASE_CONFIG, [probe("mistral-vibe", true)], {
      prune: true,
      ...noFields,
    });

    expect(plan.unchanged).toContain("codex-cli");
    expect(plan.config.providers["codex-cli"]!.enabled).toBe(false);
  });

  it("does not mutate the input config", () => {
    const originalEnabled = BASE_CONFIG.providers["mistral-vibe"]!.enabled;

    planProviderConfig(BASE_CONFIG, [probe("mistral-vibe", true)], { prune: false, ...noFields });

    expect(BASE_CONFIG.providers["mistral-vibe"]!.enabled).toBe(originalEnabled);
  });

  it("handles all providers unchanged when probes match current state", () => {
    const probes: ProviderProbeResult[] = [
      probe("claude-code", true),
      probe("mistral-vibe", false),
      probe("codex-cli", false),
    ];

    const plan = planProviderConfig(BASE_CONFIG, probes, { prune: true, ...noFields });

    expect(plan.enabled).toEqual([]);
    expect(plan.disabled).toEqual([]);
    expect(plan.unchanged).toHaveLength(3);
  });

  it("carries the dropped field paths it is given", () => {
    const plan = planProviderConfig(BASE_CONFIG, [], {
      source: "file",
      prune: false,
      fieldsDropped: ["providers.mistral-vibe.modelEnvVar"],
    });

    expect(plan.fieldsDropped).toEqual(["providers.mistral-vibe.modelEnvVar"]);
  });
});

describe("planProviderConfig — retired model ids", () => {
  it("drops the Mistral aliases phax retired, keeps the rest, and names what it dropped", () => {
    const vibe = BASE_CONFIG.providers["mistral-vibe"]!;
    const older = withVibeModels({
      "mistral-medium": {
        models: [
          { id: "mistral-medium-3.5", efforts: ["off", "high"], status: "active" },
          { id: "phax-mistral-medium-3.5-low", efforts: ["low"], status: "active" },
          { id: "phax-mistral-medium-3.5-max", efforts: ["max"], status: "active" },
        ],
      },
    });

    const plan = planProviderConfig(older, [], { prune: false, ...noFields });

    expect(plan.retiredRemoved).toEqual([
      "phax-mistral-medium-3.5-low",
      "phax-mistral-medium-3.5-max",
    ]);
    expect(plan.config.providers["mistral-vibe"]).toEqual({
      ...vibe,
      families: BUILT_IN_VIBE.families,
    });
    expect(modelsOf(plan.config, "claude-code", "claude-opus").map((m) => m.id)).toEqual([
      ...modelsOf(DEFAULT_PROVIDER_CONFIG, "claude-code", "claude-opus").map((m) => m.id),
      "claude-opus-4-7",
    ]);
  });

  it("lists the successor in a family every model of which is retired", () => {
    const older = withVibeModels({
      "mistral-medium": {
        models: [{ id: "phax-mistral-medium-3.5-low", efforts: ["low"], status: "active" }],
      },
    });

    const plan = planProviderConfig(older, [], { prune: false, ...noFields });

    expect(plan.config.providers["mistral-vibe"]!.families).toEqual({
      "mistral-flash": { models: [FLASH_ENTRY] },
      "mistral-nano": { models: [NANO_ENTRY] },
      "mistral-large": { models: [LARGE_ENTRY] },
      "mistral-medium": { models: [SUCCESSOR_ENTRY] },
    });
    expect(plan.retiredRemoved).toEqual(["phax-mistral-medium-3.5-low"]);
    expect(plan.retiredReplaced).toEqual(["mistral-medium-3.5"]);
  });

  it("lists the successor once, as the family's built-in entry ahead of its own entries, when both aliases retire", () => {
    const older = withVibeModels({
      "mistral-medium": {
        models: [
          { id: "custom-first", efforts: ["high"], status: "active" },
          { id: "phax-mistral-medium-3.5-off", efforts: ["off"], status: "active" },
          { id: "custom-middle", efforts: ["high"], status: "active" },
          { id: "phax-mistral-medium-3.5-high", efforts: ["high"], status: "active" },
        ],
      },
    });

    const plan = planProviderConfig(older, [], { prune: false, ...noFields });

    expect(
      plan.config.providers["mistral-vibe"]!.families!["mistral-medium"]!.models.map((m) => m.id),
    ).toEqual(["mistral-medium-3.5", "custom-first", "custom-middle"]);
    expect(plan.retiredReplaced).toEqual(["mistral-medium-3.5"]);
    expect(plan.retiredRemoved).toEqual([
      "phax-mistral-medium-3.5-off",
      "phax-mistral-medium-3.5-high",
    ]);
  });

  it("lists nothing in place when the family already lists the successor", () => {
    const older = withVibeModels({
      "mistral-medium": {
        models: [
          { id: "phax-mistral-medium-3.5-off", efforts: ["off"], status: "active" },
          { id: "mistral-medium-3.5", efforts: ["high"], status: "active" },
        ],
      },
    });

    const plan = planProviderConfig(older, [], { prune: false, ...noFields });

    expect(plan.config.providers["mistral-vibe"]!.families).toEqual(BUILT_IN_VIBE.families);
    expect(plan.retiredReplaced).toEqual([]);
    expect(plan.retiredRemoved).toEqual(["phax-mistral-medium-3.5-off"]);
  });

  it("drops a retired id whose provider or family has no built-in successor entry", () => {
    const older: ProviderConfig = {
      providers: {
        "my-vibe": {
          enabled: true,
          executable: "vibe",
          families: {
            "mistral-medium": {
              models: [{ id: "phax-mistral-medium-3.5-off", efforts: ["off"], status: "active" }],
            },
          },
        },
      },
    };

    const plan = planProviderConfig(older, [], { prune: false, ...noFields });

    expect(plan.config.providers["my-vibe"]!.families).toEqual({});
    expect(plan.retiredReplaced).toEqual([]);
  });

  it("names nothing when no retired model is listed", () => {
    const plan = planProviderConfig(BASE_CONFIG, [], { prune: false, ...noFields });

    expect(plan.retiredRemoved).toEqual([]);
    expect(plan.retiredReplaced).toEqual([]);
  });

  it("gives every retired id a successor", () => {
    expect(Object.keys(RETIRED_MODEL_SUCCESSORS).toSorted()).toEqual(
      Object.keys(RETIRED_MODEL_IDS).toSorted(),
    );
    expect(new Set(Object.values(RETIRED_MODEL_SUCCESSORS))).toEqual(
      new Set(["mistral-medium-3.5"]),
    );
  });
});

describe("planProviderConfig — the built-in catalog merged into an existing file", () => {
  const probes = [
    probe("claude-code", true),
    probe("mistral-vibe", true),
    probe("codex-cli", true),
  ];

  it("adds a built-in provider the file leaves out as disabled, so setup never turns on Claude", () => {
    const codexOnly: ProviderConfig = {
      providers: { "codex-cli": { ...BUILT_IN_CODEX, enabled: true } },
    };
    const plan = planProviderConfig(codexOnly, probes, { prune: false, ...noFields });

    expect(plan.config.providers["claude-code"]?.enabled).toBe(false);
    expect(plan.config.providers["mistral-vibe"]?.enabled).toBe(false);
    expect(plan.config.providers["codex-cli"]?.enabled).toBe(true);
    expect(plan.enabled).toEqual([]);
    expect(plan.catalogAdded).toContain("claude-fable-5-2");
  });

  it("writes every built-in entry over a pre-refresh file, keeps both flags and names every added id", () => {
    const plan = planProviderConfig(PRE_REFRESH, probes, { prune: false, ...noFields });

    expect(plan.config).toEqual(withFlags({ "claude-code": false, "mistral-vibe": true }));
    expect(modelsOf(plan.config, "claude-code", "claude-fable").map((m) => m.id)).toEqual([
      "claude-fable-5-2",
      "claude-fable-5-1",
      "claude-fable-5",
    ]);
    expect(modelsOf(plan.config, "mistral-vibe", "mistral-large")).toEqual([LARGE_ENTRY]);
    expect(modelsOf(plan.config, "mistral-vibe", "mistral-medium")).toEqual([SUCCESSOR_ENTRY]);
    expect(plan.config.providers["codex-cli"]?.families).toEqual(BUILT_IN_CODEX.families);
    expect(plan.enabled).toEqual([]);
    expect(plan.disabled).toEqual([]);

    const preIds = new Set(idsOf(PRE_REFRESH));
    expect(plan.catalogAdded).toEqual(idsOf(plan.config).filter((id) => !preIds.has(id)));
    expect(plan.catalogAdded.slice(0, 4)).toEqual([
      "claude-fable-5-2",
      "mistral-5-0-flash",
      "mistral-5-0-nano",
      "mistral-large-4-0",
    ]);
    expect(plan.catalogAdded).not.toContain("mistral-medium-3.5");
  });

  it("is idempotent: planning the plan's config again changes nothing and adds no id", () => {
    const first = planProviderConfig(PRE_REFRESH, probes, { prune: false, ...noFields });
    const second = planProviderConfig(first.config, probes, { prune: false, ...noFields });

    expect(second.config).toEqual(first.config);
    expect(second.catalogAdded).toEqual([]);
  });

  it("adds no id when the starting config is the built-in catalog", () => {
    const plan = planProviderConfig(DEFAULT_PROVIDER_CONFIG, probes, {
      prune: false,
      source: "built-in",
      fieldsDropped: [],
    });

    expect(plan.catalogAdded).toEqual([]);
    expect(idsOf(plan.config)).toEqual(idsOf(DEFAULT_PROVIDER_CONFIG));
  });

  it("keeps the file's own entries, families and providers outside the built-in catalog", () => {
    const custom = { id: "gpt-custom", efforts: ["high"], status: "active" } as const;
    const local = { id: "local-model", efforts: ["high"], status: "active" } as const;
    const file: ProviderConfig = {
      providers: {
        "my-provider": {
          enabled: true,
          executable: "mine",
          families: { mine: { models: [local] } },
        },
        "codex-cli": {
          enabled: true,
          executable: "/opt/codex",
          output: "json",
          families: {
            "openai-gpt": {
              models: [custom, { id: "gpt-5.5", efforts: ["low"], status: "active" }],
            },
            "openai-local": { models: [{ ...local, id: "gpt-local" }] },
          },
        },
      },
    };

    const plan = planProviderConfig(file, [], { prune: false, ...noFields });

    expect(plan.config.providers["my-provider"]).toEqual(file.providers["my-provider"]);
    expect(plan.config.providers["codex-cli"]).toEqual({
      enabled: true,
      executable: "/opt/codex",
      output: "json",
      families: {
        "openai-gpt": {
          models: [...modelsOf(DEFAULT_PROVIDER_CONFIG, "codex-cli", "openai-gpt"), custom],
        },
        "openai-local": { models: [{ ...local, id: "gpt-local" }] },
      },
    });
    expect(Object.keys(plan.config.providers)).toEqual([
      "my-provider",
      "codex-cli",
      "claude-code",
      "mistral-vibe",
    ]);
    expect(plan.config.providers["claude-code"]).toEqual({ ...BUILT_IN_CLAUDE, enabled: false });
    expect(plan.config.providers["mistral-vibe"]).toEqual({ ...BUILT_IN_VIBE, enabled: false });
    const fileIds = new Set(idsOf(file));
    expect(plan.catalogAdded).toEqual(idsOf(plan.config).filter((id) => !fileIds.has(id)));
    expect(plan.catalogAdded).not.toContain("gpt-5.5");
  });

  it("does not list again an entry the file keeps under another family", () => {
    const file: ProviderConfig = {
      providers: {
        "mistral-vibe": {
          enabled: false,
          executable: "vibe",
          families: { "mistral-medium": { models: [{ ...LARGE_ENTRY, status: "active" }] } },
        },
      },
    };

    const plan = planProviderConfig(file, [], { prune: false, ...noFields });

    expect(plan.config.providers["mistral-vibe"]?.families).toEqual(BUILT_IN_VIBE.families);
    expect(plan.catalogAdded).toEqual(
      idsOf(plan.config).filter((id) => id !== "mistral-large-4-0"),
    );
  });
});

describe("obsoleteProviderFields", () => {
  const FIELD = "phax picks the Vibe model with --model";

  it.each([
    ["no providers key", {}, []],
    ["a non-object raw value", "text", []],
    ["a null raw value", null, []],
    ["providers that is a list", { providers: [{ modelEnvVar: "X" }] }, []],
    ["a non-object entry", { providers: { "mistral-vibe": "vibe" } }, []],
    ["an entry without the field", { providers: { "mistral-vibe": { enabled: true } } }, []],
    [
      "one provider carrying it",
      { providers: { "mistral-vibe": { modelEnvVar: "VIBE_ACTIVE_MODEL" } } },
      [{ path: "providers.mistral-vibe.modelEnvVar", reason: FIELD }],
    ],
    [
      "several providers, claude-code included, in file order",
      {
        providers: {
          "claude-code": { modelEnvVar: "ANTHROPIC_MODEL" },
          "codex-cli": { enabled: false },
          "mistral-vibe": { modelEnvVar: "VIBE_ACTIVE_MODEL" },
        },
      },
      [
        { path: "providers.claude-code.modelEnvVar", reason: FIELD },
        { path: "providers.mistral-vibe.modelEnvVar", reason: FIELD },
      ],
    ],
  ])("%s", (_name, raw, expected) => {
    expect(obsoleteProviderFields(raw)).toEqual(expected);
  });

  it("withoutObsoleteProviderFields removes exactly the reported fields", () => {
    const raw = {
      providers: {
        "claude-code": { enabled: true, modelEnvVar: "ANTHROPIC_MODEL" },
        "mistral-vibe": { enabled: false, modelEnvVar: "VIBE_ACTIVE_MODEL", executable: "vibe" },
        broken: "text",
      },
    };

    const stripped = withoutObsoleteProviderFields(raw);

    expect(stripped).toEqual({
      providers: {
        "claude-code": { enabled: true },
        "mistral-vibe": { enabled: false, executable: "vibe" },
        broken: "text",
      },
    });
    expect(obsoleteProviderFields(stripped)).toEqual([]);
    expect(raw.providers["claude-code"]).toHaveProperty("modelEnvVar");
  });

  it("withoutObsoleteProviderFields returns a value with no providers object as it is", () => {
    expect(withoutObsoleteProviderFields({ other: 1 })).toEqual({ other: 1 });
    expect(withoutObsoleteProviderFields(7)).toBe(7);
  });
});

describe("retiredEquivalenceKeys", () => {
  it("is empty for the built-in table", () => {
    expect(retiredEquivalenceKeys(DEFAULT_MODEL_ROUTING)).toEqual([]);
  });

  it("finds the keys on retired ids, in table order", () => {
    const edges = DEFAULT_MODEL_ROUTING.equivalence["mistral-medium-3.5"]!;
    const routing = {
      ...DEFAULT_MODEL_ROUTING,
      equivalence: {
        "phax-mistral-medium-3.5-max": edges,
        ...DEFAULT_MODEL_ROUTING.equivalence,
        "phax-mistral-medium-3.5-off": edges,
      },
    };

    expect(retiredEquivalenceKeys(routing).map((k) => k.key)).toEqual([
      "phax-mistral-medium-3.5-max",
      "phax-mistral-medium-3.5-off",
    ]);
  });

  it("moves the edges at a level the successor offers and deletes the others", () => {
    const edge = { claude: "claude-sonnet-4-6", effort: "high", relation: "equivalent" } as const;
    const routing = {
      ...DEFAULT_MODEL_ROUTING,
      equivalence: { "phax-mistral-medium-3.5-max": { high: edge, max: edge, low: edge } },
    };

    expect(retiredEquivalenceKeys(routing)).toEqual([
      {
        key: "phax-mistral-medium-3.5-max",
        successor: { id: "mistral-medium-3.5", efforts: ["off", "high"] },
        moved: ["high"],
        deleted: ["max", "low"],
      },
    ]);
  });
});

describe("providerSetupWouldWrite", () => {
  const PLANNED = JSON.stringify(BASE_CONFIG, null, 2);
  const OTHER = JSON.stringify(BASE_CONFIG);

  // [file present, bytes equal, withRouting, routing exists] → would write
  it.each<[boolean, boolean, boolean, boolean, boolean]>([
    [false, false, false, false, true],
    [false, false, false, true, true],
    [false, false, true, false, true],
    [false, false, true, true, true],
    [true, false, false, false, true],
    [true, false, false, true, true],
    [true, false, true, false, true],
    [true, false, true, true, true],
    [true, true, false, false, false],
    [true, true, false, true, false],
    [true, true, true, false, true],
    [true, true, true, true, false],
  ])(
    "file %s, bytes equal %s, withRouting %s, routing exists %s → %s",
    (present, equal, withRouting, routingExists, expected) => {
      const currentText = present ? (equal ? PLANNED : OTHER) : null;
      expect(
        providerSetupWouldWrite({ currentText, plannedText: PLANNED, withRouting, routingExists }),
      ).toBe(expected);
    },
  );

  it("a trailing newline is a byte difference", () => {
    expect(
      providerSetupWouldWrite({
        currentText: `${PLANNED}\n`,
        plannedText: PLANNED,
        withRouting: false,
        routingExists: false,
      }),
    ).toBe(true);
  });
});
