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
import { basename, dirname, isAbsolute, join } from "node:path";
import { Readable } from "node:stream";
import { Effect, Result } from "effect";
import * as Schema from "effect/Schema";
import { vi } from "vitest";
import { loadConfigFromMainCheckout } from "../../../src/app/loadConfig.js";
import { createRunFolder } from "../../../src/app/runFolder.js";
import { runner } from "../../../src/cli/commandLibrary/commander/index.js";
import { memoryIo } from "../../../src/cli/commandLibrary/contract/conformance/memoryIo.js";
import {
  defineGroup,
  defineProgram,
  type Io,
} from "../../../src/cli/commandLibrary/contract/index.js";
import { makeDoCommand } from "../../../src/cli/definitions/do.js";
import { lsCommand } from "../../../src/cli/definitions/ls.js";
import { phaxProgram } from "../../../src/cli/definitions/program.js";
import { makePublishPrCommand } from "../../../src/cli/definitions/publishPr.js";
import { recordsExplainCommand } from "../../../src/cli/definitions/recordsExplain.js";
import { makeResumeCommand } from "../../../src/cli/definitions/resume.js";
import { makeRunCommand } from "../../../src/cli/definitions/run.js";
import { decodeClaudeSessionId, decodeShortName } from "../../../src/domain/branded.js";
import { DEFAULT_MODEL_ROUTING } from "../../../src/domain/routing/defaults.js";
import type { ProviderId } from "../../../src/domain/routing/types.js";
import { type FakeBackendImpl, makeFakeBackend } from "../../../src/infra/fakes/backend.js";
import { type FakeGitHubImpl, makeFakeGitHub } from "../../../src/infra/fakes/github.js";
import { type FakeShellImpl, makeFakeShell } from "../../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../../src/infra/fs.js";
import type { AgentRunOptions } from "../../../src/ports/backend.js";
import type { AssignmentBound } from "../../../src/schemas/assignments.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import { boundedOutput, GIT_BOUND_MS } from "../../helpers/boundedSpawn.js";
import { liftFixturePhaxPlanToCurrent } from "../../helpers/liftFixturePhaxPlan.js";
import { planMdFor } from "../../helpers/planMarkdown.js";
import { RECORDED_RUN } from "../../helpers/runStatusFixture.js";
import { removeTempDir } from "../../helpers/tempGit.js";
import { testHome } from "../../helpers/testHome.js";
import { type DoCallResult, type DoRepo, makeDoRepo } from "./doRepo.js";

// The world of the `phax do` run tests (tests/integration/doRun.acceptance.test.ts): the world of
// tests/fixtures/do/doRepo.ts, which it builds and never edits, with what a run needs on top, in
// temporary directories only. phax.json records every phase in the repository itself
// (`records.destination: in-repo`, no transcripts), as the record tests configure it. One
// program holds `phax do`, `phax run`, `phax resume`, `phax ls`, `phax records explain` and `phax
// publish-pr`, each over the same fake backend, GitHub and shell, so that a run started by one
// call is resumed, listed, explained and published by the next. The fake backend answers every
// phase turn and every handoff turn; a handoff turn fills phax's draft and justifies every
// deviation it lists unless a test queues drafts of its own.
//
// A test file that builds it hoists the `node:os` mock of tests/helpers/isolatePhaxHome.ts, so
// that the PHAX home paths phax computes follow the temporary home.

/** A deviation as a handoff draft lists it. */
interface DraftDeviation {
  readonly kind: "unplanned-created" | "missing-edit" | "missing-create" | "deleted";
  readonly path: string;
}

/** What the fake agent's phase turn sees as it starts. */
interface AgentTurn {
  /** The phase worktree. */
  readonly cwd: string;
  /** The run folder, `<stateRoot>/runs/<namespace>.<shortName>`. */
  readonly runFolder: string;
  /** The phase folder, `<runFolder>/phase-01`. */
  readonly phaseFolder: string;
  readonly options: AgentRunOptions;
}

/** What a call wrote and how it ended, with the run folder it created, if any. */
export interface DoRunCallResult extends DoCallResult {
  /** The folder name under `<stateRoot>/runs/` the call created, `<namespace>.<shortName>`. */
  readonly run: string | undefined;
  /** How many times the runner read its stdin. */
  readonly stdinReads: number;
  /** How many times the process stdin (the Terminal port's) was read. */
  readonly processStdinReads: number;
}

interface DoRunCallOptions {
  readonly stdin?: string;
  readonly terminal: boolean;
  /** The runner's stdin dies on any read after the first, and the process stdin is counted. */
  readonly guardStdin?: boolean;
}

