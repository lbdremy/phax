// `phax records explain <sha>` as the runner reads it: a commit explained from its record. The
// answer is the record's facts by kind (a phase, a headless authoring session, a decide session,
// a run-level review entry, or records not configured) with the text of each artifact a flag asks
// for, `null` when the record does not carry it; the text is rendered from those facts alone. Each
// answer ends with the steps that follow, `next`.
// A commit that is not found, that no phax phase produced, or whose record is not found is a
// declared error, exit 1, with today's sentence.
import { Data, Effect, Layer, absurd } from "effect";
import * as Schema from "effect/Schema";
import {
  briefArtifactsInOrder,
  explainRecord,
  gateArtifactsInOrder,
  type ExplainedAuthoringRecord,
  type ExplainedDecisionRecord,
  type ExplainedGateAttempt,
  type ExplainedRecord,
  type ExplainedRevisionRecord,
} from "../../app/recordsExplain.js";
import { recordsClonePath } from "../../app/recordsSync.js";
import { displayStepCommand } from "../../domain/gate/stepCommand.js";
import { recordsDisabledSteps, recordsExplainedSteps } from "../../domain/nextSteps/recordSteps.js";
import { stepList } from "../../domain/nextSteps/render.js";
import { makeNodeGitLayer } from "../../infra/git.js";
import { NodeShellLayer } from "../../infra/shell.js";
import {
  RecordAcceptanceRoleSchema,
  RecordStopSchema,
  TokenUsageSchema,
} from "../../schemas/runRecord.js";
import { AuthoringRecordOutcomeSchema } from "../../schemas/authoringRecord.js";
import { DecisionRecordOutcomeSchema } from "../../schemas/decisionRecord.js";
import { ReviewRecordKindSchema } from "../../schemas/reviewRecord.js";
import {
  RevisionFailureSchema,
  RevisionRecordOutcomeSchema,
} from "../../schemas/revisionRecord.js";
import { ProviderIdSchema } from "../../schemas/providerId.js";
import { NextStep } from "../../schemas/nextStep.js";
import { noSteps, reject, withSteps } from "../commandLibrary/contract/index.js";
import { configErrorSteps } from "../commands/reportConfigError.js";
import {
  configured,
  exposeMessage,
  MessageFields,
  usableHomeOf,
  defineHomeCommand,
  problemText,
} from "./shared.js";

const DISABLED_TEXT = "Records are not configured for this project.";

/** The commit is none of this repository's. */
class CommitNotFoundError extends Data.TaggedError("CommitNotFoundError")<{
  readonly message: string;
}> {}

/** The commit carries no trailer a phax session leaves. */
class NotPhaxCommitError extends Data.TaggedError("NotPhaxCommitError")<{
  readonly message: string;
}> {}

/** The commit names a record that is not on the records branch. */
class RecordNotFoundError extends Data.TaggedError("RecordNotFoundError")<{
  readonly message: string;
}> {}

const Shape = Schema.Literals(["full", "skeleton"]);
const Text = Schema.NullOr(Schema.String);
const NamedText = Schema.Struct({ name: Schema.String, text: Schema.String });

/** The artifacts a flag asked for, by flag, as text. A flag not given has no key. */
const optional = <S extends Schema.Top>(schema: S) => Schema.optionalKey(schema);

const PhaseRequested = Schema.Struct({
  prompt: optional(Text),
  diff: optional(Text),
  transcript: optional(Text),
  gates: optional(Schema.Array(NamedText)),
  briefs: optional(Schema.Array(NamedText)),
});

/** An authoring or decision record carries no gate logs and no provider briefs: asked for, the
 *  answer is `null`. */
const SessionRequested = Schema.Struct({
  prompt: optional(Text),
  diff: optional(Text),
  transcript: optional(Text),
  gates: optional(Schema.Null),
  briefs: optional(Schema.Null),
});

const DiffStat = Schema.Struct({
  files: Schema.Number,
  insertions: Schema.Number,
  deletions: Schema.Number,
});

const AcceptanceStep = Schema.Struct({ command: Schema.String, result: Schema.String });

/** A recorded time: measured, unknown (written before times were), or not run (a skipped step). */
const GateTime = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("measured"),
    startedAt: Schema.String,
    durationMs: Schema.Number,
  }),
  Schema.Struct({ kind: Schema.Literal("unknown") }),
  Schema.Struct({ kind: Schema.Literal("not-run") }),
]);

/**
 * A step's command as the record holds it: a command string, or a pipe with
 * its exit rule. The text view prints a pipe as `<producer> | <consumer>`.
 */
const StepCommand = Schema.Union([
  Schema.String,
  Schema.Struct({
    pipe: Schema.Tuple([Schema.String, Schema.String]),
    exit: Schema.Literals(["last", "first-failure"]),
  }),
]);

/** One gate attempt, read from its own step record, or `absent` / `unreadable` when it cannot be. */
const GateAttempt = Schema.Union([
  Schema.Struct({
    attempt: Schema.Number,
    stepRecord: Schema.Literal("read"),
    time: GateTime,
    /**
     * The before-gate steps that ran, in run order: each one's id, its command
     * as the record holds it (one step command or a list of them) and its outcome.
     */
    beforeGate: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        command: Schema.Union([StepCommand, Schema.Array(StepCommand)]),
        outcome: Schema.String,
      }),
    ),
    steps: Schema.Array(
      Schema.Struct({
        command: StepCommand,
        surface: Schema.String,
        result: Schema.String,
        time: GateTime,
      }),
    ),
    protectedPaths: Schema.NullOr(
      Schema.Struct({ result: Schema.Literals(["pass", "fail"]), time: GateTime }),
    ),
  }),
  Schema.Struct({
    attempt: Schema.Number,
    stepRecord: Schema.Literals(["absent", "unreadable"]),
  }),
]);

