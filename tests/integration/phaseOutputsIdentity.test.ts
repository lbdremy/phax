import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { makeNodeGitLayer } from "../../src/infra/git.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { makeFakeSystemTelemetry } from "../../src/infra/fakes/systemTelemetry.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { invoiceExportPlan, NAMESPACE, SHORT } from "../helpers/heldRunFixture.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";

// Characterization of one phase's git outputs: the phase commit's id, the
// bytes of its diff.patch and the reconciled paths of file-reconciliation.json,
// through today's code path (preparePhaseBranch, createPhaseWorktree,
// commitPhase, reconcilePhaseFiles) on the real Git and file-system layers. The
// literals below were captured before the process reductions; a later change
// must leave them as they are.
//
// The commit id is asserted whole: the commit body names only fixed inputs (the
// plan's body, a fixed run id, no gate log), and the identity and time are
// pinned through the environment.

const PHASE_ID = "phase-01";
const RUN_ID = "run-pinned";

let root: string;
let repoRoot: string;
let stateRoot: string;
let restoreGit: () => void;

const gitIn = (cwd: string, ...args: string[]): string =>
  boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd }).trim();

const put = (dir: string, path: string, content: string | Uint8Array): void => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), content);
};

const BODY_LINES = Array.from({ length: 12 }, (_, i) => `export const line${i} = ${i};\n`).join("");

const config = (): ResolvedConfig => ({
  raw: {
    name: NAMESPACE,
    state: { root: stateRoot },
    beforeGate: [],
    gateProfiles: {
      standard: {
        protectedPaths: [],
        beforeGate: [],
        steps: [
          { command: "pnpm typecheck", surface: "local", firing: "every-phase", output: "log" },
        ],
      },
    },
    commands: { setup: ["true"], cleanup: ["true"] },
  },
  stateRoot,
  namespace: NAMESPACE,
  repoRoot,
  maxFixAttempts: 1,
  extractPlanModel: "claude-haiku-4-5-20251001",
  extractPlanEffort: "low",
  fileReconciliationMode: "report_only",
  records: {
    enabled: false,
    transcript: false,
    destination: { kind: "in-repo" },
    autoPush: false,
  },
  security: {
    profile: "unsafe",
    filesystem: { allowRead: [], allowWrite: [] },
    network: { profile: "provider-only" },
    mcp: { mode: "disabled", allow: [] },
    agentCommands: [],
  },
  publish: resolvePublishConfig(undefined),
  complianceReview: resolveComplianceReviewConfig(undefined),
  codeReview: resolveCodeReviewConfig(undefined),
  authoring: resolveAuthoringConfig(undefined),
});

beforeEach(() => {
  restoreGit = isolateGit();
  vi.stubEnv("GIT_AUTHOR_NAME", "Ada Example");
  vi.stubEnv("GIT_AUTHOR_EMAIL", "ada@example.test");
  vi.stubEnv("GIT_AUTHOR_DATE", "2026-01-02T03:04:05Z");
  vi.stubEnv("GIT_COMMITTER_NAME", "Ada Example");
  vi.stubEnv("GIT_COMMITTER_EMAIL", "ada@example.test");
  vi.stubEnv("GIT_COMMITTER_DATE", "2026-01-02T03:04:05Z");
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-phase-identity-")));
  repoRoot = join(root, "repo");
  stateRoot = join(root, "state");
  mkdirSync(repoRoot);
  mkdirSync(stateRoot);
  gitIn(repoRoot, "init", "--initial-branch=main");
  disableGitAutoMaintenance(repoRoot);
  gitIn(repoRoot, "config", "--local", "user.email", "ada@example.test");
  gitIn(repoRoot, "config", "--local", "user.name", "Ada Example");
  gitIn(repoRoot, "config", "--local", "commit.gpgsign", "false");
  put(repoRoot, "src/modified.ts", "export const modified = 1;\n");
  put(repoRoot, "src/deleted.ts", "export const deleted = 1;\n");
  put(repoRoot, "src/old-name.ts", BODY_LINES);
  put(repoRoot, "scripts/run.sh", "#!/bin/sh\necho run\n");
  gitIn(repoRoot, "add", "-A");
  gitIn(repoRoot, "commit", "-m", "chore: base");
});

afterEach(() => {
  vi.unstubAllEnvs();
  removeTempDir(root);
  restoreGit();
});

// The expected values, captured from today's code.
const COMMIT_ID = "c6c19bf0df72efa886cc9a4037e62d10b8e77626";

// git quotes the non-ASCII path in the patch and in the name-status output
// alike, so the reconciliation names it quoted. That is today's behavior.
const DIFF_PATCH = [
  "diff --git a/assets/logo.bin b/assets/logo.bin",
  "new file mode 100644",
  "index 0000000..43ce67d",
  "Binary files /dev/null and b/assets/logo.bin differ",
  "diff --git a/scripts/run.sh b/scripts/run.sh",
  "old mode 100644",
  "new mode 100755",
  "diff --git a/src/added.ts b/src/added.ts",
  "new file mode 100644",
  "index 0000000..07d4d82",
  "--- /dev/null",
  "+++ b/src/added.ts",
  "@@ -0,0 +1 @@",
  "+export const added = 1;",
  'diff --git "a/src/cl\\303\\251.ts" "b/src/cl\\303\\251.ts"',
  "new file mode 100644",
  "index 0000000..f766218",
  "--- /dev/null",
  '+++ "b/src/cl\\303\\251.ts"',
  "@@ -0,0 +1 @@",
  "+export const accent = 'é';",
  "diff --git a/src/deleted.ts b/src/deleted.ts",
  "deleted file mode 100644",
  "index 9c9c259..0000000",
  "--- a/src/deleted.ts",
  "+++ /dev/null",
  "@@ -1 +0,0 @@",
  "-export const deleted = 1;",
  "diff --git a/src/modified.ts b/src/modified.ts",
  "index 8f08066..f678e38 100644",
  "--- a/src/modified.ts",
  "+++ b/src/modified.ts",
  "@@ -1 +1 @@",
  "-export const modified = 1;",
  "+export const modified = 2;",
  "diff --git a/src/old-name.ts b/src/new-name.ts",
  "similarity index 100%",
  "rename from src/old-name.ts",
  "rename to src/new-name.ts",
  "",
].join("\n");

