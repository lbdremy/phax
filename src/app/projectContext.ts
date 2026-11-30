import type { PhaxHome } from "../domain/phaxHome.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";

/** The state root a command uses: the loaded config's, else the command's phax home. */
export function effectiveStateRoot(config: ResolvedConfig | undefined, home: PhaxHome): string {
  return config !== undefined ? config.stateRoot : home.path;
}
