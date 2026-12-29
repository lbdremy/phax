import type { ModelRouting } from "../../schemas/modelRouting.js";
import type { CatalogEntry, ProviderConfig } from "../../schemas/providerConfig.js";
import {
  DEFAULT_PROVIDER_CONFIG,
  RETIRED_MODEL_IDS,
  RETIRED_MODEL_SUCCESSORS,
} from "./defaults.js";
import { effortsFor } from "./catalog.js";

export interface ProviderProbeResult {
  readonly provider: string;
  readonly available: boolean;
}

export interface ProviderConfigPlan {
  readonly config: ProviderConfig;
  readonly enabled: readonly string[];
  readonly disabled: readonly string[];
  readonly unchanged: readonly string[];
  /** Retired catalog ids the current config listed, dropped from the plan's config. */
  readonly retiredRemoved: readonly string[];
  /**
   * The successor ids the plan lists in place of retired ones, each once, in config order. A
   * successor a family already listed is not here: the plan added nothing.
   */
  readonly retiredReplaced: readonly string[];
  /** Dotted paths of the fields the file carried and phax no longer reads, dropped from the plan's config. */
  readonly fieldsDropped: readonly string[];
  /**
   * Every catalog id the plan's config lists that the starting config did not, in config order.
   * Empty when the starting config is the built-in catalog.
   */
  readonly catalogAdded: readonly string[];
}

/** A field phax no longer reads, found in a raw providers.json: where, and why. */
export interface ObsoleteProviderField {
  readonly path: string;
  readonly reason: string;
}

const OBSOLETE_PROVIDER_FIELDS: Readonly<Record<string, string>> = {
  modelEnvVar: "phax picks the Vibe model with --model",
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Every `providers.<key>.<field>` of a raw (not yet decoded) providers.json that phax no longer
 * reads, in file order. Anything that is not a `providers` object of objects has none: the
 * strict decode reports that.
 */
export function obsoleteProviderFields(raw: unknown): readonly ObsoleteProviderField[] {
  if (!isPlainObject(raw) || !isPlainObject(raw["providers"])) return [];
  return Object.entries(raw["providers"]).flatMap(([key, entry]) =>
    isPlainObject(entry)
      ? Object.entries(OBSOLETE_PROVIDER_FIELDS)
          .filter(([field]) => field in entry)
          .map(([field, reason]) => ({ path: `providers.${key}.${field}`, reason }))
      : [],
  );
}

/** `raw` with the fields `obsoleteProviderFields` reports removed; anything else comes back as it is. */
export function withoutObsoleteProviderFields(raw: unknown): unknown {
  if (!isPlainObject(raw) || !isPlainObject(raw["providers"])) return raw;
  const providers: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(raw["providers"])) {
    providers[key] = isPlainObject(entry)
      ? Object.fromEntries(
          Object.entries(entry).filter(([field]) => !(field in OBSOLETE_PROVIDER_FIELDS)),
        )
      : entry;
  }
  return { ...raw, providers };
}

/**
 * An equivalence key on a retired catalog id, and what becomes of its edges: those at a level its
 * successor's built-in catalog entry offers move into the successor's key (`moved`); the others
 * are deleted (`deleted`), since the successor would be run at a level it does not serve. A key
 * with no successor in the built-in catalog has every edge deleted and `successor` null.
 */
export interface RetiredEquivalenceKey {
  readonly key: string;
  readonly successor: { readonly id: string; readonly efforts: readonly string[] } | null;
  readonly moved: readonly string[];
  readonly deleted: readonly string[];
}

/** The equivalence keys of `routing` that name a retired catalog id (`RETIRED_MODEL_IDS`), in table order. */
export function retiredEquivalenceKeys(routing: ModelRouting): readonly RetiredEquivalenceKey[] {
  return Object.entries(routing.equivalence)
    .filter(([key]) => key in RETIRED_MODEL_IDS)
    .map(([key, byEffort]) => {
      const successorId = RETIRED_MODEL_SUCCESSORS[key];
      const efforts =
        successorId === undefined ? undefined : effortsFor(successorId, DEFAULT_PROVIDER_CONFIG);
      const levels = Object.keys(byEffort);
      if (successorId === undefined || efforts === undefined) {
        return { key, successor: null, moved: [], deleted: levels };
      }
      const offered = new Set<string>(efforts);
      return {
        key,
        successor: { id: successorId, efforts },
        moved: levels.filter((level) => offered.has(level)),
        deleted: levels.filter((level) => !offered.has(level)),
      };
    });
}

