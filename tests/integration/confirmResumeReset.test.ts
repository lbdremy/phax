/**
 * Acceptance tests of the confirmation convention for `phax resume` and `phax reset-phase`
 * (spec agent-cli-ergonomics): `--dry-run` previews with exit 0 and wins over `--yes`, a call
 * that would act without `--yes` refuses with exit 15 and nothing on stdout (on a terminal or
 * not, as one error line under `--json`), each command's `--json-schema` contract declares 15,
 * and the commands' own refusals run first and keep their codes.
 *
 * Every test drives the real program in its own temporary repository (confirmRunFixture), in
 * process through phaxCall with `process.cwd()` pointed at the fixture, except the two calls
 * that need a real non-terminal stdin, which spawn the CLI with stdin closed.
 *
 * Every test is marked `it.fails`: today `--dry-run` is an unknown option (exit 64) and a call
 * without `--yes` previews with exit 0. The next phase removes the markers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLI_BOUND_MS, CLI_LAUNCHER, boundedSpawn, cliArgs } from "../helpers/boundedSpawn.js";
import { phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { phaxCall } from "../helpers/runnerCall.js";
import {
  type ConfirmRepo,
  createConfirmRepo,
  seedFailedPhaseRun,
  seedInReviewRun,
  seedInterruptedRun,
  snapshotRun,
} from "./helpers/confirmRunFixture.js";

// The phax home is a temporary one (confirmRunFixture calls isolatePhaxHome).
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

// The prompt module: every question it would ask is recorded, and answered by a failure, so a
// call that reads input from the person shows in `prompts.asked`.
const prompts = vi.hoisted(() => ({ asked: [] as string[], layers: 0 }));
vi.mock("../../src/infra/prompt.js", async () => {
  const { Effect, Layer } = await import("effect");
  const { Prompt, PromptError } = await import("../../src/ports/prompt.js");
  const ask = (kind: string, message: string) => {
    prompts.asked.push(`${kind}: ${message}`);
    return Effect.fail(new PromptError({ message: "no prompt in this test" }));
  };
  const ops: import("../../src/ports/prompt.js").PromptOps = {
    text: (opts) => ask("text", opts.message),
    confirm: (opts) => ask("confirm", opts.message),
    select: (opts) => ask("select", opts.message),
    multiselect: (opts) => ask("multiselect", opts.message),
    note: (message) => ask("note", message),
    intro: (message) => ask("intro", message),
    outro: (message) => ask("outro", message),
  };
  return {
    makeClackPromptLayer: () => {
      prompts.layers += 1;
      return Layer.succeed(Prompt, ops);
    },
  };
});

let fixture: ConfirmRepo;
let originalIsTTY: PropertyDescriptor | undefined;

function setStdinTTY(value: boolean): void {
  Object.defineProperty(process.stdin, "isTTY", { value, configurable: true, writable: true });
}

beforeEach(() => {
  fixture = createConfirmRepo();
  vi.spyOn(process, "cwd").mockReturnValue(fixture.repo);
  originalIsTTY = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  prompts.asked = [];
  prompts.layers = 0;
});

afterEach(() => {
  if (originalIsTTY === undefined) delete (process.stdin as { isTTY?: boolean }).isTTY;
  else Object.defineProperty(process.stdin, "isTTY", originalIsTTY);
  vi.restoreAllMocks();
  fixture.cleanup();
});

/** A JSON document a call wrote. */
const parsed = (text: string): unknown => JSON.parse(text);

/** `phax <args>` spawned in the fixture repository, its stdin empty and closed (no terminal). */
function spawnPhax(...args: string[]) {
  return boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
    boundMs: CLI_BOUND_MS,
    cwd: fixture.repo,
    env: phaxHomeEnv(),
  });
}

/** `phax <argv>` in process, stdin a terminal (the runner's io and `process.stdin.isTTY`). */
function onTerminal(argv: ReadonlyArray<string>) {
  setStdinTTY(true);
  return phaxCall(argv, { stdinIsTerminal: true });
}

