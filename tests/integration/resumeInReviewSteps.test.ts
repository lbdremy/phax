/**
 * A run in review suggests the same steps to every caller (spec next-steps-as-data §5.28): a
 * resume of a run already in review names the code-review findings that are still open, as the
 * run did when it reached review.
 */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextStep } from "../../src/schemas/nextStep.js";
import {
  buildFindingRunRepo,
  type FindingRunRepo,
  reviewOnce,
} from "../fixtures/findings/findingRunRepo.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { runStatusFile } from "../helpers/runStatusFixture.js";

vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

const Answer = Schema.fromJsonString(
  Schema.Struct({ outcome: Schema.Struct({ next: Schema.Array(NextStep) }) }),
);

describe("phax resume of a run in review", () => {
  let repo: FindingRunRepo;
  let origCwd: string;

  beforeEach(() => {
    repo = buildFindingRunRepo();
    origCwd = process.cwd();
    process.chdir(repo.repoDir);
    // The fixture's run status is an older phax's, which a resume refuses.
    writeFileSync(
      join(repo.runFolder, "run-status.json"),
      JSON.stringify(
        runStatusFile({
          namespace: "findings-test",
          shortName: repo.shortName,
          runId: repo.runId,
          state: "review_open",
          createdAt: "2026-11-01T10:00:00.000Z",
          updatedAt: "2026-11-01T10:00:00.000Z",
          phasesCount: 1,
          gateProfileId: "fast",
        }),
      ),
    );
  });

  afterEach(() => {
    process.chdir(origCwd);
    repo.cleanup();
  });

  /** The command of each step, or the one its sentence holds. */
  async function commandsOfResume(): Promise<readonly string[]> {
    const call = await phaxCall(["resume", repo.shortName, "--json"]);
    expect(call.code, call.err).toBe(0);
    return Schema.decodeUnknownSync(Answer)(call.out).outcome.next.map(
      ({ argv, why }) => argv?.join(" ") ?? /`(.*)`/.exec(why)?.[1] ?? why,
    );
  }

  const inReview = () => [
    `phax publish-pr ${repo.shortName}`,
    `phax open ${repo.shortName}`,
    `phax shell ${repo.shortName}`,
    `phax enter ${repo.shortName}`,
    `phax archive ${repo.shortName}`,
  ];
  const fix = (id: string) => `phax finding fix ${repo.shortName} ${id} --by <who> -- <paths>`;

  it("names each finding that is still open, then the review session, before publish-pr", async () => {
    await reviewOnce(repo, ["one", "two"]);
    const dismissed = await phaxCall([
      "finding",
      "dismiss",
      repo.shortName,
      "F1",
      "--why",
      "wrong",
      "--by",
      "operator",
    ]);
    expect(dismissed.code, dismissed.err).toBe(0);

    expect(await commandsOfResume()).toEqual([
      fix("F2"),
      `phax review-code ${repo.shortName}`,
      ...inReview(),
    ]);
  });

  it("names the findings alone when no review session is recorded", async () => {
    await reviewOnce(repo, ["one"]);
    rmSync(join(repo.runFolder, "code-review-session.json"));

    expect(await commandsOfResume()).toEqual([fix("F1"), ...inReview()]);
  });

  it("warns and still answers when the findings cannot be read", async () => {
    await reviewOnce(repo, ["one"]);
    writeFileSync(join(repo.runFolder, "code-review.json"), "{ not json");

    const call = await phaxCall(["resume", repo.shortName]);

    expect(call.code).toBe(0);
    expect(call.err).toContain("Warning: the run's findings could not be read");
    expect(call.err).toContain(`phax publish-pr ${repo.shortName}`);
  });
});
