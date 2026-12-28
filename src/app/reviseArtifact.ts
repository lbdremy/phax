import { Effect, Result } from "effect";
import { join } from "node:path";
import type { SidecarDocument } from "../domain/artifact/sidecar.js";
import type { ArtifactKind } from "../domain/artifact/status.js";
import {
  type BundledInstructions,
  type SessionInstructionsInput,
  sessionInstructions,
} from "../domain/doctrine/instructions.js";
import { doctrineSourcesOf } from "../domain/doctrine/sources.js";
import { type RevisionRefusal, renderRevisedArtifact } from "../domain/decide/revision.js";
import {
  type AgentInvocationError,
  type AgentSessionFailedError,
  type AgentSessionIdMissingError,
  ArtifactArbiterRefusedError,
  type ArtifactCommitFailedError,
  type DoctrineRefusedError,
  type ArtifactValidationError,
  type DocumentMigrationRequiredError,
  type FailureWithFollowUpsError,
  type RateLimitError,
  type RefusalHelp,
  sessionRefusal,
  ReviseDocumentError,
  ReviseRefusedError,
  type RoutingRefusedError,
  routingRefusedError,
  type SecurityEnforcementError,
  type UsageLimitError,
  failWithFollowUps,
  isSessionFailureCause,
} from "../domain/errors.js";
import type { DefinedGateProfile } from "../domain/gate/gateProfile.js";
import { buildReviseRetryPrompt, buildRevisePrompt } from "../domain/revise/prompt.js";
import {
  type AppendedQuestion,
  type RevisionRequester,
  decodeRevisedAnswer,
  openQuestionIds,
  rendersSameBody,
  reviseCommitMessage,
} from "../domain/revise/revision.js";
import { resolveModel } from "../domain/routing/resolve.js";
import type { ProviderId } from "../domain/routing/types.js";
import { securityFilterFor } from "../domain/security/capabilities.js";
import { resolveReviewSecurityPolicy } from "../domain/security/resolveReviewPolicy.js";
import { answerJson } from "../domain/session/structuredAnswer.js";
import { Backend, type AgentRunResult } from "../ports/backend.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import type { GitHub } from "../ports/github.js";
import type { OutputPort } from "../ports/output.js";
import type { Terminal } from "../ports/terminal.js";
import { answerJsonSchema } from "../schemas/answerSchemas.js";
import type { ModelRouting } from "../schemas/modelRouting.js";
import { type Effort, resolveAuthoringSelection } from "../schemas/phaxConfig.js";
import { currentSchemaUrl } from "../schemas/persisted.js";
import type { ProviderConfig } from "../schemas/providerConfig.js";
import type { ResolvedRecordsConfig } from "../schemas/recordsConfig.js";
import { routingRecordOf } from "../schemas/routeRecord.js";
import type { ResolvedSecurityConfig } from "../schemas/securityConfig.js";
import { AUTHORING_BRIEF_FILENAME, authoringSessionFolder } from "./authorArtifact.js";
import { nextDecisionIndex } from "./decideArtifact.js";
import {
  type ArtifactSnapshot,
  type ObservedWriter as WriterObserved,
  type WriterError,
  type WriterSession,
  chooseWriterSession,
  diffAnswer,
  landAnswer,
  readDraftArtifact,
  runWriter,
} from "./headlessWriter.js";
import { pushRecordsBranch } from "./recordsSync.js";
import { refuseUnmigratedDocuments } from "./unmigratedDocuments.js";
import { resolveArbiter } from "./resolveArbiter.js";
import { resolveSessionDoctrine } from "./resolveSessionDoctrine.js";
import { revisionFailureOf } from "./reviseFailure.js";
import {
  REVISE_AFTER_FILENAME,
  REVISE_AMENDMENT_FILENAME,
  REVISE_BEFORE_FILENAME,
  REVISE_DIFF_FILENAME,
  REVISE_DOCUMENT_FILENAME,
  REVISE_PROMPT_FILENAME,
  REVISE_RETRY_PROMPT_FILENAME,
  REVISE_RETRY_TRANSCRIPT_FILENAME,
  REVISE_TRANSCRIPT_FILENAME,
  type RevisionRecordEnd,
  type RevisionRecordPush,
  type RevisionRecordStatus,
  writeRevisionRecord,
} from "./writeRevisionRecord.js";
import { sessionRecordFollowUp, sessionRecordPushFollowUp } from "./recordFollowUps.js";

