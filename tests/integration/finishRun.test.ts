// What `--finish` does to `phax run` and `phax do` beyond the dry run's finish value: the gate and
// the security stay where they were, an undefined finish creates nothing, and at the end of a run
// the reviews and the publication follow the applied settings. Each test runs over its own do world
// (tests/fixtures/do/doRunWorld.ts): a temporary repository and an isolated phax home, the finish
// tests' phax.json keys (tests/fixtures/finish/finishRepo.ts) laid over it with `setConfig`, the
// fake backend, GitHub and shell, and real git. `phax run` runs on a program of its own over the
// same repository and fakes; no real provider or GitHub is called.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { Effect, Layer } from "effect";
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runner } from "../../src/cli/commandLibrary/commander/index.js";
import { memoryIo } from "../../src/cli/commandLibrary/contract/conformance/memoryIo.js";
import { defineProgram } from "../../src/cli/commandLibrary/contract/index.js";
import { readReviewInstructionsForRun } from "../../src/cli/commands/bundledInstructions.js";
import { phaxProgram } from "../../src/cli/definitions/program.js";
import { makeRunCommand } from "../../src/cli/definitions/run.js";
import { RunAnswer } from "../../src/cli/definitions/runOutcome.js";
import { FakeFileSystemImpl } from "../../src/infra/fakes/fs.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { makeNodeLockLayer } from "../../src/infra/lock.js";
import { FileSystem } from "../../src/ports/fs.js";
import { Lock } from "../../src/ports/lock.js";
import type { OutputPort } from "../../src/ports/output.js";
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

// A loose plan that deterministic extraction reads, under the do world's `docs` profile.
const PLAN_MD = `---
status: Approved
source-spec: null
---
# Export docs

## Gate profile

\`docs\`

## Required commands

- (none)

## phase-01 — Export docs {#phase-01-export-docs}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

### Planned files to create

- (none)

### Planned files to edit

- \`docs/export.md\`

### Optional files that may be edited

- (none)

### Commit subject

docs(export): document the export

### Commit body

Documents the export.
`;

const EXPORT = "src/app/exportInvoices.ts";
const EXPORT_DOC = "docs/export.md";

/** The task the run tests give: create the export use case and edit its doc. */
const TASK = {
  plannedFilesToCreate: [EXPORT],
  plannedFilesToEdit: [EXPORT_DOC],
  optionalFilesToEdit: [],
} as const;

/** The files a phase of a run in review keeps in its folder and its record. */
const PHASE_FILES = ["file-reconciliation.json", "phase-handoff.json", "phase-handoff.md"] as const;

/** A call with nothing on stdin and no terminal: a script's. */
const headless = { terminal: false } as const;

let world: DoRunWorld;
beforeEach(() => {
  world = makeDoRunWorld();
  writeFileSync(join(world.repo.repoDir, "plan.md"), PLAN_MD);
  appendFileSync(join(world.repo.repoDir, ".git", "info", "exclude"), "plan.md\n");
});
afterEach(() => {
  vi.restoreAllMocks();
  world.dispose();
});

/** `phax <argv>` with `phax run` on the runner, from the do world's repository, over fakes. */
async function runCall(argv: ReadonlyArray<string>) {
  const deps = {
    backendLayer: makeFakeBackend().layer,
    githubLayer: makeFakeGitHub().layer,
    shellLayer: makeFakeShell().layer,
  };
  const program = defineProgram({
    name: "phax",
    version: phaxProgram.version,
    messageFormat: phaxProgram.messageFormat,
    exits: phaxProgram.exits,
    refusalHint: "Run `phax --help` for usage.",
    ...(phaxProgram.env === undefined ? {} : { env: phaxProgram.env }),
    ...(phaxProgram.preflight === undefined ? {} : { preflight: phaxProgram.preflight }),
    commands: [makeRunCommand(deps)],
  });
  const memory = memoryIo({ argv, stdin: "", stdinIsTerminal: false });
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(world.repo.repoDir);
  try {
    const code = await Effect.runPromise(runner.run(program, memory.io));
    return { code, stdout: memory.out(), stderr: memory.err() };
  } finally {
    cwd.mockRestore();
  }
}

