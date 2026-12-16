/**
 * The resume preflight, called as another client would, without the CLI: on a run interrupted
 * after phase-01 it decides that the run resumes at phase-02; on a run already in review it yields
 * the in-review decision; each of its steps refuses with the typed error carrying the sentence
 * `phax resume` prints. clearResumedRun then clears the plan from phase-02.
 *
 * The run's files are written in a temporary state root. The run's lookup and its plan are read
 * from that disk; the reads the preflight makes through the FileSystem port go to the node
 * adapter, or to a fake seeded with the same run-status.json when a read must fail.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearResumedRun,
  type ResumePreflightInput,
  resumePreflight,
} from "../../src/app/resumePreflight.js";
import {
  PlanMdUnreadableError,
  RecordedGateProfileMissingError,
  RecordedGateProfileUndefinedError,
  ResumeRefusedError,
  RunPhasesUnreadableError,
  RunPlanUnloadableError,
  RunRefUnresolvedError,
  RunsFromMissingError,
  RunStatusUnreadableError,
  SkipAcceptanceRefusedError,
} from "../../src/domain/errors.js";
import { decodeBranchName } from "../../src/domain/branded.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { FakeFileSystemImpl } from "../../src/infra/fakes/fs.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { FileSystem, FsError } from "../../src/ports/fs.js";
import { withSchemaUrl } from "../../src/schemas/persisted.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { decodePhaxConfigFile } from "../../src/schemas/phaxConfigFormat.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { encodePhaxPlanFile, type PhaxPlan } from "../../src/schemas/phaxPlan.js";
import type { PhaseState } from "../../src/domain/state.js";
import { phaseStatusFile } from "../helpers/phaseStatusFixture.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { type RunStatusFields, runStatusFile } from "../helpers/runStatusFixture.js";
import { testHome } from "../helpers/testHome.js";

const NAMESPACE = "acme";
const MODEL = "claude-opus-5-5";
const HANDOFF = [
  "## What was delivered",
  "Step 01.",
  "## Key decisions and why",
  "None.",
  "## Exact locations (file paths and exported names)",
  "src/step-01.ts",
  "## What the next phase needs to know",
  "Nothing.",
].join("\n");

function phase(n: 1 | 2): PhaxPlan["phases"][number] {
  const id = `phase-0${n}`;
  return {
    id,
    title: `Step 0${n}`,
    model: MODEL,
    effort: "medium",
    planMarkdownAnchor: `#${id}`,
    plannedFilesToCreate: [`src/step-0${n}.ts`],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    mode: "headless",
    acceptance: null,
    testLines: [],
    commit: { subject: `feat: step 0${n}`, body: `Adds step 0${n}.` },
  };
}

const PLAN: PhaxPlan = {
  run: {
    shortName: "foo",
    title: "Foo",
    branch: "phax/foo",
    requiredCommands: [],
    gateProfile: "standard",
  },
  phases: [phase(1), phase(2)],
};

function makeConfig(stateRoot: string): ResolvedConfig {
  return {
    raw: Result.getOrThrow(
      decodePhaxConfigFile({
        $schema: currentSchemaUrl("phax-config"),
        name: NAMESPACE,
        state: { root: stateRoot },
        beforeGate: [],
        gateProfiles: {
          standard: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "true", surface: "local", firing: "every-phase", output: "log" }],
          },
        },
      }),
    ),
    stateRoot,
    namespace: NAMESPACE,
    repoRoot: stateRoot,
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low",
    fileReconciliationMode: "report_only",
    publish: resolvePublishConfig(undefined),
    complianceReview: resolveComplianceReviewConfig(undefined),
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
    security: {
      profile: "secure",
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

let stateRoot: string;
let runPath: string;

const now = new Date().toISOString();

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, JSON.stringify(value, null, 2));
}

/** The run's status: interrupted at phase-02 under the standard profile, `overrides` applied. */
function runStatusFields(overrides: Partial<RunStatusFields> = {}): RunStatusFields {
  return {
    namespace: NAMESPACE,
    shortName: "foo",
    runId: "run-123",
    state: "interrupted",
    createdAt: now,
    updatedAt: now,
    phasesCount: 2,
    currentPhaseIndex: 1,
    gateProfileId: "standard",
    ...overrides,
  };
}

function writeRunStatus(overrides: Partial<RunStatusFields> = {}): void {
  writeJson(join(runPath, "run-status.json"), runStatusFile(runStatusFields(overrides)));
}

