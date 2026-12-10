// The `security-posture` document: `<run folder>/<phase-id>/security.json`, the
// posture phax applied to a phase's agent session. A published format of the
// schemas package (`SecurityPostureFileSchema`), written with `$schema` and no
// `version`; every key is required and any other key is refused. A file written
// before `$schema` (versions 1 to 5) is read by the frozen pre-schema module.
// Until phase-09 of plan stamped-run-files moves phax's writer and readers onto
// the stamped file, this module also holds the version-5 shape phax writes
// today and `readSecurityPosture`, with its lifts of versions 1 to 4.
// Imports only `effect` and modules the schemas package may carry.
import { Array as Arr, Result, Schema } from "effect";
import { ProviderIdSchema } from "./providerId.js";
import { schemaUrlField } from "./schemaUrl.js";

/** The network profiles phax.json's security block takes (tests/type/runFileShapes.ts checks
 *  they agree). */
const NetworkProfileSchema = Schema.Literals(["provider-only", "dev-allowlist", "open"]);

/** The MCP modes phax.json's security block takes (tests/type/runFileShapes.ts checks they
 *  agree). */
const McpModeSchema = Schema.Literals(["disabled", "local-only", "allowlist", "provider-default"]);

/** The marks of version 5: `mcp-narrowed` joins the marks earlier versions wrote. */
const MarksSchema = Schema.Array(
  Schema.Literals(["partial-filesystem", "mcp-unenforced", "mcp-narrowed", "command-precision"]),
);

/** The marks versions 1 to 4 wrote, before `mcp-narrowed`. */
const MarksBeforeV5Schema = Schema.Array(
  Schema.Literals(["partial-filesystem", "mcp-unenforced", "command-precision"]),
);

/** Where version 5 records an agent command came from: `handoff` (the handoff turn's grant)
 *  joined the sources earlier versions wrote, within version 5. */
const AgentCommandSourceSchema = Schema.Literals([
  "config",
  "gate",
  "partial",
  "brief",
  "before-gate",
  "handoff",
]);

/** The agent-command sources versions 1 to 4 wrote, before `handoff`. */
const AgentCommandSourceBeforeV5Schema = Schema.Literals([
  "config",
  "gate",
  "partial",
  "brief",
  "before-gate",
]);

/** The fields every version writes, with that version's marks and agent-command sources in
 *  their place. */
function postureBaseFields<Marks extends Schema.Top, Source extends Schema.Top>(
  marks: Marks,
  source: Source,
) {
  return {
    mode: Schema.Literals(["secure", "unsafe", "isolated"]),
    provider: ProviderIdSchema,
    sandboxEnabled: Schema.Boolean,
    filesystem: Schema.Struct({
      allowRead: Schema.Array(Schema.NonEmptyString),
      allowWrite: Schema.Array(Schema.NonEmptyString),
    }),
    network: Schema.Struct({
      profile: NetworkProfileSchema,
    }),
    mcp: Schema.Struct({
      mode: McpModeSchema,
      allow: Schema.Array(Schema.NonEmptyString),
    }),
    downgraded: Schema.Boolean,
    marks,
    agentCommands: Schema.Array(
      Schema.Struct({
        command: Schema.NonEmptyString,
        source,
        explicit: Schema.Boolean,
        requiredByPlan: Schema.Boolean,
        enforcement: Schema.Literals(["exact", "prefix", "executable", "none"]),
        degraded: Schema.Boolean,
      }),
    ),
    // Repo-relative `.claude/skills/**` files the phase may edit (--allow-skill-edits).
    skillEditGrants: Schema.Array(Schema.NonEmptyString),
  };
}

const PostureBaseFields = postureBaseFields(MarksSchema, AgentCommandSourceSchema);
const PostureBaseBeforeV5Fields = postureBaseFields(
  MarksBeforeV5Schema,
  AgentCommandSourceBeforeV5Schema,
);

const ProviderSkippedForSecurityField = {
  providerSkippedForSecurity: Schema.Array(
    Schema.Struct({
      provider: ProviderIdSchema,
      reason: Schema.NonEmptyString,
    }),
  ),
};

