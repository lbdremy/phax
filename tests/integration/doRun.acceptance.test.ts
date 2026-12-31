// What a `phax do` run does once it is named: acceptance tests of the spec phax-do, frozen against
// src/cli/definitions/do.ts as phase-04 left it (it stops before naming the run) and passed by the
// plan's phase-06. Each call runs through the runner's memory Io with the fake backend, GitHub and
// shell over real git (tests/fixtures/do/doRunWorld.ts), and each test asserts the exit code
// first, then the run folder, the phase folder, the record, the phase commit or the answer.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Result } from "effect";
import * as Schema from "effect/Schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RunAnswer } from "../../src/cli/definitions/runOutcome.js";
import { PHASE_MODEL_POLICY } from "../../src/domain/routing/phaseModelPolicy.js";
import { DoRequestFileSchema } from "../../src/schemas/doRequest.js";
import { currentSchemaUrl, readPhaxPlanFile } from "../../src/schemas/persisted.js";
import { GATE_PROFILES, OPERATOR } from "../fixtures/do/doRepo.js";
import {
  type DoRunCallResult,
  type DoRunWorld,
  jsonObjectOf,
  makeDoRunWorld,
} from "../fixtures/do/doRunWorld.js";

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
/** A call with a person at the terminal. */
const attended = { terminal: true } as const;

const EXPORT = "src/app/exportInvoices.ts";
const EXPORT_DOC = "docs/export.md";
const INDEX = "src/app/index.ts";
const A_CSV = "tests/fixtures/invoices/a.csv";

/** The task the run tests give: create the export use case, edit its doc, `index.ts` optional. */
const TASK = {
  plannedFilesToCreate: [EXPORT],
  plannedFilesToEdit: [EXPORT_DOC],
  optionalFilesToEdit: [INDEX],
} as const;

/** The agent doing exactly what TASK plans, the optional file left alone. */
const DOES_THE_TASK = { create: [EXPORT], edit: [EXPORT_DOC] } as const;

/** The spec's shorthand call. */
const SHORTHAND = [
  "do",
  "Export invoices as CSV",
  "--files",
  `${EXPORT},${EXPORT_DOC}`,
  "--gate",
  "standard",
] as const;

/** A shorthand call under the `docs` profile, editing docs/export.md. */
const DOCS_SHORTHAND = [
  "do",
  "Fix the typo in the export docs",
  "--files",
  EXPORT_DOC,
  "--gate",
  "docs",
  "--by",
  "operator",
] as const;

/** The files a phase of a run in review keeps in its folder and its record. */
const PHASE_FILES = ["file-reconciliation.json", "phase-handoff.json", "phase-handoff.md"] as const;

/** The run folder the call created. */
function runOf(result: DoRunCallResult): string {
  expect(result.run, `the call created no run folder\n${result.stderr}`).toBeDefined();
  return result.run ?? "";
}

type Outcome = RunAnswer["outcome"];
type ReviewOpen = Extract<Outcome, { readonly kind: "review_open" }>;

/** The --json answer's outcome, decoded against the answer's contract. */
function outcomeOf(result: DoRunCallResult): Outcome {
  return Schema.decodeUnknownSync(RunAnswer)(JSON.parse(result.stdout)).outcome;
}

/** The --json answer's `review_open` outcome. */
function reviewOpenOf(result: DoRunCallResult): ReviewOpen {
  const outcome = outcomeOf(result);
  expect(outcome.kind).toBe("review_open");
  if (outcome.kind !== "review_open") throw new Error(`not in review: ${outcome.kind}`);
  return outcome;
}

/** The steps of a profile, by command. */
const stepsOf = (profile: keyof typeof GATE_PROFILES): ReadonlyArray<string> =>
  GATE_PROFILES[profile].steps.map((step) => step.command);

/** phax-plan.json of the run, read as the current shape. */
function planOf(run: string) {
  const read = readPhaxPlanFile("phax-plan.json", world.runJson(run, "phax-plan.json"));
  if (Result.isFailure(read))
    throw new Error("phax-plan.json does not read", { cause: read.failure });
  if (read.success.shape !== "current") throw new Error(`phax-plan.json is ${read.success.shape}`);
  return read.success.plan;
}

