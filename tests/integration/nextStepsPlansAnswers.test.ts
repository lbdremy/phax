import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Schema } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextStep } from "../../src/schemas/nextStep.js";
import { currentSchemaUrl, withSchemaUrl } from "../../src/schemas/persisted.js";
import { encodeRegistryFile } from "../../src/schemas/registry.js";
import { WIDGET_PLAN_REL, widgetPlanMd } from "../fixtures/commandAnswers/before.js";
import {
  type BoundedExit,
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  GIT_BOUND_MS,
  boundedOutput,
  boundedSpawn,
  cliArgs,
} from "../helpers/boundedSpawn.js";
import { registryEntry } from "../helpers/costHistory.js";
import { declaredSteps } from "../helpers/declaredSteps.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { expectTextNamesSteps } from "../helpers/nextStepsText.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

// The `next` of `plans status` and `plans estimate`, reached through the CLI spawned from source
// in a temporary repository and phax home. No provider runs and no probe is made (`--no-probe`).

const STALE_PLAN_REL = "docs/plans/2610240920-stale-plan.md";

const Answer = Schema.fromJsonString(Schema.Struct({ next: Schema.Array(NextStep) }));
const decodeAnswer = Schema.decodeUnknownSync(Answer);

describe("the next of a plans command's answer", { timeout: 120_000 }, () => {
  let base: string;
  let repo: string;
  let state: string;
  let restoreGit: () => void;

  const write = (rel: string, content: string): void => {
    mkdirSync(dirname(join(repo, rel)), { recursive: true });
    writeFileSync(join(repo, rel), content);
  };

  const runCli = (args: readonly string[]): BoundedExit => {
    const result = boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
      boundMs: CLI_BOUND_MS,
      cwd: repo,
      env: phaxHomeEnv(),
    });
    expect(result.status, result.stderr).toBe(0);
    return result;
  };

  const answer = (args: readonly string[]) => decodeAnswer(runCli([...args, "--json"]).stdout);

  const estimate = ["plans", "estimate", WIDGET_PLAN_REL, "--no-probe"];
  const draftSteps = () => declaredSteps("plans estimate", { "go/draft": WIDGET_PLAN_REL });

  beforeAll(() => {
    restoreGit = isolateGit();
    base = realpathSync(mkdtempSync(join(tmpdir(), "phax-next-plans-")));
    repo = join(base, "repo");
    state = join(base, "state");
    mkdirSync(state);
    initTestRepo(repo, { initialBranch: "main" });
    write(
      "phax.json",
      JSON.stringify({
        $schema: currentSchemaUrl("phax-config"),
        name: "made-up",
        state: { root: state },
        beforeGate: [],
        gateProfiles: {
          fast: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "true", surface: "local", firing: "every-phase" }],
          },
        },
      }),
    );
    write(WIDGET_PLAN_REL, widgetPlanMd());
    // An Approved plan with no approval record is stale (missing-record).
    write(STALE_PLAN_REL, widgetPlanMd().replace("status: Draft", "status: Approved"));
    boundedOutput("git", ["add", "-A"], { boundMs: GIT_BOUND_MS, cwd: repo });
    boundedOutput("git", ["commit", "-q", "-m", "initial"], { boundMs: GIT_BOUND_MS, cwd: repo });
  });

  afterAll(() => {
    restoreGit();
    removeTempDir(base);
  });

  it("answers a Draft's estimate with its lint, overview and approval, and the text names them", () => {
    const { next } = answer(estimate);

    expect(next).toEqual(draftSteps());
    expectTextNamesSteps(runCli(estimate).stdout, next);
  });

  it("answers phax cost backfill last when the estimate's own backfill failed", () => {
    // A run folder that is a file: listing its streams fails.
    const registry = join(state, "registry.json");
    const runFolder = join(state, "runs", "made-up.broken");
    mkdirSync(dirname(runFolder), { recursive: true });
    writeFileSync(runFolder, "not a folder");
    const entry = registryEntry({ namespace: "made-up", shortName: "broken" });
    writeFileSync(
      registry,
      JSON.stringify(encodeRegistryFile(withSchemaUrl("registry", { runs: [entry] }))),
    );
    try {
      const { next } = answer(estimate);

      expect(next).toEqual([
        ...draftSteps(),
        ...declaredSteps("plans estimate", { "backfill-failed": true }),
      ]);
      const text = runCli(estimate);
      expectTextNamesSteps(text.stdout, next);
      expect(text.stderr).toContain("the cost backfill failed (");
      expect(text.stderr).not.toContain("phax cost backfill");
    } finally {
      rmSync(registry);
      rmSync(runFolder);
    }
  });

  it("answers a stale plan's group, then plans status --apply", () => {
    const { next } = answer(["plans", "status"]);

    expect(next).toEqual(
      declaredSteps("plans status", { stale: { paths: [STALE_PLAN_REL], applied: false } }),
    );
    expect(next.at(-1)?.argv).toEqual(["phax", "plans", "status", "--apply"]);
    expectTextNamesSteps(runCli(["plans", "status"]).stdout, next);
  });
});
