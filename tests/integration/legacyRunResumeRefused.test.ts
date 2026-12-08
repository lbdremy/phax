/**
 * `phax resume` refuses a run started by an earlier release (spec run-state-truth,
 * ac-legacy-resume-refused): with `--yes`, `--dry-run`, alone and with `--yes --json`, it exits 2
 * with the legacy sentence before any lock, preview, write or session, and the run's files are
 * byte-identical.
 *
 * The run is the legacy-run fixture: built through `phax run`, paused as `rate_limited` at
 * phase-03, its run-status.json rewritten as a 0.33.0 file with no `security` and no
 * `providerPriority`.
 *
 * Every test is marked `it.fails`: today the file is this release's own shape, so `--yes` resumes
 * phase-03 (a session starts and the run's files change), `--dry-run` previews it with exit 0, a
 * bare call refuses with 15 and `--json` answers the resume. phase-02 removes the markers.
 *
 * Under `--json` the error is the only line of kind `error`: with PHAX_HOME set, the program's
 * `phax home` note line may precede it on stderr.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createLegacyRun,
  expectLegacySentence,
  type LegacyRun,
  type LegacyRunSnapshot,
  parseJsonObject,
  providerSessions,
} from "../helpers/legacyRunFixture.js";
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
  const effect = await import("effect");
  const { Backend } = await import("../../src/ports/backend.js");
  const { legacyRunBackend } = await import("../helpers/legacyRunFixture.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn(() => effect.Layer.succeed(Backend, legacyRunBackend())),
  };
});

let run: LegacyRun;
let before: LegacyRunSnapshot;

beforeEach(async () => {
  run = await createLegacyRun();
  before = run.snapshot();
}, 120_000);

afterEach(() => {
  run.cleanup();
});

/** Nothing of the run changed: no lock left, no session started, every file byte-identical. */
function expectUntouched(): void {
  expect(run.lockFiles()).toEqual([]);
  expect(providerSessions).toEqual([]);
  expect(run.snapshot()).toEqual(before);
}

function expectRefused(call: RunnerCallResult): void {
  expect(call.code, call.err).toBe(2);
  expect(call.out).toBe("");
  expectLegacySentence(call.err, run);
}

describe("phax resume refuses a legacy run", { timeout: 120_000 }, () => {
  // ac-legacy-resume-refused
  it.fails("resume --yes exits 2 with the legacy sentence, taking no lock and starting no session", async () => {
    const call = await run.call(["resume", run.runRef, "--yes"]);

    expectRefused(call);
    expectUntouched();
  });

  // ac-legacy-resume-refused
  it.fails("resume --dry-run exits 2 with the legacy sentence instead of a preview", async () => {
    const call = await run.call(["resume", run.runRef, "--dry-run"]);

    expectRefused(call);
    expectUntouched();
  });

  // ac-legacy-resume-refused
  it.fails("a bare resume exits 2 with the legacy sentence, before the confirmation refusal (15)", async () => {
    const call = await run.call(["resume", run.runRef]);

    expect(call.code).not.toBe(15);
    expectRefused(call);
    expectUntouched();
  });

  // ac-legacy-resume-refused
  it.fails("resume --yes --json writes one error line with exit 2 and nothing on stdout", async () => {
    const call = await run.call(["resume", run.runRef, "--yes", "--json"]);

    expect(call.code, call.err).toBe(2);
    expect(call.out).toBe("");
    // Every stderr line is a JSON line; the `phax home` note PHAX_HOME prints may precede the
    // one error line.
    const errors = call.errLines
      .map((line) => parseJsonObject(line))
      .filter((line) => line["kind"] === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ kind: "error", exit: 2 });
    expectLegacySentence(JSON.stringify(errors[0]), run);
    expectUntouched();
  });
});
