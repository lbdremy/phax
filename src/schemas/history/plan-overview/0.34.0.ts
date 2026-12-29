// The frozen 0.34.0 shape of `plan-overview`: the answer of `phax plans
// overview <plan> --json` phax 0.34.0 through 0.52.x printed, never saved.
// `$schema` first, then the plan's path, name, title and frontmatter, its
// source spec, what the architecture provider came to, its phases with their
// planned files and test lines, and the coverage of the acceptance criteria.
// The document carries no `next`. Every key is required and any other key is
// refused. Never edit this module: packages/schemas/history.lock.json pins its
// bytes. In phax, only the tests may import it. The schemas package lists it
// as the format's 0.34.0 release. It carries its own test line, so a later
// change to src/schemas/testLine.ts cannot move it.
import { Schema } from "effect";

// `Schema.isPattern` whose JSON Schema is the RegExp's source, whatever its
// flags: Effect 4 exports a pattern only for a RegExp with the `u` flag.
function isExportedPattern(regExp: RegExp, annotations?: Schema.Annotations.Filter) {
  return Schema.isPattern(regExp, {
    toJsonSchema: () => ({ pattern: regExp.source }),
    ...annotations,
  });
}

// phax's own refusal text for a refused value, computed from it. The annotation key is the
// one src/schemas/refusal/adapter.ts reads, written out here because a frozen module imports
// only effect.
const refusalMessage = (message: (actual: unknown) => string) => ({
  phaxRefusalMessage: message,
});

const strictKeys = { parseOptions: { onExcessProperty: "error" } } as const;

const SchemaUrlSchema = Schema.String.check(
  isExportedPattern(
    /^https:\/\/docs\.phax\.run\/schemas\/plan-overview\/(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\.json$/,
  ),
).pipe(
  Schema.annotate({
    description:
      "The plan-overview format's shape, named by the phax release that last changed it (not necessarily the release that wrote this file): https://docs.phax.run/schemas/plan-overview/<X.Y.Z>.json",
  }),
);

// ── test lines

// No line break and no control character: C0, DEL, C1 (U+0085 among them),
// U+2028 and U+2029. Built from strings so the source holds the escapes.
const CONTROL = "\\x00-\\x1F\\x7F-\\x9F";
const ONE_LINE_CHAR = `[^${CONTROL}\\u2028\\u2029]`;
const ONE_LINE_EDGE = `[^\\s${CONTROL}\\u2028\\u2029]`;
const ONE_LINE = new RegExp(`^${ONE_LINE_CHAR}*$`);
const ONE_LINE_TRIMMED = new RegExp(`^${ONE_LINE_EDGE}(?:${ONE_LINE_CHAR}*${ONE_LINE_EDGE})?$`);

const oneLineText = (coordinate: string) =>
  Schema.String.check(
    isExportedPattern(
      ONE_LINE_TRIMMED,
      refusalMessage((actual) =>
        typeof actual === "string" && !ONE_LINE.test(actual)
          ? `a ${coordinate} is one line: no line break, U+2028, U+2029, U+0085 or other control character`
          : `a ${coordinate} is non-empty and trimmed: no leading or trailing whitespace`,
      ),
    ),
  );

const GuaranteeSchema = oneLineText("guarantee").annotate({
  description: "What the test guarantees: one non-empty, trimmed line.",
});

const ORACLE_RULES = "never holding ' — ', never starting with '— ' and never ending with ' ·'";

function oracleViolation(oracle: string): string | undefined {
  if (oracle.includes(" — ")) {
    return "an oracle never contains ' — ' (a space, an em dash, a space)";
  }
  if (oracle.startsWith("— ")) {
    return "an oracle never starts with '— ' (an em dash and a space): it would read back as another line";
  }
  if (oracle.endsWith(" ·")) {
    return "an oracle never ends with ' ·' (a space and a middle dot): it would read back as another line";
  }
  return undefined;
}

const OracleSchema = oneLineText("oracle").check(
  Schema.makeFilter((oracle) => oracleViolation(oracle) ?? true, {
    description: `What the test compares against: one non-empty, trimmed line, ${ORACLE_RULES} (these three checked by phax, not by this JSON Schema).`,
    toJsonSchema: () => ({}),
  }),
);

const LoopSchema = Schema.Literals(["acceptance", "in-phase"]);

const RESERVED_CRITERIA: ReadonlyArray<string> = ["acceptance", "in-phase", "oracle"];

const CriterionSchema = Schema.String.check(
  isExportedPattern(new RegExp(`^[^\\s\`${CONTROL}]+$`), {
    message:
      "a criterion is a run of non-whitespace characters holding no backtick and no control character",
  }),
  Schema.makeFilter(
    (criterion: string) =>
      !RESERVED_CRITERIA.includes(criterion) ||
      "a criterion is neither 'acceptance', 'in-phase' nor 'oracle'",
    {
      description:
        "An acceptance criterion id from the source spec's JSON sidecar: a run of non-whitespace characters, no backtick, neither 'acceptance', 'in-phase' nor 'oracle' (that last checked by phax, not by this JSON Schema).",
      toJsonSchema: () => ({}),
    },
  ),
);

const TestLineSchema = Schema.Struct({
  guarantee: GuaranteeSchema,
  size: Schema.Literals(["small", "medium", "large"]),
  technique: Schema.Literals([
    "example",
    "boundary",
    "table",
    "property",
    "metamorphic",
    "stateful",
    "fuzz",
    "contract",
    "smoke",
  ]),
  oracle: OracleSchema,
  loop: LoopSchema,
  criterion: Schema.NullOr(CriterionSchema),
}).annotate({
  description:
    "One test line of a phase's test strategy, rendered as `- <guarantee> — <size> · <technique> · <oracle> · <loop>[ · <criterion>]`, one per line under the phase's `### Test strategy` heading. `criterion` is an acceptance criterion id from the source spec's JSON sidecar, or null.",
});

// ── the header

const FrontmatterSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("decoded"), status: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("none") }),
  Schema.Struct({ kind: Schema.Literal("undecodable"), problem: Schema.String }),
]).annotate({
  description:
    "The plan's frontmatter: decoded with its status, absent, or a block that does not decode.",
});

const ArchitectureSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("parts") }),
  Schema.Struct({ kind: Schema.Literal("none") }),
  Schema.Struct({ kind: Schema.Literal("failed"), message: Schema.String }),
]).annotate({
  description:
    "What the architecture provider came to; the parts themselves are in each placement.",
});

// ── the phases

const AcceptanceRoleSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("acceptance"), passedBy: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("passing"), acceptancePhase: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("none") }),
]);

const PlacementSchema = Schema.Struct({
  part: Schema.NullOr(Schema.String).annotate({
    description: "The architecture part holding these files, or null for the files no part holds.",
  }),
  files: Schema.Array(Schema.String),
});

const PhaseSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  model: Schema.String,
  effort: Schema.String,
  mode: Schema.Literals(["headless", "interactive"]),
  acceptanceRole: AcceptanceRoleSchema,
  placement: Schema.Array(PlacementSchema),
  testLines: Schema.Array(TestLineSchema),
});

// ── the coverage

const CoverageSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("criteria"),
    spec: Schema.String,
    slug: Schema.String,
    criteria: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        lines: Schema.Array(Schema.Struct({ phase: Schema.String, loop: LoopSchema })),
      }),
    ),
    uncovered: Schema.Array(Schema.String),
  }),
  Schema.Struct({ kind: Schema.Literal("no-source-spec") }),
  Schema.Struct({ kind: Schema.Literal("frontmatter-undecodable"), message: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal("no-criterion-ids"),
    spec: Schema.String,
    reason: Schema.Literals(["not-a-spec-path", "no-sidecar", "not-found", "unreadable"]),
    message: Schema.String,
  }),
]);

// ── the document

export const PlanOverviewV0_34_0Schema = Schema.Struct({
  $schema: SchemaUrlSchema,
  plan: Schema.String.annotate({ description: "The plan path as the caller typed it." }),
  name: Schema.String,
  title: Schema.String,
  frontmatter: FrontmatterSchema,
  sourceSpec: Schema.NullOr(Schema.Struct({ path: Schema.String, slug: Schema.String })),
  architecture: ArchitectureSchema,
  phases: Schema.Array(PhaseSchema),
  coverage: CoverageSchema,
}).annotate(strictKeys);

export type PlanOverviewV0_34_0 = Schema.Schema.Type<typeof PlanOverviewV0_34_0Schema>;

export const decodePlanOverviewV0_34_0 = Schema.decodeUnknownResult(PlanOverviewV0_34_0Schema, {
  onExcessProperty: "error",
  reportInput: true,
});
