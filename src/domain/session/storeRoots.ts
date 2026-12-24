import { join } from "node:path";
import type { ProviderVariablesValue } from "../../schemas/providerVariables.js";

/**
 * Where each provider keeps its own session store: Claude Code's config
 * directory and codex's home. Null means no store is known, so nothing is
 * read from it. Vibe has none: phax reads a Vibe turn only from its stream
 * and its export, never from Vibe's home.
 *
 * `vibeAcceptEditsOverride` is not a store: it is the user agent profile that
 * would replace Vibe's built-in `accept-edits`, which every confined Vibe
 * session runs under, and which the Vibe adapter refuses to start beside.
 * Null when no path is known.
 *
 * `vibeConfig` is Vibe's own `config.toml` (`<vibe home>/config.toml`), which the Vibe
 * adapter reads for `agent_paths` before it starts a confined session. Null without a
 * Vibe home.
 */
export interface ProviderStoreRootsValue {
  readonly claude: string | null;
  readonly codex: string | null;
  readonly vibeAcceptEditsOverride: string | null;
  readonly vibeConfig: string | null;
}

/**
 * Each provider's own decoded variable when it is set and non-empty, else its
 * default under `home`: `CLAUDE_CONFIG_DIR` or `<home>/.claude`, `CODEX_HOME`
 * or `<home>/.codex`, and the accept-edits override under `VIBE_HOME` or
 * `<home>/.vibe` (`<vibe home>/agents/accept-edits.toml`). An empty home gives
 * no default.
 */
export function resolveProviderStoreRoots(
  variables: ProviderVariablesValue,
  home: string,
): ProviderStoreRootsValue {
  const root = (value: string | undefined, folder: string): string | null => {
    if (value !== undefined && value !== "") return value;
    return home === "" ? null : join(home, folder);
  };
  const vibeHome = root(variables.VIBE_HOME, ".vibe");
  return {
    claude: root(variables.CLAUDE_CONFIG_DIR, ".claude"),
    codex: root(variables.CODEX_HOME, ".codex"),
    vibeAcceptEditsOverride:
      vibeHome === null ? null : join(vibeHome, "agents", "accept-edits.toml"),
    vibeConfig: vibeHome === null ? null : join(vibeHome, "config.toml"),
  };
}
