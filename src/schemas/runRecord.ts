import { Schema, type Types } from "effect";
import { PhaseModeSchema } from "./phaxPlan.js";
import { ProviderIdSchema, type ProviderId } from "./providerId.js";
import { schemaUrlField } from "./schemaUrl.js";
import { refusalLabel } from "./refusal/adapter.js";
import { SafeSessionIdSchema } from "./sessionId.js";
import { FullCommitShaSchema } from "./status.js";
import { RecordedSurfaceSchema } from "./surface.js";
import { isExportedPattern } from "./strictString.js";

/**
 * Full = skeleton plus `output.jsonl`. Skeleton is produced both when the
 * transcript is turned off and when the provider produced no transcript.
 */
export const RecordShapeSchema = Schema.Union([Schema.Literal("full"), Schema.Literal("skeleton")]);

export type RecordShape = Schema.Schema.Type<typeof RecordShapeSchema>;

/**
 * Mirrors spec §5.1's own wording for how a phase ends: committed, or one of
 * the three ways it can end without a commit (failed, abandoned, interrupted).
 */
export const RecordPhaseOutcomeSchema = Schema.Union([
  Schema.Literal("committed"),
  Schema.Literal("failed"),
  Schema.Literal("abandoned"),
  Schema.Literal("interrupted"),
]);

export type RecordPhaseOutcome = Schema.Schema.Type<typeof RecordPhaseOutcomeSchema>;

const ClaudeTokenUsageSchema = Schema.Struct({
  provider: Schema.Literal("claude-code"),
  inputTokens: Schema.Number,
  cacheCreationInputTokens: Schema.Number,
  cacheReadInputTokens: Schema.Number,
  outputTokens: Schema.Number,
  totalCostUsd: Schema.Number,
});

export type ClaudeTokenUsage = Schema.Schema.Type<typeof ClaudeTokenUsageSchema>;

const CodexTokenUsageSchema = Schema.Struct({
  provider: Schema.Literal("codex-cli"),
  inputTokens: Schema.Number,
  cachedInputTokens: Schema.Number,
  outputTokens: Schema.Number,
  reasoningOutputTokens: Schema.Number,
});

export type CodexTokenUsage = Schema.Schema.Type<typeof CodexTokenUsageSchema>;

/**
 * vibe carries no usage in its transcript stream; it is the sum over the
 * `export.json` each headless turn writes into its `--output-dir` (see
 * `vibeExportFileOf` in `src/domain/records/usage.ts`).
 */
const VibeTokenUsageSchema = Schema.Struct({
  provider: Schema.Literal("mistral-vibe"),
  inputTokens: Schema.Number,
  cachedInputTokens: Schema.Number,
  outputTokens: Schema.Number,
  costUsd: Schema.Number,
});

export type VibeTokenUsage = Schema.Schema.Type<typeof VibeTokenUsageSchema>;

const ProviderTokenUsageSchema = Schema.Union([
  ClaudeTokenUsageSchema,
  CodexTokenUsageSchema,
  VibeTokenUsageSchema,
]);

export type ProviderTokenUsage = Schema.Schema.Type<typeof ProviderTokenUsageSchema>;

/**
 * Token usage is a declared-optional value, not a number that defaults to
 * zero: reporting an unavailable usage as `0` is the failure this shape
 * exists to prevent (spec §5.5).
 */
export const TokenUsageSchema = Schema.Union([
  Schema.Struct({ available: Schema.Literal(true), usage: ProviderTokenUsageSchema }),
  Schema.Struct({ available: Schema.Literal(false) }),
]);

export type TokenUsage = Schema.Schema.Type<typeof TokenUsageSchema>;

export const UNAVAILABLE_TOKEN_USAGE: TokenUsage = { available: false };

/**
 * A token usage as a frozen shape recorded it, or as the current shape does.
 * A frozen Vibe usage is told apart by its `sessionCostUsd`: whatever else it
 * counted (tool calls), it is not the current Vibe usage.
 */
export type FrozenTokenUsage =
  | { readonly available: false }
  | {
      readonly available: true;
      readonly usage:
        | ClaudeTokenUsage
        | CodexTokenUsage
        | VibeTokenUsage
        | { readonly provider: "mistral-vibe"; readonly sessionCostUsd: number };
    };

/**
 * Lifts a token usage a frozen shape recorded to the current one. Claude Code
 * and Codex usage, and a current Vibe usage, are kept as recorded. A frozen
 * Vibe usage counted a whole session from its `meta.json`, which no current
 * reader can reproduce, so it lifts to unavailable.
 */
