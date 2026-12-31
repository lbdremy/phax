// A fix run starts below the command (spec finding-fix-runs §5.1–§5.9, §5.12): `prepareDoTask`
// with `fixes`, then `doRun`, in-process over the reviewed run of
// tests/fixtures/fixRun/reviewedRun.ts, under the fake backend, GitHub and shell over real git,
// provided as the do command provides its layers. It checks each refusal leaves nothing behind,
// and that a fix run branches from the reviewed run's final tip, carries the findings verbatim,
// takes its defaults from the reviewed run, writes the fate key, reviews from the start tip, opens
// no pull request of its own; its landing is tests/integration/fixRunLanding.test.ts's.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { Effect, Layer, Result } from "effect";
import * as Schema from "effect/Schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { doRun } from "../../src/app/doRun.js";
import { DoTaskRefusedError, prepareDoTask } from "../../src/app/prepareDoTask.js";
import { provideRunLayers } from "../../src/cli/commands/runLayers.js";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { makeFakeTerminal } from "../../src/infra/fakes/terminal.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { makeNodeGitLayer } from "../../src/infra/git.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { DoRequestFileSchema } from "../../src/schemas/doRequest.js";
import { readPhaxPlanFile, readRunStatusFile } from "../../src/schemas/persisted.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { boundedOutput, GIT_BOUND_MS } from "../helpers/boundedSpawn.js";
import { reviewInstructions } from "../helpers/doctrineRecord.js";
import {
  buildReviewedRun,
  FINDINGS,
  LOOP_FILE,
  RETRY_FILE,
  type ReviewedRun,
  type ReviewedRunOptions,
} from "../fixtures/fixRun/reviewedRun.js";

// A temporary home for the modules that compute their ~/.phax paths.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

const PULL_REQUEST = "https://github.com/acme/app/pull/42";

let run: ReviewedRun | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  run?.dispose();
  run = undefined;
});

/** The code review's answer: no finding. */
const NO_FINDING = JSON.stringify({
  $schema: schemaUrl("code-review-answer", CURRENT_STAMPS["code-review-answer"]),
  findings: [],
});

interface World {
  readonly run: ReviewedRun;
  readonly backend: ReturnType<typeof makeFakeBackend>;
  readonly github: ReturnType<typeof makeFakeGitHub>;
  readonly shell: ReturnType<typeof makeFakeShell>;
  /** The phase turn's prompt and the code review's, once they ran. */
  readonly prompts: { phase: string | null; codeReview: string | null };
}

async function world(options: ReviewedRunOptions = {}): Promise<World> {
  run = await buildReviewedRun(options);
  const backend = makeFakeBackend();
  const github = makeFakeGitHub();
  const shell = makeFakeShell();
  // Every session answers the code review's answer: the phase turn ignores its final text.
  for (let i = 0; i < 6; i++) {
    backend.impl.addRunResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId(`session-run-${i}`)),
      outputPath: "",
      finalText: NO_FINDING,
    });
  }
  for (let i = 0; i < 12; i++) {
    backend.impl.addResumeResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId(`session-resume-${i}`)),
      outputPath: "",
      finalText: "",
    });
  }
  backend.impl.setAutoHandoffContent("The findings were fixed.");
  const prompts: World["prompts"] = { phase: null, codeReview: null };
  backend.impl.setOnRunAgent((prompt, turn) => {
    if ((turn.outputJsonlPath ?? "").endsWith("code-review.session.jsonl")) {
      prompts.codeReview = prompt;
      return;
    }
    if (turn.phaseFolderPath === undefined) return;
    prompts.phase = prompt;
    for (const path of [RETRY_FILE, LOOP_FILE]) {
      const abs = join(turn.cwd, path);
      boundedOutput("sh", ["-c", `printf '// fixed\\n' >> "$1"`, "sh", abs], {
        boundMs: GIT_BOUND_MS,
        cwd: turn.cwd,
      });
    }
  });
  return { run, backend, github, shell, prompts };
}