/** The --json answer's dry-run report, whichever command answered it. */
function reportOf(stdout: string): Readonly<Record<string, unknown>> {
  const { outcome } = Schema.decodeUnknownSync(RunAnswer)(JSON.parse(stdout));
  if (outcome.kind !== "dry-run" && outcome.kind !== "do-dry-run") {
    throw new Error(`not a dry run: ${outcome.kind}`);
  }
  return outcome.report;
}

/** The report without its finish: what a finish must leave as it is. */
function withoutFinish(report: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const { finish: _finish, ...rest } = report;
  return rest;
}

/** The run folder the call created. */
function runOf(result: DoRunCallResult): string {
  expect(result.run, `the call created no run folder\n${result.stderr}`).toBeDefined();
  return result.run ?? "";
}

/** The kind of every review session the fake backend started: its stream file's name. */
const reviewSessions = (): ReadonlyArray<string> =>
  world.backend.runCalls
    .map(({ options }) => basename(options.outputJsonlPath ?? ""))
    .filter((name) => name.includes("review"));

const ranCodeReview = (): boolean =>
  reviewSessions().some((name) => name.startsWith("code-review"));
const ranComplianceReview = (): boolean =>
  reviewSessions().some((name) => name.startsWith("compliance-review"));

/** `phax do --task task.json --finish <id> --by operator --json`, the agent doing the task. */
function doUnder(finish: string): Promise<DoRunCallResult> {
  world.repo.writeTask(world.repo.taskDocument(TASK));
  world.agentWrites({ create: [EXPORT], edit: [EXPORT_DOC] });
  return world.call(
    ["do", "--task", "task.json", "--finish", finish, "--by", "operator", "--json"],
    headless,
  );
}

/** The kind of the --json answer's outcome. */
const outcomeKind = (stdout: string): string =>
  Schema.decodeUnknownSync(RunAnswer)(JSON.parse(stdout)).outcome.kind;

