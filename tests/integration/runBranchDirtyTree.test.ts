// A dirty working tree is refused once, by the fresh-run preflight, before the run is named.
// Branch creation trusts that clearance (q-defence: trust): prepareRunBranch no longer asks git
// whether the tree is clean.
import { Effect, Result } from "effect";
import { describe, expect, it } from "vitest";
import { freshRunPreflight } from "../../src/app/runPreflight.js";
import { prepareRunBranch } from "../../src/app/worktree.js";
import { exitCodeForError } from "../../src/cli/commands/runLayers.js";
import { decodeShortName } from "../../src/domain/branded.js";
import { UnsafeGitStateError } from "../../src/domain/errors.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import type { PhaxPlan } from "../../src/schemas/phaxPlan.js";
import { NO_FINISH } from "../helpers/clearPlan.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { testHome } from "../helpers/testHome.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";

const DIRTY_MESSAGE =
  "the working tree is not clean\nhelp: commit or stash the changes, or pass `--allow-dirty`";
const STATE_ROOT = "/state";
const REPO_ROOT = "/repo";

const shortName = Result.getOrThrow(decodeShortName("dirty-run"));

function makePlan(): PhaxPlan {
  return Result.getOrThrow(
    liftFixturePhaxPlanToCurrent(
      "phax-plan.json",
      {
        version: 1,
        run: {
          shortName: "dirty-run",
          title: "Dirty Run",
          branch: "phax/dirty-run",
          requiredCommands: [],
        },
        phases: [
          {
            id: "phase-01",
            title: "Phase 1",
            model: "claude-sonnet-4-6",
            effort: "low",
            planMarkdownAnchor: "#phase-01",
            plannedFilesToCreate: [],
            plannedFilesToEdit: ["src/x.ts"],
            optionalFilesToEdit: [],
            commit: { subject: "feat: phase 1", body: "Phase 1." },
          },
        ],
      },
      "full",
    ),
  ).plan;
}

function makeConfig(): ResolvedConfig {
  return {
    raw: {
      name: "test-project",
      state: { root: STATE_ROOT },
      beforeGate: [],
      gateProfiles: {
        full: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "true", surface: "local", firing: "every-phase", output: "log" }],
        },
      },
    },
    stateRoot: STATE_ROOT,
    namespace: "test-project",
    repoRoot: REPO_ROOT,
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low" as const,
    fileReconciliationMode: "report_only" as const,
    publish: resolvePublishConfig(undefined),
    complianceReview: resolveComplianceReviewConfig(undefined),
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
    security: {
      profile: "unsafe",
      filesystem: { allowRead: [], allowWrite: [] },
      network: { profile: "provider-only" },
      mcp: { mode: "disabled", allow: [] },
      agentCommands: [],
    },
    records: {
      enabled: false,
      transcript: false,
      destination: { kind: "in-repo" },
      autoPush: false,
    },
  };
}

describe("phax run — a dirty tree is refused by the fresh-run preflight, not at branch creation", () => {
  it("the fresh-run preflight refuses a dirty tree with exit 3 and today's sentence, asking git only workingTreeStatus", async () => {
    const plan = makePlan();
    const config = makeConfig();
    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(false);

    // The routing load reads an in-memory filesystem, so the developer's ~/.phax is never
    // consulted.
    const preflight = await Effect.runPromise(
      Effect.result(
        freshRunPreflight({
          plan,
          planMd: planMdFor(plan),
          planPath: "plan.md",
          config,
          home: testHome("/phax-home"),
          // A loose plan: no staleness read.
          planLink: { kind: "loose" },
          planRepoRelPath: "plan.md",
          shortNameArg: undefined,
          stalenessFileSystem: makeFakeFileSystem().layer,
          namespace: "test-project",
          allowSkillEdits: false,
          allowDirty: false,
          untrackedInput: null,
          hold: { kind: "none" },
          finish: NO_FINISH,
        }).pipe(
          Effect.provide(makeFakeFileSystem().layer),
          Effect.provide(fakeGit.layer),
          Effect.provide(makeFakeShell().layer),
        ),
      ),
    );

    expect(Result.isFailure(preflight)).toBe(true);
    if (Result.isFailure(preflight)) {
      expect(preflight.failure).toBeInstanceOf(UnsafeGitStateError);
      expect(preflight.failure.message).toBe(DIRTY_MESSAGE);
      expect(exitCodeForError(preflight.failure)).toBe(3);
    }
    expect(fakeGit.impl.calls).toEqual([{ method: "workingTreeStatus", repo: REPO_ROOT }]);
  });

  it("branch creation does not re-check the tree: a tree that turned dirty after the preflight gets its run branch", async () => {
    const fakeGit = makeFakeGit();
    fakeGit.impl.setRepoIsClean(false);

    const branch = await Effect.runPromise(
      prepareRunBranch(shortName, "phax/dirty-run", REPO_ROOT).pipe(Effect.provide(fakeGit.layer)),
    );

    expect(branch).toBe("phax/dirty-run");
    expect(fakeGit.impl.calls.filter((c) => c.method === "workingTreeStatus")).toEqual([]);
    expect(fakeGit.impl.calls.filter((c) => c.method === "createBranch")).toHaveLength(1);
  });
});
