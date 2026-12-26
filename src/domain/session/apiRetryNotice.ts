import type { ClaudeApiRetryEvent } from "../../schemas/claudeOutput.js";

/**
 * The line that tells the person Claude Code is retrying a lost or refused API call, from one
 * `system`/`api_retry` event: a rate limit (`rate_limit`, HTTP 429), an overloaded API
 * (`overloaded`, HTTP 529), a connection failure with no HTTP answer, or any other status.
 * The count `(attempt/max_retries)` is added only when the event carries both numbers.
 */
export function apiRetryNotice(event: ClaudeApiRetryEvent): string {
  const count =
    event.attempt !== undefined && event.max_retries !== undefined
      ? ` (${event.attempt}/${event.max_retries})`
      : "";
  return `${apiRetryCause(event)}, retrying${count}`;
}

function apiRetryCause(event: ClaudeApiRetryEvent): string {
  if (event.error === "rate_limit" || event.error_status === 429) return "provider rate-limited";
  if (event.error === "overloaded" || event.error_status === 529) return "provider overloaded";
  if (event.error_status === null) return "provider unreachable";
  return `provider answered HTTP ${event.error_status} (${event.error})`;
}
