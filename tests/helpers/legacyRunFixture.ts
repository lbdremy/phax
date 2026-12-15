/**
 * A run started by an earlier phax release, for the acceptance tests of the legacy refusal (spec
 * run-state-truth, ac-legacy-*).
 *
 * The run is built through `phax run` only: phaxCall runs phax's whole program through the runner
 * from a temporary git repository (createPreflightRepo: phax.json `name: "acme"`, a separate
 * temporary state root, the four-phase plan `Foo` at plan.md), with a temporary PHAX_HOME,
 * CODEX_HOME and VIBE_HOME, HOME moved to a temporary home (isolatePhaxHome) and git isolated
 * from the person's configuration (isolateGit). The fake provider (`legacyRunBackend`) writes
 * phase-01's and phase-02's planned files and handoffs, so both commit, and hits a rate limit on
 * phase-03's first session, which pauses the run as `rate_limited` at phase-03 with its worktree
 * and branch in place.
 *
 * Its run-status.json is then rewritten into a legacy file: stamped
 * `https://docs.phax.run/schemas/run-status/0.33.0.json`, with no `security` and no
 * `providerPriority`. Today that is the file's own shape; once this release records the two, it
 * is what an earlier release wrote.
 *
 * A suite using it declares three hoisted mocks: `node:os` (isolatePhaxHome), the telemetry
 * configuration (off), and the provider backend, which answers `legacyRunBackend()`:
 *
 *   vi.mock("node:os", async (importOriginal) =>
 *     (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()));
 *   vi.mock("../../src/app/loadTelemetryConfig.js", …loadTelemetryConfig → { enabled: false });
 *   vi.mock("../../src/infra/providers/dispatcher.js", …makeNodeBackendLayer →
 *     Layer.succeed(Backend, (await import("../helpers/legacyRunFixture.js")).legacyRunBackend()));
 *
 * Nothing reads ~/.phax, ~/.claude, ~/.codex, ~/.vibe or the global git config.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { Effect, Result } from "effect";
import { expect } from "vitest";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { AgentInvocationError, RateLimitError } from "../../src/domain/errors.js";
import { fillHandoffDraftIn } from "../../src/infra/fakes/backend.js";
import type { AgentRunOptions, BackendOps } from "../../src/ports/backend.js";
import {
  createPreflightRepo,
  git,
  type PreflightRepo,
  removePreflightRepo,
} from "../integration/helpers/preflightRepo.js";
import { isolateGit } from "./isolateGit.js";
import { isolatePhaxHome } from "./isolatePhaxHome.js";
import { phaxCall, type RunnerCallOptions, type RunnerCallResult } from "./runnerCall.js";
import { removeTempDir } from "./tempGit.js";

/** The stamp a legacy run-status.json carries. */
const LEGACY_STAMP = "0.33.0";
const LEGACY_SCHEMA_URL = `https://docs.phax.run/schemas/run-status/${LEGACY_STAMP}.json`;

/** The release the legacy sentence names to finish or archive the run with. */
const FINISHING_RELEASE = "phax 0.46";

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

/**
 * Every agent session the fake provider was asked for, as `run <phase>` or `resume <phase>`, in
 * order. The fixture empties it once the run is paused, so it holds only what later calls
 * started.
 */
export const providerSessions: string[] = [];

const phaseOf = (options: AgentRunOptions): string =>
  basename(options.phaseFolderPath ?? options.cwd);

/**
 * The fake provider every session of the suite reaches: phase-01's and phase-02's first sessions
 * write their planned file (`src/step-NN.ts`), and a resumed session writes the phase's handoff;
 * any other phase's first session hits a rate limit. Every session is recorded in
 * `providerSessions`.
 */