export interface DoRunWorld {
  /** The world of doRepo.ts: the repository, task.json, the config's bound and assignments. */
  readonly repo: DoRepo;
  readonly backend: FakeBackendImpl;
  /** The fake GitHub every command of the program publishes to. */
  readonly github: FakeGitHubImpl;
  readonly shell: FakeShellImpl;
  /** The main checkout's HEAD: the commit a run starts from. */
  readonly startCommit: () => string;
  /** Rewrites and commits phax.json with these assignment bounds, keeping the world's keys. */
  readonly setAssignments: (bounds: ReadonlyArray<AssignmentBound>) => void;
  /** Rewrites and commits phax.json with these top-level keys laid over it (`security`, say). */
  readonly setConfig: (keys: Readonly<Record<string, unknown>>) => void;
  /** Writes the PHAX home's model-routing.json: the built-in table with this provider priority. */
  readonly setHomeRouting: (priority: ReadonlyArray<ProviderId>) => void;
  /** Adds a bare repository as the main checkout's `origin`, holding `main`. */
  readonly addOrigin: () => void;
  /** `phax <argv>` from the repository root, through the program of the six commands. */
  readonly call: (
    argv: ReadonlyArray<string>,
    options: DoRunCallOptions,
  ) => Promise<DoRunCallResult>;
  /** Every phase turn from now on creates `create` and edits `edit` in its worktree, after
   *  `onTurn` observed the world as the turn starts. */
  readonly agentWrites: (
    files: { readonly create?: ReadonlyArray<string>; readonly edit?: ReadonlyArray<string> },
    onTurn?: (turn: AgentTurn) => void,
  ) => void;
  /** A filled handoff draft listing `deviations` and justifying the paths of `justified` (every
   *  deviation's path by default), as its text. */
  readonly handoffJustifying: (
    deviations: ReadonlyArray<DraftDeviation>,
    justified?: ReadonlyArray<string>,
  ) => string;
  /** The next handoff turns, their corrective resumes included, write these drafts in order. */
  readonly queueHandoffDrafts: (drafts: ReadonlyArray<string>) => void;
  /** The handoff draft as the last handoff turn started, before the agent touched it. */
  readonly draftAtHandoffTurn: () => string | null;
  /** The next phase turn stops on a rate limit, once: the run pauses. */
  readonly rateLimitOnce: () => void;
  /** Registers a rate-limited plan run of the namespace planning `plannedPaths`; its qualified
   *  name. */
  readonly openPausedPlanRun: (plannedPaths: ReadonlyArray<string>) => Promise<string>;
  /** The folder names under `<stateRoot>/runs/`. */
  readonly runFolders: () => ReadonlyArray<string>;
  /** `<stateRoot>/runs/<run>`. */
  readonly runPath: (run: string) => string;
  /** A file of the run folder, as text, or undefined when there is none. */
  readonly runFile: (run: string, name: string) => string | undefined;
  /** A file of the run's phase-01 folder, as text, or undefined when there is none. */
  readonly phaseFile: (run: string, name: string) => string | undefined;
  /** A JSON file of the run folder, parsed; throws when there is none. */
  readonly runJson: (run: string, name: string) => Record<string, unknown>;
  /** A JSON file of the run's phase-01 folder, parsed; throws when there is none. */
  readonly phaseJson: (run: string, name: string) => Record<string, unknown>;
  /** The files phase-01's latest record carries, by name, as text: `{}` when it has none. */
  readonly recordFiles: (run: string) => Readonly<Record<string, string>>;
  /** phase-01's commit, read from its status and checked on the phase branch. */
  readonly phaseCommit: (run: string) => string;
  /** The phase commit's trailers, in order, as `git interpret-trailers --parse` reads them. */
  readonly trailers: (run: string) => ReadonlyArray<readonly [string, string]>;
  /** The gate steps phase-01's last gate attempt ran, as gate-attribution.json names them. */
  readonly gateSteps: (run: string) => ReadonlyArray<string>;
  /** `git <args>` in the main checkout: its stdout. */
  readonly git: (...args: ReadonlyArray<string>) => string;
  readonly dispose: () => void;
}

const RECORDS = {
  transcript: false,
  destination: { kind: "in-repo" },
  autoPush: false,
} as const;

const RECORDS_BRANCH = "phax/records/v1";

/** `process.stdin` replaced by a stream holding `text`, its `isTTY` `terminal`, while `run`
 *  runs; `count` is called on each read of it. */
