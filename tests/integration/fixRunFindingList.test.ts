// `phax finding list` and fix runs: the steps it offers for the open code-review findings of a run
// in review and of a completed fix run, and the chained fix run that the latter starts, which lands
// on the run in review. Each call runs through the runner in the world of
// tests/fixtures/fixRun/fixRunWorld.ts: `gate-retry` in review with F2, F3 and F5 open, under the
// fake backend, GitHub and shell over real git.
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as Schema from "effect/Schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  F5_LINE,
  FINAL_BRANCH,
  type FixRunWorld,
  makeFixRunWorld,
  PULL_REQUEST,
  RETRY_FILE,
  REVIEWED,
} from "../fixtures/fixRun/fixRunWorld.js";
import { ghComments, installFakeGh } from "../fixtures/findings/prRunRepo.js";
import { removeTempDir } from "../helpers/tempGit.js";

// A temporary home for the modules that compute their ~/.phax paths.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

let current: FixRunWorld | undefined;
let ghDir: string | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (ghDir !== undefined) removeTempDir(ghDir);
  ghDir = undefined;
  current?.dispose();
  current = undefined;
});

const FIX_F2 = "fix-gate-retry-f2";

const ListAnswer = Schema.Struct({
  run: Schema.Struct({ shortName: Schema.String, state: Schema.String }),
  findings: Schema.Array(Schema.Struct({ id: Schema.String, fate: Schema.String })),
  next: Schema.Array(
    Schema.Struct({
      argv: Schema.NullOr(Schema.Array(Schema.String)),
      why: Schema.String,
      approval: Schema.String,
    }),
  ),
});

/** `phax finding list <ref> --json`, decoded. */
async function listOf(world: FixRunWorld, ref: string) {
  const result = await world.call(["finding", "list", ref, "--json"]);
  expect(result.code, result.stderr).toBe(0);
  return Schema.decodeUnknownSync(ListAnswer)(JSON.parse(result.stdout));
}

