// The `records` group as the runner reads it: `init`, `sync`, `status`, `list` and `explain`
// (recordsExplain.ts). Each answers one value under `--json`, with the steps that follow in
// `next`, and its text without it. `init` asks a person three questions through its Prompt port, so it
// declares that it prompts and `--json` is refused before it starts; its answer is phax.json's
// written-file record. `sync` writes into a Git clone, not a file the caller reads by path, so it
// answers what it pulled or found with no written-file record. A group called alone is refused by
// the runner with the group's help.
import { absurd, Data, Effect, Layer } from "effect";
import * as Schema from "effect/Schema";
import { configureRecords } from "../../app/configureRecords.js";
import { locatePhaxConfig } from "../../app/loadConfig.js";
import { listRecords } from "../../app/recordsList.js";
import { computeRecordsPending, groupPendingByRun } from "../../app/recordsStatus.js";
import {
  recordsClonePath,
  recordsManualRemedy,
  type RecordsSyncResult,
} from "../../app/recordsSync.js";
import { ORIGIN, RECORDS_BRANCH_NAME } from "../../app/recordsBranch.js";
import { syncRecordsBranch } from "../../app/recordsBranchSync.js";
import { readRegistry } from "../../app/registry.js";
import {
  RECORDS_BRANCH_STATES,
  recordsBranchPhrase,
  recordsBranchRemedy,
} from "../../domain/records/branchState.js";
import { makeClackPromptLayer } from "../../infra/prompt.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { NodeGitHubLayer } from "../../infra/github.js";
import { NodeShellLayer } from "../../infra/shell.js";
import { INIT_STEP } from "../../domain/nextSteps/configSteps.js";
import {
  RECORDS_REPLAY_STEP,
  RECORDS_SYNC_STEP,
  recordsAheadSteps,
  recordsConfiguredSteps,
  recordsDisabledSteps,
  recordsDivergedSteps,
  recordsLevelSteps,
  recordsListedSteps,
  recordsNotFetchedSteps,
  recordsStatusStateOf,
  recordsSyncRefusedSteps,
} from "../../domain/nextSteps/recordSteps.js";
import { helpLines, stepList } from "../../domain/nextSteps/render.js";
import { FileSystem } from "../../ports/fs.js";
import type { GitHub } from "../../ports/github.js";
import type { Prompt } from "../../ports/prompt.js";
import { AuthoringRecordOutcomeSchema } from "../../schemas/authoringRecord.js";
import { DecisionRecordOutcomeSchema } from "../../schemas/decisionRecord.js";
import { NextStep } from "../../schemas/nextStep.js";
import { RevisionRecordOutcomeSchema } from "../../schemas/revisionRecord.js";
import { ReviewRecordKindSchema } from "../../schemas/reviewRecord.js";
import { RecordPhaseOutcomeSchema, RecordShapeSchema } from "../../schemas/runRecord.js";
import { RecordedSurfaceSchema } from "../../schemas/surface.js";
import {
  defineGroup,
  noSteps,
  reject,
  withSteps,
  Written,
  written,
} from "../commandLibrary/contract/index.js";
import { configErrorSteps } from "../commands/reportConfigError.js";
import { makeRepoRootedFileSystemLayer } from "../commands/runLayers.js";
import { recordsExplainCommand } from "./recordsExplain.js";
import { configNotFound, recordsDiverged, recordsSyncRefused } from "./setupErrors.js";
import {
  configured,
  exposeMessage,
  MessageFields,
  usableHomeOf,
  recordedPath,
  defineHomeCommand,
  problemText,
} from "./shared.js";

const DISABLED_TEXT = "Records are not configured for this project.";

/** A text followed by the steps of its answer, when it has some. */
const withStepList = (text: string, next: readonly NextStep[]): string =>
  next.length === 0 ? text : `${text}\n${stepList(next)}`;

/** Records are configured, and `--force` was not given. */
class RecordsAlreadyConfiguredError extends Data.TaggedError("RecordsAlreadyConfiguredError")<{
  readonly message: string;
}> {}

