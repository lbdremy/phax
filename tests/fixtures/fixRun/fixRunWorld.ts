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
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { Effect, Result } from "effect";
import * as Schema from "effect/Schema";
import { vi } from "vitest";
import { loadConfigFromMainCheckout, type LoadedConfig } from "../../../src/app/loadConfig.js";
import { createRunFolder } from "../../../src/app/runFolder.js";
import { runner } from "../../../src/cli/commandLibrary/commander/index.js";
import { memoryIo } from "../../../src/cli/commandLibrary/contract/conformance/memoryIo.js";
import { defineProgram } from "../../../src/cli/commandLibrary/contract/index.js";
import { archiveCommand } from "../../../src/cli/definitions/archive.js";
import { makeDoCommand } from "../../../src/cli/definitions/do.js";
import { findingGroup } from "../../../src/cli/definitions/finding.js";
import { lsCommand } from "../../../src/cli/definitions/ls.js";
import { phaxProgram } from "../../../src/cli/definitions/program.js";
import { makeResumeCommand } from "../../../src/cli/definitions/resume.js";
import { decodeClaudeSessionId, decodeShortName } from "../../../src/domain/branded.js";
import { makeFakeBackend } from "../../../src/infra/fakes/backend.js";
import { makeFakeGitHub } from "../../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../../src/infra/fs.js";
import type { PullRequestState } from "../../../src/ports/github.js";
import {
  type CodeReviewFinding,
  codeReviewFileText,
  type PersistedCodeReviewFinding,
} from "../../../src/schemas/codeReview.js";
import { complianceReviewFileText } from "../../../src/schemas/complianceReview.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import type { PhaxPlan } from "../../../src/schemas/phaxPlan.js";
import { CURRENT_STAMPS } from "../../../src/schemas/release.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";
import { boundedOutput, GIT_BOUND_MS } from "../../helpers/boundedSpawn.js";
import { isolateGit } from "../../helpers/isolateGit.js";
import { isolatePhaxHome } from "../../helpers/isolatePhaxHome.js";
import { phaseStatusFile } from "../../helpers/phaseStatusFixture.js";
import { planMdFor } from "../../helpers/planMarkdown.js";
import { RECORDED_RUN } from "../../helpers/runStatusFixture.js";
import { removeTempDir } from "../../helpers/tempGit.js";
import { testHome } from "../../helpers/testHome.js";
import { initTestRepo } from "../../helpers/testRepo.js";

// The frozen world of the `phax do --fixes` acceptance tests (tests/integration/fixRun.acceptance
// .test.ts). It imports from src/ and tests/helpers/ only, never from another fixture, so nothing a
// later phase changes judges those tests.
//
// In temporary directories only: a git repository on `main` with its own identity and a bare
// `origin`, a temporary PHAX home and a state root of its own. phax.json names the namespace
// `acme`, the gate profiles `standard` and `docs`, the records in the repository itself, and the
// finishes `light` (`publish: "none"`) and `no-review` (`codeReview: false`). The run `gate-retry`
// is in `review_open`: three committed phases, each on its own branch and worktree, its final
// branch `phax/gate-retry--phase-03` with its worktree, the recorded gate profile `standard`, a
// phax-plan.json whose acceptance phase lists `tests/e2e/gate.test.ts`, a code review holding F2
// and F5 (both at `src/app/retry.ts`) and F3 (at the acceptance test file), a compliance review
// holding C1, and, unless the world is built without one, a publication.json naming pull request
// #42, its final branch then pushed to origin. The run `archived-run` was archived by `phax
// archive`.
//
// One program holds `phax do`, `phax resume`, `phax finding`, `phax archive` and `phax ls`, `do`
// and `resume` over one fake backend, GitHub and shell, over real git. The fake agent's phase turn
// writes what the test set (by default it rewrites F2's line), each handoff turn fills phax's
// draft, and each code-review session answers what the test set (no finding by default).
//
// A test file that builds it hoists the `node:os` mock of tests/helpers/isolatePhaxHome.ts, so
// that the PHAX home paths phax computes follow the temporary home.

