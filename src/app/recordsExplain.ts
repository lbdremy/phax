import { Effect, Result } from "effect";
import { Git, GitError, type GitOps } from "../ports/git.js";
import { Shell, type ShellError } from "../ports/shell.js";
import { ORIGIN } from "./recordsSync.js";
import { RECORDS_BRANCH_NAME } from "./writeRecord.js";
import { authoringRecordKey } from "./writeAuthoringRecord.js";
import { decisionRecordKey } from "./writeDecisionRecord.js";
import type { RunRecordManifest } from "../schemas/runRecord.js";
import {
  isAuthoringRecordManifest,
  type AuthoringRecordManifest,
  type RecordManifest,
} from "../schemas/authoringRecord.js";
import {
  isDecisionRecordManifest,
  type DecisionRecordManifest,
} from "../schemas/decisionRecord.js";
import type { AcceptanceStepResult, GateAttribution } from "../schemas/gateAttribution.js";
import {
  readDoRequestFile,
  readDoTaskFile,
  readGateAttributionFile,
  readHandoffFindingsFile,
  readPhaseHandoffFile,
  readRecordManifestFile,
  type DoRequest,
} from "../schemas/persisted.js";
import {
  isReviewRecordKind,
  isReviewRecordManifest,
  REVIEW_RECORD_FILES,
  type ReviewRecordKind,
} from "../schemas/reviewRecord.js";
import {
  isRevisionRecordManifest,
  type RevisionRecordManifest,
} from "../schemas/revisionRecord.js";
import { revisionRecordKey } from "./writeRevisionRecord.js";
import { reviewRecordKey } from "./writeReviewRecord.js";
import type { ResolvedRecordsConfig } from "../schemas/recordsConfig.js";
import { parseReportName } from "../domain/gate/reportPath.js";
import { stepRecordPathFor } from "../domain/gate/attemptFiles.js";
import { stepOfCommitMessage } from "../domain/gate/stepCommit.js";

/** The records branch as a local ref — same value in the source repo (in-repo
 * destination) or the local records clone (dedicated repo destination): both
 * receive the write directly, never only through a remote-tracking ref. */
export const RECORDS_REF = `refs/heads/${RECORDS_BRANCH_NAME}`;

/**
 * One gate attempt of a phase record, read from its own
 * `checks-attempt-NN.attribution.json`: `absent` when the record holds no such
 * file, `unreadable` when it is not JSON or is refused.
 */
export type ExplainedGateAttempt =
  | {
      readonly attempt: number;
      readonly stepRecord: "read";
      readonly attribution: GateAttribution;
    }
  | { readonly attempt: number; readonly stepRecord: "absent" | "unreadable" };

interface RecordDiffStat {
  readonly files: number;
  readonly insertions: number;
  readonly deletions: number;
}

/**
 * A phase record's handoff: `structured` when it carries a phase-handoff.json
 * that reads, with its deviation, justification and gap counts (no gap
 * without a phase-handoff-findings.json); `interactive` at a declared stop,
 * whose phase-handoff.md is the person's; `legacy` when it carries an earlier
 * release's phase-handoff.md alone; `unreadable` when it carries a
 * phase-handoff.json that is not JSON or does not decode; null when it carries
 * none.
 */
type ExplainedHandoff =
  | {
      readonly kind: "structured";
      readonly deviations: number;
      readonly justifications: number;
      readonly gaps: number;
    }
  | { readonly kind: "interactive" }
  | { readonly kind: "legacy" }
  | { readonly kind: "unreadable" }
  | null;

/**
 * Where a phase record's run came from, read from the files the record carries
 * (never from its manifest): `do` when it carries a do-task.json and a
 * do-request.json that both decode, with the task's title, the count of its
 * three file lists, how it came in and who asked; `plan` when it carries
 * neither; `unreadable` otherwise.
 */
type ExplainedOrigin =
  | {
      readonly kind: "do";
      readonly title: string;
      readonly files: number;
      readonly input: DoRequest["input"];
      readonly requester: DoRequest["requester"];
    }
  | { readonly kind: "plan" }
  | { readonly kind: "unreadable" };

export interface ExplainedRecord {
  readonly runId: string;
  readonly phaseId: string;
  readonly manifest: RunRecordManifest;
  readonly recordCommitSha: string;
  readonly foundVia: "local" | "remote-refresh";
  /**
   * The commit the record was found from: the phase's own, a held phase's
   * review commit, or a protected writer's step commit after the phase commit.
   */
  readonly addressedBy: "phase-commit" | "review-commit" | "step-commit";
  /** The before-gate step whose step commit was explained; null for any other commit. */
  readonly beforeGateStep: string | null;
  /** Whether `manifest.sourceSha` still resolves in the source repo. Absent
   * when the manifest carries no `sourceSha` at all (the phase never committed). */
  readonly sourceCommitReachable?: boolean;
  readonly checksAttemptCount: number;
  readonly promptByteLength?: number;
  readonly diffStat?: RecordDiffStat;
  readonly handoff: ExplainedHandoff;
  readonly origin: ExplainedOrigin;
  /** The last step with surface `acceptance` in the record's own `gate-attribution.json`, or null. */
  readonly acceptanceStep: Pick<AcceptanceStepResult, "command" | "result"> | null;
  /**
   * Every attempt the record holds a log for, in attempt order, each read from
   * its own step record — never from `gate-attribution.json`.
   */
  readonly gateAttempts: readonly ExplainedGateAttempt[];
  /** Artifact contents by file name (e.g. `"prompt.md"`), excluding `record.json`. */
  readonly artifacts: ReadonlyMap<string, Uint8Array>;
}

