import { SecurityEnforcementError } from "../errors.js";
import { type ProtectedList, vibeProtectedDenylist } from "../security/protectedPaths.js";
import type { SecurityPolicy } from "../security/types.js";

// The Vibe 3 confinement a session runs under, built per invocation: phax
// never writes a Vibe config file. Pure: the adapter
// (src/infra/providers/mistralVibe.ts) splices the argv flags into its vector
// and merges the environment additions over the process environment.
//
// Vibe enforces its tool permissions only when auto-approve is off, so a
// secure session runs under:
//   --agent accept-edits
//       Edits inside the working directories are approved; anything else falls
//       to the per-tool permission rules below. Never auto-approve, never
//       --trust, whatever the provider entry's `defaultAgent` says.
//   --workdir <cwd>
//       The worktree is the working directory.
//   --add-dir <path>
//       One per writable root beyond the worktree (configured extras). Vibe
//       trusts an --add-dir root as a project and loads the `.vibe/` and
//       `.agents/` config under it, so the adapter refuses a root that already
//       holds one, and VIBE_TOOLS denies writing one in any root.
//   VIBE_OUTSIDE_WORKDIR=deny
//       A call that reaches outside the working directories is refused rather
//       than asked about (a headless turn has nobody to ask).
//   VIBE_BYPASS_TOOL_PERMISSIONS=false
//       Overrides a user config that turned permission checks off.
//   VIBE_TOOLS=<json>
//       bash asks (and so is refused headless) for anything not on its
//       allowlist, which is exactly the phase's agent commands; the file tools
//       get an empty allowlist so a user's own entries cannot widen them, and
//       every tool phax names (grep included) denies reaching outside the
//       working directories whatever a user's per-tool `outside_workdir` says.
//       write_file and edit deny `<root>/.vibe/**` and `<root>/.agents/**` in
//       every root, then (a secure session) the worktree's `.git` and
//       everything under it, then (with protected paths) the worktree's
//       protected literal and `**/` entries, under its resolved path.
//       web_fetch/web_search are left alone, as Claude Code's secure flags do.
//   VIBE_ENABLE_MCP=false, VIBE_ENABLE_CONNECTORS=false
//       When the policy's MCP mode is `disabled`, `local-only` or `allowlist`:
//       no MCP server or connector tool loads. Vibe cannot load only the local
//       servers nor only an allowlist, so `local-only` and `allowlist` load
//       none (the session is marked `mcp-narrowed`).
//
// A read-only session (whatever the policy mode) enables only read_file and
// grep, plus bash when it was granted commands, in the worktree alone (no
// --add-dir), and carries the secure variables, VIBE_TOOLS and the MCP
// variables included. An unsafe session is told none of them. A sealed
// completion disables every tool (`--disabled-tools '*'`): the model still
// sees tool names, its calls are refused.
//
// Network scoping is not expressed here: the resolved policy is recorded in
// security.json only.
//
// The environment layer sits below an agent profile in Vibe's config, so a
// profile can undo any of it. `vibeConfigMismatch` reads the config a turn
// actually ran with (its export's `config`) back against what phax set: the
// confinement above (grep's `outside_workdir` and the MCP and connector
// switches included), and the model and thinking level the session was started
// with (`--model`/`--thinking`, which the adapter builds, not this file), the
// model read under the canonical name Vibe's cached catalog resolves it to.

export interface VibeFlagsInput {
  readonly security: SecurityPolicy;
  readonly cwd: string;
  /** The frozen agent commands (config ∪ gates), allowlisted for bash in order. */
  readonly agentCommands: readonly string[];
  /** The agent an unsafe session runs; secure sessions ignore it. */
  readonly unsafeAgent?: string | undefined;
  /** A read-only session enables only reading tools (plus bash when it has agent commands). */
  readonly readOnly?: boolean | undefined;
  /**
   * The protected list and the worktree's resolved path (`root`), whose entries
   * join the write_file and edit denylists of a secure session. Vibe compares
   * resolved paths, so `root` is the realpath, not necessarily `cwd`.
   */
  readonly protectedPaths?: { readonly root: string; readonly list: ProtectedList } | undefined;
}

