import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Result, Schema } from "effect";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { makeAdjustPlanCommand } from "../../src/cli/definitions/adjustPlan.js";
import { makeArtifactReviseCommand } from "../../src/cli/definitions/artifactRevise.js";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { callArbiter } from "../../src/domain/nextSteps/artifactSteps.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeSession } from "../../src/infra/fakes/session.js";
import { makeFakeTerminal } from "../../src/infra/fakes/terminal.js";
import { encodeAdjustPlanSessionFile } from "../../src/schemas/adjustPlanSession.js";
import { NextStep } from "../../src/schemas/nextStep.js";
import { withSchemaUrl } from "../../src/schemas/persisted.js";
import {
  type BoundedExit,
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  GIT_BOUND_MS,
  boundedOutput,
  boundedSpawn,
  cliArgs,
} from "../helpers/boundedSpawn.js";
import { stampedPhaxJson } from "../helpers/configLayers.js";
import { declaredSteps } from "../helpers/declaredSteps.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome, phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { expectTextNamesSteps } from "../helpers/nextStepsText.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { AMENDMENT, useReviseRepo } from "../helpers/reviseHarness.js";
import { inArtifact, runnerCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";
import { PLAN_ANSWER_REVISED, REVISE_PLAN_PATH } from "../unit/revise/reviseFixtures.js";

vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

// The `next` of the artifact transitions and authoring commands, reached through the command each
// time (spec next-steps-as-data: ac-approve-plan, ac-text-same): the CLI spawned from source for
// those that run no agent, the command runner over fake backends and sessions for revise and
// adjust-plan. Every artifact is made up. migrate-documents is in migrateDocuments.test.ts, which
// holds the older sidecars it needs.

const SPEC = "docs/specs/2611011200-garden-sync.md";
const PLAN = "docs/plans/2611011202-garden-sync-plan.md";

const specMd = `---
status: Draft
date: 2026-11-01
audience: test
scope: test
---
# Garden sync

## Overview

Body text.
`;

// A plan phax reads deterministically, bound to no spec.
const planMd = `---
status: Draft
source-spec: null
---
# Garden sync plan

## Overview

Sync the garden.

## Gate profile

\`standard\`

## Required commands

- pnpm check:full

## phase-01 — Sync {#phase-01-sync}

**Recommended model:** claude-sonnet-5
**Recommended effort:** medium

### Planned files to create

- (none)

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Commit subject

feat: sync the garden

### Commit body

Sync it.
`;

/** What these tests read of an answer: its steps, and the path of the artifact `new` wrote. */
const Answer = Schema.fromJsonString(
  Schema.Struct({ path: Schema.optionalKey(Schema.String), next: Schema.Array(NextStep) }),
);

type Answer = typeof Answer.Type;

const decodeAnswer = Schema.decodeUnknownSync(Answer);

function writtenPath({ path }: Answer): string {
  if (path === undefined) throw new Error("the answer names no path");
  return path;
}

describe("the next of an artifact command's answer", { timeout: 120_000 }, () => {
  let base: string;
  let repo: string;
  let restoreGit: () => void;

  const write = (rel: string, content: string): void => {
    mkdirSync(dirname(join(repo, rel)), { recursive: true });
    writeFileSync(join(repo, rel), content);
  };

  const git = (args: readonly string[]): string =>
    boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repo });

  const runCli = (args: readonly string[]): BoundedExit =>
    boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
      boundMs: CLI_BOUND_MS,
      cwd: repo,
      env: phaxHomeEnv(),
    });

  const answer = (args: readonly string[]): Answer => {
    const result = runCli([...args, "--json"]);
    expect(result.status, result.stderr).toBe(0);
    return decodeAnswer(result.stdout);
  };

  beforeAll(() => {
    restoreGit = isolateGit();
    base = realpathSync(mkdtempSync(join(tmpdir(), "phax-next-artifact-")));
    repo = join(base, "repo");
    initTestRepo(repo, {
      initialBranch: "main",
      identity: { name: "Ada Example", email: "ada@example.test" },
    });
    write(
      "phax.json",
      JSON.stringify(
        stampedPhaxJson({
          name: "made-up",
          state: { root: join(base, "state") },
          beforeGate: [],
          gateProfiles: {
            standard: {
              protectedPaths: [],
              beforeGate: [],
              steps: [
                { command: "pnpm test", surface: "local", firing: "every-phase", output: "log" },
              ],
            },
          },
        }),
      ),
    );
    write(SPEC, specMd);
    write(PLAN, planMd);
    git(["add", "-A"]);
    git(["commit", "-q", "-m", "seed"]);
  });

  afterAll(() => {
    restoreGit();
    removeTempDir(base);
  });

  it("an approved plan answers lint, run, overview and estimate, none needing approval", () => {
    const value = answer(["artifact", "approve", PLAN, "--by", "operator"]);

    expect(value.next.map(({ argv, approval }) => ({ argv, approval }))).toEqual([
      { argv: ["phax", "plans", "lint", PLAN], approval: "none" },
      { argv: ["phax", "run", "--plan", PLAN], approval: "none" },
      { argv: ["phax", "plans", "overview", PLAN], approval: "none" },
      { argv: ["phax", "plans", "estimate", PLAN], approval: "none" },
    ]);
    expect(value.next).toEqual(declaredSteps("artifact approve", { plan: PLAN }));
  });

  it("a stale plan answers its reopening and approval, and reopening it, its reading", () => {
    const stale = answer(["artifact", "stale", PLAN]);

    expect(stale.next).toEqual(
      declaredSteps("artifact stale", { stale: { path: PLAN, by: null } }),
    );

    const reopened = answer(["artifact", "reopen", PLAN, "--by", "operator"]);

    expect(reopened.next).toEqual(
      declaredSteps("artifact reopen", {
        "hand-authored/plan": { path: PLAN, by: callArbiter("operator") },
      }),
    );
  });

  it("the text of an approved plan names the steps of next", () => {
    const text = runCli(["artifact", "approve", PLAN, "--by", "operator"]);

    expect(text.status, text.stderr).toBe(0);
    expectTextNamesSteps(text.stdout, declaredSteps("artifact approve", { plan: PLAN }));
  });

  it("an approved spec answers the step that writes its plan", () => {
    const value = answer(["artifact", "approve", SPEC, "--by", "operator"]);

    expect(value.next).toEqual(declaredSteps("artifact approve", { spec: SPEC }));
    expect(value.next).toHaveLength(1);
  });

  it.each(["abandon", "complete"])("artifact %s publishes no next", (gesture) => {
    const result = runCli(["artifact", gesture, "--json-schema"]);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).not.toContain('"next"');
  });

  it("a blank spec and a blank plan answer their approval", () => {
    const spec = answer(["artifact", "new", "spec", "orchard-care"]);

    expect(spec.next).toEqual(declaredSteps("artifact new spec", { skeleton: writtenPath(spec) }));

    const plan = answer(["artifact", "new", "plan", "orchard-care"]);

    expect(plan.next).toEqual(declaredSteps("artifact new plan", { skeleton: writtenPath(plan) }));
  });
});