// The entry of `phax artifact revise`. Phase-05 freezes its input and result
// here and its acceptance tests against a body that dies; phase-06 replaces the
// body. The two interfaces are the contract: phase-06 does not change a field.

/** Where the revision's model or effort came from: the flag, or phax.json's `authoring.<kind>`. */
type ReviseSource = "flag" | "authoring.spec" | "authoring.plan";

export interface ReviseArtifactInput {
  /** Repo-relative POSIX path of the spec or plan. */
  readonly path: string;
  /** The amendment's text, and how it reads in messages: the path as given, or `stdin`. */
  readonly amendment: { readonly text: string; readonly label: string };
  /** `--by`, as given (undefined when absent). */
  readonly by: string | undefined;
  /** `--model` and `--effort`, as given (undefined when absent). */
  readonly model: string | undefined;
  readonly effort: string | undefined;
  /** phax.json's resolved `authoring.spec` and `authoring.plan`. */
  readonly authoring: Readonly<Record<ArtifactKind, { model: string; effort: Effort }>>;
  /** The loaded model routing and provider catalog the writer's model is routed through. */
  readonly routing: ModelRouting;
  readonly providerConfig: ProviderConfig;
  /** The providers.json the catalog came from, named by a routing refusal. */
  readonly providersPath: string;
  /**
   * Per kind, its headless contract (`phax-spec` or `phax-planning`) and its default doctrine
   * skill, read by the caller from the skill bundle. The writer reads their
   * `sessionInstructions` first, with the project doctrine in place of the default when the
   * working tree holds one (`resolveSessionDoctrine`), on a new session and on a resumed
   * authoring session alike, and the record names each source.
   */
  readonly instructions: Readonly<Record<ArtifactKind, BundledInstructions>>;
  /**
   * `--doctrine`: the session doctrine file appended after the doctrine in force, by its
   * repository-relative path; null without.
   */
  readonly doctrinePath: string | null;
  /** The gate profiles phax.json defines, read by the caller; only a plan's prompt lists them. */
  readonly gateProfiles: readonly DefinedGateProfile[];
  readonly security: ResolvedSecurityConfig;
  readonly repoRoot: string;
  readonly stateRoot: string;
  /** The plan-extraction model/effort a plan's cache seed is keyed on (`phax run`'s). */
  readonly extractPlanModel: string;
  readonly extractPlanEffort: string;
  /** The command's clock: the cache seed. */
  readonly nowIso: string;
  readonly records: ResolvedRecordsConfig;
  /** The local records clone, required for a dedicated `repo` records destination. */
  readonly recordsClonePath?: string | undefined;
  /** `publish.remote` from `phax.json`: the push target for an in-repo records destination. */
  readonly publishRemote: string;
  /** Progress lines, the retry warning and a failed revision's record warnings. */
  readonly output: Pick<OutputPort, "log" | "warn">;
}

/** A revision that ran its writer to its end: a commit, or no change. The artifact stays Draft. */
export interface ReviseArtifactResult {
  readonly kind: "committed" | "unchanged";
  readonly path: string;
  /** The repo-relative paths the commit holds: the artifact, then its sidecar. Empty when unchanged. */
  readonly paths: readonly string[];
  readonly status: "Draft";
  readonly session: "new" | "resumed-authoring";
  /** The provider routing selected, which the writer ran on. */
  readonly provider: ProviderId;
  /** The concrete model the writer ran. */
  readonly model: string;
  /** The model asked for, by flag or configuration. */
  readonly requestedModel: string;
  readonly effort: Effort;
  readonly modelSource: ReviseSource;
  readonly effortSource: ReviseSource;
  readonly requester: RevisionRequester;
  /** The open questions the revision appended, in order. */
  readonly newQuestions: ReadonlyArray<{ readonly id: string; readonly question: string }>;
  /** The ids of every open question after the revision, in the document's order: the accepted
   *  document's, or the original's when nothing changed. */
  readonly openQuestions: ReadonlyArray<string>;
  /** The body diff, as `git diff --no-index` prints it (empty when unchanged). */
  readonly diff: string;
  /** The revision's commit; null when the answer changed nothing. */
  readonly commit: { readonly hash: string; readonly subject: string } | null;
  /** `<authoringId>/<NN>`: the `Revision-Id` trailer and the record's key tail. */
  readonly revisionId: string;
  readonly record: RevisionRecordStatus;
  readonly recordPush: RevisionRecordPush;
}

