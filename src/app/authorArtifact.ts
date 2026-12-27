import { Effect, Result } from "effect";
import { join } from "node:path";
import type { ClaudeSessionId } from "../domain/branded.js";
import { Backend, type AgentRunOptions, type AgentRunResult } from "../ports/backend.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import type { GitHub } from "../ports/github.js";
import type { OutputPort } from "../ports/output.js";
import {
  ArtifactCommitFailedError,
  ArtifactCreationError,
  AuthoringDocumentError,
  type DoctrineRefusedError,
  type AgentInvocationError,
  type AgentSessionFailedError,
  type AgentSessionIdMissingError,
  type FailureWithFollowUpsError,
  failWithFollowUps,
  isSessionFailureCause,
  type RateLimitError,
  type SecurityEnforcementError,
  type UsageLimitError,
} from "../domain/errors.js";
import { serializeSidecar, sidecarPathFor } from "../domain/artifact/sidecar.js";
import type { ArtifactKind } from "../domain/artifact/status.js";
import { formatStamp } from "../domain/artifact/name.js";
import { AUTHORING_PROMPT_FILENAME, buildAuthoringPrompt } from "../domain/authoring/prompt.js";
import {
  type BundledInstructions,
  type SessionInstructionsInput,
  sessionInstructions,
} from "../domain/doctrine/instructions.js";
import { doctrineSourcesOf, type SentInstructions } from "../domain/doctrine/sources.js";
import type { DefinedGateProfile } from "../domain/gate/gateProfile.js";
import {
  RETRY_PROMPT_FILENAME,
  RETRY_TRANSCRIPT_FILENAME,
  buildRetryPrompt,
  refusedTwiceMessage,
  retryWarning,
} from "../domain/authoring/retry.js";
import { answerJson } from "../domain/session/structuredAnswer.js";
import { renderPlanBody } from "../domain/authoring/renderPlan.js";
import { renderSpecBody } from "../domain/authoring/renderSpec.js";
import type { RoutingResolution } from "../domain/routing/types.js";
import { authoringAgentCommands } from "../domain/security/agentCommands.js";
import { resolveReviewSecurityPolicy } from "../domain/security/resolveReviewPolicy.js";
import type { AuthoringRecordRetry } from "../schemas/authoringRecord.js";
import { type AuthoringSession, encodeAuthoringSession } from "../schemas/authoringSession.js";
import type { Effort } from "../schemas/phaxConfig.js";
import { answerJsonSchema } from "../schemas/answerSchemas.js";
import { decodeAuthoredPlanDocument, type AuthoredPlanDocument } from "../schemas/planDocument.js";
import type { ProviderId } from "../schemas/providerId.js";
import type { ResolvedRecordsConfig } from "../schemas/recordsConfig.js";
import type { ResolvedSecurityConfig } from "../schemas/securityConfig.js";
import { decodeAuthoredSpecDocument, type AuthoredSpecDocument } from "../schemas/specDocument.js";
import {
  planSkeleton,
  resolveArtifactTarget,
  specSkeleton,
  targetLineage,
  type ArtifactTarget,
  type CompletionFlags,
} from "./createArtifact.js";
import { seedPlanCache } from "./planCacheStore.js";
import { readSpecCriteria } from "./sourceSpecCriteria.js";
import { pushRecordsBranch, type RecordsPushResult } from "./recordsSync.js";
import { resolveSessionDoctrine } from "./resolveSessionDoctrine.js";
import { writeAuthoringRecord, type WriteAuthoringRecordResult } from "./writeAuthoringRecord.js";
import { routingRecordOf } from "../schemas/routeRecord.js";
import { describeRecordsPushFailure } from "./recordsBranch.js";

/**
 * Files of an authoring session folder, `<stateRoot>/authoring/<authoringId>/`.
 * A retried session also holds `retry-prompt.md` and `retry-output.jsonl`
 * (`src/domain/authoring/retry.ts`); `output.jsonl` stays the first answer's.
 */
export const AUTHORING_BRIEF_FILENAME = "brief.md";
export const AUTHORING_DOCUMENT_FILENAME = "document.json";
export const AUTHORING_TRANSCRIPT_FILENAME = "output.jsonl";
/** The provider session the authoring ran in (`AuthoringSessionSchema`), for decide to resume. */
export const AUTHORING_SESSION_FILENAME = "session.json";

