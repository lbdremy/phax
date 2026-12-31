// A fix run lands on the run it reviewed (spec finding-fix-runs §5.10–§5.24): `prepareDoTask` with
// `fixes`, then `doRun`, in-process over the reviewed run of tests/fixtures/fixRun/reviewedRun.ts,
// under the fake backend, GitHub and shell over real git with a bare origin, provided as the do
// command provides its layers. Every outcome is read where it shows: the reviewed run's final
// branch and worktree, the fates on the records branch, origin, and the fake GitHub's calls. No
// fix run ever opens a pull request.
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Layer, Result } from "effect";
import * as Schema from "effect/Schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { doRun } from "../../src/app/doRun.js";
import { listRunFindings } from "../../src/app/findingList.js";
import { prepareDoTask } from "../../src/app/prepareDoTask.js";
import { provideRunLayers } from "../../src/cli/commands/runLayers.js";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { makeFakeTerminal } from "../../src/infra/fakes/terminal.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { makeNodeGitLayer } from "../../src/infra/git.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import type { CodeReviewFinding } from "../../src/schemas/codeReview.js";
import { readRunStatusFile } from "../../src/schemas/persisted.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { boundedOutput, GIT_BOUND_MS } from "../helpers/boundedSpawn.js";
import { reviewInstructions } from "../helpers/doctrineRecord.js";
import {
  buildReviewedRun,
  RETRY_FILE,
  type ReviewedRun,
  type ReviewedRunOptions,
} from "../fixtures/fixRun/reviewedRun.js";

// A temporary home for the modules that compute their ~/.phax paths.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

const PULL_REQUEST = "https://github.com/acme/app/pull/42";
const FIX_RUN = "fix-gate-retry-f2";
const FIX_BRANCH = `phax/${FIX_RUN}--phase-01`;

let run: ReviewedRun | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  run?.dispose();
  run = undefined;
});

/** The fix's own code review answers these findings. */
const reviewAnswer = (findings: ReadonlyArray<CodeReviewFinding>): string =>
  JSON.stringify({
    $schema: schemaUrl("code-review-answer", CURRENT_STAMPS["code-review-answer"]),
    findings,
  });

const finding = (severity: CodeReviewFinding["severity"]): CodeReviewFinding => ({
  severity,
  file: RETRY_FILE,
  line: 2,
  message: severity === "bug" ? "The retry count now overflows" : "The comment says too little",
  lens: "core",
  escape: "omission",
  criterion: null,
  suggestion: "Look again.",
});

interface WorldOptions extends ReviewedRunOptions {
  /** The fix's own code review's findings: none by default. */
  readonly review?: ReadonlyArray<CodeReviewFinding>;
  /** Run during the fix's phase turn, once its change is written: what moves meanwhile. */
  readonly meanwhile?: (w: World) => void;
}

interface World {
  readonly run: ReviewedRun;
  readonly backend: ReturnType<typeof makeFakeBackend>;
  readonly github: ReturnType<typeof makeFakeGitHub>;
  readonly shell: ReturnType<typeof makeFakeShell>;
  /** Whether a code review session ran. */
  readonly sessions: { codeReview: number };
}

async function world(options: WorldOptions = {}): Promise<World> {
  run = await buildReviewedRun(options);
  const backend = makeFakeBackend();
  const github = makeFakeGitHub();
  const shell = makeFakeShell();
  const answer = reviewAnswer(options.review ?? []);
  for (let i = 0; i < 6; i++) {
    backend.impl.addRunResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId(`session-run-${i}`)),
      outputPath: "",
      finalText: answer,
    });
  }
  for (let i = 0; i < 12; i++) {
    backend.impl.addResumeResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId(`session-resume-${i}`)),
      outputPath: "",
      finalText: "",
    });
  }
  backend.impl.setAutoHandoffContent("The finding was fixed.");
  const w: World = { run, backend, github, shell, sessions: { codeReview: 0 } };
  backend.impl.setOnRunAgent((_prompt, turn) => {
    if ((turn.outputJsonlPath ?? "").endsWith("code-review.session.jsonl")) {
      w.sessions.codeReview += 1;
      return;
    }
    if (turn.phaseFolderPath === undefined) return;
    // The fix: one line appended to the file F2 is about.
    boundedOutput("sh", ["-c", `printf '// fixed\\n' >> "$1"`, "sh", join(turn.cwd, RETRY_FILE)], {
      boundMs: GIT_BOUND_MS,
      cwd: turn.cwd,
    });
    options.meanwhile?.(w);
  });
  return w;
}