const PhaseExplained = Schema.Struct({
  kind: Schema.Literal("phase"),
  runId: Schema.String,
  phaseId: Schema.String,
  provider: ProviderIdSchema,
  model: Schema.String,
  effort: Schema.String,
  /** The gate profile that gated the phase's run, null for a record that did not record it. */
  gateProfile: Schema.NullOr(Schema.String),
  /**
   * The finish the phase's run applied (its id, null for a run without
   * `--finish`), null for a record that did not record it.
   */
  finish: Schema.NullOr(Schema.Struct({ id: Schema.NullOr(Schema.String) })),
  /**
   * Whether the commit explained is the phase's own, a held phase's review
   * commit, or a protected writer's step commit after the phase commit.
   */
  addressedBy: Schema.Literals(["phase-commit", "review-commit", "step-commit"]),
  /** The before-gate step whose step commit was explained; null for any other commit. */
  beforeGateStep: Schema.NullOr(Schema.String),
  stop: RecordStopSchema,
  shape: Shape,
  /** The size of the transcript the record carries, 0 when it carries none. */
  transcriptBytes: Schema.Number,
  usage: TokenUsageSchema,
  outcome: Schema.Literals(["committed", "failed", "abandoned", "interrupted"]),
  checksAttemptCount: Schema.Number,
  verifiedSurfaces: Schema.Array(Schema.String),
  acceptance: RecordAcceptanceRoleSchema,
  acceptanceStep: Schema.NullOr(AcceptanceStep),
  /** Every gate attempt the record holds a log for, in attempt order, with its step times. */
  gateAttempts: Schema.Array(GateAttempt),
  sourceSha: Text,
  sourceReachable: Schema.Boolean,
  promptBytes: Schema.NullOr(Schema.Number),
  diffStat: Schema.NullOr(DiffStat),
  /**
   * The record's handoff: structured with its counts, a declared stop's
   * interactive one, an earlier release's legacy Markdown, a phase-handoff.json
   * that does not read, or null for none.
   */
  handoff: Schema.NullOr(
    Schema.Union([
      Schema.Struct({
        kind: Schema.Literal("structured"),
        deviations: Schema.Number,
        justifications: Schema.Number,
        gaps: Schema.Number,
      }),
      Schema.Struct({ kind: Schema.Literal("interactive") }),
      Schema.Struct({ kind: Schema.Literal("legacy") }),
      Schema.Struct({ kind: Schema.Literal("unreadable") }),
    ]),
  ),
  /**
   * Where the record's run came from, read from the files the record carries:
   * a `phax do` task (its title, file count, input and requester) when it
   * carries do-task.json and do-request.json that both read, a plan's run when
   * it carries neither, unreadable otherwise.
   */
  origin: Schema.Union([
    Schema.Struct({
      kind: Schema.Literal("do"),
      title: Schema.String,
      files: Schema.Number,
      input: Schema.Literals(["task-file", "task-stdin", "arguments", "fixes"]),
      requester: Schema.Union([
        Schema.Struct({
          kind: Schema.Literal("operator"),
          name: Schema.String,
          email: Schema.String,
        }),
        Schema.Struct({ kind: Schema.Literal("machine"), grant: Schema.String }),
      ]),
    }),
    Schema.Struct({ kind: Schema.Literal("plan") }),
    Schema.Struct({ kind: Schema.Literal("unreadable") }),
  ]),
  /** How many brief records the record carries. */
  briefCount: Schema.Number,
  requested: PhaseRequested,
  next: Schema.Array(NextStep),
});

/** One doctrine source a record names: where the text came from and its sha256. */
const Doctrine = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("default"), name: Schema.String, sha256: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("project"), path: Schema.String, sha256: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("file"), path: Schema.String, sha256: Schema.String }),
]);

const AuthoringExplained = Schema.Struct({
  kind: Schema.Literal("authoring"),
  authoringId: Schema.String,
  provider: ProviderIdSchema,
  model: Schema.String,
  effort: Schema.String,
  artifact: Schema.String,
  artifactKind: Schema.Literals(["spec", "plan"]),
  shape: Shape,
  transcriptBytes: Schema.Number,
  usage: TokenUsageSchema,
  outcome: AuthoringRecordOutcomeSchema,
  sourceSha: Text,
  sourceReachable: Schema.Boolean,
  /** The doctrine the session followed, null when the record is older than the field. */
  doctrine: Schema.NullOr(Schema.Array(Doctrine)),
  briefBytes: Schema.NullOr(Schema.Number),
  promptBytes: Schema.NullOr(Schema.Number),
  documentPresent: Schema.Boolean,
  requested: SessionRequested,
  next: Schema.Array(NextStep),
});

const DecisionExplained = Schema.Struct({
  kind: Schema.Literal("decision"),
  decisionId: Schema.String,
  provider: ProviderIdSchema,
  model: Schema.String,
  effort: Schema.String,
  artifact: Schema.String,
  artifactKind: Schema.Literals(["spec", "plan"]),
  mode: Schema.Literals(["interactive", "verdicts"]),
  session: Schema.Literals(["new", "resumed-authoring"]),
  shape: Shape,
  transcriptBytes: Schema.Number,
  usage: TokenUsageSchema,
  outcome: DecisionRecordOutcomeSchema,
  /** The decide commit, null when none landed. */
  commit: Text,
  sourceSha: Schema.String,
  sourceReachable: Schema.Boolean,
  questions: Schema.Array(Schema.String),
  arbitrated: Schema.Number,
  departed: Schema.Number,
  doctrine: Schema.Array(Doctrine),
  /** Which of the record's three documents it carries. */
  carries: Schema.Struct({
    prompt: Schema.Boolean,
    document: Schema.Boolean,
    diff: Schema.Boolean,
  }),
  /** The record's file names. */
  files: Schema.Array(Schema.String),
  requested: SessionRequested,
  next: Schema.Array(NextStep),
});