const NAMESPACE = "acme";
const NOW = "2026-12-30T10:00:00.000Z";
const OPERATOR = { name: "Ada Lovelace", email: "ada@example.com" } as const;

/** The reviewed run, its final branch and its pull request. */
export const REVIEWED = "gate-retry";
export const FINAL_BRANCH = `phax/${REVIEWED}--phase-03`;
export const PULL_REQUEST = "https://github.com/acme/shop/pull/42";

/** The run that was archived. */
export const ARCHIVED = "archived-run";

/** The file F2 and F5 are about, and their lines. */
export const RETRY_FILE = "src/app/retry.ts";
export const F2_LINE = 77;
export const F5_LINE = 20;

/** The acceptance test file the reviewed run's plan pins, which F3 is about. */
export const ACCEPTANCE_FILE = "tests/e2e/gate.test.ts";

/** The reviewed run's code-review findings, as code-review.json records them. */
export const F2: PersistedCodeReviewFinding = {
  id: "F2",
  severity: "bug",
  file: RETRY_FILE,
  line: F2_LINE,
  message: "The backoff has no upper bound: a retried step waits longer each time, forever.",
  lens: "core",
  escape: "omission",
  criterion: "ac-retry-bounded",
  suggestion: "Cap the backoff at MAX_BACKOFF_MS.",
};
const F3: PersistedCodeReviewFinding = {
  id: "F3",
  severity: "concern",
  file: ACCEPTANCE_FILE,
  line: 4,
  message: "The acceptance test asserts the log, not the exit code.",
  lens: "acceptance",
  escape: "weakened",
  criterion: "ac-retry-bounded",
  suggestion: "Assert the exit code first.",
};
const F5: PersistedCodeReviewFinding = {
  id: "F5",
  severity: "concern",
  file: RETRY_FILE,
  line: F5_LINE,
  message: "The retry swallows the gate's error.",
  lens: "core",
  escape: "omission",
  criterion: null,
  suggestion: "Surface the error to the caller.",
};

/** The files the reviewed run's three phases changed, besides retry.ts. */
const REVIEWED_FILES = [
  "src/app/backoff.ts",
  "src/app/loop.ts",
  "src/app/gate.ts",
  "docs/retry.md",
] as const;

const GATE_PROFILES = {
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

/** retry.ts as the reviewed run left it: one hundred numbered lines. */
const retryText = (): string =>
  `${Array.from({ length: 100 }, (_, i) => `export const step${i + 1} = ${i + 1};`).join("\n")}\n`;

/** One change the fake agent makes in its worktree: line `line` of `path` replaced by `text`, or,
 *  with `line` null, the file written whole with `text`. */
interface AgentEdit {
  readonly path: string;
  readonly line: number | null;
  readonly text: string;
}

/** One committed phase of a seeded run: its changes and what its plan says of them. */
interface SeedPhase {
  readonly title: string;
  readonly edits: ReadonlyArray<AgentEdit>;
  readonly create: ReadonlyArray<string>;
  readonly edit: ReadonlyArray<string>;
  readonly acceptance: { readonly passedBy: string; readonly files: string[] } | null;
}

/** What a fix run's own code review answers. */
type FixReview = "none" | "concern" | "bug";

/** The bug the fix's own code review reports when it answers `bug`. */
const OWN_BUG: CodeReviewFinding = {
  severity: "bug",
  file: RETRY_FILE,
  line: F2_LINE,
  message: "The cap now overflows on the tenth retry.",
  lens: "core",
  escape: "omission",
  criterion: null,
  suggestion: "Compute the cap in milliseconds.",
};
const OWN_CONCERN: CodeReviewFinding = {
  ...OWN_BUG,
  severity: "concern",
  message: "The cap deserves a comment.",
  suggestion: "Say why the cap is what it is.",
};

/** A pull request state answer: a state, or a failure to read it. */
type PullRequestAnswer = PullRequestState | "unreadable";

export interface FixRunWorldOptions {
  /** Whether the reviewed run has pull request #42 in publication.json: true by default. */
  readonly pullRequest?: boolean;
  /** phax.json's `review.code.enabled`: true by default. */
  readonly codeReview?: boolean;
  /** phax.json's `publish`: `{ auto: true }` by default, the publication level `pull-request`. */
  readonly publish?: Readonly<Record<string, unknown>>;
}

/** How a call ended and what it wrote. */
export interface FixCallResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  /** stdout and stderr interleaved, in the order written. */
  readonly output: string;
  /** stdout and stderr interleaved as they stood when the first phase turn of the call started,
   *  or null when no phase turn started. */
  readonly beforePhaseTurn: string | null;
  /** The run folder the call created, `<namespace>.<shortName>`, if exactly one. */
  readonly run: string | undefined;
}