function writePhaseStatus(n: 1 | 2, state: PhaseState): void {
  const id = `phase-0${n}`;
  mkdirSync(join(runPath, id), { recursive: true });
  writeJson(
    join(runPath, id, "status.json"),
    phaseStatusFile({
      phaseId: id,
      phaseIndex: n - 1,
      state,
      model: MODEL,
      effort: "medium",
      branchName: `phax/foo--${id}`,
      base: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
      createdAt: now,
      updatedAt: now,
      worktreePath: join(stateRoot, "worktrees", `${NAMESPACE}.foo`, id),
    }),
  );
  writeFileSync(join(runPath, id, "phase-handoff.md"), HANDOFF);
}

/** The run `foo`, interrupted after phase-01 was committed and cleaned up. */
function interruptAfterPhase01(): void {
  mkdirSync(runPath, { recursive: true });
  writeJson(join(runPath, "phax-plan.json"), encodePhaxPlanFile(withSchemaUrl("phax-plan", PLAN)));
  writeFileSync(join(runPath, "plan.md"), planMdFor(PLAN));
  writeRunStatus();
  writePhaseStatus(1, "cleaned_up");
}

function input(overrides: Partial<ResumePreflightInput> = {}): ResumePreflightInput {
  return {
    runRef: "foo",
    config: makeConfig(stateRoot),
    stateRoot,
    skipAcceptance: false,
    ...overrides,
  };
}

function preflight(
  overrides: Partial<ResumePreflightInput> = {},
  fileSystem: Layer.Layer<FileSystem> = NodeFileSystemLayer,
) {
  return Effect.runPromise(
    Effect.result(resumePreflight(input(overrides)).pipe(Effect.provide(fileSystem))),
  );
}

/** A fake FileSystem holding only the run's run-status.json, as written on disk. */
function seededWithRunStatus(fake: FakeFileSystemImpl, text: string): Layer.Layer<FileSystem> {
  fake.setFile(join(runPath, "run-status.json"), text);
  return Layer.succeed(FileSystem, fake);
}

/** A fake whose `exists` cannot answer: the run's phases cannot be checked. */
class UncheckableFileSystem extends FakeFileSystemImpl {
  override exists(path: string): Effect.Effect<boolean, FsError> {
    return Effect.fail(new FsError({ message: `EACCES: permission denied, stat '${path}'` }));
  }
}

/** The proof resumePreflight answers. */
type ResumableRun = Effect.Success<ReturnType<typeof resumePreflight>>;

async function resumable(): Promise<ResumableRun> {
  const result = await preflight();
  if (Result.isFailure(result)) throw new Error(`refused: ${result.failure.message}`);
  return result.success;
}

beforeEach(() => {
  stateRoot = mkdtempSync(join(tmpdir(), "phax-resume-preflight-"));
  runPath = join(stateRoot, "runs", `${NAMESPACE}.foo`);
  interruptAfterPhase01();
});

afterEach(() => {
  rmSync(stateRoot, { recursive: true, force: true });
});

