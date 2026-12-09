// Every reader of a phase's handoff reads phax's rendering of its document
// (spec phase-handoff-answered, ac-readers). A two-phase run of the made-up
// invoice export, end to end through executePlan: real git on a temporary
// repository, the real file system, the fake backend playing every provider
// turn and a fake shell passing every gate. phase-01 creates its planned file
// and a CSV fixture no list names, and leaves docs/export.md unedited; its
// handoff justifies the fixture and leaves docs/export.md uncovered through
// both corrective resumes, so it is accepted with one gap. phase-02's prompt,
// the review handoff and the compliance review's prompt then each carry
// phase-01's phase-handoff.md, justifications included; the review handoff
// also lists the gap.
//
// Nothing reads ~/.phax, ~/.claude, ~/.codex, ~/.vibe or the global git config.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { Effect, Layer, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executePlan } from "../../src/app/executePlan.js";
import { withRunLock } from "../../src/app/lock.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeClaudeSessionId, decodeShortName } from "../../src/domain/branded.js";
import { renderHandoffMarkdown } from "../../src/domain/handoff/render.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeLock } from "../../src/infra/fakes/lock.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { makeNodeGitLayer } from "../../src/infra/git.js";
import { NoopSystemTelemetryLayer } from "../../src/ports/systemTelemetry.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { clearedPlan } from "../helpers/clearPlan.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { liftFixturePhaxPlanToCurrent } from "../helpers/liftFixturePhaxPlan.js";
import { planMdFor } from "../helpers/planMarkdown.js";
import { processOutput } from "../helpers/processOutput.js";
import { recordedHandoffIn } from "../helpers/recordedHandoff.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import { testHome } from "../helpers/testHome.js";

const NAMESPACE = "example";
const SHORT = "invoice-export";

const PLANNED = "src/app/exportInvoices.ts";
const FIXTURE = "tests/fixtures/invoices/a.csv";
const EXPORT_DOC = "docs/export.md";

const JUSTIFICATION = "fixtures the plan named by folder";

/** phase-01's draft as its agent leaves it, every time: docs/export.md covered by nothing. */
const DRAFT = `${JSON.stringify(
  {
    $schema: currentSchemaUrl("phase-handoff"),
    delivered: [`${PLANNED}: the CSV export use case`],
    decisions: [{ decision: "Amounts in minor units", why: "the ledger stores cents" }],
    locations: [{ path: PLANNED, names: ["exportInvoices"] }],
    mustKnow: ["An export reads at most 10 000 invoices per call"],
    deviations: [
      { kind: "unplanned-created", path: FIXTURE },
      { kind: "missing-edit", path: EXPORT_DOC },
    ],
    deviationJustifications: [{ paths: [FIXTURE], why: JUSTIFICATION }],
  },
  null,
  2,
)}\n`;

// ── The world ──────────────────────────────────────────────────────────────

let restoreGit: () => void;
let root: string;
let repoRoot: string;
let stateRoot: string;

const gitIn = (cwd: string, ...args: string[]): string =>
  boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd });

const writeIn = (dir: string, path: string, content: string): void => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), content);
};

beforeEach(() => {
  restoreGit = isolateGit();
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-handoff-readers-")));
  repoRoot = join(root, "repo");
  stateRoot = join(root, "state");
  for (const dir of [repoRoot, stateRoot]) mkdirSync(dir);
  gitIn(repoRoot, "init", "--initial-branch=main");
  disableGitAutoMaintenance(repoRoot);
  gitIn(repoRoot, "config", "--local", "user.email", "ada@example.test");
  gitIn(repoRoot, "config", "--local", "user.name", "Ada Example");
  gitIn(repoRoot, "config", "--local", "commit.gpgsign", "false");
  writeIn(repoRoot, ".gitignore", ".phax-context/\n");
  writeIn(repoRoot, EXPORT_DOC, "# Export\n\nInvoices export as CSV.\n");
  gitIn(repoRoot, "add", "-A");
  gitIn(repoRoot, "commit", "-m", "chore: start");
});

afterEach(() => {
  removeTempDir(root);
  restoreGit();
});

// ── The plan and the run ───────────────────────────────────────────────────

