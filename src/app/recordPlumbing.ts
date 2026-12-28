import { Effect, Result } from "effect";
import { join } from "node:path";
import {
  extractClaudeUsage,
  extractCodexUsage,
  extractVibeExportUsage,
  phaseSessionTranscripts,
  vibeExportFileOf,
} from "../domain/records/usage.js";
import {
  decideRecordsDestination,
  type RecordsDestinationRefusalReason,
  type VisibilityReading,
} from "../domain/records/destination.js";
import { decodeBranchName, type BranchName } from "../domain/branded.js";
import { recordParentFor, type RecordsBranchReading } from "../domain/records/branchState.js";
import { FileSystem, type FileSystemOps, type FsError } from "../ports/fs.js";
import { Git, GitError } from "../ports/git.js";
import { GitHub } from "../ports/github.js";
import type { ProviderId } from "../schemas/providerId.js";
import type { RecordsDestination, ResolvedRecordsConfig } from "../schemas/recordsConfig.js";
import {
  UNAVAILABLE_TOKEN_USAGE,
  type ProviderTokenUsage,
  type RecordShape,
  type TokenUsage,
} from "../schemas/runRecord.js";
import {
  describeRecordWriteBranch,
  RECORDS_BRANCH_NAME,
  readRecordsBranch,
  recordsBranchLocation,
} from "./recordsBranch.js";

// Shared by the three record writers (`writeRecord.ts` for phases,
// `writeAuthoringRecord.ts` for headless authoring sessions,
// `writeDecisionRecord.ts` for decide sessions): destination policy, usage
// extraction, and the tree-only commit on the records branch.

export { RECORDS_BRANCH_NAME };

const RECORDS_BRANCH: BranchName = Result.getOrThrow(decodeBranchName(RECORDS_BRANCH_NAME));

export const RECORD_TRANSCRIPT_FILE = "output.jsonl";
const MANIFEST_FILE = "record.json";

/** Every record writer's outcome: written, or one of the three ways it writes nothing. */
export type RecordWriteResult =
  | {
      readonly kind: "written";
      readonly commitSha: string;
      readonly branch: string;
      readonly key: string;
      readonly shape: RecordShape;
      readonly fileCount: number;
      /** The records branch as read before the write: how it related to its remote tip. */
      readonly branchState: RecordsBranchReading;
      /** The sentence owed when the record was kept on a diverged or unrelated branch, else null. */
      readonly branchNote: string | null;
    }
  | RecordSkipped;

export type RecordSkipped =
  | { readonly kind: "records-off" }
  | { readonly kind: "deferred-destination"; readonly destination: "repo" }
  | {
      readonly kind: "refused";
      readonly reason: RecordsDestinationRefusalReason;
      readonly destination: RecordsDestination;
      readonly message: string;
      readonly remedy: string;
    };

export interface RecordDestinationInput {
  readonly repoRoot: string;
  /** The local records clone, required for a dedicated `repo` destination. */
  readonly recordsClonePath?: string | undefined;
  readonly records: ResolvedRecordsConfig;
  /** The remote the in-repo destination publishes to (`publish.remote`). */
  readonly publishRemote: string;
}

/**
 * Decide where a record's commit lands, or why none is written. Records off is
 * a total no-op. The commit lands on the source repo for an `in-repo`
 * destination, or on the local records clone for a dedicated `repo`
 * destination — and only once the destination policy allows it (spec §5.4):
 * detection guards the configured choice, it never picks one.
 */
export function resolveRecordDestination(
  input: RecordDestinationInput,
): Effect.Effect<
  { readonly kind: "write"; readonly repo: string; readonly remote: string } | RecordSkipped,
  never,
  GitHub
