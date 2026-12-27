import { Effect, Result } from "effect";
import { AgentSessionFailedError } from "../domain/errors.js";
import type { SessionFailureFiles } from "../domain/session/failureError.js";
import type { SessionFailure } from "../domain/session/outcome.js";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { RunReviewInfo } from "../domain/runReviewInfo.js";
import type { ResolvedCodeReviewConfig } from "../schemas/phaxConfig.js";
import type { RoutingResolution } from "../domain/routing/types.js";
import { routingRecordOf } from "../schemas/routeRecord.js";
import type { SecurityMode } from "../domain/security/types.js";
import type { ResolvedSecurityConfig } from "../schemas/securityConfig.js";
import { resolveReviewSecurityPolicy } from "../domain/security/resolveReviewPolicy.js";
import { CODE_REVIEW_AGENT_COMMANDS } from "../domain/security/agentCommands.js";
import { answerJson } from "../domain/session/structuredAnswer.js";
import {
  buildCodeReviewPrompt,
  buildCodeReviewPositionalPrompt,
  buildHeadlessCodeReviewPrompt,
  CODE_REVIEW_PROMPT_FILENAME,
  type BuildCodeReviewPromptInput,
  type CodeReviewDoctrine,
} from "../domain/review/codeReviewPrompt.js";
import {
  CODE_REVIEW_JSON_FILENAME,
  codeReviewFileText,
  readCodeReviewAnswer,
  type CodeReview,
  type PersistedCodeReview,
} from "../schemas/codeReview.js";
import { assignCodeReviewIds, numberRunFindings } from "../domain/findings/runFindings.js";
import {
  readAgentBindingFile,
  readCodeReviewSessionFile,
  readComplianceReviewFile,
  readGlobalFileReconciliationFile,
  withSchemaUrl,
} from "../schemas/persisted.js";
import {
  CODE_REVIEW_RETRY_STREAM_FILENAME,
  codeReviewRefusedTwiceMessage,
  codeReviewRetryPrompt,
  codeReviewRetryWarning,
} from "../domain/review/codeReviewRetry.js";
import { Backend, type AgentRunResult } from "../ports/backend.js";
import type { OutputPort } from "../ports/output.js";
import { Git, type GitError } from "../ports/git.js";
import type { GitHub } from "../ports/github.js";
import { withInvocationCost } from "./costLedger.js";
import {
  NO_REVIEW_ENTRY,
  recordReviewEntry,
  type ReviewEntryOutcome,
  type ReviewRecordTarget,
  type ReviewRecordUnresolved,
} from "./reviewEntry.js";
import { sha256Of } from "../domain/doctrine/sources.js";
import { PHAX_REVIEW_SKILL } from "../domain/skills/catalog.js";
import type { CodeReviewDoctrineSource } from "../schemas/doctrineSource.js";
import {
  encodeCodeReviewSessionFile,
  type CodeReviewSession,
} from "../schemas/codeReviewSession.js";
import { answerJsonSchema } from "../schemas/answerSchemas.js";
import {
  keepUnrecordedReview,
  readRunReviews,
  reviewSourceOf,
  runReviewWarnings,
} from "./runReviews.js";
import { toCodeReviewAttentionPoints } from "../domain/review/codeReviewWorklist.js";
import { getSessionAdapter } from "../domain/session/index.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { PHAX_CONTEXT_DIR, writePhaxContextFile } from "./phaxContext.js";
import { SystemTelemetry } from "../ports/systemTelemetry.js";
import type { RunId } from "../domain/branded.js";
import { capCodeReviewAnswer } from "../domain/review/agentTextCaps.js";
import {
  makeStepStartedTelemetryEvent,
  makeStepCompletedTelemetryEvent,
  makeArtifactGeneratedTelemetryEvent,
} from "../domain/telemetry/events.js";

const GLOBAL_RECONCILIATION_FILENAME = "global-file-reconciliation.json";
const COMPLIANCE_REVIEW_JSON_FILENAME = "compliance-review.json";
const CODE_REVIEW_SESSION_FILENAME = "code-review-session.json";
const CODE_REVIEW_STREAM_FILENAME = "code-review.session.jsonl";