export interface AuthorArtifactInput {
  readonly kind: ArtifactKind;
  readonly slug: string;
  /** The brief's text, and its path when it was read from a file (null for stdin). */
  readonly brief: { readonly text: string; readonly path: string | null };
  /** A plan's `--spec` path (validated like the interactive path); null otherwise. */
  readonly sourceSpec: string | null;
  /** A plan's raw `--last` / `--not-last` flags, paired against `--spec` before the session. */
  readonly completion: CompletionFlags;
  /** The selected authoring model and effort (flag → config → catalog), as requested. */
  readonly model: string;
  readonly effort: Effort;
  /** The routing resolution of `model`/`effort`: which provider and concrete model run. */
  readonly resolution: RoutingResolution;
  /**
   * The kind's headless contract (`phax-spec` or `phax-planning`) and its default doctrine
   * skill, read by the caller from the skill bundle. The session reads their
   * `sessionInstructions` first, with the project doctrine in place of the default when the
   * working tree holds one (`resolveSessionDoctrine`), and the record names each source.
   */
  readonly instructions: BundledInstructions;
  /**
   * `--doctrine`: the session doctrine file appended after the doctrine in force, by its
   * repository-relative path; null without.
   */
  readonly doctrinePath: string | null;
  readonly security: ResolvedSecurityConfig;
  readonly repoRoot: string;
  readonly stateRoot: string;
  /** The plan-extraction model/effort the cache seed is keyed on (`phax run`'s). */
  readonly extractPlanModel: string;
  readonly extractPlanEffort: string;
  readonly nowIso: string;
  /** Where the session's authoring record goes (`records` off: nowhere). */
  readonly records: ResolvedRecordsConfig;
  /** The local records clone, required for a dedicated `repo` records destination. */
  readonly recordsClonePath?: string | undefined;
  /** `publish.remote` from `phax.json`: the push target for an in-repo records destination. */
  readonly publishRemote: string;
  /** Whether `architecture` is declared in a config layer, read by the caller. */
  readonly architectureProvider: boolean;
  /** Whether `acceptance` is declared in a config layer, read by the caller. */
  readonly acceptanceProvider: boolean;
  /** Whether `assignments` is declared in phax.json, read by the caller. */
  readonly assignmentBounds: boolean;
  /** The gate profiles phax.json defines, read by the caller; only a plan's prompt lists them. */
  readonly gateProfiles: readonly DefinedGateProfile[];
  /**
   * Where a failed session's record and push warnings go. A committed session's
   * record and push are returned in the result for the caller to render instead.
   */
  readonly output: Pick<OutputPort, "warn">;
}

/**
 * What became of the session's authoring record. A record never fails the
 * authoring: an I/O failure degrades to `write-failed`, a refused destination
 * is reported, not raised.
 */
export type AuthoringRecordStatus =
  | WriteAuthoringRecordResult
  | { readonly kind: "write-failed"; readonly message: string };

/**
 * What became of pushing the session's record. `no-record`: the record was not
 * written, so there is nothing to push. A push never fails the authoring.
 */
export type AuthoringRecordPush = RecordsPushResult | { readonly kind: "no-record" };

export interface AuthorArtifactResult {
  /** Repo-relative path of the rendered artifact. */
  readonly path: string;
  /** Repo-relative path of the JSON sidecar beside it. */
  readonly sidecarPath: string;
  readonly commit: { readonly hash: string; readonly subject: string };
  /** `<stamp>-<slug>`: the session folder's name and the `Authoring-Id` trailer. */
  readonly authoringId: string;
  /** Absolute path of `<stateRoot>/authoring/<authoringId>/`. */
  readonly sessionFolder: string;
  /** The authoring record, written after the artifact commit. */
  readonly record: AuthoringRecordStatus;
  /** The push of `phax/records/v1` after the record was written. */
  readonly recordPush: AuthoringRecordPush;
}

export type AuthorArtifactError =
  | ArtifactCreationError
  | AuthoringDocumentError
  | DoctrineRefusedError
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

type AuthoredDocument =
  | { readonly kind: "spec"; readonly doc: AuthoredSpecDocument }
  | { readonly kind: "plan"; readonly doc: AuthoredPlanDocument };

export function authoringSessionFolder(stateRoot: string, authoringId: string): string {
  return join(stateRoot, "authoring", authoringId);
}

