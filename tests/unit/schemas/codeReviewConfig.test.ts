import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { resolveCodeReviewConfig } from "../../../src/schemas/phaxConfig.js";
import {
  decodePhaxConfigFile,
  decodePhaxUserOverlayFile,
} from "../../../src/schemas/phaxConfigFormat.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";

// A user overlay as phax reads it today: stamped, then the keys under test.
function decodePhaxUserOverlay(raw: Readonly<Record<string, unknown>>) {
  return decodePhaxUserOverlayFile({ $schema: currentSchemaUrl("phax-user-overlay"), ...raw });
}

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

describe("review.code.enabled", () => {
  it("is false when absent, when review.code holds only model and effort, and without review.code", () => {
    expect(resolveCodeReviewConfig(undefined).enabled).toBe(false);
    expect(resolveCodeReviewConfig({}).enabled).toBe(false);
    expect(resolveCodeReviewConfig({ model: "claude-sonnet-5-5", effort: "medium" }).enabled).toBe(
      false,
    );
  });

  it.each([true, false])("resolves %s as given, keeping the model and effort", (enabled) => {
    expect(
      resolveCodeReviewConfig({ enabled, model: "claude-sonnet-5-5", effort: "medium" }),
    ).toEqual({ enabled, model: "claude-sonnet-5-5", effort: "medium" });
  });

  it("decodes in phax.json", () => {
    const result = decodePhaxConfigFile({
      ...minimalValidPhaxConfig,
      review: { code: { enabled: true } },
    });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) expect(result.success.review?.code?.enabled).toBe(true);
  });

  it.each(["true", 1, null])("refuses %j in phax.json", (value) => {
    const result = decodePhaxConfigFile({
      ...minimalValidPhaxConfig,
      review: { code: { enabled: value } },
    });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("decodes in the user overlay", () => {
    const result = decodePhaxUserOverlay({ review: { code: { enabled: true } } });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) expect(result.success.review?.code?.enabled).toBe(true);
  });

  it.each(["true", 1, null])("refuses %j in the user overlay", (value) => {
    const result = decodePhaxUserOverlay({ review: { code: { enabled: value } } });
    expect(Result.isFailure(result)).toBe(true);
  });
});
