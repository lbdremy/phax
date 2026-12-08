import { Effect } from "effect";
import { Shell } from "../ports/shell.js";
import { probeProviders } from "./providerProbe.js";
import {
  ENFORCED_MCP_MODES,
  type McpSupport,
  PROVIDER_SECURITY_CAPABILITIES,
  type ProviderSecurityCapability,
} from "../domain/security/capabilities.js";
import type { ProviderConfig } from "../schemas/providerConfig.js";
import type { ProviderProbeResult } from "../domain/routing/providerSetup.js";
import type { ProviderId } from "../domain/routing/types.js";

interface ProviderStatus {
  readonly provider: ProviderId;
  readonly available: boolean;
  readonly filesystemJail: string;
  /** What a secure session is told, per MCP mode: the capability record's own. */
  readonly mcp: ProviderSecurityCapability["mcp"];
  readonly defaultSecureSupported: boolean;
}

export interface SecurityStatusReport {
  readonly providers: readonly ProviderStatus[];
}

/**
 * Build a security status report from live provider probes and the
 * known provider security capabilities.
 */
function buildSecurityStatusReport(
  _providerConfig: ProviderConfig,
  probeResults: readonly ProviderProbeResult[],
): SecurityStatusReport {
  const providers: ProviderId[] = ["claude-code", "codex-cli", "mistral-vibe"];
  const statuses: ProviderStatus[] = [];

  for (const provider of providers) {
    const cap = PROVIDER_SECURITY_CAPABILITIES[provider];
    if (!cap) continue;

    const probeResult = probeResults.find((p) => p.provider === provider);
    const available = probeResult?.available ?? false;

    statuses.push({
      provider,
      available,
      filesystemJail: cap.filesystemJail,
      mcp: cap.mcp,
      defaultSecureSupported: cap.filesystemJail === "strong",
    });
  }

  return { providers: statuses };
}

/**
 * Probe all providers and build a security status report.
 */
export function getSecurityStatus(
  providerConfig: ProviderConfig,
): Effect.Effect<SecurityStatusReport, never, Shell> {
  return Effect.gen(function* () {
    const probeResults = yield* probeProviders(providerConfig);
    return buildSecurityStatusReport(providerConfig, probeResults);
  });
}

/** A cell of the MCP columns: `narrowed` says that none is loaded. */
const mcpCell = (support: McpSupport): string =>
  support === "narrowed" ? "narrowed (none)" : support;

/**
 * Format a security status report for CLI output.
 */
export function formatSecurityStatusReport(report: SecurityStatusReport): string {
  const mcpHeaders = ENFORCED_MCP_MODES.map((mode) => `MCP ${mode}`);
  const mcpWidths = mcpHeaders.map((header) => Math.max(header.length, "narrowed (none)".length));
  const header = [
    "Provider        ",
    "Available",
    "Filesystem Jail",
    ...mcpHeaders.map((h, i) => h.padEnd(mcpWidths[i] ?? 0)),
    "Secure Default",
  ].join(" | ");
  const lines: string[] = ["Provider Security Status", "", header, "-".repeat(header.length)];

  for (const p of report.providers) {
    const availableStr = p.available ? "✓" : "✗";
    const secureStr = p.defaultSecureSupported ? "✓" : "✗";
    lines.push(
      [
        p.provider.padEnd(16),
        availableStr.padEnd(9),
        p.filesystemJail.padEnd(15),
        ...ENFORCED_MCP_MODES.map((mode, i) => mcpCell(p.mcp[mode]).padEnd(mcpWidths[i] ?? 0)),
        secureStr,
      ].join(" | "),
    );
  }

  lines.push("");
  lines.push("Legend:");
  lines.push("  Filesystem Jail: strong | partial | none");
  lines.push(
    "  MCP <mode>: what a secure session is told under that mcp.mode: enforced | narrowed (none: no server loads) | unsupported",
  );
  lines.push("  Secure Default: ✓ = can satisfy strict secure mode");

  return lines.join("\n");
}
