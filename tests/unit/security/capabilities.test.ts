import { describe, expect, it } from "vitest";
import type {
  CommandEnforcement,
  JailStrength,
  McpSupport,
  SecurityMark,
} from "../../../src/domain/security/capabilities.js";
import {
  ENFORCED_MCP_MODES,
  PROVIDER_SECURITY_CAPABILITIES,
  evaluateProviderSecurity,
  securityFilterFor,
} from "../../../src/domain/security/capabilities.js";
import { mcpMarksOf, toldMcpPart } from "../../../src/domain/security/mcpMarks.js";
import type { McpMode, SecurityPolicy } from "../../../src/domain/security/types.js";
import type { ProviderId } from "../../../src/domain/routing/types.js";
import { claudePermissionFlags } from "../../../src/domain/session/claudePermissionFlags.js";
import type { CodexMcpServer } from "../../../src/domain/session/codexMcp.js";
import { buildVibeFlags } from "../../../src/domain/session/vibeFlags.js";

// Compile-time checks: public API types are referenced in typed variables below.
const filesystemJailSample: JailStrength = "strong";
const mcpSupportSample: McpSupport = "narrowed";
const markSample: SecurityMark = "mcp-narrowed";
const commandEnforcementSample: CommandEnforcement = "prefix";
void filesystemJailSample;
void mcpSupportSample;
void markSample;
void commandEnforcementSample;

const securePolicy: SecurityPolicy = {
  mode: "secure",
  filesystem: { allowRead: ["/repo"], allowWrite: ["/repo"] },
  network: { profile: "provider-only" },
  mcp: { mode: "disabled", allow: [] },
  agentCommands: [],
  failClosed: true,
};

const unsafePolicy: SecurityPolicy = {
  mode: "unsafe",
  filesystem: { allowRead: [], allowWrite: [] },
  network: { profile: "open" },
  mcp: { mode: "provider-default", allow: [] },
  agentCommands: [],
  failClosed: false,
};

describe("PROVIDER_SECURITY_CAPABILITIES", () => {
  it("claude-code has strong filesystem jail, enforces disabled and allowlist and narrows local-only", () => {
    const cap = PROVIDER_SECURITY_CAPABILITIES["claude-code"];
    expect(cap.filesystemJail).toBe("strong");
    expect(cap.mcp).toEqual({
      disabled: "enforced",
      "local-only": "narrowed",
      allowlist: "enforced",
    });
  });

  it("codex-cli has strong filesystem jail, enforces disabled and allowlist and narrows local-only", () => {
    const cap = PROVIDER_SECURITY_CAPABILITIES["codex-cli"];
    expect(cap.filesystemJail).toBe("strong");
    expect(cap.mcp).toEqual({
      disabled: "enforced",
      "local-only": "narrowed",
      allowlist: "enforced",
    });
  });

  it("mistral-vibe has strong filesystem jail, enforces disabled and narrows local-only and allowlist", () => {
    const cap = PROVIDER_SECURITY_CAPABILITIES["mistral-vibe"];
    expect(cap.filesystemJail).toBe("strong");
    expect(cap.mcp).toEqual({
      disabled: "enforced",
      "local-only": "narrowed",
      allowlist: "narrowed",
    });
  });

  it("lists every MCP mode but provider-default, in report order", () => {
    const modes: readonly McpMode[] = ENFORCED_MCP_MODES;
    expect(modes).toEqual(["disabled", "local-only", "allowlist"]);
  });

  it("claude-code has prefix command enforcement", () => {
    expect(PROVIDER_SECURITY_CAPABILITIES["claude-code"].commandEnforcement).toBe("prefix");
  });

  it("codex-cli has none command enforcement", () => {
    expect(PROVIDER_SECURITY_CAPABILITIES["codex-cli"].commandEnforcement).toBe("none");
  });

  it("mistral-vibe has prefix command enforcement", () => {
    expect(PROVIDER_SECURITY_CAPABILITIES["mistral-vibe"].commandEnforcement).toBe("prefix");
  });
});

describe("evaluateProviderSecurity — unsafe mode", () => {
  it("claude-code is satisfiable and not downgraded in unsafe mode", () => {
    const result = evaluateProviderSecurity("claude-code", unsafePolicy);
    expect(result.satisfiesStrict).toBe(true);
    expect(result.downgraded).toBe(false);
    expect(result.marks).toEqual([]);
    expect(result.notes).toEqual([]);
  });

  it("codex-cli is satisfiable and not downgraded in unsafe mode", () => {
    const result = evaluateProviderSecurity("codex-cli", unsafePolicy);
    expect(result.satisfiesStrict).toBe(true);
    expect(result.downgraded).toBe(false);
    expect(result.marks).toEqual([]);
  });

  it("mistral-vibe is satisfiable and not downgraded in unsafe mode", () => {
    const result = evaluateProviderSecurity("mistral-vibe", unsafePolicy);
    expect(result.satisfiesStrict).toBe(true);
    expect(result.downgraded).toBe(false);
    expect(result.marks).toEqual([]);
    expect(result.notes).toEqual([]);
  });
});