/** A headless authoring session's record, resolved through an artifact commit's `Authoring-Id`. */
export interface ExplainedAuthoringRecord {
  readonly authoringId: string;
  readonly manifest: AuthoringRecordManifest;
  readonly recordCommitSha: string;
  readonly foundVia: "local" | "remote-refresh";
  /** Whether `manifest.sourceSha` still resolves in the source repo; absent
   * when the session did not commit. */
  readonly sourceCommitReachable?: boolean;
  readonly briefByteLength?: number;
  readonly promptByteLength?: number;
  readonly documentPresent: boolean;
  /** Artifact contents by file name (e.g. `"brief.md"`), excluding `record.json`. */
  readonly artifacts: ReadonlyMap<string, Uint8Array>;
}

/** A decide session's record, resolved through a decide commit's `Decision-Id`. */
export interface ExplainedDecisionRecord {
  readonly decisionId: string;
  readonly manifest: DecisionRecordManifest;
  readonly recordCommitSha: string;
  readonly foundVia: "local" | "remote-refresh";
  /** Whether `manifest.sourceSha`, HEAD when the session started, still resolves. */
  readonly sourceCommitReachable?: boolean;
  /** The record's file names (`prompt.md`, `document.json`, …), sorted, without `record.json`. */
  readonly files: readonly string[];
  /** Artifact contents by file name, excluding `record.json`. */
  readonly artifacts: ReadonlyMap<string, Uint8Array>;
}

/** A revise writer session's record, resolved through a revise commit's `Revision-Id`. */
export interface ExplainedRevisionRecord {
  readonly revisionId: string;
  readonly manifest: RevisionRecordManifest;
  readonly recordCommitSha: string;
  readonly foundVia: "local" | "remote-refresh";
  /** Whether `manifest.sourceSha`, HEAD when the session started, still resolves. */
  readonly sourceCommitReachable?: boolean;
  /** The record's file names, sorted, without `record.json`. */
  readonly files: readonly string[];
  /** Artifact contents by file name, excluding `record.json`. */
  readonly artifacts: ReadonlyMap<string, Uint8Array>;
}

export type ExplainOutcome =
  | { readonly kind: "records-disabled" }
  | { readonly kind: "commit-not-found"; readonly sha: string }
  | { readonly kind: "not-phax-commit"; readonly sha: string; readonly resolvedSha: string }
  | {
      /** The commit is itself a run-level review entry on the records branch. */
      readonly kind: "review-entry";
      readonly resolvedSha: string;
      readonly runId: string;
      readonly review: ReviewRecordKind;
      /** Where the review's file sits in that commit's tree. */
      readonly path: string;
    }
  | {
      readonly kind: "not-found";
      /**
       * The record key the commit's trailers name: `<runId>/<phaseId>`,
       * `authoring/<id>`, `decision/<id>` or `revision/<id>`.
       */
      readonly key: string;
      readonly sourceSha: string;
      /** Whether the remote was consulted before reporting this outcome —
       * false only ever means "unreachable", never "skipped" (spec §5.9). */
      readonly remoteConsulted: boolean;
    }
  | { readonly kind: "found"; readonly record: ExplainedRecord }
  | { readonly kind: "found-authoring"; readonly record: ExplainedAuthoringRecord }
  | { readonly kind: "found-decision"; readonly record: ExplainedDecisionRecord }
  | { readonly kind: "found-revision"; readonly record: ExplainedRevisionRecord };

export interface ExplainRecordInput {
  /** A commit sha (or short sha) in the source repository. */
  readonly sha: string;
  readonly repoRoot: string;
  readonly records: ResolvedRecordsConfig;
  readonly publishRemote: string;
  /** Required (and used) only when the destination is a dedicated `repo`. */
  readonly recordsClonePath?: string | undefined;
}

/** The task a `phax do` record carries, as received, and phax's request beside it. */
const DO_TASK_RECORD_FILE = "do-task.json";
const DO_REQUEST_RECORD_FILE = "do-request.json";

/** A gate attempt's log in a phase record; its number is the attempt's. */
const CHECKS_ATTEMPT_LOG = /^checks-attempt-(\d+)\.log$/;

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

/** The last acceptance step of a record's `gate-attribution.json` artifact; null when absent or unreadable. */
function lastAcceptanceStep(
  artifacts: ReadonlyMap<string, Uint8Array>,
): ExplainedRecord["acceptanceStep"] {
  const bytes = artifacts.get("gate-attribution.json");
  if (bytes === undefined) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeText(bytes));
  } catch {
    return null;
  }
  const read = readGateAttributionFile("gate-attribution.json", parsed);
  if (Result.isFailure(read)) return null;
  const step = read.success.steps.findLast(
    (s): s is AcceptanceStepResult => s.surface === "acceptance",
  );
  return step === undefined ? null : { command: step.command, result: step.result };
}

