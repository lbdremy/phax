// readDoRequestFile across the do-request shapes: a request phax 0.51.0 up to
// 0.53.0 wrote lifts to the current value with `fixes` and `testFirst` null; a
// current one without `fixes` is refused, naming it; and a fix run's request
// round-trips through the writer's encoder.
import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  DoRequestFileSchema,
  decodeDoRequestFile,
  encodeDoRequestFile,
} from "../../../src/schemas/doRequest.js";
import { formatFirstViolation } from "../../../src/schemas/formatError.js";
import { currentSchemaUrl, readDoRequestFile } from "../../../src/schemas/persisted.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";

const FILE = "runs/acme.gate-retry-fix/do-request.json";

// A request as phax 0.51.0 wrote it: no `fixes`, no `testFirst`.
const written051 = {
  $schema: schemaUrl("do-request", "0.51.0"),
  input: "task-file",
  requester: { kind: "machine", grant: "orchestrator" },
  model: "claude-sonnet-5-5",
  effort: "medium",
  modelSource: "catalog",
  effortSource: "task",
};

const { $schema: _stamp, ...recorded051 } = written051;

// A fix run's request at the current stamp.
const fixRequest = {
  $schema: currentSchemaUrl("do-request"),
  input: "fixes",
  requester: { kind: "operator", name: "Ada Lovelace", email: "ada@example.com" },
  model: "claude-opus-5-5",
  effort: "high",
  modelSource: "catalog",
  effortSource: "catalog",
  fixes: {
    run: "acme.gate-retry",
    runId: "gate-retry-1798700000000",
    findings: ["F5", "F2"],
    startTip: "1f2e3d4c5b6a79881f2e3d4c5b6a79881f2e3d4c",
  },
  testFirst: null,
} as const;

describe("readDoRequestFile", () => {
  it("lifts a 0.51.0 request to the current value with fixes and testFirst null", () => {
    const read = readDoRequestFile(FILE, written051);
    expect(Result.isSuccess(read) && read.success).toEqual({
      ...recorded051,
      fixes: null,
      testFirst: null,
    });
  });

  it("refuses a 0.51.0 request carrying fixes, naming the key", () => {
    const read = readDoRequestFile(FILE, { ...written051, fixes: null, testFirst: null });
    expect(Result.isFailure(read) && read.failure.message).toMatch(/fixes: is unexpected/);
  });

  it("refuses a current request without fixes, naming fixes", () => {
    const { fixes: _fixes, ...withoutFixes } = fixRequest;
    const decoded = decodeDoRequestFile(withoutFixes);
    expect(Result.isFailure(decoded) && formatFirstViolation(decoded.failure)).toBe(
      "fixes: is missing",
    );
    const read = readDoRequestFile(FILE, withoutFixes);
    expect(Result.isFailure(read) && read.failure.message).toMatch(/fixes: is missing/);
  });

  it("round-trips a fix run's request through the writer's encoder, findings in the order named", () => {
    const decoded = Schema.decodeUnknownSync(DoRequestFileSchema)(fixRequest);
    const written = JSON.parse(JSON.stringify(encodeDoRequestFile(decoded))) as unknown;
    expect(written).toEqual(fixRequest);
    const read = readDoRequestFile(FILE, written);
    const { $schema: _schema, ...value } = fixRequest;
    expect(Result.isSuccess(read) && read.success).toEqual(value);
  });
});