describe("--finish on phax run and phax do", { timeout: 120_000 }, () => {
  // protection-unchanged
  it("leaves the gate, the security mode and the agent commands of the dry run as they were", async () => {
    world.setConfig(finishKeys());

    const base = await runCall(["run", "--plan", "plan.md", "--dry-run", "--json"]);
    expect(base.code, base.stderr).toBe(0);
    const light = await runCall([
      "run",
      "--plan",
      "plan.md",
      "--finish",
      "light",
      "--dry-run",
      "--json",
    ]);
    expect(light.code, light.stderr).toBe(0);

    const before = reportOf(base.stdout);
    const after = reportOf(light.stdout);
    for (const key of [
      "gateProfileId",
      "gateCommands",
      "partialPrefixes",
      "securityMode",
      "agentCommands",
      "setupCommands",
      "cleanupCommands",
    ]) {
      expect(after[key], key).toEqual(before[key]);
    }
    // Field by field, the whole report but the finish.
    expect(withoutFinish(after)).toEqual(withoutFinish(before));
    expect(after["finish"]).not.toEqual(before["finish"]);

    // The same for a task's dry run: its gate profile, its steps and its security.
    world.repo.writeTask(world.repo.taskDocument(TASK));
    const doArgs = ["do", "--task", "task.json", "--by", "operator", "--dry-run", "--json"];
    const doBase = await world.call(doArgs, headless);
    expect(doBase.code, doBase.stderr).toBe(0);
    const doLight = await world.call([...doArgs, "--finish", "light"], headless);
    expect(doLight.code, doLight.stderr).toBe(0);
    expect(withoutFinish(reportOf(doLight.stdout))).toEqual(withoutFinish(reportOf(doBase.stdout)));
  });

  // protection-unchanged: no dry-run report names the protected paths, so they are read where the
  // run gives them to the phase's session, from the one list its gate also checks.
  it("protects the same paths in a run under a finish as in a run without one", async () => {
    world.setConfig(finishKeys({ publish: { auto: false } }));
    const protectedOf = async (...finish: ReadonlyArray<string>) => {
      const from = world.backend.runCalls.length;
      world.repo.writeTask(world.repo.taskDocument(TASK));
      world.agentWrites({ create: [EXPORT], edit: [EXPORT_DOC] });
      const result = await world.call(
        ["do", "--task", "task.json", ...finish, "--by", "operator"],
        headless,
      );
      expect(result.code, result.stderr).toBe(0);
      return world.backend.runCalls[from]?.options.protectedPaths;
    };

    const base = await protectedOf();
    expect(base?.map(({ glob }) => glob)).toContain("pnpm-lock.yaml");
    expect(await protectedOf("--finish", "light")).toEqual(base);
  });

  // undefined-profile
  it("refuses phax run --finish tiny with exit 2, creating no run folder", async () => {
    world.setConfig(finishKeys());

    const result = await runCall(["run", "--plan", "plan.md", "--finish", "tiny"]);
    expect(result.code, result.stderr).toBe(2);
    expect(result.stderr).toContain(
      'finish "tiny" is not defined in phax.json (defined: light, push-only)',
    );
    expect(result.stderr).toContain("  no worktree was created");
    expect(world.runFolders()).toEqual([]);
    expect(world.repo.created()).toEqual(NOTHING_CREATED);
  });

  // profile-skips-and-keeps
  it("runs a do task under light with the code review, without the compliance review or a push", async () => {
    world.setConfig(finishKeys());
    world.addOrigin();
    const remoteBefore = world.git("ls-remote", "origin");

    const result = await doUnder("light");
    expect(result.code, result.stderr).toBe(0);
    expect(outcomeKind(result.stdout)).toBe("review_open");

    expect(ranCodeReview()).toBe(true);
    expect(ranComplianceReview()).toBe(false);
    // Nothing pushed: the bare remote holds what it held.
    expect(world.git("ls-remote", "origin")).toBe(remoteBefore);

    // The reconciliation, the handoff and the record, as a run without a finish keeps them.
    const run = runOf(result);
    expect(world.runJson(run, "run-status.json")["state"]).toBe("review_open");
    const record = world.recordFiles(run);
    for (const name of PHASE_FILES) {
      expect(world.phaseFile(run, name), name).toBeDefined();
      expect(record[name], name).toBe(world.phaseFile(run, name));
    }
  });

  // no-profile-is-base
  it("records a do run without --finish as a null finish, every setting from the project", async () => {
    world.setConfig(finishKeys());
    world.addOrigin();
    world.repo.writeTask(world.repo.taskDocument(TASK));
    world.agentWrites({ create: [EXPORT], edit: [EXPORT_DOC] });

    const result = await world.call(
      ["do", "--task", "task.json", "--by", "operator", "--json"],
      headless,
    );
    expect(result.code, result.stderr).toBe(0);

    const run = runOf(result);
    expect(world.runJson(run, "run-status.json")["finish"]).toEqual({
      id: null,
      complianceReview: { value: true, source: "project" },
      codeReview: { value: true, source: "project" },
      publish: { value: "pull-request", source: "project" },
      leftOut: [],
    });
    const manifest = JSON.parse(world.recordFiles(run)["record.json"] ?? "{}");
    expect(manifest["finish"]).toEqual({ id: null });
  });

  it("records a run under light with the settings it sets and the steps it leaves out", async () => {
    world.setConfig(finishKeys());
    world.addOrigin();

    const result = await doUnder("light");
    expect(result.code, result.stderr).toBe(0);

    const run = runOf(result);
    expect(world.runJson(run, "run-status.json")["finish"]).toEqual({
      id: "light",
      complianceReview: { value: false, source: "finish" },
      codeReview: { value: true, source: "project" },
      publish: { value: "none", source: "finish" },
      leftOut: ["compliance-review", "pull-request"],
    });
    // The phase record names the finish, and only its id.
    const manifest = JSON.parse(world.recordFiles(run)["record.json"] ?? "{}");
    expect(manifest["finish"]).toEqual({ id: "light" });
    const keys = Object.keys(manifest);
    expect(keys[keys.indexOf("gateProfile") + 1]).toBe("finish");
  });

  it("runs the code review a finish turns on over a project that has it off", async () => {
    world.setConfig(
      finishKeys({
        review: { compliance: { enabled: true }, code: { enabled: false } },
        publish: { auto: false },
        finishes: { reviewed: { codeReview: true } },
      }),
    );

    const result = await doUnder("reviewed");
    expect(result.code, result.stderr).toBe(0);
    expect(outcomeKind(result.stdout)).toBe("review_open");
    expect(ranCodeReview()).toBe(true);
    expect(result.stderr).not.toContain("code review not run");
  });

  it("runs the compliance review a finish turns on over a project that has it off", async () => {
    world.setConfig(
      finishKeys({
        review: { compliance: { enabled: false }, code: { enabled: false } },
        publish: { auto: false },
        finishes: { reviewed: { complianceReview: true } },
      }),
    );

    const result = await doUnder("reviewed");
    expect(result.code, result.stderr).toBe(0);
    expect(outcomeKind(result.stdout)).toBe("review_open");
    expect(ranComplianceReview()).toBe(true);
  });

  it("reads no review instructions and runs no code review a finish turns off", async () => {
    world.setConfig(
      finishKeys({
        publish: { auto: false },
        finishes: { unreviewed: { codeReview: false } },
      }),
    );

    const result = await doUnder("unreviewed");
    expect(result.code, result.stderr).toBe(0);
    expect(outcomeKind(result.stdout)).toBe("review_open");
    expect(ranCodeReview()).toBe(false);
    expect(ranComplianceReview()).toBe(true);
    expect(result.stderr).not.toContain("code review not run");

    // Off, the read touches no file and prints nothing; on, the same recorder sees it read.
    const reads: string[] = [];
    const warnings: string[] = [];
    class RecordingFileSystem extends FakeFileSystemImpl {
      override readText(path: string) {
        reads.push(path);
        return super.readText(path);
      }
    }
    const out: OutputPort = {
      log: () => undefined,
      warn: (text) => {
        warnings.push(text);
      },
      error: (text) => {
        warnings.push(text);
      },
    };
    const read = (codeReview: boolean) =>
      Effect.runPromise(
        readReviewInstructionsForRun(codeReview, out).pipe(
          Effect.provide(Layer.succeed(FileSystem, new RecordingFileSystem())),
        ),
      );

    expect(await read(false)).toBeUndefined();
    expect(reads).toEqual([]);
    expect(warnings).toEqual([]);

    expect(await read(true)).toBeUndefined();
    expect(reads.length).toBeGreaterThan(0);
    expect(warnings.join("\n")).toContain("code review not run");
  });
});

