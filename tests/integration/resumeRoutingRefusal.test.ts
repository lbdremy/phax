/**
 * A resume refuses a routing configuration it cannot load, with the fresh run's sentence and exit
 * 2, and resumes no phase. Acceptance test of the cleared-plan migration (phase-07 passes it).
 *
 * Today `phax resume` falls back to the default routing when the home's model-routing.json does
 * not decode, and goes on to resume the run.
 *
 * The interrupted run is built through `phax run` only: phaxCall runs phax's whole program through
 * the runner from a temporary git repository with a separate temporary state root and a temporary
 * PHAX_HOME. The fake provider writes phase-01's planned file and handoff, so phase-01 commits,
 * then hits a rate limit on phase-02's first session, which pauses the run there. Only then is a
 * model-routing.json that parses but does not decode written into the home.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Effect, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { AgentInvocationError, RateLimitError } from "../../src/domain/errors.js";
import type { AgentRunOptions, BackendOps } from "../../src/ports/backend.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";
import {
  createPreflightRepo,
  git,
  type PreflightRepo,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";

/** Every agent session the fake provider was asked for, by phase and kind. */
const sessions = vi.hoisted(() => [] as string[]);

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// No provider CLI is reachable: every session is played by `pausingBackend`.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const effect = await import("effect");
  const { Backend } = await import("../../src/ports/backend.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn(() => effect.Layer.succeed(Backend, pausingBackend())),
  };
});

const HANDOFF = [
  "## What was delivered",
  "- The step.",
  "## Key decisions and why",
  "- None.",
  "## Exact locations (file paths and exported names)",
  "- src/",
  "## What the next phase needs to know",
  "- Nothing.",
  "",
].join("\n");

const phaseOf = (options: AgentRunOptions): string =>
  basename(options.phaseFolderPath ?? options.cwd);

/** phase-01's session writes its planned file and its resume the handoff; phase-02's first
 *  session hits a rate limit. Every session asked for is recorded in `sessions`. */
function pausingBackend(): BackendOps {
  const unused = () => Effect.fail(new AgentInvocationError({ message: "not played here" }));
  return {
    runAgent: (_prompt, options) => {
      const phase = phaseOf(options);
      sessions.push(`run ${phase}`);
      if (phase !== "phase-01") {
        return Effect.fail(
          new RateLimitError({
            message: "rate limited",
            rawMessage: "429 rate limited",
            phaseId: phase,
          }),
        );
      }
      return Effect.sync(() => {
        mkdirSync(join(options.cwd, "src"), { recursive: true });
        writeFileSync(join(options.cwd, "src", "step-01.ts"), "export const step = 1;\n");
        return {
          sessionId: Result.getOrThrow(decodeClaudeSessionId("S-01")),
          outputPath: "",
          finalText: "",
          structured: null,
        };
      });
    },
    resumeAgentSession: (sessionId, _prompt, options) => {
      sessions.push(`resume ${phaseOf(options)}`);
      return Effect.sync(() => {
        writeFileSync(join(options.cwd, ".phax-context", "phase-handoff.md"), HANDOFF);
        return { sessionId, outputPath: "", finalText: "", structured: null };
      });
    },
    complete: unused,
    confinementRefusal: () => Effect.succeed(null),
    probe: unused,
    captureTranscript: () =>
      Effect.succeed({ status: "missing", reason: "not-found", detail: "not played here" }),
  };
}

/** The JSON object the file at `path` holds. */
function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

let roots: PreflightRepo | undefined;
let home: string | undefined;
let origCwd: string;
let isolation: ReturnType<typeof isolatePhaxHome>;

beforeEach(() => {
  origCwd = process.cwd();
  isolation = isolatePhaxHome();
  sessions.length = 0;
});

afterEach(() => {
  process.chdir(origCwd);
  removePreflightRepo(roots);
  removeTempDir(home);
  roots = undefined;
  home = undefined;
  isolation.restore();
});

describe("phax resume with a routing configuration it cannot load", { timeout: 120_000 }, () => {
  // ac-resume-routing
  it("refuses with the fresh run's sentence and exit 2, and resumes no phase", async () => {
    const r = createPreflightRepo({
      plan: { phases: [{}, {}] },
      files: { ".gitignore": ".phax-context/\n" },
    });
    roots = r;
    home = realpathSync(mkdtempSync(join(tmpdir(), "phax-resume-routing-home-")));
    process.chdir(r.repo);
    const runKey = `${r.namespace}.foo`;
    const runPath = join(r.stateRoot, "runs", runKey);
    const phase02Worktree = join(r.stateRoot, "worktrees", runKey, "phase-02");

    // The run, paused at phase-02 after phase-01 committed.
    const paused = await phaxCall(["run", "--plan", "plan.md"], { env: { PHAX_HOME: home } });
    expect(paused.code, paused.err).not.toBe(0);
    expect(readJson(join(runPath, "phase-01", "status.json"))).toMatchObject({
      state: "cleaned_up",
    });
    expect(sessions).toContain("run phase-02");
    const phaxBranches = git(["branch", "--list", "phax/*"], r.repo);
    const worktrees = git(["worktree", "list", "--porcelain"], r.repo);
    // The pause leaves phase-02's worktree and branch where the rate limit stopped it.
    expect(existsSync(phase02Worktree)).toBe(true);
    const phase02Status = readFileSync(join(runPath, "phase-02", "status.json"), "utf8");
    expect(readJson(join(runPath, "run-status.json"))).toMatchObject({ state: "rate_limited" });
    sessions.length = 0;

    // A routing table that parses but does not decode.
    writeFileSync(join(home, "model-routing.json"), "[]\n");
    const resumed = await phaxCall(["resume", runKey, "--yes"], { env: { PHAX_HOME: home } });

    expect(resumed.code).toBe(2);
    expect(resumed.err).toMatch(/^Failed to load routing config: \S/m);
    // No phase resumed: no session reached the provider, phase-02's status, worktree and branch
    // are as the pause left them, and no worktree or branch appeared.
    expect(sessions).toEqual([]);
    expect(readFileSync(join(runPath, "phase-02", "status.json"), "utf8")).toBe(phase02Status);
    expect(git(["branch", "--list", "phax/*"], r.repo)).toBe(phaxBranches);
    expect(git(["worktree", "list", "--porcelain"], r.repo)).toBe(worktrees);
  });
});
