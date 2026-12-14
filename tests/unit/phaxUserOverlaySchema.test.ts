import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { getPhaxUserOverlayJsonSchema } from "../../src/schemas/phaxConfig.js";
import { decodePhaxUserOverlayFile } from "../../src/schemas/phaxConfigFormat.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";

const STAMP = currentSchemaUrl("phax-user-overlay");

// An overlay as phax reads it today: stamped, then the keys under test.
function decodeStamped(keys: Readonly<Record<string, unknown>>) {
  return decodePhaxUserOverlayFile({ $schema: STAMP, ...keys });
}

describe("decodePhaxUserOverlayFile", () => {
  it("accepts an overlay holding only its $schema", () => {
    const result = decodeStamped({});
    expect(result).toEqual(Result.succeed({ $schema: STAMP }));
  });

  it("accepts only state.root", () => {
    const result = decodeStamped({ state: { root: "~/.mystate" } });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.state?.root).toBe("~/.mystate");
    }
  });

  it("accepts only security.profile", () => {
    const result = decodeStamped({ security: { profile: "unsafe" } });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.security?.profile).toBe("unsafe");
    }
  });

  it("accepts a partial agent block", () => {
    const result = decodeStamped({ agent: { maxFixAttempts: 3 } });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.agent?.maxFixAttempts).toBe(3);
    }
  });

  it("accepts agent.extractPlan with model and effort", () => {
    const result = decodeStamped({
      agent: { extractPlan: { model: "claude-sonnet-4-6", effort: "high" } },
    });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.agent?.extractPlan?.model).toBe("claude-sonnet-4-6");
      expect(result.success.agent?.extractPlan?.effort).toBe("high");
    }
  });

  it("accepts an authoring block with spec and plan model/effort", () => {
    const result = decodeStamped({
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
    expect(Result.isFailure(decodeStamped({ beforeGate: [] }))).toBe(true);
  });

  it("accepts gateProfiles", () => {
    const result = decodeStamped({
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
    const result = decodeStamped({
      state: { root: "~/.mystate" },
      agent: { maxFixAttempts: 2, extractPlan: { effort: "medium" } },
      security: { profile: "secure", filesystem: { allowWrite: ["dist/"] } },
      fileReconciliation: { mode: "warn" },
    });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("rejects an overlay without $schema: that is the 0.47 shape, read only by its frozen module", () => {
    expect(Result.isFailure(decodePhaxUserOverlayFile({}))).toBe(true);
  });

  it("rejects an overlay carrying version beside its stamp", () => {
    const result = decodeStamped({ version: 1 });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an overlay carrying name", () => {
    const result = decodeStamped({ name: "garden" });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an overlay whose $schema names a local file", () => {
    const result = decodePhaxUserOverlayFile({ $schema: "./phax.schema.json" });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an overlay with an unknown excess property", () => {
    const result = decodeStamped({ unknownField: "value" });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an invalid agent.maxFixAttempts value (out of range)", () => {
    const result = decodeStamped({ agent: { maxFixAttempts: 0 } });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an invalid security profile value", () => {
    const result = decodeStamped({ security: { profile: "super-safe" } });
    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("getPhaxUserOverlayJsonSchema", () => {
  it("returns a JSON-serializable object", () => {
    const schema = getPhaxUserOverlayJsonSchema();
    expect(() => JSON.stringify(schema)).not.toThrow();
  });

  it("includes $schema in properties, and neither version nor name", () => {
    const schema = getPhaxUserOverlayJsonSchema() as Record<string, unknown>;
    const properties = schema["properties"] as Record<string, unknown>;
    expect(properties["version"]).toBeUndefined();
    expect(properties["name"]).toBeUndefined();
    expect(properties["$schema"]).toBeDefined();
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

  it("requires $schema alone at the top level", () => {
    const schema = getPhaxUserOverlayJsonSchema() as Record<string, unknown>;
    expect(schema["required"]).toEqual(["$schema"]);
  });
});
