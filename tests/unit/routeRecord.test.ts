import { unfilteredRouting } from "../../src/domain/routing/resolve.js";
// The routing record the authoring, revision and review manifests carry: what was asked for,
// the route (direct, or through a Claude anchor with each step's relationship), what was
// selected, and the composed relationship. It is read from the resolution the session ran on,
// never guessed.
import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import type { RoutingResolution } from "../../src/domain/routing/types.js";
import {
  RoutingRecordSchema,
  routingRecordOf,
  type RoutingRecord,
} from "../../src/schemas/routeRecord.js";
import { resolvedModel, withProviderEnabled } from "../helpers/resolution.js";

const decode = Schema.decodeUnknownResult(RoutingRecordSchema, { onExcessProperty: "error" });

const DIRECT: RoutingRecord = {
  requested: { model: "claude-opus-5-5", effort: "high" },
  route: { kind: "direct" },
  selected: { provider: "claude-code", model: "claude-opus-5-5", effort: "high" },
  relationship: "exact",
};

const ANCHOR: RoutingRecord = {
  requested: { model: "mistral-large-4-0", effort: "high" },
  route: {
    kind: "anchor",
    anchor: { model: "claude-haiku-5-5", effort: "high" },
    toAnchor: "upgrade",
    fromAnchor: "exact",
  },
  selected: { provider: "claude-code", model: "claude-haiku-5-5", effort: "high" },
  relationship: "upgrade",
};

describe("RoutingRecordSchema", () => {
  it.each([
    ["a direct route", DIRECT],
    ["an anchor route", ANCHOR],
  ])("reads %s as written", (_label, record) => {
    const decoded = decode(JSON.parse(JSON.stringify(record)));
    expect(Result.isSuccess(decoded) && decoded.success).toEqual(record);
  });

  it.each([
    ["no route", { ...DIRECT, route: undefined }],
    ["no selection", { ...DIRECT, selected: undefined }],
    ["an empty requested model", { ...DIRECT, requested: { model: "", effort: "high" } }],
    ["an empty requested effort", { ...DIRECT, requested: { model: "m", effort: "" } }],
    ["a relationship outside the relations", { ...DIRECT, relationship: "sideways" }],
    ["a route kind outside the two", { ...DIRECT, route: { kind: "guessed" } }],
    [
      "an anchor route without its anchor",
      { ...ANCHOR, route: { kind: "anchor", toAnchor: "upgrade", fromAnchor: "exact" } },
    ],
    [
      "an anchor route without a step's relationship",
      {
        ...ANCHOR,
        route: { kind: "anchor", anchor: { model: "claude-haiku-5-5", effort: "high" } },
      },
    ],
    ["a direct route that names an anchor", { ...DIRECT, route: ANCHOR.route, extra: 1 }],
    [
      "a selected provider outside the three",
      { ...DIRECT, selected: { provider: "some-cli", model: "m", effort: "high" } },
    ],
  ])("refuses %s", (_label, input) => {
    expect(Result.isFailure(decode(input))).toBe(true);
  });
});

describe("routingRecordOf", () => {
  it("keeps what was asked for, the route, the selection and the relationship, and nothing else", () => {
    const resolution: RoutingResolution = {
      requested: { model: "claude-sonnet-5-5", family: "claude-sonnet", effort: "medium" },
      selected: {
        provider: "codex-cli",
        family: "openai-gpt",
        concreteModel: "gpt-6-sol",
        thinking: "high",
      },
      relationship: "equivalent",
      route: { kind: "direct" },
      reason: "hub → spoke",
      skippedForSecurity: [{ provider: "mistral-vibe", reason: "blocked" }],
    };
    expect(routingRecordOf(resolution)).toEqual({
      requested: { model: "claude-sonnet-5-5", effort: "medium" },
      route: { kind: "direct" },
      selected: { provider: "codex-cli", model: "gpt-6-sol", effort: "high" },
      relationship: "equivalent",
    });
  });

  it("records the requested effort as the selected one when the selection names no level", () => {
    const resolution: RoutingResolution = {
      requested: { model: "claude-opus-5-5", family: "claude-opus", effort: "max" },
      selected: {
        provider: "claude-code",
        family: "claude-opus",
        concreteModel: "claude-opus-5-5",
      },
      relationship: "exact",
      route: { kind: "direct" },
      reason: "exact match",
    };
    expect(routingRecordOf(resolution).selected).toEqual({
      provider: "claude-code",
      model: "claude-opus-5-5",
      effort: "max",
    });
  });

  it("records Large 4 on Claude alone as the substitution through its anchor, upgrade from the spoke's side", () => {
    const claudeOnly = withProviderEnabled(
      withProviderEnabled(DEFAULT_PROVIDER_CONFIG, "mistral-vibe", false),
      "codex-cli",
      false,
    );
    const record = routingRecordOf(
      resolvedModel(
        { model: "mistral-large-4-0", effort: "high" },
        DEFAULT_MODEL_ROUTING,
        claudeOnly,
        unfilteredRouting("catalog-preflight"),
      ),
    );
    expect(record).toEqual(ANCHOR);
    expect(Result.isSuccess(decode(record))).toBe(true);
  });

  it("records Large 4 run natively, its own provider enabled, as direct", () => {
    const record = routingRecordOf(
      resolvedModel(
        { model: "mistral-large-4-0", effort: "high" },
        DEFAULT_MODEL_ROUTING,
        withProviderEnabled(DEFAULT_PROVIDER_CONFIG, "mistral-vibe", true),
        unfilteredRouting("catalog-preflight"),
      ),
    );
    expect(record.route).toEqual({ kind: "direct" });
    expect(record.requested).toEqual({ model: "mistral-large-4-0", effort: "high" });
    expect(record.selected.provider).toBe("mistral-vibe");
  });
});
