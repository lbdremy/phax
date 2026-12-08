/**
 * A session's MCP marks are read from what it was told, its argument vector and the environment
 * phax adds, never from the configured mode alone (spec run-state-truth, ac-codex-capability, marks
 * part). Acceptance tests of phase-08, which implements `mcpMarksOf`; today it throws
 * `not implemented: mcpMarksOf`.
 */
import { describe, expect, it } from "vitest";
import type { ProviderId } from "../../../src/domain/routing/types.js";
import { mcpMarksOf } from "../../../src/domain/security/mcpMarks.js";

const WORKTREE = "/runs/acme.foo/worktrees/phase-01";

/** A secure Codex phase session's argument vector as phax builds it, without `--ignore-user-config`. */
const CODEX_SECURE_ARGV: readonly string[] = [
  "exec",
  "-C",
  WORKTREE,
  "--json",
  "--skip-git-repo-check",
  "-c",
  'sandbox_mode="workspace-write"',
  "-c",
  'approval_policy="never"',
  "-c",
  `sandbox_workspace_write.writable_roots=["${WORKTREE}"]`,
  "-c",
  "sandbox_workspace_write.network_access=false",
  "-m",
  "gpt-6.2-sol",
  "-c",
  'model_reasoning_effort="high"',
];

/** The same vector told `--ignore-user-config`. */
const CODEX_IGNORING_USER_CONFIG: readonly string[] = [
  ...CODEX_SECURE_ARGV.slice(0, 5),
  "--ignore-user-config",
  ...CODEX_SECURE_ARGV.slice(5),
];

/** An unsafe Claude Code session's argument vector: no `--strict-mcp-config`. */
const CLAUDE_UNSAFE_ARGV: readonly string[] = [
  "-p",
  "--output-format",
  "stream-json",
  "--verbose",
  "--model",
  "claude-opus-5-5",
  "--dangerously-skip-permissions",
];

describe("mcpMarksOf reads the marks from what the session was told", () => {
  // ac-codex-capability: marks
  it.fails("marks a secure Codex session under disabled whose argv lacks --ignore-user-config mcp-unenforced", () => {
    expect(
      mcpMarksOf({
        provider: "codex-cli",
        securityMode: "secure",
        mcpMode: "disabled",
        readOnly: false,
        argv: CODEX_SECURE_ARGV,
        env: {},
      }),
    ).toEqual(["mcp-unenforced"]);
  });

  // ac-codex-capability: marks
  it.fails("marks nothing for a secure Codex session under disabled told --ignore-user-config", () => {
    expect(
      mcpMarksOf({
        provider: "codex-cli",
        securityMode: "secure",
        mcpMode: "disabled",
        readOnly: false,
        argv: CODEX_IGNORING_USER_CONFIG,
        env: {},
      }),
    ).toEqual([]);
  });

  // ac-codex-capability: marks
  it.fails("marks a secure Codex session under local-only told --ignore-user-config mcp-narrowed", () => {
    expect(
      mcpMarksOf({
        provider: "codex-cli",
        securityMode: "secure",
        mcpMode: "local-only",
        readOnly: false,
        argv: CODEX_IGNORING_USER_CONFIG,
        env: {},
      }),
    ).toEqual(["mcp-narrowed"]);
  });

  // ac-unsafe-mcp-marked
  it.fails("marks an unsafe Claude Code session under disabled whose argv carries no --strict-mcp-config mcp-unenforced", () => {
    expect(
      mcpMarksOf({
        provider: "claude-code",
        securityMode: "unsafe",
        mcpMode: "disabled",
        readOnly: false,
        argv: CLAUDE_UNSAFE_ARGV,
        env: {},
      }),
    ).toEqual(["mcp-unenforced"]);
  });

  // ac-codex-capability: marks
  it.fails("marks nothing under provider-default, whatever the provider, mode and argv", () => {
    const providers: readonly ProviderId[] = ["claude-code", "codex-cli", "mistral-vibe"];
    for (const provider of providers) {
      for (const securityMode of ["secure", "unsafe"] as const) {
        for (const argv of [CODEX_SECURE_ARGV, CODEX_IGNORING_USER_CONFIG, CLAUDE_UNSAFE_ARGV]) {
          for (const readOnly of [false, true]) {
            expect(
              mcpMarksOf({
                provider,
                securityMode,
                mcpMode: "provider-default",
                readOnly,
                argv,
                env: {},
              }),
              `${provider} ${securityMode}${readOnly ? " read-only" : ""}`,
            ).toEqual([]);
          }
        }
      }
    }
  });
});
