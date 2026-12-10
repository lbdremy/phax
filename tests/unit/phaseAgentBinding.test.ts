import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { withSchemaUrl } from "../../src/schemas/persisted.js";
import {
  decodeAgentBindingFile,
  encodeAgentBindingFile,
  type PhaseAgentBinding,
} from "../../src/schemas/phaseAgentBinding.js";

const validBinding: PhaseAgentBinding = {
  shortName: "agent-binding",
  runId: "run-abc123",
  phaseId: "phase-01",
  phaseIndex: 0,
  phaseName: "PhaseAgentBinding schema and provider mapping",
  provider: "claude-code",
  adapter: "claude",
  model: "claude-sonnet-4-6",
  effort: "low",
  sessionId: "sess_abc123",
  sessionHandle: null,
  worktreePath: "/work/garden/.phax/worktrees/agent-binding/phase-01",
  cwd: "/work/garden/.phax/worktrees/agent-binding/phase-01",
  launchedAt: "2026-06-18T00:00:00.000Z",
  status: "running",
};

const validFile = withSchemaUrl("agent-binding", validBinding);

describe("decodeAgentBindingFile", () => {
  it("accepts a fully-populated valid binding", () => {
    expect(Result.isSuccess(decodeAgentBindingFile(validFile))).toBe(true);
  });

  it("accepts a binding with sessionId and sessionHandle null", () => {
    const binding = { ...validFile, sessionId: null, sessionHandle: null };
    expect(Result.isSuccess(decodeAgentBindingFile(binding))).toBe(true);
  });

  it("accepts launching status with null sessionId", () => {
    const binding = { ...validFile, status: "launching", sessionId: null };
    expect(Result.isSuccess(decodeAgentBindingFile(binding))).toBe(true);
  });

  it("rejects an unknown provider", () => {
    const binding = { ...validFile, provider: "openai" };
    expect(Result.isFailure(decodeAgentBindingFile(binding))).toBe(true);
  });

  it("rejects an unknown adapter", () => {
    const binding = { ...validFile, adapter: "openai" };
    expect(Result.isFailure(decodeAgentBindingFile(binding))).toBe(true);
  });

  it("rejects an unknown status", () => {
    const binding = { ...validFile, status: "paused" };
    expect(Result.isFailure(decodeAgentBindingFile(binding))).toBe(true);
  });

  it("rejects a missing required field", () => {
    const { model: _model, ...binding } = validFile;
    expect(Result.isFailure(decodeAgentBindingFile(binding))).toBe(true);
  });

  it("rejects a phaseId that doesn't match ^phase-\\d{2}$", () => {
    const binding = { ...validFile, phaseId: "phase-1" };
    expect(Result.isFailure(decodeAgentBindingFile(binding))).toBe(true);
  });

  it("rejects a phaseId that doesn't match pattern (prose)", () => {
    const binding = { ...validFile, phaseId: "my-phase" };
    expect(Result.isFailure(decodeAgentBindingFile(binding))).toBe(true);
  });

  it("rejects a stamped binding that still carries version", () => {
    expect(Result.isFailure(decodeAgentBindingFile({ ...validFile, version: 1 }))).toBe(true);
  });

  it("rejects a binding without $schema", () => {
    expect(Result.isFailure(decodeAgentBindingFile(validBinding))).toBe(true);
  });
});

describe("encode → decode round-trip", () => {
  it("round-trips a valid binding, $schema first", () => {
    const encoded = encodeAgentBindingFile(validFile);
    expect(Object.keys(encoded)[0]).toBe("$schema");
    const decoded = decodeAgentBindingFile(encoded);
    expect(Result.isSuccess(decoded)).toBe(true);
    if (Result.isSuccess(decoded)) {
      expect(decoded.success).toEqual(validFile);
    }
  });

  it("round-trips a binding with null sessionId and sessionHandle", () => {
    const binding = withSchemaUrl("agent-binding", {
      ...validBinding,
      sessionId: null,
      sessionHandle: null,
      status: "launching" as const,
    });
    const decoded = decodeAgentBindingFile(encodeAgentBindingFile(binding));
    expect(Result.isSuccess(decoded)).toBe(true);
    if (Result.isSuccess(decoded)) {
      expect(decoded.success).toEqual(binding);
    }
  });
});
