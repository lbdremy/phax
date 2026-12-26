import { describe, expect, it } from "vitest";
import { apiRetryNotice } from "../../../src/domain/session/apiRetryNotice.js";
import { readClaudeApiRetryLine } from "../../../src/schemas/claudeOutput.js";

const event = (error: string, errorStatus: number | null, count = true) => ({
  type: "system" as const,
  subtype: "api_retry" as const,
  error,
  error_status: errorStatus,
  ...(count ? { attempt: 3, max_retries: 10 } : {}),
});

describe("apiRetryNotice", () => {
  it.each([
    ["rate_limit category", event("rate_limit", 200), "provider rate-limited, retrying (3/10)"],
    ["HTTP 429", event("unknown", 429), "provider rate-limited, retrying (3/10)"],
    ["overloaded category", event("overloaded", 200), "provider overloaded, retrying (3/10)"],
    ["HTTP 529", event("unknown", 529), "provider overloaded, retrying (3/10)"],
    ["no HTTP answer", event("unknown", null), "provider unreachable, retrying (3/10)"],
    [
      "another status",
      event("server_error", 500),
      "provider answered HTTP 500 (server_error), retrying (3/10)",
    ],
    ["no count", event("unknown", null, false), "provider unreachable, retrying"],
    [
      "only attempt",
      { ...event("unknown", null, false), attempt: 2 },
      "provider unreachable, retrying",
    ],
    [
      "only max_retries",
      { ...event("unknown", null, false), max_retries: 10 },
      "provider unreachable, retrying",
    ],
  ])("words %s", (_name, input, expected) => {
    expect(apiRetryNotice(input)).toBe(expected);
  });
});

describe("readClaudeApiRetryLine", () => {
  it("answers the event of an api_retry line", () => {
    const retry = {
      type: "system",
      subtype: "api_retry",
      attempt: 1,
      max_retries: 10,
      error_status: null,
      error: "unknown",
    };
    expect(readClaudeApiRetryLine(JSON.stringify(retry))).toEqual(retry);
  });

  it.each([
    ["a non-JSON line", "not json"],
    ["a JSON array", "[1, 2]"],
    ["an init event", JSON.stringify({ type: "system", subtype: "init", session_id: "s" })],
    ["a result event", JSON.stringify({ type: "result", subtype: "success", is_error: false })],
    ["null", "null"],
  ])("answers undefined for %s", (_name, line) => {
    expect(readClaudeApiRetryLine(line)).toBeUndefined();
  });
});