/** The record's `name` as `read` reads it, or undefined when absent, not JSON, or refused. */
function readArtifact<T>(
  artifacts: ReadonlyMap<string, Uint8Array>,
  name: string,
  read: (file: string, input: unknown) => Result.Result<T, unknown>,
): T | undefined {
  const bytes = artifacts.get(name);
  if (bytes === undefined) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeText(bytes));
  } catch {
    return undefined;
  }
  const decoded = read(name, parsed);
  return Result.isSuccess(decoded) ? decoded.success : undefined;
}

/** The record's handoff, read from its own files and its stop. */
function handoffOf(
  manifest: RunRecordManifest,
  artifacts: ReadonlyMap<string, Uint8Array>,
): ExplainedHandoff {
  const document = readArtifact(artifacts, "phase-handoff.json", readPhaseHandoffFile);
  if (document !== undefined) {
    const findings = readArtifact(
      artifacts,
      "phase-handoff-findings.json",
      readHandoffFindingsFile,
    );
    return {
      kind: "structured",
      deviations: document.deviations.length,
      justifications: document.deviationJustifications.length,
      gaps: findings?.findings.length ?? 0,
    };
  }
  if (artifacts.has("phase-handoff.json")) return { kind: "unreadable" };
  if (manifest.stop?.cause === "declared") return { kind: "interactive" };
  return artifacts.has("phase-handoff.md") ? { kind: "legacy" } : null;
}

/** Where the record's run came from, read from its do-task.json and do-request.json. */
function originOf(artifacts: ReadonlyMap<string, Uint8Array>): ExplainedOrigin {
  const carriesTask = artifacts.has(DO_TASK_RECORD_FILE);
  const carriesRequest = artifacts.has(DO_REQUEST_RECORD_FILE);
  if (!carriesTask && !carriesRequest) return { kind: "plan" };
  const task = readArtifact(artifacts, DO_TASK_RECORD_FILE, readDoTaskFile);
  const request = readArtifact(artifacts, DO_REQUEST_RECORD_FILE, readDoRequestFile);
  if (task === undefined || request === undefined) return { kind: "unreadable" };
  return {
    kind: "do",
    title: task.title,
    files:
      task.plannedFilesToCreate.length +
      task.plannedFilesToEdit.length +
      task.optionalFilesToEdit.length,
    input: request.input,
    requester: request.requester,
  };
}

/** Each attempt the record holds a log for, in attempt order, with its own step record. */
function gateAttemptsOf(artifacts: ReadonlyMap<string, Uint8Array>): ExplainedGateAttempt[] {
  const logs = [...artifacts.keys()]
    .flatMap((log) => {
      const match = CHECKS_ATTEMPT_LOG.exec(log);
      return match?.[1] === undefined ? [] : [{ log, attempt: Number(match[1]) }];
    })
    .toSorted((a, b) => a.attempt - b.attempt);
  return logs.map(({ log, attempt }): ExplainedGateAttempt => {
    const name = stepRecordPathFor(log);
    const bytes = artifacts.get(name);
    if (bytes === undefined) return { attempt, stepRecord: "absent" };
    let parsed: unknown;
    try {
      parsed = JSON.parse(decodeText(bytes));
    } catch {
      return { attempt, stepRecord: "unreadable" };
    }
    const read = readGateAttributionFile(name, parsed);
    return Result.isFailure(read)
      ? { attempt, stepRecord: "unreadable" }
      : { attempt, stepRecord: "read", attribution: read.success };
  });
}

/**
 * The gate artifacts of a phase record in attempt order: each
 * `checks-attempt-NN.log`, then its `checks-attempt-NN.request.json` when the
 * record holds one, then every `checks-attempt-NN.report-SS.json` of that
 * attempt in step order. An attempt that never reached a declaring step has no
 * request, and one that ran no report step to a readable report has no report.
 */
export function gateArtifactsInOrder(
  artifacts: ReadonlyMap<string, Uint8Array>,
): ReadonlyArray<readonly [string, Uint8Array]> {
  const attempts: Array<{ readonly attempt: number; readonly stem: string }> = [];
  const reports: Array<{
    readonly attempt: number;
    readonly step: number;
    readonly entry: readonly [string, Uint8Array];
  }> = [];
  for (const [name, bytes] of artifacts) {
    const match = /^(checks-attempt-(\d+))\.log$/.exec(name);
    if (match?.[1] !== undefined && match[2] !== undefined) {
      attempts.push({ attempt: Number(match[2]), stem: match[1] });
    }
    const report = parseReportName(name);
    if (report !== undefined) reports.push({ ...report, entry: [name, bytes] });
  }
  attempts.sort((a, b) => a.attempt - b.attempt);
  reports.sort((a, b) => a.step - b.step);
  const ordered: Array<readonly [string, Uint8Array]> = [];
  for (const { attempt, stem } of attempts) {
    // A record written before 0.33.0 holds `.oracle-request.json`, a later one `.acceptance-request.json`.
    for (const name of [
      `${stem}.log`,
      `${stem}.request.json`,
      `${stem}.acceptance-request.json`,
      `${stem}.oracle-request.json`,
    ]) {
      const bytes = artifacts.get(name);
      if (bytes !== undefined) ordered.push([name, bytes]);
    }
    for (const report of reports) {
      if (report.attempt === attempt) ordered.push(report.entry);
    }
  }
  return ordered;
}

