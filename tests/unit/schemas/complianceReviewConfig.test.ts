import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  ComplianceReviewConfigSchema,
  resolveComplianceReviewConfig,
  getPhaxConfigJsonSchema,
  DEFAULT_COMPLIANCE_REVIEW_MODEL,
} from "../../../src/schemas/phaxConfig.js";
import { decodePhaxConfigFile } from "../../../src/schemas/phaxConfigFormat.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import { entryFor } from "../../../src/domain/routing/catalog.js";
import { DEFAULT_PROVIDER_CONFIG } from "../../../src/domain/routing/defaults.js";

const decodeComplianceReviewConfig = Schema.decodeUnknownResult(ComplianceReviewConfigSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

const minimalValidPhaxConfig = {
  $schema: currentSchemaUrl("phax-config"),
  name: "test",
  state: { root: ".phax" },
  beforeGate: [],
  gateProfiles: {
    full: {
      protectedPaths: [],
      beforeGate: [],
      steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
    },
  },
} as const;

describe("ComplianceReviewConfigSchema", () => {
  it("decodes a full compliance review config", () => {
    const result = decodeComplianceReviewConfig({
      enabled: true,
      model: "claude-opus-4-8",
      effort: "high",
    });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.enabled).toBe(true);
      expect(result.success.model).toBe("claude-opus-4-8");
      expect(result.success.effort).toBe("high");
    }
  });

  it("decodes a minimal compliance review config (only enabled)", () => {
    const result = decodeComplianceReviewConfig({ enabled: false });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.enabled).toBe(false);
      expect(result.success.model).toBeUndefined();
      expect(result.success.effort).toBeUndefined();
    }
  });

  it("rejects an invalid effort value", () => {
    const result = decodeComplianceReviewConfig({ enabled: true, effort: "xhigh" });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects unknown keys", () => {
    const result = decodeComplianceReviewConfig({ enabled: true, bogus: "value" });
    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("resolveComplianceReviewConfig", () => {
  it("pins DEFAULT_COMPLIANCE_REVIEW_MODEL to a catalog-present id", () => {
    expect(DEFAULT_COMPLIANCE_REVIEW_MODEL).toBe("claude-sonnet-5-5");
    expect(entryFor(DEFAULT_COMPLIANCE_REVIEW_MODEL, DEFAULT_PROVIDER_CONFIG)).toBeDefined();
  });

  it("returns disabled defaults when undefined", () => {
    const resolved = resolveComplianceReviewConfig(undefined);
    expect(resolved.enabled).toBe(false);
    expect(resolved.model).toBe(DEFAULT_COMPLIANCE_REVIEW_MODEL);
    expect(resolved.effort).toBe("medium");
  });

  it("applies defaults for missing optional fields", () => {
    const resolved = resolveComplianceReviewConfig({ enabled: true });
    expect(resolved.enabled).toBe(true);
    expect(resolved.model).toBe(DEFAULT_COMPLIANCE_REVIEW_MODEL);
    expect(resolved.effort).toBe("medium");
  });

  it("preserves all provided fields", () => {
    const resolved = resolveComplianceReviewConfig({
      enabled: true,
      model: "claude-opus-4-8",
      effort: "high",
    });
    expect(resolved.enabled).toBe(true);
    expect(resolved.model).toBe("claude-opus-4-8");
    expect(resolved.effort).toBe("high");
  });
});

describe("PhaxConfigSchema with review.compliance block", () => {
  it("decodes phax.json with review.compliance block", () => {
    const result = decodePhaxConfigFile({
      ...minimalValidPhaxConfig,
      review: { compliance: { enabled: true, model: "claude-opus-4-8" } },
    });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.review?.compliance?.enabled).toBe(true);
    }
  });

  it("decodes phax.json without review block", () => {
    const result = decodePhaxConfigFile(minimalValidPhaxConfig);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.review).toBeUndefined();
    }
  });

  it("rejects unknown key under review.compliance", () => {
    const result = decodePhaxConfigFile({
      ...minimalValidPhaxConfig,
      review: { compliance: { enabled: true, bogus: "value" } },
    });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects invalid effort under review.compliance", () => {
    const result = decodePhaxConfigFile({
      ...minimalValidPhaxConfig,
      review: { compliance: { enabled: true, effort: "xhigh" } },
    });
    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("getPhaxConfigJsonSchema with review.compliance", () => {
  it("includes review.compliance properties in the JSON schema", () => {
    const schema = getPhaxConfigJsonSchema() as Record<string, unknown>;
    const schemaStr = JSON.stringify(schema);
    expect(schemaStr).toContain("compliance");
  });
});
