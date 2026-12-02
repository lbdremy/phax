// The resolution of a request a test expects to resolve: resolveModel answers a RoutingOutcome,
// and a refusal here fails the test with the refusal's lines.
import { renderRefusal } from "../../src/domain/routing/refusal.js";
import { resolveModel } from "../../src/domain/routing/resolve.js";
import type { ProviderId, RoutingResolution } from "../../src/domain/routing/types.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";

/** `cfg` with `provider`'s `enabled` flag set to `enabled`, every other entry as it was. */
export function withProviderEnabled(
  cfg: ProviderConfig,
  provider: ProviderId,
  enabled: boolean,
): ProviderConfig {
  return {
    providers: Object.fromEntries(
      Object.entries(cfg.providers).map(([id, entry]) => [
        id,
        id === provider ? { ...entry, enabled } : entry,
      ]),
    ),
  };
}

export function resolvedModel(...args: Parameters<typeof resolveModel>): RoutingResolution {
  const outcome = resolveModel(...args);
  if (outcome.kind === "refused") {
    throw new Error(
      `expected a resolution, got a refusal:\n${renderRefusal(outcome.refusal, "providers.json").join("\n")}`,
    );
  }
  return outcome.resolution;
}
