import type { ModelRouting } from "../../schemas/modelRouting.js";
import type { CatalogEntry, ProviderConfig } from "../../schemas/providerConfig.js";
import type { ModelFamily, ProviderId, Relationship, ThinkingLevel } from "./types.js";

// Ordinal positions used to compute nearest-effort alternatives. `none` and
// `off` both sit at 0 — they represent "no reasoning" for different vendors.
// Ties prefer the lower (more conservative) supported level.
const EFFORT_ORDINAL: Record<ThinkingLevel, number> = {
  none: 0,
  off: 0,
  low: 1,
  medium: 2,
  high: 3,
  xhigh: 4,
  max: 5,
  ultracode: 6,
  ultra: 7,
};

export interface CatalogLocation {
  readonly provider: ProviderId;
  readonly family: ModelFamily;
  readonly entry: CatalogEntry;
}

// Enumerate every (provider, family, entry) tuple in the catalog. The provider
// key is asserted as ProviderId because the ProviderConfig type keys `providers`
// with plain strings (loosened at the schema boundary); every id we ship is a
// concrete ProviderId.
function* catalogEntries(providerCfg: ProviderConfig): Generator<CatalogLocation> {
  for (const [provider, providerEntry] of Object.entries(providerCfg.providers)) {
    const families = providerEntry.families;
    if (!families) continue;
    for (const [family, familyEntry] of Object.entries(families)) {
      for (const entry of familyEntry.models) {
        yield {
          provider: provider as ProviderId,
          family: family as ModelFamily,
          entry,
        };
      }
    }
  }
}

/**
 * Return the {@link ModelFamily} that owns a concrete versioned model id, or
 * undefined when the id is not present in the catalog. Iteration order follows
 * the provider config; the first match wins.
 */
export function familyOfId(id: string, providerCfg: ProviderConfig): ModelFamily | undefined {
  for (const location of catalogEntries(providerCfg)) {
    if (location.entry.id === id) return location.family;
  }
  return undefined;
}

/**
 * Return the {@link CatalogLocation} for a concrete versioned model id, or
 * undefined when the id is not in the catalog.
 */
export function entryFor(id: string, providerCfg: ProviderConfig): CatalogLocation | undefined {
  for (const location of catalogEntries(providerCfg)) {
    if (location.entry.id === id) return location;
  }
  return undefined;
}

/**
 * Return the efforts a specific catalog entry supports, or undefined when the
 * id is not in the catalog. Efforts are per entry (per version), not per
 * family.
 */
export function effortsFor(
  id: string,
  providerCfg: ProviderConfig,
): ReadonlyArray<ThinkingLevel> | undefined {
  return entryFor(id, providerCfg)?.entry.efforts;
}

/**
 * True when the catalog entry with this id is marked `deprecated`.
 */
export function isDeprecated(id: string, providerCfg: ProviderConfig): boolean {
  return entryFor(id, providerCfg)?.entry.status === "deprecated";
}

/**
 * Return the efforts a catalog entry supports, ordered by proximity to
 * `requestedEffort` (nearest first). Empty when the id is not in the catalog.
 * Used by the preflight to build actionable alternatives; not consulted by
 * resolveModel itself.
 */
export function nearestEfforts(
  id: string,
  requestedEffort: ThinkingLevel,
  providerCfg: ProviderConfig,
): ReadonlyArray<ThinkingLevel> {
  const efforts = effortsFor(id, providerCfg);
  if (!efforts || efforts.length === 0) return [];
  const target = EFFORT_ORDINAL[requestedEffort];
  return efforts.toSorted((a, b) => {
    const da = Math.abs(EFFORT_ORDINAL[a] - target);
    const db = Math.abs(EFFORT_ORDINAL[b] - target);
    if (da !== db) return da - db;
    return EFFORT_ORDINAL[a] - EFFORT_ORDINAL[b];
  });
}

const RELATION_INVERSE: Record<Relationship, Relationship> = {
  exact: "exact",
  equivalent: "equivalent",
  upgrade: "downgrade",
  downgrade: "upgrade",
  fallback: "fallback",
  no_equivalent: "no_equivalent",
};

function invertRelation(rel: Relationship): Relationship {
  return RELATION_INVERSE[rel];
}

/** The relation of two steps taken one after the other: the weaker step wins. */
export function composeRelations(a: Relationship, b: Relationship): Relationship {
  if (a === "no_equivalent" || b === "no_equivalent") return "no_equivalent";
  if (a === "fallback" || b === "fallback") return "fallback";
  if (a === "downgrade" || b === "downgrade") return "downgrade";
  if (a === "upgrade" || b === "upgrade") return "upgrade";
  if (a === "exact") return b;
  if (b === "exact") return a;
  return "equivalent";
}