// ── What a sync did ─────────────────────────────────────────────────────────────

const SyncDone = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("nothing-to-bootstrap") }),
  Schema.Struct({ kind: Schema.Literal("cloned"), path: Schema.String, remote: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("fetched"), path: Schema.String, remote: Schema.String }),
]);

const SyncRefused = Schema.Struct({
  kind: Schema.Literal("refused"),
  reason: Schema.Literals(["origin-mismatch", "local-only-history"]),
  path: Schema.String,
  remote: Schema.String,
  message: Schema.String,
  remedy: Schema.String,
});

type SyncValue = typeof SyncDone.Type | typeof SyncRefused.Type;

/** What a sync result says on the standard output; a refusal says nothing there. */
function syncLines(sync: SyncValue): string[] {
  switch (sync.kind) {
    case "nothing-to-bootstrap":
      return ["Records destination is in-repo; nothing to sync."];
    case "cloned":
      return [`Cloned records into ${sync.path}`];
    case "fetched":
      return [`Fetched records into ${sync.path}`];
    case "refused":
      return [];
  }
}

/** The sync result as the answer holds it, without what the app's type does not promise. */
function syncValue(sync: RecordsSyncResult): SyncValue {
  switch (sync.kind) {
    case "nothing-to-bootstrap":
      return { kind: "nothing-to-bootstrap" };
    case "cloned":
    case "fetched":
      return { kind: sync.kind, path: sync.path, remote: sync.remote };
    case "refused":
      return {
        kind: "refused",
        reason: sync.reason,
        path: sync.path,
        remote: sync.remote,
        message: sync.message,
        remedy: sync.remedy,
      };
  }
}

// ── init ────────────────────────────────────────────────────────────────────────

const RecordsInitOutput = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("configured"),
    configPath: Schema.String,
    sync: Schema.Union([SyncDone, SyncRefused]),
    /** phax.json, which the command configured. */
    written: Schema.Array(Written),
    next: Schema.Array(NextStep),
  }),
  Schema.Struct({ kind: Schema.Literal("aborted"), next: Schema.Array(NextStep) }),
]);

/** The states `records init` ends in, each with the function that builds its steps. */
const recordsInitAnswers = withSteps([
  ["sync-refused", recordsSyncRefusedSteps],
  ["configured", recordsConfiguredSteps],
]);

/** `phax records init` over this Prompt layer (and the GitHub layer that tells the repository's
 *  visibility): the program uses the clack prompts and the real `gh`; a test scripts both. */
