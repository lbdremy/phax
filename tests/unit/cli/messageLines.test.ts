// The message lines of `--json`, written by the runner under phax's own format, hooks and memory
// Io: every kind starts with `$schema` and decodes, and an error's steps are its `next`. No
// refusal of phax has steps yet, so the commands here are the tests' own.
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Data, Effect, Result } from "effect";
import * as Schema from "effect/Schema";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runner } from "../../../src/cli/commandLibrary/commander/index.js";
import { memoryIo } from "../../../src/cli/commandLibrary/contract/conformance/memoryIo.js";
import {
  defineCommand,
  defineProgram,
  document,
  noSteps,
  reject,
  strip,
  type Command,
} from "../../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../../src/cli/definitions/program.js";
import { phaxStep } from "../../../src/domain/nextSteps/step.js";
import { decodeMessageLineFile } from "../../../src/schemas/messageLine.js";
import type { NextStep } from "../../../src/schemas/nextStep.js";
import { boundedOutput, GIT_BOUND_MS } from "../../helpers/boundedSpawn.js";
import { MESSAGE_FORMAT, messageLines } from "../../helpers/messageLines.js";
import { removeTempDir } from "../../helpers/tempGit.js";
import { initTestRepo } from "../../helpers/testRepo.js";

class Stopped extends Data.TaggedError("Stopped")<{ readonly runId: string }> {}

class Suggests extends Data.TaggedError("Suggests")<{
  readonly runId: string;
  readonly next: unknown;
}> {}

const DIGEST = `sha256:${"0".repeat(64)}`;
const RESUME = phaxStep(["resume", "my run", "--yes"], "Resume the run.", "operator");
const CHECK = phaxStep(["handoff", "check"], "Check the handoff.", "none");

const flags = reject(Schema.Struct({ force: Schema.optionalKey(Schema.Boolean) }));

/** A command that fails with `Stopped`, whose steps are what `next` says, or that lists none. */
const stopping = (
  next?: (
    error: Stopped,
    input: { readonly flags: { readonly force?: boolean } },
  ) => ReadonlyArray<NextStep>,
) =>
  defineCommand({
    name: "stop",
    summary: "Stop",
    input: { flags },
    output: strip(Schema.String),
    exits: { Stopped: 4 },
    run: () => Effect.fail(new Stopped({ runId: "my run" })),
    texts: { Stopped: ({ runId }) => `The run ${runId} stopped.` },
    ...(next === undefined ? {} : { next: { Stopped: next } }),
  });

/** A command that fails with an error holding its own `next` field. */
const suggesting = (next: unknown, declared?: () => ReadonlyArray<NextStep>) =>
  defineCommand({
    name: "suggest",
    summary: "Suggest",
    input: {},
    output: strip(Schema.String),
    exits: { Suggests: 4 },
    run: () => Effect.fail(new Suggests({ runId: "my run", next })),
    ...(declared === undefined ? {} : { next: { Suggests: declared } }),
  });

const noting = defineCommand({
  name: "note",
  summary: "Note",
  input: {},
  output: strip(Schema.String),
  exits: {},
  run: ({ progress }) => Effect.as(progress("Working."), "done"),
});

const writing = defineCommand({
  name: "write",
  summary: "Write",
  input: {},
  output: strip(Schema.String),
  exits: {},
  run: () => Effect.succeed("done"),
  document: () =>
    document("bytes\n", { written: [{ path: "beside.txt", format: null, digest: DIGEST }] }),
});

const dying = defineCommand({
  name: "die",
  summary: "Die",
  input: {},
  output: strip(Schema.String),
  exits: {},
  run: () => Effect.die(new Error("a bug")),
});

/** Runs `argv` against a program of one command, with phax's message format and its two hooks. */
async function run(command: Command, ...argv: ReadonlyArray<string>) {
  const { messageFormat, exits, nextFor, renderNext } = phaxProgram;
  const program = defineProgram({
    name: "phax",
    version: "1.0.0",
    messageFormat,
    exits,
    ...(nextFor === undefined ? {} : { nextFor }),
    ...(renderNext === undefined ? {} : { renderNext }),
    commands: [command],
  });
  const memory = memoryIo({ argv });
  const code = await Effect.runPromise(runner.run(program, memory.io));
  return { code, out: memory.out(), err: memory.err() };
}

const errorLine = (error: string, next: ReadonlyArray<unknown>) => ({
  kind: "error",
  error,
  exit: 4,
  fields: { runId: "my run" },
  next,
  written: [],
});

let base: string;
let phaseWorktree: string;

beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "phax-message-lines-")));
  const main = join(base, "repo");
  phaseWorktree = join(base, "phase-01");
  initTestRepo(main, { initialBranch: "main" });
  const git = (...args: string[]) =>
    boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: main });
  git("commit", "--quiet", "--allow-empty", "--no-verify", "-m", "init");
  git("worktree", "add", "--quiet", "-b", "phase-01", phaseWorktree);
  mkdirSync(join(phaseWorktree, ".phax-context"));
});

afterAll(() => {
  removeTempDir(base);
});

/** The suite itself may run inside a phase worktree, so each case says where its call is made. */
const calledFrom = (directory: string) => vi.spyOn(process, "cwd").mockReturnValue(directory);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a message line", () => {
  it.each([
    ["note", noting, ["note", "--json"]],
    ["written", writing, ["write", "--json"]],
    ["error", stopping(() => [RESUME, CHECK]), ["stop", "--json"]],
    ["refused", stopping(), ["stop", "--json", "--unknown"]],
    ["defect", dying, ["die", "--json"]],
  ] as const)("of kind %s starts with $schema and decodes", async (kind, command, argv) => {
    calledFrom(base);
    const { err } = await run(command, ...argv);
    const lines = err.trimEnd().split("\n");

    expect(lines).toHaveLength(1);
    const line: unknown = JSON.parse(lines[0] ?? "");
    expect(Object.entries(Object(line)).slice(0, 2)).toEqual([
      ["$schema", MESSAGE_FORMAT],
      ["kind", kind],
    ]);
    expect(decodeMessageLineFile(line)).toEqual(Result.succeed(line));
  });
});

describe("an error's next", () => {
  it("carries the steps its command declares, from the error and the decoded input", async () => {
    calledFrom(base);
    const command = stopping(({ runId }, input) => [
      phaxStep(
        ["resume", runId, ...(input.flags.force === true ? ["--force"] : [])],
        "Resume the run.",
        "operator",
      ),
    ]);
    const { code, err } = await run(command, "stop", "--json", "--force");

    expect(code).toBe(4);
    expect(messageLines(err)).toEqual([
      errorLine("Stopped", [
        {
          argv: ["phax", "resume", "my run", "--force"],
          why: "Resume the run.",
          approval: "operator",
        },
      ]),
    ]);
  });

  it.each([
    ["declares nothing", stopping()],
    ["declares noSteps", stopping(noSteps)],
  ])("is [] when the command %s", async (_name, command) => {
    calledFrom(base);
    const { err } = await run(command, "stop", "--json");

    expect(messageLines(err)).toEqual([errorLine("Stopped", [])]);
  });

  it("is the error's own next field, which its fields never hold", async () => {
    calledFrom(base);
    const { err } = await run(suggesting([CHECK]), "suggest", "--json");

    expect(messageLines(err)).toEqual([errorLine("Suggests", [CHECK])]);
  });

  it("is the command's declaration before the error's own next field", async () => {
    calledFrom(base);
    const { err } = await run(
      suggesting([CHECK], () => [RESUME]),
      "suggest",
      "--json",
    );

    expect(messageLines(err)).toEqual([errorLine("Suggests", [RESUME])]);
  });

  it("is [] when the error's own next field holds no steps", async () => {
    calledFrom(base);
    const { err } = await run(suggesting("phax resume"), "suggest", "--json");

    expect(messageLines(err)).toEqual([errorLine("Suggests", [])]);
  });
});

describe("without --json", () => {
  it("the steps follow the error's text on stderr, a person's approval said last", async () => {
    calledFrom(base);
    const { code, out, err } = await run(
      stopping(() => [RESUME, CHECK]),
      "stop",
    );

    expect(code).toBe(4);
    expect(out).toBe("");
    expect(err).toBe(
      [
        "The run my run stopped.",
        "help: phax resume 'my run' --yes",
        "      Resume the run. A person must agree first.",
        "help: phax handoff check",
        "      Check the handoff.",
        "",
      ].join("\n"),
    );
  });

  it("an error without steps writes its text alone", async () => {
    calledFrom(base);
    const { err } = await run(stopping(), "stop");

    expect(err).toBe("The run my run stopped.\n");
  });
});

describe("inside a phase worktree", () => {
  it("a step the guard refuses names the main checkout, one it allows keeps its command", async () => {
    calledFrom(phaseWorktree);
    const { err } = await run(
      stopping(() => [RESUME, CHECK]),
      "stop",
      "--json",
    );

    expect(messageLines(err)).toEqual([
      errorLine("Stopped", [
        {
          argv: null,
          why: "Resume the run. Run it from the main checkout: `phax resume 'my run' --yes`.",
          approval: "operator",
        },
        CHECK,
      ]),
    ]);
  });
});