/**
 * The brief records of a phase record in number order: every `brief-NN.json`
 * (two or more digits), sorted by numeric value so `brief-10` follows `brief-02`.
 */
export function briefArtifactsInOrder(
  artifacts: ReadonlyMap<string, Uint8Array>,
): ReadonlyArray<readonly [string, Uint8Array]> {
  const briefs: Array<{ readonly number: number; readonly entry: readonly [string, Uint8Array] }> =
    [];
  for (const [name, bytes] of artifacts) {
    const match = /^brief-(\d{2,})\.json$/.exec(name);
    if (match?.[1] !== undefined) briefs.push({ number: Number(match[1]), entry: [name, bytes] });
  }
  briefs.sort((a, b) => a.number - b.number);
  return briefs.map((brief) => brief.entry);
}

function parseTrailers(body: string): ReadonlyMap<string, string> {
  const trailers = new Map<string, string>();
  for (const line of body.split("\n")) {
    const match = /^([A-Za-z][A-Za-z-]*): (.+)$/.exec(line);
    const key = match?.[1];
    const value = match?.[2];
    if (key !== undefined && value !== undefined) trailers.set(key, value);
  }
  return trailers;
}

function parseDiffStat(patchText: string): RecordDiffStat {
  let files = 0;
  let insertions = 0;
  let deletions = 0;
  for (const line of patchText.split("\n")) {
    if (line.startsWith("diff --git ")) {
      files++;
    } else if (line.startsWith("+++") || line.startsWith("---")) {
      // file headers, not content lines
    } else if (line.startsWith("+")) {
      insertions++;
    } else if (line.startsWith("-")) {
      deletions++;
    }
  }
  return { files, insertions, deletions };
}

/**
 * Read an arbitrary commit's raw message (subject + body) via `git log`, the
 * same ad hoc use of the Shell port `commit.ts` already makes for
 * `git rev-parse`/`git diff` — reading one commit's message is a one-off
 * query here, not a repeatable capability worth adding to `GitOps`.
 */
function readCommitMessage(repo: string, sha: string): Effect.Effect<string, ShellError, Shell> {
  return Effect.gen(function* () {
    const shell = yield* Shell;
    const result = yield* shell.run({
      command: ["git", "log", "-1", "--format=%B", sha],
      cwd: repo,
    });
    return result.stdout;
  });
}

/**
 * Which record a source commit's trailers name. `Run-Id`/`Phase-Id` (a phase
 * commit) wins over `Run-Id`/`Held-Phase` (a held phase's review commit, which
 * keys the record of the phase it reviewed), which wins over `Authoring-Id` (a headless artifact commit), which wins
 * over `Decision-Id` (a decide commit): a commit carrying the phase pair is a
 * phase commit whatever else it says.
 */
type RecordAddress =
  | {
      readonly kind: "phase";
      readonly runId: string;
      readonly phaseId: string;
      readonly addressedBy: ExplainedRecord["addressedBy"];
      readonly beforeGateStep: string | null;
    }
  | { readonly kind: "authoring"; readonly authoringId: string }
  | { readonly kind: "decision"; readonly decisionId: string }
  | { readonly kind: "revision"; readonly revisionId: string };

/**
 * A revise commit's message carries the amendment verbatim, so a line shaped
 * like a trailer may sit in its body. Its own `Revision-Id` is read from the
 * last paragraph only, checked before every other trailer.
 */
function addressFromLastParagraph(message: string): RecordAddress | null {
  const paragraph =
    message
      .trim()
      .split(/\n[ \t]*\n/)
      .at(-1) ?? "";
  const revisionId = parseTrailers(paragraph).get("Revision-Id");
  return revisionId === undefined ? null : { kind: "revision", revisionId };
}

function addressFromTrailers(trailers: ReadonlyMap<string, string>): RecordAddress | null {
  const runId = trailers.get("Run-Id");
  const phaseId = trailers.get("Phase-Id");
  if (runId !== undefined && phaseId !== undefined) {
    return { kind: "phase", runId, phaseId, addressedBy: "phase-commit", beforeGateStep: null };
  }
  const heldPhase = trailers.get("Held-Phase");
  if (runId !== undefined && heldPhase !== undefined) {
    return {
      kind: "phase",
      runId,
      phaseId: heldPhase,
      addressedBy: "review-commit",
      beforeGateStep: null,
    };
  }
  const authoringId = trailers.get("Authoring-Id");
  if (authoringId !== undefined) return { kind: "authoring", authoringId };
  const decisionId = trailers.get("Decision-Id");
  if (decisionId !== undefined) return { kind: "decision", decisionId };
  return null;
}

