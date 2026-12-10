import { Result } from "effect";
import { describe, expect, it } from "vitest";
import { withSchemaUrl } from "../../../src/schemas/persisted.js";
import {
  decodePublicationFile,
  encodePublicationFile,
  type Publication,
  type PublicationFile,
} from "../../../src/schemas/publication.js";

const validRecord: Publication = {
  enabled: true,
  provider: "github",
  remote: "origin",
  branch: "phax/garden-sync",
  pushStatus: "pushed",
  prStatus: "created",
  pullRequestUrl: "https://example.com/garden/pull/42",
  createdAt: "2026-06-12T10:00:00.000Z",
};

const validFile: PublicationFile = withSchemaUrl("publication", validRecord);

describe("decodePublicationFile", () => {
  it("decodes a full valid record", () => {
    const result = decodePublicationFile(validFile);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.prStatus).toBe("created");
      expect(result.success.pullRequestUrl).toBe("https://example.com/garden/pull/42");
    }
  });

  it("decodes a record without optional fields", () => {
    const minimal = withSchemaUrl("publication", {
      enabled: false,
      provider: "github",
      remote: "origin",
      branch: "phax/garden-sync",
      pushStatus: "not_attempted",
      prStatus: "not_attempted",
      createdAt: "2026-06-12T10:00:00.000Z",
    });
    expect(Result.isSuccess(decodePublicationFile(minimal))).toBe(true);
  });

  it("decodes a failed record with failureReason", () => {
    const result = decodePublicationFile({
      ...validFile,
      pushStatus: "failed",
      prStatus: "not_attempted",
      failureReason: "gh is not authenticated",
    });
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.failureReason).toBe("gh is not authenticated");
    }
  });

  it("rejects an invalid provider", () => {
    expect(Result.isFailure(decodePublicationFile({ ...validFile, provider: "gitlab" }))).toBe(
      true,
    );
  });

  it("rejects an invalid pushStatus", () => {
    expect(
      Result.isFailure(decodePublicationFile({ ...validFile, pushStatus: "in_progress" })),
    ).toBe(true);
  });

  it("rejects an invalid prStatus", () => {
    expect(Result.isFailure(decodePublicationFile({ ...validFile, prStatus: "pending" }))).toBe(
      true,
    );
  });

  it("rejects a record without $schema", () => {
    expect(Result.isFailure(decodePublicationFile(validRecord))).toBe(true);
  });

  it("rejects a stamped record that still carries version", () => {
    expect(Result.isFailure(decodePublicationFile({ ...validFile, version: 1 }))).toBe(true);
  });
});

describe("encodePublicationFile round-trip", () => {
  it("encode then decode is identity", () => {
    const decoded = decodePublicationFile(encodePublicationFile(validFile));
    expect(Result.isSuccess(decoded)).toBe(true);
    if (Result.isSuccess(decoded)) {
      expect(decoded.success).toEqual(validFile);
    }
  });

  it("encode then decode preserves optional fields", () => {
    const withOptionals: PublicationFile = {
      ...validFile,
      baseBranch: "main",
      failureReason: "some error",
    };
    const decoded = decodePublicationFile(encodePublicationFile(withOptionals));
    expect(Result.isSuccess(decoded)).toBe(true);
    if (Result.isSuccess(decoded)) {
      expect(decoded.success.baseBranch).toBe("main");
      expect(decoded.success.failureReason).toBe("some error");
    }
  });
});