/** The commit that lands a headless-authored artifact and its sidecar. */
export function authoringCommitMessage(input: {
  readonly kind: ArtifactKind;
  readonly slug: string;
  readonly path: string;
  readonly authoringId: string;
  readonly model: string;
  readonly effort: string;
}): { readonly subject: string; readonly body: string } {
  const scope = input.kind === "spec" ? "specs" : "plans";
  const subject = `docs(${scope}): draft ${input.slug}`;
  const body = [
    `Authored headless (${input.model} / ${input.effort}); the JSON sidecar beside it is the document it renders.`,
    "",
    `Artifact: ${input.path}`,
    `Authoring-Id: ${input.authoringId}`,
  ].join("\n");
  return { subject, body };
}

// The session's final message → a decoded document of the requested kind, or
// the refusal: why it is unusable (not JSON, with the parser's error and
// position, or the first schema violation).
function parseAuthoredDocument(
  kind: ArtifactKind,
  result: AgentRunResult,
): Result.Result<AuthoredDocument, string> {
  const parsed = answerJson(result);
  if (Result.isFailure(parsed)) return Result.fail(parsed.failure);

  if (kind === "spec") {
    return Result.map(decodeAuthoredSpecDocument(parsed.success), (doc) => ({ kind, doc }));
  }
  return Result.map(decodeAuthoredPlanDocument(parsed.success), (doc) => ({ kind, doc }));
}

/** What the record needs to know of the session once the agent has returned. */
interface ObservedSession {
  /** The first run's session id, which the record withholds from its artifacts. */
  sessionId?: string;
  /** The session id the retry reported, when it returned. */
  retrySessionId?: string;
  /** Set to `retried` before the resume runs, so even a failed resume records it. */
  retry: AuthoringRecordRetry;
}

// Keeps the provider session's ids and cwd in the session folder, so `phax
// artifact decide` can resume it (§5.2). Local state only: the authoring
// record never carries this file. Rewritten after a retry returns.
function keepAuthoringSession(
  folder: string,
  options: AgentRunOptions,
  observed: ObservedSession,
): Effect.Effect<void, FsError, FileSystem> {
  return Effect.gen(function* () {
    if (observed.sessionId === undefined) return;
    const session: AuthoringSession = {
      version: 1,
      provider: options.provider,
      sessionId: observed.sessionId,
      retrySessionId: observed.retrySessionId ?? null,
      cwd: options.cwd,
    };
    yield* (yield* FileSystem).writeAtomic(
      join(folder, AUTHORING_SESSION_FILENAME),
      `${JSON.stringify(encodeAuthoringSession(session), null, 2)}\n`,
    );
  });
}

// A refused first answer gets one resume of the same session, with the same
// provider, model, effort, cwd and security, asking for the whole document
// again. The retry prompt is written beside prompt.md and the retry's
// transcript goes to its own file: output.jsonl stays the first answer's. A
// refused retry fails naming both refusals; an error from the resume itself
// is re-raised as it is, and nothing is retried again.
function retryRefusedDocument(
  input: AuthorArtifactInput,
  session: { readonly folder: string; readonly observed: ObservedSession },
  sessionId: ClaudeSessionId,
  options: AgentRunOptions,
  firstRefusal: string,
): Effect.Effect<AuthoredDocument, AuthorArtifactError, FileSystem | Backend> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const backend = yield* Backend;

    session.observed.retry = "retried";
    const retryPrompt = buildRetryPrompt(input.kind, firstRefusal);
    yield* fs.writeAtomic(join(session.folder, RETRY_PROMPT_FILENAME), retryPrompt);
    input.output.warn(retryWarning(input.kind, firstRefusal));

    const retried = yield* backend.resumeAgentSession(sessionId, retryPrompt, {
      ...options,
      outputJsonlPath: join(session.folder, RETRY_TRANSCRIPT_FILENAME),
    });
    session.observed.retrySessionId = retried.sessionId;
    yield* keepAuthoringSession(session.folder, options, session.observed);

    const parsed = parseAuthoredDocument(input.kind, retried);
    if (Result.isFailure(parsed)) {
      return yield* Effect.fail(
        new AuthoringDocumentError({
          kind: input.kind,
          slug: input.slug,
          message: refusedTwiceMessage(input.kind, firstRefusal, parsed.failure),
        }),
      );
    }
    return parsed.success;
  });
}

// The document as phax persists it (the sidecar and the session's
// document.json): the answer is the sidecar's own shape, its `$schema` const
// already the current stamp, which `serializeSidecar` writes first.
function encodeDocument(authored: AuthoredDocument): string {
  if (authored.kind === "spec") {
    const { $schema: _schema, ...document } = authored.doc;
    return serializeSidecar({ kind: "spec", document });
  }
  const { $schema: _schema, ...document } = authored.doc;
  return serializeSidecar({ kind: "plan", document });
}

