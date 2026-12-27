// The frozen 0.45.0 shape of `revision-record-manifest`: the `record.json`
// phax 0.45.0 through 0.52.x wrote for a revise writer session, `$schema`
// first. It is the 0.38.0 shape with the session's `routing` (the model asked
// for, the route and the relationship) right after `effort`. It records no
// doctrine: it does not name the doctrine sources the session followed. Never
// edit this module: packages/schemas/history.lock.json pins its bytes. In
// phax, only src/schemas/persisted.ts may import it. The schemas package lists
// it as the format's 0.45.0 release.
import { Schema } from "effect";

// `Schema.isPattern` whose JSON Schema is the RegExp's source, whatever its
// flags: Effect 4 exports a pattern only for a RegExp with the `u` flag.
function isExportedPattern(regExp: RegExp, annotations?: Schema.Annotations.Filter) {
  return Schema.isPattern(regExp, {
    toJsonSchema: () => ({ pattern: regExp.source }),
    ...annotations,
  });
}

const SchemaUrlSchema = Schema.String.check(
  isExportedPattern(
    /^https:\/\/docs\.phax\.run\/schemas\/revision-record-manifest\/(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\.json$/,
  ),
).pipe(
  Schema.annotate({
    description:
      "The revision-record-manifest format's shape, named by the phax release that last changed it (not necessarily the release that wrote this file): https://docs.phax.run/schemas/revision-record-manifest/<X.Y.Z>.json",
  }),
);

const ProviderIdSchema = Schema.Union([
  Schema.Literal("claude-code"),
  Schema.Literal("codex-cli"),
  Schema.Literal("mistral-vibe"),
]);

const RecordShapeSchema = Schema.Union([Schema.Literal("full"), Schema.Literal("skeleton")]);

const ClaudeTokenUsageSchema = Schema.Struct({
  provider: Schema.Literal("claude-code"),
  inputTokens: Schema.Number,
  cacheCreationInputTokens: Schema.Number,
  cacheReadInputTokens: Schema.Number,
  outputTokens: Schema.Number,
  totalCostUsd: Schema.Number,
});

const CodexTokenUsageSchema = Schema.Struct({
  provider: Schema.Literal("codex-cli"),
  inputTokens: Schema.Number,
  cachedInputTokens: Schema.Number,
  outputTokens: Schema.Number,
  reasoningOutputTokens: Schema.Number,
});

const VibeTokenUsageSchema = Schema.Struct({
  provider: Schema.Literal("mistral-vibe"),
  inputTokens: Schema.Number,
  cachedInputTokens: Schema.Number,
  outputTokens: Schema.Number,
  costUsd: Schema.Number,
});

const ProviderTokenUsageSchema = Schema.Union([
  ClaudeTokenUsageSchema,
  CodexTokenUsageSchema,
  VibeTokenUsageSchema,
]);

const TokenUsageSchema = Schema.Union([
  Schema.Struct({ available: Schema.Literal(true), usage: ProviderTokenUsageSchema }),
  Schema.Struct({ available: Schema.Literal(false) }),
]);

const RouteRelationshipSchema = Schema.Literals([
  "exact",
  "equivalent",
  "upgrade",
  "fallback",
  "downgrade",
  "no_equivalent",
]);

const ModelAtEffortSchema = Schema.Struct({
  model: Schema.NonEmptyString,
  effort: Schema.NonEmptyString,
});

const RouteSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("direct") }),
  Schema.Struct({
    kind: Schema.Literal("anchor"),
    anchor: ModelAtEffortSchema,
    toAnchor: RouteRelationshipSchema,
    fromAnchor: RouteRelationshipSchema,
  }),
]);

const SelectedSchema = Schema.Struct({
  provider: Schema.Literals(["claude-code", "codex-cli", "mistral-vibe"]),
  model: Schema.NonEmptyString,
  effort: Schema.NonEmptyString,
});

const RoutingRecordSchema = Schema.Struct({
  requested: ModelAtEffortSchema,
  route: RouteSchema,
  selected: SelectedSchema,
  relationship: RouteRelationshipSchema,
});

const RevisionFailureSchema = Schema.Literals([
  "network",
  "rate-limit",
  "usage-limit",
  "not-authenticated",
  "provider-error",
  "max-turns",
  "killed",
  "unknown",
  "answer-refused",
  "artifact-changed",
  "commit-failed",
]);

const RevisionRequesterSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("operator"), name: Schema.NonEmptyString }),
  Schema.Struct({ kind: Schema.Literal("machine"), grant: Schema.NonEmptyString }),
]);

const revisionFields = {
  kind: Schema.Literal("revision"),
  // `phaxRefusalLabel` names the pattern in a refusal (`Expected RevisionId`), as
  // src/schemas/refusal/adapter.ts's `refusalLabel` does for the shape phax wrote.
  revisionId: Schema.String.check(
    isExportedPattern(/^[^/\s]+\/\d{2,}$/, { phaxRefusalLabel: "RevisionId" }),
  ).pipe(Schema.annotate({ description: "`<authoringId>/<NN>`, the Revision-Id trailer." })),
  artifact: Schema.NonEmptyString,
  artifactKind: Schema.Literals(["spec", "plan"]),
  session: Schema.Literals(["new", "resumed-authoring"]),
  requester: RevisionRequesterSchema,
  newQuestions: Schema.Array(Schema.NonEmptyString),
  sourceSha: Schema.NonEmptyString,
  shape: RecordShapeSchema,
  provider: ProviderIdSchema,
  model: Schema.NonEmptyString,
  requestedModel: Schema.NonEmptyString,
  effort: Schema.NonEmptyString,
  routing: RoutingRecordSchema,
  usage: TokenUsageSchema,
};

export const RevisionRecordManifestV0_45_0Schema = Schema.Union([
  Schema.Struct({
    $schema: SchemaUrlSchema,
    ...revisionFields,
    outcome: Schema.Literal("committed"),
    commit: Schema.NonEmptyString,
  }),
  Schema.Struct({
    $schema: SchemaUrlSchema,
    ...revisionFields,
    outcome: Schema.Literal("unchanged"),
    commit: Schema.Null,
  }),
  Schema.Struct({
    $schema: SchemaUrlSchema,
    ...revisionFields,
    outcome: Schema.Literal("failed"),
    commit: Schema.Null,
    failure: RevisionFailureSchema,
  }),
]);

export type RevisionRecordManifestV0_45_0 = Schema.Schema.Type<
  typeof RevisionRecordManifestV0_45_0Schema
>;

export const decodeRevisionRecordManifestV0_45_0 = Schema.decodeUnknownResult(
  RevisionRecordManifestV0_45_0Schema,
  { onExcessProperty: "error", reportInput: true },
);
