// The handoff turn after a headless phase commits, run end to end through
// executePlan: real git on a temporary repository, the real file system, the
// fake backend playing every provider turn and a fake shell passing every
// gate. phase-01 of the made-up invoice export renames src/legacy/csv.ts to
// src/app/csv.ts, deletes src/legacy/format.ts, adds two CSV fixtures no list
// names, creates its two planned files and leaves docs/export.md unedited: five
// deviations. Its handoff turn fills the draft phax prepared, phax judges it
// with the judge `phax handoff check` runs, resumes the same session with every
// finding at most twice, and records the accepted document, its rendering and
// its gaps.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { Effect, Layer, Predicate, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { withRunLock } from "../../src/app/lock.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { RECORDS_BRANCH_NAME } from "../../src/app/writeRecord.js";
import { phaxProgram } from "../../src/cli/definitions/program.js";
import {
  decodeClaudeSessionId,
  decodeShortName,
  type ClaudeSessionId,
} from "../../src/domain/branded.js";
import { HandoffPausedError, HandoffRefusedError } from "../../src/domain/errors.js";
import { renderHandoffMarkdown } from "../../src/domain/handoff/render.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeLock } from "../../src/infra/fakes/lock.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { makeNodeGitLayer } from "../../src/infra/git.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { decodeHandoffFindingsFile } from "../../src/schemas/handoffFindings.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { decodePhaseHandoffDraft } from "../../src/schemas/phaseHandoff.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import type { PhaxPlan } from "../../src/schemas/phaxPlan.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { processOutput } from "../helpers/processOutput.js";
import { recordedHandoffIn } from "../helpers/recordedHandoff.js";
import { runnerCall } from "../helpers/runnerCall.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { testHome } from "../helpers/testHome.js";

const NAMESPACE = "example";
const SHORT = "invoice-export";

const RENAMED_FROM = "src/legacy/csv.ts";
const RENAMED = "src/app/csv.ts";
const DELETED = "src/legacy/format.ts";
const A_CSV = "tests/fixtures/invoices/a.csv";
const B_CSV = "tests/fixtures/invoices/b.csv";
const EXPORT_DOC = "docs/export.md";
const EXTRA = "src/app/extra.ts";

/** phase-01's deviations, as its reconciliation lists them. */
const DEVIATIONS = [
  { kind: "renamed", path: RENAMED, from: RENAMED_FROM },
  { kind: "deleted", path: DELETED },
  { kind: "unplanned-created", path: A_CSV },
  { kind: "unplanned-created", path: B_CSV },
  { kind: "missing-edit", path: EXPORT_DOC },
];

const SECTIONS = {
  delivered: ["src/app/exportInvoices.ts: the CSV export use case"],
  decisions: [{ decision: "Amounts in minor units", why: "the ledger stores cents" }],
  locations: [{ path: "src/app/exportInvoices.ts", names: ["exportInvoices", "ExportError"] }],
  mustKnow: ["An export reads at most 10 000 invoices per call"],
};

/** Five deviations in two justifications. */
const COVERING = [
  { paths: [A_CSV, B_CSV], why: "fixtures the plan named by folder" },
  { paths: [RENAMED, DELETED, EXPORT_DOC], why: "the legacy module moved into src/app" },
];

/** A document as the agent leaves it: every section filled, `overrides` laid over it. */
function documentOf(overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    $schema: currentSchemaUrl("phase-handoff"),
    ...SECTIONS,
    deviations: DEVIATIONS,
    deviationJustifications: COVERING,
    ...overrides,
  };
}

/** A JSON file's text: indented, with a trailing newline. */
const jsonText = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** A draft's text: `documentOf(overrides)`. */
const draft = (overrides: Readonly<Record<string, unknown>> = {}): string =>
  jsonText(documentOf(overrides));

/** A draft's text with no `key`. */
const draftWithout = (key: string): string =>
  jsonText(Object.fromEntries(Object.entries(documentOf()).filter(([name]) => name !== key)));

