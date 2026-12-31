// What `phax do --fixes` shows: acceptance tests of the spec finding-fix-runs, written by the plan's
// phase-06 against `phax do` as it stands (it refuses `--fixes` as an unknown option) and passed by
// its phase-07. Each call runs `phax do --fixes`, `phax resume`, `phax finding list` or `phax
// archive` through the runner, in the frozen world of tests/fixtures/fixRun/fixRunWorld.ts: a
// reviewed run `gate-retry` in review with pull request #42, an acceptance test file and
// code-review findings, under the fake backend, GitHub and shell over real git. Each test asserts
// the exit code first, then the effect where it shows: the final branch and worktree, origin, the
// fates `phax finding list` answers, the comments on #42, the prompts and the printed lines. Each
// is marked `it.fails` until `phax do` accepts `--fixes`: today it exits 64 on the unknown option.
// No assertion compares two outputs, so no text is normalized.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as Schema from "effect/Schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ACCEPTANCE_FILE,
  ARCHIVED,
  F2,
  F2_LINE,
  F5_LINE,
  FINAL_BRANCH,
  type FixCallResult,
  type FixRunWorld,
  type FixRunWorldOptions,
  makeFixRunWorld,
  PULL_REQUEST,
  RETRY_FILE,
  REVIEWED,
} from "../fixtures/fixRun/fixRunWorld.js";

// A temporary home for the modules that compute their ~/.phax paths.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

let current: FixRunWorld | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  current?.dispose();
  current = undefined;
});

async function worldOf(options: FixRunWorldOptions = {}): Promise<FixRunWorld> {
  current = await makeFixRunWorld(options);
  return current;
}

/** The exit code of a landing held or stopped: awaiting review, resumable. */
const AWAITING = 13;
/** The exit code of a run whose gate stayed red through its fix loop. */
const GATE_FAILED = 4;
/** The exit code of a run paused by a rate limit. */
const LIMITED = 8;

/** The fix runs' short names and branches. */
const FIX_F2 = "fix-gate-retry-f2";
const FIX_F5 = "fix-gate-retry-f5";
const fixBranchOf = (fixRun: string): string => `phax/${fixRun}--phase-01`;

/** `phax do --fixes gate-retry <ids> --by operator`, then `extra`. */
const fixes = (ids: ReadonlyArray<string>, ...extra: ReadonlyArray<string>) => [
  "do",
  "--fixes",
  REVIEWED,
  ...ids,
  "--by",
  "operator",
  ...extra,
];

/** The fix of F2: line 77 of retry.ts capped. */
const F2_EDIT = {
  path: RETRY_FILE,
  line: F2_LINE,
  text: "export const step77 = Math.min(77, 60);",
};
/** The fix of F5: line 20 of retry.ts, far from line 77. */
const F5_EDIT = { path: RETRY_FILE, line: F5_LINE, text: "export const step20 = surface(20);" };

/** The comments on #42 that record `id` fixed. */
const commentsOf = (world: FixRunWorld, id: string) =>
  world.comments().filter((each) => each.body.includes(`${id} fixed`));

const NextSteps = Schema.Array(
  Schema.Struct({
    argv: Schema.NullOr(Schema.Array(Schema.String)),
    why: Schema.String,
    approval: Schema.String,
  }),
);
const Answer = Schema.Struct({ outcome: Schema.Record(Schema.String, Schema.Unknown) });

/** The --json answer's outcome. */
const outcomeOf = (result: FixCallResult): Record<string, unknown> =>
  Schema.decodeUnknownSync(Answer)(JSON.parse(result.stdout)).outcome;

/** The --json answer's next steps, each as its argv joined (or null) and its approval. */
const stepsOf = (result: FixCallResult) =>
  Schema.decodeUnknownSync(NextSteps)(outcomeOf(result)["next"]).map((step) => ({
    argv: step.argv === null ? null : step.argv.join(" "),
    why: step.why,
    approval: step.approval,
  }));

/** A JSON value's key, as a record. */
const recordOf = (value: unknown): Record<string, unknown> =>
  Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown))(value);