const RevisionExplained = Schema.Struct({
  kind: Schema.Literal("revision"),
  revisionId: Schema.String,
  provider: ProviderIdSchema,
  model: Schema.String,
  effort: Schema.String,
  artifact: Schema.String,
  artifactKind: Schema.Literals(["spec", "plan"]),
  session: Schema.Literals(["new", "resumed-authoring"]),
  requester: Schema.Union([
    Schema.Struct({ kind: Schema.Literal("operator"), name: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("machine"), grant: Schema.String }),
  ]),
  /** The ids of the open questions the revision appended. */
  newQuestions: Schema.Array(Schema.String),
  shape: Shape,
  transcriptBytes: Schema.Number,
  usage: TokenUsageSchema,
  outcome: RevisionRecordOutcomeSchema,
  /** The revise commit, null when none landed. */
  commit: Text,
  /** Why a failed revision failed, null otherwise. */
  failure: Schema.NullOr(RevisionFailureSchema),
  sourceSha: Schema.String,
  sourceReachable: Schema.Boolean,
  /** The doctrine the writer followed, null when the record is older than the field. */
  doctrine: Schema.NullOr(Schema.Array(Doctrine)),
  /** Which of the record's three documents it carries. */
  carries: Schema.Struct({
    prompt: Schema.Boolean,
    document: Schema.Boolean,
    diff: Schema.Boolean,
  }),
  /** The record's file names. */
  files: Schema.Array(Schema.String),
  requested: SessionRequested,
  next: Schema.Array(NextStep),
});

/** The answer of `phax records explain`. */
const ExplainOutput = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("records-disabled"), next: Schema.Array(NextStep) }),
  Schema.Struct({
    kind: Schema.Literal("review-entry"),
    resolvedSha: Schema.String,
    runId: Schema.String,
    review: ReviewRecordKindSchema,
    /** Where the review's file sits in that commit's tree. */
    path: Schema.String,
    next: Schema.Array(NextStep),
  }),
  PhaseExplained,
  AuthoringExplained,
  DecisionExplained,
  RevisionExplained,
]);

const ExplainArgs = Schema.Tuple([
  Schema.String.annotate({
    identifier: "sha",
    description:
      "Explain this commit of the source repository, a phase commit or an artifact commit",
  }),
]);

const ExplainFlags = Schema.Struct({
  prompt: optional(Schema.Boolean.annotate({ description: "Print the full prompt" })),
  diff: optional(Schema.Boolean.annotate({ description: "Print the full diff" })),
  transcript: optional(Schema.Boolean.annotate({ description: "Print the full transcript" })),
  gates: optional(
    Schema.Boolean.annotate({
      description: "Print the gate check logs, each followed by its gate request",
    }),
  ),
  briefs: optional(
    Schema.Boolean.annotate({
      description: "Print the phase's brief records from its brief-NN.json files, in number order",
    }),
  ),
});

/** The states `records explain` ends in, each with the function that builds its steps. */
const recordsExplainAnswers = withSteps([
  ["records-disabled", recordsDisabledSteps],
  ["explained", recordsExplainedSteps],
]);

type Explained = typeof ExplainOutput.Type;
/** The facts of a record, before the steps that follow them. */
type Facts<A> = Omit<A, "next">;
type PhaseFacts = typeof PhaseExplained.Type;
type GateAttemptFacts = typeof GateAttempt.Type;
type GateTimeFacts = typeof GateTime.Type;
type DoctrineFacts = typeof Doctrine.Type;
type AuthoringFacts = typeof AuthoringExplained.Type;
type DecisionFacts = typeof DecisionExplained.Type;
type RevisionFacts = typeof RevisionExplained.Type;
type Flags = typeof ExplainFlags.Type;

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const textOf = (bytes: Uint8Array | undefined): string | null =>
  bytes === undefined ? null : decode(bytes);
const named = (
  entries: ReadonlyArray<readonly [string, Uint8Array]>,
): ReadonlyArray<{ readonly name: string; readonly text: string }> =>
  entries.map(([name, bytes]) => ({ name, text: decode(bytes) }));

/** The text of the prompt, diff and transcript a flag asked for, from the record's artifacts. */
function requestedDocuments(
  artifacts: ReadonlyMap<string, Uint8Array>,
  diffName: string,
  flags: Flags,
) {
  return {
    ...(flags.prompt === true ? { prompt: textOf(artifacts.get("prompt.md")) } : {}),
    ...(flags.diff === true ? { diff: textOf(artifacts.get(diffName)) } : {}),
    ...(flags.transcript === true ? { transcript: textOf(artifacts.get("output.jsonl")) } : {}),
  };
}

/** An attempt's facts, without the protected-path change list (it stays in the record's file). */
function gateAttemptFacts(attempt: ExplainedGateAttempt): GateAttemptFacts {
  if (attempt.stepRecord !== "read") {
    return { attempt: attempt.attempt, stepRecord: attempt.stepRecord };
  }
  const { attribution } = attempt;
  return {
    attempt: attempt.attempt,
    stepRecord: "read",
    time: attribution.time,
    beforeGate: attribution.beforeGate.map((entry) => ({
      id: entry.id,
      command: entry.command,
      outcome: entry.outcome,
    })),
    steps: attribution.steps.map((step) => ({
      command: step.command,
      surface: step.surface,
      result: step.result,
      time: step.time,
    })),
    protectedPaths:
      attribution.protectedPaths === null
        ? null
        : { result: attribution.protectedPaths.result, time: attribution.protectedPaths.time },
  };
}

