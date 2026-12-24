// The anchor path of resolveModel (spec §5.14–5.17): a disabled provider never serves; a spoke
// request whose provider is disabled goes through its Claude anchor to the first enabled provider
// in providerPriority order (claude-code running the anchor, or a spoke linked from it), never to
// a by-name entry; claude-code is the terminal only while enabled; and a request nothing enabled
// serves is refused, naming every disabled provider on its path.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  anchorFor,
  composeRelations,
  entryFor,
  equivalentFor,
  isClaudeFamily,
  linkedSpoke,
} from "../../../src/domain/routing/catalog.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import { renderRefusal } from "../../../src/domain/routing/refusal.js";
import { resolveModel, unfilteredRouting } from "../../../src/domain/routing/resolve.js";
import type {
  BlockedProvider,
  ModelFamily,
  ProviderId,
  Relationship,
  RoutingRoute,
  ThinkingLevel,
} from "../../../src/domain/routing/types.js";
import type { ModelRouting } from "../../../src/schemas/modelRouting.js";
import type { ProviderConfig } from "../../../src/schemas/providerConfig.js";

const ML4 = "mistral-large-4-0";
const HAIKU = "claude-haiku-5-5";
const LUNA = "gpt-6-luna";

type Enabled = Readonly<Record<ProviderId, boolean>>;

function configWith(enabled: Enabled): ProviderConfig {
  const providers = { ...DEFAULT_PROVIDER_CONFIG.providers };
  for (const [id, on] of Object.entries(enabled)) {
    const entry = providers[id];
    if (entry !== undefined) providers[id] = { ...entry, enabled: on };
  }
  return { providers };
}

function routingWith(
  providerPriority: ModelRouting["providerPriority"],
  allowDowngrade = true,
): ModelRouting {
  return { ...DEFAULT_MODEL_ROUTING, providerPriority, allowDowngrade };
}

const VIBE_FIRST: ModelRouting["providerPriority"] = ["mistral-vibe", "codex-cli", "claude-code"];
const CLAUDE_BEFORE_CODEX: ModelRouting["providerPriority"] = [
  "mistral-vibe",
  "claude-code",
  "codex-cli",
];

const anchorRoute = (toAnchor: Relationship, fromAnchor: Relationship): RoutingRoute => ({
  kind: "anchor",
  anchor: { model: HAIKU, effort: "high" },
  toAnchor,
  fromAnchor,
});

interface Row {
  readonly name: string;
  readonly model: string;
  readonly enabled: Enabled;
  readonly priority: ModelRouting["providerPriority"];
  readonly allowDowngrade?: boolean;
  readonly expected:
    | {
        readonly kind: "resolved";
        readonly provider: ProviderId;
        readonly model: string;
        readonly relationship: Relationship;
        readonly route: RoutingRoute;
      }
    | { readonly kind: "refused"; readonly blocked: ReadonlyArray<BlockedProvider> };
}

const on = true;
const off = false;

