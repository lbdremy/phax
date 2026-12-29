/**
 * A phase whose handoff draft still does not decode after its two corrective resumes pauses the
 * run: `phax run` and `phax resume` exit 1 with a `paused` outcome of reason `handoff-refused`
 * naming the phase and printing the draft's findings, and `phax resume` runs the handoff turn
 * again (spec phase-handoff-answered, ac-undecodable).
 *
 * The run is made by `phax run` through the runner (phaxCall) from a temporary git repository
 * (createPreflightRepo: phax.json `name: "acme"`, a separate temporary state root, the two-phase
 * plan `Foo`), with a temporary PHAX_HOME, CODEX_HOME and VIBE_HOME, HOME moved to a temporary
 * home (isolatePhaxHome) and git isolated from the person's configuration (isolateGit). The fake
 * provider writes each phase's planned file; on each handoff turn of a phase named in `refusing`
 * it leaves a draft that is not JSON, and otherwise fills the draft phax prepared.
 *
 * Nothing reads ~/.phax, ~/.claude, ~/.codex, ~/.vibe or the global git config.
 */
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Effect, Result } from "effect";
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type PausedOutcome, RunAnswer } from "../../src/cli/definitions/runOutcome.js";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { AgentInvocationError } from "../../src/domain/errors.js";
import { fillHandoffDraftIn, isHandoffStream } from "../../src/infra/fakes/backend.js";
import { persistSessionId } from "../../src/infra/providers/sessionWriter.js";
import type { AgentRunOptions, BackendOps } from "../../src/ports/backend.js";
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

/** The provider every session reaches, set before each call. */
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

/** One session the fake provider was asked for: `run <phase>`, or `resume <phase> <stream>`. */
const sessions: string[] = [];

/** The phases whose handoff turns leave a draft that is not JSON. */
const refusing = new Set<string>();

const phaseOf = (options: AgentRunOptions): string =>
  basename(options.phaseFolderPath ?? options.cwd);

const UNDECODABLE = "{ not json";

