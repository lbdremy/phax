import type { ModelRouting } from "../../schemas/modelRouting.js";
import type { CatalogEntry, ProviderConfig } from "../../schemas/providerConfig.js";
import {
  anchorFor,
  cataloguedMistralIds,
  composeRelations,
  entryFor,
  equivalentFor,
  familyOfId,
  isClaudeFamily,
  isMistralId,
  linkedSpoke,
  type LinkedSpoke,
  type SpokeAnchor,
} from "./catalog.js";
import type {
  BlockedProvider,
  DisabledRefusal,
  ModelFamily,
  ProviderId,
  Relationship,
  RoutingOutcome,
  RoutingRequest,
  RoutingResolution,
  RoutingRoute,
  SecurityFilter,
  ThinkingLevel,
} from "./types.js";

interface FamilyResolution {
  readonly family: ModelFamily;
  readonly source: "catalog" | "configured" | "heuristic" | "fallback";
}

// The catalog is read first, so a catalogued Mistral id resolves as before. An
// uncatalogued id containing `mistral` is refused before requestedModelNormalization
// is read: no family is guessed for it.
function resolveFamily(
  model: string,
  routing: ModelRouting,
  providerCfg: ProviderConfig,
): FamilyResolution | "uncatalogued" {
  const catalogFamily = familyOfId(model, providerCfg);
  if (catalogFamily) return { family: catalogFamily, source: "catalog" };
  if (isMistralId(model)) return "uncatalogued";

  const configured = routing.requestedModelNormalization[model];
  if (configured) return { family: configured, source: "configured" };

  const lower = model.toLowerCase();
  if (lower.includes("sonnet")) return { family: "claude-sonnet", source: "heuristic" };
  if (lower.includes("opus")) return { family: "claude-opus", source: "heuristic" };
  if (lower.includes("haiku")) return { family: "claude-haiku", source: "heuristic" };
  if (lower.includes("fable")) return { family: "claude-fable", source: "heuristic" };
  if (lower.includes("gpt") || lower.includes("openai") || lower.includes("chatgpt")) {
    return { family: "openai-gpt", source: "heuristic" };
  }

  return { family: "claude-sonnet", source: "fallback" };
}

// Catalog entries within a family are listed newest-first (see
// DEFAULT_PROVIDER_CONFIG in defaults.ts), so the first active entry is the
// family's current model. This is what an unresolved id (an alias like
// `opus`, a heuristic match, or the terminal Sonnet fallback) resolves to.
// A by-name entry is reached only by its exact id, never through an alias or a
// configured requestedModelNormalization key. A family whose only entries are
// by-name therefore has no entry for any other id: the provider does not serve
// that request, and routing goes on as it does for a provider without the
// family (to the next provider, the anchor path, or the claude-sonnet default).
function pickActiveEntry(
  provider: ProviderId,
  family: ModelFamily,
  requestedId: string,
  providerCfg: ProviderConfig,
): CatalogEntry | undefined {
  const familyEntry = providerCfg.providers[provider]?.families?.[family];
  if (!familyEntry) return undefined;
  const exact = familyEntry.models.find(
    (m) => m.id === requestedId && (m.status === "active" || m.status === "by-name"),
  );
  if (exact) return exact;
  const anyActive = familyEntry.models.find((m) => m.status === "active");
  if (anyActive) return anyActive;
  // Fall back to the first deprecated entry: a family with no active entry
  // still names the model its provider would run, but never a by-name one.
  return familyEntry.models.find((m) => m.status === "deprecated");
}

