// Acceptance tests for Mistral 5 routing (phase-02, passed by phase-03), driven through `phax
// agent resolve`: Flash and Nano run by name on Vibe; Sonnet 5.5 reaches Flash as a downgrade
// only at low, high and max, with Vibe ahead of Claude and downgrades allowed; no Claude request
// reaches Nano; both fall back to their Claude anchors; and an uncatalogued Mistral id is refused,
// naming the catalogued ones.
import { beforeEach, describe, expect, it, vi } from "vitest";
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

const FLASH = "mistral-5-0-flash";
const NANO = "mistral-5-0-nano";
const SONNET = "claude-sonnet-5-5";
const HAIKU = "claude-haiku-5-5";
const CATALOGUED_MISTRAL = [FLASH, NANO, "mistral-large-4-0", "mistral-medium-3.5"] as const;
const LEVELS = ["low", "high", "max"] as const;

type Enabled = Readonly<Record<ProviderId, boolean>>;

const ALL_ON: Enabled = { "mistral-vibe": true, "codex-cli": true, "claude-code": true };

/** The built-in provider config with each provider's `enabled` flag set as given. */
function providersWith(enabled: Enabled): ProviderConfig {
  const providers = { ...DEFAULT_PROVIDER_CONFIG.providers };
  for (const [id, on] of Object.entries(enabled)) {
    const entry = providers[id];
    if (entry !== undefined) providers[id] = { ...entry, enabled: on };
  }
  return { ...DEFAULT_PROVIDER_CONFIG, providers };
}

/** The built-in routing with the given fields replaced. */
function routingWith(
  overrides: Partial<
    Pick<ModelRouting, "providerPriority" | "allowDowngrade" | "requestedModelNormalization">
  >,
): ModelRouting {
  return { ...DEFAULT_MODEL_ROUTING, ...overrides };
}

const VIBE_FIRST = routingWith({
  providerPriority: ["mistral-vibe", "codex-cli", "claude-code"],
  allowDowngrade: true,
});

async function useConfigs(enabled: Enabled, routing: ModelRouting = DEFAULT_MODEL_ROUTING) {
  const { loadModelRouting, loadProviderConfig } = vi.mocked(
    await import("../../../src/app/loadRouting.js"),
  );
  loadModelRouting.mockReturnValue(Effect.succeed(routing));
  loadProviderConfig.mockReturnValue(Effect.succeed(providersWith(enabled)));
}

function resolveJson(model: string, effort: string) {
  return phaxCall(["agent", "resolve", "--model", model, "--effort", effort, "--json"]);
}

function resolveText(model: string, effort: string) {
  return phaxCall(["agent", "resolve", "--model", model, "--effort", effort]);
}

/** The selection `phax agent resolve --json` answers, which must succeed. */
async function selectionOf(model: string, effort: string): Promise<unknown> {
  const { code, out } = await resolveJson(model, effort);
  expect(code).toBe(0);
  return JSON.parse(out) as unknown;
}

/** The answer does not select `model`. */
async function expectNotSelected(request: string, effort: string, model: string): Promise<void> {
  expect(await selectionOf(request, effort)).not.toMatchObject({
    selected: { concreteModel: model },
  });
}

function expectNamesCataloguedMistral(text: string): void {
  for (const id of CATALOGUED_MISTRAL) expect(text).toContain(id);
}

beforeEach(async () => {
  await useConfigs(ALL_ON);
});

// ── Run by name ─────────────────────────────────────────────────────────────────

describe("phax agent resolve — Flash and Nano run by name (ac-direct-run)", () => {
  it.fails("a named Nano @ low and Flash @ max run on Vibe, exact and direct, with Vibe last", async () => {
    await useConfigs(
      ALL_ON,
      routingWith({ providerPriority: ["claude-code", "codex-cli", "mistral-vibe"] }),
    );
    for (const [model, effort] of [
      [NANO, "low"],
      [FLASH, "max"],
    ] as const) {
      const answer = await selectionOf(model, effort);
      expect(answer).toMatchObject({
        selected: { provider: "mistral-vibe", concreteModel: model, thinking: effort },
        relationship: "exact",
        route: { kind: "direct" },
      });
    }
  });
});

describe("phax agent resolve — families recorded (ac-family-recorded)", () => {
  it.fails("Flash and Nano @ high name their own family as requested and selected", async () => {
    await useConfigs({ "mistral-vibe": true, "codex-cli": false, "claude-code": true });
    expect(await selectionOf(FLASH, "high")).toMatchObject({
      requested: { family: "mistral-flash" },
      selected: { family: "mistral-flash", concreteModel: FLASH },
    });
    expect(await selectionOf(NANO, "high")).toMatchObject({
      requested: { family: "mistral-nano" },
      selected: { family: "mistral-nano", concreteModel: NANO },
    });
  });
});

describe("phax agent resolve — a configured key mapped to mistral-flash (ac-flash-family-pick)", () => {
  it.fails("my-flash @ high runs Flash at high on Vibe", async () => {
    await useConfigs(
      { "mistral-vibe": true, "codex-cli": false, "claude-code": true },
      routingWith({
        requestedModelNormalization: {
          ...DEFAULT_MODEL_ROUTING.requestedModelNormalization,
          "my-flash": "mistral-flash",
        },
      }),
    );
    expect(await selectionOf("my-flash", "high")).toMatchObject({
      selected: {
        provider: "mistral-vibe",
        family: "mistral-flash",
        concreteModel: FLASH,
        thinking: "high",
      },
    });
  });
});

// ── Hub → spoke ─────────────────────────────────────────────────────────────────

