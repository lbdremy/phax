// In-phase tests for Mistral 5 routing (phase-03): an uncatalogued Mistral id is refused whatever
// requestedModelNormalization says (ac-heuristic); hub → spoke reaches Flash only on an exact
// (claude-sonnet-5-5, effort) edge (ac-flash-only-sonnet); the built-in job defaults name the
// models and efforts docs/model-catalog.md §4 recorded before this change (ac-defaults); and a
// phase's model-resolution.json records the Mistral 5 families (ac-family-recorded, file side).
// A requestedModelNormalization key mapped to a family whose only entries are by-name (Nano's,
// Large 4's) never selects a by-name entry: Vibe does not serve it, and it takes the claude-sonnet
// default.
import { Effect, Result } from "effect";
import { describe, expect, it } from "vitest";
import { writeModelResolution } from "../../../src/app/interactiveFiles.js";
import { DEFAULT_EFFORT, DEFAULT_MODEL } from "../../../src/cli/definitions/adjustPlan.js";
import { equivalentFor } from "../../../src/domain/routing/catalog.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import { PHASE_MODEL_POLICY } from "../../../src/domain/routing/phaseModelPolicy.js";
import { resolveModel, unfilteredRouting } from "../../../src/domain/routing/resolve.js";
import type { ModelFamily, ThinkingLevel } from "../../../src/domain/routing/types.js";
import { makeFakeFileSystem } from "../../../src/infra/fakes/fs.js";
import { currentSchemaUrl, readModelResolutionFile } from "../../../src/schemas/persisted.js";
import type { ModelRouting } from "../../../src/schemas/modelRouting.js";
import {
  DEFAULT_AUTHORING_EFFORT,
  DEFAULT_AUTHORING_MODEL,
  DEFAULT_DECIDE_EFFORT,
  DEFAULT_DECIDE_MODEL,
  DEFAULT_EXTRACT_MODEL,
  DEFAULT_VERDICTS_EFFORT,
  DEFAULT_VERDICTS_MODEL,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
} from "../../../src/schemas/phaxConfig.js";
import type { ProviderConfig } from "../../../src/schemas/providerConfig.js";
import { resolvedModel, withProviderEnabled } from "../../helpers/resolution.js";

const FLASH = "mistral-5-0-flash";
const NANO = "mistral-5-0-nano";
const SONNET = "claude-sonnet-5-5";
const CATALOGUED_MISTRAL = [FLASH, NANO, "mistral-large-4-0", "mistral-medium-3.5"];

const EVERY_EFFORT: readonly ThinkingLevel[] = [
  "none",
  "off",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultracode",
  "ultra",
];

const vibeOn: ProviderConfig = withProviderEnabled(DEFAULT_PROVIDER_CONFIG, "mistral-vibe", true);
const vibeAndCodexOn: ProviderConfig = withProviderEnabled(vibeOn, "codex-cli", true);

// ── ac-heuristic ───────────────────────────────────────────────────────────────

describe("an uncatalogued Mistral id is refused (ac-heuristic)", () => {
  const ids = ["mistral-5-flash", "mistral-fast", "Mistral-Large-9", "MISTRAL", "my-mistral"];
  const normalizations: ReadonlyArray<Readonly<Record<string, ModelFamily>>> = [
    {},
    { "mistral-fast": "mistral-flash" },
    Object.fromEntries(ids.map((id) => [id, "claude-sonnet"])),
    Object.fromEntries(ids.map((id) => [id, "mistral-large"])),
  ];
  const cases = ids.flatMap((id) =>
    normalizations.map((requestedModelNormalization, n) => ({
      id,
      n,
      requestedModelNormalization,
    })),
  );

  it.each(cases)(
    "$id with normalization #$n names the catalogued Mistral ids and no family",
    ({ id, requestedModelNormalization }) => {
      const routing: ModelRouting = { ...DEFAULT_MODEL_ROUTING, requestedModelNormalization };
      const outcome = resolveModel(
        { model: id, effort: "high" },
        routing,
        vibeAndCodexOn,
        unfilteredRouting("catalog-preflight"),
      );
      expect(outcome).toEqual({
        kind: "refused",
        refusal: {
          cause: "uncatalogued",
          requested: { model: id, effort: "high" },
          cataloguedMistralIds: CATALOGUED_MISTRAL,
        },
      });
      if (outcome.kind !== "refused") return;
      expect(outcome.refusal.requested).not.toHaveProperty("family");
    },
  );

  it("a catalogued Mistral id still resolves", () => {
    for (const id of CATALOGUED_MISTRAL) {
      const outcome = resolveModel(
        { model: id, effort: "high" },
        DEFAULT_MODEL_ROUTING,
        vibeOn,
        unfilteredRouting("catalog-preflight"),
      );
      expect(outcome.kind, id).toBe("resolved");
    }
  });
});