describe("phax do --fixes starts a fix run", { timeout: 180_000 }, () => {
  // ac-start-from-tip
  it.fails("starts from the final branch's tip while main is checked out, and records that tip", async () => {
    const world = await worldOf();
    const tip = world.finalTip();
    const main = world.git("rev-parse", "main").trim();

    const result = await world.call(fixes(["F2"]));

    expect(result.code, result.stderr).toBe(0);
    expect(result.run).toBe(`acme.${FIX_F2}`);
    // The fix branch's first parent is the reviewed tip, not main.
    const fixTip = world.branchTip(fixBranchOf(FIX_F2));
    expect(fixTip).not.toBeNull();
    expect(world.git("rev-parse", `${fixTip}^1`).trim()).toBe(tip);
    expect(world.phaseStatus(FIX_F2)["base"]).toBe(tip);
    expect(world.git("rev-parse", "--abbrev-ref", "HEAD").trim()).toBe("main");
    expect(world.git("rev-parse", "main").trim()).toBe(main);
    expect(recordOf(world.doRequest(FIX_F2)["fixes"])).toEqual({
      run: `acme.${REVIEWED}`,
      runId: world.reviewedRunId,
      findings: ["F2"],
      startTip: tip,
    });
  });

  // ac-intent-from-finding
  it.fails("gives the agent F2 as the review recorded it", async () => {
    const world = await worldOf();

    const result = await world.call(fixes(["F2"]));

    expect(result.code, result.stderr).toBe(0);
    const [prompt] = world.phasePrompts();
    expect(prompt).toBeDefined();
    for (const value of [
      "F2",
      `${RETRY_FILE}:${F2_LINE}`,
      F2.severity,
      F2.message,
      F2.escape,
      F2.criterion ?? "",
      F2.suggestion,
    ]) {
      expect(prompt).toContain(value);
    }
  });

  // ac-defaults
  it.fails("defaults the gate, the files and the subject from the reviewed run in the dry run", async () => {
    const world = await worldOf();
    const before = world.created();

    const result = await world.call(fixes(["F2", "F5"], "--dry-run"));

    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/gate standard: .*\(the reviewed run's profile\)/);
    // F2 and F5 are both about retry.ts: one file, planned for edit, within do.maxFiles.
    expect(result.stdout).toMatch(new RegExp(`edit ${RETRY_FILE}\\b.*\\(1 of \\d+ allowed`));
    expect(result.stdout).toContain(`fix(review): F2, F5 of ${REVIEWED}`);
    expect(world.created()).toEqual(before);
  });

  // ac-refusals
  it.fails("refuses an archived run, an unknown id and a compliance id before anything exists", async () => {
    const world = await worldOf();
    const before = world.created();

    for (const [ref, id, named] of [
      [ARCHIVED, "F1", ARCHIVED],
      [REVIEWED, "F9", "F9"],
      [REVIEWED, "C1", "C1"],
    ] as const) {
      const result = await world.call(["do", "--fixes", ref, id, "--by", "operator"]);

      expect(result.code, `${ref} ${id}: ${result.stderr}`).toBe(11);
      expect(result.stderr).toContain(named);
      expect(world.created()).toEqual(before);
    }
  });

  // ac-pr-merged-start
  it.fails("refuses a run whose pull request is merged, naming #42 and merged", async () => {
    const world = await worldOf();
    world.pullRequestAnswers(["merged"]);
    const before = world.created();

    const result = await world.call(fixes(["F2"]));

    expect(result.code, result.stderr).toBe(11);
    expect(result.stderr).toContain(PULL_REQUEST);
    expect(result.stderr).toContain("merged");
    expect(world.created()).toEqual(before);
  });

  // ac-pr-unknown-start
  it.fails("warns naming #42 when its state cannot be read, and starts the run", async () => {
    const world = await worldOf();
    world.pullRequestAnswers(["unreadable", "open"]);

    const result = await world.call(fixes(["F2"]));

    expect(result.code, result.stderr).toBe(0);
    expect(result.stderr).toMatch(new RegExp(`could not read .*${PULL_REQUEST}`));
    expect(result.run).toBe(`acme.${FIX_F2}`);
  });

  // ac-acceptance-test-finding
  it.fails("sends a finding about an acceptance test back to the spec, creating nothing", async () => {
    const world = await worldOf();
    const before = world.created();

    const result = await world.call(fixes(["F3"]));

    expect(result.code, result.stderr).toBe(11);
    expect(result.stderr).toContain("F3");
    expect(result.stderr).toContain(ACCEPTANCE_FILE);
    expect(result.stderr).toContain("goes back to the spec");
    expect(world.created()).toEqual(before);
  });
});

describe("a fix run that lands", { timeout: 180_000 }, () => {
  // ac-land-and-record
  it.fails("fast-forwards the final branch and worktree, records F2, pushes and comments once, and opens no pull request", async () => {
    const world = await worldOf();
    const before = world.finalTip();

    const result = await world.call(fixes(["F2"]));

    expect(result.code, result.stderr).toBe(0);
    const tip = world.finalTip();
    expect(tip).toBe(world.branchTip(fixBranchOf(FIX_F2)));
    expect(world.git("rev-parse", `${tip}^1`).trim()).toBe(before);
    expect(world.gitIn(world.finalWorktree, "rev-parse", "HEAD").trim()).toBe(tip);
    expect(world.gitIn(world.finalWorktree, "status", "--porcelain")).toBe("");
    expect(world.trailers(tip)).toEqual(
      expect.arrayContaining([
        ["Short-Name", REVIEWED],
        ["Finding-Run", world.reviewedRunId],
        ["Finding", "F2"],
      ]),
    );
    expect((await world.fates(REVIEWED))["F2"]).toEqual({ fate: "fixed", commit: tip });
    expect(world.originTip()).toBe(tip);
    expect(commentsOf(world, "F2")).toEqual([
      { pullRequest: PULL_REQUEST, body: expect.any(String) },
    ]);
    expect(world.createdPullRequests()).toBe(0);
  });

  // ac-concern-lands
  it.fails("lands with a concern in the fix's own review, and the comment counts it and names the fix run", async () => {
    const world = await worldOf();
    world.fixReview("concern");

    const result = await world.call(fixes(["F2"]));

    expect(result.code, result.stderr).toBe(0);
    expect((await world.fates(REVIEWED))["F2"]?.fate).toBe("fixed");
    const [comment] = commentsOf(world, "F2");
    expect(comment?.body).toContain("Its own review left 1 finding open");
    expect(comment?.body).toContain(FIX_F2);
  });

  // ac-no-code-review
  it.fails("lands right after the gate when the finish runs no code review", async () => {
    const world = await worldOf();

    const result = await world.call(fixes(["F2"], "--finish", "no-review"));

    expect(result.code, result.stderr).toBe(0);
    expect(world.finalTip()).toBe(world.branchTip(fixBranchOf(FIX_F2)));
    expect(world.codeReviewPrompts()).toEqual([]);
    expect((await world.fates(REVIEWED))["F2"]?.fate).toBe("fixed");
  });

  // ac-no-new-pr
  it.fails("lands on a run with no pull request, records F2, comments nothing and opens none", async () => {
    const world = await worldOf({ pullRequest: false });

    const result = await world.call(fixes(["F2"]));

    expect(result.code, result.stderr).toBe(0);
    expect(world.finalTip()).toBe(world.branchTip(fixBranchOf(FIX_F2)));
    expect((await world.fates(REVIEWED))["F2"]?.fate).toBe("fixed");
    expect(world.comments()).toEqual([]);
    expect(world.createdPullRequests()).toBe(0);
  });

  // ac-publish-none
  it.fails("lands and records under publish none, and leaves origin and #42 as they were", async () => {
    const world = await worldOf();
    const origin = world.originTip();

    const result = await world.call(fixes(["F2"], "--finish", "light"));

    expect(result.code, result.stderr).toBe(0);
    const tip = world.finalTip();
    expect(tip).toBe(world.branchTip(fixBranchOf(FIX_F2)));
    expect((await world.fates(REVIEWED))["F2"]).toEqual({ fate: "fixed", commit: tip });
    expect(world.originTip()).toBe(origin);
    expect(world.comments()).toEqual([]);
  });

  // ac-push-fails
  it.fails("keeps the landing and the fate when the push is refused, exits 1 and names the retry", async () => {
    const world = await worldOf();
    const before = world.finalTip();
    world.remoteRefusesNextPush();

    const result = await world.call(fixes(["F2"]));

    expect(result.code, result.stderr).toBe(1);
    const tip = world.finalTip();
    expect(tip).not.toBe(before);
    expect(tip).toBe(world.branchTip(fixBranchOf(FIX_F2)));
    expect((await world.fates(REVIEWED))["F2"]).toEqual({ fate: "fixed", commit: tip });
    expect(result.output).toContain(`phax finding post ${REVIEWED} F2`);
  });

  // ac-review-own-change
  it.fails("gives the fix's code review its own change from the start tip", async () => {
    const world = await worldOf();
    const tip = world.finalTip();
    const TEST_FILE = "tests/retry.test.ts";
    world.agentWrites([F2_EDIT, { path: TEST_FILE, line: null, text: "// the cap holds\n" }]);

    const result = await world.call(fixes(["F2"], "--files", `${RETRY_FILE},${TEST_FILE}`));

    expect(result.code, result.stderr).toBe(0);
    const [prompt] = world.codeReviewPrompts();
    expect(prompt).toContain(`git diff ${tip}..HEAD`);
    const fixTip = world.branchTip(fixBranchOf(FIX_F2)) ?? "";
    expect(
      world
        .git("diff", "--name-only", tip, fixTip)
        .split("\n")
        .filter((line) => line !== "")
        .toSorted(),
    ).toEqual([RETRY_FILE, TEST_FILE].toSorted());
  });
});

describe("a fix run whose landing is held or stopped", { timeout: 180_000 }, () => {
  // ac-hold-on-bug
  it.fails("holds on a bug in its own review until a resume the operator approves lands it with no agent", async () => {
    const world = await worldOf();
    world.fixReview("bug");
    const before = world.finalTip();

    const held = await world.call(fixes(["F2"], "--json"));

    expect(held.code, held.stderr).toBe(AWAITING);
    expect(world.finalTip()).toBe(before);
    expect((await world.fates(REVIEWED))["F2"]?.fate).toBe("open");
    expect(world.runStatus(FIX_F2)["state"]).toBe("review_open");
    expect(outcomeOf(held)).toMatchObject({ kind: "fix-held", bugs: [{ id: "F1" }] });
    expect(stepsOf(held)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ argv: `phax resume ${FIX_F2} --yes`, approval: "operator" }),
        expect.objectContaining({ argv: `phax archive ${FIX_F2}` }),
      ]),
    );

    const calls = world.backendCalls();
    const resumed = await world.call(["resume", FIX_F2, "--yes"]);

    expect(resumed.code, resumed.stderr).toBe(0);
    const tip = world.finalTip();
    expect(tip).toBe(world.branchTip(fixBranchOf(FIX_F2)));
    expect((await world.fates(REVIEWED))["F2"]).toEqual({ fate: "fixed", commit: tip });
    expect(world.backendCalls()).toBe(calls);
  });

  // ac-failure-leaves-pr
  it.fails("leaves the final branch, origin, #42 and F2 as they were when a fix pauses or is given up", async () => {
    const world = await worldOf();
    const tip = world.finalTip();
    const origin = world.originTip();

    // A fix whose gate never turns green: its fix loop runs out and the run pauses.
    world.gateAlwaysFails();
    const red = await world.call(fixes(["F2"]));
    expect(red.code, red.stderr).toBe(GATE_FAILED);
    expect(red.run).toBe(`acme.${FIX_F2}`);

    // A fix stopped by a rate limit, then given up.
    world.rateLimitNextPhaseTurn();
    const limited = await world.call(fixes(["F5"]));
    expect(limited.code, limited.stderr).toBe(LIMITED);
    expect(limited.run).toBe(`acme.${FIX_F5}`);
    const archived = await world.call(["archive", FIX_F5, "--force"]);
    expect(archived.code, archived.stderr).toBe(0);

    expect(world.finalTip()).toBe(tip);
    expect(world.originTip()).toBe(origin);
    expect(world.comments()).toEqual([]);
    const fates = await world.fates(REVIEWED);
    expect(fates["F2"]?.fate).toBe("open");
    expect(fates["F5"]?.fate).toBe("open");
  });

  // ac-moved-tip
  it.fails("rebases a fix whose tip moved, gates it again and lands it after the other fix", async () => {
    const world = await worldOf();

    world.agentWrites([F5_EDIT]);
    world.rateLimitNextPhaseTurn();
    const paused = await world.call(fixes(["F5"]));
    expect(paused.code, paused.stderr).toBe(LIMITED);
    expect(paused.run).toBe(`acme.${FIX_F5}`);

    world.agentWrites([F2_EDIT]);
    const first = await world.call(fixes(["F2"]));
    expect(first.code, first.stderr).toBe(0);
    const afterF2 = world.finalTip();

    world.agentWrites([F5_EDIT]);
    const resumed = await world.call(["resume", FIX_F5, "--yes"]);

    expect(resumed.code, resumed.stderr).toBe(0);
    const tip = world.finalTip();
    expect(world.git("rev-parse", `${tip}^1`).trim()).toBe(afterF2);
    expect(world.finalLog().slice(0, 2)).toEqual([
      `fix(review): F5 of ${REVIEWED}`,
      `fix(review): F2 of ${REVIEWED}`,
    ]);
    const gates = Schema.decodeUnknownSync(Schema.Array(Schema.Unknown))(
      recordOf(world.runStatus(FIX_F5)["fix"])["gates"],
    );
    expect(gates).toHaveLength(2);
    const fates = await world.fates(REVIEWED);
    expect(fates["F2"]?.fate).toBe("fixed");
    expect(fates["F5"]).toEqual({ fate: "fixed", commit: tip });
  });

  // ac-rebase-conflict
  it.fails("lands nothing when the rebase conflicts, keeps the fix on its branch and says how to go on", async () => {
    const world = await worldOf();
    const theirs = { path: RETRY_FILE, line: F2_LINE, text: "export const step77 = 60; // F5" };

    world.agentWrites([theirs]);
    world.rateLimitNextPhaseTurn();
    const paused = await world.call(fixes(["F5"]));
    expect(paused.code, paused.stderr).toBe(LIMITED);
    expect(paused.run).toBe(`acme.${FIX_F5}`);

    world.agentWrites([F2_EDIT]);
    const first = await world.call(fixes(["F2"]));
    expect(first.code, first.stderr).toBe(0);
    const newTip = world.finalTip();

    world.agentWrites([theirs]);
    const stopped = await world.call(["resume", FIX_F5, "--yes", "--json"]);

    expect(stopped.code, stopped.stderr).toBe(AWAITING);
    expect(world.finalTip()).toBe(newTip);
    const fixTip = world.branchTip(fixBranchOf(FIX_F5));
    expect(fixTip).not.toBeNull();
    expect(world.git("log", "-1", "--format=%s", fixTip ?? "").trim()).toBe(
      `fix(review): F5 of ${REVIEWED}`,
    );
    expect((await world.fates(REVIEWED))["F5"]?.fate).toBe("open");
    expect(outcomeOf(stopped)).toMatchObject({
      kind: "fix-stopped",
      stop: { reason: "conflict", tip: newTip },
    });
    const steps = stepsOf(stopped);
    expect(steps[0]).toMatchObject({ argv: null });
    expect(steps[0]?.why).toContain(newTip.slice(0, 7));
    expect(steps.slice(1)).toEqual([
      expect.objectContaining({ argv: `phax resume ${FIX_F5} --yes`, approval: "none" }),
      expect.objectContaining({ argv: `phax archive ${FIX_F5}` }),
    ]);
  });

  // ac-dirty-worktree
  it.fails("lands nothing over an uncommitted change in the final worktree, leaving it byte for byte", async () => {
    const world = await worldOf();
    const before = world.finalTip();
    const path = join(world.finalWorktree, RETRY_FILE);
    const dirty = `${readFileSync(path, "utf8")}// a change of the operator's\n`;
    world.writeInFinalWorktree(RETRY_FILE, dirty);

    const result = await world.call(fixes(["F2"]));

    expect(result.code, result.stderr).toBe(AWAITING);
    expect(world.finalTip()).toBe(before);
    expect(readFileSync(path, "utf8")).toBe(dirty);
    expect(result.output).toMatch(new RegExp(`uncommitted change.*${RETRY_FILE}`));
    expect((await world.fates(REVIEWED))["F2"]?.fate).toBe("open");
  });

  // ac-resume-after-dirty
  it.fails("lands on resume once the uncommitted change is out of the way, with no agent", async () => {
    const world = await worldOf();
    const path = join(world.finalWorktree, RETRY_FILE);
    world.writeInFinalWorktree(RETRY_FILE, `${readFileSync(path, "utf8")}// mine\n`);
    const stopped = await world.call(fixes(["F2"]));
    expect(stopped.code, stopped.stderr).toBe(AWAITING);

    world.restoreInFinalWorktree(RETRY_FILE);
    const calls = world.backendCalls();
    const resumed = await world.call(["resume", FIX_F2, "--yes"]);

    expect(resumed.code, resumed.stderr).toBe(0);
    const tip = world.finalTip();
    expect(tip).toBe(world.branchTip(fixBranchOf(FIX_F2)));
    expect((await world.fates(REVIEWED))["F2"]).toEqual({ fate: "fixed", commit: tip });
    expect(world.backendCalls()).toBe(calls);
  });

  // ac-pr-merged-landing
  it.fails("stops when #42 was merged meanwhile, and offers only to give the fix up", async () => {
    const world = await worldOf();
    world.pullRequestAnswers(["open", "merged"]);
    const before = world.finalTip();

    const result = await world.call(fixes(["F2"], "--json"));

    expect(result.code, result.stderr).toBe(AWAITING);
    expect(world.finalTip()).toBe(before);
    expect(world.branchTip(fixBranchOf(FIX_F2))).not.toBeNull();
    expect((await world.fates(REVIEWED))["F2"]?.fate).toBe("open");
    expect(outcomeOf(result)).toMatchObject({
      kind: "fix-stopped",
      stop: { reason: "pull-request", url: PULL_REQUEST, state: "merged" },
    });
    const steps = stepsOf(result);
    expect(steps.map((step) => step.argv)).toEqual([`phax archive ${FIX_F2}`]);
  });
});

