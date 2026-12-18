// Acceptance tests for the catalog refresh's routing (phase-06, passed by phase-07): driven
// through `phax agent resolve`, a disabled spoke goes along its Claude anchor to the first enabled
// provider in providerPriority order, a disabled provider never serves, a request nothing enabled
// serves is refused naming the disabled providers and the providers.json `enabled` setting, and
// every resolution names its route: `{ kind: "direct" }` or
// `{ kind: "anchor", anchor: { model, effort }, toAnchor, fromAnchor }`.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { Effect } from "effect";
import { phaxCall } from "../../helpers/runnerCall.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import type { ModelRouting } from "../../../src/schemas/modelRouting.js";
import type { ProviderConfig } from "../../../src/schemas/providerConfig.js";
import type { ProviderId } from "../../../src/domain/routing/types.js";

vi.mock("../../../src/app/loadRouting.js", () => ({
  loadModelRouting: vi.fn(() => Effect.succeed(DEFAULT_MODEL_ROUTING)),
  loadProviderConfig: vi.fn(() => Effect.succeed(DEFAULT_PROVIDER_CONFIG)),
}));

// ── Config helpers ──────────────────────────────────────────────────────────────

const ML4 = "mistral-large-4-0";
const HAIKU = "claude-haiku-5-5";
const OPUS = "claude-opus-5-5";

/** The built-in provider config with each provider's `enabled` flag set as given. */
function providersWith(enabled: Readonly<Record<ProviderId, boolean>>): ProviderConfig {
  const providers = { ...DEFAULT_PROVIDER_CONFIG.providers };
  for (const [id, on] of Object.entries(enabled)) {
    const entry = providers[id];
    if (entry !== undefined) providers[id] = { ...entry, enabled: on };
  }
  return { ...DEFAULT_PROVIDER_CONFIG, providers };
}

/** The built-in routing without the edges `drop` picks (a spoke left without edges is
 *  dropped). */
function routingWithout(
  drop: (spoke: string, edge: { readonly claude: string; readonly effort: string }) => boolean,
  base: ModelRouting = DEFAULT_MODEL_ROUTING,
): ModelRouting {
  const equivalence = Object.fromEntries(
    Object.entries(base.equivalence)
      .map(
        ([spoke, byEffort]) =>
          [
            spoke,
            Object.fromEntries(Object.entries(byEffort).filter(([, edge]) => !drop(spoke, edge))),
          ] as const,
      )
      .filter(([, byEffort]) => Object.keys(byEffort).length > 0),
  );
  return { ...base, equivalence };
}

/** The active openai-gpt entry the built-in table links from `claude` at `effort`: the first
 *  spoke in table order with an edge on exactly that anchor, as hub → spoke takes it. */
function codexEdgeOn(
  claude: string,
  effort: string,
): { readonly id: string; readonly effort: string; readonly relation: string } {
  const codexModels =
    DEFAULT_PROVIDER_CONFIG.providers["codex-cli"]?.families?.["openai-gpt"]?.models ?? [];
  for (const [spoke, byEffort] of Object.entries(DEFAULT_MODEL_ROUTING.equivalence)) {
    const entry = codexModels.find((m) => m.id === spoke);
    if (entry?.status !== "active") continue;
    for (const [spokeEffort, edge] of Object.entries(byEffort)) {
      if (edge.claude === claude && edge.effort === effort) {
        return { id: spoke, effort: spokeEffort, relation: edge.relation };
      }
    }
  }
  throw new Error(`no active openai-gpt edge on ${claude} @ ${effort}`);
}

async function useConfigs(
  enabled: Readonly<Record<ProviderId, boolean>>,
  routing: ModelRouting = DEFAULT_MODEL_ROUTING,
): Promise<void> {
  const { loadModelRouting, loadProviderConfig } = vi.mocked(
    await import("../../../src/app/loadRouting.js"),
  );
  loadModelRouting.mockReturnValue(Effect.succeed(routing));
  loadProviderConfig.mockReturnValue(Effect.succeed(providersWith(enabled)));
}

