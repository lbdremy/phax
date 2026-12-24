import { Effect, Layer, Result } from "effect";
import { describe, expect, it } from "vitest";
import { publishRun } from "../../src/app/publishRun.js";
import { type BranchName, decodeBranchName } from "../../src/domain/branded.js";
import type { RunReviewInfo } from "../../src/domain/runReviewInfo.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub, type PullRequestCandidate } from "../../src/infra/fakes/github.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { withSchemaUrl } from "../../src/schemas/persisted.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
  type ResolvedPublishConfig,
} from "../../src/schemas/phaxConfig.js";
import { processOutput } from "../helpers/processOutput.js";
import { runStatus } from "../helpers/runStatusFixture.js";
import { testHome } from "../helpers/testHome.js";

// Publish adopts a pull request found on its head branch only when it is open, from this
// repository and at the commit publish pushed. Each case seeds one candidate through the fake
// GitHub port, drives publishRun as tests/integration/publishRun.test.ts does, and expects a
// new pull request: `createPullRequest` is called and the recorded URL is not the seeded one.
// The pushed commit is the tip of the final branch, which the fake Git port answers from
// `setBranchRef` through `resolveRef`. Case (a), an open same-repository pull request at the
// pushed commit, holds today, so the phase that makes these pass tests it.

const stateRoot = "/fake-state";
const shortName = "test-run";
const runPath = `${stateRoot}/runs/${shortName}`;
const repoRoot = "/fake-repo";
const finalBranchDecoded = decodeBranchName("feature/test-run--phase-01");
if (Result.isFailure(finalBranchDecoded)) throw new Error("the final branch name is not a branch");
const finalBranch: BranchName = finalBranchDecoded.success;
const now = "2026-06-12T12:00:00.000Z";
const pushedCommit = "a".repeat(40);
const otherCommit = "b".repeat(40);
const seededUrl = "https://github.com/owner/repo/pull/7";
const createdUrl = "https://github.com/owner/repo/pull/99";

const resolvedConfig: ResolvedConfig = {
  raw: {
    name: "test-project",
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
  },
  namespace: "test-project",
  stateRoot,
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
};

const info: RunReviewInfo = {
  namespace: "test-project",
  shortName,
  runId: "test-run-999",
  runState: "review_open",
  branch: "feature/test-run",
  runTitle: "My Run Title",
  finalPhaseBranch: finalBranch,
  stateRoot,
  runPath,
  finalPhaseId: "phase-01",
  finalPhaseTitle: "Final Phase",
  worktreePath: "/fake/wt",
  claudeSessionId: undefined,
  gateProfileId: "full",
  phaseStatuses: [],
  planPhases: [{ id: "phase-01", title: "Final Phase" }],
  updatedAt: now,
  stoppedReason: undefined,
  lastError: undefined,
};

const publishConfig: ResolvedPublishConfig = {
  auto: true,
  remote: "origin",
  provider: "github",
  pushBranch: true,
  createPullRequest: true,
};

const seeded = (overrides: Partial<PullRequestCandidate>): PullRequestCandidate => ({
  url: seededUrl,
  state: "OPEN",
  isCrossRepository: false,
  headRepositoryOwner: "owner",
  headRefOid: pushedCommit,
  ...overrides,
});

async function publishWith(candidate: PullRequestCandidate) {
  const fs = makeFakeFileSystem();
  const git = makeFakeGit();
  const github = makeFakeGitHub();
  fs.impl.setFile(`${runPath}/review-handoff.md`, "# Review Handoff\n\nSentinel content.");
  fs.impl.setFile(
    `${runPath}/run-status.json`,
    JSON.stringify(
      withSchemaUrl(
        "run-status",
        runStatus({
          namespace: "test-project",
          shortName,
          runId: "test-run-999",
          state: "review_open",
          createdAt: now,
          updatedAt: now,
          phasesCount: 1,
        }),
      ),
    ),
  );
  git.impl.addExistingBranch(finalBranch);
  git.impl.addExistingRemote("origin");
  git.impl.setBranchRef(finalBranch, pushedCommit);
  github.impl.setCreatedPrUrl(createdUrl);
  github.impl.seedPullRequests(finalBranch, [candidate]);

  const result = await Effect.runPromise(
    publishRun(info, publishConfig, {
      repoRoot,
      config: resolvedConfig,
      home: testHome(stateRoot),
      now: () => now,
      phaxVersion: "0.0.0-test",
      output: processOutput,
    }).pipe(
      Effect.provide(Layer.mergeAll(fs.layer, git.layer, github.layer, NoopSystemTelemetryLayer)),
    ),
  );
  return {
    result,
    created: github.impl.calls.filter((call) => call.method === "createPullRequest"),
  };
}

// AC-publish-adopt
describe("publish adoption of an existing pull request", () => {
  const cases: ReadonlyArray<readonly [string, Partial<PullRequestCandidate>]> = [
    [
      "(b) an open cross-repository pull request at the pushed commit",
      { isCrossRepository: true, headRepositoryOwner: "someone-else" },
    ],
    ["(c) a closed same-repository pull request at the pushed commit", { state: "CLOSED" }],
    ["(d) an open same-repository pull request at another commit", { headRefOid: otherCommit }],
  ];

  it.fails.each(cases)("opens its own pull request instead of adopting %s", async (_name, over) => {
    const { result, created } = await publishWith(seeded(over));

    expect(result.kind).toBe("published");
    expect(created).toHaveLength(1);
    expect(result.prUrl).toBe(createdUrl);
    expect(result.prUrl).not.toBe(seededUrl);
    expect(result.record?.prStatus).toBe("created");
  });
});
