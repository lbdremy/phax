import { SecurityEnforcementError } from "../errors.js";
import type { SecurityPolicy } from "../security/types.js";

/** The `model_reasoning_effort` levels codex runs, passed to it unchanged. */
export type CodexEffort = "low" | "medium" | "high" | "xhigh" | "max" | "ultra";

/**
 * The codex level a routed effort runs at: the same word for low, medium,
 * high, xhigh, max and ultra; null for an effort codex has no counterpart for
 * (none, off, ultracode, or anything else).
 */
export function codexEffortOf(effort: string): CodexEffort | null {
  switch (effort) {
    case "low":
    case "medium":
    case "high":
    case "xhigh":
    case "max":
    case "ultra":
      return effort;
    default:
      return null;
  }
}

/** The answer of {@link checkCodexEffort}: the level codex runs at, or why it is refused. */
export type CodexEffortCheck =
  | { readonly kind: "level"; readonly level: CodexEffort }
  | { readonly kind: "refused"; readonly message: string };

/**
 * Whether codex may run `model` at `effort`, given the efforts its routed
 * catalog entry lists (null when no entry lists the model). An effort the
 * entry does not list, or codex has no counterpart for, is refused, naming
 * the model, the effort and the efforts codex can run the model at.
 */
export function checkCodexEffort(
  model: string,
  effort: string,
  listed: readonly string[] | null,
): CodexEffortCheck {
  if (listed === null) {
    return {
      kind: "refused",
      message: [
        `codex refused \`${model}\`, because the \`codex-cli\` catalog of \`providers.json\` does not list it`,
        "help: route the phase to a model that the `codex-cli` catalog lists",
      ].join("\n"),
    };
  }
  const level = codexEffortOf(effort);
  if (level !== null && listed.includes(effort)) return { kind: "level", level };
  const runnable = listed.filter((listedEffort) => codexEffortOf(listedEffort) !== null);
  const problem = `codex refused \`${model}\`, because it has no effort \`${effort}\``;
  return {
    kind: "refused",
    message:
      runnable.length === 0
        ? `${problem}\n  it takes no effort that codex runs`
        : [
            problem,
            `  it takes ${runnable.join(", ")}`,
            "help: give it one of the efforts it takes",
          ].join("\n"),
  };
}

/**
 * The `approval_policy` a codex command carries. Headless runs use `never`
 * (nobody can approve); an interactive continue command may use `on-request`
 * so the person approves anything outside the sandbox.
 */
export type CodexApprovalPolicy = "never" | "on-request";

// Centralized secure-mode Codex flag set. Runbook 04b will validate which of
// these the installed `codex` CLI actually enforces; corrections feed back
// here. Today's surface:
//   -c sandbox_mode="workspace-write"
//       Restricts subprocess writes to the workspace + writable_roots and (with
//       network_access=false) blocks subprocess network. Replaces the
//       --dangerously-bypass-approvals-and-sandbox vector used in unsafe mode.
//       Uses the `-c` config-override form rather than the `-s/--sandbox` flag
//       because `codex exec resume` (verified 0.136.0) does NOT accept
//       `--sandbox` — passing it makes clap reject the whole vector ("unexpected
//       argument '--sandbox'") and the secure handoff resume exits with code 2.
//       The `sandbox_mode` config key is accepted by both `codex exec` and
//       `codex exec resume` and is verified recognized under `--strict-config`.
//   -c approval_policy="never"
//       Non-interactive approval that does NOT silently escape the sandbox: a
//       sandbox denial fails the action instead of escalating to host-level
//       execution. NOTE: `codex exec` (verified 0.136.0 in runbook 04b) has NO
//       `-a`/`--ask-for-approval` flag — passing `-a never` makes clap reject
//       the whole vector ("unexpected argument '-a'"), so secure runs never
//       start. The config-key form `approval_policy="never"` is the exec-
//       compatible equivalent and was confirmed live to block an out-of-root
//       write without re-running it unsandboxed. An interactive session at a
//       stop carries `on-request` instead, so the person approves what leaves
//       the sandbox.
//   -c sandbox_workspace_write.writable_roots=[...]
//       JSON-encoded list of writable roots (worktree + ~/.phax + configured).
//       Codex de-duplicates roots; including cwd is harmless.
//   -c sandbox_workspace_write.network_access=true|false
//       Controls subprocess network. provider-only → false (most conservative;
//       the codex parent process still reaches api.openai.com outside the
//       sandbox boundary). dev-allowlist/open → true. Codex offers no
//       domain-level allowlist, and the policy carries none — only the binary
//       network.profile maps here (04b confirmed no provider enforces domains).
//
// MCP is not among these flags: `codexMcpFlags` (./codexMcp.ts) builds it, for
// secure, unsafe and read-only sessions alike — `--ignore-user-config` under
// `disabled`, `local-only` and `allowlist` (no server of the user's
// ~/.codex/config.toml, nor of a project's, starts), plus one
// `-c mcp_servers.<name>={…}` per allowlisted local server under `allowlist`.
//
// Not yet expressible via Codex CLI flags (tracked in 04b):
//   - Per-command allowlist: Codex provides no command-level restriction flag.
//     The frozen agentCommands set (config ∪ gates) is recorded in security.json
//     with enforcement: "none"; the sandbox boundary is the effective constraint.
export function buildCodexSecurityFlags(
  security: SecurityPolicy,
  approval: CodexApprovalPolicy = "never",
): string[] {
  if (security.mode === "unsafe") {
    return ["--dangerously-bypass-approvals-and-sandbox"];
  }
  // secure / isolated (CLI gates isolated before reaching here; treat as
  // secure for type totality).
  if (security.filesystem.allowWrite.length === 0) {
    throw new SecurityEnforcementError({
      message: [
        "the security policy has no writable path, so phax does not run Codex CLI in secure mode",
        "  secure mode needs at least one writable path, and phax refuses to run with `danger-full-access` instead",
        "help: give the security policy at least one writable path",
      ].join("\n"),
      provider: "codex-cli",
      mode: security.mode,
    });
  }

  const writableRootsJson = JSON.stringify([...security.filesystem.allowWrite]);
  const networkAccess = security.network.profile !== "provider-only";

  return [
    "-c",
    `sandbox_mode="workspace-write"`,
    "-c",
    `approval_policy="${approval}"`,
    "-c",
    `sandbox_workspace_write.writable_roots=${writableRootsJson}`,
    "-c",
    `sandbox_workspace_write.network_access=${networkAccess}`,
  ];
}
