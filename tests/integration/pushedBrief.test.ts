/**
 * The pushed brief through executePlan: with a brief provider configured, a
 * fresh phase start writes `.phax-context/brief-request.json`, asks the
 * provider once from the phase worktree, records the call as brief-00.json and
 * weaves the section into the first prompt. A failing provider never blocks
 * the phase; a resume restores the request file without asking again. Fake
 * git, shell and backend; real filesystem in a temp dir. Every value is made up.
 */
import { Effect, Result, Layer } from "effect";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeShortName, type ClaudeSessionId } from "../../src/domain/branded.js";
import { renderBriefSection } from "../../src/domain/brief/render.js";
import { GateAttemptsExhaustedError, RateLimitError } from "../../src/domain/errors.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import type { BriefFinding, BriefRule } from "../../src/schemas/briefReport.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type BriefConfig,
  type GateStep,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { PHAX_RELEASE } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { clearPlan } from "../helpers/clearPlan.js";
import { testHome } from "../helpers/testHome.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";
import { processOutput } from "../helpers/processOutput.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";

const HANDOFF_CONTENT = [
  "## What was delivered",
  "Phase completed successfully.",
  "## Key decisions and why",
  "No major decisions.",
  "## Exact locations (file paths and exported names)",
  "No new exports.",
  "## What the next phase needs to know",
  "Ready to proceed.",
].join("\n");

const shortName = Result.getOrThrow(decodeShortName("my-run"));
const RUN_BRANCH = "ai/my-run";
const BRIEF_COMMAND = "node ./brief.mjs";
const BRIEF: BriefConfig = { command: BRIEF_COMMAND, push: "findings" };

const AUDIT: GateStep = {
  command: "node ./audit.mjs",
  surface: "structural",
  firing: "every-phase",
  output: "log",
  input: "gate-request",
};

// The spec §6 brief report, made up.
const GUIDE = { summary: "keep I/O in the module's caller", read: "guides/no-node-import.md" };

const RULES: BriefRule[] = [
  {
    rule: "a module under src/ exports its function",
    files: ["src/greet.ts", "src/farewell.ts"],
    guide: null,
  },
  {
    rule: "a module under src/ imports no node: module",
    files: ["src/greet.ts", "src/farewell.ts"],
    guide: GUIDE,
  },
];

const GREET_FINDING: BriefFinding = {
  id: "no-node-import src/greet.ts node:fs",
  rule: "a module under src/ imports no node: module",
  location: { file: "src/greet.ts", lines: [1, 1] },
  message: "imports node:fs",
  related: [],
  guide: GUIDE,
  due: "this-phase",
};

const FINDINGS: BriefFinding[] = [
  GREET_FINDING,
  {
    id: "exports-function src/farewell.ts",
    rule: "a module under src/ exports its function",
    location: { file: "src/farewell.ts", lines: null },
    message: "no exported function",
    related: [],
    guide: null,
    due: "later",
  },
];

const ANSWER = {
  $schema: currentSchemaUrl("brief-report"),
  rules: RULES,
  findings: FINDINGS,
};

const ANSWERED_SECTION = renderBriefSection(
  { kind: "answered", report: { rules: RULES, findings: FINDINGS } },
  "findings",
);

function phase(n: string, files: { create: string[]; edit: string[]; optional: string[] }) {
  return {
    id: `phase-${n}`,
    title: `Phase ${n}`,
    model: "claude-sonnet-4-6",
    effort: "low" as const,
    planMarkdownAnchor: `#phase-${n}-work`,
    plannedFilesToCreate: files.create,
    plannedFilesToEdit: files.edit,
    optionalFilesToEdit: files.optional,
    commit: { subject: `ai(phase-${n}): step ${n}`, body: `Does step ${n}.` },
  };
}

const run = { shortName: "my-run", title: "My Run", branch: RUN_BRANCH, requiredCommands: [] };

const threePhaseRawPlan = {
  version: 1,
  run,
  phases: [
    phase("01", { create: ["src/greet.ts"], edit: ["src/index.ts"], optional: ["README.md"] }),
    phase("02", { create: ["src/io.ts"], edit: ["src/greet.ts"], optional: [] }),
    phase("03", { create: [], edit: ["src/index.ts"], optional: [] }),
  ],
};