// Every request is at `high`. The anchor of Large 4 and of GPT-6 Luna at high is Haiku 5.5 at
// high; Luna is the one Codex spoke linked from it, Large 4 (by-name) the one Vibe spoke.
const DECISION_TABLE: ReadonlyArray<Row> = [
  {
    name: "Large 4, Vibe on: runs natively on Vibe, whatever else is off",
    model: ML4,
    enabled: { "mistral-vibe": on, "codex-cli": off, "claude-code": off },
    priority: VIBE_FIRST,
    expected: {
      kind: "resolved",
      provider: "mistral-vibe",
      model: ML4,
      relationship: "exact",
      route: { kind: "direct" },
    },
  },
  {
    name: "Large 4, Vibe on but last in priority: still runs on Vibe",
    model: ML4,
    enabled: { "mistral-vibe": on, "codex-cli": on, "claude-code": on },
    priority: ["claude-code", "codex-cli", "mistral-vibe"],
    expected: {
      kind: "resolved",
      provider: "mistral-vibe",
      model: ML4,
      relationship: "exact",
      route: { kind: "direct" },
    },
  },
  {
    name: "Large 4, Vibe off, Codex and Claude on, Codex first: the Codex spoke linked from Haiku",
    model: ML4,
    enabled: { "mistral-vibe": off, "codex-cli": on, "claude-code": on },
    priority: VIBE_FIRST,
    expected: {
      kind: "resolved",
      provider: "codex-cli",
      model: LUNA,
      relationship: "downgrade",
      route: anchorRoute("upgrade", "downgrade"),
    },
  },
  {
    name: "Large 4, Vibe off, Codex and Claude on, Claude first: Haiku itself",
    model: ML4,
    enabled: { "mistral-vibe": off, "codex-cli": on, "claude-code": on },
    priority: CLAUDE_BEFORE_CODEX,
    expected: {
      kind: "resolved",
      provider: "claude-code",
      model: HAIKU,
      relationship: "upgrade",
      route: anchorRoute("upgrade", "exact"),
    },
  },
  {
    name: "Large 4, Vibe off, Codex first but allowDowngrade off: Haiku, the composed downgrade skipped",
    model: ML4,
    enabled: { "mistral-vibe": off, "codex-cli": on, "claude-code": on },
    priority: VIBE_FIRST,
    allowDowngrade: false,
    expected: {
      kind: "resolved",
      provider: "claude-code",
      model: HAIKU,
      relationship: "upgrade",
      route: anchorRoute("upgrade", "exact"),
    },
  },
  {
    name: "Large 4, Vibe and Claude off, Codex on: the Codex spoke",
    model: ML4,
    enabled: { "mistral-vibe": off, "codex-cli": on, "claude-code": off },
    priority: CLAUDE_BEFORE_CODEX,
    expected: {
      kind: "resolved",
      provider: "codex-cli",
      model: LUNA,
      relationship: "downgrade",
      route: anchorRoute("upgrade", "downgrade"),
    },
  },
  {
    name: "Large 4, Vibe and Codex off, Claude on: Haiku",
    model: ML4,
    enabled: { "mistral-vibe": off, "codex-cli": off, "claude-code": on },
    priority: VIBE_FIRST,
    expected: {
      kind: "resolved",
      provider: "claude-code",
      model: HAIKU,
      relationship: "upgrade",
      route: anchorRoute("upgrade", "exact"),
    },
  },
  {
    name: "Large 4, Vibe and Codex off, Claude on but not in priority: Haiku as the terminal",
    model: ML4,
    enabled: { "mistral-vibe": off, "codex-cli": off, "claude-code": on },
    priority: ["mistral-vibe", "codex-cli"],
    expected: {
      kind: "resolved",
      provider: "claude-code",
      model: HAIKU,
      relationship: "upgrade",
      route: anchorRoute("upgrade", "exact"),
    },
  },
  {
    name: "Large 4, everything off: refused naming Vibe, Claude on the anchor and the linked Codex",
    model: ML4,
    enabled: { "mistral-vibe": off, "codex-cli": off, "claude-code": off },
    priority: VIBE_FIRST,
    expected: {
      kind: "refused",
      blocked: [
        { role: "own", provider: "mistral-vibe", model: ML4, effort: "high" },
        { role: "fallback", provider: "claude-code", model: HAIKU, effort: "high" },
        { role: "linked", provider: "codex-cli", model: LUNA, effort: "high" },
      ],
    },
  },
  {
    name: "Luna, Codex on: runs natively on Codex",
    model: LUNA,
    enabled: { "mistral-vibe": on, "codex-cli": on, "claude-code": on },
    priority: VIBE_FIRST,
    expected: {
      kind: "resolved",
      provider: "codex-cli",
      model: LUNA,
      relationship: "exact",
      route: { kind: "direct" },
    },
  },
  {
    name: "Luna, Codex off, Vibe and Claude on: Haiku, never Large 4 (by-name)",
    model: LUNA,
    enabled: { "mistral-vibe": on, "codex-cli": off, "claude-code": on },
    priority: VIBE_FIRST,
    expected: {
      kind: "resolved",
      provider: "claude-code",
      model: HAIKU,
      relationship: "upgrade",
      route: anchorRoute("upgrade", "exact"),
    },
  },
  {
    name: "Luna, Codex and Claude off, Vibe on: refused, the enabled Vibe offering only Large 4",
    model: LUNA,
    enabled: { "mistral-vibe": on, "codex-cli": off, "claude-code": off },
    priority: VIBE_FIRST,
    expected: {
      kind: "refused",
      blocked: [
        { role: "own", provider: "codex-cli", model: LUNA, effort: "high" },
        { role: "fallback", provider: "claude-code", model: HAIKU, effort: "high" },
      ],
    },
  },
  {
    name: "Haiku, Codex first and on: the hub → spoke edge, direct",
    model: HAIKU,
    enabled: { "mistral-vibe": on, "codex-cli": on, "claude-code": on },
    priority: VIBE_FIRST,
    expected: {
      kind: "resolved",
      provider: "codex-cli",
      model: LUNA,
      relationship: "downgrade",
      route: { kind: "direct" },
    },
  },
  {
    name: "Haiku, Codex off: natively on Claude",
    model: HAIKU,
    enabled: { "mistral-vibe": on, "codex-cli": off, "claude-code": on },
    priority: VIBE_FIRST,
    expected: {
      kind: "resolved",
      provider: "claude-code",
      model: HAIKU,
      relationship: "exact",
      route: { kind: "direct" },
    },
  },
  {
    name: "Haiku, Claude and Codex off: refused naming Claude and the linked Codex",
    model: HAIKU,
    enabled: { "mistral-vibe": on, "codex-cli": off, "claude-code": off },
    priority: VIBE_FIRST,
    expected: {
      kind: "refused",
      blocked: [
        { role: "own", provider: "claude-code", model: HAIKU, effort: "high" },
        { role: "linked", provider: "codex-cli", model: LUNA, effort: "high" },
      ],
    },
  },
];

