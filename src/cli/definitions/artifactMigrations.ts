// `phax artifact migrate-approvals` and `phax artifact migrate-documents` as the runner reads
// them: each answers its use case's report and lists the files it wrote as written-file records,
// and prints today's lines from the report alone. An orphan approval record is a note beside the
// report, one line each.
import { configErrorSteps, configProblemText } from "../commands/reportConfigError.js";
import {
  MIGRATE_APPROVALS_STEP,
  migrateAgainSteps,
  noMigrationSteps,
  outdatedApprovalSteps,
} from "../../domain/nextSteps/artifactSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { NextStep } from "../../schemas/nextStep.js";
import { Effect, Layer, Result } from "effect";
import * as Schema from "effect/Schema";
import { migrateApprovals } from "../../app/migrateApprovals.js";
import { migrateDocuments } from "../../app/migrateDocuments.js";
import { effectiveStateRoot } from "../../app/projectContext.js";
import type { DocumentMigrationResult } from "../../domain/artifact/documentMigration.js";
import { GateProfileUndefinedError } from "../../domain/errors.js";
import {
  resolveGateProfileById,
  undefinedGateProfileMessage,
} from "../../domain/gate/gateProfile.js";
import {
  renderDocumentMigrationReport,
  renderMigrationReport,
  renderOrphanRecordWarning,
} from "../../domain/artifact/render.js";
import { sidecarPathFor } from "../../domain/artifact/sidecar.js";
import { makeRootedNodeFileSystemLayer } from "../../infra/fs.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { makeRepoRootedFileSystemLayer } from "../commands/runLayers.js";
import {
  defineCommand,
  type NextFor,
  noSteps,
  reject,
  withoutSteps,
  withSteps,
  Written,
} from "../commandLibrary/contract/index.js";
import {
  callerPath,
  CommitFailedError,
  CommitFailedFields,
  configured,
  exposeMessage,
  exposeOlderConfig,
  findGitRoot,
  MessageFields,
  olderConfigErrors,
  olderConfigExits,
  olderConfigNext,
  olderConfigTexts,
  problemText,
  usableHomeOf,
  writtenRecords,
  defineHomeCommand,
} from "./shared.js";

const Commit = Schema.Struct({ hash: Schema.String, subject: Schema.String });

const ApprovalMigrationOutput = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("nothing-to-migrate"),
    written: Schema.Array(Written),
  }),
  Schema.Struct({
    kind: Schema.Literal("migrated"),
    ledgers: Schema.Array(
      Schema.Struct({ ledgerPath: Schema.String, recordFiles: Schema.Array(Schema.String) }),
    ),
    orphans: Schema.Array(Schema.Struct({ recordFile: Schema.String, artifact: Schema.String })),
    commit: Commit,
    written: Schema.Array(Written),
  }),
]);

const QuestionCounts = Schema.Struct({
  open: Schema.Array(Schema.String),
  arbitrated: Schema.Number,
  lifted: Schema.Number,
});

const DocumentMigrationOutput = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("nothing-to-migrate"),
    written: Schema.Array(Written),
    next: Schema.Array(NextStep),
  }),
  Schema.Struct({
    kind: Schema.Literal("migrated"),
    groups: Schema.Array(
      Schema.Struct({
        format: Schema.Literals(["spec-document", "plan-document"]),
        fromShape: Schema.String,
        toShape: Schema.String,
        artifacts: Schema.Array(
          Schema.Struct({
            path: Schema.String,
            status: Schema.Literals(["Draft", "Approved", "Stale", "Abandoned", "Completed"]),
            questions: QuestionCounts,
            summariesToWrite: Schema.Number,
            bodyChanged: Schema.Boolean,
            editedSinceApproval: Schema.Boolean,
          }),
        ),
      }),
    ),
    stalePlans: Schema.Array(Schema.Struct({ path: Schema.String, specPath: Schema.String })),
    commit: Commit,
    written: Schema.Array(Written),
    next: Schema.Array(NextStep),
  }),
]);

/** The states of a migration of the sidecars, each with the function that builds its steps. */
const migrateDocumentsAnswers = withSteps([
  ["approvals-outdated", outdatedApprovalSteps],
  ["migrated", noMigrationSteps],
  ["nothing-to-migrate", noMigrationSteps],
]);

