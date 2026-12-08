/**
 * The allowlisted MCP servers a Codex session is told, read from the files `mcp.allow` names.
 * Each file is read through the FileSystem port and decoded at the boundary
 * (src/schemas/mcpAllowFile.ts); nothing of the user's own Codex configuration is read.
 */
import { Effect, Result } from "effect";
import type { CodexMcpServer } from "../domain/session/codexMcp.js";
import { FileSystem } from "../ports/fs.js";
import { decodeMcpAllowFile } from "../schemas/mcpAllowFile.js";

/** What the `mcp.allow` files give a Codex session, or the first entry it cannot be given. */
type CodexMcpAllowServers =
  /** Every server of every file, the files in `mcp.allow` order and each file's servers by name. */
  | { readonly kind: "servers"; readonly servers: readonly CodexMcpServer[] }
  /** The first server, in that order, that is not a local command Codex can be given. */
  | { readonly kind: "unsupported"; readonly path: string; readonly server: string }
  /**
   * The first server, in that order, whose name an earlier file already declares (`firstPath`):
   * Codex would be given two `mcp_servers.<name>` entries for one name.
   */
  | {
      readonly kind: "duplicate";
      readonly path: string;
      readonly server: string;
      readonly firstPath: string;
    }
  /** The first file that could not be read, or holds no MCP server config. */
  | { readonly kind: "undecodable"; readonly path: string; readonly reason: string };

/**
 * Read and decode every file of `allow`, in order, stopping at the first one that is unreadable
 * or undecodable, that declares a server Codex cannot take, or that declares a server name an
 * earlier file declares. Writes nothing and never fails: a file that cannot be read is answered
 * `undecodable` with the read's message.
 */
export function readCodexMcpAllowServers(
  allow: readonly string[],
): Effect.Effect<CodexMcpAllowServers, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const servers: CodexMcpServer[] = [];
    // The file that first declared each server name.
    const declaredIn = new Map<string, string>();
    for (const path of allow) {
      const text = yield* Effect.result(fs.readText(path));
      if (Result.isFailure(text)) {
        return { kind: "undecodable", path, reason: text.failure.message } as const;
      }
      const file = decodeMcpAllowFile(text.success);
      if (file.kind === "undecodable") {
        return { kind: "undecodable", path, reason: file.reason } as const;
      }
      for (const entry of file.servers) {
        if (entry.kind === "unsupported") {
          return { kind: "unsupported", path, server: entry.name } as const;
        }
        const firstPath = declaredIn.get(entry.server.name);
        if (firstPath !== undefined) {
          return { kind: "duplicate", path, server: entry.server.name, firstPath } as const;
        }
        declaredIn.set(entry.server.name, path);
        servers.push(entry.server);
      }
    }
    return { kind: "servers", servers } as const;
  });
}
