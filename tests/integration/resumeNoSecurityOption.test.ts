/**
 * `phax resume` has no `--security` option: a resume runs with the mode the run recorded, and a
 * call given `--security` is refused by the runner with exit 64 before anything is read, leaving
 * run-status.json byte-identical (spec run-state-truth, ac-no-security-option).
 *
 * The run is a current run made by `phax run` (tests/helpers/recordedRunFixture.ts), paused as
 * `rate_limited` before phase-02.
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseJsonObject } from "../helpers/legacyRunFixture.js";
import {
  createRecordedRun,
  providerSessions,
  type RecordedRun,
} from "../helpers/recordedRunFixture.js";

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

describe("phax resume refuses --security", { timeout: 120_000 }, () => {
  // ac-no-security-option
  it("exits 64 with an unknown-option error and changes nothing", async () => {
    run = await createRecordedRun({ profile: "secure", homePriority: ["claude-code"] });
    const before = readFileSync(run.runStatusPath);

    const refused = await run.call(["resume", run.runRef, "--yes", "--security", "unsafe"]);

    expect(refused.code).toBe(64);
    expect(refused.out).toBe("");
    expect(refused.errLines[0]).toBe("error: unknown option '--security'");
    expect(refused.err).not.toContain("UNSAFE MODE");
    expect(providerSessions).toHaveLength(0);
    expect(readFileSync(run.runStatusPath).equals(before)).toBe(true);
  });

  // ac-no-security-option
  it("writes one refused line under --json and changes nothing", async () => {
    run = await createRecordedRun({ profile: "secure", homePriority: ["claude-code"] });
    const before = readFileSync(run.runStatusPath);

    const refused = await run.call([
      "resume",
      run.runRef,
      "--yes",
      "--security",
      "unsafe",
      "--json",
    ]);

    expect(refused.code).toBe(64);
    expect(refused.out).toBe("");
    expect(refused.errLines).toHaveLength(1);
    const line = parseJsonObject(refused.errLines[0] ?? "");
    expect(line).toMatchObject({ kind: "refused", exit: 64 });
    expect(String(line["text"]).split("\n")[0]).toBe("error: unknown option '--security'");
    expect(providerSessions).toHaveLength(0);
    expect(readFileSync(run.runStatusPath).equals(before)).toBe(true);
  });
});
