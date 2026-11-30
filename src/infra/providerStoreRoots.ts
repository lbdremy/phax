import { Layer } from "effect";
import { homedir } from "node:os";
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
