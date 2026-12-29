// `phax plans status` as the runner reads it: today's unversioned `{ report, orphanRecords }`
// object as its output contract (with `applied` and `written` under `--apply`), today's report as
// its text, and the orphan-record warnings as notes. The flipped plans are the command's written
// files: each has its path from the repository root and the digest of the bytes read back.
import { configErrorSteps, configProblemText } from "../commands/reportConfigError.js";
import { Effect, Layer } from "effect";
import * as Schema from "effect/Schema";
import { applyStalenessReport, plansStalenessReport } from "../../app/planStaleness.js";
import {
  renderOrphanRecordWarning,
  renderStalenessApply,
  renderStalenessReport,
} from "../../domain/artifact/render.js";
import { approveSteps, MIGRATE_APPROVALS_STEP } from "../../domain/nextSteps/artifactSteps.js";
import {
  freshReportSteps,
  staleReportSteps,
  statusStatesOf,
} from "../../domain/nextSteps/planSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { DEFAULT_PROVIDER_CONFIG } from "../../domain/routing/defaults.js";
import { NextStep } from "../../schemas/nextStep.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { FileSystem } from "../../ports/fs.js";
import { NoopSystemTelemetryLayer } from "../../ports/systemTelemetry.js";
import { ProviderVariables } from "../../schemas/providerVariables.js";
import {
  noSteps,
  reject,
  strip,
  withSteps,
  Written,
  written,
} from "../commandLibrary/contract/index.js";
import { makeProviderBackendLayer, makeRepoRootedFileSystemLayer } from "../commands/runLayers.js";
import {
  configured,
  exposeOlderConfig,
  olderConfigErrors,
  olderConfigExits,
  olderConfigNext,
  olderConfigTexts,
  callerPath,
  MessageFields,
  problemText,
  usableHomeOf,
  defineHomeCommand,
} from "./shared.js";

const Evidence = Schema.Union([
  Schema.Struct({ reason: Schema.Literal("spec-changed"), specPath: Schema.String }),
  // The linked variant comes first: a plain struct would strip `codeRoot` as an excess key.
  Schema.Struct({
    reason: Schema.Literal("ground-changed"),
    baseline: Schema.String,
    files: Schema.Array(Schema.String),
    codeRoot: Schema.String,
  }),
  Schema.Struct({
    reason: Schema.Literal("ground-changed"),
    baseline: Schema.String,
    files: Schema.Array(Schema.String),
  }),
  Schema.Struct({ reason: Schema.Literal("self-changed") }),
]);

const Verdict = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("fresh") }),
  Schema.Struct({ kind: Schema.Literal("stale"), evidence: Schema.Array(Evidence) }),
  Schema.Struct({ kind: Schema.Literal("missing-record"), detail: Schema.String }),
]);

const ReportEntry = Schema.Struct({
  path: Schema.String,
  result: Schema.Union([
    Verdict,
    Schema.Struct({ kind: Schema.Literal("error"), message: Schema.String }),
  ]),
});

const OrphanRecord = Schema.Struct({ recordFile: Schema.String, artifact: Schema.String });

const Flip = Schema.Struct({ path: Schema.String, verdict: Verdict });

/** The answer of `phax plans status`, as `--json` prints it: an unversioned object, carrying
 *  `applied` and `written` after the report only under `--apply`, then what follows. */
const PlansStatusOutput = Schema.Union([
  Schema.Struct({
    report: Schema.Array(ReportEntry),
    orphanRecords: Schema.Array(OrphanRecord),
    applied: Schema.Array(Flip),
    written: Schema.Array(Written),
    next: Schema.Array(NextStep),
  }),
  Schema.Struct({
    report: Schema.Array(ReportEntry),
    orphanRecords: Schema.Array(OrphanRecord),
    next: Schema.Array(NextStep),
  }),
]);

const plansStatusAnswers = withSteps([
  ["stale", staleReportSteps],
  ["fresh", freshReportSteps],
]);

const PlansStatusFlags = Schema.Struct({
  apply: Schema.optionalKey(
    Schema.Boolean.annotate({
      description: "Flip the plans computed as stale from Approved to Stale",
    }),
  ),
});

const message = (error: { readonly message: string }): string => error.message;

/** Approving the source spec that a flipped plan declares. */
const approveSpec = (error: { readonly specPath: string }) =>
  approveSteps(callerPath(error.specPath), null);

