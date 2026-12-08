/**
 * What a confined Vibe session is told about grep and MCP, and what it refuses when a turn ran
 * with less (spec run-state-truth, ac-vibe-grep, ac-vibe-local-only refusal part): grep denies
 * reaching outside the working directories in a secure phase session and in a read-only one, and
 * `local-only` turns MCP servers and connectors off. Acceptance tests of phase-08, which passes them.
 *
 * Today grep's entry is `{"allowlist":[]}` and a `local-only` session is told nothing about MCP, so
 * neither is compared against the config a turn ran with.
 */
import { describe, expect, it } from "vitest";
import type { McpMode, SecurityPolicy } from "../../../src/domain/security/types.js";
import {
  buildVibeFlags,
  vibeConfigMismatch,
  type VibeFlagsInput,
} from "../../../src/domain/session/vibeFlags.js";
import { parseJsonObject } from "../../helpers/legacyRunFixture.js";

const WORKTREE = "/work/tree";
const SELECTION = { model: "mistral-large-4-0", thinking: "high" } as const;

const securePolicy = (mcpMode: McpMode): SecurityPolicy => ({
  mode: "secure",
  filesystem: { allowRead: [WORKTREE], allowWrite: [WORKTREE] },
  network: { profile: "provider-only" },
  mcp: { mode: mcpMode, allow: [] },
  agentCommands: [],
  failClosed: true,
});

const phaseSession = (mcpMode: McpMode = "disabled"): VibeFlagsInput => ({
  security: securePolicy(mcpMode),
  cwd: WORKTREE,
  agentCommands: ["pnpm test"],
});

const readOnlySession = (mcpMode: McpMode = "disabled"): VibeFlagsInput => ({
  ...phaseSession(mcpMode),
  readOnly: true,
});

/** VIBE_TOOLS of the session's flags, parsed. */
function vibeTools(input: VibeFlagsInput): Record<string, unknown> {
  return parseJsonObject(buildVibeFlags(input).env["VIBE_TOOLS"] ?? "{}");
}

/**
 * The config Vibe resolves from the session's flags, as its export reads it back when nothing
 * overrode phax: the values phax set (its tools those of `tools`, when given), and the model and
 * level it was started with.
 */
function resolvedConfig(
  input: VibeFlagsInput,
  tools: Record<string, unknown> = vibeTools(input),
): Record<string, unknown> {
  const flags = buildVibeFlags(input);
  const enabled = flags.agent.flatMap((arg, at) =>
    arg === "--enabled-tools" ? [flags.agent[at + 1]] : [],
  );
  return {
    active_model: SELECTION.model,
    models: { [SELECTION.model]: { alias: SELECTION.model, thinking: SELECTION.thinking } },
    bypass_tool_permissions: false,
    outside_workdir: "deny",
    tools,
    enabled_tools: enabled,
    enable_mcp: flags.env["VIBE_ENABLE_MCP"] !== "false",
    enable_connectors: flags.env["VIBE_ENABLE_CONNECTORS"] !== "false",
  };
}

describe("Vibe grep stays in the working directories", () => {
  // ac-vibe-grep
  it.fails("tells a secure phase session grep {allowlist: [], outside_workdir: deny}", () => {
    expect(vibeTools(phaseSession())["grep"]).toEqual({ allowlist: [], outside_workdir: "deny" });
  });

  // ac-vibe-grep
  it.fails("tells a read-only session grep {allowlist: [], outside_workdir: deny}", () => {
    expect(vibeTools(readOnlySession())["grep"]).toEqual({
      allowlist: [],
      outside_workdir: "deny",
    });
  });

  // ac-vibe-grep
  it.fails("refuses a turn whose exported config gives grep another outside_workdir, naming tools.grep.outside_workdir", () => {
    for (const input of [phaseSession(), readOnlySession()]) {
      const config = resolvedConfig(input, {
        ...vibeTools(input),
        grep: { allowlist: [], outside_workdir: "allow" },
      });

      expect(vibeConfigMismatch(input, config, SELECTION)).toEqual(
        expect.stringMatching(/^tools\.grep\.outside_workdir /),
      );
    }
  });
});

describe("Vibe local-only loads no MCP server and no connector", () => {
  // ac-vibe-local-only: refusal
  it.fails("turns MCP servers and connectors off for a local-only session", () => {
    for (const input of [phaseSession("local-only"), readOnlySession("local-only")]) {
      const { env } = buildVibeFlags(input);

      expect(env["VIBE_ENABLE_MCP"]).toBe("false");
      expect(env["VIBE_ENABLE_CONNECTORS"]).toBe("false");
    }
  });

  // ac-vibe-local-only: refusal
  it.fails("refuses a local-only turn whose exported config holds enable_mcp true", () => {
    const input = phaseSession("local-only");
    const config = { ...resolvedConfig(input), enable_mcp: true, enable_connectors: false };

    expect(vibeConfigMismatch(input, config, SELECTION)).toEqual(
      expect.stringMatching(/^enable_mcp is true, phax set /),
    );
  });
});
