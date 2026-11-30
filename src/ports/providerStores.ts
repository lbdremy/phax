import { Context } from "effect";
import {
  NO_PROVIDER_STORE_ROOTS,
  type ProviderStoreRootsValue,
} from "../domain/session/storeRoots.js";

/**
 * The providers' session-store roots, resolved once per invocation at the CLI
 * edge from the command's decoded provider variables
 * (`makeProviderStoreRootsLayer`). The Claude Code and codex adapters read
 * these, so a transcript capture and the record writers read the same stores.
 * Vibe has no store root: phax never reads its sessions from its home. The
 * Vibe adapter only checks the accept-edits override path the value holds.
 * The default holds no root and no override: a store read then finds nothing.
 */
export const ProviderStoreRoots = Context.Reference<ProviderStoreRootsValue>(
  "phax/ProviderStoreRoots",
  { defaultValue: (): ProviderStoreRootsValue => NO_PROVIDER_STORE_ROOTS },
);
