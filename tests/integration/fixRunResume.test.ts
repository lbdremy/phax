// `phax resume <fix run> --yes` on a fix run in review whose landing was held, stopped or cut short
// retries only the landing (spec finding-fix-runs §5.12, §5.16–§5.19, §5.21): no agent phase, no
// handoff and no review session, and held at most once on the fix's own review. Each fix run is started
// below the command (tests/fixtures/fixRun/reviewedRun.ts) and resumed through the real `phax
// resume`, under the fake backend, GitHub and shell over real git with a bare origin. A landing cut
// short is played by a GitHub that crashes phax at a comment, and by the run-status a crash leaves:
// from each recorded status, the fates and comments are those of one landing, never two.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Layer, Result } from "effect";
import * as Schema from "effect/Schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listRunFindings } from "../../src/app/findingList.js";
import { runner } from "../../src/cli/commandLibrary/commander/index.js";
import { memoryIo } from "../../src/cli/commandLibrary/contract/conformance/memoryIo.js";
import { defineProgram } from "../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../src/cli/definitions/program.js";
import { makeResumeCommand } from "../../src/cli/definitions/resume.js";
import { FakeGitHubImpl, makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { makeNodeGitLayer } from "../../src/infra/git.js";
import { GitHub } from "../../src/ports/github.js";
import type { CodeReviewFinding } from "../../src/schemas/codeReview.js";
import { readRunStatusFile } from "../../src/schemas/persisted.js";
import { boundedOutput, boundedSpawn, GIT_BOUND_MS } from "../helpers/boundedSpawn.js";
import {
  buildReviewedRun,
  type FixFakes,
  fixFakes,
  LOOP_FILE,
  RETRY_FILE,
  type ReviewedRun,
  startFix,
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

/** A bug the fix's own code review reports: it holds the fix's first landing. */
const BUG: CodeReviewFinding = {
  severity: "bug",
  file: RETRY_FILE,
  line: 2,
  message: "The retry count now overflows",
  lens: "core",
  escape: "omission",
  criterion: null,
  suggestion: "Look again.",
};

/** A fake GitHub that crashes phax at its next comment: before the comment reaches GitHub, or
 *  once it has. */
class CrashingGitHub extends FakeGitHubImpl {
  crash: "before" | "after" | null = null;

  override commentOnPullRequest(input: { pullRequest: string; body: string; repo: string }) {
    const crash = this.crash;
    this.crash = null;
    if (crash === "before") return Effect.die(new Error("phax crashed before the comment"));
    const posted = super.commentOnPullRequest(input);
    return crash === "after"
      ? Effect.flatMap(posted, () => Effect.die(new Error("phax crashed after the comment")))
      : posted;
  }
}

/** `phax <argv>` through the real resume command, with the fix run's fakes: its exit code and
 *  output. A crash (a defect) ends it with the code null. */
async function phax(w: ReviewedRun, fakes: FixFakes, argv: ReadonlyArray<string>) {
  const program = defineProgram({
    name: "phax",
    version: phaxProgram.version,
    messageFormat: phaxProgram.messageFormat,
    exits: phaxProgram.exits,
    refusalHint: "Run `phax --help` for usage.",
    ...(phaxProgram.env === undefined ? {} : { env: phaxProgram.env }),
    ...(phaxProgram.preflight === undefined ? {} : { preflight: phaxProgram.preflight }),
    ...(phaxProgram.renderNext === undefined ? {} : { renderNext: phaxProgram.renderNext }),
    commands: [
      makeResumeCommand({
        backendLayer: fakes.backend.layer,
        githubLayer: fakes.github.layer,
        shellLayer: fakes.shell.layer,
      }),
    ],
  });
  const memory = memoryIo({ argv, stdin: "", stdinIsTerminal: false });
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(w.repoDir);
  try {
    const code = await Effect.runPromise(runner.run(program, memory.io)).catch(() => null);
    return { code, stdout: memory.out(), stderr: memory.err() };
  } finally {
    cwd.mockRestore();
  }
}

/** Every call the fake backend answered: phase turns, handoff and fix turns, reviews. */
const backendCalls = (fakes: FixFakes): number =>
  fakes.backend.impl.runCalls.length +
  fakes.backend.impl.resumeCalls.length +
  fakes.backend.impl.completeCalls.length;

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

/** Rewrites the fix run's `fix.landing` as a crash would have left it. */
function setLanding(folder: string, landing: Record<string, unknown>): void {
  const path = join(folder, "run-status.json");
  const status = readJson(path);
  const fix = Schema.decodeUnknownSync(JsonObject)(status["fix"]);
  writeFileSync(path, `${JSON.stringify({ ...status, fix: { ...fix, landing } }, null, 2)}\n`);
}

/** Each code-review finding of the reviewed run: its fate and how many `fixed` fates it has. */
async function fatesOf(w: ReviewedRun) {
  const listed = await Effect.runPromise(
    listRunFindings({ ref: w.shortName, config: w.loaded().config, home: w.home }).pipe(
      Effect.provide(Layer.mergeAll(NodeFileSystemLayer, makeNodeGitLayer())),
    ),
  );
  return Object.fromEntries(
    listed.document.findings.map((each) => [
      each.id,
      {
        fate: each.fate,
        fixed: each.history.filter((entry) => entry.fate === "fixed").length,
      },
    ]),
  );
}

/** How many comments on the pull request name `id` fixed. */
const commentsOn = (fakes: FixFakes, id: string): number =>
  fakes.github.impl.calls.filter(
    (call) => call.method === "commentOnPullRequest" && call.body.includes(`${id} fixed`),
  ).length;

/** `git <args>` in `cwd`: its stdout. */
const gitIn = (cwd: string, ...args: ReadonlyArray<string>): string =>
  boundedOutput("git", [...args], { boundMs: GIT_BOUND_MS, cwd });

/** The fix run's final worktree and branch tip, as its phase status names them. */
function fixWorktreeOf(folder: string): string {
  const path = readJson(join(folder, "phase-01", "status.json"))["worktreePath"];
  if (typeof path !== "string") throw new Error("the fix run's phase names no worktree");
  return path;
}

/** Starts the fix of `ids` with a bug in its own review: its landing is held. */
async function heldFix(
  w: ReviewedRun,
  fakes: FixFakes,
  ids: ReadonlyArray<string>,
): Promise<{ readonly runFolder: string; readonly shortName: string; readonly tip: string }> {
  const started = await startFix(w, fakes, ids);
  expect(started.landing.kind).toBe("held");
  return { ...started, tip: gitIn(fixWorktreeOf(started.runFolder), "rev-parse", "HEAD").trim() };
}

describe("phax resume of a fix run whose landing was held or stopped", { timeout: 120_000 }, () => {
  it("lands a fix held on a bug as it is, with no agent phase, no review and no hold", async () => {
    run = await buildReviewedRun({ pullRequest: PULL_REQUEST });
    const w = run;
    const fakes = fixFakes({ review: [BUG] });
    const fix = await heldFix(w, fakes, ["F2"]);
    const before = w.finalTip();
    const calls = backendCalls(fakes);
    const sessions = fakes.sessions.codeReview;

    // Without --yes, nothing is resumed: the call is refused and nothing lands.
    const refused = await phax(w, fakes, ["resume", fix.shortName]);
    expect(refused.code).toBe(15);
    expect(w.finalTip()).toBe(before);

    const resumed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

    expect(resumed.code).toBe(0);
    expect(resumed.stdout).toContain(`✓ landed 1 commit on ${w.finalBranch} (fast-forward)`);
    expect(w.finalTip()).toBe(fix.tip);
    expect((await fatesOf(w))["F2"]).toEqual({ fate: "fixed", fixed: 1 });
    expect(commentsOn(fakes, "F2")).toBe(1);
    // No phase, no handoff, no review session: the backend was not called.
    expect(backendCalls(fakes)).toBe(calls);
    expect(fakes.sessions.codeReview).toBe(sessions);
    const status = runStatusOf(fix.runFolder);
    expect(status.state).toBe("completed");
    expect(status.fix?.landing).toMatchObject({ status: "landed", to: fix.tip, posted: ["F2"] });
  });

  it("lands once the uncommitted change is moved away, with no second gate when the tip did not move", async () => {
    run = await buildReviewedRun({ pullRequest: PULL_REQUEST });
    const w = run;
    const fakes = fixFakes();
    const path = join(w.worktree, RETRY_FILE);
    const original = readFileSync(path, "utf8");
    writeFileSync(path, `${original}// a change of the operator's\n`);
    const fix = await startFix(w, fakes, ["F2"]);
    expect(fix.landing).toMatchObject({ kind: "stopped", stop: { reason: "dirty" } });
    const calls = backendCalls(fakes);
    const gatesBefore = runStatusOf(fix.runFolder).fix?.gates;

    writeFileSync(path, original);
    const resumed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

    expect(resumed.code).toBe(0);
    const tip = gitIn(fixWorktreeOf(fix.runFolder), "rev-parse", "HEAD").trim();
    expect(w.finalTip()).toBe(tip);
    expect((await fatesOf(w))["F2"]).toEqual({ fate: "fixed", fixed: 1 });
    expect(backendCalls(fakes)).toBe(calls);
    // The tree that reached review stays the one green gate: none ran again.
    const status = runStatusOf(fix.runFolder);
    expect(gatesBefore).toHaveLength(1);
    expect(status.fix?.gates).toEqual(gatesBefore);
    expect(status.state).toBe("completed");
  });

  it("gates the tree a person rebased onto the new tip after a conflict, and lands it there", async () => {
    run = await buildReviewedRun({ pullRequest: PULL_REQUEST });
    const w = run;
    let moved = "";
    const fakes = fixFakes({
      edit: (cwd) => {
        const fixed = join(cwd, RETRY_FILE);
        writeFileSync(fixed, `${readFileSync(fixed, "utf8")}// fixed\n`);
        const root = join(w.worktree, RETRY_FILE);
        writeFileSync(root, `${readFileSync(root, "utf8")}// fixed otherwise\n`);
        gitIn(w.worktree, "commit", "-q", "-am", "chore: fixed otherwise");
        moved = w.finalTip();
      },
    });
    const fix = await startFix(w, fakes, ["F2"]);
    expect(fix.landing).toMatchObject({
      kind: "stopped",
      stop: { reason: "conflict", tip: moved },
    });
    const calls = backendCalls(fakes);

    // A person rebases the fix onto the new tip in its worktree, resolving the conflict.
    const fixWorktree = fixWorktreeOf(fix.runFolder);
    const rebase = boundedSpawn("git", ["rebase", moved], {
      boundMs: GIT_BOUND_MS,
      cwd: fixWorktree,
    });
    expect(rebase.status).not.toBe(0);
    writeFileSync(
      join(fixWorktree, RETRY_FILE),
      `${readFileSync(join(w.worktree, RETRY_FILE), "utf8")}// fixed\n`,
    );
    gitIn(fixWorktree, "add", RETRY_FILE);
    gitIn(fixWorktree, "-c", "core.editor=true", "rebase", "--continue");
    const resolved = gitIn(fixWorktree, "rev-parse", "HEAD").trim();

    const resumed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

    expect(resumed.code).toBe(0);
    expect(w.finalTip()).toBe(resolved);
    expect(
      w.git("log", "--first-parent", "--format=%H", "-2", w.finalBranch).trim().split("\n"),
    ).toEqual([resolved, moved]);
    // The resolved tree was gated before it landed: a second, green entry with its own log.
    const status = runStatusOf(fix.runFolder);
    const tree = w.git("rev-parse", `${resolved}^{tree}`).trim();
    expect(status.fix?.gates).toHaveLength(2);
    expect(status.fix?.gates[1]).toEqual({
      tree,
      outcome: "green",
      log: "landing/gate-attempt-01.log",
    });
    expect(status.fix?.onto).toBe(moved);
    expect((await fatesOf(w))["F2"]).toEqual({ fate: "fixed", fixed: 1 });
    expect(backendCalls(fakes)).toBe(calls);
  });

  // F4 of fix-runs-that-land: a second commit reaches the root once the conflict is resolved.
  it("lands only the fix's own commit when the root moved again after a person's rebase", async () => {
    run = await buildReviewedRun({ pullRequest: PULL_REQUEST });
    const w = run;
    let first = "";
    const fakes = fixFakes({
      edit: (cwd) => {
        const fixed = join(cwd, RETRY_FILE);
        writeFileSync(fixed, `${readFileSync(fixed, "utf8")}// fixed\n`);
        const root = join(w.worktree, RETRY_FILE);
        writeFileSync(root, `${readFileSync(root, "utf8")}// fixed otherwise\n`);
        gitIn(w.worktree, "commit", "-q", "-am", "chore: fixed otherwise");
        first = w.finalTip();
      },
    });
    const fix = await startFix(w, fakes, ["F2"]);
    expect(fix.landing).toMatchObject({ kind: "stopped", stop: { reason: "conflict" } });
    const fixWorktree = fixWorktreeOf(fix.runFolder);
    boundedSpawn("git", ["rebase", first], { boundMs: GIT_BOUND_MS, cwd: fixWorktree });
    writeFileSync(
      join(fixWorktree, RETRY_FILE),
      `${readFileSync(join(w.worktree, RETRY_FILE), "utf8")}// fixed\n`,
    );
    gitIn(fixWorktree, "add", RETRY_FILE);
    gitIn(fixWorktree, "-c", "core.editor=true", "rebase", "--continue");
    // Before the resume, another commit lands, at a file the fix never touched.
    writeFileSync(join(w.worktree, "README.md"), "# Acme\n\nAnother commit.\n");
    gitIn(w.worktree, "commit", "-q", "-am", "chore: another commit");
    const second = w.finalTip();

    const resumed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

    expect(resumed.code).toBe(0);
    expect(resumed.stdout).toContain(`✓ landed 1 commit on ${w.finalBranch} (fast-forward)`);
    const tip = w.finalTip();
    expect(
      w.git("log", "--first-parent", "--format=%H", "-3", w.finalBranch).trim().split("\n"),
    ).toEqual([tip, second, first]);
    expect(w.git("log", "--format=%s", w.finalBranch).match(/fixed otherwise/g)).toHaveLength(1);
    expect((await fatesOf(w))["F2"]).toEqual({ fate: "fixed", fixed: 1 });
  });

  // F2 of fix-runs-that-land: the gate reads the worktree's files, the landing takes its HEAD.
  it("never lands the red commit when its correction is not committed, and lands the correction once it is", async () => {
    run = await buildReviewedRun({ pullRequest: PULL_REQUEST });
    const w = run;
    const fakes = fixFakes({ review: [BUG] });
    const fix = await heldFix(w, fakes, ["F2"]);
    // The root moves on, so the fix is rebased and gated again: red.
    writeFileSync(join(w.worktree, "README.md"), "# Acme\n\nAnother commit.\n");
    gitIn(w.worktree, "commit", "-q", "-am", "chore: another commit");
    const moved = w.finalTip();
    fakes.shell.impl.setResponse("pnpm docs:check", { exitCode: 1, stdout: "", stderr: "red" });
    const red = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);
    expect(red.code).toBe(13);
    expect(red.stdout).toContain("✗ landing stopped: the gate is red on");
    expect(red.stdout).toContain("commit the correction");

    // The correction is written, and the gate would pass on it, but no commit holds it.
    const fixWorktree = fixWorktreeOf(fix.runFolder);
    const path = join(fixWorktree, RETRY_FILE);
    writeFileSync(path, `${readFileSync(path, "utf8")}// corrected\n`);
    writeFileSync(join(fixWorktree, "notes.txt"), "a new file\n");
    fakes.shell.impl.setResponse("pnpm docs:check", { exitCode: 0, stdout: "", stderr: "" });
    const uncommitted = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

    expect(uncommitted.code).toBe(13);
    expect(uncommitted.stdout).toContain(
      `✗ landing stopped: the fix run's worktree holds changes that no commit holds: ${RETRY_FILE}, notes.txt`,
    );
    expect(w.finalTip()).toBe(moved);
    expect((await fatesOf(w))["F2"]).toEqual({ fate: "open", fixed: 0 });

    gitIn(fixWorktree, "add", "-A");
    gitIn(fixWorktree, "commit", "-q", "-m", "fix: correct the fix");
    const landed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

    expect(landed.code).toBe(0);
    expect(w.finalTip()).toBe(gitIn(fixWorktree, "rev-parse", "HEAD").trim());
    expect(w.git("show", `${w.finalBranch}:${RETRY_FILE}`)).toContain("// corrected");
    // The fate names the fix commit, which carries the finding's key.
    expect((await fatesOf(w))["F2"]).toEqual({ fate: "fixed", fixed: 1 });
  });

  // F1 of fix-runs-that-land: a run cut short in review, before its landing asked the review.
  it.each([
    ["reports a bug", true, { status: "held", cause: "bug", findings: ["F1"] }],
    ["never ran", false, { status: "held", cause: "review-failed" }],
  ] as const)(
    "holds a landing still waiting when the fix's review %s, then lands it when resumed again",
    async (_label, reviewed, held) => {
      run = await buildReviewedRun({ pullRequest: PULL_REQUEST });
      const w = run;
      const fakes = fixFakes({ review: [BUG] });
      const fix = await heldFix(w, fakes, ["F2"]);
      const before = w.finalTip();
      setLanding(fix.runFolder, { status: "waiting" });
      if (!reviewed) {
        rmSync(join(fix.runFolder, "code-review.json"));
        // The records hold nothing else than what the fix run wrote.
        w.git("update-ref", "-d", "refs/heads/phax/records/v1");
      }

      const resumed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

      expect(resumed.code).toBe(13);
      expect(resumed.stdout).toContain("✗ landing held: the fix's code review");
      expect(w.finalTip()).toBe(before);
      expect((await fatesOf(w))["F2"]).toEqual({ fate: "open", fixed: 0 });
      expect(commentsOn(fakes, "F2")).toBe(0);
      expect(runStatusOf(fix.runFolder).fix?.landing).toEqual(held);

      const again = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

      expect(again.code).toBe(0);
      expect(w.finalTip()).toBe(fix.tip);
    },
  );

  it("still refuses to resume a fix run that completed", async () => {
    run = await buildReviewedRun({ pullRequest: PULL_REQUEST });
    const w = run;
    const fakes = fixFakes();
    const fix = await startFix(w, fakes, ["F2"]);
    expect(fix.landing.kind).toBe("landed");
    const tip = w.finalTip();

    const resumed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

    expect(resumed.code).toBe(1);
    expect(resumed.stderr).toContain(`run \`${fix.shortName}\` is already completed`);
    expect(w.finalTip()).toBe(tip);
    expect(commentsOn(fakes, "F2")).toBe(1);
  });
});

describe("phax resume of a landing cut short", { timeout: 120_000 }, () => {
  /** Both F2 and F5 fixed by one fix run, its landing held; the edit touches both files. */
  async function heldPair(github: ReturnType<typeof makeFakeGitHub> = makeFakeGitHub()) {
    run = await buildReviewedRun({ pullRequest: PULL_REQUEST });
    const w = run;
    const fakes = fixFakes({
      review: [BUG],
      github,
      edit: (cwd) => {
        for (const file of [RETRY_FILE, LOOP_FILE]) {
          const path = join(cwd, file);
          writeFileSync(path, `${readFileSync(path, "utf8")}// fixed\n`);
        }
      },
    });
    const fix = await heldFix(w, fakes, ["F2", "F5"]);
    return { w, fakes, fix, from: w.finalTip() };
  }

  /** What one landing leaves, whatever it went through: the root at the fix, each finding fixed
   *  once, and no comment posted twice. */
  async function expectOneLanding(
    w: ReviewedRun,
    fakes: FixFakes,
    fix: { readonly runFolder: string; readonly tip: string },
  ) {
    expect(w.finalTip()).toBe(fix.tip);
    expect(gitIn(w.worktree, "rev-parse", "HEAD").trim()).toBe(fix.tip);
    const fates = await fatesOf(w);
    expect(fates["F2"]).toEqual({ fate: "fixed", fixed: 1 });
    expect(fates["F5"]).toEqual({ fate: "fixed", fixed: 1 });
    expect(commentsOn(fakes, "F2")).toBeLessThanOrEqual(1);
    expect(commentsOn(fakes, "F5")).toBeLessThanOrEqual(1);
    expect(runStatusOf(fix.runFolder).state).toBe("completed");
  }

  it("goes on at the fast-forward from `landing` with the root still at `from`", async () => {
    const { w, fakes, fix, from } = await heldPair();
    setLanding(fix.runFolder, { status: "landing", from, to: fix.tip });

    const resumed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

    expect(resumed.code).toBe(0);
    await expectOneLanding(w, fakes, fix);
    expect([commentsOn(fakes, "F2"), commentsOn(fakes, "F5")]).toEqual([1, 1]);
  });

  // F10 of fix-runs-that-land
  it("stops at the fast-forward when the pull request was merged meanwhile", async () => {
    const { w, fakes, fix, from } = await heldPair();
    setLanding(fix.runFolder, { status: "landing", from, to: fix.tip });
    fakes.github.impl.setPullRequestState("merged");

    const resumed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

    expect(resumed.code).toBe(13);
    expect(resumed.stdout).toContain(`✗ landing stopped: pull request ${PULL_REQUEST} is merged`);
    expect(w.finalTip()).toBe(from);
    expect((await fatesOf(w))["F2"]).toEqual({ fate: "open", fixed: 0 });
    expect([commentsOn(fakes, "F2"), commentsOn(fakes, "F5")]).toEqual([0, 0]);
  });

  it("goes on at the fates from `landing` with the root already at `to`", async () => {
    const { w, fakes, fix, from } = await heldPair();
    setLanding(fix.runFolder, { status: "landing", from, to: fix.tip });
    gitIn(w.worktree, "merge", "-q", "--ff-only", fix.tip);

    const resumed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

    expect(resumed.code).toBe(0);
    await expectOneLanding(w, fakes, fix);
    expect([commentsOn(fakes, "F2"), commentsOn(fakes, "F5")]).toEqual([1, 1]);
    expect(w.git("rev-parse", `${fix.tip}^1`).trim()).toBe(from);
  });

  it("goes on at the fates from `landing` when the root moved on past `to`, rebasing nothing", async () => {
    const { w, fakes, fix, from } = await heldPair();
    setLanding(fix.runFolder, { status: "landing", from, to: fix.tip });
    gitIn(w.worktree, "merge", "-q", "--ff-only", fix.tip);
    writeFileSync(join(w.worktree, "README.md"), "# Acme\n\nAnother commit.\n");
    gitIn(w.worktree, "commit", "-q", "-am", "chore: another commit");
    const other = w.finalTip();

    const resumed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

    expect(resumed.code).toBe(0);
    expect(w.git("log", "--first-parent", "--format=%H", "-3", w.finalBranch).trim()).toBe(
      [other, fix.tip, from].join("\n"),
    );
    const fates = await fatesOf(w);
    expect(fates["F2"]).toEqual({ fate: "fixed", fixed: 1 });
    expect(fates["F5"]).toEqual({ fate: "fixed", fixed: 1 });
    expect([commentsOn(fakes, "F2"), commentsOn(fakes, "F5")]).toEqual([1, 1]);
    expect(runStatusOf(fix.runFolder).fix?.landing).toMatchObject({
      status: "landed",
      commit: fix.tip,
    });
  });

  it.each([
    ["`landing` with the root at `to`", "landing"],
    ["`recorded`", "recorded"],
  ] as const)(
    "writes no fate twice when it resumes at %s once the fates were written",
    async (_label, status) => {
      const github = new CrashingGitHub();
      const { w, fakes, fix, from } = await heldPair({
        impl: github,
        layer: Layer.succeed(GitHub, github),
      });
      // A first resume lands and records, then crashes before its first comment reaches GitHub.
      github.crash = "before";
      const crashed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);
      expect(crashed.code).not.toBe(0);
      expect(runStatusOf(fix.runFolder).fix?.landing).toMatchObject({
        status: "publishing",
        current: "F2",
      });
      expect((await fatesOf(w))["F2"]?.fixed).toBe(1);
      // The status a crash between two earlier steps would have left.
      setLanding(
        fix.runFolder,
        status === "landing"
          ? { status: "landing", from, to: fix.tip }
          : { status: "recorded", from, to: fix.tip, commit: fix.tip },
      );

      const resumed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

      expect(resumed.code).toBe(0);
      await expectOneLanding(w, fakes, fix);
      expect([commentsOn(fakes, "F2"), commentsOn(fakes, "F5")]).toEqual([1, 1]);
      expect(runStatusOf(fix.runFolder).fix?.landing).toMatchObject({
        status: "landed",
        commit: fix.tip,
        posted: ["F2", "F5"],
        unposted: [],
      });
    },
  );

  it("never posts again the comment it was posting at a crash, and names it for `phax finding post`", async () => {
    const github = new CrashingGitHub();
    const { w, fakes, fix } = await heldPair({
      impl: github,
      layer: Layer.succeed(GitHub, github),
    });
    // The first comment reaches GitHub, and phax crashes before recording it.
    github.crash = "after";
    const crashed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);
    expect(crashed.code).not.toBe(0);
    expect(runStatusOf(fix.runFolder).fix?.landing).toMatchObject({
      status: "publishing",
      pushed: true,
      posted: [],
      current: "F2",
    });

    const resumed = await phax(w, fakes, ["resume", fix.shortName, "--yes"]);

    // Landed, with F2's comment left to a person: exit 1 and the retry naming it.
    expect(resumed.code).toBe(1);
    expect(resumed.stderr).toContain("phax finding post gate-retry F2");
    await expectOneLanding(w, fakes, fix);
    expect([commentsOn(fakes, "F2"), commentsOn(fakes, "F5")]).toEqual([1, 1]);
    expect(runStatusOf(fix.runFolder).fix?.landing).toMatchObject({
      status: "landed",
      posted: ["F5"],
      unposted: ["F2"],
    });
  });
});