/** Every deviation but docs/export.md covered. */
const UNCOVERED = draft({
  deviationJustifications: [
    COVERING[0],
    { paths: [RENAMED, DELETED], why: "the legacy module moved" },
  ],
});

const UNCOVERED_LINE = `deviation \`${EXPORT_DOC}\` (missing-edit) is covered by no justification`;

// ── The world ──────────────────────────────────────────────────────────────

let restoreGit: () => void;
let root: string;
let repoRoot: string;
let stateRoot: string;
let phaxHome: string;

const gitIn = (cwd: string, ...args: string[]): string =>
  boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd });

const writeIn = (dir: string, path: string, content: string): void => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), content);
};

const worktreeOf = (phaseId: string): string =>
  join(stateRoot, "worktrees", `${NAMESPACE}.${SHORT}`, phaseId);

beforeEach(() => {
  restoreGit = isolateGit();
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-handoff-turn-")));
  repoRoot = join(root, "repo");
  stateRoot = join(root, "state");
  phaxHome = join(root, "phax-home");
  for (const dir of [repoRoot, stateRoot, phaxHome]) mkdirSync(dir);
  gitIn(repoRoot, "init", "--initial-branch=main");
  disableGitAutoMaintenance(repoRoot);
  gitIn(repoRoot, "config", "--local", "user.email", "ada@example.test");
  gitIn(repoRoot, "config", "--local", "user.name", "Ada Example");
  gitIn(repoRoot, "config", "--local", "commit.gpgsign", "false");
  writeIn(repoRoot, ".gitignore", ".phax-context/\n");
  writeIn(
    repoRoot,
    RENAMED_FROM,
    "export function toCsvRow(cells: readonly string[]): string {\n  return cells.join(',');\n}\n",
  );
  writeIn(repoRoot, DELETED, "export const format = (n: number): string => n.toFixed(2);\n");
  writeIn(repoRoot, EXPORT_DOC, "# Export\n\nInvoices export as CSV.\n");
  gitIn(repoRoot, "add", "-A");
  gitIn(repoRoot, "commit", "-m", "chore: start");
});

afterEach(() => {
  removeTempDir(root);
  restoreGit();
});

// ── The plan and the run ───────────────────────────────────────────────────

/** The invoice export: phase-01 above, then (with two phases) phase-02 adding src/app/next.ts. */
function planOf(phases: 1 | 2): { plan: PhaxPlan; planMd: string } {
  const first = {
    id: "phase-01",
    title: "Export use case",
    model: "claude-sonnet-5-5",
    effort: "medium",
    planMarkdownAnchor: "#phase-01",
    plannedFilesToCreate: ["src/app/exportInvoices.ts", EXTRA],
    plannedFilesToEdit: [RENAMED_FROM, DELETED, EXPORT_DOC],
    optionalFilesToEdit: [],
    commit: { subject: "feat(export): export use case", body: "Made-up body." },
  };
  const second = {
    id: "phase-02",
    title: "Export command",
    model: "claude-sonnet-5-5",
    effort: "medium",
    planMarkdownAnchor: "#phase-02",
    plannedFilesToCreate: ["src/app/next.ts"],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    commit: { subject: "feat(export): export command", body: "Made-up body." },
  };
  const { plan } = Result.getOrThrow(
    liftFixturePhaxPlanToCurrent(
      "phax-plan.json",
      {
        version: 1,
        run: {
          shortName: SHORT,
          title: "Invoice export",
          branch: `phax/${SHORT}`,
          requiredCommands: [],
        },
        phases: phases === 1 ? [first] : [first, second],
      },
      "standard",
    ),
  );
  return { plan, planMd: planMdFor(plan) };
}