export interface PrepareCodeReviewResultReady {
  readonly kind: "ready";
  readonly invocation: {
    readonly executable: string;
    readonly args: readonly string[];
    readonly cwd: string;
  };
  readonly mode: "new" | "resume";
  /** The skill the new prompt follows; null on resume, whose session holds its instructions. */
  readonly skill: CodeReviewSkillFact | null;
}

export interface PrepareCodeReviewResultUnsupported {
  readonly kind: "unsupported";
  readonly message: string;
}

export interface PrepareCodeReviewResultRefused {
  readonly kind: "refused";
  readonly message: string;
}

export type PrepareCodeReviewResult =
  | PrepareCodeReviewResultReady
  | PrepareCodeReviewResultUnsupported
  | PrepareCodeReviewResultRefused;

/** What a run's code-review-session.json holds, as the review paths read it. */
type ExistingCodeReviewSession =
  | { readonly kind: "absent" }
  | { readonly kind: "record"; readonly session: CodeReviewSession }
  | { readonly kind: "newer-release"; readonly message: string };

/**
 * Read a run's code-review-session.json through the bridge. A missing,
 * malformed or otherwise unreadable record answers `absent`; a record stamped
 * by a newer phax answers `newer-release` with the reader's message, naming
 * the file and saying to upgrade phax.
 */
function readExistingCodeReviewSession(
  path: string,
): Effect.Effect<ExistingCodeReviewSession, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const text = yield* Effect.result(fs.readText(path));
    if (Result.isFailure(text)) return { kind: "absent" } as const;
    let json: unknown;
    try {
      json = JSON.parse(text.success);
    } catch {
      return { kind: "absent" } as const;
    }
    const read = readCodeReviewSessionFile(path, json);
    if (Result.isSuccess(read)) return { kind: "record", session: read.success.value } as const;
    return read.failure.reason === "newer-release"
      ? ({ kind: "newer-release", message: read.failure.message } as const)
      : ({ kind: "absent" } as const);
  });
}