/** `prepareDoTask` with `fixes`, the layers `phax do` gives it. */
function prepare(w: World, ids: ReadonlyArray<string>, ref = w.run.shortName) {
  vi.spyOn(process, "cwd").mockReturnValue(w.run.repoDir);
  return Effect.runPromise(
    Effect.result(
      prepareDoTask({
        task: undefined,
        intent: undefined,
        fixes: { ref, ids },
        flags: { by: "operator" },
        config: w.run.loadConfig(),
        home: w.run.home,
        announceUnsafe: Effect.void,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            NodeFileSystemLayer,
            makeNodeGitLayer(),
            w.github.layer,
            w.shell.layer,
            makeFakeTerminal(false).layer,
          ),
        ),
      ),
    ),
  );
}

/** Prepare, then run the fix; the run folder's name, the output lines and the outcome. */
async function start(w: World, ids: ReadonlyArray<string>) {
  const prepared = await prepare(w, ids);
  if (Result.isFailure(prepared)) throw new Error("refused", { cause: prepared.failure });
  const logs: string[] = [];
  const warnings: string[] = [];
  const output = {
    log: (line: string) => logs.push(line),
    warn: (line: string) => warnings.push(line),
    error: (line: string) => warnings.push(line),
  };
  const done = await Effect.runPromise(
    provideRunLayers(
      doRun(prepared.success, {
        home: w.run.home,
        output,
        reviewInstructions: reviewInstructions("# phax review\n"),
        phaxVersion: "0.0.0-test",
        verbose: false,
        telemetryFor: () => NoopSystemTelemetryLayer,
        onNamed: () => Effect.void,
      }),
      prepared.success.loaded.config,
      NoopSystemTelemetryLayer,
      prepared.success.clearance.cleared.providerConfig,
      {},
      { backendLayer: w.backend.layer, githubLayer: w.github.layer, shellLayer: w.shell.layer },
      () => {},
    ),
  );
  if (Result.isFailure(done.outcome)) {
    throw new Error(`the fix run ended in an error: ${done.outcome.failure.message}`, {
      cause: done.outcome.failure,
    });
  }
  return { named: done.named, logs, warnings };
}

const JsonObject = Schema.Record(Schema.String, Schema.Unknown);
const readJson = (path: string) =>
  Schema.decodeUnknownSync(JsonObject)(JSON.parse(readFileSync(path, "utf8")));

/** The fix run's run-status.json, decoded as the current shape. */
function runStatusOf(folder: string) {
  const path = join(folder, "run-status.json");
  const read = readRunStatusFile(path, readJson(path));
  if (Result.isFailure(read) || read.success.kind !== "current") {
    throw new Error("run-status.json does not read as the current shape");
  }
  return read.success.status;
}

function planOf(folder: string) {
  const path = join(folder, "phax-plan.json");
  const read = readPhaxPlanFile(path, readJson(path));
  if (Result.isFailure(read) || read.success.shape !== "current") {
    throw new Error("phax-plan.json does not read as the current shape");
  }
  return read.success.plan;
}

/** The trailers of `commit`, in order, as `git interpret-trailers --parse` reads them. */
function trailersOf(w: World, commit: string): ReadonlyArray<readonly [string, string]> {
  const message = w.run.git("log", "-1", "--format=%B", commit);
  return boundedOutput("git", ["interpret-trailers", "--parse", "--no-divider"], {
    boundMs: GIT_BOUND_MS,
    cwd: w.run.repoDir,
    input: message,
  })
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => {
      const at = line.indexOf(":");
      return [line.slice(0, at), line.slice(at + 1).trim()] as const;
    });
}

