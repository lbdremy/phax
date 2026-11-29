import { boundedSpawn } from "../../helpers/boundedSpawn.js";

/** The bound of a provider's `--version` probe: its old timeout, a probe answers in under a second. */
const PROBE_BOUND_MS = 5_000;

/**
 * The three agent providers the real E2E flow exercises. Each suite forces its
 * provider with `phax run --provider-priority <id>` (mirroring how an operator
 * pins a provider) and gates on the provider's executable being reachable.
 */
export type E2ESecurityMode = "secure" | "unsafe" | "isolated";

export interface E2EProvider {
  /** Canonical provider id passed to `--provider-priority`. */
  readonly id: "claude-code" | "mistral-vibe" | "codex-cli";
  /** Executable probed with `--version` to decide whether the suite runs. */
  readonly executable: string;
  /**
   * Security mode the suite forces with `--security`. Every provider has a
   * strong filesystem jail and runs under strict `secure` mode; mistral-vibe is
   * confined per invocation (`VIBE_*` variables under `--agent accept-edits`).
   */
  readonly securityMode: E2ESecurityMode;
  /**
   * The model and effort the suite's fixture phases recommend: a pair the routing table
   * sends to this provider when it is forced. Codex takes claude-sonnet-5 at medium,
   * anchored to gpt-6-luna, which a ChatGPT-account Codex serves (gpt-6-sol and gpt-5.5
   * are refused there); Claude Code and Vibe keep the cheap Haiku pair (Vibe's `off`).
   */
  readonly phaseModel: { readonly model: string; readonly effort: string };
}

export const E2E_PROVIDERS: readonly E2EProvider[] = [
  {
    id: "claude-code",
    executable: "claude",
    securityMode: "secure",
    phaseModel: { model: "claude-haiku-4-5-20251001", effort: "none" },
  },
  {
    id: "mistral-vibe",
    executable: "vibe",
    securityMode: "secure",
    phaseModel: { model: "claude-haiku-4-5-20251001", effort: "none" },
  },
  {
    id: "codex-cli",
    executable: "codex",
    securityMode: "secure",
    phaseModel: { model: "claude-sonnet-5", effort: "medium" },
  },
];

/**
 * What the provider's `--version` wrote, stdout then stderr, or undefined when it is not
 * installed, not answering, or exits non-zero.
 */
export function providerVersion(executable: string): string | undefined {
  try {
    const r = boundedSpawn(executable, ["--version"], { boundMs: PROBE_BOUND_MS });
    return r.status === 0 ? `${r.stdout}${r.stderr}` : undefined;
  } catch {
    return undefined;
  }
}

export function probeProvider(executable: string): boolean {
  return providerVersion(executable) !== undefined;
}

/**
 * The provider actually selected for a phase given the forced provider and the
 * security mode. Every provider has a strong filesystem jail, so strict `secure`
 * mode never skips the forced one and routing returns it as is. Mirrors
 * evaluateProviderSecurity in src/domain/security/capabilities.ts — keep in sync
 * if jail strengths change.
 */
export function expectedSelectedProvider(
  forced: E2EProvider["id"],
  _securityMode: E2ESecurityMode,
): string {
  return forced;
}
