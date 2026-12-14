import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { PlanAuditorConfigSchema } from "../../../src/schemas/phaxConfig.js";
import {
  decodePhaxConfigFile,
  decodePhaxUserOverlayFile,
} from "../../../src/schemas/phaxConfigFormat.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";

// A user overlay as phax reads it today: stamped, then the keys under test.
function decodePhaxUserOverlay(raw: Readonly<Record<string, unknown>>) {
  return decodePhaxUserOverlayFile({ $schema: currentSchemaUrl("phax-user-overlay"), ...raw });
}

const decodePlanAuditorConfig = Schema.decodeUnknownResult(PlanAuditorConfigSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

const minimalValidPhaxConfig = {
  $schema: currentSchemaUrl("phax-config"),
  name: "test",
  beforeGate: [],
  gateProfiles: {
    full: {
      protectedPaths: [],
      beforeGate: [],
      steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
    },
  },
} as const;

describe("PlanAuditorConfigSchema", () => {
  it("decodes a valid planAuditor block", () => {
    const result = decodePlanAuditorConfig({ command: "audit-plan" });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.command).toBe("audit-plan");
    }
  });

  it("rejects an empty command", () => {
    const result = decodePlanAuditorConfig({ command: "" });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an excess property inside the block", () => {
    const result = decodePlanAuditorConfig({ command: "audit-plan", extra: "value" });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects a planAuditor block without a command", () => {
    const result = decodePlanAuditorConfig({});
    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("PhaxConfigSchema planAuditor block", () => {
  it("decodes a config with a planAuditor block", () => {
    const result = decodePhaxConfigFile({
      ...minimalValidPhaxConfig,
      planAuditor: { command: "audit-plan" },
    });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.planAuditor?.command).toBe("audit-plan");
    }
  });

  it("resolves to undefined when the planAuditor block is absent", () => {
    const result = decodePhaxConfigFile(minimalValidPhaxConfig);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.planAuditor).toBeUndefined();
    }
  });

  it("rejects an empty command in the planAuditor block", () => {
    const result = decodePhaxConfigFile({
      ...minimalValidPhaxConfig,
      planAuditor: { command: "" },
    });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects a planAuditor block without a command", () => {
    const result = decodePhaxConfigFile({
      ...minimalValidPhaxConfig,
      planAuditor: {},
    });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an excess property inside the planAuditor block", () => {
    const result = decodePhaxConfigFile({
      ...minimalValidPhaxConfig,
      planAuditor: { command: "audit-plan", extra: "value" },
    });
    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("PhaxUserOverlaySchema planAuditor block", () => {
  it("decodes an overlay with a planAuditor block", () => {
    const result = decodePhaxUserOverlay({ planAuditor: { command: "audit-plan" } });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.planAuditor?.command).toBe("audit-plan");
    }
  });

  it("resolves to undefined when the planAuditor block is absent", () => {
    const result = decodePhaxUserOverlay({});
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.planAuditor).toBeUndefined();
    }
  });

  it("rejects an empty command in the overlay planAuditor block", () => {
    const result = decodePhaxUserOverlay({ planAuditor: { command: "" } });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an overlay planAuditor block without a command", () => {
    const result = decodePhaxUserOverlay({ planAuditor: {} });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an excess property inside the overlay planAuditor block", () => {
    const result = decodePhaxUserOverlay({
      planAuditor: { command: "audit-plan", extra: "value" },
    });
    expect(Result.isFailure(result)).toBe(true);
  });
});
