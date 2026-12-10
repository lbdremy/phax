/**
 * The security posture a phase session is given, as its phase's security.json records it. One
 * builder serves a phase entered fresh (which writes the file with no stop) and every resumed
 * session of a re-entered phase (which rewrites it with what that session is given, keeping the
 * stop section and the routing skips the file already holds). Its MCP marks are read from what
 * the session is told (`toldMcpPart`, the builders its adapter splices), never from the mode alone.
 */
import { Array as Arr, Effect } from "effect";
import { join } from "node:path";
import type { ProviderId } from "../domain/routing/types.js";
import type { AgentCommandRecord } from "../domain/security/agentCommands.js";
import { type McpMark, mcpMarksOf, toldMcpPart } from "../domain/security/mcpMarks.js";
import type { CodexMcpServer } from "../domain/session/codexMcp.js";
import { type ProtectedList, protectedEnforcement } from "../domain/security/protectedPaths.js";
import type { SecurityPolicy } from "../domain/security/types.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import type { SecurityPosture } from "../schemas/securityPosture.js";
import { readSecurityFile } from "./interactiveFiles.js";

/** A mark security.json may carry. */
type PostureMark = SecurityPosture["marks"][number];

/** The frozen agent commands a session is given (`computeFrozenAgentCommands`). */
export interface FrozenAgentCommands {
  readonly records: readonly AgentCommandRecord[];
  readonly degraded: boolean;
}

export interface PhasePostureInput {
  /** The resolved policy the session runs under. */
  readonly policy: SecurityPolicy;
  /** The session's provider: the routed one, or the one a re-entered phase's binding locked. */
  readonly provider: ProviderId;
  /** Whether the provider's evaluation of the policy downgraded it. */
  readonly downgraded: boolean;
  /**
   * The marks the provider's evaluation of the policy gives, in order (`evaluateProviderSecurity`).
   * The MCP marks are not among them: they are read from what the session is told (see
   * `mcpServers`). `command-precision` is not either: it follows when `frozen` is degraded.
   */
  readonly marks: ReadonlyArray<PostureMark>;
  /**
   * The allowlisted local MCP servers the session is given (`AgentRunOptions.mcpServers`): with
   * the policy and the provider, what the session is told about MCP, which its MCP marks are
   * read from.
   */
  readonly mcpServers: readonly CodexMcpServer[];
  readonly frozen: FrozenAgentCommands;
  /** Repo-relative `.claude/skills/**` files the phase may edit (--allow-skill-edits). */
  readonly skillEditGrants: readonly string[];
  /** The run's protected list, or undefined when phax.json declares none. */
  readonly protectedList: ProtectedList | undefined;
  /** The providers the routing skipped for security when the phase was entered. */
  readonly providerSkippedForSecurity: SecurityPosture["providerSkippedForSecurity"];
  /** The stop section: null on a fresh entry, as the file held it on a rewrite. */
  readonly stop: SecurityPosture["stop"];
}

/**
 * The MCP marks of a phase session (never read-only), read from what its provider is told: the
 * MCP part the adapter splices, built by the same domain builders (`toldMcpPart`).
 */
function phaseMcpMarks(input: PhasePostureInput): readonly McpMark[] {
  const { policy, provider } = input;
  return mcpMarksOf({
    provider,
    // An isolated policy runs as a secure one (the CLI refuses isolated before any run).
    securityMode: policy.mode === "unsafe" ? "unsafe" : "secure",
    mcpMode: policy.mcp.mode,
    readOnly: false,
    ...toldMcpPart({ provider, security: policy, readOnly: false, codexServers: input.mcpServers }),
  });
}

/** The posture of one phase session, as security.json records it (without its `$schema`). */
export function phasePosture(input: PhasePostureInput): SecurityPosture {
  const { policy, provider, protectedList } = input;
  return {
    mode: policy.mode,
    provider,
    sandboxEnabled: policy.mode === "secure",
    filesystem: {
      allowRead: policy.filesystem.allowRead,
      allowWrite: policy.filesystem.allowWrite,
    },
    network: {
      profile: policy.network.profile,
    },
    mcp: {
      mode: policy.mcp.mode,
      allow: policy.mcp.allow,
    },
    downgraded: input.downgraded,
    marks: [
      ...input.marks,
      ...phaseMcpMarks(input),
      ...(input.frozen.degraded ? ["command-precision" as const] : []),
    ],
    agentCommands: input.frozen.records,
    skillEditGrants: [...input.skillEditGrants],
    // A declared list always holds the loaded phax.json, so it is never empty.
    protectedPaths:
      protectedList !== undefined && Arr.isReadonlyArrayNonEmpty(protectedList)
        ? {
            globs: Arr.map(protectedList, ({ glob, origin }) => ({ glob, origin })),
            enforcement: protectedEnforcement(protectedList, provider, policy.mode),
          }
        : null,
    providerSkippedForSecurity: input.providerSkippedForSecurity,
    stop: input.stop,
  };
}

/** What a resumed session's rewrite keeps of its phase's security.json. */
export interface KeptPosture {
  readonly stop: SecurityPosture["stop"];
  readonly providerSkippedForSecurity: SecurityPosture["providerSkippedForSecurity"];
}

/**
 * What a rewrite of the phase's security.json keeps, read through `readSecurityFile` in its
 * current shape only: its stop section exactly, and the routing skips of the phase's entry. Null
 * when the phase has no security.json; an unreadable one, or one written before `$schema`, is an
 * FsError naming it.
 */
export function readKeptPosture(
  phaseFolderPath: string,
): Effect.Effect<KeptPosture | null, FsError, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    if (!(yield* fs.exists(join(phaseFolderPath, "security.json")))) return null;
    const posture = yield* readSecurityFile(phaseFolderPath);
    return { stop: posture.stop, providerSkippedForSecurity: posture.providerSkippedForSecurity };
  });
}