describe("evaluateProviderSecurity — secure mode, claude-code", () => {
  it("satisfies strict security", () => {
    const result = evaluateProviderSecurity("claude-code", securePolicy);
    expect(result.satisfiesStrict).toBe(true);
    expect(result.downgraded).toBe(false);
  });

  it("has no marks", () => {
    const result = evaluateProviderSecurity("claude-code", securePolicy);
    expect(result.marks).toEqual([]);
  });

  it("has no notes", () => {
    const result = evaluateProviderSecurity("claude-code", securePolicy);
    expect(result.notes).toEqual([]);
  });

  it("carries the provider through", () => {
    const result = evaluateProviderSecurity("claude-code", securePolicy);
    expect(result.provider).toBe("claude-code");
  });
});

describe("evaluateProviderSecurity — secure mode, codex-cli", () => {
  it("satisfies strict security", () => {
    const result = evaluateProviderSecurity("codex-cli", securePolicy);
    expect(result.satisfiesStrict).toBe(true);
    expect(result.downgraded).toBe(false);
  });

  it("has no marks or notes", () => {
    const result = evaluateProviderSecurity("codex-cli", securePolicy);
    expect(result.marks).toEqual([]);
    expect(result.notes).toEqual([]);
  });
});

describe("evaluateProviderSecurity — secure mode, mistral-vibe", () => {
  it("satisfies strict security and is not downgraded", () => {
    const result = evaluateProviderSecurity("mistral-vibe", securePolicy);
    expect(result.satisfiesStrict).toBe(true);
    expect(result.downgraded).toBe(false);
  });

  it("has no marks or notes", () => {
    const result = evaluateProviderSecurity("mistral-vibe", securePolicy);
    expect(result.marks).toEqual([]);
    expect(result.notes).toEqual([]);
  });
});

const NX_SERVER: CodexMcpServer = { name: "nx", command: "npx", args: ["-y", "nx-mcp"], env: {} };

/** A secure phase session's policy under `mcpMode`, allowlisting one file under `allowlist`. */
const secureUnder = (mode: McpMode): SecurityPolicy => ({
  ...securePolicy,
  mcp: { mode, allow: mode === "allowlist" ? ["/mcp/nx.json"] : [] },
});

const isMcpFlag = (arg: string): boolean => arg.includes("mcp");

/** The marks a capability record cell stands for. */
const MARKS_OF_SUPPORT: Record<McpSupport, readonly string[]> = {
  enforced: [],
  narrowed: ["mcp-narrowed"],
  unsupported: ["mcp-unenforced"],
};

describe("the MCP capability record follows what a secure session is told", () => {
  for (const provider of ["claude-code", "codex-cli", "mistral-vibe"] as const) {
    for (const mode of ENFORCED_MCP_MODES) {
      it(`${provider} under ${mode}: ${PROVIDER_SECURITY_CAPABILITIES[provider].mcp[mode]}`, () => {
        const security = secureUnder(mode);
        const told = toldMcpPart({
          provider,
          security,
          readOnly: false,
          codexServers: [NX_SERVER],
        });
        expect(
          mcpMarksOf({ provider, securityMode: "secure", mcpMode: mode, readOnly: false, ...told }),
        ).toEqual(MARKS_OF_SUPPORT[PROVIDER_SECURITY_CAPABILITIES[provider].mcp[mode]]);
      });
    }
  }
});