/** What follows a migration: approving again each Approved artifact whose rendering changed, but
 *  one with open questions, which approve refuses until they are decided. */
function migrationSteps(report: DocumentMigrationResult, nextFor: NextFor): readonly NextStep[] {
  if (report.kind === "nothing-to-migrate") {
    return migrateDocumentsAnswers.steps({ "nothing-to-migrate": true }, nextFor);
  }
  const outdated = report.groups.flatMap((group) =>
    group.artifacts
      .filter((each) => each.editedSinceApproval && each.questions.open.length === 0)
      .map((each) => callerPath(each.path)),
  );
  return migrateDocumentsAnswers.steps(
    outdated.length > 0 ? { "approvals-outdated": outdated } : { migrated: true },
    nextFor,
  );
}

const MigrateDocumentsFlags = reject(
  Schema.Struct({
    gateProfile: Schema.optionalKey(
      Schema.String.annotate({
        identifier: "id",
        description:
          "Declare this gate profile, which phax.json must define, in each plan sidecar stamped 0.38.0 or earlier, because such a sidecar declares none and is refused without it",
      }),
    ),
  }),
);

export const artifactMigrateApprovalsCommand = defineCommand({
  name: "migrate-approvals",
  summary: "Split the old approval ledgers into one record file per artifact, once",
  help: "phax artifact migrate-approvals is a one-time migration. It reads docs/plans/approvals.json and docs/specs/approvals.json in any released shape and writes one record file per entry under docs/plans/approvals/ and docs/specs/approvals/. It then deletes the ledgers and commits exactly those paths in one commit.\n\nThe command exits 0 when it migrated or when there is nothing to migrate. It exits 12 and writes nothing when a ledger is unreadable, when an entry is not a live artifact path, when any path it would write has an uncommitted change, or when an existing record file holds a different record. An entry whose artifact no longer exists still migrates, and stderr reports it as an orphan record file to delete. An existing record file that already holds the entry's record is kept as is.\n\nThe command writes the record files, deletes the ledgers and commits those paths in one commit.",
  examples: ["phax artifact migrate-approvals"],
  input: {},
  output: reject(ApprovalMigrationOutput),
  answers: withoutSteps("The migration is done once, and nothing depends on a second step."),
  run: () =>
    Effect.gen(function* () {
      const repoRoot = findGitRoot(process.cwd());
      const report = yield* migrateApprovals({ repoRoot }).pipe(
        Effect.provide(Layer.mergeAll(makeRootedNodeFileSystemLayer(repoRoot), makeNodeGitLayer())),
        Effect.catchTag("ArtifactCommitFailedError", (failed) =>
          Effect.flatMap(writtenRecords(failed.paths, repoRoot), (files) =>
            Effect.fail(new CommitFailedError({ message: failed.message, written: files })),
          ),
        ),
      );
      // The record files its commit holds: those it wrote, and those it found already as it
      // would have written them.
      const files =
        report.kind === "migrated"
          ? yield* writtenRecords(
              report.ledgers.flatMap((ledger) => ledger.recordFiles),
              repoRoot,
            )
          : [];
      return { ...report, written: files };
    }).pipe(Effect.mapError(exposeMessage)),
  exits: {
    FsError: 1,
    GitError: 1,
    ArtifactCommitFailedError: 1,
    ApprovalRecordUnreadableError: 12,
    ApprovalMigrationRefusedError: 12,
    ArtifactDirtyWriteSetError: 12,
  },
  errors: {
    FsError: MessageFields,
    GitError: MessageFields,
    ArtifactCommitFailedError: CommitFailedFields,
    ApprovalRecordUnreadableError: MessageFields,
    ApprovalMigrationRefusedError: MessageFields,
    ArtifactDirtyWriteSetError: MessageFields,
  },
  texts: {
    FsError: problemText,
    GitError: problemText,
    ArtifactCommitFailedError: problemText,
    ApprovalRecordUnreadableError: problemText,
    ApprovalMigrationRefusedError: problemText,
    ArtifactDirtyWriteSetError: problemText,
  },
  // Each names a file to repair, or a git command: no phax command follows.
  next: {
    FsError: noSteps,
    GitError: noSteps,
    ArtifactCommitFailedError: noSteps,
    ApprovalRecordUnreadableError: noSteps,
    ApprovalMigrationRefusedError: noSteps,
    ArtifactDirtyWriteSetError: noSteps,
  },
  render: (value) => renderMigrationReport(value).join("\n"),
  notes: (value) =>
    value.kind === "migrated" ? value.orphans.map(renderOrphanRecordWarning).join("\n") : "",
});

