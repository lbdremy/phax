# Security

PHAX keeps agents safe by default, because it applies the execution boundaries that each provider offers natively. This page describes the security modes and their configuration, and how to verify your setup.

## Overview

PHAX supports three security modes:

| Mode       | Description                                                                                                                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `secure`   | Strongest available provider-native sandboxing. Filesystem access limited to worktree and state root, network governed by the `network.profile` (enforced only where the provider supports it — see Provider Capabilities), MCP disabled by default. **This is the default.** |
| `unsafe`   | Host-unrestricted access (legacy behavior). Use with caution.                                                                                                                                       |
| `isolated` | Planned external sandbox mode. Not yet available.                                                                                                                                                   |

## Configuration

Add a `security` block to your `phax.json`:

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "security": {
    "profile": "secure",
    "filesystem": {
      "allowRead": ["/additional/read/path"],
      "allowWrite": ["/additional/write/path"]
    },
    "network": {
      "profile": "provider-only",
      "allowDomains": ["example.com"]
    },
    "mcp": {
      "mode": "disabled",
      "allow": ["/path/to/mcp-server.json"]
    }
  }
}
```

### Configuration Options

| Field                   | Type                                                                    | Default           | Description                                               |
| ----------------------- | ----------------------------------------------------------------------- | ----------------- | --------------------------------------------------------- |
| `profile`               | `"secure"` \| `"unsafe"` \| `"isolated"`                                | `"secure"`        | The security mode for the run                             |
| `filesystem.allowRead`  | `string[]`                                                              | `[]`              | Additional read paths (added to worktree + state root)    |
| `filesystem.allowWrite` | `string[]`                                                              | `[]`              | Additional write paths (added to worktree + state root)   |
| `network.profile`       | `"provider-only"` \| `"dev-allowlist"` \| `"open"`                      | `"provider-only"` | Network restriction profile                               |
| `network.allowDomains`  | `string[]`                                                              | `[]`              | Additional allowed domains (added to provider API domain) |
| `mcp.mode`              | `"disabled"` \| `"local-only"` \| `"allowlist"` \| `"provider-default"` | `"disabled"`      | MCP access mode                                           |
| `mcp.allow`             | `string[]`                                                              | `[]`              | Paths to MCP server config files passed to the agent via `--mcp-config`. Name-based allowlisting (server names like `"nx-mcp"`) is not supported; phax validates that every entry resolves to a readable file before the run starts. A relative entry resolves against the main checkout, not against a phase's worktree. |

### Network Profiles

A network profile states what you intend, and whether it is enforced depends on the provider (see [Provider Capabilities](#provider-capabilities)). No provider filters by domain. Codex is the only provider that enforces a hard boundary, which turns egress on or off.

- **`provider-only`** is the most conservative profile. Under Codex it turns off the network of every subprocess. Under Claude Code and Mistral Vibe it is recorded, but it is not enforced as a domain filter.
- **`dev-allowlist`** allows the provider's API domain and any domain listed in `allowDomains`, and the policy records them. Under Codex it turns egress on. No provider limits egress to the listed domains.
- **`open`** applies no network restriction. It is not recommended.

### MCP Modes

- **`disabled`** turns MCP off entirely.
- **`local-only`** loads no server, on any provider. phax cannot tell a local server from a remote one, so it loads none and marks the session `mcp-narrowed`.
- **`allowlist`** allows only the servers in the files that `mcp.allow` lists. Claude Code and Codex load exactly those servers. Mistral Vibe loads none, and the session is marked `mcp-narrowed`.
- **`provider-default`** keeps the provider's default MCP behavior, which on Codex includes your own configuration. A headless Claude Code session no longer loads user-scope servers, however (see [What a Claude Code session loads](#what-a-claude-code-session-loads)).

## CLI Override

You can override the security mode from the command line:

```bash
phax run --security secure    # default, explicit
phax run --security unsafe    # legacy host-unrestricted behavior
phax run --security isolated  # stubbed: exits with error (not yet available)
```

The flag takes precedence over the configuration file.

## Provider Capabilities

For each provider, PHAX applies the strongest controls that the provider offers natively:

| Provider       | Filesystem Jail                         | Network control                  |
| -------------- | --------------------------------------- | -------------------------------- |
| `claude-code`  | Strong, file-editing tools only (no OS sandbox) | None enforced (profile recorded) |
| `codex-cli`    | Strong, OS sandbox                      | On/off (sandbox egress toggle)   |
| `mistral-vibe` | Strong, file-editing tools only (no OS sandbox) | None                     |

This table shows what each provider is told in a secure session, for each MCP mode:

| Provider       | MCP `disabled` | MCP `local-only`   | MCP `allowlist`      |
| -------------- | -------------- | ------------------ | -------------------- |
| `claude-code`  | enforced       | narrowed (none)    | enforced             |
| `codex-cli`    | enforced       | narrowed (none)    | enforced             |
| `mistral-vibe` | enforced       | narrowed (none)    | narrowed (none)      |

`enforced` means that the session loads exactly what the mode allows. `narrowed (none)` means that the session loads no server where the mode allows some, and the session is marked `mcp-narrowed`. `unsupported` means that nothing the session is told holds it to the mode, and the session is marked `mcp-unenforced`. Unsafe sessions read `unsupported` wherever their flags carry no MCP restriction. `codex-cli` is enforced with `--ignore-user-config`. That flag also leaves out the rest of your `$CODEX_HOME/config.toml`, which means its profiles, its model providers and every other setting, while sign-in still uses `CODEX_HOME`. `phax security status` reports the same table, for each MCP mode.

**On Claude Code and Vibe the filesystem jail is not an OS sandbox.** On those providers, `strong` is the value that `security.json` records, and it means that the file-editing tools are held to the worktree and the writable roots. A shell command that phax allows runs as an ordinary process with your user's rights, so it reads and writes wherever you can. Only Codex runs the agent's commands in an OS sandbox.

**No provider enforces a domain allowlist.** `network.allowDomains` and the `dev-allowlist` profile are carried into the policy and recorded in `security.json`. However, no provider filters by domain today. The only network control that is enforced is Codex's sandbox egress toggle. Under `provider-only`, Codex sets `network_access=false`, which blocks the network of every subprocess, and under `dev-allowlist` or `open` it sets it to `true`. Claude Code has no native flag for a domain allowlist, so only `network.profile` is carried. Mistral Vibe has no network control at all.

### Provider-Specific Behavior

**Claude Code** (`claude-code`):

- Secure mode runs headless with `--permission-mode acceptEdits`. Edits are approved automatically within the working directories, and denied outside them.
- A headless session loads the repository's harness and Claude Code's bundled skills only. It does not load your user settings, skills, plugins, hooks, rules, `CLAUDE.md` or auto-memory (see [What a Claude Code session loads](#what-a-claude-code-session-loads)).
- The file-editing tools are restricted to the worktree, which is the working directory, and to the `--add-dir` paths. A shell command that is allowed runs with the user's rights, outside any OS sandbox.
- Claude Code has no native flag for a domain allowlist. `network.profile` is recorded, but it is not enforced as a filter by domain.
- MCP is turned off or allowlisted through `--strict-mcp-config`. Under `provider-default`, a headless session loads no user-scope server.
- The shell is denied by default, and only the phase's gate commands and partial commands are allowlisted (see [Shell command execution](#shell-command-execution)).

**Codex CLI** (`codex-cli`):

- Secure mode uses the workspace-write sandbox.
- The writable roots are limited to the worktree, the state root and the configured paths.
- `network.profile` turns network egress on or off, and `provider-only` turns it off. There is no domain allowlist.
- Under `disabled`, `local-only` and `allowlist`, every agent session starts with `--ignore-user-config`. That covers phase sessions, their fix turns and handoff turns, including `codex exec resume` turns, and review sessions. So the session leaves out every other key of `$CODEX_HOME/config.toml`, such as profiles, model providers and any other setting, while sign-in still uses `CODEX_HOME`. `provider-default` is the mode that keeps them.
- Sealed Codex completions do not get it yet. Plan extraction is the structured call that turns a plan.md into phax-plan.json. Before 0.52.0 it ran Codex read-only, with no MCP setting and without `--ignore-user-config`, so it loaded your `$CODEX_HOME/config.toml` and its MCP servers, whatever the MCP mode. From 0.52.0 on, a sealed completion has no tools, so phax always passes it `--ignore-user-config` and never an `mcp_servers` override. It ignores your Codex config and loads no MCP server, whatever the MCP mode.
- Under `allowlist`, each allowlisted server is passed to Codex on its own, as a `-c mcp_servers.<name>=…` override. An entry that is not a local command is refused with exit 11, and the refusal names the file and the server. Such an entry is a `url`, a name with characters other than letters, digits, `_` and `-`, or any key that phax cannot translate. A server name that two `mcp.allow` files both declare is refused too, and the refusal names the server and both files, because Codex is given exactly one server per name.
- The approval mode is non-escaping.
- The shell runs inside the OS sandbox, so any command is permitted, but it is confined (see [Shell command execution](#shell-command-execution)).

**Mistral Vibe** (`mistral-vibe`):

- Secure mode confines every Vibe invocation under `--agent accept-edits`, through `VIBE_*` environment variables. These are `VIBE_OUTSIDE_WORKDIR=deny`, `VIBE_BYPASS_TOOL_PERMISSIONS=false` and a `VIBE_TOOLS` JSON that names the permitted tools. phax writes no Vibe config file.
- Secure mode never approves automatically, and it never passes `--trust`, whatever the default agent of the provider entry says.
- Your own `config.toml` cannot widen a secure or read-only session. Its bypass flag, its `outside_workdir`, its bash allowlist entries and its file-tool allowlists are overridden for each invocation, including the settings of each tool.
- A Vibe agent profile takes precedence over those variables, so phax checks both before and after a turn. Before the turn, a secure or read-only session is refused when `$VIBE_HOME/agents/accept-edits.toml` exists, because that file would replace the built-in agent that phax runs. By default the file is `~/.vibe/agents/accept-edits.toml`. Rename it, for example to `my-accept-edits.toml`, and pick it with `--agent my-accept-edits` in your own sessions. After the turn, phax reads the config that the turn ran with from its `export.json`. phax refuses the turn's result when any of these differ: the bypass flag, `outside_workdir`, a tool setting that phax made, MCP, or the enabled tools of a read-only turn. It names the field in `agent-error.log`. This check also catches a resumed session that brought back the agent it last ran with.
- The worktree is `--workdir`, and each writable root beyond it is one `--add-dir`. Vibe trusts an `--add-dir` root as a project, and loads the hooks, agents and tools under its `.vibe/` and `.agents/`. So phax refuses a secure session whose extra writable root already holds either folder, and names that root. Also, `write_file` and `edit` deny `<root>/.vibe/**` and `<root>/.agents/**` in every root, including the worktree. As a result, a phase on Vibe cannot edit the `.vibe/` config of a repository that tracks its own.
- A read-only session runs in the worktree alone, with no `--add-dir`. The read-only sessions are a stop's first and closing turns, decide and authoring.
- MCP servers and connectors are turned off with `VIBE_ENABLE_MCP=false` and `VIBE_ENABLE_CONNECTORS=false` when `mcp.mode` is `disabled`. They are also turned off under `local-only` and `allowlist`, because Vibe cannot load only some servers. So it loads none, and the session is marked `mcp-narrowed`.
- Its `grep` tool stays inside the working directories, like the file tools.
- Network controls are not supported.
- Shell tool calls are checked through `VIBE_TOOLS` against a prefix allowlist of the phase's agent commands (see [Shell command execution](#shell-command-execution)).
- Vibe 3.2.1 or later is required (`uv tool upgrade mistral-vibe`).
- Vibe is recorded with filesystem jail `strong` and command enforcement `prefix`. So when secure mode is forced to `mistral-vibe`, the phase runs on Vibe and does not fall back to Claude Code.

For example, with `providerPriority` set to `[mistral-vibe, claude-code]` in secure mode, the phase runs on Vibe. Its `security.json` then shows `"provider": "mistral-vibe"`, `"downgraded": false` and `"marks": []`.

**Accepted loss.** Vibe enforces at the level of its tools. So code that an allowed agent command runs can still read and write outside the roots with the user's rights, as it can under Claude Code's allowlist.

### What a Claude Code session loads

Claude Code reads much more than the repository, because it also reads your skills, plugins, hooks, rules, `CLAUDE.md` and auto-memory. phax keeps that layer out of the sessions that nobody watches. So a run reads the same on your machine as on a colleague's, and the two compare in the records.

| Session     | Repository harness (`CLAUDE.md`, `.claude/skills`, `.claude/rules`, `.claude/settings.json`) | User skills and plugins | User hooks | User rules and `CLAUDE.md` | Auto-memory | Bundled skills |
| ----------- | -------------------------------------------------------------------------------------------- | ----------------------- | ---------- | -------------------------- | ----------- | -------------- |
| Headless    | loaded                                                                                       | not loaded              | not loaded | not loaded                 | not loaded  | loaded         |
| Interactive | loaded                                                                                       | loaded                  | loaded     | loaded                     | loaded      | loaded         |

- **Headless sessions** are these: phase sessions and their fix attempts, handoff generation, headless authoring, decide's headless handback and its corrective retry, headless review and compliance review, an interactive phase's first turn, and structured completions.
- **Interactive sessions** are `phax enter`, a stop's continue and fresh-start commands, decide's interactive session and interactive review. They are your own sessions, so they keep your setup.
- **The usage probe** keeps your settings, because the authentication that it checks may live there.

A headless session is launched with `--setting-sources project`, right after the stream flags. phax also adds `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` to the environment it runs in, and passes every other variable unchanged.

```text
claude --print --output-format stream-json --verbose --setting-sources project --permission-mode acceptEdits ...
CLAUDE_CODE_DISABLE_AUTO_MEMORY=1
```

A headless session still loads these:

- Claude Code's bundled skills and the builtin `cc-plugin-*` plugins.
- Managed settings, which belong to your organisation.
- MCP servers, as the `mcp` settings of the security policy decide. Under `provider-default`, user-scope servers no longer load.

The repository's local layer is not loaded either, which is `CLAUDE.local.md` and `.claude/settings.local.json`. Claude Code counts that layer as the `local` source, and `--setting-sources project` leaves it out along with the user's. So personal instructions or settings that you keep there reach only your interactive sessions.

**Your own guardrails stop applying.** Your `permissions.deny` rules and your hooks do not run in a headless session when they are in `~/.claude/settings.json` or `.claude/settings.local.json`. Such a hook may be a PreToolUse hook that blocks `rm -rf`, or a secret scanner. phax's own deny rules and grants still apply, through `--settings`. In secure mode, writes outside the working directories stay denied. In unsafe mode, which is `bypassPermissions`, nothing else blocks what your rules blocked before. A guardrail that every session must keep belongs in the repository's committed `.claude/settings.json`, or in managed settings.

A claude-code phase's `record.json` says so:

```json
"userConfig": "excluded"
```

The records of `codex-cli` and `mistral-vibe` phases say `loaded`, and so do records written before 0.34.0. `excluded` describes only the phase's headless sessions. The turns that you drive in the same session load your setup, such as `phax enter` or a stop's continue command. So do the turns of a session that began before you upgraded, when a 0.34.0 fix attempt resumes it.

**Authentication in user settings.** A headless session does not read `~/.claude/settings.json`, so it does not use an `apiKeyHelper` or an `env` block set there, including Bedrock or Vertex settings. When no other credential is available, Claude Code reports that it is not authenticated. phax then fails the phase with a kind of its own, which is never retried as a network failure or a limit failure:

```text
✗ claude-code session failed (not-authenticated): Invalid API key · Please run /login
  Claude Code is not authenticated. phax's headless sessions do not load your Claude Code user settings (~/.claude/settings.json), so an apiKeyHelper or env set there is not used.
  Log in with `claude /login`, or set ANTHROPIC_API_KEY where you run phax; for Bedrock, Vertex or a gateway, export CLAUDE_CODE_USE_BEDROCK, CLAUDE_CODE_USE_VERTEX or ANTHROPIC_BASE_URL and its credentials there instead.
  session: 6f1c2a9e-0d4b-4e7a-9c3f-2b8d5e1a7c40
more: ~/.phax/runs/phax.refunds/phase-01/agent-error.log and output.jsonl
```

Pick the remedy that matches where your sessions should run. With a first-party account, run `claude /login`, or set `ANTHROPIC_API_KEY` in the environment that phax runs in. With Bedrock, Vertex or a company gateway, export in that environment the variables that the `env` block of your settings sets. These variables are `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`, `ANTHROPIC_BASE_URL` and their credentials. A headless session inherits that environment unchanged. There is no opt-out.

**A silent switch of account.** The failure above appears only when Claude Code finds no other credential. Your settings may route Claude Code to Bedrock, Vertex or a gateway while you are also logged in with `claude /login`, or while `ANTHROPIC_API_KEY` is set. A headless session then authenticates with that other credential and runs. It fails nothing and warns of nothing, but its traffic and its cost go to that account, not to the backend that your settings name. The usage probe still loads your settings, so its verdict can describe the other account. To keep headless sessions on the backend, export its variables as above.

**Decide after the interactive part.** The interactive session of `phax artifact decide` loads your setup, but its headless handback does not. So if your authentication lives in your settings, you can decide every question and then see the handback fail as `not-authenticated`, with nothing transcribed. Fix the authentication before you start a decide session.

### Skill edit grants (Claude Code)

Claude Code treats `.claude/` as a protected path, and it never approves writes there automatically. In a headless secure-mode session nobody can approve the prompt, so edits to `.claude/skills/**` are denied by default.

To let a phase edit skill files:

- List each `.claude/skills/...` file in one of the phase's planned-file sections, which are create, edit and optional.
- Start the run with `phax run --allow-skill-edits`.

The phase may then edit or create exactly the declared files, and so may its fix loop and its handoff generation. Without the flag, a plan that declares skill files is refused before the run is created, with exit code 11 and a message that names the phases and files. So when you run it again with the flag, the plan keeps its run name. `phax resume` has no flag of its own, because it inherits the consent recorded in the run's `run-status.json`. A run without recorded consent is refused again.

**Mechanism.** The Claude adapter passes an inline `--settings` JSON with a `PermissionRequest` hook. The hook has one handler for each declared file and each edit tool, which are `Edit`, `Write` and `MultiEdit`. Each handler is scoped by an absolute `if` permission rule, and it echoes an allow decision. The grants are recorded in `security.json` as `skillEditGrants` for every provider. Only the Claude adapter acts on them, because Codex and Vibe do not block `.claude/`. When there are no grants, the argv is unchanged.

**Not covered:**

- Other `.claude/` paths, such as `.claude/settings.json`, keep today's behavior, and so do other protected paths such as `.git`.
- Undeclared sibling files are not covered, because a grant covers the exact file and not its directory. Declare every file, including `references/*.md`.
- Glob paths are dropped. A declared path that contains `*`, `?`, `[`, `]`, `(`, `)`, `{` or `}` is dropped, and so are absolute paths and paths with `..`.

**Why not something simpler.** A `permissions.allow` rule such as `Edit(.claude/**)` has no effect, because Claude checks protected paths before it reads allow rules. A `PreToolUse` hook that returns `allow` runs, but the write is still denied. Only a `PermissionRequest` allow unblocks the write. Also, `if` matches by tool name, so `Edit(...)` does not match a `Write` call, and that is why each file gets one handler for each tool.

### Shell command execution

The phase prompt and the gate fix loop both tell the agent to run the phase's **gate commands**, so that it can verify its own work and fix it. The gate commands come from the resolved gate profile, for example `pnpm typecheck` and `pnpm test`. How that shell access is constrained differs from one provider to the next, because each provider exposes a different native control. On Codex the commands run in the OS sandbox. On Claude Code and Vibe, phax controls which commands may start, and a command that starts runs with the user's rights.

The allowlisted set holds the command of every step in the profile, whatever its `firing`. Terminal steps still run at the last phase, so their commands must be allowlisted from the start. A step's [partial commands](../README.md#partial-commands) are allowlisted with it. So the set also holds the segment prefix of every pipe segment of every partial command in the profile, whatever the step's `firing`, and `security.json` records each with `source` `"partial"`. phax never runs a partial command, and it only lets the agent start one.

The set also holds the command of every global and profile `beforeGate` step that has no `protectedWrites`. Such a plain before-gate step is allowed to the agent exactly as a gate step is, and it is recorded with `source` `"before-gate"`. The command of a protected writer is never added, because phax runs it itself, outside any agent session (see [Protected paths](protected-paths.md)). A [pipe](gate-profiles.md#pipes) in a gate step or in a plain before-gate step grants each of its two command strings. A pipe in a protected writer grants neither.

The handoff turn and its corrective resumes are also granted four narrow commands. These are `phax handoff justify`, `phax handoff add`, `phax handoff check` and `phax handoff deviations`, and `security.json` records them with `source` `"handoff"` while the turn runs. The phase turn and a fix session do not get them, and neither does any later session. Once the turn ends, whether accepted, refused or paused, `security.json` states the phase's posture again. So `phax enter-phase`, a held stop's sessions and the agent commands of the final report show the phase's grants. The [phase guard](protected-paths.md) lets these four commands through inside a phase worktree, because they write nothing but the handoff draft, `.phax-context/handoff.json`, and read only that draft and the copy of the reconciliation. See [The phase handoff](phase-handoff.md).

| Provider       | Shell model in secure mode                                                                                                                                                                                      |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claude-code`  | **Per-command allowlist.** Bash is denied by default; phax allowlists exactly the config `agentCommands`, the gate commands and the pipe segments of the gate steps' partial commands (`--allowedTools "Bash(<cmd>:*)"`). Every other shell command is denied.                                        |
| `codex-cli`    | **OS-sandboxed execution.** Any command may run, but the `workspace-write` sandbox confines writes to the writable roots and the network profile gates egress. There is no per-command allowlist surface.       |
| `mistral-vibe` | **Prefix allowlist.** `VIBE_TOOLS` gives `bash` `permission: ask` with an allowlist equal to the phase's agent commands, so any other call is refused in a headless turn. In the 2026-10-27 probe, chained, outside-the-roots and background calls fell outside the prefixes and were refused; the real-CLI suite (`tests/e2e/vibeSecure.test.ts`) checks each from the stream's tool calls. |

Notes:

- Claude's allowlist is **exact**. A `pnpm format:check` gate permits `pnpm format:check`, but not `pnpm format`. If a phase needs a sibling command, such as the write variant of a formatter, add it as a gate entry of its own.
- Codex permits a broader execution of commands than Claude, but this is **not** a downgrade of filesystem isolation, because Codex keeps a strong OS sandbox. For that reason the broader shell access is documented here, and not emitted as a separate mark.
- Vibe's allowlist matches a prefix, and it is recorded as `prefix` enforcement. It checks the call, but not what an allowed command goes on to do.
- On Claude Code, each pipe segment of a partial command is a `Bash(<prefix>:*)` rule of its own. A pipe runs when every one of its segments is allowed. A pipe into a command that no rule allows is denied, even though its first segment is allowed. A `$(…)` form is denied too, even though its outer and inner commands both start with an allowed prefix. `tests/e2e/claudePartialCommands.test.ts` guards these cases. phax refuses a `*` in a partial command, because Claude Code reads `*` in a rule as a wildcard.
- On Vibe, Vibe checks each pipe segment of a partial command against the allowlist. A pipe runs when every one of its segments is allowed. A pipe into a command that is not on the allowlist is refused, even though its first segment is allowed. `tests/e2e/vibeSecure.test.ts` observed this on Vibe 3.0.3, on 2026-11-06.
- Known residual: an allowed segment prefix accepts any further options and arguments, as gate commands already do. So a prefix that stops before a placeholder allows the tool on any files. A gate command is usually a project script, but a partial prefix is often a general tool, so the further arguments reach more. For example, `git diff --name-only` also allows `git diff --output=<path>`, which writes a file. A prefix that ends at a launcher allows any command started through it, such as `sh -c`, `xargs`, `env FOO=1`, `node` or `pnpm exec`. phax refuses none of these. Instead, `phax validate` and `phax run --dry-run` list every prefix, so that the maintainer sees what a partial command grants. Once a test runner is allowed and the agent can write files, the allowlist is already not a boundary against running code.

### Read-only review sessions

The headless code review and the compliance review run read-only. They are granted the read-only git commands `git log`, `git diff`, `git show`, `git status`, `git ls-files` and `git blame`:

| Provider       | What bounds the session                                                                                                                  |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `claude-code`  | The shell is limited to those prefixes (`--allowedTools "Bash(git log:*)"`, …). The commands run with the user's rights; no OS sandbox. |
| `mistral-vibe` | `bash` is prefix-allowlisted to those commands. No OS sandbox.                                                                           |
| `codex-cli`    | The read-only OS sandbox: no writes and no network, but any reading command may run. The git list is not applied.                       |

**Known residual.** A prefix allowlist checks how a command starts, but not its options. `git diff`, `git log` and `git show` take `--output=<path>`, which writes a file anywhere that the user can write. This was reproduced on 2026-10-30 on Claude Code with phax's read-only flags, where `Bash(git diff:*)` let `git diff --output=leak.txt` write the file with no denial. The residual applies to both reviews on Claude Code, and on Vibe too, because Vibe uses the same prefixes. Codex's sandbox blocks the write.

## Security Artifacts

Each phase writes a `security.json` artifact that contains:

```json
{
  "$schema": "https://docs.phax.run/schemas/security-posture/0.47.0.json",
  "mode": "secure",
  "provider": "claude-code",
  "sandboxEnabled": true,
  "filesystem": { "allowRead": ["/work/garden"], "allowWrite": ["/work/garden"] },
  "network": { "profile": "provider-only" },
  "mcp": { "mode": "disabled", "allow": [] },
  "downgraded": false,
  "marks": [],
  "agentCommands": [{ "command": "pnpm test", "source": "gate", "explicit": true, "requiredByPlan": false, "enforcement": "exact", "degraded": false }],
  "skillEditGrants": [],
  "protectedPaths": { "globs": [{ "glob": "phax.json", "origin": "config" }], "enforcement": "enforced" },
  "providerSkippedForSecurity": [],
  "stop": null
}
```

`security.json` is in the `security-posture` format. Its `$schema` names the format and the release that last changed its shape, and it has no `version` key. Its `marks` name what a session was not held to:

- `partial-filesystem` means that the provider's jail is not strong.
- `mcp-unenforced` means that nothing the session was told holds it to the MCP mode.
- `mcp-narrowed` means that the session loads no server where the mode allows some.

The MCP marks come from what the session was told, which is its arguments and the environment that phax adds, and not from the configured mode alone.

### Validating a security.json

`parseSecurityPosture` from `@lbdremy/phax-schemas` reads a `security.json` from a run folder or from a record, whether or not it is stamped. The package also ships the JSON Schema, as `json/security-posture.schema.json`.

```js
import { readFileSync } from "node:fs";
import { parseSecurityPosture, toLatestSecurityPosture } from "@lbdremy/phax-schemas";

const parsed = parseSecurityPosture(JSON.parse(readFileSync("security.json", "utf8")));
if (!parsed.ok) throw new Error(`${parsed.error.path}: ${parsed.error.message}`);

console.log(parsed.shape); // "pre-schema" for a file without $schema
console.log(toLatestSecurityPosture(parsed.value));
```

A version 4 file from an older record parses as `pre-schema`. `toLatestSecurityPosture` upgrades it without inventing a fact, so where a version recorded nothing, the answer is `Unknown` (`{ "kind": "unknown" }`). That applies to `stop` before version 2, to `protectedPaths` before version 3, and to the origin of each protected glob before version 4.

phax itself does not upgrade such a file, because in a live run it refuses a `security.json` without `$schema`. `phax enter-phase` says:

```
Cannot rebuild the posture of phase "phase-02": /work/garden/.phax/runs/example.garden-sync/phase-02/security.json: a security posture written before $schema (pre-schema, version 4) is read only as a record — finish this run with the phax that started it. phax will not open its session unconfined.
```

The final report lists such a file under **Unreadable Security Files**.

These artifacts are:

- Written to `<run-path>/<phase-id>/security.json`. Every session that a resume starts rewrites the file, so it shows the posture that the session ran under.
- Emitted as `security.policy.applied` semantic telemetry events.
- Included in `final-report.md`, under the **Security** section.

### A stop's security record

`stop` is `null` for a phase that never stopped. When a person closes a declared or held stop (see [Interactive phases](interactive-phases.md)), the close sets `stop` and changes no other field:

```json
"stop": {
  "cause": "held",
  "personWork": "outside-phax-enforcement",
  "turns": [
    { "turn": "closing-turn-01", "kind": "closing-turn", "narrowing": "read-only-tools", "agentCommands": [] }
  ]
}
```

- `personWork` says that what the person did in the worktree ran outside phax's enforcement, whether by hand, with any editor or with any agent. The rest of the file is the posture that the builder ran under, which the person's work did not have.
- `turns` names each first turn and closing turn that phax ran, retries included, with the posture that the turn actually ran under. That is `read-only-tools` on Claude Code and `read-only-sandbox` on codex. On mistral-vibe it is `read-only-tools` too, which allows only `read_file` and `grep`, in the worktree alone. Every such turn runs with no agent commands. A Vibe closing turn resumes the builder's session, and phax refuses its result if the session ran under an agent other than the one phax set.
- A version-1 file from an older record recorded no `stop`, and the package's upgrade gives `Unknown` for it.
- The phase's record carries the file.

### What phax reads from a provider's session store

A close copies the transcript of each session that it recorded into the run folder, as `<run>/<phase>/interactive-transcripts/<session id>.jsonl`. Each copy has mode 0600, in a folder with mode 0700. The copies stay there, and they never enter a commit or a record, whatever `records.transcript` says. That is because a session that the person continued ran outside phax's enforcement, and it may hold secrets they typed. The record carries only the sha256 of each transcript.

- **Roots.** phax reads from `~/.claude` and `~/.codex`, which `CLAUDE_CONFIG_DIR` and `CODEX_HOME` move. An empty variable counts as unset. phax reads no session from `~/.vibe` or `VIBE_HOME`. Before a confined Vibe session, it only checks whether `agents/accept-edits.toml` exists there.
- **At closing, phax reads only the transcript file of each recorded session.** On Claude Code, that file is `projects/<slug>/<session id>.jsonl`. The slug is the worktree path with every character outside `A-Z a-z 0-9` replaced by `-`. When that file is missing, phax tries the slug of the worktree's real path, because `/var/…` is `/private/var/…` on macOS. When both are missing, phax lists the names under `projects/` and tries `<name>/<session id>.jsonl` in each. On Codex, the file is `sessions/YYYY/MM/DD/rollout-*-<session id>.jsonl`, and phax lists the names of the date directories to find it.
- **Mistral Vibe: nothing.** The answer, the session id, the usage and the transcript come from the turn's own stream. They also come from the `export.json` that Vibe writes into the turn's `--output-dir`, which is `<turn>.vibe-export/` beside the stream. A close builds the transcript of a Vibe session from the turn streams kept in the phase folder whose first entry carries the session id. So a session that the person ran in Vibe's TUI has no transcript.
- **Never read:** a provider's credentials or configuration. phax reads only session transcripts. A headless Claude Code session leaves your user settings out through Claude Code's own launch option, and not because phax reads them.
- **Session ids** that hold characters other than letters, digits, `.`, `_` and `-` are refused before any path is built.

## Final Report Security Section

`final-report.md` includes a **Security** section with:

- The run's security mode.
- A table of each phase's security posture, which shows:
  - Mode, provider, sandbox status
  - Network profile and allowed domains
  - MCP mode and allowed servers
  - Downgrade status and marks
  - Providers skipped for security reasons
- A **Skill Edit Grants** table, which lists for each phase the `.claude/skills/**` files that `--allow-skill-edits` granted. The table is left out when nothing was granted.

## Verification

To check which providers are installed and what security they support, run:

```bash
phax security status
```

It reports each provider's jail, network and MCP capabilities, from live probes.

## What phax does not take from the worktree

The agent can write the phase worktree, so phax does not trust what it finds there.

- **Hooks.** phax's git calls in a phase worktree run with hooks off (`core.hooksPath=/dev/null`) and with `core.fsmonitor=false`. Those calls create the worktree and make the phase commit and a stop's commit.
- **The `.git` file.** Before each git call in a phase worktree, phax checks that `.git` still names the gitdir that phax created, as registered in the main checkout. When they do not match, the phase fails, and phax runs no git command there. The error says what `.git` holds and what was expected. `phax reset-phase` recovers the phase, while `phax resume` refuses again. Secure Vibe sessions cannot write the worktree's `.git`.
- **`.phax-context`.** phax uses it only as a real directory. A symbolic link, or any other kind of entry, is refused, and the phase fails. Remove the entry from the branch it came from. Then run `phax reset-phase <run> <phase> --yes` and `phax resume <run> --yes`, because `phax resume` alone reuses the worktree, which still holds the entry. Pulled brief records are decoded before they are recorded. `.phax-context` is ignored through `.git/info/exclude` in the main checkout, not through your `.gitignore`, so a phase's diff no longer shows phax's ignore line. phax leaves one `/.phax-context` line in that file.
- **The review doctrine.** `phax review-code` follows `.phax/doctrine/review.md` as the run's base commit holds it, and never the worktree's copy or a phase branch's. When the run changed that file, the command warns you and still follows the base's version. When the base has no such file, phax's default review doctrine is used. The prompt tells the session that the doctrine it was sent is the one in force, and it never points the session to the worktree's file. A symbolic link, a submodule or a directory at that path is refused as not a regular file, so no file outside the repository is read as a doctrine. A file that is empty or that phax cannot read is refused too, so the default never replaces a doctrine that your project has. When phax cannot list the base's files at all, it uses the default doctrine and warns that the base could not be read. The code-review record names the source with the base's commit and the `sha256` of its text.

**What a record written with `records.transcript: false` carries.** Such a record holds no session stream, no gate or setup log, and no agent error log. It keeps `prompt.md`, the diff, the handoff, the gate reports and attribution, and the brief records. The toggle decides this, not the shape of the record. With `records.transcript: true`, a record carries every log as before, even a `skeleton` record whose session wrote no transcript. A phase record is built from an allowlist of phase-folder files, so a file that the allowlist does not name is carried by neither shape. `security.json` and `status.json` keep their absolute paths.

Three residuals remain:

- Gate code can plant config in `.git/config`, as described under "What the check does not resist".
- `phax enter-phase` on another project's run does not know that project's main checkout. So its git calls in that phase worktree run without the `.git` check, and with hooks and fsmonitor.
- phax takes the main checkout from the directory that you run it in. A phax command run from inside a phase worktree takes that worktree for the main checkout, and its git calls there run unchecked. Run phax from the main checkout.

## Resuming a run

When a run starts, it records its security mode and its provider priority, each with where it came from, which is `flag`, `config` or `model-routing`. A resume runs with the recorded values, and says so:

```
$ phax resume garden-sync --dry-run
Run "example.garden-sync" (state: rate_limited) — would resume from phase 3: phase-03
configuration: the run's snapshot of 2026-12-07T09:12:00.000Z
security: secure (recorded at start, from --security)
provider priority: claude-code → codex-cli (recorded for this run, from --provider-priority)
```

- **A drift is warned, and the recorded value is kept.** A resume may reload the configuration with `--reload-config`. When that configuration gives a `security.profile` other than the one the run's snapshot gave, and other than the recorded mode, the resume prints `Warning: phax.local.json now says security.profile "unsafe"; this run keeps "secure", the mode it started with. Start a new run to change it.` The warning names the file that sets the profile, which is `phax.json`, `phax.local.json` or the global overlay. It says `the configuration` when no file sets it and the default applies. The resume then runs with the recorded mode. A value that has not changed is not a drift, so a run started with `--security secure` over an `unsafe` phax.json resumes without a warning. A configuration that now says `isolated` is a drift too, because a run records only `secure` or `unsafe`, so a resume never runs isolated. A changed `model-routing.json` is warned the same way, for a priority taken from it.
- **`phax resume` has no `--security` option.** The mode of a run does not change.
- **The banner on resume.** When you resume an `unsafe` run, the unsafe banner below is printed before anything else.
- **`--provider-priority` is recorded.** A priority given to a resume replaces the run's recorded priority, and every later resume keeps it without the flag. The resume prints `provider priority: codex-cli → claude-code (from --provider-priority, replaces claude-code → mistral-vibe recorded for this run)`. Pause hints are the plain `phax resume <run> --yes`.
- **A refused resume changes nothing.** The checks of the restarted phase run before the run leaves its state. They are routing, provider confinement, the acceptance commit and the legacy check. So a refusal leaves the run, its lock and its files as they were.
- **`security.json` is rewritten.** Every session that a resume starts rewrites its phase's `security.json`, with the posture that it ran under.
- **A run started by an earlier release is not resumed.** `phax resume`, `phax reset-phase` and `phax archive` refuse it with exit 2 (see [Upgrading](upgrading.md#release-by-release)).

## Unsafe Mode Warning

When it runs in `unsafe` mode, `phax run` prints a warning, and so does `phax resume` of an unsafe run:

```
┌─────────────────────────────────────────────────────────────┐
│  ⚠️  UNSAFE MODE — HOST UNRESTRICTED                               │
│                                                                 │
│  Running in unsafe mode grants the agent full host access:     │
│    • Full filesystem read/write (including ~/.ssh, /etc)       │
│    • Unrestricted network access                               │
│    • MCP servers can connect to any endpoint                  │
│    • Shell commands run with full user permissions             │
│                                                                 │
│  THIS IS NOT RECOMMENDED for untrusted prompts or code.        │
│  Use --security secure (the default) for provider-native      │
│  sandboxing, or wait for the future external-sandbox mode.     │
│                                                                 │
│  Set security.profile in phax.json to change the default.       │
└─────────────────────────────────────────────────────────────┘
```

## Routing and Security

When `secure` mode is active, routing skips the providers that cannot meet strict security requirements:

- Claude Code is the strong baseline that is guaranteed, and it is never filtered out.
- Codex CLI is strong and supported.
- Mistral Vibe is strong, because it confines each invocation, and it runs under strict secure mode.

Skipped providers are recorded in `RoutingResolution.skippedForSecurity`, and they appear in the security artifact and in the final report.

## What running phax on a repository trusts

A repository's `phax.json` carries the `setup`, `cleanup` and gate commands, and phax runs them with your rights. They run on your machine, outside the agent's sandbox, and they can read and write whatever you can. So running phax on a cloned repository is as trusted as running its build. Read the `phax.json` of a repository you did not write before you start a run on it.

Run state under the state root, `~/.phax` by default, is private. Its folders have mode 0700 and its files have mode 0600, whatever your umask says. A run that an earlier release created is tightened the first time a writing command opens it. Files that git or the agent write inside a worktree keep their own modes, but the worktrees sit under the private state root, which other users cannot traverse.

Two more rules protect that state:

- **A live process keeps its run lock.** A run lock records the process that holds it and a start-time reading of that process. The lock is stale only when the process is gone, or when its start time differs from the recorded one, because that means the pid was reused. Its age never makes it stale. Sometimes phax cannot compare the two start times, because the lock recorded none or the process's start time cannot be read now. The lock then stays held, since phax cannot tell the process that took it from another one that reused its pid. A run refuses it with the path of the lock file, and `phax unlock` refuses it too. If that process is not phax, you clear the lock yourself, either by deleting the file or with `phax unlock --force`.
- **The skill-edit hook checks the edited path.** The hook of a skill edit grant allows an edit only when the path of the edit is exactly the granted file. A granted directory never allows a file beneath it.

## Supply-chain and distribution security

The controls above govern the *agent* that PHAX runs. PHAX also hardens how it is distributed and what it depends on:

- **Verified binary installs.** The npm wrapper, `@lbdremy/phax`, downloads a prebuilt binary from the matching GitHub release on its first run. It puts the binary into a private directory of its own, under `~/.phax/bin/<version>/`. Before the binary is made executable or run, the installer fetches the published `<name>.sha256` sidecar and recomputes the SHA-256 of the download. It refuses to run, and removes the private directory, when the fetch fails, when the checksum is malformed or when they do not match. Only a verified binary reaches the cache path, through a single rename. Redirects are limited to 5 and kept on https and GitHub hosts, and every request has a connect timeout and an idle timeout. So a release asset that is corrupted, misdirected or swapped on its own is never executed. The check has a limit: the binary and its `.sha256` come from the same release, so an attacker who can replace both the binary and its `.sha256` defeats it. The attestation under "Verifying what you install" in SECURITY.md does not depend on the sidecar (`npm/bin/phax`).
- **Reproducible release checksums.** `scripts/build-binaries.ts` writes a `<name>.sha256` next to every release binary, in a format that `sha256sum` reads, and the release workflow publishes both. `scripts/security/release-audit.sh` verifies each binary again against its sidecar.
- **npm provenance.** The release job publishes with `npm publish --provenance`. That produces a signed build-provenance attestation, which links the package to the workflow run and to the source commit.
- **No install-time code execution.** The npm wrapper defines no `install` or `postinstall` lifecycle script. Nothing runs on `npm install`, and the verified binary is fetched only on the first invocation.
- **Argument-safe subprocess calls.** Every subprocess that PHAX spawns uses `spawn` or `execFile` with an argv array, and never a shell string, so there is no shell interpolation to exploit. Those subprocesses are git, gh and the provider CLIs. External input is decoded through an Effect Schema before it reaches the domain.

## Best Practices

1. **Default to secure.** The default `secure` mode gives the best protection available.
2. **Review security artifacts.** Check `security.json` and the Security section of `final-report.md`.
3. **Limit additional paths.** Add only the paths you need to `filesystem.allowRead` and `allowWrite`.
4. **Use dev-allowlist sparingly.** Prefer the `provider-only` network profile.
5. **Verify provider capabilities.** Use `phax security status` to confirm that your providers support the controls you need.
6. **Avoid unsafe mode.** Use `unsafe` only for debugging or for trusted local development.
