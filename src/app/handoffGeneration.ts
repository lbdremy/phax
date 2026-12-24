// A headless phase's handoff turn, after its commit. phax copies the phase's
// reconciliation into the worktree and prepares the handoff draft listing its
// deviations; the session is resumed to fill the draft through the `phax
// handoff` commands; phax then judges the draft with the judge `phax handoff
// check` runs, against the run folder's reconciliation, and resumes the same
// session with every finding at most twice. A draft that decodes is recorded
// as phase-handoff.json and its rendering phase-handoff.md, with its gaps in
// phase-handoff-findings.json; one that still does not decode leaves the phase
// with no handoff.
import { absurd, Array as Arr, Effect } from "effect";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { ClaudeSessionId, PhaseId, RunId } from "../domain/branded.js";
import { listsDeviations, prepareDraft } from "../domain/handoff/draft.js";
import {
  type DraftRead,
  gapsOf,
  HANDOFF_DRAFT_FILE,
  type HandoffJudgment,
  judgeHandoff,
  readDraft,
  renderFindingLine,
} from "../domain/handoff/judge.js";
import {
  buildCorrectionPrompt,
  buildHandoffPrompt,
  MAX_HANDOFF_CORRECTIONS,
} from "../domain/handoff/prompt.js";
import { renderHandoffMarkdown } from "../domain/handoff/render.js";
import type { ReconciliationResult } from "../domain/reconciliation/types.js";
import {
  type AgentInvocationError,
  type AgentSessionFailedError,
  type AgentSessionIdMissingError,
  HandoffProtectedPathsError,
  HandoffRefusedError,
  type LegacyRunRefusedError,
  type PhaxContextRefusedError,
  type RateLimitError,
  type RegistryCorruptionError,
  type SecurityEnforcementError,
  type SetupCommandFailedError,
  type UsageLimitError,
} from "../domain/errors.js";
import type { PhaxEvent } from "../domain/events.js";
import { Backend, type AgentRunOptions } from "../ports/backend.js";
import { FileSystem, type FsError } from "../ports/fs.js";
import { Git, type GitError } from "../ports/git.js";
import type { OutputPort } from "../ports/output.js";
import { Shell, type ShellError } from "../ports/shell.js";
import { SystemTelemetry } from "../ports/systemTelemetry.js";
import { encodeHandoffFindingsFile } from "../schemas/handoffFindings.js";
import { currentSchemaUrl, withSchemaUrl } from "../schemas/persisted.js";
import {
  encodePhaseHandoffDraft,
  encodePhaseHandoffFile,
  PhaseHandoffFileSchema,
  type PhaseHandoffDraft,
} from "../schemas/phaseHandoff.js";
import { renderPublishedJsonSchema } from "../schemas/publishedJsonSchema.js";
import { encodePhaseFileReconciliationFile } from "../schemas/reconciliation.js";
import { withInvocationCost } from "./costLedger.js";
import { dispatch } from "./dispatcher.js";
import type { ProtectedList } from "../domain/security/protectedPaths.js";
import {
  type PhaxContextFileRead,
  readPhaxContextFile,
  writePhaxContextFile,
} from "./phaxContext.js";
import { checkProtectedPaths } from "./protectedPathsCheck.js";

/** The reconciliation copy the `phax handoff` commands read, relative to the worktree. */
const RECONCILIATION_COPY = ".phax-context/file-reconciliation.json";

/** The phase-folder files an accepted handoff is recorded as. */
const HANDOFF_DOCUMENT = "phase-handoff.json";
const HANDOFF_RENDERING = "phase-handoff.md";
const HANDOFF_FINDINGS = "phase-handoff-findings.json";

/** The stream of the handoff turn, then of its corrective resume `attempt` (1-based). */
const HANDOFF_STREAM = "handoff-generation.jsonl";
const correctionStream = (attempt: number): string =>
  `handoff-correction-${String(attempt).padStart(2, "0")}.jsonl`;

/** A JSON file as phax writes it: indented, with a trailing newline. */
const jsonText = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** The `phase-handoff` JSON Schema as the handoff prompt states it, rendered as the build
 *  renders the format. */
const handoffSchemaJson = (): string =>
  JSON.stringify(
    renderPublishedJsonSchema({
      schema: PhaseHandoffFileSchema,
      title: "phax phase handoff",
      excess: "error",
    }),
    null,
    2,
  );

/** A `.phax-context` read as the judge takes it: the text only of a regular file. */
function draftReadOf(read: PhaxContextFileRead): DraftRead {
  switch (read.kind) {
    case "absent":
      return { kind: "absent" };
    case "linked":
      return { kind: "linked", target: read.target };
    case "not-a-file":
      return { kind: "not-a-file" };
    case "file":
      return { kind: "text", text: read.text };
    default:
      return absurd(read);
  }
}