/** The errors a revision ends with: its own two, and what the shared writer path raises. */
export type ReviseArtifactError =
  | ReviseRefusedError
  | RoutingRefusedError
  | DoctrineRefusedError
  | ReviseDocumentError
  | DocumentMigrationRequiredError
  | ArtifactValidationError
  | ArtifactCommitFailedError
  | AgentInvocationError
  | AgentSessionFailedError
  | AgentSessionIdMissingError
  | RateLimitError
  | UsageLimitError
  | FailureWithFollowUpsError
  | SecurityEnforcementError
  | FsError
  | GitError;

// ── Refusals ───────────────────────────────────────────────────────────────

const REFUSED = "Revise refused: ";

function refused(
  reason: ReviseRefusedError["reason"],
  message: string,
  help?: RefusalHelp,
): ReviseRefusedError {
  return new ReviseRefusedError({ reason, ...sessionRefusal(`${REFUSED}${message}`, help) });
}

/** The refusal of a hand-authored artifact, which revise never rewrites. */
function handAuthoredMessage(path: string): string {
  return `\`${path}\` is hand-authored, so it has no sidecar\nhelp: edit the \`.md\` directly`;
}

const EFFORTS: readonly Effort[] = ["low", "medium", "high"];

function isEffort(value: string): value is Effort {
  return (EFFORTS as readonly string[]).includes(value);
}

/** The effort a result reports: the effort routing selected when it is one of ours, else the one asked for. */
function reportedEffort(effective: string, asked: Effort): Effort {
  return isEffort(effective) ? effective : asked;
}

// ── Checking the writer's answer ───────────────────────────────────────────

/** A writer's answer that passed every check, ready to diff and write. */
interface AcceptedRevision {
  readonly document: SidecarDocument;
  readonly newQuestions: ReadonlyArray<AppendedQuestion>;
  /** The artifact's new text: the frontmatter as it was, then the rendered body. */
  readonly md: string;
  readonly sidecarText: string;
}

function checkAnswer(
  result: AgentRunResult,
  original: SidecarDocument,
  currentMd: string,
): Result.Result<AcceptedRevision, RevisionRefusal> {
  const answer = answerJson(result);
  if (Result.isFailure(answer)) return Result.fail({ path: "", message: answer.failure });
  const decoded = decodeRevisedAnswer(answer.success, original);
  if (Result.isFailure(decoded)) return Result.fail(decoded.failure);
  const { document, newQuestions } = decoded.success;
  const rendered = renderRevisedArtifact(currentMd, document);
  return Result.succeed({
    document,
    newQuestions,
    md: rendered.md,
    sidecarText: rendered.sidecarText,
  });
}

// ── Rendering ──────────────────────────────────────────────────────────────

function sessionLine(
  kind: ArtifactKind,
  slug: string,
  label: string,
  session: "new" | "resumed-authoring",
): string {
  return `revise ${kind} ${slug} — amendment from ${label} — headless, ${session === "resumed-authoring" ? "resumed authoring session" : "new session"}`;
}

function modelLine(input: {
  readonly requested: string;
  readonly concrete: string;
  readonly effort: string;
  readonly provider: ProviderId;
  readonly modelSource: ReviseSource;
  readonly effortSource: ReviseSource;
}): string {
  const source =
    input.modelSource === input.effortSource
      ? input.modelSource
      : `model ${input.modelSource}, effort ${input.effortSource}`;
  const requested = input.concrete === input.requested ? "" : `, requested ${input.requested}`;
  return `model      ${input.concrete} / ${input.effort} (${source}) on ${input.provider}${requested}`;
}

// ── The use case ───────────────────────────────────────────────────────────

/**
 * `phax artifact revise <path> --amendment <file|->`: revise a Draft,
 * headless-authored spec or plan from an amendment. Checks every precondition
 * before any session — the migration, a Draft artifact whose sidecar is in
 * sync, no uncommitted change on its write set, the requester, a committing
 * git identity, the writer's model through routing, the doctrine in force and
 * the `--doctrine` file — and writes nothing on a refusal. Then runs one read-only writer session on the provider routing
 * selects (the kept authoring session resumed when it ran on that provider in
 * this checkout, otherwise a new one; either way its first turn carries the
 * kind's instructions; one corrective resume), checks its
 * answer, ends with no commit when the body renders the same, and otherwise
 * writes and commits the artifact and its sidecar (re-seeding a plan's
 * extraction cache first) with no prompt. The artifact stays Draft. Every end
 * after the writer started — committed, unchanged or failed — writes one
 * revision record, pushed when `records.autoPush` is on; a record never fails
 * the revision.
 */
