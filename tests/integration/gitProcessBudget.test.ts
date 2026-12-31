import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Effect, Layer, Result } from "effect";
import { commitPhase } from "../../src/app/commit.js";
import { reconcilePhaseFiles } from "../../src/app/reconcilePhaseFiles.js";
import { commitRecordTree } from "../../src/app/recordPlumbing.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { createPhaseWorktree, preparePhaseBranch } from "../../src/app/worktree.js";
import {
  decodeBranchName,
  decodeClaudeSessionId,
  decodePhaseId,
  decodeShortName,
} from "../../src/domain/branded.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { makeFakeSystemTelemetry } from "../../src/infra/fakes/systemTelemetry.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { makeNodeGitLayer } from "../../src/infra/git.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import {
  traceGitProcesses,
  type GitProcessTrace,
  type TracedGitProcess,
} from "../helpers/gitProcessTrace.js";
import { invoiceExportPlan, SHORT } from "../helpers/heldRunFixture.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";
import { NAMESPACE, resolvedConfig } from "../helpers/stoppedRunFixture.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

// The exact number of git processes phax starts for one phase: its start, its
// commit and its record. The count moves only with this list, so a change that
// adds a process, or saves one, edits EXPECTED and says which.

const PHASE_ID = "phase-01";
const RUN_BRANCH = `phax/${SHORT}`;
const PHASE_BRANCH = `${RUN_BRANCH}--${PHASE_ID}`;

// A `rev-parse --verify` entry names the ref it reads, as its argv gives it.
const EXPECTED: readonly string[] = [
  // Phase start: the worktree guard's common dir, once per layer.
  "rev-parse --path-format=absolute --git-common-dir",
  // The phase branch: whether it exists, its creation, the commit it landed on.
  `rev-parse --verify --quiet ${PHASE_BRANCH}`,
  "branch",
  `rev-parse --verify --quiet ${PHASE_BRANCH}`,
  "worktree add",
  // The info/exclude file that keeps `.phax-context` out of git.
  "rev-parse --path-format=absolute --git-common-dir",
  // Phase commit.
  "status --porcelain",
  "add -A",
  "commit -m",
  "rev-parse HEAD",
  // Its patch and its changed paths, in one read.
  "diff --no-ext-diff --no-textconv --patch-with-raw",
  // Record: the local and the remote tip of the records branch, then the write.
  "rev-parse --verify --quiet refs/heads/phax/records/v1",
  "rev-parse --verify --quiet refs/remotes/origin/phax/records/v1",
  "hash-object -w --no-filters --stdin-paths",
  "update-index --index-info",
  "write-tree",
  "commit-tree",
  "update-ref --stdin",
];
const BUDGET = EXPECTED.length;

// ── The budget's message ───────────────────────────────────────────────────

const headline = (counted: number, budget: number): string =>
  `one phase with records on starts ${counted} git processes (budget ${budget})`;

/** `from` without one occurrence of each entry of `taken`. */
function without(from: readonly string[], taken: readonly string[]): readonly string[] {
  const left = [...from];
  for (const each of taken) {
    const index = left.indexOf(each);
    if (index !== -1) left.splice(index, 1);
  }
  return left;
}

/** What the counted processes add to the budgeted ones and what they lack, or null when neither. */
function budgetMismatch(counted: readonly string[], budgeted: readonly string[]): string | null {
  const added = without(counted, budgeted);
  const gone = without(budgeted, counted);
  if (added.length === 0 && gone.length === 0) return null;
  const listed = (names: readonly string[]): string =>
    names.length === 0 ? "(none)" : names.join(", ");
  return [
    headline(counted.length, budgeted.length),
    "phax's own git processes only; nested ones are not counted",
    `new: ${listed(added)}`,
    `gone: ${listed(gone)}`,
  ].join("\n");
}

