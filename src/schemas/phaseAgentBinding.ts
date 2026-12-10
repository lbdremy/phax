// The `agent-binding` document: `<run folder>/<phase-id>/agent-binding.json`,
// the record of the agent session a phase runs in (provider, adapter, model,
// session id and status), written when the phase launches and patched as the
// session moves. Written with `$schema` and no `version`; any key it does not
// name is refused. A file written before `$schema` is read by the frozen
// pre-schema module, through the bridge (src/schemas/persisted.ts) only.
import { Schema } from "effect";
import { ProviderIdSchema } from "./providerId.js";
import { refusalLabel } from "./refusal/adapter.js";
import { schemaUrlField } from "./schemaUrl.js";
import { isExportedPattern } from "./strictString.js";

const AdapterSchema = Schema.Union([
  Schema.Literal("claude"),
  Schema.Literal("codex"),
  Schema.Literal("mistral"),
]);

const BindingStatusSchema = Schema.Union([
  Schema.Literal("launching"),
  Schema.Literal("running"),
  Schema.Literal("awaiting_manual_review"),
  Schema.Literal("failed"),
  Schema.Literal("completed"),
  Schema.Literal("archived"),
]);

/** The binding in memory, with neither `$schema` nor `version`: also `phax session-info --json`'s `binding`. */
export const PhaseAgentBindingSchema = Schema.Struct({
  shortName: Schema.NonEmptyString,
  runId: Schema.NonEmptyString,
  phaseId: Schema.NonEmptyString.check(isExportedPattern(/^phase-\d{2}$/, refusalLabel("PhaseId"))),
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

export type PhaseAgentBinding = Schema.Schema.Type<typeof PhaseAgentBindingSchema>;

export const AgentBindingFileSchema = Schema.Struct({
  $schema: schemaUrlField("agent-binding"),
  ...PhaseAgentBindingSchema.fields,
});

export type AgentBindingFile = Schema.Schema.Type<typeof AgentBindingFileSchema>;

export const decodeAgentBindingFile = Schema.decodeUnknownResult(AgentBindingFileSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

export const encodeAgentBindingFile = Schema.encodeSync(AgentBindingFileSchema);