function configOf(): ResolvedConfig {
  return {
    raw: {
      name: NAMESPACE,
      state: { root: stateRoot },
      beforeGate: [],
      gateProfiles: {
        standard: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "pnpm test", surface: "local", firing: "every-phase", output: "log" }],
        },
      },
    },
    stateRoot,
    namespace: NAMESPACE,
    repoRoot,
    maxFixAttempts: 1,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low",
    fileReconciliationMode: "report_only",
    records: {
      enabled: true,
      transcript: false,
      destination: { kind: "in-repo" },
      autoPush: false,
    },
    security: {
      profile: "unsafe",
      filesystem: { allowRead: [], allowWrite: [] },
      network: { profile: "provider-only" },
      mcp: { mode: "disabled", allow: [] },
      agentCommands: [],
    },
    publish: resolvePublishConfig(undefined),
    complianceReview: resolveComplianceReviewConfig(undefined),
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
  };
}

const sessionOf = (phaseId: string): ClaudeSessionId =>
  Result.getOrThrow(decodeClaudeSessionId(`session-${phaseId}`));

/** The phase a turn runs for, from its phase folder. */
const phaseOf = (phaseFolderPath: string | undefined): string => basename(phaseFolderPath ?? "");

/** What `.phax-context/` held, and the draft's text, as a handoff turn started. */
interface TurnStart {
  readonly listing: readonly string[];
  readonly draft: string | null;
}

interface Played {
  readonly backend: ReturnType<typeof makeFakeBackend>;
  /** The start of each phase's handoff turn (not its corrective resumes). */
  readonly handoffStarts: Map<string, TurnStart>;
}

/**
 * The agent: phase-01's turn makes the five deviations and its planned files,
 * phase-02's creates its planned file. Every handoff turn writes the next
 * queued draft (`drafts`), then fills the draft as `phax handoff` would.
 * `onlyReconciliation` empties `.phax-context/` as the phase turn starts, so
 * the handoff turn finds only what phax wrote for it.
 */
function play(drafts: ReadonlyArray<string | null>, onlyReconciliation = false): Played {
  const backend = makeFakeBackend();
  const handoffStarts = new Map<string, TurnStart>();
  backend.impl.setOnRunAgent((_prompt, options) => {
    const cwd = options.cwd;
    if (onlyReconciliation) {
      const context = join(cwd, ".phax-context");
      for (const name of readdirSync(context)) rmSync(join(context, name), { recursive: true });
    }
    if (phaseOf(options.phaseFolderPath) === "phase-02") {
      writeIn(cwd, "src/app/next.ts", "export const next = 2;\n");
      return;
    }
    mkdirSync(join(cwd, "src", "app"), { recursive: true });
    renameSync(join(cwd, RENAMED_FROM), join(cwd, RENAMED));
    rmSync(join(cwd, DELETED));
    writeIn(cwd, A_CSV, "invoice_no,amount\n1,100\n");
    writeIn(cwd, B_CSV, "invoice_no,amount\n2,250\n");
    writeIn(cwd, "src/app/exportInvoices.ts", "export const exportInvoices = () => [];\n");
    writeIn(cwd, EXTRA, "export const extra = 1;\n");
  });
  backend.impl.setOnResumeAgent((_sessionId, _prompt, options) => {
    if (basename(options.outputJsonlPath ?? "") !== "handoff-generation.jsonl") return;
    const context = join(options.cwd, ".phax-context");
    const draftPath = join(context, "handoff.json");
    handoffStarts.set(phaseOf(options.phaseFolderPath), {
      listing: readdirSync(context).toSorted(),
      draft: existsSync(draftPath) ? readFileSync(draftPath, "utf8") : null,
    });
  });
  backend.impl.setAutoHandoffDrafts(drafts);
  backend.impl.setAutoHandoffContent("phase-02 delivered src/app/next.ts.");
  for (const phaseId of ["phase-01", "phase-02"]) {
    backend.impl.addRunResponse({
      sessionId: sessionOf(phaseId),
      outputPath: "",
      finalText: "done",
    });
  }
  for (let i = 0; i < 6; i++) {
    backend.impl.addResumeResponse({
      sessionId: sessionOf("phase-01"),
      outputPath: "",
      finalText: "",
    });
  }
  return { backend, handoffStarts };
}

interface Ran extends Played {
  readonly runPath: string;
  readonly result: Result.Result<unknown, unknown>;
}

