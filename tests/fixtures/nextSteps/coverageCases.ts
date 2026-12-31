// One case per answer state a command declares (`answers: withSteps([...])`) whose entry in
// coverage.json has steps or a `because` of its own: the input its builder takes, and the value of
// each slot of the file's steps. A state the file gives as `sameAs` another has no case.
// tests/unit/nextSteps/coverageStates.test.ts builds each state and compares it with the file.

export interface CoverageCase {
  /** The command's words, as in `artifact decide`. */
  readonly command: string;
  /** The state's id in the file. */
  readonly state: string;
  /** What the state's builder takes. */
  readonly input: unknown;
  /** The value of each slot phax knows, `runsFrom`'s included. */
  readonly values: Readonly<Record<string, string>>;
}

const RUN = "gate-retry";
const PHASE = "phase-02";
// Words a shell needs quoted, so that a command is compared as it is rendered.
const PATH = "docs/plans/2609091413-plan prune-plan.md";
const PROCESS = "/home/ada/billing process";
const TASK = "Fix the typo in the export docs";

// A spec's path, whose slug the step that writes its plan takes.
const SPEC = "docs/specs/2609091412-plan-prune.md";
const SETTLED = { path: PATH, by: null };
const PATH_VALUES = { path: PATH };

const settled = (command: string, state: string, input: unknown = SETTLED): CoverageCase => ({
  command,
  state,
  input,
  values: PATH_VALUES,
});

const RUN_VALUES = { run: RUN };
const FIX_RUN = "fix-gate-retry-f2";
const FIX_VALUES = { "fix-run": FIX_RUN };
const DEVIATION = "docs/export page.md";
const PHASE_VALUES = { run: RUN, phase: PHASE };
const AT_PHASE = { shortName: RUN, phaseId: PHASE };

const SESSION = {
  provider: "claude-code",
  sessionId: "session-cr",
  worktreePath: "/wt/phase-02",
};

/** The commands of a review-stop document, which name the run by its own short name. */
const STOP_COMMANDS = {
  close: { argv: ["phax", "resume", RUN, "--yes"] },
  enterPhase: { argv: ["phax", "enter-phase", RUN, PHASE] },
  reset: { argv: ["phax", "reset-phase", RUN, PHASE] },
};

const paused = (state: string, input: object = AT_PHASE): CoverageCase => ({
  command: "run",
  state: `paused:${state}`,
  input,
  values: PHASE_VALUES,
});

