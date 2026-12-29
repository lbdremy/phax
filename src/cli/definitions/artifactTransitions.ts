// `phax artifact approve|stale|abandon|complete|reopen <path>` as the runner reads them: one
// definition each, from one table. Under `--json` each answers the transition's result — the
// status it reached, who gave the gesture, the bound plans it left as they are, its commit — and
// lists the files its commit holds as written-file records. Without `--json` each prints today's
// lines. `approve` and `reopen` name their arbiter with `--by`: a call without it would let a
// terminal stand for the operator, a person's gesture, so it is refused under `--json`.
import { Effect, Layer } from "effect";
import * as Schema from "effect/Schema";
import { transitionArtifactBy } from "../../app/artifactStatus.js";
import { resolveApprovalCodeLink } from "../../app/codeLink.js";
import { describeArbiter } from "../../domain/artifact/arbiter.js";
import { classifyArtifactPath } from "../../domain/artifact/document.js";
import { sidecarPathFor } from "../../domain/artifact/sidecar.js";
import type { ArtifactStatus } from "../../domain/artifact/status.js";
import type { ArtifactArbiterRefusedError, SpecNotApprovedError } from "../../domain/errors.js";
import {
  approvedPlanSteps,
  approvedSpecSteps,
  approveSteps,
  callArbiter,
  decideSteps,
  MIGRATE_APPROVALS_STEP,
  MIGRATE_DOCUMENTS_STEP,
  planLintStep,
  reopenedHandPlanSteps,
  reopenedHandSpecSteps,
  reopenedHeadlessPlanSteps,
  reopenedHeadlessSpecSteps,
  reopenedStatesOf,
  reopenSteps,
  staledPlanSteps,
} from "../../domain/nextSteps/artifactSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { makeRootedNodeFileSystemLayer } from "../../infra/fs.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { NodeTerminalLayer } from "../../infra/terminal.js";
import { FileSystem } from "../../ports/fs.js";
import { ApprovedBySchema } from "../../schemas/approvedBy.js";
import { NextStep } from "../../schemas/nextStep.js";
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
  exposeMessage,
  findGitRoot,
  MessageFields,
  problemText,
  repoPaths,
  writtenRecords,
} from "./shared.js";

const PathArg = reject(
  Schema.Tuple([
    Schema.String.annotate({
      identifier: "path",
      description: "Path to a spec or plan file under docs/specs/ or docs/plans/",
    }),
  ]),
);

const ByFlag = reject(
  Schema.Struct({
    by: Schema.optionalKey(
      Schema.String.annotate({
        identifier: "arbiter",
        description: "Name the arbiter as operator or machine:<grant>, required without a terminal",
      }),
    ),
  }),
);

const Status = Schema.Literals(["Draft", "Approved", "Stale", "Abandoned", "Completed"]);

const TransitionOutput = Schema.Struct({
  status: Status,
  previousStatus: Status,
  path: Schema.String,
  approvedBaseline: Schema.NullOr(Schema.String),
  approvedBy: Schema.NullOr(ApprovedBySchema),
  reopenedBy: Schema.NullOr(ApprovedBySchema),
  deletedRecord: Schema.NullOr(Schema.String),
  boundPlans: Schema.Array(Schema.Struct({ path: Schema.String, status: Schema.String })),
  commit: Schema.NullOr(Schema.Struct({ hash: Schema.String, subject: Schema.String })),
  written: Schema.Array(Written),
});

type TransitionOutput = typeof TransitionOutput.Type;

/** What approve, stale and reopen answer: the transition, then what follows it. abandon and
 *  complete suggest nothing and answer `TransitionOutput`. */
const FollowedTransitionOutput = Schema.Struct({
  ...TransitionOutput.fields,
  next: Schema.Array(NextStep),
});

type FollowedTransitionOutput = typeof FollowedTransitionOutput.Type;

const approveAnswers = withSteps([
  ["spec", approvedSpecSteps],
  ["plan", approvedPlanSteps],
]);

const staleAnswers = withSteps([["stale", staledPlanSteps]]);

const reopenAnswers = withSteps([
  ["headless/spec", reopenedHeadlessSpecSteps],
  ["headless/plan", reopenedHeadlessPlanSteps],
  ["hand-authored/spec", reopenedHandSpecSteps],
  ["hand-authored/plan", reopenedHandPlanSteps],
]);

