import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Effect, Result, Layer, Option } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { artifactFingerprint } from "../../src/app/approvalRecordStore.js";
import { transitionArtifactBy } from "../../src/app/artifactStatus.js";
import { migrateDocuments } from "../../src/app/migrateDocuments.js";
import { readCacheEntry } from "../../src/app/planCacheStore.js";
import { plansStalenessReport } from "../../src/app/planStaleness.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { exitCodeForAuthoringError, exitCodeForError } from "../../src/cli/commands/runLayers.js";
import { approvalRecordPathFor } from "../../src/domain/artifact/approvalRecordFile.js";
import { renderDocumentMigrationReport } from "../../src/domain/artifact/render.js";
import type { ArtifactKind } from "../../src/domain/artifact/status.js";
import { renderPlanBodyV0_25_0 } from "../../src/domain/authoring/renderPlanV0_25_0.js";
import { renderPlanBodyV0_26_0 } from "../../src/domain/authoring/renderPlanV0_26_0.js";
import { renderPlanBodyV0_32_0 } from "../../src/domain/authoring/renderPlanV0_32_0.js";
import { renderPlanBodyV0_38_0 } from "../../src/domain/authoring/renderPlanV0_38_0.js";
import { renderSpecBodyV0_17_0 } from "../../src/domain/authoring/renderSpecV0_17_0.js";
import { renderSpecBody } from "../../src/domain/authoring/renderSpec.js";
import { renderSpecBodyV0_25_0 } from "../../src/domain/authoring/renderSpecV0_25_0.js";
import {
  ArtifactCommitFailedError,
  ArtifactDirtyWriteSetError,
  DocumentMigrationRefusedError,
  DocumentMigrationRequiredError,
} from "../../src/domain/errors.js";
import { planCacheKey } from "../../src/domain/planCache/key.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeTerminal } from "../../src/infra/fakes/terminal.js";
import { makeRootedNodeFileSystemLayer } from "../../src/infra/fs.js";
import { NodeGitLayer } from "../../src/infra/git.js";
import {
  type PlanDocumentV0_25_0Value,
  type PlanDocumentV0_26_0Value,
  type PlanDocumentV0_32_0Value,
  type PlanDocumentV0_38_0Value,
  type SpecDocumentV0_17_0Value,
  type SpecDocumentV0_25_0Value,
  currentSchemaUrl,
  readDocumentSidecar,
  readPlanDocumentFile,
} from "../../src/schemas/persisted.js";
import { projectExtractedPlan } from "../../src/schemas/planDocument.js";
import type { OpenQuestion } from "../../src/schemas/questions.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { SURFACE_SUMMARY_PLACEHOLDER, type SpecDocument } from "../../src/schemas/specDocument.js";
import { declaredSteps } from "../helpers/declaredSteps.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

// Real-git acceptance for spec artifact-decide §8 'Plan documents in flight
// are lifted and restamped, older ones still refused', 'Spec documents in
// flight are lifted by the rationale marker', 'Migration refuses rather than
// overwrite a hand edit', 'Migration names the approvals and plans it
// unsettles' and the migrate-documents half of 'Commit failure leaves the
// files' (§5.29, §5.31, §5.32, §5.49–§5.54). Every spec, plan, question,
// operator and grant is made up; older sidecars are built in the frozen
// shapes with their literal stamps, and their bodies with the frozen rendering.

const OPERATOR = "Ada Lovelace";
const NOW = "2026-10-21T09:28:11.427Z";
const MODEL = "claude-sonnet-5";
const EFFORT = "medium";

const LOG_ROTATION = "docs/specs/2609281200-log-rotation.md";
const PLAN_PRUNE = "docs/specs/2609251400-plan-prune.md";
const CACHE_KEYS = "docs/specs/2609271000-cache-keys.md";
const PLAN = "docs/plans/2609261000-plan-prune-store-plan.md";
const COMMIT_SUBJECT = "chore(artifacts): migrate documents to their current shapes";

let repoDir: string;
let configDir: string;
let stateRoot: string;
let originalCwd: string;

function git(args: readonly string[]): string {
  return boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repoDir });
}

function writeRepoFile(rel: string, content: string): void {
  const abs = join(repoDir, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content);
}

function readRepoFile(rel: string): string {
  return readFileSync(join(repoDir, rel), "utf8");
}

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function commitAll(message = "seed"): void {
  git(["add", "-A"]);
  git(["commit", "-q", "-m", message]);
}

function headSha(): string {
  return git(["rev-parse", "HEAD"]).trim();
}

function headFiles(): string[] {
  return git(["show", "--name-only", "--format=", "HEAD"]).trim().split("\n").toSorted();
}

function porcelain(): string {
  return git(["status", "--porcelain"]).trim();
}

function sidecarOf(path: string): string {
  return `${path.slice(0, -".md".length)}.json`;
}

function recordOf(kind: ArtifactKind, path: string): string {
  const record = approvalRecordPathFor(kind, path);
  if (record === null) throw new Error(`no record path for ${path}`);
  return record;
}

// ── Fixtures ──────────────────────────────────────────────────────────────

function question(id: string, rationale = "it is the cheaper choice", text?: string): OpenQuestion {
  return {
    id,
    question: text ?? `What about ${id}?`,
    options: [
      { id: `${id}-a`, label: "First", abandons: "the second" },
      { id: `${id}-b`, label: "Second", abandons: "the first" },
    ],
    recommendation: `${id}-a`,
    rationale,
  };
}

function marked(id: string, date: string): OpenQuestion {
  return question(id, `Decided by the author on ${date}, the author chose it`);
}

// The four marker cases of §9 Q12.
const MARKER_CASES: readonly OpenQuestion[] = [
  // Q1: marked in its question and its rationale.
  question(
    "Q1",
    "Decided by the author on 2026-09-28, records keep the trajectory",
    "Is rotation manual? (Decided by the author on 2026-09-28; not reopened.)",
  ),
  // Q2: unmarked.
  question("Q2"),
  // Q3: marked in its question only.
  question("Q3", "it is the cheaper choice", "Where do rotated logs go? (Decided by the author.)"),
  // Q4: marked in its rationale only, chosen against an earlier recommendation.
  {
    ...question(
      "Q4",
      "Decided by the author on 2026-09-30, against the previous recommendation (`Q4-a`)",
    ),
    recommendation: "Q4-b",
  },
];

function olderSpec(
  title: string,
  openQuestions: readonly OpenQuestion[],
): SpecDocumentV0_17_0Value {
  return {
    kind: "spec",
    title,
    ground: [{ path: "src/app/archive.ts", note: "where runs are archived" }],
    context: `${title} matters.`,
    problem: "The `-2` habit is the visible symptom.",
    productGoal: { statement: "Keep it bounded.", guidingRule: "Kept only while useful." },
    terminology: [],
    requirements: [
      {
        id: "R-main",
        title: "Main",
        pattern: "event",
        statement: "WHEN a run ends THE system SHALL tidy up.",
      },
    ],
    surface: [],
    nonGoals: [],
    acceptanceCriteria: [
      {
        id: "AC-1",
        name: "It tidies up",
        given: "a finished run",
        when: "it is tidied",
        // oxlint-disable-next-line unicorn/no-thenable -- given/when/then data, never awaited
        then: "nothing is left behind",
        refs: ["R-main"],
      },
    ],
    openQuestions: [...openQuestions],
    planningNote: { settled: [], open: [], constraints: [] },
    docsPage: { kind: "none", why: "the CLI reference covers it" },
  };
}

function specFrontmatter(status: string, approved = ""): string {
  return `---\nstatus: ${status}\ndate: 2026-09-25\naudience: maintainers\nscope: tidying\n${approved}---\n`;
}

// A headless spec stamped 0.17.0, its body the frozen rendering.
function writeOlderSpec(path: string, doc: SpecDocumentV0_17_0Value, frontmatter: string): string {
  const md = frontmatter + renderSpecBodyV0_17_0(doc);
  writeRepoFile(path, md);
  writeRepoFile(sidecarOf(path), json({ $schema: schemaUrl("spec-document", "0.17.0"), ...doc }));
  return md;
}

function surface0_25_0(name: string, binding: "normative" | "indicative", before: string | null) {
  return { surface: name, binding, before, after: "the new text" };
}

// The 0.25.0 shape: questions arbitrated, a surface of three elements, no summaries.
function spec0_25_0(title: string): SpecDocumentV0_25_0Value {
  const { openQuestions: _open, ...rest } = olderSpec(title, []);
  return {
    ...rest,
    surface: [
      surface0_25_0("cli: `phax prune <run>`", "normative", null),
      surface0_25_0("config: `phax.json` `archive.prune`", "indicative", '"archive": {}'),
      surface0_25_0("internal: phax-plan.json reconciliation", "indicative", null),
    ],
    openQuestions: [],
    arbitratedQuestions: [],
  };
}