function phaseFacts(record: ExplainedRecord, flags: Flags): Facts<PhaseFacts> {
  const { manifest, artifacts } = record;
  const briefs = briefArtifactsInOrder(artifacts);
  return {
    kind: "phase",
    runId: record.runId,
    phaseId: record.phaseId,
    provider: manifest.provider,
    model: manifest.model,
    effort: manifest.effort,
    gateProfile: manifest.gateProfile,
    finish: manifest.finish,
    addressedBy: record.addressedBy,
    beforeGateStep: record.beforeGateStep,
    stop: manifest.stop,
    shape: manifest.shape,
    transcriptBytes: artifacts.get("output.jsonl")?.length ?? 0,
    usage: manifest.usage,
    outcome: manifest.outcome,
    checksAttemptCount: record.checksAttemptCount,
    verifiedSurfaces: manifest.verifiedSurfaces,
    acceptance: manifest.acceptance,
    acceptanceStep: record.acceptanceStep,
    gateAttempts: record.gateAttempts.map(gateAttemptFacts),
    sourceSha: manifest.sourceSha ?? null,
    sourceReachable: record.sourceCommitReachable === true,
    promptBytes: record.promptByteLength ?? null,
    diffStat:
      record.diffStat === undefined
        ? null
        : {
            files: record.diffStat.files,
            insertions: record.diffStat.insertions,
            deletions: record.diffStat.deletions,
          },
    handoff: record.handoff,
    origin: record.origin,
    briefCount: briefs.length,
    requested: {
      ...requestedDocuments(artifacts, "diff.patch", flags),
      ...(flags.gates === true ? { gates: named(gateArtifactsInOrder(artifacts)) } : {}),
      ...(flags.briefs === true ? { briefs: named(briefs) } : {}),
    },
  };
}

/** A record's doctrine sources, field by field. */
const doctrineFacts = (sources: readonly DoctrineFacts[]): readonly DoctrineFacts[] =>
  sources.map((source) =>
    source.kind === "default"
      ? { kind: source.kind, name: source.name, sha256: source.sha256 }
      : { kind: source.kind, path: source.path, sha256: source.sha256 },
  );

function authoringFacts(record: ExplainedAuthoringRecord, flags: Flags): Facts<AuthoringFacts> {
  const { manifest, artifacts } = record;
  return {
    kind: "authoring",
    authoringId: record.authoringId,
    provider: manifest.provider,
    model: manifest.model,
    effort: manifest.effort,
    artifact: manifest.artifact,
    artifactKind: manifest.artifactKind,
    shape: manifest.shape,
    transcriptBytes: artifacts.get("output.jsonl")?.length ?? 0,
    usage: manifest.usage,
    outcome: manifest.outcome,
    sourceSha: manifest.sourceSha ?? null,
    sourceReachable: record.sourceCommitReachable === true,
    doctrine: manifest.doctrine === null ? null : doctrineFacts(manifest.doctrine),
    briefBytes: record.briefByteLength ?? null,
    promptBytes: record.promptByteLength ?? null,
    documentPresent: record.documentPresent,
    requested: {
      ...requestedDocuments(artifacts, "diff.patch", flags),
      ...(flags.gates === true ? { gates: null } : {}),
      ...(flags.briefs === true ? { briefs: null } : {}),
    },
  };
}

function decisionFacts(record: ExplainedDecisionRecord, flags: Flags): Facts<DecisionFacts> {
  const { manifest, artifacts } = record;
  return {
    kind: "decision",
    decisionId: record.decisionId,
    provider: manifest.provider,
    model: manifest.model,
    effort: manifest.effort,
    artifact: manifest.artifact,
    artifactKind: manifest.artifactKind,
    mode: manifest.mode,
    session: manifest.session,
    shape: manifest.shape,
    transcriptBytes: artifacts.get("output.jsonl")?.length ?? 0,
    usage: manifest.usage,
    outcome: manifest.outcome,
    commit: manifest.commit,
    sourceSha: manifest.sourceSha,
    sourceReachable: record.sourceCommitReachable === true,
    questions: manifest.questions,
    arbitrated: manifest.arbitrated,
    departed: manifest.departed,
    doctrine: doctrineFacts(manifest.doctrine),
    carries: {
      prompt: artifacts.has("prompt.md"),
      document: artifacts.has("document.json"),
      diff: artifacts.has("body.diff"),
    },
    files: record.files,
    requested: {
      ...requestedDocuments(artifacts, "body.diff", flags),
      ...(flags.gates === true ? { gates: null } : {}),
      ...(flags.briefs === true ? { briefs: null } : {}),
    },
  };
}

function revisionFacts(record: ExplainedRevisionRecord, flags: Flags): Facts<RevisionFacts> {
  const { manifest, artifacts } = record;
  return {
    kind: "revision",
    revisionId: record.revisionId,
    provider: manifest.provider,
    model: manifest.model,
    effort: manifest.effort,
    artifact: manifest.artifact,
    artifactKind: manifest.artifactKind,
    session: manifest.session,
    requester:
      manifest.requester.kind === "operator"
        ? { kind: "operator", name: manifest.requester.name }
        : { kind: "machine", grant: manifest.requester.grant },
    newQuestions: manifest.newQuestions,
    shape: manifest.shape,
    transcriptBytes: artifacts.get("output.jsonl")?.length ?? 0,
    usage: manifest.usage,
    outcome: manifest.outcome,
    commit: manifest.commit,
    failure: manifest.outcome === "failed" ? manifest.failure : null,
    sourceSha: manifest.sourceSha,
    sourceReachable: record.sourceCommitReachable === true,
    doctrine: manifest.doctrine === null ? null : doctrineFacts(manifest.doctrine),
    carries: {
      prompt: artifacts.has("prompt.md"),
      document: artifacts.has("document.json"),
      diff: artifacts.has("body.diff"),
    },
    files: record.files,
    requested: {
      ...requestedDocuments(artifacts, "body.diff", flags),
      ...(flags.gates === true ? { gates: null } : {}),
      ...(flags.briefs === true ? { briefs: null } : {}),
    },
  };
}