/** The kind of the artifact at `repoRelPath`, which a transition has just classified. */
const kindOf = (repoRelPath: string) => classifyArtifactPath(repoRelPath)?.kind ?? "plan";

/** Whether the artifact at `repoRelPath` was authored headless: its sidecar sits beside it. */
function authoredHeadless(repoRelPath: string) {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    return yield* fs.exists(sidecarPathFor(repoRelPath));
  }).pipe(Effect.provide(makeRootedNodeFileSystemLayer(findGitRoot(process.cwd()))));
}

function approve(pathArg: string, by: string | undefined, nextFor: NextFor) {
  return Effect.map(transition(pathArg, "Approved", by), (value): FollowedTransitionOutput => {
    const calls = kindOf(value.path) === "spec" ? { spec: pathArg } : { plan: pathArg };
    return { ...value, next: approveAnswers.steps(calls, nextFor) };
  });
}

function stale(pathArg: string, nextFor: NextFor) {
  return Effect.map(transition(pathArg, "Stale", undefined), (value): FollowedTransitionOutput => ({
    ...value,
    next: staleAnswers.steps({ stale: { path: pathArg, by: null } }, nextFor),
  }));
}

function reopen(pathArg: string, by: string | undefined, nextFor: NextFor) {
  return Effect.gen(function* () {
    const value = yield* transition(pathArg, "Draft", by);
    const headless = yield* authoredHeadless(value.path).pipe(Effect.mapError(exposeMessage));
    const states = reopenedStatesOf(kindOf(value.path), headless, pathArg, callArbiter(by));
    const followed: FollowedTransitionOutput = {
      ...value,
      next: reopenAnswers.steps(states, nextFor),
    };
    return followed;
  });
}

/** The transition to `target` of the artifact at `pathArg`, with the files it wrote read back. */
function transition(pathArg: string, target: ArtifactStatus, by: string | undefined) {
  return Effect.gen(function* () {
    const repoRoot = findGitRoot(process.cwd());
    const { repoRelPath } = repoPaths(pathArg, repoRoot);
    const codeLink = yield* resolveApprovalCodeLink({
      repoRoot,
      cwd: process.cwd(),
      repoRelPath,
      target,
    }).pipe(
      Effect.provide(Layer.mergeAll(makeRootedNodeFileSystemLayer(repoRoot), makeNodeGitLayer())),
    );
    const result = yield* transitionArtifactBy(repoRelPath, target, {
      repoRoot,
      nowIso: new Date().toISOString(),
      commit: true,
      codeLink,
      by,
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          makeRootedNodeFileSystemLayer(repoRoot),
          makeNodeGitLayer(),
          NodeTerminalLayer,
        ),
      ),
      // A commit that failed leaves what the transition wrote in the working tree.
      Effect.catchTag("ArtifactCommitFailedError", (failed) =>
        Effect.flatMap(writtenRecords(failed.paths, repoRoot), (files) =>
          Effect.fail(new CommitFailedError({ message: failed.message, written: files })),
        ),
      ),
    );
    const output: TransitionOutput = {
      status: result.status,
      previousStatus: result.previousStatus,
      path: result.path,
      approvedBaseline: result.approvedBaseline ?? null,
      approvedBy: result.approvedBy ?? null,
      reopenedBy: result.reopenedBy ?? null,
      deletedRecord: result.deletedRecord ?? null,
      boundPlans: (result.boundPlans ?? []).map((plan) => ({
        path: plan.path,
        status: plan.status,
      })),
      commit: result.commit ?? null,
      written: yield* writtenRecords(result.written, repoRoot),
    };
    return output;
  }).pipe(Effect.mapError(exposeMessage));
}

/** Today's lines of a transition, from the answer alone. */
function transitionLines(value: TransitionOutput): string[] {
  const lines = [
    // Only a reopen names the record it deleted on its status line, as today.
    value.reopenedBy === null || value.deletedRecord === null
      ? `Status: ${value.status}`
      : `Status: ${value.status} (was ${value.previousStatus}; ${value.deletedRecord} deleted)`,
  ];
  if (value.approvedBy !== null) lines.push(`Approver: ${describeArbiter(value.approvedBy)}`);
  if (value.reopenedBy !== null) lines.push(`Reopened-By: ${describeArbiter(value.reopenedBy)}`);
  for (const plan of value.boundPlans) {
    lines.push(`Bound:  ${plan.path} (${plan.status}) — left as is`);
  }
  if (value.status === "Abandoned" || value.status === "Completed") {
    lines.push(`Path:   ${value.path}`);
  }
  if (value.approvedBaseline !== null)
    lines.push(`Baseline: ${value.approvedBaseline.slice(0, 7)}`);
  if (value.commit !== null) {
    lines.push(`Commit: ${value.commit.hash.slice(0, 7)} — ${value.commit.subject}`);
  }
  return lines;
}