const RECONCILIATION = {
  phaseId: "phase-01",
  createdAsPlanned: ["src/added.ts"],
  editedAsPlanned: ["src/modified.ts"],
  missingPlannedCreate: ["src/missing.ts"],
  missingPlannedEdit: [],
  createdButPlannedEdit: [],
  editedButPlannedCreate: [],
  unplannedCreated: ["assets/logo.bin", '"src/cl\\303\\251.ts"'],
  unplannedEdited: ["scripts/run.sh"],
  optionalTouched: [],
  deletions: ["src/deleted.ts"],
  renames: [{ from: "src/old-name.ts", to: "src/new-name.ts" }],
  deviations: [
    { kind: "renamed", path: "src/new-name.ts", from: "src/old-name.ts" },
    { kind: "deleted", path: "src/deleted.ts" },
    { kind: "unplanned-created", path: "assets/logo.bin" },
    { kind: "unplanned-created", path: '"src/cl\\303\\251.ts"' },
    { kind: "unplanned-edited", path: "scripts/run.sh" },
    { kind: "missing-create", path: "src/missing.ts" },
  ],
  reviewCorrections: [],
  hasDeviations: true,
};

describe("one phase's git outputs", () => {
  it("gives the phase commit, its diff.patch and its reconciled paths they always had", async () => {
    const short = Result.getOrThrow(decodeShortName(SHORT));
    const phaseId = Result.getOrThrow(decodePhaseId(PHASE_ID));
    const baseBranch = Result.getOrThrow(decodeBranchName(`phax/${SHORT}`));
    const main = Result.getOrThrow(decodeBranchName("main"));
    const { plan, planMd } = invoiceExportPlan();
    const [firstPhase] = plan.phases;
    if (firstPhase === undefined) throw new Error("the plan has no phase");
    const phase = {
      ...firstPhase,
      plannedFilesToCreate: ["src/added.ts", "src/missing.ts"],
      plannedFilesToEdit: ["src/modified.ts"],
      optionalFilesToEdit: [],
    };
    const shell = makeFakeShell();
    const telemetry = makeFakeSystemTelemetry();
    const layers = Layer.mergeAll(
      NodeFileSystemLayer,
      makeNodeGitLayer({ repoRoot }),
      shell.layer,
      telemetry.layer,
    );

    const { runPath } = await Effect.runPromise(
      createRunFolder(short, planMd, plan, config(), RECORDED_RUN).pipe(
        Effect.provide(NodeFileSystemLayer),
      ),
    );
    const phaseFolderPath = join(runPath, PHASE_ID);
    mkdirSync(phaseFolderPath, { recursive: true });

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const prepared = yield* preparePhaseBranch(baseBranch, phaseId, main, repoRoot);
        const worktreePath = yield* createPhaseWorktree(
          NAMESPACE,
          short,
          phaseId,
          prepared.branch,
          stateRoot,
          repoRoot,
        );
        // The agent's work: an added file, a modified one, a deleted one, a
        // rename, a binary file, a non-ASCII path and an executable-bit change.
        put(worktreePath, "src/added.ts", "export const added = 1;\n");
        put(worktreePath, "src/modified.ts", "export const modified = 2;\n");
        rmSync(join(worktreePath, "src/deleted.ts"));
        renameSync(join(worktreePath, "src/old-name.ts"), join(worktreePath, "src/new-name.ts"));
        put(worktreePath, "assets/logo.bin", Uint8Array.from([0, 1, 2, 0xff, 0xfe, 0, 7, 0x80]));
        put(worktreePath, "src/clé.ts", "export const accent = 'é';\n");
        chmodSync(join(worktreePath, "scripts/run.sh"), 0o755);

        const committed = yield* commitPhase({
          phase,
          worktreePath,
          phaseFolderPath,
          runId: RUN_ID,
          shortName: SHORT,
          sessionId: Result.getOrThrow(decodeClaudeSessionId("session-pinned")),
          gateLogPath: null,
          repoRoot,
          runPath,
        });
        yield* reconcilePhaseFiles({
          phase,
          worktreePath,
          phaseFolderPath,
          runId: RUN_ID,
          fileReconciliationMode: "report_only",
          acceptanceTestFiles: [],
        });
        return { prepared, committed };
      }).pipe(Effect.provide(layers)),
    );

    const patch = readFileSync(join(phaseFolderPath, "diff.patch"), "utf8");
    // The `$schema` stamp carries the format's version, which is not what is pinned here.
    const parsed: unknown = JSON.parse(
      readFileSync(join(phaseFolderPath, "file-reconciliation.json"), "utf8"),
    );
    if (typeof parsed !== "object" || parsed === null) throw new Error("not a JSON object");
    const reconciliation = Object.fromEntries(
      Object.entries(parsed).filter(([key]) => key !== "$schema"),
    );
    expect(result.committed.commitHash).toBe(COMMIT_ID);
    expect(patch).toBe(DIFF_PATCH);
    expect(reconciliation).toEqual(RECONCILIATION);
  });
});