export function prepareCodeReviewSession(
  info: RunReviewInfo,
  config: ResolvedCodeReviewConfig,
  opts: {
    readonly newSession: boolean;
    readonly nowIso: string;
    readonly modelOverride?: string;
    readonly effortOverride?: string;
    /** The bundled `phax-review` SKILL.md, read by the caller. */
    readonly bundledReviewSkill: string;
  },
): Effect.Effect<PrepareCodeReviewResult, FsError, FileSystem | Git | SystemTelemetry> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const telemetry = yield* SystemTelemetry;
    const runId = info.runId as RunId;

    yield* telemetry.recordEvent(
      makeStepStartedTelemetryEvent({
        runId,
        operationId: info.shortName,
        step: "code.review.prepare",
      }),
    );

    const worktreePath = info.worktreePath;
    const sessionRecordPath = join(info.runPath, CODE_REVIEW_SESSION_FILENAME);

    // Every path reads the existing record first: a record stamped by a newer
    // phax is refused and left as it is, whatever the flags — this phax would
    // rewrite it without what that release recorded. The plain path resumes a
    // recorded session: it names the provider that ran the session — a
    // headless review's record may name another provider than the final
    // phase's binding — so a recorded session never needs the binding.
    // `--new-session` ignores it. An absent, malformed or otherwise unreadable
    // record is no record: a new session starts and replaces it.
    const recorded = yield* readExistingCodeReviewSession(sessionRecordPath);
    if (recorded.kind === "newer-release") {
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({
          runId,
          operationId: info.shortName,
          step: "code.review.prepare",
          result: "failure",
        }),
      );
      return { kind: "refused", message: recorded.message } satisfies PrepareCodeReviewResult;
    }
    const existingSession =
      !opts.newSession && recorded.kind === "record" ? recorded.session : undefined;

    if (existingSession !== undefined) {
      // Resume branch
      const adapter = getSessionAdapter(existingSession.provider);
      const invocation = adapter.buildPrePromptedInvocation({
        cwd: worktreePath,
        sessionId: existingSession.sessionId,
        initialPrompt: null,
        ...(opts.modelOverride !== undefined ? { model: opts.modelOverride } : {}),
        ...(opts.effortOverride !== undefined ? { effort: opts.effortOverride } : {}),
      });

      if ("unsupported" in invocation) {
        yield* telemetry.recordEvent(
          makeStepCompletedTelemetryEvent({
            runId,
            operationId: info.shortName,
            step: "code.review.prepare",
            result: "failure",
          }),
        );
        return {
          kind: "unsupported",
          message: invocation.unsupported,
        } satisfies PrepareCodeReviewResult;
      }

      const updated: CodeReviewSession = { ...existingSession, updatedAt: opts.nowIso };
      yield* fs.writeAtomic(
        sessionRecordPath,
        JSON.stringify(
          encodeCodeReviewSessionFile(withSchemaUrl("code-review-session", updated)),
          null,
          2,
        ),
      );

      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({
          runId,
          operationId: info.shortName,
          step: "code.review.prepare",
          result: "success",
        }),
      );

      return {
        kind: "ready",
        invocation,
        mode: "resume",
        skill: null,
      } satisfies PrepareCodeReviewResult;
    }

    // New session branch: the final phase's binding says which provider starts it.
    const bindingPath = join(info.runPath, info.finalPhaseId, "agent-binding.json");
    const bindingReadResult = yield* Effect.result(fs.readText(bindingPath));

    if (Result.isFailure(bindingReadResult)) {
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({
          runId,
          operationId: info.shortName,
          step: "code.review.prepare",
          result: "failure",
        }),
      );
      return {
        kind: "refused",
        message: `run \`${info.shortName}\` has no agent binding: ${bindingReadResult.failure.message}`,
      } satisfies PrepareCodeReviewResult;
    }

    let bindingJson: unknown;
    try {
      bindingJson = JSON.parse(bindingReadResult.success);
    } catch {
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({
          runId,
          operationId: info.shortName,
          step: "code.review.prepare",
          result: "failure",
        }),
      );
      return {
        kind: "refused",
        message: `\`agent-binding.json\` of run \`${info.shortName}\` does not parse as JSON`,
      } satisfies PrepareCodeReviewResult;
    }

    const bindingDecodeResult = readAgentBindingFile(bindingPath, bindingJson);
    if (Result.isFailure(bindingDecodeResult)) {
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({
          runId,
          operationId: info.shortName,
          step: "code.review.prepare",
          result: "failure",
        }),
      );
      return {
        kind: "refused",
        message: `\`agent-binding.json\` of run \`${info.shortName}\` does not decode: ${bindingDecodeResult.failure.message}`,
      } satisfies PrepareCodeReviewResult;
    }

    const provider = bindingDecodeResult.success.value.provider;
    const sessionId = randomUUID();

    const worklistRead = yield* loadCodeReviewWorklist(info, opts.bundledReviewSkill);
    if (Result.isFailure(worklistRead)) {
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({
          runId,
          operationId: info.shortName,
          step: "code.review.prepare",
          result: "failure",
        }),
      );
      return { kind: "refused", message: worklistRead.failure } satisfies PrepareCodeReviewResult;
    }
    const worklist = worklistRead.success;
    const promptContent = buildCodeReviewPrompt({ worktreePath, ...worklist });

    const promptFilePath = join(worktreePath, PHAX_CONTEXT_DIR, CODE_REVIEW_PROMPT_FILENAME);
    const positionalPrompt = buildCodeReviewPositionalPrompt(promptFilePath);

    // Resolve the invocation before writing anything: an unsupported provider
    // must not leave a leaked prompt file on disk.
    const adapter = getSessionAdapter(provider);
    const invocation = adapter.buildPrePromptedInvocation({
      cwd: worktreePath,
      sessionId,
      initialPrompt: positionalPrompt,
      model: config.model,
      effort: config.effort,
    });

    if ("unsupported" in invocation) {
      yield* telemetry.recordEvent(
        makeStepCompletedTelemetryEvent({
          runId,
          operationId: info.shortName,
          step: "code.review.prepare",
          result: "failure",
        }),
      );
      return {
        kind: "unsupported",
        message: invocation.unsupported,
      } satisfies PrepareCodeReviewResult;
    }

    // Through the `.phax-context` guard: a `.phax-context` that is not a real
    // directory refuses the review, with nothing written through it.
    const refusal = yield* writePhaxContextFile(
      worktreePath,
      join(PHAX_CONTEXT_DIR, CODE_REVIEW_PROMPT_FILENAME),
      promptContent,
    ).pipe(
      Effect.as(undefined),
      Effect.catchTag("PhaxContextRefusedError", (e) => Effect.succeed(e.message)),
    );
    if (refusal !== undefined) {
      return { kind: "refused", message: refusal } satisfies PrepareCodeReviewResult;
    }

    yield* telemetry.recordEvent(
      makeArtifactGeneratedTelemetryEvent({
        runId,
        operationId: info.shortName,
        artifact: CODE_REVIEW_PROMPT_FILENAME,
        path: promptFilePath,
      }),
    );

    const sessionRecord: CodeReviewSession = {
      shortName: info.shortName,
      runId: info.runId,
      provider,
      sessionId,
      worktreePath,
      createdAt: opts.nowIso,
      updatedAt: opts.nowIso,
    };
    yield* fs.writeAtomic(
      sessionRecordPath,
      JSON.stringify(
        encodeCodeReviewSessionFile(withSchemaUrl("code-review-session", sessionRecord)),
        null,
        2,
      ),
    );

    yield* telemetry.recordEvent(
      makeStepCompletedTelemetryEvent({
        runId,
        operationId: info.shortName,
        step: "code.review.prepare",
        result: "success",
      }),
    );

    return {
      kind: "ready",
      invocation,
      mode: "new",
      skill: worklist.skill,
    } satisfies PrepareCodeReviewResult;
  });
}

