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
import { Effect, Result } from "effect";
import * as Schema from "effect/Schema";
import { loadConfigFromMainCheckout, type LoadedConfig } from "../../../src/app/loadConfig.js";
import type { UsableHome } from "../../../src/app/phaxHome.js";
import { createRunFolder } from "../../../src/app/runFolder.js";
import { decodeShortName } from "../../../src/domain/branded.js";
import { NodeFileSystemLayer } from "../../../src/infra/fs.js";
import {
  codeReviewFileText,
  type PersistedCodeReviewFinding,
} from "../../../src/schemas/codeReview.js";
import { complianceReviewFileText } from "../../../src/schemas/complianceReview.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import type { PhaxPlan } from "../../../src/schemas/phaxPlan.js";
import { boundedOutput, GIT_BOUND_MS } from "../../helpers/boundedSpawn.js";
import { isolateGit } from "../../helpers/isolateGit.js";
import { isolatePhaxHome } from "../../helpers/isolatePhaxHome.js";
import { phaseStatusFile } from "../../helpers/phaseStatusFixture.js";
import { planMdFor } from "../../helpers/planMarkdown.js";
import { RECORDED_RUN } from "../../helpers/runStatusFixture.js";
import { removeTempDir } from "../../helpers/tempGit.js";
import { testHome } from "../../helpers/testHome.js";
import { initTestRepo } from "../../helpers/testRepo.js";

// A project and one run in `review_open` that phax reads as real, for the fix-run tests: a git
// repository in a temporary directory with its own identity, a committed phax.json (namespace
// `acme`, a state root of its own outside the repository, records in the repository, two gate
// profiles), a temporary PHAX home, and the run `gate-retry`. The run has its run folder
// (run-status with `fix: null` and a recorded gate profile, a phase status, a phax-plan.json whose
// phase pins an acceptance test file), its final worktree on its final branch one commit past
// `main`, a code review holding F2, F3 (at the acceptance test file) and F5, a compliance review
// holding C1, and, when asked, a publication.json naming a pull request. Nothing outside its
// temporary directories is read or written.
//
// A test file that builds it hoists the `node:os` mock of tests/helpers/isolatePhaxHome.ts, so
// that the PHAX home paths phax computes follow the temporary home.

const NAMESPACE = "acme";
const NOW = "2026-12-30T10:00:00.000Z";

/** The repository's git identity. */
const OPERATOR = { name: "Ada Lovelace", email: "ada@example.com" } as const;

/** The reviewed run's short name. */
const REVIEWED_SHORT_NAME = "gate-retry";

/** The acceptance test file the reviewed run's plan pins. */
const ACCEPTANCE_FILE = "tests/e2e/gate.test.ts";
/** The files F2 and F5 are about. */
export const RETRY_FILE = "src/gate/retry.ts";
export const LOOP_FILE = "src/gate/loop.ts";

/** The gate profiles phax.json defines: `standard` and `docs`, with distinct steps. */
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

/** The code review's findings unless a test gives others: F2, F3 at the acceptance test, F5. */
export const FINDINGS: ReadonlyArray<PersistedCodeReviewFinding> = [
  {
    id: "F2",
    severity: "bug",
    file: RETRY_FILE,
    line: 12,
    message: "The retry count is read before `--retries` is parsed.\nIt is always 0.",
    lens: "surface",
    escape: "wrong-oracle",
    criterion: "ac-retry-count",
    suggestion: "Parse `--retries` first, then read the count.",
  },
  {
    id: "F3",
    severity: "concern",
    file: ACCEPTANCE_FILE,
    line: 4,
    message: "The acceptance test asserts the log, not the exit code.",
    lens: "acceptance",
    escape: "weakened",
    criterion: "ac-retry-count",
    suggestion: "Assert the exit code first.",
  },
  {
    id: "F5",
    severity: "concern",
    file: LOOP_FILE,
    line: 30,
    message: "The loop swallows the gate's error.",
    lens: "core",
    escape: "omission",
    criterion: null,
    suggestion: "Surface the error to the caller.",
  },
];

export interface ReviewedRunOptions {
  /** The code review's findings: `FINDINGS` by default. */
  readonly findings?: ReadonlyArray<PersistedCodeReviewFinding>;
  /** The pull request publication.json names, or null (the default) for none. */
  readonly pullRequest?: string | null;
  /** The gate profile run-status.json records, or null for none: `docs` by default, so that a
   *  fix run's default is told apart from the task's. */
  readonly gateProfile?: string | null;
  /** phax.json's `review.code.enabled`: true by default. */
  readonly codeReview?: boolean;
  /** phax.json's `finishes`: none by default. */
  readonly finishes?: Readonly<
    Record<
      string,
      {
        readonly complianceReview?: boolean;
        readonly codeReview?: boolean;
        readonly publish?: "none" | "push" | "pull-request";
      }
    >
  >;
}