/** The --json answer of a run that reached review. */
function reviewOf(stdout: string) {
  const { outcome } = Schema.decodeUnknownSync(RunAnswer)(JSON.parse(stdout));
  if (outcome.kind !== "review_open") throw new Error(`not in review: ${outcome.kind}`);
  return outcome;
}

/** The command lines of the answer's next steps that phax can write whole. */
const nextLines = (stdout: string): ReadonlyArray<string> =>
  reviewOf(stdout).next.flatMap(({ argv }) => (argv === null ? [] : [argv.join(" ")]));

/** The run's short name: its folder is `<namespace>.<short name>`. */
const shortOf = (run: string): string => run.slice(run.lastIndexOf(".") + 1);

/** The bodies of the pull requests the fake GitHub was asked to open, in order. */
const pullRequestBodies = (): ReadonlyArray<string> =>
  world.github.calls.flatMap((call) =>
    call.method === "createPullRequest" ? [readFileSync(call.bodyFile, "utf8")] : [],
  );

/** The branches the bare remote holds, by name. */
const remoteBranches = (): ReadonlyArray<string> =>
  world
    .git("ls-remote", "--heads", "origin")
    .split("\n")
    .flatMap((line) => {
      const ref = line.split("\t")[1];
      return ref === undefined ? [] : [ref.replace("refs/heads/", "")];
    });

