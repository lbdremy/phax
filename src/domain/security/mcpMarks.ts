import type { ProviderId } from "../routing/types.js";
import { claudeMcpFlags } from "../session/claudePermissionFlags.js";
import {
  CODEX_IGNORE_USER_CONFIG,
  CODEX_MCP_SERVER_KEY,
  type CodexMcpServer,
  codexMcpFlags,
} from "../session/codexMcp.js";
import { vibeMcpEnv } from "../session/vibeFlags.js";
import type { McpMode, SecurityPolicy } from "./types.js";

/**
 * A mark a session's MCP part earns: `mcp-unenforced` when the session was told
 * nothing that holds its MCP mode, `mcp-narrowed` when it was told less than
 * the mode allows (no server at all where some were allowed).
 */
export type McpMark = "mcp-unenforced" | "mcp-narrowed";

const UNENFORCED: readonly McpMark[] = ["mcp-unenforced"];
const NARROWED: readonly McpMark[] = ["mcp-narrowed"];
const NONE: readonly McpMark[] = [];

/** The values `argv` gives `flag` (`<flag> <value>`), in order. */
const valuesOf = (argv: readonly string[], flag: string): readonly string[] =>
  argv.flatMap((arg, at) => (arg === flag && at + 1 < argv.length ? [argv[at + 1] ?? ""] : []));

/**
 * The marks of a session whose provider was told to load only the servers it is given, under
 * `mcpMode`: under `disabled` none when it was given none (a server given is unenforced); under
 * `local-only` and `allowlist`, narrowed when it was given none.
 */
function enforcedMarks(mcpMode: McpMode, loadsAny: boolean): readonly McpMark[] {
  if (mcpMode === "disabled") return loadsAny ? UNENFORCED : NONE;
  return loadsAny ? NONE : NARROWED;
}

/**
 * The MCP marks of one session, read from what it was told (its argv and the
 * environment phax adds), never from the configured mode alone. Nothing under
 * `provider-default`. Otherwise:
 * - codex-cli: `--ignore-user-config` holds the mode; its `-c mcp_servers.<name>=…`
 *   entries are the servers it loads (none under `local-only`, or under
 *   `allowlist` with no server, is narrowed). Without the flag the user's
 *   config loads: unenforced.
 * - claude-code: `--strict-mcp-config` holds the mode; its `--mcp-config` files
 *   are the servers it loads. Without it (an unsafe session): unenforced.
 * - mistral-vibe: `VIBE_ENABLE_MCP=false` with `VIBE_ENABLE_CONNECTORS=false`
 *   loads none, so `local-only` and `allowlist` are narrowed. Without them:
 *   unenforced.
 */
export function mcpMarksOf(input: {
  readonly provider: ProviderId;
  readonly securityMode: "secure" | "unsafe";
  readonly mcpMode: McpMode;
  readonly readOnly: boolean;
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}): readonly McpMark[] {
  const { mcpMode, argv, env } = input;
  if (mcpMode === "provider-default") return NONE;
  switch (input.provider) {
    case "codex-cli": {
      if (!argv.includes(CODEX_IGNORE_USER_CONFIG)) return UNENFORCED;
      const servers = valuesOf(argv, "-c").filter((value) =>
        value.startsWith(CODEX_MCP_SERVER_KEY),
      );
      return enforcedMarks(mcpMode, servers.length > 0);
    }
    case "claude-code": {
      if (!argv.includes("--strict-mcp-config")) return UNENFORCED;
      return enforcedMarks(mcpMode, valuesOf(argv, "--mcp-config").length > 0);
    }
    case "mistral-vibe": {
      const off = env["VIBE_ENABLE_MCP"] === "false" && env["VIBE_ENABLE_CONNECTORS"] === "false";
      return off ? enforcedMarks(mcpMode, false) : UNENFORCED;
    }
    default:
      return unreachable(input.provider);
  }
}

// An exhaustive switch's default: the types leave no provider to reach it. This module imports
// no Effect, so it does not use Effect's `absurd`.
function unreachable(provider: never): never {
  throw new Error(`Unhandled provider: ${JSON.stringify(provider)}`);
}

/** A session as its MCP part is built: its provider, policy, and whether it only reads. */
interface McpSession {
  readonly provider: ProviderId;
  readonly security: SecurityPolicy;
  readonly readOnly: boolean;
  /** The allowlisted local servers a Codex session is told under `allowlist`. */
  readonly codexServers: readonly CodexMcpServer[];
}

/**
 * What a session is told about MCP (the argv flags and the environment phax adds), built by the
 * same domain builders its adapter splices: Codex's `codexMcpFlags`, Claude Code's
 * `claudeMcpFlags` and Vibe's `vibeMcpEnv`. The record reads its marks from this
 * (`mcpMarksOf`), so the record and the process share one source.
 */
export function toldMcpPart(session: McpSession): {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
} {
  const { security, readOnly } = session;
  switch (session.provider) {
    case "codex-cli":
      return { argv: codexMcpFlags(security.mcp.mode, session.codexServers), env: {} };
    case "claude-code":
      return { argv: claudeMcpFlags(security, readOnly), env: {} };
    case "mistral-vibe":
      return { argv: [], env: vibeMcpEnv({ security, readOnly }) };
    default:
      return unreachable(session.provider);
  }
}
