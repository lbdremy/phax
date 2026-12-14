import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  RecordsConfigSchema,
  RecordsDestinationSchema,
  RecordsRemoteSchema,
  resolveRecordsConfig,
} from "../../src/schemas/recordsConfig.js";
import { decodePhaxConfigFile } from "../../src/schemas/phaxConfigFormat.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";

const decodeRecordsConfig = Schema.decodeUnknownResult(RecordsConfigSchema, {
  onExcessProperty: "error",
  reportInput: true,
});
const decodeRecordsDestination = Schema.decodeUnknownResult(RecordsDestinationSchema, {
  onExcessProperty: "error",
  reportInput: true,
});
const decodeRecordsRemote = Schema.decodeUnknownResult(RecordsRemoteSchema, { reportInput: true });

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

describe("RecordsRemoteSchema", () => {
  it("accepts an https:// remote", () => {
    expect(Result.isSuccess(decodeRecordsRemote("https://example.com/acme/records.git"))).toBe(
      true,
    );
  });

  it("accepts an ssh:// remote", () => {
    expect(Result.isSuccess(decodeRecordsRemote("ssh://git@example.com/acme/records.git"))).toBe(
      true,
    );
  });

  it("accepts a git@host:path remote", () => {
    expect(Result.isSuccess(decodeRecordsRemote("git@github.com:acme/phax-records.git"))).toBe(
      true,
    );
  });

  it("rejects an ext:: transport (remote code execution at clone time)", () => {
    const result = decodeRecordsRemote("ext::sh -c 'echo pwned'");
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects a bare filesystem path", () => {
    expect(Result.isFailure(decodeRecordsRemote("/var/records/repo.git"))).toBe(true);
  });

  it("rejects an empty string", () => {
    expect(Result.isFailure(decodeRecordsRemote(""))).toBe(true);
  });

  it("names the field and the accepted forms in the rejection message", () => {
    const result = decodeRecordsRemote("ext::sh -c 'x'");
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      const message = String(result.failure);
      expect(message).toContain("records.destination.remote");
      expect(message).toContain("https://");
      expect(message).toContain("ssh://");
      expect(message).toContain("git@host:path");
    }
  });
});

describe("RecordsDestinationSchema", () => {
  it("decodes the in-repo variant", () => {
    const result = decodeRecordsDestination({ kind: "in-repo" });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("decodes the repo variant with a remote", () => {
    const result = decodeRecordsDestination({
      kind: "repo",
      remote: "git@github.com:acme/phax-records.git",
    });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("rejects the repo variant without a remote", () => {
    expect(Result.isFailure(decodeRecordsDestination({ kind: "repo" }))).toBe(true);
  });

  it("rejects a struct carrying both kind: in-repo and a remote", () => {
    const result = decodeRecordsDestination({
      kind: "in-repo",
      remote: "git@github.com:acme/phax-records.git",
    });
    expect(Result.isFailure(result)).toBe(true);
  });

  it("rejects an unknown kind", () => {
    expect(Result.isFailure(decodeRecordsDestination({ kind: "s3" }))).toBe(true);
  });
});

describe("RecordsConfigSchema", () => {
  it("decodes a full in-repo records config", () => {
    const result = decodeRecordsConfig({
      transcript: true,
      destination: { kind: "in-repo" },
      autoPush: true,
    });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("decodes a full repo records config", () => {
    const result = decodeRecordsConfig({
      transcript: true,
      destination: { kind: "repo", remote: "git@github.com:acme/phax-records.git" },
      autoPush: false,
    });
    expect(Result.isSuccess(result)).toBe(true);
  });

  it("rejects a records config missing a required field", () => {
    expect(
      Result.isFailure(decodeRecordsConfig({ transcript: true, destination: { kind: "in-repo" } })),
    ).toBe(true);
  });

  it("rejects unknown keys", () => {
    const result = decodeRecordsConfig({
      transcript: true,
      destination: { kind: "in-repo" },
      autoPush: true,
      bogus: "value",
    });
    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("resolveRecordsConfig", () => {
  it("resolves records off when the block is absent", () => {
    const resolved = resolveRecordsConfig(undefined);
    expect(resolved.enabled).toBe(false);
  });

  it("resolves an in-repo config as enabled with its provided values", () => {
    const resolved = resolveRecordsConfig({
      transcript: true,
      destination: { kind: "in-repo" },
      autoPush: true,
    });
    expect(resolved.enabled).toBe(true);
    expect(resolved.transcript).toBe(true);
    expect(resolved.destination).toEqual({ kind: "in-repo" });
    expect(resolved.autoPush).toBe(true);
  });

  it("resolves a repo config carrying its remote", () => {
    const resolved = resolveRecordsConfig({
      transcript: false,
      destination: { kind: "repo", remote: "https://example.com/acme/records.git" },
      autoPush: false,
    });
    expect(resolved.destination).toEqual({
      kind: "repo",
      remote: "https://example.com/acme/records.git",
    });
  });
});

describe("PhaxConfigSchema with records block", () => {
  it("decodes phax.json with a records block present", () => {
    const result = decodePhaxConfigFile({
      ...minimalValidPhaxConfig,
      records: { transcript: true, destination: { kind: "in-repo" }, autoPush: true },
    });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.records?.transcript).toBe(true);
    }
  });

  it("decodes phax.json without a records block", () => {
    const result = decodePhaxConfigFile(minimalValidPhaxConfig);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.records).toBeUndefined();
    }
  });

  it("rejects a records block with an unsafe remote", () => {
    const result = decodePhaxConfigFile({
      ...minimalValidPhaxConfig,
      records: {
        transcript: true,
        destination: { kind: "repo", remote: "ext::sh -c 'x'" },
        autoPush: true,
      },
    });
    expect(Result.isFailure(result)).toBe(true);
  });
});