export interface GenerateHandoffOptions {
  readonly sessionId: ClaudeSessionId;
  readonly agentOptions: AgentRunOptions;
  readonly phaseFolderPath: string;
  readonly worktreePath: string;
  /** Where the cost ledger's warning goes. */
  readonly output: OutputPort;
  /** Run folder; the dispatcher reads run-status.json from here. */
  readonly runPath: string;
  /** Run short name, for dispatch context and event base. */
  readonly shortName: string;
  /** Current phase id, for dispatch context and event base. */
  readonly phaseId: string;
  /**
   * The phase's reconciliation, as the run folder holds it: computed after the
   * commit, or read back on a resume. Copied into the worktree for the
   * commands, and the one the draft is judged against.
   */
  readonly reconciliation: ReconciliationResult;
  /**
   * The protected list and the phase's last commit (`lastPhaseCommit`: its
   * last step commit, else the phase commit status.json records), or null when
   * the project declares none. Checked right after every turn, before the
   * draft is read or judged.
   */
  readonly protectedPaths: {
    readonly list: ProtectedList;
    readonly lastCommit: string;
  } | null;
}

export function generatePhaseHandoff(
  opts: GenerateHandoffOptions,
): Effect.Effect<
  void,
  | FsError
  | GitError
  | ShellError
  | SetupCommandFailedError
  | AgentInvocationError
  | AgentSessionFailedError
  | AgentSessionIdMissingError
  | RateLimitError
  | UsageLimitError
  | SecurityEnforcementError
  | HandoffRefusedError
  | HandoffProtectedPathsError
  | PhaxContextRefusedError
  | RegistryCorruptionError
  | LegacyRunRefusedError,
  FileSystem | Backend | Git | Shell | SystemTelemetry
> {
  const {
    sessionId,
    agentOptions,
    phaseFolderPath,
    worktreePath,
    runPath,
    shortName,
    phaseId,
    reconciliation,
    protectedPaths,
  } = opts;
  const deviations = reconciliation.deviations;
  const dispatchContext = { runPath, shortName, phaseFolderPath, phaseId };

  // One resume of the phase's session, costed under the handoff role, then
  // the protected-paths check.
  const turn = (prompt: string, stream: string) =>
    Effect.gen(function* () {
      const backend = yield* Backend;
      const outputJsonlPath = join(phaseFolderPath, stream);
      yield* withInvocationCost(
        backend.resumeAgentSession(sessionId, prompt, {
          ...agentOptions,
          cwd: worktreePath,
          outputJsonlPath,
          phaseFolderPath,
        }),
        {
          role: "handoff",
          phase: phaseId,
          runId: shortName as RunId,
          runPath,
          provider: agentOptions.provider,
          streamPath: outputJsonlPath,
          output: opts.output,
        },
      );
      if (protectedPaths === null) return undefined;
      const changes = yield* checkProtectedPaths({
        worktree: worktreePath,
        base: protectedPaths.lastCommit,
        list: protectedPaths.list,
      });
      if (Arr.isReadonlyArrayNonEmpty(changes)) {
        return yield* Effect.fail(
          new HandoffProtectedPathsError({
            message: `Protected paths changed after the commit: ${changes.map((change) => change.path).join(", ")}`,
            changes,
          }),
        );
      }
      return undefined;
    });

  // The draft the turn left, read through the `.phax-context` guard (a link is
  // never followed) and judged against the run folder's reconciliation.
  const judgeDraft: Effect.Effect<HandoffJudgment, FsError | PhaxContextRefusedError, FileSystem> =
    Effect.gen(function* () {
      const read = yield* readPhaxContextFile(worktreePath, HANDOFF_DRAFT_FILE);
      if (read.kind === "linked") {
        yield* Effect.logWarning(
          `[phax] ${phaseId}: ${HANDOFF_DRAFT_FILE} is a symbolic link (→ ${read.target}); not read.`,
        );
      }
      return judgeHandoff(draftReadOf(read), deviations);
    });

  return Effect.gen(function* () {
    // What the commands read: the reconciliation copy and the draft. A draft
    // that reads as one and lists exactly these deviations is kept (a resume
    // into the handoff turn); any other is replaced by a fresh one.
    yield* writePhaxContextFile(
      worktreePath,
      RECONCILIATION_COPY,
      jsonText(
        encodePhaseFileReconciliationFile(
          withSchemaUrl("phase-file-reconciliation", { ...reconciliation, phaseId }),
        ),
      ),
    );
    const existing = yield* readPhaxContextFile(worktreePath, HANDOFF_DRAFT_FILE);
    const kept = existing.kind === "file" ? readDraft(draftReadOf(existing)) : null;
    if (kept?.kind !== "draft" || !listsDeviations(kept.draft.deviations, deviations)) {
      const draft: PhaseHandoffDraft = prepareDraft(deviations);
      yield* writePhaxContextFile(
        worktreePath,
        HANDOFF_DRAFT_FILE,
        jsonText(encodePhaseHandoffDraft(draft)),
      );
    }

    yield* turn(buildHandoffPrompt({ deviations, schema: handoffSchemaJson() }), HANDOFF_STREAM);
    let judgment = yield* judgeDraft;
    for (
      let attempt = 1;
      attempt <= MAX_HANDOFF_CORRECTIONS && judgment.findings.length > 0;
      attempt++
    ) {
      yield* turn(
        buildCorrectionPrompt({ findings: judgment.findings.map(renderFindingLine), attempt }),
        correctionStream(attempt),
      );
      judgment = yield* judgeDraft;
    }

    return yield* recordHandoffJudgment({
      ...dispatchContext,
      judgment,
      refused: `the handoff draft is still refused after ${MAX_HANDOFF_CORRECTIONS} corrective resumes`,
    });
  });
}