function renderTransition(value: TransitionOutput): string {
  return transitionLines(value).join("\n");
}

function renderFollowedTransition(value: FollowedTransitionOutput): string {
  return [renderTransition(value), stepList(value.next)].join("\n");
}

// The exit codes of exitCodeForError: the lifecycle refusals are 12, a read or git failure and a
// failed commit are 1.
const exits = {
  ConfigValidationError: 2,
  FsError: 1,
  GitError: 1,
  ArtifactCommitFailedError: 1,
  ApprovalRecordUnreadableError: 12,
  ApprovalLedgerMigrationRequiredError: 12,
  ArtifactValidationError: 12,
  InvalidArtifactTransitionError: 12,
  SpecNotApprovedError: 12,
  SpecApprovalUnrecordedError: 12,
  SpecEditedSinceApprovalError: 12,
  SpecRetirementBlockedError: 12,
  ArtifactSidecarDivergedError: 12,
  SurfaceSummariesUnwrittenError: 12,
  ArtifactDirtyWriteSetError: 12,
  DocumentMigrationRequiredError: 12,
  ArtifactOpenQuestionsError: 12,
  ArtifactQuestionsUnparsedError: 12,
  PlanLintRefusedError: 12,
  ArtifactArbiterRefusedError: 12,
} as const;

// A refusal of the code link names the phax.json it read, as `phax validate` does.
const ConfigFields = Schema.Struct({
  message: Schema.String,
  path: Schema.optional(Schema.String),
});

const errors = {
  ConfigValidationError: ConfigFields,
  FsError: MessageFields,
  GitError: MessageFields,
  ArtifactCommitFailedError: CommitFailedFields,
  ApprovalRecordUnreadableError: MessageFields,
  ApprovalLedgerMigrationRequiredError: MessageFields,
  ArtifactValidationError: MessageFields,
  InvalidArtifactTransitionError: MessageFields,
  SpecNotApprovedError: MessageFields,
  SpecApprovalUnrecordedError: MessageFields,
  SpecEditedSinceApprovalError: MessageFields,
  SpecRetirementBlockedError: MessageFields,
  ArtifactSidecarDivergedError: MessageFields,
  SurfaceSummariesUnwrittenError: MessageFields,
  ArtifactDirtyWriteSetError: MessageFields,
  DocumentMigrationRequiredError: MessageFields,
  ArtifactOpenQuestionsError: MessageFields,
  ArtifactQuestionsUnparsedError: MessageFields,
  PlanLintRefusedError: MessageFields,
  ArtifactArbiterRefusedError: MessageFields,
} as const;

const texts = {
  ConfigValidationError: (error: typeof ConfigFields.Type) =>
    error.path === undefined ? error.message : `${error.message}\n  at: ${error.path}`,
  FsError: problemText,
  GitError: problemText,
  ArtifactCommitFailedError: problemText,
  ApprovalRecordUnreadableError: problemText,
  ApprovalLedgerMigrationRequiredError: problemText,
  ArtifactValidationError: problemText,
  InvalidArtifactTransitionError: problemText,
  SpecNotApprovedError: problemText,
  SpecApprovalUnrecordedError: problemText,
  SpecEditedSinceApprovalError: problemText,
  SpecRetirementBlockedError: problemText,
  ArtifactSidecarDivergedError: problemText,
  SurfaceSummariesUnwrittenError: problemText,
  ArtifactDirtyWriteSetError: problemText,
  DocumentMigrationRequiredError: problemText,
  ArtifactOpenQuestionsError: problemText,
  ArtifactQuestionsUnparsedError: problemText,
  PlanLintRefusedError: problemText,
  ArtifactArbiterRefusedError: problemText,
} as const;