export function liftFrozenTokenUsage(usage: FrozenTokenUsage): TokenUsage {
  if (!usage.available) return usage;
  const recorded = usage.usage;
  if ("sessionCostUsd" in recorded) return UNAVAILABLE_TOKEN_USAGE;
  return { available: true, usage: recorded };
}

const PhaseIdSchema = Schema.String.check(
  isExportedPattern(/^phase-\d{2}$/, refusalLabel("PhaseId")),
);

/**
 * The phase's role in an acceptance pair: null when it is in none;
 * `acceptance` for the phase that writes the tests, naming the phase that
 * passes them; `passing` for the phase that passes them, naming the
 * acceptance phase.
 */
export const RecordAcceptanceRoleSchema = Schema.NullOr(
  Schema.Union([
    Schema.Struct({ role: Schema.Literal("acceptance"), passedBy: PhaseIdSchema }),
    Schema.Struct({ role: Schema.Literal("passing"), acceptancePhase: PhaseIdSchema }),
  ]),
);

export type RecordAcceptanceRole = Schema.Schema.Type<typeof RecordAcceptanceRoleSchema>;

const RecordClosedBySchema = Schema.Struct({
  name: Schema.NonEmptyString,
  email: Schema.NonEmptyString,
}).annotate({
  description: "The git identity of the checkout that closed the stop.",
});

/** How a recorded session's transcript came out at the close: its digest, never its content. */
const RecordTranscriptSchema = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("captured"),
    sha256: Schema.String.check(isExportedPattern(/^[0-9a-f]{64}$/, refusalLabel("Sha256"))).pipe(
      Schema.annotate({ description: "The sha256 of the transcript copy's bytes." }),
    ),
  }),
  Schema.Struct({
    status: Schema.Literal("missing"),
    reason: Schema.Literals(["not-found", "unreadable"]),
    detail: Schema.NonEmptyString,
  }),
]);

/** A session the stop recorded: the builder, a first turn that answered, or a `--new-session` one. */
const RecordStopSessionSchema = Schema.Struct({
  provider: ProviderIdSchema,
  model: Schema.NonEmptyString,
  effort: Schema.NonEmptyString,
  sessionId: SafeSessionIdSchema,
  origin: Schema.Literals(["first-turn", "new-session", "builder"]),
  transcript: RecordTranscriptSchema,
});

export type RecordStopSession = Schema.Schema.Type<typeof RecordStopSessionSchema>;

const stopRecordFields = {
  closedBy: RecordClosedBySchema,
  sessions: Schema.Array(RecordStopSessionSchema),
};

/**
 * The phase's stop: null for a phase that never stopped, else its cause, its
 * outcome, who closed it and its recorded sessions. Only a held close that
 * corrected something names its review commit.
 */
export const RecordStopSchema = Schema.NullOr(
  Schema.Union([
    Schema.Struct({
      cause: Schema.Literal("declared"),
      outcome: Schema.Literal("corrected"),
      ...stopRecordFields,
    }),
    Schema.Struct({
      cause: Schema.Literal("declared"),
      outcome: Schema.Literal("unchanged"),
      ...stopRecordFields,
    }),
    Schema.Struct({
      cause: Schema.Literal("held"),
      outcome: Schema.Literal("corrected"),
      reviewCommit: FullCommitShaSchema,
      ...stopRecordFields,
    }),
    Schema.Struct({
      cause: Schema.Literal("held"),
      outcome: Schema.Literal("unchanged"),
      ...stopRecordFields,
    }),
  ]),
);

export type RecordStop = Schema.Schema.Type<typeof RecordStopSchema>;

/**
 * Whether the operator's user-level provider configuration (settings, user
 * skills, plugins, memory) was loaded for the phase's headless sessions:
 * `excluded` when they ran project-only, `loaded` otherwise.
 */
const UserConfigSchema = Schema.Literals(["excluded", "loaded"]).annotate({
  description:
    "Whether the operator's user-level provider configuration was loaded for the phase's headless sessions.",
});

export type UserConfig = Schema.Schema.Type<typeof UserConfigSchema>;

/**
 * The id of the gate profile that gated the phase's run, or null for a record
 * written before phax recorded it. phax always writes a string.
 */
const GateProfileSchema = Schema.NullOr(Schema.NonEmptyString).annotate({
  description:
    "The id of the gate profile that gated the phase's run, or null for a record written before phax recorded it. phax always writes a string.",
});

