// The steps that repair a configuration phax does not read.
import { phaxStep } from "./step.js";

/** Upgrading the layers written for phax 0.47 or earlier. */
export const UPGRADE_CONFIG_STEP = phaxStep(
  ["schema", "upgrade"],
  "Upgrade the configuration, then review the change and commit `phax.json`.",
  "none",
);

/** Rewriting a providers.json that carries what phax no longer reads. */
export const SETUP_PROVIDERS_STEP = phaxStep(
  ["agent", "setup", "providers", "--yes"],
  "Drop them from the file, or delete them by hand.",
  "operator",
);

/** Creating the phax.json that does not exist. */
export const INIT_STEP = phaxStep(
  ["init"],
  "Create `phax.json`, then run the command again.",
  "none",
);

/** Checking the configuration again once its problem is fixed. */
export const VALIDATE_CONFIG_STEP = phaxStep(
  ["validate"],
  "Check the configuration again, once it is fixed.",
  "none",
);