/** `git <args>` in the reviewed run's final worktree: its stdout. */
const inRoot = (w: World, ...args: ReadonlyArray<string>): string =>
  boundedOutput("git", [...args], { boundMs: GIT_BOUND_MS, cwd: w.run.worktree });

/** Commits `line` appended to `path` on the reviewed run's final branch, in its worktree. */
function commitOnRoot(w: World, path: string, line: string): string {
  const abs = join(w.run.worktree, path);
  writeFileSync(abs, `${readFileSync(abs, "utf8")}${line}\n`);
  inRoot(w, "commit", "-q", "-am", `chore: ${line}`);
  return w.run.finalTip();
}

/** Prepares and runs the fix of `ids`: the run, the landing, and what was said. */
async function fix(w: World, ids: ReadonlyArray<string>, flags: { finish?: string } = {}) {
  vi.spyOn(process, "cwd").mockReturnValue(w.run.repoDir);
  const prepared = await Effect.runPromise(
    Effect.result(
      prepareDoTask({
        task: undefined,
        intent: undefined,
        fixes: { ref: w.run.shortName, ids },
        flags: { by: "operator", ...flags },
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
  if (Result.isFailure(prepared)) throw new Error("refused", { cause: prepared.failure });
  const warnings: string[] = [];
  const output = {
    log: () => {},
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
  if (done.landing === null) throw new Error("the fix run reached review but did not land");
  return { named: done.named, landing: done.landing, warnings };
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

/** Each code-review finding of `ref` with its fate and the commit its latest fix names. */
async function fatesOf(w: World, ref: string) {
  const listed = await Effect.runPromise(
    listRunFindings({ ref, config: w.run.loaded().config, home: w.run.home }).pipe(
      Effect.provide(Layer.mergeAll(NodeFileSystemLayer, makeNodeGitLayer())),
    ),
  );
  return Object.fromEntries(
    listed.document.findings.map((each) => {
      const latest = each.history.at(-1);
      return [
        each.id,
        { fate: each.fate, commit: latest?.fate === "fixed" ? latest.commit : null },
      ];
    }),
  );
}

/** The fix run's final branch tip. */
const fixTip = (w: World): string => w.run.git("rev-parse", `refs/heads/${FIX_BRANCH}`).trim();

/** The heads origin holds, by name. */
const originHeads = (w: World): ReadonlyArray<string> =>
  w.run
    .git("ls-remote", "--heads", "origin")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.split("\t")[1] ?? "");

const callsOf = (w: World, method: string) =>
  w.github.impl.calls.filter((call) => call.method === method);

/** What every landing leaves alone: no fix run opens a pull request. */
function expectNoPullRequestOpened(w: World): void {
  expect(callsOf(w, "createPullRequest")).toEqual([]);
}

describe("a fix run that lands", { timeout: 120_000 }, () => {
  it("fast-forwards the final branch and worktree, records F2 fixed, pushes once, comments once and completes", async () => {
    const w = await world({ pullRequest: PULL_REQUEST });
    const before = w.run.finalTip();

    const { named, landing } = await fix(w, ["F2"]);

    expect(landing.kind).toBe("landed");
    if (landing.kind !== "landed") return;
    const tip = fixTip(w);
    // A fast-forward: the final branch is the fix branch's tip, one commit past where it was.
    expect(w.run.finalTip()).toBe(tip);
    expect(w.run.git("rev-parse", `${tip}^1`).trim()).toBe(before);
    expect(landing).toMatchObject({ commits: 1, commit: tip, from: before, to: tip });
    // The worktree follows its branch, clean.
    expect(inRoot(w, "rev-parse", "HEAD").trim()).toBe(tip);
    expect(inRoot(w, "status", "--porcelain")).toBe("");
    expect(readFileSync(join(w.run.worktree, RETRY_FILE), "utf8")).toContain("// fixed");

    expect((await fatesOf(w, w.run.shortName))["F2"]).toEqual({ fate: "fixed", commit: tip });
    expect((await fatesOf(w, w.run.shortName))["F5"]?.fate).toBe("open");

    // Pushed once, plainly: origin holds the final branch at the fix.
    expect(originHeads(w)).toContain(`refs/heads/${w.run.finalBranch}`);
    expect(w.run.git("rev-parse", `refs/remotes/origin/${w.run.finalBranch}`).trim()).toBe(tip);
    expect(landing.pushed).toMatchObject({ remote: "origin", branch: w.run.finalBranch });
    const comments = callsOf(w, "commentOnPullRequest");
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({ pullRequest: PULL_REQUEST });
    const body = comments[0]?.method === "commentOnPullRequest" ? comments[0].body : "";
    expect(body).toContain("F2 fixed");
    expect(body).toContain(`No test failed first: fixed in one phase by ${FIX_RUN}`);
    expect(body).toContain("Its own review left no finding open");
    expectNoPullRequestOpened(w);

    const status = runStatusOf(named.runFolder);
    expect(status.state).toBe("completed");
    expect(status.fix?.landing).toEqual({
      status: "landed",
      from: before,
      to: tip,
      commit: tip,
      posted: ["F2"],
      unposted: [],
    });
  });

  it("lands with a concern in the fix's own review, and its comment says one finding is left open", async () => {
    const w = await world({ pullRequest: PULL_REQUEST, review: [finding("concern")] });

    const { landing } = await fix(w, ["F2"]);

    expect(landing.kind).toBe("landed");
    expect((await fatesOf(w, w.run.shortName))["F2"]?.fate).toBe("fixed");
    const [comment] = callsOf(w, "commentOnPullRequest");
    const body = comment?.method === "commentOnPullRequest" ? comment.body : "";
    expect(body).toContain(
      `Its own review left 1 finding open: see \`phax finding list ${FIX_RUN}\``,
    );
    expectNoPullRequestOpened(w);
  });

  it("lands with no review session when the code review is off", async () => {
    const w = await world({ pullRequest: PULL_REQUEST, codeReview: false });

    const { landing } = await fix(w, ["F2"]);

    expect(w.sessions.codeReview).toBe(0);
    expect(landing.kind).toBe("landed");
    expect(w.run.finalTip()).toBe(fixTip(w));
    const [comment] = callsOf(w, "commentOnPullRequest");
    const body = comment?.method === "commentOnPullRequest" ? comment.body : "";
    expect(body).toContain("No code review ran on the fix");
  });

  it("lands and records under `publish: none`, and pushes and comments nothing", async () => {
    const w = await world({
      pullRequest: PULL_REQUEST,
      finishes: { light: { publish: "none" } },
    });

    const { landing } = await fix(w, ["F2"], { finish: "light" });

    expect(landing).toMatchObject({ kind: "landed", publication: "none", pushed: null });
    expect(w.run.finalTip()).toBe(fixTip(w));
    expect((await fatesOf(w, w.run.shortName))["F2"]?.fate).toBe("fixed");
    expect(originHeads(w)).toEqual(["refs/heads/main"]);
    expect(callsOf(w, "commentOnPullRequest")).toEqual([]);
    expectNoPullRequestOpened(w);
  });

  // F5 of fix-runs-that-land
  it.each(["push", "pull-request"] as const)(
    "pushes the final branch of a run with no pull request under `publish: %s`",
    async (publish) => {
      const w = await world({ finishes: { given: { publish } } });

      const { landing } = await fix(w, ["F2"], { finish: "given" });

      expect(landing).toMatchObject({
        kind: "landed",
        pushed: { remote: "origin", branch: w.run.finalBranch },
        failure: null,
      });
      expect(w.run.git("ls-remote", "origin", `refs/heads/${w.run.finalBranch}`)).toContain(
        w.run.finalTip(),
      );
      expect(callsOf(w, "commentOnPullRequest")).toEqual([]);
      expectNoPullRequestOpened(w);
    },
  );

  it("says how to push when the push of a run with no pull request is refused", async () => {
    const w = await world();
    const hook = join(w.run.originDir, "hooks", "pre-receive");
    writeFileSync(hook, "#!/bin/sh\necho 'refused by the test' >&2\nexit 1\n");
    chmodSync(hook, 0o755);

    const { named, landing } = await fix(w, ["F2"]);

    expect(landing).toMatchObject({
      kind: "landed",
      pushed: null,
      failure: { _tag: "FixBranchNotPushedError", branch: w.run.finalBranch, remote: "origin" },
    });
    expect(w.run.finalTip()).toBe(fixTip(w));
    expect(runStatusOf(named.runFolder).state).toBe("completed");
  });

  it("lands and records on a run with no pull request, and comments nothing", async () => {
    const w = await world();

    const { named, landing } = await fix(w, ["F2"]);

    expect(landing).toMatchObject({ kind: "landed", pullRequest: null, posted: [] });
    expect(w.run.finalTip()).toBe(fixTip(w));
    expect((await fatesOf(w, w.run.shortName))["F2"]?.fate).toBe("fixed");
    expect(callsOf(w, "commentOnPullRequest")).toEqual([]);
    expectNoPullRequestOpened(w);
    expect(runStatusOf(named.runFolder).state).toBe("completed");
  });

  it("keeps the landing and the fate when the push is refused, and names the finding post retry", async () => {
    const w = await world({ pullRequest: PULL_REQUEST });
    const hook = join(w.run.originDir, "hooks", "pre-receive");
    writeFileSync(hook, "#!/bin/sh\necho 'refused by the test' >&2\nexit 1\n");
    chmodSync(hook, 0o755);

    const { named, landing } = await fix(w, ["F2"]);

    expect(landing.kind).toBe("landed");
    if (landing.kind !== "landed") return;
    expect(w.run.finalTip()).toBe(fixTip(w));
    expect((await fatesOf(w, w.run.shortName))["F2"]).toEqual({
      fate: "fixed",
      commit: fixTip(w),
    });
    expect(landing.failure).not.toBeNull();
    expect(landing.failure).toMatchObject({ unposted: ["F2"] });
    expect(landing.failure?.message).toContain("Retry with: phax finding post gate-retry F2");
    expect(callsOf(w, "commentOnPullRequest")).toEqual([]);
    // The fix run completes all the same: what is missing is `phax finding post`'s.
    const status = runStatusOf(named.runFolder);
    expect(status.state).toBe("completed");
    expect(status.fix?.landing).toMatchObject({ status: "landed", posted: [], unposted: ["F2"] });
  });

  it("rebases onto a tip that moved, gates the rebased tree again and lands after the other commit", async () => {
    let other = "";
    const w = await world({
      pullRequest: PULL_REQUEST,
      meanwhile: (each) => {
        other = commitOnRoot(each, "README.md", "Another fix landed meanwhile.");
      },
    });

    const { named, landing } = await fix(w, ["F2"]);

    expect(landing.kind).toBe("landed");
    const tip = fixTip(w);
    expect(w.run.finalTip()).toBe(tip);
    // The fix sits on the other commit.
    expect(w.run.git("rev-parse", `${tip}^1`).trim()).toBe(other);
    expect(
      w.run.git("log", "--first-parent", "--format=%s", "-2", w.run.finalBranch).split("\n")[1],
    ).toBe("chore: Another fix landed meanwhile.");
    expect((await fatesOf(w, w.run.shortName))["F2"]).toEqual({ fate: "fixed", commit: tip });

    // Two gates: the tree that reached review, and the rebased one, with its own log.
    const status = runStatusOf(named.runFolder);
    expect(status.fix?.onto).toBe(other);
    expect(status.fix?.gates.map(({ outcome }) => outcome)).toEqual(["green", "green"]);
    expect(status.fix?.gates[1]?.log).toBe("landing/gate-attempt-01.log");
    expect(existsSync(join(named.runFolder, "landing", "gate-attempt-01.log"))).toBe(true);
    expect(status.fix?.gates[1]?.tree).toBe(w.run.git("rev-parse", `${tip}^{tree}`).trim());
  });
});

describe("a fix run whose landing is held or stopped", { timeout: 120_000 }, () => {
  it("holds on a bug in the fix's own review: nothing lands and F2 stays open", async () => {
    const w = await world({ pullRequest: PULL_REQUEST, review: [finding("bug")] });
    const before = w.run.finalTip();

    const { named, landing } = await fix(w, ["F2"]);

    expect(landing).toMatchObject({
      kind: "held",
      hold: { cause: "bug", findings: ["F1"] },
      bugs: [{ id: "F1", file: RETRY_FILE, line: 2, message: "The retry count now overflows" }],
    });
    expect(w.run.finalTip()).toBe(before);
    expect((await fatesOf(w, w.run.shortName))["F2"]?.fate).toBe("open");
    expect(callsOf(w, "commentOnPullRequest")).toEqual([]);
    expect(originHeads(w)).toEqual(["refs/heads/main"]);
    const status = runStatusOf(named.runFolder);
    expect(status.state).toBe("review_open");
    expect(status.fix?.landing).toEqual({ status: "held", cause: "bug", findings: ["F1"] });
  });

  // F11 of fix-runs-that-land: the reviewed run plans the finding's file too.
  it("warns about another open fix run of the same file, never about the run it lands on", async () => {
    const w = await world({ pullRequest: PULL_REQUEST, review: [finding("bug")] });
    const overlaps = (warnings: ReadonlyArray<string>) =>
      warnings.filter((line) => line.includes("also plan"));

    const first = await fix(w, ["F2"]);
    expect(overlaps(first.warnings)).toEqual([]);

    const second = await fix(w, ["F2"]);
    expect(overlaps(second.warnings)).toHaveLength(1);
    expect(overlaps(second.warnings)[0]).toContain(`acme.${FIX_RUN} also plan`);
  });

  it("stops on an uncommitted change in the final worktree, naming its path and leaving it as it was", async () => {
    const w = await world({ pullRequest: PULL_REQUEST });
    const path = join(w.run.worktree, RETRY_FILE);
    const dirty = `${readFileSync(path, "utf8")}// a change of the operator's\n`;
    writeFileSync(path, dirty);
    const before = w.run.finalTip();

    const { named, landing } = await fix(w, ["F2"]);

    expect(landing).toMatchObject({
      kind: "stopped",
      stop: { status: "stopped", reason: "dirty", paths: [RETRY_FILE] },
      fixBranch: FIX_BRANCH,
    });
    expect(readFileSync(path, "utf8")).toBe(dirty);
    expect(w.run.finalTip()).toBe(before);
    expect(inRoot(w, "rev-parse", "HEAD").trim()).toBe(before);
    expect((await fatesOf(w, w.run.shortName))["F2"]?.fate).toBe("open");
    expect(callsOf(w, "commentOnPullRequest")).toEqual([]);
    expect(runStatusOf(named.runFolder).state).toBe("review_open");
  });

  // F3 of fix-runs-that-land: an operator works in the final worktree.
  it.each([
    ["on no branch, at the final tip", ["checkout", "-q", "--detach"], null],
    ["on no branch, at another commit", ["checkout", "-q", "--detach", "HEAD^"], null],
    ["on another branch", ["checkout", "-q", "-b", "elsewhere"], "elsewhere"],
  ] as const)(
    "stops when the final worktree is %s: nothing moves, is recorded or is posted",
    async (_label, args, checkedOut) => {
      const w = await world({
        pullRequest: PULL_REQUEST,
        meanwhile: (each) => void inRoot(each, ...args),
      });
      const before = w.run.finalTip();

      const { named, landing } = await fix(w, ["F2"]);

      expect(landing).toMatchObject({
        kind: "stopped",
        stop: { reason: "off-branch", branch: w.run.finalBranch, checkedOut },
      });
      expect(w.run.finalTip()).toBe(before);
      expect((await fatesOf(w, w.run.shortName))["F2"]?.fate).toBe("open");
      expect(callsOf(w, "commentOnPullRequest")).toEqual([]);
      expect(originHeads(w)).toEqual(["refs/heads/main"]);
      expect(runStatusOf(named.runFolder).state).toBe("review_open");
    },
  );

  it("stops when the pull request was merged since the start: nothing lands", async () => {
    const w = await world({
      pullRequest: PULL_REQUEST,
      meanwhile: (each) => each.github.impl.setPullRequestState("merged"),
    });
    const before = w.run.finalTip();

    const { named, landing } = await fix(w, ["F2"]);

    expect(landing).toMatchObject({
      kind: "stopped",
      stop: { reason: "pull-request", url: PULL_REQUEST, state: "merged" },
    });
    expect(w.run.finalTip()).toBe(before);
    expect((await fatesOf(w, w.run.shortName))["F2"]?.fate).toBe("open");
    expect(callsOf(w, "commentOnPullRequest")).toEqual([]);
    expect(originHeads(w)).toEqual(["refs/heads/main"]);
    expect(runStatusOf(named.runFolder).state).toBe("review_open");
    expectNoPullRequestOpened(w);
  });

  it("stops on a rebase that conflicts, naming the new tip, with the fix branch unchanged", async () => {
    let moved = "";
    const w = await world({
      pullRequest: PULL_REQUEST,
      meanwhile: (each) => {
        moved = commitOnRoot(each, RETRY_FILE, "// fixed otherwise");
      },
    });

    const { named, landing } = await fix(w, ["F2"]);
    const fixed = fixTip(w);

    expect(landing).toMatchObject({
      kind: "stopped",
      stop: { reason: "conflict", tip: moved, paths: [RETRY_FILE] },
      fixBranch: FIX_BRANCH,
    });
    expect(w.run.finalTip()).toBe(moved);
    // The fix keeps its commit, on the start tip, in a worktree with no rebase going on.
    const status = runStatusOf(named.runFolder);
    expect(status.fix?.onto).toBe(status.fix?.startTip);
    expect(w.run.git("rev-parse", `${fixed}^1`).trim()).toBe(status.fix?.startTip);
    expect((await fatesOf(w, w.run.shortName))["F2"]?.fate).toBe("open");
    expect(status.state).toBe("review_open");
    expect(callsOf(w, "commentOnPullRequest")).toEqual([]);
  });
});