describe(
  "what a finish left out, named at start, in review and on the pull request",
  { timeout: 120_000 },
  () => {
    // no-profile-is-base
    it("runs both reviews of a do run without --finish, pushes its branch and opens a pull request", async () => {
      world.setConfig(finishKeys());
      world.addOrigin();
      world.repo.writeTask(world.repo.taskDocument(TASK));
      world.agentWrites({ create: [EXPORT], edit: [EXPORT_DOC] });

      const result = await world.call(
        ["do", "--task", "task.json", "--by", "operator", "--json"],
        headless,
      );
      expect(result.code, result.stderr).toBe(0);

      expect(ranCodeReview()).toBe(true);
      expect(ranComplianceReview()).toBe(true);
      const run = runOf(result);
      expect(remoteBranches()).toContain(world.phaseJson(run, "status.json")["branchName"]);
      expect(pullRequestBodies()).toHaveLength(1);
      expect(reviewOf(result.stdout).finish.id).toBeNull();
      expect(result.stderr).not.toContain("[phax] finish:");
      expect(result.stderr).not.toContain("In review:");
    });

    // visible-everywhere, skipped-offered
    it("names light and what it left out at start, in the final report, the answer and the text", async () => {
      world.setConfig(finishKeys());
      world.addOrigin();

      const result = await doUnder("light");
      expect(result.code, result.stderr).toBe(0);
      const run = runOf(result);
      const short = shortOf(run);

      expect(result.stderr).toContain(
        "[phax] finish: light — skipping the compliance review, publishing nothing",
      );
      const report = world.runFile(run, "final-report.md") ?? "";
      expect(report).toContain("- **Finish**: light");
      expect(report).toContain("- **Left out by the finish**: compliance review · pull request");

      const review = reviewOf(result.stdout);
      expect(review.finish).toEqual(world.runJson(run, "run-status.json")["finish"]);
      expect(nextLines(result.stdout)).toEqual(
        expect.arrayContaining([`phax review-compliance ${short}`, `phax publish-pr ${short}`]),
      );
      expect(nextLines(result.stdout)).not.toContain(`phax review-code ${short} --headless`);
      expect(result.stderr).toContain(`In review: ${run} (finish light)`);
      expect(result.stderr).toContain("  left out by the finish: compliance review · pull request");
      expect(result.stderr).toContain(`phax review-compliance ${short}`);
      expect(result.stderr).toContain(`phax publish-pr ${short}`);
      expect(pullRequestBodies()).toEqual([]);
    });

    // push-only
    it("pushes the branch of phax run --finish push-only and opens no pull request", async () => {
      world.setConfig(finishKeys());
      world.addOrigin();
      world.agentWrites({ edit: [EXPORT_DOC] });

      const result = await world.call(
        ["run", "--plan", "plan.md", "--finish", "push-only", "--json"],
        headless,
      );
      expect(result.code, result.stderr).toBe(0);
      const run = runOf(result);

      const finalBranch = world.phaseJson(run, "status.json")["branchName"];
      expect(remoteBranches()).toContain(finalBranch);
      expect(pullRequestBodies()).toEqual([]);
      expect(world.runJson(run, "publication.json")).toMatchObject({
        pushStatus: "pushed",
        prStatus: "not_attempted",
      });
      expect(result.stderr).toContain(
        "[phax] finish: push-only — skipping the code review, pushing without a pull request",
      );
      expect(nextLines(result.stdout)).toEqual(
        expect.arrayContaining([
          `phax publish-pr ${shortOf(run)}`,
          `phax review-code ${shortOf(run)} --headless`,
        ]),
      );
    });

    // unreviewed-pr-body
    it("notes on the pull request the code review a finish turned off, naming the finish", async () => {
      world.setConfig(finishKeys({ finishes: { "no-code-review": { codeReview: false } } }));
      world.addOrigin();

      const result = await doUnder("no-code-review");
      expect(result.code, result.stderr).toBe(0);
      const short = shortOf(runOf(result));

      expect(ranCodeReview()).toBe(false);
      const [body, ...others] = pullRequestBodies();
      expect(others).toEqual([]);
      expect(body).toContain(
        `> Not reviewed: code review (finish \`no-code-review\` turned it off). Run \`phax review-code ${short} --headless\` to review it.`,
      );
      expect(body).not.toContain("Not reviewed: compliance review");
    });

    it("notes no code review on a pull request opened after that review was run by hand", async () => {
      world.setConfig(finishKeys({ finishes: { quiet: { codeReview: false, publish: "none" } } }));
      world.addOrigin();
      const run = runOf(await doUnder("quiet"));
      expect(ranCodeReview()).toBe(false);

      // The review by hand found nothing: its file is all it leaves.
      writeFileSync(join(world.runPath(run), "code-review.json"), "{}");
      const published = await world.call(["publish-pr", shortOf(run)], headless);
      expect(published.code, published.stderr).toBe(0);
      const [body] = pullRequestBodies();
      expect(body).toBeDefined();
      expect(body).not.toContain("Not reviewed");
    });

    it("offers a left-out review of a run in review until it has run", async () => {
      const both = { complianceReview: false, codeReview: false, publish: "none" };
      world.setConfig(finishKeys({ finishes: { quiet: both } }));
      world.addOrigin();
      const run = runOf(await doUnder("quiet"));
      const short = shortOf(run);
      const compliance = `phax review-compliance ${short}`;
      const code = `phax review-code ${short} --headless`;
      const offered = async (): Promise<ReadonlyArray<string>> => {
        const { stdout } = await world.call(["resume", short, "--json"], headless);
        const { outcome } = Schema.decodeUnknownSync(RunAnswer)(JSON.parse(stdout));
        if (outcome.kind !== "already-in-review") throw new Error(`not in review: ${stdout}`);
        return outcome.next
          .flatMap(({ argv }) => (argv === null ? [] : [argv.join(" ")]))
          .filter((line) => line === compliance || line === code);
      };

      expect(await offered()).toEqual([compliance, code]);
      writeFileSync(join(world.runPath(run), "compliance-review.json"), "{}");
      expect(await offered()).toEqual([code]);
    });

    // project-off-unchanged
    it("announces nowhere a code review the project itself turns off", async () => {
      world.setConfig(
        finishKeys({ review: { compliance: { enabled: true }, code: { enabled: false } } }),
      );
      world.addOrigin();
      world.repo.writeTask(world.repo.taskDocument(TASK));
      world.agentWrites({ create: [EXPORT], edit: [EXPORT_DOC] });

      const result = await world.call(
        ["do", "--task", "task.json", "--by", "operator", "--json"],
        headless,
      );
      expect(result.code, result.stderr).toBe(0);
      const short = shortOf(runOf(result));

      expect(ranCodeReview()).toBe(false);
      expect(result.stderr).not.toContain("[phax] finish:");
      expect(result.stderr).not.toContain("left out by the finish");
      expect(nextLines(result.stdout)).not.toContain(`phax review-code ${short} --headless`);
      const [body] = pullRequestBodies();
      expect(body).toBeDefined();
      expect(body).not.toContain("Not reviewed");
    });
  },
);