// A headless spec stamped 0.25.0, its body the frozen 0.25.0 rendering.
function writeV0_25_0Spec(
  path: string,
  doc: SpecDocumentV0_25_0Value,
  frontmatter: string,
): string {
  const md = frontmatter + renderSpecBodyV0_25_0(doc);
  writeRepoFile(path, md);
  writeRepoFile(sidecarOf(path), json({ $schema: schemaUrl("spec-document", "0.25.0"), ...doc }));
  return md;
}

function olderPlan(sourceSpec: string | null) {
  return {
    kind: "plan",
    sourceSpec,
    completesSpec: sourceSpec === null ? null : true,
    run: { shortName: "plan-prune-store", title: "Plan prune store", requiredCommands: [] },
    preamble: {
      summary: "Two phases: the store, then the command.",
      requiredCommandsNote: "No extra commands.",
      technicalArbitrations: [],
    },
    phases: ["phase-01", "phase-02"].map((id) => ({
      id,
      title: `Step ${id}`,
      model: id === "phase-01" ? "claude-opus-5-5" : "claude-sonnet-5",
      effort: id === "phase-01" ? "high" : "medium",
      planMarkdownAnchor: `#${id}-step`,
      plannedFilesToCreate: [],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
      commit: { subject: `feat: ${id}`, body: "Do the step." },
      objective: "Do the step.",
      detailedInstructions: [],
      boundaryContracts: null,
      testStrategy: `- ${STEP_LINE_TEXT}`,
      implementationOrder: [],
      excludedScope: [],
      verification: "standard",
      expectedHandoff: "Nothing.",
    })),
  };
}

// Every older plan here writes its test strategy in the line format, so it lifts.
const STEP_LINE_TEXT = "The step does its work — small · example · the step's output · in-phase";
const STEP_LINE = {
  guarantee: "The step does its work",
  size: "small",
  technique: "example",
  oracle: "the step's output",
  loop: "in-phase",
  criterion: null,
};

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function planFrontmatter(status: string, sourceSpec: string | null, approved = ""): string {
  const lineage =
    sourceSpec === null
      ? "source-spec: null\n"
      : `source-spec: ${sourceSpec}\ncompletes-spec: true\n`;
  return `---\nstatus: ${status}\n${lineage}${approved}---\n`;
}

// A headless plan stamped 0.20.0, its body the plan renderer's before the gate profile.
function writeOlderPlan(sourceSpec: string | null, frontmatter: string): string {
  const sidecar = { $schema: schemaUrl("plan-document", "0.20.0"), ...olderPlan(sourceSpec) };
  const read = readDocumentSidecar("plan", sidecarOf(PLAN), sidecar);
  if (Result.isFailure(read)) throw new Error(read.failure.message);
  const { success } = read;
  if (success.shape === "current" || success.lift.kind !== "missing-gate-profile") {
    throw new Error("the 0.20.0 plan lifts without a gate profile");
  }
  const md = frontmatter + renderPlanBodyV0_38_0(success.lift.document);
  writeRepoFile(PLAN, md);
  writeRepoFile(sidecarOf(PLAN), json(sidecar));
  return md;
}

const PHASE_REASON = "Designs the prune store, which no code in the repository shows yet.";

// A plan body as migrate-documents leaves it: the body as written, plus the gate profile the
// operator named (`migrate` names `standard`), declared just before `## Required commands`.
function withGateProfile(md: string): string {
  return md.replace(
    "## Required commands",
    "## Gate profile\n\n`standard`\n\n## Required commands",
  );
}

// The 0.25.0 shape: questions in the preamble, a `modelReason` on each phase.
function plan0_25_0(): PlanDocumentV0_25_0Value {
  const { preamble, phases, ...rest } = olderPlan(null);
  return {
    ...rest,
    kind: "plan",
    sourceSpec: null,
    completesSpec: null,
    preamble: { ...preamble, openQuestions: [], arbitratedQuestions: [] },
    phases: phases.map(({ model, effort, ...phase }, i) => ({
      ...phase,
      modelReason: i === 1 ? PHASE_REASON : null,
      model,
      effort: effort as "high" | "medium",
    })) as unknown as PlanDocumentV0_25_0Value["phases"],
  };
}

// A headless plan stamped 0.25.0, its body the frozen 0.25.0 rendering.
function writeV0_25_0Plan(frontmatter: string): string {
  const doc = plan0_25_0();
  const md = frontmatter + renderPlanBodyV0_25_0(doc);
  writeRepoFile(PLAN, md);
  writeRepoFile(sidecarOf(PLAN), json({ $schema: schemaUrl("plan-document", "0.25.0"), ...doc }));
  return md;
}

// The 0.26.0 shape: mode, oracle and assignmentReason on each phase, the test
// strategy still a string.
function plan0_26_0(): PlanDocumentV0_26_0Value {
  const { preamble, phases, ...rest } = olderPlan(null);
  return {
    ...rest,
    kind: "plan",
    sourceSpec: null,
    completesSpec: null,
    preamble: { ...preamble, openQuestions: [], arbitratedQuestions: [] },
    phases: phases.map((phase, i) => ({
      ...phase,
      mode: "headless",
      oracle: null,
      assignmentReason: i === 1 ? PHASE_REASON : null,
    })) as unknown as PlanDocumentV0_26_0Value["phases"],
  };
}

// A headless plan stamped 0.26.0, its body the frozen 0.26.0 rendering.
function writeV0_26_0Plan(frontmatter: string): string {
  const doc = plan0_26_0();
  const md = frontmatter + renderPlanBodyV0_26_0(doc);
  writeRepoFile(PLAN, md);
  writeRepoFile(sidecarOf(PLAN), json({ $schema: schemaUrl("plan-document", "0.26.0"), ...doc }));
  return md;
}

function approvedStamp(): string {
  return `approved:\n  date: 2026-09-25\n  baseline: "${headSha().slice(0, 7)}"\n`;
}

// A 0.19.0 spec approval record, written before phax named the approver.
function writeOlderSpecRecord(path: string, md: string): void {
  writeRepoFile(
    recordOf("spec", path),
    json({
      $schema: schemaUrl("spec-approval-record", "0.19.0"),
      artifact: path,
      specFingerprint: artifactFingerprint(md),
      approvedAt: "2026-09-25T09:28:11.427Z",
      baseline: headSha(),
    }),
  );
}

function writeOlderPlanRecord(md: string, spec: { path: string; md: string }): void {
  writeRepoFile(
    recordOf("plan", PLAN),
    json({
      $schema: schemaUrl("plan-approval-record", "0.19.0"),
      artifact: PLAN,
      planFingerprint: artifactFingerprint(md),
      approvedAt: "2026-09-26T10:00:00.000Z",
      baseline: headSha(),
      sourceSpec: { path: spec.path, fingerprint: artifactFingerprint(spec.md) },
    }),
  );
}

// ── Running ───────────────────────────────────────────────────────────────

function layer() {
  return Layer.mergeAll(
    makeRootedNodeFileSystemLayer(repoDir),
    NodeGitLayer,
    makeFakeTerminal(false).layer,
  );
}

function migrate() {
  return Effect.runPromise(
    Effect.result(
      migrateDocuments({
        repoRoot: repoDir,
        stateRoot,
        extractPlanModel: MODEL,
        extractPlanEffort: EFFORT,
        nowIso: NOW,
        // Every older plan sidecar declares no gate profile; the operator names one.
        gateProfile: "standard",
      }).pipe(Effect.provide(layer())),
    ),
  );
}

async function migrated() {
  const result = await migrate();
  if (Result.isFailure(result)) throw new Error(`migration failed: ${result.failure.message}`);
  return result.success;
}

function approve(path: string) {
  return Effect.runPromise(
    Effect.result(
      transitionArtifactBy(path, "Approved", {
        repoRoot: repoDir,
        nowIso: NOW,
        commit: true,
        codeLink: null,
        by: "machine:roadmap-loop",
      }).pipe(Effect.provide(layer())),
    ),
  );
}

// `phax artifact status <path>` as printed, run from the repository.
async function statusLines(path: string): Promise<string[]> {
  process.chdir(repoDir);
  try {
    const { code, outLines } = await phaxCall(["artifact", "status", path]);
    expect(code).toBe(0);
    return [...outLines];
  } finally {
    process.chdir(originalCwd);
  }
}

function lineOf(lines: readonly string[], label: string): string | undefined {
  return lines.find((l) => l.startsWith(`${label}:`));
}

beforeEach(() => {
  originalCwd = process.cwd();
  configDir = mkdtempSync(join(tmpdir(), "phax-migrate-documents-config-"));
  stateRoot = join(configDir, "state");
  writeFileSync(join(configDir, "gitconfig"), "[user]\n\tuseConfigOnly = true\n");
  vi.stubEnv("GIT_CONFIG_GLOBAL", join(configDir, "gitconfig"));
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  repoDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-migrate-documents-")));
  initTestRepo(repoDir, {
    initialBranch: "main",
    identity: { name: OPERATOR, email: "ada@example.test" },
  });
  writeRepoFile("README.md", "fixture\n");
  commitAll("init");
});

