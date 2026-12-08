import type { ProviderId } from "../routing/types.js";
import type { McpMode } from "./types.js";

/**
 * A mark a session's MCP part earns: `mcp-unenforced` when the session was told
 * nothing that holds its MCP mode, `mcp-narrowed` when it was told less than
 * the mode allows (no server at all where some were allowed).
 */
export type McpMark = "mcp-unenforced" | "mcp-narrowed";

/**
 * The MCP marks of one session, read from what it was told (its argv and the
 * environment phax adds), never from the configured mode alone.
 *
 * @internal Called by its acceptance tests only, until the posture takes its MCP marks from it.
 */
export function mcpMarksOf(_input: {
  readonly provider: ProviderId;
  readonly securityMode: "secure" | "unsafe";
  readonly mcpMode: McpMode;
  readonly readOnly: boolean;
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}): readonly McpMark[] {
  throw new Error("not implemented: mcpMarksOf");
}
