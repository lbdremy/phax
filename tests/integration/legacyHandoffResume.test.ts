/**
 * A run a 0.47.0 pre-release build started, before the structured handoff landed, resumes with its
 * Markdown handoffs read as written (spec phase-handoff-answered, ac-legacy-resume). Its run-status
 * already has the 0.47.0 shape, but its committed phase holds a file-reconciliation.json stamped
 * 0.26.0 (no `deviations`, a planned file it deleted still listed as missing) and, once its
 * handoff turn finished, a four-section phase-handoff.md and no phase-handoff.json. A run 0.46 or
 * earlier started is not covered here: 0.47.0 refuses to resume it (LegacyRunRefusedError), and it
 * is finished with the release that started it.
 *
 * The run is made by `phax run` through the runner (phaxCall) from a temporary git repository
 * (createPreflightRepo: phax.json `name: "acme"`, a separate temporary state root, the two-phase
 * plan `Foo` whose phase-01 is to edit src/legacy.ts), with a temporary PHAX_HOME, CODEX_HOME and
 * VIBE_HOME, HOME moved to a temporary home (isolatePhaxHome) and git isolated from the person's
 * configuration (isolateGit). The fake provider's phase-01 creates its planned file and
 * src/extra-01.ts and deletes src/legacy.ts; its handoff turn hits a rate limit, which leaves the
 * run paused with phase-01 committed and phase-02 not started. The test then rewrites phase-01's
 * run folder as such a pre-release build left it.
 *
 * Nothing reads ~/.phax, ~/.claude, ~/.codex, ~/.vibe or the global git config.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Effect, Predicate, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../src/app/loadConfig.js";
import { publishRun } from "../../src/app/publishRun.js";
import { resolveRun } from "../../src/app/resolveRunInfo.js";
import { decodeClaudeSessionId, decodeShortName } from "../../src/domain/branded.js";
import { AgentInvocationError, RateLimitError } from "../../src/domain/errors.js";
import { fillHandoffDraftIn, isHandoffStream } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { persistSessionId } from "../../src/infra/providers/sessionWriter.js";
import type { AgentRunOptions, BackendOps } from "../../src/ports/backend.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { processOutput } from "../helpers/processOutput.js";
import { testHome } from "../helpers/testHome.js";
import {
  createPreflightRepo,
  type PreflightRepo,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { recordedHandoffIn } from "../helpers/recordedHandoff.js";
import { phaxCall, type RunnerCallResult } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";

/** The provider every session reaches, set before each test. */
const provider = vi.hoisted(() => ({ backend: undefined as BackendOps | undefined }));

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// No provider CLI is reachable: every session is played by the fake provider below.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const { Layer } = await import("effect");
  const { Backend } = await import("../../src/ports/backend.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn(() => {
      if (provider.backend === undefined) throw new Error("no fake provider set");
      return Layer.succeed(Backend, provider.backend);
    }),
  };
});

const LEGACY_FILE = "src/legacy.ts";
const EXTRA_FILE = "src/extra-01.ts";

/** A Markdown handoff as a pre-release build recorded it, four sections. */
const LEGACY_HANDOFF = [
  "## What was delivered",
  "- src/step-01.ts: the first step, written by the earlier release.",
  "",
  "## Key decisions and why",
  "- src/legacy.ts went: step 01 replaces it.",
  "",
  "## Exact locations (file paths and exported names)",
  "- src/step-01.ts — step",
  "",
  "## What the next phase needs to know",
  "- src/extra-01.ts holds a helper the plan did not name.",
  "",
].join("\n");

/** phase-01's reconciliation as phax 0.26.0 through 0.46.x wrote it. */
const LEGACY_RECONCILIATION = {
  $schema: schemaUrl("phase-file-reconciliation", "0.26.0"),
  phaseId: "phase-01",
  createdAsPlanned: ["src/step-01.ts"],
  editedAsPlanned: [],
  missingPlannedCreate: [],
  missingPlannedEdit: [LEGACY_FILE],
  createdButPlannedEdit: [],
  editedButPlannedCreate: [],
  unplannedCreated: [EXTRA_FILE],
  unplannedEdited: [],
  optionalTouched: [],
  deletions: [LEGACY_FILE],
  renames: [],
  reviewCorrections: [],
  hasDeviations: true,
};

/** One session the fake provider was asked for. */
interface Session {
  readonly kind: "run" | "resume";
  readonly phase: string;
  /** The stream's file name; empty for a first session. */
  readonly stream: string;
  readonly prompt: string;
  /** For a handoff turn, the draft as phax left it when the turn started. */
  readonly draft: string | null;
}

const sessions: Session[] = [];

/** The phases whose next handoff turn hits a rate limit, once. */
const limitedHandoffs = new Set<string>();

const phaseOf = (options: AgentRunOptions): string =>
  basename(options.phaseFolderPath ?? options.cwd);

const draftIn = (cwd: string): string | null => {
  const path = join(cwd, ".phax-context", "handoff.json");
  return existsSync(path) ? readFileSync(path, "utf8") : null;
};

