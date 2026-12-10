import { Result } from "effect";
import { mkdir, readFile, rm, writeFile as writeText } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  writeAgentBinding,
  patchAgentBindingSession,
  patchAgentBindingStatus,
  readAgentBinding,
} from "../../src/app/agentBinding.js";
import type { PhaseAgentBinding } from "../../src/schemas/phaseAgentBinding.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { PHAX_RELEASE } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";

// One minor release above the running phax.
const [major = 0, minor = 0] = PHAX_RELEASE.split(".").map(Number);
const NEWER_STAMP = schemaUrl("agent-binding", `${String(major)}.${String(minor + 1)}.0`);

const validBinding: PhaseAgentBinding = {
  shortName: "agent-binding",
  runId: "run-abc123",
  phaseId: "phase-01",
  phaseIndex: 0,
  phaseName: "Test Phase",
  provider: "claude-code",
  adapter: "claude",
  model: "claude-sonnet-4-6",
  effort: "low",
  sessionId: null,
  sessionHandle: null,
  worktreePath: "/tmp/worktree",
  cwd: "/tmp/worktree",
  launchedAt: "2026-06-18T00:00:00.000Z",
  status: "launching",
};

describe("writeAgentBinding + readAgentBinding", () => {
  let phaseFolder: string;

  beforeEach(async () => {
    phaseFolder = join(tmpdir(), `phax-ab-test-${Date.now()}`);
    await mkdir(phaseFolder, { recursive: true });
  });

  afterEach(async () => {
    await rm(phaseFolder, { recursive: true, force: true });
  });

  it("round-trips: writeAgentBinding then readAgentBinding returns the original binding", async () => {
    await writeAgentBinding(phaseFolder, validBinding);
    const result = await readAgentBinding(phaseFolder);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success).toEqual(validBinding);
    }
  });

  it("writeAgentBinding persists as valid JSON in agent-binding.json", async () => {
    await writeAgentBinding(phaseFolder, validBinding);
    const raw = await readFile(join(phaseFolder, "agent-binding.json"), "utf8");
    const parsed: unknown = JSON.parse(raw);
    expect(parsed).toEqual({ $schema: currentSchemaUrl("agent-binding"), ...validBinding });
    expect(Object.keys(parsed ?? {})[0]).toBe("$schema");
    expect(parsed).not.toHaveProperty("version");
  });

  it("reads a binding written before $schema, without its version", async () => {
    await writeText(
      join(phaseFolder, "agent-binding.json"),
      JSON.stringify({ version: 1, ...validBinding }),
    );
    const result = await readAgentBinding(phaseFolder);
    expect(result).toEqual(Result.succeed(validBinding));
  });

  it("patches a binding written before $schema and writes it back stamped", async () => {
    await writeText(
      join(phaseFolder, "agent-binding.json"),
      JSON.stringify({ version: 1, ...validBinding }),
    );
    await patchAgentBindingStatus(phaseFolder, "archived");
    const parsed: unknown = JSON.parse(
      await readFile(join(phaseFolder, "agent-binding.json"), "utf8"),
    );
    expect(parsed).toEqual({
      $schema: currentSchemaUrl("agent-binding"),
      ...validBinding,
      status: "archived",
    });
  });

  it("never patches a binding stamped by a newer phax", async () => {
    const text = JSON.stringify({ $schema: NEWER_STAMP, ...validBinding });
    await writeText(join(phaseFolder, "agent-binding.json"), text);
    await patchAgentBindingSession(phaseFolder, { sessionId: "sess-1", status: "running" });
    await patchAgentBindingStatus(phaseFolder, "archived");
    expect(await readFile(join(phaseFolder, "agent-binding.json"), "utf8")).toBe(text);
    const result = await readAgentBinding(phaseFolder);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.reason).toBe("newer-release");
      expect(result.failure.message).toContain("upgrade phax");
    }
  });

  it("readAgentBinding returns Left, unreadable, when file is absent", async () => {
    const result = await readAgentBinding(phaseFolder);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) expect(result.failure.reason).toBe("unreadable");
  });

  it("readAgentBinding returns Left, unreadable, when file contains malformed JSON", async () => {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(phaseFolder, "agent-binding.json"), "not-json", "utf8");
    const result = await readAgentBinding(phaseFolder);
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) expect(result.failure.reason).toBe("unreadable");
  });

  it("readAgentBinding returns Left when binding fails schema validation", async () => {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(
      join(phaseFolder, "agent-binding.json"),
      JSON.stringify({ version: 1, provider: "unknown-provider" }),
      "utf8",
    );
    const result = await readAgentBinding(phaseFolder);
    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("patchAgentBindingSession", () => {
  let phaseFolder: string;

  beforeEach(async () => {
    phaseFolder = join(tmpdir(), `phax-ab-patch-test-${Date.now()}`);
    await mkdir(phaseFolder, { recursive: true });
  });

  afterEach(async () => {
    await rm(phaseFolder, { recursive: true, force: true });
  });

  it("sets sessionId and status on an existing binding", async () => {
    await writeAgentBinding(phaseFolder, validBinding);
    await patchAgentBindingSession(phaseFolder, { sessionId: "sess-xyz", status: "running" });
    const result = await readAgentBinding(phaseFolder);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.sessionId).toBe("sess-xyz");
      expect(result.success.status).toBe("running");
      // Other fields unchanged
      expect(result.success.provider).toBe("claude-code");
      expect(result.success.model).toBe("claude-sonnet-4-6");
    }
  });

  it("is a no-op when the file is absent (does not throw)", async () => {
    await expect(
      patchAgentBindingSession(phaseFolder, { sessionId: "sess-xyz", status: "running" }),
    ).resolves.toBeUndefined();
  });

  it("is a no-op when the file is malformed (does not throw)", async () => {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(phaseFolder, "agent-binding.json"), "not-json", "utf8");
    await expect(
      patchAgentBindingSession(phaseFolder, { sessionId: "sess-xyz", status: "running" }),
    ).resolves.toBeUndefined();
  });
});

