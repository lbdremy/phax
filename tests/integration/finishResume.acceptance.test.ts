// What `phax resume` does with the finish a run recorded at its start: acceptance tests frozen
// against src/app/resumePreflight.ts as phase-05 left it (resume applies the project settings) and
// passed by the plan's phase-07. Each test runs over its own do world
// (tests/fixtures/do/doRunWorld.ts): a temporary repository and an isolated phax home, the finish
// tests' phax.json keys (tests/fixtures/finish/finishRepo.ts) laid over it with `setConfig`, a bare
// repository as the remote, the fake backend, GitHub and shell, and real git. A do task started
// with `--finish light` pauses on a usage limit in its phase turn; resume then judges only its exit
// code, its answer read as plain JSON, the fake backend's sessions, the bare remote, the fake
// GitHub and the run's config-snapshot.json.
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type DoRunCallResult,
  type DoRunWorld,
  jsonObjectOf,
  makeDoRunWorld,
} from "../fixtures/do/doRunWorld.js";
import { finishKeys } from "../fixtures/finish/finishRepo.js";

// A temporary home for the modules that compute their ~/.phax paths.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

const EXPORT = "src/app/exportInvoices.ts";
const EXPORT_DOC = "docs/export.md";

/** The task: create the export use case and edit its doc. */
const TASK = {
  plannedFilesToCreate: [EXPORT],
  plannedFilesToEdit: [EXPORT_DOC],
  optionalFilesToEdit: [],
} as const;

/** A call with nothing on stdin and no terminal: a script's. */
const headless = { terminal: false } as const;

let world: DoRunWorld;
beforeEach(() => {
  world = makeDoRunWorld();
});
afterEach(() => {
  vi.restoreAllMocks();
  world.dispose();
});

/** The run folder the call created. */
function runOf(result: DoRunCallResult): string {
  expect(result.run, `the call created no run folder\n${result.stderr}`).toBeDefined();
  return result.run ?? "";
}

/** The run's short name: its folder is `<namespace>.<short name>`. */
const shortOf = (run: string): string => run.slice(run.lastIndexOf(".") + 1);

/** The stream file names of every review session the fake backend started. */
const reviewSessions = (): ReadonlyArray<string> =>
  world.backend.runCalls
    .map(({ options }) => basename(options.outputJsonlPath ?? ""))
    .filter((name) => name.includes("review"));

const ranComplianceReview = (): boolean =>
  reviewSessions().some((name) => name.startsWith("compliance-review"));

/** How many pull requests the fake GitHub was asked to open. */
const pullRequestsOpened = (): number =>
  world.github.calls.filter((call) => call.method === "createPullRequest").length;

/** A do task started under light, paused by a usage limit in its phase turn: its run folder. */
async function pausedUnderLight(): Promise<string> {
  world.setConfig(finishKeys());
  world.addOrigin();
  world.repo.writeTask(world.repo.taskDocument(TASK));
  world.agentWrites({ create: [EXPORT], edit: [EXPORT_DOC] });
  world.rateLimitOnce();

  const paused = await world.call(
    ["do", "--task", "task.json", "--finish", "light", "--by", "operator"],
    headless,
  );
  expect(paused.code, paused.stderr).toBe(8);
  const run = runOf(paused);
  expect(world.runJson(run, "run-status.json")["state"]).toBe("rate_limited");
  return run;
}

describe("phax resume under a finish", { timeout: 120_000 }, () => {
  // resume-keeps-profile
  it.fails("keeps the finish the run recorded, whatever phax.json now says about it", async () => {
    const run = await pausedUnderLight();
    const remoteBefore = world.git("ls-remote", "origin");
    // light now turns the compliance review on and publishes a pull request.
    world.setConfig(
      finishKeys({
        finishes: { light: { complianceReview: true, publish: "pull-request" } },
      }),
    );

    const resumed = await world.call(["resume", shortOf(run), "--yes", "--json"], headless);
    expect(resumed.code, resumed.stderr).toBe(0);
    const outcome = jsonObjectOf(JSON.stringify(jsonObjectOf(resumed.stdout)["outcome"]));
    expect(outcome["kind"]).toBe("review_open");

    expect(ranComplianceReview()).toBe(false);
    // Nothing pushed: the bare remote holds what it held.
    expect(world.git("ls-remote", "origin")).toBe(remoteBefore);
    expect(pullRequestsOpened()).toBe(0);
    expect(jsonObjectOf(JSON.stringify(outcome["finish"]))["id"]).toBe("light");
  });

  // resume-reload-dropped
  it.fails("refuses a reload whose phax.json no longer defines the run's finish, with exit 2", async () => {
    const run = await pausedUnderLight();
    // light is gone; push-only stays.
    world.setConfig(
      finishKeys({ finishes: { "push-only": { codeReview: false, publish: "push" } } }),
    );
    const snapshotPath = join(world.runPath(run), "config-snapshot.json");
    const snapshotBefore = readFileSync(snapshotPath);

    const resumed = await world.call(
      ["resume", shortOf(run), "--yes", "--reload-config"],
      headless,
    );

    expect(resumed.code, resumed.stderr).toBe(2);
    expect(resumed.stderr).toContain("light");
    expect(readFileSync(snapshotPath).equals(snapshotBefore)).toBe(true);
  });
});