const CLAUDE_FAMILIES: readonly ModelFamily[] = [
  "claude-haiku",
  "claude-sonnet",
  "claude-opus",
  "claude-fable",
];

export function isClaudeFamily(family: ModelFamily): boolean {
  return CLAUDE_FAMILIES.includes(family);
}

export interface EquivalentSubstitution {
  readonly id: string;
  readonly effort: ThinkingLevel;
  readonly relation: Relationship;
}

/**
 * Look up the equivalent catalog entry in `targetFamily` for a concrete
 * `(id, effort)` request, using the Claude-hub star. Returns undefined when no
 * edge exists.
 *
 * Semantics:
 * - hub → spoke: search the equivalence table for an entry whose canonical
 *   {claude, effort} matches the request AND whose spoke id belongs to
 *   `targetFamily`. Return that spoke entry with the stored relation.
 *   Deprecated and by-name spokes are skipped — a Claude phase is never
 *   routed onto a retired provider model, nor onto one reached only when
 *   named. Both keep their edges for the spoke → hub fallback.
 * - spoke → hub: direct lookup `equivalence[id][effort]`; invert the relation.
 * - spoke → spoke: compose the two hops through the Claude hub.
 */
export function equivalentFor(
  id: string,
  effort: ThinkingLevel,
  targetFamily: ModelFamily,
  routing: ModelRouting,
  providerCfg: ProviderConfig,
): EquivalentSubstitution | undefined {
  const sourceLocation = entryFor(id, providerCfg);
  const sourceFamily = sourceLocation?.family;
  if (!sourceFamily) return undefined;
  if (sourceFamily === targetFamily) return undefined;

  const sourceIsClaude = isClaudeFamily(sourceFamily);
  const targetIsClaude = isClaudeFamily(targetFamily);

  if (sourceIsClaude && !targetIsClaude) {
    return hubToSpoke(id, effort, targetFamily, routing, providerCfg);
  }
  if (!sourceIsClaude && targetIsClaude) {
    return spokeToHub(id, effort, targetFamily, routing, providerCfg);
  }
  if (!sourceIsClaude && !targetIsClaude) {
    // Route spoke1 → hub → spoke2, composing the two relations.
    const toHub = spokeToHubAny(id, effort, routing, providerCfg);
    if (!toHub) return undefined;
    const toSpoke = hubToSpoke(toHub.id, toHub.effort, targetFamily, routing, providerCfg);
    if (!toSpoke) return undefined;
    return {
      id: toSpoke.id,
      effort: toSpoke.effort,
      relation: composeRelations(toHub.relation, toSpoke.relation),
    };
  }
  // sourceIsClaude && targetIsClaude — cross-Claude-family is not translated
  // through the equivalence table (Claude ↔ Claude is same-hub, resolved
  // natively by the caller). Reserved for future use.
  return undefined;
}

/**
 * Hub → spoke. An edge for the exact `(claudeId, claudeEffort)` wins. Without
 * one, the edge of `targetFamily` anchored on the same Claude id whose Claude
 * effort is nearest is taken (ties prefer the lower), and the relation records
 * the shift: a lower Claude effort than asked is a downgrade, a higher one an
 * upgrade. This serves a spoke that offers fewer levels than its anchor, such
 * as Mistral's `off` and `high`. `ultracode` is never matched this way: it
 * stays Claude's own ceiling.
 */
function hubToSpoke(
  claudeId: string,
  claudeEffort: ThinkingLevel,
  targetFamily: ModelFamily,
  routing: ModelRouting,
  providerCfg: ProviderConfig,
): EquivalentSubstitution | undefined {
  let nearest: { readonly sub: EquivalentSubstitution; readonly distance: number } | undefined;
  for (const { location, spokeEffort, edge } of activeEdgesOn(claudeId, routing, providerCfg)) {
    if (location.family !== targetFamily) continue;
    if (edge.effort === claudeEffort) {
      return { id: location.entry.id, effort: spokeEffort, relation: edge.relation };
    }
    if (claudeEffort === "ultracode") continue;
    const shift = EFFORT_ORDINAL[edge.effort] - EFFORT_ORDINAL[claudeEffort];
    const distance = Math.abs(shift);
    const closer =
      nearest === undefined ||
      distance < nearest.distance ||
      (distance === nearest.distance && shift < 0);
    if (!closer) continue;
    nearest = {
      sub: {
        id: location.entry.id,
        effort: spokeEffort,
        relation: composeRelations(edge.relation, shift < 0 ? "downgrade" : "upgrade"),
      },
      distance,
    };
  }
  return nearest?.sub;
}