describe("resolveModel — the anchor-path decision table", () => {
  for (const row of DECISION_TABLE) {
    it(row.name, () => {
      const outcome = resolveModel(
        { model: row.model, effort: "high" },
        routingWith(row.priority, row.allowDowngrade),
        configWith(row.enabled),
        unfilteredRouting("catalog-preflight"),
      );
      const { expected } = row;
      if (expected.kind === "refused") {
        expect(outcome.kind).toBe("refused");
        if (outcome.kind !== "refused") return;
        expect(outcome.refusal.cause).toBe("disabled");
        if (outcome.refusal.cause !== "disabled") return;
        expect(outcome.refusal.blocked).toEqual(expected.blocked);
        return;
      }
      expect(outcome.kind).toBe("resolved");
      if (outcome.kind !== "resolved") return;
      const { resolution } = outcome;
      expect(resolution.selected.provider).toBe(expected.provider);
      expect(resolution.selected.concreteModel).toBe(expected.model);
      expect(resolution.selected.thinking).toBe("high");
      expect(resolution.relationship).toBe(expected.relationship);
      expect(resolution.route).toEqual(expected.route);
    });
  }

  it("names the anchor in the reason of an anchor route", () => {
    const outcome = resolveModel(
      { model: ML4, effort: "high" },
      routingWith(VIBE_FIRST),
      configWith({ "mistral-vibe": off, "codex-cli": off, "claude-code": on }),
      unfilteredRouting("catalog-preflight"),
    );
    expect(outcome.kind === "resolved" && outcome.resolution.reason).toContain(
      `mistral-vibe is disabled, so it went through its Claude anchor ${HAIKU}/high (upgrade)`,
    );
  });

  it("keeps the claude-sonnet default for an unknown model only while claude-code is enabled", () => {
    const request = { model: "no-such-model", effort: "medium" } as const;
    const claudeOn = resolveModel(
      request,
      routingWith(VIBE_FIRST),
      configWith({ "mistral-vibe": off, "codex-cli": off, "claude-code": on }),
      unfilteredRouting("catalog-preflight"),
    );
    expect(claudeOn.kind === "resolved" && claudeOn.resolution.selected.family).toBe(
      "claude-sonnet",
    );
    const claudeOff = resolveModel(
      request,
      routingWith(VIBE_FIRST),
      configWith({ "mistral-vibe": on, "codex-cli": on, "claude-code": off }),
      unfilteredRouting("catalog-preflight"),
    );
    expect(claudeOff.kind).toBe("refused");
  });
});

describe("renderRefusal", () => {
  it("writes the spec's lines for Large 4 with every provider off", () => {
    const outcome = resolveModel(
      { model: ML4, effort: "high" },
      routingWith(VIBE_FIRST),
      configWith({ "mistral-vibe": off, "codex-cli": off, "claude-code": off }),
      unfilteredRouting("catalog-preflight"),
    );
    if (outcome.kind !== "refused") throw new Error("expected a refusal");
    expect(renderRefusal(outcome.refusal, "~/.phax/providers.json")).toEqual([
      "✗ `mistral-large-4-0 @ high` cannot run, because no enabled provider serves it",
      "  `mistral-vibe` serves it, and is disabled",
      "  `claude-code` serves its fallback `claude-haiku-5-5 @ high`, and is disabled",
      "  `codex-cli` is linked from `claude-haiku-5-5 @ high`, and is disabled",
      'help: enable one with `"enabled": true` under `"providers"` in `~/.phax/providers.json`',
    ]);
  });

  it("names a provider the security filter refused", () => {
    const outcome = resolveModel(
      { model: ML4, effort: "high" },
      routingWith(VIBE_FIRST),
      configWith({ "mistral-vibe": off, "codex-cli": on, "claude-code": off }),
      (provider) =>
        provider === "codex-cli" ? { allowed: false, reason: "no sandbox" } : { allowed: true },
    );
    if (outcome.kind !== "refused") throw new Error("expected a refusal");
    expect(renderRefusal(outcome.refusal, "providers.json")).toContain(
      "  `codex-cli` is skipped for security (no sandbox)",
    );
  });
});