/** What a closed stop adds: the person's work ran outside enforcement, and each turn phax ran. */
const StopPostureSchema = Schema.Struct({
  cause: Schema.Literals(["declared", "held"]),
  personWork: Schema.Literal("outside-phax-enforcement"),
  turns: Schema.Array(
    Schema.Struct({
      turn: Schema.NonEmptyString,
      kind: Schema.Literals(["first-turn", "closing-turn"]),
      narrowing: Schema.Literals(["read-only-tools", "read-only-sandbox", "none"]),
      // A first or closing turn runs with no agent commands.
      agentCommands: Schema.Tuple([]),
    }),
  ),
});

const ProtectedEnforcementSchema = Schema.Literals(["enforced", "partial", "commit-check-only"]);

/** Where a protected glob comes from: `global`, `profile`, `config` or
 *  `beforeGate:<step id>` as phax writes it, or `unrecorded` on a glob lifted
 *  from a version 3 file, which kept no origin. phax never writes `unrecorded`. */
const ProtectedOriginSchema = Schema.Union([
  Schema.Literals(["global", "profile", "config", "unrecorded"]),
  Schema.TemplateLiteral(["beforeGate:", Schema.NonEmptyString]),
]);

const PostureAfterBaseFields = {
  // Null when phax.json declares nothing protected; else each glob with its
  // origin (the loaded phax.json last) and how far the provider enforces them.
  protectedPaths: Schema.NullOr(
    Schema.Struct({
      globs: Schema.NonEmptyArray(
        Schema.Struct({ glob: Schema.NonEmptyString, origin: ProtectedOriginSchema }),
      ),
      enforcement: ProtectedEnforcementSchema,
    }),
  ),
  ...ProviderSkippedForSecurityField,
  // Null until a close of the phase's stop sets it.
  stop: Schema.NullOr(StopPostureSchema),
};

const SecurityPostureSchema = Schema.Struct({
  version: Schema.Literal(5),
  ...PostureBaseFields,
  ...PostureAfterBaseFields,
});

export type SecurityPosture = Schema.Schema.Type<typeof SecurityPostureSchema>;

/** Where a protected glob comes from, as phax writes it: `global`, `profile`, `config` or
 *  `beforeGate:<step id>`. */
const ProtectedOriginFileSchema = Schema.Union([
  Schema.Literals(["global", "profile", "config"]),
  Schema.TemplateLiteral(["beforeGate:", Schema.NonEmptyString]),
]);

/** The stamped security.json: `$schema` first, then version 5's facts without `version`. */
export const SecurityPostureFileSchema = Schema.Struct({
  $schema: schemaUrlField("security-posture"),
  ...PostureBaseFields,
  // Null when phax.json declares nothing protected; else each glob with its
  // origin (the loaded phax.json last) and how far the provider enforces them.
  protectedPaths: Schema.NullOr(
    Schema.Struct({
      globs: Schema.NonEmptyArray(
        Schema.Struct({ glob: Schema.NonEmptyString, origin: ProtectedOriginFileSchema }),
      ),
      enforcement: ProtectedEnforcementSchema,
    }),
  ),
  ...ProviderSkippedForSecurityField,
  // Null until a close of the phase's stop sets it.
  stop: Schema.NullOr(StopPostureSchema),
});

export type SecurityPostureFile = Schema.Schema.Type<typeof SecurityPostureFileSchema>;

/** The posture in memory: the file without its `$schema`. */
export type SecurityPostureValue = Omit<SecurityPostureFile, "$schema">;