/** What the steps of a refusal read of the call: its path, and who `--by` named. */
interface TransitionInput {
  readonly args: readonly [string];
  readonly flags?: { readonly by?: string };
}

/** Approving the source spec, whose path phax read from the plan. */
const approveSpecSteps = (
  { specPath }: { readonly specPath: string },
  { flags }: TransitionInput,
): ReadonlyArray<NextStep> => approveSteps(callerPath(specPath), callArbiter(flags?.by));

// The steps of each refusal. `noSteps` is a refusal whose remedy is an edit, a git command or a
// choice between two ways out, none of them a phax command that runs as is.
const next = {
  ConfigValidationError: noSteps,
  FsError: noSteps,
  GitError: noSteps,
  ArtifactCommitFailedError: noSteps,
  ApprovalRecordUnreadableError: noSteps,
  ApprovalLedgerMigrationRequiredError: () => [MIGRATE_APPROVALS_STEP],
  ArtifactValidationError: noSteps,
  InvalidArtifactTransitionError: noSteps,
  SpecNotApprovedError: (error: SpecNotApprovedError, input: TransitionInput) =>
    error.approvable ? approveSpecSteps(error, input) : [],
  SpecApprovalUnrecordedError: approveSpecSteps,
  SpecEditedSinceApprovalError: approveSpecSteps,
  SpecRetirementBlockedError: noSteps,
  ArtifactSidecarDivergedError: noSteps,
  SurfaceSummariesUnwrittenError: noSteps,
  ArtifactDirtyWriteSetError: noSteps,
  DocumentMigrationRequiredError: () => [MIGRATE_DOCUMENTS_STEP],
  ArtifactOpenQuestionsError: (_: unknown, { args }: TransitionInput) => decideSteps(args[0]),
  ArtifactQuestionsUnparsedError: noSteps,
  PlanLintRefusedError: (_: unknown, { args }: TransitionInput) => [
    planLintStep(args[0], "Fix the plan, then check it before you approve it again."),
  ],
  // Only approve and reopen ask who gives the gesture.
  ArtifactArbiterRefusedError: noSteps,
} as const;

/** The gesture again with a `--by` that reads; none for an operator git has no name for. */
const withArbiter =
  (steps: typeof approveSteps) =>
  (error: ArtifactArbiterRefusedError, { args }: TransitionInput): ReadonlyArray<NextStep> =>
    error.reason === "identity" ? [] : steps(args[0], null);

const APPROVE_HELP =
  "phax artifact approve transitions an artifact to Approved, by rewriting its frontmatter status key in place. The transition is legal from Draft for both kinds, and from Stale for plans only. Approving an artifact that is already Approved records the approval again and refreshes its timestamp and baseline. That is the correct way to record an in-place revision of a spec, rather than editing the date by hand. An Approved artifact goes back to Draft only through `phax artifact reopen`, which voids the approval.\n\nThe command commits the transition's write-set in a single commit. The write-set is the artifact file, its JSON document sidecar when it was authored headless, and its own approval record file under docs/plans/approvals/ or docs/specs/approvals/. No transition touches another artifact's record file. The command refuses with exit code 12 when any path of the write-set already has uncommitted changes. It also refuses a plan with exit code 12 when `phax plans lint` reports a structure, tests, interactive or acceptance error in it, and it lists each of those errors. Both refusals come before anything is written.";

