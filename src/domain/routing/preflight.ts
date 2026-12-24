import { cataloguedMistralIds, entryFor, isMistralId, nearestEfforts } from "./catalog.js";
import { cataloguedMistralLine, refusalHelp, refusalReasons } from "./refusal.js";
import { resolveModel, unfilteredRouting } from "./resolve.js";
import type { ModelFamily, ThinkingLevel } from "./types.js";
import type { ModelRouting } from "../../schemas/modelRouting.js";
import type { ProviderConfig } from "../../schemas/providerConfig.js";

interface PreflightAlternative {
  readonly id: string;
  readonly family: ModelFamily;
  readonly efforts: readonly ThinkingLevel[];
}

export interface PreflightFailure {
  readonly phaseId: string;
  readonly model: string;
  readonly effort: ThinkingLevel;
  readonly reasons: readonly string[];
  readonly alternatives: readonly PreflightAlternative[];
  /** The routing refusal's help line when routing refuses the phase; it is not one of the reasons. */
  readonly help: string | undefined;
}

export interface PreflightPhase {
  readonly id: string;
  readonly model: string;
  readonly effort: ThinkingLevel;
}

function activeEntriesForFamily(
  family: ModelFamily,
  effort: ThinkingLevel,
  providerCfg: ProviderConfig,
): PreflightAlternative[] {
  const result: PreflightAlternative[] = [];
  for (const providerEntry of Object.values(providerCfg.providers)) {
    const familyEntry = providerEntry.families?.[family];
    if (!familyEntry) continue;
    for (const entry of familyEntry.models) {
      if (entry.status === "deprecated") continue;
      if (entry.efforts.includes(effort)) {
        result.push({ id: entry.id, family, efforts: entry.efforts });
      }
    }
  }
  return result;
}

// Every non-deprecated (active or by-name) entry the provider serves outside
// `family`, in catalog order, with all its efforts. A deprecated model's line
// may be replaced by another family of the same provider (Mistral Medium by
// Large), so those entries are offered after the same-family ones.
function otherFamilyEntriesOfProvider(
  provider: string,
  family: ModelFamily,
  providerCfg: ProviderConfig,
): PreflightAlternative[] {
  const result: PreflightAlternative[] = [];
  const families = providerCfg.providers[provider]?.families ?? {};
  for (const familyEntry of Object.values(families)) {
    for (const entry of familyEntry.models) {
      if (entry.status === "deprecated") continue;
      // entryFor types the family key; the catalog keys it as a plain string.
      const location = entryFor(entry.id, providerCfg);
      if (!location || location.provider !== provider || location.family === family) continue;
      result.push({ id: entry.id, family: location.family, efforts: entry.efforts });
    }
  }
  return result;
}

/**
 * Validate every phase's model and effort against the catalog and equivalence
 * table. Returns structured failures with catalog-derived alternatives for
 * each offending phase so the planning agent can self-correct. A phase that
 * routing refuses (no enabled provider serves it) fails with the refusal's
 * lines as its reasons and the refusal's help line, naming `providersPath`, the
 * providers.json of the phax home in use, as its `help` — so the run preflight
 * and `phax plans lint` agree with execution.
 *
 * Pure — no I/O. Must be called before any agent or git work begins.
 */
export function preflightPhaseModels(
  phases: readonly PreflightPhase[],
  routing: ModelRouting,
  providerConfig: ProviderConfig,
  providersPath: string,
): { readonly failures: readonly PreflightFailure[] } {
  const failures: PreflightFailure[] = [];

  for (const phase of phases) {
    const reasons: string[] = [];
    const alternatives: PreflightAlternative[] = [];
    const effort = phase.effort;

    const location = entryFor(phase.model, providerConfig);
    if (!location) {
      // An uncatalogued Mistral id also names the Mistral ids the catalog does hold.
      const mistralLine = isMistralId(phase.model)
        ? [cataloguedMistralLine(cataloguedMistralIds(providerConfig))]
        : [];
      failures.push({
        phaseId: phase.id,
        model: phase.model,
        effort,
        reasons: [`model id "${phase.model}" not found in catalog`, ...mistralLine],
        alternatives: [],
        help: undefined,
      });
      continue;
    }

    const { provider, family, entry } = location;

    if (!entry.efforts.includes(effort)) {
      reasons.push(
        `effort "${effort}" is not supported by ${phase.model} (supports: ${entry.efforts.join(", ")})`,
      );
      const otherEfforts = nearestEfforts(phase.model, effort, providerConfig);
      alternatives.push({ id: entry.id, family, efforts: otherEfforts });
    }

    if (entry.status === "deprecated") {
      reasons.push(`model "${phase.model}" is deprecated`);
      const actives = [
        ...activeEntriesForFamily(family, effort, providerConfig),
        ...otherFamilyEntriesOfProvider(provider, family, providerConfig),
      ];
      for (const alt of actives) {
        if (!alternatives.some((a) => a.id === alt.id)) {
          alternatives.push(alt);
        }
      }
    }

    const outcome = resolveModel(
      { model: phase.model, effort },
      routing,
      providerConfig,
      unfilteredRouting("catalog-preflight"),
    );
    let help: string | undefined;
    if (outcome.kind === "refused") {
      // One reason per line, without the indentation the refusal's own block carries.
      reasons.push(...refusalReasons(outcome.refusal).map((line) => line.trim()));
      // Enabling a provider serves only a request refused for a disabled path.
      help = outcome.refusal.cause === "disabled" ? refusalHelp(providersPath) : undefined;
    }

    if (reasons.length > 0) {
      failures.push({ phaseId: phase.id, model: phase.model, effort, reasons, alternatives, help });
    }
  }

  return { failures };
}
