// What `phax do` adds to a run stays off a plan's run: a run `phax run` starts carries no
// `Run-Kind` trailer and no do-task.json or do-request.json, and `phax resume` of a plan's run
// answers no `handoff` key. The world is tests/fixtures/do/doRepo.ts's repository with `phax run`
// and `phax resume` on the runner's memory Io, over the fake backend, GitHub and shell and real
// git, and a plan.md that deterministic extraction reads.
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Result } from "effect";
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runner } from "../../src/cli/commandLibrary/commander/index.js";
import { memoryIo } from "../../src/cli/commandLibrary/contract/conformance/memoryIo.js";
import { defineProgram } from "../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../src/cli/definitions/program.js";
import { makeResumeCommand } from "../../src/cli/definitions/resume.js";
import { makeRunCommand } from "../../src/cli/definitions/run.js";
import { RunAnswer } from "../../src/cli/definitions/runOutcome.js";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { type FakeBackendImpl, makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { boundedOutput, GIT_BOUND_MS } from "../helpers/boundedSpawn.js";
import { type DoRepo, makeDoRepo } from "../fixtures/do/doRepo.js";

// A temporary home for the modules that compute their ~/.phax paths.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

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

const StatusJson = Schema.Struct({ commitHash: Schema.String });

let repo: DoRepo;
let backend: FakeBackendImpl;
/** `phax run` and `phax resume` over these fake layers. */
const makeProgram = (deps: Parameters<typeof makeRunCommand>[0]) =>
  defineProgram({
    name: "phax",
    version: phaxProgram.version,
    messageFormat: phaxProgram.messageFormat,
    exits: phaxProgram.exits,
    refusalHint: "Run `phax --help` for usage.",
    ...(phaxProgram.env === undefined ? {} : { env: phaxProgram.env }),
    ...(phaxProgram.preflight === undefined ? {} : { preflight: phaxProgram.preflight }),
    commands: [makeRunCommand(deps), makeResumeCommand(deps)],
  });

let program: ReturnType<typeof makeProgram>;

const git = (...args: ReadonlyArray<string>): string =>
  boundedOutput("git", [...args], { boundMs: GIT_BOUND_MS, cwd: repo.repoDir });

async function call(argv: ReadonlyArray<string>) {
  const memory = memoryIo({ argv, stdin: "", stdinIsTerminal: false });
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(repo.repoDir);
  try {
    const code = await Effect.runPromise(runner.run(program, memory.io));
    return { code, stdout: memory.out(), stderr: memory.err() };
  } finally {
    cwd.mockRestore();
  }
}

const runPath = (run: string): string => join(repo.stateRoot, "runs", run);

beforeEach(() => {
  repo = makeDoRepo();
  writeFileSync(join(repo.repoDir, "plan.md"), PLAN_MD);
  appendFileSync(join(repo.repoDir, ".git", "info", "exclude"), "plan.md\n");
  const fakeBackend = makeFakeBackend();
  backend = fakeBackend.impl;
  for (let i = 0; i < 4; i++) {
    backend.addRunResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId(`session-phase-${i}`)),
      outputPath: "",
      finalText: "done",
    });
  }
  for (let i = 0; i < 8; i++) {
    backend.addResumeResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId(`session-resume-${i}`)),
      outputPath: "",
      finalText: "",
    });
  }
  backend.setAutoHandoffContent("The export is documented.");
  backend.setOnRunAgent((_prompt, options) => {
    const doc = join(options.cwd, "docs", "export.md");
    writeFileSync(doc, `${readFileSync(doc, "utf8")}Edited by the agent.\n`);
  });
  const deps = {
    backendLayer: fakeBackend.layer,
    githubLayer: makeFakeGitHub().layer,
    shellLayer: makeFakeShell().layer,
  };
  program = makeProgram(deps);
});

afterEach(() => {
  vi.restoreAllMocks();
  repo.dispose();
});

describe("a plan's run, beside phax do", { timeout: 120_000 }, () => {
  it("carries no Run-Kind trailer and no do files", async () => {
    const result = await call(["run", "--plan", "plan.md", "--json"]);
    expect(result.code, result.stderr).toBe(0);

    const [run] = readdirSync(join(repo.stateRoot, "runs"));
    expect(run).toBeDefined();
    const folder = runPath(run ?? "");
    for (const name of ["do-task.json", "do-request.json"]) {
      expect(existsSync(join(folder, name)), name).toBe(false);
      expect(existsSync(join(folder, "phase-01", name)), name).toBe(false);
    }
    const { commitHash } = Schema.decodeUnknownSync(StatusJson)(
      JSON.parse(readFileSync(join(folder, "phase-01", "status.json"), "utf8")),
    );
    const body = git("log", "-1", "--format=%B", commitHash);
    expect(body).toContain("Gate-Log:");
    expect(body).not.toMatch(/^Run-Kind:/m);

    const outcome = Schema.decodeUnknownSync(RunAnswer)(JSON.parse(result.stdout)).outcome;
    expect(outcome.kind).toBe("review_open");
    expect(outcome).not.toHaveProperty("handoff");
    expect(outcome).not.toHaveProperty("handoffGaps");
  });

  it("resumes with no handoff key in its review_open answer", async () => {
    backend.failRunWithRateLimit(backend.runIdx, { kind: "rate_limit" });
    const paused = await call(["run", "--plan", "plan.md"]);
    expect(paused.code, paused.stderr).toBe(8);
    const [run] = readdirSync(join(repo.stateRoot, "runs"));
    expect(run).toBeDefined();

    const resumed = await call(["resume", (run ?? "").replace(/^acme\./, ""), "--yes", "--json"]);
    expect(resumed.code, resumed.stderr).toBe(0);
    const outcome = Schema.decodeUnknownSync(RunAnswer)(JSON.parse(resumed.stdout)).outcome;
    expect(outcome.kind).toBe("review_open");
    expect(outcome).not.toHaveProperty("handoff");
    expect(outcome).not.toHaveProperty("handoffGaps");
  });
});