const APPROVE_TOPICS = [
  {
    name: "arbiter",
    text: "Every approval names its approver, and the approval record file records it as approvedBy. `--by machine:<grant>` declares a machine — a loop or a script — by its grant, a kebab-case slug matching ^[a-z0-9]+(-[a-z0-9]+)*$. `--by operator`, or no --by from a terminal, names the operator as git commits, by the committer identity git resolves (GIT_COMMITTER_NAME and GIT_COMMITTER_EMAIL, else the repository's git configuration), never a guessed name. Without a terminal there is no default: approve refuses with exit 12 unless --by is given, naming `--by operator` and `--by machine:<grant>`. An operator approval refuses with exit 12 when git has no full committer identity (a name and an email), naming `git config user.name` and `git config user.email`. A malformed --by or grant refuses with exit 12. Every refusal comes before anything is written. Approval records written before phax named the approver read as unattributed.",
  },
  {
    name: "code-link",
    text: "A plan approval reads one key of the configuration, `code` in the project's phax.json (the nearest one walking up from the working directory, as every command finds it), and no overlay; a spec approval and every other transition read no configuration. In a project that declares a code link, a plan approval also records the code repository's HEAD as the code baseline, and refuses with exit 2 when that phax.json is not a JSON object, its `code` key does not decode, or the link's root is missing, is not a repository's top level, or is not ignored or still tracked by this repository.",
  },
  {
    name: "writes",
    text: "For specs: stamps `approved: { date, baseline }` in the frontmatter and writes the spec's approval record file, docs/specs/approvals/<spec file name>.json.\nFor plans: stamps `approved: { date, baseline }` in the frontmatter and writes the plan's approval record file, docs/plans/approvals/<plan file name>.json. Plan approval refuses with exit 12 if the declared Source-Spec is Approved but its approval is unrecorded or edited since approval — re-approve the spec first. Plan approval also refuses with exit 12, before anything is written, a plan in which `phax plans lint` reports a structure, tests, interactive or acceptance error. The refusal lists each of those errors as the lint's report shows it, and it names `phax plans lint <path>` as the check to run again. This check reads only the plan and its source spec, so approval never reads the phax home and never spawns a plan auditor. The lint's warnings never block an approval, and neither do the errors of its other checks, such as files, commands, gate profile and models. The plan's own lint errors are checked before its source spec's approval, so a plan with both problems is refused for its lint errors first, and for its source spec only once they are fixed.\nFor headless-authored artifacts (either kind): approval refuses with exit 12 when the JSON document sidecar is diverged (the body differs from the sidecar's rendering) or invalid, naming the two remedies — re-author the artifact with --headless, or delete the sidecar to demote the artifact to hand-authored.\nWhile any live spec or plan sidecar is stamped below its document format's current shape, approval refuses with exit 12 before anything is written, naming each such sidecar and `phax artifact migrate-documents`.",
  },
];

export const artifactApproveCommand = defineCommand({
  name: "approve",
  summary: "Transition an artifact to Approved",
  help: APPROVE_HELP,
  topics: APPROVE_TOPICS,
  examples: [
    "phax artifact approve docs/plans/2607101056-typescript-7-migration-plan.md",
    "phax artifact approve docs/specs/2609030749-spec-approval-ground.md --by operator",
    "phax artifact approve docs/specs/2609030749-spec-approval-ground.md --by machine:roadmap-loop",
  ],
  input: { args: PathArg, flags: ByFlag },
  output: reject(FollowedTransitionOutput),
  answers: approveAnswers,
  // Without `--by` a terminal stands for the operator: a person's gesture, not a program's.
  prompts: (input) => input.flags.by === undefined,
  unprompted: "pass --by",
  run: ({ input, nextFor }) => approve(input.args[0], input.flags.by, nextFor),
  exits,
  errors,
  texts,
  next: { ...next, ArtifactArbiterRefusedError: withArbiter(approveSteps) },
  render: renderFollowedTransition,
});

export const artifactStaleCommand = defineCommand({
  name: "stale",
  summary: "Mark a plan Stale by hand",
  help: "phax artifact stale marks a plan Stale by hand, by rewriting its frontmatter status key in place. The transition is legal from Approved only. Stale has no automatic trigger, because that belongs to a future lineage spec.\n\nThe command writes the plan file and commits the write-set in a single commit. It refuses with exit code 12 when the plan file already has uncommitted changes.",
  examples: ["phax artifact stale docs/plans/2607101056-typescript-7-migration-plan.md"],
  input: { args: PathArg },
  output: reject(FollowedTransitionOutput),
  answers: staleAnswers,
  run: ({ input, nextFor }) => stale(input.args[0], nextFor),
  exits,
  errors,
  texts,
  next,
  render: renderFollowedTransition,
});

export const artifactAbandonCommand = defineCommand({
  name: "abandon",
  summary: "Abandon an artifact and move it into archive/",
  help: "phax artifact abandon gives an artifact the terminal status Abandoned. Abandoned is distinct from Completed, because it is for work dropped without execution. A spec can be abandoned from Draft or Approved, and a plan from Draft, Approved or Stale.\n\nThe command moves the file into the artifact's archive/ subdirectory, with its frontmatter status key rewritten to Abandoned. It deletes the artifact's approval record file under docs/plans/approvals/ or docs/specs/approvals/, if it has one, and commits the move and the deletion in a single commit. It refuses with exit code 12 when any path of the write-set already has uncommitted changes.",
  examples: ["phax artifact abandon docs/plans/2607101056-typescript-7-migration-plan.md"],
  input: { args: PathArg },
  output: reject(TransitionOutput),
  answers: withoutSteps("The artifact is finished."),
  run: ({ input }) => transition(input.args[0], "Abandoned", undefined),
  exits,
  errors,
  texts,
  next,
  render: renderTransition,
});

