// Two landings on one reviewed run at the same moment (spec finding-fix-runs §5.20): two fix runs
// started from one root tip, on different lines of one file, each held on a bug of its own review,
// are landed by `resumeLanding` as two concurrent fibers, each under its own run lock as `phax
// resume` takes it, over the real Node lock adapter on the reviewed run's temporary state root. The
// landing that finds the root's lock taken waits for it, says so once, then rebases onto the first
// fix, gates and lands: the root's history holds one fix after the other, and each finding has one
// fate and one comment. The fake GitHub keeps the first landing at its pull request check until the
// second has said it waits, so the two always meet.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Layer } from "effect";
import { afterEach, expect, it, vi } from "vitest";
import { listRunFindings } from "../../src/app/findingList.js";
import { resumeLanding } from "../../src/app/landFixRun.js";
import { withRunLock } from "../../src/app/lock.js";
import { makeRepoRootedFileSystemLayer } from "../../src/cli/commands/runLayers.js";
import { runKey } from "../../src/domain/runRef.js";
import { FakeGitHubImpl } from "../../src/infra/fakes/github.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { makeNodeGitLayer } from "../../src/infra/git.js";
import { makeNodeLockLayer } from "../../src/infra/lock.js";
import { GitHub } from "../../src/ports/github.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import type {
  CodeReviewFinding,
  PersistedCodeReviewFinding,
} from "../../src/schemas/codeReview.js";
import { boundedOutput, GIT_BOUND_MS } from "../helpers/boundedSpawn.js";
import {
  buildReviewedRun,
  FINDINGS,
  fixFakes,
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

/** The file both fixes edit: twelve lines, F2 about the second and F5 about the tenth. */
const LINES = Array.from({ length: 12 }, (_, i) => `export const line${i + 1} = ${i + 1};`);

const finding = (id: string, line: number): PersistedCodeReviewFinding => {
  const base = FINDINGS.find((each) => each.id === "F2");
  if (base === undefined) throw new Error("the fixture has no F2");
  return { ...base, id, line, message: `Line ${line} is wrong.` };
};

/** A bug of each fix's own review: both landings are held until they are resumed together. */
const BUG: CodeReviewFinding = {
  severity: "bug",
  file: RETRY_FILE,
  line: 1,
  message: "Look again",
  lens: "core",
  escape: "omission",
  criterion: null,
  suggestion: "Look again.",
};

/** A fake GitHub whose pull request check waits, once `gated`, until `open` is called. */
class GatedGitHub extends FakeGitHubImpl {
  gated = false;
  open: () => void = () => {};
  private readonly opened = new Promise<void>((resolve) => {
    this.open = resolve;
    // Never hang the test: a landing that never waits fails its assertions instead.
    setTimeout(resolve, 30_000).unref();
  });

  override pullRequestState(input: { pullRequest: string; repo: string }) {
    if (!this.gated) return super.pullRequestState(input);
    return Effect.flatMap(
      Effect.promise(() => this.opened),
      () => super.pullRequestState(input),
    );
  }
}

/** Replaces line `n` of the file in `cwd`. */
const editLine = (cwd: string, n: number) => {
  const path = join(cwd, RETRY_FILE);
  const lines = readFileSync(path, "utf8").split("\n");
  lines[n - 1] = `export const line${n} = ${n * 100}; // fixed`;
  writeFileSync(path, lines.join("\n"));
};

it(
  "lands two fixes of one run one after the other, each finding recorded and commented once",
  { timeout: 120_000 },
  async () => {
    run = await buildReviewedRun({
      pullRequest: PULL_REQUEST,
      findings: [finding("F2", 2), finding("F5", 10)],
    });
    const w = run;
    writeFileSync(join(w.worktree, RETRY_FILE), `${LINES.join("\n")}\n`);
    boundedOutput("git", ["commit", "-q", "-am", "chore: twelve lines"], {
      boundMs: GIT_BOUND_MS,
      cwd: w.worktree,
    });
    const start = w.finalTip();

    const github = new GatedGitHub();
    const shared = { impl: github, layer: Layer.succeed(GitHub, github) };
    const first = await startFix(
      w,
      fixFakes({ review: [BUG], github: shared, edit: (cwd) => editLine(cwd, 2) }),
      ["F2"],
    );
    const second = await startFix(
      w,
      fixFakes({ review: [BUG], github: shared, edit: (cwd) => editLine(cwd, 10) }),
      ["F5"],
    );
    expect([first.landing.kind, second.landing.kind]).toEqual(["held", "held"]);
    expect(w.finalTip()).toBe(start);

    const config = w.loaded().config;
    const said: string[] = [];
    const land = (fix: { readonly runFolder: string; readonly shortName: string }) => {
      const output = {
        log: () => {},
        error: () => {},
        warn: (line: string) => {
          said.push(line);
          if (line.includes("waiting for the landing")) github.open();
        },
      };
      return withRunLock(
        runKey(w.namespace, fix.shortName),
        resumeLanding({
          runFolder: fix.runFolder,
          config,
          home: w.home,
          reachedReview: null,
          output,
        }),
      ).pipe(
        Effect.provide(makeRepoRootedFileSystemLayer(config)),
        Effect.provide(makeNodeGitLayer({ repoRoot: config.repoRoot })),
        Effect.provide(shared.layer),
        Effect.provide(fixFakes().shell.layer),
        // One lock adapter each, as two processes would have.
        Effect.provide(makeNodeLockLayer(config.stateRoot)),
        Effect.provide(NoopSystemTelemetryLayer),
      );
    };

    github.gated = true;
    const answers = await Effect.runPromise(
      Effect.all([land(first), land(second)], { concurrency: "unbounded" }),
    );

    expect(answers.map((answer) => answer.kind)).toEqual(["landing", "landing"]);
    const kinds = answers.map((answer) => (answer.kind === "landing" ? answer.landing.kind : null));
    expect(kinds).toEqual(["landed", "landed"]);

    // One landing waited for the other, and said so once.
    const waits = said.filter((line) => line.includes("waiting for the landing"));
    expect(waits).toEqual([
      `[phax] waiting for the landing on ${w.qualifiedName}: its lock is held by pid ${process.pid}`,
    ]);

    // The root's first-parent history ends with one fix after the other, on the start tip.
    const log = w
      .git("log", "--first-parent", "--format=%H %P", "-3", w.finalBranch)
      .trim()
      .split("\n")
      .map((line) => line.split(" "));
    expect(log[2]?.[0]).toBe(start);
    expect(log[1]?.[1]).toBe(start);
    expect(log[0]?.[1]).toBe(log[1]?.[0]);
    const findingsOf = (sha: string | undefined) =>
      w
        .git("log", "-1", "--format=%(trailers:key=Finding,valueonly)", sha ?? "")
        .trim()
        .split("\n");
    expect([findingsOf(log[0]?.[0]), findingsOf(log[1]?.[0])].flat().toSorted()).toEqual([
      "F2",
      "F5",
    ]);
    // Both changes are in the final worktree, which follows its branch.
    const text = readFileSync(join(w.worktree, RETRY_FILE), "utf8");
    expect(text).toContain("export const line2 = 200; // fixed");
    expect(text).toContain("export const line10 = 1000; // fixed");

    // Each finding has exactly one fate, and exactly one comment.
    const listed = await Effect.runPromise(
      listRunFindings({ ref: w.shortName, config, home: w.home }).pipe(
        Effect.provide(Layer.mergeAll(NodeFileSystemLayer, makeNodeGitLayer())),
      ),
    );
    for (const id of ["F2", "F5"]) {
      const entry = listed.document.findings.find((each) => each.id === id);
      expect(entry?.fate).toBe("fixed");
      expect(entry?.history.filter((each) => each.fate === "fixed")).toHaveLength(1);
      expect(
        github.calls.filter(
          (call) => call.method === "commentOnPullRequest" && call.body.includes(`${id} fixed`),
        ),
      ).toHaveLength(1);
    }
    expect(github.calls.filter((call) => call.method === "createPullRequest")).toEqual([]);
  },
);