describe("toldMcpPart is the MCP part each adapter splices", () => {
  it("tells Codex --ignore-user-config, and each allowlisted server under allowlist", () => {
    const told = (mode: McpMode) =>
      toldMcpPart({
        provider: "codex-cli",
        security: secureUnder(mode),
        readOnly: false,
        codexServers: [NX_SERVER],
      }).argv;
    expect(told("provider-default")).toEqual([]);
    expect(told("disabled")).toEqual(["--ignore-user-config"]);
    expect(told("local-only")).toEqual(["--ignore-user-config"]);
    expect(told("allowlist")).toEqual([
      "--ignore-user-config",
      "-c",
      'mcp_servers.nx={command="npx",args=["-y","nx-mcp"],env={}}',
    ]);
  });

  it("tells Claude Code the MCP flags of its permission flags, and a read-only session --strict-mcp-config alone", () => {
    for (const mode of ["disabled", "local-only", "allowlist", "provider-default"] as const) {
      const security = secureUnder(mode);
      const permission = claudePermissionFlags({
        security,
        cwd: "/repo",
        agentCommands: [],
        grantSettings: undefined,
      });
      const { argv } = toldMcpPart({
        provider: "claude-code",
        security,
        readOnly: false,
        codexServers: [],
      });
      // The told part sits whole in the permission flags, and no MCP flag sits outside it.
      expect(permission.join("\n")).toContain(argv.join("\n"));
      expect(permission.filter(isMcpFlag)).toEqual(argv.filter(isMcpFlag));
      expect(
        toldMcpPart({ provider: "claude-code", security, readOnly: true, codexServers: [] }).argv,
      ).toEqual(["--strict-mcp-config"]);
    }
    expect(
      toldMcpPart({
        provider: "claude-code",
        security: { ...unsafePolicy, mcp: { mode: "disabled", allow: [] } },
        readOnly: false,
        codexServers: [],
      }).argv,
    ).toEqual([]);
  });

  it("tells Vibe the MCP variables of its flags' environment", () => {
    for (const mode of ["disabled", "local-only", "allowlist", "provider-default"] as const) {
      for (const policy of [securePolicy, unsafePolicy]) {
        for (const readOnly of [false, true]) {
          const security = { ...policy, mcp: { mode, allow: [] } };
          const { env } = buildVibeFlags({ security, cwd: "/repo", agentCommands: [], readOnly });
          const told = toldMcpPart({
            provider: "mistral-vibe",
            security,
            readOnly,
            codexServers: [],
          });
          expect(told.argv).toEqual([]);
          expect(told.env).toEqual(
            Object.fromEntries(
              Object.entries(env).filter(([key]) => key.startsWith("VIBE_ENABLE_")),
            ),
          );
        }
      }
    }
  });
});

describe("mcpMarksOf reads every provider's told part", () => {
  const CODEX = ["exec", "--json"];
  const CODEX_TOLD = [...CODEX, "--ignore-user-config"];
  const CODEX_NX = [...CODEX_TOLD, "-c", 'mcp_servers.nx={command="npx",args=[],env={}}'];
  const CLAUDE = ["-p", "--permission-mode", "acceptEdits"];
  const CLAUDE_STRICT = [...CLAUDE, "--strict-mcp-config"];
  const CLAUDE_NX = [...CLAUDE_STRICT, "--mcp-config", "/mcp/nx.json"];
  const VIBE_OFF = { VIBE_ENABLE_MCP: "false", VIBE_ENABLE_CONNECTORS: "false" };

  const rows: ReadonlyArray<
    readonly [
      ProviderId,
      McpMode,
      readonly string[],
      Readonly<Record<string, string>>,
      readonly string[],
    ]
  > = [
    ["codex-cli", "disabled", CODEX, {}, ["mcp-unenforced"]],
    ["codex-cli", "disabled", CODEX_TOLD, {}, []],
    ["codex-cli", "local-only", CODEX, {}, ["mcp-unenforced"]],
    ["codex-cli", "local-only", CODEX_TOLD, {}, ["mcp-narrowed"]],
    ["codex-cli", "allowlist", CODEX, {}, ["mcp-unenforced"]],
    ["codex-cli", "allowlist", CODEX_TOLD, {}, ["mcp-narrowed"]],
    ["codex-cli", "allowlist", CODEX_NX, {}, []],
    ["claude-code", "disabled", CLAUDE, {}, ["mcp-unenforced"]],
    ["claude-code", "disabled", CLAUDE_STRICT, {}, []],
    ["claude-code", "local-only", CLAUDE, {}, ["mcp-unenforced"]],
    ["claude-code", "local-only", CLAUDE_STRICT, {}, ["mcp-narrowed"]],
    ["claude-code", "allowlist", CLAUDE, {}, ["mcp-unenforced"]],
    ["claude-code", "allowlist", CLAUDE_STRICT, {}, ["mcp-narrowed"]],
    ["claude-code", "allowlist", CLAUDE_NX, {}, []],
    ["mistral-vibe", "disabled", [], {}, ["mcp-unenforced"]],
    ["mistral-vibe", "disabled", [], VIBE_OFF, []],
    ["mistral-vibe", "disabled", [], { VIBE_ENABLE_MCP: "false" }, ["mcp-unenforced"]],
    ["mistral-vibe", "local-only", [], {}, ["mcp-unenforced"]],
    ["mistral-vibe", "local-only", [], VIBE_OFF, ["mcp-narrowed"]],
    ["mistral-vibe", "allowlist", [], {}, ["mcp-unenforced"]],
    ["mistral-vibe", "allowlist", [], VIBE_OFF, ["mcp-narrowed"]],
  ];

  for (const [provider, mcpMode, argv, env, marks] of rows) {
    for (const securityMode of ["secure", "unsafe"] as const) {
      it(`${provider} ${securityMode} under ${mcpMode}, told ${[...argv.slice(-2), ...Object.keys(env)].join(" ")}: ${JSON.stringify(marks)}`, () => {
        for (const readOnly of [false, true]) {
          expect(mcpMarksOf({ provider, securityMode, mcpMode, readOnly, argv, env })).toEqual(
            marks,
          );
        }
      });
    }
  }
});

