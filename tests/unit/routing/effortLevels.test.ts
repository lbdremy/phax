import { describe, expect, it } from "vitest";
import { DEFAULT_PROVIDER_CONFIG } from "../../../src/domain/routing/defaults.js";
import { effortsFor, entryFor } from "../../../src/domain/routing/catalog.js";
import type { ThinkingLevel } from "../../../src/domain/routing/types.js";

// Efforts are declared per catalog entry (per version), not per family. This
// suite pins the default catalog's per-entry effort sets so a regression in
// DEFAULT_PROVIDER_CONFIG surfaces here.

describe("per-entry efforts in DEFAULT_PROVIDER_CONFIG", () => {
  it("claude-haiku-5-5 supports low|medium|high|xhigh|max|ultracode", () => {
    const expected: readonly ThinkingLevel[] = [
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
      "ultracode",
    ];
    expect(effortsFor("claude-haiku-5-5", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it("claude-haiku-4-5-20251001 supports only none", () => {
    const expected: readonly ThinkingLevel[] = ["none"];
    expect(effortsFor("claude-haiku-4-5-20251001", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it("claude-sonnet-4-6 supports low|medium|high|max", () => {
    const expected: readonly ThinkingLevel[] = ["low", "medium", "high", "max"];
    expect(effortsFor("claude-sonnet-4-6", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it("claude-opus-4-8 supports low|medium|high|xhigh|max|ultracode", () => {
    const expected: readonly ThinkingLevel[] = [
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
      "ultracode",
    ];
    expect(effortsFor("claude-opus-4-8", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it("gpt-5.5 supports low|medium|high|xhigh", () => {
    const expected: readonly ThinkingLevel[] = ["low", "medium", "high", "xhigh"];
    expect(effortsFor("gpt-5.5", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it.each(["claude-opus-5-6", "claude-sonnet-5-6"])(
    "%s supports low|medium|high|xhigh|max|ultracode",
    (id) => {
      const expected: readonly ThinkingLevel[] = [
        "low",
        "medium",
        "high",
        "xhigh",
        "max",
        "ultracode",
      ];
      expect(effortsFor(id, DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
    },
  );

  it("claude-opus-5-5 supports low|medium|high|xhigh|max|ultracode", () => {
    const expected: readonly ThinkingLevel[] = [
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
      "ultracode",
    ];
    expect(effortsFor("claude-opus-5-5", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it("claude-opus-5 supports low|medium|high|xhigh|max|ultracode", () => {
    const expected: readonly ThinkingLevel[] = [
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
      "ultracode",
    ];
    expect(effortsFor("claude-opus-5", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it("claude-fable-5-1 supports low|medium|high|xhigh|max|ultracode", () => {
    const expected: readonly ThinkingLevel[] = [
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
      "ultracode",
    ];
    expect(effortsFor("claude-fable-5-1", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it("claude-fable-5 supports low|medium|high|xhigh|max|ultracode", () => {
    const expected: readonly ThinkingLevel[] = [
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
      "ultracode",
    ];
    expect(effortsFor("claude-fable-5", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it("claude-sonnet-5 supports low|medium|high|xhigh|max|ultracode", () => {
    const expected: readonly ThinkingLevel[] = [
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
      "ultracode",
    ];
    expect(effortsFor("claude-sonnet-5", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it("claude-sonnet-5-5 supports low|medium|high|xhigh|max|ultracode", () => {
    const expected: readonly ThinkingLevel[] = [
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
      "ultracode",
    ];
    expect(effortsFor("claude-sonnet-5-5", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it("gpt-6.3-astra supports low|medium|high|xhigh|max|ultra", () => {
    const expected = ["low", "medium", "high", "xhigh", "max", "ultra"];
    expect(effortsFor("gpt-6.3-astra", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it("gpt-6-astra supports low|medium|high|xhigh|max|ultra", () => {
    const expected: readonly ThinkingLevel[] = ["low", "medium", "high", "xhigh", "max", "ultra"];
    expect(effortsFor("gpt-6-astra", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it("gpt-6-sol supports low|medium|high|xhigh|max|ultra", () => {
    const expected: readonly ThinkingLevel[] = ["low", "medium", "high", "xhigh", "max", "ultra"];
    expect(effortsFor("gpt-6-sol", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it("gpt-6-luna supports low|medium|high|xhigh|max (no ultra)", () => {
    const expected: readonly ThinkingLevel[] = ["low", "medium", "high", "xhigh", "max"];
    expect(effortsFor("gpt-6-luna", DEFAULT_PROVIDER_CONFIG)).toEqual(expected);
  });

  it("claude-sonnet-4-6 still lacks xhigh and ultracode", () => {
    const efforts = effortsFor("claude-sonnet-4-6", DEFAULT_PROVIDER_CONFIG);
    expect(efforts).not.toContain("xhigh");
    expect(efforts).not.toContain("ultracode");
  });

  it("mistral-medium-3.5 advertises off and high", () => {
    expect(effortsFor("mistral-medium-3.5", DEFAULT_PROVIDER_CONFIG)).toEqual(["off", "high"]);
  });

  it("the retired phax alias ids are not in the catalog", () => {
    for (const level of ["off", "low", "medium", "high", "max"]) {
      expect(entryFor(`phax-mistral-medium-3.5-${level}`, DEFAULT_PROVIDER_CONFIG)).toBeUndefined();
    }
  });

  it("every current catalog entry is marked status active", () => {
    const ids = [
      "claude-haiku-5-5",
      "claude-haiku-4-5-20251001",
      "claude-sonnet-4-6",
      "claude-opus-4-8",
      "claude-opus-5",
      "claude-opus-5-5",
      "claude-opus-5-6",
      "claude-sonnet-5-6",
      "claude-fable-5",
      "claude-fable-5-1",
      "claude-fable-5-2",
      "claude-sonnet-5",
      "claude-sonnet-5-5",
      "gpt-6.3-astra",
      "gpt-6.2-sol",
      "gpt-6.2-astra",
      "gpt-6.1-sol",
      "gpt-6.1-terra",
      "gpt-6-astra",
      "gpt-6-sol",
      "gpt-6-luna",
    ];
    for (const id of ids) {
      const loc = entryFor(id, DEFAULT_PROVIDER_CONFIG);
      expect(loc?.entry.status, id).toBe("active");
    }
  });

  it("gpt-5.5 and mistral-medium-3.5 are deprecated, mistral-large-4-0 is by-name", () => {
    expect(entryFor("gpt-5.5", DEFAULT_PROVIDER_CONFIG)?.entry.status).toBe("deprecated");
    expect(entryFor("mistral-medium-3.5", DEFAULT_PROVIDER_CONFIG)?.entry.status).toBe(
      "deprecated",
    );
    expect(entryFor("mistral-large-4-0", DEFAULT_PROVIDER_CONFIG)?.entry.status).toBe("by-name");
  });

  it("the GPT-5.6 variants are kept, marked deprecated, with their efforts intact", () => {
    const deprecated = [
      { id: "gpt-5.6-sol", efforts: ["low", "medium", "high", "xhigh", "max", "ultra"] },
      { id: "gpt-5.6-terra", efforts: ["low", "medium", "high", "xhigh", "max", "ultra"] },
      { id: "gpt-5.6-luna", efforts: ["low", "medium", "high", "xhigh", "max"] },
    ];
    for (const { id, efforts } of deprecated) {
      const loc = entryFor(id, DEFAULT_PROVIDER_CONFIG);
      expect(loc?.entry.status).toBe("deprecated");
      expect(loc?.entry.efforts).toEqual(efforts);
    }
  });
});