/** How far back a step commit's first parents are walked to find its phase commit. */
const STEP_COMMIT_WALK = 64;

/**
 * A protected writer's step commit (`Run-Id` + `Phax-Before-Gate`, and no
 * `Phase-Id`) addresses the record of the phase it follows, never as that
 * phase's own commit. The phase is the one whose commit (this run's `Run-Id`
 * with a `Phase-Id`) the first parents reach through this run's step commits
 * only; failing that, the one its subject names (`chore(phax): <id> after
 * <phase>`). Null for any other commit, or a step commit naming no phase.
 */
function stepCommitAddress(
  git: GitOps,
  repo: string,
  sha: string,
  message: string,
  trailers: ReadonlyMap<string, string>,
): Effect.Effect<RecordAddress | null, ShellError | GitError, Shell> {
  return Effect.gen(function* () {
    const runId = trailers.get("Run-Id");
    const step = runId === undefined ? null : stepOfCommitMessage(message, runId);
    if (runId === undefined || step === null) return null;
    const address = (phaseId: string): RecordAddress => ({
      kind: "phase",
      runId,
      phaseId,
      addressedBy: "step-commit",
      beforeGateStep: step,
    });
    let cursor = sha;
    for (let i = 0; i < STEP_COMMIT_WALK; i++) {
      const parent = yield* git.resolveRef(repo, `${cursor}^`);
      if (parent === null) break;
      const parentTrailers = parseTrailers(yield* readCommitMessage(repo, parent));
      if (parentTrailers.get("Run-Id") !== runId) break;
      const phaseId = parentTrailers.get("Phase-Id");
      if (phaseId !== undefined) return address(phaseId);
      if (!parentTrailers.has("Phax-Before-Gate")) break;
      cursor = parent;
    }
    const subject = message.trim().split("\n")[0] ?? "";
    const named = /^chore\(phax\): \S+ after (\S+)$/.exec(subject)?.[1];
    return named === undefined ? null : address(named);
  });
}

/**
 * A review entry's own commit (`Run-Id` + `Review`, and no phase trailer): it
 * is a record, not a source commit, so it is pointed at rather than explained.
 */
function reviewEntryFromTrailers(
  trailers: ReadonlyMap<string, string>,
): { readonly runId: string; readonly review: ReviewRecordKind; readonly path: string } | null {
  const runId = trailers.get("Run-Id");
  const review = trailers.get("Review");
  if (runId === undefined || review === undefined || !isReviewRecordKind(review)) return null;
  return {
    runId,
    review,
    path: `${reviewRecordKey(runId, review)}/${REVIEW_RECORD_FILES[review]}`,
  };
}

function keyOf(address: RecordAddress): string {
  switch (address.kind) {
    case "phase":
      return `${address.runId}/${address.phaseId}`;
    case "authoring":
      return authoringRecordKey(address.authoringId);
    case "decision":
      return decisionRecordKey(address.decisionId);
    case "revision":
      return revisionRecordKey(address.revisionId);
  }
}

/** The trailer a record commit carries for an authoring, decision or revision address. */
function trailerOf(
  address: Extract<RecordAddress, { readonly kind: "authoring" | "decision" | "revision" }>,
): string {
  switch (address.kind) {
    case "authoring":
      return `Authoring-Id: ${address.authoringId}`;
    case "decision":
      return `Decision-Id: ${address.decisionId}`;
    case "revision":
      return `Revision-Id: ${address.revisionId}`;
  }
}

/** What a manifest under the wrong key is called in the malformed message. */
function manifestKindLabel(manifest: RecordManifest): string {
  if (isReviewRecordManifest(manifest)) return "a review manifest";
  if (isDecisionRecordManifest(manifest)) return "a decision manifest";
  if (isRevisionRecordManifest(manifest)) return "a revision manifest";
  return isAuthoringRecordManifest(manifest) ? "an authoring manifest" : "a phase manifest";
}

/**
 * Find the records-branch commit holding `address`'s record, walking history
 * from `ref`. Record commits are not cumulative — each write's tree holds only
 * that write's own files (spec §5.3's plumbing builds a fresh tree per commit)
 * — so an older record is not present in the branch tip's tree; it has to be
 * located by the commit that wrote it. `--fixed-strings` makes the `--grep`s
 * literal substring matches, so an id containing regex metacharacters cannot
 * misbehave; a substring match on an `Authoring-Id` or a `Decision-Id` (one
 * id a prefix of another) is ruled out by checking the candidate's tree holds
 * the key. A `Decision-Id` or a `Revision-Id` is unique only on the machine
 * that made it, so a decision or revision record is first the one whose
 * manifest names `sourceSha` as its commit. When none does, the commit may
 * have been rewritten (a rebase or squash merge, a cherry-pick), and the
 * newest record naming a commit that is not an ancestor of `sourceSha` in
 * `sourceRepo` is taken; one naming an ancestor is an earlier session under
 * the same id (another machine's), so an unrecorded commit never borrows it.
 * A record naming no commit (a session that committed nothing: a failed or
 * unchanged revision) is never a commit's record.
 */