export function reviseArtifact(
  input: ReviseArtifactInput,
): Effect.Effect<
  ReviseArtifactResult,
  ReviseArtifactError,
  FileSystem | Git | GitHub | Backend | Terminal
> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const git = yield* Git;
    const { path } = input;

    // Preconditions, in order; none writes.
    yield* refuseUnmigratedDocuments("Revise refused");
    const snapshot = yield* readDraftArtifact<ReviseRefusedError>({
      path,
      repoRoot: input.repoRoot,
      verb: "revised",
      refuse: (reason, message, help) =>
        refused(reason === "hand-format" ? "hand-authored" : reason, message, help),
      hand: {
        kind: "refuse",
        refusal: refused("hand-authored", handAuthoredMessage(path)),
      },
    });
    const { kind, slug } = snapshot;
    const { authored } = snapshot;
    if (authored.variant !== "headless") {
      return yield* Effect.fail(refused("hand-authored", handAuthoredMessage(path)));
    }

    const requester = yield* resolveArbiter(input.by, input.repoRoot).pipe(
      Effect.mapError((e) => {
        if (!(e instanceof ArtifactArbiterRefusedError)) return e;
        // The sentence names both forms of `--by` itself, so its help adds nothing.
        const help = e.reason === "identity" ? undefined : ({ remedy: "by", help: "" } as const);
        return refused(e.reason, e.message, help);
      }),
    );
    const committer = yield* git.committerName(input.repoRoot);
    if (committer === null || committer.length === 0) {
      return yield* Effect.fail(
        refused(
          "identity",
          'git has no committer identity, and the revision is committed under it\nhelp: set a git `user.name` and `user.email` with `git config user.name "<name>"` and `git config user.email "<email>"`',
        ),
      );
    }

    if (input.effort !== undefined && !isEffort(input.effort)) {
      return yield* Effect.fail(
        refused(
          "model",
          `\`--effort\` \`${input.effort}\` is not an effort\nhelp: use ${EFFORTS.map((e) => `\`${e}\``).join(", ")}`,
        ),
      );
    }
    const selection = resolveAuthoringSelection({
      ...(input.model === undefined ? {} : { flagModel: input.model }),
      ...(input.effort === undefined ? {} : { flagEffort: input.effort as Effort }),
      configured: input.authoring[kind],
    });
    const outcome = resolveModel(
      selection,
      input.routing,
      input.providerConfig,
      securityFilterFor(
        resolveReviewSecurityPolicy({
          mode: input.security.profile,
          worktreePath: input.repoRoot,
          config: input.security,
        }),
      ),
    );
    if (outcome.kind === "refused") {
      return yield* Effect.fail(routingRefusedError(outcome.refusal, input.providersPath));
    }
    const { selected } = outcome.resolution;
    const effort = selected.thinking ?? selection.effort;
    const configuredSource: ReviseSource = kind === "spec" ? "authoring.spec" : "authoring.plan";
    const modelSource: ReviseSource = input.model === undefined ? configuredSource : "flag";
    const effortSource: ReviseSource = input.effort === undefined ? configuredSource : "flag";

    // The doctrine, the last precondition: decided before anything is written or the writer starts.
    const bundled = input.instructions[kind];
    const resolved = yield* resolveSessionDoctrine({
      kind,
      defaultDoctrine: bundled.defaultDoctrine,
      sessionFile: input.doctrinePath,
      at: { kind: "working-tree" },
    });
    // The text sent and the sources recorded come from the one input, so they agree.
    const sentInput: SessionInstructionsInput = { contract: bundled.contract, ...resolved };
    const sent = { text: sessionInstructions(sentInput), doctrine: doctrineSourcesOf(sentInput) };

    // The session and its revision folder.
    const session = yield* chooseWriterSession({
      stateRoot: input.stateRoot,
      repoRoot: input.repoRoot,
      artifactId: snapshot.id,
      provider: selected.provider,
    });
    const sessionKind = session.kind === "resume" ? "resumed-authoring" : "new";
    const reviseRoot = join(input.stateRoot, "revise", snapshot.id);
    const index = yield* nextDecisionIndex(reviseRoot);
    const revisionId = `${snapshot.id}/${index}`;
    const folder = join(reviseRoot, index);

    const briefPath = join(
      authoringSessionFolder(input.stateRoot, snapshot.id),
      AUTHORING_BRIEF_FILENAME,
    );
    const brief = (yield* fs.exists(briefPath)) ? yield* fs.readText(briefPath) : null;
    const prompt = buildRevisePrompt({
      kind,
      artifactPath: path,
      session: session.kind,
      instructions: sent.text,
      brief,
      document: authored.document,
      amendment: input.amendment.text,
      schemaUrl: currentSchemaUrl(`${kind}-document`),
      gateProfiles: kind === "plan" ? input.gateProfiles : null,
    });
    yield* fs.mkdirp(folder);
    yield* fs.writeAtomic(join(folder, REVISE_AMENDMENT_FILENAME), input.amendment.text);
    yield* fs.writeAtomic(join(folder, REVISE_PROMPT_FILENAME), prompt);

    input.output.log(sessionLine(kind, slug, input.amendment.label, sessionKind));
    input.output.log(
      modelLine({
        requested: selection.model,
        concrete: selected.concreteModel,
        effort,
        provider: selected.provider,
        modelSource,
        effortSource,
      }),
    );

    // The record's `sourceSha`: HEAD as the session starts.
    const sourceSha = yield* git.headCommit(input.repoRoot);

    // The writer has started: whatever came of it (Right) or went wrong (Left)
    // is recorded, a committed revision after the commit it names, before a
    // failure is re-raised.
    const observed: WriterObserved<AcceptedRevision> = {
      retried: false,
      sessionIds: [],
      accepted: null,
    };
    const ended = yield* Effect.result(
      concludeRevision(input, {
        snapshot,
        original: authored.document,
        requester,
        session,
        folder,
        revisionId,
        prompt,
        provider: selected.provider,
        model: selected.concreteModel,
        effort,
        observed,
      }),
    );
    const end: RevisionRecordEnd = Result.isFailure(ended)
      ? { outcome: "failed", commit: null, failure: revisionFailureOf(ended.failure) }
      : ended.success.commit === null
        ? { outcome: "unchanged", commit: null }
        : { outcome: "committed", commit: ended.success.commit.hash };
    const newQuestions = observed.accepted?.newQuestions ?? [];
    const record: RevisionRecordStatus = yield* writeRevisionRecord({
      repoRoot: input.repoRoot,
      recordsClonePath: input.recordsClonePath,
      records: input.records,
      publishRemote: input.publishRemote,
      folder,
      revisionId,
      artifact: path,
      artifactKind: kind,
      session: sessionKind,
      requester,
      newQuestions: newQuestions.map((q) => q.id),
      sourceSha,
      provider: selected.provider,
      model: selected.concreteModel,
      requestedModel: selection.model,
      effort,
      routing: routingRecordOf(outcome.resolution),
      doctrine: sent.doctrine,
      end,
      retried: observed.retried,
      turnSessionIds: observed.sessionIds,
      sessionIds: [
        ...(session.id === null ? [] : [session.id]),
        ...session.keptIds,
        ...observed.sessionIds,
      ],
    }).pipe(
      Effect.catch((e) => Effect.succeed({ kind: "write-failed", message: e.message } as const)),
    );
    const recordPush: RevisionRecordPush =
      record.kind === "written"
        ? yield* pushRecordsBranch({
            records: input.records,
            repoRoot: input.repoRoot,
            publishRemote: input.publishRemote,
            recordsClonePath: input.recordsClonePath,
          })
        : { kind: "no-record" };
    if (Result.isFailure(ended)) {
      // The cause prints first: the record's warnings ride on the error.
      return yield* Effect.fail(
        failWithFollowUps(ended.failure, [
          sessionRecordFollowUp("revision", record, isSessionFailureCause(ended.failure)),
          sessionRecordPushFollowUp("revision", recordPush),
        ]),
      );
    }
    const landed = ended.success;
    return {
      kind: landed.commit === null ? "unchanged" : "committed",
      path,
      paths: landed.paths,
      status: "Draft",
      session: sessionKind,
      provider: selected.provider,
      model: selected.concreteModel,
      requestedModel: selection.model,
      effort: reportedEffort(effort, selection.effort),
      modelSource,
      effortSource,
      requester,
      newQuestions,
      openQuestions: landed.openQuestions,
      diff: landed.diff,
      commit: landed.commit,
      revisionId,
      record,
      recordPush,
    } as const;
  });
}

interface LandedRevision {
  readonly paths: readonly string[];
  /** The ids of the open questions after the revision. */
  readonly openQuestions: ReadonlyArray<string>;
  readonly diff: string;
  /** Null when the answer changed nothing. */
  readonly commit: { readonly hash: string; readonly subject: string } | null;
}

// After the writer started: its answer, the no-change judgement, the diff, the
// write and the commit. Nothing reaches the repository before the answer passed
// every check; the files are left written only when the commit itself fails.
function concludeRevision(
  input: ReviseArtifactInput,
  run: {
    readonly snapshot: ArtifactSnapshot;
    readonly original: SidecarDocument;
    readonly requester: RevisionRequester;
    readonly session: WriterSession;
    readonly folder: string;
    readonly revisionId: string;
    readonly prompt: string;
    readonly provider: ProviderId;
    readonly model: string;
    readonly effort: string;
    readonly observed: WriterObserved<AcceptedRevision>;
  },
): Effect.Effect<
  LandedRevision,
  WriterError<ReviseDocumentError> | ReviseRefusedError | ArtifactCommitFailedError | GitError,
  FileSystem | Git | Backend
> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const { snapshot, folder, observed } = run;
    const { kind, slug } = snapshot;
    const { path } = input;

    const security = resolveReviewSecurityPolicy({
      mode: input.security.profile,
      worktreePath: input.repoRoot,
      config: input.security,
    });
    const accepted = yield* runWriter({
      session: run.session,
      prompt: run.prompt,
      folder,
      options: {
        provider: run.provider,
        model: run.model,
        effort: run.effort,
        cwd: input.repoRoot,
        security,
        answerSchema: { call: "revise", schema: answerJsonSchema(`${kind}-document`) },
        phaseFolderPath: folder,
      },
      check: (result) => checkAnswer(result, run.original, snapshot.md),
      retryPrompt: buildReviseRetryPrompt,
      refusedWarning: (refusal) =>
        `revised document refused — ${refusal}\n  resuming the session once to ask for the whole document again`,
      rejectedTwice: (at, message) => new ReviseDocumentError({ path: at, message }),
      transcriptFileName: REVISE_TRANSCRIPT_FILENAME,
      retryPromptFileName: REVISE_RETRY_PROMPT_FILENAME,
      retryTranscriptFileName: REVISE_RETRY_TRANSCRIPT_FILENAME,
      observed,
      warn: input.output.warn,
    });

    // No change is judged on the rendered body: nothing is written.
    if (rendersSameBody(snapshot.md, accepted.document)) {
      yield* fs.writeAtomic(join(folder, REVISE_DOCUMENT_FILENAME), accepted.sidecarText);
      yield* fs.writeAtomic(join(folder, REVISE_DIFF_FILENAME), "");
      return {
        paths: [],
        openQuestions: openQuestionIds(run.original),
        diff: "",
        commit: null,
      };
    }

    const diff = yield* diffAnswer({
      folder,
      repoRoot: input.repoRoot,
      path,
      beforeMd: snapshot.md,
      afterMd: accepted.md,
      documentJson: accepted.sidecarText,
      fileNames: {
        document: REVISE_DOCUMENT_FILENAME,
        before: REVISE_BEFORE_FILENAME,
        after: REVISE_AFTER_FILENAME,
        diff: REVISE_DIFF_FILENAME,
      },
    });

    const landed = yield* landAnswer({
      repoRoot: input.repoRoot,
      stateRoot: input.stateRoot,
      path,
      snapshotMd: snapshot.md,
      snapshotSidecarText: snapshot.sidecarText,
      md: accepted.md,
      sidecarText: accepted.sidecarText,
      planDocument: accepted.document.kind === "plan" ? accepted.document : null,
      extractPlanModel: input.extractPlanModel,
      extractPlanEffort: input.extractPlanEffort,
      nowIso: input.nowIso,
      // The amendment goes into the commit body verbatim (spec §5.11).
      verbatimMessage: true,
      commitMessage: reviseCommitMessage({
        kind,
        slug,
        path,
        amendment: input.amendment.text,
        model: run.model,
        effort: run.effort,
        provider: run.provider,
        requester: run.requester,
        revisionId: run.revisionId,
      }),
      changed: (changedPath) =>
        refused(
          "changed",
          `\`${changedPath}\` changed while the revise session ran, and its change is left in place`,
          { remedy: "rerun", help: "\nhelp: rerun revise" },
        ),
    });
    return {
      paths: landed.paths,
      openQuestions: openQuestionIds(accepted.document),
      diff,
      commit: landed.commit,
    };
  });
}