function legacyBackend(): BackendOps {
  const unused = () => Effect.fail(new AgentInvocationError({ message: "not played here" }));
  return {
    runAgent: (prompt, options) => {
      const phase = phaseOf(options);
      sessions.push({ kind: "run", phase, stream: "", prompt, draft: null });
      const n = phase.slice("phase-".length);
      const sessionId = Result.getOrThrow(decodeClaudeSessionId(`S-${n}`));
      return Effect.promise(async () => {
        mkdirSync(join(options.cwd, "src"), { recursive: true });
        writeFileSync(join(options.cwd, "src", `step-${n}.ts`), `export const step = ${n};\n`);
        if (phase === "phase-01") {
          writeFileSync(join(options.cwd, EXTRA_FILE), "export const extra = 1;\n");
          rmSync(join(options.cwd, LEGACY_FILE));
        }
        // A provider records its session id in the phase's status, as the real adapters do.
        if (options.phaseFolderPath !== undefined) {
          await persistSessionId(sessionId, options.phaseFolderPath);
        }
        return { sessionId, outputPath: "", finalText: "", structured: null };
      });
    },
    resumeAgentSession: (sessionId, prompt, options) => {
      const phase = phaseOf(options);
      const stream = basename(options.outputJsonlPath ?? "");
      const handoff = isHandoffStream(stream);
      sessions.push({
        kind: "resume",
        phase,
        stream,
        prompt,
        draft: handoff ? draftIn(options.cwd) : null,
      });
      if (handoff && limitedHandoffs.delete(phase)) {
        return Effect.fail(
          new RateLimitError({
            message: "rate limited",
            rawMessage: "429 rate limited",
            phaseId: phase,
          }),
        );
      }
      return Effect.sync(() => {
        if (handoff) fillHandoffDraftIn(options.cwd, `${phase} delivered its step.`);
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

// ── The world ──────────────────────────────────────────────────────────────

let restoreGit: () => void;
let isolation: { readonly restore: () => void };
let origCwd: string;
let homes: string;
let repo: PreflightRepo;
let env: Record<string, string>;

beforeEach(() => {
  restoreGit = isolateGit();
  isolation = isolatePhaxHome();
  origCwd = process.cwd();
  homes = realpathSync(mkdtempSync(join(tmpdir(), "phax-legacy-handoff-homes-")));
  env = {
    PHAX_HOME: join(homes, "phax"),
    CODEX_HOME: join(homes, "codex"),
    VIBE_HOME: join(homes, "vibe"),
  };
  for (const dir of Object.values(env)) mkdirSync(dir, { recursive: true });
  repo = createPreflightRepo({
    plan: { phases: [{ plannedFilesToEdit: [LEGACY_FILE] }, {}] },
    files: {
      ".gitignore": ".phax-context/\n",
      [LEGACY_FILE]: "export const legacy = 0;\n",
    },
  });
  process.chdir(repo.repo);
  sessions.length = 0;
  limitedHandoffs.clear();
  provider.backend = legacyBackend();
});

afterEach(() => {
  process.chdir(origCwd);
  removePreflightRepo(repo);
  removeTempDir(homes);
  isolation.restore();
  restoreGit();
  provider.backend = undefined;
});

const call = (argv: ReadonlyArray<string>): Promise<RunnerCallResult> => phaxCall(argv, { env });

const runRef = (): string => `${repo.namespace}.foo`;
const runPath = (): string => join(repo.stateRoot, "runs", runRef());
const phaseFolder = (phaseId: string): string => join(runPath(), phaseId);

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function fieldOf(path: string, key: string): unknown {
  const parsed = readJson(path);
  return Predicate.hasProperty(parsed, key) ? parsed[key] : undefined;
}

/**
 * `phax run` until phase-01's handoff turn hits a rate limit: phase-01 committed with no handoff,
 * phase-02 not started. Then phase-01's run folder is rewritten as a pre-release build left it:
 * its reconciliation stamped 0.26.0, and `handoff` (when given) as its phase-handoff.md.
 */
async function legacyRunAtPhase01(handoff: string | null): Promise<void> {
  limitedHandoffs.add("phase-01");
  const paused = await call(["run", "--plan", "plan.md"]);
  expect(paused.code, paused.err).not.toBe(0);
  expect(fieldOf(join(phaseFolder("phase-01"), "status.json"), "state")).toBe("committed");
  expect(existsSync(phaseFolder("phase-02"))).toBe(false);
  expect(existsSync(join(phaseFolder("phase-01"), "phase-handoff.json"))).toBe(false);

  writeFileSync(
    join(phaseFolder("phase-01"), "file-reconciliation.json"),
    `${JSON.stringify(LEGACY_RECONCILIATION, null, 2)}\n`,
  );
  if (handoff !== null) writeFileSync(join(phaseFolder("phase-01"), "phase-handoff.md"), handoff);
  sessions.length = 0;
}

describe("a run a 0.47.0 pre-release build started resumes", { timeout: 180_000 }, () => {
  // ac-legacy-resume
  it("reads phase-01's Markdown handoff as written, and phase-02 records a structured handoff", async () => {
    await legacyRunAtPhase01(LEGACY_HANDOFF);

    const resumed = await call(["resume", runRef(), "--yes"]);

    expect(resumed.code, resumed.err).toBe(0);
    // phase-01 is not asked for a handoff again: no session of it at all.
    expect(sessions.filter((session) => session.phase === "phase-01")).toEqual([]);
    // phase-02's prompt carries phase-01's Markdown byte for byte.
    const phase02 = sessions.find((s) => s.kind === "run" && s.phase === "phase-02");
    expect(phase02?.prompt).toContain(LEGACY_HANDOFF);
    // phase-01's records stay as written.
    expect(readFileSync(join(phaseFolder("phase-01"), "phase-handoff.md"), "utf8")).toBe(
      LEGACY_HANDOFF,
    );
    expect(existsSync(join(phaseFolder("phase-01"), "phase-handoff.json"))).toBe(false);
    // phase-02 gets a draft and records a structured handoff.
    const phase02Handoff = sessions.find(
      (s) => s.phase === "phase-02" && s.stream === "handoff-generation.jsonl",
    );
    expect(phase02Handoff?.draft).not.toBeNull();
    expect(recordedHandoffIn(phaseFolder("phase-02")).delivered).toEqual([
      "phase-02 delivered its step.",
    ]);
    // The PR body lists phase-01's deviations (lifted: the deleted planned file and the
    // unplanned one) as not checked, never matched against its Markdown.
    const body = await publishedBody();
    const phaseLine = (id: string): string =>
      body.split("\n").find((line) => line.startsWith(`- \`${id}\``)) ?? "";
    expect(phaseLine("phase-01")).toContain(" · 2 deviations, not checked");
    expect(phaseLine("phase-02")).toContain(" · no deviation");
    expect(body).toContain(
      "### Justified deviations\n\n- phase-01 · 2 paths — not checked: handoff written before phax 0.47.0\n",
    );
    expect(body).toContain("### Handoff gaps\n\nNone.");
    expect(body).not.toMatch(/unexplained/i);
  });

  // ac-legacy-resume
  it("gives a phase that still owes its handoff a draft listing the deviations lifted from its 0.26.0 reconciliation", async () => {
    await legacyRunAtPhase01(null);

    const resumed = await call(["resume", runRef(), "--yes"]);

    expect(resumed.code, resumed.err).toBe(0);
    const turn = sessions.find(
      (s) => s.phase === "phase-01" && s.stream === "handoff-generation.jsonl",
    );
    expect(turn?.draft).toBeDefined();
    const draft = readJsonText(turn?.draft ?? null);
    // The deleted planned file is a `deleted` deviation, no longer a missing edit.
    expect(Predicate.hasProperty(draft, "deviations") && draft.deviations).toEqual([
      { kind: "deleted", path: LEGACY_FILE },
      { kind: "unplanned-created", path: EXTRA_FILE },
    ]);
    expect(sessions.some((s) => s.kind === "run" && s.phase === "phase-01")).toBe(false);
    const recorded = recordedHandoffIn(phaseFolder("phase-01"));
    expect(recorded.deviations).toEqual([
      { kind: "deleted", path: LEGACY_FILE },
      { kind: "unplanned-created", path: EXTRA_FILE },
    ]);
    expect(recordedHandoffIn(phaseFolder("phase-02")).delivered).toEqual([
      "phase-02 delivered its step.",
    ]);
  });
});

/**
 * The PR body `publishRun` writes for the finished run, from its run folder on disk, with git
 * and GitHub played by fakes: nothing is pushed and no pull request is opened.
 */
async function publishedBody(): Promise<string> {
  const shortName = Result.getOrThrow(decodeShortName("foo"));
  const info = Result.getOrThrow(resolveRun(repo.namespace, shortName, repo.stateRoot));
  const git = makeFakeGit();
  git.impl.addExistingBranch(info.finalPhaseBranch);
  git.impl.addExistingRemote("origin");
  const github = makeFakeGitHub();
  const home = testHome(env["PHAX_HOME"] ?? "");
  const config = Result.getOrThrow(loadConfig(repo.repo, home));
  await Effect.runPromise(
    publishRun(
      info,
      {
        auto: true,
        remote: "origin",
        provider: "github",
        pushBranch: true,
        createPullRequest: true,
      },
      {
        repoRoot: repo.repo,
        config,
        home,
        phaxVersion: "0.0.0-test",
        output: processOutput,
      },
    ).pipe(
      Effect.provide(NodeFileSystemLayer),
      Effect.provide(git.layer),
      Effect.provide(github.layer),
      Effect.provide(NoopSystemTelemetryLayer),
    ),
  );
  return readFileSync(join(runPath(), "pr-body.md"), "utf8");
}

function readJsonText(text: string | null): unknown {
  if (text === null) throw new Error("no draft when the handoff turn started");
  return JSON.parse(text);
}