export const artifactMigrateDocumentsCommand = defineHomeCommand({
  name: "migrate-documents",
  summary:
    "Rewrite every live spec and plan sidecar below its current shape and re-render its body, once",
  help: "phax artifact migrate-documents is a one-time migration of the live spec and plan sidecars. A sidecar is the <name>.json directly under docs/specs/ or docs/plans/ beside its <name>.md. Each sidecar stamped below its document format's current shape, or written before $schema, is rewritten at that shape. Its body is re-rendered in the current layout, and its frontmatter is kept byte for byte. Archived artifacts, hand-authored artifacts and approval record files are never touched.\n\nThe command writes the sidecars and the re-rendered bodies. It re-seeds each rewritten plan's extraction cache, so that phax run never re-extracts it, and commits exactly the rewritten paths in one commit. When that commit fails, the command exits 12 and leaves the files written but uncommitted.",
  topics: [
    {
      name: "lift-rules",
      text: "A spec's questions are lifted by the author's rationale marker: a question whose rationale opens with `Decided by the author on <YYYY-MM-DD>` becomes arbitrated with a lifted, unattributed verdict; every other question stays open. A plan document stamped 0.20.0 lifts with empty preamble questions and keeps its body, lineage and frontmatter as they were. A plan sidecar stamped 0.26.0 or below has each phase's testStrategy string read as test lines: one whose every line follows the line format (`- <guarantee> — <size> · <technique> · <oracle> · <loop>[ · <criterion>]`) is lifted to those lines, and one holding prose is refused, naming the phase, its first departing line and the remedy: rewrite each phase's test strategy in the line format, in the sidecar and plan.md alike, or re-author the plan, then rerun.",
    },
    {
      name: "gate-profile",
      text: "A plan sidecar stamped 0.38.0 or earlier declares no gate profile, and phax never invents one: it migrates only with --gate-profile <id>, which writes that id as its run.gateProfile and renders it as the body's `## Gate profile` section, so an Approved plan reads as edited since its approval and needs approving again. Without the flag such a plan is refused, naming the flag. One call applies the one id to every plan it migrates. An id phax.json does not define is refused with exit 2 before anything is read or written. A spec sidecar ignores the flag.",
    },
    {
      name: "refusals",
      text: "Before writing anything it decides everything, and exits 12, writing nothing, on an invalid sidecar (including a plan document stamped 0.17.0–0.19.x, which stays refused), on a plan sidecar whose test strategy is not in the line format, on a body that is not its sidecar's own-shape rendering (a hand edit would be overwritten), or on an uncommitted change to any path it would write; each refused artifact is named with its remedy: re-author it headless, or delete its sidecar to demote it to hand-authored.",
    },
    {
      name: "report",
      text: "The report names each migrated artifact with its status and question counts (open, with their ids, and arbitrated, with how many are lifted), or `body unchanged`. It names every Approved artifact the re-rendering leaves edited since approval — with its open question ids and `phax artifact reopen <path>` when it has any, else `phax artifact approve <path>` — and every live plan it leaves stale with spec-changed evidence. The approvals are the report's last lines, as next steps: one pair for each artifact with no open question, since an artifact with open questions is reopened and decided first. With nothing to migrate it says so, writes nothing and exits 0.",
    },
    {
      name: "until-migrated",
      text: "Until it has run, phax artifact approve and phax artifact reopen refuse with exit 12, naming each unmigrated sidecar; complete, abandon and run completion carry an older sidecar as before.",
    },
  ],
  examples: [
    "phax artifact migrate-documents",
    "phax artifact migrate-documents --gate-profile standard",
  ],
  input: { flags: MigrateDocumentsFlags },
  output: reject(DocumentMigrationOutput),
  answers: migrateDocumentsAnswers,
  run: ({ input, nextFor, preflight }) =>
    Effect.gen(function* () {
      const home = yield* usableHomeOf(preflight, "artifact migrate-documents");
      const config = yield* configured(home);
      const gateProfile = input.flags.gateProfile ?? null;
      // The named profile is checked before anything is read or written.
      if (gateProfile !== null) {
        const resolved = resolveGateProfileById(config.raw, gateProfile, undefined);
        if (Result.isFailure(resolved)) {
          return yield* Effect.fail(
            new GateProfileUndefinedError({
              id: resolved.failure.id,
              defined: resolved.failure.defined,
              message: undefinedGateProfileMessage(resolved.failure),
            }),
          );
        }
      }
      const report = yield* migrateDocuments({
        repoRoot: config.repoRoot,
        stateRoot: effectiveStateRoot(config, home),
        extractPlanModel: config.extractPlanModel,
        extractPlanEffort: config.extractPlanEffort,
        nowIso: new Date().toISOString(),
        gateProfile,
      }).pipe(
        Effect.provide(Layer.mergeAll(makeRepoRootedFileSystemLayer(config), makeNodeGitLayer())),
        Effect.catchTag("ArtifactCommitFailedError", (failed) =>
          Effect.flatMap(writtenRecords(failed.paths, config.repoRoot), (files) =>
            Effect.fail(new CommitFailedError({ message: failed.message, written: files })),
          ),
        ),
      );
      // Each sidecar it rewrote, and each body it re-rendered.
      const paths =
        report.kind === "migrated"
          ? report.groups.flatMap((group) =>
              group.artifacts.flatMap((artifact) =>
                artifact.bodyChanged
                  ? [artifact.path, sidecarPathFor(artifact.path)]
                  : [sidecarPathFor(artifact.path)],
              ),
            )
          : [];
      return {
        ...report,
        written: yield* writtenRecords(paths, config.repoRoot),
        next: migrationSteps(report, nextFor),
      };
    }).pipe(Effect.mapError(exposeOlderConfig)),
  exits: {
    ...olderConfigExits,
    ConfigValidationError: 1,
    GateProfileUndefinedError: 2,
    FsError: 1,
    GitError: 1,
    ApprovalRecordUnreadableError: 12,
    ApprovalLedgerMigrationRequiredError: 12,
    DocumentMigrationRefusedError: 12,
    ArtifactDirtyWriteSetError: 12,
    ArtifactCommitFailedError: 12,
  },
  errors: {
    ...olderConfigErrors,
    ConfigValidationError: MessageFields,
    GateProfileUndefinedError: Schema.Struct({
      id: Schema.String,
      defined: Schema.Array(Schema.String),
      message: Schema.String,
    }),
    FsError: MessageFields,
    GitError: MessageFields,
    ApprovalRecordUnreadableError: MessageFields,
    ApprovalLedgerMigrationRequiredError: MessageFields,
    DocumentMigrationRefusedError: MessageFields,
    ArtifactDirtyWriteSetError: MessageFields,
    ArtifactCommitFailedError: CommitFailedFields,
  },
  texts: {
    ...olderConfigTexts,
    ConfigValidationError: configProblemText,
    GateProfileUndefinedError: problemText,
    FsError: problemText,
    GitError: problemText,
    ApprovalRecordUnreadableError: problemText,
    ApprovalLedgerMigrationRequiredError: problemText,
    DocumentMigrationRefusedError: problemText,
    ArtifactDirtyWriteSetError: problemText,
    ArtifactCommitFailedError: problemText,
  },
  next: {
    ...olderConfigNext,
    ConfigValidationError: configErrorSteps,
    GateProfileUndefinedError: noSteps,
    FsError: noSteps,
    GitError: noSteps,
    ApprovalRecordUnreadableError: noSteps,
    ApprovalLedgerMigrationRequiredError: () => [MIGRATE_APPROVALS_STEP],
    DocumentMigrationRefusedError: (error, input) =>
      migrateAgainSteps(error.needsGateProfile, input.flags.gateProfile),
    ArtifactDirtyWriteSetError: noSteps,
    ArtifactCommitFailedError: noSteps,
  },
  // `fromShape` is a release or `pre-schema` in the use case's report; the answer holds it as text.
  render: (value) =>
    [
      ...renderDocumentMigrationReport(value as DocumentMigrationResult),
      ...(value.next.length > 0 ? [stepList(value.next)] : []),
    ].join("\n"),
});