/** A do task started under `finish`, paused by a usage limit in its phase turn: its run folder. */
async function pausedUnder(finish: string): Promise<string> {
  world.repo.writeTask(world.repo.taskDocument(TASK));
  world.agentWrites({ create: [EXPORT], edit: [EXPORT_DOC] });
  world.rateLimitOnce();
  const paused = await world.call(
    ["do", "--task", "task.json", "--finish", finish, "--by", "operator"],
    headless,
  );
  expect(paused.code, paused.stderr).toBe(8);
  const run = runOf(paused);
  expect(world.runJson(run, "run-status.json")["state"]).toBe("rate_limited");
  return run;
}

describe("phax resume under the finish the run recorded", { timeout: 120_000 }, () => {
  // resume-keeps-profile
  it("re-applies a changed finish on --reload-config, rewrites the record and follows it", async () => {
    world.setConfig(finishKeys());
    world.addOrigin();
    const run = await pausedUnder("light");
    // light now leaves out only the code review: the compliance review and the pull request are
    // the project's again.
    world.setConfig(finishKeys({ finishes: { light: { codeReview: false } } }));

    // Both the preview and the resume show the settings the reloaded phax.json gives.
    const applied =
      "finish: light (as the reloaded phax.json defines it)\n" +
      "  compliance review: on (phax.json review.compliance.enabled) · code review: off (finish light)\n" +
      "  publish: pull-request (phax.json publish)\n";
    const preview = await world.call(
      ["resume", shortOf(run), "--dry-run", "--reload-config"],
      headless,
    );
    expect(preview.code, preview.stderr).toBe(0);
    expect(preview.stdout).toContain(applied);
    const resumed = await world.call(
      ["resume", shortOf(run), "--yes", "--reload-config"],
      headless,
    );
    expect(resumed.code, resumed.stderr).toBe(0);
    expect(resumed.stdout).toContain(applied);

    expect(world.runJson(run, "run-status.json")["finish"]).toEqual({
      id: "light",
      complianceReview: { value: true, source: "project" },
      codeReview: { value: false, source: "finish" },
      publish: { value: "pull-request", source: "project" },
      leftOut: ["code-review"],
    });
    expect(ranComplianceReview()).toBe(true);
    expect(ranCodeReview()).toBe(false);
    expect(pullRequestBodies()).toHaveLength(1);
  });

  it("changes nothing of a run another process holds when a reload is asked for", async () => {
    world.setConfig(finishKeys());
    world.addOrigin();
    const run = await pausedUnder("light");
    const files = ["run-status.json", "config-snapshot.json"] as const;
    const before = files.map((name) => world.runFile(run, name));
    world.setConfig(finishKeys({ finishes: { light: { codeReview: false } } }));

    // This process holds the run's lock, as a live phax run would.
    const lock = Lock.pipe(Effect.provide(makeNodeLockLayer(world.repo.stateRoot)));
    await Effect.runPromise(Effect.flatMap(lock, (held) => held.acquire(run)));
    const resumed = await world.call(
      ["resume", shortOf(run), "--yes", "--reload-config"],
      headless,
    );
    expect(resumed.code, resumed.stderr).toBe(7);
    expect(files.map((name) => world.runFile(run, name))).toEqual(before);
  });

  // resume-keeps-profile
  it("runs the code review a recorded finish turns on over a project that has it off, after a pause", async () => {
    world.setConfig(
      finishKeys({
        review: { compliance: { enabled: true }, code: { enabled: false } },
        publish: { auto: false },
        finishes: { reviewed: { codeReview: true } },
      }),
    );
    const run = await pausedUnder("reviewed");
    expect(ranCodeReview()).toBe(false);

    const resumed = await world.call(["resume", shortOf(run), "--yes", "--json"], headless);
    expect(resumed.code, resumed.stderr).toBe(0);
    expect(outcomeKind(resumed.stdout)).toBe("review_open");
    expect(ranCodeReview()).toBe(true);
    expect(resumed.stderr).not.toContain("code review not run");
    expect(reviewOf(resumed.stdout).finish.id).toBe("reviewed");
  });
});
