/**
 * Every other run-status write entry refuses a run started by an earlier release (spec
 * run-state-truth, ac-legacy-writers-refused). Beyond `phax resume`, `phax reset-phase` and
 * `phax archive`, run-status.json is written by:
 *
 * - `dispatch` (src/app/dispatcher.ts), the entry behind executePlan, fixLoop,
 *   handoffGeneration, commit, closeStop, interactiveStop, cleanup and finalReview: a run event
 *   whose transition writes the run state (`RunFailed`, `RunInterruptRequested`) fails with
 *   `LegacyRunRefusedError` (exit 2);
 * - `recordGateProfileInRunStatus` (src/app/gates.ts): fails with `LegacyRunRefusedError`;
 * - the interrupt handler's `syncSaveInterruptedRun` (src/cli/interruptHandler.ts): it runs in a
 *   signal handler and never throws, so it saves nothing (answers null) on a legacy run whose
 *   state is `running`, the only state it writes.
 *
 * Each leaves run-status.json and every other file of the run byte-identical.
 *
 * The run is the legacy-run fixture: built through `phax run`, paused as `rate_limited` at
 * phase-03, its run-status.json rewritten as a 0.33.0 file with no `security` and no
 * `providerPriority`.
 *
 * Every test is marked `it.fails`: today the file is this release's own shape, so each entry
 * writes it. phase-02 removes the markers.
 */
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { Effect, Layer, Predicate, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dispatch } from "../../src/app/dispatcher.js";
import { recordGateProfileInRunStatus } from "../../src/app/gates.js";
import { exitCodeForError } from "../../src/cli/commands/runLayers.js";
import { syncSaveInterruptedRun } from "../../src/cli/interruptHandler.js";
import { decodePhaseId, decodeRunId } from "../../src/domain/branded.js";
import type { PhaxEvent } from "../../src/domain/events.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import {
  createLegacyRun,
  type LegacyRun,
  type LegacyRunSnapshot,
  patchState,
  providerSessions,
} from "../helpers/legacyRunFixture.js";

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

const LEGACY_TAG = "LegacyRunRefusedError";

let run: LegacyRun;
let before: LegacyRunSnapshot;

beforeEach(async () => {
  run = await createLegacyRun();
  before = run.snapshot();
}, 120_000);

afterEach(() => {
  run.cleanup();
});

/** The layers a run-status write entry reaches: the real file system and git, no shell command,
 *  no telemetry. */
const writerLayers = Layer.mergeAll(
  NodeFileSystemLayer,
  NodeGitLayer,
  makeFakeShell().layer,
  NoopSystemTelemetryLayer,
);

/** A run event on phase-03 of the legacy run. */
function runEvent(type: "RunFailed" | "RunInterruptRequested"): PhaxEvent {
  const base = {
    eventId: randomUUID(),
    occurredAt: "2026-12-08T10:00:00.000Z",
    run: Result.getOrThrow(decodeRunId(run.shortName)),
    phase: Result.getOrThrow(decodePhaseId("phase-03")),
  };
  return type === "RunFailed" ? { type, ...base, cause: "the provider failed" } : { type, ...base };
}

/** `effect` failed with the legacy refusal, which exits 2. */
async function expectLegacyRefused(effect: Effect.Effect<unknown, unknown>): Promise<void> {
  const result = await Effect.runPromise(Effect.result(effect));
  expect(Result.isFailure(result), "the write entry refused the legacy run").toBe(true);
  if (Result.isSuccess(result)) return;
  expect(
    Predicate.isTagged(result.failure, LEGACY_TAG),
    `failed with ${String(result.failure)}`,
  ).toBe(true);
  expect(exitCodeForError(result.failure)).toBe(2);
}

interface WriteEntry {
  readonly name: string;
  readonly write: () => Effect.Effect<unknown, unknown>;
}

const WRITE_ENTRIES: readonly WriteEntry[] = [
  {
    name: "dispatch RunFailed (the run event executePlan and its loops dispatch on a failure)",
    write: () =>
      dispatch(runEvent("RunFailed"), {
        runPath: run.runPath,
        shortName: run.shortName,
        phaseFolderPath: join(run.runPath, "phase-03"),
        phaseId: "phase-03",
      }).pipe(Effect.provide(writerLayers)),
  },
  {
    name: "dispatch RunInterruptRequested (the run event an interrupted use case dispatches)",
    write: () =>
      dispatch(runEvent("RunInterruptRequested"), {
        runPath: run.runPath,
        shortName: run.shortName,
        phaseFolderPath: join(run.runPath, "phase-03"),
        phaseId: "phase-03",
      }).pipe(Effect.provide(writerLayers)),
  },
  {
    name: "recordGateProfileInRunStatus",
    write: () =>
      recordGateProfileInRunStatus(run.runPath, "standard").pipe(
        Effect.provide(NodeFileSystemLayer),
      ),
  },
];

describe("every other run-status write entry refuses a legacy run", { timeout: 120_000 }, () => {
  for (const entry of WRITE_ENTRIES) {
    // ac-legacy-writers-refused
    it.fails(`${entry.name} fails with ${LEGACY_TAG} and writes nothing`, async () => {
      await expectLegacyRefused(entry.write());

      expect(run.snapshot()).toEqual(before);
      expect(providerSessions).toEqual([]);
    });
  }

  // ac-legacy-writers-refused
  it.fails("the interrupt handler saves nothing on a legacy run that was running", async () => {
    // The handler writes only a running run: the legacy file, still stamped 0.33.0 without
    // `security` or `providerPriority`, as an interrupted earlier-release resume left it.
    patchState(run.runStatusPath, "running");
    const running = run.snapshot();

    const saved = syncSaveInterruptedRun({
      namespace: run.namespace,
      shortName: run.shortName,
      stateRoot: run.stateRoot,
    });

    expect(saved).toBeNull();
    expect(run.snapshot()).toEqual(running);
  });
});
