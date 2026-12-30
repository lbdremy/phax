// What `--finish` does to `phax run` and `phax do` beyond the dry run's finish value: the gate and
// the security stay where they were, an undefined finish creates nothing, and at the end of a run
// the reviews and the publication follow the applied settings. Each test runs over its own do world
// (tests/fixtures/do/doRunWorld.ts): a temporary repository and an isolated phax home, the finish
// tests' phax.json keys (tests/fixtures/finish/finishRepo.ts) laid over it with `setConfig`, the
// fake backend, GitHub and shell, and real git. `phax run` runs on a program of its own over the
// same repository and fakes; no real provider or GitHub is called.
import { appendFileSync, writeFileSync } from "node:fs";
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
import { FileSystem } from "../../src/ports/fs.js";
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
