import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import { resolveModel } from "../../../src/domain/routing/resolve.js";
import { resolvedModel, withProviderEnabled } from "../../helpers/resolution.js";
import { securityFilterFor } from "../../../src/domain/security/capabilities.js";
import type { SecurityPolicy } from "../../../src/domain/security/types.js";
import type { ProviderId, SecurityFilter } from "../../../src/domain/routing/types.js";
import type { ModelRouting } from "../../../src/schemas/modelRouting.js";
import type { ProviderConfig } from "../../../src/schemas/providerConfig.js";

const mistralFirst: ModelRouting = {
  ...DEFAULT_MODEL_ROUTING,
  providerPriority: ["mistral-vibe", "codex-cli", "claude-code"],
};

// All non-Claude providers enabled so the priority walk actually reaches them,
// with mistral-medium-3.5 and gpt-5.5 still active, as a providers.json written
// before the 2026-12-01 refresh lists them: both anchor claude-sonnet-4-6, so a
// Sonnet 4.6 request has a route on every provider of the walk.
const allEnabled: ProviderConfig = {
  providers: {
    ...DEFAULT_PROVIDER_CONFIG.providers,
    "mistral-vibe": {
      ...DEFAULT_PROVIDER_CONFIG.providers["mistral-vibe"]!,
      enabled: true,
      families: {
        "mistral-medium": {
          models: [{ id: "mistral-medium-3.5", efforts: ["off", "high"], status: "active" }],
        },
      },
    },
    "codex-cli": {
      ...DEFAULT_PROVIDER_CONFIG.providers["codex-cli"]!,
      enabled: true,
      families: {
        "openai-gpt": {
          models: [
            { id: "gpt-5.5", efforts: ["low", "medium", "high", "xhigh"], status: "active" },
          ],
        },
      },
    },
  },
};

const denyProviders =
  (blocked: ReadonlyArray<ProviderId>, reason: string): SecurityFilter =>
  (provider) =>
    blocked.includes(provider) ? { allowed: false, reason } : { allowed: true };

describe("resolveModel — security fallback", () => {
  it("skips a filtered provider to the next priority and records the reason", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "medium" },
      mistralFirst,
      allEnabled,
      denyProviders(["mistral-vibe"], "filesystem jail too weak"),
    );

    expect(result.selected.provider).toBe("codex-cli");
    expect(result.skippedForSecurity).toEqual([
      { provider: "mistral-vibe", reason: "filesystem jail too weak" },
    ]);
    expect(result.reason).toMatch(
      /Skipped for security: mistral-vibe \(filesystem jail too weak\)/,
    );
  });

  it("falls through to terminal claude-code when every non-Claude provider is filtered", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "medium" },
      mistralFirst,
      allEnabled,
      denyProviders(["mistral-vibe", "codex-cli"], "blocked"),
    );

    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
    expect(result.skippedForSecurity).toEqual([
      { provider: "mistral-vibe", reason: "blocked" },
      { provider: "codex-cli", reason: "blocked" },
    ]);
    expect(result.reason).toMatch(/Skipped for security:.*mistral-vibe.*codex-cli/);
  });

  it("records the default reason when the filter rejects without supplying one", () => {
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "medium" },
      mistralFirst,
      allEnabled,
      (provider) => (provider === "mistral-vibe" ? { allowed: false } : { allowed: true }),
    );

    expect(result.selected.provider).toBe("codex-cli");
    expect(result.skippedForSecurity).toEqual([
      { provider: "mistral-vibe", reason: "blocked by security policy" },
    ]);
  });

  it("still resolves to claude-code via the terminal fallback even if the filter denies it", () => {
    const calls: ProviderId[] = [];
    const filter: SecurityFilter = (provider) => {
      calls.push(provider);
      return { allowed: false, reason: "deny-all" };
    };

    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "medium" },
      mistralFirst,
      allEnabled,
      filter,
    );

    // Filter is consulted for every provider reached in the priority walk.
    expect(calls).toEqual(["mistral-vibe", "codex-cli", "claude-code"]);
    // The terminal claude-code fallback is the guaranteed strong baseline and
    // is not consulted against the filter, so resolution still succeeds with
    // claude-code even when the filter denies everything.
    expect(result.selected.provider).toBe("claude-code");
    expect(result.selected.family).toBe("claude-sonnet");
  });

  it("returns an unchanged resolution when the filter permits the top-priority provider", () => {
    // `high`: hub → spoke takes only an exact edge, and mistral-medium-3.5 has one at high.
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "high" },
      mistralFirst,
      allEnabled,
      () => ({ allowed: true }),
    );

    expect(result.selected.provider).toBe("mistral-vibe");
    expect(result.skippedForSecurity).toBeUndefined();
    expect(result.reason).not.toMatch(/Skipped for security/);
  });
});

describe("resolveModel — a refusal names the providers the security filter skipped", () => {
  it("refuses a spoke whose own provider is filtered when claude-code is off, listing the skip", () => {
    const claudeOff = withProviderEnabled(allEnabled, "claude-code", false);
    const outcome = resolveModel(
      { model: "gpt-5.5", effort: "medium" },
      mistralFirst,
      claudeOff,
      denyProviders(["codex-cli"], "no sandbox"),
    );
    expect(outcome.kind).toBe("refused");
    if (outcome.kind !== "refused") return;
    expect(outcome.refusal.cause).toBe("disabled");
    if (outcome.refusal.cause !== "disabled") return;
    expect(outcome.refusal.skippedForSecurity).toEqual([
      { provider: "codex-cli", reason: "no sandbox" },
    ]);
    // codex-cli is enabled, so it is not named as disabled; claude-code is, on the anchor.
    expect(outcome.refusal.blocked).toEqual([
      { role: "fallback", provider: "claude-code", model: "claude-sonnet-4-6", effort: "medium" },
    ]);
  });
});

describe("resolveModel — strict secure routing on the recorded capabilities", () => {
  const securePolicy: SecurityPolicy = {
    mode: "secure",
    filesystem: { allowRead: ["/repo"], allowWrite: ["/repo"] },
    network: { profile: "provider-only" },
    mcp: { mode: "disabled", allow: [] },
    agentCommands: [],
    failClosed: true,
  };

  it("lands on mistral-vibe ahead of claude-code and skips none", () => {
    // `high`: hub → spoke takes only an exact edge, and mistral-medium-3.5 has one at high.
    const result = resolvedModel(
      { model: "claude-sonnet-4-6", effort: "high" },
      { ...DEFAULT_MODEL_ROUTING, providerPriority: ["mistral-vibe", "claude-code"] },
      allEnabled,
      securityFilterFor(securePolicy),
    );

    expect(result.selected.provider).toBe("mistral-vibe");
    expect(result.skippedForSecurity ?? []).toEqual([]);
  });
});
