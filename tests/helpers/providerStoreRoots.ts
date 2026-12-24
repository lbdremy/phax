import { Layer } from "effect";
import { makeNodeBackendLayer } from "../../src/infra/providers/dispatcher.js";
import {
  type ProviderStoreRootsValue,
  resolveProviderStoreRoots,
} from "../../src/domain/session/storeRoots.js";
import type { Backend } from "../../src/ports/backend.js";
import { ProviderStoreRoots } from "../../src/ports/providerStores.js";

/** The provider store roots a provider would use with HOME at `home` and none of its variables
 *  set, Vibe's accept-edits override included. */
export function rootsUnder(home: string): ProviderStoreRootsValue {
  return resolveProviderStoreRoots({}, home);
}

/** No provider store and no Vibe accept-edits override path: what a suite whose turns read no
 *  store hands the backend. */
export const NO_PROVIDER_STORE_ROOTS: ProviderStoreRootsValue = {
  claude: null,
  codex: null,
  vibeAcceptEditsOverride: null,
  vibeConfig: null,
};

/** The real node backend over no provider store, for a suite that reads none. The backend
 *  requires its roots, so a suite says it reads none here rather than by omission. */
export function storelessNodeBackendLayer(
  ...args: Parameters<typeof makeNodeBackendLayer>
): Layer.Layer<Backend> {
  return makeNodeBackendLayer(...args).pipe(
    Layer.provide(Layer.succeed(ProviderStoreRoots, NO_PROVIDER_STORE_ROOTS)),
  );
}

/** Provide the store roots under a test's own HOME, so a suite reads only its own stores. */
export function providerStoreRootsUnder(home: string): Layer.Layer<ProviderStoreRoots> {
  return Layer.succeed(ProviderStoreRoots, rootsUnder(home));
}

const PROVIDER_STORE_VARIABLES = ["CLAUDE_CONFIG_DIR", "CODEX_HOME"] as const;

/**
 * The environment for a phax CLI process a test starts: `process.env` with HOME
 * at `home`, `extra` merged over it, and the two provider store variables
 * deleted, so a developer's or CI's stores never reach it.
 */
export function childEnvUnder(
  home: string,
  extra: Readonly<Record<string, string>> = {},
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, ...extra };
  for (const variable of PROVIDER_STORE_VARIABLES) delete env[variable];
  return env;
}