export interface VibeFlags {
  /** `--agent <name>`, placed right after the prompt. */
  readonly agent: readonly string[];
  /** `--trust`/`--workdir`/`--add-dir`, placed after the output flags. */
  readonly scope: readonly string[];
  /** Variables merged over the process environment. */
  readonly env: Readonly<Record<string, string>>;
}

const SECURE_ENV = {
  VIBE_OUTSIDE_WORKDIR: "deny",
  VIBE_BYPASS_TOOL_PERMISSIONS: "false",
} as const;

// A confined session: a secure (or isolated) one, or any read-only one.
function confined(input: Pick<VibeFlagsInput, "security" | "readOnly">): boolean {
  return input.readOnly === true || input.security.mode !== "unsafe";
}

function readOnlyFlags(input: VibeFlagsInput): VibeFlags {
  return {
    agent: [
      "--agent",
      "accept-edits",
      ...readOnlyTools(input).flatMap((tool) => ["--enabled-tools", tool]),
    ],
    scope: ["--workdir", input.cwd],
    env: {
      ...SECURE_ENV,
      ...vibeMcpEnv(input),
      VIBE_TOOLS: JSON.stringify(vibeTools(input.agentCommands, [input.cwd])),
    },
  };
}

/** The tools a read-only session enables: read_file and grep, plus bash when it has agent commands. */
function readOnlyTools(input: VibeFlagsInput): readonly string[] {
  return input.agentCommands.length > 0 ? ["read_file", "grep", "bash"] : ["read_file", "grep"];
}

/** The flags of a sealed completion: every tool disabled, the completion's cwd, nothing writable added. */
export function buildSealedVibeFlags(cwd: string): VibeFlags {
  return {
    agent: ["--agent", "accept-edits", "--disabled-tools", "*"],
    scope: ["--workdir", cwd],
    env: SECURE_ENV,
  };
}

/** The paths under a root whose Vibe config a trusted root would load. */
export const VIBE_PROJECT_CONFIG_DIRS = [".vibe", ".agents"] as const;

/**
 * The tool settings phax gives a secure or read-only session: bash allowlists
 * exactly `agentCommands`, the file tools allowlist nothing, every named tool
 * denies reaching outside the working directories, and write_file and edit
 * deny the Vibe config directories of every root in `roots`.
 */
function vibeTools(
  agentCommands: readonly string[],
  roots: readonly string[],
  protectedEntries: readonly string[] = [],
): Record<string, Record<string, unknown>> {
  const configGuards = roots.flatMap((root) =>
    VIBE_PROJECT_CONFIG_DIRS.map((dir) => `${root}/${dir}/**`),
  );
  const denylist = [...configGuards, ...protectedEntries];
  return {
    bash: { permission: "ask", allowlist: [...agentCommands], outside_workdir: "deny" },
    read_file: { allowlist: [], outside_workdir: "deny" },
    write_file: { allowlist: [], denylist, outside_workdir: "deny" },
    edit: { allowlist: [], denylist, outside_workdir: "deny" },
    grep: { allowlist: [], outside_workdir: "deny" },
  };
}

/**
 * The variables of a confined session (secure, or read-only) that turn MCP
 * servers and connectors off: under every MCP mode but `provider-default`.
 * Vibe cannot load only the local servers nor only an allowlist, so
 * `local-only` and `allowlist` load none. An unsafe session is told nothing.
 * The session's MCP marks are read from this (src/domain/security/mcpMarks.ts).
 */
export function vibeMcpEnv(
  input: Pick<VibeFlagsInput, "security" | "readOnly">,
): Readonly<Record<string, string>> {
  return confined(input) && input.security.mcp.mode !== "provider-default"
    ? { VIBE_ENABLE_MCP: "false", VIBE_ENABLE_CONNECTORS: "false" }
    : {};
}

