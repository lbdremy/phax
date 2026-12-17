import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Effect, Layer, Result } from "effect";
import { commitPhase } from "../../src/app/commit.js";
import { reconcilePhaseFiles } from "../../src/app/reconcilePhaseFiles.js";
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
import { WORKTREE_HARDENING_ARGS } from "../../src/infra/gitWorktreeGuard.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { traceGitProcesses } from "../helpers/gitProcessTrace.js";
import { invoiceExportPlan, SHORT } from "../helpers/heldRunFixture.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";
import { NAMESPACE, resolvedConfig } from "../helpers/stoppedRunFixture.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";

// Which refs and commits a phase start and a phase commit read, and how often:
// a read that guards a change or checks phax's own write stays, and no other
// read of the same ref or commit is repeated.

const PHASE_ID = "phase-01";
const RUN_BRANCH = `phax/${SHORT}`;
const PHASE_BRANCH = `${RUN_BRANCH}--${PHASE_ID}`;

let root: string;
let repoRoot: string;
let stateRoot: string;
let restoreGit: () => void;

const git = (cwd: string, ...args: string[]): string =>
  boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd }).trim();

const makeLayers = () =>
  Layer.mergeAll(
    NodeFileSystemLayer,
    makeNodeGitLayer({ repoRoot }),
    makeFakeShell().layer,
    makeFakeSystemTelemetry().layer,
  );

/** The phase start: the phase branch off the run branch, then its worktree. */
const startPhase = Effect.suspend(() =>
  Effect.gen(function* () {
    const prepared = yield* preparePhaseBranch(
      Result.getOrThrow(decodeBranchName(RUN_BRANCH)),
      Result.getOrThrow(decodePhaseId(PHASE_ID)),
      Result.getOrThrow(decodeBranchName(RUN_BRANCH)),
      repoRoot,
    );
    const worktreePath = yield* createPhaseWorktree(
      NAMESPACE,
      Result.getOrThrow(decodeShortName(SHORT)),
      Result.getOrThrow(decodePhaseId(PHASE_ID)),
      prepared.branch,
      stateRoot,
      repoRoot,
    );
    return { prepared, worktreePath };
  }),
);

beforeEach(() => {
  restoreGit = isolateGit();
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-phase-reads-")));
  repoRoot = join(root, "repo");
  stateRoot = join(root, "state");
  mkdirSync(join(repoRoot, "src"), { recursive: true });
  mkdirSync(stateRoot);
  git(repoRoot, "init", "--initial-branch=main");
  disableGitAutoMaintenance(repoRoot);
  git(repoRoot, "config", "--local", "user.email", "ada@example.test");
  git(repoRoot, "config", "--local", "user.name", "Ada Example");
  git(repoRoot, "config", "--local", "commit.gpgsign", "false");
  writeFileSync(join(repoRoot, "src", "invoiceRow.ts"), "export const header = 'invoice_no';\n");
  git(repoRoot, "add", "-A");
  git(repoRoot, "commit", "-m", "chore: base");
  git(repoRoot, "branch", RUN_BRANCH);
});

afterEach(() => {
  removeTempDir(root);
  restoreGit();
});

describe("a phase start's reads", () => {
  it("resolves the phase branch once before creating it and once after, and opens the worktree on it", async () => {
    const { result, processes } = await traceGitProcesses(() =>
      Effect.runPromise(startPhase.pipe(Effect.provide(makeLayers()))),
    );

    // What touches the phase branch, in order. The first read decides whether
    // the branch is created or reused; the second checks the branch phax just
    // created and yields the phase's base.
    const onPhaseBranch = processes.filter((each) => each.argv.includes(PHASE_BRANCH));
    expect(onPhaseBranch.map((each) => each.signature)).toEqual([
      "rev-parse --verify --quiet",
      "branch",
      "rev-parse --verify --quiet",
      "worktree add",
    ]);
    expect(result.prepared).toEqual({
      kind: "created",
      branch: PHASE_BRANCH,
      base: git(repoRoot, "rev-parse", RUN_BRANCH),
    });
    expect(git(result.worktreePath, "symbolic-ref", "--short", "HEAD")).toBe(PHASE_BRANCH);
  });
});

describe("a phase commit's reads", () => {
  it("reads the worktree's HEAD once and the commit's diff once", async () => {
    const { plan, planMd } = invoiceExportPlan();
    const [phase] = plan.phases;
    if (phase === undefined) throw new Error("the plan has no phase");
    const config = resolvedConfig({ root, repoRoot, stateRoot, cleanup: () => undefined });
    const { runPath, runId } = await Effect.runPromise(
      createRunFolder(
        Result.getOrThrow(decodeShortName(SHORT)),
        planMd,
        plan,
        config,
        RECORDED_RUN,
      ).pipe(Effect.provide(NodeFileSystemLayer)),
    );
    const phaseFolderPath = join(runPath, PHASE_ID);
    mkdirSync(phaseFolderPath, { recursive: true });
    const layers = makeLayers();
    const { worktreePath } = await Effect.runPromise(startPhase.pipe(Effect.provide(layers)));
    writeFileSync(join(worktreePath, "src", "phase-01.ts"), "export const phase01 = 1;\n");

    const { result, processes } = await traceGitProcesses(() =>
      Effect.runPromise(
        Effect.gen(function* () {
          const committed = yield* commitPhase({
            phase,
            worktreePath,
            phaseFolderPath,
            runId,
            shortName: SHORT,
            sessionId: Result.getOrThrow(decodeClaudeSessionId("session-reads")),
            gateLogPath: null,
            repoRoot,
            runPath,
          });
          const reconciliation = yield* reconcilePhaseFiles({
            phase,
            worktreePath,
            phaseFolderPath,
            commit: committed.commitHash,
            changes: committed.changes,
            runId,
            fileReconciliationMode: "report_only",
            acceptanceTestFiles: [],
          });
          return { committed, reconciliation };
        }).pipe(Effect.provide(layers)),
      ),
    );

    const argvOf = (word: string): readonly (readonly string[])[] =>
      processes.filter((each) => each.argv.includes(word)).map((each) => each.argv);
    const { commitHash } = result.committed;
    // The rooted layer adds the hardening options only to a git it runs in a phase worktree.
    expect(argvOf("HEAD")).toEqual([[...WORKTREE_HARDENING_ARGS, "rev-parse", "HEAD"]]);
    const diffs = argvOf("diff");
    expect(diffs).toHaveLength(1);
    expect(diffs[0]?.slice(-3)).toEqual([`${commitHash}^`, commitHash, "--"]);
    expect(commitHash).toBe(git(worktreePath, "rev-parse", "HEAD"));
    expect(result.reconciliation.createdAsPlanned).toEqual(["src/phase-01.ts"]);
  });
});
