/**
 * A resume preview names the security mode and provider priority the run resumes with, each with
 * its source, and the JSON preview carries both (spec run-state-truth §5.4, ac-preview-shows).
 *
 * The run is a current run made by `phax run --security secure --provider-priority
 * claude-code,codex-cli` (tests/helpers/recordedRunFixture.ts), paused as `rate_limited` before
 * phase-02, over a phax.json and a model-routing.json that say otherwise, so each line can only
 * come from what the run recorded.
 */
import { readFileSync } from "node:fs";
import * as Schema from "effect/Schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RunAnswer } from "../../src/cli/definitions/runOutcome.js";
import { parseJsonObject } from "../helpers/legacyRunFixture.js";
import { createRecordedRun, type RecordedRun } from "../helpers/recordedRunFixture.js";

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

const SECURITY_LINE = "security: secure (recorded at start, from --security)";
const PRIORITY_LINE =
  "provider priority: claude-code → codex-cli (recorded for this run, from --provider-priority)";

async function flagRecordedRun(): Promise<RecordedRun> {
  const recorded = await createRecordedRun({
    profile: "unsafe",
    homePriority: ["codex-cli", "claude-code"],
    runFlags: ["--security", "secure", "--provider-priority", "claude-code,codex-cli"],
  });
  expect(recorded.readRunStatus()["security"]).toEqual({ mode: "secure", source: "flag" });
  expect(recorded.readRunStatus()["providerPriority"]).toEqual({
    providers: ["claude-code", "codex-cli"],
    source: "flag",
  });
  return recorded;
}

describe("phax resume --dry-run names the recorded mode and priority", { timeout: 120_000 }, () => {
  // ac-preview-shows
  it("prints the security and provider priority lines after the configuration line", async () => {
    run = await flagRecordedRun();
    const before = readFileSync(run.runStatusPath);

    const preview = await run.call(["resume", run.runRef, "--dry-run"]);

    expect(preview.code, preview.err).toBe(0);
    const configuration = preview.outLines.findIndex((l) => l.startsWith("configuration:"));
    expect(configuration).toBeGreaterThanOrEqual(0);
    expect(preview.outLines.slice(configuration + 1, configuration + 3)).toEqual([
      SECURITY_LINE,
      PRIORITY_LINE,
    ]);
    // A preview changes nothing.
    expect(readFileSync(run.runStatusPath).equals(before)).toBe(true);
  });

  // ac-preview-shows
  it("carries security and providerPriority in the --json preview outcome", async () => {
    run = await flagRecordedRun();

    const preview = await run.call(["resume", run.runRef, "--dry-run", "--json"]);

    expect(preview.code, preview.err).toBe(0);
    // The preview validates against resume's answer schema.
    const answer = Schema.decodeUnknownSync(RunAnswer)(JSON.parse(preview.out));
    expect(answer.outcome).toMatchObject({
      kind: "preview",
      nextPhaseId: "phase-02",
      security: { mode: "secure", source: "flag" },
      providerPriority: { providers: ["claude-code", "codex-cli"], source: "flag" },
    });
    // The lines go out as note lines on stderr, never on stdout.
    const notes = preview.errLines.map((line) => parseJsonObject(line));
    expect(notes).toContainEqual({ kind: "note", text: SECURITY_LINE });
    expect(notes).toContainEqual({ kind: "note", text: PRIORITY_LINE });
  });

  it("names the configuration and model-routing.json as sources when no flag was given", async () => {
    run = await createRecordedRun({ profile: "secure", homePriority: ["claude-code"] });

    const preview = await run.call(["resume", run.runRef, "--dry-run"]);

    expect(preview.code, preview.err).toBe(0);
    expect(preview.outLines).toContain(
      "security: secure (recorded at start, from phax.json security.profile)",
    );
    expect(preview.outLines).toContain(
      "provider priority: claude-code (recorded for this run, from model-routing.json)",
    );
  });

  it("names a replacing --provider-priority by its override line, not a second priority line", async () => {
    run = await flagRecordedRun();

    const preview = await run.call([
      "resume",
      run.runRef,
      "--dry-run",
      "--provider-priority",
      "codex-cli,claude-code",
    ]);

    expect(preview.code, preview.err).toBe(0);
    expect(preview.outLines.filter((l) => l.startsWith("provider priority:"))).toEqual([
      "provider priority: codex-cli → claude-code (from --provider-priority, replaces claude-code → codex-cli recorded for this run)",
    ]);
    expect(preview.outLines).toContain(SECURITY_LINE);
  });
});