/**
 * The finish the phase's run applied: its id, null for a run without
 * `--finish`. The whole value is null for a record written before phax
 * recorded it. phax always writes an object.
 */
const RecordFinishSchema = Schema.NullOr(
  Schema.Struct({ id: Schema.NullOr(Schema.NonEmptyString) }),
).annotate({
  description:
    "The finish the phase's run applied: its id, or null for a run without --finish. Null for a record written before phax recorded it; phax always writes an object.",
});

/**
 * A phase manifest of the frozen 0.43.0 shape, which recorded no `finish`,
 * with `finish: null` (not recorded) right after `gateProfile`: phax did not
 * record the finish then, and none is ever guessed.
 */
export function withUnrecordedFinish(
  manifest: Omit<RunRecordManifest, "finish">,
): RunRecordManifest {
  const {
    runId,
    phaseId,
    shape,
    sourceSha,
    model,
    effort,
    provider,
    userConfig,
    gateProfile,
    ...tail
  } = manifest;
  return {
    runId,
    phaseId,
    shape,
    ...(sourceSha !== undefined ? { sourceSha } : {}),
    model,
    effort,
    provider,
    userConfig,
    gateProfile,
    finish: null,
    ...tail,
  };
}

/**
 * A phase manifest of a frozen shape below 0.43.0, which recorded neither
 * `gateProfile` nor `finish`, with `gateProfile: null` and `finish: null`
 * (not recorded) right after `userConfig`: phax did not record them then, and
 * none is ever guessed.
 */
export function withUnrecordedGateProfile(
  manifest: Omit<RunRecordManifest, "gateProfile" | "finish">,
): RunRecordManifest {
  // withUnrecordedFinish rebuilds the keys in order, `gateProfile` right after `userConfig`.
  return withUnrecordedFinish({ ...manifest, gateProfile: null });
}

/**
 * A phase manifest of a frozen shape, which recorded no `userConfig`, with
 * `userConfig: "loaded"` inserted right after `provider`: every phax before
 * the field loaded the user layer for every provider.
 */
export function withLoadedUserConfig<const T extends { readonly provider: ProviderId }>(
  manifest: T,
): T & { readonly userConfig: "loaded" } {
  const entries = Object.entries(manifest).flatMap(([key, value]): [string, unknown][] =>
    key === "provider"
      ? [
          [key, value],
          ["userConfig", "loaded"],
        ]
      : [[key, value]],
  );
  return Object.fromEntries(entries) as T & { readonly userConfig: "loaded" };
}

/**
 * The record manifest (`record.json`): everything about a phase's record
 * except the artifacts it carries. The source sha is a back-reference that
 * may go stale (rebase, squash merge) and is absent for a phase that never
 * committed — it is never the record's address, which is `runId` + `phaseId`.
 */
const runRecordManifestFields = {
  runId: Schema.NonEmptyString,
  phaseId: Schema.NonEmptyString,
  shape: RecordShapeSchema,
  sourceSha: Schema.optional(Schema.NonEmptyString),
  model: Schema.NonEmptyString,
  effort: Schema.NonEmptyString,
  provider: ProviderIdSchema,
  userConfig: UserConfigSchema,
  gateProfile: GateProfileSchema,
  finish: RecordFinishSchema,
  outcome: RecordPhaseOutcomeSchema,
  usage: TokenUsageSchema,
  verifiedSurfaces: Schema.Array(RecordedSurfaceSchema),
  acceptance: RecordAcceptanceRoleSchema,
  mode: PhaseModeSchema,
  stop: RecordStopSchema,
};

/** A phase record manifest in memory: never a `version`, never a `$schema`. */
export type RunRecordManifest = Types.Simplify<Schema.Struct.Type<typeof runRecordManifestFields>>;

/**
 * A phase record's `record.json` as phax writes it: `$schema` first, then the
 * manifest's fields. Unknown keys are rejected.
 */
export const RunRecordManifestFileSchema = Schema.Struct({
  $schema: schemaUrlField("phase-record-manifest"),
  ...runRecordManifestFields,
});

export type RunRecordManifestFile = Schema.Schema.Type<typeof RunRecordManifestFileSchema>;

export const decodeRunRecordManifestFile = Schema.decodeUnknownResult(RunRecordManifestFileSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

export const encodeRunRecordManifest = Schema.encodeSync(RunRecordManifestFileSchema);