// ── a configured key never reaches a by-name entry ─────────────────────────────

describe("a requestedModelNormalization key mapped to a by-name-only family", () => {
  const BY_NAME = [NANO, "mistral-large-4-0"];
  const cases = [
    { key: "my-nano", family: "mistral-nano" },
    { key: "my-large", family: "mistral-large" },
  ] as const;
  const withKey = (key: string, family: ModelFamily): ModelRouting => ({
    ...DEFAULT_MODEL_ROUTING,
    requestedModelNormalization: { [key]: family },
  });

  it("puts mistral-vibe first in the default priority", () => {
    expect(DEFAULT_MODEL_ROUTING.providerPriority[0]).toBe("mistral-vibe");
  });

  it.each(cases)(
    "$key → $family, Vibe enabled and first, selects no by-name entry",
    ({ key, family }) => {
      for (const effort of ["low", "medium", "high", "max"] as const) {
        const resolution = resolvedModel(
          { model: key, effort },
          withKey(key, family),
          vibeAndCodexOn,
          unfilteredRouting("catalog-preflight"),
        );
        expect(BY_NAME, effort).not.toContain(resolution.selected.concreteModel);
        expect(resolution.requested.family, effort).toBe(family);
        expect(resolution.selected.provider, effort).toBe("claude-code");
        // The claude-sonnet family's first active entry, which is Sonnet 5.6.
        expect(resolution.selected.concreteModel, effort).toBe("claude-sonnet-5-6");
        expect(resolution.relationship, effort).toBe("no_equivalent");
        expect(resolution.route, effort).toEqual({ kind: "direct" });
      }
    },
  );

  it.each(cases)(
    "$key → $family with claude-code disabled is refused, naming no by-name entry",
    ({ key, family }) => {
      const claudeOff = withProviderEnabled(vibeAndCodexOn, "claude-code", false);
      const outcome = resolveModel(
        { model: key, effort: "high" },
        withKey(key, family),
        claudeOff,
        unfilteredRouting("catalog-preflight"),
      );
      expect(outcome.kind).toBe("refused");
      if (outcome.kind !== "refused" || outcome.refusal.cause !== "disabled") return;
      for (const blocked of outcome.refusal.blocked) {
        expect(BY_NAME).not.toContain(blocked.model);
      }
    },
  );

  it("a key mapped to mistral-flash still selects Flash, its family's active entry", () => {
    const resolution = resolvedModel(
      { model: "my-flash", effort: "high" },
      withKey("my-flash", "mistral-flash"),
      vibeAndCodexOn,
      unfilteredRouting("catalog-preflight"),
    );
    expect(resolution.selected).toEqual({
      provider: "mistral-vibe",
      family: "mistral-flash",
      thinking: "high",
      concreteModel: FLASH,
    });
  });
});

// ── ac-flash-only-sonnet ───────────────────────────────────────────────────────

describe("hub → spoke reaches Flash only on an exact edge (ac-flash-only-sonnet)", () => {
  const flashEfforts: readonly ThinkingLevel[] = ["low", "high", "max"];

  it.each(EVERY_EFFORT)("claude-sonnet-5-5 @ %s", (effort) => {
    const sub = equivalentFor(
      SONNET,
      effort,
      "mistral-flash",
      DEFAULT_MODEL_ROUTING,
      DEFAULT_PROVIDER_CONFIG,
    );
    if (flashEfforts.includes(effort)) {
      expect(sub).toEqual({ id: FLASH, effort, relation: "downgrade" });
    } else {
      expect(sub).toBeUndefined();
    }
  });

  it("with Vibe first and Codex off, only Sonnet 5.5 at low, high and max selects Flash", () => {
    for (const effort of EVERY_EFFORT) {
      const outcome = resolveModel(
        { model: SONNET, effort },
        DEFAULT_MODEL_ROUTING,
        vibeOn,
        unfilteredRouting("catalog-preflight"),
      );
      const selected = outcome.kind === "resolved" ? outcome.resolution.selected : undefined;
      if (flashEfforts.includes(effort)) {
        expect(selected, effort).toEqual({
          provider: "mistral-vibe",
          family: "mistral-flash",
          thinking: effort,
          concreteModel: FLASH,
        });
      } else {
        expect(selected?.concreteModel, effort).not.toBe(FLASH);
      }
    }
  });

  it("an anchor Flash shares with no edge at medium or xhigh sends those to gpt-6.1-terra", () => {
    for (const effort of ["medium", "xhigh"] as const) {
      const result = resolvedModel(
        { model: SONNET, effort },
        DEFAULT_MODEL_ROUTING,
        vibeAndCodexOn,
        unfilteredRouting("catalog-preflight"),
      );
      expect(result.selected.concreteModel, effort).toBe("gpt-6.1-terra");
      expect(result.selected.thinking, effort).toBe(effort);
    }
  });
});