describe("budgetMismatch", () => {
  const budgeted = ["status --porcelain", "rev-parse HEAD", "commit -m"];

  it("names an added process, even one the budget already holds once", () => {
    expect(budgetMismatch([...budgeted, "rev-parse HEAD"], budgeted)).toBe(
      [
        "one phase with records on starts 4 git processes (budget 3)",
        "phax's own git processes only; nested ones are not counted",
        "new: rev-parse HEAD",
        "gone: (none)",
      ].join("\n"),
    );
  });

  it("names a removed process", () => {
    expect(budgetMismatch(["status --porcelain", "commit -m"], budgeted)).toBe(
      [
        "one phase with records on starts 2 git processes (budget 3)",
        "phax's own git processes only; nested ones are not counted",
        "new: (none)",
        "gone: rev-parse HEAD",
      ].join("\n"),
    );
  });

  it("says nothing when the processes are the budgeted ones", () => {
    expect(budgetMismatch([...budgeted], budgeted)).toBeNull();
  });
});

// ── One phase ──────────────────────────────────────────────────────────────

let root: string;
let repoRoot: string;
let stateRoot: string;
let restoreGit: () => void;

const git = (...args: string[]): string =>
  boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repoRoot }).trim();

/**
 * A process as the budget names it: its signature, with the revision a flagless `rev-parse` reads
 * or the ref a `rev-parse --verify` reads, so a read of one ref in place of another shows.
 */
const nameOf = ({ signature, argv }: TracedGitProcess): string =>
  signature === "rev-parse" || signature.startsWith("rev-parse --verify")
    ? [signature, ...argv.slice(-1)].join(" ")
    : signature;

/** The task a `phax do` run keeps: its do-task.json text and its do-request document. */
const DO_TASK = {
  text: '{\n\t"title": "Write phase-01"\n}\n',
  request: {
    $schema: currentSchemaUrl("do-request"),
    input: "task-file",
    requester: { kind: "machine", grant: "orchestrator" },
    model: "claude-sonnet-5-5",
    effort: "medium",
    modelSource: "task",
    effortSource: "catalog",
    fixes: null,
    testFirst: null,
  },
  fix: null,
} as const;

/** The files a do run's phase record carries beside a plan run's. */
const DO_FILES = ["do-task.json", "do-request.json"] as const;

/**
 * The git processes of one phase's start, commit and record, through the rooted Git layer: a
 * plan's run, or with `kind: "do"` a `phax do` run's, whose run folder keeps the task, whose
 * commit carries `Run-Kind: do` and whose record carries the task files.
 */
async function traceOnePhase(kind: "plan" | "do" = "plan"): Promise<GitProcessTrace> {
  const short = Result.getOrThrow(decodeShortName(SHORT));
  const phaseId = Result.getOrThrow(decodePhaseId(PHASE_ID));
  const runBranch = Result.getOrThrow(decodeBranchName(RUN_BRANCH));
  const { plan, planMd } = invoiceExportPlan();
  const [phase] = plan.phases;
  if (phase === undefined) throw new Error("the plan has no phase");
  const config = resolvedConfig({ root, repoRoot, stateRoot, cleanup: () => undefined });
  const { runPath, runId } = await Effect.runPromise(
    (kind === "do"
      ? createRunFolder(
          short,
          planMd,
          plan,
          config,
          RECORDED_RUN,
          undefined,
          false,
          undefined,
          undefined,
          DO_TASK,
        )
      : createRunFolder(short, planMd, plan, config, RECORDED_RUN)
    ).pipe(Effect.provide(NodeFileSystemLayer)),
  );
  const phaseFolderPath = join(runPath, PHASE_ID);
  mkdirSync(phaseFolderPath, { recursive: true });
  writeFileSync(join(phaseFolderPath, "prompt.md"), "Write src/phase-01.ts.\n");
  writeFileSync(join(phaseFolderPath, "phase-handoff.md"), "phase-01 delivered its file.\n");

  const onePhase = Effect.gen(function* () {
    const prepared = yield* preparePhaseBranch(runBranch, phaseId, runBranch, repoRoot);
    const worktreePath = yield* createPhaseWorktree(
      NAMESPACE,
      short,
      phaseId,
      prepared.branch,
      stateRoot,
      repoRoot,
    );
    writeFileSync(join(worktreePath, "src", "phase-01.ts"), "export const phase01 = 1;\n");
    const committed = yield* commitPhase({
      phase,
      worktreePath,
      phaseFolderPath,
      runId,
      shortName: SHORT,
      sessionId: Result.getOrThrow(decodeClaudeSessionId("session-budget")),
      gateLogPath: null,
      repoRoot,
      runPath,
      ...(kind === "do" ? { runKind: "do" as const } : {}),
    });
    yield* reconcilePhaseFiles({
      phase,
      worktreePath,
      phaseFolderPath,
      commit: committed.commitHash,
      changes: committed.changes,
      runId,
      fileReconciliationMode: "report_only",
      acceptanceTestFiles: [],
    });
    yield* commitRecordTree({
      repo: repoRoot,
      remote: "origin",
      folder: phaseFolderPath,
      key: `${runId}/${PHASE_ID}`,
      artifactPaths: [
        "prompt.md",
        "phase-handoff.md",
        "diff.patch",
        "file-reconciliation.json",
        ...(kind === "do" ? DO_FILES : []),
      ],
      manifest: { runId, phaseId },
      message: `records(${PHASE_ID}): committed`,
    });
  });
  return traceGitProcesses(() =>
    Effect.runPromise(
      onePhase.pipe(
        Effect.provide(
          Layer.mergeAll(
            NodeFileSystemLayer,
            makeNodeGitLayer({ repoRoot }),
            makeFakeShell().layer,
            makeFakeSystemTelemetry().layer,
          ),
        ),
      ),
    ),
  );
}