describe("phax agent resolve — Sonnet 5.5 reaches Flash (ac-sonnet-to-flash)", () => {
  it.fails("at low, high and max, with the default priority, as a downgrade", async () => {
    await useConfigs(ALL_ON, routingWith({ allowDowngrade: true }));
    for (const effort of LEVELS) {
      expect(await selectionOf(SONNET, effort)).toMatchObject({
        requested: { family: "claude-sonnet" },
        selected: {
          provider: "mistral-vibe",
          family: "mistral-flash",
          concreteModel: FLASH,
          thinking: effort,
        },
        relationship: "downgrade",
      });
    }
    // The text answer names Flash too.
    const { code, out } = await resolveText(SONNET, "high");
    expect(code).toBe(0);
    expect(out).toContain(FLASH);
  });

  it.fails("with claude-code ahead of mistral-vibe, Sonnet 5.5 @ high stays on Claude (ac-sonnet-claude-first)", async () => {
    await useConfigs(ALL_ON, routingWith({ allowDowngrade: true }));
    expect(await selectionOf(SONNET, "high")).toMatchObject({
      selected: { provider: "mistral-vibe", concreteModel: FLASH, thinking: "high" },
    });

    await useConfigs(
      { "mistral-vibe": true, "codex-cli": false, "claude-code": true },
      routingWith({ providerPriority: ["claude-code", "mistral-vibe"], allowDowngrade: true }),
    );
    expect(await selectionOf(SONNET, "high")).toMatchObject({
      selected: { provider: "claude-code", concreteModel: SONNET, thinking: "high" },
    });
  });

  it.fails("with allowDowngrade false, Sonnet 5.5 never reaches Flash (ac-sonnet-no-downgrade)", async () => {
    const enabled: Enabled = { "mistral-vibe": true, "codex-cli": false, "claude-code": true };
    await useConfigs(enabled, routingWith({ allowDowngrade: false }));
    for (const effort of LEVELS) await expectNotSelected(SONNET, effort, FLASH);

    await useConfigs(enabled, routingWith({ allowDowngrade: true }));
    expect(await selectionOf(SONNET, "high")).toMatchObject({
      selected: { provider: "mistral-vibe", concreteModel: FLASH, thinking: "high" },
    });
  });

  it.fails("only Sonnet 5.5 at low, high and max reaches Flash; medium goes to gpt-6.1-terra (ac-flash-only-sonnet)", async () => {
    await useConfigs(ALL_ON, VIBE_FIRST);
    expect(await selectionOf(SONNET, "low")).toMatchObject({
      selected: { provider: "mistral-vibe", concreteModel: FLASH, thinking: "low" },
    });

    for (const effort of ["medium", "xhigh"]) await expectNotSelected(SONNET, effort, FLASH);
    for (const claude of [HAIKU, "claude-opus-5-5", "claude-fable-5-2", "claude-fable-5"]) {
      for (const effort of LEVELS) await expectNotSelected(claude, effort, FLASH);
    }
    expect(await selectionOf(SONNET, "medium")).toMatchObject({
      selected: { provider: "codex-cli", concreteModel: "gpt-6.1-terra" },
    });
  });

  it.fails("no Claude request or alias reaches Nano, and the id mistral is refused (ac-no-hub-to-spoke)", async () => {
    await useConfigs(ALL_ON, VIBE_FIRST);
    for (const claude of [HAIKU, SONNET, "claude-opus-5-5", "claude-fable-5"]) {
      for (const effort of LEVELS) await expectNotSelected(claude, effort, NANO);
    }
    for (const alias of ["flash", "nano"]) {
      for (const effort of LEVELS) {
        const { out } = await resolveJson(alias, effort);
        expect(out).not.toContain(NANO);
      }
    }

    const { code, err } = await resolveText("mistral", "high");
    expect(code).not.toBe(0);
    expectNamesCataloguedMistral(err);
  });
});

// ── Fallback to the Claude anchors ──────────────────────────────────────────────

describe("phax agent resolve — Flash falls back to Sonnet 5.5 (ac-flash-fallback)", () => {
  it.fails("with Vibe and Codex off, Flash at low, high and max runs on its anchor as an upgrade", async () => {
    await useConfigs({ "mistral-vibe": false, "codex-cli": false, "claude-code": true });
    for (const effort of LEVELS) {
      expect(await selectionOf(FLASH, effort)).toMatchObject({
        selected: { provider: "claude-code", concreteModel: SONNET, thinking: effort },
        route: {
          kind: "anchor",
          anchor: { model: SONNET, effort },
          toAnchor: "upgrade",
        },
      });
    }
  });
});

describe("phax agent resolve — Nano falls back to Haiku 5.5 (ac-nano-fallback)", () => {
  it.fails("with Vibe off, Nano at low, high and max goes through its anchor as an upgrade", async () => {
    await useConfigs({ "mistral-vibe": false, "codex-cli": true, "claude-code": true });
    for (const effort of LEVELS) {
      expect(await selectionOf(NANO, effort)).toMatchObject({
        route: {
          kind: "anchor",
          anchor: { model: HAIKU, effort },
          toAnchor: "upgrade",
        },
      });
    }
  });
});

// ── Refusal of an uncatalogued Mistral id ───────────────────────────────────────

describe("phax agent resolve — an uncatalogued Mistral id is refused (ac-heuristic)", () => {
  it.fails("mistral-5-flash @ high exits non-zero, naming the catalogued Mistral ids", async () => {
    await useConfigs(ALL_ON);
    const text = await resolveText("mistral-5-flash", "high");
    expect(text.code).not.toBe(0);
    expectNamesCataloguedMistral(text.err);
    expect(text.outLines.some((l) => /Requested:.*\(/.test(l))).toBe(false);

    const json = await resolveJson("mistral-5-flash", "high");
    expect(json.code).not.toBe(0);
    expectNamesCataloguedMistral(json.err);
  });
});
