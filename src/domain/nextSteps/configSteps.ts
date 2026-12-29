// The steps that repair a configuration phax does not read, and that follow a setup answer.
import type { NextStep } from "../../schemas/nextStep.js";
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

// ── After a setup answer ───────────────────────────────────────────────────

/** `phax.json` was written: checking it. */
export const configCreatedSteps = (_answered: true): readonly NextStep[] => [
  phaxStep(["validate"], "Check the configuration.", "none"),
];

/** The person gave up: nothing was written. */
export const initAbortedSteps = (_answered: true): readonly NextStep[] => [];

/** An enabled provider is not installed: only `--prune` turns it off. */
export const enabledMissingSteps = (_answered: true): readonly NextStep[] => [
  phaxStep(
    ["agent", "setup", "providers", "--prune", "--dry-run"],
    "See what turning off the providers that are not installed would change.",
    "none",
  ),
];

/** An installed provider is off and no file says so: looking at what a first setup would change. */
export const providersDifferSteps = (_answered: true): readonly NextStep[] => [
  phaxStep(
    ["agent", "setup", "providers", "--dry-run"],
    "See what reconciling them would change.",
    "none",
  ),
];

export const providersMatchSteps = (_answered: true): readonly NextStep[] => [];

/** A preview with changes: writing them, with the options of the preview so that the write is the
 *  one it showed. */
export const setupPreviewChangesSteps = ({
  prune,
  withRouting,
}: {
  readonly prune: boolean;
  readonly withRouting: boolean;
}): readonly NextStep[] => [
  phaxStep(
    [
      "agent",
      "setup",
      "providers",
      "--yes",
      ...(prune ? ["--prune"] : []),
      ...(withRouting ? ["--with-routing"] : []),
    ],
    "Write the configuration.",
    "operator",
  ),
];

export const setupPreviewUnchangedSteps = (_answered: true): readonly NextStep[] => [];

export const setupWrittenSteps = (_answered: true): readonly NextStep[] => [];

/** Layers were stamped: checking them. */
export const configUpgradedSteps = (_answered: true): readonly NextStep[] => [
  phaxStep(["validate"], "Check the upgraded configuration.", "none"),
];

export const configCurrentSteps = (_answered: true): readonly NextStep[] => [];