async function run(phases: 1 | 2, played: Played): Promise<Ran> {
  const shortName = Result.getOrThrow(decodeShortName(SHORT));
  const { plan, planMd } = planOf(phases);
  const config = configOf();
  const { runPath, runId } = await Effect.runPromise(
    createRunFolder(shortName, planMd, plan, config, RECORDED_RUN).pipe(
      Effect.provide(NodeFileSystemLayer),
    ),
  );
  const shell = makeFakeShell();
  shell.impl.setDefaultResponse({ exitCode: 0, stdout: "ok", stderr: "" });
  const cleared = await clearedPlan({
    plan,
    planMd,
    config,
    gateProfileId: "standard",
    namespace: NAMESPACE,
  });
  const result = await Effect.runPromise(
    Effect.result(
      withRunLock(
        `${NAMESPACE}.${SHORT}`,
        executePlan({
          phaxVersion: "0.0.0-test",
          output: processOutput,
          cleared,
          shortName,
          branch: plan.run.branch,
          namespace: NAMESPACE,
          config,
          home: testHome(config.stateRoot),
          runPath,
          runId,
        }),
      ).pipe(
        Effect.provide(
          Layer.mergeAll(
            played.backend.layer,
            NodeFileSystemLayer,
            makeNodeGitLayer({ repoRoot }),
            shell.layer,
            NoopSystemTelemetryLayer,
            makeFakeGitHub().layer,
            makeFakeLock().layer,
          ),
        ),
      ),
    ),
  );
  return { ...played, runPath, result };
}

// ── Reading the outcome ────────────────────────────────────────────────────

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

function fieldOf(path: string, key: string): unknown {
  const parsed = readJson(path);
  return Predicate.hasProperty(parsed, key) ? parsed[key] : undefined;
}

const phaseState = (ran: Ran, phaseId: string): unknown =>
  fieldOf(join(ran.runPath, phaseId, "status.json"), "state");

const runState = (ran: Ran): unknown => fieldOf(join(ran.runPath, "run-status.json"), "state");

/** phase-01's handoff turn and its corrective resumes, in order. */
const handoffResumes = (ran: Ran) =>
  ran.backend.impl.resumeCalls.filter(
    (call) =>
      phaseOf(call.options.phaseFolderPath) === "phase-01" &&
      /^handoff-(generation|correction-\d{2})\.jsonl$/.test(
        basename(call.options.outputJsonlPath ?? ""),
      ),
  );

/** The finding lines a corrective resume's prompt lists, in order. */
const promptFindings = (prompt: string): string[] =>
  prompt
    .split("\n")
    .filter((line) => line.startsWith("- "))
    .map((line) => line.slice(2));

/** The handoff files phase-01's record (its own commit on the records branch) carries, by name. */
function recordedHandoffFiles(): string[] {
  const commit = gitIn(repoRoot, "log", "--format=%H %s", RECORDS_BRANCH_NAME)
    .split("\n")
    .find((line) => line.endsWith(" records(phase-01): committed"))
    ?.split(" ")[0];
  if (commit === undefined) throw new Error("phase-01 has no record");
  return gitIn(repoRoot, "ls-tree", "-r", "--name-only", commit)
    .split("\n")
    .filter((path) => path.includes("/phase-01/"))
    .map((path) => basename(path))
    .filter((name) => name.startsWith("phase-handoff"))
    .toSorted();
}

/** `phax handoff check` in `worktree`: the finding lines it prints, in order. */
async function checkIn(worktree: string): Promise<{ code: number; lines: string[]; out: string }> {
  const previous = process.cwd();
  process.chdir(worktree);
  try {
    const result = await runnerCall(phaxProgram.commands, ["handoff", "check"], {
      env: { PHAX_HOME: phaxHome },
    });
    const [head = "", ...rest] = result.out.trimEnd().split("\n");
    return {
      code: result.code,
      lines: head.startsWith("✗") ? rest.map((line) => line.replace(/^ {2}/, "")) : [],
      out: result.out,
    };
  } finally {
    process.chdir(previous);
  }
}