// ── Property: a reference walk over the anchor path ────────────────────────────────

const PROVIDERS: ReadonlyArray<ProviderId> = ["claude-code", "mistral-vibe", "codex-cli"];
const EFFORTS: ReadonlyArray<ThinkingLevel> = [
  "none",
  "off",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultracode",
  "ultra",
];

const CATALOG_IDS: ReadonlyArray<string> = Object.values(DEFAULT_PROVIDER_CONFIG.providers).flatMap(
  (provider) =>
    Object.values(provider.families ?? {}).flatMap((family) => family.models.map((m) => m.id)),
);

function belowFloor(routing: ModelRouting, relation: Relationship): boolean {
  return !routing.allowDowngrade && (relation === "downgrade" || relation === "no_equivalent");
}

function familiesOf(provider: ProviderId, cfg: ProviderConfig): ReadonlyArray<ModelFamily> {
  const families = cfg.providers[provider]?.families ?? {};
  return Object.keys(families).flatMap((key) => {
    const location = entryFor(families[key]?.models[0]?.id ?? "", cfg);
    return location === undefined ? [] : [location.family];
  });
}

/** Whether some enabled provider is reachable for the request, walked from the catalog's
 *  primitives: claude-code while enabled; for a Claude request, an enabled spoke provider with a
 *  hub → spoke edge above the floor; for a spoke request, its own enabled provider, or an enabled
 *  spoke provider linked from its anchor above the floor. */
function referenceReachable(
  model: string,
  effort: ThinkingLevel,
  routing: ModelRouting,
  flags: Enabled,
): boolean {
  const cfg = configWith(flags);
  const enabled = (provider: ProviderId): boolean => flags[provider];
  if (enabled("claude-code")) return true;
  const location = entryFor(model, cfg);
  if (location === undefined) return false;
  if (isClaudeFamily(location.family)) {
    return routing.providerPriority.some(
      (provider) =>
        provider !== "claude-code" &&
        enabled(provider) &&
        familiesOf(provider, cfg).some((family) => {
          const sub = equivalentFor(model, effort, family, routing, cfg);
          return sub !== undefined && !belowFloor(routing, sub.relation);
        }),
    );
  }
  if (enabled(location.provider)) return true;
  const anchor = anchorFor(model, effort, routing, cfg);
  if (anchor === undefined) return false;
  return routing.providerPriority.some((provider) => {
    if (provider === location.provider || provider === "claude-code" || !enabled(provider)) {
      return false;
    }
    const link = linkedSpoke(provider, anchor.model, anchor.effort, routing, cfg);
    return (
      link !== undefined && !belowFloor(routing, composeRelations(anchor.toAnchor, link.relation))
    );
  });
}

const priorityArb = fc
  .tuple(fc.constantFrom(...PROVIDERS), fc.shuffledSubarray([...PROVIDERS]))
  .map(([head, rest]): ModelRouting["providerPriority"] => [
    head,
    ...rest.filter((provider) => provider !== head),
  ]);

describe("resolveModel — property: the anchor path (ac-disabled-claude-never)", () => {
  it("never selects a disabled provider nor an unnamed by-name entry, and refuses only when nothing is reachable", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...CATALOG_IDS),
        fc.constantFrom(...EFFORTS),
        fc.record({
          "claude-code": fc.boolean(),
          "mistral-vibe": fc.boolean(),
          "codex-cli": fc.boolean(),
        }),
        priorityArb,
        fc.boolean(),
        (model, effort, enabled, priority, allowDowngrade) => {
          const routing = routingWith(priority, allowDowngrade);
          const cfg = configWith(enabled);
          const outcome = resolveModel(
            { model, effort },
            routing,
            cfg,
            unfilteredRouting("catalog-preflight"),
          );
          const reachable = referenceReachable(model, effort, routing, enabled);
          if (outcome.kind === "refused") {
            expect(reachable).toBe(false);
            expect(outcome.refusal.cause).toBe("disabled");
            if (outcome.refusal.cause !== "disabled") return;
            for (const blocked of outcome.refusal.blocked) {
              expect(enabled[blocked.provider]).toBe(false);
            }
            return;
          }
          expect(reachable).toBe(true);
          const { selected } = outcome.resolution;
          expect(enabled[selected.provider]).toBe(true);
          if (selected.concreteModel !== model) {
            expect(entryFor(selected.concreteModel, cfg)?.entry.status).not.toBe("by-name");
          }
        },
      ),
      { seed: 20261202, numRuns: 500 },
    );
  });
});
