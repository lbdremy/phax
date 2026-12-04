// The frozen 0.45.0 shape of `gate-attribution`: the file phax 0.45.0 wrote,
// `$schema` first, the attempt's time, the before-gate steps that ran (each
// with its command as a string or a list of strings), a step of the phase's
// configured gate or the `acceptance` step phax appends at an acceptance
// pair's gate, each with its time, the gate-only-reads check and the
// protected-paths result with the check's time. Every recorded command is a
// string. Unknown keys are ignored. Never edit this module:
// packages/schemas/history.lock.json pins its bytes. In phax, only
// src/schemas/persisted.ts may import it; the schemas package lists it as the
// format's 0.45.0 release.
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
    /^https:\/\/docs\.phax\.run\/schemas\/gate-attribution\/(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\.json$/,
  ),
).pipe(
  Schema.annotate({
    description:
      "The gate-attribution format's shape, named by the phax release that last changed it (not necessarily the release that wrote this file): https://docs.phax.run/schemas/gate-attribution/<X.Y.Z>.json",
  }),
);

const InstantSchema = Schema.String.check(
  isExportedPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
);

const MeasuredTimeSchema = Schema.Struct({
  kind: Schema.Literal("measured"),
  startedAt: InstantSchema,
  durationMs: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

const UnknownTimeSchema = Schema.Struct({ kind: Schema.Literal("unknown") });

const NotRunTimeSchema = Schema.Struct({ kind: Schema.Literal("not-run") });

const RecordedTimeSchema = Schema.Union([MeasuredTimeSchema, UnknownTimeSchema]);

const ConfiguredStepResultSchema = Schema.Struct({
  command: Schema.NonEmptyString,
  surface: Schema.Literals(["local", "structural", "product"]),
  result: Schema.Literals(["pass", "fail", "refused"]),
  time: RecordedTimeSchema,
});

const AcceptanceStepResultSchema = Schema.Union([
  Schema.Struct({
    command: Schema.NonEmptyString,
    surface: Schema.Literal("acceptance"),
    result: Schema.Literals(["pass", "fail", "refused"]),
    time: RecordedTimeSchema,
  }),
  Schema.Struct({
    command: Schema.NonEmptyString,
    surface: Schema.Literal("acceptance"),
    result: Schema.Literal("skipped"),
    time: NotRunTimeSchema,
  }),
]);

const GateStepResultSchema = Schema.Union([ConfiguredStepResultSchema, AcceptanceStepResultSchema]);

const ProtectedChangeKindSchema = Schema.Literals([
  "created",
  "edited",
  "deleted",
  "renamed",
  "symlink",
  "nested-repository",
]);

const ProtectedChangeSchema = Schema.Struct({
  path: Schema.NonEmptyString,
  kind: ProtectedChangeKindSchema,
  entry: Schema.NonEmptyString,
});

const ProtectedPathsResultSchema = Schema.NullOr(
  Schema.Union([
    Schema.Struct({
      result: Schema.Literal("pass"),
      changes: Schema.Tuple([]),
      time: RecordedTimeSchema,
    }),
    Schema.Struct({
      result: Schema.Literal("fail"),
      changes: Schema.NonEmptyArray(ProtectedChangeSchema),
      time: RecordedTimeSchema,
    }),
  ]),
);

const ObjectIdSchema = Schema.String.check(isExportedPattern(/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/));

const StepCommandSchema = Schema.Union([
  Schema.NonEmptyString,
  Schema.NonEmptyArray(Schema.NonEmptyString),
]);

const beforeGateEntryFields = {
  id: Schema.NonEmptyString,
  command: StepCommandSchema,
  exitCode: Schema.Int,
  changed: Schema.Array(Schema.NonEmptyString),
  time: MeasuredTimeSchema,
};

const WriterEntrySchema = Schema.Struct({
  ...beforeGateEntryFields,
  outcome: Schema.Literals(["accepted", "refused", "fail"]),
  treeBefore: ObjectIdSchema,
  written: Schema.Array(
    Schema.Struct({ path: Schema.NonEmptyString, blob: Schema.NullOr(ObjectIdSchema) }),
  ),
});

const PlainEntrySchema = Schema.Struct({
  ...beforeGateEntryFields,
  outcome: Schema.Literals(["pass", "fail", "protected"]),
});

const BeforeGateEntrySchema = Schema.Union([WriterEntrySchema, PlainEntrySchema]);

const GateWritesSchema = Schema.NullOr(
  Schema.Union([
    Schema.Struct({ result: Schema.Literal("pass") }),
    Schema.Struct({
      result: Schema.Literal("fail"),
      command: Schema.NonEmptyString,
      changed: Schema.NonEmptyArray(Schema.NonEmptyString),
    }),
  ]),
);

export const GateAttributionV0_45_0Schema = Schema.Struct({
  $schema: SchemaUrlSchema,
  phase: Schema.NonEmptyString,
  time: RecordedTimeSchema,
  beforeGate: Schema.Array(BeforeGateEntrySchema),
  steps: Schema.Array(GateStepResultSchema),
  gateWrites: GateWritesSchema,
  protectedPaths: ProtectedPathsResultSchema,
});

export type GateAttributionV0_45_0 = Schema.Schema.Type<typeof GateAttributionV0_45_0Schema>;

export const decodeGateAttributionV0_45_0 = Schema.decodeUnknownResult(
  GateAttributionV0_45_0Schema,
  { reportInput: true },
);
