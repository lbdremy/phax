// The unsafe banner: what `phax run` and `phax resume` print on stderr (a note line under --json)
// before a run in `unsafe` mode starts or resumes. One text, so both commands and the docs that
// show it say the same bytes.

/** The box warning that the agent runs with full host access. */
export const UNSAFE_BANNER = [
  "",
  "┌─────────────────────────────────────────────────────────────┐",
  "│  ⚠️  UNSAFE MODE — HOST UNRESTRICTED                               │",
  "│                                                                 │",
  "│  Running in unsafe mode grants the agent full host access:     │",
  "│    • Full filesystem read/write (including ~/.ssh, /etc)       │",
  "│    • Unrestricted network access                               │",
  "│    • MCP servers can connect to any endpoint                  │",
  "│    • Shell commands run with full user permissions             │",
  "│                                                                 │",
  "│  THIS IS NOT RECOMMENDED for untrusted prompts or code.        │",
  "│  Use --security secure (the default) for provider-native      │",
  "│  sandboxing, or wait for the future external-sandbox mode.     │",
  "│                                                                 │",
  "│  Set security.profile in phax.json to change the default.       │",
  "└─────────────────────────────────────────────────────────────┘",
  "",
].join("\n");