/** What phax keeps of a run, as `created()` reads it. */
interface Created {
  readonly runFolders: ReadonlyArray<string>;
  readonly registry: ReadonlyArray<string>;
  /** Every branch of the repository, with its tip. */
  readonly branches: ReadonlyArray<string>;
  /** Every worktree of the repository. */
  readonly worktrees: ReadonlyArray<string>;
}

export interface ReviewedRun {
  readonly repoDir: string;
  /** The bare repository the remote `origin` names. */
  readonly originDir: string;
  readonly stateRoot: string;
  readonly namespace: string;
  readonly shortName: string;
  readonly qualifiedName: string;
  readonly runId: string;
  readonly runFolder: string;
  /** The reviewed run's final worktree and its branch. */
  readonly worktree: string;
  readonly finalBranch: string;
  /** The full sha of the final branch. */
  readonly finalTip: () => string;
  /** The main checkout's HEAD. */
  readonly mainHead: () => string;
  /** The call's phax home. */
  readonly home: UsableHome;
  /** phax.json loaded as `phax do` loads it. */
  readonly loadConfig: () => ReturnType<typeof loadConfigFromMainCheckout>;
  /** The loaded configuration; throws when it does not load. */
  readonly loaded: () => LoadedConfig;
  /** `git <args>` in the main checkout: its stdout. */
  readonly git: (...args: ReadonlyArray<string>) => string;
  /** The run folders, registry entries, branches and worktrees that exist. */
  readonly created: () => Created;
  /** Rewrites the reviewed run's run-status.json with these keys laid over it. */
  readonly patchRunStatus: (keys: Readonly<Record<string, unknown>>) => void;
  readonly dispose: () => void;
}

const JsonObject = Schema.Record(Schema.String, Schema.Unknown);
const RegistryRuns = Schema.Struct({
  runs: Schema.Array(
    Schema.Struct({ namespace: Schema.String, shortName: Schema.String, state: Schema.String }),
  ),
});

const readJson = (path: string): Record<string, unknown> =>
  Schema.decodeUnknownSync(JsonObject)(JSON.parse(readFileSync(path, "utf8")));

const writeJson = (path: string, value: unknown): void =>
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

/** Builds the project and the reviewed run; call `dispose` to remove them and restore the
 *  environment. */