export const plansStatusCommand = defineHomeCommand({
  name: "status",
  summary: "Report every Approved plan's staleness against its recorded approval",
  help: "phax plans status reports the staleness of every live, Approved plan against the ground it was approved against. That ground is the declared source spec's content, the plan's own content, and the files changed since the recorded baseline that fall in the plan's footprint. Each stale entry names its reasons with evidence, which are spec-changed, ground-changed and self-changed. A plan with no approval record, or whose baseline commit no longer exists, reports missing-record, which renders as stale. In a project that declares a code link, ground-changed is judged in the code repository from the approval's code baseline.\n\nThe command is a report and not a gate, so it exits 0 whether or not stale plans exist. The flip from Approved to Stale is never automatic, so use --apply to make it as an explicit gesture. Use --json for machine-readable output.\n\nThe command only reads, unless --apply is set. Then it writes the frontmatter status key of the plans it flips.",
  examples: ["phax plans status", "phax plans status --apply", "phax plans status --json"],
  input: { flags: reject(PlansStatusFlags), env: strip(ProviderVariables) },
  output: reject(PlansStatusOutput),
  answers: plansStatusAnswers,
  run: ({ input, nextFor, preflight }) =>
    Effect.gen(function* () {
      const config = yield* configured(yield* usableHomeOf(preflight, "plans status"));
      const layer = Layer.mergeAll(
        makeProviderBackendLayer(DEFAULT_PROVIDER_CONFIG, input.env),
        makeRepoRootedFileSystemLayer(config),
        makeNodeGitLayer(),
        NoopSystemTelemetryLayer,
      );
      const nowIso = new Date().toISOString();
      const { report, orphanRecords } = yield* plansStalenessReport({
        repoRoot: config.repoRoot,
        config,
        stateRoot: config.stateRoot,
        model: config.extractPlanModel,
        effort: config.extractPlanEffort,
        nowIso,
      }).pipe(Effect.provide(layer));
      // A missing record renders as stale, and --apply flips it as one.
      const stale = report
        .filter(({ result }) => result.kind === "stale" || result.kind === "missing-record")
        .map(({ path }) => callerPath(path));
      const next = plansStatusAnswers.steps(
        statusStatesOf(stale, input.flags.apply === true),
        nextFor,
      );
      if (input.flags.apply !== true) return { report, orphanRecords, next };

      const applied = yield* applyStalenessReport(report, {
        repoRoot: config.repoRoot,
        nowIso,
        commit: true,
        codeLink: null,
      }).pipe(Effect.provide(layer));
      // Each flipped plan, as the working tree holds it now.
      const writtenFiles = yield* Effect.forEach(applied, (flip) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem;
          return yield* written(flip.path, yield* fs.readBytes(flip.path));
        }),
      ).pipe(Effect.provide(makeRepoRootedFileSystemLayer(config)));
      return { report, orphanRecords, applied, written: writtenFiles, next };
    }).pipe(Effect.mapError(exposeOlderConfig)),
  exits: {
    ...olderConfigExits,
    ConfigValidationError: 1,
    FsError: 1,
    GitError: 1,
    ArtifactCommitFailedError: 1,
    ApprovalLedgerMigrationRequiredError: 12,
    ApprovalRecordUnreadableError: 12,
    ArtifactValidationError: 12,
    InvalidArtifactTransitionError: 12,
    SpecNotApprovedError: 12,
    SpecApprovalUnrecordedError: 12,
    SpecEditedSinceApprovalError: 12,
    SpecRetirementBlockedError: 12,
    ArtifactSidecarDivergedError: 12,
    SurfaceSummariesUnwrittenError: 12,
    ArtifactDirtyWriteSetError: 12,
  },
  errors: {
    ...olderConfigErrors,
    ConfigValidationError: MessageFields,
    FsError: MessageFields,
    GitError: MessageFields,
    ArtifactCommitFailedError: MessageFields,
    ApprovalLedgerMigrationRequiredError: MessageFields,
    ApprovalRecordUnreadableError: MessageFields,
    ArtifactValidationError: MessageFields,
    InvalidArtifactTransitionError: MessageFields,
    SpecNotApprovedError: MessageFields,
    SpecApprovalUnrecordedError: MessageFields,
    SpecEditedSinceApprovalError: MessageFields,
    SpecRetirementBlockedError: MessageFields,
    ArtifactSidecarDivergedError: MessageFields,
    SurfaceSummariesUnwrittenError: MessageFields,
    ArtifactDirtyWriteSetError: MessageFields,
  },
  next: {
    ...olderConfigNext,
    ConfigValidationError: configErrorSteps,
    FsError: noSteps,
    GitError: noSteps,
    ArtifactCommitFailedError: noSteps,
    ApprovalLedgerMigrationRequiredError: () => [MIGRATE_APPROVALS_STEP],
    ApprovalRecordUnreadableError: noSteps,
    ArtifactValidationError: noSteps,
    InvalidArtifactTransitionError: noSteps,
    // A Completed or Abandoned spec cannot be approved, so no step follows.
    SpecNotApprovedError: (error) => (error.approvable ? approveSpec(error) : []),
    SpecApprovalUnrecordedError: approveSpec,
    SpecEditedSinceApprovalError: approveSpec,
    SpecRetirementBlockedError: noSteps,
    ArtifactSidecarDivergedError: noSteps,
    SurfaceSummariesUnwrittenError: noSteps,
    ArtifactDirtyWriteSetError: noSteps,
  },
  texts: {
    ...olderConfigTexts,
    ConfigValidationError: configProblemText,
    FsError: message,
    GitError: message,
    ArtifactCommitFailedError: message,
    ApprovalLedgerMigrationRequiredError: problemText,
    ApprovalRecordUnreadableError: message,
    ArtifactValidationError: message,
    InvalidArtifactTransitionError: message,
    SpecNotApprovedError: problemText,
    SpecApprovalUnrecordedError: problemText,
    SpecEditedSinceApprovalError: problemText,
    SpecRetirementBlockedError: message,
    ArtifactSidecarDivergedError: message,
    SurfaceSummariesUnwrittenError: message,
    ArtifactDirtyWriteSetError: message,
  },
  render: (value) =>
    [
      renderStalenessReport(value.report),
      ...("applied" in value ? [renderStalenessApply(value.applied)] : []),
      ...(value.next.length > 0 ? [stepList(value.next)] : []),
    ].join("\n\n"),
  notes: (value) => value.orphanRecords.map(renderOrphanRecordWarning).join("\n"),
});