function planOf() {
  const phase = (id: string, title: string, create: string, edit: readonly string[]) => ({
    id,
    title,
    model: "claude-sonnet-5-5",
    effort: "medium",
    planMarkdownAnchor: `#${id}`,
    plannedFilesToCreate: [create],
    plannedFilesToEdit: edit,
    optionalFilesToEdit: [],
    commit: { subject: `feat(export): ${title.toLowerCase()}`, body: "Made-up body." },
  });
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
        phases: [
          phase("phase-01", "Export use case", PLANNED, [EXPORT_DOC]),
          phase("phase-02", "Export command", "src/app/next.ts", []),
        ],
      },
      "standard",
    ),
  );
  return { plan, planMd: planMdFor(plan) };
}

function configOf(): ResolvedConfig {
  return {
    raw: {
      version: 1,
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
      enabled: false,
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
    // The compliance review runs at the run's end; its session is the third runAgent call.
    complianceReview: { enabled: true, model: "claude-sonnet-5-5", effort: "medium" },
    codeReview: resolveCodeReviewConfig(undefined),
    authoring: resolveAuthoringConfig(undefined),
  };
}

const phaseOf = (phaseFolderPath: string | undefined): string => basename(phaseFolderPath ?? "");

async function run() {
  const backend = makeFakeBackend();
  backend.impl.setOnRunAgent((_prompt, options) => {
    const cwd = options.cwd;
    const phase = phaseOf(options.phaseFolderPath);
    if (phase === "phase-01") {
      writeIn(cwd, PLANNED, "export const exportInvoices = () => [];\n");
      writeIn(cwd, FIXTURE, "invoice_no,amount\n1,100\n");
    } else if (phase === "phase-02") {
      writeIn(cwd, "src/app/next.ts", "export const next = 2;\n");
    }
  });
  // phase-01's handoff turn and both corrective resumes leave the same draft;
  // phase-02's turn then fills its own draft.
  backend.impl.setAutoHandoffDrafts([DRAFT, DRAFT, DRAFT]);
  backend.impl.setAutoHandoffContent("phase-02 delivered src/app/next.ts.");
  for (const phaseId of ["phase-01", "phase-02"]) {
    backend.impl.addRunResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId(`session-${phaseId}`)),
      outputPath: "",
      finalText: "done",
    });
  }
  for (let i = 0; i < 6; i++) {
    backend.impl.addResumeResponse({
      sessionId: Result.getOrThrow(decodeClaudeSessionId("session-phase-01")),
      outputPath: "",
      finalText: "",
    });
  }

  const shortName = Result.getOrThrow(decodeShortName(SHORT));
  const { plan, planMd } = planOf();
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
            backend.layer,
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
  if (Result.isFailure(result)) throw result.failure;
  return { backend, runPath };
}

// ── The readers ────────────────────────────────────────────────────────────

describe("the readers of an accepted handoff", { timeout: 60_000 }, () => {
  // ac-readers
  it("carry phase-01's rendering with its justification, and the review handoff lists its gap", async () => {
    const { backend, runPath } = await run();
    const folder = join(runPath, "phase-01");

    // phase-01 was accepted with one gap; its phase-handoff.md is phax's rendering of the
    // document, and holds nothing the document does not.
    expect(existsSync(join(folder, "phase-handoff-findings.json"))).toBe(true);
    const rendering = readFileSync(join(folder, "phase-handoff.md"), "utf8");
    expect(rendering).toBe(renderHandoffMarkdown(recordedHandoffIn(folder)));
    expect(rendering).toContain(
      `## Deviations and their justifications\n\n- ${JUSTIFICATION} — \`${FIXTURE}\``,
    );
    const shown = rendering.trimEnd();

    // phase-02's prompt.
    const phase02 = backend.impl.runCalls.find(
      (call) => phaseOf(call.options.phaseFolderPath) === "phase-02",
    );
    expect(phase02?.prompt).toContain(shown);

    // The review handoff: the rendering under phase details, and the gap by exact path.
    const review = readFileSync(join(runPath, "review-handoff.md"), "utf8");
    expect(review).toContain(`#### Phase handoff\n\n${shown}`);
    expect(review).toContain(
      `## Handoff gaps\n\n- \`${EXPORT_DOC}\` — missing-edit in phase-01: covered by no justification\n`,
    );

    // The compliance review's prompt, under its phase handoffs.
    const compliance = backend.impl.runCalls.find((call) =>
      call.prompt.startsWith("# Plan-compliance review"),
    );
    expect(compliance?.prompt).toContain(`### Phase phase-01 handoff\n\n${shown}`);
    expect(compliance?.prompt).toContain(
      'justified in its handoff\'s "Deviations and their justifications" section, shown above?',
    );
  });
});