function renderArtifact(
  authored: AuthoredDocument,
  nowIso: string,
  target: ArtifactTarget,
): string {
  return authored.kind === "spec"
    ? specSkeleton(nowIso) + renderSpecBody(authored.doc)
    : planSkeleton(targetLineage(target)) + renderPlanBody(authored.doc);
}

// Steps 3–7: spawn the session, accept its document (resuming it once when
// its first answer is refused), render, seed, write, commit. Nothing reaches
// the repository before a document decodes; the two files are left in place
// (uncommitted) only when the commit itself fails.
function runAuthoringSession(
  input: AuthorArtifactInput,
  target: ArtifactTarget,
  session: {
    readonly authoringId: string;
    readonly folder: string;
    readonly prompt: string;
    readonly binding: SessionBinding;
    readonly observed: ObservedSession;
  },
): Effect.Effect<
  Omit<AuthorArtifactResult, "record" | "recordPush">,
  AuthorArtifactError,
  FileSystem | Git | Backend
> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const git = yield* Git;
    const backend = yield* Backend;

    const policy = resolveReviewSecurityPolicy({
      mode: input.security.profile,
      worktreePath: input.repoRoot,
      config: input.security,
    });
    const granted = authoringAgentCommands({
      kind: input.kind,
      architectureProvider: input.architectureProvider,
      assignmentBounds: input.assignmentBounds,
    });
    const options: AgentRunOptions = {
      provider: session.binding.provider,
      model: session.binding.model,
      effort: session.binding.effort,
      cwd: input.repoRoot,
      security:
        granted.length === 0
          ? policy
          : { ...policy, agentCommands: [...policy.agentCommands, ...granted] },
      ...(granted.length > 0 ? { agentCommands: granted } : {}),
      // The session answers with a document and writes nothing. On Claude Code
      // this keeps it to its reading tools, so it cannot edit phax.json or
      // phax.local.json and turn the granted phax architecture into a
      // command of its own.
      readOnly: true,
      answerSchema: { call: "authoring", schema: answerJsonSchema(`${input.kind}-document`) },
      outputJsonlPath: join(session.folder, AUTHORING_TRANSCRIPT_FILENAME),
      phaseFolderPath: session.folder,
    };
    const agentResult = yield* backend.runAgent(session.prompt, options);
    session.observed.sessionId = agentResult.sessionId;
    yield* keepAuthoringSession(session.folder, options, session.observed);

    const firstAnswer = parseAuthoredDocument(input.kind, agentResult);
    const accepted = Result.isSuccess(firstAnswer)
      ? firstAnswer.success
      : yield* retryRefusedDocument(
          input,
          session,
          agentResult.sessionId,
          options,
          firstAnswer.failure,
        );

    // `--spec` and `--last`/`--not-last` are authoritative for a plan's lineage:
    // the frontmatter carries them, so the sidecar must agree with the
    // frontmatter whatever the session said.
    const lineage = targetLineage(target);
    const authored: AuthoredDocument =
      accepted.kind === "plan"
        ? {
            kind: "plan",
            doc: {
              ...accepted.doc,
              ...(lineage === null
                ? { sourceSpec: null, completesSpec: null }
                : { sourceSpec: lineage.path, completesSpec: lineage.completesSpec }),
            },
          }
        : accepted;

    const sidecarText = encodeDocument(authored);
    yield* fs.writeAtomic(join(session.folder, AUTHORING_DOCUMENT_FILENAME), sidecarText);

    const artifactMd = renderArtifact(authored, input.nowIso, target);

    // Seeded before the artifact is written: the entry is content-addressed, so a
    // seed whose artifact never lands is inert, and a failed seed lands nothing.
    if (authored.kind === "plan") {
      yield* seedPlanCache({
        stateRoot: input.stateRoot,
        planMd: artifactMd,
        document: authored.doc,
        extractPlanModel: input.extractPlanModel,
        extractPlanEffort: input.extractPlanEffort,
        nowIso: input.nowIso,
      });
    }

    const sidecarPath = sidecarPathFor(target.path);
    yield* fs.mkdirp(target.dir);
    yield* fs.writeAtomic(target.path, artifactMd);
    yield* fs
      .writeAtomic(sidecarPath, sidecarText)
      .pipe(Effect.tapError(() => fs.remove(target.path).pipe(Effect.ignore)));

    const { subject, body } = authoringCommitMessage({
      kind: input.kind,
      slug: input.slug,
      path: target.path,
      authoringId: session.authoringId,
      model: input.model,
      effort: input.effort,
    });
    const paths = [target.path, sidecarPath];
    const committed = yield* Effect.result(git.commitPaths(input.repoRoot, paths, subject, body));
    if (Result.isFailure(committed)) {
      return yield* Effect.fail(
        new ArtifactCommitFailedError({
          paths,
          cause: committed.failure.message,
          commitMessage: { subject, body },
        }),
      );
    }
    const hash = yield* git.headCommit(input.repoRoot);

    return {
      path: target.path,
      sidecarPath,
      commit: { hash, subject },
      authoringId: session.authoringId,
      sessionFolder: session.folder,
    };
  });
}