describe("resumePreflight", () => {
  it("decides that a run interrupted after phase-01 resumes at phase-02", async () => {
    const run = await resumable();

    expect(run.kind).toBe("resume");
    if (run.kind !== "resume") return;
    expect(run.decision.nextPhaseId).toBe("phase-02");
    expect(run.decision.nextPhaseIndex).toBe(1);
    expect(run.decision.owedStep).toBe("none");
    expect(run.decision.fromState).toBe("interrupted");
    expect(run.gateProfileId).toBe("standard");
    expect(run.plan.phases.map((p) => p.id)).toEqual(["phase-01", "phase-02"]);
    expect(run.located).toMatchObject({
      namespace: NAMESPACE,
      shortName: "foo",
      qualifiedName: `${NAMESPACE}.foo`,
      crossProject: false,
      runPath,
    });
    expect(run.runStatus.state).toBe("interrupted");
  });

  it("yields the in-review decision for a run already in review, with its pull request", async () => {
    writeRunStatus({ state: "review_open" });
    writePhaseStatus(2, "review_open");
    writeJson(join(runPath, "publication.json"), {
      version: 1,
      enabled: true,
      provider: "github",
      remote: "origin",
      branch: "phax/foo",
      pushStatus: "pushed",
      prStatus: "created",
      pullRequestUrl: "https://github.com/acme/repo/pull/42",
      createdAt: now,
    });

    const run = await resumable();

    expect(run.kind).toBe("in-review");
    if (run.kind !== "in-review") return;
    expect(run.message).toBe(
      "run `foo` is open for review\nhelp: use `phax enter foo` to resume the Claude session interactively",
    );
    expect(run.pullRequestUrl).toBe("https://github.com/acme/repo/pull/42");
    expect(run.completedPhaseCount).toBeGreaterThanOrEqual(1);
  });

  it("names no pull request for a run in review with no publication.json", async () => {
    writeRunStatus({ state: "review_open" });
    writePhaseStatus(2, "review_open");

    const run = await resumable();

    expect(run.kind === "in-review" && run.pullRequestUrl).toBeNull();
  });

  // One refusal per step, in the preflight's order, each with the sentence `phax resume` prints.
  const REFUSALS: ReadonlyArray<{
    readonly step: string;
    readonly arrange?: () => void;
    readonly overrides?: Partial<ResumePreflightInput>;
    readonly fileSystem?: () => Layer.Layer<FileSystem>;
    readonly error: new (...args: never[]) => Error;
    readonly message: () => string;
  }> = [
    {
      step: "the run reference resolves to no run",
      overrides: { runRef: "nope" },
      error: RunRefUnresolvedError,
      message: () => `run \`${NAMESPACE}.nope\` is not found`,
    },
    {
      step: "run-status.json does not read through the port",
      fileSystem: () => Layer.succeed(FileSystem, new FakeFileSystemImpl()),
      error: RunStatusUnreadableError,
      message: () =>
        `run-status.json cannot be read: ENOENT: no such file: ${join(runPath, "run-status.json")}`,
    },
    {
      step: "run-status.json does not parse through the port",
      fileSystem: () => seededWithRunStatus(new FakeFileSystemImpl(), "{ not json"),
      error: RunStatusUnreadableError,
      message: () => {
        try {
          JSON.parse("{ not json");
        } catch (e) {
          return `run-status.json cannot be read: ${e instanceof Error ? e.message : String(e)}`;
        }
        return "";
      },
    },
    {
      step: "the run's phases cannot be checked",
      fileSystem: () =>
        seededWithRunStatus(
          new UncheckableFileSystem(),
          JSON.stringify(runStatusFile(runStatusFields())),
        ),
      error: RunPhasesUnreadableError,
      message: () =>
        `the run's phases cannot be read: EACCES: permission denied, stat '${join(stateRoot, "worktrees", `${NAMESPACE}.foo`, "phase-01")}'`,
    },
    {
      step: "the run failed",
      arrange: () => writeRunStatus({ state: "failed" }),
      error: ResumeRefusedError,
      message: () =>
        "run `foo` failed and cannot be resumed\nhelp: use `phax reset-phase foo --yes` to recover a specific phase, or create a new run to try again",
    },
    {
      // phase-02 was running when the run was interrupted, so its status names the next phase
      // even with no plan to read it from.
      step: "phax-plan.json does not load",
      arrange: () => {
        writePhaseStatus(2, "running");
        mkdirSync(join(stateRoot, "worktrees", `${NAMESPACE}.foo`, "phase-02"), {
          recursive: true,
        });
        writeFileSync(join(runPath, "phax-plan.json"), "{ not json");
      },
      error: RunPlanUnloadableError,
      message: () =>
        `the run's plan does not load: \`${join(runPath, "phax-plan.json")}\` cannot be read or parsed: `,
    },
    {
      step: "the run recorded no gate profile",
      arrange: () => {
        const { gateProfileId: _dropped, ...withoutProfile } = runStatusFields();
        writeJson(join(runPath, "run-status.json"), runStatusFile(withoutProfile));
      },
      error: RecordedGateProfileMissingError,
      message: () =>
        `the run recorded no gate profile, because an older phax started it\nhelp: finish it with the phax release that started it, or archive it with \`phax archive ${NAMESPACE}.foo --force\` and run its plan again`,
    },
    {
      step: "the recorded gate profile is no longer defined",
      arrange: () => writeRunStatus({ gateProfileId: "nightly" }),
      error: RecordedGateProfileUndefinedError,
      message: () =>
        [
          'gate profile "nightly" is not defined in phax.json (defined: standard)',
          "  the run recorded it when it started",
          `help: restore it in \`phax.json\`, or archive the run with \`phax archive ${NAMESPACE}.foo --force\``,
        ].join("\n"),
    },
    {
      step: "--skip-acceptance at a phase with no acceptance step",
      overrides: { skipAcceptance: true },
      error: SkipAcceptanceRefusedError,
      message: () =>
        "--skip-acceptance: phase-02 is neither an acceptance phase nor a passing phase; it has no acceptance step to skip.",
    },
  ];

  it.each(REFUSALS)("refuses when $step", async (refusal) => {
    refusal.arrange?.();

    const result = await preflight(refusal.overrides, refusal.fileSystem?.());

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isSuccess(result)) return;
    expect(result.failure).toBeInstanceOf(refusal.error);
    // The plan's read failure names the reader's own error after `the run's plan does not load: `.
    if (refusal.error === RunPlanUnloadableError) {
      expect(result.failure.message.startsWith(refusal.message())).toBe(true);
    } else {
      expect(result.failure.message).toBe(refusal.message());
    }
  });
});