async function withStdin<T>(
  text: string,
  terminal: boolean,
  count: (() => void) | undefined,
  run: () => Promise<T>,
): Promise<T> {
  const original = Object.getOwnPropertyDescriptor(process, "stdin");
  const stream =
    count === undefined
      ? Readable.from(text === "" ? [] : [text])
      : new Readable({
          read() {
            count();
            this.push(null);
          },
        });
  Object.assign(stream, { isTTY: terminal });
  Object.defineProperty(process, "stdin", {
    configurable: true,
    enumerable: true,
    get: () => stream,
  });
  try {
    return await run();
  } finally {
    if (original === undefined) Reflect.deleteProperty(process, "stdin");
    else Object.defineProperty(process, "stdin", original);
  }
}

const readText = (path: string): string | undefined =>
  existsSync(path) ? readFileSync(path, "utf8") : undefined;

/** A JSON object, by key: what the readers decode a file to. */
const JsonObject = Schema.Record(Schema.String, Schema.Unknown);

/** A JSON array of objects. */
const JsonObjects = Schema.Array(JsonObject);

/** `text`, parsed and decoded as a JSON object. */
export const jsonObjectOf = (text: string): Record<string, unknown> =>
  Schema.decodeUnknownSync(JsonObject)(JSON.parse(text));

function parsedJson(path: string): Record<string, unknown> {
  const text = readText(path);
  if (text === undefined) throw new Error(`no file at ${path}`);
  return jsonObjectOf(text);
}

