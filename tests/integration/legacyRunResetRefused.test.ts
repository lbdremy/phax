/**
 * `phax reset-phase` refuses a run started by an earlier release (spec run-state-truth,
 * ac-legacy-reset-refused): with `--yes`, `--dry-run` and alone, it exits 2 with the legacy
 * sentence, and the run's files, phase-03's worktree (and its HEAD) and its branch are as they
 * were.
 *
 * The run is the legacy-run fixture: built through `phax run`, paused as `rate_limited` at
 * phase-03, its run-status.json rewritten as a 0.33.0 file with no `security` and no
 * `providerPriority`.
 *
 * Every test is marked `it.fails`. Today the file is this release's own shape: on the
 * rate-limited run reset-phase answers its own refusal (exit 1, "cannot reset phase while run is
 * rate_limited"), not the legacy sentence; on the same legacy file with the run `interrupted` and
 * phase-03 `gates_exhausted`, `--yes` resets phase-03 (exit 0, its worktree and branch removed).
 * phase-02 removes the markers.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createLegacyRun,
  expectLegacyErrorLine,
  expectLegacySentence,
  type LegacyRun,
  type LegacyRunSnapshot,
  patchState,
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
let worktreeHead: string;
let branchCommit: string;

beforeEach(async () => {
  run = await createLegacyRun();
  before = run.snapshot();
  worktreeHead = run.revParse("HEAD", run.worktree);
  branchCommit = run.revParse(`refs/heads/${run.branch}`);
}, 120_000);

afterEach(() => {
  run.cleanup();
});

function expectRefused(call: RunnerCallResult): void {
  expect(call.code, call.err).toBe(2);
  expect(call.out).toBe("");
  expectLegacySentence(call.err, run);
}

/** The run's files are byte-identical, and phase-03's worktree and branch are where they were. */
function expectUntouched(): void {
  expect(run.snapshot()).toEqual(before);
  expect(existsSync(run.worktree)).toBe(true);
  expect(run.revParse("HEAD", run.worktree)).toBe(worktreeHead);
  expect(run.revParse(`refs/heads/${run.branch}`)).toBe(branchCommit);
  expect(run.lockFiles()).toEqual([]);
  expect(providerSessions).toEqual([]);
}

describe("phax reset-phase refuses a legacy run", { timeout: 120_000 }, () => {
  // ac-legacy-reset-refused
  it("reset-phase phase-03 --yes exits 2 with the legacy sentence and keeps the phase", async () => {
    const call = await run.call(["reset-phase", run.runRef, "phase-03", "--yes"]);

    expectRefused(call);
    expectUntouched();
  });

  // ac-legacy-reset-refused
  it("reset-phase phase-03 --dry-run exits 2 with the legacy sentence instead of a preview", async () => {
    const call = await run.call(["reset-phase", run.runRef, "phase-03", "--dry-run"]);

    expectRefused(call);
    expectUntouched();
  });

  // ac-legacy-reset-refused
  it("a bare reset-phase phase-03 exits 2 with the legacy sentence, before the confirmation refusal (15)", async () => {
    const call = await run.call(["reset-phase", run.runRef, "phase-03"]);

    expect(call.code).not.toBe(15);
    expectRefused(call);
    expectUntouched();
  });

  // ac-legacy-reset-refused
  it("reset-phase phase-03 --yes --json writes one LegacyRunRefusedError line with the run, stamp and release", async () => {
    const call = await run.call(["reset-phase", run.runRef, "phase-03", "--yes", "--json"]);

    expectLegacyErrorLine(call, run);
    expectUntouched();
  });

  // ac-legacy-reset-refused
  it("reset-phase phase-03 --yes refuses a legacy run it would otherwise reset", async () => {
    // The same legacy file, still stamped 0.33.0 without `security` or `providerPriority`, as an
    // earlier-release run interrupted after phase-03 exhausted its gates left it: states
    // reset-phase acts on, so the legacy refusal is all that keeps phase-03's folder, worktree
    // and branch.
    patchState(run.runStatusPath, "interrupted");
    patchState(join(run.runPath, "phase-03", "status.json"), "gates_exhausted");
    before = run.snapshot();

    const call = await run.call(["reset-phase", run.runRef, "phase-03", "--yes"]);

    expectRefused(call);
    expectUntouched();
  });
});
