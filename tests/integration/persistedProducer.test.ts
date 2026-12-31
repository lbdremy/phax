// ac-producer and ac-identify-alone: drive phax's writers through in-memory
// ports — run creation (a `phax do` run's task and request included), status
// transitions, approvals, headless authoring, a gate run, a file
// reconciliation, a pushed brief, a phase record and a compliance review with
// its cost ledger entry —
// then check every persisted file they wrote. Each starts with `$schema`
// naming its format at that format's current stamp, carries no `version`,
// and is identified by `parseDocument` from its content alone. Every value
// here is made up.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as nativeJoin } from "node:path";
import { basename } from "node:path/posix";
import { patchAgentBindingSession, writeAgentBinding } from "../../src/app/agentBinding.js";
import { writeModelResolution, writeSecurityFile } from "../../src/app/interactiveFiles.js";
import { generateGlobalReconciliation } from "../../src/app/generateGlobalReconciliation.js";
import { prepareAdjustPlanSession } from "../../src/app/adjustPlan.js";
import { takeConfigSnapshot, writeConfigSnapshot } from "../../src/app/configSnapshot.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../src/domain/routing/defaults.js";
import { resolveModel, unfilteredRouting } from "../../src/domain/routing/resolve.js";
import { Effect, Result, Layer } from "effect";
import { beforeAll, describe, expect, it } from "vitest";
import { CURRENT_SHAPES } from "../../packages/schemas/src/generated/index.js";
import { parseDocument } from "../../packages/schemas/src/index.js";
import { putPlanApprovalRecord, putSpecApprovalRecord } from "../../src/app/approvalRecordStore.js";
import { authorArtifact, type AuthorArtifactInput } from "../../src/app/authorArtifact.js";
import { dispatch, type DispatcherContext } from "../../src/app/dispatcher.js";
import { stampBriefRequest } from "../../src/app/briefProvider.js";
import {
  ACCEPTANCE_PROVIDER_TIMEOUT_MS,
  runGates,
  serializeGateRequest,
  serializeAcceptanceRequest,
} from "../../src/app/gates.js";
import { makeAcceptanceRequest } from "../../src/domain/gate/acceptanceRequest.js";
import { pushBrief, writePhaseBriefRequest } from "../../src/app/pushedBrief.js";
import { phaseBriefRequest } from "../../src/domain/brief/request.js";
import { makeGateRequest } from "../../src/domain/gate/gateRequest.js";
import { createPhaseFolder } from "../../src/app/phaseFolder.js";
import { reconcilePhaseFiles } from "../../src/app/reconcilePhaseFiles.js";
import { publishRun } from "../../src/app/publishRun.js";
import { reviewCodeHeadless } from "../../src/app/reviewCode.js";
import { reviewCompliance } from "../../src/app/reviewCompliance.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import {
  deriveShortName,
  projectDoTask,
  resolveTaskAssignment,
} from "../../src/domain/doTask/project.js";
import { buildDoTaskFromShorthand, encodeBuiltTask } from "../../src/domain/doTask/shorthand.js";
import { runInitWizard } from "../../src/app/initWizard.js";
import { makeFakePrompt } from "../../src/infra/fakes/prompt.js";
import { writeDecisionRecord } from "../../src/app/writeDecisionRecord.js";
import { writeFateRecord } from "../../src/app/findingFateRecords.js";
import { writeReviewRecord } from "../../src/app/writeReviewRecord.js";
import { writeRevisionRecord } from "../../src/app/writeRevisionRecord.js";
import { writeRecord } from "../../src/app/writeRecord.js";
import {
  decodeShortName,
  type BranchName,
  type ClaudeSessionId,
  type PhaseId,
  type RunId,
  type WorktreePath,
} from "../../src/domain/branded.js";
import type { PhaxEvent } from "../../src/domain/events.js";
import type { RunReviewInfo } from "../../src/domain/runReviewInfo.js";
import type { RoutingResolution } from "../../src/domain/routing/types.js";
import { makeFakeBackend } from "../../src/infra/fakes/backend.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import { makeFakeSystemTelemetry } from "../../src/infra/fakes/systemTelemetry.js";
import {
  resolveAuthoringConfig,
  resolveCodeReviewConfig,
  resolveComplianceReviewConfig,
  resolvePublishConfig,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import type { PhaxPlan } from "../../src/schemas/phaxPlan.js";
import type { ResolvedRecordsConfig } from "../../src/schemas/recordsConfig.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { CURRENT_STAMPS } from "../../src/schemas/release.js";
import { FORMAT_IDS, schemaUrl, type FormatId } from "../../src/schemas/schemaUrl.js";
import type { ResolvedSecurityConfig } from "../../src/schemas/securityConfig.js";
import { processOutput } from "../helpers/processOutput.js";
import { defaultDoctrine, defaultReviewDoctrine } from "../helpers/doctrineRecord.js";
import { directRouting } from "../helpers/routingRecord.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";
import { testHome } from "../helpers/testHome.js";
import { reviewInstructions, sentInstructions } from "../helpers/doctrineRecord.js";

const STATE_ROOT = "/state";
const REPO_ROOT = "/work/example-repo";
// The new project `phax init` configures.
const INIT_ROOT = "/work/garden";
const NAMESPACE = "example";
const SHORT_NAME = "example-run";
const RUN_PATH = `${STATE_ROOT}/runs/${NAMESPACE}.${SHORT_NAME}`;
const PHASE_FOLDER = `${RUN_PATH}/phase-01`;
const WORKTREE = "/work/example-repo-worktrees/phase-01";
const BASELINE = "0123456789abcdef0123456789abcdef01234567";
const SPEC_NOW = "2026-01-01T09:00:00.000Z";
const PLAN_NOW = "2026-01-01T09:05:00.000Z";
const SOURCE_SPEC = "docs/specs/2601010800-example.md";

const RECORDS_IN_REPO: ResolvedRecordsConfig = {
  enabled: true,
  transcript: true,
  destination: { kind: "in-repo" },
  autoPush: false,
};

const security: ResolvedSecurityConfig = {
  profile: "secure",
  filesystem: { allowRead: [], allowWrite: [] },
  network: { profile: "provider-only" },
  mcp: { mode: "disabled", allow: [] },
  agentCommands: [],
};

const config: ResolvedConfig = {
  raw: {
    name: NAMESPACE,
    state: { root: STATE_ROOT },
    beforeGate: [],
    gateProfiles: {
      fast: {
        protectedPaths: [],
        beforeGate: [],
        steps: [{ command: "pnpm test", surface: "local", firing: "every-phase", output: "log" }],
      },
    },
  },
  stateRoot: STATE_ROOT,
  namespace: NAMESPACE,
  repoRoot: REPO_ROOT,
  maxFixAttempts: 1,
  extractPlanModel: "example-model",
  extractPlanEffort: "low",
  fileReconciliationMode: "report_only",
  publish: resolvePublishConfig(undefined),
  complianceReview: resolveComplianceReviewConfig(undefined),
  codeReview: resolveCodeReviewConfig(undefined),
  authoring: resolveAuthoringConfig(undefined),
  security: { ...security, profile: "unsafe" },
  records: RECORDS_IN_REPO,
};

const plan: PhaxPlan = {
  run: {
    shortName: SHORT_NAME,
    title: "Example run",
    branch: "phax/example-run",
    requiredCommands: [],
    gateProfile: "fast",
  },
  phases: [
    {
      id: "phase-01",
      title: "Add the example module",
      model: "example-model",
      effort: "medium",
      planMarkdownAnchor: "#phase-01-example",
      plannedFilesToCreate: ["src/example.ts"],
      plannedFilesToEdit: [],
      optionalFilesToEdit: [],
      mode: "headless",
      acceptance: null,
      testLines: [],
      commit: { subject: "feat: add the example module", body: "Adds the example module." },
    },
  ],
};

const resolution: RoutingResolution = {
  requested: { model: "example-model", family: "claude-opus", effort: "high" },
  selected: {
    provider: "claude-code",
    family: "claude-opus",
    concreteModel: "example-model",
    thinking: "high",
  },
  relationship: "exact",
  route: { kind: "direct" },
  reason: "exact match",
};

const SPEC_DOCUMENT = {
  $schema: currentSchemaUrl("spec-document"),
  kind: "spec",
  title: "Example spec",
  ground: [{ path: "src/example.ts", note: "the module the spec changes" }],
  context: "An example context.",
  problem: "An example problem.",
  productGoal: { statement: "An example goal.", guidingRule: "Keep it small." },
  terminology: [{ term: "example", definition: "a made-up thing" }],
  requirements: [
    { id: "req-one", title: "One", pattern: "ubiquitous", statement: "The tool shall work." },
  ],
  surface: [
    {
      surface: "cli: example",
      summary: "An operator can run the example.",
      binding: "normative",
      before: null,
      after: "example --flag",
    },
  ],
  nonGoals: ["Anything else."],
  acceptanceCriteria: [
    {
      id: "ac-one",
      name: "It works",
      given: "a repository",
      when: "the tool runs",
      // The criterion's given/when/then is data, never awaited.
      // eslint-disable-next-line unicorn/no-thenable
      then: "it works",
      refs: ["req-one"],
    },
  ],
  openQuestions: [],
  arbitratedQuestions: [],
  planningNote: { settled: ["One phase."], open: [], constraints: [] },
  docsPage: { kind: "none", why: "Nothing user-facing." },
};

// A plan document phase states its lines as `testStrategy`, never `testLines`.
const { testLines: _planLines, ...planPhaseFields } = plan.phases[0];

const PLAN_DOCUMENT = {
  $schema: currentSchemaUrl("plan-document"),
  kind: "plan",
  sourceSpec: SOURCE_SPEC,
  completesSpec: true,
  run: {
    shortName: SHORT_NAME,
    title: "Example run",
    requiredCommands: [],
    gateProfile: "standard",
  },
  preamble: {
    summary: "An example plan.",
    requiredCommandsNote: "No command beyond the gate.",
    technicalArbitrations: [],
    openQuestions: [],
    arbitratedQuestions: [],
  },
  phases: [
    {
      ...planPhaseFields,
      objective: "The example module exists.",
      detailedInstructions: ["Create src/example.ts."],
      boundaryContracts: null,
      testStrategy: [
        {
          guarantee: "The example module returns its value",
          size: "small",
          technique: "example",
          oracle: "the module's output",
          loop: "in-phase",
          criterion: null,
        },
      ],
      implementationOrder: ["Write the test.", "Write the module."],
      excludedScope: ["Everything else."],
      verification: "The standard gate.",
      expectedHandoff: "The module's exports.",
      assignmentReason: null,
    },
  ],
};

const APPROVED_SPEC = `---
status: Approved
date: 2026-01-01
audience: implementation planning
scope: functional behavior
approved:
  date: 2026-01-01
  baseline: abc1234
---
# Example spec
`;

// A report step's stdout, stamped at the format's current stamp: one finding.
const FAILING_REPORT = JSON.stringify({
  $schema: currentSchemaUrl("gate-report"),
  outcome: "checked",
  findings: [
    {
      id: "example-pure src/domain/example.ts",
      rule: "a module under src/domain/ imports no node: module",
      location: { file: "src/domain/example.ts", lines: [3, 3] },
      message: "imports node:fs",
      related: [],
      guide: null,
    },
  ],
  review: [],
});

// A brief provider's stdout, stamped at the format's current stamp.
const BRIEF_REPORT = JSON.stringify({
  $schema: currentSchemaUrl("brief-report"),
  rules: [
    {
      rule: "a module under src/ imports no node: module",
      files: ["src/example.ts"],
      guide: null,
    },
  ],
  findings: [],
});

const COMPLIANCE_VERDICT = JSON.stringify({
  $schema: schemaUrl("compliance-review-answer", CURRENT_STAMPS["compliance-review-answer"]),
  verdict: "conformant",
  summary: "The run delivers the plan.",
  perPhase: [{ phaseId: "phase-01", verdict: "conformant", findings: [] }],
  unplannedChanges: [],
  unmetPromises: [],
  attentionPoints: [],
  pointers: [],
});

const CODE_REVIEW_ANSWER = JSON.stringify({
  $schema: schemaUrl("code-review-answer", CURRENT_STAMPS["code-review-answer"]),
  findings: [
    {
      severity: "concern",
      file: "src/example.ts",
      line: 3,
      message: "The example module has no caller yet.",
      lens: "core",
      escape: "omission",
      criterion: null,
      suggestion: "Call it from the example command.",
    },
  ],
});

/** One file phax wrote: where, and its parsed content. */
interface Written {
  readonly location: string;
  readonly format: FormatId;
  readonly document: Readonly<Record<string, unknown>>;
}

/**
 * The format a written file's location maps to, or undefined for a file that
 * is not a persisted format (logs, markdown, the cache).
 * `document.json` in an authoring session holds the document of its kind.
 */
function formatAt(
  location: string,
  authoringKinds: ReadonlyMap<string, FormatId>,
): FormatId | undefined {
  const name = basename(location);
  // Every phax.json phax writes is phax-config: phax init's, and no copy in a run folder.
  if (name === "phax.json") return "phax-config";
  if (name === "registry.json") return "registry";
  if (name === "run-status.json") return "run-status";
  if (name === "status.json") return "phase-status";
  if (name === "phax-plan.json") return "phax-plan";
  if (name === "compliance-review.json") return "compliance-review";
  // The session's answer under `.phax-context` holds the contract's `version`,
  // not a persisted file.
  if (name === "code-review.json" && !location.includes("/.phax-context/")) return "code-review";
  // The headless review writes its session record beside code-review.json.
  if (name === "code-review-session.json") return "code-review-session";
  if (name === "publication.json") return "publication";
  if (name === "agent-binding.json") return "agent-binding";
  if (name === "model-resolution.json") return "model-resolution";
  if (name === "global-file-reconciliation.json") return "global-file-reconciliation";
  if (name === "config-snapshot.json") return "config-snapshot";
  // A `phax do` run keeps its task and its request in the run folder and in phase-01/.
  if (name === "do-task.json") return "do-task";
  if (name === "do-request.json") return "do-request";
  if (name === "security.json") return "security-posture";
  // `phax adjust-plan` writes its session record under the landed run's adjust-plan-sessions/.
  if (name === "session.json" && location.includes("/adjust-plan-sessions/")) {
    return "adjust-plan-session";
  }
  if (name === "cost-ledger.json") return "cost-ledger";
  if (name === "gate-attribution.json") return "gate-attribution";
  // A gate attempt's step record holds the gate-attribution format.
  if (/^checks-attempt-\d{2,}\.attribution\.json$/.test(name)) return "gate-attribution";
  if (name === "file-reconciliation.json") return "phase-file-reconciliation";
  if (name === "brief-request.json") return "brief-request";
  if (/^brief-\d{2,}\.json$/.test(name)) return "brief-record";
  if (/\.report-\d{2,}\.json$/.test(name)) return "gate-report";
  if (name.endsWith(".acceptance-request.json")) return "acceptance-request";
  if (name.endsWith(".request.json")) return "gate-request";
  if (name === "record.json") {
    // A fate record's key is `<runId>/finding/<id>/<NN>`.
    if (/^records:[^/]+\/finding\/[FC][1-9][0-9]*\/[0-9]{2,}\/record\.json$/.test(location)) {
      return "finding-fate-record-manifest";
    }
    if (location.startsWith("records:decision/")) return "decision-record-manifest";
    if (location.startsWith("records:revision/")) return "revision-record-manifest";
    // A review entry's key is `<runId>/<review>`, beside the run's phase records.
    if (/^records:[^/]+\/(compliance-review|code-review)\/record\.json$/.test(location)) {
      return "review-record-manifest";
    }
    return location.includes("authoring/") ? "authoring-record-manifest" : "phase-record-manifest";
  }
  if (name === "document.json") {
    const id = [...authoringKinds.keys()].find((key) => location.includes(`/${key}/`));
    return id === undefined ? undefined : authoringKinds.get(id);
  }
  if (location === "docs/plans/approvals.json") return "plan-approvals";
  if (location === "docs/specs/approvals.json") return "spec-approvals";
  if (/^docs\/plans\/approvals\/[^/]+\.json$/.test(location)) return "plan-approval-record";
  if (/^docs\/specs\/approvals\/[^/]+\.json$/.test(location)) return "spec-approval-record";
  if (/^docs\/specs\/[^/]+\.json$/.test(location)) return "spec-document";
  if (/^docs\/plans\/[^/]+\.json$/.test(location)) return "plan-document";
  return undefined;
}

async function driveWriters(): Promise<ReadonlyArray<Written>> {
  const fs = makeFakeFileSystem();
  const git = makeFakeGit();
  const shell = makeFakeShell();
  const backend = makeFakeBackend();
  const github = makeFakeGitHub();
  git.impl.setHeadCommit("a1b2c3d4".repeat(5));
  const layer = Layer.mergeAll(
    fs.layer,
    git.layer,
    shell.layer,
    backend.layer,
    github.layer,
    makeFakeSystemTelemetry().layer,
  );
  const run = <A, E>(effect: Effect.Effect<A, E, Layer.Success<typeof layer>>) =>
    Effect.runPromise(Effect.result(Effect.provide(effect, layer)));

  // Inputs the test hands phax, never files phax wrote.
  const seeded = new Set<string>();
  const seed = (path: string, content: string) => {
    seeded.add(path);
    fs.impl.setFile(path, content);
  };

  // Run creation: run status, phax-plan and the registry.
  const shortName = Result.getOrThrow(decodeShortName(SHORT_NAME));
  const created = await run(
    createRunFolder(shortName, "# Example plan\n", plan, config, RECORDED_RUN),
  );
  if (Result.isFailure(created)) throw new Error("createRunFolder failed");

  // A `phax do` run's creation: the shorthand's task projected into its one-phase plan, kept as
  // do-task.json with its do-request.json in the run folder and in phase-01/.
  const doTask = buildDoTaskFromShorthand({
    intent: "Export the example report\n\nKeep the columns in order.",
    files: ["src/report.ts", "docs/report.md"],
    presentAtStart: new Set(["docs/report.md"]),
    gateProfile: "standard",
    model: null,
    effort: null,
  });
  const doAssignment = resolveTaskAssignment(doTask);
  const doShortName = deriveShortName(doTask.title);
  const doProjection = projectDoTask(doTask, doAssignment, doShortName);
  const doCreated = await run(
    createRunFolder(
      doShortName,
      doProjection.planMd,
      doProjection.plan,
      config,
      RECORDED_RUN,
      undefined,
      false,
      { selection: "none" },
      undefined,
      {
        text: encodeBuiltTask(doTask),
        request: {
          $schema: currentSchemaUrl("do-request"),
          input: "arguments",
          requester: { kind: "machine", grant: "example-orchestrator" },
          model: doAssignment.model,
          effort: doAssignment.effort,
          modelSource: doAssignment.modelSource,
          effortSource: doAssignment.effortSource,
          fixes: null,
          testFirst: null,
        },
        fix: null,
      },
    ),
  );
  if (Result.isFailure(doCreated)) throw new Error("createRunFolder failed for the do run");

  const phase = plan.phases[0];
  if (phase === undefined) throw new Error("no phase");
  await run(
    createPhaseFolder(
      RUN_PATH,
      phase,
      0,
      {
        kind: "created",
        branch: "phax/example-run--phase-01" as BranchName,
        base: "0123456789abcdef0123456789abcdef01234567",
      },
      REPO_ROOT,
    ),
  );

  // Two dispatched transitions: the run starts, then its phase.
  const ctx: DispatcherContext = {
    runPath: RUN_PATH,
    shortName: SHORT_NAME,
    phaseFolderPath: PHASE_FOLDER,
    phaseId: "phase-01",
  };
  const eventFields = {
    eventId: "evt-0001",
    occurredAt: "2026-01-01T09:10:00.000Z",
    run: SHORT_NAME as RunId,
    phase: "phase-01" as PhaseId,
  };
  const runStarted: PhaxEvent = { type: "RunStarted", ...eventFields };
  const phaseStarted: PhaxEvent = {
    type: "PhaseStartRequested",
    ...eventFields,
    phaseId: "phase-01" as PhaseId,
  };
  for (const event of [runStarted, phaseStarted]) {
    const dispatched = await run(dispatch(event, ctx));
    if (Result.isFailure(dispatched) || dispatched.success.disposition !== "Handled") {
      throw new Error(`${event.type} was not handled`);
    }
  }

  // A plan approval and a spec approval.
  await run(
    putPlanApprovalRecord(
      "docs/plans/2601010900-example-plan.md",
      {
        planFingerprint: "plan-fingerprint-0001",
        approvedAt: SPEC_NOW,
        baseline: BASELINE,
        sourceSpec: { path: SOURCE_SPEC, fingerprint: "spec-fingerprint-0001" },
      },
      null,
      { kind: "machine", grant: "roadmap-loop" },
    ),
  );
  await run(
    putSpecApprovalRecord(
      SOURCE_SPEC,
      {
        specFingerprint: "spec-fingerprint-0001",
        approvedAt: SPEC_NOW,
        baseline: BASELINE,
      },
      { kind: "operator", name: "Ada Lovelace" },
    ),
  );

  // Two headless authoring sessions, records on: a sidecar, the session's
  // document.json and an authoring record each.
  const authoringKinds = new Map<string, FormatId>();
  seed(SOURCE_SPEC, APPROVED_SPEC);
  const authoring: ReadonlyArray<readonly [Partial<AuthorArtifactInput>, string, FormatId]> = [
    [{ kind: "spec", nowIso: SPEC_NOW }, JSON.stringify(SPEC_DOCUMENT), "spec-document"],
    [
      {
        kind: "plan",
        nowIso: PLAN_NOW,
        sourceSpec: SOURCE_SPEC,
        completion: { last: true, notLast: false },
      },
      JSON.stringify(PLAN_DOCUMENT),
      "plan-document",
    ],
  ];
  for (const [overrides, finalText, format] of authoring) {
    backend.impl.addRunResponse({
      sessionId: "session-authoring" as ClaudeSessionId,
      outputPath: `${STATE_ROOT}/authoring/output.jsonl`,
      finalText,
    });
    const authored = await run(
      authorArtifact({
        kind: "spec",
        slug: "example",
        brief: { text: "An example brief.\n", path: "brief.md" },
        sourceSpec: null,
        completion: { last: false, notLast: false },
        model: "example-model",
        effort: "high",
        resolution,
        instructions: sentInstructions("# example skill\n"),
        doctrinePath: null,
        security,
        repoRoot: REPO_ROOT,
        stateRoot: STATE_ROOT,
        extractPlanModel: "example-model",
        extractPlanEffort: "medium",
        nowIso: SPEC_NOW,
        records: RECORDS_IN_REPO,
        publishRemote: "origin",
        architectureProvider: false,
        assignmentBounds: false,
        gateProfiles: [],
        acceptanceProvider: false,
        output: { warn: () => {} },
        ...overrides,
      }),
    );
    if (Result.isFailure(authored)) {
      throw new Error(`authoring ${format} failed: ${JSON.stringify(authored.failure)}`);
    }
    expect(authored.success.record).toMatchObject({ kind: "written" });
    authoringKinds.set(authored.success.authoringId, format);
  }

  // One gate run: request, attribution and report documents.
  shell.impl.setResponse("pnpm audit", { exitCode: 1, stdout: FAILING_REPORT, stderr: "" });
  await run(
    runGates({
      steps: [
        {
          command: "pnpm audit",
          surface: "local",
          firing: "every-phase",
          output: "gate-report",
          input: "gate-request",
        },
      ],
      cwd: WORKTREE,
      attemptLogPath: `${PHASE_FOLDER}/checks-attempt-01.log`,
      attributionPath: `${PHASE_FOLDER}/gate-attribution.json`,
      phaseId: "phase-01",
      gateRequest: serializeGateRequest(
        makeGateRequest({
          phaseId: "phase-01",
          base: "0123456789abcdef0123456789abcdef01234567",
          terminal: true,
          phases: plan.phases,
        }),
      ),
    }),
  );

  // A second gate attempt with a report step: the gate saves the report as
  // printed, so the step's own stamp is the format's current one.
  shell.impl.setResponse("pnpm report", { exitCode: 0, stdout: FAILING_REPORT, stderr: "" });
  await run(
    runGates({
      steps: [
        {
          command: "pnpm report",
          surface: "structural",
          firing: "every-phase",
          output: "gate-report",
        },
      ],
      cwd: WORKTREE,
      attemptLogPath: `${PHASE_FOLDER}/checks-attempt-02.log`,
      attributionPath: `${PHASE_FOLDER}/gate-attribution.json`,
      phaseId: "phase-01",
      gateRequest: "",
    }),
  );

  // A third gate attempt with the acceptance step: the gate saves the
  // acceptance request it writes on the provider's stdin.
  shell.impl.setResponse("./oracles", { exitCode: 0, stdout: FAILING_REPORT, stderr: "" });
  await run(
    runGates({
      steps: [],
      cwd: WORKTREE,
      attemptLogPath: `${PHASE_FOLDER}/checks-attempt-03.log`,
      attributionPath: `${PHASE_FOLDER}/gate-attribution.json`,
      phaseId: "phase-01",
      gateRequest: "",
      acceptanceStep: {
        kind: "run",
        command: "./oracles",
        request: serializeAcceptanceRequest(
          makeAcceptanceRequest({
            role: {
              role: "acceptance",
              pair: {
                acceptancePhase: "phase-01",
                passingPhase: "phase-02",
                files: ["tests/refunds.test.ts"],
              },
            },
            phaseId: "phase-01",
            base: "0123456789abcdef0123456789abcdef01234567",
            acceptanceCommit: null,
          }),
        ),
        timeoutMs: ACCEPTANCE_PROVIDER_TIMEOUT_MS,
      },
    }),
  );

  // A file reconciliation.
  const reconciled = await run(
    reconcilePhaseFiles({
      phase,
      worktreePath: WORKTREE as WorktreePath,
      phaseFolderPath: PHASE_FOLDER,
      runId: created.success.runId,
      fileReconciliationMode: "report_only",
      acceptanceTestFiles: [],
    }),
  );
  if (Result.isFailure(reconciled)) throw new Error("reconcilePhaseFiles failed");

  // A pushed brief: the phase request file in the worktree, and brief-00.json
  // in the phase folder, from a provider answering at the format's current stamp.
  shell.impl.setResponse("node ./brief.mjs", { exitCode: 0, stdout: BRIEF_REPORT, stderr: "" });
  const briefRequest = stampBriefRequest(
    phaseBriefRequest(
      makeGateRequest({ phaseId: "phase-01", base: BASELINE, terminal: true, phases: plan.phases }),
      null,
    ),
  );
  const requestWritten = await run(writePhaseBriefRequest(WORKTREE, briefRequest));
  if (Result.isFailure(requestWritten)) throw new Error("writePhaseBriefRequest failed");
  await run(
    pushBrief({
      command: "node ./brief.mjs",
      push: "findings-and-rules",
      request: briefRequest,
      worktreePath: WORKTREE,
      phaseFolderPath: PHASE_FOLDER,
      phaseId: "phase-01",
      output: processOutput,
    }),
  );

  // The phase's record, which also carries the phase folder's timeline files.
  const recorded = await run(
    writeRecord({
      repoRoot: REPO_ROOT,
      phaseFolderPath: PHASE_FOLDER,
      runId: created.success.runId,
      phaseId: "phase-01",
      provider: "claude-code",
      model: "example-model",
      effort: "medium",
      gateProfile: "standard",
      finish: { id: null },
      outcome: "committed",
      acceptance: null,
      mode: "headless",
      stop: null,
      usage: { kind: "session", sessionId: undefined },
      records: RECORDS_IN_REPO,
      publishRemote: "origin",
      sourceSha: "abc1234",
    }),
  );
  if (Result.isFailure(recorded) || recorded.success.kind !== "written") {
    throw new Error("writeRecord wrote no record");
  }

  // A decide session's record, from its decision folder.
  const decisionFolder = `${STATE_ROOT}/decide/2601011100-decided/01`;
  seed(`${decisionFolder}/prompt.md`, "# Decide the example spec\n");
  const decided = await run(
    writeDecisionRecord({
      mode: "interactive",
      repoRoot: REPO_ROOT,
      records: RECORDS_IN_REPO,
      publishRemote: "origin",
      folder: decisionFolder,
      decisionId: "2601011100-decided/01",
      artifact: "docs/specs/2601011100-decided.md",
      artifactKind: "spec",
      session: "new",
      doctrine: [{ kind: "default", name: "phax-decide-spec", sha256: "c".repeat(64) }],
      questions: ["Q1"],
      arbitrated: 0,
      departed: 0,
      sourceSha: "abc1234",
      provider: "claude-code",
      model: "example-model",
      effort: "high",
      end: { outcome: "declined", commit: null },
      retried: false,
      sessionIds: [],
    }),
  );
  if (Result.isFailure(decided) || decided.success.kind !== "written") {
    throw new Error("writeDecisionRecord wrote no record");
  }

  // A revise writer session's record, from its revision folder.
  const revisionFolder = `${STATE_ROOT}/revise/2601011100-decided/01`;
  seed(`${revisionFolder}/prompt.md`, "# Revise the example spec\n");
  const revised = await run(
    writeRevisionRecord({
      repoRoot: REPO_ROOT,
      records: RECORDS_IN_REPO,
      publishRemote: "origin",
      folder: revisionFolder,
      revisionId: "2601011100-decided/01",
      artifact: "docs/specs/2601011100-decided.md",
      artifactKind: "spec",
      session: "new",
      requester: { kind: "operator", name: "Example Operator" },
      newQuestions: [],
      sourceSha: "abc1234",
      provider: "claude-code",
      model: "example-model",
      requestedModel: "example-model",
      routing: directRouting("example-model"),
      doctrine: defaultDoctrine(),
      effort: "medium",
      end: { outcome: "unchanged", commit: null },
      retried: false,
      turnSessionIds: [],
      sessionIds: [],
    }),
  );
  if (Result.isFailure(revised) || revised.success.kind !== "written") {
    throw new Error("writeRevisionRecord wrote no record");
  }

  // A compliance review with a fake agent, whose final answer phax decodes.
  seed(`${RUN_PATH}/global-file-reconciliation.md`, "# Global File Reconciliation\n");
  seed(`${PHASE_FOLDER}/phase-handoff.md`, "## What was delivered\nThe example module.\n");
  backend.impl.addRunResponse({
    sessionId: "session-review" as ClaudeSessionId,
    outputPath: `${RUN_PATH}/compliance-review.session.jsonl`,
    finalText: COMPLIANCE_VERDICT,
  });
  // The review's stream, from which phax appends the run's cost ledger entry.
  seed(
    `${RUN_PATH}/compliance-review.session.jsonl`,
    [
      JSON.stringify({ type: "system", subtype: "init", session_id: "session-review" }),
      JSON.stringify({
        type: "result",
        session_id: "session-review",
        duration_ms: 1200,
        modelUsage: { "example-model": { inputTokens: 10, outputTokens: 20, costUSD: 0.01 } },
      }),
    ].join("\n"),
  );
  const info: RunReviewInfo = {
    namespace: NAMESPACE,
    shortName: SHORT_NAME,
    runId: created.success.runId,
    runState: "review_open",
    branch: plan.run.branch,
    runTitle: plan.run.title,
    finalPhaseBranch: "phax/example-run--phase-01" as BranchName,
    stateRoot: STATE_ROOT,
    runPath: RUN_PATH,
    finalPhaseId: "phase-01",
    finalPhaseTitle: phase.title,
    worktreePath: WORKTREE,
    claudeSessionId: undefined,
    gateProfileId: "fast",
    phaseStatuses: [],
    planPhases: [{ id: "phase-01", title: phase.title }],
    updatedAt: "2026-01-01T10:00:00.000Z",
    stoppedReason: undefined,
    lastError: undefined,
  };
  const reviewed = await run(
    reviewCompliance(
      info,
      { enabled: true, model: "example-model", effort: "medium" },
      resolution,
      { mode: "secure", config: security },
      { output: { log() {}, warn() {}, error() {} }, findingsAfter: 0 },
    ),
  );
  if (Result.isFailure(reviewed) || reviewed.success.kind !== "generated") {
    throw new Error("reviewCompliance generated no review");
  }

  // The review's file, committed as a review entry beside the phase record.
  const reviewEntry = await run(
    writeReviewRecord({
      repoRoot: REPO_ROOT,
      records: RECORDS_IN_REPO,
      publishRemote: "origin",
      runId: created.success.runId,
      runPath: RUN_PATH,
      review: "compliance-review",
      routing: directRouting(),
    }),
  );
  if (Result.isFailure(reviewEntry) || reviewEntry.success.kind !== "written") {
    throw new Error("writeReviewRecord wrote no entry");
  }

  // A headless code review with a fake agent, whose final message phax
  // decodes. The answer is the file's own shape: the run folder's
  // code-review.json is the persisted file, and code-review-session.json the
  // session record written beside it.
  backend.impl.addRunResponse({
    sessionId: "session-code-review" as ClaudeSessionId,
    outputPath: `${RUN_PATH}/code-review.session.jsonl`,
    finalText: CODE_REVIEW_ANSWER,
  });
  const codeReviewed = await run(
    reviewCodeHeadless(
      info,
      { enabled: false, model: "example-model", effort: "medium" },
      resolution,
      { mode: "secure", config: security },
      {
        reviewInstructions: reviewInstructions("# phax review\n"),
        nowIso: "2026-01-01T11:00:00.000Z",
        output: { log() {}, warn() {}, error() {} },
        findingsAfter: 0,
      },
    ),
  );
  if (Result.isFailure(codeReviewed) || codeReviewed.success.kind !== "accepted") {
    throw new Error("reviewCodeHeadless accepted no review");
  }
  const codeReviewEntry = await run(
    writeReviewRecord({
      repoRoot: REPO_ROOT,
      records: RECORDS_IN_REPO,
      publishRemote: "origin",
      runId: created.success.runId,
      runPath: RUN_PATH,
      review: "code-review",
      routing: directRouting(),
      doctrine: defaultReviewDoctrine(),
    }),
  );
  if (Result.isFailure(codeReviewEntry) || codeReviewEntry.success.kind !== "written") {
    throw new Error("writeReviewRecord wrote no code-review entry");
  }

  // The run published to a fake remote: publication.json beside the run status.
  git.impl.addExistingBranch("phax/example-run--phase-01");
  git.impl.addExistingRemote("origin");
  const published = await run(
    publishRun(info, config.publish, {
      repoRoot: REPO_ROOT,
      config,
      home: testHome(STATE_ROOT),
      now: () => "2026-01-01T11:30:00.000Z",
      phaxVersion: "0.0.0-test",
      output: { log() {}, warn() {} },
    }),
  );
  if (Result.isFailure(published)) throw new Error("publishRun wrote no publication");

  // A finding's fate, committed as a fate record beside the run's review entries.
  const fateEntry = await run(
    writeFateRecord({
      destination: { repo: REPO_ROOT, remote: "origin" },
      runId: created.success.runId,
      finding: "F1",
      entry: {
        fate: "deferred",
        to: "docs/next.md",
        why: "Later.",
        by: { kind: "operator", name: "Ada" },
        at: "2026-01-01T12:00:00.000Z",
      },
    }),
  );
  if (Result.isFailure(fateEntry)) throw new Error("writeFateRecord wrote no fate record");

  // The phase's model resolution, written by phase entry from the routing layer's answer.
  const routed = resolveModel(
    { model: phase.model, effort: phase.effort },
    DEFAULT_MODEL_ROUTING,
    DEFAULT_PROVIDER_CONFIG,
    unfilteredRouting("catalog-preflight"),
  );
  if (routed.kind !== "resolved") throw new Error("the routing layer refused the phase");
  const resolutionWritten = await run(
    writeModelResolution(`${RUN_PATH}/phase-01`, routed.resolution),
  );
  if (Result.isFailure(resolutionWritten)) throw new Error("writeModelResolution failed");

  // The phase's security posture, written at phase entry, on a resume, at the handoff turn and
  // when a stop closes: every one writes through writeSecurityFile.
  const postureWritten = await run(
    writeSecurityFile(`${RUN_PATH}/phase-01`, {
      mode: "secure",
      provider: "claude-code",
      sandboxEnabled: true,
      filesystem: { allowRead: [REPO_ROOT], allowWrite: [REPO_ROOT] },
      network: { profile: "provider-only" },
      mcp: { mode: "disabled", allow: [] },
      downgraded: false,
      marks: [],
      agentCommands: [
        {
          command: "pnpm test",
          source: "gate",
          explicit: true,
          requiredByPlan: false,
          enforcement: "exact",
          degraded: false,
        },
      ],
      skillEditGrants: [],
      protectedPaths: {
        globs: [{ glob: "phax.json", origin: "config" }],
        enforcement: "enforced",
      },
      providerSkippedForSecurity: [],
      stop: null,
    }),
  );
  if (Result.isFailure(postureWritten)) throw new Error("writeSecurityFile failed");

  // The run's global file reconciliation, written by review-handoff and run completion from
  // each phase's reconciliation.
  const globalWritten = await run(
    generateGlobalReconciliation({
      runPath: RUN_PATH,
      phases: [{ phaseId: "phase-01", phaseIndex: 0, stop: null }],
      allowPartial: true,
      runId: created.success.runId,
      qualifiedRunName: SHORT_NAME,
    }),
  );
  if (Result.isFailure(globalWritten)) throw new Error("generateGlobalReconciliation failed");

  // `phax adjust-plan` against the landed run: a new session writes its session record
  // (adjust-plan-sessions/<plan slug>/session.json) beside the prompt, from the run's global
  // file reconciliation. The target plan is not on the fake file system, so no extraction runs.
  const adjusted = await run(
    prepareAdjustPlanSession({
      planPath: `${REPO_ROOT}/docs/plans/example-next-plan.md`,
      planMarkdown: "# Example next plan\n",
      runPath: RUN_PATH,
      runKey: `${NAMESPACE}.${SHORT_NAME}`,
      provider: "claude-code",
      cwd: REPO_ROOT,
      extract: { model: "claude-sonnet-5-5", effort: "medium", stateRoot: STATE_ROOT },
      newSession: true,
      nowIso: "2026-01-01T12:30:00.000Z",
      model: "claude-opus-5-5",
      effort: "high",
    }),
  );
  if (Result.isFailure(adjusted) || adjusted.success.kind !== "ready") {
    throw new Error("prepareAdjustPlanSession wrote no session record");
  }

  // The run's configuration snapshot, written when the run folder is created and replaced by
  // `phax resume --reload-config`: both write through writeConfigSnapshot.
  const snapshotWritten = await run(
    writeConfigSnapshot(
      RUN_PATH,
      takeConfigSnapshot(
        {
          layers: {
            project: { $schema: currentSchemaUrl("phax-config"), protectedPaths: ["phax.json"] },
            localOverlay: {
              $schema: currentSchemaUrl("phax-user-overlay"),
              agent: { maxFixAttempts: 2 },
            },
            globalOverlay: null,
          },
          files: {
            project: `${REPO_ROOT}/phax.json`,
            localOverlay: `${REPO_ROOT}/phax.local.json`,
            globalOverlay: null,
          },
        },
        REPO_ROOT,
        "2026-12-10T09:14:03.000Z",
      ),
    ),
  );
  if (Result.isFailure(snapshotWritten)) throw new Error("writeConfigSnapshot failed");

  // Every file phax wrote: on the file system, and in every records commit.
  const locations = new Map<string, string>();

  // The phase's agent binding, written at launch and patched with the session id. Its I/O is
  // node:fs, not the port, so it goes to a temporary phase folder on disk.
  const bindingRoot = mkdtempSync(nativeJoin(tmpdir(), "phax-producer-binding-"));
  try {
    const bindingFolder = nativeJoin(bindingRoot, "phase-01");
    await writeAgentBinding(bindingFolder, {
      shortName: SHORT_NAME,
      runId: created.success.runId,
      phaseId: "phase-01",
      phaseIndex: 0,
      phaseName: phase.title,
      provider: "claude-code",
      adapter: "claude",
      model: "claude-opus-5-5",
      effort: "medium",
      sessionId: null,
      sessionHandle: null,
      worktreePath: `${REPO_ROOT}/.phax/worktrees/example-run/phase-01`,
      cwd: `${REPO_ROOT}/.phax/worktrees/example-run/phase-01`,
      launchedAt: "2026-01-01T09:30:00.000Z",
      status: "launching",
    });
    await patchAgentBindingSession(bindingFolder, { sessionId: "sess-01", status: "running" });
    const bindingText = readFileSync(nativeJoin(bindingFolder, "agent-binding.json"), "utf8");
    if (!bindingText.includes('"sess-01"')) throw new Error("the binding was not patched");
    locations.set(`${RUN_PATH}/phase-01/agent-binding.json`, bindingText);
  } finally {
    rmSync(bindingRoot, { recursive: true, force: true });
  }

  // `phax init --yes` in a new project: phax.json, stamped at phax-config's current stamp.
  const initialized = await run(
    runInitWizard({ cwd: INIT_ROOT, interactive: false, home: testHome(STATE_ROOT) }).pipe(
      Effect.provide(makeFakePrompt([]).layer),
    ),
  );
  if (Result.isFailure(initialized) || initialized.success.kind !== "created") {
    throw new Error("phax init wrote no phax.json");
  }

  for (const [path, content] of fs.impl.files) {
    if (!seeded.has(path)) locations.set(path, content);
  }
  for (const commit of git.impl.fakeCommits.values()) {
    for (const entry of git.impl.fakeTrees.get(commit.tree) ?? []) {
      const blob = git.impl.fakeBlobs.get(entry.oid);
      if (blob !== undefined) {
        locations.set(`records:${entry.path}`, new TextDecoder().decode(blob));
      }
    }
  }
  const written: Written[] = [];
  for (const [location, content] of locations) {
    const format = formatAt(location, authoringKinds);
    // The worktree's `.phax-context/` holds agent files, except the phase
    // request file phax writes there.
    if (format === undefined) continue;
    if (location.includes("/.phax-context/") && format !== "brief-request") continue;
    written.push({
      location,
      format,
      document: JSON.parse(content) as Readonly<Record<string, unknown>>,
    });
  }
  return written;
}

/**
 * The formats no writer produces: the old approval ledgers, read only to
 * migrate them to record files and never written again, the brief report and
 * the hand decision answer.
 */
const NEVER_WRITTEN: ReadonlyArray<FormatId> = [
  "plan-approvals",
  "spec-approvals",
  // phax never writes a brief report as a file: it is the brief provider's
  // stdout, held as printed inside a brief record.
  "brief-report",
  // phax never writes the architecture call's documents: the request goes on
  // the architecture provider's stdin and the report is its stdout, printed.
  "architecture-request",
  "architecture-report",
  // phax never writes the plan audit's documents as files: the request goes on
  // the plan auditor's stdin and the report is its stdout, read as printed.
  "plan-audit-request",
  "plan-audit-report",
  // phax never writes a message line to a file: it is a line of a command's
  // stderr under `--json`.
  "message-line",
  // phax never writes a hand decision answer: it is a decide session's final
  // message, from which phax writes the artifact itself. The retired
  // hand-decision-answer is not even read.
  "hand-decision-answer",
  "spec-hand-decision-answer",
  "plan-hand-decision-answer",
  // phax never writes a review session's answer as a file: it is the session's
  // final message, from which phax writes code-review.json and
  // compliance-review.json at their own formats.
  "code-review-answer",
  "compliance-review-answer",
  // phax wrote an oracle request until 0.32.0 and writes the acceptance
  // request since: oracle-request is frozen at 0.26.0 and read only.
  "oracle-request",
  // phax never writes the first reading or the interactive handoff as a file:
  // each is a declared interactive phase's turn answer, read at the boundary.
  "first-reading",
  "interactive-handoff",
  // No writer of the interactive session or the review stop exists yet: the
  // declared stop writes both in phase-04 of plan declared-interactive-stop,
  // which removes these two entries.
  "interactive-session",
  "review-stop",
  // `phax ls --json` prints the run list on stdout and never saves it.
  "run-list",
  // `phax artifact status --json`, `phax plans overview --json` and
  // `phax plans lint --json` print their documents on stdout and never save them.
  "artifact-status",
  "plan-overview",
  "plan-lint",
  // `phax finding list --json` prints the finding list on stdout and never saves it.
  "finding-list",
  // phax never writes a decide verdicts file: a person writes it, and phax
  // reads it for `phax artifact decide --verdicts`.
  "decide-verdicts",
  // phax never writes the plan extraction answer: it is the fallback
  // extraction model's final message, read at the boundary.
  "phax-plan-extraction",
  // No writer of the phase handoff or the handoff findings exists yet: the
  // handoff turn writes both in phase-07 of plan phase-handoff-answered (and
  // phase-04's commands write the draft), which removes these two entries.
  "phase-handoff",
  "handoff-findings",
  // phax never encodes a user overlay: phax.local.json and the phax home's config.json are
  // the operator's, and phax only edits their text (`phax schema upgrade` stamps them in place).
  "phax-user-overlay",
];

describe("every persisted file phax writes", () => {
  let written: ReadonlyArray<Written> = [];

  beforeAll(async () => {
    written = await driveWriters();
  });

  it("covers every format id phax writes", () => {
    expect(new Set(written.map((file) => file.format))).toEqual(
      new Set(FORMAT_IDS.filter((id) => !NEVER_WRITTEN.includes(id))),
    );
  });

  it("never writes an old approval ledger", () => {
    const locations = written.map((file) => file.location);
    expect(locations).not.toContain("docs/plans/approvals.json");
    expect(locations).not.toContain("docs/specs/approvals.json");
  });

  it("starts with $schema naming its format's current stamp", () => {
    for (const { location, format, document } of written) {
      expect(Object.keys(document)[0], location).toBe("$schema");
      expect(document["$schema"], location).toBe(schemaUrl(format, CURRENT_STAMPS[format]));
    }
  });

  it("carries no version", () => {
    for (const { location, document } of written) {
      expect(document, location).not.toHaveProperty("version");
    }
  });

  it("is identified by parseDocument from its content alone, as its format's current shape", () => {
    // Copied under a neutral name: parseDocument sees only the content.
    written.forEach(({ location, format, document }, n) => {
      const copy = { name: `exports/${n}.json`, content: JSON.parse(JSON.stringify(document)) };
      expect(parseDocument(copy.content), `${location} as ${copy.name}`).toMatchObject({
        ok: true,
        format,
        shape: CURRENT_SHAPES[format],
      });
    });
  });
});