/**
 * `artifact new spec|plan --headless`: from a brief, run one recorded authoring
 * session under the read-only review posture rooted at the repository, accept a
 * schema-valid document as its final message, render the artifact with the
 * interactive frontmatter, write the JSON sidecar beside it, seed the extraction
 * cache for a plan, and commit exactly the two paths. A refused first answer
 * (not JSON, or refused by the document decoder) resumes the same session once,
 * after a warning naming the refusal, to ask for the whole document again;
 * provider errors, limits and commit failures are never retried. Every session
 * that ran — committed or failed — then writes one authoring record on
 * `phax/records/v1`, pushed when `records.autoPush` is on.
 *
 * Every refusal (the interactive path's, an existing sidecar, and a refused
 * doctrine) precedes the session and records nothing; a document failure writes
 * nothing to the repository. The use case never reads `phax.json`, stdin or the
 * skill bundle: the caller resolves them.
 */
export function authorArtifact(
  input: AuthorArtifactInput,
): Effect.Effect<AuthorArtifactResult, AuthorArtifactError, FileSystem | Git | GitHub | Backend> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;

    const target = yield* resolveArtifactTarget(input);
    const sidecarPath = sidecarPathFor(target.path);
    if (yield* fs.exists(sidecarPath)) {
      return yield* Effect.fail(
        new ArtifactCreationError({ message: `\`${sidecarPath}\` already exists` }),
      );
    }

    // The doctrine is decided before anything is written or any agent starts.
    const resolved = yield* resolveSessionDoctrine({
      kind: input.kind,
      defaultDoctrine: input.instructions.defaultDoctrine,
      sessionFile: input.doctrinePath,
      at: { kind: "working-tree" },
    });
    // The text sent and the sources recorded come from the one input, so they agree.
    const sentInput: SessionInstructionsInput = {
      contract: input.instructions.contract,
      ...resolved,
    };
    const sent: SentInstructions = {
      text: sessionInstructions(sentInput),
      doctrine: doctrineSourcesOf(sentInput),
    };

    const authoringId = `${formatStamp(input.nowIso)}-${input.slug}`;
    const folder = authoringSessionFolder(input.stateRoot, authoringId);
    // The rendered spec shows each criterion's name, never its id: the session
    // reads the ids from the spec's JSON sidecar, through lint's reader.
    const sourceSpec =
      target.sourceSpec === null
        ? null
        : {
            ...target.sourceSpec,
            criteria: yield* readSpecCriteria({
              specPath: target.sourceSpec.path,
              repoRoot: input.repoRoot,
            }),
          };
    const prompt = buildAuthoringPrompt({
      kind: input.kind,
      instructions: sent.text,
      jsonSchema: answerJsonSchema(`${input.kind}-document`),
      brief: input.brief.text,
      sourceSpec,
      completesSpec: target.completesSpec,
      slug: input.slug,
      architectureProvider: input.kind === "plan" ? input.architectureProvider : null,
      assignmentBounds: input.kind === "plan" ? input.assignmentBounds : null,
      acceptanceProvider: input.kind === "plan" ? input.acceptanceProvider : null,
      gateProfiles: input.kind === "plan" ? input.gateProfiles : null,
    });
    yield* fs.mkdirp(folder);
    yield* fs.writeAtomic(join(folder, AUTHORING_BRIEF_FILENAME), input.brief.text);
    yield* fs.writeAtomic(join(folder, AUTHORING_PROMPT_FILENAME), prompt);

    const binding: SessionBinding = {
      provider: input.resolution.selected.provider,
      model: input.resolution.selected.concreteModel,
      effort: input.resolution.selected.thinking ?? input.effort,
    };
    const observed: ObservedSession = { retry: "none" };
    const outcome = yield* Effect.result(
      runAuthoringSession(input, target, { authoringId, folder, prompt, binding, observed }),
    );

    // The session has ended, committed (Right) or failed (Left): record both,
    // the committed one after the artifact commit it points back to, before a
    // failure is re-raised. `folder` holds brief.md, prompt.md, output.jsonl,
    // retry-prompt.md and retry-output.jsonl when the session was retried, and,
    // when a document was accepted, document.json.
    const record = yield* recordSession(input, {
      authoringId,
      folder,
      artifact: target.path,
      binding,
      observed,
      sent,
      sourceSha: Result.isSuccess(outcome) ? outcome.success.commit.hash : undefined,
    });
    // A written record is shared like publish shares phase records.
    const recordPush: AuthoringRecordPush =
      record.kind === "written"
        ? yield* pushRecordsBranch({
            records: input.records,
            repoRoot: input.repoRoot,
            publishRemote: input.publishRemote,
            recordsClonePath: input.recordsClonePath,
          })
        : { kind: "no-record" };
    if (Result.isFailure(outcome)) {
      // The cause prints first: the record's warnings ride on the error.
      return yield* Effect.fail(
        failWithFollowUps(outcome.failure, [
          recordWarning(record, isSessionFailureCause(outcome.failure)),
          recordPushWarning(recordPush),
        ]),
      );
    }
    return { ...outcome.success, record, recordPush };
  });
}