export const COVERAGE_CASES: readonly CoverageCase[] = [
  // ── A run: its pauses, its stop, its review ──────────────────────────────
  paused("limit"),
  paused("network"),
  paused("handoff-turn"),
  paused("handoff-refused"),
  paused("gates-exhausted/configured"),
  paused("gates-exhausted/acceptance"),
  paused("gates-exhausted/protected-paths", { ...AT_PHASE, acceptance: false }),
  paused("gate-refused/configured", { ...AT_PHASE, acceptance: false }),
  paused("gate-refused/before-gate"),
  paused("no-changes"),
  paused("close-refused"),
  {
    command: "run",
    state: "stopped",
    input: { commands: STOP_COMMANDS, runRef: RUN },
    values: PHASE_VALUES,
  },
  {
    command: "run",
    state: "review_open/findings",
    input: { run: RUN, findings: { ids: ["F1"], session: SESSION }, pullRequest: false },
    values: { run: RUN, finding: "F1" },
  },
  { command: "run", state: "review_open/no-pull-request", input: RUN, values: RUN_VALUES },
  { command: "run", state: "review_open/pull-request", input: RUN, values: RUN_VALUES },
  {
    command: "run",
    state: "review_open/left-out",
    input: { run: RUN, reviews: ["compliance-review", "code-review"] },
    values: RUN_VALUES,
  },
  {
    command: "run",
    state: "review_open/process-plan",
    input: { root: PROCESS, path: PATH },
    values: { plan: PATH, process: PROCESS },
  },

  // ── The previews of a run, and where a run stands ────────────────────────
  { command: "run", state: "dry-run", input: { plan: PATH, options: [] }, values: PATH_VALUES },
  {
    command: "do",
    state: "dry-run",
    input: { task: { kind: "given", intent: TASK }, options: [], requester: "known" },
    values: { task: TASK },
  },
  // ── A fix run's landing on the run it reviewed ───────────────────────────
  { command: "do", state: "fix-landed", input: true, values: {} },
  {
    command: "do",
    state: "fix-landed/not-posted",
    input: { run: RUN, ids: ["F2"] },
    values: { run: RUN, findings: "F2" },
  },
  {
    command: "do",
    state: "fix-landed/not-pushed",
    input: { run: RUN, branch: "phax/gate-retry--phase-02", remote: "origin" },
    values: { run: RUN },
  },
  { command: "do", state: "fix-held", input: FIX_RUN, values: FIX_VALUES },
  {
    command: "do",
    state: "fix-stopped/conflict",
    input: { fixRun: FIX_RUN, tip: "9d0c3e7" },
    values: FIX_VALUES,
  },
  { command: "do", state: "fix-stopped/dirty", input: FIX_RUN, values: FIX_VALUES },
  { command: "do", state: "fix-stopped/red-gate", input: FIX_RUN, values: FIX_VALUES },
  { command: "do", state: "fix-stopped/uncommitted", input: FIX_RUN, values: FIX_VALUES },
  {
    command: "do",
    state: "fix-stopped/off-branch",
    input: { fixRun: FIX_RUN, branch: "phax/gate-retry--phase-02" },
    values: FIX_VALUES,
  },
  { command: "do", state: "fix-stopped/pull-request", input: FIX_RUN, values: FIX_VALUES },
  {
    command: "resume",
    state: "dry-run",
    input: { run: RUN, options: [], closesStop: false },
    values: RUN_VALUES,
  },
  { command: "session-info", state: "running", input: true, values: {} },
  { command: "session-info", state: "interrupted", input: RUN, values: RUN_VALUES },
  { command: "session-info", state: "failed", input: AT_PHASE, values: PHASE_VALUES },
  { command: "session-info", state: "finished", input: true, values: {} },
  { command: "enter-phase", state: "paused", input: RUN, values: RUN_VALUES },
  {
    command: "reset-phase",
    state: "preview",
    input: { run: RUN, phaseId: PHASE },
    values: PHASE_VALUES,
  },
  { command: "reset-phase", state: "reset", input: RUN, values: RUN_VALUES },

  // ── A run's lock, archive and prune ──────────────────────────────────────
  { command: "unlock", state: "removed", input: RUN, values: RUN_VALUES },
  { command: "unlock", state: "no-lock", input: true, values: {} },
  { command: "archive", state: "archived", input: { run: RUN }, values: RUN_VALUES },
  { command: "prune", state: "dry-run/deletable", input: [RUN], values: { runs: RUN } },
  { command: "prune", state: "dry-run/kept", input: true, values: {} },
  { command: "prune", state: "pruned", input: true, values: {} },

  // ── A phase's handoff draft ──────────────────────────────────────────────
  {
    command: "handoff justify",
    state: "remaining",
    input: [DEVIATION],
    values: { paths: DEVIATION },
  },
  { command: "handoff justify", state: "covered", input: true, values: {} },
  { command: "handoff add", state: "added", input: true, values: {} },
  {
    command: "handoff check",
    state: "uncovered",
    input: [DEVIATION],
    values: { paths: DEVIATION },
  },
  { command: "handoff check", state: "field", input: "delivered", values: { field: "delivered" } },
  { command: "handoff check", state: "accepted", input: true, values: {} },
  {
    command: "handoff deviations",
    state: "uncovered",
    input: [DEVIATION],
    values: { paths: DEVIATION },
  },
  { command: "handoff deviations", state: "none", input: true, values: {} },

  // ── The code review and the fates of its findings ────────────────────────
  {
    command: "review-code",
    state: "findings",
    input: { run: RUN, ids: ["F1"], session: SESSION },
    values: { run: RUN, finding: "F1" },
  },
  { command: "review-code", state: "no-finding", input: RUN, values: {} },
  {
    command: "finding list",
    state: "open/code-review",
    input: { run: RUN, ids: ["F1"] },
    values: { run: RUN, finding: "F1" },
  },
  {
    command: "finding list",
    state: "open/code-review-no-longer-in-review",
    input: { run: RUN, ids: ["F1"] },
    values: { run: RUN, finding: "F1" },
  },
  {
    command: "finding list",
    state: "open/code-review-fix-run",
    input: { run: FIX_RUN, ids: ["F1"] },
    values: { run: FIX_RUN, finding: "F1" },
  },
  { command: "finding list", state: "open/compliance", input: RUN, values: RUN_VALUES },
  {
    command: "finding list",
    state: "fix-lost",
    input: { run: RUN, ids: ["F1"] },
    values: { run: RUN, finding: "F1" },
  },
  { command: "finding list", state: "all-settled", input: true, values: {} },
  {
    command: "finding fix",
    state: "trailers-missing",
    input: { run: RUN, ids: ["F1"] },
    values: { run: RUN, findings: "F1" },
  },
  { command: "finding fix", state: "findings-open", input: RUN, values: RUN_VALUES },
  { command: "finding fix", state: "all-settled/no-pull-request", input: RUN, values: RUN_VALUES },
  { command: "finding fix", state: "all-settled/pull-request", input: RUN, values: {} },
  { command: "finding fix", state: "all-settled/no-longer-in-review", input: RUN, values: {} },

  // ── The transitions and authoring of artifacts ───────────────────────────
  {
    command: "artifact approve",
    state: "spec",
    input: SPEC,
    values: { path: SPEC, slug: "plan-prune" },
  },
  settled("artifact approve", "plan", PATH),
  settled("artifact stale", "stale"),
  settled("artifact reopen", "headless/spec"),
  settled("artifact reopen", "headless/plan"),
  settled("artifact reopen", "hand-authored/spec"),
  settled("artifact reopen", "hand-authored/plan"),
  settled("artifact revise", "open-questions", PATH),
  settled("artifact revise", "no-open-question/spec"),
  settled("artifact revise", "no-open-question/plan"),
  settled("artifact new spec", "skeleton", PATH),
  settled("artifact new spec", "open-questions", PATH),
  settled("artifact new spec", "no-open-question"),
  settled("artifact new plan", "skeleton", PATH),
  settled("artifact new plan", "open-questions", PATH),
  settled("artifact new plan", "no-open-question"),
  settled("artifact migrate-documents", "approvals-outdated", [PATH]),
  settled("artifact migrate-documents", "migrated", true),
  settled("artifact migrate-documents", "nothing-to-migrate", true),
  settled("adjust-plan", "session-ended", PATH),
  settled("artifact status", "edited/spec", PATH),
  settled("artifact status", "edited/plan", PATH),
  settled("artifact status", "older-shape", true),
  settled("artifact status", "finished", true),

  // ── Reading plans ────────────────────────────────────────────────────────
  settled("plans status", "stale", { paths: [PATH], applied: false }),
  settled("plans status", "fresh", true),
  settled("plans lint", "clean/draft", PATH),
  settled("plans lint", "clean/approved", PATH),
  settled("plans lint", "errors/headless", PATH),
  settled("plans lint", "errors/headless-settled", PATH),
  settled("plans lint", "errors/hand-authored", true),
  settled("plans overview", "draft", PATH),
  settled("plans overview", "approved", PATH),
  settled("plans overview", "other", true),
  settled("plans estimate", "go/approved", PATH),
  settled("plans estimate", "go/draft", PATH),
  settled("plans estimate", "wait", true),
  settled("plans estimate", "ledgers-missing", true),
  settled("plans estimate", "backfill-failed", true),

  // ── Publishing and reviewing ─────────────────────────────────────────────
  { command: "publish-pr", state: "findings-open", input: RUN, values: RUN_VALUES },
  { command: "publish-pr", state: "no-open-finding", input: RUN, values: RUN_VALUES },
  { command: "review-compliance", state: "findings", input: RUN, values: RUN_VALUES },
  { command: "review-compliance", state: "no-finding", input: RUN, values: {} },

  // ── Setting a project up ─────────────────────────────────────────────────
  { command: "init", state: "created", input: true, values: {} },
  { command: "init", state: "aborted", input: true, values: {} },
  { command: "agent probe", state: "enabled-missing", input: true, values: {} },
  { command: "agent probe", state: "differs", input: true, values: {} },
  { command: "agent probe", state: "matches", input: true, values: {} },
  {
    command: "agent setup providers",
    state: "preview/changes",
    input: { prune: false, withRouting: false },
    values: {},
  },
  { command: "agent setup providers", state: "preview/unchanged", input: true, values: {} },
  { command: "agent setup providers", state: "written", input: true, values: {} },
  { command: "schema upgrade", state: "upgraded", input: true, values: {} },
  { command: "schema upgrade", state: "current", input: true, values: {} },

  // ── The records ──────────────────────────────────────────────────────────
  { command: "records init", state: "sync-refused", input: true, values: {} },
  { command: "records init", state: "configured", input: true, values: {} },
  { command: "records sync", state: "disabled", input: true, values: {} },
  { command: "records sync", state: "ahead", input: true, values: {} },
  { command: "records sync", state: "level", input: true, values: {} },
  { command: "records status", state: "disabled", input: true, values: {} },
  { command: "records status", state: "not-fetched", input: true, values: {} },
  { command: "records status", state: "diverged", input: true, values: {} },
  { command: "records status", state: "ahead", input: true, values: {} },
  { command: "records status", state: "level", input: true, values: {} },
  { command: "records list", state: "disabled", input: true, values: {} },
  { command: "records list", state: "listed", input: true, values: {} },
  { command: "records explain", state: "records-disabled", input: true, values: {} },
  { command: "records explain", state: "explained", input: true, values: {} },

  // ── Deciding an artifact ─────────────────────────────────────────────────
  { command: "artifact decide", state: "open-questions", input: PATH, values: { path: PATH } },
  {
    command: "artifact decide",
    state: "no-open-question/spec",
    input: { path: PATH, by: null },
    values: { path: PATH },
  },
  {
    command: "artifact decide",
    state: "no-open-question/plan",
    input: { path: PATH, by: null },
    values: { path: PATH },
  },
];
