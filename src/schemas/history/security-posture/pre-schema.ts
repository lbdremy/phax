// The frozen pre-schema shape of `security-posture`: the security.json phax
// wrote in each phase folder, versioned inline, from 0.1.0 until the release
// that stamps it with `$schema`. Five versions, keyed by `version`, each with
// the literal sets it wrote, as git history reads them
// (src/schemas/securityPosture.ts):
// - version 1, 0.1.0 to 0.25.x. `skillEditGrants` from 0.16.0 (bc2c018a);
//   agent-command source `orient` from 0.7.0 (9ae7b0a9) until 0.20.0
//   (b0357b1c), and `brief` from 0.20.0 (88081f35). Read as phax's version 1
//   decoder read it: a key it does not name is ignored.
// - version 2, 0.26.0 to 0.30.x (b0f4c921): a closed stop.
// - version 3, 0.31.0 to 0.44.x (888e11bb): protected globs, without their
//   origin. Agent-command source `partial` from 0.34.0 (ff05473e).
// - version 4, 0.45.0 to 0.46.x (ad525991): each glob's origin, and the source
//   `before-gate`.
// - version 5, written by no release (610d912f): the mark `mcp-narrowed`, and
//   the source `handoff` (f0c26718).
// Versions 2 to 5 refuse a key they do not name. No version wrote the origin
// `unrecorded`. Never edit this module: packages/schemas/history.lock.json pins
// its bytes. In phax, only src/schemas/persisted.ts may import it. The schemas
// package re-exports its schema and type.
import { Result, Schema } from "effect";

// The provider ids phax wrote in a security.json without `$schema`.
const ProviderIdSchema = Schema.Union([
  Schema.Literal("claude-code"),
  Schema.Literal("codex-cli"),
  Schema.Literal("mistral-vibe"),
]);

// The modes, network profiles and MCP modes every version wrote.
const ModeSchema = Schema.Union([
  Schema.Literal("secure"),
  Schema.Literal("unsafe"),
  Schema.Literal("isolated"),
]);

const NetworkProfileSchema = Schema.Union([
  Schema.Literal("provider-only"),
  Schema.Literal("dev-allowlist"),
  Schema.Literal("open"),
]);

const McpModeSchema = Schema.Union([
  Schema.Literal("disabled"),
  Schema.Literal("local-only"),
  Schema.Literal("allowlist"),
  Schema.Literal("provider-default"),
]);

// The marks of versions 1 to 4.
const MarkBeforeV5Schema = Schema.Union([
  Schema.Literal("partial-filesystem"),
  Schema.Literal("mcp-unenforced"),
  Schema.Literal("command-precision"),
]);

// The marks of version 5: `mcp-narrowed` joins them.
const MarkV5Schema = Schema.Union([
  Schema.Literal("partial-filesystem"),
  Schema.Literal("mcp-unenforced"),
  Schema.Literal("mcp-narrowed"),
  Schema.Literal("command-precision"),
]);

// The agent-command sources of each version.
const SourceV1Schema = Schema.Union([
  Schema.Literal("config"),
  Schema.Literal("gate"),
  Schema.Literal("orient"),
  Schema.Literal("brief"),
]);

const SourceV2Schema = Schema.Union([
  Schema.Literal("config"),
  Schema.Literal("gate"),
  Schema.Literal("brief"),
]);

const SourceV3Schema = Schema.Union([
  Schema.Literal("config"),
  Schema.Literal("gate"),
  Schema.Literal("partial"),
  Schema.Literal("brief"),
]);

const SourceV4Schema = Schema.Union([
  Schema.Literal("config"),
  Schema.Literal("gate"),
  Schema.Literal("partial"),
  Schema.Literal("brief"),
  Schema.Literal("before-gate"),
]);

const SourceV5Schema = Schema.Union([
  Schema.Literal("config"),
  Schema.Literal("gate"),
  Schema.Literal("partial"),
  Schema.Literal("brief"),
  Schema.Literal("before-gate"),
  Schema.Literal("handoff"),
]);

const EnforcementSchema = Schema.Union([
  Schema.Literal("exact"),
  Schema.Literal("prefix"),
  Schema.Literal("executable"),
  Schema.Literal("none"),
]);

/** The fields every version wrote before its own, with its marks and agent-command sources. */
function postureFields<Mark extends Schema.Top, Source extends Schema.Top>(
  mark: Mark,
  source: Source,
) {
  return {
    mode: ModeSchema,
    provider: ProviderIdSchema,
    sandboxEnabled: Schema.Boolean,
    filesystem: Schema.Struct({
      allowRead: Schema.Array(Schema.NonEmptyString),
      allowWrite: Schema.Array(Schema.NonEmptyString),
    }),
    network: Schema.Struct({ profile: NetworkProfileSchema }),
    mcp: Schema.Struct({
      mode: McpModeSchema,
      allow: Schema.Array(Schema.NonEmptyString),
    }),
    downgraded: Schema.Boolean,
    marks: Schema.Array(mark),
    agentCommands: Schema.Array(
      Schema.Struct({
        command: Schema.NonEmptyString,
        source,
        explicit: Schema.Boolean,
        requiredByPlan: Schema.Boolean,
        enforcement: EnforcementSchema,
        degraded: Schema.Boolean,
      }),
    ),
  };
}