describe("the next of artifact revise", { timeout: 60_000 }, () => {
  const world = useReviseRepo();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("answers the decide steps while a question is open, and the text names them", async () => {
    world.writeRepoFile(
      "phax.json",
      JSON.stringify(
        stampedPhaxJson({
          name: "made-up",
          beforeGate: [],
          gateProfiles: {
            fast: {
              protectedPaths: [],
              beforeGate: [],
              steps: [{ command: "true", surface: "local", firing: "every-phase", output: "log" }],
            },
          },
        }),
      ),
    );
    world.seed({ kind: "plan", status: "Draft", kept: false });
    vi.spyOn(process, "cwd").mockReturnValue(world.repoDir);
    const backend = makeFakeBackend();
    backend.impl.addRunResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId("7d3e9b10-aaaa-4bbb-8ccc-0123456789ab")),
      outputPath: "",
      finalText: JSON.stringify(PLAN_ANSWER_REVISED),
    });
    const command = makeArtifactReviseCommand({
      backendLayer: backend.layer,
      terminalLayer: makeFakeTerminal(true).layer,
      githubLayer: makeFakeGitHub().layer,
    });

    const called = await runnerCall(
      [inArtifact(command)],
      [
        "artifact",
        "revise",
        REVISE_PLAN_PATH,
        "--amendment",
        "amendment.md",
        "--by",
        "operator",
        "--json",
      ],
      { files: { "amendment.md": AMENDMENT } },
    );

    expect(called.code, called.err).toBe(0);
    const value = decodeAnswer(called.out);
    expect(value.next).toEqual(
      declaredSteps("artifact revise", { "open-questions": REVISE_PLAN_PATH }),
    );
    expect(value.next.length).toBeGreaterThan(0);
  });
});

