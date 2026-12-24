import { describe, expect, it } from "vitest";
import { buildCodexCompletionArgs } from "../../../src/infra/providers/codexCli.js";
import type { CompletionOptions } from "../../../src/ports/backend.js";

// ac-codex-completion: a sealed completion has no tools, so it ignores the user's Codex config
// and carries no MCP server override.

const options: CompletionOptions = {
  provider: "codex-cli",
  model: "gpt-5.5",
  effort: "medium",
  cwd: "/tmp/phax-extract-abc123",
};

describe("buildCodexCompletionArgs — sealed completion and user MCP", () => {
  it.fails("carries --ignore-user-config", () => {
    expect(buildCodexCompletionArgs(options)).toContain("--ignore-user-config");
  });

  it.fails("carries no mcp_servers override", () => {
    const args = buildCodexCompletionArgs(options);
    expect(args).toContain("--ignore-user-config");
    expect(args.filter((arg) => arg.startsWith("mcp_servers"))).toEqual([]);
  });
});