/** A command's `--json-schema` contract lists an entry with exit 15 in its `errors`. */
async function expectContractDeclares15(command: string): Promise<void> {
  const call = await phaxCall([command, "--json-schema"]);
  expect(call.code).toBe(0);
  expect(parsed(call.out)).toMatchObject({
    errors: expect.arrayContaining([expect.objectContaining({ exit: 15 })]),
  });
}

describe("phax resume and phax reset-phase confirmation", () => {
  it("resume-dry-run: resume --dry-run --json previews phase-03 with exit 0 and changes nothing", async () => {
    const run = seedInterruptedRun(fixture);
    const before = snapshotRun(fixture, run);

    const call = await phaxCall(["resume", "garden-sync", "--dry-run", "--json"]);

    expect(call.code).toBe(0);
    expect(parsed(call.out)).toMatchObject({
      outcome: { kind: "preview", nextPhaseId: "phase-03" },
    });
    expect(snapshotRun(fixture, run)).toEqual(before);
    expect(before.lockExists).toBe(false);
  });

  it("reset-dry-run: reset-phase --dry-run prints the would-reset line with exit 0 and keeps the phase", async () => {
    const run = seedFailedPhaseRun(fixture);
    const before = snapshotRun(fixture, run);
    expect(before).toMatchObject({ worktreeExists: true, branchExists: true });

    const call = await phaxCall(["reset-phase", "garden-sync", "phase-02", "--dry-run"]);

    expect(call.code).toBe(0);
    expect(call.out).toContain("Would reset phase `phase-02`");
    expect(call.out).not.toContain("Pass --yes to proceed");
    expect(snapshotRun(fixture, run)).toEqual(before);
  });

  it("dry-run-beats-yes: reset-phase --dry-run --yes answers the preview and resets nothing", async () => {
    const run = seedFailedPhaseRun(fixture);
    const before = snapshotRun(fixture, run);

    const call = await phaxCall([
      "reset-phase",
      "garden-sync",
      "phase-02",
      "--dry-run",
      "--yes",
      "--json",
    ]);

    expect(call.code).toBe(0);
    expect(parsed(call.out)).toMatchObject({ outcome: { kind: "preview" } });
    expect(snapshotRun(fixture, run)).toEqual(before);
    expect(before).toMatchObject({ worktreeExists: true, branchExists: true });
  });

  it("resume-no-terminal: resume without --yes and without a terminal exits 15 with empty stdout", () => {
    const run = seedInterruptedRun(fixture);
    const before = snapshotRun(fixture, run);

    const result = spawnPhax("resume", "garden-sync");

    expect(result.status).toBe(15);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("--yes");
    expect(result.stderr).toContain("--dry-run");
    expect(snapshotRun(fixture, run)).toEqual(before);
  }, 30_000);

  it("reset-no-terminal: reset-phase without --yes and without a terminal exits 15 and keeps the phase", () => {
    const run = seedFailedPhaseRun(fixture);
    const before = snapshotRun(fixture, run);

    const result = spawnPhax("reset-phase", "garden-sync", "phase-02");

    expect(result.status).toBe(15);
    expect(result.stderr).toContain("--yes");
    expect(snapshotRun(fixture, run)).toEqual(before);
    expect(before).toMatchObject({ worktreeExists: true, branchExists: true });
  }, 30_000);

  it("terminal-refuses: resume on a terminal without --yes refuses with 15 and never prompts", async () => {
    const run = seedInterruptedRun(fixture);
    const before = snapshotRun(fixture, run);

    const call = await onTerminal(["resume", "garden-sync"]);

    expect(call.code).toBe(15);
    expect(call.err).toContain("--yes");
    expect(call.err).toContain("--dry-run");
    expect(prompts.asked).toEqual([]);
    expect(prompts.layers).toBe(0);
    expect(call.stdinReads).toBe(0);
    expect(snapshotRun(fixture, run)).toEqual(before);
  });

  it("json-refusal: resume --json without --yes writes one error line with exit 15 and nothing on stdout", async () => {
    const run = seedInterruptedRun(fixture);
    const before = snapshotRun(fixture, run);

    const call = await onTerminal(["resume", "garden-sync", "--json"]);

    expect(call.code).toBe(15);
    expect(call.out).toBe("");
    expect(call.errLines).toHaveLength(1);
    expect(parsed(call.errLines[0] ?? "")).toMatchObject({ kind: "error", exit: 15 });
    expect(snapshotRun(fixture, run)).toEqual(before);
  });

  it("contract-lists-15: the resume contract declares an error with exit 15", async () => {
    await expectContractDeclares15("resume");
  });

  it("contract-lists-15: the reset-phase contract declares an error with exit 15", async () => {
    await expectContractDeclares15("reset-phase");
  });

  it("checks-before-15: an unknown run keeps exit 1 and a run in review keeps already-in-review", async () => {
    seedInReviewRun(fixture);

    // Without --yes, on a terminal: the command's own checks answer before any refusal.
    const unknown = await onTerminal(["resume", "nope"]);
    expect(unknown.code).toBe(1);
    expect(unknown.err).toContain("run `example.nope` is not found");

    const inReview = await onTerminal(["resume", "done", "--json"]);
    expect(inReview.code).toBe(0);
    expect(parsed(inReview.out)).toMatchObject({ outcome: { kind: "already-in-review" } });

    // And before the preview: --dry-run keeps the same codes (today --dry-run is refused
    // as an unknown option, exit 64).
    const unknownPreview = await onTerminal(["resume", "nope", "--dry-run"]);
    expect(unknownPreview.code).toBe(1);
    expect(unknownPreview.err).toContain("run `example.nope` is not found");

    const inReviewPreview = await onTerminal(["resume", "done", "--dry-run", "--json"]);
    expect(inReviewPreview.code).toBe(0);
    expect(parsed(inReviewPreview.out)).toMatchObject({ outcome: { kind: "already-in-review" } });
  });

  it("checks-before-15: a run its run preflight refuses keeps exit 11 without --yes and with --dry-run", async () => {
    // phase-03 declares an acceptance phase, and phax.json configures no "acceptance" provider:
    // `--yes` would refuse it with 11, so neither the refusal nor the preview may promise it.
    const run = seedInterruptedRun(fixture, {
      phase03HeaderLines: [
        "**Acceptance phase:** yes",
        "**Acceptance test files:** `src/garden.ts`",
      ],
    });
    const before = snapshotRun(fixture, run);

    const unconfirmed = await onTerminal(["resume", "garden-sync"]);
    expect(unconfirmed.code).toBe(11);
    expect(unconfirmed.err).toContain("Acceptance preflight failed");
    expect(unconfirmed.err).not.toContain("--dry-run to preview");

    const preview = await onTerminal(["resume", "garden-sync", "--dry-run"]);
    expect(preview.code).toBe(11);
    expect(preview.out).toBe("");
    expect(preview.err).toContain("Acceptance preflight failed");

    const confirmed = await onTerminal(["resume", "garden-sync", "--yes"]);
    expect(confirmed.code).toBe(11);
    expect(snapshotRun(fixture, run)).toEqual(before);
    expect(before.lockExists).toBe(false);
  });

  it("checks-before-15: a run whose plan.md is gone keeps exit 2 without --yes and with --dry-run", async () => {
    const run = seedInterruptedRun(fixture, { withoutPlanMd: true });
    const before = snapshotRun(fixture, run);

    const unconfirmed = await onTerminal(["resume", "garden-sync"]);
    expect(unconfirmed.code).toBe(2);
    expect(unconfirmed.err).toContain("plan.md");

    const preview = await onTerminal(["resume", "garden-sync", "--dry-run"]);
    expect(preview.code).toBe(2);
    expect(preview.out).toBe("");

    expect(snapshotRun(fixture, run)).toEqual(before);
  });
});