describe("patchAgentBindingStatus", () => {
  let phaseFolder: string;

  beforeEach(async () => {
    phaseFolder = join(tmpdir(), `phax-ab-status-test-${Date.now()}`);
    await mkdir(phaseFolder, { recursive: true });
  });

  afterEach(async () => {
    await rm(phaseFolder, { recursive: true, force: true });
  });

  it("sets status on an existing binding without touching other fields", async () => {
    await writeAgentBinding(phaseFolder, validBinding);
    await patchAgentBindingStatus(phaseFolder, "completed");
    const result = await readAgentBinding(phaseFolder);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.status).toBe("completed");
      // sessionId and other fields unchanged
      expect(result.success.sessionId).toBeNull();
      expect(result.success.provider).toBe("claude-code");
      expect(result.success.model).toBe("claude-sonnet-4-6");
    }
  });

  it("round-trips all terminal status values", async () => {
    const statuses = ["awaiting_manual_review", "failed", "archived"] as const;
    for (const status of statuses) {
      await writeAgentBinding(phaseFolder, validBinding);
      await patchAgentBindingStatus(phaseFolder, status);
      const result = await readAgentBinding(phaseFolder);
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.success.status).toBe(status);
      }
    }
  });

  it("is a no-op when the file is absent (does not throw)", async () => {
    await expect(patchAgentBindingStatus(phaseFolder, "failed")).resolves.toBeUndefined();
  });

  it("is a no-op when the file is malformed (does not throw)", async () => {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(phaseFolder, "agent-binding.json"), "not-json", "utf8");
    await expect(patchAgentBindingStatus(phaseFolder, "archived")).resolves.toBeUndefined();
  });
});