/** What a refused call must not have made. */
interface Created {
  readonly runFolders: ReadonlyArray<string>;
  readonly registry: ReadonlyArray<string>;
  /** Every branch with its tip. */
  readonly branches: ReadonlyArray<string>;
  readonly worktrees: ReadonlyArray<string>;
}

/** A finding as `phax finding list --json` answers it: its fate, and the commit its latest fix
 *  names. */
interface FindingFate {
  readonly fate: string;
  readonly commit: string | null;
}

export interface FixRunWorld {
  readonly repoDir: string;
  /** The reviewed run's final worktree. */
  readonly finalWorktree: string;
  /** The reviewed run's run id. */
  readonly reviewedRunId: string;
  /** `phax <argv>` from the repository root, with no terminal. */
  readonly call: (argv: ReadonlyArray<string>) => Promise<FixCallResult>;

  // ── What a test sets before a call ──────────────────────────────────────────
  /** The next pull request state reads answer these, in order; the last stays. */
  readonly pullRequestAnswers: (answers: ReadonlyArray<PullRequestAnswer>) => void;
  /** Every fix run's own code review answers this from now on. */
  readonly fixReview: (review: FixReview) => void;
  /** Every phase turn from now on makes these changes in its worktree. */
  readonly agentWrites: (edits: ReadonlyArray<AgentEdit>) => void;
  /** The next phase turn stops on a rate limit, once its changes are written: the run pauses. */
  readonly rateLimitNextPhaseTurn: () => void;
  /** Every gate step fails from now on. */
  readonly gateAlwaysFails: () => void;
  /** origin's copy of the final branch gains a commit the repository's does not hold, so that the
   *  next push of the final branch is refused. */
  readonly remoteRefusesNextPush: () => void;
  /** Writes `text` at `path` in the final worktree, uncommitted. */
  readonly writeInFinalWorktree: (path: string, text: string) => void;
  /** Restores `path` in the final worktree to its committed text. */
  readonly restoreInFinalWorktree: (path: string) => void;
  /** Commits line `line` of `path` replaced by `text` on the final branch, in its worktree: the
   *  new tip. */
  readonly commitOnFinalBranch: (edit: AgentEdit) => string;

  // ── Readers ────────────────────────────────────────────────────────────────
  readonly finalTip: () => string;
  /** The final branch's first-parent subjects, newest first. */
  readonly finalLog: () => ReadonlyArray<string>;
  /** origin's copy of the final branch, or null when origin has none. */
  readonly originTip: () => string | null;
  /** A branch's tip, or null when there is none. */
  readonly branchTip: (branch: string) => string | null;
  /** A commit's trailers, in order. */
  readonly trailers: (commit: string) => ReadonlyArray<readonly [string, string]>;
  /** A run's do-request.json, parsed. */
  readonly doRequest: (shortName: string) => Record<string, unknown>;
  /** A run's run-status.json, parsed. */
  readonly runStatus: (shortName: string) => Record<string, unknown>;
  /** A run's phase-01 status.json, parsed. */
  readonly phaseStatus: (shortName: string) => Record<string, unknown>;
  /** Each code-review finding of `ref`, by id, as `phax finding list <ref> --json` answers. */
  readonly fates: (ref: string) => Promise<Readonly<Record<string, FindingFate>>>;
  /** The bodies of the comments posted on a pull request, with its URL. */
  readonly comments: () => ReadonlyArray<{ readonly pullRequest: string; readonly body: string }>;
  /** How many pull requests were created. */
  readonly createdPullRequests: () => number;
  /** The prompts of the phase turns, in order. */
  readonly phasePrompts: () => ReadonlyArray<string>;
  /** The prompts of the code-review sessions, in order. */
  readonly codeReviewPrompts: () => ReadonlyArray<string>;
  /** Every call the fake backend answered: turns, resumes and completions. */
  readonly backendCalls: () => number;
  /** The folder names under `<stateRoot>/runs/`. */
  readonly runFolders: () => ReadonlyArray<string>;
  /** The run folders, registry entries, branches and worktrees that exist. */
  readonly created: () => Created;
  /** `git <args>` in the main checkout: its stdout. */
  readonly git: (...args: ReadonlyArray<string>) => string;
  /** `git <args>` in `cwd`: its stdout. */
  readonly gitIn: (cwd: string, ...args: ReadonlyArray<string>) => string;
  readonly dispose: () => void;
}

