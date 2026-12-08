import { Result, Schema } from "effect";
import { type CodexMcpServer, codexMcpServerRefusal } from "../domain/session/codexMcp.js";

/**
 * An `mcp.allow` file as far as a Codex session reads it: the `mcpServers` map of an MCP server
 * config file (the format Claude Code's `--mcp-config` takes). Every other top-level key is
 * ignored. Each server is classified, never refused alone: a local server Codex can be given, or
 * one it cannot take, kept by name so the run preflight names it.
 */
const McpAllowFileSchema = Schema.fromJsonString(
  Schema.Struct({ mcpServers: Schema.Record(Schema.String, Schema.Unknown) }),
);

/**
 * A local server: a `command`, optional `args`, optional `env` (names to values) and an optional
 * `type` of `"stdio"`, and no other key. A `url`, another `type`, or any other option (`cwd`,
 * `timeout`, …) is a server Codex cannot be given: only command, args and env are passed to it.
 */
const LocalServerSchema = Schema.Struct({
  command: Schema.String,
  args: Schema.optionalKey(Schema.Array(Schema.String)),
  env: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  type: Schema.optionalKey(Schema.Literal("stdio")),
});

const decodeFile = Schema.decodeUnknownResult(McpAllowFileSchema, { onExcessProperty: "ignore" });
const decodeLocalServer = Schema.decodeUnknownResult(LocalServerSchema, {
  onExcessProperty: "error",
});

/** One server of an `mcp.allow` file, as a Codex session could be given it. */
type McpAllowServer =
  /** A local command Codex can be given, its name a TOML bare key. */
  | { readonly kind: "local"; readonly server: CodexMcpServer }
  /** A remote server, a local one with other options, or one whose name Codex cannot key. */
  | { readonly kind: "unsupported"; readonly name: string };

/** An `mcp.allow` file, decoded: its servers by name, or why it is no MCP server config file. */
type McpAllowFile =
  | { readonly kind: "servers"; readonly servers: readonly McpAllowServer[] }
  | { readonly kind: "undecodable"; readonly reason: string };

function classify(name: string, value: unknown): McpAllowServer {
  const decoded = decodeLocalServer(value);
  if (Result.isFailure(decoded)) return { kind: "unsupported", name };
  const { command, args, env } = decoded.success;
  const server: CodexMcpServer = { name, command, args: args ?? [], env: env ?? {} };
  return codexMcpServerRefusal(server) === null
    ? { kind: "local", server }
    : { kind: "unsupported", name };
}

/**
 * The servers of an `mcp.allow` file's text, sorted by name (the order a Codex session is told
 * them in), each a local server or one Codex cannot take; `undecodable` for text that is not JSON
 * or holds no `mcpServers` object. Never throws.
 */
export function decodeMcpAllowFile(text: string): McpAllowFile {
  const decoded = decodeFile(text);
  if (Result.isFailure(decoded)) {
    return { kind: "undecodable", reason: decoded.failure.message };
  }
  const servers = Object.entries(decoded.success.mcpServers)
    .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, value]) => classify(name, value));
  return { kind: "servers", servers };
}
