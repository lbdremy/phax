/**
 * `phax archive` refuses a run started by an earlier release (spec run-state-truth,
 * ac-legacy-archive-refused): it exits 2 with the legacy sentence, the run folder stays at its
 * path with byte-identical files, and the registry is byte-identical. With `--force` too: the
 * refusal comes before anything moves, whatever the run's state.
 *
 * The run is the legacy-run fixture: built through `phax run`, paused as `rate_limited` at
 * phase-03, its run-status.json rewritten as a 0.33.0 file with no `security` and no
 * `providerPriority`.
 *
 * Every test is marked `it.fails`: today the file is this release's own shape, so a bare archive
 * refuses the unfinished run with its own refusal (not the legacy sentence) and `--force`
 * archives it. phase-02 removes the markers.
 */
import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createLegacyRun,
  expectLegacyErrorLine,
  expectLegacySentence,
  type LegacyRun,
  type LegacyRunSnapshot,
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

function expectRefused(call: RunnerCallResult): void {
  expect(call.code, call.err).toBe(2);
  expect(call.out).toBe("");
  expectLegacySentence(call.err, run);
}

/** The run folder is where it was with byte-identical files, as is the registry; phase-03's
 *  worktree did not move. */
function expectUntouched(): void {
  expect(existsSync(run.runStatusPath)).toBe(true);
  expect(run.snapshot()).toEqual(before);
  expect(existsSync(run.worktree)).toBe(true);
  expect(run.lockFiles()).toEqual([]);
}

describe("phax archive refuses a legacy run", { timeout: 120_000 }, () => {
  // ac-legacy-archive-refused
  it("archive exits 2 with the legacy sentence, moving and registering nothing", async () => {
    const call = await run.call(["archive", run.runRef]);

    expectRefused(call);
    expectUntouched();
  });

  // ac-legacy-archive-refused
  it("archive --force exits 2 with the legacy sentence, moving and registering nothing", async () => {
    const call = await run.call(["archive", run.runRef, "--force"]);

    expectRefused(call);
    expectUntouched();
  });

  // ac-legacy-archive-refused
  it("archive --json writes one LegacyRunRefusedError line with the run, stamp and release", async () => {
    const call = await run.call(["archive", run.runRef, "--json"]);

    expectLegacyErrorLine(call, run);
    expectUntouched();
  });
});