/** The command each step writes in its why, or its argv joined. */
const commandsOf = (next: ReadonlyArray<{ argv: readonly string[] | null; why: string }>) =>
  next.map((step) =>
    step.argv === null ? (/`([^`]+)`/.exec(step.why)?.[1] ?? step.why) : step.argv.join(" "),
  );

describe("phax finding list offers fix runs", { timeout: 180_000 }, () => {
  // ac-next-step
  it("offers phax do --fixes for an open finding of a run in review, before phax finding fix", async () => {
    const world = (current = await makeFixRunWorld());

    const { next } = await listOf(world, REVIEWED);

    const commands = commandsOf(next);
    const fixRun = commands.indexOf(`phax do --fixes ${REVIEWED} F2 --by <who>`);
    const byHand = commands.indexOf(`phax finding fix ${REVIEWED} F2 --by <who> -- <paths>`);
    expect(fixRun, commands.join("\n")).toBeGreaterThanOrEqual(0);
    expect(byHand).toBe(fixRun + 1);
    expect(next[fixRun]?.why).toMatch(/^Fix F2 under a gate with /);
    expect(next[byHand]?.why).toMatch(/^Or fix it by hand, then commit and record it with /);

    const text = await world.call(["finding", "list", REVIEWED]);
    expect(text.code, text.stderr).toBe(0);
    expect(text.stdout).toContain(`\`phax do --fixes ${REVIEWED} F2 --by <who>\``);
  });

  // F8 of fix-runs-that-land: phax do --fixes refuses a fix run that has not landed.
  it("offers to land a held fix run or to give it up, never a fix of its own findings", async () => {
    const world = (current = await makeFixRunWorld());
    world.fixReview("bug");
    const held = await world.call(["do", "--fixes", REVIEWED, "F2", "--by", "operator"]);
    expect(held.code).toBe(13);

    const { findings, next } = await listOf(world, FIX_F2);

    expect(findings).toEqual([{ id: "F1", fate: "open" }]);
    expect(commandsOf(next)).toEqual([`phax resume ${FIX_F2} --yes`, `phax archive ${FIX_F2}`]);
    expect(next.map(({ approval }) => approval)).toEqual(["operator", "operator"]);
  });

  // F6 of fix-runs-that-land: the chained fix lands on gate-retry, and so does its publication.
  it("posts a chained fix's comment with the retry its failed push names, and finds the fix where it landed", async () => {
    const world = (current = await makeFixRunWorld());
    world.fixReview("concern");
    const landed = await world.call(["do", "--fixes", REVIEWED, "F2", "--by", "operator"]);
    expect(landed.code, landed.stderr).toBe(0);
    world.fixReview("none");
    world.agentWrites([
      { path: RETRY_FILE, line: F5_LINE, text: "export const step20 = 20; // F1 of the fix" },
    ]);
    const posted = world.comments().length;
    world.remoteRefusesNextPush();
    const chained = await world.call(["do", "--fixes", FIX_F2, "F1", "--by", "operator"]);
    expect(chained.code).toBe(1);
    expect(chained.stderr).toContain(`phax finding post ${FIX_F2} F1`);
    const tip = world.finalTip();

    // The operator brings origin's commit in, as the message says, then posts.
    world.gitIn(
      world.finalWorktree,
      "pull",
      "-q",
      "--no-rebase",
      "--no-edit",
      "origin",
      FINAL_BRANCH,
    );
    // `phax finding` calls the `gh` on PATH: a made-up one that logs each call.
    const gh = {
      ghDir: realpathSync(mkdtempSync(join(tmpdir(), "phax-chained-gh-"))),
      remoteDir: world.git("remote", "get-url", "origin").trim(),
      runBranch: FINAL_BRANCH,
    };
    ghDir = gh.ghDir;
    installFakeGh(gh, "answers");
    const post = await world.call(["finding", "post", FIX_F2, "F1"]);

    expect(post.code, post.stderr).toBe(0);
    expect(world.originTip()).toBe(world.finalTip());
    expect(world.comments()).toHaveLength(posted);
    const comments = ghComments(gh);
    expect(comments).toHaveLength(1);
    expect(comments[0]?.pullRequest).toBe(PULL_REQUEST);
    expect(comments[0]?.body).toContain("F1 fixed");
    expect(comments[0]?.body).toContain(tip.slice(0, 7));

    // The fix is on gate-retry's final branch: nothing of the fix run is lost.
    const list = await world.call(["finding", "list", FIX_F2]);
    expect(list.stdout).not.toContain("not found on");
    expect((await listOf(world, FIX_F2)).next).toEqual([]);
  });

  // ac-after-land
  it("lists a completed fix run's own findings with phax do --fixes only, and chains a fix onto the run in review", async () => {
    const world = (current = await makeFixRunWorld());
    world.fixReview("concern");

    const landed = await world.call(["do", "--fixes", REVIEWED, "F2", "--by", "operator"]);
    expect(landed.code, landed.stderr).toBe(0);
    expect(world.runStatus(FIX_F2)["state"]).toBe("completed");

    const listed = await listOf(world, FIX_F2);
    expect(listed.run).toEqual({ shortName: FIX_F2, state: "completed" });
    expect(listed.findings).toEqual([{ id: "F1", fate: "open" }]);
    expect(commandsOf(listed.next)).toEqual([`phax do --fixes ${FIX_F2} F1 --by <who>`]);

    // The chained fix: started from and landed on the run in review's final branch.
    world.fixReview("none");
    world.agentWrites([
      { path: RETRY_FILE, line: F5_LINE, text: "export const step20 = 20; // F1 of the fix" },
    ]);
    const before = world.finalTip();
    const chained = await world.call(["do", "--fixes", FIX_F2, "F1", "--by", "operator"]);

    expect(chained.code, chained.stderr).toBe(0);
    const chainedRun = chained.run?.replace(/^acme\./, "");
    expect(chainedRun).toBeDefined();
    const status = world.runStatus(chainedRun ?? "");
    expect(status["state"]).toBe("completed");
    const fix = Schema.decodeUnknownSync(
      Schema.Struct({
        reviewed: Schema.Struct({ qualifiedName: Schema.String }),
        root: Schema.Struct({ qualifiedName: Schema.String }),
        startTip: Schema.String,
      }),
    )(status["fix"]);
    expect(fix.reviewed.qualifiedName).toBe(`acme.${FIX_F2}`);
    expect(fix.root.qualifiedName).toBe(`acme.${REVIEWED}`);
    expect(fix.startTip).toBe(before);
    const tip = world.finalTip();
    expect(world.git("rev-parse", `${tip}^1`).trim()).toBe(before);
    expect(world.git("show", `${tip}:${RETRY_FILE}`)).toContain("// F1 of the fix");
    expect((await world.fates(FIX_F2))["F1"]?.fate).toBe("fixed");
    expect(world.git("branch", "--list", FINAL_BRANCH).trim()).not.toBe("");
  });
});