// ── The handoff turn ───────────────────────────────────────────────────────

describe("the handoff turn of a headless phase", { timeout: 60_000 }, () => {
  // ac-accepted, and the plan's verification scenario
  it("accepts a covering draft with no corrective resume, recording the document and its rendering", async () => {
    const ran = await run(2, play([draft()]));
    if (Result.isFailure(ran.result)) throw ran.result.failure;

    expect(handoffResumes(ran)).toHaveLength(1);
    const folder = join(ran.runPath, "phase-01");
    const document = recordedHandoffIn(folder);
    expect(document).toEqual({
      ...SECTIONS,
      deviations: DEVIATIONS,
      deviationJustifications: COVERING,
    });
    const rendering = readFileSync(join(folder, "phase-handoff.md"), "utf8");
    expect(rendering).toBe(renderHandoffMarkdown(document));
    expect(existsSync(join(folder, "phase-handoff-findings.json"))).toBe(false);
    expect(recordedHandoffFiles()).toEqual(["phase-handoff.json", "phase-handoff.md"]);
    // phase-02's prompt carries the rendering.
    expect(ran.backend.impl.runCalls[1]?.prompt).toContain(rendering.trimEnd());
    expect(runState(ran)).toBe("review_open");
  });

  // ac-skeleton
  it("prepares the draft listing every deviation, with empty justifications and sections", async () => {
    const ran = await run(1, play([draft()]));
    if (Result.isFailure(ran.result)) throw ran.result.failure;

    const start = ran.handoffStarts.get("phase-01");
    if (start?.draft === null || start === undefined)
      throw new Error("no draft at the turn's start");
    const decoded = decodePhaseHandoffDraft(JSON.parse(start.draft) as unknown);
    if (Result.isFailure(decoded)) throw new Error(String(decoded.failure));
    expect(decoded.success).toEqual({
      $schema: currentSchemaUrl("phase-handoff"),
      delivered: [],
      decisions: [],
      locations: [],
      mustKnow: [],
      deviations: DEVIATIONS,
      deviationJustifications: [],
    });
    // The turn's prompt names the draft and the four commands.
    const prompt = handoffResumes(ran)[0]?.prompt ?? "";
    for (const named of [
      ".phax-context/handoff.json",
      "phax handoff justify",
      "phax handoff add",
      "phax handoff check",
      "phax handoff deviations",
      `- renamed ${RENAMED} (from ${RENAMED_FROM})`,
      `- deleted ${DELETED}`,
    ]) {
      expect(prompt).toContain(named);
    }
  });

  // ac-judged-file
  it.each([
    ["a deleted draft", [null, draft()], [".phax-context/handoff.json: is missing"]],
    [
      "a draft dropping docs/export.md and adding src/extra.ts",
      [
        draft({
          deviations: [
            ...DEVIATIONS.filter((deviation) => deviation.path !== EXPORT_DOC),
            { kind: "unplanned-created", path: "src/extra.ts" },
          ],
        }),
        draft(),
      ],
      [
        `deviations: \`${EXPORT_DOC}\` (missing-edit) was dropped from the list, so list it as the reconciliation does`,
        "deviations[4]: `src/extra.ts` (unplanned-created) was added to the list, but it is not a deviation of this phase",
      ],
    ],
  ] as const)(
    "refuses %s with its findings, which take a corrective resume",
    async (_name, drafts, findings) => {
      const ran = await run(1, play(drafts));
      if (Result.isFailure(ran.result)) throw ran.result.failure;

      const resumes = handoffResumes(ran);
      expect(resumes.map((call) => basename(call.options.outputJsonlPath ?? ""))).toEqual([
        "handoff-generation.jsonl",
        "handoff-correction-01.jsonl",
      ]);
      expect(promptFindings(resumes[1]?.prompt ?? "")).toEqual(findings);
      expect(recordedHandoffIn(join(ran.runPath, "phase-01")).deviations).toEqual(DEVIATIONS);
    },
  );

  // ac-resume
  it("resumes the same session with every finding, and judges the fixed draft next", async () => {
    const fixedJustifications = [
      ...COVERING.slice(0, 1),
      {
        paths: [RENAMED, DELETED, EXPORT_DOC],
        why: "fixed: moved, and the doc waits for phase-02",
      },
    ];
    const fixed = draft({ deviationJustifications: fixedJustifications });
    const ran = await run(1, play([UNCOVERED, fixed]));
    if (Result.isFailure(ran.result)) throw ran.result.failure;

    const resumes = handoffResumes(ran);
    expect(resumes).toHaveLength(2);
    expect(resumes.map((call) => call.sessionId)).toEqual([
      sessionOf("phase-01"),
      sessionOf("phase-01"),
    ]);
    const correction = resumes[1]?.prompt ?? "";
    expect(correction).toContain("# Phase handoff refused (corrective resume 1 of 2)");
    expect(promptFindings(correction)).toEqual([UNCOVERED_LINE]);
    // The fixed draft is the one recorded: no gap left.
    const folder = join(ran.runPath, "phase-01");
    expect(recordedHandoffIn(folder).deviationJustifications).toEqual(fixedJustifications);
    expect(existsSync(join(folder, "phase-handoff-findings.json"))).toBe(false);
  });

  // ac-exhausted
  it("after two corrective resumes with a gap left, records the gap and goes on", async () => {
    const ran = await run(2, play([UNCOVERED, UNCOVERED, UNCOVERED]));
    if (Result.isFailure(ran.result)) throw ran.result.failure;

    const resumes = handoffResumes(ran);
    expect(resumes.map((call) => basename(call.options.outputJsonlPath ?? ""))).toEqual([
      "handoff-generation.jsonl",
      "handoff-correction-01.jsonl",
      "handoff-correction-02.jsonl",
    ]);
    expect(resumes[2]?.prompt).toContain("This is the last corrective resume.");
    expect(phaseState(ran, "phase-01")).not.toBe("handoff_failed");
    expect(runState(ran)).toBe("review_open");
    expect(ran.backend.impl.runCalls.map((call) => phaseOf(call.options.phaseFolderPath))).toEqual([
      "phase-01",
      "phase-02",
    ]);

    const folder = join(ran.runPath, "phase-01");
    const document = recordedHandoffIn(folder);
    expect(document.deviations).toContainEqual({ kind: "missing-edit", path: EXPORT_DOC });
    expect(readFileSync(join(folder, "phase-handoff.md"), "utf8")).toBe(
      renderHandoffMarkdown(document),
    );
    const findings = decodeHandoffFindingsFile(
      readJson(join(folder, "phase-handoff-findings.json")),
    );
    if (Result.isFailure(findings)) throw new Error(String(findings.failure));
    expect(findings.success).toEqual({
      $schema: currentSchemaUrl("handoff-findings"),
      phaseId: "phase-01",
      findings: [
        {
          kind: "uncovered",
          path: EXPORT_DOC,
          deviation: "missing-edit",
          message: "covered by no justification",
        },
      ],
    });
    expect(recordedHandoffFiles()).toEqual([
      "phase-handoff-findings.json",
      "phase-handoff.json",
      "phase-handoff.md",
    ]);
  });

  // ac-undecodable (the state part; phase-08 renders the pause)
  it("leaves a draft still undecodable after two corrective resumes in handoff_failed, with no handoff file", async () => {
    const empty = draft({ delivered: [] });
    const ran = await run(1, play([empty, empty, empty]));

    if (Result.isSuccess(ran.result)) throw new Error("expected the handoff to be refused");
    const failure = ran.result.failure;
    expect(failure).toBeInstanceOf(HandoffPausedError);
    const cause = failure instanceof HandoffPausedError ? failure.cause : undefined;
    expect(cause).toBeInstanceOf(HandoffRefusedError);
    expect(cause instanceof HandoffRefusedError ? cause.findings : []).toEqual(
      expect.arrayContaining([expect.stringMatching(/^delivered: /)]),
    );
    expect(handoffResumes(ran)).toHaveLength(3);
    expect(phaseState(ran, "phase-01")).toBe("handoff_failed");
    const folder = join(ran.runPath, "phase-01");
    for (const name of ["phase-handoff.json", "phase-handoff.md", "phase-handoff-findings.json"]) {
      expect(existsSync(join(folder, name))).toBe(false);
    }
  });

  // ac-single-phase
  it("prepares, checks and renders the draft from a worktree holding only the reconciliation", async () => {
    const ran = await run(1, play([draft()], true));
    if (Result.isFailure(ran.result)) throw ran.result.failure;

    expect(ran.handoffStarts.get("phase-01")?.listing).toEqual([
      "file-reconciliation.json",
      "handoff.json",
    ]);
    const worktree = worktreeOf("phase-01");
    const check = await checkIn(worktree);
    expect(check.code).toBe(0);
    expect(check.out).toContain("✓ handoff accepted: 5 deviations, 2 justifications");
    const document = recordedHandoffIn(join(ran.runPath, "phase-01"));
    const rendering = readFileSync(join(ran.runPath, "phase-01", "phase-handoff.md"), "utf8");
    expect(rendering).toBe(renderHandoffMarkdown(document));
    for (const text of [
      ...SECTIONS.delivered,
      ...SECTIONS.mustKnow,
      "Amounts in minor units — the ledger stores cents",
      "src/app/exportInvoices.ts — exportInvoices, ExportError",
      `fixtures the plan named by folder — \`${A_CSV}\`, \`${B_CSV}\``,
      `the legacy module moved into src/app — \`${RENAMED}\`, \`${DELETED}\`, \`${EXPORT_DOC}\``,
    ]) {
      expect(rendering).toContain(text);
    }
  });
});

