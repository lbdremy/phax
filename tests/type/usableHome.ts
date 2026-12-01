// A home read by the routing load, the provider catalog load or the configuration load is the one
// checkPhaxHome answered: an object literal shaped like a home is refused by the types, the
// checked home is taken.
import { Effect } from "effect";
import { loadConfig } from "../../src/app/loadConfig.js";
import { checkPhaxHome, type UsableHome } from "../../src/app/phaxHome.js";
import { loadModelRouting, loadProviderConfig } from "../../src/app/loadRouting.js";

// @ts-expect-error a hand-built home is not a UsableHome
loadModelRouting({ path: "/tmp/h", from: "PHAX_HOME" });

// @ts-expect-error a hand-built home is not a UsableHome
loadProviderConfig({ path: "/tmp/h", from: "PHAX_HOME" });

// @ts-expect-error a hand-built home is not a UsableHome
loadConfig("/tmp/repo", { path: "/tmp/h", from: "PHAX_HOME" });

export const checked = Effect.gen(function* () {
  const home = yield* checkPhaxHome({ path: "/tmp/h", from: "PHAX_HOME" });
  const routing = yield* loadModelRouting(home);
  const providers = yield* loadProviderConfig(home);
  const config = loadConfig("/tmp/repo", home);
  return { routing, providers, config };
});

// A spread of a proof is not a proof: the brand would be copied, the proof's mark is not.
declare const usable: UsableHome;
// @ts-expect-error a spread that overrides a field is not a UsableHome
export const spreadForged: UsableHome = { ...usable, path: "/elsewhere" };