describe("a fix run's refusals", { timeout: 60_000 }, () => {
  it.each([
    {
      name: "a run not in review",
      setup: (w: World) => w.run.patchRunStatus({ state: "failed" }),
      ids: ["F2"],
      says: ["run acme.gate-retry is `failed`", "review_open"],
    },
    {
      name: "a fix run still in review, whose landing has not ended",
      setup: (w: World) => {
        const tip = w.run.finalTip();
        const root = { qualifiedName: "acme.export", shortName: "export", runId: "export-1" };
        w.run.patchRunStatus({
          fix: {
            reviewed: root,
            root,
            findings: ["F1"],
            startTip: tip,
            onto: tip,
            gates: [],
            landing: { status: "waiting" },
          },
        });
      },
      ids: ["F2"],
      says: ["run acme.gate-retry is a fix run whose landing on acme.export has not ended"],
    },
    {
      name: "an unknown id",
      ids: ["F2", "F9"],
      says: ["has no finding F9", "phax finding list"],
    },
    {
      name: "a compliance id",
      ids: ["C1"],
      says: ["C1 is a compliance finding", "`phax finding fix`"],
    },
    {
      name: "a finding at an acceptance test",
      ids: ["F2", "F3"],
      says: ["F3 is about tests/e2e/gate.test.ts", "goes back to the spec"],
    },
    {
      name: "a merged pull request",
      options: { pullRequest: PULL_REQUEST },
      setup: (w: World) => w.github.impl.setPullRequestState("merged"),
      ids: ["F2"],
      says: [`the pull request ${PULL_REQUEST} of acme.gate-retry is merged`],
    },
    {
      name: "a closed pull request",
      options: { pullRequest: PULL_REQUEST },
      setup: (w: World) => w.github.impl.setPullRequestState("closed"),
      ids: ["F2"],
      says: [`the pull request ${PULL_REQUEST} of acme.gate-retry is closed`],
    },
    // F7 of fix-runs-that-land: the landing would have no record to write each fate to.
    {
      name: "a project with no records",
      options: { records: "off" },
      ids: ["F2"],
      says: ["records are off for this project", "add a `records` key to `phax.json`"],
    },
    {
      name: "a project whose records clone is missing",
      options: { records: "missing-clone" },
      ids: ["F2"],
      says: ["the records clone", "is missing", "phax records sync"],
    },
    {
      name: "a run that recorded no gate profile, when the call names none",
      options: { gateProfile: null },
      ids: ["F2"],
      says: ["recorded no gate profile", "--gate"],
    },
  ] satisfies ReadonlyArray<{
    name: string;
    options?: ReviewedRunOptions;
    setup?: (w: World) => void;
    ids: ReadonlyArray<string>;
    says: ReadonlyArray<string>;
  }>)("refuses $name with exit 11 and leaves nothing behind", async (row) => {
    const w = await world(row.options);
    row.setup?.(w);
    const before = w.run.created();

    const prepared = await prepare(w, row.ids);

    expect(Result.isFailure(prepared)).toBe(true);
    if (Result.isSuccess(prepared)) return;
    const refusal = prepared.failure;
    expect(refusal).toBeInstanceOf(DoTaskRefusedError);
    if (!(refusal instanceof DoTaskRefusedError)) return;
    expect(refusal.code).toBe(11);
    const text = refusal.lines.join("\n");
    expect(text.startsWith("phax do refused: ")).toBe(true);
    for (const part of row.says) expect(text).toContain(part);
    expect(w.run.created()).toEqual(before);
    expect(w.backend.impl.runIdx).toBe(0);
  });
});

