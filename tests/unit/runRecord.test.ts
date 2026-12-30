import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  decodeRunRecordManifestFile,
  encodeRunRecordManifest,
  TokenUsageSchema,
  UNAVAILABLE_TOKEN_USAGE,
} from "../../src/schemas/runRecord.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";

const decodeTokenUsage = Schema.decodeUnknownResult(TokenUsageSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

const baseManifest = {
  $schema: currentSchemaUrl("phase-record-manifest"),
  runId: "entire-checkpoint-spike-1786807559589",
  phaseId: "phase-01",
  shape: "skeleton" as const,
  model: "claude-sonnet-5",
  effort: "high",
  provider: "claude-code" as const,
  userConfig: "loaded" as const,
  gateProfile: "standard",
  finish: { id: null },
  outcome: "committed" as const,
  usage: UNAVAILABLE_TOKEN_USAGE,
  verifiedSurfaces: [] as const,
  acceptance: null,
  mode: "headless" as const,
  stop: null,
};

describe("TokenUsageSchema", () => {
  it("decodes the unavailable variant", () => {
    expect(Result.isSuccess(decodeTokenUsage({ available: false }))).toBe(true);
  });

  it("decodes an available Claude usage", () => {
    const result = decodeTokenUsage({
      available: true,
      usage: {
        provider: "claude-code",
        inputTokens: 41203,
        cacheCreationInputTokens: 0,
        cacheReadInputTokens: 512,
        outputTokens: 8117,
        totalCostUsd: 0.42,
      },
    });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("decodes an available codex usage", () => {
    const result = decodeTokenUsage({
      available: true,
      usage: {
        provider: "codex-cli",
        inputTokens: 31299,
        cachedInputTokens: 2432,
        outputTokens: 5,
        reasoningOutputTokens: 0,
      },
    });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("decodes an available vibe usage", () => {
    const result = decodeTokenUsage({
      available: true,
      usage: {
        provider: "mistral-vibe",
        inputTokens: 1000,
        cachedInputTokens: 300,
        outputTokens: 200,
        costUsd: 0.05,
      },
    });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("rejects a vibe usage that still carries the session cost and tool-call counts", () => {
    const result = decodeTokenUsage({
      available: true,
      usage: {
        provider: "mistral-vibe",
        inputTokens: 1000,
        outputTokens: 200,
        sessionCostUsd: 0.05,
        toolCallsAgreed: 3,
        toolCallsRejected: 0,
        toolCallsFailed: 0,
        toolCallsSucceeded: 3,
      },
    });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an available usage reported as a bare number (never zero-as-unavailable)", () => {
    // A record must never encode "usage: 0" for an unavailable value — the
    // shape forces either the unavailable variant or a full provider object.
    expect(Result.isFailure(decodeTokenUsage(0))).toBe(true);
    expect(Result.isFailure(decodeTokenUsage({ available: true, usage: 0 }))).toBe(true);
  });

  it("rejects a struct mixing available: true with no usage payload", () => {
    expect(Result.isFailure(decodeTokenUsage({ available: true }))).toBe(true);
  });
});

describe("RunRecordManifestSchema", () => {
  it("decodes a minimal skeleton manifest with unavailable usage", () => {
    const result = decodeRunRecordManifestFile(baseManifest);
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("decodes a full manifest with a source sha and available usage", () => {
    const result = decodeRunRecordManifestFile({
      ...baseManifest,
      shape: "full",
      sourceSha: "a726aff",
      usage: {
        available: true,
        usage: {
          provider: "claude-code",
          inputTokens: 41203,
          cacheCreationInputTokens: 0,
          cacheReadInputTokens: 0,
          outputTokens: 8117,
          totalCostUsd: 0.12,
        },
      },
    });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("decodes a manifest for a phase that never committed (no sourceSha)", () => {
    const result = decodeRunRecordManifestFile({ ...baseManifest, outcome: "failed" });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.sourceSha).toBeUndefined();
    }
  });

  it("rejects an unknown outcome", () => {
    const result = decodeRunRecordManifestFile({ ...baseManifest, outcome: "bogus" });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an unknown shape", () => {
    const result = decodeRunRecordManifestFile({ ...baseManifest, shape: "partial" });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects unknown top-level keys", () => {
    const result = decodeRunRecordManifestFile({ ...baseManifest, bogus: "value" });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects a surface outside the closed enum", () => {
    const result = decodeRunRecordManifestFile({ ...baseManifest, verifiedSurfaces: ["bogus"] });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("decodes a manifest naming verified surfaces", () => {
    const result = decodeRunRecordManifestFile({
      ...baseManifest,
      verifiedSurfaces: ["local", "product"],
    });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("decodes the acceptance surface among the verified surfaces, and refuses oracle", () => {
    const result = decodeRunRecordManifestFile({
      ...baseManifest,
      verifiedSurfaces: ["acceptance", "local"],
    });
    expect(Result.isSuccess(result)).toBe(true);
    const old = decodeRunRecordManifestFile({ ...baseManifest, verifiedSurfaces: ["oracle"] });
    expect(Result.isFailure(old)).toBe(true);
  });

  it("requires the acceptance role, null or one of the two variants", () => {
    const { acceptance: _acceptance, ...withoutRole } = baseManifest;
    expect(Result.isFailure(decodeRunRecordManifestFile(withoutRole))).toBe(true);
    for (const acceptance of [
      null,
      { role: "acceptance", passedBy: "phase-04" },
      { role: "passing", acceptancePhase: "phase-02" },
    ]) {
      expect(Result.isSuccess(decodeRunRecordManifestFile({ ...baseManifest, acceptance }))).toBe(
        true,
      );
    }
  });

  it("refuses an acceptance role with a missing, extra or mismatched key, or an oracle one", () => {
    for (const acceptance of [
      { role: "acceptance" },
      { role: "acceptance", passedBy: "phase-04", acceptancePhase: "phase-02" },
      { role: "acceptance", acceptancePhase: "phase-02" },
      { role: "passing", passedBy: "phase-04" },
      { role: "acceptance", passedBy: "04" },
      { role: "other", passedBy: "phase-04" },
      { role: "oracle", dischargedBy: "phase-04" },
      { role: "discharging", oraclePhase: "phase-02" },
    ]) {
      expect(Result.isFailure(decodeRunRecordManifestFile({ ...baseManifest, acceptance }))).toBe(
        true,
      );
    }
  });

  it("requires userConfig, refusing a manifest without it by naming the field", () => {
    const { userConfig: _userConfig, ...withoutUserConfig } = baseManifest;
    const result = decodeRunRecordManifestFile(withoutUserConfig);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) expect(String(result.failure)).toContain("userConfig");
  });

  it.each(["excluded", "loaded"] as const)("decodes userConfig %s as recorded", (userConfig) => {
    const result = decodeRunRecordManifestFile({ ...baseManifest, userConfig });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) expect(result.success.userConfig).toBe(userConfig);
  });

  it.each(["included", "", null, true, "Loaded"])("refuses the unknown userConfig %j", (value) => {
    expect(
      Result.isFailure(decodeRunRecordManifestFile({ ...baseManifest, userConfig: value })),
    ).toBe(true);
  });

  it("writes userConfig right after provider", () => {
    const keys = Object.keys(encodeRunRecordManifest(baseManifest));
    expect(keys[keys.indexOf("provider") + 1]).toBe("userConfig");
  });

  it("requires gateProfile, refusing a manifest without it by naming the field", () => {
    const { gateProfile: _gateProfile, ...withoutGateProfile } = baseManifest;
    const result = decodeRunRecordManifestFile(withoutGateProfile);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) expect(String(result.failure)).toContain("gateProfile");
  });

  it.each(["light", null])("decodes gateProfile %j as recorded", (gateProfile) => {
    const result = decodeRunRecordManifestFile({ ...baseManifest, gateProfile });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) expect(result.success.gateProfile).toBe(gateProfile);
  });

  it.each(["", 42, true])("refuses the gateProfile %j", (value) => {
    expect(
      Result.isFailure(decodeRunRecordManifestFile({ ...baseManifest, gateProfile: value })),
    ).toBe(true);
  });

  it("writes gateProfile right after userConfig", () => {
    const keys = Object.keys(encodeRunRecordManifest(baseManifest));
    expect(keys[keys.indexOf("userConfig") + 1]).toBe("gateProfile");
  });

  it("rejects a v1 manifest (no verifiedSurfaces field)", () => {
    const { verifiedSurfaces: _verifiedSurfaces, ...v1Manifest } = baseManifest;
    const result = decodeRunRecordManifestFile({ ...v1Manifest, version: 1 });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects a manifest without $schema, with a version, or naming another format", () => {
    const { $schema: _schema, ...withoutSchema } = baseManifest;
    expect(Result.isFailure(decodeRunRecordManifestFile({ ...withoutSchema, version: 2 }))).toBe(
      true,
    );
    expect(Result.isFailure(decodeRunRecordManifestFile({ ...baseManifest, version: 2 }))).toBe(
      true,
    );
    expect(
      Result.isFailure(
        decodeRunRecordManifestFile({
          ...baseManifest,
          $schema: currentSchemaUrl("authoring-record-manifest"),
        }),
      ),
    ).toBe(true);
  });

  it("round-trips through encode/decode", () => {
    const encoded = encodeRunRecordManifest(baseManifest);
    const decoded = decodeRunRecordManifestFile(encoded);
    expect(Result.isSuccess(decoded)).toBe(true);
    if (Result.isSuccess(decoded)) {
      expect(decoded.success).toEqual(baseManifest);
    }
  });
});