export function makeRecordsInitCommand(
  promptLayer: Layer.Layer<Prompt>,
  githubLayer: Layer.Layer<GitHub> = NodeGitHubLayer,
) {
  return defineHomeCommand({
    name: "init",
    summary: "Configure records for this project: transcript, destination and auto-push",
    input: {
      flags: reject(
        Schema.Struct({
          force: Schema.optionalKey(
            Schema.Boolean.annotate({
              description: "Reconfigure records even when they are already configured",
            }),
          ),
        }),
      ),
    },
    output: reject(RecordsInitOutput),
    answers: recordsInitAnswers,
    // It asks three questions on every call, so `--json` never reaches it.
    prompts: () => true,
    // A sync the records clone refuses configures records all the same, and exits 0 as today:
    // the refusal is reported, and `phax records sync` is the command that exits 1 on it.
    run: ({ input, preflight, nextFor }) =>
      Effect.gen(function* () {
        const config = yield* configured(yield* usableHomeOf(preflight, "records init"));
        const configPath = locatePhaxConfig(process.cwd());
        if (configPath === undefined) {
          return yield* Effect.fail(configNotFound());
        }
        const fileSystem = makeRepoRootedFileSystemLayer(config);
        const outcome = yield* configureRecords({
          configPath,
          repoRoot: config.repoRoot,
          stateRoot: config.stateRoot,
          namespace: config.namespace,
          ...(input.flags.force !== undefined ? { force: input.flags.force } : {}),
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              promptLayer,
              fileSystem,
              makeNodeGitLayer({ repoRoot: config.repoRoot }),
              githubLayer,
            ),
          ),
          // A cancelled prompt writes nothing and is not a failure.
          Effect.catchTag("PromptCancelled", () => Effect.succeed(undefined)),
        );
        if (outcome === undefined) {
          return { kind: "aborted", next: recordsInitAnswers.steps({}, nextFor) } as const;
        }
        if (outcome.kind === "already_configured") {
          return yield* Effect.fail(
            new RecordsAlreadyConfiguredError({
              message: `records are already configured\n  at: ${outcome.configPath}\nhelp: pass \`--force\` to reconfigure`,
            }),
          );
        }
        // phax.json, as the disk holds it now.
        const bytes = yield* Effect.gen(function* () {
          const fs = yield* FileSystem;
          return yield* fs.readBytes(outcome.configPath);
        }).pipe(Effect.provide(fileSystem));
        return {
          kind: "configured",
          configPath: outcome.configPath,
          sync: syncValue(outcome.sync),
          written: [yield* written(recordedPath(outcome.configPath, config.repoRoot), bytes)],
          next: recordsInitAnswers.steps(
            outcome.sync.kind === "refused" ? { "sync-refused": true } : { configured: true },
            nextFor,
          ),
        } as const;
      }).pipe(Effect.mapError(exposeMessage)),
    exits: {
      ConfigValidationError: 2,
      ConfigNotFoundError: 2,
      RecordsAlreadyConfiguredError: 1,
      FsError: 1,
      GitError: 1,
      GitHubError: 1,
      PromptError: 1,
    },
    errors: {
      ConfigValidationError: MessageFields,
      ConfigNotFoundError: MessageFields,
      RecordsAlreadyConfiguredError: MessageFields,
      FsError: MessageFields,
      GitError: MessageFields,
      GitHubError: MessageFields,
      PromptError: MessageFields,
    },
    next: {
      ConfigValidationError: configErrorSteps,
      ConfigNotFoundError: () => [INIT_STEP],
      // Reconfiguring overwrites, so the flag that does it stays in the sentence.
      RecordsAlreadyConfiguredError: noSteps,
      FsError: noSteps,
      GitError: noSteps,
      GitHubError: noSteps,
      PromptError: noSteps,
    },
    texts: {
      ConfigValidationError: problemText,
      ConfigNotFoundError: problemText,
      RecordsAlreadyConfiguredError: (error) => error.message,
      FsError: (error) => error.message,
      GitError: (error) => error.message,
      GitHubError: (error) => error.message,
      PromptError: (error) => error.message,
    },
    render: (value) =>
      value.kind === "aborted"
        ? "phax records init aborted — no changes written."
        : [`Configured records in ${value.configPath}`, ...syncLines(value.sync)].join("\n"),
    // What the clone refused, what only a person can do, and the step, on the standard error.
    notes: (value) =>
      value.kind === "configured" && value.sync.kind === "refused"
        ? [
            value.sync.message,
            recordsManualRemedy(value.sync.reason, value.sync.path),
            helpLines(value.next),
          ].join("\n")
        : "",
  });
}

const recordsInitCommand = makeRecordsInitCommand(makeClackPromptLayer());

// ── sync ────────────────────────────────────────────────────────────────────────

/** What sync did to the local records branch (spec records-branch-tip §6). */
const BranchOutcome = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("created"), tip: Schema.String, records: Schema.Number }),
  Schema.Struct({ kind: Schema.Literal("fast-forwarded"), from: Schema.String, to: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal("replayed"),
    count: Schema.Number,
    /** Local-only records left out: the remote holds the same record, file for file. */
    skipped: Schema.Number,
    /** Keys replayed although the remote holds them with other content; readers take the newest. */
    sharedKeys: Schema.Array(Schema.String),
    previousTip: Schema.String,
    newTip: Schema.String,
    remoteTip: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal("unchanged"),
    state: Schema.Literals(RECORDS_BRANCH_STATES),
    /** Local-only records, as `phax records status` counts them. */
    pending: Schema.Number,
  }),
]);

