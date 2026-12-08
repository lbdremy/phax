import { SecurityEnforcementError } from "../errors.js";
import type { McpMode } from "../security/types.js";

// What a Codex session is told about MCP servers, built per invocation and
// spliced into every Codex argv phax builds with a security policy (`codex
// exec` and `codex exec resume` alike, secure, unsafe and read-only). Pure:
// the adapter (src/infra/providers/codexCli.ts) splices it, and the session's
// MCP marks (src/domain/security/mcpMarks.ts) are read from the same answer.
//
//   provider-default
//       Nothing: Codex loads the user's `$CODEX_HOME/config.toml`, its MCP
//       servers included.
//   disabled, local-only
//       --ignore-user-config: Codex loads no `config.toml`, so no MCP server
//       starts, neither the user's nor a project's (trust lives in the user
//       config). Sign-in still uses CODEX_HOME. Every other key of the user's
//       config (profiles, model providers) is left out too: phax gives every
//       setting it relies on on the command line. `local-only` loads none.
//   allowlist
//       --ignore-user-config, then one `-c mcp_servers.<name>={…}` per
//       allowlisted local server, translated from the mcp.allow files, so
//       Codex loads exactly those. `-c mcp_servers={}` is never passed: it
//       does not keep the user's servers out.

/** A local MCP server Codex is given: a command, its arguments and its environment. */
export interface CodexMcpServer {
  /** The server's name, a TOML bare key (`mcp_servers.<name>`). */
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  /** The server's environment, in the order its file declares it. */
  readonly env: Readonly<Record<string, string>>;
}

/** Codex's flag that leaves the user's `$CODEX_HOME/config.toml`, its MCP servers included, out. */
export const CODEX_IGNORE_USER_CONFIG = "--ignore-user-config";

/** The prefix of the `-c` value that defines one MCP server for a Codex session. */
export const CODEX_MCP_SERVER_KEY = "mcp_servers.";

// A TOML bare key: the only server names written unquoted after `mcp_servers.`.
const SERVER_NAME = /^[A-Za-z0-9_-]+$/;

// A lone surrogate is no Unicode scalar value: TOML has no string for it.
const LONE_SURROGATE = /\p{Cs}/u;

/**
 * Why Codex cannot be given `server`, or null when it can: its name is not a TOML bare key
 * (`^[A-Za-z0-9_-]+$`), or one of its strings (command, arguments, environment names and values)
 * holds a lone surrogate, which no TOML string can hold.
 */
export function codexMcpServerRefusal(server: CodexMcpServer): string | null {
  if (!SERVER_NAME.test(server.name)) {
    return `MCP server name ${JSON.stringify(server.name)} is not a TOML bare key (^[A-Za-z0-9_-]+$), so Codex cannot be given it`;
  }
  const strings = [
    server.command,
    ...server.args,
    ...Object.entries(server.env).flatMap(([key, value]) => [key, value]),
  ];
  if (strings.some((value) => LONE_SURROGATE.test(value))) {
    return `MCP server "${server.name}" holds a string that is not valid Unicode, so Codex cannot be given it`;
  }
  return null;
}

// JSON's string quoting is a TOML basic string (TOML takes JSON's escapes), but
// for DEL, which TOML wants escaped and JSON leaves as it is; `\u007f` is a
// JSON escape too.
function tomlString(value: string): string {
  return JSON.stringify(value).replaceAll("\u007f", "\\u007f");
}

/**
 * The `-c` value that defines `server` for a Codex session:
 * `mcp_servers.<name>={command=<q>,args=[<q>,…],env={<q>=<q>,…}}`, every string (env names
 * included) JSON-quoted, `args=[]` and `env={}` when there are none.
 */
function codexMcpServerValue(server: CodexMcpServer): string {
  const args = server.args.map(tomlString).join(",");
  const env = Object.entries(server.env)
    .map(([key, value]) => `${tomlString(key)}=${tomlString(value)}`)
    .join(",");
  return `${CODEX_MCP_SERVER_KEY}${server.name}={command=${tomlString(server.command)},args=[${args}],env={${env}}}`;
}

/**
 * The MCP part of a Codex session's argv under `mcpMode`: nothing under `provider-default`,
 * `--ignore-user-config` under `disabled` and `local-only`, and under `allowlist`
 * `--ignore-user-config` then one `-c mcp_servers.<name>={…}` pair per server of `servers`, in
 * the order given (the mcp.allow files in order, each file's servers by name). `servers` is
 * read under `allowlist` only. Throws `SecurityEnforcementError` for a server Codex cannot be
 * given (`codexMcpServerRefusal`); the run preflight refuses those first.
 */
export function codexMcpFlags(
  mcpMode: McpMode,
  servers: readonly CodexMcpServer[],
): readonly string[] {
  if (mcpMode === "provider-default") return [];
  if (mcpMode === "disabled" || mcpMode === "local-only") return [CODEX_IGNORE_USER_CONFIG];
  return [
    CODEX_IGNORE_USER_CONFIG,
    ...servers.flatMap((server) => {
      const refusal = codexMcpServerRefusal(server);
      if (refusal !== null) {
        throw new SecurityEnforcementError({
          message: refusal,
          provider: "codex-cli",
          mode: mcpMode,
        });
      }
      return ["-c", codexMcpServerValue(server)];
    }),
  ];
}