function findRecordCommit(
  git: GitOps,
  repo: string,
  ref: string,
  address: RecordAddress,
  sourceSha: string,
  sourceRepo: string,
): Effect.Effect<string | null, ShellError | GitError, Shell> {
  return Effect.gen(function* () {
    const shell = yield* Shell;
    if (address.kind === "phase") {
      const result = yield* shell.run({
        command: [
          "git",
          "log",
          ref,
          "--format=%H",
          "--fixed-strings",
          `--grep=Run-Id: ${address.runId}`,
          `--grep=Phase-Id: ${address.phaseId}`,
          "--all-match",
          "-n",
          "1",
        ],
        cwd: repo,
      });
      const sha = result.stdout.trim();
      return sha.length > 0 ? sha : null;
    }

    const result = yield* shell.run({
      command: [
        "git",
        "log",
        ref,
        "--format=%H",
        "--fixed-strings",
        `--grep=${trailerOf(address)}`,
      ],
      cwd: repo,
    });
    const manifestPath = `${keyOf(address)}/record.json`;
    let rewritten: string | null = null;
    for (const sha of result.stdout.split("\n").map((line) => line.trim())) {
      if (sha.length === 0) continue;
      const entries = yield* git.readTree(repo, sha);
      const manifest = entries.find((e) => e.type === "blob" && e.path === manifestPath);
      if (manifest === undefined) continue;
      if (address.kind !== "decision" && address.kind !== "revision") return sha;
      const bytes = yield* git.readBlob(repo, manifest.oid);
      const named = sessionCommitOf(address.kind, `${sha}:${manifestPath}`, bytes);
      if (named === undefined || named === sourceSha) return sha;
      if (named === null || rewritten !== null) continue;
      // `merge-base --is-ancestor` exits 0 for an ancestor, 1 for a non-ancestor
      // and 128 for a commit this clone lacks (rewritten away before a fetch).
      const ancestry = yield* shell.run({
        command: ["git", "merge-base", "--is-ancestor", named, sourceSha],
        cwd: sourceRepo,
      });
      if (ancestry.exitCode !== 0) rewritten = sha;
    }
    return rewritten;
  });
}

/**
 * The commit a well-formed decision or revision manifest names (null for a
 * session that committed nothing), or undefined for any other manifest. A
 * malformed one is not ruled out here: loading it reports it as malformed.
 */
function sessionCommitOf(
  kind: "decision" | "revision",
  file: string,
  bytes: Uint8Array,
): string | null | undefined {
  let json: unknown;
  try {
    json = JSON.parse(decodeText(bytes)) as unknown;
  } catch {
    return undefined;
  }
  const decoded = readRecordManifestFile(file, json);
  if (Result.isFailure(decoded)) return undefined;
  const manifest = decoded.success;
  if (kind === "decision") {
    return isDecisionRecordManifest(manifest) ? manifest.commit : undefined;
  }
  return isRevisionRecordManifest(manifest) ? manifest.commit : undefined;
}

interface LoadedRecord {
  readonly manifest: RecordManifest;
  readonly artifacts: ReadonlyMap<string, Uint8Array>;
  readonly sourceCommitReachable?: boolean;
}

function malformed(prefix: string, sha: string, detail: string): GitError {
  return new GitError({
    message: `\`${prefix}record.json\` at \`${sha}\` is malformed: ${detail}`,
    command: "records explain",
  });
}

/** Read one record's manifest (either kind) and artifacts from its commit's tree. */
function loadRecord(
  git: GitOps,
  repoRoot: string,
  localPath: string,
  recordCommitSha: string,
  key: string,
): Effect.Effect<LoadedRecord, GitError> {
  return Effect.gen(function* () {
    const prefix = `${key}/`;
    const entries = yield* git.readTree(localPath, recordCommitSha);
    const relevant = entries.filter((e) => e.type === "blob" && e.path.startsWith(prefix));

    const manifestEntry = relevant.find((e) => e.path === `${prefix}record.json`);
    if (manifestEntry === undefined) {
      return yield* Effect.fail(
        new GitError({
          message: `record commit \`${recordCommitSha}\` carries no \`${prefix}record.json\``,
          command: "records explain",
        }),
      );
    }
    const manifestBytes = yield* git.readBlob(localPath, manifestEntry.oid);
    let manifestJson: unknown;
    try {
      manifestJson = JSON.parse(decodeText(manifestBytes)) as unknown;
    } catch (cause) {
      // A record.json that is not valid JSON reaches the caller as the same
      // clean failure as a schema-invalid one, never an uncaught defect.
      return yield* Effect.fail(malformed(prefix, recordCommitSha, String(cause)));
    }
    // The file is named `<commit>:<path>`, as git names a blob in a tree.
    const decoded = readRecordManifestFile(
      `${recordCommitSha}:${manifestEntry.path}`,
      manifestJson,
    );
    if (Result.isFailure(decoded)) {
      return yield* Effect.fail(
        new GitError({ message: decoded.failure.message, command: "records explain" }),
      );
    }
    const manifest = decoded.success;

    const artifacts = new Map<string, Uint8Array>();
    for (const entry of relevant) {
      if (entry.path === manifestEntry.path) continue;
      const bytes = yield* git.readBlob(localPath, entry.oid);
      artifacts.set(entry.path.slice(prefix.length), bytes);
    }

    const sourceCommitReachable =
      "sourceSha" in manifest && manifest.sourceSha !== undefined
        ? (yield* git.resolveRef(repoRoot, manifest.sourceSha)) !== null
        : undefined;

    return {
      manifest,
      artifacts,
      ...(sourceCommitReachable !== undefined ? { sourceCommitReachable } : {}),
    };
  });
}

