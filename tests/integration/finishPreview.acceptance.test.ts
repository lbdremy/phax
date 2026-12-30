// What a finish does to a `phax do` call before a run is named: acceptance tests of the spec
// run-profiles, frozen before `--finish` exists and passed by the plan's phase-03. Each call runs
// through the do world (tests/fixtures/do/doRunWorld.ts), each in its own temporary repository,
// with the finish tests' phax.json keys (tests/fixtures/finish/finishRepo.ts) laid over it. Each
// test asserts the exit code first, then the dry run's `finish` value, read as plain JSON, its
// text, or the refusal and what it left behind.
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOTHING_CREATED } from "../fixtures/do/doRepo.js";
import {
  type DoRunCallResult,
  type DoRunWorld,
  makeDoRunWorld,
} from "../fixtures/do/doRunWorld.js";
import { finishKeys } from "../fixtures/finish/finishRepo.js";

// A temporary home for the modules that compute their ~/.phax paths.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

let world: DoRunWorld;
beforeEach(() => {
  world = makeDoRunWorld();
});
afterEach(() => {
  vi.restoreAllMocks();
  world.dispose();
});

/** A call with nothing on stdin and no terminal: a script's. */
const headless = { terminal: false } as const;

/** The project of the call: the finish tests' keys, with `change` laid over them, and task.json. */
function project(change?: Parameters<typeof finishKeys>[0]): void {
  world.setConfig(finishKeys(change));
  world.repo.writeTask(world.repo.taskDocument());
}

/** `phax do --task task.json [--finish <id>] --by operator --dry-run`, as JSON when `json`. */
const dryRun = (finish: string | null, json = true): Promise<DoRunCallResult> =>
  world.call(
    [
      "do",
      "--task",
      "task.json",
      ...(finish === null ? [] : ["--finish", finish]),
      "--by",
      "operator",
      "--dry-run",
      ...(json ? ["--json"] : []),
    ],
    headless,
  );

/** The --json answer, as far as the finish tests read it: the report, untyped. */
const DryRunAnswer = Schema.Struct({
  outcome: Schema.Struct({ report: Schema.Record(Schema.String, Schema.Unknown) }),
});

/** The dry run's `outcome.report.finish`, as plain JSON: undefined when the report has none. */
const finishOf = (result: DoRunCallResult): unknown =>
  Schema.decodeUnknownSync(DryRunAnswer)(JSON.parse(result.stdout)).outcome.report["finish"];

type Source = "project" | "finish";
const set = <A>(value: A, source: Source) => ({ value, source });