/**
 * The worktree's `.git` and everything under it, which a secure session's
 * write_file and edit deny (SEC-07): under the cwd, and under the worktree's
 * resolved path too when it differs, since Vibe compares resolved paths.
 */
function worktreeGitDenylist(cwd: string, resolvedRoot: string | undefined): readonly string[] {
  const roots = resolvedRoot === undefined || resolvedRoot === cwd ? [cwd] : [cwd, resolvedRoot];
  return roots.flatMap((root) => [`${root}/.git`, `${root}/.git/**`]);
}

/** The writable roots a secure session opens with `--add-dir`: every one but the cwd. */
export function vibeExtraRoots(security: SecurityPolicy, cwd: string): readonly string[] {
  return security.filesystem.allowWrite.filter((path) => path !== cwd);
}

/**
 * The argv flags and environment additions of one Vibe invocation. Throws
 * `SecurityEnforcementError` for a secure policy with no writable path.
 */
export function buildVibeFlags(input: VibeFlagsInput): VibeFlags {
  const { security, cwd } = input;
  if (input.readOnly === true) return readOnlyFlags(input);
  if (security.mode === "unsafe") {
    return {
      agent: ["--agent", input.unsafeAgent ?? "auto-approve"],
      scope: ["--trust", "--workdir", cwd],
      env: {},
    };
  }
  // secure / isolated (CLI gates isolated before reaching here; treat as
  // secure for type totality).
  if (security.filesystem.allowWrite.length === 0) {
    throw new SecurityEnforcementError({
      message:
        "Mistral Vibe secure mode requires at least one writable path in the security policy; refusing to run unconfined.",
      provider: "mistral-vibe",
      mode: security.mode,
    });
  }
  const extraRoots = vibeExtraRoots(security, cwd);
  return {
    agent: ["--agent", "accept-edits"],
    scope: ["--workdir", cwd, ...extraRoots.flatMap((path) => ["--add-dir", path])],
    env: {
      ...SECURE_ENV,
      ...vibeMcpEnv(input),
      VIBE_TOOLS: JSON.stringify(
        vibeTools(
          input.agentCommands,
          [cwd, ...extraRoots],
          // The worktree only, never the extra roots.
          [
            ...worktreeGitDenylist(cwd, input.protectedPaths?.root),
            ...(input.protectedPaths === undefined
              ? []
              : vibeProtectedDenylist(input.protectedPaths.root, input.protectedPaths.list)),
          ],
        ),
      ),
    },
  };
}

/** Whether phax confines this session: a secure (or isolated) one, or any read-only one. */
export function isConfinedVibeSession(input: VibeFlagsInput): boolean {
  return confined(input);
}

/** Why a confined session does not start beside a user `accept-edits` profile at `override`. */
export function vibeAcceptEditsOverrideRefusal(override: string): string {
  return `${override} replaces Vibe's built-in accept-edits agent, which phax's secure and read-only Vibe sessions run under, so phax cannot vouch for their confinement. Rename it (for example to my-accept-edits.toml) and pick it with --agent my-accept-edits in your own sessions.`;
}

/** Why a secure session does not start beside Vibe config at `path`, under the --add-dir `root`. */
export function vibeExtraRootConfigRefusal(path: string, root: string): string {
  return `${path} is Vibe config under a writable root phax opens with --add-dir, which Vibe trusts and loads (hooks, agents, tools), so phax cannot vouch for the session's confinement. Move it out of ${root}, or drop ${root} from security.filesystem.allowWrite.`;
}

const shown = (value: unknown): string => (value === undefined ? "absent" : JSON.stringify(value));

/** The model and thinking level phax resolved for a Vibe session. */
export interface VibeSelection {
  readonly model: string;
  readonly thinking: string;
}

