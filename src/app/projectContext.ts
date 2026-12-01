import type { UsableHome } from "./phaxHome.js";
import type { ResolvedConfig } from "../schemas/phaxConfig.js";

/** The state root a command uses: the loaded config's, else the command's phax home. */
export function effectiveStateRoot(config: ResolvedConfig | undefined, home: UsableHome): string {
  return config !== undefined ? config.stateRoot : home.path;
}