/** The ids of `config` that phax no longer routes to (`RETIRED_MODEL_IDS`), in config order. */
export function retiredModelIds(config: ProviderConfig): readonly string[] {
  return Object.values(config.providers).flatMap((entry) =>
    Object.values(entry.families ?? {}).flatMap((family) =>
      family.models.map((m) => m.id).filter((id) => id in RETIRED_MODEL_IDS),
    ),
  );
}

type ProviderEntry = ProviderConfig["providers"][string];
type FamilyEntry = NonNullable<ProviderEntry["families"]>[string];

/**
 * `entry` with every retired catalog id dropped, and any family it empties with them. Where a
 * dropped id has a successor, the successor's built-in catalog entry (same provider and family)
 * is listed where the first such retired id stood, unless the family already lists it.
 * `replaced` is the successor ids so listed.
 */
function withoutRetiredModels(
  providerKey: string,
  entry: ProviderEntry,
): { readonly entry: ProviderEntry; readonly replaced: readonly string[] } {
  if (entry.families === undefined) return { entry, replaced: [] };
  const families: Record<string, FamilyEntry> = {};
  const replaced: string[] = [];
  for (const [name, family] of Object.entries(entry.families)) {
    const builtIn = DEFAULT_PROVIDER_CONFIG.providers[providerKey]?.families?.[name]?.models ?? [];
    const listed = new Set(family.models.map((m) => m.id));
    const kept: CatalogEntry[] = [];
    for (const model of family.models) {
      if (!(model.id in RETIRED_MODEL_IDS)) {
        kept.push(model);
        continue;
      }
      const successorId = RETIRED_MODEL_SUCCESSORS[model.id];
      const successor = builtIn.find((m) => m.id === successorId);
      if (successor === undefined || listed.has(successor.id)) continue;
      listed.add(successor.id);
      kept.push(successor);
      replaced.push(successor.id);
    }
    const [first, ...rest] = kept;
    if (first !== undefined) families[name] = { ...family, models: [first, ...rest] };
  }
  return { entry: { ...entry, families }, replaced };
}

/**
 * `entry` with the built-in catalog of `providerKey` merged in. Each built-in family comes first,
 * in built-in order, listing its built-in entries (id, efforts, status) in built-in order, then
 * the entries of that family in `entry` that the provider's built-in catalog does not list, in
 * `entry` order. The families of `entry` the built-in catalog lacks follow, minus any entry the
 * built-in catalog lists elsewhere, and a family so emptied is dropped. Every other field of
 * `entry` stays. A provider the built-in catalog does not define comes back as it is.
 */
function withBuiltInCatalog(providerKey: string, entry: ProviderEntry): ProviderEntry {
  const builtInFamilies = DEFAULT_PROVIDER_CONFIG.providers[providerKey]?.families;
  if (builtInFamilies === undefined) return entry;
  const builtInIds = new Set(
    Object.values(builtInFamilies).flatMap((family) => family.models.map((m) => m.id)),
  );
  const fileFamilies = entry.families ?? {};
  const extras = (name: string): CatalogEntry[] =>
    (fileFamilies[name]?.models ?? []).filter((m) => !builtInIds.has(m.id));
  const families: Record<string, FamilyEntry> = {};
  for (const [name, family] of Object.entries(builtInFamilies)) {
    const [first, ...rest] = family.models;
    families[name] = { models: [first, ...rest, ...extras(name)] };
  }
  for (const name of Object.keys(fileFamilies)) {
    if (name in builtInFamilies) continue;
    const [first, ...rest] = extras(name);
    if (first !== undefined) families[name] = { models: [first, ...rest] };
  }
  return { ...entry, families };
}

/** Every catalog id `config` lists, in config order. */
function catalogIds(config: ProviderConfig): readonly string[] {
  return Object.values(config.providers).flatMap((entry) =>
    Object.values(entry.families ?? {}).flatMap((family) => family.models.map((m) => m.id)),
  );
}