// ── The renders: today's text, from the facts alone ─────────────────────────────

function formatBytes(byteLength: number): string {
  if (byteLength < 1024) return `${byteLength} B`;
  return `${(byteLength / 1024).toFixed(1)} KB`;
}

const shortSha = (sha: string): string => sha.slice(0, 7);

/** The finish line's value: the finish's id, `none` for a run without one, or not recorded. */
function finishLabel(finish: PhaseFacts["finish"]): string {
  if (finish === null) return "(not recorded)";
  return finish.id ?? "none";
}

function shapeAndUsageLabel(facts: {
  readonly shape: "full" | "skeleton";
  readonly transcriptBytes: number;
  readonly usage: PhaseFacts["usage"];
}): string {
  const shapeLabel =
    facts.shape === "full"
      ? `full (transcript ${formatBytes(facts.transcriptBytes)})`
      : "skeleton (no transcript)";
  const usageLabel = facts.usage.available
    ? `tokens ${facts.usage.usage.inputTokens.toLocaleString()} in / ${facts.usage.usage.outputTokens.toLocaleString()} out`
    : "tokens unavailable";
  return `${shapeLabel}   ${usageLabel}`;
}

const sizeLabel = (byteLength: number | null): string =>
  byteLength !== null ? `${byteLength} bytes` : "absent";

const counted = (n: number, singular: string, plural: string): string =>
  `${n} ${n === 1 ? singular : plural}`;

/** `structured · 5 deviations, 3 justifications, 1 gap`, `interactive`, `legacy`, `unreadable` or `absent`. */
function handoffLabel(handoff: PhaseFacts["handoff"]): string {
  if (handoff === null) return "absent";
  if (handoff.kind !== "structured") return handoff.kind;
  return `structured · ${[
    counted(handoff.deviations, "deviation", "deviations"),
    counted(handoff.justifications, "justification", "justifications"),
    counted(handoff.gaps, "gap", "gaps"),
  ].join(", ")}`;
}

const reachability = (reachable: boolean): string =>
  reachable ? "reachable" : "not reachable — rebased or squashed";

/** One artifact a flag asked for, or the line that says the record does not carry it. */
function artifactLine(name: string, text: string | null | undefined): string[] {
  if (text === undefined) return [];
  return [text === null ? `(${name} not present in this record)` : text];
}

/**
 * The lines a stopped phase's record adds after its first line: the stop's
 * cause, outcome and closer, then its recorded sessions with their transcripts'
 * digests. A phase that never stopped adds none.
 */
function stopLines(facts: PhaseFacts): string[] {
  const { stop } = facts;
  if (stop === null) return [];
  const verdict = stop.outcome === "corrected" ? "corrected" : "reviewed without change";
  const head =
    stop.cause === "held"
      ? `  held: ${verdict} by ${stop.closedBy.name} — phase commit ${shortSha(facts.sourceSha ?? "")}${
          "reviewCommit" in stop ? `, review commit ${shortSha(stop.reviewCommit)}` : ""
        }`
      : `  interactive: ${verdict} by ${stop.closedBy.name}`;
  const sessions =
    stop.sessions.length === 0
      ? ["  sessions: none"]
      : stop.sessions.map((s) => {
          const transcript =
            s.transcript.status === "captured"
              ? `transcript sha256 ${s.transcript.sha256.slice(0, 4)}…`
              : `transcript missing: ${s.transcript.reason}`;
          return `  sessions: ${s.provider} ${s.model} ${s.sessionId} (${s.origin}; ${transcript})`;
        });
  return [head, ...sessions];
}

const PROTECTED_PATHS_LABEL = "protected paths";
/** The surface column fits `structural`, the result column fits `refused`. */
const SURFACE_WIDTH = "structural".length;
const RESULT_WIDTH = "refused".length;

function timeLabel(time: GateTimeFacts): string {
  switch (time.kind) {
    case "measured":
      // Under a second in milliseconds, so a short check never reads `0.0 s`.
      return time.durationMs < 1000
        ? `${time.durationMs} ms`
        : `${(time.durationMs / 1000).toFixed(1)} s`;
    case "unknown":
      return "time unknown";
    case "not-run":
      return "not run";
    default:
      return absurd(time);
  }
}

const attemptLabel = (attempt: number): string => `attempt ${String(attempt).padStart(2, "0")}`;

/**
 * The lines under the `gates` line: each attempt with its duration, then its
 * before-gate steps (`before-gate  <id>  <outcome>  <command>`), then its
 * steps and protected-paths check, in columns aligned across the whole block.
 * An attempt whose step record is absent or unreadable says `steps unknown`.
 */