/** Where the project's review skill lives, relative to a repository root. */
export const REVIEW_SKILL_PATH = `.claude/skills/${PHAX_REVIEW_SKILL}/SKILL.md`;

/** Which review skill was followed and whether the run touched the project's copy. In memory only. */
export interface CodeReviewSkillFact {
  readonly source: "project" | "bundled";
  /** Abbreviated run base sha, or null when the run records no base. */
  readonly baseShort: string | null;
  readonly changedByRun: boolean;
  /** False when the base's tree or the project's blob could not be read: the bundled skill
   *  stands in, and the operator is told so rather than shown a project without a skill. */
  readonly baseReadable: boolean;
}

/**
 * The review doctrine: the project's skill as a regular blob (100644, 100755)
 * of the run base's tree, else the bundled skill. The worktree's copy is never
 * read — a phase agent can rewrite it. The fact says whether the run changed
 * the path (mode or oid, added or removed) between the base and the final phase's
 * branch, and whether the base could be read at all.
 */
function resolveReviewSkill(
  info: RunReviewInfo,
  bundledReviewSkill: string,
): Effect.Effect<
  {
    doctrine: CodeReviewDoctrine;
    skill: CodeReviewSkillFact;
    doctrineSource: CodeReviewDoctrineSource;
  },
  never,
  Git
> {
  return Effect.gen(function* () {
    const git = yield* Git;
    const base = info.phaseStatuses.toSorted((a, b) => a.phaseIndex - b.phaseIndex)[0]?.base;
    const bundled: CodeReviewDoctrine = { source: "bundled", text: bundledReviewSkill };
    const bundledSource: CodeReviewDoctrineSource = {
      kind: "default",
      name: PHAX_REVIEW_SKILL,
      sha256: sha256Of(bundledReviewSkill),
    };
    if (base === undefined || base === null || base === "") {
      return {
        doctrine: bundled,
        skill: { source: "bundled", baseShort: null, changedByRun: false, baseReadable: true },
        doctrineSource: bundledSource,
      };
    }
    // A failed read is not an absent entry: it says "unreadable", never "no project skill".
    const entryAt = (treeish: string) =>
      git.readTree(info.worktreePath, treeish).pipe(
        Effect.map((entries) => entries.find((e) => e.path === REVIEW_SKILL_PATH) ?? null),
        Effect.result,
      );
    const baseRead = yield* entryAt(base);
    // The run branch stays at the base; the phases' commits are on the final phase's branch.
    const tipRead = yield* entryAt(info.finalPhaseBranch);
    let doctrine = bundled;
    let baseReadable = Result.isSuccess(baseRead);
    const baseEntry = Result.isSuccess(baseRead) ? baseRead.success : null;
    if (
      baseEntry !== null &&
      baseEntry.type === "blob" &&
      (baseEntry.mode === "100644" || baseEntry.mode === "100755")
    ) {
      const bytes = yield* Effect.result(git.readBlob(info.worktreePath, baseEntry.oid));
      if (Result.isSuccess(bytes)) {
        doctrine = { source: "project", text: new TextDecoder().decode(bytes.success) };
      } else {
        baseReadable = false;
      }
    }
    const tipEntry = Result.isSuccess(tipRead) ? tipRead.success : null;
    return {
      doctrine,
      // What the record names is what the session followed: the project's copy
      // at the run base, by the base's full sha, else the bundled skill.
      doctrineSource:
        doctrine.source === "project"
          ? {
              kind: "project",
              path: REVIEW_SKILL_PATH,
              base,
              sha256: sha256Of(doctrine.text),
            }
          : bundledSource,
      skill: {
        source: doctrine.source,
        baseShort: base.slice(0, 7),
        changedByRun:
          baseReadable &&
          Result.isSuccess(tipRead) &&
          (baseEntry?.mode !== tipEntry?.mode || baseEntry?.oid !== tipEntry?.oid),
        baseReadable,
      },
    };
  });
}

