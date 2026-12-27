// The frozen 0.34.0 shape of `decision-record-manifest`: the record.json phax
// 0.34.0 through 0.52.x wrote for a decide session, `$schema` first, per mode:
// `interactive` keeps committed, declined, undecided and failed; `verdicts`
// admits committed and failed and names the model asked for. A failed record
// names its `failure`, one of eleven kinds (`not-authenticated` joins the ten
// of 0.30.0). A Vibe session's usage is its input, cached input and output
// tokens and its cost. Its doctrine sources are a `skill` (bundled or project,
// by name) or a `file`, each with a `fingerprint`: the shape before the record
// named `default`, `project` and `file` sources with a `sha256`.
// Never edit this module: packages/schemas/history.lock.json pins its bytes. In
// phax, only src/schemas/persisted.ts may import it; the schemas package lists
// it as the format's 0.34.0 release.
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
    /^https:\/\/docs\.phax\.run\/schemas\/decision-record-manifest\/(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\.json$/,
  ),
).pipe(
  Schema.annotate({
    description:
      "The decision-record-manifest format's shape, named by the phax release that last changed it (not necessarily the release that wrote this file): https://docs.phax.run/schemas/decision-record-manifest/<X.Y.Z>.json",
  }),
);

const ProviderIdSchema = Schema.Union([
  Schema.Literal("claude-code"),
  Schema.Literal("codex-cli"),
  Schema.Literal("mistral-vibe"),
]);

const RecordShapeSchema = Schema.Union([Schema.Literal("full"), Schema.Literal("skeleton")]);

const TokenUsageSchema = Schema.Union([
  Schema.Struct({
    available: Schema.Literal(true),
    usage: Schema.Union([
      Schema.Struct({
        provider: Schema.Literal("claude-code"),
        inputTokens: Schema.Number,
        cacheCreationInputTokens: Schema.Number,
        cacheReadInputTokens: Schema.Number,
        outputTokens: Schema.Number,
        totalCostUsd: Schema.Number,
      }),
      Schema.Struct({
        provider: Schema.Literal("codex-cli"),
        inputTokens: Schema.Number,
        cachedInputTokens: Schema.Number,
        outputTokens: Schema.Number,
        reasoningOutputTokens: Schema.Number,
      }),
      Schema.Struct({
        provider: Schema.Literal("mistral-vibe"),
        inputTokens: Schema.Number,
        cachedInputTokens: Schema.Number,
        outputTokens: Schema.Number,
        costUsd: Schema.Number,
      }),
    ]),
  }),
  Schema.Struct({ available: Schema.Literal(false) }),
]);

const DecisionFailureSchema = Schema.Literals([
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

// The refusal label phax's refusal adapter reads off a pattern check (`Expected Sha256,
// actual …`), written out here because a frozen module imports only effect.
const refusalLabel = (label: string) => ({ phaxRefusalLabel: label });

const FingerprintSchema = Schema.String.check(
  isExportedPattern(/^[0-9a-f]{64}$/, refusalLabel("Sha256")),
).pipe(Schema.annotate({ description: "The sha256 hex of the source's text." }));

const DoctrineSourceSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("skill"),
    name: Schema.NonEmptyString,
    source: Schema.Literals(["bundled", "project"]),
    fingerprint: FingerprintSchema,
  }),
  Schema.Struct({
    kind: Schema.Literal("file"),
    path: Schema.NonEmptyString,
    fingerprint: FingerprintSchema,
  }),
]);

const CountSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const decisionRecordManifestFields = {
  kind: Schema.Literal("decision"),
  decisionId: Schema.String.check(
    isExportedPattern(/^[^/\s]+\/\d{2,}$/, refusalLabel("DecisionId")),
  ).pipe(Schema.annotate({ description: "`<stamp>-<slug>/<NN>`, the Decision-Id trailer." })),
  artifact: Schema.NonEmptyString,
  artifactKind: Schema.Literals(["spec", "plan"]),
  session: Schema.Literals(["new", "resumed-authoring"]),
  doctrine: Schema.Array(DoctrineSourceSchema),
  questions: Schema.Array(Schema.NonEmptyString),
  arbitrated: CountSchema,
  departed: CountSchema,
  sourceSha: Schema.NonEmptyString,
  shape: RecordShapeSchema,
  provider: ProviderIdSchema,
  model: Schema.NonEmptyString,
  effort: Schema.NonEmptyString,
};

const usageField = { usage: TokenUsageSchema };

const requestedModelField = { requestedModel: Schema.NonEmptyString };

const InteractiveCommittedFields = {
  ...decisionRecordManifestFields,
  mode: Schema.Literal("interactive"),
  outcome: Schema.Literal("committed"),
  commit: Schema.NonEmptyString,
  ...usageField,
};

const InteractiveUnsettledFields = {
  ...decisionRecordManifestFields,
  mode: Schema.Literal("interactive"),
  outcome: Schema.Literals(["declined", "undecided"]),
  commit: Schema.Null,
  ...usageField,
};

const InteractiveFailedFields = {
  ...decisionRecordManifestFields,
  mode: Schema.Literal("interactive"),
  outcome: Schema.Literal("failed"),
  commit: Schema.Null,
  failure: DecisionFailureSchema,
  ...usageField,
};

const VerdictsCommittedFields = {
  ...decisionRecordManifestFields,
  ...requestedModelField,
  mode: Schema.Literal("verdicts"),
  outcome: Schema.Literal("committed"),
  commit: Schema.NonEmptyString,
  ...usageField,
};

const VerdictsFailedFields = {
  ...decisionRecordManifestFields,
  ...requestedModelField,
  mode: Schema.Literal("verdicts"),
  outcome: Schema.Literal("failed"),
  commit: Schema.Null,
  failure: DecisionFailureSchema,
  ...usageField,
};

export const DecisionRecordManifestV0_34_0Schema = Schema.Union([
  Schema.Struct({ $schema: SchemaUrlSchema, ...InteractiveCommittedFields }),
  Schema.Struct({ $schema: SchemaUrlSchema, ...InteractiveUnsettledFields }),
  Schema.Struct({ $schema: SchemaUrlSchema, ...InteractiveFailedFields }),
  Schema.Struct({ $schema: SchemaUrlSchema, ...VerdictsCommittedFields }),
  Schema.Struct({ $schema: SchemaUrlSchema, ...VerdictsFailedFields }),
]);

export type DecisionRecordManifestV0_34_0 = Schema.Schema.Type<
  typeof DecisionRecordManifestV0_34_0Schema
>;

export const decodeDecisionRecordManifestV0_34_0 = Schema.decodeUnknownResult(
  DecisionRecordManifestV0_34_0Schema,
  { onExcessProperty: "error", reportInput: true },
);