const twoPhaseRawPlan = { ...threePhaseRawPlan, phases: threePhaseRawPlan.phases.slice(0, 2) };

const singlePhaseRawPlan = { ...threePhaseRawPlan, phases: threePhaseRawPlan.phases.slice(0, 1) };

let stateRoot: string;
let stderr: string[];

beforeEach(async () => {
  stateRoot = await mkdtemp(join(tmpdir(), "phax-pushed-brief-"));
  stderr = [];
  vi.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => {
    stderr.push(String(chunk));
    return true;
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(stateRoot, { recursive: true, force: true });
});

function worktreeOf(phaseId: string): string {
  return join(stateRoot, "worktrees", "test-project.my-run", phaseId);
}

function requestFileOf(phaseId: string): string {
  return join(worktreeOf(phaseId), ".phax-context", "brief-request.json");
}

function makeConfig(brief: BriefConfig | undefined): ResolvedConfig {
  return {
    raw: {
      version: 1,
      name: "test-project",
      state: { root: stateRoot },
      beforeGate: [],
      gateProfiles: { full: { protectedPaths: [], beforeGate: [], steps: [AUDIT] } },
      commands: { setup: ["true"], cleanup: ["true"] },
    },
    stateRoot,
    namespace: "test-project",
    repoRoot: stateRoot,
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low" as const,
    fileReconciliationMode: "report_only" as const,
    records: {
      enabled: false,
      transcript: false,
      destination: { kind: "in-repo" as const },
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
    ...(brief !== undefined ? { brief } : {}),
  };
}

type BriefResponse =
  | { readonly kind: "answer"; readonly stdout: string; readonly exitCode?: number }
  | { readonly kind: "failure"; readonly message: string };

function makeFakes(opts: {
  readonly auditExitCode?: number;
  readonly briefCommand?: string;
  readonly brief?: BriefResponse;
}) {
  const fakeGit = makeFakeGit();
  fakeGit.impl.setRepoIsClean(true);
  const fakeShell = makeFakeShell();
  for (const command of ["true", "git diff HEAD^ HEAD"]) {
    fakeShell.impl.setResponse(command, { exitCode: 0, stdout: "", stderr: "" });
  }
  const auditExitCode = opts.auditExitCode ?? 0;
  fakeShell.impl.setResponse("node ./audit.mjs", {
    exitCode: auditExitCode,
    stdout: "",
    stderr: auditExitCode === 0 ? "" : "red",
  });
  fakeShell.impl.setResponse("git rev-parse HEAD", {
    exitCode: 0,
    stdout: "deadbeef12345678\n",
    stderr: "",
  });
  const brief = opts.brief ?? { kind: "answer", stdout: JSON.stringify(ANSWER) };
  const briefCommand = opts.briefCommand ?? BRIEF_COMMAND;
  if (brief.kind === "failure") {
    fakeShell.impl.setFailure(briefCommand, brief.message);
  } else {
    fakeShell.impl.setResponse(briefCommand, {
      exitCode: brief.exitCode ?? 0,
      stdout: brief.stdout,
      stderr: brief.exitCode ? "provider broke" : "",
    });
  }
  const fakeBackend = makeFakeBackend();
  const layers = Layer.mergeAll(
    fakeGit.layer,
    fakeShell.layer,
    fakeBackend.layer,
    NodeFileSystemLayer,
    NoopSystemTelemetryLayer,
    makeFakeGitHub().layer,
  );
  return { fakeGit, fakeShell, fakeBackend, layers };
}

type Fakes = ReturnType<typeof makeFakes>;

function addSessions(fakeBackend: Fakes["fakeBackend"], ids: readonly string[]) {
  for (const id of ids) {
    fakeBackend.impl.addRunResponse({
      sessionId: id as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    fakeBackend.impl.addResumeResponse({
      sessionId: `${id}-handoff` as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
  }
}

async function seedHandoffs(phaseIds: readonly string[]): Promise<void> {
  for (const phaseId of phaseIds) {
    await mkdir(join(worktreeOf(phaseId), ".phax-context"), { recursive: true });
    await writeFile(
      join(worktreeOf(phaseId), ".phax-context", "phase-handoff.md"),
      HANDOFF_CONTENT,
    );
  }
}

async function startRun(rawPlan: unknown, brief: BriefConfig | undefined, layers: Fakes["layers"]) {
  const plan = Result.getOrThrow(
    liftFixturePhaxPlanToCurrent("phax-plan.json", rawPlan, "full"),
  ).plan;
  const config = makeConfig(brief);
  const { runPath, runId } = await Effect.runPromise(
    createRunFolder(shortName, planMdFor(plan), plan, config, RECORDED_RUN).pipe(
      Effect.provide(layers),
    ),
  );
  const execute = (withLayers: Fakes["layers"], startIndex = 0) =>
    Effect.runPromise(
      Effect.result(
        Effect.flatMap(
          clearPlan({
            plan,
            config,
            namespace: "test-project",
            gateProfileId: "full",
            startIndex,
          }),
          (cleared) =>
            executePlan({
              phaxVersion: "0.0.0-test",
              output: processOutput,
              cleared,
              shortName,
              branch: plan.run.branch,
              namespace: "test-project",
              config,
              home: testHome(config.stateRoot),
              runPath,
              runId,
            }),
        ).pipe(Effect.provide(withLayers)),
      ),
    );
  return { runPath, execute };
}

function briefCalls(fakeShell: Fakes["fakeShell"], command = BRIEF_COMMAND) {
  return fakeShell.impl.calls.filter((call) => call.command.join(" ") === command);
}

/** The item lines of a prompt's `## Brief for this phase` section, and of no other section. */
function itemLines(prompt: string): string[] {
  const start = prompt.indexOf("## Brief for this phase");
  const section = prompt.slice(start, prompt.indexOf("\n## ", start));
  return section.split("\n").filter((line) => line.startsWith("- "));
}

async function readJson(path: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
}

async function runState(runPath: string): Promise<unknown> {
  return (await readJson(join(runPath, "run-status.json")))["state"];
}

describe("executePlan pushes the phase's brief", () => {
  it("asks once per phase from its worktree with the gate request's facts, and weaves the answer", async () => {
    const phaseIds = ["phase-01", "phase-02", "phase-03"];
    await seedHandoffs(phaseIds);
    const { fakeGit, fakeShell, fakeBackend, layers } = makeFakes({});
    fakeGit.impl.enqueueWorktreeIsClean(worktreeOf("phase-01"), false, true);
    fakeGit.impl.enqueueWorktreeIsClean(worktreeOf("phase-02"), false, true);
    fakeGit.impl.enqueueWorktreeIsClean(worktreeOf("phase-03"), false);
    addSessions(fakeBackend, ["sess-01", "sess-02", "sess-03"]);

    const { runPath, execute } = await startRun(threePhaseRawPlan, BRIEF, layers);
    const result = await execute(layers);

    expect(Result.isSuccess(result)).toBe(true);
    const calls = briefCalls(fakeShell);
    expect(calls).toHaveLength(3);
    for (const [n, phaseId] of phaseIds.entries()) {
      const call = calls[n];
      expect(call?.cwd).toBe(worktreeOf(phaseId));
      const sent = JSON.parse(call?.stdin ?? "") as Record<string, unknown>;
      expect(Object.keys(sent)).toEqual([
        "$schema",
        "phase",
        "base",
        "terminal",
        "phases",
        "files",
      ]);
      expect(sent["$schema"]).toBe(currentSchemaUrl("brief-request"));
      expect(sent["files"]).toBeNull();
      const { $schema: _gateSchema, ...gateFacts } = await readJson(
        join(runPath, phaseId, "checks-attempt-01.request.json"),
      );
      const { $schema: _briefSchema, files: _files, ...briefFacts } = sent;
      expect(briefFacts).toEqual(gateFacts);
      expect(sent["phase"]).toBe(phaseId);

      const prompt = await readFile(join(runPath, phaseId, "prompt.md"), "utf8");
      expect(prompt).toContain(`\n\n${ANSWERED_SECTION}\n\n## Execution rules\n`);
      expect(fakeBackend.impl.runCalls[n]?.prompt).toBe(prompt);

      const record = await readJson(join(runPath, phaseId, "brief-00.json"));
      expect(record["moment"]).toBe("pushed");
      expect(record["request"]).toEqual(await readJson(requestFileOf(phaseId)));
      expect(record["request"]).toEqual(sent);
      expect(record["outcome"]).toEqual({ kind: "answered", answer: ANSWER });
    }
    expect(stderr.join("")).not.toContain("brief unavailable");
  });

  it("calls the configured command", async () => {
    await seedHandoffs(["phase-01"]);
    const { fakeGit, fakeShell, fakeBackend, layers } = makeFakes({
      briefCommand: "node ./b.mjs",
    });
    fakeGit.impl.enqueueWorktreeIsClean(worktreeOf("phase-01"), false);
    addSessions(fakeBackend, ["sess-01"]);

    const { execute } = await startRun(
      singlePhaseRawPlan,
      { command: "node ./b.mjs", push: "findings" },
      layers,
    );
    expect(Result.isSuccess(await execute(layers))).toBe(true);

    expect(briefCalls(fakeShell, "node ./b.mjs").map((call) => call.command)).toEqual([
      ["node", "./b.mjs"],
    ]);
    expect(briefCalls(fakeShell)).toHaveLength(0);
  });

  async function firstPrompt(brief: BriefConfig): Promise<string> {
    await seedHandoffs(["phase-01"]);
    const { fakeGit, fakeBackend, layers } = makeFakes({});
    fakeGit.impl.enqueueWorktreeIsClean(worktreeOf("phase-01"), false);
    addSessions(fakeBackend, ["sess-01"]);
    const { runPath, execute } = await startRun(singlePhaseRawPlan, brief, layers);
    expect(Result.isSuccess(await execute(layers))).toBe(true);
    return readFile(join(runPath, "phase-01", "prompt.md"), "utf8");
  }

  it('with "push": "findings", lists only the finding due this phase', async () => {
    const prompt = await firstPrompt({ command: BRIEF_COMMAND, push: "findings" });
    expect(itemLines(prompt)).toEqual([
      "- src/greet.ts:1 — a module under src/ imports no node: module — imports node:fs · guide: keep I/O in the module's caller (read guides/no-node-import.md)",
    ]);
    expect(prompt).not.toContain("src/farewell.ts");
  });

  it('with "push": "findings-and-rules", lists that finding, then one line per rule', async () => {
    const prompt = await firstPrompt({ command: BRIEF_COMMAND, push: "findings-and-rules" });
    expect(itemLines(prompt)).toEqual([
      "- src/greet.ts:1 — a module under src/ imports no node: module — imports node:fs · guide: keep I/O in the module's caller (read guides/no-node-import.md)",
      "- rule: a module under src/ exports its function — src/greet.ts, src/farewell.ts",
      "- rule: a module under src/ imports no node: module — src/greet.ts, src/farewell.ts · guide: keep I/O in the module's caller (read guides/no-node-import.md)",
    ]);
    expect(prompt).not.toContain("no exported function");
  });

  it("changes nothing without a brief key", async () => {
    await seedHandoffs(["phase-01"]);
    const { fakeGit, fakeShell, fakeBackend, layers } = makeFakes({});
    fakeGit.impl.enqueueWorktreeIsClean(worktreeOf("phase-01"), false);
    addSessions(fakeBackend, ["sess-01"]);

    const { runPath, execute } = await startRun(singlePhaseRawPlan, undefined, layers);
    expect(Result.isSuccess(await execute(layers))).toBe(true);

    expect(briefCalls(fakeShell)).toHaveLength(0);
    const prompt = await readFile(join(runPath, "phase-01", "prompt.md"), "utf8");
    expect(prompt).not.toContain("## Brief for this phase");
    expect(existsSync(join(runPath, "phase-01", "brief-00.json"))).toBe(false);
    expect(existsSync(requestFileOf("phase-01"))).toBe(false);
  });
});

describe("a failing pushed brief never blocks the phase", () => {
  const cases: ReadonlyArray<{
    readonly name: string;
    readonly brief: BriefResponse;
    readonly reason: string;
  }> = [
    {
      name: "exit 1",
      brief: { kind: "answer", stdout: "", exitCode: 1 },
      reason: "brief provider exited with code 1: provider broke",
    },
    {
      name: "not json",
      brief: { kind: "answer", stdout: "not json" },
      reason: "brief provider returned invalid JSON",
    },
    {
      name: "a timeout",
      brief: { kind: "failure", message: "timed out after 60000ms: node ./brief.mjs" },
      reason: "brief provider timed out after 60000ms: node ./brief.mjs",
    },
    {
      name: "a newer report release",
      brief: {
        kind: "answer",
        stdout: JSON.stringify({ ...ANSWER, $schema: schemaUrl("brief-report", "99.0.0") }),
      },
      reason: `brief-report 99.0.0 is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it; this phax reads ${currentSchemaUrl("brief-report")}`,
    },
    {
      name: "a brief-answer document",
      brief: {
        kind: "answer",
        stdout: JSON.stringify({
          $schema: "https://docs.phax.run/schemas/brief-answer/0.20.0.json",
          guarantees: [],
        }),
      },
      reason: `brief-answer is not read by this phax — it reads ${currentSchemaUrl("brief-report")}`,
    },
    {
      name: "a gate-report document",
      brief: {
        kind: "answer",
        stdout: JSON.stringify({
          $schema: currentSchemaUrl("gate-report"),
          outcome: "checked",
          findings: [],
          review: [],
        }),
      },
      reason: `gate-report is not read by this phax — it reads ${currentSchemaUrl("brief-report")}`,
    },
    {
      name: "two findings sharing an id",
      brief: {
        kind: "answer",
        stdout: JSON.stringify({ ...ANSWER, findings: [GREET_FINDING, GREET_FINDING] }),
      },
      reason: `findings: finding id "no-node-import src/greet.ts node:fs" is used twice; this phax reads ${currentSchemaUrl("brief-report")}`,
    },
    {
      name: "an extra top-level review key",
      brief: { kind: "answer", stdout: JSON.stringify({ ...ANSWER, review: [] }) },
      reason: "review: is unexpected",
    },
    {
      name: "an outcome key",
      brief: { kind: "answer", stdout: JSON.stringify({ ...ANSWER, outcome: "checked" }) },
      reason: "outcome: is unexpected",
    },
  ];

  async function runOnce(brief: BriefConfig | undefined, response: BriefResponse) {
    const { fakeGit, fakeBackend, layers } = makeFakes({ brief: response });
    fakeGit.impl.enqueueWorktreeIsClean(worktreeOf("phase-01"), false);
    addSessions(fakeBackend, ["sess-01"]);
    const { runPath, execute } = await startRun(singlePhaseRawPlan, brief, layers);
    const result = await execute(layers);
    return { runPath, result, fakeBackend };
  }

  for (const { name, brief, reason } of cases) {
    it(`warns, marks the brief unavailable and runs the phase on ${name}`, async () => {
      await seedHandoffs(["phase-01"]);
      const withBrief = await runOnce(BRIEF, brief);
      const stateWithBrief = await runState(withBrief.runPath);
      const warnings = stderr.join("");

      expect(withBrief.fakeBackend.impl.runCalls).toHaveLength(1);
      expect(warnings).toContain(`[phax] Warning: phase "phase-01" — brief unavailable (${reason}`);
      expect(warnings).toContain("The phase runs without it.");
      const prompt = await readFile(join(withBrief.runPath, "phase-01", "prompt.md"), "utf8");
      expect(prompt).toContain(`The brief is unavailable at phase start (${reason}`);
      expect(prompt).toContain("`phax brief` may still answer.");
      expect(prompt).toContain("To learn where the phase stands, run the gate commands");
      const record = await readJson(join(withBrief.runPath, "phase-01", "brief-00.json"));
      expect(record["moment"]).toBe("pushed");
      const outcome = record["outcome"] as { kind: string; reason: string };
      expect(outcome.kind).toBe("failed");
      expect(outcome.reason.startsWith(reason)).toBe(true);

      // The same run without `brief` ends the same way.
      await rm(join(stateRoot, "runs"), { recursive: true, force: true });
      const without = await runOnce(undefined, brief);
      expect(Result.isSuccess(withBrief.result)).toBe(Result.isSuccess(without.result));
      if (Result.isSuccess(withBrief.result) && Result.isSuccess(without.result)) {
        expect(withBrief.result.success).toEqual(without.result.success);
      }
      expect(stateWithBrief).toBe(await runState(without.runPath));
    });
  }
});

describe("re-entering a phase asks no new brief", () => {
  it("resumes after exhausted gates by restoring the request file, with no brief call", async () => {
    await seedHandoffs(["phase-01"]);

    const first = makeFakes({ auditExitCode: 1 });
    first.fakeBackend.impl.addRunResponse({
      sessionId: "sess-original" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    first.fakeBackend.impl.addResumeResponse({
      sessionId: "sess-fix-01" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    const { runPath, execute } = await startRun(singlePhaseRawPlan, BRIEF, first.layers);
    const paused = await execute(first.layers);
    expect(Result.isFailure(paused)).toBe(true);
    if (Result.isFailure(paused)) expect(paused.failure).toBeInstanceOf(GateAttemptsExhaustedError);
    expect(briefCalls(first.fakeShell)).toHaveLength(1);

    const recordPath = join(runPath, "phase-01", "brief-00.json");
    const recordBytes = await readFile(recordPath, "utf8");
    await rm(requestFileOf("phase-01"));
    // The fake backend does not record the session id the real adapter writes.
    const statusPath = join(runPath, "phase-01", "status.json");
    await writeFile(
      statusPath,
      JSON.stringify({ ...(await readJson(statusPath)), claudeSessionId: "sess-original" }),
    );

    const second = makeFakes({});
    second.fakeGit.impl.enqueueWorktreeIsClean(worktreeOf("phase-01"), false);
    second.fakeBackend.impl.addResumeResponse({
      sessionId: "sess-handoff" as ClaudeSessionId,
      outputPath: "",
      finalText: "",
    });
    const resumed = await execute(second.layers);

    expect(Result.isSuccess(resumed)).toBe(true);
    expect(briefCalls(second.fakeShell)).toHaveLength(0);
    expect(second.fakeBackend.impl.runCalls).toHaveLength(0);
    expect(await readFile(recordPath, "utf8")).toBe(recordBytes);
    const record = JSON.parse(recordBytes) as { request: unknown };
    expect(await readJson(requestFileOf("phase-01"))).toEqual(record.request);
    for (const call of second.fakeBackend.impl.resumeCalls) {
      expect(call.prompt).not.toContain("## Brief for this phase");
    }
  });

  it("re-renders the section from brief-00.json on a rate-limited re-entry", async () => {
    await seedHandoffs(["phase-01", "phase-02"]);

    const first = makeFakes({});
    first.fakeGit.impl.enqueueWorktreeIsClean(worktreeOf("phase-01"), false, true);
    addSessions(first.fakeBackend, ["sess-01"]);
    first.fakeBackend.impl.failRunWithRateLimit(1, { kind: "rate_limit" });
    const { runPath, execute } = await startRun(twoPhaseRawPlan, BRIEF, first.layers);
    const limited = await execute(first.layers);
    expect(Result.isFailure(limited)).toBe(true);
    if (Result.isFailure(limited)) expect(limited.failure).toBeInstanceOf(RateLimitError);
    expect(briefCalls(first.fakeShell)).toHaveLength(2);
    const recordPath = join(runPath, "phase-02", "brief-00.json");
    const recordBytes = await readFile(recordPath, "utf8");

    // A different answer now: the re-entry must not ask for it.
    const second = makeFakes({
      brief: { kind: "answer", stdout: JSON.stringify({ ...ANSWER, rules: [], findings: [] }) },
    });
    second.fakeGit.impl.enqueueWorktreeIsClean(worktreeOf("phase-02"), false);
    addSessions(second.fakeBackend, ["sess-02"]);
    const reentered = await execute(second.layers, 1);

    expect(Result.isSuccess(reentered)).toBe(true);
    expect(briefCalls(second.fakeShell)).toHaveLength(0);
    expect(await readFile(recordPath, "utf8")).toBe(recordBytes);
    const prompt = second.fakeBackend.impl.runCalls[0]?.prompt ?? "";
    expect(prompt).toContain(`\n\n${ANSWERED_SECTION}\n\n## Execution rules\n`);
    expect(await readFile(join(runPath, "phase-02", "prompt.md"), "utf8")).toBe(prompt);
  });
});