const RecordsSyncOutput = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("disabled"), next: Schema.Array(NextStep) }),
  Schema.Struct({
    kind: Schema.Literals(["cloned", "fetched"]),
    /** Where the records branch lives: the local clone, or the source repository in-repo. */
    path: Schema.String,
    /** The configured records remote's URL, or `publish.remote` in-repo. */
    remote: Schema.String,
    /** The remote's name inside `path`: `origin` for a clone, `publish.remote` in-repo. */
    remoteName: Schema.String,
    /** Whether `--replay` was given. */
    replay: Schema.Boolean,
    branch: BranchOutcome,
    next: Schema.Array(NextStep),
  }),
]);

/** The states `records sync` ends in, each with the function that builds its steps. */
const recordsSyncAnswers = withSteps([
  ["disabled", recordsDisabledSteps],
  ["ahead", recordsAheadSteps],
  ["level", recordsLevelSteps],
]);

/** Whether the local records branch holds records the remote does not, after a sync. */
function aheadAfterSync(branch: typeof BranchOutcome.Type): boolean {
  switch (branch.kind) {
    case "replayed":
      return branch.count > 0;
    case "unchanged":
      return branch.state === "ahead" || branch.state === "no-remote-branch";
    case "created":
    case "fast-forwarded":
      return false;
    default:
      return absurd(branch);
  }
}

type SyncedValue = Extract<typeof RecordsSyncOutput.Type, { readonly kind: "cloned" | "fetched" }>;

const short = (sha: string): string => sha.slice(0, 7);

/** The lines after `Cloned …` / `Fetched …` that say what happened to the records branch. */
function branchLines(value: SyncedValue): string[] {
  const lines = branchOutcomeLines(value);
  return value.replay && value.branch.kind !== "replayed"
    ? [...lines, "Nothing to replay: the records branch has not split from its remote's"]
    : lines;
}

function branchOutcomeLines(value: SyncedValue): string[] {
  const { branch, remoteName } = value;
  switch (branch.kind) {
    case "created":
      return [
        `Records branch created at ${remoteName}'s tip ${short(branch.tip)} (${branch.records} records)`,
      ];
    case "fast-forwarded":
      return [`Records branch fast-forwarded ${short(branch.from)} → ${short(branch.to)}`];
    case "replayed":
      return [
        `Replayed ${branch.count} record(s) onto ${remoteName}'s tip ${short(branch.remoteTip)} → new tip ${short(branch.newTip)} (previous tip ${short(branch.previousTip)})`,
        ...(branch.skipped > 0
          ? [`Left out ${branch.skipped} record(s) ${remoteName} already holds, file for file`]
          : []),
        ...(branch.sharedKeys.length > 0
          ? [
              `${remoteName} also holds ${branch.sharedKeys.join(", ")} with other content; both stay, and readers take the newest`,
            ]
          : []),
        `Push them with the next record, or \`git -C ${value.path} push ${remoteName} ${RECORDS_BRANCH_NAME}\``,
      ];
    case "unchanged":
      return branch.state === "ahead"
        ? [`Records branch is ahead of ${remoteName}: ${branch.pending} record(s) pending`]
        : [`Records branch is ${recordsBranchPhrase(branch.state, remoteName)}`];
  }
}