function handoffBackend(): BackendOps {
  const unused = () => Effect.fail(new AgentInvocationError({ message: "not played here" }));
  return {
    runAgent: (_prompt, options) => {
      const phase = phaseOf(options);
      sessions.push(`run ${phase}`);
      const n = phase.slice("phase-".length);
      const sessionId = Result.getOrThrow(decodeClaudeSessionId(`S-${n}`));
      return Effect.promise(async () => {
        mkdirSync(join(options.cwd, "src"), { recursive: true });
        writeFileSync(join(options.cwd, "src", `step-${n}.ts`), `export const step = ${n};\n`);
        // A provider records its session id in the phase's status, as the real adapters do.
        if (options.phaseFolderPath !== undefined) {
          await persistSessionId(sessionId, options.phaseFolderPath);
        }
        return { sessionId, outputPath: "", finalText: "", structured: null };
      });
    },
    resumeAgentSession: (sessionId, _prompt, options) => {
      const phase = phaseOf(options);
      const stream = basename(options.outputJsonlPath ?? "");
      sessions.push(`resume ${phase} ${stream}`);
      return Effect.sync(() => {
        if (isHandoffStream(stream)) {
          if (refusing.has(phase)) {
            writeFileSync(join(options.cwd, ".phax-context", "handoff.json"), UNDECODABLE);
          } else {
            fillHandoffDraftIn(options.cwd, `${phase} delivered its step.`);
          }
        }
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
  homes = realpathSync(mkdtempSync(join(tmpdir(), "phax-handoff-refused-homes-")));
  env = {
    PHAX_HOME: join(homes, "phax"),
    CODEX_HOME: join(homes, "codex"),
    VIBE_HOME: join(homes, "vibe"),
  };
  for (const dir of Object.values(env)) mkdirSync(dir, { recursive: true });
  repo = createPreflightRepo({
    plan: { phases: [{}, {}] },
    files: { ".gitignore": ".phax-context/\n" },
  });
  process.chdir(repo.repo);
  sessions.length = 0;
  refusing.clear();
  provider.backend = handoffBackend();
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
const phaseFolder = (phaseId: string): string => join(repo.stateRoot, "runs", runRef(), phaseId);

/** phase-01's handoff turn and its corrective resumes since `from`, by stream. */
const phase01HandoffStreams = (from = 0): string[] =>
  sessions
    .slice(from)
    .filter((session) => session.startsWith("resume phase-01 handoff-"))
    .map((session) => session.slice("resume phase-01 ".length));

type PausedAnswer = RunAnswer & { readonly outcome: PausedOutcome };

/** The answer `--json` wrote, decoded by the run and resume answer schema: a pause. */
function pausedAnswer(out: string): PausedAnswer {
  const answer = Schema.decodeUnknownSync(RunAnswer)(JSON.parse(out));
  const { outcome } = answer;
  if (outcome.kind !== "paused") throw new Error(`not a pause: ${out}`);
  return { ...answer, outcome };
}

/** The finding lines a pause prints: every line between its head and its steps. */
const findingLines = (lines: ReadonlyArray<string>): ReadonlyArray<string> => lines.slice(1, -1);

const REFUSED_HEAD = "⏸ phase-01: handoff refused after 2 corrective resumes";
const RESUME_LINE = "    phax resume foo --yes";

describe("an undecodable handoff pauses the run", { timeout: 180_000 }, () => {
  // ac-undecodable
  it("phax run --json exits 1 with a paused handoff-refused outcome, and phax resume runs the handoff turn again", async () => {
    refusing.add("phase-01");

    const ran = await call(["run", "--plan", "plan.md", "--json"]);

    expect(ran.code, ran.err).toBe(1);
    const answer = pausedAnswer(ran.out);
    expect(answer.qualifiedName).toBe(runRef());
    expect(answer.outcome).toMatchObject({
      kind: "paused",
      reason: "handoff-refused",
      phase: "phase-01",
      next: [
        { argv: ["phax", "resume", "foo", "--yes"], approval: "none" },
        { argv: ["phax", "enter-phase", "foo", "phase-01"], approval: "none" },
      ],
      resumeInstructions: null,
      resetAt: null,
      exit: 1,
    });
    const { lines } = answer.outcome;
    expect(lines[0]).toBe(REFUSED_HEAD);
    expect(lines.at(-1)?.split("\n")).toContain(RESUME_LINE);
    expect(findingLines(lines).length).toBeGreaterThan(0);
    for (const finding of findingLines(lines)) expect(finding).toMatch(/^ {2}\S/);
    // The turn, then its two corrective resumes; phase-02 never started, and no handoff was
    // recorded.
    expect(phase01HandoffStreams()).toEqual([
      "handoff-generation.jsonl",
      "handoff-correction-01.jsonl",
      "handoff-correction-02.jsonl",
    ]);
    expect(sessions).not.toContain("run phase-02");
    expect(existsSync(join(phaseFolder("phase-01"), "phase-handoff.json"))).toBe(false);
    // The run's files tell the refusal, so session-info answers the steps of the pause.
    const info = await call(["session-info", "foo", "--json"]);
    expect(info.code, info.err).toBe(0);
    expect(JSON.parse(info.out)).toMatchObject({
      stoppedReason: "handoff_refused",
      next: answer.outcome.next,
    });

    // The agent now fills its draft: resume runs only the handoff turn of phase-01, then goes on.
    refusing.clear();
    const before = sessions.length;
    const resumed = await call(["resume", runRef(), "--yes"]);

    expect(resumed.code, resumed.err).toBe(0);
    expect(phase01HandoffStreams(before)).toEqual(["handoff-generation.jsonl"]);
    expect(sessions.slice(before)).not.toContain("run phase-01");
    expect(sessions.slice(before)).toContain("run phase-02");
    expect(recordedHandoffIn(phaseFolder("phase-01")).delivered).toEqual([
      "phase-01 delivered its step.",
    ]);
  });

  // ac-undecodable
  it("phax run and phax resume print the paused lines on stderr, and each resume gives two corrective resumes again", async () => {
    refusing.add("phase-01");

    const ran = await call(["run", "--plan", "plan.md"]);

    expect(ran.code, ran.err).toBe(1);
    expect(ran.errLines).toContain(REFUSED_HEAD);
    expect(ran.errLines).toContain(RESUME_LINE);
    expect(ran.errLines.indexOf(RESUME_LINE)).toBeGreaterThan(
      ran.errLines.indexOf(REFUSED_HEAD) + 1,
    );

    const before = sessions.length;
    const resumed = await call(["resume", runRef(), "--yes"]);

    expect(resumed.code, resumed.err).toBe(1);
    expect(resumed.errLines).toContain(REFUSED_HEAD);
    expect(resumed.errLines).toContain(RESUME_LINE);
    expect(phase01HandoffStreams(before)).toEqual([
      "handoff-generation.jsonl",
      "handoff-correction-01.jsonl",
      "handoff-correction-02.jsonl",
    ]);
    expect(sessions.slice(before)).not.toContain("run phase-02");
  });
});