describe("evaluateProviderSecurity — MCP", () => {
  it("gives no MCP mark whatever the MCP mode: a session's MCP marks follow what it is told", () => {
    for (const mode of ["disabled", "local-only", "allowlist", "provider-default"] as const) {
      for (const provider of ["claude-code", "codex-cli", "mistral-vibe"] as const) {
        for (const policy of [securePolicy, unsafePolicy]) {
          const result = evaluateProviderSecurity(provider, {
            ...policy,
            mcp: { mode, allow: [] },
          });
          expect(result.marks, `${provider} ${policy.mode} ${mode}`).toEqual([]);
          expect(result.satisfiesStrict).toBe(true);
        }
      }
    }
  });
});

describe("evaluateProviderSecurity — secure mode, network profile interaction", () => {
  it("strict satisfaction is independent of network profile (no domain allowlist exists)", () => {
    const openNetworkPolicy: SecurityPolicy = {
      ...securePolicy,
      network: { profile: "open" },
    };
    // A strong filesystem jail is the only gate; the network profile does not
    // change whether a provider satisfies strict secure mode.
    expect(evaluateProviderSecurity("claude-code", openNetworkPolicy).satisfiesStrict).toBe(true);
    expect(evaluateProviderSecurity("codex-cli", openNetworkPolicy).satisfiesStrict).toBe(true);
    expect(evaluateProviderSecurity("mistral-vibe", openNetworkPolicy).satisfiesStrict).toBe(true);
  });
});

describe("evaluateProviderSecurity — commandEnforcement does not affect strictness", () => {
  it("codex-cli (commandEnforcement:none) still satisfies strict in secure mode", () => {
    const result = evaluateProviderSecurity("codex-cli", securePolicy);
    expect(result.satisfiesStrict).toBe(true);
    expect(result.downgraded).toBe(false);
  });
});

describe("securityFilterFor", () => {
  it("allows every provider outside secure mode", () => {
    const filter = securityFilterFor(unsafePolicy);
    expect(filter("claude-code")).toEqual({ allowed: true });
    expect(filter("codex-cli")).toEqual({ allowed: true });
    expect(filter("mistral-vibe")).toEqual({ allowed: true });
  });

  it("in secure mode allows every provider, each holding a strong jail", () => {
    const filter = securityFilterFor(securePolicy);
    expect(filter("claude-code")).toEqual({ allowed: true });
    expect(filter("codex-cli")).toEqual({ allowed: true });
    expect(filter("mistral-vibe")).toEqual({ allowed: true });
  });
});

// No shipped provider is partial today: a capability table of our own keeps
// the refusal pinned for the next one that is.
describe("a provider with a partial filesystem jail", () => {
  const partialTable = {
    ...PROVIDER_SECURITY_CAPABILITIES,
    "mistral-vibe": {
      ...PROVIDER_SECURITY_CAPABILITIES["mistral-vibe"],
      filesystemJail: "partial",
    },
  } as const;

  it("is marked partial-filesystem, downgraded and not strict in secure mode", () => {
    expect(evaluateProviderSecurity("mistral-vibe", securePolicy, partialTable)).toEqual({
      provider: "mistral-vibe",
      satisfiesStrict: false,
      downgraded: true,
      marks: ["partial-filesystem"],
      notes: [],
    });
  });

  it("is refused by secure routing, naming the mark, and allowed outside secure mode", () => {
    expect(securityFilterFor(securePolicy, partialTable)("mistral-vibe")).toEqual({
      allowed: false,
      reason: "cannot satisfy strict secure mode (partial-filesystem)",
    });
    expect(securityFilterFor(securePolicy, partialTable)("claude-code")).toEqual({ allowed: true });
    expect(securityFilterFor(unsafePolicy, partialTable)("mistral-vibe")).toEqual({
      allowed: true,
    });
  });
});