function gateAttemptLines(attempts: PhaseFacts["gateAttempts"]): string[] {
  const beforeGate = attempts.flatMap((attempt) =>
    attempt.stepRecord === "read" ? attempt.beforeGate : [],
  );
  const idWidth = Math.max(0, ...beforeGate.map((entry) => entry.id.length));
  const outcomeWidth = Math.max(0, ...beforeGate.map((entry) => entry.outcome.length));
  const beforeGateLine = (entry: (typeof beforeGate)[number]): string =>
    `    before-gate  ${entry.id.padEnd(idWidth)}  ${entry.outcome.padEnd(outcomeWidth)}  ${displayStepCommand(entry.command)}`;

  const blocks = attempts.map((attempt) => ({
    attempt,
    rows:
      attempt.stepRecord === "read"
        ? [
            ...attempt.steps.map((step) => ({
              command: displayStepCommand(step.command),
              surface: step.surface,
              result: step.result,
              duration: timeLabel(step.time),
            })),
            ...(attempt.protectedPaths === null
              ? []
              : [
                  {
                    command: PROTECTED_PATHS_LABEL,
                    surface: "",
                    result: attempt.protectedPaths.result,
                    duration: timeLabel(attempt.protectedPaths.time),
                  },
                ]),
          ]
        : [],
  }));
  const rows = blocks.flatMap((block) => block.rows);
  const commandWidth = Math.max(PROTECTED_PATHS_LABEL.length, ...rows.map((r) => r.command.length));
  const durationWidth = Math.max(0, ...rows.map((r) => r.duration.length));

  return blocks.flatMap(({ attempt, rows: attemptRows }) => {
    const head = `  ${attemptLabel(attempt.attempt)}   `;
    if (attempt.stepRecord !== "read") return [`${head}steps unknown`];
    return [
      `${head}${timeLabel(attempt.time)}`,
      ...attempt.beforeGate.map(beforeGateLine),
      ...attemptRows.map(
        (r) =>
          `    ${r.command.padEnd(commandWidth)}    ${r.surface.padEnd(SURFACE_WIDTH)}   ${r.result.padEnd(RESULT_WIDTH)} ${r.duration.padStart(durationWidth)}`,
      ),
    ];
  });
}

const ORIGIN_INPUT_LABELS = {
  "task-file": "from a task file",
  "task-stdin": "from stdin",
  arguments: "from the arguments",
  fixes: "from the findings named by --fixes",
} as const;

/** The origin line: a do task's, `unreadable`, or none for a plan's run. */
function originLines(origin: PhaseFacts["origin"]): string[] {
  if (origin.kind === "plan") return [];
  if (origin.kind === "unreadable") return ["origin   unreadable"];
  const by =
    origin.requester.kind === "machine"
      ? `machine:${origin.requester.grant}`
      : `operator (${origin.requester.name})`;
  return [
    `origin   phax do · "${origin.title}" · ${counted(origin.files, "file", "files")} · ${ORIGIN_INPUT_LABELS[origin.input]} · by ${by}`,
  ];
}

function renderPhase(facts: PhaseFacts): string[] {
  const { stop } = facts;
  const foundFrom =
    facts.addressedBy === "review-commit"
      ? ` · found from review commit${stop?.cause === "held" && "reviewCommit" in stop ? ` ${shortSha(stop.reviewCommit)}` : ""}`
      : "";
  const lines = [
    // A step commit is never the phase's own: it names its step, then the
    // phase's record follows.
    ...(facts.addressedBy === "step-commit"
      ? [
          `the before-gate step ${facts.beforeGateStep ?? "(unnamed)"}'s commit after phase ${facts.phaseId} of run ${facts.runId}; the record below is ${facts.phaseId}'s`,
        ]
      : []),
    `${facts.phaseId} · ${facts.provider} (${facts.model}, ${facts.effort})${foundFrom}`,
    ...stopLines(facts),
    `run      ${facts.runId}`,
    `record   ${shapeAndUsageLabel(facts)}`,
  ];

  const surfacesLabel =
    facts.verifiedSurfaces.length > 0 ? facts.verifiedSurfaces.join(", ") : "(none)";
  lines.push(
    `profile  ${facts.gateProfile ?? "(not recorded)"}`,
    `finish   ${finishLabel(facts.finish)}`,
    `gates    ${facts.outcome} after ${facts.checksAttemptCount} attempt(s)   surfaces  ${surfacesLabel}`,
    ...gateAttemptLines(facts.gateAttempts),
  );

  if (facts.acceptance !== null) {
    const role =
      facts.acceptance.role === "acceptance"
        ? `acceptance phase, passed by ${facts.acceptance.passedBy}`
        : `passes ${facts.acceptance.acceptancePhase}`;
    const step =
      facts.acceptanceStep === null
        ? "not run"
        : `${facts.acceptanceStep.command}: ${facts.acceptanceStep.result}`;
    lines.push(`acceptance   ${role} — ${step}`);
  }

  lines.push(
    facts.sourceSha !== null
      ? `source   ${facts.sourceSha} (${reachability(facts.sourceReachable)})`
      : "source   (none — phase did not commit)",
  );

  const diffLabel =
    facts.diffStat !== null
      ? `${facts.diffStat.files} files, +${facts.diffStat.insertions} -${facts.diffStat.deletions}`
      : "absent";
  lines.push(...originLines(facts.origin));
  lines.push(
    `prompt   ${sizeLabel(facts.promptBytes)}   diff  ${diffLabel}   handoff  ${handoffLabel(facts.handoff)}`,
  );
  if (facts.briefCount > 0) lines.push(`briefs   ${facts.briefCount} (--briefs prints them)`);

  const { requested } = facts;
  lines.push(...artifactLine("prompt.md", requested.prompt));
  lines.push(...artifactLine("diff.patch", requested.diff));
  lines.push(...artifactLine("output.jsonl", requested.transcript));
  for (const gate of requested.gates ?? []) lines.push(`--- ${gate.name} ---`, gate.text);
  if (requested.briefs !== undefined) {
    if (requested.briefs.length === 0) lines.push("(no brief records in this record)");
    for (const brief of requested.briefs) lines.push(`--- ${brief.name} ---`, brief.text);
  }
  return lines;
}

