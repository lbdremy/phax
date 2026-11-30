// Typechecked by `pnpm test:type`, never run.
import { Effect } from "effect";
import { DEFAULT_PROVIDER_CONFIG } from "../../src/domain/routing/defaults.js";
import { makeNodeBackendLayer } from "../../src/infra/providers/dispatcher.js";
import { Backend } from "../../src/ports/backend.js";

// The backend requires the provider store roots: built without them, no session can start with
// its stores, or Vibe's accept-edits override, unknown.
const backend = Effect.map(Backend, (ops) => ops);
// @ts-expect-error: ProviderStoreRoots is required
void Effect.runPromise(backend.pipe(Effect.provide(makeNodeBackendLayer(DEFAULT_PROVIDER_CONFIG))));