describe("what a fix run says before it works", { timeout: 180_000 }, () => {
  // ac-dry-run-outside
  it.fails("names in the dry run the start tip, where it lands, #42, the publication and F2, creating nothing", async () => {
    const world = await worldOf();
    const tip = world.finalTip();
    const before = world.created();

    const result = await world.call(fixes(["F2"], "--dry-run"));

    expect(result.code, result.stderr).toBe(0);
    for (const text of [
      tip.slice(0, 7),
      `lands on: ${FINAL_BRANCH}`,
      PULL_REQUEST,
      "opens no pull request",
      "publish: pull-request (phax.json publish)",
      "1 phase",
      "F2 fixed",
    ]) {
      expect(result.stdout).toContain(text);
    }
    expect(world.created()).toEqual(before);
    expect(world.comments()).toEqual([]);
  });

  // ac-first-lines
  it.fails("says where it lands, #42, that it opens none, and F2 before its phase works", async () => {
    const world = await worldOf();

    const result = await world.call(fixes(["F2"]));

    expect(result.code, result.stderr).toBe(0);
    const before = result.beforePhaseTurn ?? "";
    for (const text of [FINAL_BRANCH, PULL_REQUEST, "opens no pull request", "F2"]) {
      expect(before).toContain(text);
    }
  });
});