export const artifactCompleteCommand = defineCommand({
  name: "complete",
  summary: "Complete an artifact and move it into archive/",
  help: "phax artifact complete gives an artifact the terminal status Completed, which is for work that ran to completion. A spec can be completed from Approved, and a plan from Approved or Stale.\n\nThe command moves the file into the artifact's archive/ subdirectory, with its frontmatter status key rewritten to Completed. It deletes the artifact's approval record file under docs/plans/approvals/ or docs/specs/approvals/, if it has one, and commits the move and the deletion in a single commit. It refuses with exit code 12 when any path of the write-set already has uncommitted changes.",
  examples: ["phax artifact complete docs/specs/2608091526-artifact-lifecycle-status.md"],
  input: { args: PathArg },
  output: reject(TransitionOutput),
  answers: withoutSteps("The artifact is finished."),
  run: ({ input }) => transition(input.args[0], "Completed", undefined),
  exits,
  errors,
  texts,
  next,
  render: renderTransition,
});

const REOPEN_HELP =
  "phax artifact reopen brings an artifact back to Draft and voids its approval, for when it must be revised before it is approved again. It rewrites the frontmatter status key in place and clears the `approved` stamp. The transition is legal from Approved for specs and plans, and from Stale for plans only. A Draft, Completed or Abandoned artifact is refused with exit 12, and nothing is written.\n\nThe command writes the artifact file and deletes its approval record file, if it has one. That file is docs/specs/approvals/<spec file name>.json or docs/plans/approvals/<plan file name>.json. It commits them in a single commit, with the artifact's JSON document sidecar when it was authored headless. It refuses with exit code 12 when any path of the write-set already has uncommitted changes.";

const REOPEN_TOPICS = [
  {
    name: "arbiter",
    text: "Every reopen names its arbiter, as approve does. `--by machine:<grant>` declares a machine by its grant, a kebab-case slug matching ^[a-z0-9]+(-[a-z0-9]+)*$. `--by operator`, or no --by from a terminal, names the operator as git commits, by the committer identity git resolves (GIT_COMMITTER_NAME and GIT_COMMITTER_EMAIL, else the repository's git configuration), never a guessed name. Without a terminal there is no default: reopen refuses with exit 12 unless --by is given, naming `--by operator` and `--by machine:<grant>`. An operator reopen refuses with exit 12 when neither is set. While any live spec or plan sidecar is stamped below its document format's current shape, reopen refuses with exit 12, naming each such sidecar and `phax artifact migrate-documents`. Every refusal comes before anything is written. The reopen commit ends with a `Reopened-By: machine (<grant>)` or `Reopened-By: operator (<name>)` trailer.",
  },
  {
    name: "bound-plans",
    text: "Reopening a spec leaves every live plan that names it in source-spec unchanged — its file, frontmatter and approval record file — and names each one with its status. Reopen changes only status and approved, which the fingerprint ignores, so a bound plan still reads fresh.",
  },
];

export const artifactReopenCommand = defineCommand({
  name: "reopen",
  summary: "Reopen an Approved spec or plan, or a Stale plan, back to Draft",
  help: REOPEN_HELP,
  topics: REOPEN_TOPICS,
  examples: [
    "phax artifact reopen docs/plans/2607101056-typescript-7-migration-plan.md --by operator",
    "phax artifact reopen docs/specs/2609030749-spec-approval-ground.md --by machine:roadmap-loop",
  ],
  input: { args: PathArg, flags: ByFlag },
  output: reject(FollowedTransitionOutput),
  answers: reopenAnswers,
  prompts: (input) => input.flags.by === undefined,
  unprompted: "pass --by",
  run: ({ input, nextFor }) => reopen(input.args[0], input.flags.by, nextFor),
  exits,
  errors,
  texts,
  next: { ...next, ArtifactArbiterRefusedError: withArbiter(reopenSteps) },
  render: renderFollowedTransition,
});