/** What both review paths read before they build a prompt. */
export interface CodeReviewWorklist {
  readonly attentionPoints: BuildCodeReviewPromptInput["attentionPoints"];
  readonly compliance?: NonNullable<BuildCodeReviewPromptInput["compliance"]>;
  readonly complianceMissing: boolean;
  readonly doctrine: CodeReviewDoctrine;
  readonly skill: CodeReviewSkillFact;
  /** The doctrine as the review's record names it, with the sha256 of its text. */
  readonly doctrineSource: CodeReviewDoctrineSource;
}

/**
 * The worklist of a run's review: the files the reconciliation flagged, the
 * compliance findings and the doctrine (the project's copy of the review skill
 * on the run's branch, else the bundled one). A missing, unparsable or
 * undecodable reconciliation or compliance file degrades to an empty worklist
 * or missing findings — never a refusal — so a review stays usable on
 * interrupted or older runs. A reconciliation stamped by a newer phax is the
 * one refusal: the failure is the reader's message, naming the file.
 */
export function loadCodeReviewWorklist(
  info: RunReviewInfo,
  bundledReviewSkill: string,
): Effect.Effect<Result.Result<CodeReviewWorklist, string>, FsError, FileSystem | Git> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;

    const reconciliationPath = join(info.runPath, GLOBAL_RECONCILIATION_FILENAME);
    const reconciliationReadResult = yield* Effect.result(fs.readText(reconciliationPath));
    let attentionPoints: BuildCodeReviewPromptInput["attentionPoints"] = [];

    if (Result.isSuccess(reconciliationReadResult)) {
      let reconciliationJson: unknown;
      try {
        reconciliationJson = JSON.parse(reconciliationReadResult.success);
      } catch {
        // Malformed JSON — treat as an empty worklist
        reconciliationJson = undefined;
      }
      if (reconciliationJson !== undefined) {
        const reconciliationRead = readGlobalFileReconciliationFile(
          reconciliationPath,
          reconciliationJson,
        );
        if (Result.isSuccess(reconciliationRead)) {
          attentionPoints = toCodeReviewAttentionPoints(reconciliationRead.success.value);
        } else if (reconciliationRead.failure.reason === "newer-release") {
          return Result.fail(reconciliationRead.failure.message);
        }
      }
    }

    const complianceJsonPath = join(info.runPath, COMPLIANCE_REVIEW_JSON_FILENAME);
    const complianceReadResult = yield* Effect.result(fs.readText(complianceJsonPath));

    let complianceBlock: BuildCodeReviewPromptInput["compliance"];
    let complianceMissing = true;

    if (Result.isSuccess(complianceReadResult)) {
      try {
        const complianceJson = JSON.parse(complianceReadResult.success);
        const complianceDecodeResult = readComplianceReviewFile(complianceJsonPath, complianceJson);
        if (Result.isSuccess(complianceDecodeResult)) {
          // Only the fields every shape carries: the ledgers are not read here.
          const { review } = complianceDecodeResult.success;
          complianceBlock = {
            attentionPoints: review.attentionPoints,
            pointers: review.pointers,
            deviationFindings: review.perPhase.flatMap((pv) =>
              pv.findings.map((f) => ({
                phaseId: pv.phaseId,
                dimension: f.dimension,
                severity: f.severity,
                message: f.message,
              })),
            ),
          };
          complianceMissing = false;
        }
      } catch {
        // Malformed JSON — treat as missing
      }
    }

    const { doctrine, skill, doctrineSource } = yield* resolveReviewSkill(info, bundledReviewSkill);

    return Result.succeed({
      attentionPoints,
      ...(complianceBlock !== undefined ? { compliance: complianceBlock } : {}),
      complianceMissing,
      doctrine,
      skill,
      doctrineSource,
    });
  });
}