/** One line per doctrine source, in the order phax sent them. */
const doctrineLines = (sources: readonly DoctrineFacts[] | null): readonly string[] =>
  sources === null
    ? ["doctrine (not recorded)"]
    : sources.map((source) =>
        source.kind === "default"
          ? `doctrine default ${source.name}   ${source.sha256}`
          : `doctrine ${source.kind} ${source.path}   ${source.sha256}`,
      );

function renderAuthoring(facts: AuthoringFacts): string[] {
  const lines = [
    `authoring ${facts.authoringId} · ${facts.provider} (${facts.model}, ${facts.effort})`,
    `artifact ${facts.artifact} (${facts.artifactKind})`,
    `record   ${shapeAndUsageLabel(facts)}`,
    `outcome  ${facts.outcome}`,
    facts.sourceSha !== null
      ? `source   ${facts.sourceSha} (${reachability(facts.sourceReachable)})`
      : "source   (none — session did not commit)",
    ...doctrineLines(facts.doctrine),
    `brief    ${sizeLabel(facts.briefBytes)}   prompt  ${sizeLabel(facts.promptBytes)}   document  ${facts.documentPresent ? "present" : "absent"}`,
  ];
  const { requested } = facts;
  lines.push(...artifactLine("prompt.md", requested.prompt));
  lines.push(...artifactLine("diff.patch", requested.diff));
  lines.push(...artifactLine("output.jsonl", requested.transcript));
  if (requested.gates !== undefined) lines.push("(an authoring record carries no gate logs)");
  if (requested.briefs !== undefined)
    lines.push("(an authoring record carries no provider briefs)");
  return lines;
}

function renderDecision(facts: DecisionFacts): string[] {
  const key = `decision/${facts.decisionId}`;
  const filePath = (name: string, carried: boolean): string =>
    carried ? `${key}/${name}` : "absent";
  const lines = [
    `decision ${facts.decisionId} · ${facts.provider} (${facts.model}, ${facts.effort})`,
    `artifact ${facts.artifact} (${facts.artifactKind})`,
    `session  ${facts.mode}, ${facts.session}`,
    `record   ${shapeAndUsageLabel(facts)}`,
    `outcome  ${facts.outcome}${facts.commit === null ? "" : `   commit  ${facts.commit}`}`,
    `source   ${facts.sourceSha} (${reachability(facts.sourceReachable)})`,
    `questions ${facts.questions.join(", ")}   arbitrated: ${facts.arbitrated}   departed: ${facts.departed}`,
    ...doctrineLines(facts.doctrine),
    `prompt   ${filePath("prompt.md", facts.carries.prompt)}   document  ${filePath("document.json", facts.carries.document)}   diff  ${filePath("body.diff", facts.carries.diff)}`,
    `files    ${facts.files.join(", ")}`,
  ];
  const { requested } = facts;
  lines.push(...artifactLine("prompt.md", requested.prompt));
  lines.push(...artifactLine("body.diff", requested.diff));
  lines.push(...artifactLine("output.jsonl", requested.transcript));
  if (requested.gates !== undefined) lines.push("(a decision record carries no gate logs)");
  if (requested.briefs !== undefined) lines.push("(a decision record carries no provider briefs)");
  return lines;
}

function renderRevision(facts: RevisionFacts): string[] {
  const key = `revision/${facts.revisionId}`;
  const filePath = (name: string, carried: boolean): string =>
    carried ? `${key}/${name}` : "absent";
  const requester =
    facts.requester.kind === "operator"
      ? `operator ${facts.requester.name}`
      : `machine ${facts.requester.grant}`;
  const outcome =
    facts.outcome === "failed" && facts.failure !== null
      ? `failed (${facts.failure})`
      : facts.outcome;
  const lines = [
    `revision ${facts.revisionId} · ${facts.provider} (${facts.model}, ${facts.effort})`,
    `artifact ${facts.artifact} (${facts.artifactKind})`,
    `session  ${facts.session}`,
    `requester ${requester}`,
    `new questions ${facts.newQuestions.length === 0 ? "(none)" : facts.newQuestions.join(", ")}`,
    `record   ${shapeAndUsageLabel(facts)}`,
    `outcome  ${outcome}${facts.commit === null ? "" : `   commit  ${facts.commit}`}`,
    `source   ${facts.sourceSha} (${reachability(facts.sourceReachable)})`,
    ...doctrineLines(facts.doctrine),
    `prompt   ${filePath("prompt.md", facts.carries.prompt)}   document  ${filePath("document.json", facts.carries.document)}   diff  ${filePath("body.diff", facts.carries.diff)}`,
    `files    ${facts.files.join(", ")}`,
  ];
  const { requested } = facts;
  lines.push(...artifactLine("prompt.md", requested.prompt));
  lines.push(...artifactLine("body.diff", requested.diff));
  lines.push(...artifactLine("output.jsonl", requested.transcript));
  if (requested.gates !== undefined) lines.push("(a revision record carries no gate logs)");
  if (requested.briefs !== undefined) lines.push("(a revision record carries no provider briefs)");
  return lines;
}

function renderExplained(value: Explained): string {
  switch (value.kind) {
    case "records-disabled":
      return [DISABLED_TEXT, stepList(value.next)].join("\n");
    case "review-entry":
      return `Commit "${value.resolvedSha.slice(0, 8)}" is the ${value.review} entry of run ${value.runId} on phax/records/v1, not a source commit. Read it with: git show ${value.resolvedSha.slice(0, 8)}:${value.path}`;
    case "phase":
      return renderPhase(value).join("\n");
    case "authoring":
      return renderAuthoring(value).join("\n");
    case "decision":
      return renderDecision(value).join("\n");
    case "revision":
      return renderRevision(value).join("\n");
    default:
      return absurd(value);
  }
}