/** Builds the world; call `dispose` to remove it and restore the environment. */
export function makeDoRunWorld(): DoRunWorld {
  const repo = makeDoRepo();
  const { repoDir, stateRoot } = repo;
  const originDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-do-origin-")));
  const git = (...args: ReadonlyArray<string>): string =>
    boundedOutput("git", [...args], { boundMs: GIT_BOUND_MS, cwd: repoDir });

  // phax.json's keys the world adds to doRepo's: laid over every rewrite and committed.
  let extraConfig: Record<string, unknown> = { records: RECORDS };
  const applyConfig = (): void => {
    const path = join(repoDir, "phax.json");
    const current = jsonObjectOf(readFileSync(path, "utf8"));
    writeFileSync(path, `${JSON.stringify({ ...current, ...extraConfig }, null, 2)}\n`);
    if (git("status", "--porcelain", "--", "phax.json") === "") return;
    git("add", "phax.json");
    git("commit", "-q", "-m", "config");
  };
  applyConfig();

  const backend = makeFakeBackend();
  const github = makeFakeGitHub();
  const shell = makeFakeShell();
  const deps = { backendLayer: backend.layer, githubLayer: github.layer, shellLayer: shell.layer };
  // Enough answers for every phase turn and handoff turn the tests play.
  for (let i = 0; i < 12; i++) {
    backend.impl.addRunResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId(`session-phase-${i}`)),
      outputPath: "",
      finalText: "done",
    });
  }
  for (let i = 0; i < 24; i++) {
    backend.impl.addResumeResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId(`session-resume-${i}`)),
      outputPath: "",
      finalText: "",
    });
  }
  backend.impl.setAutoHandoffContent("The task was delivered as planned.");

  let lastDraft: string | null = null;
  backend.impl.setOnResumeAgent((_session, _prompt, options) => {
    if (basename(options.outputJsonlPath ?? "") !== "handoff-generation.jsonl") return;
    lastDraft = readText(join(options.cwd, ".phax-context", "handoff.json")) ?? null;
  });

  const program = defineProgram({
    name: "phax",
    version: phaxProgram.version,
    messageFormat: phaxProgram.messageFormat,
    exits: phaxProgram.exits,
    refusalHint: "Run `phax --help` for usage.",
    ...(phaxProgram.env === undefined ? {} : { env: phaxProgram.env }),
    ...(phaxProgram.preflight === undefined ? {} : { preflight: phaxProgram.preflight }),
    ...(phaxProgram.renderNext === undefined ? {} : { renderNext: phaxProgram.renderNext }),
    commands: [
      makeDoCommand(deps),
      makeRunCommand(deps),
      makeResumeCommand(deps),
      lsCommand,
      defineGroup({
        name: "records",
        summary: "Manage phax run records",
        commands: [recordsExplainCommand],
      }),
      makePublishPrCommand({ githubLayer: github.layer }),
    ],
  });

  // The runner reads `--task <file>` through its Io: from the disk, from the repository root.
  const readFile: Io["readFile"] = (path) =>
    Effect.try({
      try: () => new Uint8Array(readFileSync(isAbsolute(path) ? path : join(repoDir, path))),
      catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
    });

  const runsDir = join(stateRoot, "runs");
  const runFolders = (): ReadonlyArray<string> =>
    existsSync(runsDir) ? readdirSync(runsDir).toSorted() : [];

  const call: DoRunWorld["call"] = async (argv, options) => {
    const before = new Set(runFolders());
    const stdin = options.stdin ?? "";
    const memory = memoryIo({ argv, stdin, stdinIsTerminal: options.terminal });
    let reads = 0;
    let processReads = 0;
    const io: Io = {
      ...memory.io,
      readFile,
      ...(options.guardStdin === true
        ? {
            stdin: Effect.suspend(() => {
              reads += 1;
              return reads > 1
                ? Effect.die(new Error("stdin was read after the task"))
                : memory.io.stdin;
            }),
          }
        : {}),
    };
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(repoDir);
    try {
      const code = await withStdin(
        stdin,
        options.terminal,
        options.guardStdin === true
          ? () => {
              processReads += 1;
            }
          : undefined,
        () => Effect.runPromise(runner.run(program, io)),
      );
      const made = runFolders().filter((name) => !before.has(name));
      return {
        code,
        stdout: memory.out(),
        stderr: memory.err(),
        run: made.length === 1 ? made[0] : undefined,
        stdinReads: options.guardStdin === true ? reads : memory.stdinReads(),
        processStdinReads: processReads,
      };
    } finally {
      cwd.mockRestore();
    }
  };

  const agentWrites: DoRunWorld["agentWrites"] = (files, onTurn) => {
    backend.impl.setOnRunAgent((_prompt, options) => {
      const phaseFolder = options.phaseFolderPath ?? "";
      onTurn?.({ cwd: options.cwd, runFolder: dirname(phaseFolder), phaseFolder, options });
      for (const path of files.create ?? []) {
        mkdirSync(dirname(join(options.cwd, path)), { recursive: true });
        writeFileSync(join(options.cwd, path), `// ${path}, written by the agent\n`);
      }
      for (const path of files.edit ?? []) {
        const abs = join(options.cwd, path);
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, `${readText(abs) ?? ""}Edited by the agent.\n`);
      }
    });
  };

  const handoffJustifying: DoRunWorld["handoffJustifying"] = (deviations, justified) => {
    const paths = justified ?? deviations.map((deviation) => deviation.path);
    return `${JSON.stringify(
      {
        $schema: currentSchemaUrl("phase-handoff"),
        delivered: ["The task was delivered."],
        decisions: [],
        locations: [],
        mustKnow: [],
        deviations,
        deviationJustifications:
          paths.length === 0 ? [] : [{ paths, why: "the export needs a CSV fixture" }],
      },
      null,
      2,
    )}\n`;
  };

  const openPausedPlanRun: DoRunWorld["openPausedPlanRun"] = async (plannedPaths) => {
    const short = "billing-docs";
    const shortName = Result.getOrThrow(decodeShortName(short));
    const { plan } = Result.getOrThrow(
      liftFixturePhaxPlanToCurrent(
        "phax-plan.json",
        {
          version: 1,
          run: {
            shortName: short,
            title: "Billing docs",
            branch: `phax/${short}`,
            requiredCommands: [],
          },
          phases: [
            {
              id: "phase-01",
              title: "Billing docs",
              model: "claude-sonnet-5-5",
              effort: "medium",
              planMarkdownAnchor: "#phase-01-billing-docs",
              plannedFilesToCreate: [],
              plannedFilesToEdit: plannedPaths,
              optionalFilesToEdit: [],
              commit: { subject: "docs(billing): billing docs", body: "Documents billing." },
            },
          ],
        },
        "docs",
      ),
    );
    const loaded = loadConfigFromMainCheckout(
      repoDir,
      testHome(join(process.env["HOME"] ?? "", ".phax")),
    );
    if (Result.isFailure(loaded))
      throw new Error("phax.json does not load", { cause: loaded.failure });
    const { config } = loaded.success;
    const { runPath } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
        Effect.provide(NodeFileSystemLayer),
      ),
    );
    const statusPath = join(runPath, "run-status.json");
    writeFileSync(
      statusPath,
      `${JSON.stringify({ ...parsedJson(statusPath), state: "rate_limited" }, null, 2)}\n`,
    );
    const registryPath = join(stateRoot, "registry.json");
    const registry = parsedJson(registryPath);
    const runs = Schema.decodeUnknownSync(JsonObjects)(registry["runs"]).map((run) =>
      run["shortName"] === short ? { ...run, state: "rate_limited" } : run,
    );
    writeFileSync(registryPath, `${JSON.stringify({ ...registry, runs }, null, 2)}\n`);
    return `acme.${short}`;
  };

  const runPath = (run: string): string => join(runsDir, run);

  const recordFiles: DoRunWorld["recordFiles"] = (run) => {
    const runId = parsedJson(join(runPath(run), "run-status.json"))["runId"];
    if (typeof runId !== "string") return {};
    if (git("branch", "--list", RECORDS_BRANCH) === "") return {};
    const [commit] = git(
      "log",
      "--format=%H",
      "--fixed-strings",
      `--grep=Run-Id: ${runId}`,
      RECORDS_BRANCH,
    )
      .split("\n")
      .filter((line) => line !== "");
    if (commit === undefined) return {};
    // A record is keyed `<runId>/<phaseId>`.
    const prefix = `${runId}/phase-01/`;
    const paths = git("ls-tree", "-r", "--name-only", commit, "--", prefix)
      .split("\n")
      .filter((path) => path.startsWith(prefix));
    return Object.fromEntries(
      paths.map((path) => [basename(path), git("show", `${commit}:${path}`)] as const),
    );
  };

  const phaseCommit: DoRunWorld["phaseCommit"] = (run) => {
    const status = parsedJson(join(runPath(run), "phase-01", "status.json"));
    const commit = status["commitHash"];
    const branch = status["branchName"];
    if (typeof commit !== "string" || typeof branch !== "string") {
      throw new Error(`phase-01 of ${run} has no commit`);
    }
    git("merge-base", "--is-ancestor", commit, branch);
    return commit;
  };

  const trailers: DoRunWorld["trailers"] = (run) => {
    const message = git("log", "-1", "--format=%B", phaseCommit(run));
    // The trailers follow a `---` line, which git reads as a patch divider without --no-divider.
    return boundedOutput("git", ["interpret-trailers", "--parse", "--no-divider"], {
      boundMs: GIT_BOUND_MS,
      cwd: repoDir,
      input: message,
    })
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => {
        const at = line.indexOf(":");
        return [line.slice(0, at), line.slice(at + 1).trim()] as const;
      });
  };

  return {
    repo,
    backend: backend.impl,
    github: github.impl,
    shell: shell.impl,
    startCommit: () => git("rev-parse", "HEAD").trim(),
    setAssignments: (bounds) => {
      repo.setAssignments(bounds);
      applyConfig();
    },
    setConfig: (keys) => {
      extraConfig = { ...extraConfig, ...keys };
      applyConfig();
    },
    setHomeRouting: (priority) => {
      const home = process.env["HOME"];
      if (home === undefined) throw new Error("no HOME");
      writeFileSync(
        join(home, ".phax", "model-routing.json"),
        `${JSON.stringify({ ...DEFAULT_MODEL_ROUTING, providerPriority: priority }, null, 2)}\n`,
      );
    },
    addOrigin: () => {
      boundedOutput("git", ["init", "-q", "--bare", "-b", "main"], {
        boundMs: GIT_BOUND_MS,
        cwd: originDir,
      });
      git("remote", "add", "origin", originDir);
      git("push", "-q", "origin", "main");
    },
    call,
    agentWrites,
    handoffJustifying,
    queueHandoffDrafts: (drafts) => backend.impl.setAutoHandoffDrafts(drafts),
    draftAtHandoffTurn: () => lastDraft,
    rateLimitOnce: () =>
      backend.impl.failRunWithRateLimit(backend.impl.runIdx, { kind: "rate_limit" }),
    openPausedPlanRun,
    runFolders,
    runPath,
    runFile: (run, name) => readText(join(runPath(run), name)),
    phaseFile: (run, name) => readText(join(runPath(run), "phase-01", name)),
    runJson: (run, name) => parsedJson(join(runPath(run), name)),
    phaseJson: (run, name) => parsedJson(join(runPath(run), "phase-01", name)),
    recordFiles,
    phaseCommit,
    trailers,
    gateSteps: (run) => {
      const steps = parsedJson(join(runPath(run), "phase-01", "gate-attribution.json"))["steps"];
      return Schema.decodeUnknownSync(JsonObjects)(steps).map((step) =>
        typeof step["command"] === "string" ? step["command"] : JSON.stringify(step["command"]),
      );
    },
    git,
    dispose: () => {
      repo.dispose();
      removeTempDir(originDir);
    },
  };
}
