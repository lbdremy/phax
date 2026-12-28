/**
 * Resuming a run that recorded `unsafe` prints the unsafe banner `phax run` prints, on stderr (as
 * `note` lines under `--json`), before the restarted phase starts, on `--dry-run` and on `--yes`;
 * a bare `phax resume <run>`, refused for want of `--yes` (exit 15), prints nothing else (spec
 * run-state-truth, unsafe-banner-resume, ac-unsafe-banner). `phax run`'s banner is the same bytes
 * it was before it moved to src/cli/unsafeBanner.ts.
 *
 * The runs are current runs made by `phax run` (tests/helpers/recordedRunFixture.ts), paused as
 * `rate_limited` before phase-02.
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UNSAFE_BANNER } from "../../src/cli/unsafeBanner.js";
import { confirmationRequiredMessage } from "../../src/domain/confirmation.js";
import {
  createRecordedRun,
  providerSessions,
  type RecordedRun,
} from "../helpers/recordedRunFixture.js";
import { MESSAGE_FORMAT } from "../helpers/messageLines.js";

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

/** The banner exactly as `phax run` printed it before it moved (src/cli/definitions/run.ts). */
const BANNER_BEFORE_THE_MOVE = [
  "",
  "┌─────────────────────────────────────────────────────────────┐",
  "│  ⚠️  UNSAFE MODE — HOST UNRESTRICTED                               │",
  "│                                                                 │",
  "│  Running in unsafe mode grants the agent full host access:     │",
  "│    • Full filesystem read/write (including ~/.ssh, /etc)       │",
  "│    • Unrestricted network access                               │",
  "│    • MCP servers can connect to any endpoint                  │",
  "│    • Shell commands run with full user permissions             │",
  "│                                                                 │",
  "│  THIS IS NOT RECOMMENDED for untrusted prompts or code.        │",
  "│  Use --security secure (the default) for provider-native      │",
  "│  sandboxing, or wait for the future external-sandbox mode.     │",
  "│                                                                 │",
  "│  Set security.profile in phax.json to change the default.       │",
  "└─────────────────────────────────────────────────────────────┘",
  "",
].join("\n");

/** The banner's lines as `--json` writes them: one note line each, as the text form writes them
 *  one per line (the text's last newline ends its last line). */
const bannerNotes = (): ReadonlyArray<string> =>
  UNSAFE_BANNER.replace(/\n$/, "")
    .split("\n")
    .map((text) => JSON.stringify({ $schema: MESSAGE_FORMAT, kind: "note", text }));

/** Whether `lines` hold `block` as consecutive lines. */
function holdsBlock(lines: ReadonlyArray<string>, block: ReadonlyArray<string>): boolean {
  return lines.some((_, i) => block.every((line, j) => lines[i + j] === line));
}

const unsafeRun = () =>
  createRecordedRun({
    profile: "secure",
    homePriority: ["claude-code"],
    runFlags: ["--security", "unsafe"],
  });

describe("phax run's unsafe banner after the move", () => {
  it("is the same bytes phax run printed before", () => {
    expect(UNSAFE_BANNER).toBe(BANNER_BEFORE_THE_MOVE);
  });
});

describe("phax resume prints the unsafe banner of an unsafe run", { timeout: 120_000 }, () => {
  // ac-unsafe-banner
  it("prints the banner on stderr on --dry-run", async () => {
    run = await unsafeRun();
    expect(run.readRunStatus()["security"]).toEqual({ mode: "unsafe", source: "flag" });

    const preview = await run.call(["resume", run.runRef, "--dry-run"]);

    expect(preview.code, preview.err).toBe(0);
    expect(preview.err).toContain(UNSAFE_BANNER);
    expect(preview.out).not.toContain("UNSAFE MODE");
    expect(preview.outLines).toContain("security: unsafe (recorded at start, from --security)");
  });

  // ac-unsafe-banner
  it("prints the banner as note lines on --yes --json, before the restarted phase starts", async () => {
    run = await unsafeRun();

    const resumed = await run.call(["resume", run.runRef, "--yes", "--json"]);

    expect(resumed.code, resumed.err).toBe(0);
    expect(holdsBlock(resumed.errLines, bannerNotes())).toBe(true);
    expect(resumed.out).not.toContain("UNSAFE MODE");
    // The banner comes first, ahead of the line naming where the run resumes.
    const bannerAt = resumed.errLines.findIndex((l) => l.includes("UNSAFE MODE"));
    const resumeAt = resumed.errLines.findIndex((l) => l.includes("would resume from phase 2"));
    expect(bannerAt).toBeGreaterThanOrEqual(0);
    expect(resumeAt).toBeGreaterThan(bannerAt);
    expect(providerSessions.some((s) => s.phase === "phase-02")).toBe(true);
    expect(providerSessions.every((s) => s.mode === "unsafe")).toBe(true);
  });

  // ac-unsafe-banner
  it("prints nothing on a bare resume, refused with exit 15", async () => {
    run = await unsafeRun();
    const before = readFileSync(run.runStatusPath);

    const bare = await run.call(["resume", run.runRef]);

    expect(bare.code).toBe(15);
    expect(bare.out).toBe("");
    expect(bare.err).not.toContain("UNSAFE MODE");
    // The program's own `phax home:` line aside, the refusal is all stderr holds.
    expect(bare.errLines.filter((l) => !l.startsWith("phax home: "))).toEqual([
      `✗ ${confirmationRequiredMessage("resume", `resume "${run.runRef}" from phase 2: phase-02`)}`,
    ]);
    expect(providerSessions).toHaveLength(0);
    expect(readFileSync(run.runStatusPath).equals(before)).toBe(true);
  });

  it("prints no banner for a secure run", async () => {
    run = await createRecordedRun({ profile: "secure", homePriority: ["claude-code"] });

    const preview = await run.call(["resume", run.runRef, "--dry-run"]);

    expect(preview.code, preview.err).toBe(0);
    expect(preview.err).not.toContain("UNSAFE MODE");
  });
});
