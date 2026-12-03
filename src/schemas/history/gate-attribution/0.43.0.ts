// The frozen 0.43.0 shape of `gate-attribution`: the file phax 0.43.0 through
// 0.44.x wrote, `$schema` first, the attempt's time, a step of the phase's
// configured gate or the `acceptance` step phax appends at an acceptance
// pair's gate, each with its time, and the protected-paths result with the
// check's time. It records no before-gate step and no gate-write check.
// Unknown keys are ignored. Never edit this module:
// packages/schemas/history.lock.json pins its bytes. In phax, only
// src/schemas/persisted.ts may import it; the schemas package lists it as the
// format's 0.43.0 release.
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

export const GateAttributionV0_43_0Schema = Schema.Struct({
  $schema: SchemaUrlSchema,
  phase: Schema.NonEmptyString,
  time: RecordedTimeSchema,
  steps: Schema.Array(GateStepResultSchema),
  protectedPaths: ProtectedPathsResultSchema,
});

export type GateAttributionV0_43_0 = Schema.Schema.Type<typeof GateAttributionV0_43_0Schema>;

export const decodeGateAttributionV0_43_0 = Schema.decodeUnknownResult(
  GateAttributionV0_43_0Schema,
  { reportInput: true },
);