export async function buildReviewedRun(options: ReviewedRunOptions = {}): Promise<ReviewedRun> {
  const restoreGit = isolateGit();
  const phaxHome = isolatePhaxHome();
  const repoDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-fix-repo-")));
  const stateRoot = realpathSync(mkdtempSync(join(tmpdir(), "phax-fix-state-")));
  const originDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-fix-origin-")));
  const dispose = (): void => {
    removeTempDir(repoDir);
    removeTempDir(stateRoot);
    removeTempDir(originDir);
    phaxHome.restore();
    restoreGit();
  };
  try {
    const git = (...args: ReadonlyArray<string>): string =>
      boundedOutput("git", [...args], { boundMs: GIT_BOUND_MS, cwd: repoDir });
    const write = (root: string, rel: string, text: string): void => {
      const abs = join(root, rel);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, text);
    };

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
          // On, so that a fix run's own publication would show: it must make none.
          publish: { auto: true },
          records: { transcript: false, destination: { kind: "in-repo" }, autoPush: false },
          ...(options.finishes === undefined ? {} : { finishes: options.finishes }),
        },
        null,
        2,
      )}\n`,
    );
    write(repoDir, RETRY_FILE, "export const retries = (argv: string[]) => 0;\n");
    write(repoDir, LOOP_FILE, "export const loop = () => {};\n");
    write(repoDir, ACCEPTANCE_FILE, "// the gate's acceptance test\n");
    write(repoDir, "README.md", "# Acme\n");
    git("add", "-A");
    git("commit", "-q", "-m", "chore: initial commit");
    const base = git("rev-parse", "HEAD").trim();
    boundedOutput("git", ["init", "-q", "--bare", "-b", "main"], {
      boundMs: GIT_BOUND_MS,
      cwd: originDir,
    });
    git("remote", "add", "origin", originDir);
    git("push", "-q", "origin", "main");

    const home = testHome(join(phaxHome.home, ".phax"));
    const loadConfig = () => loadConfigFromMainCheckout(repoDir, home);
    const loaded = (): LoadedConfig => {
      const read = loadConfig();
      if (Result.isFailure(read))
        throw new Error("phax.json does not load", { cause: read.failure });
      return read.success;
    };

    const shortName = Result.getOrThrow(decodeShortName(REVIEWED_SHORT_NAME));
    const runBranch = `phax/${REVIEWED_SHORT_NAME}`;
    const finalBranch = `${runBranch}--phase-01`;
    const plan: PhaxPlan = {
      run: {
        shortName,
        title: "Gate retry",
        branch: runBranch,
        requiredCommands: [],
        gateProfile: "docs",
      },
      phases: [
        {
          id: "phase-01",
          title: "Retry the gate",
          model: "claude-opus-5-5",
          effort: "medium",
          planMarkdownAnchor: "#phase-01-retry-the-gate",
          plannedFilesToCreate: [],
          plannedFilesToEdit: [RETRY_FILE, ACCEPTANCE_FILE],
          optionalFilesToEdit: [],
          mode: "headless",
          acceptance: { passedBy: "phase-01", files: [ACCEPTANCE_FILE] },
          testLines: [],
          commit: { subject: "feat(gate): retry the gate", body: "Retries the gate." },
        },
      ],
    };
    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(shortName, planMdFor(plan), plan, loaded().config, RECORDED_RUN).pipe(
        Effect.provide(NodeFileSystemLayer),
      ),
    );

    // The run's branch at `main`, its final branch one commit past it in the final worktree.
    git("branch", runBranch, base);
    const worktree = join(stateRoot, "worktrees", REVIEWED_SHORT_NAME, "phase-01");
    mkdirSync(dirname(worktree), { recursive: true });
    git("worktree", "add", "-q", "-b", finalBranch, worktree, runBranch);
    write(worktree, RETRY_FILE, "export const retries = (argv: string[]) => argv.length;\n");
    boundedOutput("git", ["commit", "-q", "-am", "feat(gate): retry the gate"], {
      boundMs: GIT_BOUND_MS,
      cwd: worktree,
    });
    const finalTip = (): string => git("rev-parse", `refs/heads/${finalBranch}`).trim();
    const phaseCommit = finalTip();

    const statusPath = join(runPath, "run-status.json");
    const patchRunStatus = (keys: Readonly<Record<string, unknown>>): void =>
      writeJson(statusPath, { ...readJson(statusPath), ...keys });
    const gateProfile = options.gateProfile === undefined ? "docs" : options.gateProfile;
    patchRunStatus({
      state: "review_open",
      currentPhaseIndex: 0,
      ...(gateProfile === null ? {} : { gateProfileId: gateProfile }),
    });
    const registryPath = join(stateRoot, "registry.json");
    const registry = readJson(registryPath);
    writeJson(registryPath, {
      ...registry,
      runs: Schema.decodeUnknownSync(Schema.Array(JsonObject))(registry["runs"]).map((run) =>
        run["shortName"] === REVIEWED_SHORT_NAME ? { ...run, state: "review_open" } : run,
      ),
    });
    mkdirSync(join(runPath, "phase-01"), { recursive: true });
    writeJson(
      join(runPath, "phase-01", "status.json"),
      phaseStatusFile({
        phaseId: "phase-01",
        phaseIndex: 0,
        state: "committed",
        model: "claude-opus-5-5",
        effort: "medium",
        branchName: finalBranch,
        base,
        createdAt: NOW,
        updatedAt: NOW,
        worktreePath: worktree,
        claudeSessionId: "session-reviewed",
        commitHash: phaseCommit,
      }),
    );

    writeFileSync(
      join(runPath, "code-review.json"),
      codeReviewFileText({ findings: [...(options.findings ?? FINDINGS)] }),
    );
    writeFileSync(
      join(runPath, "compliance-review.json"),
      complianceReviewFileText({
        verdict: "conformant-with-deviations",
        summary: "One deviation.",
        perPhase: [
          {
            phaseId: "phase-01",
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
    const pullRequest = options.pullRequest ?? null;
    if (pullRequest !== null) {
      writeJson(join(runPath, "publication.json"), {
        $schema: currentSchemaUrl("publication"),
        enabled: true,
        provider: "github",
        remote: "origin",
        branch: finalBranch,
        pushStatus: "pushed",
        prStatus: "created",
        pullRequestUrl: pullRequest,
        createdAt: NOW,
      });
    }

    const runsDir = join(stateRoot, "runs");
    const created = (): Created => {
      const path = join(stateRoot, "registry.json");
      const runs = existsSync(path)
        ? Schema.decodeUnknownSync(RegistryRuns)(JSON.parse(readFileSync(path, "utf8"))).runs
        : [];
      return {
        runFolders: existsSync(runsDir) ? readdirSync(runsDir).toSorted() : [],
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
    };

    return {
      repoDir,
      originDir,
      stateRoot,
      namespace: NAMESPACE,
      shortName: REVIEWED_SHORT_NAME,
      qualifiedName: `${NAMESPACE}.${REVIEWED_SHORT_NAME}`,
      runId,
      runFolder: runPath,
      worktree,
      finalBranch,
      finalTip,
      mainHead: () => git("rev-parse", "HEAD").trim(),
      home,
      loadConfig,
      loaded,
      git,
      created,
      patchRunStatus,
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