afterEach(() => {
  process.chdir(originalCwd);
  vi.unstubAllEnvs();
  removeTempDir(repoDir);
  removeTempDir(configDir);
});

describe("migrate-documents — plan documents in flight", { timeout: 30_000 }, () => {
  it("restamps a Draft 0.20.0 plan with empty questions and the named gate profile, its lineage kept, its body gaining only the Gate profile section, its cache re-seeded", async () => {
    const md = writeOlderPlan(null, planFrontmatter("Draft", null));
    commitAll();

    const before = await statusLines(PLAN);
    expect(lineOf(before, "Authored")).toContain("(plan-document 0.20.0)");
    expect(before).toContain("    phax artifact migrate-documents");
    expect(lineOf(before, "Questions")).toBeUndefined();

    const result = await migrated();

    const sidecar = JSON.parse(readRepoFile(sidecarOf(PLAN))) as {
      $schema: string;
      sourceSpec: unknown;
      completesSpec: unknown;
      run: Record<string, unknown>;
      preamble: Record<string, unknown>;
      phases: Array<Record<string, unknown>>;
    };
    expect(sidecar.$schema).toBe(currentSchemaUrl("plan-document"));
    expect(sidecar.phases.map((phase) => phase["assignmentReason"])).toEqual([null, null]);
    expect(sidecar.phases.map((phase) => "modelReason" in phase)).toEqual([false, false]);
    expect(Object.keys(sidecar.phases[0] ?? {}).slice(-3)).toEqual([
      "assignmentReason",
      "model",
      "effort",
    ]);
    expect(sidecar.preamble["openQuestions"]).toEqual([]);
    expect(sidecar.preamble["arbitratedQuestions"]).toEqual([]);
    expect([sidecar.sourceSpec, sidecar.completesSpec]).toEqual([null, null]);
    expect(sidecar.run["gateProfile"]).toBe("standard");
    const after = readRepoFile(PLAN);
    expect(after).toBe(withGateProfile(md));
    expect(headFiles()).toEqual([PLAN, sidecarOf(PLAN)].toSorted());
    expect(git(["log", "-1", "--format=%s"]).trim()).toBe(COMMIT_SUBJECT);
    expect(porcelain()).toBe("");

    // The re-seeded cache holds the plan's projection: a run finds it without extraction.
    const lifted = readPlanDocumentFile(sidecarOf(PLAN), sidecar);
    if (Result.isFailure(lifted)) throw new Error(lifted.failure.message);
    const cached = await Effect.runPromise(
      readCacheEntry(stateRoot, planCacheKey(after, MODEL, EFFORT)).pipe(
        Effect.provide(makeRootedNodeFileSystemLayer(repoDir)),
      ),
    );
    expect(Option.getOrNull(cached)).toEqual(projectExtractedPlan(lifted.success));
    expect(Option.getOrNull(cached)?.phases.map((phase) => [phase.model, phase.effort])).toEqual([
      ["claude-opus-5-5", "high"],
      ["claude-sonnet-5", "medium"],
    ]);

    expect(renderDocumentMigrationReport(result)).toContain(
      `plan-document 0.20.0 → ${CURRENT_STAMPS["plan-document"]}`,
    );
    expect(lineOf(await statusLines(PLAN), "Authored")).toBe(
      `Authored:          headless — sidecar ${sidecarOf(PLAN)} (in sync)`,
    );
  });

  it("lifts a 0.25.0 plan with its reasons, re-rendering its Model reason lines as Assignment reason", async () => {
    const md = writeV0_25_0Plan(planFrontmatter("Draft", null));
    commitAll();
    expect(md).toContain(`\n**Model reason:** ${PHASE_REASON}\n`);

    const before = await statusLines(PLAN);
    expect(lineOf(before, "Authored")).toContain("(plan-document 0.25.0)");
    expect(before).toContain("    phax artifact migrate-documents");

    const result = await migrated();

    const sidecar = JSON.parse(readRepoFile(sidecarOf(PLAN))) as {
      $schema: string;
      phases: Array<Record<string, unknown>>;
    };
    expect(sidecar.$schema).toBe(currentSchemaUrl("plan-document"));
    expect(sidecar.phases.map((phase) => phase["assignmentReason"])).toEqual([null, PHASE_REASON]);
    expect(sidecar.phases.map((phase) => "modelReason" in phase)).toEqual([false, false]);
    expect(Object.keys(sidecar.phases[1] ?? {}).slice(-3)).toEqual([
      "assignmentReason",
      "model",
      "effort",
    ]);

    const after = readRepoFile(PLAN);
    expect(after).toContain(`\n**Assignment reason:** ${PHASE_REASON}\n`);
    expect(after).not.toContain("Model reason");
    expect(after).toBe(withGateProfile(md.replace("**Model reason:**", "**Assignment reason:**")));
    expect(headFiles()).toEqual([PLAN, sidecarOf(PLAN)].toSorted());
    expect(git(["log", "-1", "--format=%s"]).trim()).toBe(COMMIT_SUBJECT);
    expect(porcelain()).toBe("");
    expect(renderDocumentMigrationReport(result)).toContain(
      `plan-document 0.25.0 → ${CURRENT_STAMPS["plan-document"]}`,
    );
    expect(lineOf(await statusLines(PLAN), "Authored")).toBe(
      `Authored:          headless — sidecar ${sidecarOf(PLAN)} (in sync)`,
    );
  });

  // interactive-phases "One lift gives every phase its mode"; oracle-phases
  // "Lifted sidecars get oracle null".
  it.each([
    ["0.20.0", (fm: string) => writeOlderPlan(null, fm)],
    ["0.25.0", (fm: string) => writeV0_25_0Plan(fm)],
  ] as const)(
    "lifts a %s plan with mode headless and acceptance null on every phase, adding no Mode or acceptance line to plan.md",
    async (_release, write) => {
      const md = write(planFrontmatter("Draft", null));
      commitAll();

      await migrated();

      const sidecar = JSON.parse(readRepoFile(sidecarOf(PLAN))) as {
        $schema: string;
        phases: Array<Record<string, unknown>>;
      };
      expect(sidecar.$schema).toMatch(
        /^https:\/\/docs\.phax\.run\/schemas\/plan-document\/\d+\.\d+\.\d+\.json$/,
      );
      expect(sidecar.$schema).toBe(currentSchemaUrl("plan-document"));
      expect(sidecar.phases.map((phase) => [phase["mode"], phase["acceptance"]])).toEqual([
        ["headless", null],
        ["headless", null],
      ]);
      for (const phase of sidecar.phases) {
        const keys = Object.keys(phase);
        const at = keys.indexOf("optionalFilesToEdit");
        expect(keys.slice(at, at + 3)).toEqual(["optionalFilesToEdit", "mode", "acceptance"]);
      }
      const after = readRepoFile(PLAN);
      expect(after).not.toMatch(/\*\*Mode:\*\*|\*\*Oracle (phase|files):\*\*/);
      expect(after).toBe(
        withGateProfile(md.replace("**Model reason:**", "**Assignment reason:**")),
      );
    },
  );

  it("refuses a 0.25.0 plan whose body was edited by hand, writing nothing", async () => {
    writeV0_25_0Plan(planFrontmatter("Draft", null));
    writeRepoFile(PLAN, readRepoFile(PLAN).replace("Do the step.", "Do the step, by hand."));
    commitAll();
    const before = headSha();

    const result = await migrate();

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(DocumentMigrationRefusedError);
      expect(result.failure.message).toContain(
        `${PLAN} is not its sidecar's plan-document 0.25.0 rendering — a hand edit would be overwritten`,
      );
    }
    expect(headSha()).toBe(before);
    expect(JSON.parse(readRepoFile(sidecarOf(PLAN))).$schema).toBe(
      schemaUrl("plan-document", "0.25.0"),
    );
  });

  // ac-migrate-lift
  it("migrates a live 0.26.0 plan whose every test strategy follows the line format to its lines, its body gaining only the Gate profile section, and commits it", async () => {
    const md = writeV0_26_0Plan(planFrontmatter("Draft", null));
    commitAll();

    const result = await migrated();

    const sidecar = JSON.parse(readRepoFile(sidecarOf(PLAN))) as {
      $schema: string;
      phases: Array<Record<string, unknown>>;
    };
    expect(sidecar.$schema).toBe(currentSchemaUrl("plan-document"));
    expect(sidecar.phases.map((phase) => phase["testStrategy"])).toEqual([
      [STEP_LINE],
      [STEP_LINE],
    ]);
    expect(sidecar.phases.map((phase) => phase["assignmentReason"])).toEqual([null, PHASE_REASON]);
    expect(readRepoFile(PLAN)).toBe(withGateProfile(md));
    expect(headFiles()).toEqual([PLAN, sidecarOf(PLAN)].toSorted());
    expect(git(["log", "-1", "--format=%s"]).trim()).toBe(COMMIT_SUBJECT);
    expect(porcelain()).toBe("");
    expect(renderDocumentMigrationReport(result)).toContain(
      `plan-document 0.26.0 → ${CURRENT_STAMPS["plan-document"]}`,
    );
    expect(lineOf(await statusLines(PLAN), "Authored")).toBe(
      `Authored:          headless — sidecar ${sidecarOf(PLAN)} (in sync)`,
    );
  });

  // The strict answer restamped plan-document without changing its body: a
  // 0.28.0 sidecar reads through its frozen module, and migrating it rewrites
  // the sidecar, its body gaining only the gate profile the operator named.
  it("restamps a 0.28.0 plan to the current stamp, its Markdown gaining only the Gate profile section", async () => {
    const older = plan0_26_0();
    // The 0.28.0 sidecar still carries the `oracle` key; the current document
    // carries `acceptance` in its place.
    const doc28 = {
      ...older,
      phases: older.phases.map((phase) => ({ ...phase, testStrategy: [STEP_LINE] })),
    };
    const doc = {
      ...older,
      phases: older.phases.map(({ oracle: _oracle, ...phase }) => ({
        ...phase,
        acceptance: null,
        testStrategy: [STEP_LINE],
      })),
    } as unknown as PlanDocumentV0_38_0Value;
    const md = planFrontmatter("Draft", null) + renderPlanBodyV0_38_0(doc);
    writeRepoFile(PLAN, md);
    writeRepoFile(
      sidecarOf(PLAN),
      json({ $schema: schemaUrl("plan-document", "0.28.0"), ...doc28 }),
    );
    commitAll();

    const result = await migrated();

    expect(JSON.parse(readRepoFile(sidecarOf(PLAN)))).toEqual({
      $schema: currentSchemaUrl("plan-document"),
      ...doc,
      run: { ...doc.run, gateProfile: "standard" },
    });
    expect(readRepoFile(PLAN)).toBe(withGateProfile(md));
    expect(headFiles()).toEqual([PLAN, sidecarOf(PLAN)].toSorted());
    expect(renderDocumentMigrationReport(result)).toContain(
      `plan-document 0.28.0 → ${CURRENT_STAMPS["plan-document"]}`,
    );
  });

  // ac-migrate-refuse: the interactive-phases plan as it stood, made live.
  it("refuses a live 0.26.0 plan holding a prose test strategy, naming phase-01, its first departing line and the remedy, leaving it as it was", async () => {
    const archived = join(REPO_ROOT, "docs/plans/archive/2610230951-interactive-phases-plan");
    const sidecarText = readFileSync(`${archived}.json`, "utf8");
    const md = readFileSync(`${archived}.md`, "utf8").replace(
      /^---\n[\s\S]*?\n---\n/,
      planFrontmatter("Draft", null),
    );
    writeRepoFile(PLAN, md);
    writeRepoFile(sidecarOf(PLAN), sidecarText);
    commitAll();
    const before = headSha();

    const result = await migrate();

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(DocumentMigrationRefusedError);
      expect(result.failure.message).toContain(
        `${PLAN} phase-01 testStrategy line 1 departs from the test line format: "Write \`tests/unit/hold.test.ts\` first."\n` +
          "  Rewrite each phase's test strategy in the line format, in the sidecar and plan.md alike, or re-author the plan, then rerun.",
      );
    }
    expect(headSha()).toBe(before);
    expect(readRepoFile(PLAN)).toBe(md);
    expect(readRepoFile(sidecarOf(PLAN))).toBe(sidecarText);
    expect(porcelain()).toBe("");
  });

  it("refuses a 0.19.0 plan beside a spec as invalid, naming completesSpec, writing nothing", async () => {
    writeOlderSpec(PLAN_PRUNE, olderSpec("Plan prune", []), specFrontmatter("Draft"));
    const { completesSpec: _unrecorded, ...older } = olderPlan(PLAN_PRUNE);
    writeRepoFile(PLAN, `${planFrontmatter("Draft", PLAN_PRUNE)}# Plan prune store\n`);
    writeRepoFile(
      sidecarOf(PLAN),
      json({ $schema: schemaUrl("plan-document", "0.19.0"), ...older }),
    );
    commitAll();
    const head = headSha();

    // Status reads it as today: an invalid sidecar naming the missing completesSpec.
    expect(lineOf(await statusLines(PLAN), "Authored")).toMatch(
      /\(invalid sidecar — .*completesSpec/,
    );

    const result = await migrate();
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(DocumentMigrationRefusedError);
      expect(exitCodeForAuthoringError(result.failure)).toBe(12);
      expect(result.failure.message).toMatch(
        new RegExp(`^migrate refused: ${PLAN} has an invalid sidecar \\(.*completesSpec`),
      );
      expect(result.failure.message).not.toContain(PLAN_PRUNE);
    }
    expect(headSha()).toBe(head);
    expect(porcelain()).toBe("");
  });
});