/** A headless session's final answer, decoded: the review, or why phax refuses it. */
function decodeReviewAnswer(result: AgentRunResult): Result.Result<CodeReview, string> {
  const parsed = answerJson(result);
  if (Result.isFailure(parsed)) return Result.fail(parsed.failure);
  const decoded = readCodeReviewAnswer(parsed.success);
  return Result.isFailure(decoded) ? decoded : capCodeReviewAnswer(decoded.success);
}

export type HeadlessCodeReviewResult =
  | {
      readonly kind: "accepted";
      /** The review as written: every finding has the id phax gave it. */
      readonly review: PersistedCodeReview;
      readonly reviewPath: string;
      /** The review session record written beside the review (code-review-session.json). */
      readonly sessionPath: string;
      readonly session: CodeReviewSession;
      readonly skill: CodeReviewSkillFact;
      /** The doctrine the review followed, as its record names it. */
      readonly doctrine: readonly CodeReviewDoctrineSource[];
    }
  | {
      readonly kind: "failed";
      readonly reason: string;
      /** In memory only, never persisted: the failed session, when the agent's session failed. */
      readonly sessionFailure?: SessionFailure | null;
      /** In memory only: the agent-error.log and transcript the failed session left. */
      readonly sessionFailureFiles?: SessionFailureFiles | null;
    };

/**
 * Review a run's change in one headless, read-only session, and keep its
 * answer (the session's final message). An accepted answer becomes
 * `code-review.json` and the run's review session (`code-review-session.json`),
 * replaced together or left as they were; a refused answer, an empty one, a
 * failed session and a session that changed the worktree write neither, and
 * say why. A session that changed the worktree has those paths put back.
 * phax gives each finding of the file its id, `F<n>` in answer order from
 * `findingsAfter + 1`; the session never writes one.
 */
export function reviewCodeHeadless(
  info: RunReviewInfo,
  config: ResolvedCodeReviewConfig,
  resolution: RoutingResolution,
  security: { mode: SecurityMode; config: ResolvedSecurityConfig },
  opts: {
    readonly bundledReviewSkill: string;
    readonly nowIso: string;
    /** Where the refusal of a first answer is printed before the session is resumed. */
    readonly output: OutputPort;
    /** The highest F number the run has given: this review's first id is the next one. */
    readonly findingsAfter: number;
  },
): Effect.Effect<
  HeadlessCodeReviewResult,
  FsError | GitError,
  Backend | FileSystem | Git | SystemTelemetry
> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const git = yield* Git;
    const backend = yield* Backend;
    const telemetry = yield* SystemTelemetry;
    const runId = info.runId as RunId;

    yield* telemetry.recordEvent(
      makeStepStartedTelemetryEvent({
        runId,
        operationId: info.shortName,
        step: "code.review.headless",
      }),
    );

    // A session record stamped by a newer phax is refused before any session
    // runs, and neither file is written: this phax would replace it without
    // what that release recorded.
    const sessionPath = join(info.runPath, CODE_REVIEW_SESSION_FILENAME);
    const recorded = yield* readExistingCodeReviewSession(sessionPath);
    if (recorded.kind === "newer-release") {
      return { kind: "failed", reason: recorded.message } satisfies HeadlessCodeReviewResult;
    }

    const worklistRead = yield* loadCodeReviewWorklist(info, opts.bundledReviewSkill);
    if (Result.isFailure(worklistRead)) {
      return { kind: "failed", reason: worklistRead.failure } satisfies HeadlessCodeReviewResult;
    }
    const worklist = worklistRead.success;
    const firstPhase = info.phaseStatuses.toSorted((a, b) => a.phaseIndex - b.phaseIndex)[0];

    const prompt = buildHeadlessCodeReviewPrompt({
      worktreePath: info.worktreePath,
      ...worklist,
      baseRef: firstPhase?.base ?? null,
      runBranch: info.branch,
      gitCommands: CODE_REVIEW_AGENT_COMMANDS,
    });

    const policy = resolveReviewSecurityPolicy({
      mode: security.mode,
      worktreePath: info.worktreePath,
      config: security.config,
    });

    const provider = resolution.selected.provider;
    const outputJsonlPath = join(info.runPath, CODE_REVIEW_STREAM_FILENAME);

    const sessionOptions = {
      provider,
      model: resolution.selected.concreteModel,
      effort: resolution.selected.thinking ?? config.effort,
      cwd: info.worktreePath,
      security: { ...policy, agentCommands: [...CODE_REVIEW_AGENT_COMMANDS] },
      agentCommands: CODE_REVIEW_AGENT_COMMANDS,
      // The review answers and never writes: its reading tools and the
      // read-only git above, whatever the policy allows.
      readOnly: true,
      answerSchema: { call: "code-review", schema: answerJsonSchema("code-review-answer") },
    } as const;
    const costOf = (streamPath: string) =>
      ({
        role: "code-review",
        phase: null,
        runId,
        runPath: info.runPath,
        provider,
        streamPath,
        output: opts.output,
      }) as const;

    const fail = (reason: string) =>
      ({ kind: "failed", reason }) satisfies HeadlessCodeReviewResult;

    /**
     * One session (the first, or the corrective resume) around a worktree
     * snapshot. A provider that ignores read-only could still have written:
     * whatever the session changed is put back, and the review is refused. A
     * failed session is reported with its failure and files, never as a
     * refusal. Otherwise the session's result is returned.
     */
    const guarded = <E extends Error, R>(
      session: Effect.Effect<AgentRunResult, E, R>,
    ): Effect.Effect<HeadlessCodeReviewResult | AgentRunResult, FsError | GitError, R> =>
      Effect.gen(function* () {
        const before = yield* git.snapshotWorktree(info.worktreePath);
        const agentResult = yield* Effect.result(session);
        const after = yield* git.snapshotWorktree(info.worktreePath);
        if (after !== before) {
          const changed = yield* git.changedPathsBetween(info.worktreePath, before, after);
          const paths = changed.map((c) => c.path).toSorted();
          if (paths.length > 0) {
            yield* git.restorePaths(info.worktreePath, before, paths);
            return fail(`the session changed the worktree (put back): ${paths.join(", ")}`);
          }
        }
        if (Result.isFailure(agentResult)) {
          const sessionError =
            agentResult.failure instanceof AgentSessionFailedError ? agentResult.failure : null;
          return {
            ...fail(`the session failed: ${agentResult.failure.message}`),
            sessionFailure: sessionError?.failure ?? null,
            sessionFailureFiles:
              sessionError === null
                ? null
                : {
                    agentErrorLog: sessionError.agentErrorLog,
                    transcript: sessionError.transcript,
                  },
          } satisfies HeadlessCodeReviewResult;
        }
        return agentResult.success;
      });

    const firstRun = yield* guarded(
      withInvocationCost(backend.runAgent(prompt, { ...sessionOptions, outputJsonlPath }), {
        ...costOf(outputJsonlPath),
      }),
    );
    if ("kind" in firstRun) return firstRun;

    let ran = firstRun;
    let answer = decodeReviewAnswer(firstRun);
    if (Result.isFailure(answer)) {
      const firstRefusal = answer.failure;
      opts.output.warn(codeReviewRetryWarning(firstRefusal));
      const retryPath = join(info.runPath, CODE_REVIEW_RETRY_STREAM_FILENAME);
      const retryRun = yield* guarded(
        withInvocationCost(
          backend.resumeAgentSession(firstRun.sessionId, codeReviewRetryPrompt(firstRefusal), {
            ...sessionOptions,
            outputJsonlPath: retryPath,
          }),
          costOf(retryPath),
        ),
      );
      if ("kind" in retryRun) return retryRun;
      ran = retryRun;
      answer = decodeReviewAnswer(retryRun);
      if (Result.isFailure(answer)) {
        return fail(codeReviewRefusedTwiceMessage(firstRefusal, answer.failure));
      }
    }

    const review = assignCodeReviewIds(answer.success, opts.findingsAfter);
    const reviewPath = join(info.runPath, CODE_REVIEW_JSON_FILENAME);
    const session: CodeReviewSession = {
      shortName: info.shortName,
      runId: info.runId,
      provider,
      sessionId: ran.sessionId,
      worktreePath: info.worktreePath,
      createdAt: opts.nowIso,
      updatedAt: opts.nowIso,
    };

    // The pair is replaced together or left as it was: a failed second write
    // puts the first file back.
    const previousReview = (yield* fs.exists(reviewPath))
      ? yield* fs.readText(reviewPath)
      : undefined;
    yield* fs.writeAtomic(reviewPath, codeReviewFileText(review));
    const sessionWrite = yield* Effect.result(
      fs.writeAtomic(
        sessionPath,
        JSON.stringify(
          encodeCodeReviewSessionFile(withSchemaUrl("code-review-session", session)),
          null,
          2,
        ),
      ),
    );
    if (Result.isFailure(sessionWrite)) {
      yield* previousReview === undefined
        ? fs.remove(reviewPath)
        : fs.writeAtomic(reviewPath, previousReview);
      return fail(`the review could not be kept: ${sessionWrite.failure.message}`);
    }

    yield* telemetry.recordEvent(
      makeArtifactGeneratedTelemetryEvent({
        runId,
        operationId: info.shortName,
        artifact: CODE_REVIEW_JSON_FILENAME,
        path: reviewPath,
      }),
    );

    return {
      kind: "accepted",
      review,
      reviewPath,
      sessionPath,
      session,
      skill: worklist.skill,
      doctrine: [worklist.doctrineSource],
    } satisfies HeadlessCodeReviewResult;
  }).pipe(
    Effect.tap((result) =>
      Effect.flatMap(SystemTelemetry, (telemetry) =>
        telemetry.recordEvent(
          makeStepCompletedTelemetryEvent({
            runId: info.runId as RunId,
            operationId: info.shortName,
            step: "code.review.headless",
            result: result.kind === "accepted" ? "success" : "failure",
          }),
        ),
      ),
    ),
    Effect.tapError(() =>
      Effect.flatMap(SystemTelemetry, (telemetry) =>
        telemetry.recordEvent(
          makeStepCompletedTelemetryEvent({
            runId: info.runId as RunId,
            operationId: info.shortName,
            step: "code.review.headless",
            result: "failure",
          }),
        ),
      ),
    ),
  );
}