function explainPhaseRecord(
  loaded: LoadedRecord,
  address: {
    readonly runId: string;
    readonly phaseId: string;
    readonly addressedBy: ExplainedRecord["addressedBy"];
    readonly beforeGateStep: string | null;
  },
  recordCommitSha: string,
  foundVia: "local" | "remote-refresh",
  prefix: string,
): Result.Result<ExplainedRecord, GitError> {
  const { manifest, artifacts } = loaded;
  if (
    isAuthoringRecordManifest(manifest) ||
    isDecisionRecordManifest(manifest) ||
    isReviewRecordManifest(manifest) ||
    isRevisionRecordManifest(manifest)
  ) {
    return Result.fail(
      malformed(prefix, recordCommitSha, `${manifestKindLabel(manifest)} under a phase key`),
    );
  }
  const checksAttemptCount = [...artifacts.keys()].filter((name) =>
    CHECKS_ATTEMPT_LOG.test(name),
  ).length;
  const promptBytes = artifacts.get("prompt.md");
  const diffBytes = artifacts.get("diff.patch");
  return Result.succeed({
    runId: address.runId,
    phaseId: address.phaseId,
    addressedBy: address.addressedBy,
    beforeGateStep: address.beforeGateStep,
    manifest,
    recordCommitSha,
    foundVia,
    ...(loaded.sourceCommitReachable !== undefined
      ? { sourceCommitReachable: loaded.sourceCommitReachable }
      : {}),
    checksAttemptCount,
    ...(promptBytes !== undefined ? { promptByteLength: promptBytes.length } : {}),
    ...(diffBytes !== undefined ? { diffStat: parseDiffStat(decodeText(diffBytes)) } : {}),
    handoff: handoffOf(manifest, artifacts),
    origin: originOf(artifacts),
    acceptanceStep: lastAcceptanceStep(artifacts),
    gateAttempts: gateAttemptsOf(artifacts),
    artifacts,
  });
}

function explainAuthoringRecord(
  loaded: LoadedRecord,
  authoringId: string,
  recordCommitSha: string,
  foundVia: "local" | "remote-refresh",
  prefix: string,
): Result.Result<ExplainedAuthoringRecord, GitError> {
  const { manifest, artifacts } = loaded;
  if (!isAuthoringRecordManifest(manifest)) {
    return Result.fail(
      malformed(prefix, recordCommitSha, `${manifestKindLabel(manifest)} under an authoring key`),
    );
  }
  const briefBytes = artifacts.get("brief.md");
  const promptBytes = artifacts.get("prompt.md");
  return Result.succeed({
    authoringId,
    manifest,
    recordCommitSha,
    foundVia,
    ...(loaded.sourceCommitReachable !== undefined
      ? { sourceCommitReachable: loaded.sourceCommitReachable }
      : {}),
    ...(briefBytes !== undefined ? { briefByteLength: briefBytes.length } : {}),
    ...(promptBytes !== undefined ? { promptByteLength: promptBytes.length } : {}),
    documentPresent: artifacts.has("document.json"),
    artifacts,
  });
}

function explainDecisionRecord(
  loaded: LoadedRecord,
  decisionId: string,
  recordCommitSha: string,
  foundVia: "local" | "remote-refresh",
  prefix: string,
): Result.Result<ExplainedDecisionRecord, GitError> {
  const { manifest, artifacts } = loaded;
  if (!isDecisionRecordManifest(manifest)) {
    return Result.fail(
      malformed(prefix, recordCommitSha, `${manifestKindLabel(manifest)} under a decision key`),
    );
  }
  return Result.succeed({
    decisionId,
    manifest,
    recordCommitSha,
    foundVia,
    ...(loaded.sourceCommitReachable !== undefined
      ? { sourceCommitReachable: loaded.sourceCommitReachable }
      : {}),
    files: [...artifacts.keys()].toSorted((a, b) => a.localeCompare(b)),
    artifacts,
  });
}