const ProviderSkippedForSecurityField = {
  providerSkippedForSecurity: Schema.Array(
    Schema.Struct({ provider: ProviderIdSchema, reason: Schema.NonEmptyString }),
  ),
};

// A closed stop (from version 2): the person's work ran outside enforcement, and each turn phax ran.
const StopSchema = Schema.Struct({
  cause: Schema.Union([Schema.Literal("declared"), Schema.Literal("held")]),
  personWork: Schema.Literal("outside-phax-enforcement"),
  turns: Schema.Array(
    Schema.Struct({
      turn: Schema.NonEmptyString,
      kind: Schema.Union([Schema.Literal("first-turn"), Schema.Literal("closing-turn")]),
      narrowing: Schema.Union([
        Schema.Literal("read-only-tools"),
        Schema.Literal("read-only-sandbox"),
        Schema.Literal("none"),
      ]),
      agentCommands: Schema.Tuple([]),
    }),
  ),
});

const ProtectedEnforcementSchema = Schema.Union([
  Schema.Literal("enforced"),
  Schema.Literal("partial"),
  Schema.Literal("commit-check-only"),
]);

// The origins of a protected glob versions 4 and 5 wrote.
const ProtectedOriginSchema = Schema.Union([
  Schema.Literal("global"),
  Schema.Literal("profile"),
  Schema.Literal("config"),
  Schema.TemplateLiteral(["beforeGate:", Schema.NonEmptyString]),
]);

const ProtectedPathsWithOriginSchema = Schema.NullOr(
  Schema.Struct({
    globs: Schema.NonEmptyArray(
      Schema.Struct({ glob: Schema.NonEmptyString, origin: ProtectedOriginSchema }),
    ),
    enforcement: ProtectedEnforcementSchema,
  }),
);

const SecurityPostureV1Schema = Schema.Struct({
  version: Schema.Literal(1),
  ...postureFields(MarkBeforeV5Schema, SourceV1Schema),
  // Repo-relative `.claude/skills/**` files the phase may edit; absent before 0.16.0.
  skillEditGrants: Schema.optionalKey(Schema.Array(Schema.NonEmptyString)),
  ...ProviderSkippedForSecurityField,
});

const SecurityPostureV2Schema = Schema.Struct({
  version: Schema.Literal(2),
  ...postureFields(MarkBeforeV5Schema, SourceV2Schema),
  skillEditGrants: Schema.Array(Schema.NonEmptyString),
  ...ProviderSkippedForSecurityField,
  stop: Schema.NullOr(StopSchema),
});

const SecurityPostureV3Schema = Schema.Struct({
  version: Schema.Literal(3),
  ...postureFields(MarkBeforeV5Schema, SourceV3Schema),
  skillEditGrants: Schema.Array(Schema.NonEmptyString),
  protectedPaths: Schema.NullOr(
    Schema.Struct({
      globs: Schema.NonEmptyArray(Schema.NonEmptyString),
      enforcement: ProtectedEnforcementSchema,
    }),
  ),
  ...ProviderSkippedForSecurityField,
  stop: Schema.NullOr(StopSchema),
});

const SecurityPostureV4Schema = Schema.Struct({
  version: Schema.Literal(4),
  ...postureFields(MarkBeforeV5Schema, SourceV4Schema),
  skillEditGrants: Schema.Array(Schema.NonEmptyString),
  protectedPaths: ProtectedPathsWithOriginSchema,
  ...ProviderSkippedForSecurityField,
  stop: Schema.NullOr(StopSchema),
});

const SecurityPostureV5Schema = Schema.Struct({
  version: Schema.Literal(5),
  ...postureFields(MarkV5Schema, SourceV5Schema),
  skillEditGrants: Schema.Array(Schema.NonEmptyString),
  protectedPaths: ProtectedPathsWithOriginSchema,
  ...ProviderSkippedForSecurityField,
  stop: Schema.NullOr(StopSchema),
});

export const SecurityPosturePreSchemaSchema = Schema.Union([
  SecurityPostureV1Schema,
  SecurityPostureV2Schema,
  SecurityPostureV3Schema,
  SecurityPostureV4Schema,
  SecurityPostureV5Schema,
]);

export type SecurityPosturePreSchema = Schema.Schema.Type<typeof SecurityPosturePreSchemaSchema>;

// The versions phax wrote: a document with no other `version` is refused there.
const decodeVersion = Schema.decodeUnknownResult(
  Schema.Struct({
    version: Schema.Union([
      Schema.Literal(1),
      Schema.Literal(2),
      Schema.Literal(3),
      Schema.Literal(4),
      Schema.Literal(5),
    ]),
  }),
  { reportInput: true },
);

const decodeIgnoringExcess = Schema.decodeUnknownResult(SecurityPosturePreSchemaSchema, {
  reportInput: true,
});

const decodeRefusingExcess = Schema.decodeUnknownResult(SecurityPosturePreSchemaSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

/**
 * Reads the version a document names, then that version's shape. Version 1
 * ignores a key it does not name, as phax's version 1 decoder did; every other
 * version refuses it.
 */
export function decodeSecurityPosturePreSchema(
  input: unknown,
): Result.Result<SecurityPosturePreSchema, Schema.SchemaError> {
  return Result.flatMap(decodeVersion(input), ({ version }) =>
    version === 1 ? decodeIgnoringExcess(input) : decodeRefusingExcess(input),
  );
}