describe("a fix run's start", { timeout: 120_000 }, () => {
  it("warns when the pull request's state cannot be read, and starts", async () => {
    const w = await world({ pullRequest: PULL_REQUEST });
    w.github.impl.failNextPullRequestState("gh: offline");

    const { named, warnings } = await start(w, ["F2"]);

    expect(warnings).toContain(
      `could not read the state of pull request ${PULL_REQUEST} of acme.gate-retry: gh: offline; going on`,
    );
    expect(w.run.created().runFolders).toContain(named.qualifiedName);
  });

  it("branches from the final tip, carries the findings, writes the fate key, reviews from the start tip and opens no pull request", async () => {
    const w = await world({ pullRequest: PULL_REQUEST });
    const startTip = w.run.finalTip();
    // Whatever is checked out: main is behind the final branch.
    expect(w.run.mainHead()).not.toBe(startTip);

    const { named, logs, warnings } = await start(w, ["F2", "F5"]);

    expect(named.qualifiedName).toBe("acme.fix-gate-retry-f2-f5");
    expect(logs.slice(0, 2)).toEqual([
      "Run: acme.fix-gate-retry-f2-f5",
      `fixes F2, F5 of acme.gate-retry · lands on phax/gate-retry--phase-01 · updates ${PULL_REQUEST} · opens no pull request`,
    ]);
    expect(warnings.filter((line) => line.includes("could not read"))).toEqual([]);

    // do-request.json and run-status.json hold the fix.
    const request = Schema.decodeUnknownSync(DoRequestFileSchema)(
      readJson(join(named.runFolder, "do-request.json")),
      { onExcessProperty: "error" },
    );
    expect(request.input).toBe("fixes");
    expect(request.fixes).toEqual({
      run: "acme.gate-retry",
      runId: w.run.runId,
      findings: ["F2", "F5"],
      startTip,
    });
    expect(request.testFirst).toBeNull();
    // The fix then lands, which tests/integration/fixRunLanding.test.ts checks: here, only what it
    // started with.
    const status = runStatusOf(named.runFolder);
    const reviewed = {
      qualifiedName: "acme.gate-retry",
      shortName: "gate-retry",
      runId: w.run.runId,
    };
    expect(status.fix).toMatchObject({
      reviewed,
      root: reviewed,
      findings: ["F2", "F5"],
      startTip,
      onto: startTip,
    });

    // The branch starts at the start tip: the run branch is it, and the phase commit's first
    // parent is it.
    expect(w.run.git("rev-parse", "refs/heads/phax/fix-gate-retry-f2-f5").trim()).toBe(startTip);
    const phaseStatus = readJson(join(named.runFolder, "phase-01", "status.json"));
    const commit = String(phaseStatus["commitHash"]);
    expect(phaseStatus["base"]).toBe(startTip);
    expect(w.run.git("rev-parse", `${commit}^1`).trim()).toBe(startTip);
    expect(w.run.git("merge-base", startTip, commit).trim()).toBe(startTip);

    // The defaults: the reviewed run's gate profile, the findings' files and the fix subject.
    const plan = planOf(named.runFolder);
    expect(plan.run.gateProfile).toBe("docs");
    const [phase] = plan.phases;
    expect(phase?.plannedFilesToEdit).toEqual([RETRY_FILE, LOOP_FILE]);
    expect(phase?.plannedFilesToCreate).toEqual([]);
    expect(phase?.commit.subject).toBe("fix(review): F2, F5 of gate-retry");

    // The phase prompt carries each finding as the review recorded it.
    const prompt = w.prompts.phase ?? "";
    for (const finding of FINDINGS.filter((f) => f.id !== "F3")) {
      expect(prompt).toContain(`id: ${finding.id}`);
      expect(prompt).toContain(`location: ${finding.file}:${finding.line}`);
      expect(prompt).toContain(`severity: ${finding.severity}`);
      expect(prompt).toContain(`message: ${finding.message}`);
      expect(prompt).toContain(`escape: ${finding.escape}`);
      expect(prompt).toContain(`criterion: ${finding.criterion ?? "none"}`);
      expect(prompt).toContain(`suggestion: ${finding.suggestion}`);
    }

    // The phase commit's trailers: the root's short name, the fix run's id, then the fate key.
    const trailers = trailersOf(w, commit);
    const runId = status.runId;
    expect(trailers.find(([key]) => key === "Run-Id")).toEqual(["Run-Id", runId]);
    expect(trailers.find(([key]) => key === "Short-Name")).toEqual(["Short-Name", "gate-retry"]);
    expect(trailers.slice(-4)).toEqual([
      ["Run-Kind", "do"],
      ["Finding-Run", w.run.runId],
      ["Finding", "F2"],
      ["Finding", "F5"],
    ]);

    // The code review compares from the start tip, and its diff holds only the fix.
    expect(w.prompts.codeReview).toContain(`started from \`${startTip}\``);
    expect(
      w.run
        .git("diff", "--name-only", startTip, commit)
        .split("\n")
        .filter((line) => line !== ""),
    ).toEqual([LOOP_FILE, RETRY_FILE].toSorted());

    // No pull request of its own, and its own branch never pushed, though publish.auto is on.
    expect(w.github.impl.calls.filter((call) => call.method === "createPullRequest")).toEqual([]);
    expect(w.run.git("ls-remote", "--heads", "origin")).not.toContain("phax/fix-gate-retry");
  });
});