/**
 * What differs between the config a confined Vibe turn ran with (its export's
 * `config`) and the config phax set for it, as `<field> is <actual>, phax set
 * <expected>`; undefined when every value phax set holds. The confinement is
 * compared first, then `active_model` against `selection.model`, and only when
 * that holds `config.models[<active_model>].thinking` against
 * `selection.thinking` (a missing `models`, entry or level shows as `absent`).
 * A field phax does not set is not compared. An unconfined session is never
 * compared.
 *
 * `active_model` holds when it is `selection.model`, or when it is the
 * canonical name of an alias group in the same config's
 * `catalog_model_aliases` that lists `selection.model`: once Vibe has cached
 * its model catalog it resolves the alias phax passed to its canonical id and
 * keys `models` by that id. Any other `active_model` is refused, and a missing
 * or malformed `catalog_model_aliases` accepts the exact model only.
 */
export function vibeConfigMismatch(
  input: VibeFlagsInput,
  config: unknown,
  selection: VibeSelection,
): string | undefined {
  if (!isConfinedVibeSession(input)) return undefined;
  if (typeof config !== "object" || config === null) {
    return `config is ${shown(config)}, phax needs the config the turn ran with`;
  }
  // The config as parsed JSON: its own fields are all there is to read.
  const actual: { readonly [key: string]: unknown } = { ...config };
  const flags = buildVibeFlags(input);
  const expected: [string, unknown, unknown][] = [
    ["bypass_tool_permissions", actual["bypass_tool_permissions"], false],
    ["outside_workdir", actual["outside_workdir"], "deny"],
  ];
  if (flags.env["VIBE_ENABLE_MCP"] !== undefined) {
    expected.push(["enable_mcp", actual["enable_mcp"], false]);
    expected.push(["enable_connectors", actual["enable_connectors"], false]);
  }
  const tools = JSON.parse(flags.env["VIBE_TOOLS"] ?? "{}") as Record<
    string,
    Record<string, unknown>
  >;
  const actualTools = actual["tools"];
  for (const [tool, settings] of Object.entries(tools)) {
    const actualTool = isPlainObject(actualTools) ? actualTools[tool] : undefined;
    for (const [key, value] of Object.entries(settings)) {
      const got = isPlainObject(actualTool) ? actualTool[key] : undefined;
      expected.push([`tools.${tool}.${key}`, got, value]);
    }
  }
  if (input.readOnly === true) {
    const enabled = actual["enabled_tools"];
    const sorted = Array.isArray(enabled)
      ? [...(enabled as unknown[])].map(String).toSorted()
      : enabled;
    expected.push(["enabled_tools", sorted, [...readOnlyTools(input)].toSorted()]);
  }
  for (const [field, got, want] of expected) {
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      return `${field} is ${shown(got)}, phax set ${JSON.stringify(want)}`;
    }
  }
  return selectionMismatch(actual, selection);
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function selectionMismatch(
  actual: Record<string, unknown>,
  selection: VibeSelection,
): string | undefined {
  const active = actual["active_model"];
  const canonical =
    active !== selection.model && isCanonicalNameOf(actual, active, selection.model);
  if (active !== selection.model && !canonical) {
    return `active_model is ${shown(active)}, phax set ${JSON.stringify(selection.model)}`;
  }
  const model = active;
  const models = actual["models"];
  const entry = isPlainObject(models) ? models[model] : undefined;
  const thinking = isPlainObject(entry) ? entry["thinking"] : undefined;
  if (thinking !== selection.thinking) {
    const named = canonical ? `${model} (Vibe's catalog name for ${selection.model})` : model;
    return `thinking of ${named} is ${shown(thinking)}, phax set ${JSON.stringify(selection.thinking)}`;
  }
  return undefined;
}

/**
 * Whether `active` is the canonical name of an alias group of the config's
 * `catalog_model_aliases` (canonical name → its aliases) listing `alias`.
 */
function isCanonicalNameOf(
  actual: Record<string, unknown>,
  active: unknown,
  alias: string,
): active is string {
  const groups = actual["catalog_model_aliases"];
  if (typeof active !== "string" || !isPlainObject(groups) || !Object.hasOwn(groups, active)) {
    return false;
  }
  const aliases = groups[active];
  return Array.isArray(aliases) && aliases.includes(alias);
}
