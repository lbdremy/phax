// The frozen 0.33.0 shape of `run-status`: the run-status.json phax 0.33.0
// through 0.46.x wrote, `$schema` first, with the `hold` whose selections are
// `none`, `all`, `listed` and `acceptance`, and no `security` or
// `providerPriority`. Never edit this module: packages/schemas/history.lock.json
// pins its bytes. In phax, only src/schemas/persisted.ts may import it; the
// schemas package lists it as the format's 0.33.0 release.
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
    /^https:\/\/docs\.phax\.run\/schemas\/run-status\/(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\.json$/,
  ),
).pipe(
  Schema.annotate({
    description:
      "The run-status format's shape, named by the phax release that last changed it (not necessarily the release that wrote this file): https://docs.phax.run/schemas/run-status/<X.Y.Z>.json",
  }),
);

const RunStateSchema = Schema.Union([
  Schema.Literal("created"),
  Schema.Literal("running"),
  Schema.Literal("failed"),
  Schema.Literal("review_open"),
  Schema.Literal("completed"),
  Schema.Literal("stopped"),
  Schema.Literal("archived"),
  Schema.Literal("interrupted"),
  Schema.Literal("rate_limited"),
  Schema.Literal("awaiting_review"),
]);

// A refusal names a phase id by its label, as 0.33.0 through 0.46.x did.
const HoldPhasesSchema = Schema.NonEmptyArray(
  Schema.String.check(isExportedPattern(/^phase-\d{2}$/, { phaxRefusalLabel: "PhaseId" })),
);

const RunHoldSchema = Schema.Union([
  Schema.Struct({ selection: Schema.Literal("none") }),
  Schema.Struct({ selection: Schema.Literal("all"), phases: HoldPhasesSchema }),
  Schema.Struct({ selection: Schema.Literal("listed"), phases: HoldPhasesSchema }),
  Schema.Struct({ selection: Schema.Literal("acceptance"), phases: HoldPhasesSchema }),
]);

export const RunStatusV0_33_0Schema = Schema.Struct({
  $schema: SchemaUrlSchema,
  namespace: Schema.NonEmptyString,
  shortName: Schema.NonEmptyString,
  runId: Schema.NonEmptyString,
  state: RunStateSchema,
  createdAt: Schema.NonEmptyString,
  updatedAt: Schema.NonEmptyString,
  phasesCount: Schema.Number,
  currentPhaseIndex: Schema.optionalKey(Schema.Number),
  gateProfileId: Schema.optionalKey(Schema.NonEmptyString),
  stoppedReason: Schema.optionalKey(Schema.NonEmptyString),
  lastError: Schema.optionalKey(Schema.NonEmptyString),
  planRepoRelPath: Schema.optionalKey(Schema.NonEmptyString),
  allowSkillEdits: Schema.optionalKey(Schema.Boolean),
  hold: RunHoldSchema,
});

export type RunStatusV0_33_0 = Schema.Schema.Type<typeof RunStatusV0_33_0Schema>;

export const decodeRunStatusV0_33_0 = Schema.decodeUnknownResult(RunStatusV0_33_0Schema, {
  reportInput: true,
});