function resolveJson(model: string, effort: string) {
  return phaxCall(["agent", "resolve", "--model", model, "--effort", effort, "--json"]);
}

function parsed(out: string): unknown {
  return JSON.parse(out) as unknown;
}

/** The refusal's headline, frozen for every request nothing enabled serves. */
function headline(model: string, effort: string): string {
  return `\`${model} @ ${effort}\` cannot run, because no enabled provider serves it`;
}

/** What every refusal states about the setting that turns a provider on. */
function expectNamesTheSetting(err: string): void {
  // With --json the refusal reaches stderr as a JSON string, its quotes escaped.
  expect(err.replaceAll('\\"', '"')).toContain('"enabled": true');
  expect(err).toContain("providers.json");
}

beforeEach(async () => {
  await useConfigs({ "mistral-vibe": false, "codex-cli": false, "claude-code": true });
});

// ── Resolved routes ─────────────────────────────────────────────────────────────

describe("phax agent resolve — anchor path (ac-ml4-fallback-haiku, ac-claude-terminal)", () => {
  for (const effort of ["low", "medium", "high"]) {
    it(`Large 4 @ ${effort} with Vibe and Codex off runs on Haiku 5.5 through its anchor`, async () => {
      await useConfigs({ "mistral-vibe": false, "codex-cli": false, "claude-code": true });
      const { code, out } = await resolveJson(ML4, effort);
      expect(code).toBe(0);
      expect(parsed(out)).toMatchObject({
        requested: { model: ML4, effort },
        selected: { provider: "claude-code", concreteModel: HAIKU, thinking: effort },
        relationship: "upgrade",
        route: {
          kind: "anchor",
          anchor: { model: HAIKU, effort },
          toAnchor: "upgrade",
          fromAnchor: "exact",
        },
      });
    });
  }
});

describe("phax agent resolve — anchor path to Codex (ac-mistral-via-anchor-to-codex)", () => {
  for (const claudeEnabled of [true, false]) {
    it(`Large 4 @ high with Vibe off runs on the Codex model linked from Haiku 5.5 @ high (claude-code ${claudeEnabled ? "on" : "off"})`, async () => {
      await useConfigs({
        "mistral-vibe": false,
        "codex-cli": true,
        "claude-code": claudeEnabled,
      });
      const linked = codexEdgeOn(HAIKU, "high");
      const { code, out } = await resolveJson(ML4, "high");
      expect(code).toBe(0);
      expect(parsed(out)).toMatchObject({
        requested: { model: ML4, effort: "high" },
        selected: {
          provider: "codex-cli",
          family: "openai-gpt",
          concreteModel: linked.id,
          thinking: linked.effort,
        },
        route: {
          kind: "anchor",
          anchor: { model: HAIKU, effort: "high" },
          toAnchor: "upgrade",
          fromAnchor: linked.relation,
        },
      });
    });
  }

  it("the text output names the anchor", async () => {
    await useConfigs({ "mistral-vibe": false, "codex-cli": true, "claude-code": true });
    const { code, outLines } = await phaxCall([
      "agent",
      "resolve",
      "--model",
      ML4,
      "--effort",
      "high",
    ]);
    expect(code).toBe(0);
    const line = outLines.find((l) => l.includes("Through anchor:"));
    expect(line).toBeDefined();
    expect(line).toContain(`${HAIKU} @ high`);
  });
});

describe("phax agent resolve — priority orders the substitutes (ac-disabled-spoke-priority)", () => {
  it("with claude-code before codex-cli, Large 4 @ high runs on claude-code at its anchor", async () => {
    await useConfigs(
      { "mistral-vibe": false, "codex-cli": true, "claude-code": true },
      { ...DEFAULT_MODEL_ROUTING, providerPriority: ["mistral-vibe", "claude-code", "codex-cli"] },
    );
    const { code, out } = await resolveJson(ML4, "high");
    expect(code).toBe(0);
    expect(parsed(out)).toMatchObject({
      selected: { provider: "claude-code", concreteModel: HAIKU, thinking: "high" },
      route: { kind: "anchor", anchor: { model: HAIKU, effort: "high" }, fromAnchor: "exact" },
    });
  });
});