describe("migrate-documents — spec documents in flight", { timeout: 30_000 }, () => {
  // The strict answer restamped spec-document without changing its body.
  it("restamps a 0.27.0 spec to the current stamp, its Markdown byte-identical", async () => {
    const older = spec0_25_0("Plan Prune");
    const doc = {
      ...older,
      surface: older.surface.map((element) => ({ ...element, summary: "An operator can prune." })),
    } as unknown as SpecDocument;
    const md = specFrontmatter("Draft") + renderSpecBody(doc);
    writeRepoFile(PLAN_PRUNE, md);
    writeRepoFile(
      sidecarOf(PLAN_PRUNE),
      json({ $schema: schemaUrl("spec-document", "0.27.0"), ...doc }),
    );
    commitAll();

    const result = await migrated();

    expect(JSON.parse(readRepoFile(sidecarOf(PLAN_PRUNE)))).toEqual({
      $schema: currentSchemaUrl("spec-document"),
      ...doc,
    });
    expect(readRepoFile(PLAN_PRUNE)).toBe(md);
    expect(headFiles()).toEqual([sidecarOf(PLAN_PRUNE)]);
    expect(renderDocumentMigrationReport(result)).toContain(
      `spec-document 0.27.0 → ${CURRENT_STAMPS["spec-document"]}`,
    );
  });

  it("lifts a Draft 0.17.0 spec by the rationale marker; approve waits for it", async () => {
    const doc = olderSpec("Log rotation", MARKER_CASES);
    writeOlderSpec(LOG_ROTATION, doc, specFrontmatter("Draft"));
    commitAll();

    const before = await statusLines(LOG_ROTATION);
    expect(lineOf(before, "Authored")).toBe(
      `Authored:          headless — sidecar ${sidecarOf(LOG_ROTATION)} (spec-document 0.17.0)`,
    );
    expect(before).toContain("    phax artifact migrate-documents");

    const head = headSha();
    const refused = await approve(LOG_ROTATION);
    expect(Result.isFailure(refused)).toBe(true);
    if (Result.isFailure(refused)) {
      expect(refused.failure).toBeInstanceOf(DocumentMigrationRequiredError);
      expect(exitCodeForError(refused.failure)).toBe(12);
      expect(refused.failure.message).toBe(
        `Approval refused: \`${sidecarOf(LOG_ROTATION)}\` is stamped spec-document 0.17.0\nhelp: run \`phax artifact migrate-documents\` first`,
      );
    }
    expect(headSha()).toBe(head);
    expect(porcelain()).toBe("");

    await migrated();
    expect(headFiles()).toEqual([LOG_ROTATION, sidecarOf(LOG_ROTATION)].toSorted());
    expect(readRepoFile(LOG_ROTATION).startsWith(specFrontmatter("Draft"))).toBe(true);

    const sidecar = JSON.parse(readRepoFile(sidecarOf(LOG_ROTATION))) as {
      openQuestions: { id: string }[];
      arbitratedQuestions: { id: string; verdict: Record<string, unknown> }[];
    };
    expect(sidecar.openQuestions.map((q) => q.id)).toEqual(["Q2", "Q3"]);
    expect(sidecar.arbitratedQuestions.map((q) => q.id)).toEqual(["Q1", "Q4"]);
    for (const q of sidecar.arbitratedQuestions) {
      expect(Object.keys(q.verdict).toSorted()).toEqual(
        ["abandoned", "at", "by", "chosen", "kind", "why"].toSorted(),
      );
      expect(q.verdict["by"]).toEqual({ kind: "unattributed" });
    }
    expect(sidecar.arbitratedQuestions[1]?.verdict).toMatchObject({
      chosen: "Q4-b",
      abandoned: ["Q4-a"],
      at: "2026-09-30",
    });

    const after = await statusLines(LOG_ROTATION);
    expect(lineOf(after, "Authored")).toBe(
      `Authored:          headless — sidecar ${sidecarOf(LOG_ROTATION)} (in sync)`,
    );
    expect(lineOf(after, "Questions")).toBe(
      "Questions:         4 — open 2 (Q2, Q3) · arbitrated 2 (2 lifted)",
    );
    const body = readRepoFile(LOG_ROTATION);
    expect(body).toContain("Decision: Q1-a — lifted, unattributed, 2026-09-28");
    expect(body).toContain("Decision: Q4-b — lifted, unattributed, 2026-09-30");
  });
});

