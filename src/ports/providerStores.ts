import { Context } from "effect";
import type { ProviderStoreRootsValue } from "../domain/session/storeRoots.js";

/**
 * The providers' session-store roots, resolved once per invocation at the CLI
 * edge from the command's decoded provider variables
 * (`makeProviderStoreRootsLayer`). The Claude Code and codex adapters read
 * these, so a transcript capture and the record writers read the same stores.
 * Vibe has no store root: phax never reads its sessions from its home. The
 * Vibe adapter only checks the accept-edits override path the value holds.
 * The service has no default: a backend built without the roots does not
 * type-check, so no confined Vibe session can start with its override unchecked.
 */
export class ProviderStoreRoots extends Context.Service<
  ProviderStoreRoots,
  ProviderStoreRootsValue
>()("phax/ProviderStoreRoots") {}