describe("phax agent resolve — direct route", () => {
  it("a Claude request served natively names a direct route", async () => {
    // `medium`: Mistral 5 Flash takes Sonnet 5.5 at low, high and max when Vibe comes first.
    await useConfigs({ "mistral-vibe": true, "codex-cli": false, "claude-code": true });
    const { code, out } = await resolveJson("claude-sonnet-5-5", "medium");
    expect(code).toBe(0);
    expect(parsed(out)).toMatchObject({
      selected: { provider: "claude-code", concreteModel: "claude-sonnet-5-5", thinking: "medium" },
      relationship: "exact",
      route: { kind: "direct" },
    });
  });
});

// ── Refusals ────────────────────────────────────────────────────────────────────

describe("phax agent resolve — a by-name spoke is never a substitute (ac-ml4-stays-by-name)", () => {
  it("a Codex request with Codex and Claude off is refused, never landing on Large 4", async () => {
    await useConfigs({ "mistral-vibe": true, "codex-cli": false, "claude-code": false });
    const linked = codexEdgeOn(HAIKU, "high");
    const { code, out, err } = await resolveJson(linked.id, "high");
    expect(code).toBe(1);
    expect(err).toContain(headline(linked.id, "high"));
    expect(err).toContain("codex-cli");
    expect(err).toContain("claude-code");
    expectNamesTheSetting(err);
    expect(out).not.toContain(ML4);
    expect(err).not.toContain(ML4);
  });
});

describe("phax agent resolve — nothing enabled on the path (ac-disabled-refused)", () => {
  it("Large 4 @ high with every provider off is refused naming each one", async () => {
    await useConfigs({ "mistral-vibe": false, "codex-cli": false, "claude-code": false });
    const { code, out, err } = await resolveJson(ML4, "high");
    expect(code).toBe(1);
    expect(out).toBe("");
    expect(err).toContain(headline(ML4, "high"));
    expect(err).toContain("mistral-vibe");
    expect(err).toContain("claude-code");
    expect(err).toContain(`${HAIKU} @ high`);
    expect(err).toContain("codex-cli");
    expectNamesTheSetting(err);
  });

  it("Large 4 @ high with Codex on but no spoke linked from its anchor is refused", async () => {
    // Every other spoke's edge on Haiku 5.5 @ high is dropped; Large 4 keeps its own anchor.
    await useConfigs(
      { "mistral-vibe": false, "codex-cli": true, "claude-code": false },
      routingWithout(
        (spoke, edge) => spoke !== ML4 && edge.claude === HAIKU && edge.effort === "high",
      ),
    );
    const { code, out, err } = await resolveJson(ML4, "high");
    expect(code).toBe(1);
    expect(out).toBe("");
    expect(err).toContain(headline(ML4, "high"));
    expect(err).toContain("mistral-vibe");
    expect(err).toContain("claude-code");
    expect(err).toContain(`${HAIKU} @ high`);
    expectNamesTheSetting(err);
  });
});

describe("phax agent resolve — a disabled claude-code never serves (ac-disabled-claude-never)", () => {
  it("Opus 5.5 @ high with claude-code off and no Codex edge on it is refused", async () => {
    await useConfigs(
      { "mistral-vibe": false, "codex-cli": true, "claude-code": false },
      routingWithout((_spoke, edge) => edge.claude === OPUS),
    );
    const { code, out, err } = await resolveJson(OPUS, "high");
    expect(code).toBe(1);
    expect(out).toBe("");
    expect(err).toContain(headline(OPUS, "high"));
    expect(err).toContain("claude-code");
    expectNamesTheSetting(err);
  });
});