> {
  return Effect.gen(function* () {
    if (!input.records.enabled) return { kind: "records-off" } as const;

    // A dedicated repo destination writes to the local clone, which must
    // already exist by the time a phase runs — the run preflight
    // (recordsSync.ts) refuses the run before any phase spawns otherwise.
    // No clone path here is a caller bug, not a policy refusal, but degrades
    // to a deferred outcome rather than crashing the caller.
    if (input.records.destination.kind === "repo" && input.recordsClonePath === undefined) {
      return { kind: "deferred-destination", destination: "repo" } as const;
    }
    const { repo, remote } = recordsBranchLocation(input);

    // Visibility is only consulted for an in-repo destination with
    // transcripts on — a skeleton record is safe in-repo whatever the
    // visibility, and a dedicated repo is safe whatever the visibility, so
    // asking avoids a needless `gh` call in both of those cases.
    let visibility: VisibilityReading = { visibility: "unknown", ghError: null };
    if (input.records.transcript && input.records.destination.kind === "in-repo") {
      const github = yield* GitHub;
      visibility = yield* github
        .visibility(input.repoRoot)
        .pipe(
          Effect.orElseSucceed((): VisibilityReading => ({ visibility: "unknown", ghError: null })),
        );
    }
    const decision = decideRecordsDestination({
      transcript: input.records.transcript,
      destination: input.records.destination,
      visibility,
    });
    if (decision.kind === "refused") {
      return {
        kind: "refused",
        reason: decision.reason,
        destination: decision.destination,
        message: decision.message,
        remedy: decision.remedy,
      } as const;
    }
    return { kind: "write", repo, remote } as const;
  });
}

/**
 * `resolveRecordDestination` for a record no run preflight guards (a session's,
 * a review's): a dedicated clone that does not exist yet is deferred, not
 * failed, because `phax records sync` makes it.
 */
export function resolveUnguardedRecordDestination(
  input: RecordDestinationInput,
): Effect.Effect<
  { readonly kind: "write"; readonly repo: string; readonly remote: string } | RecordSkipped,
  FsError,
  FileSystem | GitHub
> {
  return Effect.gen(function* () {
    const destination = yield* resolveRecordDestination(input);
    if (destination.kind !== "write" || input.records.destination.kind !== "repo") {
      return destination;
    }
    const cloned = yield* (yield* FileSystem).exists(destination.repo);
    return cloned ? destination : ({ kind: "deferred-destination", destination: "repo" } as const);
  });
}

export interface CommitRecordTreeInput {
  /** The repository whose records branch receives the commit. */
  readonly repo: string;
  /** The remote whose last-fetched records branch the commit parents on. */
  readonly remote: string;
  /** The folder the record's artifacts are read from. */
  readonly folder: string;
  /** The record's key: the directory its files live under in the commit's tree. */
  readonly key: string;
  /** Folder-relative names of the artifacts the record carries. */
  readonly artifactPaths: readonly string[];
  /** The encoded manifest, written as `<key>/record.json`. */
  readonly manifest: unknown;
  readonly message: string;
  /**
   * Strings no recorded artifact may carry (a decision or authoring record's
   * provider session ids): each occurrence is replaced by `[session id withheld]`.
   */
  readonly redact?: readonly string[] | undefined;
}

const REDACTED_SESSION_ID = "[session id withheld]";

/** How many times a record write reads the branch and tries its compare-and-swap. */
const MAX_WRITE_ATTEMPTS = 3;

/** `writeTreeCommit` refused because the branch is no longer at the tip it read. */
function isStaleTipError(error: GitError): boolean {
  return error.command.startsWith("git update-ref");
}

/**
 * Write one record as one commit on `phax/records/v1` — the artifacts plus
 * the manifest under `<key>/` — without touching the working tree or index
 * (the tree-only plumbing drives a scratch index). The commit parents on the
 * remote tip when the local branch is missing or behind it, and on the local
 * tip otherwise (`recordParentFor`); the branch moves by one compare-and-swap.
 * When a concurrent writer moved the branch between the read and the swap, the
 * branch is read again and the record recommitted, up to three attempts.
 */
export function commitRecordTree(input: CommitRecordTreeInput): Effect.Effect<
  {
    readonly commitSha: string;
    readonly branch: string;
    readonly fileCount: number;
    /** The branch as read before the write that succeeded. */
    readonly branchState: RecordsBranchReading;
    /** `describeRecordWriteBranch` of that reading. */
    readonly branchNote: string | null;
  },
  GitError | FsError,
  FileSystem | Git
> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const git = yield* Git;

    const encoder = new TextEncoder();
    const files: { path: string; content: Uint8Array }[] = [];
    const redact = (input.redact ?? []).filter((value) => value.length > 0);
    for (const name of input.artifactPaths) {
      let text = yield* fs.readText(join(input.folder, name));
      for (const value of redact) text = text.replaceAll(value, REDACTED_SESSION_ID);
      files.push({ path: `${input.key}/${name}`, content: encoder.encode(text) });
    }
    files.push({
      path: `${input.key}/${MANIFEST_FILE}`,
      content: encoder.encode(`${JSON.stringify(input.manifest, null, 2)}\n`),
    });

    let attempt = 1;
    for (;;) {
      const branchState = yield* readRecordsBranch(input.repo, input.remote);
      const { parent, expectedTip } = recordParentFor(branchState);
      const written = yield* git
        .writeTreeCommit({
          repo: input.repo,
          branch: RECORDS_BRANCH,
          message: input.message,
          files,
          parent,
          expectedTip,
        })
        .pipe(Effect.result);
      if (Result.isSuccess(written)) {
        return {
          commitSha: written.success,
          branch: RECORDS_BRANCH_NAME,
          fileCount: files.length,
          branchState,
          branchNote: describeRecordWriteBranch(branchState, {
            localPath: input.repo,
            remote: input.remote,
          }),
        };
      }
      if (!isStaleTipError(written.failure)) return yield* Effect.fail(written.failure);
      if (attempt >= MAX_WRITE_ATTEMPTS) {
        // Said in phax's words: the raw `cannot lock ref … expected …` names no cause.
        return yield* Effect.fail(
          new GitError({
            ...written.failure,
            message: `the record is not written after ${MAX_WRITE_ATTEMPTS} attempts, because the records branch kept moving under other writers in \`${input.repo}\``,
          }),
        );
      }
      attempt += 1;
    }
  });
}

/**
 * Read a phase session's token usage from its provider-specific source:
 * Claude and codex carry it in `output.jsonl`, vibe keeps none there and
 * writes it in the `export.json` of each turn's `--output-dir`, beside the
 * turn's transcript, counting that turn only, so a vibe phase sums its turn,
 * its fix attempts and its handoff (`phaseSessionTranscripts`). Any failure to
 * read degrades to the explicitly unavailable variant — usage is never
 * reported as zero (spec §5.5).
 */
export function computeRecordUsage(input: {
  readonly provider: ProviderId;
  readonly folder: string;
  readonly sessionId: string | undefined;
}): Effect.Effect<TokenUsage, never, FileSystem> {
  return Effect.gen(function* () {
    if (input.provider !== "mistral-vibe") {
      return yield* computeSessionUsage({
        provider: input.provider,
        folder: input.folder,
        turns: [{ transcript: RECORD_TRANSCRIPT_FILE, sessionId: input.sessionId }],
      });
    }
    const fs = yield* FileSystem;
    const names = yield* fs.list(input.folder).pipe(Effect.orElseSucceed(() => []));
    const transcripts = phaseSessionTranscripts(names);
    if (transcripts.length === 0) return UNAVAILABLE_TOKEN_USAGE;
    return yield* computeSessionUsage({
      provider: input.provider,
      folder: input.folder,
      turns: transcripts.map((transcript) => ({ transcript, sessionId: input.sessionId })),
    });
  });
}

/** One turn of a session: the transcript file it wrote and the session id it reported. */
interface SessionTurn {
  /** Folder-relative name of the turn's transcript (`output.jsonl`, `retry-output.jsonl`). */
  readonly transcript: string;
  readonly sessionId: string | undefined;
}

/**
 * A session's token usage over every turn it ran (the first run and, for a
 * retried authoring session, its resume). Claude and codex report each
 * invocation's usage in that turn's transcript, vibe in the `export.json` of
 * that turn's export directory (`vibeExportFileOf`), whose usage counts that
 * turn only: the turns are summed field by field, never deduplicated by
 * session id. When any turn's usage cannot be read the whole is unavailable,
 * never a partial count shown as a total.
 */