export type CodeReviewRecordOutcome = {
  readonly review: HeadlessCodeReviewResult;
} & ReviewEntryOutcome;

/**
 * Run the headless code review, then keep the code-review.json it wrote as a
 * `code-review` entry on the records branch of the run's own project. Neither
 * the session, the answer nor the records fail the caller: each is reported in
 * the outcome. Never touches a pull request.
 */
export function reviewCodeAndRecord(
  info: RunReviewInfo,
  config: ResolvedCodeReviewConfig,
  resolution: RoutingResolution,
  security: { mode: SecurityMode; config: ResolvedSecurityConfig },
  target: ReviewRecordTarget | ReviewRecordUnresolved,
  opts: {
    readonly bundledReviewSkill: string;
    readonly nowIso: string;
    readonly output: OutputPort;
  },
): Effect.Effect<
  CodeReviewRecordOutcome,
  never,
  Backend | FileSystem | SystemTelemetry | Git | GitHub
> {
  return Effect.gen(function* () {
    const earlier = yield* readRunReviews({
      runId: info.runId,
      runFolder: info.runPath,
      source: reviewSourceOf(target),
    });
    for (const line of runReviewWarnings(earlier)) opts.output.warn(line);
    // A review whose record write failed is kept under its own name before the
    // new review can replace it, so its findings stay listed (§5.6).
    const notKept = yield* keepUnrecordedReview({
      runFolder: info.runPath,
      review: "code-review",
      read: earlier,
    });
    if (notKept !== undefined) opts.output.warn(notKept);
    const findingsAfter = numberRunFindings(earlier.reviews.map((r) => r.review)).highest.F;
    const review = yield* reviewCodeHeadless(info, config, resolution, security, {
      ...opts,
      findingsAfter,
    }).pipe(
      Effect.catch((error) =>
        Effect.succeed({
          kind: "failed",
          reason: `the review could not be kept: ${error.message}`,
        } satisfies HeadlessCodeReviewResult),
      ),
    );
    if (review.kind !== "accepted") return { review, ...NO_REVIEW_ENTRY };
    const entry = yield* recordReviewEntry({
      target,
      runId: info.runId,
      runPath: info.runPath,
      review: "code-review",
      routing: routingRecordOf(resolution),
      doctrine: review.doctrine,
    });
    return { review, ...entry };
  });
}