export const decodeSecurityPostureFile = Schema.decodeUnknownResult(SecurityPostureFileSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

/** The file as 0.25.0 wrote it, before a stop could add to it. */
const SecurityPostureV1Schema = Schema.Struct({
  version: Schema.Literal(1),
  ...PostureBaseBeforeV5Fields,
  ...ProviderSkippedForSecurityField,
});

/** The file as 0.26.0 through 0.30.x wrote it, before protected paths. */
const SecurityPostureV2Schema = Schema.Struct({
  version: Schema.Literal(2),
  ...PostureBaseBeforeV5Fields,
  ...ProviderSkippedForSecurityField,
  stop: Schema.NullOr(StopPostureSchema),
});

/** The file as written before each protected glob kept its origin. */
const SecurityPostureV3Schema = Schema.Struct({
  version: Schema.Literal(3),
  ...PostureBaseBeforeV5Fields,
  protectedPaths: Schema.NullOr(
    Schema.Struct({
      globs: Schema.NonEmptyArray(Schema.NonEmptyString),
      enforcement: ProtectedEnforcementSchema,
    }),
  ),
  ...ProviderSkippedForSecurityField,
  stop: Schema.NullOr(StopPostureSchema),
});

/** The file as written before the `mcp-narrowed` mark: version 5's shape otherwise. */
const SecurityPostureV4Schema = Schema.Struct({
  version: Schema.Literal(4),
  ...PostureBaseBeforeV5Fields,
  ...PostureAfterBaseFields,
});

const STRICT = { onExcessProperty: "error" } as const;

/** Version 5 only, strictly. Readers of a file on disk use `readSecurityPosture`. */
export const decodeSecurityPosture = Schema.decodeUnknownResult(SecurityPostureSchema, {
  ...STRICT,
  reportInput: true,
});
const decodeSecurityPostureV1 = Schema.decodeUnknownResult(SecurityPostureV1Schema, {
  reportInput: true,
});
const decodeSecurityPostureV2 = Schema.decodeUnknownResult(SecurityPostureV2Schema, {
  ...STRICT,
  reportInput: true,
});
const decodeSecurityPostureV3 = Schema.decodeUnknownResult(SecurityPostureV3Schema, {
  ...STRICT,
  reportInput: true,
});
const decodeSecurityPostureV4 = Schema.decodeUnknownResult(SecurityPostureV4Schema, {
  ...STRICT,
  reportInput: true,
});
export const encodeSecurityPosture = Schema.encodeSync(SecurityPostureSchema);

/**
 * The one reader of `security.json`: version 5 strictly; version 4 lifted
 * unchanged but for its version; version 3 lifted with origin `unrecorded` on
 * each glob; version 2 lifted with `protectedPaths: null`; or version 1 lifted
 * with `protectedPaths: null` and `stop: null`.
 */
export function readSecurityPosture(
  input: unknown,
): Result.Result<SecurityPosture, Schema.SchemaError> {
  const version =
    typeof input === "object" && input !== null && "version" in input ? input.version : undefined;
  if (version === 1) {
    return Result.map(decodeSecurityPostureV1(input), (v1) => {
      const { version: _version, providerSkippedForSecurity, ...rest } = v1;
      return {
        version: 5 as const,
        ...rest,
        protectedPaths: null,
        providerSkippedForSecurity,
        stop: null,
      };
    });
  }
  if (version === 2) {
    return Result.map(decodeSecurityPostureV2(input), (v2) => {
      const { version: _version, providerSkippedForSecurity, stop, ...rest } = v2;
      return {
        version: 5 as const,
        ...rest,
        protectedPaths: null,
        providerSkippedForSecurity,
        stop,
      };
    });
  }
  if (version === 4) {
    return Result.map(decodeSecurityPostureV4(input), (v4) => ({ ...v4, version: 5 as const }));
  }
  if (version === 3) {
    return Result.map(decodeSecurityPostureV3(input), (v3) => {
      const { version: _version, protectedPaths, providerSkippedForSecurity, stop, ...rest } = v3;
      return {
        version: 5 as const,
        ...rest,
        protectedPaths:
          protectedPaths === null
            ? null
            : {
                globs: Arr.map(protectedPaths.globs, (glob) => ({
                  glob,
                  origin: "unrecorded" as const,
                })),
                enforcement: protectedPaths.enforcement,
              },
        providerSkippedForSecurity,
        stop,
      };
    });
  }
  return decodeSecurityPosture(input);
}
