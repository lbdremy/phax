/**
 * A resume runs with the security mode the run recorded when it started (spec run-state-truth,
 * §5.3, §5.5, §5.9): a run started `--security secure` over an unsafe phax.json resumes secure; a
 * reloaded phax.json that now says `unsafe` or `isolated` is warned about and ignored. Acceptance
 * tests of phase-04, which passes them.
 *
 * Today the resume takes its mode from the run's configuration (its snapshot, or phax.json again
 * under --reload-config): the secure run resumes unsafe, and a reloaded `unsafe` or `isolated`
 * profile is what the resumed sessions are given, with no warning.
 *
 * Every run is a current run made by `phax run` (tests/helpers/recordedRunFixture.ts): three
 * phases, paused as `rate_limited` before phase-02, then resumed with `phax resume <run> --yes`.
 * Sessions are observed through the Backend port's options (`security.mode`), the persisted
 * files through run-status.json's `security` and each phase's security.json.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stampedOverlay } from "../helpers/configLayers.js";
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

/** The phases the resume ran, each with the mode its sessions were given. */
const sessionModes = (): ReadonlyArray<string> =>
  providerSessions.map((s) => `${s.kind} ${s.phase}: ${s.mode}`);

/** The same sessions, each given the secure mode. */
const allSecure = (): ReadonlyArray<string> =>
  providerSessions.map((s) => `${s.kind} ${s.phase}: secure`);

/** The stderr lines warning about the security profile, whatever they say. */
const profileWarnings = (err: string): ReadonlyArray<string> =>
  err.split("\n").filter((line) => line.includes("security.profile") && /warning/i.test(line));

/** The stderr line warning that phax.json's profile is ignored: it names the profile phax.json now
 *  says, the recorded mode, and that a new run is how to change it. The wording is indicative. */
function driftWarning(err: string, current: string, recorded: string): string | undefined {
  return err
    .split("\n")
    .find(
      (line) =>
        line.includes(`"${current}"`) && line.includes(`"${recorded}"`) && /new run/i.test(line),
    );
}

describe("phax resume runs with the recorded security mode", { timeout: 120_000 }, () => {
  // ac-secure-flag-over-unsafe-config
  it("resumes secure a run started --security secure over an unsafe phax.json, with no unsafe banner", async () => {
    run = await createRecordedRun({
      profile: "unsafe",
      homePriority: ["claude-code"],
      runFlags: ["--security", "secure"],
    });
    expect(run.readRunStatus()["security"]).toEqual({ mode: "secure", source: "flag" });

    const resumed = await run.call(["resume", run.runRef, "--yes"]);

    // The resume restarted phase-02 and went on to phase-03, every session secure.
    expect(
      providerSessions.map((s) => s.phase),
      resumed.err,
    ).toContain("phase-03");
    expect(sessionModes()).toEqual(allSecure());
    for (const phase of ["phase-02", "phase-03"]) {
      expect(run.readSecurityJson(phase), phase).toMatchObject({ mode: "secure" });
    }
    expect(resumed.err).not.toContain("UNSAFE MODE");
    expect(run.readRunStatus()["security"]).toEqual({ mode: "secure", source: "flag" });
    // phax.json said unsafe when the run started and says it still: nothing drifted.
    expect(profileWarnings(resumed.err), resumed.err).toEqual([]);
  });

  it("warns of no drift when a reloaded configuration still says what it said when the run started", async () => {
    run = await createRecordedRun({
      profile: "unsafe",
      homePriority: ["claude-code"],
      runFlags: ["--security", "secure"],
    });

    const preview = await run.call(["resume", run.runRef, "--dry-run", "--reload-config"]);

    expect(preview.code, preview.err).toBe(0);
    expect(profileWarnings(preview.err), preview.err).toEqual([]);
  });

  it("names phax.local.json when the profile that drifted is set there", async () => {
    run = await createRecordedRun({ profile: "secure", homePriority: ["claude-code"] });
    writeFileSync(
      join(run.repo, "phax.local.json"),
      `${JSON.stringify(stampedOverlay({ security: { profile: "unsafe" } }), null, 2)}\n`,
    );

    const preview = await run.call(["resume", run.runRef, "--dry-run", "--reload-config"]);

    expect(preview.code, preview.err).toBe(0);
    const warning = driftWarning(preview.err, "unsafe", "secure");
    expect(warning, preview.err).toBeDefined();
    expect(warning).toContain("phax.local.json now says");
    expect(profileWarnings(preview.err)).toHaveLength(1);
  });

  // ac-drift-warned
  it("warns that a reloaded phax.json now says unsafe, keeps the recorded secure mode and starts every session secure", async () => {
    run = await createRecordedRun({ profile: "secure", homePriority: ["claude-code"] });
    expect(run.readRunStatus()["security"]).toEqual({ mode: "secure", source: "config" });
    run.setProfile("unsafe");

    const resumed = await run.call(["resume", run.runRef, "--yes", "--reload-config"]);

    expect(driftWarning(resumed.err, "unsafe", "secure"), resumed.err).toBeDefined();
    expect(
      providerSessions.map((s) => s.phase),
      resumed.err,
    ).toContain("phase-02");
    expect(sessionModes()).toEqual(allSecure());
    expect(run.readRunStatus()["security"]).toEqual({ mode: "secure", source: "config" });
  });

  // ac-isolated-refused
  it("warns that a reloaded phax.json now says isolated and gives every session the secure mode, never isolated", async () => {
    run = await createRecordedRun({
      profile: "secure",
      homePriority: ["claude-code"],
      runFlags: ["--security", "secure"],
    });
    expect(run.readRunStatus()["security"]).toEqual({ mode: "secure", source: "flag" });
    run.setProfile("isolated");

    const resumed = await run.call(["resume", run.runRef, "--yes", "--reload-config"]);

    expect(driftWarning(resumed.err, "isolated", "secure"), resumed.err).toBeDefined();
    expect(
      providerSessions.map((s) => s.phase),
      resumed.err,
    ).toContain("phase-02");
    expect(sessionModes()).toEqual(allSecure());
    expect(run.readRunStatus()["security"]).toEqual({ mode: "secure", source: "flag" });
  });
});