const JsonObject = Schema.Record(Schema.String, Schema.Unknown);
const JsonObjects = Schema.Array(JsonObject);
const RegistryRuns = Schema.Struct({
  runs: Schema.Array(Schema.Struct({ namespace: Schema.String, shortName: Schema.String })),
});
const FindingListAnswer = Schema.Struct({
  findings: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      fate: Schema.String,
      history: Schema.Array(
        Schema.Struct({ fate: Schema.String, commit: Schema.optionalKey(Schema.String) }),
      ),
    }),
  ),
});

const readJson = (path: string): Record<string, unknown> =>
  Schema.decodeUnknownSync(JsonObject)(JSON.parse(readFileSync(path, "utf8")));
const writeJson = (path: string, value: unknown): void =>
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

/** Line `line` of `text` replaced by `replacement`. */
function replaceLine(text: string, line: number, replacement: string): string {
  const lines = text.split("\n");
  lines[line - 1] = replacement;
  return lines.join("\n");
}

/** `edit` made in `root`. */
function applyEdit(root: string, edit: AgentEdit): void {
  const abs = join(root, edit.path);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(
    abs,
    edit.line === null ? edit.text : replaceLine(readFileSync(abs, "utf8"), edit.line, edit.text),
  );
}

/** `process.stdin` replaced by an empty stream that is no terminal, while `run` runs. */
async function withoutTerminal<T>(run: () => Promise<T>): Promise<T> {
  const original = Object.getOwnPropertyDescriptor(process, "stdin");
  const stream = Object.assign(Readable.from([]), { isTTY: false });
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
export async function makeFixRunWorld(options: FixRunWorldOptions = {}): Promise<FixRunWorld> {
  const restoreGit = isolateGit();
  const phaxHome = isolatePhaxHome();
  const repoDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-fixw-repo-")));
  const stateRoot = realpathSync(mkdtempSync(join(tmpdir(), "phax-fixw-state-")));
  const originDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-fixw-origin-")));
  const dispose = (): void => {
    removeTempDir(repoDir);
    removeTempDir(stateRoot);
    removeTempDir(originDir);
    phaxHome.restore();
    restoreGit();
  };
  try {
    const gitIn = (cwd: string, ...args: ReadonlyArray<string>): string =>
      boundedOutput("git", [...args], { boundMs: GIT_BOUND_MS, cwd });
    const git = (...args: ReadonlyArray<string>): string => gitIn(repoDir, ...args);
    const write = (root: string, rel: string, text: string): void =>
      applyEdit(root, { path: rel, line: null, text });

    // ── The project ──────────────────────────────────────────────────────────
    initTestRepo(repoDir, { initialBranch: "main", identity: OPERATOR });
    write(
      repoDir,
      "phax.json",
      `${JSON.stringify(
        {
          $schema: currentSchemaUrl("phax-config"),
          name: NAMESPACE,
          state: { root: stateRoot },
          beforeGate: [],
          gateProfiles: GATE_PROFILES,
          review: { code: { enabled: options.codeReview ?? true } },
          publish: options.publish ?? { auto: true },
          records: { transcript: false, destination: { kind: "in-repo" }, autoPush: false },
          finishes: { light: { publish: "none" }, "no-review": { codeReview: false } },
        },
        null,
        2,
      )}\n`,
    );
    write(repoDir, "README.md", "# Shop\n");
    write(repoDir, "src/app/index.ts", "export {};\n");
    git("add", "-A");
    git("commit", "-q", "-m", "chore: initial commit");
    const mainTip = git("rev-parse", "HEAD").trim();
    gitIn(originDir, "init", "-q", "--bare", "-b", "main");
    git("remote", "add", "origin", originDir);
    git("push", "-q", "origin", "main");

    const home = testHome(join(phaxHome.home, ".phax"));
    const loaded = (): LoadedConfig => {
      const read = loadConfigFromMainCheckout(repoDir, home);
      if (Result.isFailure(read)) {
        throw new Error("phax.json does not load", { cause: read.failure });
      }
      return read.success;
    };

    // ── A run in review, its phases committed on their branches and worktrees ──
    const seedRun = async (short: string, phases: readonly [SeedPhase, ...SeedPhase[]]) => {
      const shortName = Result.getOrThrow(decodeShortName(short));
      const runBranch = `phax/${short}`;
      const phaseId = (i: number) => `phase-${String(i + 1).padStart(2, "0")}`;
      const planPhase = (phase: SeedPhase, i: number): PhaxPlan["phases"][number] => ({
        id: phaseId(i),
        title: phase.title,
        model: "claude-opus-5-5",
        effort: "medium",
        planMarkdownAnchor: `#${phaseId(i)}`,
        plannedFilesToCreate: [...phase.create],
        plannedFilesToEdit: [...phase.edit],
        optionalFilesToEdit: [],
        mode: "headless",
        acceptance: phase.acceptance,
        testLines: [],
        commit: { subject: `feat(gate): ${phase.title.toLowerCase()}`, body: phase.title },
      });
      const [first, ...rest] = phases;
      const plan: PhaxPlan = {
        run: {
          shortName,
          title: short,
          branch: runBranch,
          requiredCommands: [],
          gateProfile: "standard",
        },
        phases: [planPhase(first, 0), ...rest.map((phase, i) => planPhase(phase, i + 1))],
      };
      const { runPath, runId } = await Effect.runPromise(
        createRunFolder(shortName, planMdFor(plan), plan, loaded().config, RECORDED_RUN).pipe(
          Effect.provide(NodeFileSystemLayer),
        ),
      );
      git("branch", runBranch, mainTip);
      let from = runBranch;
      let base = mainTip;
      let worktree = "";
      let branch = "";
      for (const [i, phase] of phases.entries()) {
        branch = `${runBranch}--${phaseId(i)}`;
        worktree = join(stateRoot, "worktrees", short, phaseId(i));
        mkdirSync(dirname(worktree), { recursive: true });
        git("worktree", "add", "-q", "-b", branch, worktree, from);
        for (const edit of phase.edits) applyEdit(worktree, edit);
        gitIn(worktree, "add", "-A");
        gitIn(worktree, "commit", "-q", "-m", `feat(gate): ${phase.title.toLowerCase()}`);
        const commit = gitIn(worktree, "rev-parse", "HEAD").trim();
        mkdirSync(join(runPath, phaseId(i)), { recursive: true });
        writeJson(
          join(runPath, phaseId(i), "status.json"),
          phaseStatusFile({
            phaseId: phaseId(i),
            phaseIndex: i,
            state: "committed",
            model: "claude-opus-5-5",
            effort: "medium",
            branchName: branch,
            base,
            createdAt: NOW,
            updatedAt: NOW,
            worktreePath: worktree,
            claudeSessionId: `session-${short}-${i}`,
            commitHash: commit,
          }),
        );
        from = branch;
        base = commit;
      }
      const statusPath = join(runPath, "run-status.json");
      writeJson(statusPath, {
        ...readJson(statusPath),
        state: "review_open",
        currentPhaseIndex: phases.length - 1,
        gateProfileId: "standard",
      });
      const registryPath = join(stateRoot, "registry.json");
      const registry = readJson(registryPath);
      writeJson(registryPath, {
        ...registry,
        runs: Schema.decodeUnknownSync(JsonObjects)(registry["runs"]).map((run) =>
          run["shortName"] === short ? { ...run, state: "review_open" } : run,
        ),
      });
      return { runPath, runId, worktree, branch };
    };

    const reviewed = await seedRun(REVIEWED, [
      {
        title: "Write the gate's acceptance test",
        edits: [{ path: ACCEPTANCE_FILE, line: null, text: "// the gate's acceptance test\n" }],
        create: [ACCEPTANCE_FILE],
        edit: [],
        acceptance: { passedBy: "phase-02", files: [ACCEPTANCE_FILE] },
      },
      {
        title: "Retry the gate",
        edits: [
          { path: RETRY_FILE, line: null, text: retryText() },
          ...REVIEWED_FILES.slice(0, 3).map((path) => ({
            path,
            line: null,
            text: `// ${path}\n`,
          })),
        ],
        create: [RETRY_FILE, ...REVIEWED_FILES.slice(0, 3)],
        edit: [ACCEPTANCE_FILE],
        acceptance: null,
      },
      {
        title: "Document the retry",
        edits: [{ path: "docs/retry.md", line: null, text: "# Retry\n" }],
        create: ["docs/retry.md"],
        edit: [],
        acceptance: null,
      },
    ]);
    writeFileSync(
      join(reviewed.runPath, "code-review.json"),
      codeReviewFileText({ findings: [F2, F3, F5] }),
    );
    writeFileSync(
      join(reviewed.runPath, "compliance-review.json"),
      complianceReviewFileText({
        verdict: "conformant-with-deviations",
        summary: "One deviation.",
        perPhase: [
          {
            phaseId: "phase-02",
            verdict: "conformant-with-deviations",
            findings: [
              { id: "C1", dimension: "tests", severity: "deviation", message: "No unit test." },
            ],
          },
        ],
        unplannedChanges: [],
        unmetPromises: [],
        attentionPoints: [],
        pointers: [],
      }),
    );
    if (options.pullRequest ?? true) {
      git("push", "-q", "origin", FINAL_BRANCH);
      writeJson(join(reviewed.runPath, "publication.json"), {
        $schema: currentSchemaUrl("publication"),
        enabled: true,
        provider: "github",
        remote: "origin",
        branch: FINAL_BRANCH,
        pushStatus: "pushed",
        prStatus: "created",
        pullRequestUrl: PULL_REQUEST,
        createdAt: NOW,
      });
    }

    // ── The fakes, and the program ───────────────────────────────────────────
    const backend = makeFakeBackend();
    const github = makeFakeGitHub();
    const shell = makeFakeShell();
    const deps = {
      backendLayer: backend.layer,
      githubLayer: github.layer,
      shellLayer: shell.layer,
    };
    for (let i = 0; i < 64; i++) {
      backend.impl.addResumeResponse({
        sessionId: Result.getOrThrow(decodeClaudeSessionId(`session-resume-${i}`)),
        outputPath: "",
        finalText: "",
      });
    }
    backend.impl.setAutoHandoffContent("The findings were fixed.");

    let review: FixReview = "none";
    let edits: ReadonlyArray<AgentEdit> = [
      { path: RETRY_FILE, line: F2_LINE, text: "export const step77 = Math.min(77, 60); // F2" },
    ];
    let rateLimitNext = false;
    let onPhaseTurn: (() => void) | null = null;
    let sessions = 0;
    backend.impl.setOnRunAgent((_prompt, turn) => {
      const isReview = (turn.outputJsonlPath ?? "").endsWith("code-review.session.jsonl");
      const findings = review === "bug" ? [OWN_BUG] : review === "concern" ? [OWN_CONCERN] : [];
      backend.impl.runResponses[backend.impl.runIdx] = {
        structured: null,
        sessionId: Result.getOrThrow(decodeClaudeSessionId(`session-run-${sessions++}`)),
        outputPath: "",
        finalText: JSON.stringify({
          $schema: schemaUrl("code-review-answer", CURRENT_STAMPS["code-review-answer"]),
          findings,
        }),
      };
      if (isReview || turn.phaseFolderPath === undefined) return;
      onPhaseTurn?.();
      onPhaseTurn = null;
      for (const edit of edits) applyEdit(turn.cwd, edit);
      if (rateLimitNext) {
        rateLimitNext = false;
        backend.impl.failRunWithRateLimit(backend.impl.runIdx, { kind: "rate_limit" });
      }
    });

    let answers: PullRequestAnswer[] = [];
    const stateOf = github.impl.pullRequestState.bind(github.impl);
    github.impl.pullRequestState = (input) => {
      const next = answers.shift();
      if (next === "unreadable") github.impl.failNextPullRequestState("HTTP 502: Bad Gateway");
      else if (next !== undefined) github.impl.setPullRequestState(next);
      return stateOf(input);
    };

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
        makeResumeCommand(deps),
        findingGroup,
        archiveCommand,
        lsCommand,
      ],
    });

    const runsDir = join(stateRoot, "runs");
    const runFolders = (): ReadonlyArray<string> =>
      existsSync(runsDir) ? readdirSync(runsDir).toSorted() : [];

    const call: FixRunWorld["call"] = async (argv) => {
      const before = new Set(runFolders());
      const memory = memoryIo({ argv, stdin: "", stdinIsTerminal: false });
      const interleaved = (): string =>
        memory
          .writes()
          .map((each) => each.text)
          .join("");
      let beforePhaseTurn: string | null = null;
      onPhaseTurn = () => {
        beforePhaseTurn = interleaved();
      };
      const cwd = vi.spyOn(process, "cwd").mockReturnValue(repoDir);
      try {
        const code = await withoutTerminal(() => Effect.runPromise(runner.run(program, memory.io)));
        const made = runFolders().filter((name) => !before.has(name));
        return {
          code,
          stdout: memory.out(),
          stderr: memory.err(),
          output: interleaved(),
          beforePhaseTurn,
          run: made.length === 1 ? made[0] : undefined,
        };
      } finally {
        onPhaseTurn = null;
        cwd.mockRestore();
      }
    };

    // ── The archived run ─────────────────────────────────────────────────────
    await seedRun(ARCHIVED, [
      {
        title: "Archive me",
        edits: [{ path: "docs/archived.md", line: null, text: "# Archived\n" }],
        create: ["docs/archived.md"],
        edit: [],
        acceptance: null,
      },
    ]);
    const archived = await call(["archive", ARCHIVED, "--force"]);
    if (archived.code !== 0) {
      throw new Error(`phax archive ${ARCHIVED} failed: ${archived.stderr}`);
    }

    const runFolderOf = (shortName: string): string => join(runsDir, `${NAMESPACE}.${shortName}`);
    const branchTip = (branch: string): string | null => {
      const tip = git("for-each-ref", "--format=%(objectname)", `refs/heads/${branch}`).trim();
      return tip === "" ? null : tip;
    };

    return {
      repoDir,
      finalWorktree: reviewed.worktree,
      reviewedRunId: reviewed.runId,
      call,
      pullRequestAnswers: (next) => {
        answers = [...next];
      },
      fixReview: (next) => {
        review = next;
      },
      agentWrites: (next) => {
        edits = next;
      },
      rateLimitNextPhaseTurn: () => {
        rateLimitNext = true;
      },
      gateAlwaysFails: () => {
        for (const step of GATE_PROFILES.standard.steps) {
          shell.impl.setResponse(step.command, { exitCode: 1, stdout: "", stderr: "1 failed" });
        }
      },
      remoteRefusesNextPush: () => {
        const tip = git("rev-parse", `refs/remotes/origin/${FINAL_BRANCH}`).trim();
        const tree = git("rev-parse", `${tip}^{tree}`).trim();
        const other = git(
          "commit-tree",
          tree,
          "-p",
          tip,
          "-m",
          "chore: pushed from elsewhere",
        ).trim();
        git("push", "-q", "origin", `${other}:refs/heads/${FINAL_BRANCH}`);
      },
      writeInFinalWorktree: (path, text) => write(reviewed.worktree, path, text),
      restoreInFinalWorktree: (path) => gitIn(reviewed.worktree, "checkout", "--", path),
      commitOnFinalBranch: (edit) => {
        applyEdit(reviewed.worktree, edit);
        gitIn(reviewed.worktree, "commit", "-q", "-am", `chore: ${edit.text}`);
        return gitIn(reviewed.worktree, "rev-parse", "HEAD").trim();
      },
      finalTip: () => git("rev-parse", `refs/heads/${FINAL_BRANCH}`).trim(),
      finalLog: () =>
        git("log", "--first-parent", "--format=%s", FINAL_BRANCH)
          .split("\n")
          .filter((line) => line !== ""),
      originTip: () => {
        const line = gitIn(
          originDir,
          "for-each-ref",
          "--format=%(objectname)",
          `refs/heads/${FINAL_BRANCH}`,
        );
        return line.trim() === "" ? null : line.trim();
      },
      branchTip,
      trailers: (commit) =>
        boundedOutput("git", ["interpret-trailers", "--parse", "--no-divider"], {
          boundMs: GIT_BOUND_MS,
          cwd: repoDir,
          input: git("log", "-1", "--format=%B", commit),
        })
          .split("\n")
          .filter((line) => line !== "")
          .map((line) => {
            const at = line.indexOf(":");
            return [line.slice(0, at), line.slice(at + 1).trim()] as const;
          }),
      doRequest: (shortName) => readJson(join(runFolderOf(shortName), "do-request.json")),
      runStatus: (shortName) => readJson(join(runFolderOf(shortName), "run-status.json")),
      phaseStatus: (shortName) => readJson(join(runFolderOf(shortName), "phase-01", "status.json")),
      fates: async (ref) => {
        const listed = await call(["finding", "list", ref, "--json"]);
        if (listed.code !== 0) throw new Error(`phax finding list ${ref} failed: ${listed.stderr}`);
        const { findings } = Schema.decodeUnknownSync(FindingListAnswer)(JSON.parse(listed.stdout));
        return Object.fromEntries(
          findings.map((finding) => {
            const latest = finding.history.at(-1);
            return [
              finding.id,
              {
                fate: finding.fate,
                commit: latest?.fate === "fixed" ? (latest.commit ?? null) : null,
              },
            ];
          }),
        );
      },
      comments: () =>
        github.impl.calls.flatMap((each) =>
          each.method === "commentOnPullRequest"
            ? [{ pullRequest: each.pullRequest, body: each.body }]
            : [],
        ),
      createdPullRequests: () =>
        github.impl.calls.filter((each) => each.method === "createPullRequest").length,
      phasePrompts: () =>
        backend.impl.runCalls
          .filter((each) => each.options.phaseFolderPath !== undefined)
          .filter(
            (each) => !(each.options.outputJsonlPath ?? "").endsWith("code-review.session.jsonl"),
          )
          .map((each) => each.prompt),
      codeReviewPrompts: () =>
        backend.impl.runCalls
          .filter((each) =>
            (each.options.outputJsonlPath ?? "").endsWith("code-review.session.jsonl"),
          )
          .map((each) => each.prompt),
      backendCalls: () =>
        backend.impl.runCalls.length +
        backend.impl.resumeCalls.length +
        backend.impl.completeCalls.length,
      runFolders,
      created: () => {
        const path = join(stateRoot, "registry.json");
        const runs = existsSync(path)
          ? Schema.decodeUnknownSync(RegistryRuns)(JSON.parse(readFileSync(path, "utf8"))).runs
          : [];
        return {
          runFolders: runFolders(),
          registry: runs.map((run) => `${run.namespace}.${run.shortName}`).toSorted(),
          branches: git("for-each-ref", "--format=%(refname) %(objectname)", "refs/heads")
            .split("\n")
            .filter((line) => line !== "")
            .toSorted(),
          worktrees: git("worktree", "list", "--porcelain")
            .split("\n")
            .filter((line) => line.startsWith("worktree "))
            .toSorted(),
        };
      },
      git,
      gitIn,
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
