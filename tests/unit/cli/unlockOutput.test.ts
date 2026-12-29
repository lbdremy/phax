import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { unlockCommand } from "../../../src/cli/definitions/unlock.js";

// ac-lock-no-renew: a lock never expires by age, so `phax unlock --json` answers only what can occur.

const contract = unlockCommand.output.contract;
const decode = Schema.decodeUnknownResult(contract);

const answer = (removed: string) => ({
  shortName: "garden-sync",
  removed,
  qualifiedName: "acme.garden-sync",
  next: [],
});

describe("phax unlock --json answer", () => {
  it.each(["stale", "forced", "none"])("admits removed: %s", (removed) => {
    expect(Result.isSuccess(decode(answer(removed)))).toBe(true);
  });

  it("refuses removed: expired, which nothing produces", () => {
    expect(Result.isFailure(decode(answer("expired")))).toBe(true);
  });
});