const recordsSyncCommand = defineHomeCommand({
  name: "sync",
  summary: "Fetch the records remote and bring the local records branch level with it",
  input: {
    flags: reject(
      Schema.Struct({
        replay: Schema.optionalKey(
          Schema.Boolean.annotate({
            description:
              "Reapply the local-only records onto the remote tip when the records branch has diverged",
          }),
        ),
      }),
    ),
  },
  output: reject(RecordsSyncOutput),
  answers: recordsSyncAnswers,
  run: ({ input, say, preflight, nextFor }) =>
    Effect.gen(function* () {
      const config = yield* configured(yield* usableHomeOf(preflight, "records sync"));
      if (!config.records.enabled) {
        return {
          kind: "disabled",
          next: recordsSyncAnswers.steps({ disabled: true }, nextFor),
        } as const;
      }
      const sync = yield* syncRecordsBranch({
        records: config.records,
        stateRoot: config.stateRoot,
        namespace: config.namespace,
        repoRoot: config.repoRoot,
        publishRemote: config.publish.remote,
        replay: input.flags.replay === true,
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            makeRepoRootedFileSystemLayer(config),
            makeNodeGitLayer({ repoRoot: config.repoRoot }),
          ),
        ),
      );
      const remoteName =
        config.records.destination.kind === "in-repo" ? config.publish.remote : ORIGIN;
      switch (sync.kind) {
        case "refused":
          return yield* Effect.fail(recordsSyncRefused(sync));
        case "diverged":
          // The fetch did happen: say so before the refusal, as a successful sync does.
          yield* say(`Fetched records into ${sync.path}`);
          return yield* Effect.fail(recordsDiverged(sync, remoteName));
        case "cloned":
        case "fetched":
          return {
            kind: sync.kind,
            path: sync.path,
            remote: sync.remote,
            remoteName,
            replay: input.flags.replay === true,
            branch: sync.branch,
            next: recordsSyncAnswers.steps(
              aheadAfterSync(sync.branch) ? { ahead: true } : { level: true },
              nextFor,
            ),
          } as const;
      }
    }).pipe(Effect.mapError(exposeMessage)),
  exits: {
    ConfigValidationError: 2,
    FsError: 1,
    GitError: 1,
    RecordsSyncRefusedError: 1,
    RecordsBranchDivergedError: 1,
  },
  errors: {
    ConfigValidationError: MessageFields,
    FsError: MessageFields,
    GitError: MessageFields,
    RecordsSyncRefusedError: Schema.Struct({
      message: Schema.String,
      remedy: Schema.String,
      reason: Schema.Literals(["origin-mismatch", "local-only-history"]),
      path: Schema.String,
      remote: Schema.String,
    }),
    RecordsBranchDivergedError: Schema.Struct({
      message: Schema.String,
      reason: Schema.Literals(["diverged", "unrelated"]),
      localTip: Schema.String,
      remoteTip: Schema.String,
      localOnly: Schema.Number,
      remedy: Schema.Literal("phax records sync --replay"),
    }),
  },
  next: {
    ConfigValidationError: configErrorSteps,
    FsError: noSteps,
    GitError: noSteps,
    RecordsSyncRefusedError: () => [RECORDS_SYNC_STEP],
    RecordsBranchDivergedError: () => [RECORDS_REPLAY_STEP],
  },
  texts: {
    ConfigValidationError: problemText,
    FsError: (error) => error.message,
    GitError: (error) => error.message,
    // What it found and what only a person can do; the step holds the rest.
    RecordsSyncRefusedError: problemText,
    RecordsBranchDivergedError: (error) => `✗ ${problemText(error)}`,
  },
  render: (value) =>
    withStepList(
      value.kind === "disabled"
        ? DISABLED_TEXT
        : [
            value.kind === "cloned"
              ? `Cloned records into ${value.path}`
              : `Fetched records into ${value.path}`,
            ...branchLines(value),
          ].join("\n"),
      value.next,
    ),
});

// ── status ──────────────────────────────────────────────────────────────────────