describe("a finish in phax do's dry run", () => {
  // profile-skips-and-keeps
  it.fails("light turns the compliance review and the publication off, keeping the code review", async () => {
    project();
    const result = await dryRun("light");
    expect(result.code, result.stderr).toBe(0);
    expect(finishOf(result)).toEqual({
      id: "light",
      complianceReview: set(false, "finish"),
      codeReview: set(true, "project"),
      publish: set("none", "finish"),
      leftOut: ["compliance-review", "pull-request"],
    });
  });

  // push-only
  it.fails("push-only turns the code review off and publishes the branch alone", async () => {
    project();
    const result = await dryRun("push-only");
    expect(result.code, result.stderr).toBe(0);
    expect(finishOf(result)).toEqual({
      id: "push-only",
      complianceReview: set(true, "project"),
      codeReview: set(false, "finish"),
      publish: set("push", "finish"),
      leftOut: ["code-review", "pull-request"],
    });
  });

  // no-profile-is-base
  it.fails("without --finish, applies the project's settings and leaves nothing out", async () => {
    project();
    const result = await dryRun(null);
    expect(result.code, result.stderr).toBe(0);
    expect(finishOf(result)).toEqual({
      id: null,
      complianceReview: set(true, "project"),
      codeReview: set(true, "project"),
      publish: set("pull-request", "project"),
      leftOut: [],
    });
  });

  it.fails("a finish restating the project's values applies the same values, from the finish", async () => {
    project({
      finishes: {
        full: { complianceReview: true, codeReview: true, publish: "pull-request" },
      },
    });
    const base = await dryRun(null);
    expect(base.code, base.stderr).toBe(0);
    const restated = await dryRun("full");
    expect(restated.code, restated.stderr).toBe(0);

    const baseFinish = finishOf(base);
    const restatedFinish = finishOf(restated);
    expect(restatedFinish).toEqual({
      id: "full",
      complianceReview: set(true, "finish"),
      codeReview: set(true, "finish"),
      publish: set("pull-request", "finish"),
      leftOut: [],
    });
    // Value by value, the same as the call without a finish.
    const SettingValue = Schema.Struct({ value: Schema.Unknown });
    const Settings = Schema.Struct({
      complianceReview: SettingValue,
      codeReview: SettingValue,
      publish: SettingValue,
      leftOut: Schema.Array(Schema.Unknown),
    });
    const baseSettings = Schema.decodeUnknownSync(Settings)(baseFinish);
    const restatedSettings = Schema.decodeUnknownSync(Settings)(restatedFinish);
    expect(restatedSettings.complianceReview.value).toEqual(baseSettings.complianceReview.value);
    expect(restatedSettings.codeReview.value).toEqual(baseSettings.codeReview.value);
    expect(restatedSettings.publish.value).toEqual(baseSettings.publish.value);
    expect(restatedSettings.leftOut).toEqual(baseSettings.leftOut);
  });

  // project-off-unchanged
  it.fails("a review the project turns off is not left out when the finish turns it off too", async () => {
    project({
      review: { compliance: { enabled: true }, code: { enabled: false } },
      finishes: { quiet: { complianceReview: false, codeReview: false } },
    });
    const result = await dryRun("quiet");
    expect(result.code, result.stderr).toBe(0);
    expect(finishOf(result)).toEqual({
      id: "quiet",
      complianceReview: set(false, "finish"),
      codeReview: set(false, "finish"),
      publish: set("pull-request", "project"),
      leftOut: ["compliance-review"],
    });
  });

  // project-off-unchanged
  it.fails("a finish turns on a review the project turns off, leaving nothing out", async () => {
    project({
      review: { compliance: { enabled: true }, code: { enabled: false } },
      finishes: { reviewed: { codeReview: true } },
    });
    const result = await dryRun("reviewed");
    expect(result.code, result.stderr).toBe(0);
    expect(finishOf(result)).toEqual({
      id: "reviewed",
      complianceReview: set(true, "project"),
      codeReview: set(true, "finish"),
      publish: set("pull-request", "project"),
      leftOut: [],
    });
  });

  // push-only
  it.fails("under light, a project that pushes without a pull request leaves out the push", async () => {
    project({ publish: { auto: true, pushBranch: true, createPullRequest: false } });
    const result = await dryRun("light");
    expect(result.code, result.stderr).toBe(0);
    expect(finishOf(result)).toEqual({
      id: "light",
      complianceReview: set(false, "finish"),
      codeReview: set(true, "project"),
      publish: set("none", "finish"),
      leftOut: ["compliance-review", "push"],
    });
  });

  // push-only
  it.fails("under light, a project with publish.auto off leaves out no publication", async () => {
    project({ publish: { auto: false } });
    const result = await dryRun("light");
    expect(result.code, result.stderr).toBe(0);
    expect(finishOf(result)).toEqual({
      id: "light",
      complianceReview: set(false, "finish"),
      codeReview: set(true, "project"),
      publish: set("none", "finish"),
      leftOut: ["compliance-review"],
    });
  });

  // profile-accepted
  it.fails("the dry run's text shows a finish: light line", async () => {
    project();
    const result = await dryRun("light", false);
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/^\s*finish: light(?![\w-])/m);
  });

  // undefined-profile
  it.fails("refuses an undefined finish with exit 2, naming the defined ones, creating nothing", async () => {
    project();
    const result = await world.call(
      ["do", "--task", "task.json", "--finish", "tiny", "--by", "operator"],
      headless,
    );
    expect(result.code, result.stderr).toBe(2);
    expect(result.stderr).toContain("tiny");
    expect(result.stderr).toContain("light");
    expect(result.stderr).toContain("push-only");
    expect(world.runFolders()).toEqual([]);
    expect(world.repo.created()).toEqual(NOTHING_CREATED);
  });
});
