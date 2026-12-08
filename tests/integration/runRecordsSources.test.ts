/**
 * `phax run` records the security mode and the provider priority it started with, and where each
 * came from (spec run-state-truth, ac-run-records-sources): `security` is the configured profile
 * (`source: "config"`) or `--security` (`"flag"`); `providerPriority` is the home's
 * model-routing.json list (`"model-routing"`) or `--provider-priority` (`"flag"`).
 *
 * Each case runs phax's whole program in process from a temporary git repository (phax.json
 * `security.profile: "secure"`, a one-phase plan), with a temporary PHAX_HOME whose
 * model-routing.json lists `codex-cli` then `claude-code`, and temporary CODEX_HOME and VIBE_HOME.
 * The fake provider hits a rate limit on the first session, so the run pauses as `rate_limited`
 * at phase-01 after the dispatcher has written run-status.json again: the recorded values are
 * the ones the run kept. Nothing reads ~/.phax, ~/.claude, ~/.codex, ~/.vibe or the global git
 * config.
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
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MODEL_ROUTING } from "../../src/domain/routing/defaults.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { parseJsonObject } from "../helpers/legacyRunFixture.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";
import {
  createPreflightRepo,
  type PreflightRepo,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// No provider CLI is reachable: the first session of any provider hits a rate limit.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const { Effect, Layer } = await import("effect");
  const { Backend } = await import("../../src/ports/backend.js");
  const { AgentInvocationError, RateLimitError } = await import("../../src/domain/errors.js");
  const unused = () => Effect.fail(new AgentInvocationError({ message: "not played here" }));
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn(() =>
      Layer.succeed(Backend, {
        runAgent: () =>
          Effect.fail(
            new RateLimitError({
              message: "rate limited",
              rawMessage: "429 rate limited",
              phaseId: "phase-01",
            }),
          ),
        resumeAgentSession: unused,
        complete: unused,
        confinementRefusal: () => Effect.succeed(null),
        probe: unused,
        captureTranscript: () =>
          Effect.succeed({
            status: "missing" as const,
            reason: "not-found" as const,
            detail: "not played here",
          }),
      }),
    ),
  };
});

/** The home's routing list: not the built-in one, so the recorded list is the file's. */
const HOME_PRIORITY = ["codex-cli", "claude-code"] as const;

let repo: PreflightRepo | undefined;
let homes: string;
let env: Readonly<Record<string, string>>;
let restore: () => void;

beforeEach(() => {
  const restoreGit = isolateGit();
  const isolation = isolatePhaxHome();
  const origCwd = process.cwd();
  homes = realpathSync(mkdtempSync(join(tmpdir(), "phax-run-records-homes-")));
  const phaxHome = join(homes, "phax");
  const codexHome = join(homes, "codex");
  const vibeHome = join(homes, "vibe");
  for (const dir of [phaxHome, codexHome, vibeHome]) mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(phaxHome, "model-routing.json"),
    JSON.stringify({ ...DEFAULT_MODEL_ROUTING, providerPriority: HOME_PRIORITY }, null, 2),
  );
  env = { PHAX_HOME: phaxHome, CODEX_HOME: codexHome, VIBE_HOME: vibeHome };
  repo = createPreflightRepo({
    config: { security: { profile: "secure" } },
    files: { ".gitignore": ".phax-context/\n" },
  });
  process.chdir(repo.repo);
  restore = () => {
    process.chdir(origCwd);
    removePreflightRepo(repo);
    removeTempDir(homes);
    isolation.restore();
    restoreGit();
  };
});

afterEach(() => {
  restore();
});

/** The run's run-status.json once `phax run` with `flags` has paused. */
async function runAndRead(flags: ReadonlyArray<string>): Promise<Record<string, unknown>> {
  if (repo === undefined) throw new Error("no repository");
  const call = await phaxCall(["run", "--plan", "plan.md", ...flags], { env });
  const path = join(repo.stateRoot, "runs", `${repo.namespace}.foo`, "run-status.json");
  if (!existsSync(path)) {
    throw new Error(`phax run left no run-status.json (exit ${call.code}):\n${call.err}`);
  }
  const status = parseJsonObject(readFileSync(path, "utf8"));
  expect(status["state"], call.err).toBe("rate_limited");
  expect(status["$schema"]).toBe(currentSchemaUrl("run-status"));
  return status;
}

describe("phax run records its mode and priority with their sources", { timeout: 120_000 }, () => {
  // ac-run-records-sources
  it("records the configured mode and the home's routing list when no flag names them", async () => {
    const status = await runAndRead([]);

    expect(status["security"]).toEqual({ mode: "secure", source: "config" });
    expect(status["providerPriority"]).toEqual({
      providers: [...HOME_PRIORITY],
      source: "model-routing",
    });
  });

  // ac-run-records-sources
  it("records the flags' mode and priority when --security and --provider-priority name them", async () => {
    const status = await runAndRead(["--security", "secure", "--provider-priority", "claude-code"]);

    expect(status["security"]).toEqual({ mode: "secure", source: "flag" });
    expect(status["providerPriority"]).toEqual({ providers: ["claude-code"], source: "flag" });
  });

  it("records the unsafe mode --security names over the configured secure one", async () => {
    const status = await runAndRead(["--security", "unsafe"]);

    expect(status["security"]).toEqual({ mode: "unsafe", source: "flag" });
    expect(status["providerPriority"]).toEqual({
      providers: [...HOME_PRIORITY],
      source: "model-routing",
    });
  });
});