export const recordsExplainCommand = defineHomeCommand({
  name: "explain",
  summary: "Explain a commit from its record",
  help: "phax records explain prints a commit's prompt, diff, gates and verified surfaces, handoff, transcript and usage from its record. For a headless artifact commit, it prints the authoring record instead.\n\nThe commit of a run-level review entry on phax/records/v1 carries Run-Id and Review trailers, and it is a record rather than a source commit. For such a commit, explain names the run and the review, prints the git show that reads the review's file, and exits 0.",
  topics: [
    {
      name: "gates-line",
      text: "For a phase, the gates line is followed by each gate attempt with its duration, then each before-gate step that ran with its id, outcome and command, then each step's command, surface, result and duration, then the protected-paths check when it ran (a duration under a second in milliseconds): `time unknown` marks a time a record written before times were kept does not hold, `not run` a skipped acceptance step, and `steps unknown` an attempt whose step record is absent or unreadable.",
    },
    {
      name: "commit-resolution",
      text: "The commit is a phase commit, a declared interactive phase's commit (Phase-Id with Interactive-Phase), or a held phase's review commit, which carries Run-Id and Held-Phase and resolves to the held phase's record. A headless artifact commit resolves through its Authoring-Id, a decide commit through its Decision-Id and a revise commit through its Revision-Id, read from the last paragraph of its message only, so an amendment line shaped like a trailer never addresses another record.",
    },
    {
      name: "stop",
      text: "The output adds the stop's lines: its mode, cause, outcome, the person who closed it, the review commit, and each recorded session with its provider, model, origin and its transcript's sha256, or the reason it is missing. A stop's record never carries the transcript itself: interactive transcripts stay in the run folder whatever records.transcript says.",
    },
  ],
  examples: ["phax records explain 3f9c2a1", "phax records explain 3f9c2a1 --gates"],
  input: { args: reject(ExplainArgs), flags: reject(ExplainFlags) },
  output: reject(ExplainOutput),
  answers: recordsExplainAnswers,
  run: ({ input, preflight, nextFor }) =>
    Effect.gen(function* () {
      const config = yield* configured(yield* usableHomeOf(preflight, "records explain"));
      const clonePath =
        config.records.destination.kind === "repo"
          ? recordsClonePath(config.stateRoot, config.namespace)
          : undefined;
      const outcome = yield* explainRecord({
        sha: input.args[0],
        repoRoot: config.repoRoot,
        records: config.records,
        publishRemote: config.publish.remote,
        ...(clonePath !== undefined ? { recordsClonePath: clonePath } : {}),
      }).pipe(
        Effect.provide(
          Layer.mergeAll(makeNodeGitLayer({ repoRoot: config.repoRoot }), NodeShellLayer),
        ),
      );

      const explained = recordsExplainAnswers.steps({ explained: true }, nextFor);
      switch (outcome.kind) {
        case "records-disabled":
          return {
            kind: "records-disabled",
            next: recordsExplainAnswers.steps({ "records-disabled": true }, nextFor),
          } as const;
        case "commit-not-found":
          return yield* Effect.fail(
            new CommitNotFoundError({
              message: `commit \`${outcome.sha}\` is not in this repository`,
            }),
          );
        case "review-entry":
          return {
            kind: "review-entry",
            resolvedSha: outcome.resolvedSha,
            runId: outcome.runId,
            review: outcome.review,
            path: outcome.path,
            next: explained,
          } as const;
        case "not-phax-commit":
          return yield* Effect.fail(
            new NotPhaxCommitError({
              message: [
                `commit \`${outcome.sha}\` was not produced by a phax phase, a headless authoring session, a decide session or a revise session`,
                "  it has no `Run-Id` trailer with `Phase-Id` or `Held-Phase`, and no `Authoring-Id`, `Decision-Id` or `Revision-Id` trailer",
              ].join("\n"),
            }),
          );
        case "not-found":
          return yield* Effect.fail(
            new RecordNotFoundError({
              message: outcome.remoteConsulted
                ? `no record is found for \`${outcome.key}\`\n  phax checked the local and the remote records`
                : "no record is found locally\n  phax did not consult the remote, because it ran offline",
            }),
          );
        case "found":
          return { ...phaseFacts(outcome.record, input.flags), next: explained };
        case "found-authoring":
          return { ...authoringFacts(outcome.record, input.flags), next: explained };
        case "found-decision":
          return { ...decisionFacts(outcome.record, input.flags), next: explained };
        case "found-revision":
          return { ...revisionFacts(outcome.record, input.flags), next: explained };
        default:
          return absurd<never>(outcome);
      }
    }).pipe(Effect.mapError(exposeMessage)),
  exits: {
    ConfigValidationError: 2,
    GitError: 1,
    ShellError: 1,
    CommitNotFoundError: 1,
    NotPhaxCommitError: 1,
    RecordNotFoundError: 1,
  },
  errors: {
    ConfigValidationError: MessageFields,
    GitError: MessageFields,
    ShellError: MessageFields,
    CommitNotFoundError: MessageFields,
    NotPhaxCommitError: MessageFields,
    RecordNotFoundError: MessageFields,
  },
  next: {
    ConfigValidationError: configErrorSteps,
    GitError: noSteps,
    ShellError: noSteps,
    CommitNotFoundError: noSteps,
    NotPhaxCommitError: noSteps,
    RecordNotFoundError: noSteps,
  },
  texts: {
    ConfigValidationError: problemText,
    GitError: (error) => error.message,
    ShellError: (error) => error.message,
    CommitNotFoundError: (error) => error.message,
    NotPhaxCommitError: (error) => error.message,
    RecordNotFoundError: (error) => error.message,
  },
  render: renderExplained,
});
