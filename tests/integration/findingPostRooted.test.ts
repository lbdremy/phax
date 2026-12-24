import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findingGroup } from "../../src/cli/definitions/finding.js";
import { head, writeInWorktree } from "../fixtures/findings/fateRunRepo.js";
import { reviewOnce } from "../fixtures/findings/findingRunRepo.js";
import {
  buildPrRunRepo,
  installFakeGh,
  type PrRunRepo,
  publishPr,
  remoteHead,
  setPublishAuto,
} from "../fixtures/findings/prRunRepo.js";
import { runnerCall } from "../helpers/runnerCall.js";

// A temporary home for the modules that compute their ~/.phax paths at import.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

// `phax finding post` pushes the run branch from the run's worktree. The push must not run the
// worktree's own hooks: a `pre-push` hook there is code the agent could have written.

describe("phax finding post, rooted git", () => {
  let repo: PrRunRepo;
  let origCwd: string;

  beforeEach(async () => {
    repo = buildPrRunRepo();
    origCwd = process.cwd();
    process.chdir(repo.repoDir);
    setPublishAuto(repo, false);
    installFakeGh(repo, "answers");
    await reviewOnce(repo, ["one", "two", "three", "four"]);
    const published = await publishPr(repo);
    expect(published.code).toBe(0);
  });

  afterEach(() => {
    process.chdir(origCwd);
    repo.cleanup();
  });

  // AC-finding-rooted
  it.fails("pushes without running the worktree's pre-push hook", async () => {
    writeInWorktree(repo, "tests/gate.test.ts", "export const gateTest = 2;\n");
    const fixed = await runnerCall(
      [findingGroup],
      ["finding", "fix", repo.shortName, "F2", "--by", "operator", "--", "tests/gate.test.ts"],
    );
    expect(fixed.code).toBe(0);

    const hooksDir = boundedOutput(
      "git",
      ["-C", repo.worktreePath, "rev-parse", "--path-format=absolute", "--git-path", "hooks"],
      { boundMs: GIT_BOUND_MS },
    ).trim();
    const marker = join(repo.remoteDir, "hook-ran");
    mkdirSync(hooksDir, { recursive: true });
    const hook = join(hooksDir, "pre-push");
    writeFileSync(hook, `#!/bin/sh\ntouch '${marker}'\nexit 0\n`);
    chmodSync(hook, 0o755);

    const posted = await runnerCall([findingGroup], ["finding", "post", repo.shortName, "F2"]);
    expect(posted.code).toBe(0);
    expect(remoteHead(repo)).toBe(head(repo, repo.runBranch));
    expect(existsSync(marker)).toBe(false);
  });
});
