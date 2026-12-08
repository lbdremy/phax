import { describe, expect, it } from "vitest";
import { buildCodexArgs } from "../../src/infra/providers/codexCli.js";
import type { AgentRunOptions } from "../../src/ports/backend.js";
import type { SecurityPolicy } from "../../src/domain/security/types.js";
import { CODE_REVIEW_AGENT_COMMANDS } from "../../src/domain/security/agentCommands.js";

// A read-only turn at a stop runs under codex's read-only sandbox whatever the
// phase's policy: no writable roots, no network override, no unsafe bypass.

const worktree = "/example/worktrees/invoice-export/phase-03";

const securePolicy: SecurityPolicy = {
  mode: "secure",
  filesystem: {
    allowRead: [worktree, "/example/home/.phax"],
    allowWrite: [worktree, "/example/home/.phax"],
  },
  network: { profile: "dev-allowlist" },
  mcp: { mode: "disabled", allow: [] },
  agentCommands: ["pnpm test"],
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

const readOnly = (security: SecurityPolicy): AgentRunOptions => ({
  provider: "codex-cli",
  model: "gpt-6-luna",
  effort: "medium",
  cwd: worktree,
  security,
  agentCommands: [],
  readOnly: true,
});

// The read-only flags after the MCP part the policy's MCP mode gives (codexMcpFlags).
const readOnlyTail = (mcp: readonly string[]): readonly string[] => [
  "--json",
  "--skip-git-repo-check",
  ...mcp,
  "-c",
  `sandbox_mode="read-only"`,
  "-c",
  `approval_policy="never"`,
  "-m",
  "gpt-6-luna",
  "-c",
  `model_reasoning_effort="medium"`,
];

// The secure policy's `disabled` MCP mode: the user's config.toml, MCP servers included, stays out.
const READ_ONLY_TAIL = readOnlyTail(["--ignore-user-config"]);

describe("buildCodexArgs — read-only turn", () => {
  it("runs `exec` under the read-only sandbox with no writable root or network override", () => {
    expect(buildCodexArgs(readOnly(securePolicy))).toEqual([
      "exec",
      "-C",
      worktree,
      ...READ_ONLY_TAIL,
    ]);
  });

  it("runs `exec resume` under the same read-only flags", () => {
    expect(buildCodexArgs(readOnly(securePolicy), "019a2f6e-0000-4000-8000-000000000001")).toEqual([
      "exec",
      "resume",
      "019a2f6e-0000-4000-8000-000000000001",
      ...READ_ONLY_TAIL,
    ]);
  });

  it("drops an unsafe policy's bypass flag, and keeps its provider-default MCP as Codex's own", () => {
    const args = buildCodexArgs(readOnly(unsafePolicy));
    expect(args).toEqual(["exec", "-C", worktree, ...readOnlyTail([])]);
    expect(args).not.toContain("--dangerously-bypass-approvals-and-sandbox");
  });

  it("tells a read-only turn of an unsafe policy under local-only no MCP server", () => {
    const args = buildCodexArgs(
      readOnly({ ...unsafePolicy, mcp: { mode: "local-only", allow: [] } }),
    );
    expect(args).toEqual(["exec", "-C", worktree, ...readOnlyTail(["--ignore-user-config"])]);
  });

  it("never names a writable root or the network", () => {
    const args = buildCodexArgs(readOnly(securePolicy)).join(" ");
    expect(args).not.toContain("workspace-write");
    expect(args).not.toContain("writable_roots");
    expect(args).not.toContain("network_access");
  });

  it("ignores agentCommands: the read-only sandbox, not a command list, bounds the shell", () => {
    // The compliance and code reviews pass their read-only git as agentCommands;
    // codex has no per-command allowlist, so the docs say any reading command may run.
    const withGit: AgentRunOptions = {
      ...readOnly({ ...securePolicy, agentCommands: [...CODE_REVIEW_AGENT_COMMANDS] }),
      agentCommands: CODE_REVIEW_AGENT_COMMANDS,
    };
    expect(buildCodexArgs(withGit)).toEqual(buildCodexArgs(readOnly(securePolicy)));
    expect(buildCodexArgs(withGit).join(" ")).not.toContain("git ");
  });

  it("leaves a headless turn's argv as the policy builds it", () => {
    const { readOnly: _readOnly, ...headless } = readOnly(securePolicy);
    expect(buildCodexArgs(headless)).toContain(`sandbox_mode="workspace-write"`);
  });
});