// Every edge anchored on `claudeId` whose spoke is an active catalog entry, in table order. A
// deprecated or by-name spoke keeps its edges for spoke → hub fallback, but is never a valid
// destination from the hub.
function* activeEdgesOn(
  claudeId: string,
  routing: ModelRouting,
  providerCfg: ProviderConfig,
): Generator<{
  readonly location: CatalogLocation;
  readonly spokeEffort: ThinkingLevel;
  readonly edge: ModelRouting["equivalence"][string][string];
}> {
  for (const [spokeId, byEffort] of Object.entries(routing.equivalence)) {
    const location = entryFor(spokeId, providerCfg);
    if (location?.entry.status !== "active") continue;
    for (const [spokeEffort, edge] of Object.entries(byEffort)) {
      if (edge.claude !== claudeId) continue;
      // The record keys efforts as plain strings; every key the table holds is a ThinkingLevel.
      yield { location, spokeEffort: spokeEffort as ThinkingLevel, edge };
    }
  }
}

/** The Claude anchor of a spoke at one effort, with the spoke → anchor relation. */
export interface SpokeAnchor {
  readonly model: string;
  readonly family: ModelFamily;
  readonly effort: ThinkingLevel;
  /** Stated from the spoke's side: the stored hub-centric relation, inverted. */
  readonly toAnchor: Relationship;
}

/**
 * The Claude anchor of `spokeId` at exactly `effort`: its edge's Claude entry and effort, or
 * undefined when the spoke has no edge at that effort or the edge names an uncatalogued id.
 */
export function anchorFor(
  spokeId: string,
  effort: ThinkingLevel,
  routing: ModelRouting,
  providerCfg: ProviderConfig,
): SpokeAnchor | undefined {
  const edge = routing.equivalence[spokeId]?.[effort];
  if (!edge) return undefined;
  const claudeLocation = entryFor(edge.claude, providerCfg);
  if (!claudeLocation || !isClaudeFamily(claudeLocation.family)) return undefined;
  return {
    model: edge.claude,
    family: claudeLocation.family,
    effort: edge.effort,
    toAnchor: invertRelation(edge.relation),
  };
}

/** A spoke linked from a Claude anchor, with the anchor → spoke relation. */
export interface LinkedSpoke {
  readonly id: string;
  readonly family: ModelFamily;
  readonly effort: ThinkingLevel;
  readonly relation: Relationship;
}

/**
 * The spoke of `provider` linked from the Claude anchor `(claudeId, claudeEffort)`: the first
 * active entry in table order with an edge on exactly that anchor and effort. Only an exact edge
 * links: the anchor path never shifts effort, and never reaches a by-name or deprecated entry.
 */
export function linkedSpoke(
  provider: ProviderId,
  claudeId: string,
  claudeEffort: ThinkingLevel,
  routing: ModelRouting,
  providerCfg: ProviderConfig,
): LinkedSpoke | undefined {
  for (const { location, spokeEffort, edge } of activeEdgesOn(claudeId, routing, providerCfg)) {
    if (location.provider !== provider || edge.effort !== claudeEffort) continue;
    return {
      id: location.entry.id,
      family: location.family,
      effort: spokeEffort,
      relation: edge.relation,
    };
  }
  return undefined;
}

function spokeToHub(
  spokeId: string,
  spokeEffort: ThinkingLevel,
  targetFamily: ModelFamily,
  routing: ModelRouting,
  providerCfg: ProviderConfig,
): EquivalentSubstitution | undefined {
  const edge = routing.equivalence[spokeId]?.[spokeEffort];
  if (!edge) return undefined;
  const claudeLocation = entryFor(edge.claude, providerCfg);
  if (!claudeLocation || claudeLocation.family !== targetFamily) return undefined;
  return {
    id: edge.claude,
    effort: edge.effort,
    relation: invertRelation(edge.relation),
  };
}

function spokeToHubAny(
  spokeId: string,
  spokeEffort: ThinkingLevel,
  routing: ModelRouting,
  providerCfg: ProviderConfig,
): EquivalentSubstitution | undefined {
  const edge = routing.equivalence[spokeId]?.[spokeEffort];
  if (!edge) return undefined;
  const claudeLocation = entryFor(edge.claude, providerCfg);
  if (!claudeLocation) return undefined;
  return {
    id: edge.claude,
    effort: edge.effort,
    relation: invertRelation(edge.relation),
  };
}
