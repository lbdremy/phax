import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { Readable } from "node:stream";
import { Effect } from "effect";
import * as Schema from "effect/Schema";
import { vi } from "vitest";
import { runner } from "../../../src/cli/commandLibrary/commander/index.js";
import { memoryIo } from "../../../src/cli/commandLibrary/contract/conformance/memoryIo.js";
import { defineProgram, type Io } from "../../../src/cli/commandLibrary/contract/index.js";
import { makeDoCommand } from "../../../src/cli/definitions/do.js";
import { phaxProgram } from "../../../src/cli/definitions/program.js";
import { makeFakeBackend } from "../../../src/infra/fakes/backend.js";
import { makeFakeGitHub } from "../../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../../src/infra/fakes/shell.js";
import type { AssignmentBound } from "../../../src/schemas/assignments.js";
import type { DoTaskFile } from "../../../src/schemas/doTask.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import { boundedOutput, GIT_BOUND_MS } from "../../helpers/boundedSpawn.js";
import { isolateGit } from "../../helpers/isolateGit.js";
import { isolatePhaxHome } from "../../helpers/isolatePhaxHome.js";
import { removeTempDir } from "../../helpers/tempGit.js";
import { initTestRepo } from "../../helpers/testRepo.js";

// The world of the `phax do` tests before a run is named (tests/integration/doPreflight.acceptance
// .test.ts and doCommandSurface.test.ts): a git repository in a temporary directory with its own
// identity, holding committed docs/export.md, README.md, a.ts and pnpm-lock.yaml, and a phax.json
// (namespace `acme`, a state root of its own, pnpm-lock.yaml protected, two gate profiles with
// distinct steps); a temporary PHAX home; and `phax do` on the runner over its memory Io with the
// fake backend, GitHub and shell layers. It reads nothing outside its temporary directories.
//
// A test file that builds it hoists the `node:os` mock of tests/helpers/isolatePhaxHome.ts, so
// that the PHAX home paths phax computes follow the temporary home.

/** A do-task document as a test writes it: its `$schema` any string, so that a test can give
 *  another stamp. */
type TaskDocument = Omit<DoTaskFile, "$schema"> & { readonly $schema: string };

/** The registry's entries, as far as `created()` reads them. */
const RegistryRuns = Schema.Struct({
  runs: Schema.Array(Schema.Struct({ namespace: Schema.String, shortName: Schema.String })),
});

/** The repository's git identity: the operator a call with a terminal and no --by names. */
export const OPERATOR = { name: "Ada Lovelace", email: "ada@example.com" } as const;
const NAMESPACE = "acme";

/** The gate profiles phax.json defines: `standard` with one every-phase and one terminal step,
 *  `docs` with one every-phase step. */
export const GATE_PROFILES = {
  standard: {
    protectedPaths: [],
    beforeGate: [],
    steps: [
      { command: "pnpm typecheck", surface: "local", firing: "every-phase" },
      { command: "pnpm check:full", surface: "local", firing: "terminal" },
    ],
  },
  docs: {
    protectedPaths: [],
    beforeGate: [],
    steps: [{ command: "pnpm docs:check", surface: "local", firing: "every-phase" }],
  },
} as const;

/** What the call wrote and how it ended. */
export interface DoCallResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** What phax keeps of a run that a refused call or a dry run must not have made. */
interface Created {
  /** The folders under `<stateRoot>/runs/`. */
  readonly runFolders: ReadonlyArray<string>;
  /** The registry's entries, as `<namespace>.<shortName>`. */
  readonly registry: ReadonlyArray<string>;
  /** The repository's `phax/*` branches. */
  readonly branches: ReadonlyArray<string>;
  /** The repository's worktrees other than its main checkout. */
  readonly worktrees: ReadonlyArray<string>;
}

/** What `created()` answers when nothing was made. */
export const NOTHING_CREATED: Created = {
  runFolders: [],
  registry: [],
  branches: [],
  worktrees: [],
};

