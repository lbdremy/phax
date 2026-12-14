import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { getPhaxUserOverlayJsonSchema } from "../../src/schemas/phaxConfig.js";
import { decodePhaxUserOverlay } from "../../src/schemas/phaxConfigFormat.js";

describe("decodePhaxUserOverlay", () => {
  it("accepts an empty object", () => {
    const result = decodePhaxUserOverlay({});
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("accepts only state.root", () => {
    const result = decodePhaxUserOverlay({ state: { root: "~/.mystate" } });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.state?.root).toBe("~/.mystate");
    }
  });

  it("accepts only security.profile", () => {
    const result = decodePhaxUserOverlay({ security: { profile: "unsafe" } });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.security?.profile).toBe("unsafe");
    }
  });

  it("accepts a partial agent block", () => {
    const result = decodePhaxUserOverlay({ agent: { maxFixAttempts: 3 } });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.agent?.maxFixAttempts).toBe(3);
    }
  });

  it("accepts agent.extractPlan with model and effort", () => {
    const result = decodePhaxUserOverlay({
      agent: { extractPlan: { model: "claude-sonnet-4-6", effort: "high" } },
    });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.agent?.extractPlan?.model).toBe("claude-sonnet-4-6");
      expect(result.success.agent?.extractPlan?.effort).toBe("high");
    }
  });

  it("accepts an authoring block with spec and plan model/effort", () => {
    const result = decodePhaxUserOverlay({
      authoring: {
        spec: { model: "claude-sonnet-5", effort: "high" },
        plan: { effort: "medium" },
      },
    });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.authoring?.spec?.model).toBe("claude-sonnet-5");
      expect(result.success.authoring?.spec?.effort).toBe("high");
      expect(result.success.authoring?.plan?.effort).toBe("medium");
    }
  });

  it("refuses a top-level beforeGate: it is phax.json's alone", () => {
    expect(Result.isFailure(decodePhaxUserOverlay({ beforeGate: [] }))).toBe(true);
  });

  it("accepts gateProfiles", () => {
    const result = decodePhaxUserOverlay({
      gateProfiles: {
        fast: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "pnpm test:unit", surface: "local", firing: "every-phase" }],
        },
      },
    });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("accepts a full overlay with multiple fields", () => {
    const result = decodePhaxUserOverlay({
      state: { root: "~/.mystate" },
      agent: { maxFixAttempts: 2, extractPlan: { effort: "medium" } },
      security: { profile: "secure", filesystem: { allowWrite: ["dist/"] } },
      fileReconciliation: { mode: "warn" },
    });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("rejects an overlay carrying version", () => {
    const result = decodePhaxUserOverlay({ version: 1 });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an overlay carrying name", () => {
    const result = decodePhaxUserOverlay({ name: "myproject" });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an overlay carrying $schema", () => {
    const result = decodePhaxUserOverlay({ $schema: "./phax.schema.json" });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an overlay with an unknown excess property", () => {
    const result = decodePhaxUserOverlay({ unknownField: "value" });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an invalid agent.maxFixAttempts value (out of range)", () => {
    const result = decodePhaxUserOverlay({ agent: { maxFixAttempts: 0 } });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an invalid security profile value", () => {
    const result = decodePhaxUserOverlay({ security: { profile: "super-safe" } });
    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("getPhaxUserOverlayJsonSchema", () => {
  it("returns a JSON-serializable object", () => {
    const schema = getPhaxUserOverlayJsonSchema();
    expect(() => JSON.stringify(schema)).not.toThrow();
  });

  it("does not include version, name, or $schema in properties", () => {
    const schema = getPhaxUserOverlayJsonSchema() as Record<string, unknown>;
    const properties = schema["properties"] as Record<string, unknown>;
    expect(properties["version"]).toBeUndefined();
    expect(properties["name"]).toBeUndefined();
    expect(properties["$schema"]).toBeUndefined();
  });

  it("includes overridable fields in properties", () => {
    const schema = getPhaxUserOverlayJsonSchema() as Record<string, unknown>;
    const properties = schema["properties"] as Record<string, unknown>;
    expect(properties["state"]).toBeDefined();
    expect(properties["agent"]).toBeDefined();
    expect(properties["security"]).toBeDefined();
    expect(properties["gateProfiles"]).toBeDefined();
  });

  it("lists planAuditor.command as present, not required, with a description naming findings", () => {
    const schema = getPhaxUserOverlayJsonSchema() as Record<string, unknown>;
    const properties = schema["properties"] as Record<string, unknown>;
    const planAuditor = properties["planAuditor"] as Record<string, unknown>;
    expect(planAuditor).toBeDefined();
    const required = (schema["required"] as string[] | undefined) ?? [];
    expect(required).not.toContain("planAuditor");
    const planAuditorDefs = planAuditor["properties"] as Record<string, unknown> | undefined;
    const command = (planAuditorDefs?.["command"] ?? planAuditor) as Record<string, unknown>;
    const planAuditorRequired = (planAuditor["required"] as string[] | undefined) ?? [];
    expect(planAuditorRequired).toContain("command");
    const desc = command["description"] as string | undefined;
    expect(typeof desc).toBe("string");
    expect(desc).toContain("findings");
  });

  it("has no required fields at the top level", () => {
    const schema = getPhaxUserOverlayJsonSchema() as Record<string, unknown>;
    const required = schema["required"] as string[] | undefined;
    expect(!required || required.length === 0).toBe(true);
  });
});
