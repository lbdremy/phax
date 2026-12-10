// The frozen pre-schema shape of `agent-binding`: the version 1 agent binding
// phax wrote in each phase folder from the first session-bound phase until the
// release that stamps it with `$schema`. Never edit this module:
// packages/schemas/history.lock.json pins its bytes. In phax, only
// src/schemas/persisted.ts may import it. The schemas package re-exports its
// schema and type.
import { Schema } from "effect";

// `Schema.isPattern` whose JSON Schema is the RegExp's source, whatever its
// flags: Effect 4 exports a pattern only for a RegExp with the `u` flag.
function isExportedPattern(regExp: RegExp) {
  return Schema.isPattern(regExp, { toJsonSchema: () => ({ pattern: regExp.source }) });
}

// The phase ids phax wrote in an agent binding without `$schema`.
const PhaseIdSchema = Schema.String.check(isExportedPattern(/^phase-\d{2}$/));

// The provider ids phax wrote in an agent binding without `$schema`.
const ProviderIdSchema = Schema.Union([
  Schema.Literal("claude-code"),
  Schema.Literal("codex-cli"),
  Schema.Literal("mistral-vibe"),
]);

// The session adapters phax wrote in an agent binding without `$schema`.
const AdapterSchema = Schema.Union([
  Schema.Literal("claude"),
  Schema.Literal("codex"),
  Schema.Literal("mistral"),
]);

// The binding statuses phax wrote in an agent binding without `$schema`.
const BindingStatusSchema = Schema.Union([
  Schema.Literal("launching"),
  Schema.Literal("running"),
  Schema.Literal("awaiting_manual_review"),
  Schema.Literal("failed"),
  Schema.Literal("completed"),
  Schema.Literal("archived"),
]);

export const AgentBindingPreSchemaSchema = Schema.Struct({
  version: Schema.Literal(1),
  shortName: Schema.NonEmptyString,
  runId: Schema.NonEmptyString,
  phaseId: PhaseIdSchema,
  phaseIndex: Schema.Number,
  phaseName: Schema.NonEmptyString,
  provider: ProviderIdSchema,
  adapter: AdapterSchema,
  model: Schema.NonEmptyString,
  effort: Schema.NonEmptyString,
  sessionId: Schema.NullOr(Schema.NonEmptyString),
  sessionHandle: Schema.NullOr(Schema.NonEmptyString),
  worktreePath: Schema.NonEmptyString,
  cwd: Schema.NonEmptyString,
  launchedAt: Schema.NonEmptyString,
  status: BindingStatusSchema,
});

export type AgentBindingPreSchema = Schema.Schema.Type<typeof AgentBindingPreSchemaSchema>;

// Extra keys are ignored, as phax's reader before `$schema` ignored them.
export const decodeAgentBindingPreSchema = Schema.decodeUnknownResult(
  AgentBindingPreSchemaSchema,
  { reportInput: true },
);
