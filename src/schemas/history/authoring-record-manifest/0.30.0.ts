// The frozen 0.30.0 shape of `authoring-record-manifest`: the `record.json`
// phax 0.30.0 through 0.45.x wrote for a headless authoring session, `$schema`
// first. It is the 0.23.0 shape with a Vibe usage counted from the turns'
// `export.json`: input, cached input and output tokens and a cost. It records
// no routing. Never edit this module: packages/schemas/history.lock.json pins
// its bytes. In phax, only src/schemas/persisted.ts may import it. The schemas
// package lists it as the format's 0.30.0 release.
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
    /^https:\/\/docs\.phax\.run\/schemas\/authoring-record-manifest\/(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\.json$/,
  ),
).pipe(
  Schema.annotate({
    description:
      "The authoring-record-manifest format's shape, named by the phax release that last changed it (not necessarily the release that wrote this file): https://docs.phax.run/schemas/authoring-record-manifest/<X.Y.Z>.json",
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

export const AuthoringRecordManifestV0_30_0Schema = Schema.Struct({
  $schema: SchemaUrlSchema,
  kind: Schema.Literal("authoring"),
  authoringId: Schema.NonEmptyString,
  artifact: Schema.NonEmptyString,
  artifactKind: Schema.Literals(["spec", "plan"]),
  shape: RecordShapeSchema,
  sourceSha: Schema.optional(Schema.NonEmptyString),
  provider: ProviderIdSchema,
  model: Schema.NonEmptyString,
  effort: Schema.NonEmptyString,
  outcome: Schema.Literals(["committed", "failed"]),
  retry: Schema.Literals(["none", "retried"]),
  usage: TokenUsageSchema,
});

export type AuthoringRecordManifestV0_30_0 = Schema.Schema.Type<
  typeof AuthoringRecordManifestV0_30_0Schema
>;

export const decodeAuthoringRecordManifestV0_30_0 = Schema.decodeUnknownResult(
  AuthoringRecordManifestV0_30_0Schema,
  { onExcessProperty: "error", reportInput: true },
);