describe("clearResumedRun", () => {
  it("clears the plan from the decision's next phase, with the run's id", async () => {
    const run = await resumable();
    if (run.kind !== "resume") throw new Error("expected a run that resumes");

    const cleared = await Effect.runPromise(
      clearResumedRun(run, {
        // A path the disk does not hold: the built-in routing table and catalog load.
        home: testHome(join(stateRoot, "no-home")),
        config: makeConfig(stateRoot),
        configProfile: { file: null, snapshotProfile: null },
      }).pipe(
        Effect.provide(
          Layer.mergeAll(NodeFileSystemLayer, makeFakeShell().layer, makeFakeGit().layer),
        ),
      ),
    );

    expect(cleared.runId).toBe("run-123");
    expect(cleared.cleared.startIndex).toBe(1);
    expect(cleared.cleared.gateProfileId).toBe("standard");
    expect(cleared.cleared.planPath).toBe(join(runPath, "plan.md"));
  });

  it("refuses a run folder whose plan.md does not read", async () => {
    const run = await resumable();
    if (run.kind !== "resume") throw new Error("expected a run that resumes");
    rmSync(join(runPath, "plan.md"));

    const result = await Effect.runPromise(
      Effect.result(
        clearResumedRun(run, {
          home: testHome(join(stateRoot, "no-home")),
          config: makeConfig(stateRoot),
          configProfile: { file: null, snapshotProfile: null },
        }).pipe(
          Effect.provide(
            Layer.mergeAll(NodeFileSystemLayer, makeFakeShell().layer, makeFakeGit().layer),
          ),
        ),
      ),
    );

    expect(Result.isFailure(result) && result.failure).toBeInstanceOf(PlanMdUnreadableError);
    const prefix = `the run's plan.md at \`${join(runPath, "plan.md")}\` cannot be read: ENOENT`;
    expect(Result.isFailure(result) && result.failure.message.startsWith(prefix)).toBe(true);
  });

  describe("the runsFrom check at the run branch's tip (§5.17)", () => {
    const writer = {
      id: "prune-debt",
      command: "node tools/prune-debt.mjs",
      protectedWrites: ["debt-baseline.json"] as const,
      runsFrom: ["tools/prune-debt.mjs", "tools/debt/**"] as const,
    };
    function writerConfig(): ResolvedConfig {
      const config = makeConfig(stateRoot);
      const standard = config.raw.gateProfiles["standard"];
      if (standard === undefined) throw new Error("expected the standard profile");
      return {
        ...config,
        raw: {
          ...config.raw,
          gateProfiles: { standard: { ...standard, beforeGate: [writer] } },
        },
      };
    }
    async function clearAtTip(files: readonly string[]) {
      const run = await resumable();
      if (run.kind !== "resume") throw new Error("expected a run that resumes");
      const git = makeFakeGit();
      await Effect.runPromise(
        git.impl.writeTreeCommit({
          repo: stateRoot,
          branch: Result.getOrThrow(decodeBranchName("phax/foo")),
          message: "base",
          files: files.map((path) => ({ path, content: new TextEncoder().encode(path) })),
          parent: null,
          expectedTip: null,
        }),
      );
      return Effect.runPromise(
        Effect.result(
          clearResumedRun(run, {
            home: testHome(join(stateRoot, "no-home")),
            config: writerConfig(),
            configProfile: { file: null, snapshotProfile: null },
          }).pipe(
            Effect.provide(Layer.mergeAll(NodeFileSystemLayer, makeFakeShell().layer, git.layer)),
          ),
        ),
      );
    }

    it("refuses a runsFrom glob that names no tracked file, naming the entry", async () => {
      const result = await clearAtTip(["tools/prune-debt.mjs", "src/a.ts"]);
      expect(Result.isFailure(result) && result.failure).toBeInstanceOf(RunsFromMissingError);
      expect(Result.isFailure(result) && result.failure.message).toBe(
        `gateProfiles.standard.beforeGate[0].runsFrom[1]: "tools/debt/**" matches no file at the run's base`,
      );
    });

    it("clears a run whose runsFrom globs each name a tracked file, case-folded", async () => {
      const result = await clearAtTip(["Tools/Prune-Debt.mjs", "tools/debt/rules.json"]);
      expect(Result.isSuccess(result)).toBe(true);
    });
  });
});
