import { Schema, SchemaTransformation } from "effect";
import { refusalOverride } from "./refusal/adapter.js";
import { schemaUrlField } from "./schemaUrl.js";
import { isExportedPattern } from "./strictString.js";
import { SurfaceSchema } from "./surface.js";

/** A UTC instant with milliseconds, as `Date.prototype.toISOString` writes it. */
const InstantSchema = Schema.String.check(
  isExportedPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
);

/** A time phax measured: the instant it started and its whole-millisecond duration. */
const MeasuredTimeSchema = Schema.Struct({
  kind: Schema.Literal("measured"),
  startedAt: InstantSchema,
  durationMs: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

export type MeasuredTime = Schema.Schema.Type<typeof MeasuredTimeSchema>;

/** A time no one recorded: a document written before times were. */
const UnknownTimeSchema = Schema.Struct({ kind: Schema.Literal("unknown") });

/** The time of a step that never ran: a skipped acceptance step. */
const NotRunTimeSchema = Schema.Struct({ kind: Schema.Literal("not-run") });

/** The time of a step that started, of the attempt or of a protected-paths check. */
const RecordedTimeSchema = Schema.Union([MeasuredTimeSchema, UnknownTimeSchema]);

/**
 * A pipe as phax.json writes it: the producer's standard output streamed into
 * the consumer's standard input, with no shell, and the rule that gives the
 * step its exit. Exactly these two keys, both required: any other is refused.
 * src/domain/gate/stepCommand.ts declares the same shape as a type; this
 * module does not import it, to keep the schemas package's closure.
 *
 * The rest of the file allows unknown keys, so the pipe closes itself as a
 * stop does in status.ts: every other key is a rest of `never`, refused as
 * the unexpected key it is, on the encoded side only, and the JSON Schema
 * names its keys.
 */
const PipeFieldsSchema = Schema.Struct({
  pipe: Schema.Tuple([Schema.NonEmptyString, Schema.NonEmptyString]),
  exit: Schema.Literals(["last", "first-failure"]),
});
const PIPE_KEYS = ["pipe", "exit"];
const PipeCommandSchema = Schema.StructWithRest(PipeFieldsSchema, [
  Schema.Record(
    Schema.String.check(
      Schema.makeFilter((key: string) => !PIPE_KEYS.includes(key), {
        toJsonSchema: () => ({ not: { enum: PIPE_KEYS } }),
      }),
    ),
    Schema.Never.annotate(refusalOverride(() => `is unexpected, expected: "pipe" | "exit"`)),
  ),
])
  .check(
    Schema.makeFilter(() => true, {
      toJsonSchema: () => ({ propertyNames: { enum: PIPE_KEYS } }),
    }),
  )
  .pipe(
    // The value passes unchanged: the rest refused every other key.
    Schema.decodeTo(PipeFieldsSchema, SchemaTransformation.passthrough({ strict: false })),
  );

/** One step command: a command string, or a pipe of two. */
const SingleStepCommandSchema = Schema.Union([Schema.NonEmptyString, PipeCommandSchema]);

/** A step of the phase's configured gate: surface local | structural | product. */
const ConfiguredStepResultSchema = Schema.Struct({
  command: SingleStepCommandSchema,
  surface: SurfaceSchema,
  result: Schema.Literals(["pass", "fail", "refused"]),
  time: RecordedTimeSchema,
});

/**
 * The acceptance step: carried only by the step phax appends at an acceptance
 * pair's gate. `skipped` records `phax resume --skip-acceptance`: the step was not
 * run, so its time is `not-run`; a step that ran has a recorded time.
 */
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

export type AcceptanceStepResult = Schema.Schema.Type<typeof AcceptanceStepResultSchema>;

const GateStepResultSchema = Schema.Union([ConfiguredStepResultSchema, AcceptanceStepResultSchema]);

export type GateStepResult = Schema.Schema.Type<typeof GateStepResultSchema>;

/**
 * How a protected path changed in the phase, by what the observation shows:
 * `symlink` and `nested-repository` name a symbolic link or a nested
 * repository a protected glob could reach below, which the check cannot see
 * through.
 */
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

/**
 * The protected-paths check of an attempt: `null` when it was not run (no list
 * declared, or a stop's close), else a pass with no change or a fail with at
 * least one, each with the check's time.
 */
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

export type ProtectedPathsResult = Schema.Schema.Type<typeof ProtectedPathsResultSchema>;

/** A full git object id: SHA-1, or SHA-256 in a repository that uses it. */
const ObjectIdSchema = Schema.String.check(isExportedPattern(/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/));

/**
 * A before-gate step's `command` as phax.json writes it: one step command (a
 * string or a pipe), or a list of them run in order.
 */
const StepCommandSchema = Schema.Union([
  SingleStepCommandSchema,
  Schema.NonEmptyArray(SingleStepCommandSchema),
]);

const beforeGateEntryFields = {
  id: Schema.NonEmptyString,
  command: StepCommandSchema,
  /** The last command's exit code: the first non-zero one, or 0 when every command ran. */
  exitCode: Schema.Int,
  /** The paths the step changed, from the tree taken before it to the tree after it, sorted. */
  changed: Schema.Array(Schema.NonEmptyString),
  time: MeasuredTimeSchema,
};

/**
 * A protected writer that ran: `accepted`, `refused` (it changed a protected
 * path outside its `protectedWrites`, and was undone) or `fail` (a command
 * exited non-zero). `treeBefore` is the worktree's tree it ran on; `written`
 * holds each changed path with its blob id after the step, or null when the
 * step deleted it.
 */
const WriterEntrySchema = Schema.Struct({
  ...beforeGateEntryFields,
  outcome: Schema.Literals(["accepted", "refused", "fail"]),
  treeBefore: ObjectIdSchema,
  written: Schema.Array(
    Schema.Struct({ path: Schema.NonEmptyString, blob: Schema.NullOr(ObjectIdSchema) }),
  ),
});

/** A plain step that ran: `pass`, `fail` (a command exited non-zero) or `protected` (it changed a protected path). */
const PlainEntrySchema = Schema.Struct({
  ...beforeGateEntryFields,
  outcome: Schema.Literals(["pass", "fail", "protected"]),
});

/** One before-gate step that ran in the attempt; a writer is read first, as it carries more. */
const BeforeGateEntrySchema = Schema.Union([WriterEntrySchema, PlainEntrySchema]);

export type BeforeGateEntry = Schema.Schema.Type<typeof BeforeGateEntrySchema>;

/**
 * The gate-only-reads check of an attempt: `null` when it did not run (no
 * protected writer in the run order, or the attempt stopped before the
 * gate), else a pass, or a fail naming the gate step that changed the
 * worktree and the paths it changed.
 */
const GateWritesSchema = Schema.NullOr(
  Schema.Union([
    Schema.Struct({ result: Schema.Literal("pass") }),
    Schema.Struct({
      result: Schema.Literal("fail"),
      command: SingleStepCommandSchema,
      changed: Schema.NonEmptyArray(Schema.NonEmptyString),
    }),
  ]),
);

export type GateWritesResult = Schema.Schema.Type<typeof GateWritesSchema>;

const gateAttributionFields = {
  phase: Schema.NonEmptyString,
  time: RecordedTimeSchema,
  /** The before-gate steps that ran, in run order, up to the one that stopped them. */
  beforeGate: Schema.Array(BeforeGateEntrySchema),
  steps: Schema.Array(GateStepResultSchema),
  gateWrites: GateWritesSchema,
  protectedPaths: ProtectedPathsResultSchema,
};

const GateAttributionSchema = Schema.Struct(gateAttributionFields);

export type GateAttribution = Schema.Schema.Type<typeof GateAttributionSchema>;

/**
 * `gate-attribution.json` as phax writes it: `$schema` first, then the
 * attribution's fields. Unknown keys are ignored.
 */
export const GateAttributionFileSchema = Schema.Struct({
  $schema: schemaUrlField("gate-attribution"),
  ...gateAttributionFields,
});

export type GateAttributionFile = Schema.Schema.Type<typeof GateAttributionFileSchema>;

export const decodeGateAttributionFile = Schema.decodeUnknownResult(GateAttributionFileSchema, {
  reportInput: true,
});
export const encodeGateAttributionFile = Schema.encodeSync(GateAttributionFileSchema);