export interface DoRepo {
  readonly repoDir: string;
  /** The state root phax.json names. */
  readonly stateRoot: string;
  /** Writes task.json at the repository root, a document as two-space JSON or a text as it is,
   *  and returns its absolute path. task.json stays untracked, as a caller's task file does. */
  readonly writeTask: (task: TaskDocument | Record<string, unknown> | string) => string;
  /** The spec's task.json, stamped with the current do-task URL, `overrides` laid over it. */
  readonly taskDocument: (overrides?: Partial<TaskDocument>) => TaskDocument;
  /** Rewrites and commits phax.json with `do.maxFiles` set to `n`, or without `do` for null. */
  readonly setMaxFiles: (n: number | null) => void;
  /** Rewrites and commits phax.json with these assignment bounds. */
  readonly setAssignments: (bounds: ReadonlyArray<AssignmentBound>) => void;
  /** Writes a file in the working tree without committing it. */
  readonly writeUntracked: (rel: string, text: string) => void;
  /** Commits the working tree's file at `rel`, as it is. */
  readonly commitFile: (rel: string) => void;
  /** Removes the working tree's file at `rel`. */
  readonly removeFile: (rel: string) => void;
  /** `phax <argv>` through the runner's memory Io, from the repository root. `stdin` is what the
   *  runner reads for `--task -` and what the run's Terminal port reads (process.stdin, swapped
   *  for the call); `terminal` says whether stdin is a terminal for both. */
  readonly doCall: (
    argv: ReadonlyArray<string>,
    options: { readonly stdin?: string; readonly terminal: boolean },
  ) => Promise<DoCallResult>;
  /** The run folders, registry entries, `phax/*` branches and worktrees that exist. */
  readonly created: () => Created;
  readonly dispose: () => void;
}

/** `process.stdin` replaced by a stream holding `text`, its `isTTY` `terminal`, while `run` runs:
 *  the shorthand's `-` is read by the run through the Terminal port, built over process.stdin. */
