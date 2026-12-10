// The `security-posture` document: `<run folder>/<phase-id>/security.json`, the
// posture phax applied to a phase's agent session. A published format of the
// schemas package (`SecurityPostureFileSchema`), written with `$schema` and no
// `version`; every key is required and any other key is refused. A file written
// before `$schema` (versions 1 to 5) is read by the frozen pre-schema module,
// and a live run refuses it by name (`currentShapeOnly` in the bridge).
// Imports only `effect` and modules the schemas package may carry.
import { Schema } from "effect";
import { ProviderIdSchema } from "./providerId.js";
import { schemaUrlField } from "./schemaUrl.js";

/** The network profiles phax.json's security block takes (tests/type/runFileShapes.ts checks
 *  they agree). */
const NetworkProfileSchema = Schema.Literals(["provider-only", "dev-allowlist", "open"]);

/** The MCP modes phax.json's security block takes (tests/type/runFileShapes.ts checks they
 *  agree). */
const McpModeSchema = Schema.Literals(["disabled", "local-only", "allowlist", "provider-default"]);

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

/** Where a protected glob comes from, as phax writes it: `global`, `profile`, `config` or
 *  `beforeGate:<step id>`. */
const ProtectedOriginSchema = Schema.Union([
  Schema.Literals(["global", "profile", "config"]),
  Schema.TemplateLiteral(["beforeGate:", Schema.NonEmptyString]),
]);

/** The stamped security.json: `$schema` first, then the posture's facts, without `version`. */
export const SecurityPostureFileSchema = Schema.Struct({
  $schema: schemaUrlField("security-posture"),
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
  marks: Schema.Array(
    Schema.Literals(["partial-filesystem", "mcp-unenforced", "mcp-narrowed", "command-precision"]),
  ),
  agentCommands: Schema.Array(
    Schema.Struct({
      command: Schema.NonEmptyString,
      source: Schema.Literals(["config", "gate", "partial", "brief", "before-gate", "handoff"]),
      explicit: Schema.Boolean,
      requiredByPlan: Schema.Boolean,
      enforcement: Schema.Literals(["exact", "prefix", "executable", "none"]),
      degraded: Schema.Boolean,
    }),
  ),
  // Repo-relative `.claude/skills/**` files the phase may edit (--allow-skill-edits).
  skillEditGrants: Schema.Array(Schema.NonEmptyString),
  // Null when phax.json declares nothing protected; else each glob with its
  // origin (the loaded phax.json last) and how far the provider enforces them.
  protectedPaths: Schema.NullOr(
    Schema.Struct({
      globs: Schema.NonEmptyArray(
        Schema.Struct({ glob: Schema.NonEmptyString, origin: ProtectedOriginSchema }),
      ),
      enforcement: Schema.Literals(["enforced", "partial", "commit-check-only"]),
    }),
  ),
  providerSkippedForSecurity: Schema.Array(
    Schema.Struct({
      provider: ProviderIdSchema,
      reason: Schema.NonEmptyString,
    }),
  ),
  // Null until a close of the phase's stop sets it.
  stop: Schema.NullOr(StopPostureSchema),
});

export type SecurityPostureFile = Schema.Schema.Type<typeof SecurityPostureFileSchema>;

/** The posture in memory: the file without its `$schema`. */
export type SecurityPosture = Omit<SecurityPostureFile, "$schema">;

export const decodeSecurityPostureFile = Schema.decodeUnknownResult(SecurityPostureFileSchema, {
  onExcessProperty: "error",
  reportInput: true,
});

export const encodeSecurityPostureFile = Schema.encodeSync(SecurityPostureFileSchema);
