import type { ProviderId, SecurityFilter } from "../routing/types.js";
import type { McpMark } from "./mcpMarks.js";
import type { McpMode, SecurityPolicy } from "./types.js";

export type JailStrength = "strong" | "partial" | "none";
export type CommandEnforcement = "exact" | "prefix" | "executable" | "none";

/**
 * What a secure session of a provider is told under one MCP mode: `enforced` (it loads exactly
 * what the mode allows), `narrowed` (it loads none where the mode allows some; the session is
 * marked `mcp-narrowed`) or `unsupported` (it is told nothing that holds the mode; marked
 * `mcp-unenforced`).
 */
export type McpSupport = "enforced" | "narrowed" | "unsupported";

/** The MCP modes phax tells a provider about, in the order reports list them: every mode but `provider-default`. */
export const ENFORCED_MCP_MODES = [
  "disabled",
  "local-only",
  "allowlist",
] as const satisfies readonly Exclude<McpMode, "provider-default">[];

type EnforcedMcpMode = (typeof ENFORCED_MCP_MODES)[number];

export interface ProviderSecurityCapability {
  readonly filesystemJail: JailStrength;
  /** What a secure session is told, per MCP mode (`phax security status`, docs/security.md). */
  readonly mcp: Readonly<Record<EnforcedMcpMode, McpSupport>>;
  readonly commandEnforcement: CommandEnforcement;
}

/**
 * Each provider's security capabilities. The MCP record follows the flags each adapter is given
 * (src/domain/session/claudePermissionFlags.ts, codexMcp.ts and vibeFlags.ts), for secure
 * sessions; an unsafe session's MCP marks are read from what it is told.
 */
export const PROVIDER_SECURITY_CAPABILITIES: Record<ProviderId, ProviderSecurityCapability> = {
  // --strict-mcp-config, plus --mcp-config per mcp.allow file under allowlist:
  // local-only loads none.
  "claude-code": {
    filesystemJail: "strong",
    mcp: { disabled: "enforced", "local-only": "narrowed", allowlist: "enforced" },
    commandEnforcement: "prefix",
  },
  // --ignore-user-config, plus one -c mcp_servers.<name> per allowlisted local
  // server under allowlist: local-only loads none.
  "codex-cli": {
    filesystemJail: "strong",
    mcp: { disabled: "enforced", "local-only": "narrowed", allowlist: "enforced" },
    commandEnforcement: "none",
  },
  // Vibe turns MCP servers and connectors on or off, but cannot load only the
  // local ones nor only an allowlist: under local-only and allowlist it loads none.
  "mistral-vibe": {
    filesystemJail: "strong",
    mcp: { disabled: "enforced", "local-only": "narrowed", allowlist: "narrowed" },
    commandEnforcement: "prefix",
  },
};

/** The mark a provider's evaluation of a policy gives: its filesystem jail is not strong. */
type JailMark = "partial-filesystem";

export type SecurityMark = JailMark | McpMark;

export interface SecurityEvaluation {
  readonly provider: ProviderId;
  readonly satisfiesStrict: boolean;
  readonly downgraded: boolean;
  /** The provider's own marks. MCP marks are not among them: they follow what a session is told (`sessionMcpMarks`). */
  readonly marks: readonly JailMark[];
  readonly notes: readonly string[];
}

export function evaluateProviderSecurity(
  provider: ProviderId,
  policy: SecurityPolicy,
  capabilities: Record<ProviderId, ProviderSecurityCapability> = PROVIDER_SECURITY_CAPABILITIES,
): SecurityEvaluation {
  if (policy.mode !== "secure") {
    return { provider, satisfiesStrict: true, downgraded: false, marks: [], notes: [] };
  }

  const cap = capabilities[provider];
  const marks: JailMark[] = [];
  const notes: string[] = [];

  if (cap.filesystemJail !== "strong") {
    marks.push("partial-filesystem");
  }

  // A strong filesystem jail is the only hard gate for strict-secure. Network is
  // governed by profile alone (no domain allowlist exists for any provider). MCP
  // is neither a gate nor a mark here: a session's MCP marks are read from what
  // it is told (src/domain/security/mcpMarks.ts).
  const satisfiesStrict = cap.filesystemJail === "strong";

  const downgraded = !satisfiesStrict;

  return { provider, satisfiesStrict, downgraded, marks, notes };
}

/**
 * The routing filter `phax run` applies for `policy`: every provider outside
 * secure mode, and in secure mode only a provider that satisfies it strictly.
 * Shared with `phax plans estimate` so both route a phase the same way.
 */
export function securityFilterFor(
  policy: SecurityPolicy,
  capabilities: Record<ProviderId, ProviderSecurityCapability> = PROVIDER_SECURITY_CAPABILITIES,
): SecurityFilter {
  return (provider) => {
    if (policy.mode !== "secure") {
      return { allowed: true };
    }
    const evaluation = evaluateProviderSecurity(provider, policy, capabilities);
    return evaluation.satisfiesStrict
      ? { allowed: true }
      : {
          allowed: false,
          reason: evaluation.marks.length
            ? `cannot satisfy strict secure mode (${evaluation.marks.join(", ")})`
            : "cannot satisfy strict secure mode",
        };
  };
}