describe("one phase's git processes", () => {
  beforeEach(() => {
    restoreGit = isolateGit();
    root = realpathSync(mkdtempSync(join(tmpdir(), "phax-process-budget-")));
    repoRoot = join(root, "repo");
    stateRoot = join(root, "state");
    mkdirSync(join(repoRoot, "src"), { recursive: true });
    mkdirSync(stateRoot);
    initTestRepo(repoRoot, { initialBranch: "main" });
    writeFileSync(join(repoRoot, "src", "invoiceRow.ts"), "export const header = 'invoice_no';\n");
    git("add", "-A");
    git("commit", "-m", "chore: base");
    git("branch", RUN_BRANCH);
  });

  afterEach(() => {
    removeTempDir(root);
    restoreGit();
  });

  it(headline(BUDGET, BUDGET), async () => {
    const { processes } = await traceOnePhase();

    const mismatch = budgetMismatch(processes.map(nameOf), EXPECTED);
    expect(mismatch, mismatch ?? undefined).toBeNull();
  });

  it(`a phax do run's phase spends the same ${BUDGET} git processes as a plan's`, async () => {
    const { processes } = await traceOnePhase("do");

    const mismatch = budgetMismatch(processes.map(nameOf), EXPECTED);
    expect(mismatch, mismatch ?? undefined).toBeNull();
    // The do run's task files are in its phase folder, so its record carries them, and its
    // commit ends with the Run-Kind trailer: neither costs a git process.
    const commit = git("rev-parse", PHASE_BRANCH);
    expect(git("log", "-1", "--format=%B", commit).split("\n").at(-1)).toBe("Run-Kind: do");
    const recorded = git("ls-tree", "-r", "--name-only", "phax/records/v1");
    for (const name of DO_FILES) expect(recorded).toContain(`/${PHASE_ID}/${name}`);
  });

  it("counts worktree add once and none of the processes git nests inside it", async () => {
    const { processes, nested } = await traceOnePhase();

    const added = processes.filter((each) => each.signature === "worktree add");
    expect(added).toHaveLength(1);
    const parents = added.map((each) => `${each.sid}/`);
    const inside = nested.filter((each) => parents.some((parent) => each.sid.startsWith(parent)));
    expect(inside).not.toEqual([]);
    const counted = new Set(processes.map((each) => each.sid));
    expect(inside.filter((each) => counted.has(each.sid))).toEqual([]);
  });
});
