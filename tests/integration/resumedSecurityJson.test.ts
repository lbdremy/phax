/**
 * A resumed session rewrites its phase's security.json with what it was given (spec
 * run-state-truth, ac-resumed-security-json): a phase paused as `gates_exhausted`, resumed with
 * `--reload-config` after phax.json gained a `security.filesystem.allowWrite` path, starts its fix
 * session with a security.json that lists the path, names the session's provider, and keeps the
 * `stop` section it held byte-equal. Acceptance test of phase-06, which passes it.
 *
 * Today security.json is written only when a phase is entered fresh: the resumed fix session is
 * given the reloaded path, but its phase's security.json still holds what the first session was
 * given.
 *
 * The run is made by `phax run` only: phaxCall runs phax's whole program through the runner from a
 * temporary git repository (createPreflightRepo, with a separate temporary state root), with a
 * temporary PHAX_HOME (model-routing.json, providers.json), temporary CODEX_HOME and VIBE_HOME,
 * HOME moved to a temporary home and git isolated from the person's configuration. Its one phase
 * writes its planned file, then its gate step (a script that passes only once the test says so)
 * fails until the fix loop's one attempt is spent, which pauses the run with the phase
 * `gates_exhausted`. The fake provider reads the phase's security.json when each session is asked
 * for.
 */
import {
  chmodSync,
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
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { AgentInvocationError } from "../../src/domain/errors.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import { persistSessionId } from "../../src/infra/providers/sessionWriter.js";
import type { AgentRunOptions, BackendOps } from "../../src/ports/backend.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { parseJsonObject } from "../helpers/legacyRunFixture.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { createPreflightRepo, git, removePreflightRepo } from "./helpers/preflightRepo.js";

/** One agent session the fake provider was asked for. */
interface Session {
  readonly kind: "run" | "resume";
  readonly phase: string;
  /** The provider phax routed the session to. */
  readonly provider: string;
  /** The writable paths phax gave the session. */
  readonly allowWrite: ReadonlyArray<string>;
  /** The phase's security.json when the session was asked for, or null when it had none. */
  readonly securityJson: string | null;
}

/** Every agent session the fake provider was asked for, in order. */
const sessions = vi.hoisted(() => [] as Session[]);

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// No provider CLI is reachable: every session is played by `fakeBackend`. Every other operation
// of the Backend port is the real backend's.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const { Effect: E, Layer } = await import("effect");
  const { Backend } = await import("../../src/ports/backend.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn((...args: Parameters<typeof actual.makeNodeBackendLayer>) =>
      Layer.effect(
        Backend,
        E.map(Backend, (real): BackendOps => ({ ...real, ...fakeBackend() })),
      ).pipe(Layer.provide(actual.makeNodeBackendLayer(...args))),
    ),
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

const phaseFolderOf = (options: AgentRunOptions): string => options.phaseFolderPath ?? options.cwd;

function record(kind: Session["kind"], options: AgentRunOptions): void {
  const security = join(phaseFolderOf(options), "security.json");
  sessions.push({
    kind,
    phase: basename(phaseFolderOf(options)),
    provider: options.provider,
    allowWrite: options.security.filesystem.allowWrite,
    securityJson: existsSync(security) ? readFileSync(security, "utf8") : null,
  });
}

/** A first session writes the phase's planned file; a resumed one writes the handoff. */
function fakeBackend(): Pick<
  BackendOps,
  "runAgent" | "resumeAgentSession" | "complete" | "probe" | "captureTranscript"
> {
  const unused = () => Effect.fail(new AgentInvocationError({ message: "not played here" }));
  return {
    runAgent: (_prompt, options) => {
      record("run", options);
      const sessionId = Result.getOrThrow(decodeClaudeSessionId("S-01"));
      return Effect.promise(async () => {
        mkdirSync(join(options.cwd, "src"), { recursive: true });
        writeFileSync(join(options.cwd, "src", "step-01.ts"), "export const step = 1;\n");
        // As a provider adapter does while the session streams, so a resume finds it.
        await persistSessionId(sessionId, phaseFolderOf(options));
        return { sessionId, outputPath: "", finalText: "", structured: null };
      });
    },
    resumeAgentSession: (sessionId, _prompt, options) => {
      record("resume", options);
      return Effect.sync(() => {
        writeFileSync(join(options.cwd, ".phax-context", "phase-handoff.md"), HANDOFF);
        return { sessionId, outputPath: "", finalText: "", structured: null };
      });
    },
    complete: unused,
    probe: unused,
    captureTranscript: () =>
      Effect.succeed({ status: "missing", reason: "not-found", detail: "not played here" }),
  };
}

/** The `stop` section a closed stop leaves in security.json, set by hand. */
const CLOSED_STOP = {
  cause: "held",
  personWork: "outside-phax-enforcement",
  turns: [
    {
      turn: "first-turn-01",
      kind: "first-turn",
      narrowing: "read-only-tools",
      agentCommands: [],
    },
  ],
};

const readJson = (path: string): Record<string, unknown> =>
  parseJsonObject(readFileSync(path, "utf8"));

/** The built-in providers.json with every provider enabled. */
function everyProviderEnabled(): ProviderConfig {
  return {
    ...DEFAULT_PROVIDER_CONFIG,
    providers: Object.fromEntries(
      Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([id, entry]) => [
        id,
        { ...entry, enabled: true },
      ]),
    ),
  };
}