const RecordsStatusOutput = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("disabled"), next: Schema.Array(NextStep) }),
  Schema.Struct({
    kind: Schema.Literal("status"),
    destination: Schema.Union([
      Schema.Struct({ kind: Schema.Literal("in-repo") }),
      Schema.Struct({ kind: Schema.Literal("repo"), remote: Schema.String }),
    ]),
    /** The repository the records branch lives in: the source repository, or the local clone. */
    localPath: Schema.String,
    /** The remote pending is measured against. */
    remote: Schema.String,
    /** The records branch against the remote tip phax last fetched (full shas). */
    branch: Schema.Struct({
      state: Schema.Literals(RECORDS_BRANCH_STATES),
      localTip: Schema.NullOr(Schema.String),
      remoteTip: Schema.NullOr(Schema.String),
    }),
    /** How many record commits are pending. */
    pending: Schema.Number,
    /** The pending records by run, with their phase ids. */
    runs: Schema.Array(
      Schema.Struct({
        runId: Schema.String,
        shortName: Schema.String,
        namespace: Schema.String,
        phaseIds: Schema.Array(Schema.String),
      }),
    ),
    next: Schema.Array(NextStep),
  }),
]);

/** The states `records status` ends in, each with the function that builds its steps. */
const recordsStatusAnswers = withSteps([
  ["disabled", recordsDisabledSteps],
  ["not-fetched", recordsNotFetchedSteps],
  ["diverged", recordsDivergedSteps],
  ["ahead", recordsAheadSteps],
  ["level", recordsLevelSteps],
]);

