import { Layer } from "effect";
import { homedir } from "node:os";
import { join } from "node:path";
import { resolveProviderStoreRoots } from "../domain/session/storeRoots.js";
import { ProviderStoreRoots } from "../ports/providerStores.js";
import type { ProviderVariablesValue } from "../schemas/providerVariables.js";

/**
 * The provider store roots of this invocation, from the provider variables the
 * command decoded and the user's home directory.
 */
export function makeProviderStoreRootsLayer(
  variables: ProviderVariablesValue,
): Layer.Layer<ProviderStoreRoots> {
  return Layer.sync(ProviderStoreRoots, () => resolveProviderStoreRoots(variables, homedir()));
}

/**
 * Where Codex keeps its model cache: `~/.codex/models_cache.json`, resolved
 * at call time from the user's home directory. CODEX_HOME is not consulted:
 * phax reads this one file of Codex's, and no other under ~/.codex.
 */
export function codexModelsCachePath(): string {
  return join(homedir(), ".codex", "models_cache.json");
}
