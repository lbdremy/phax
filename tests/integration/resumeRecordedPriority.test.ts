/**
 * A resume routes by the provider priority the run recorded when it started (spec run-state-truth,
 * §5.3, §5.5, §5.6): a plain resume keeps the recorded list whatever model-routing.json now says,
 * an edited model-routing.json is warned about and ignored, and a resume's own
 * `--provider-priority` replaces the recorded list, recorded before the restarted phase's session
 * starts and kept by every later plain resume. Acceptance tests of phase-04, which passes them.
 *
 * Today the resume routes by the home's model-routing.json (or by this invocation's
 * `--provider-priority` only), says nothing about the drift and records nothing.
 *
 * Every run is a current run made by `phax run` (tests/helpers/recordedRunFixture.ts): three
 * phases of a Claude model, paused as `rate_limited` before phase-02, then resumed with
 * `phax resume <run> --yes`. Every provider is enabled in the home's providers.json. A Claude
 * request never reaches mistral-vibe (its only model is by-name), so a list starting with
 * mistral-vibe routes to the next provider. Sessions are observed through the Backend port's
 * options (`provider`) and the run-status.json the fake provider read when each was asked for.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderId } from "../../src/domain/routing/types.js";
import {
  createRecordedRun,
  providerSessions,
  type RecordedRun,
} from "../helpers/recordedRunFixture.js";
import type { RunnerCallResult } from "../helpers/runnerCall.js";

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// No provider CLI is reachable: every session is played by the fixture's fake provider.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const { Layer } = await import("effect");
  const { Backend } = await import("../../src/ports/backend.js");
  const { recordedRunBackend } = await import("../helpers/recordedRunFixture.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn(() => Layer.succeed(Backend, recordedRunBackend())),
  };
});

let run: RecordedRun | undefined;

afterEach(() => {
  run?.cleanup();
  run = undefined;
});

/** The providers of the sessions started for `phase`, in order. */
const providersOf = (phase: string): ReadonlyArray<ProviderId> =>
  providerSessions.filter((s) => s.phase === phase).map((s) => s.provider);

/** A pattern matching `providers` written as one list, in order: `a → b`, `a, b` or `a -> b`. */
function listPattern(providers: ReadonlyArray<ProviderId>): RegExp {
  return new RegExp(providers.join(String.raw`\s*(?:→|->|,)\s*`));
}

/** The first line of `text` naming every list of `lists`; the wording around them is indicative. */
function lineNaming(
  text: string,
  lists: ReadonlyArray<ReadonlyArray<ProviderId>>,
): string | undefined {
  return text.split("\n").find((line) => lists.every((list) => listPattern(list).test(line)));
}

/** Everything the call wrote, stdout then stderr. */
const allOutput = (call: RunnerCallResult): string => `${call.out}\n${call.err}`;

describe("phax resume routes by the recorded provider priority", { timeout: 120_000 }, () => {
  // ac-priority-kept
  it("routes phase-02 by the --provider-priority the run started with, not model-routing.json", async () => {
    run = await createRecordedRun({
      profile: "secure",
      homePriority: ["mistral-vibe", "codex-cli", "claude-code"],
      runFlags: ["--provider-priority", "claude-code"],
    });
    const recorded = { providers: ["claude-code"], source: "flag" };
    expect(run.readRunStatus()["providerPriority"]).toEqual(recorded);

    const resumed = await run.call(["resume", run.runRef, "--yes"]);

    expect(providersOf("phase-02"), resumed.err).not.toEqual([]);
    expect(providersOf("phase-02")).toEqual(providersOf("phase-02").map(() => "claude-code"));
    expect(run.readRunStatus()["providerPriority"]).toEqual(recorded);
  });

  // ac-routing-drift-warned
  it("warns that model-routing.json's priority changed and routes the restarted phase by the recorded list", async () => {
    const recordedList: ReadonlyArray<ProviderId> = ["claude-code", "codex-cli"];
    const editedList: ReadonlyArray<ProviderId> = ["codex-cli", "claude-code"];
    run = await createRecordedRun({ profile: "secure", homePriority: recordedList });
    const recorded = { providers: [...recordedList], source: "model-routing" };
    expect(run.readRunStatus()["providerPriority"]).toEqual(recorded);
    run.setHomePriority(editedList);

    const resumed = await run.call(["resume", run.runRef, "--yes"]);

    const warning = lineNaming(resumed.err, [recordedList, editedList]);
    expect(warning, resumed.err).toBeDefined();
    expect(warning).toMatch(/new run/i);
    expect(providersOf("phase-02"), resumed.err).not.toEqual([]);
    expect(providersOf("phase-02")).toEqual(providersOf("phase-02").map(() => "claude-code"));
    expect(run.readRunStatus()["providerPriority"]).toEqual(recorded);
  });

  // ac-priority-flag-replaces
  it("records a resume's --provider-priority before the restarted phase starts, and a later plain resume routes by it", async () => {
    const startList: ReadonlyArray<ProviderId> = ["claude-code", "mistral-vibe"];
    const givenList: ReadonlyArray<ProviderId> = ["codex-cli", "claude-code"];
    run = await createRecordedRun({ profile: "secure", homePriority: startList });
    expect(run.readRunStatus()["providerPriority"]).toEqual({
      providers: [...startList],
      source: "model-routing",
    });
    const replaced = { providers: [...givenList], source: "flag" };

    // The restarted phase pauses again.
    run.pauseBefore("phase-02");
    const resumed = await run.call([
      "resume",
      run.runRef,
      "--yes",
      "--provider-priority",
      givenList.join(","),
    ]);

    // One line names the given priority and the one it replaces.
    const output = allOutput(resumed);
    expect(lineNaming(output, [givenList, startList]), output).toBeDefined();
    const [first] = providerSessions;
    expect(first, resumed.err).toBeDefined();
    expect(first?.phase).toBe("phase-02");
    expect(first?.provider).toBe("codex-cli");
    // Recorded before the phase's first session started.
    expect(first?.runStatus?.["providerPriority"]).toEqual(replaced);
    expect(run.readRunStatus()["state"]).toBe("rate_limited");
    expect(run.readRunStatus()["providerPriority"]).toEqual(replaced);

    // A later plain resume routes by the list the first one recorded.
    providerSessions.length = 0;
    const again = await run.call(["resume", run.runRef, "--yes"]);

    expect(providersOf("phase-02"), again.err).not.toEqual([]);
    expect(providersOf("phase-02")).toEqual(providersOf("phase-02").map(() => "codex-cli"));
    expect(run.readRunStatus()["providerPriority"]).toEqual(replaced);
    // It names that list as the run's recorded one, not as the one the run started with.
    expect(again.outLines).toContain(
      "provider priority: codex-cli → claude-code (recorded for this run, from --provider-priority)",
    );
  });
});
