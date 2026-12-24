import { unfilteredRouting } from "../../../src/domain/routing/resolve.js";
import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { decodeRunId } from "../../../src/domain/branded.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import { resolvedModel, withProviderEnabled } from "../../helpers/resolution.js";
import { makeModelResolvedTelemetryEvent } from "../../../src/domain/telemetry/events.js";
import { projectEvent } from "../../../src/domain/telemetry/snapshot.js";
import { decodeSemanticTelemetryEvent } from "../../../src/schemas/telemetryEvents.js";

const runId = Result.getOrThrow(decodeRunId("test-run-001"));

const baseFields = {
  runId,
  requestedFamily: "claude-sonnet" as const,
  requestedEffort: "medium" as const,
  selectedProvider: "mistral-vibe" as const,
  selectedFamily: "mistral-medium" as const,
  selectedConcreteModel: "phax-mistral-medium-3.5-high",
  selectedThinking: "high" as const,
  relationship: "equivalent" as const,
  reason: "Provider priority selected mistral-vibe; translated via Claude hub.",
};

describe("makeModelResolvedTelemetryEvent", () => {
  it("sets type to agent.model.resolved", () => {
    const event = makeModelResolvedTelemetryEvent(baseFields);
    expect(event.type).toBe("agent.model.resolved");
  });

  it("produces a value the schema accepts", () => {
    const event = makeModelResolvedTelemetryEvent(baseFields);
    expect(Result.isSuccess(decodeSemanticTelemetryEvent(event))).toBe(true);
  });

  it("preserves optional operationId when provided", () => {
    const event = makeModelResolvedTelemetryEvent({ ...baseFields, operationId: "phase-01" });
    expect(event.operationId).toBe("phase-01");
    expect(Result.isSuccess(decodeSemanticTelemetryEvent(event))).toBe(true);
  });

  it("accepts event without optional selectedThinking", () => {
    const { selectedThinking: _t, ...fields } = baseFields;
    const event = makeModelResolvedTelemetryEvent(fields);
    expect(event.selectedThinking).toBeUndefined();
    expect(Result.isSuccess(decodeSemanticTelemetryEvent(event))).toBe(true);
  });

  it("schema rejects invalid relationship value", () => {
    const event = { ...makeModelResolvedTelemetryEvent(baseFields), relationship: "bad_value" };
    expect(Result.isFailure(decodeSemanticTelemetryEvent(event))).toBe(true);
  });

  it("schema rejects invalid provider id", () => {
    const event = {
      ...makeModelResolvedTelemetryEvent(baseFields),
      selectedProvider: "unknown-provider",
    };
    expect(Result.isFailure(decodeSemanticTelemetryEvent(event))).toBe(true);
  });

  it("schema accepts the new upgrade relation", () => {
    const event = makeModelResolvedTelemetryEvent({ ...baseFields, relationship: "upgrade" });
    expect(Result.isSuccess(decodeSemanticTelemetryEvent(event))).toBe(true);
  });
});

describe("projectEvent for agent.model.resolved", () => {
  it("drops runId", () => {
    const entry = projectEvent(makeModelResolvedTelemetryEvent(baseFields));
    expect("runId" in entry).toBe(false);
  });

  it("preserves all semantic payload fields", () => {
    const entry = projectEvent(makeModelResolvedTelemetryEvent(baseFields));
    expect(entry).toMatchObject({
      type: "agent.model.resolved",
      requestedFamily: "claude-sonnet",
      requestedEffort: "medium",
      selectedProvider: "mistral-vibe",
      selectedFamily: "mistral-medium",
      selectedConcreteModel: "phax-mistral-medium-3.5-high",
      selectedThinking: "high",
      relationship: "equivalent",
    });
  });

  it("no longer projects the removed normalizedTier field", () => {
    const entry = projectEvent(makeModelResolvedTelemetryEvent(baseFields));
    expect("normalizedTier" in entry).toBe(false);
  });

  it("omits selectedThinking when absent", () => {
    const { selectedThinking: _t, ...fields } = baseFields;
    const entry = projectEvent(makeModelResolvedTelemetryEvent(fields));
    expect("selectedThinking" in entry).toBe(false);
  });

  it("preserves operationId when present", () => {
    const entry = projectEvent(
      makeModelResolvedTelemetryEvent({ ...baseFields, operationId: "phase-01" }),
    );
    expect(entry.operationId).toBe("phase-01");
  });
});

describe("agent.model.resolved for Mistral 5 (ac-family-recorded)", () => {
  const vibeOn = withProviderEnabled(DEFAULT_PROVIDER_CONFIG, "mistral-vibe", true);

  it.each([
    { model: "mistral-5-0-flash", family: "mistral-flash" },
    { model: "mistral-5-0-nano", family: "mistral-nano" },
  ] as const)("names $family as requested and selected for $model", ({ model, family }) => {
    const resolution = resolvedModel(
      { model, effort: "high" },
      DEFAULT_MODEL_ROUTING,
      vibeOn,
      unfilteredRouting("catalog-preflight"),
    );
    // The fields executePlan records for a phase's resolution.
    const event = makeModelResolvedTelemetryEvent({
      runId,
      operationId: "phase-01",
      requestedFamily: resolution.requested.family,
      requestedEffort: resolution.requested.effort,
      selectedProvider: resolution.selected.provider,
      selectedFamily: resolution.selected.family,
      selectedConcreteModel: resolution.selected.concreteModel,
      ...(resolution.selected.thinking !== undefined
        ? { selectedThinking: resolution.selected.thinking }
        : {}),
      relationship: resolution.relationship,
      reason: resolution.reason,
    });
    expect(Result.isSuccess(decodeSemanticTelemetryEvent(event))).toBe(true);
    expect(projectEvent(event)).toMatchObject({
      requestedFamily: family,
      selectedFamily: family,
      selectedConcreteModel: model,
    });
  });
});