/** Where setup's starting config came from: the person's providers.json, or the built-in catalog (no file). */
export type ProviderConfigSource = "file" | "built-in";

/**
 * The starting config with its retired ids handled and the built-in catalog merged into each
 * provider (`withBuiltInCatalog`); a built-in provider the config lacks is added with its
 * built-in entry, after the config's own providers, disabled when the config is a file. Each provider's flag from the probes. Only a config from the built-in catalog (no file yet) has
 * its installed providers turned on: an `enabled: false` in the person's file is their choice and
 * stays. `prune` turns off an enabled provider whose executable is unavailable, whatever the source.
 */
export function planProviderConfig(
  current: ProviderConfig,
  probes: readonly ProviderProbeResult[],
  opts: {
    readonly source: ProviderConfigSource;
    readonly prune: boolean;
    readonly fieldsDropped: readonly string[];
  },
): ProviderConfigPlan {
  const probeMap = new Map(probes.map((p) => [p.provider, p.available]));

  const enabled: string[] = [];
  const disabled: string[] = [];
  const unchanged: string[] = [];
  const retiredReplaced = new Set<string>();
  const newProviders: Record<string, ProviderConfig["providers"][string]> = {};

  const listedProviders: Record<string, ProviderEntry> = { ...current.providers };
  // A built-in provider a file leaves out is off for routing today (no entry, not enabled); it is
  // added in that state, so a setup run never turns on a provider the person had left off.
  for (const [key, builtIn] of Object.entries(DEFAULT_PROVIDER_CONFIG.providers)) {
    if (!(key in listedProviders)) {
      listedProviders[key] = opts.source === "file" ? { ...builtIn, enabled: false } : builtIn;
    }
  }

  for (const [key, listed] of Object.entries(listedProviders)) {
    const available = probeMap.get(key);
    const { entry: kept, replaced } = withoutRetiredModels(key, listed);
    for (const id of replaced) retiredReplaced.add(id);
    const entry = withBuiltInCatalog(key, kept);

    if (available === true && !entry.enabled && opts.source === "built-in") {
      newProviders[key] = { ...entry, enabled: true };
      enabled.push(key);
    } else if (available === false && entry.enabled && opts.prune) {
      newProviders[key] = { ...entry, enabled: false };
      disabled.push(key);
    } else {
      newProviders[key] = entry;
      unchanged.push(key);
    }
  }

  const config: ProviderConfig = { providers: newProviders };
  const startingIds = new Set(catalogIds(current));
  return {
    config,
    enabled,
    disabled,
    unchanged,
    retiredRemoved: retiredModelIds(current),
    retiredReplaced: [...retiredReplaced],
    fieldsDropped: opts.fieldsDropped,
    catalogAdded:
      opts.source === "built-in" ? [] : catalogIds(config).filter((id) => !startingIds.has(id)),
  };
}

/**
 * What `agent setup providers` would do to the enabled flags, given the probes: turn off an enabled
 * provider that is not installed (with `--prune` only), turn on an installed one (with no file
 * only), or neither. A provider that the person's file turns off is their choice, so it is neither.
 */
export function providerFlagStatesOf(
  current: ProviderConfig,
  probes: readonly ProviderProbeResult[],
  source: ProviderConfigSource,
) {
  const plan = planProviderConfig(current, probes, { source, prune: true, fieldsDropped: [] });
  if (plan.disabled.length > 0) return { "enabled-missing": true as const };
  return plan.enabled.length > 0 ? { differs: true as const } : { matches: true as const };
}

/**
 * Whether `agent setup providers --yes` would write anything: false only when providers.json
 * exists (`currentText` is its text, null when absent) with exactly the planned bytes
 * (`plannedText`, the reconciled config as written) and no model-routing.json scaffold is owed
 * (`withRouting` off, or model-routing.json already there). The single rule for "nothing to do".
 */
export function providerSetupWouldWrite(facts: {
  readonly currentText: string | null;
  readonly plannedText: string;
  readonly withRouting: boolean;
  readonly routingExists: boolean;
}): boolean {
  const providersCurrent = facts.currentText === facts.plannedText;
  const routingOwed = facts.withRouting && !facts.routingExists;
  return !providersCurrent || routingOwed;
}