describe("the next of adjust-plan", { timeout: 60_000 }, () => {
  it("the session's end answers lint, overview and approval, and the text names them", async () => {
    const home = isolatePhaxHome();
    const restoreGit = isolateGit();
    const repo = realpathSync(mkdtempSync(join(tmpdir(), "phax-next-adjust-")));
    const origCwd = process.cwd();
    try {
      const stateRoot = join(repo, ".phax-state");
      const runPath = join(stateRoot, "runs", "test.hand-run");
      const phaseDir = join(runPath, "phase-01");
      const now = "2024-01-01T00:00:00.000Z";
      initTestRepo(repo, { identity: { name: "Ada Example", email: "ada@example.test" } });
      writeFileSync(
        join(repo, "phax.json"),
        JSON.stringify(
          stampedPhaxJson({
            name: "test",
            state: { root: stateRoot },
            beforeGate: [],
            gateProfiles: {
              fast: {
                protectedPaths: [],
                beforeGate: [],
                steps: [
                  { command: "true", surface: "local", firing: "every-phase", output: "log" },
                ],
              },
            },
          }),
        ),
      );
      writeFileSync(join(repo, "plan.md"), "# Plan\n");
      mkdirSync(join(runPath, "adjust-plan-sessions", "plan-md"), { recursive: true });
      mkdirSync(phaseDir, { recursive: true });
      writeFileSync(
        join(runPath, "run-status.json"),
        JSON.stringify({
          version: 1,
          namespace: "test",
          shortName: "hand-run",
          runId: "hand-run-1234",
          state: "review_open",
          createdAt: now,
          updatedAt: now,
          phasesCount: 1,
          gateProfileId: "fast",
        }),
      );
      writeFileSync(
        join(phaseDir, "status.json"),
        JSON.stringify(
          phaseStatusFile({
            phaseId: "phase-01",
            phaseIndex: 0,
            state: "committed",
            model: "claude-sonnet-4-6",
            effort: "low",
            branchName: "feature/hand-run--phase-01",
            base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
            createdAt: now,
            updatedAt: now,
            worktreePath: join(stateRoot, "worktrees", "hand-run", "phase-01"),
            claudeSessionId: "sess-hand",
          }),
        ),
      );
      writeFileSync(
        join(phaseDir, "agent-binding.json"),
        JSON.stringify({
          version: 1,
          shortName: "hand-run",
          runId: "hand-run-1234",
          phaseId: "phase-01",
          phaseIndex: 0,
          phaseName: "Test Phase",
          provider: "claude-code",
          adapter: "claude",
          model: "claude-sonnet-4-6",
          effort: "low",
          sessionId: "sess-hand",
          sessionHandle: null,
          worktreePath: repo,
          cwd: repo,
          launchedAt: now,
          status: "running",
        }),
      );
      // A kept session is resumed, so the run needs no reconciliation and no extraction.
      writeFileSync(
        join(runPath, "adjust-plan-sessions", "plan-md", "session.json"),
        JSON.stringify(
          encodeAdjustPlanSessionFile(
            withSchemaUrl("adjust-plan-session", {
              planPath: "plan.md",
              landedRunKey: "test.hand-run",
              provider: "claude-code",
              sessionId: "sess-adjust",
              cwd: repo,
              createdAt: now,
              updatedAt: now,
            }),
          ),
        ),
      );
      process.chdir(repo);
      const command = makeAdjustPlanCommand({
        sessionLayer: makeFakeSession(0).layer,
        backendLayer: makeFakeBackend().layer,
      });

      const called = await runnerCall(
        [command],
        ["adjust-plan", "plan.md", "--landed", "hand-run"],
      );

      expect(called.code, called.err).toBe(0);
      expectTextNamesSteps(
        called.out,
        declaredSteps("adjust-plan", { "session-ended": "plan.md" }),
      );
    } finally {
      process.chdir(origCwd);
      removeTempDir(repo);
      restoreGit();
      home.restore();
    }
  });
});