describe(
  "migrate-documents — 0.25.0 specs gain the summary placeholder",
  { timeout: 30_000 },
  () => {
    // ac-lift
    it("lifts an Approved 0.25.0 spec with a placeholder per element, re-renders §6, names the spec and the plan it unsettles", async () => {
      const doc = spec0_25_0("Plan prune");
      const frontmatter = specFrontmatter("Approved", approvedStamp());
      const md = writeV0_25_0Spec(PLAN_PRUNE, doc, frontmatter);
      const planMd = writeOlderPlan(
        PLAN_PRUNE,
        planFrontmatter("Approved", PLAN_PRUNE, approvedStamp()),
      );
      writeOlderSpecRecord(PLAN_PRUNE, md);
      writeOlderPlanRecord(planMd, { path: PLAN_PRUNE, md });
      commitAll("approve before migration");
      const head = headSha();

      const result = await migrated();
      const lines = renderDocumentMigrationReport(result);
      const report = lines.join("\n");

      const sidecar = JSON.parse(readRepoFile(sidecarOf(PLAN_PRUNE))) as {
        $schema: string;
        surface: Array<Record<string, unknown>>;
      };
      expect(sidecar.$schema).toBe(currentSchemaUrl("spec-document"));
      expect(sidecar.surface).toHaveLength(3);
      for (const [i, element] of sidecar.surface.entries()) {
        expect(Object.keys(element)).toEqual(["surface", "summary", "binding", "before", "after"]);
        expect(element["summary"]).toBe(SURFACE_SUMMARY_PLACEHOLDER);
        expect({ ...element, summary: undefined }).toMatchObject({
          surface: doc.surface[i]?.surface,
          binding: doc.surface[i]?.binding,
          before: doc.surface[i]?.before,
          after: doc.surface[i]?.after,
        });
      }
      const { $schema: _stamp, surface: _surface, ...rest } = sidecar;
      const { surface: _was, ...recorded } = doc;
      expect(rest).toEqual(JSON.parse(JSON.stringify(recorded)));

      // §6 is re-rendered with a placeholder line under each heading; the frontmatter is kept.
      const after = readRepoFile(PLAN_PRUNE);
      expect(after.startsWith(frontmatter)).toBe(true);
      expect(after.split(`\nSummary: ${SURFACE_SUMMARY_PLACEHOLDER}\n`)).toHaveLength(4);
      expect(after).toContain(
        `### cli: \`phax prune <run>\` — normative\n\nSummary: ${SURFACE_SUMMARY_PLACEHOLDER}\n\n`,
      );
      expect(after).toBe(
        md.replace(
          /(\n### (?:cli|config|internal): [^\n]+\n\n)/g,
          `$1Summary: ${SURFACE_SUMMARY_PLACEHOLDER}\n\n`,
        ),
      );

      // One migration commit, exactly the spec and its sidecar, and the plan and its sidecar
      // (its body gains the Gate profile section).
      expect(git(["rev-list", "--count", `${head}..HEAD`]).trim()).toBe("1");
      expect(git(["log", "-1", "--format=%s"]).trim()).toBe(COMMIT_SUBJECT);
      expect(headFiles()).toEqual(
        [PLAN_PRUNE, sidecarOf(PLAN_PRUNE), PLAN, sidecarOf(PLAN)].toSorted(),
      );
      expect(porcelain()).toBe("");

      expect(report).toContain(
        "    now edited since approval — write its summaries, then re-approve it",
      );
      expect(report).toContain("stale (spec-changed)");
    });

    // ac-lift-report
    it("prints the summaries still to write on the lifted spec's line", async () => {
      const doc = spec0_25_0("Plan prune");
      writeV0_25_0Spec(PLAN_PRUNE, doc, specFrontmatter("Approved", approvedStamp()));
      commitAll("approve before migration");

      const lines = renderDocumentMigrationReport(await migrated());

      expect(lines.find((l) => l.includes(PLAN_PRUNE) && l.includes("Approved"))).toMatch(
        / · 3 summaries to write$/,
      );
    });

    // ac-lift-hand-edited
    it("refuses a hand-edited 0.25.0 spec, writing and committing nothing", async () => {
      const md = writeV0_25_0Spec(PLAN_PRUNE, spec0_25_0("Plan prune"), specFrontmatter("Draft"));
      const edited = md.replace("Plan prune matters.", "Plan prune matters a lot.");
      writeRepoFile(PLAN_PRUNE, edited);
      commitAll();
      const head = headSha();
      const sidecarBefore = readRepoFile(sidecarOf(PLAN_PRUNE));

      const result = await migrate();

      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.failure).toBeInstanceOf(DocumentMigrationRefusedError);
        expect(exitCodeForAuthoringError(result.failure)).toBe(12);
        expect(result.failure.message.split("\n")[0]).toBe(
          `migrate refused: ${PLAN_PRUNE} is not its sidecar's spec-document 0.25.0 rendering — a hand edit would be overwritten`,
        );
      }
      expect(headSha()).toBe(head);
      expect(readRepoFile(PLAN_PRUNE)).toBe(edited);
      expect(readRepoFile(sidecarOf(PLAN_PRUNE))).toBe(sidecarBefore);
      expect(porcelain()).toBe("");
    });

    // ac-archive-untouched
    it("leaves an archived 0.25.0 spec and its sidecar byte for byte, out of the commit, and approve is not refused on their account", async () => {
      const archived = "docs/specs/archive/2609011000-old-prune.md";
      const archivedMd = writeV0_25_0Spec(
        archived,
        spec0_25_0("Old prune"),
        specFrontmatter("Completed"),
      );
      const archivedSidecar = readRepoFile(sidecarOf(archived));
      writeV0_25_0Spec(LOG_ROTATION, spec0_25_0("Log rotation"), specFrontmatter("Draft"));
      commitAll();

      await migrated();

      expect(headFiles()).toEqual([LOG_ROTATION, sidecarOf(LOG_ROTATION)].toSorted());
      expect(readRepoFile(archived)).toBe(archivedMd);
      expect(readRepoFile(sidecarOf(archived))).toBe(archivedSidecar);
      expect(porcelain()).toBe("");
      // Nothing left to migrate: the archive is never on the list.
      expect(await migrated()).toEqual({ kind: "nothing-to-migrate" });
    });
  },
);

describe("migrate-documents — never overwrites a hand edit", { timeout: 30_000 }, () => {
  it("refuses a hand-edited body, then uncommitted changes, then migrates, then has nothing to migrate", async () => {
    const editedDoc = olderSpec("Log rotation", [question("Q2")]);
    const editedMd = writeOlderSpec(LOG_ROTATION, editedDoc, specFrontmatter("Draft"));
    writeOlderSpec(CACHE_KEYS, olderSpec("Cache keys", [question("Q3")]), specFrontmatter("Draft"));
    const handEdit = editedMd.replace("Log rotation matters.", "Log rotation matters a lot.");
    writeRepoFile(LOG_ROTATION, handEdit);
    commitAll();
    const head = headSha();
    const sidecarBefore = readRepoFile(sidecarOf(CACHE_KEYS));

    // 1. The hand-edited spec is named with both remedies; nothing moves.
    const first = await migrate();
    expect(Result.isFailure(first)).toBe(true);
    if (Result.isFailure(first)) {
      expect(first.failure).toBeInstanceOf(DocumentMigrationRefusedError);
      expect(exitCodeForAuthoringError(first.failure)).toBe(12);
      expect(first.failure.message.split("\n")).toEqual([
        `migrate refused: ${LOG_ROTATION} is not its sidecar's spec-document 0.17.0 rendering — a hand edit would be overwritten`,
        "  Re-author it headless (remove the artifact and its sidecar, then run " +
          "`phax artifact new spec log-rotation --headless --brief <file|->`), " +
          `or delete ${sidecarOf(LOG_ROTATION)} to demote the artifact to hand-authored. Then rerun.`,
      ]);
    }
    expect(headSha()).toBe(head);
    expect(readRepoFile(LOG_ROTATION)).toBe(handEdit);
    expect(readRepoFile(sidecarOf(CACHE_KEYS))).toBe(sidecarBefore);

    // 2. The edit moves out (committed), but the in-sync spec's sidecar is dirty.
    writeRepoFile(LOG_ROTATION, editedMd);
    commitAll("move the edit elsewhere");
    const reformatted = `${JSON.stringify(JSON.parse(sidecarBefore))}\n`;
    writeRepoFile(sidecarOf(CACHE_KEYS), reformatted);
    const head2 = headSha();
    const second = await migrate();
    expect(Result.isFailure(second)).toBe(true);
    if (Result.isFailure(second)) {
      expect(second.failure).toBeInstanceOf(ArtifactDirtyWriteSetError);
      expect(exitCodeForAuthoringError(second.failure)).toBe(12);
      expect(second.failure.message).toContain(sidecarOf(CACHE_KEYS));
    }
    expect(headSha()).toBe(head2);
    expect(readRepoFile(LOG_ROTATION)).toBe(editedMd);
    expect(readRepoFile(sidecarOf(CACHE_KEYS))).toBe(reformatted);

    // 3. The change is discarded: both specs migrate in one commit.
    git(["checkout", "--", sidecarOf(CACHE_KEYS)]);
    await migrated();
    expect(headFiles()).toEqual(
      [LOG_ROTATION, sidecarOf(LOG_ROTATION), CACHE_KEYS, sidecarOf(CACHE_KEYS)].toSorted(),
    );
    expect(git(["rev-list", "--count", `${head2}..HEAD`]).trim()).toBe("1");
    expect(porcelain()).toBe("");

    // 4. Nothing left: exit 0, no commit.
    const head4 = headSha();
    const fourth = await migrated();
    expect(fourth).toEqual({ kind: "nothing-to-migrate" });
    expect(renderDocumentMigrationReport(fourth)).toEqual([
      "nothing to migrate: every live spec and plan sidecar is at its current shape",
    ]);
    expect(headSha()).toBe(head4);
  });
});