// ── ac-defaults ────────────────────────────────────────────────────────────────

// The values of docs/model-catalog-record.md §4 as of the 2026-12-22 refresh (AA Intelligence
// Index v5.1); none of them is a Mistral 5 id.
const RECORDED_DEFAULTS = {
  codeReview: { model: "claude-opus-5-6", effort: "high" },
  adjustPlan: { model: "claude-opus-5-6", effort: "high" },
  decide: { model: "claude-opus-5-6", effort: "high" },
  verdicts: { model: "claude-sonnet-5-6", effort: "medium" },
  compliance: { model: "claude-sonnet-5-6", effort: "medium" },
  authoring: { model: "claude-opus-5-6", effort: "high" },
  extractModel: "claude-haiku-5-5",
  phaseAssignment: { model: "claude-sonnet-5-6", effort: "medium" },
} as const;

describe("built-in job defaults are unchanged (ac-defaults)", () => {
  const code = resolveCodeReviewConfig(undefined);
  const compliance = resolveComplianceReviewConfig(undefined);
  const actual = {
    codeReview: { model: code.model, effort: code.effort },
    adjustPlan: { model: DEFAULT_MODEL, effort: DEFAULT_EFFORT },
    decide: { model: DEFAULT_DECIDE_MODEL, effort: DEFAULT_DECIDE_EFFORT },
    verdicts: { model: DEFAULT_VERDICTS_MODEL, effort: DEFAULT_VERDICTS_EFFORT },
    compliance: { model: compliance.model, effort: compliance.effort },
    authoring: { model: DEFAULT_AUTHORING_MODEL, effort: DEFAULT_AUTHORING_EFFORT },
    extractModel: DEFAULT_EXTRACT_MODEL,
    phaseAssignment: PHASE_MODEL_POLICY.defaultAssignment,
  };

  it("every default names the model and effort §4 recorded", () => {
    expect(actual).toEqual(RECORDED_DEFAULTS);
  });

  it("no default names a Mistral 5 id", () => {
    const named = JSON.stringify(actual);
    expect(named).not.toContain(FLASH);
    expect(named).not.toContain(NANO);
  });
});

// ── ac-family-recorded, file side ──────────────────────────────────────────────

describe("a phase's model-resolution.json records the Mistral 5 families (ac-family-recorded)", () => {
  const cases = [
    { model: FLASH, requested: "mistral-flash", selected: "mistral-flash" },
    { model: NANO, requested: "mistral-nano", selected: "mistral-nano" },
    { model: SONNET, requested: "claude-sonnet", selected: "mistral-flash" },
  ] as const;

  it.each(cases)("$model @ high", async ({ model, requested, selected }) => {
    const resolution = resolvedModel(
      { model, effort: "high" },
      DEFAULT_MODEL_ROUTING,
      vibeOn,
      unfilteredRouting("catalog-preflight"),
    );
    const { impl, layer } = makeFakeFileSystem();
    const folder = "/state/runs/r/phases/phase-01";
    await Effect.runPromise(writeModelResolution(folder, resolution).pipe(Effect.provide(layer)));

    const path = `${folder}/model-resolution.json`;
    const parsed: unknown = JSON.parse(impl.getFile(path) ?? "null");
    expect(parsed).toMatchObject({ $schema: currentSchemaUrl("model-resolution") });

    const read = readModelResolutionFile(path, parsed);
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    expect(read.success.shape).toBe("current");
    expect(read.success.value.requested.family).toBe(requested);
    expect(read.success.value.selected.family).toBe(selected);
  });
});