/** The provider, concrete model and effort the session actually ran with. */
interface SessionBinding {
  readonly provider: ProviderId;
  readonly model: string;
  readonly effort: string;
}

function recordSession(
  input: AuthorArtifactInput,
  session: {
    readonly authoringId: string;
    readonly folder: string;
    readonly artifact: string;
    readonly binding: SessionBinding;
    readonly observed: ObservedSession;
    /** What the session was sent first, and the doctrine sources the record names. */
    readonly sent: SentInstructions;
    /** The artifact commit, or undefined when the session did not commit. */
    readonly sourceSha: string | undefined;
  },
): Effect.Effect<AuthoringRecordStatus, never, FileSystem | Git | GitHub> {
  const { sessionId, retrySessionId, retry } = session.observed;
  return writeAuthoringRecord({
    repoRoot: input.repoRoot,
    recordsClonePath: input.recordsClonePath,
    sessionFolder: session.folder,
    authoringId: session.authoringId,
    artifact: session.artifact,
    artifactKind: input.kind,
    provider: session.binding.provider,
    model: session.binding.model,
    effort: session.binding.effort,
    routing: routingRecordOf(input.resolution),
    doctrine: session.sent.doctrine,
    outcome: session.sourceSha === undefined ? "failed" : "committed",
    retry,
    records: input.records,
    publishRemote: input.publishRemote,
    ...(session.sourceSha !== undefined ? { sourceSha: session.sourceSha } : {}),
    ...(sessionId !== undefined ? { sessionId } : {}),
    ...(retrySessionId !== undefined ? { retrySessionId } : {}),
  }).pipe(
    Effect.catch((e) => Effect.succeed({ kind: "write-failed", message: e.message } as const)),
  );
}

/**
 * The warning a record outcome deserves, or undefined when there is nothing to
 * say (written, or records off). A refused destination names its remedy, as
 * phase records do.
 */
export function recordWarning(
  record: AuthoringRecordStatus,
  followingFailedSession = false,
): string | undefined {
  switch (record.kind) {
    case "written":
      return record.branchNote === null ? undefined : `authoring ${record.branchNote}`;
    case "records-off":
      return undefined;
    case "deferred-destination":
      return "authoring record not written — the dedicated records clone is not configured (run `phax records sync`)";
    case "refused":
      return `authoring record refused${followingFailedSession ? ", following the failed session" : ""}: ${record.message} (remedy: ${record.remedy})`;
    case "write-failed":
      return `failed to write the authoring record (${record.message})`;
  }
}

/**
 * The warning a record push deserves, or undefined unless it failed. A failed
 * push leaves the record pending and names the git push that would share it
 * (there is no `phax records push`).
 */
export function recordPushWarning(push: AuthoringRecordPush): string | undefined {
  if (push.kind !== "failed") return undefined;
  return describeRecordsPushFailure(push, "authoring record");
}