describe("migrate-documents — names what it unsettles", { timeout: 30_000 }, () => {
  it("answers next with the approval of each Approved artifact left with no open question", async () => {
    const pruneDoc = olderSpec("Plan prune", [marked("Q1", "2026-09-24")]);
    const pruneMd = writeOlderSpec(
      PLAN_PRUNE,
      pruneDoc,
      specFrontmatter("Approved", approvedStamp()),
    );
    // An open question left: approve would refuse it, so no step approves it.
    const cacheDoc = olderSpec("Cache keys", [question("Q3")]);
    const cacheMd = writeOlderSpec(
      CACHE_KEYS,
      cacheDoc,
      specFrontmatter("Approved", approvedStamp()),
    );
    writeOlderSpecRecord(PLAN_PRUNE, pruneMd);
    writeOlderSpecRecord(CACHE_KEYS, cacheMd);
    writeRepoFile(
      "phax.json",
      JSON.stringify({
        $schema: currentSchemaUrl("phax-config"),
        name: "made-up",
        state: { root: stateRoot },
        beforeGate: [],
        gateProfiles: {
          standard: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "true", surface: "local", firing: "every-phase" }],
          },
        },
      }),
    );
    commitAll("approve before migration");
    process.chdir(repoDir);
    const home = isolatePhaxHome();

    const { code, outLines, errLines } = await phaxCall([
      "artifact",
      "migrate-documents",
      "--json",
    ]).finally(() => home.restore());

    expect(code, errLines.join("\n")).toBe(0);
    const value: unknown = JSON.parse(outLines.join("\n"));
    expect(value).toHaveProperty(
      "next",
      declaredSteps("artifact migrate-documents", { "approvals-outdated": [PLAN_PRUNE] }),
    );
  });

  it("names Approved specs left edited since approval, their open questions, and the plan left stale", async () => {
    // Plan prune: Approved, every question marked, so none stays open.
    const pruneDoc = olderSpec("Plan prune", [
      marked("Q1", "2026-09-24"),
      marked("Q2", "2026-09-24"),
    ]);
    const pruneMd = writeOlderSpec(
      PLAN_PRUNE,
      pruneDoc,
      specFrontmatter("Approved", approvedStamp()),
    );
    // Cache keys: Approved, with an unmarked Q3.
    const cacheDoc = olderSpec("Cache keys", [marked("Q1", "2026-09-26"), question("Q3")]);
    const cacheMd = writeOlderSpec(
      CACHE_KEYS,
      cacheDoc,
      specFrontmatter("Approved", approvedStamp()),
    );
    // The plan bound to plan-prune: Approved, recording the spec's fingerprint.
    const planMd = writeOlderPlan(
      PLAN_PRUNE,
      planFrontmatter("Approved", PLAN_PRUNE, approvedStamp()),
    );
    writeOlderSpecRecord(PLAN_PRUNE, pruneMd);
    writeOlderSpecRecord(CACHE_KEYS, cacheMd);
    writeOlderPlanRecord(planMd, { path: PLAN_PRUNE, md: pruneMd });
    commitAll("approve before migration");
    const records = [
      recordOf("spec", PLAN_PRUNE),
      recordOf("spec", CACHE_KEYS),
      recordOf("plan", PLAN),
    ];
    const recordsBefore = records.map(readRepoFile);
    const planSidecarBefore = JSON.parse(readRepoFile(sidecarOf(PLAN))) as Record<string, unknown>;

    const result = await migrated();
    const lines = renderDocumentMigrationReport(result);
    const report = lines.join("\n");

    expect(report).toContain("    now edited since approval — re-approve it");
    expect(report).toContain(
      "    now edited since approval, with open questions Q3 — reopen it and decide Q3 before re-approving",
    );
    // The plan's body gains its Gate profile section, so it is approved again.
    expect(report).toMatch(/plan-document 0\.20\.0 → .*\n {2}\S+ +Approved {2}open 0/);
    expect(report).toContain("    now edited since approval — re-approve it");
    expect(lines.slice(-3)).toEqual([
      "stale (spec-changed)",
      `  ${PLAN}  its spec ${PLAN_PRUNE} was re-rendered`,
      expect.stringMatching(new RegExp(`^committed [0-9a-f]{7} ${escape(COMMIT_SUBJECT)}$`)),
    ]);
    // Only the spec left with an open question is told to decide.
    expect(lines.filter((l) => l.includes("decide"))).toHaveLength(1);

    // Exactly the two specs, their sidecars, the plan and its sidecar.
    expect(headFiles()).toEqual(
      [
        PLAN_PRUNE,
        sidecarOf(PLAN_PRUNE),
        CACHE_KEYS,
        sidecarOf(CACHE_KEYS),
        PLAN,
        sidecarOf(PLAN),
      ].toSorted(),
    );
    expect(readRepoFile(PLAN)).toBe(withGateProfile(planMd));
    const planSidecar = JSON.parse(readRepoFile(sidecarOf(PLAN))) as Record<string, unknown>;
    expect([planSidecar["sourceSpec"], planSidecar["completesSpec"]]).toEqual([
      planSidecarBefore["sourceSpec"],
      planSidecarBefore["completesSpec"],
    ]);
    expect(records.map(readRepoFile)).toEqual(recordsBefore);

    // `phax plans status` reads the plan stale, with spec-changed evidence, and self-changed
    // evidence for its own body, which gained its Gate profile section.
    const { layer: backendLayer } = makeFakeBackend();
    const staleness = await Effect.runPromise(
      plansStalenessReport({
        config: null,
        repoRoot: repoDir,
        stateRoot,
        model: MODEL,
        effort: EFFORT,
        nowIso: NOW,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(makeRootedNodeFileSystemLayer(repoDir), NodeGitLayer, backendLayer),
        ),
      ),
    );
    expect(staleness.report).toEqual([
      {
        path: PLAN,
        result: {
          kind: "stale",
          evidence: [{ reason: "spec-changed", specPath: PLAN_PRUNE }, { reason: "self-changed" }],
        },
      },
    ]);

    const status = await statusLines(PLAN_PRUNE);
    expect(lineOf(status, "Edited since")).toBe("Edited since:      yes");
    expect(lineOf(status, "Approved")).toMatch(/ unattributed$/);
  });
});

describe("migrate-documents — names only the plans it makes stale", { timeout: 30_000 }, () => {
  async function migrateWithPlan(planStatus: string, recordedSpecMd: (md: string) => string) {
    const pruneMd = writeOlderSpec(
      PLAN_PRUNE,
      olderSpec("Plan prune", [marked("Q1", "2026-09-24")]),
      specFrontmatter("Approved", approvedStamp()),
    );
    const planMd = writeOlderPlan(
      PLAN_PRUNE,
      planFrontmatter(planStatus, PLAN_PRUNE, approvedStamp()),
    );
    writeOlderSpecRecord(PLAN_PRUNE, pruneMd);
    writeOlderPlanRecord(planMd, { path: PLAN_PRUNE, md: recordedSpecMd(pruneMd) });
    commitAll("approve before migration");
    return renderDocumentMigrationReport(await migrated()).join("\n");
  }

  it("does not name a plan that was already Stale", async () => {
    const report = await migrateWithPlan("Stale", (md) => md);
    expect(report).toContain(PLAN_PRUNE);
    expect(report).not.toContain("stale (spec-changed)");
  });

  it("does not name an Approved plan already behind its spec before migration", async () => {
    const report = await migrateWithPlan("Approved", (md) => `${md}\nAn earlier revision.\n`);
    expect(report).toContain(PLAN_PRUNE);
    expect(report).not.toContain("stale (spec-changed)");
  });
});

