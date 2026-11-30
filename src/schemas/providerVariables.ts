// The provider variables a command that builds a provider backend declares: CLAUDE_CONFIG_DIR,
// CODEX_HOME and VIBE_HOME, decoded once by the command runner from its environment and handed
// to the provider store roots as values (src/domain/session/storeRoots.ts). An unset or empty
// variable falls back to the provider's folder under the user's home.
import { Schema } from "effect";

/** The provider variables, as a command's env source decodes them: the struct's fields are named
 *  after the variables, each optional, and what it does not declare is dropped (a command wraps
 *  it with `strip`). `--json-schema` and the help show each field's description. */
export const ProviderVariables = Schema.Struct({
  CLAUDE_CONFIG_DIR: Schema.optionalKey(
    Schema.String.annotate({
      description:
        "Claude Code's config directory, where phax reads its session store (default: ~/.claude)",
    }),
  ),
  CODEX_HOME: Schema.optionalKey(
    Schema.String.annotate({
      description: "Codex's home, where phax reads its session store (default: ~/.codex)",
    }),
  ),
  VIBE_HOME: Schema.optionalKey(
    Schema.String.annotate({
      description:
        "Vibe's home, where phax looks for a user accept-edits agent that would replace the built-in one (default: ~/.vibe)",
    }),
  ),
});

/** The decoded provider variables. */
export type ProviderVariablesValue = (typeof ProviderVariables)["Type"];