function explainRevisionRecord(
  loaded: LoadedRecord,
  revisionId: string,
  recordCommitSha: string,
  foundVia: "local" | "remote-refresh",
  prefix: string,
): Result.Result<ExplainedRevisionRecord, GitError> {
  const { manifest, artifacts } = loaded;
  if (!isRevisionRecordManifest(manifest)) {
    return Result.fail(
      malformed(prefix, recordCommitSha, `${manifestKindLabel(manifest)} under a revision key`),
    );
  }
  return Result.succeed({
    revisionId,
    manifest,
    recordCommitSha,
    foundVia,
    ...(loaded.sourceCommitReachable !== undefined
      ? { sourceCommitReachable: loaded.sourceCommitReachable }
      : {}),
    files: [...artifacts.keys()].toSorted((a, b) => a.localeCompare(b)),
    artifacts,
  });
}

/**
 * Resolve `phax records explain <sha>`: read `sha`'s trailers in the source
 * repo, locate the record they key (never the sha itself, spec §5.2), and load
 * it from the local records clone or, on a local miss, the remote-tracking ref
 * — never requiring a checked-out local records branch (spec §5.9). A phase
 * commit's `Run-Id`/`Phase-Id` key a phase record; a headless artifact
 * commit's `Authoring-Id` keys an authoring record; a decide commit's
 * `Decision-Id` keys a decision record; a revise commit's `Revision-Id`, read
 * from the message's last paragraph only, keys a revision record.
 */
export function explainRecord(
  input: ExplainRecordInput,
): Effect.Effect<ExplainOutcome, GitError | ShellError, Git | Shell> {
  return Effect.gen(function* () {
    if (!input.records.enabled) return { kind: "records-disabled" } as const;

    const git = yield* Git;

    const resolvedSha = yield* git.resolveRef(input.repoRoot, input.sha);
    if (resolvedSha === null) return { kind: "commit-not-found", sha: input.sha } as const;

    const message = yield* readCommitMessage(input.repoRoot, resolvedSha);
    const trailers = parseTrailers(message);
    const address =
      addressFromLastParagraph(message) ??
      addressFromTrailers(trailers) ??
      (yield* stepCommitAddress(git, input.repoRoot, resolvedSha, message, trailers));
    if (address === null) {
      const entry = reviewEntryFromTrailers(trailers);
      if (entry !== null) return { kind: "review-entry", resolvedSha, ...entry } as const;
      return { kind: "not-phax-commit", sha: input.sha, resolvedSha } as const;
    }
    const key = keyOf(address);

    const isInRepo = input.records.destination.kind === "in-repo";
    const localPath = isInRepo ? input.repoRoot : input.recordsClonePath;
    const remote = isInRepo ? input.publishRemote : ORIGIN;

    if (localPath === undefined) {
      return { kind: "not-found", key, sourceSha: resolvedSha, remoteConsulted: false } as const;
    }

    let recordCommitSha: string | null = null;
    let foundVia: "local" | "remote-refresh" = "local";

    const localTip = yield* git.resolveRef(localPath, RECORDS_REF);
    if (localTip !== null) {
      recordCommitSha = yield* findRecordCommit(
        git,
        localPath,
        localTip,
        address,
        resolvedSha,
        input.repoRoot,
      );
    }

    if (recordCommitSha === null) {
      const fetchResult = yield* Effect.result(git.fetchRemote(remote, localPath));
      if (Result.isFailure(fetchResult)) {
        return { kind: "not-found", key, sourceSha: resolvedSha, remoteConsulted: false } as const;
      }

      const remoteTip = yield* git.resolveRef(
        localPath,
        `refs/remotes/${remote}/${RECORDS_BRANCH_NAME}`,
      );
      if (remoteTip !== null) {
        recordCommitSha = yield* findRecordCommit(
          git,
          localPath,
          remoteTip,
          address,
          resolvedSha,
          input.repoRoot,
        );
      }
      if (recordCommitSha === null) {
        return { kind: "not-found", key, sourceSha: resolvedSha, remoteConsulted: true } as const;
      }
      foundVia = "remote-refresh";
    }

    const loaded = yield* loadRecord(git, input.repoRoot, localPath, recordCommitSha, key);
    const prefix = `${key}/`;
    if (address.kind === "phase") {
      const record = explainPhaseRecord(loaded, address, recordCommitSha, foundVia, prefix);
      if (Result.isFailure(record)) return yield* Effect.fail(record.failure);
      return { kind: "found", record: record.success } as const;
    }
    if (address.kind === "decision") {
      const record = explainDecisionRecord(
        loaded,
        address.decisionId,
        recordCommitSha,
        foundVia,
        prefix,
      );
      if (Result.isFailure(record)) return yield* Effect.fail(record.failure);
      return { kind: "found-decision", record: record.success } as const;
    }
    if (address.kind === "revision") {
      const record = explainRevisionRecord(
        loaded,
        address.revisionId,
        recordCommitSha,
        foundVia,
        prefix,
      );
      if (Result.isFailure(record)) return yield* Effect.fail(record.failure);
      return { kind: "found-revision", record: record.success } as const;
    }
    const record = explainAuthoringRecord(
      loaded,
      address.authoringId,
      recordCommitSha,
      foundVia,
      prefix,
    );
    if (Result.isFailure(record)) return yield* Effect.fail(record.failure);
    return { kind: "found-authoring", record: record.success } as const;
  });
}