describe("migrate-documents — an unreadable sidecar", { timeout: 30_000 }, () => {
  it("refuses a live sidecar that is not JSON, naming it, and writes nothing", async () => {
    const md = writeOlderSpec(
      LOG_ROTATION,
      olderSpec("Log rotation", [question("Q2")]),
      specFrontmatter("Draft"),
    );
    writeOlderSpec(CACHE_KEYS, olderSpec("Cache keys", [question("Q3")]), specFrontmatter("Draft"));
    const broken = `${readRepoFile(sidecarOf(LOG_ROTATION))}}\n`;
    writeRepoFile(sidecarOf(LOG_ROTATION), broken);
    commitAll();
    const head = headSha();

    const result = await migrate();
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(DocumentMigrationRefusedError);
      expect(exitCodeForAuthoringError(result.failure)).toBe(12);
      expect(result.failure.message).toContain(
        `migrate refused: ${LOG_ROTATION} has an invalid sidecar`,
      );
    }
    expect(headSha()).toBe(head);
    expect(readRepoFile(LOG_ROTATION)).toBe(md);
    expect(readRepoFile(sidecarOf(LOG_ROTATION))).toBe(broken);
    expect(porcelain()).toBe("");
  });
});

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

describe("migrate-documents — commit failure", { timeout: 30_000 }, () => {
  it("fails with exit 12 and leaves the files written but uncommitted", async () => {
    writeOlderSpec(
      LOG_ROTATION,
      olderSpec("Log rotation", [question("Q2")]),
      specFrontmatter("Draft"),
    );
    commitAll();
    const head = headSha();
    const hook = join(repoDir, ".git", "hooks", "pre-commit");
    writeFileSync(hook, "#!/bin/sh\necho 'refused by hook' >&2\nexit 1\n");
    chmodSync(hook, 0o755);

    const result = await migrate();

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ArtifactCommitFailedError);
      expect(exitCodeForAuthoringError(result.failure)).toBe(12);
    }
    expect(headSha()).toBe(head);
    expect(JSON.parse(readRepoFile(sidecarOf(LOG_ROTATION)))).toMatchObject({
      $schema: currentSchemaUrl("spec-document"),
      arbitratedQuestions: [],
    });
    expect(readRepoFile(LOG_ROTATION)).toContain("## 9b. Arbitrated questions");
    // Written, and differing from HEAD: left for the operator to commit.
    expect(git(["diff", "HEAD", "--name-only"]).trim().split("\n").toSorted()).toEqual(
      [LOG_ROTATION, sidecarOf(LOG_ROTATION)].toSorted(),
    );
  });
});

describe("phax artifact migrate-documents — the command", { timeout: 30_000 }, () => {
  async function runCommand(...args: string[]): Promise<{ code: number; lines: string[] }> {
    process.chdir(repoDir);
    try {
      const result = await phaxCall(["artifact", "migrate-documents", ...args]);
      // stdout's lines, then stderr as one error sentence when the command failed.
      const lines = [...result.outLines];
      if (result.err !== "") {
        if (result.code === 0) lines.push(...result.errLines);
        else lines.push(`ERROR: ${result.err.trimEnd()}`);
      }
      return { code: result.code, lines };
    } finally {
      process.chdir(originalCwd);
    }
  }

  beforeEach(() => {
    vi.stubEnv("HOME", configDir);
    writeRepoFile(
      "phax.json",
      JSON.stringify({
        $schema: currentSchemaUrl("phax-config"),
        name: "test",
        beforeGate: [],
        gateProfiles: {
          fast: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "true", surface: "local", firing: "every-phase" }],
          },
        },
      }),
    );
    commitAll("config");
  });

  it("exits 0 with nothing to migrate, then migrates, and exits 12 on a refusal", async () => {
    expect(await runCommand()).toEqual({
      code: 0,
      lines: ["nothing to migrate: every live spec and plan sidecar is at its current shape"],
    });

    const md = writeOlderSpec(
      LOG_ROTATION,
      olderSpec("Log rotation", [question("Q2")]),
      specFrontmatter("Draft"),
    );
    writeRepoFile(LOG_ROTATION, md.replace("Log rotation matters.", "Edited."));
    commitAll();
    const refused = await runCommand();
    expect(refused.code).toBe(12);
    expect(refused.lines[0]).toBe(
      `ERROR: migrate refused: ${LOG_ROTATION} is not its sidecar's spec-document 0.17.0 rendering — a hand edit would be overwritten\n` +
        "  Re-author it headless (remove the artifact and its sidecar, then run " +
        "`phax artifact new spec log-rotation --headless --brief <file|->`), " +
        `or delete ${sidecarOf(LOG_ROTATION)} to demote the artifact to hand-authored. Then rerun.\n` +
        "help: phax artifact migrate-documents\n" +
        "      Fix each artifact as its line says, then run the migration again.",
    );

    writeRepoFile(LOG_ROTATION, md);
    commitAll("revert");
    const done = await runCommand();
    expect(done.code).toBe(0);
    expect(done.lines.at(-1)).toMatch(
      /^committed [0-9a-f]{7} chore\(artifacts\): migrate documents/,
    );
    expect(existsSync(join(repoDir, sidecarOf(LOG_ROTATION)))).toBe(true);
  });

  // The 0.33.0 shape is the 0.38.0 shape under its own stamp: a plan whose
  // phase-02 edits `editPath`, its body the 0.38.0 rendering.
  function writePlan0_33_0(editPath: string): { md: string; sidecar: string } {
    const older = plan0_26_0();
    const doc = {
      ...older,
      phases: older.phases.map(({ oracle: _oracle, ...phase }) => ({
        ...phase,
        acceptance: null,
        testStrategy: [STEP_LINE],
        plannedFilesToEdit: phase.id === "phase-02" ? [editPath] : [],
      })),
    } as unknown as PlanDocumentV0_38_0Value;
    const md = planFrontmatter("Draft", null) + renderPlanBodyV0_38_0(doc);
    const sidecar = json({ $schema: schemaUrl("plan-document", "0.33.0"), ...doc });
    writeRepoFile(PLAN, md);
    writeRepoFile(sidecarOf(PLAN), sidecar);
    commitAll();
    return { md, sidecar };
  }

  it("refuses a 0.33.0 plan sidecar listing ./src/x.ts, naming phase-02, plannedFilesToEdit and the path, leaving both files unchanged", async () => {
    const { md, sidecar } = writePlan0_33_0("./src/x.ts");
    const head = headSha();

    const refused = await runCommand();

    expect(refused.code).toBe(12);
    const message = refused.lines[0] ?? "";
    expect(message).toContain(PLAN);
    expect(message).toContain("phase-02");
    expect(message).toContain("plannedFilesToEdit");
    expect(message).toContain('"./src/x.ts"');
    expect(message).toContain('write "src/x.ts"');
    expect(message).toContain("Edit the path to its canonical form");
    expect(readRepoFile(PLAN)).toBe(md);
    expect(readRepoFile(sidecarOf(PLAN))).toBe(sidecar);
    expect(headSha()).toBe(head);
    expect(porcelain()).toBe("");
  });

  it("follows the refusal's remedy: the path made canonical in the sidecar and plan.md alike, a rerun migrates, and the plan can then be approved", async () => {
    const { md, sidecar } = writePlan0_33_0("./src/x.ts");
    expect((await runCommand()).code).toBe(12);
    // Refused while the sidecar is unmigrated, so approval comes after the rerun.
    const early = await approve(PLAN);
    expect(Result.isFailure(early) && early.failure).toBeInstanceOf(DocumentMigrationRequiredError);

    writeRepoFile(PLAN, md.replaceAll("./src/x.ts", "src/x.ts"));
    writeRepoFile(sidecarOf(PLAN), sidecar.replaceAll("./src/x.ts", "src/x.ts"));
    commitAll("make the path canonical");

    const rerun = await runCommand("--gate-profile", "fast");
    expect(rerun.code).toBe(0);
    const migratedSidecar = JSON.parse(readRepoFile(sidecarOf(PLAN))) as {
      $schema: string;
      phases: { id: string; plannedFilesToEdit: string[] }[];
    };
    expect(migratedSidecar.$schema).toBe(currentSchemaUrl("plan-document"));
    expect(migratedSidecar.phases.find((p) => p.id === "phase-02")?.plannedFilesToEdit).toEqual([
      "src/x.ts",
    ]);

    const approved = await approve(PLAN);
    expect(Result.isSuccess(approved)).toBe(true);
    expect(readRepoFile(PLAN)).toContain("status: Approved");
    expect(porcelain()).toBe("");
  });

  it("migrates a canonical 0.33.0 plan sidecar to the current stamp with the named gate profile, its Markdown gaining only the Gate profile section, the commit body naming it", async () => {
    const { md } = writePlan0_33_0("src/x.ts");

    const done = await runCommand("--gate-profile", "fast");

    expect(done.code).toBe(0);
    const migratedSidecar = JSON.parse(readRepoFile(sidecarOf(PLAN))) as {
      $schema: string;
      run: { gateProfile: string };
    };
    expect(migratedSidecar.$schema).toBe(currentSchemaUrl("plan-document"));
    expect(migratedSidecar.run.gateProfile).toBe("fast");
    expect(readRepoFile(PLAN)).toBe(
      md.replace("## Required commands", "## Gate profile\n\n`fast`\n\n## Required commands"),
    );
    expect(headFiles()).toEqual([PLAN, sidecarOf(PLAN)].toSorted());
    expect(git(["log", "-1", "--format=%B"])).toContain(PLAN);
    expect(porcelain()).toBe("");
  });
});

