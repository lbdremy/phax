// A session command's failure with a warning that rides on it: the warning's command becomes a step
// after the cause's own, and `fields.followUps` keeps the warning's sentence.
import { Effect, Predicate } from "effect";
import { describe, expect, it } from "vitest";
import { sessionRecordFollowUp } from "../../../src/app/recordFollowUps.js";
import { sessionCauseReport } from "../../../src/cli/commands/sessionFailureOutput.js";
import {
  sessionCommandNext,
  sessionCommandTexts,
  sessionFailure,
} from "../../../src/cli/definitions/shared.js";
import { AgentSessionFailedError, failWithFollowUps } from "../../../src/domain/errors.js";
import type { SessionRerun } from "../../../src/domain/nextSteps/artifactSteps.js";

const RERUN = ["artifact", "new", "spec", "garden-sync", "--headless", "--brief", "brief.md"];
const call: SessionRerun = { command: "new", words: () => RERUN };

const offline = new AgentSessionFailedError({
  message: "no network",
  failure: {
    provider: "claude-code",
    kind: "network",
    message: "no network",
    sessionId: null,
    resetAt: null,
  },
  agentErrorLog: null,
  transcript: null,
});

const noClone = sessionRecordFollowUp("authoring", {
  kind: "deferred-destination",
  destination: "repo",
});

// ac-followup
describe("a follow-up of a session command's failure", () => {
  it("is a step after the cause's, and keeps its sentence in fields.followUps", () => {
    const error = Effect.runSync(
      sessionFailure(
        failWithFollowUps(offline, [noClone]),
        (cause) => sessionCauseReport(cause, call),
        "/repo",
      ),
    );
    if (!Predicate.isTagged(error, "ProviderUnreachableError")) {
      throw new Error("expected a ProviderUnreachableError", { cause: error });
    }

    expect(error.followUps).toEqual([
      "authoring record not written — the dedicated records clone is not configured (run `phax records sync`)",
    ]);
    expect(sessionCommandNext.ProviderUnreachableError(error).map(({ argv }) => argv)).toEqual([
      ["phax", ...RERUN],
      ["phax", "records", "sync"],
    ]);
    // The text leaves both commands to the steps the runner renders after it.
    const text = sessionCommandTexts.ProviderUnreachableError(error);
    expect(text).toContain("the dedicated records clone is not configured");
    expect(text).not.toContain("`phax ");
  });
});
