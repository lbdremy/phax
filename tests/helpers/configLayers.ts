// The one way a test builds a current configuration layer: `$schema` first, naming its
// format's current stamp, and no `version`.
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import type { PhaxConfig, PhaxUserOverlay } from "../../src/schemas/phaxConfig.js";

/** A phax.json as phax writes it today: `$schema` naming phax-config's current stamp first. */
export function stampedPhaxJson<T extends PhaxConfig>(config: T): { readonly $schema: string } & T {
  return { $schema: currentSchemaUrl("phax-config"), ...config };
}

/** A user overlay (phax.local.json or the phax home's config.json), stamped at phax-user-overlay's
 *  current stamp. */
export function stampedOverlay<T extends PhaxUserOverlay>(
  overlay: T,
): { readonly $schema: string } & T {
  return { $schema: currentSchemaUrl("phax-user-overlay"), ...overlay };
}