// ── The acceptance loop (spec acceptance-tests: ac-migrate, ac-unmigrated, ac-archived)

// The 0.32.0 shape: an oracle phase whose test line is in the loop `oracle`,
// declared with the `**Oracle phase:**` header lines the 0.32.0 renderer writes.
const ORACLE_LINE = {
  guarantee: "every pair is refused as the table says",
  size: "small",
  technique: "table",
  oracle: "transition table",
  loop: "oracle",
  criterion: "AC-1",
};

function plan0_32_0(): PlanDocumentV0_32_0Value {
  const older = plan0_26_0();
  return {
    ...older,
    phases: older.phases.map((phase, i) => ({
      ...phase,
      oracle:
        i === 0 ? { dischargedBy: "phase-02", files: ["tests/unit/pruneStore.test.ts"] } : null,
      testStrategy: [i === 0 ? ORACLE_LINE : STEP_LINE],
    })),
  } as unknown as PlanDocumentV0_32_0Value;
}

// A headless plan stamped `release` (0.32.0 and 0.28.0 render alike), its body
// the frozen 0.32.0 rendering.
function writePlan0_32_0(path: string, frontmatter: string, release = "0.32.0"): string {
  const doc = plan0_32_0();
  const md = frontmatter + renderPlanBodyV0_32_0(doc);
  writeRepoFile(path, md);
  writeRepoFile(sidecarOf(path), json({ $schema: schemaUrl("plan-document", release), ...doc }));
  return md;
}

describe("migrate-documents — the acceptance loop", { timeout: 30_000 }, () => {
  // ac-migrate: the sidecar's loop and phase key, and plan.md's test line and
  // header lines, all in one commit.
  it.each(["0.32.0", "0.28.0"])(
    "rewrites a %s plan's sidecar at the current stamp with the loop acceptance, and its plan.md test line, in one commit",
    async (release) => {
      const md = writePlan0_32_0(PLAN, planFrontmatter("Draft", null), release);
      commitAll();
      const head = headSha();

      const result = await migrated();

      const sidecar = JSON.parse(readRepoFile(sidecarOf(PLAN))) as {
        $schema: string;
        phases: Array<{ testStrategy: unknown[]; acceptance: unknown; oracle?: unknown }>;
      };
      expect(sidecar.$schema).toBe(currentSchemaUrl("plan-document"));
      expect(sidecar.phases.map((phase) => phase.testStrategy)).toEqual([
        [{ ...ORACLE_LINE, loop: "acceptance" }],
        [STEP_LINE],
      ]);
      // ac-migrate, the phase key half: `oracle: { dischargedBy, files }` is
      // rewritten `acceptance: { passedBy, files }`, in the same place, and the
      // old key is gone.
      expect(sidecar.phases.map((phase) => phase.acceptance)).toEqual([
        { passedBy: "phase-02", files: ["tests/unit/pruneStore.test.ts"] },
        null,
      ]);
      expect(sidecar.phases.every((phase) => !("oracle" in phase))).toBe(true);
      const after = readRepoFile(PLAN);
      expect(after).toContain("· acceptance · AC-1");
      expect(after).not.toContain("· oracle · AC-1");
      // ac-migrate, the header half: the header lines are re-rendered with the
      // acceptance words, the named gate profile gains its section, and nothing
      // else in the body changes.
      expect(after).toBe(
        withGateProfile(md)
          .replace("· oracle · AC-1", "· acceptance · AC-1")
          .replace(
            "**Oracle phase:** discharged by phase-02",
            "**Acceptance phase:** passed by phase-02",
          )
          .replace("**Oracle files:**", "**Acceptance test files:**"),
      );
      expect(after).toContain("**Acceptance phase:** passed by phase-02");
      expect(after).toContain("**Acceptance test files:** `tests/unit/pruneStore.test.ts`");
      expect(after).not.toContain("**Oracle phase:**");
      expect(after).not.toContain("**Oracle files:**");

      expect(git(["rev-list", "--count", `${head}..HEAD`]).trim()).toBe("1");
      expect(headFiles()).toEqual([PLAN, sidecarOf(PLAN)].toSorted());
      expect(porcelain()).toBe("");
      expect(renderDocumentMigrationReport(result)).toContain(
        `plan-document ${release} → ${CURRENT_STAMPS["plan-document"]}`,
      );
      expect(lineOf(await statusLines(PLAN), "Authored")).toBe(
        `Authored:          headless — sidecar ${sidecarOf(PLAN)} (in sync)`,
      );
    },
  );

  it("refuses a 0.32.0 plan whose body was edited by hand, writing nothing", async () => {
    const md = writePlan0_32_0(PLAN, planFrontmatter("Draft", null));
    writeRepoFile(PLAN, md.replace("Two phases: the store, then the command.", "Edited."));
    commitAll();
    const head = headSha();

    const result = await migrate();

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(DocumentMigrationRefusedError);
      expect(result.failure.message.split("\n")[0]).toBe(
        `migrate refused: ${PLAN} is not its sidecar's plan-document 0.32.0 rendering — a hand edit would be overwritten`,
      );
    }
    expect(headSha()).toBe(head);
    expect(porcelain()).toBe("");
  });

  // ac-unmigrated
  it("refuses to approve a plan whose sidecar is still 0.32.0, exit 12, naming migrate-documents", async () => {
    writePlan0_32_0(PLAN, planFrontmatter("Draft", null));
    commitAll();
    const head = headSha();

    const refused = await approve(PLAN);

    expect(Result.isFailure(refused)).toBe(true);
    if (Result.isFailure(refused)) {
      expect(refused.failure).toBeInstanceOf(DocumentMigrationRequiredError);
      expect(exitCodeForError(refused.failure)).toBe(12);
      expect(refused.failure.message).toBe(
        `Approval refused: \`${sidecarOf(PLAN)}\` is stamped plan-document 0.32.0\nhelp: run \`phax artifact migrate-documents\` first`,
      );
    }
    expect(headSha()).toBe(head);
    expect(porcelain()).toBe("");
    const lines = await statusLines(PLAN);
    expect(lineOf(lines, "Authored")).toBe(
      `Authored:          headless — sidecar ${sidecarOf(PLAN)} (plan-document 0.32.0)`,
    );
    expect(lines).toContain("    phax artifact migrate-documents");
  });

  // ac-archived
  it("leaves archived plans and specs that hold the oracle names byte for byte, out of the commit, and reads their status", async () => {
    const archivedPlan = "docs/plans/archive/2609011000-old-prune-plan.md";
    const archivedPlanMd = writePlan0_32_0(archivedPlan, planFrontmatter("Completed", null));
    const archivedSpec = "docs/specs/archive/2609011000-old-prune.md";
    const archivedSpecMd = writeV0_25_0Spec(
      archivedSpec,
      {
        ...spec0_25_0("Old prune"),
        context: "The oracle phase writes the oracle; a later phase discharges it.",
      },
      specFrontmatter("Completed"),
    );
    const planSidecar = readRepoFile(sidecarOf(archivedPlan));
    const specSidecar = readRepoFile(sidecarOf(archivedSpec));
    writePlan0_32_0(PLAN, planFrontmatter("Draft", null));
    commitAll();

    await migrated();

    expect(headFiles()).toEqual([PLAN, sidecarOf(PLAN)].toSorted());
    expect(readRepoFile(archivedPlan)).toBe(archivedPlanMd);
    expect(readRepoFile(sidecarOf(archivedPlan))).toBe(planSidecar);
    expect(readRepoFile(archivedSpec)).toBe(archivedSpecMd);
    expect(readRepoFile(sidecarOf(archivedSpec))).toBe(specSidecar);
    expect(porcelain()).toBe("");
    expect(await migrated()).toEqual({ kind: "nothing-to-migrate" });

    const status = await statusLines(archivedPlan);
    expect(status.filter((line) => line.startsWith("ERROR"))).toEqual([]);
    expect(lineOf(status, "Status")).toBeDefined();
  });
});