async function withStdin<T>(text: string, terminal: boolean, run: () => Promise<T>): Promise<T> {
  const original = Object.getOwnPropertyDescriptor(process, "stdin");
  const stream = Object.assign(Readable.from(text === "" ? [] : [text]), { isTTY: terminal });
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

/** Builds the world; call `dispose` to remove it and restore the environment. */
export function makeDoRepo(): DoRepo {
  const restoreGit = isolateGit();
  const home = isolatePhaxHome();
  const repoDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-do-repo-")));
  const stateRoot = realpathSync(mkdtempSync(join(tmpdir(), "phax-do-state-")));
  const git = (...args: ReadonlyArray<string>): string =>
    boundedOutput("git", [...args], { boundMs: GIT_BOUND_MS, cwd: repoDir });
  const write = (rel: string, text: string): void => {
    const abs = join(repoDir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  };

  let doConfig: { readonly maxFiles: number } | null = null;
  let assignments: ReadonlyArray<AssignmentBound> | null = null;
  const writeConfig = (): void => {
    write(
      "phax.json",
      `${JSON.stringify(
        {
          $schema: currentSchemaUrl("phax-config"),
          name: NAMESPACE,
          state: { root: stateRoot },
          beforeGate: [],
          gateProfiles: GATE_PROFILES,
          protectedPaths: ["pnpm-lock.yaml"],
          ...(assignments === null ? {} : { assignments }),
          ...(doConfig === null ? {} : { do: doConfig }),
        },
        null,
        2,
      )}\n`,
    );
  };
  // Committed, so that the tree stays clean; a rewrite that changes nothing commits nothing.
  const commitConfig = (): void => {
    writeConfig();
    if (git("status", "--porcelain", "--", "phax.json") === "") return;
    git("add", "phax.json");
    git("commit", "-q", "-m", "config");
  };

  initTestRepo(repoDir, { initialBranch: "main", identity: OPERATOR });
  writeConfig();
  write("docs/export.md", "# Export\n");
  write("README.md", "# Acme\n");
  write("a.ts", "export const a = 1;\n");
  write("pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
  git("add", "-A");
  git("commit", "-q", "-m", "seed");

  const taskDocument = (overrides: Partial<TaskDocument> = {}): TaskDocument => ({
    $schema: currentSchemaUrl("do-task"),
    title: "Export invoices as CSV from the billing page",
    intent: "Add a CSV export of invoices to the billing page.\nUse the ledger's minor units.",
    gateProfile: "standard",
    model: null,
    effort: null,
    plannedFilesToCreate: ["src/app/exportInvoices.ts", "src/app/exportInvoices.test.ts"],
    plannedFilesToEdit: ["docs/export.md"],
    optionalFilesToEdit: ["src/app/index.ts"],
    commit: {
      subject: "feat(billing): export invoices as CSV",
      body: "Adds the CSV export use case and documents it.",
    },
    ...overrides,
  });

  const writeTask = (task: TaskDocument | Record<string, unknown> | string): string => {
    const path = join(repoDir, "task.json");
    writeFileSync(path, typeof task === "string" ? task : `${JSON.stringify(task, null, 2)}\n`);
    return path;
  };

  // The runner reads `--task <file>` through its Io: from the disk, from the repository root.
  const readFile: Io["readFile"] = (path) =>
    Effect.try({
      try: () => new Uint8Array(readFileSync(isAbsolute(path) ? path : join(repoDir, path))),
      catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
    });

  const doCall: DoRepo["doCall"] = async (argv, options) => {
    const deps = {
      backendLayer: makeFakeBackend().layer,
      githubLayer: makeFakeGitHub().layer,
      shellLayer: makeFakeShell().layer,
    };
    const program = defineProgram({
      name: "phax",
      version: phaxProgram.version,
      messageFormat: phaxProgram.messageFormat,
      exits: phaxProgram.exits,
      refusalHint: "Run `phax --help` for usage.",
      // phax's variables and preflight: the home is checked and handed to the command's run.
      ...(phaxProgram.env === undefined ? {} : { env: phaxProgram.env }),
      ...(phaxProgram.preflight === undefined ? {} : { preflight: phaxProgram.preflight }),
      ...(phaxProgram.renderNext === undefined ? {} : { renderNext: phaxProgram.renderNext }),
      commands: [makeDoCommand(deps)],
    });
    const stdin = options.stdin ?? "";
    const memory = memoryIo({ argv, stdin, stdinIsTerminal: options.terminal });
    const io: Io = { ...memory.io, readFile };
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(repoDir);
    try {
      const code = await withStdin(stdin, options.terminal, () =>
        Effect.runPromise(runner.run(program, io)),
      );
      return { code, stdout: memory.out(), stderr: memory.err() };
    } finally {
      cwd.mockRestore();
    }
  };

  const created = (): Created => {
    const runsDir = join(stateRoot, "runs");
    const registryPath = join(stateRoot, "registry.json");
    const registry = existsSync(registryPath)
      ? Schema.decodeUnknownSync(RegistryRuns)(
          JSON.parse(readFileSync(registryPath, "utf8")),
        ).runs.map((run) => `${run.namespace}.${run.shortName}`)
      : [];
    const branches = git("branch", "--list", "phax/*", "--format=%(refname:short)")
      .split("\n")
      .filter((line) => line !== "");
    const worktrees = git("worktree", "list", "--porcelain")
      .split("\n")
      .filter((line) => line.startsWith("worktree "))
      .map((line) => line.slice("worktree ".length))
      .filter((path) => realpathSync(path) !== repoDir);
    return {
      runFolders: existsSync(runsDir) ? readdirSync(runsDir).toSorted() : [],
      registry,
      branches,
      worktrees,
    };
  };

  return {
    repoDir,
    stateRoot,
    writeTask,
    taskDocument,
    setMaxFiles: (n) => {
      doConfig = n === null ? null : { maxFiles: n };
      commitConfig();
    },
    setAssignments: (bounds) => {
      assignments = bounds;
      commitConfig();
    },
    writeUntracked: write,
    commitFile: (rel) => {
      git("add", "--", rel);
      git("commit", "-q", "-m", `add ${rel}`);
    },
    removeFile: (rel) => rmSync(join(repoDir, rel)),
    doCall,
    created,
    dispose: () => {
      removeTempDir(repoDir);
      removeTempDir(stateRoot);
      home.restore();
      restoreGit();
    },
  };
}
