// The routing record a fixture names when its route does not matter: the model asked for ran
// directly, on its own provider, exactly.
import type { RoutingRecord } from "../../src/schemas/routeRecord.js";

export function directRouting(model = "claude-opus-5-5", effort = "high"): RoutingRecord {
  return {
    requested: { model, effort },
    route: { kind: "direct" },
    selected: { provider: "claude-code", model, effort },
    relationship: "exact",
  };
}