// ac-same-check: every draft of the table is judged by the turn (the findings
// its first corrective resume lists) and by `phax handoff check` in the same
// worktree, which holds the draft the turn judged.
describe("phax handoff check and the turn's judgment", { timeout: 60_000 }, () => {
  it.each([
    ["accepted", draft(), null],
    ["an uncovered path", UNCOVERED, UNCOVERED_LINE],
    [
      "a twice-named path",
      draft({
        deviationJustifications: [
          COVERING[0],
          { paths: [RENAMED, DELETED, EXPORT_DOC, A_CSV], why: "the legacy module moved" },
        ],
      }),
      `\`${A_CSV}\` is also named by`,
    ],
    [
      "an unknown path",
      draft({
        deviationJustifications: [
          { paths: [A_CSV, B_CSV, EXTRA], why: "fixtures and a helper" },
          COVERING[1],
        ],
      }),
      `\`${EXTRA}\` is not a deviation of this phase`,
    ],
    [
      "a rename's old path",
      draft({
        deviationJustifications: [
          COVERING[0],
          { paths: [RENAMED_FROM, DELETED, EXPORT_DOC], why: "the legacy module moved" },
        ],
      }),
      `it is the old path of the rename to \`${RENAMED}\`, so name \`${RENAMED}\``,
    ],
    [
      "an altered deviations list",
      draft({
        deviations: [
          ...DEVIATIONS.filter((deviation) => deviation.path !== EXPORT_DOC),
          { kind: "unplanned-created", path: "src/extra.ts" },
        ],
      }),
      "was dropped from the list",
    ],
    ["a missing key", draftWithout("mustKnow"), "mustKnow"],
  ] as const)("give the same lines in the same order for %s", async (_name, text, expected) => {
    const ran = await run(1, play([text, text, text]));

    const resumes = handoffResumes(ran);
    const turnLines = resumes.length > 1 ? promptFindings(resumes[1]?.prompt ?? "") : [];
    const check = await checkIn(worktreeOf("phase-01"));

    expect(check.lines).toEqual(turnLines);
    if (expected === null) {
      expect(resumes).toHaveLength(1);
      expect(check.code).toBe(0);
    } else {
      expect(check.code).toBe(1);
      expect(turnLines.some((line) => line.includes(expected))).toBe(true);
    }
  });
});