interface RecordHandoffOptions {
  readonly phaseFolderPath: string;
  readonly runPath: string;
  readonly shortName: string;
  readonly phaseId: string;
  readonly judgment: HandoffJudgment;
  /** What a refusal's message says was refused, before its findings. */
  readonly refused: string;
}

/**
 * Records a judged handoff in the phase folder, as the handoff turn ends: an
 * undecodable one dispatches HandoffMissing and fails with HandoffRefusedError;
 * an accepted one is written as phase-handoff.json (with the reconciliation's
 * deviations) and its rendering phase-handoff.md, its gaps as
 * phase-handoff-findings.json (removed when none remain), then HandoffValidated
 * is dispatched.
 */
function recordHandoffJudgment(
  opts: RecordHandoffOptions,
): Effect.Effect<
  void,
  | FsError
  | GitError
  | ShellError
  | SetupCommandFailedError
  | HandoffRefusedError
  | RegistryCorruptionError
  | LegacyRunRefusedError,
  FileSystem | Git | Shell | SystemTelemetry
> {
  const { phaseFolderPath, runPath, shortName, phaseId, judgment, refused } = opts;
  const dispatchContext = { runPath, shortName, phaseFolderPath, phaseId };
  const eventBase = () => ({
    eventId: randomUUID(),
    occurredAt: new Date().toISOString(),
    run: shortName as RunId,
    phase: phaseId as PhaseId,
  });
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    if (judgment.kind === "undecodable") {
      const findings = judgment.findings.map(renderFindingLine);
      const event: PhaxEvent = { ...eventBase(), type: "HandoffMissing", findings };
      yield* dispatch(event, dispatchContext);
      return yield* Effect.fail(
        new HandoffRefusedError({
          message: [refused, ...findings.map((finding) => `  ${finding}`)].join("\n"),
          findings,
        }),
      );
    }

    // Accepted: the document (with the reconciliation's deviations) and its
    // rendering, then its gaps, if any.
    const { document } = judgment;
    yield* fs.writeAtomic(
      join(phaseFolderPath, HANDOFF_DOCUMENT),
      jsonText(encodePhaseHandoffFile(document)),
    );
    const { $schema: _schema, ...handoff } = document;
    yield* fs.writeAtomic(join(phaseFolderPath, HANDOFF_RENDERING), renderHandoffMarkdown(handoff));
    const gaps = gapsOf(judgment.findings);
    const findingsPath = join(phaseFolderPath, HANDOFF_FINDINGS);
    const [first, ...rest] = gaps;
    if (first === undefined) {
      if (yield* fs.exists(findingsPath)) yield* fs.remove(findingsPath);
    } else {
      yield* fs.writeAtomic(
        findingsPath,
        jsonText(
          encodeHandoffFindingsFile({
            $schema: currentSchemaUrl("handoff-findings"),
            phaseId,
            findings: [first, ...rest],
          }),
        ),
      );
      yield* Effect.logWarning(
        `[phax] ${phaseId}: handoff accepted with ${gaps.length} gap${gaps.length === 1 ? "" : "s"}: ${gaps.map((gap) => `${gap.path} (${gap.deviation ?? "not a deviation"}): ${gap.message}`).join("; ")}`,
      );
    }
    const event: PhaxEvent = { ...eventBase(), type: "HandoffValidated", gaps: gaps.length };
    yield* dispatch(event, dispatchContext);
    return undefined;
  });
}

/**
 * Judges and records the phase-handoff.json a person wrote by hand in the phase
 * folder, against the run folder's `reconciliation`, exactly as the handoff
 * turn's draft is judged and recorded, with no agent turn: a resume that finds
 * one renders phase-handoff.md from it and writes its gaps. Judging an accepted
 * document again yields the same files.
 */
export function recordWrittenHandoff(opts: {
  readonly phaseFolderPath: string;
  readonly runPath: string;
  readonly shortName: string;
  readonly phaseId: string;
  readonly reconciliation: ReconciliationResult;
}): Effect.Effect<
  void,
  | FsError
  | GitError
  | ShellError
  | SetupCommandFailedError
  | HandoffRefusedError
  | RegistryCorruptionError
  | LegacyRunRefusedError,
  FileSystem | Git | Shell | SystemTelemetry
> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const path = join(opts.phaseFolderPath, HANDOFF_DOCUMENT);
    const read: DraftRead = (yield* fs.exists(path))
      ? { kind: "text", text: yield* fs.readText(path) }
      : { kind: "absent" };
    const judgment = judgeHandoff(read, opts.reconciliation.deviations, path);
    return yield* recordHandoffJudgment({
      ...opts,
      judgment,
      refused: `the handoff \`${path}\`, written by hand, is refused`,
    });
  });
}