export function legacyRunBackend(): BackendOps {
  const unused = () => Effect.fail(new AgentInvocationError({ message: "not played here" }));
  return {
    runAgent: (_prompt, options) => {
      const phase = phaseOf(options);
      providerSessions.push(`run ${phase}`);
      if (phase !== "phase-01" && phase !== "phase-02") {
        return Effect.fail(
          new RateLimitError({
            message: "rate limited",
            rawMessage: "429 rate limited",
            phaseId: phase,
          }),
        );
      }
      const n = phase.slice("phase-".length);
      return Effect.sync(() => {
        mkdirSync(join(options.cwd, "src"), { recursive: true });
        writeFileSync(join(options.cwd, "src", `step-${n}.ts`), `export const step = ${n};\n`);
        return {
          sessionId: Result.getOrThrow(decodeClaudeSessionId(`S-${n}`)),
          outputPath: "",
          finalText: "",
          structured: null,
        };
      });
    },
    resumeAgentSession: (sessionId, _prompt, options) => {
      providerSessions.push(`resume ${phaseOf(options)}`);
      return Effect.sync(() => {
        fillHandoffDraftIn(options.cwd, HANDOFF);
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

/** The bytes (as text) of every file a refusal must leave as it was, by path. */
export interface LegacyRunSnapshot {
  /** Every file under the run folder, by its path relative to the run folder: run-status.json,
   *  every phase's status.json and security.json, and every other file of the run. */
  readonly runFiles: Readonly<Record<string, string>>;
  /** The state root's registry.json. */
  readonly registry: string;
}

export interface LegacyRun {
  /** The repository (the main checkout, the process's working directory while the run lives). */
  readonly repo: string;
  readonly stateRoot: string;
  /** The PHAX_HOME every call is given. */
  readonly phaxHome: string;
  readonly namespace: string;
  readonly shortName: string;
  /** `<namespace>.<shortName>`: the name the legacy sentence names. */
  readonly qualifiedName: string;
  /** What a command is given to name the run (the qualified name). */
  readonly runRef: string;
  /** `<stateRoot>/runs/<qualifiedName>`. */
  readonly runPath: string;
  readonly runStatusPath: string;
  /** phase-03's worktree, left by the pause. */
  readonly worktree: string;
  /** phase-03's branch, left by the pause. */
  readonly branch: string;
  /** `<stateRoot>/registry.json`. */
  readonly registryPath: string;
  /** `<stateRoot>/locks`, where a run lock lives as `<qualifiedName>.lock`. */
  readonly locksDir: string;
  /** `phax <argv>` in process, with the fixture's PHAX_HOME, CODEX_HOME and VIBE_HOME. */
  call(argv: ReadonlyArray<string>, options?: RunnerCallOptions): Promise<RunnerCallResult>;
  /** The bytes of the run's files and the registry. */
  snapshot(): LegacyRunSnapshot;
  /** The lock files under the state root's locks folder. */
  lockFiles(): readonly string[];
  /** `git rev-parse <ref>` in `cwd` (the repository by default). */
  revParse(ref: string, cwd?: string): string;
  /** Put the working directory, HOME and git back and remove every temporary folder. */
  cleanup(): void;
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The JSON object `text` holds; throws when it holds anything else. */
export function parseJsonObject(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text);
  if (!isJsonObject(value)) throw new Error(`not a JSON object: ${text}`);
  return value;
}

function readJson(path: string): Record<string, unknown> {
  return parseJsonObject(readFileSync(path, "utf8"));
}

/** Replace the `state` of the JSON status file at `path`, every other key kept. */
export function patchState(path: string, state: string): void {
  writeFileSync(path, JSON.stringify({ ...readJson(path), state }, null, 2));
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .toSorted();
}

/** Rewrite run-status.json as an earlier release wrote it: the 0.33.0 stamp, no `security`, no
 *  `providerPriority`, every other key as it was. */
function rewriteAsLegacy(runStatusPath: string): void {
  const {
    $schema: _schema,
    security: _security,
    providerPriority: _providerPriority,
    ...rest
  } = readJson(runStatusPath);
  writeFileSync(
    runStatusPath,
    JSON.stringify({ $schema: LEGACY_SCHEMA_URL, ...rest }, null, 2) + "\n",
  );
}

/**
 * The `foo` run of the `acme` project, paused as `rate_limited` at phase-03 by `phax run`, its
 * run-status.json rewritten into a legacy file. The process's working directory is the
 * repository until `cleanup`.
 */
export async function createLegacyRun(): Promise<LegacyRun> {
  const restoreGit = isolateGit();
  const isolation = isolatePhaxHome();
  const origCwd = process.cwd();
  let repo: PreflightRepo | undefined;
  const homes = realpathSync(mkdtempSync(join(tmpdir(), "phax-legacy-run-homes-")));
  const cleanup = (): void => {
    process.chdir(origCwd);
    removePreflightRepo(repo);
    removeTempDir(homes);
    isolation.restore();
    restoreGit();
  };
  try {
    const phaxHome = join(homes, "phax");
    const codexHome = join(homes, "codex");
    const vibeHome = join(homes, "vibe");
    for (const dir of [phaxHome, codexHome, vibeHome]) mkdirSync(dir, { recursive: true });
    const env = { PHAX_HOME: phaxHome, CODEX_HOME: codexHome, VIBE_HOME: vibeHome };

    const r = createPreflightRepo({
      plan: { phases: [{}, {}, {}, {}] },
      files: { ".gitignore": ".phax-context/\n" },
    });
    repo = r;
    process.chdir(r.repo);

    const shortName = "foo";
    const qualifiedName = `${r.namespace}.${shortName}`;
    const runPath = join(r.stateRoot, "runs", qualifiedName);
    const runStatusPath = join(runPath, "run-status.json");
    const worktree = join(r.stateRoot, "worktrees", qualifiedName, "phase-03");
    const branch = `phax/${shortName}--phase-03`;
    const registryPath = join(r.stateRoot, "registry.json");
    const locksDir = join(r.stateRoot, "locks");

    const call = (argv: ReadonlyArray<string>, options: RunnerCallOptions = {}) =>
      phaxCall(argv, { ...options, env: { ...env, ...options.env } });

    providerSessions.length = 0;
    const paused = await call(["run", "--plan", "plan.md"]);
    // The pause: phase-01 and phase-02 committed, phase-03 rate limited with its worktree and
    // branch in place, the run registered.
    const runStatus = existsSync(runStatusPath) ? readJson(runStatusPath) : {};
    if (
      paused.code === 0 ||
      runStatus["state"] !== "rate_limited" ||
      !providerSessions.includes("run phase-03") ||
      !existsSync(worktree) ||
      !existsSync(registryPath) ||
      git(["branch", "--list", branch], r.repo).trim() === ""
    ) {
      throw new Error(
        `the legacy run fixture did not pause at phase-03 (exit ${paused.code}):\n${paused.err}`,
      );
    }
    for (const phase of ["phase-01", "phase-02"]) {
      const state = readJson(join(runPath, phase, "status.json"))["state"];
      if (state !== "cleaned_up" && state !== "committed") {
        throw new Error(`the legacy run fixture's ${phase} did not commit (${String(state)})`);
      }
    }
    providerSessions.length = 0;

    rewriteAsLegacy(runStatusPath);

    return {
      repo: r.repo,
      stateRoot: r.stateRoot,
      phaxHome,
      namespace: r.namespace,
      shortName,
      qualifiedName,
      runRef: qualifiedName,
      runPath,
      runStatusPath,
      worktree,
      branch,
      registryPath,
      locksDir,
      call,
      snapshot: () => ({
        runFiles: Object.fromEntries(
          filesUnder(runPath).map((path) => [relative(runPath, path), readFileSync(path, "utf8")]),
        ),
        registry: readFileSync(registryPath, "utf8"),
      }),
      lockFiles: () =>
        existsSync(locksDir)
          ? readdirSync(locksDir)
              .filter((name) => name.endsWith(".lock"))
              .toSorted()
          : [],
      revParse: (ref, cwd = r.repo) => git(["rev-parse", ref], cwd).trim(),
      cleanup,
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}

/**
 * The legacy sentence, matched on its parts (its wording is indicative): it names the run's
 * qualified name and the stamp, says an earlier phax started the run and this release does not
 * write its run state, names the release to finish or archive it with, and says to start the
 * plan again.
 */
function legacySentenceParts(run: Pick<LegacyRun, "qualifiedName">): readonly string[] {
  return [
    run.qualifiedName,
    `run-status is ${LEGACY_STAMP}`,
    "an earlier phax started it",
    "does not write",
    FINISHING_RELEASE,
    "start the plan again",
  ];
}

/**
 * A `--json` call's legacy refusal: exit 2, nothing on stdout, and one stderr line of kind
 * `error` tagged `LegacyRunRefusedError` whose fields carry the sentence, the run's qualified
 * name, the legacy stamp and the running release. The `phax home` note PHAX_HOME prints may
 * precede it.
 */
export function expectLegacyErrorLine(
  call: RunnerCallResult,
  run: Pick<LegacyRun, "qualifiedName">,
): void {
  expect(call.code, call.err).toBe(2);
  expect(call.out).toBe("");
  const errors = call.errLines
    .map((line) => parseJsonObject(line))
    .filter((line) => line["kind"] === "error");
  expect(errors).toHaveLength(1);
  expect(errors[0]).toMatchObject({
    kind: "error",
    error: "LegacyRunRefusedError",
    exit: 2,
    fields: { run: run.qualifiedName, stamp: LEGACY_STAMP, release: expect.any(String) },
  });
  const fields = errors[0]?.["fields"];
  expect(isJsonObject(fields)).toBe(true);
  if (isJsonObject(fields)) expectLegacySentence(String(fields["message"]), run);
}

/** `text` holds every part of the legacy sentence for `run`. */
export function expectLegacySentence(text: string, run: Pick<LegacyRun, "qualifiedName">): void {
  for (const part of legacySentenceParts(run)) {
    expect(text, `the legacy sentence names "${part}"`).toContain(part);
  }
}