/** do-request.json of the run, decoded. */
const doRequestOf = (run: string) =>
  Schema.decodeUnknownSync(DoRequestFileSchema)(world.runJson(run, "do-request.json"), {
    onExcessProperty: "error",
  });

/** The phase's file-reconciliation.json, as the deviations it lists by path. */
function deviationsOf(run: string): ReadonlyArray<{ kind: string; path: string }> {
  return Schema.decodeUnknownSync(Deviations)(
    world.phaseJson(run, "file-reconciliation.json")["deviations"],
  );
}

/** The deviations a reconciliation lists, by kind and path. */
const Deviations = Schema.Array(Schema.Struct({ kind: Schema.String, path: Schema.String }));

/** The stderr lines of a call. */
const linesOf = (result: DoRunCallResult): ReadonlyArray<string> =>
  result.stderr.split("\n").filter((line) => line !== "");

describe("a phax do run", { timeout: 120_000 }, () => {
  // ac-task-runs-gated
  it("runs a task as one gated, committed, reconciled, handed-off and recorded phase kept in review", async () => {
    world.repo.writeTask(world.repo.taskDocument(TASK));
    world.agentWrites(DOES_THE_TASK);
    const start = world.startCommit();

    const result = await world.call(
      ["do", "--task", "task.json", "--by", "operator", "--json"],
      headless,
    );
    expect(result.code, result.stderr).toBe(0);

    const run = runOf(result);
    expect(world.runFolders()).toEqual([run]);
    expect(world.repo.created().registry).toEqual([run]);
    expect(world.runJson(run, "run-status.json")["phasesCount"]).toBe(1);
    expect(readdirSync(world.runPath(run)).filter((name) => /^phase-\d+$/.test(name))).toEqual([
      "phase-01",
    ]);
    expect(world.phaseJson(run, "status.json")["base"]).toBe(start);
    const commit = world.phaseCommit(run);
    expect(world.git("rev-parse", `${commit}^`).trim()).toBe(start);

    expect(world.gateSteps(run)).toEqual(stepsOf("standard"));

    const trailers = new Map(world.trailers(run));
    expect(trailers.get("Run-Id")).toBe(world.runJson(run, "run-status.json")["runId"]);
    expect(trailers.get("Short-Name")).toBe(run.replace(/^acme\./, ""));
    expect(trailers.get("Phase-Id")).toBe("phase-01");

    const record = world.recordFiles(run);
    for (const name of PHASE_FILES) {
      expect(world.phaseFile(run, name), name).toBeDefined();
      expect(record[name], name).toBe(world.phaseFile(run, name));
    }
    expect(outcomeOf(result).kind).toBe("review_open");
  });

  // ac-no-ceremony
  it("needs no spec or plan, changes nothing under docs/ and records no plan path", async () => {
    world.repo.writeTask(
      world.repo.taskDocument({
        plannedFilesToCreate: [EXPORT],
        plannedFilesToEdit: ["a.ts"],
        optionalFilesToEdit: [],
      }),
    );
    world.agentWrites({ create: [EXPORT], edit: ["a.ts"] });
    const start = world.startCommit();

    const result = await world.call(["do", "--task", "task.json", "--by", "operator"], headless);
    expect(result.code, result.stderr).toBe(0);

    const run = runOf(result);
    expect(world.runJson(run, "run-status.json")["state"]).toBe("review_open");
    expect(world.git("ls-files", "--", "docs/specs", "docs/plans")).toBe("");
    expect(world.git("status", "--porcelain", "--untracked-files=all", "--", "docs")).toBe("");
    expect(world.git("diff", "--name-only", start, world.phaseCommit(run), "--", "docs")).toBe("");
    expect(world.runJson(run, "run-status.json")).not.toHaveProperty("planRepoRelPath");
  });

  // ac-shorthand-equivalent
  it("gives the shorthand and a --task call on its do-task.json equal tasks and plans", async () => {
    world.agentWrites(DOES_THE_TASK);
    const intent = "Export invoices as CSV\n\nUse the ledger's minor units.";
    const shorthand = await world.call(
      [
        "do",
        intent,
        "--files",
        `${EXPORT},${EXPORT_DOC}`,
        "--gate",
        "standard",
        "--by",
        "operator",
      ],
      headless,
    );
    expect(shorthand.code, shorthand.stderr).toBe(0);
    const first = runOf(shorthand);
    const firstTask = world.runFile(first, "do-task.json") ?? "";
    const built = jsonObjectOf(firstTask);
    // Title and commit subject from the intent's first line, the whole intent as intent and body.
    expect(built["title"]).toBe("Export invoices as CSV");
    expect(built["intent"]).toBe(intent);
    expect(built["commit"]).toEqual({ subject: "Export invoices as CSV", body: intent });
    // The phase commit takes them: its subject the first line, its body the whole intent.
    const commit = world.phaseCommit(first);
    expect(world.git("log", "-1", "--format=%s", commit).trim()).toBe("Export invoices as CSV");
    expect(world.git("log", "-1", "--format=%b", commit).startsWith(`${intent}\n`)).toBe(true);
    expect(built).toMatchObject({
      $schema: currentSchemaUrl("do-task"),
      gateProfile: "standard",
      model: null,
      effort: null,
      plannedFilesToCreate: [EXPORT],
      plannedFilesToEdit: [EXPORT_DOC],
      optionalFilesToEdit: [],
    });

    const document = await world.call(
      ["do", "--task", join(world.runPath(first), "do-task.json"), "--by", "operator"],
      headless,
    );
    expect(document.code, document.stderr).toBe(0);
    const second = runOf(document);
    expect(world.runFile(second, "do-task.json")).toBe(firstTask);
    expect(planOf(second).phases).toEqual(planOf(first).phases);
    const firstRequest = doRequestOf(first);
    const secondRequest = doRequestOf(second);
    expect(firstRequest.input).toBe("arguments");
    expect(secondRequest.input).toBe("task-file");
    expect({ ...secondRequest, input: firstRequest.input }).toEqual(firstRequest);
  });

  // ac-generated-plan
  it("projects the task into a one-phase plan that ls, records explain and publish-pr read", async () => {
    const task = world.repo.taskDocument(TASK);
    world.repo.writeTask(task);
    world.agentWrites(DOES_THE_TASK);

    const result = await world.call(["do", "--task", "task.json", "--by", "operator"], headless);
    expect(result.code, result.stderr).toBe(0);
    const run = runOf(result);
    const shortName = run.replace(/^acme\./, "");

    const plan = planOf(run);
    expect(plan.run.gateProfile).toBe("standard");
    expect(plan.phases).toHaveLength(1);
    expect(plan.phases[0]).toMatchObject({
      id: "phase-01",
      title: task.title,
      plannedFilesToCreate: task.plannedFilesToCreate,
      plannedFilesToEdit: task.plannedFilesToEdit,
      optionalFilesToEdit: task.optionalFilesToEdit,
      mode: "headless",
      acceptance: null,
      commit: task.commit,
    });
    const planMd = world.runFile(run, "plan.md") ?? "";
    for (const line of task.intent.split("\n")) expect(planMd).toContain(line);

    const ls = await world.call(["ls"], headless);
    expect(ls.code, ls.stderr).toBe(0);
    expect(ls.stdout).toContain(shortName);
    const explain = await world.call(["records", "explain", world.phaseCommit(run)], headless);
    expect(explain.code, explain.stderr).toBe(0);
    world.addOrigin();
    const publish = await world.call(["publish-pr", shortName], headless);
    expect(publish.code, publish.stderr).toBe(0);
  });

  // ac-optional-files
  it("never counts an optional file as a deviation, touched or not", async () => {
    world.repo.writeTask(world.repo.taskDocument(TASK));
    world.agentWrites({ ...DOES_THE_TASK, create: [EXPORT, INDEX] });
    const touched = await world.call(["do", "--task", "task.json", "--by", "operator"], headless);
    expect(touched.code, touched.stderr).toBe(0);
    expect(deviationsOf(runOf(touched)).filter((d) => d.path === INDEX)).toEqual([]);

    world.agentWrites(DOES_THE_TASK);
    const untouched = await world.call(["do", "--task", "task.json", "--by", "operator"], headless);
    expect(untouched.code, untouched.stderr).toBe(0);
    expect(deviationsOf(runOf(untouched)).filter((d) => d.path === INDEX)).toEqual([]);
  });

  // ac-deviation-justified
  it("reconciles a file outside the footprint as unplanned-created, which the handoff justifies", async () => {
    world.repo.writeTask(world.repo.taskDocument(TASK));
    world.agentWrites({ ...DOES_THE_TASK, create: [EXPORT, A_CSV] });
    const deviation = { kind: "unplanned-created", path: A_CSV } as const;
    world.queueHandoffDrafts([world.handoffJustifying([deviation])]);

    const result = await world.call(["do", "--task", "task.json", "--by", "operator"], headless);
    expect(result.code, result.stderr).toBe(0);

    const run = runOf(result);
    expect(deviationsOf(run)).toContainEqual(deviation);
    const draft = jsonObjectOf(world.draftAtHandoffTurn() ?? "{}");
    expect(draft["deviations"]).toContainEqual(deviation);
    const handoff = world.phaseJson(run, "phase-handoff.json");
    expect(handoff["deviationJustifications"]).toContainEqual(
      expect.objectContaining({ paths: expect.arrayContaining([A_CSV]) }),
    );
  });

  // ac-handoff-answer
  it("answers the accepted handoff and its gaps in review_open", async () => {
    world.repo.writeTask(world.repo.taskDocument(TASK));
    world.agentWrites({ create: [EXPORT] });
    const uncovered = world.handoffJustifying([{ kind: "missing-edit", path: EXPORT_DOC }], []);
    // The draft, and each of the two corrective resumes, leaves docs/export.md uncovered.
    world.queueHandoffDrafts([uncovered, uncovered, uncovered]);

    const result = await world.call(
      ["do", "--task", "task.json", "--by", "operator", "--json"],
      headless,
    );
    expect(result.code, result.stderr).toBe(0);

    const run = runOf(result);
    const outcome = reviewOpenOf(result);
    expect(outcome.phaseCount).toBe(1);
    expect(outcome.handoff).toEqual(world.phaseJson(run, "phase-handoff.json"));
    expect(outcome.handoffGaps).toEqual([
      expect.objectContaining({ path: EXPORT_DOC, deviation: "missing-edit" }),
    ]);
  });

  // ac-gate-recorded
  it("gates the phase by the named profile alone and records it four times", async () => {
    world.agentWrites({ edit: [EXPORT_DOC] });
    const shorthand = await world.call(DOCS_SHORTHAND, headless);
    expect(shorthand.code, shorthand.stderr).toBe(0);

    world.repo.writeTask(
      world.repo.taskDocument({
        gateProfile: "docs",
        plannedFilesToCreate: [],
        plannedFilesToEdit: [EXPORT_DOC],
        optionalFilesToEdit: [],
      }),
    );
    const document = await world.call(["do", "--task", "task.json", "--by", "operator"], headless);
    expect(document.code, document.stderr).toBe(0);

    for (const run of [runOf(shorthand), runOf(document)]) {
      expect(world.gateSteps(run), run).toEqual(stepsOf("docs"));
      expect(planOf(run).run.gateProfile).toBe("docs");
      expect(world.runJson(run, "run-status.json")["gateProfileId"]).toBe("docs");
      expect(world.runJson(run, "do-task.json")["gateProfile"]).toBe("docs");
      const manifest = jsonObjectOf(world.recordFiles(run)["record.json"] ?? "{}");
      expect(manifest["gateProfile"]).toBe("docs");
    }
  });

  // ac-requester
  it("records the machine grant given, or the operator's git identity from a terminal", async () => {
    world.repo.writeTask(world.repo.taskDocument(TASK));
    world.agentWrites(DOES_THE_TASK);

    const machine = await world.call(
      ["do", "--task", "task.json", "--by", "machine:orchestrator"],
      headless,
    );
    expect(machine.code, machine.stderr).toBe(0);
    expect(doRequestOf(runOf(machine)).requester).toEqual({
      kind: "machine",
      grant: "orchestrator",
    });

    const operator = await world.call(["do", "--task", "task.json"], attended);
    expect(operator.code, operator.stderr).toBe(0);
    expect(doRequestOf(runOf(operator)).requester).toEqual({
      kind: "operator",
      name: OPERATOR.name,
      email: OPERATOR.email,
    });
  });

  // ac-task-recorded
  it("keeps the task as received, byte for byte, before the first agent session and in the record", async () => {
    const { commit, title, ...rest } = world.repo.taskDocument(TASK);
    // Unusual key order and tab indentation.
    const text = `${JSON.stringify({ commit, ...rest, title }, null, "\t")}\n`;
    world.repo.writeTask(text);
    const atFirstTurn: Array<{ run: string | undefined; phase: string | undefined }> = [];
    world.agentWrites(DOES_THE_TASK, (turn) => {
      atFirstTurn.push({
        run: readOr(join(turn.runFolder, "do-task.json")),
        phase: readOr(join(turn.phaseFolder, "do-task.json")),
      });
    });

    const result = await world.call(["do", "--task", "task.json", "--by", "operator"], headless);
    expect(result.code, result.stderr).toBe(0);

    const run = runOf(result);
    expect(world.runFile(run, "do-task.json")).toBe(text);
    expect(atFirstTurn[0]).toEqual({ run: text, phase: text });
    expect(world.recordFiles(run)["do-task.json"]).toBe(text);
  });

  // ac-do-request
  it("writes the do request before the first agent session, and the record carries it", async () => {
    const bytes = `${JSON.stringify(world.repo.taskDocument(TASK), null, 2)}\n`;
    const atFirstTurn: Array<string | undefined> = [];
    world.agentWrites(DOES_THE_TASK, (turn) => {
      atFirstTurn.push(readOr(join(turn.runFolder, "do-request.json")));
    });

    const result = await world.call(["do", "--task", "-", "--by", "operator"], {
      stdin: bytes,
      terminal: false,
    });
    expect(result.code, result.stderr).toBe(0);

    const run = runOf(result);
    expect(doRequestOf(run)).toEqual({
      $schema: currentSchemaUrl("do-request"),
      input: "task-stdin",
      requester: { kind: "operator", name: OPERATOR.name, email: OPERATOR.email },
      model: PHASE_MODEL_POLICY.defaultAssignment.model,
      effort: PHASE_MODEL_POLICY.defaultAssignment.effort,
      modelSource: "catalog",
      effortSource: "catalog",
      fixes: null,
      testFirst: null,
    });
    expect(world.runJson(run, "run-status.json")).toMatchObject({ fix: null });
    expect(atFirstTurn[0]).toBe(world.runFile(run, "do-request.json"));
    expect(world.recordFiles(run)["do-request.json"]).toBe(world.runFile(run, "do-request.json"));
  });

  // ac-model-effort
  it("runs with the task's model and effort, else the catalog default, recording the source", async () => {
    world.setAssignments([
      {
        kind: "globs",
        globs: ["**"],
        model: "claude-opus-5-5",
        effort: { min: "medium", max: "high" },
      },
    ]);
    world.repo.writeTask(
      world.repo.taskDocument({ ...TASK, model: "claude-opus-5-5", effort: "high" }),
    );
    world.agentWrites(DOES_THE_TASK);
    const named = await world.call(
      ["do", "--task", "task.json", "--by", "operator", "--provider-priority", "claude-code"],
      headless,
    );
    expect(named.code, named.stderr).toBe(0);
    const namedRun = runOf(named);
    expect(planOf(namedRun).phases[0]).toMatchObject({ model: "claude-opus-5-5", effort: "high" });
    expect(doRequestOf(namedRun)).toMatchObject({
      model: "claude-opus-5-5",
      effort: "high",
      modelSource: "task",
      effortSource: "task",
    });
    expect(world.backend.runCalls.at(-1)?.options).toMatchObject({
      provider: "claude-code",
      model: "claude-opus-5-5",
      effort: "high",
    });

    const { model, effort } = PHASE_MODEL_POLICY.defaultAssignment;
    world.setAssignments([
      { kind: "globs", globs: ["**"], model, effort: { min: "medium", max: "high" } },
    ]);
    // The shorthand reads no task file, so an untracked task.json would leave the tree dirty.
    world.repo.removeFile("task.json");
    const catalog = await world.call([...SHORTHAND, "--by", "operator"], headless);
    expect(catalog.code, catalog.stderr).toBe(0);
    const catalogRun = runOf(catalog);
    expect(planOf(catalogRun).phases[0]).toMatchObject({ model, effort });
    expect(doRequestOf(catalogRun)).toMatchObject({
      model,
      effort,
      modelSource: "catalog",
      effortSource: "catalog",
    });
  });

  // ac-security-priority
  it("records the security mode and provider priority from their flags, and resumes with them", async () => {
    world.setConfig({ security: { profile: "unsafe" } });
    world.setHomeRouting(["mistral-vibe", "claude-code"]);
    world.repo.writeTask(world.repo.taskDocument(TASK));
    world.agentWrites(DOES_THE_TASK);
    world.rateLimitOnce();

    const paused = await world.call(
      [
        "do",
        "--task",
        "task.json",
        "--by",
        "operator",
        "--security",
        "secure",
        "--provider-priority",
        "claude-code",
      ],
      headless,
    );
    expect(paused.code, paused.stderr).toBe(8);
    const run = runOf(paused);
    const status = world.runJson(run, "run-status.json");
    expect(status["security"]).toEqual({ mode: "secure", source: "flag" });
    expect(status["providerPriority"]).toEqual({ providers: ["claude-code"], source: "flag" });

    const runCallsBefore = world.backend.runCalls.length;
    const resumeCallsBefore = world.backend.resumeCalls.length;
    const resumed = await world.call(["resume", run.replace(/^acme\./, ""), "--yes"], headless);
    expect(resumed.code, resumed.stderr).toBe(0);
    const sessions = [
      ...world.backend.runCalls.slice(runCallsBefore),
      ...world.backend.resumeCalls.slice(resumeCallsBefore),
    ];
    expect(sessions.length).toBeGreaterThan(0);
    for (const session of sessions) {
      expect(session.options.provider).toBe("claude-code");
      expect(session.options.security.mode).toBe("secure");
    }
  });

  // ac-autonomous
  it("never stops for review and never reads stdin after the task", async () => {
    const bytes = `${JSON.stringify(world.repo.taskDocument(TASK), null, 2)}\n`;
    const states: unknown[] = [];
    world.agentWrites(DOES_THE_TASK, (turn) => {
      states.push(readJsonOr(join(turn.runFolder, "run-status.json"))["state"]);
    });
    world.backend.setOnResumeAgent((_session, _prompt, options) => {
      const phaseFolder = options.phaseFolderPath;
      if (phaseFolder === undefined) return;
      states.push(readJsonOr(join(phaseFolder, "..", "run-status.json"))["state"]);
    });

    const result = await world.call(["do", "--task", "-", "--by", "operator"], {
      stdin: bytes,
      terminal: false,
      guardStdin: true,
    });
    expect(result.code, result.stderr).toBe(0);

    const run = runOf(result);
    states.push(world.runJson(run, "run-status.json")["state"]);
    expect(states).not.toContain("awaiting_review");
    expect(states.at(-1)).toBe("review_open");
    expect(world.phaseJson(run, "status.json")["state"]).not.toBe("awaiting_review");
    expect(result.stdinReads).toBe(1);
    expect(result.processStdinReads).toBe(0);
  });

  // ac-resume
  it("resumes a paused do run under its recorded profile, answering the handoff and its gaps", async () => {
    world.agentWrites({ edit: [EXPORT_DOC] });
    world.rateLimitOnce();
    const paused = await world.call(DOCS_SHORTHAND, headless);
    expect(paused.code, paused.stderr).toBe(8);
    const run = runOf(paused);

    const resumed = await world.call(
      ["resume", run.replace(/^acme\./, ""), "--yes", "--json"],
      headless,
    );
    expect(resumed.code, resumed.stderr).toBe(0);
    const outcome = reviewOpenOf(resumed);
    expect(outcome.handoff).toEqual(world.phaseJson(run, "phase-handoff.json"));
    expect(outcome.handoffGaps).toEqual([]);
    expect(world.runJson(run, "run-status.json")["gateProfileId"]).toBe("docs");
    expect(world.gateSteps(run)).toEqual(stepsOf("docs"));
  });

  // ac-trailer
  it("ends the phase commit with the Run-Kind: do trailer", async () => {
    world.repo.writeTask(world.repo.taskDocument(TASK));
    world.agentWrites(DOES_THE_TASK);

    const result = await world.call(["do", "--task", "task.json", "--by", "operator"], headless);
    expect(result.code, result.stderr).toBe(0);

    expect(world.trailers(runOf(result)).at(-1)).toEqual(["Run-Kind", "do"]);
  });

  // ac-overlap
  it("warns about an open run planning one of the task's files, and runs the task", async () => {
    const open = await world.openPausedPlanRun([EXPORT_DOC]);
    const shortName = open.replace(/^acme\./, "");
    world.agentWrites({ edit: [EXPORT_DOC, "README.md"] });
    const argv = [
      "do",
      "x",
      "--files",
      `${EXPORT_DOC},README.md`,
      "--gate",
      "docs",
      "--by",
      "operator",
    ];

    const text = await world.call(argv, headless);
    expect(text.code, text.stderr).toBe(0);
    expect(
      linesOf(text).some((line) => line.includes(shortName) && line.includes(EXPORT_DOC)),
      text.stderr,
    ).toBe(true);
    expect(world.runJson(runOf(text), "run-status.json")["state"]).toBe("review_open");

    const json = await world.call([...argv, "--json"], headless);
    expect(json.code, json.stderr).toBe(0);
    const notes = linesOf(json)
      .map(jsonObjectOf)
      .flatMap((line) =>
        line["kind"] === "note" && typeof line["text"] === "string" ? [line["text"]] : [],
      );
    expect(
      notes.some((note) => note.includes(shortName) && note.includes(EXPORT_DOC)),
      json.stderr,
    ).toBe(true);
    expect(reviewOpenOf(json).phaseCount).toBe(1);
  });

  // ac-planned-no-change-message (spec run-robustness): phax do renders it as run and resume do.
  it("fails a task that planned file changes and made none with the reset-then-resume recovery", async () => {
    world.repo.writeTask(world.repo.taskDocument(TASK));
    world.agentWrites({});

    const result = await world.call(["do", "--task", "task.json", "--by", "operator"], headless);
    expect(result.code, result.stderr).toBe(1);

    const run = runOf(result);
    const shortName = run.replace(/^acme\./, "");
    const lines = linesOf(result);
    expect(lines).toContain(
      `run \`${run}\` failed, because phase \`phase-01\` planned file changes and made none`,
    );
    expect(lines).toContain(`help: phax reset-phase ${shortName} phase-01 --yes`);
    expect(lines).toContain(`help: phax resume ${shortName} --yes`);
    expect(lines).toContain(
      `See ${join(world.runPath(run), "resume-instructions.md")} for details.`,
    );
    expect(result.stderr).not.toContain("phax do failed");
  });
});

/** A file's text, or undefined when there is none. */
const readOr = (path: string): string | undefined =>
  existsSync(path) ? readFileSync(path, "utf8") : undefined;

/** A JSON file, parsed, or `{}` when there is none. */
function readJsonOr(path: string): Record<string, unknown> {
  const text = readOr(path);
  return text === undefined ? {} : jsonObjectOf(text);
}