function nearestSupportedEffort(entry: CatalogEntry, effort: ThinkingLevel): ThinkingLevel {
  if (entry.efforts.includes(effort)) return effort;
  // Reuse the ordinal-based nearest-effort helper via a per-entry providerCfg
  // wrapping isn't ergonomic; recompute inline against the entry's own efforts.
  const ORDINAL: Record<ThinkingLevel, number> = {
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
  const target = ORDINAL[effort];
  let best = entry.efforts[0];
  let bestDistance = Math.abs(ORDINAL[best] - target);
  for (const candidate of entry.efforts) {
    const d = Math.abs(ORDINAL[candidate] - target);
    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}

function buildSelected(
  provider: ProviderId,
  family: ModelFamily,
  thinking: ThinkingLevel | undefined,
  concreteModel: string,
): RoutingResolution["selected"] {
  if (thinking === undefined) {
    return { provider, family, concreteModel };
  }
  return { provider, family, thinking, concreteModel };
}

type Skipped = { readonly provider: ProviderId; readonly reason: string };

// Append a sentence to the resolution reason listing every provider skipped
// because the caller-supplied security filter rejected it, and attach the
// structured `skippedForSecurity` field. Returns the resolution unchanged when
// no skips occurred so existing no-filter call sites stay byte-for-byte equal.
function finalize(base: RoutingResolution, skipped: ReadonlyArray<Skipped>): RoutingOutcome {
  if (skipped.length === 0) return { kind: "resolved", resolution: base };
  const list = skipped.map((s) => `${s.provider} (${s.reason})`).join(", ");
  return {
    kind: "resolved",
    resolution: {
      ...base,
      reason: `${base.reason} Skipped for security: ${list}.`,
      skippedForSecurity: skipped.map((s) => ({ provider: s.provider, reason: s.reason })),
    },
  };
}

// An exhaustive switch's default: the types leave no value to reach it. This
// module imports no Effect, so it does not use Effect's `absurd`.
function unreachable(value: never): never {
  throw new Error(`Unhandled family source: ${JSON.stringify(value)}`);
}

function familyOriginNote(request: RoutingRequest, source: FamilyResolution["source"]): string {
  switch (source) {
    case "catalog":
      return "";
    case "configured":
      return "";
    case "heuristic":
      return ` (heuristic from "${request.model}")`;
    case "fallback":
      return ` (unknown model "${request.model}", defaulted to claude-sonnet)`;
    default:
      return unreachable(source);
  }
}

function selectionNote(provider: ProviderId, terminal: boolean): string {
  return terminal
    ? "terminal provider claude-code selected after exhausting providerPriority"
    : `Provider priority selected ${provider}`;
}

function reasonForSameFamily(
  request: RoutingRequest,
  requestedFamily: ModelFamily,
  familySource: FamilyResolution["source"],
  provider: ProviderId,
  concreteModel: string,
  selectedEffort: ThinkingLevel | undefined,
  relationship: Relationship,
  terminal: boolean,
): string {
  const origin = familyOriginNote(request, familySource);
  const effortSuffix = selectedEffort !== undefined ? `/${selectedEffort}` : "";
  return `${selectionNote(provider, terminal)}; ${requestedFamily}/${request.effort}${origin} runs natively on ${provider} as ${concreteModel}${effortSuffix} (${relationship}).`;
}

function reasonForCrossFamily(
  request: RoutingRequest,
  requestedFamily: ModelFamily,
  familySource: FamilyResolution["source"],
  provider: ProviderId,
  selectedFamily: ModelFamily,
  concreteModel: string,
  selectedEffort: ThinkingLevel | undefined,
  relationship: Relationship,
): string {
  const origin = familyOriginNote(request, familySource);
  const effortSuffix = selectedEffort !== undefined ? `/${selectedEffort}` : "";
  return `Provider priority selected ${provider}; ${requestedFamily}/${request.effort}${origin} translated via Claude hub to ${selectedFamily} → ${concreteModel}${effortSuffix} (${relationship}).`;
}

const DIRECT: RoutingRoute = { kind: "direct" };

// allowDowngrade is the capability floor: a substitution whose relation is a
// downgrade, or has no equivalent, is not taken when it is off.
function belowFloor(routing: ModelRouting, relation: Relationship): boolean {
  return !routing.allowDowngrade && (relation === "downgrade" || relation === "no_equivalent");
}

function isEnabled(provider: ProviderId, providerCfg: ProviderConfig): boolean {
  return providerCfg.providers[provider]?.enabled === true;
}

/** What one call to resolveModel walks over, and the security skips it noted on the way. */
interface Walk {
  readonly request: RoutingRequest;
  readonly familyResolution: FamilyResolution;
  readonly routing: ModelRouting;
  readonly providerCfg: ProviderConfig;
  readonly securityFilter: SecurityFilter | undefined;
  readonly skipped: Skipped[];
}

function requestedOf(walk: Walk): RoutingResolution["requested"] {
  return {
    model: walk.request.model,
    family: walk.familyResolution.family,
    effort: walk.request.effort,
  };
}

// True when the security filter lets `provider` run; a refusal is noted.
function passesSecurity(walk: Walk, provider: ProviderId): boolean {
  if (!walk.securityFilter) return true;
  const decision = walk.securityFilter(provider);
  if (decision.allowed) return true;
  walk.skipped.push({ provider, reason: decision.reason ?? "blocked by security policy" });
  return false;
}

// The enabled providers of providerPriority, in order, that the security
// filter lets run; `exclude` (a disabled spoke's own provider) is never one.
function* usableProviders(walk: Walk, exclude?: ProviderId): Generator<ProviderId> {
  for (const provider of walk.routing.providerPriority) {
    if (provider === exclude) continue;
    if (!isEnabled(provider, walk.providerCfg)) continue;
    if (!passesSecurity(walk, provider)) continue;
    yield provider;
  }
}

function tryProviderSameFamily(
  provider: ProviderId,
  walk: Walk,
  terminal: boolean,
): RoutingResolution | undefined {
  const { request, familyResolution, providerCfg } = walk;
  const requestedFamily = familyResolution.family;
  const entry = pickActiveEntry(provider, requestedFamily, request.model, providerCfg);
  if (!entry) return undefined;
  const clampedEffort = nearestSupportedEffort(entry, request.effort);
  const idMatches = entry.id === request.model;
  const effortMatches = clampedEffort === request.effort;
  const relationship: Relationship = idMatches && effortMatches ? "exact" : "equivalent";
  return {
    requested: requestedOf(walk),
    selected: buildSelected(provider, requestedFamily, clampedEffort, entry.id),
    relationship,
    route: DIRECT,
    reason: reasonForSameFamily(
      request,
      requestedFamily,
      familyResolution.source,
      provider,
      entry.id,
      clampedEffort,
      relationship,
      terminal,
    ),
  };
}

// A Claude request on a spoke provider: hub → spoke through the equivalence
// table (by-name and deprecated spokes skipped), with the capability floor.
function tryProviderCrossFamily(provider: ProviderId, walk: Walk): RoutingResolution | undefined {
  const { request, familyResolution, routing, providerCfg } = walk;
  const providerFamilies = providerCfg.providers[provider]?.families;
  if (!providerFamilies) return undefined;

  for (const family of Object.keys(providerFamilies) as ModelFamily[]) {
    if (family === familyResolution.family) continue;
    const substitution = equivalentFor(request.model, request.effort, family, routing, providerCfg);
    if (!substitution) continue;
    if (belowFloor(routing, substitution.relation)) continue;
    // The equivalent id must be in this provider's family models.
    const familyEntry = providerFamilies[family];
    const entry = familyEntry?.models.find((m) => m.id === substitution.id);
    if (!entry) continue;

    return {
      requested: requestedOf(walk),
      selected: buildSelected(provider, family, substitution.effort, entry.id),
      relationship: substitution.relation,
      route: DIRECT,
      reason: reasonForCrossFamily(
        request,
        familyResolution.family,
        familyResolution.source,
        provider,
        family,
        entry.id,
        substitution.effort,
        substitution.relation,
      ),
    };
  }
  return undefined;
}

function tryProvider(provider: ProviderId, walk: Walk): RoutingResolution | undefined {
  const providerEntry = walk.providerCfg.providers[provider];
  if (!providerEntry) return undefined;
  if (!providerEntry.families?.[walk.familyResolution.family]) {
    return tryProviderCrossFamily(provider, walk);
  }
  return tryProviderSameFamily(provider, walk, false);
}

// The terminal default of a request nothing else serves: claude-code's
// current Sonnet, or, with no Sonnet entry at all, the requested id verbatim.
function sonnetDefault(walk: Walk): RoutingResolution {
  const { request, familyResolution, providerCfg } = walk;
  const requestedFamily = familyResolution.family;
  const sonnetEntry = pickActiveEntry("claude-code", "claude-sonnet", request.model, providerCfg);
  if (sonnetEntry) {
    const clamped = nearestSupportedEffort(sonnetEntry, request.effort);
    return {
      requested: requestedOf(walk),
      selected: buildSelected("claude-code", "claude-sonnet", clamped, sonnetEntry.id),
      relationship: "no_equivalent",
      route: DIRECT,
      reason: `No matching provider for ${requestedFamily}/${request.effort}; defaulted to claude-code/claude-sonnet.`,
    };
  }
  return {
    requested: requestedOf(walk),
    selected: buildSelected("claude-code", "claude-sonnet", request.effort, request.model),
    relationship: "no_equivalent",
    route: DIRECT,
    reason: `No matching provider for ${requestedFamily}/${request.effort}; defaulted to claude-code with requested id.`,
  };
}

// ── Claude requests ────────────────────────────────────────────────────────────

// claude-code serves the request natively; another enabled provider through
// hub → spoke; claude-code is the terminal only while enabled.
function resolveClaudeRequest(walk: Walk): RoutingOutcome {
  for (const provider of usableProviders(walk)) {
    const resolution = tryProvider(provider, walk);
    if (resolution) return finalize(resolution, walk.skipped);
  }
  if (isEnabled("claude-code", walk.providerCfg)) {
    const native = tryProviderSameFamily("claude-code", walk, true);
    return finalize(native ?? sonnetDefault(walk), walk.skipped);
  }
  return { kind: "refused", refusal: claudeRefusal(walk) };
}

function claudeRefusal(walk: Walk): DisabledRefusal {
  const { request, familyResolution, providerCfg } = walk;
  const own = pickActiveEntry("claude-code", familyResolution.family, request.model, providerCfg);
  const blocked: BlockedProvider[] = [
    {
      role: "own",
      provider: "claude-code",
      model: own?.id ?? request.model,
      effort: own ? nearestSupportedEffort(own, request.effort) : request.effort,
    },
  ];
  for (const provider of walk.routing.providerPriority) {
    if (provider === "claude-code" || isEnabled(provider, providerCfg)) continue;
    const linked = tryProvider(provider, walk);
    if (!linked) continue;
    blocked.push({
      role: "linked",
      provider,
      model: linked.selected.concreteModel,
      effort: linked.selected.thinking ?? request.effort,
    });
  }
  return {
    cause: "disabled",
    requested: requestedOf(walk),
    anchor: null,
    blocked,
    skippedForSecurity: [...walk.skipped],
  };
}

// ── Spoke requests ─────────────────────────────────────────────────────────────

// The provider that serves a spoke request itself: the catalog entry's, else
// the first provider in priority order serving the configured or heuristic
// family.
function ownProviderOf(walk: Walk): ProviderId | undefined {
  const { request, familyResolution, routing, providerCfg } = walk;
  if (familyResolution.source === "catalog") return entryFor(request.model, providerCfg)?.provider;
  return routing.providerPriority.find(
    (provider) =>
      providerCfg.providers[provider]?.families?.[familyResolution.family] !== undefined,
  );
}

function reasonThroughAnchor(
  walk: Walk,
  own: ProviderId | undefined,
  anchor: SpokeAnchor,
  provider: ProviderId,
  concreteModel: string,
  selectedEffort: ThinkingLevel,
  relationship: Relationship,
  terminal: boolean,
): string {
  const { request, familyResolution } = walk;
  const origin = familyOriginNote(request, familyResolution.source);
  const ownNote =
    own === undefined
      ? ""
      : `${own} is ${isEnabled(own, walk.providerCfg) ? "skipped for security" : "disabled"}, so it `;
  return `${selectionNote(provider, terminal)}; ${familyResolution.family}/${request.effort}${origin}: ${ownNote}went through its Claude anchor ${anchor.model}/${anchor.effort} (${anchor.toAnchor}) to ${provider} as ${concreteModel}/${selectedEffort} (${relationship}).`;
}

// One step from the anchor: claude-code runs the anchor itself, another spoke
// provider runs the spoke linked from it. The floor applies to the composed
// relation.
function throughAnchor(
  walk: Walk,
  provider: ProviderId,
  own: ProviderId | undefined,
  anchor: SpokeAnchor,
  terminal: boolean,
): RoutingResolution | undefined {
  const { routing, providerCfg } = walk;
  const step: LinkedSpoke | undefined =
    provider === "claude-code"
      ? { id: anchor.model, family: anchor.family, effort: anchor.effort, relation: "exact" }
      : linkedSpoke(provider, anchor.model, anchor.effort, routing, providerCfg);
  if (!step) return undefined;
  const relationship = composeRelations(anchor.toAnchor, step.relation);
  if (belowFloor(routing, relationship)) return undefined;
  return {
    requested: requestedOf(walk),
    selected: buildSelected(provider, step.family, step.effort, step.id),
    relationship,
    route: {
      kind: "anchor",
      anchor: { model: anchor.model, effort: anchor.effort },
      toAnchor: anchor.toAnchor,
      fromAnchor: step.relation,
    },
    reason: reasonThroughAnchor(
      walk,
      own,
      anchor,
      provider,
      step.id,
      step.effort,
      relationship,
      terminal,
    ),
  };
}

// A spoke request runs natively on its own provider while that one is enabled
// (whatever providerPriority says). Otherwise it goes along its anchor path:
// the first enabled provider in priority order reachable from its Claude
// anchor, with claude-code the terminal only while enabled.
function resolveSpokeRequest(walk: Walk): RoutingOutcome {
  const own = ownProviderOf(walk);
  if (own !== undefined && isEnabled(own, walk.providerCfg) && passesSecurity(walk, own)) {
    const native = tryProviderSameFamily(own, walk, false);
    if (native) return finalize(native, walk.skipped);
  }

  const anchor = anchorFor(walk.request.model, walk.request.effort, walk.routing, walk.providerCfg);
  if (anchor) {
    for (const provider of usableProviders(walk, own)) {
      const resolution = throughAnchor(walk, provider, own, anchor, false);
      if (resolution) return finalize(resolution, walk.skipped);
    }
  }
  if (isEnabled("claude-code", walk.providerCfg)) {
    const onAnchor = anchor ? throughAnchor(walk, "claude-code", own, anchor, true) : undefined;
    return finalize(onAnchor ?? sonnetDefault(walk), walk.skipped);
  }
  return { kind: "refused", refusal: spokeRefusal(walk, own, anchor) };
}

function spokeRefusal(
  walk: Walk,
  own: ProviderId | undefined,
  anchor: SpokeAnchor | undefined,
): DisabledRefusal {
  const { request, familyResolution, routing, providerCfg } = walk;
  const blocked: BlockedProvider[] = [];
  if (own !== undefined && !isEnabled(own, providerCfg)) {
    const entry = pickActiveEntry(own, familyResolution.family, request.model, providerCfg);
    blocked.push({
      role: "own",
      provider: own,
      model: entry?.id ?? request.model,
      effort: entry ? nearestSupportedEffort(entry, request.effort) : request.effort,
    });
  }
  if (anchor) {
    blocked.push({
      role: "fallback",
      provider: "claude-code",
      model: anchor.model,
      effort: anchor.effort,
    });
    for (const provider of routing.providerPriority) {
      if (provider === own || provider === "claude-code" || isEnabled(provider, providerCfg)) {
        continue;
      }
      const linked = linkedSpoke(provider, anchor.model, anchor.effort, routing, providerCfg);
      if (!linked || belowFloor(routing, composeRelations(anchor.toAnchor, linked.relation))) {
        continue;
      }
      blocked.push({ role: "linked", provider, model: linked.id, effort: linked.effort });
    }
  } else {
    const sonnet = pickActiveEntry("claude-code", "claude-sonnet", request.model, providerCfg);
    if (sonnet) {
      blocked.push({
        role: "fallback",
        provider: "claude-code",
        model: sonnet.id,
        effort: nearestSupportedEffort(sonnet, request.effort),
      });
    }
  }
  return {
    cause: "disabled",
    requested: requestedOf(walk),
    anchor: anchor ? { model: anchor.model, effort: anchor.effort } : null,
    blocked,
    skippedForSecurity: [...walk.skipped],
  };
}

/**
 * Why a caller routes without a security filter. Each member is a documented
 * reason.
 *
 * - `catalog-preflight`: the routing preflight reports how the catalog resolves
 *   a model for lint and preflight messages. It starts no session, and the run
 *   preflight applies the security filter before any phase runs.
 */
export type UnfilteredRoutingReason = "catalog-preflight";

/**
 * The named unfiltered choice: a filter that allows every provider. A caller
 * that starts a session passes `securityFilterFor(<the session's policy>)`
 * instead.
 */
export function unfilteredRouting(_reason: UnfilteredRoutingReason): SecurityFilter {
  return (_provider) => {
    return { allowed: true };
  };
}

/**
 * Resolve a requested `(model, effort)` against the routing config and the
 * provider catalog, or refuse it. A disabled provider never serves.
 *
 * - A Claude request walks providerPriority: claude-code serves it natively, a
 *   spoke provider through hub → spoke (by-name and deprecated skipped), both
 *   with a direct route.
 * - A spoke request runs natively on its own provider while that one is
 *   enabled. Otherwise it goes through its Claude anchor at that effort to the
 *   first enabled provider in priority order: claude-code running the anchor,
 *   or a spoke linked from the anchor by an exact edge (never by-name or
 *   deprecated). allowDowngrade applies to the composed relation.
 * - claude-code is the terminal fallback only while enabled; an unknown model
 *   keeps the claude-sonnet default under the same condition.
 *
 * A request nothing enabled serves is refused, naming every disabled provider
 * on its path. An uncatalogued id containing `mistral` is refused before any
 * provider is tried, naming the catalogued Mistral ids.
 */
export function resolveModel(
  request: RoutingRequest,
  routing: ModelRouting,
  providerCfg: ProviderConfig,
  securityFilter: SecurityFilter,
): RoutingOutcome {
  const familyResolution = resolveFamily(request.model, routing, providerCfg);
  if (familyResolution === "uncatalogued") {
    return {
      kind: "refused",
      refusal: {
        cause: "uncatalogued",
        requested: { model: request.model, effort: request.effort },
        cataloguedMistralIds: cataloguedMistralIds(providerCfg),
      },
    };
  }
  const walk: Walk = {
    request,
    familyResolution,
    routing,
    providerCfg,
    securityFilter,
    skipped: [],
  };
  return isClaudeFamily(walk.familyResolution.family)
    ? resolveClaudeRequest(walk)
    : resolveSpokeRequest(walk);
}