const recordsStatusCommand = defineHomeCommand({
  name: "status",
  summary: "Show the pending records that are not pushed yet, by run and phase",
  input: {},
  output: reject(RecordsStatusOutput),
  answers: recordsStatusAnswers,
  run: ({ preflight, nextFor }) =>
    Effect.gen(function* () {
      const config = yield* configured(yield* usableHomeOf(preflight, "records status"));
      if (!config.records.enabled) {
        return {
          kind: "disabled",
          next: recordsStatusAnswers.steps({ disabled: true }, nextFor),
        } as const;
      }
      const clonePath =
        config.records.destination.kind === "repo"
          ? recordsClonePath(config.stateRoot, config.namespace)
          : undefined;
      const { pending, runs } = yield* Effect.gen(function* () {
        const computed = yield* computeRecordsPending({
          records: config.records,
          repoRoot: config.repoRoot,
          publishRemote: config.publish.remote,
          ...(clonePath !== undefined ? { recordsClonePath: clonePath } : {}),
        });
        const registry = yield* readRegistry(config.stateRoot);
        return { pending: computed, runs: groupPendingByRun(computed, registry) };
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            makeRepoRootedFileSystemLayer(config),
            makeNodeGitLayer({ repoRoot: config.repoRoot }),
          ),
        ),
      );
      return {
        kind: "status",
        destination:
          pending.destination.kind === "in-repo"
            ? ({ kind: "in-repo" } as const)
            : ({ kind: "repo", remote: pending.destination.remote } as const),
        localPath: pending.localPath,
        remote: pending.remote,
        branch: {
          state: pending.branch.state,
          localTip: pending.branch.localTip,
          remoteTip: pending.branch.remoteTip,
        },
        pending: pending.pending.length,
        runs: runs.map((run) => ({
          runId: run.runId,
          shortName: run.shortName,
          namespace: run.namespace,
          phaseIds: run.phaseIds,
        })),
        next: recordsStatusAnswers.steps({ [recordsStatusStateOf(pending.branch)]: true }, nextFor),
      } as const;
    }).pipe(Effect.mapError(exposeMessage)),
  exits: {
    ConfigValidationError: 2,
    FsError: 1,
    GitError: 1,
    RegistryCorruptionError: 1,
  },
  errors: {
    ConfigValidationError: MessageFields,
    FsError: MessageFields,
    GitError: MessageFields,
    RegistryCorruptionError: MessageFields,
  },
  next: {
    ConfigValidationError: configErrorSteps,
    FsError: noSteps,
    GitError: noSteps,
    RegistryCorruptionError: noSteps,
  },
  texts: {
    ConfigValidationError: problemText,
    FsError: (error) => error.message,
    GitError: (error) => error.message,
    RegistryCorruptionError: (error) => error.message,
  },
  render: (value) => {
    if (value.kind === "disabled") return withStepList(DISABLED_TEXT, value.next);
    const destinationLabel =
      value.destination.kind === "in-repo"
        ? `in-repo (${value.localPath}, remote "${value.remote}")`
        : `repo "${value.destination.remote}" (local clone: ${value.localPath})`;
    const lines = [`Records destination: ${destinationLabel}`];
    const { branch } = value;
    if (branch.localTip === null && branch.remoteTip === null) {
      // In sync only because nothing is there yet: the remote may hold records phax never fetched.
      lines.push(
        `Records branch: none here and none fetched from ${value.remote}`,
        "No record written here yet.",
      );
      return withStepList(lines.join("\n"), value.next);
    }
    // Only git pushes: the other remedies are phax commands, which the steps hold.
    const push =
      branch.state === "ahead"
        ? recordsBranchRemedy(branch.state, { localPath: value.localPath, remote: value.remote })
        : null;
    lines.push(
      `Records branch: ${recordsBranchPhrase(branch.state, value.remote)} (local ${branch.localTip === null ? "none" : short(branch.localTip)}, ${value.remote} ${branch.remoteTip === null ? "none" : short(branch.remoteTip)})${push === null ? "" : ` — run \`${push}\``}`,
    );
    if (value.runs.length === 0) {
      lines.push("All records are pushed. Nothing pending.");
      return withStepList(lines.join("\n"), value.next);
    }
    lines.push(`Pending: ${value.pending} record(s) across ${value.runs.length} run(s)`);
    for (const run of value.runs) lines.push(`  ${run.shortName} (${run.phaseIds.join(", ")})`);
    return withStepList(lines.join("\n"), value.next);
  },
});

// ── list ────────────────────────────────────────────────────────────────────────

const RecordListEntry = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("phase"),
    runId: Schema.String,
    phaseId: Schema.String,
    shape: RecordShapeSchema,
    outcome: RecordPhaseOutcomeSchema,
    recordCommitSha: Schema.String,
    verifiedSurfaces: Schema.Array(RecordedSurfaceSchema),
  }),
  Schema.Struct({
    kind: Schema.Literal("authoring"),
    authoringId: Schema.String,
    shape: RecordShapeSchema,
    outcome: AuthoringRecordOutcomeSchema,
    recordCommitSha: Schema.String,
    /** The artifact the session authored. */
    artifact: Schema.String,
    artifactKind: Schema.Literals(["spec", "plan"]),
  }),
  Schema.Struct({
    kind: Schema.Literal("decision"),
    decisionId: Schema.String,
    shape: RecordShapeSchema,
    outcome: DecisionRecordOutcomeSchema,
    recordCommitSha: Schema.String,
    /** The artifact the session decided. */
    artifact: Schema.String,
    artifactKind: Schema.Literals(["spec", "plan"]),
  }),
  Schema.Struct({
    kind: Schema.Literal("revision"),
    revisionId: Schema.String,
    shape: RecordShapeSchema,
    outcome: RevisionRecordOutcomeSchema,
    recordCommitSha: Schema.String,
    /** The artifact the session revised. */
    artifact: Schema.String,
    artifactKind: Schema.Literals(["spec", "plan"]),
  }),
  Schema.Struct({
    kind: Schema.Literal("review"),
    runId: Schema.String,
    review: ReviewRecordKindSchema,
    recordCommitSha: Schema.String,
    /** The review's own file the entry carries. */
    file: Schema.String,
  }),
]);

const RecordsListOutput = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("disabled"), next: Schema.Array(NextStep) }),
  Schema.Struct({
    kind: Schema.Literal("listed"),
    records: Schema.Array(RecordListEntry),
    next: Schema.Array(NextStep),
  }),
]);

/** The states `records list` ends in, each with the function that builds its steps. */
const recordsListAnswers = withSteps([
  ["disabled", recordsDisabledSteps],
  ["listed", recordsListedSteps],
]);

type ListEntry = typeof RecordListEntry.Type;

/** A row of the listing. An authoring or decision record lists under its key (`authoring <id>`,
 *  `decision <id>`), with the artifact path where a phase record shows its verified surfaces. A
 *  review entry has no shape or outcome: `-` holds those two columns, and its file sits where the
 *  detail goes. */
function listRow(entry: ListEntry): string {
  const [first, second, shape, outcome, detail] =
    entry.kind === "phase"
      ? [
          entry.runId,
          entry.phaseId,
          entry.shape,
          entry.outcome,
          entry.verifiedSurfaces.length > 0 ? entry.verifiedSurfaces.join(",") : "-",
        ]
      : entry.kind === "authoring"
        ? ["authoring", entry.authoringId, entry.shape, entry.outcome, entry.artifact]
        : entry.kind === "decision"
          ? ["decision", entry.decisionId, entry.shape, entry.outcome, entry.artifact]
          : entry.kind === "revision"
            ? ["revision", entry.revisionId, entry.shape, entry.outcome, entry.artifact]
            : [entry.runId, entry.review, "-", "-", entry.file];
  return `${first}  ${second}  ${shape}  ${outcome}  ${entry.recordCommitSha.slice(0, 8)}  ${detail}`;
}

const recordsListCommand = defineHomeCommand({
  name: "list",
  summary: "List the records present, by kind",
  help: "phax records list lists phase records by run, phase and verified surfaces, and review entries by run and review. It lists authoring and decision records by id and artifact.",
  input: {
    flags: reject(
      Schema.Struct({
        run: Schema.optionalKey(
          Schema.String.annotate({
            identifier: "id",
            description: "Show the records of this run id and no other",
          }),
        ),
      }),
    ),
  },
  output: reject(RecordsListOutput),
  answers: recordsListAnswers,
  run: ({ input, preflight, nextFor }) =>
    Effect.gen(function* () {
      const config = yield* configured(yield* usableHomeOf(preflight, "records list"));
      const clonePath =
        config.records.destination.kind === "repo"
          ? recordsClonePath(config.stateRoot, config.namespace)
          : undefined;
      const outcome = yield* listRecords({
        records: config.records,
        repoRoot: config.repoRoot,
        publishRemote: config.publish.remote,
        ...(clonePath !== undefined ? { recordsClonePath: clonePath } : {}),
        ...(input.flags.run !== undefined ? { runId: input.flags.run } : {}),
      }).pipe(
        Effect.provide(
          Layer.mergeAll(makeNodeGitLayer({ repoRoot: config.repoRoot }), NodeShellLayer),
        ),
      );
      return outcome.kind === "disabled"
        ? ({
            kind: "disabled",
            next: recordsListAnswers.steps({ disabled: true }, nextFor),
          } as const)
        : ({
            kind: "listed",
            records: outcome.records,
            next: recordsListAnswers.steps({ listed: true }, nextFor),
          } as const);
    }).pipe(Effect.mapError(exposeMessage)),
  exits: { ConfigValidationError: 2, GitError: 1, ShellError: 1 },
  errors: {
    ConfigValidationError: MessageFields,
    GitError: MessageFields,
    ShellError: MessageFields,
  },
  next: { ConfigValidationError: configErrorSteps, GitError: noSteps, ShellError: noSteps },
  texts: {
    ConfigValidationError: problemText,
    GitError: (error) => error.message,
    ShellError: (error) => error.message,
  },
  render: (value) => {
    if (value.kind === "disabled") return withStepList(DISABLED_TEXT, value.next);
    if (value.records.length === 0) return "No records found.";
    return value.records.map(listRow).join("\n");
  },
});

export const recordsGroup = defineGroup({
  name: "records",
  summary: "Manage phax run records",
  commands: [
    recordsInitCommand,
    recordsSyncCommand,
    recordsStatusCommand,
    recordsListCommand,
    recordsExplainCommand,
  ],
});