let restore: (() => void) | undefined;

afterEach(() => {
  restore?.();
  restore = undefined;
});

describe("a resumed session rewrites its phase's security.json", { timeout: 120_000 }, () => {
  // ac-resumed-security-json
  it.fails("lists a reloaded allowWrite path and the session's provider in security.json when the fix session starts, keeping its stop byte-equal", async () => {
    const restoreGit = isolateGit();
    const isolation = isolatePhaxHome();
    const origCwd = process.cwd();
    const homes = realpathSync(mkdtempSync(join(tmpdir(), "phax-resumed-security-homes-")));
    restore = () => {
      process.chdir(origCwd);
      removeTempDir(homes);
      isolation.restore();
      restoreGit();
    };
    const phaxHome = join(homes, "phax");
    const codexHome = join(homes, "codex");
    const vibeHome = join(homes, "vibe");
    const extraPath = join(homes, "shared-cache");
    for (const dir of [phaxHome, codexHome, vibeHome, extraPath])
      mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(phaxHome, "model-routing.json"),
      JSON.stringify({ ...DEFAULT_MODEL_ROUTING, providerPriority: ["claude-code"] }, null, 2) +
        "\n",
    );
    writeFileSync(
      join(phaxHome, "providers.json"),
      JSON.stringify(everyProviderEnabled(), null, 2) + "\n",
    );
    const env = { PHAX_HOME: phaxHome, CODEX_HOME: codexHome, VIBE_HOME: vibeHome };
    const call = (argv: ReadonlyArray<string>) => phaxCall(argv, { env });

    // The gate step passes only once `gate-passes` exists.
    const passes = join(homes, "gate-passes");
    const gate = join(homes, "gate");
    writeFileSync(
      gate,
      [
        `#!${process.execPath}`,
        `process.exitCode = process.getBuiltinModule("node:fs").existsSync(${JSON.stringify(passes)}) ? 0 : 1;`,
        "",
      ].join("\n"),
    );
    chmodSync(gate, 0o755);

    const r = createPreflightRepo({
      config: { security: { profile: "secure" } },
      plan: { phases: [{}] },
      files: { ".gitignore": ".phax-context/\n" },
    });
    const restoreHomes = restore;
    restore = () => {
      process.chdir(origCwd);
      removePreflightRepo(r);
      restoreHomes();
    };
    process.chdir(r.repo);
    const phaxJsonPath = join(r.repo, "phax.json");
    const config = readJson(phaxJsonPath);
    writeFileSync(
      phaxJsonPath,
      JSON.stringify(
        {
          ...config,
          agent: { maxFixAttempts: 1 },
          gateProfiles: {
            standard: {
              protectedPaths: [],
              beforeGate: [],
              steps: [{ command: gate, surface: "local", firing: "every-phase" }],
            },
          },
        },
        null,
        2,
      ) + "\n",
    );
    git(["commit", "-q", "-am", "chore: a gate that fails"], r.repo);

    const runRef = `${r.namespace}.foo`;
    const runPath = join(r.stateRoot, "runs", runRef);
    const securityPath = join(runPath, "phase-01", "security.json");

    // The run, paused with phase-01's gate exhausted.
    const paused = await call(["run", "--plan", "plan.md"]);
    expect(paused.code, paused.err).not.toBe(0);
    expect(readJson(join(runPath, "phase-01", "status.json")), paused.err).toMatchObject({
      state: "gates_exhausted",
    });
    expect(readJson(join(runPath, "run-status.json"))).toMatchObject({ state: "interrupted" });
    const written = readJson(securityPath);
    expect(written).toMatchObject({ provider: "claude-code", stop: null });
    expect(written["filesystem"]).not.toMatchObject({
      allowWrite: expect.arrayContaining([extraPath]),
    });

    // A closed stop's section, set by hand.
    writeFileSync(securityPath, JSON.stringify({ ...written, stop: CLOSED_STOP }, null, 2) + "\n");
    const stopBefore = JSON.stringify(readJson(securityPath)["stop"]);

    // phax.json gains a writable path, uncommitted; the gate now passes.
    const reloaded = readJson(phaxJsonPath);
    writeFileSync(
      phaxJsonPath,
      JSON.stringify(
        { ...reloaded, security: { profile: "secure", filesystem: { allowWrite: [extraPath] } } },
        null,
        2,
      ) + "\n",
    );
    writeFileSync(passes, "");
    sessions.length = 0;

    const resumed = await call(["resume", runRef, "--yes", "--reload-config"]);

    const fix = sessions.find((s) => s.kind === "resume" && s.phase === "phase-01");
    if (fix === undefined) {
      throw new Error(`no fix session of phase-01 started:\n${resumed.err}`);
    }
    // The session was given the reloaded path.
    expect(fix.allowWrite).toContain(extraPath);
    // Its phase's security.json, as it stood when the session started, says so.
    expect(fix.securityJson).not.toBeNull();
    const atFix = parseJsonObject(fix.securityJson ?? "{}");
    expect(atFix["filesystem"]).toMatchObject({ allowWrite: expect.arrayContaining([extraPath]) });
    expect(atFix["provider"]).toBe(fix.provider);
    expect(JSON.stringify(atFix["stop"])).toBe(stopBefore);
  });
});