export function computeSessionUsage(input: {
  readonly provider: ProviderId;
  readonly folder: string;
  readonly turns: readonly SessionTurn[];
}): Effect.Effect<TokenUsage, never, FileSystem> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem;
    const { provider } = input;
    const counted: ProviderTokenUsage[] = [];
    if (provider === "claude-code" || provider === "codex-cli") {
      for (const turn of input.turns) {
        const usage = yield* readTranscriptUsage(fs, provider, join(input.folder, turn.transcript));
        if (usage === undefined) return UNAVAILABLE_TOKEN_USAGE;
        counted.push(usage);
      }
    } else {
      for (const turn of input.turns) {
        const usage = yield* readVibeExportUsage(fs, join(input.folder, turn.transcript));
        if (usage === undefined) return UNAVAILABLE_TOKEN_USAGE;
        counted.push(usage);
      }
    }
    let usage: ProviderTokenUsage | undefined = counted[0];
    for (const next of counted.slice(1)) {
      usage = usage === undefined ? undefined : addUsage(usage, next);
    }
    return usage === undefined ? UNAVAILABLE_TOKEN_USAGE : { available: true as const, usage };
  });
}

/** One transcript's usage as its provider reports it, or undefined when it cannot be read. */
function readTranscriptUsage(
  fs: FileSystemOps,
  provider: "claude-code" | "codex-cli",
  outputPath: string,
): Effect.Effect<ProviderTokenUsage | undefined> {
  return Effect.gen(function* () {
    const exists = yield* fs.exists(outputPath).pipe(Effect.orElseSucceed(() => false));
    if (!exists) return undefined;
    const text = yield* fs.readText(outputPath).pipe(Effect.orElseSucceed(() => ""));
    const lines = text.split("\n");
    return provider === "claude-code" ? extractClaudeUsage(lines) : extractCodexUsage(lines);
  });
}

/** One Vibe turn's usage from the `export.json` beside its transcript, or undefined when it cannot be read. */
function readVibeExportUsage(
  fs: FileSystemOps,
  transcriptPath: string,
): Effect.Effect<ProviderTokenUsage | undefined> {
  return Effect.gen(function* () {
    const text = yield* fs
      .readText(vibeExportFileOf(transcriptPath))
      .pipe(Effect.orElseSucceed(() => undefined));
    return text === undefined ? undefined : extractVibeExportUsage(text);
  });
}

/** Two turns' usage summed field by field; undefined when they come from different providers. */
function addUsage(a: ProviderTokenUsage, b: ProviderTokenUsage): ProviderTokenUsage | undefined {
  if (a.provider === "claude-code" && b.provider === "claude-code") {
    return {
      provider: "claude-code",
      inputTokens: a.inputTokens + b.inputTokens,
      cacheCreationInputTokens: a.cacheCreationInputTokens + b.cacheCreationInputTokens,
      cacheReadInputTokens: a.cacheReadInputTokens + b.cacheReadInputTokens,
      outputTokens: a.outputTokens + b.outputTokens,
      totalCostUsd: a.totalCostUsd + b.totalCostUsd,
    };
  }
  if (a.provider === "codex-cli" && b.provider === "codex-cli") {
    return {
      provider: "codex-cli",
      inputTokens: a.inputTokens + b.inputTokens,
      cachedInputTokens: a.cachedInputTokens + b.cachedInputTokens,
      outputTokens: a.outputTokens + b.outputTokens,
      reasoningOutputTokens: a.reasoningOutputTokens + b.reasoningOutputTokens,
    };
  }
  if (a.provider === "mistral-vibe" && b.provider === "mistral-vibe") {
    return {
      provider: "mistral-vibe",
      inputTokens: a.inputTokens + b.inputTokens,
      cachedInputTokens: a.cachedInputTokens + b.cachedInputTokens,
      outputTokens: a.outputTokens + b.outputTokens,
      costUsd: a.costUsd + b.costUsd,
    };
  }
  return undefined;
}
