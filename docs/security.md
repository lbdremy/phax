# Security

PHAX applies provider-native execution boundaries to keep agents safe by default. This document describes the security modes, configuration, and how to verify your setup.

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
| `mcp.allow`             | `string[]`                                                              | `[]`              | Paths to MCP server config files passed to the agent via `--mcp-config`. Name-based allowlisting (server names like `"nx-mcp"`) is not supported; phax validates that every entry resolves to a readable file before the run starts. |

### Network Profiles

The profile expresses *intent*; enforcement depends on the provider (see
[Provider Capabilities](#provider-capabilities)). No provider applies per-domain filtering;
Codex is the only one that enforces a hard on/off egress boundary.

- **`provider-only`**: Most conservative. Under Codex this disables subprocess network
  entirely; under Claude/Mistral it is recorded but not enforced as a domain filter.
- **`dev-allowlist`**: Provider API domain plus any configured `allowDomains`, recorded in
  the policy. Under Codex this enables egress; no provider filters to the listed domains.
- **`open`**: No network restrictions (not recommended).

### MCP Modes

- **`disabled`**: MCP is disabled entirely
- **`local-only`**: No server loads, on any provider. phax has no way to tell a local server from a remote one, so it loads none and marks the session `mcp-narrowed`
- **`allowlist`**: Only the servers in the files listed in `mcp.allow` can be used. Claude Code and Codex load exactly those; Mistral Vibe loads none (`mcp-narrowed`)
- **`provider-default`**: Use the provider's default MCP behavior, including the user's own configuration on Codex. A headless Claude Code session no longer loads user-scope servers (see [What a Claude Code session loads](#what-a-claude-code-session-loads))

## CLI Override

Override the security mode from the command line:

```bash
phax run --security secure    # default, explicit
phax run --security unsafe    # legacy host-unrestricted behavior
phax run --security isolated  # stubbed: exits with error (not yet available)
```

The CLI flag takes precedence over the configuration file.

## Provider Capabilities

PHAX applies the strongest available provider-native controls for each provider:

| Provider       | Filesystem Jail                         | Network control                  |
| -------------- | --------------------------------------- | -------------------------------- |
| `claude-code`  | Strong, file-editing tools only (no OS sandbox) | None enforced (profile recorded) |
| `codex-cli`    | Strong, OS sandbox                      | On/off (sandbox egress toggle)   |
| `mistral-vibe` | Strong, file-editing tools only (no OS sandbox) | None                     |

What each provider is told, per MCP mode, for a secure session:

| Provider       | MCP `disabled` | MCP `local-only`   | MCP `allowlist`      |
| -------------- | -------------- | ------------------ | -------------------- |
| `claude-code`  | enforced       | narrowed (none)    | enforced             |
| `codex-cli`    | enforced       | narrowed (none)    | enforced             |
| `mistral-vibe` | enforced       | narrowed (none)    | narrowed (none)      |

`enforced` means the session loads exactly what the mode allows. `narrowed (none)` means it loads no server where the mode allows some, and the session is marked `mcp-narrowed`. `unsupported` means the session is told nothing that holds the mode, and it is marked `mcp-unenforced`. Unsafe sessions read `unsupported` wherever their flags carry no MCP restriction. `codex-cli` is enforced with `--ignore-user-config`, which also leaves out the rest of your `$CODEX_HOME/config.toml`: profiles, model providers and every other setting; sign-in still uses `CODEX_HOME`. `phax security status` reports the same table per MCP mode.

**On Claude Code and Vibe the filesystem jail is not an OS sandbox.** There, `strong` (the
value `security.json` records) means the file-editing tools are held to the worktree and the
writable roots. A shell command phax allows runs as an ordinary process with your user's
rights: it reads and writes wherever you can. Only Codex runs the agent's commands in an OS
sandbox.

**No provider enforces a domain allowlist.** `network.allowDomains` and the
`dev-allowlist` profile are carried into the policy and recorded in `security.json`, but no
provider applies per-domain filtering today. The only enforced network control is Codex's
sandbox egress toggle: under `provider-only`, Codex sets `network_access=false`, blocking
subprocess network entirely; `dev-allowlist`/`open` set it to `true`. Claude Code has no
native domain-allowlist flag — only `network.profile` is carried — and Mistral Vibe has no
network control at all.

### Provider-Specific Behavior

**Claude Code** (`claude-code`):

- Secure mode runs headless with `--permission-mode acceptEdits` (edits auto-approved within the working dirs, denied outside)
- Headless sessions load the repository's harness and Claude Code's bundled skills only, not your user settings, skills, plugins, hooks, rules, `CLAUDE.md` or auto-memory (see [What a Claude Code session loads](#what-a-claude-code-session-loads))
- File-editing tools restricted to the worktree cwd + `--add-dir` paths; an allowed shell command runs with the user's rights, outside any OS sandbox
- No native domain-allowlist flag; `network.profile` is recorded but not enforced as a per-domain filter
- MCP disabled or allowlisted via `--strict-mcp-config`; under `provider-default`, a headless session loads no user-scope server
- Shell is denied by default; only the phase's gate and partial commands are allowlisted (see [Shell command execution](#shell-command-execution))

**Codex CLI** (`codex-cli`):

- Secure mode uses workspace-write sandbox
- Writable roots limited to worktree + state root + configured paths
- Network egress toggled on/off by `network.profile` (`provider-only` → off); no domain allowlist
- Under `disabled`, `local-only` and `allowlist`, every agent session starts with `--ignore-user-config`: phase sessions, their fix and handoff turns (`codex exec resume` turns included) and review sessions. That leaves out every other key of `$CODEX_HOME/config.toml` (profiles, model providers, any other setting) while sign-in still uses `CODEX_HOME`. `provider-default` is the mode that keeps them
- Sealed Codex completions do not get it yet. Plan extraction, the structured call that turns a plan.md into phax-plan.json, runs Codex read-only with no MCP setting and without `--ignore-user-config`, so it still loads your `$CODEX_HOME/config.toml` and its MCP servers whatever the MCP mode. This is a known residual
- Under `allowlist`, each allowlisted server is passed to Codex on its own, as a `-c mcp_servers.<name>=…` override. An entry that is not a local command (a `url`, a name outside letters, digits, `_` and `-`, or any key phax cannot translate) is refused with exit 11, naming the file and the server. So is a server name two `mcp.allow` files both declare, naming the server and both files: Codex is given exactly one server per name
- Non-escaping approval mode
- Shell runs inside the OS sandbox — any command is permitted but confined (see [Shell command execution](#shell-command-execution))

**Mistral Vibe** (`mistral-vibe`):

- Secure mode confines every Vibe invocation through `VIBE_*` environment variables under `--agent accept-edits`: `VIBE_OUTSIDE_WORKDIR=deny`, `VIBE_BYPASS_TOOL_PERMISSIONS=false` and a `VIBE_TOOLS` JSON naming the permitted tools. phax writes no Vibe config file
- Secure mode never auto-approves and never passes `--trust`, whatever the provider entry's default agent says
- A user's own `config.toml` cannot widen a secure or read-only session: its bypass flag, its `outside_workdir`, bash allowlist entries and file-tool allowlists are overridden per invocation, per tool included
- A Vibe agent profile sits above those variables, so phax checks both sides of a turn. Before it, a secure or read-only session is refused when `$VIBE_HOME/agents/accept-edits.toml` (by default `~/.vibe/agents/accept-edits.toml`) exists: it would replace the built-in agent phax runs. Rename it, for example to `my-accept-edits.toml`, and pick it with `--agent my-accept-edits` in your own sessions. After it, phax reads the config the turn ran with from its `export.json` and refuses the turn's result when the bypass flag, `outside_workdir`, a tool setting phax made, MCP or a read-only turn's enabled tools differ, naming the field in `agent-error.log`. This also catches a resumed session that brought back the agent it last ran with
- The worktree is `--workdir`; each writable root beyond it is one `--add-dir`. Vibe trusts an `--add-dir` root as a project and loads the hooks, agents and tools under its `.vibe/` and `.agents/`, so phax refuses a secure session whose extra writable root already holds either, naming it, and `write_file` and `edit` deny `<root>/.vibe/**` and `<root>/.agents/**` in every root, the worktree included. A repository that tracks its own `.vibe/` config cannot have a phase edit it on Vibe
- A read-only session (a stop's first and closing turns, decide, authoring) runs in the worktree alone, with no `--add-dir`
- MCP servers and connectors are off (`VIBE_ENABLE_MCP=false`, `VIBE_ENABLE_CONNECTORS=false`) when `mcp.mode` is `disabled`, and under `local-only` and `allowlist` too: Vibe cannot load only some servers, so it loads none and the session is marked `mcp-narrowed`
- Its `grep` tool stays inside the working directories, like the file tools
- Network controls are unsupported
- Shell tool calls are checked against a prefix allowlist of the phase's agent commands through `VIBE_TOOLS` (see [Shell command execution](#shell-command-execution))
- Vibe 3.1.3 or later is required (`uv tool upgrade mistral-vibe`)
- Recorded as filesystem jail `strong` with command enforcement `prefix`, so secure mode forced to `mistral-vibe` runs the phase on Vibe, not on a Claude Code fallback

Example: with `providerPriority` `[mistral-vibe, claude-code]` in secure mode, the phase runs on Vibe, and its `security.json` shows `"provider": "mistral-vibe"`, `"downgraded": false` and `"marks": []`.

**Accepted loss.** Vibe's enforcement is tool-level: code that an allowed agent command runs can still read and write outside the roots, with the user's rights, as under Claude Code's allowlist.

### What a Claude Code session loads

Claude Code reads a lot besides the repository: your skills, plugins, hooks, rules, `CLAUDE.md` and auto-memory. phax keeps that layer out of the sessions nobody watches, so a run reads the same on your machine as on a colleague's, and compares in the records.

| Session     | Repository harness (`CLAUDE.md`, `.claude/skills`, `.claude/rules`, `.claude/settings.json`) | User skills and plugins | User hooks | User rules and `CLAUDE.md` | Auto-memory | Bundled skills |
| ----------- | -------------------------------------------------------------------------------------------- | ----------------------- | ---------- | -------------------------- | ----------- | -------------- |
| Headless    | loaded                                                                                       | not loaded              | not loaded | not loaded                 | not loaded  | loaded         |
| Interactive | loaded                                                                                       | loaded                  | loaded     | loaded                     | loaded      | loaded         |

- **Headless sessions** are phase sessions and their fix attempts, handoff generation, headless authoring, decide's headless handback and its corrective retry, headless and compliance review, an interactive phase's first turn, and structured completions.
- **Interactive sessions** are `phax enter`, a stop's continue and fresh-start commands, decide's interactive session and interactive review. They are your own sessions, so they keep your setup.
- **The usage probe** keeps your settings, because the authentication it checks may live there.

A headless session is launched with `--setting-sources project` right after the stream flags, and with `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` added to the environment phax runs in. Every other variable is passed unchanged.

```text
claude --print --output-format stream-json --verbose --setting-sources project --permission-mode acceptEdits ...
CLAUDE_CODE_DISABLE_AUTO_MEMORY=1
```

Still loaded in a headless session:

- Claude Code's bundled skills and the builtin `cc-plugin-*` plugins.
- Managed (organisation) settings.
- MCP servers, as the security policy's `mcp` settings decide. Under `provider-default`, user-scope servers no longer load.

Not loaded either: the repository's local layer, `CLAUDE.local.md` and `.claude/settings.local.json`. Claude Code counts them as the `local` source, which `--setting-sources project` leaves out with the user's. Personal instructions or settings kept there reach your interactive sessions only.

**Your own guardrails stop applying.** The `permissions.deny` rules and the hooks (a PreToolUse hook that blocks `rm -rf`, a secret scanner) in your `~/.claude/settings.json` or `.claude/settings.local.json` do not run in a headless session. phax's own deny rules and grants still apply, through `--settings`. In secure mode, writes outside the working directories stay denied. In unsafe mode (`bypassPermissions`), nothing else blocks what your rules blocked before. A guardrail every session must keep belongs in the repository's committed `.claude/settings.json`, or in managed settings.

A claude-code phase's `record.json` says so:

```json
"userConfig": "excluded"
```

Records of `codex-cli` and `mistral-vibe` phases say `loaded`, as do records written before 0.34.0. `excluded` describes the phase's headless sessions only. Turns you drive in the same session (`phax enter`, a stop's continue command) load your setup. So do the turns of a session that began before you upgraded and that a 0.34.0 fix attempt resumes.

**Authentication in user settings.** Because a headless session does not read `~/.claude/settings.json`, an `apiKeyHelper` or an `env` block set there (including Bedrock or Vertex settings) is not used. When no other credential is available, Claude Code reports it is not authenticated, and phax fails the phase with its own kind. It is never retried as a network or limit failure:

```text
✗ claude-code session failed (not-authenticated): Invalid API key · Please run /login
  Claude Code is not authenticated. phax's headless sessions do not load your Claude Code user settings (~/.claude/settings.json), so an apiKeyHelper or env set there is not used.
  Log in with `claude /login`, or set ANTHROPIC_API_KEY where you run phax; for Bedrock, Vertex or a gateway, export CLAUDE_CODE_USE_BEDROCK, CLAUDE_CODE_USE_VERTEX or ANTHROPIC_BASE_URL and its credentials there instead.
  session: 6f1c2a9e-0d4b-4e7a-9c3f-2b8d5e1a7c40
  See ~/.phax/runs/phax.refunds/phase-01/agent-error.log and output.jsonl
```

Pick the remedy that matches where your sessions should run. With a first-party account, run `claude /login` or set `ANTHROPIC_API_KEY` in the environment phax runs in. With Bedrock, Vertex or a company gateway, export the variables your settings' `env` block sets (`CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`, `ANTHROPIC_BASE_URL`, and their credentials) in the environment phax runs in: a headless session inherits it unchanged. There is no opt-out.

**A silent switch of account.** The failure above appears only when Claude Code finds no other credential. If your settings route Claude Code to Bedrock, Vertex or a gateway and you are also logged in with `claude /login`, or `ANTHROPIC_API_KEY` is set, a headless session authenticates with that other credential and runs. It fails nothing and warns of nothing: its traffic and its cost go to that account, not to the backend your settings name. The usage probe still loads your settings, so its verdict can describe the other account. Export the backend's variables as above to keep headless sessions on it.

**Decide after the interactive part.** `phax artifact decide`'s interactive session loads your setup and its headless handback does not. If your authentication lives in your settings, you can decide every question and then see the handback fail as `not-authenticated`, with nothing transcribed. Fix the authentication before you start a decide session.

### Skill edit grants (Claude Code)

Claude Code treats `.claude/` as a protected path and never auto-approves writes there. In a headless secure-mode session nobody can approve the prompt, so edits to `.claude/skills/**` are denied by default.

To let a phase edit skill files:

- List each `.claude/skills/...` file in the phase's planned-file sections (create, edit, or optional).
- Start the run with `phax run --allow-skill-edits`.

The phase, including its fix loop and handoff generation, may then edit or create exactly the declared files. Without the flag, a plan that declares skill files is refused before the run is created (exit code 11), with a message naming the phases and files, so re-running with the flag keeps the plan's run name. `phax resume` has no flag of its own: it inherits the consent recorded in the run's `run-status.json`, and a run without recorded consent is refused again.

**Mechanism.** The Claude adapter passes an inline `--settings` JSON with a `PermissionRequest` hook. There is one handler per declared file and per edit tool (`Edit`, `Write`, `MultiEdit`). Each handler is scoped by an absolute `if` permission rule and echoes an allow decision. The grants are recorded in `security.json` as `skillEditGrants` for every provider. Only the Claude adapter acts on them, because Codex and Vibe do not block `.claude/`. With no grants, the argv is unchanged.

**Not covered:**

- Other `.claude/` paths (`.claude/settings.json`, …) and other protected paths such as `.git` keep today's behavior.
- Undeclared sibling files: a grant covers the exact file, not its directory. Declare every file, including `references/*.md`.
- Glob paths: a declared path containing `*`, `?`, `[`, `]`, `(`, `)`, `{` or `}` is dropped, as are absolute paths and paths with `..`.

**Why not something simpler.** A `permissions.allow` rule such as `Edit(.claude/**)` has no effect, because Claude checks protected paths before it reads allow rules. A `PreToolUse` hook that returns `allow` runs, but the write is still denied. Only a `PermissionRequest` allow unblocks it. Note that `if` matches by tool name, so `Edit(...)` does not match a `Write` call, which is why each file gets one handler per tool.

### Protected paths

Some files of a project record a human decision, and a gate reads them. A linter's configuration is one: `oxlint` fails on a rule set to `error` unless `.oxlintrc.json` lowers it or turns it off, for the whole project or for some files. An agent that cannot fix a lint error can lower the rule in that file, and the gate then passes. A type checker's `tsconfig.json`, a test runner's configuration and a baseline of accepted violations are others. A plan's prose is not a boundary, and the write sandbox lets the agent, or any command it runs, write anywhere in the worktree. `protectedPaths` lists the files whose change is the operator's decision, and no phase of a run may land a change to them.

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "protectedPaths": [".oxlintrc.json", ".oxfmtrc.json", "tsconfig.json"]
}
```

**The effective protected list.** What a run actually protects is the union of: the global `protectedPaths`; the run's gate profile's own `protectedPaths`; every `runsFrom` and `protectedWrites` glob of the global `beforeGate` steps and of the profile's own (see [Gate profiles](gate-profiles.md#before-gate-steps-and-protected-writers) for `beforeGate` and protected writers); and the loaded phax.json's own path. A project that declares none of these — no global or profile `protectedPaths`, and no writer — protects nothing, as today. Once any glob is declared, phax.json's own path joins the list too, so a phase cannot widen its own boundary.

**phax.json alone declares protection.** `protectedPaths`, a top-level `beforeGate`, a profile's own `protectedPaths`, and a step's `protectedWrites`/`runsFrom` are accepted only in `phax.json`. `phax.local.json` and `~/.phax/config.json` may not carry any of them (exit 2, naming the overlay and the key), whichever profile an overlay puts in place for a workspace. The key itself is a non-empty list of globs in the dialect `assignments` globs use; a malformed entry exits 2, naming `protectedPaths[N]`. A glob inside a submodule declared in `.gitmodules` is refused, since the submodule's files are not the project's tree. An entry with no `*` or `?` that names a directory, in HEAD or on disk, is refused too (exit 2): a glob covers files, so `vendor/rules` would protect nothing; write `vendor/rules/**`. A `protectedWrites` entry must be a literal file path, named by one step only, and not matched by any `runsFrom` glob or by phax.json's own path; a `runsFrom` glob that matches no tracked file at the run's base stops `phax run` or `phax resume` with exit 2, before any agent turn. `phax validate` lists the protected paths, each with its origin.

**Each entry keeps its origin.** In `security.json`, `protectedPaths.globs` is a list of `{ glob, origin }`, origin one of `global`, `profile`, `beforeGate:<id>` or `config` (the loaded phax.json's own path). A version-3 file from an older record recorded no origin, and the package's upgrade gives `Unknown` for each.

```json
"protectedPaths": {
  "globs": [
    { "glob": ".ruleset.json", "origin": "global" },
    { "glob": "tools/prune-debt.mjs", "origin": "beforeGate:prune-debt" },
    { "glob": "debt-baseline.json", "origin": "beforeGate:prune-debt" },
    { "glob": "phax.json", "origin": "config" }
  ],
  "enforcement": "partial"
}
```

**Native rules.** Where the provider can refuse the write before it happens, phax asks it to, in secure mode only. The rule is passed for every glob that is a literal path or `**/` followed by one; any other glob gets no native rule. This covers a protected writer's `protectedWrites` and `runsFrom` paths exactly as it covers every other protected path — the agent's own session is denied them whether or not a writer also protects them — but phax lifts no native rule for the writer itself: the writer's command never runs inside an agent session, so there is nothing there to loosen.

| Provider       | Native rule                                               | Enforcement                 |
| -------------- | --------------------------------------------------------- | --------------------------- |
| `claude-code`  | `Edit(//…)` deny rules in the inline settings              | `enforced` or `partial`     |
| `mistral-vibe` | `write_file` and `edit` denylist entries                   | `enforced` or `partial`     |
| `codex-cli`    | none                                                      | `commit-check-only`         |
| unsafe mode    | none, on any provider                                     | `commit-check-only`         |

`enforced` means every glob of the list has a native rule, `partial` that some do not. The enforcement is recorded in `security.json` with the protected globs (`protectedPaths`).

**The check is the guarantee.** A native rule only covers a provider's own file tools. The check compares the phase's files with the phase base and runs after every gate attempt in the fix loop, whatever the steps' exit codes. It catches what a native rule misses: a shell command the agent runs, a gate step that writes the file, Codex and unsafe mode, a wildcard glob. It sees a created, edited (a type change included), deleted or renamed path, and the files git does not show: untracked and ignored files, an ignored file forced into the index (`git add -f`) and not committed, a tracked file dropped from the index (`git rm --cached`, read as deleted), and tracked files whose index bits hide an edit. A failed attempt goes through the usual fix loop with a prompt naming each path and the phase base commit, and asking that each be put back to its content there; the result is recorded in `gate-attribution.json`. The cost is that every check in a declaring project walks the base tree, lists every untracked file, and lists and `lstat`s every ignored one, `node_modules` included; the protected files are hashed by a single git process.

**The agent's commands and a protected writer's.** A before-gate step without `protectedWrites` is allowed to the agent exactly as a gate step is (it joins the per-command allowlist on Claude Code and Vibe, the `source` recorded as `before-gate`; see [Shell command execution](#shell-command-execution)). phax never adds a protected writer's own command to the agent's allowed set itself: that command runs only as a before-gate step, outside any agent session. phax also does not refuse, narrow or deny a configured allowance (`security.agentCommands`, a project script, an interpreter) that happens to cover a writer's command by an exact match or a token prefix. Nothing needs it to: if the agent runs the writer's command anyway, or reaches a protected file any other way, that is a change the agent made to a protected path, and the agent check below catches it before any before-gate or gate step runs, visible in the reconciliation diff — the attempt fails as a protected-paths failure, exactly as an edit made by any other means would.

**The agent's changes are checked first, before any step.** The protected-paths check above runs on the agent's changes against the phase base right after its turn, before the first before-gate step: a protected change there fails the attempt with no before-gate or gate step run, as it does today. Each before-gate step then gets its own, narrower check once it ends: a plain step (no `protectedWrites`) that changed any protected path fails the attempt, naming the step and the path; a protected writer that changed a protected path outside its own `protectedWrites` is refused outright — the worktree goes back to what it held just before that step, and the phase pauses for the operator with no fix attempt counted. A writer may freely change any path that is not protected, alongside its own `protectedWrites`.

**A commit-only resume admits only the recorded write.** When a phase paused as a failed commit after its gate passed, resuming it does not re-run the before-gate steps: it admits a change attributed to a protected writer only where the path's current content matches what the passing attempt recorded for that writer (by blob id), and otherwise pauses again as a failed commit, naming the path. A hand edit of a writer's output between the gate passing and the commit is caught the same way a hand edit of any other protected path is.

**A stated limit.** `runsFrom` protects the writer's own script and its configuration — the files its command is written to run from. It does not reach what that command's interpreter or package manager may also touch: `node_modules`, the lockfile, `package.json`, or the interpreter itself. A phase can still change these; declaring a protected writer does not close that door, and `phax` does not pretend otherwise.

**Links fail closed.** The check cannot see through a symbolic link or into a nested repository, so it counts one as a protected change wherever a protected glob could match a path below it: any `**/` glob, or a glob whose leading segments match the link's path or a path above it, letter case ignored. It names a new, retargeted or type-changed symbolic link, and an ignored one, as `symlink`, and a gitlink or an untracked directory that is a repository as `nested-repository`. An ignored symbolic link whose target is inside the worktree, such as a package manager's links under `node_modules`, is let through for a `**/` glob that cannot match across the link's own name (`**/.oxlintrc.json`, but not `**/pkg/.oxlintrc.json` for a link named `pkg`): every file below it is checked at its real path. One that leads outside the worktree, to its root or into `.phax-context/` is named; a package manager that links into a store outside the project (pnpm's global virtual store, for one) fails every phase under a `**/` glob.

**Prefer literal paths or narrow globs.** A `**/` glob matches at any depth, ignored folders included, and the check counts an ignored file as created. A file a setup or gate command writes there, such as a dependency's own `allow.json` under `node_modules` or a copied `.env`, then fails every phase from its first attempt, with nothing the agent can put back. Write `packages/*/.oxlintrc.json` rather than `**/.oxlintrc.json` when the files sit at known places.

**Letter case is ignored** on every host: `**/.OxlintRC.json` protects `.oxlintrc.json`, and a path that differs only by case matches the same entry.

**After the commit.** The check also runs where the fix loop does not:

- at a commit-only resume (a phase paused as a failed commit), against the phase base, before anything is committed: a protected change pauses the phase as a failed commit again, naming each path;
- after the handoff turn, at every resume out of a failed handoff, and when a held phase is re-entered at its hold point, against the phase's commit: a protected change pauses the phase as a failed handoff, before the handoff is validated and copied and without a phase record. The run's `lastError` names the paths.

**A stop's close is not checked.** A person who edits a protected file at a declared or held stop changes it on purpose. The change is committed with the stop and listed under `reviewCorrections`, as any other correction: in `file-reconciliation.json` at a declared stop, in `correction-reconciliation.json` at a held one.

**What the check does not resist.** A process that runs outside the sandbox (a gate step, an allowed command, any command in unsafe mode) and tampers on purpose can defeat the check in two ways it does not close:

- a clean filter added to the repository's git config: the check hashes files as `git add` does, filters included, so a protected file can hold content on disk that the gate reads while it hashes, and is committed, as its base content;
- an edit of the phase base recorded in `status.json` under phax's state root: phax reads the base once per phase entry, before the agent's turn, so an edit during the turn is not used, but a resume reads it again, and a commit-only resume or a resume out of a failed handoff has no other source.

A replace ref (`git replace`) standing a forged commit in for the base does not work: every git call the check makes reads objects as stored.

**Residual: config planted by gate code.** Gate steps and allowed commands run agent-written code unconfined on Claude Code and Vibe. That code can plant a clean filter, `diff.external` or `core.sshCommand` in the repository's common `.git/config` or a worktree's `config.worktree`, and phax's own git calls would then read it. The worktree git hardening (see "What phax does not take from the worktree") does not close this. A later change that runs gate steps and allowed commands under an OS sandbox keeping `.git` read-only will.

**Two ways on after a pause.** `resume-instructions.md` names each path still changed, the commit to put it back from by its hash (the phase base after a gate pause, the phase commit after a handoff pause) with the command that does it for each path (`git --literal-pathspecs checkout <commit> -- '<path>'`, which reads the path as a file name even when it looks like a pathspec such as `:(exclude)…`, or removing a created one), and both ways: put each file back in the phase worktree and run `phax resume <run> --yes`, or make the change on the base branch yourself and start a new run. `phax reset-phase` is not a way on: it throws the phase's work away.

**Refusals.** A skill edit grant (`--allow-skill-edits`) on a file a protected glob matches is refused at preflight with exit 11, naming the file and the entry, before any phase runs. A protected list in an overlay or over a submodule, and an entry naming a directory, are refused as the key above says.

### Shell command execution

The phase prompt and the gate fix-loop both instruct the agent to run the
phase's **gate commands** (the resolved gate profile, e.g. `pnpm typecheck`,
`pnpm test`) to verify — and fix — its own work. How that shell access is
constrained differs by provider, because each provider exposes a different
native control surface. On Codex the commands run in the OS sandbox; on Claude
Code and Vibe phax controls which commands may start, and a started command runs
with the user's rights. The allowlisted set is every
step's command in the profile, regardless of its `firing` — terminal steps
still execute at the last phase, so their commands must be allowlisted from
the start. A step's [partial commands](../README.md#partial-commands) are
allowlisted with it: the set also holds the segment prefix of every pipe segment
of every partial command in the profile, whatever the step's `firing`, recorded
in `security.json` with `source` `"partial"`. phax never runs a partial command;
it only lets the agent start it. The set also holds every global and profile
`beforeGate` step's command that has no `protectedWrites` — a plain
before-gate step is allowed to the agent exactly as a gate step is, recorded
with `source` `"before-gate"`. A protected writer's command is never added:
phax runs it itself, outside any agent session (see
[Protected paths](#protected-paths)). A [pipe](gate-profiles.md#pipes) in a gate
step or a plain before-gate step grants each of its two command strings; one in a
protected writer grants neither.

The handoff turn, and its corrective resumes, are also granted the four narrow commands `phax handoff justify`, `phax handoff add`, `phax handoff check` and `phax handoff deviations`, recorded in `security.json` with `source` `"handoff"` while the turn runs. The phase turn and a fix session do not get them, and nor does any later session: once the turn ends, accepted, refused or paused, `security.json` says the phase's posture again, so `phax enter-phase`, a held stop's sessions and the final report's agent commands show the phase's grants. The [phase guard](#protected-paths) lets these four through inside a phase worktree: they write nothing but the handoff draft, `.phax-context/handoff.json`, and read only it and the reconciliation copy. See [The phase handoff](phase-handoff.md).

| Provider       | Shell model in secure mode                                                                                                                                                                                      |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claude-code`  | **Per-command allowlist.** Bash is denied by default; phax allowlists exactly the config `agentCommands`, the gate commands and the pipe segments of the gate steps' partial commands (`--allowedTools "Bash(<cmd>:*)"`). Every other shell command is denied.                                        |
| `codex-cli`    | **OS-sandboxed execution.** Any command may run, but the `workspace-write` sandbox confines writes to the writable roots and the network profile gates egress. There is no per-command allowlist surface.       |
| `mistral-vibe` | **Prefix allowlist.** `VIBE_TOOLS` gives `bash` `permission: ask` with an allowlist equal to the phase's agent commands, so any other call is refused in a headless turn. In the 2026-10-27 probe, chained, outside-the-roots and background calls fell outside the prefixes and were refused; the real-CLI suite (`tests/e2e/vibeSecure.test.ts`) checks each from the stream's tool calls. |

Notes:

- Claude's allowlist is **exact**: a `pnpm format:check` gate permits
  `pnpm format:check`, not `pnpm format`. If a phase needs a sibling command
  (such as a formatter's write variant), add it as its own gate entry.
- Codex permits broader command execution than Claude, but this is **not** a
  filesystem-isolation downgrade — codex keeps a strong OS sandbox. For that reason
  the broader shell surface is documented here rather than emitted as a separate mark.
- Vibe's allowlist is a prefix match, recorded as `prefix` enforcement. It checks the
  call, not what an allowed command goes on to do.
- Partial commands on Claude Code: each pipe segment is its own `Bash(<prefix>:*)`
  rule. A pipe whose every segment is allowed runs; a pipe into a command no rule
  allows is denied though its first segment is allowed; and a `$(…)` form is denied
  though its outer and inner commands both start with an allowed prefix (guarded by
  `tests/e2e/claudePartialCommands.test.ts`). phax refuses a `*` in a partial command,
  because Claude Code reads `*` in a rule as a wildcard.
- Partial commands on Vibe: Vibe checks each pipe segment against the allowlist. A
  pipe whose every segment is allowed runs, and a pipe into a command off the allowlist
  is refused though its first segment is allowed (observed on Vibe 3.0.3, 2026-11-06,
  by `tests/e2e/vibeSecure.test.ts`).
- Known residual: an allowed segment prefix accepts any further options and arguments,
  as gate commands already do. A prefix that stops before a placeholder allows the tool
  on any files. Unlike a gate command, which is usually a project script, a partial
  prefix is often a general tool, so the further arguments reach more: `git diff
  --name-only` also allows `git diff --output=<path>`, which writes a file, and a prefix
  that ends at a launcher (`sh -c`, `xargs`, `env FOO=1`, `node`, `pnpm exec`) allows any
  command started through it. phax refuses none of these; `phax validate` and
  `phax run --dry-run` list every prefix so the maintainer sees what a partial grants.
  Once a test runner is allowed and the agent can write files, the allowlist is already
  not a boundary against running code.

### Read-only review sessions

The headless code review and the compliance review run read-only, granted the read-only
git commands `git log`, `git diff`, `git show`, `git status`, `git ls-files` and
`git blame`:

| Provider       | What bounds the session                                                                                                                  |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `claude-code`  | The shell is limited to those prefixes (`--allowedTools "Bash(git log:*)"`, …). The commands run with the user's rights; no OS sandbox. |
| `mistral-vibe` | `bash` is prefix-allowlisted to those commands. No OS sandbox.                                                                           |
| `codex-cli`    | The read-only OS sandbox: no writes and no network, but any reading command may run. The git list is not applied.                       |

**Known residual.** A prefix allowlist checks how a command starts, not its options.
`git diff`, `git log` and `git show` take `--output=<path>`, which writes a file anywhere the
user can write. Reproduced on 2026-10-30 on Claude Code with phax's read-only flags:
`Bash(git diff:*)` let `git diff --output=leak.txt` write the file, with no denial. It
applies to both reviews on Claude Code and, by the same prefixes, on Vibe. Codex's sandbox
blocks the write.

## Security Artifacts

Each phase writes a `security.json` artifact containing:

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

`security.json` is the `security-posture` format: `$schema` names it and the release that last changed its shape, and it has no `version` key. Its `marks` name what a session was not held to: `partial-filesystem` (the provider's jail is not strong), `mcp-unenforced` (the session was told nothing that holds the MCP mode) and `mcp-narrowed` (the session loads no server where the mode allows some). MCP marks come from what the session was told (its arguments and the environment phax adds), not from the configured mode alone.

### Validating a security.json

`parseSecurityPosture` from `@lbdremy/phax-schemas` reads a `security.json` from a run folder or a record, stamped or not. The package also ships the JSON Schema, `json/security-posture.schema.json`.

```js
import { readFileSync } from "node:fs";
import { parseSecurityPosture, toLatestSecurityPosture } from "@lbdremy/phax-schemas";

const parsed = parseSecurityPosture(JSON.parse(readFileSync("security.json", "utf8")));
if (!parsed.ok) throw new Error(`${parsed.error.path}: ${parsed.error.message}`);

console.log(parsed.shape); // "pre-schema" for a file without $schema
console.log(toLatestSecurityPosture(parsed.value));
```

A version 4 file from an older record parses as `pre-schema`, and `toLatestSecurityPosture` upgrades it without inventing a fact: where a version recorded nothing, the answer is `Unknown` (`{ "kind": "unknown" }`). That is `stop` before version 2, `protectedPaths` before version 3, and each protected glob's origin before version 4.

phax itself does not upgrade one: in a live run, a `security.json` without `$schema` is refused. `phax enter-phase` says:

```
Cannot rebuild the posture of phase "phase-02": /work/garden/.phax/runs/example.garden-sync/phase-02/security.json: a security posture written before $schema (pre-schema, version 4) is read only as a record — finish this run with the phax that started it. phax will not open its session unconfined.
```

The final report lists such a file under **Unreadable Security Files**.

These artifacts are:

- Written to `<run-path>/<phase-id>/security.json`, and rewritten by every session a resume starts, so it shows the posture that session ran under
- Emitted as `security.policy.applied` semantic telemetry events
- Included in the `final-report.md` under the **Security** section

### A stop's security record

`stop` is `null` for a phase that never stopped. When a person closes a declared or held stop (see [Interactive phases](../README.md#interactive-phases)), the close sets it and changes no other field:

```json
"stop": {
  "cause": "held",
  "personWork": "outside-phax-enforcement",
  "turns": [
    { "turn": "closing-turn-01", "kind": "closing-turn", "narrowing": "read-only-tools", "agentCommands": [] }
  ]
}
```

- `personWork` says that what the person did in the worktree, by hand, with any editor or with any agent, ran outside phax's enforcement. The rest of the file is the posture the builder ran under, which the person's work did not have.
- `turns` names each first and closing turn phax ran, retries included, with the posture it actually ran under: `read-only-tools` on Claude Code, `read-only-sandbox` on codex, and `read-only-tools` on mistral-vibe too (`read_file` and `grep` only, in the worktree alone). Every such turn runs with no agent commands. A Vibe closing turn resumes the builder's session; phax refuses its result if the session ran under another agent than the one phax set.
- A version-1 file from an older record recorded no `stop`, and the package's upgrade gives `Unknown` for it.
- The phase's record carries the file.

### What phax reads from a provider's session store

A close copies the transcript of each session it recorded into the run folder, `<run>/<phase>/interactive-transcripts/<session id>.jsonl`, with mode 0600 in a folder with mode 0700. The copies stay there: they never enter a commit or a record, whatever `records.transcript` says, because a session the person continued ran outside phax's enforcement and may hold secrets they typed. The record carries each transcript's sha256 only.

- **Roots.** `~/.claude` and `~/.codex`, moved by `CLAUDE_CONFIG_DIR` and `CODEX_HOME`. An empty variable counts as unset. phax reads no session from `~/.vibe` or `VIBE_HOME`; it only checks whether `agents/accept-edits.toml` exists there before a confined Vibe session.
- **At closing, phax reads only the transcript file of each recorded session.** Claude Code: `projects/<slug>/<session id>.jsonl`, the slug being the worktree path with every character outside `A-Z a-z 0-9` replaced by `-`. When it misses, phax tries the slug of the worktree's real path (`/var/…` is `/private/var/…` on macOS). When both miss, it lists the names under `projects/` and tries `<name>/<session id>.jsonl` in each. Codex: `sessions/YYYY/MM/DD/rollout-*-<session id>.jsonl`, listing the date directories' names.
- **Mistral Vibe: nothing.** The answer, the session id, the usage and the transcript come from the turn's own stream and from the `export.json` Vibe writes into the turn's `--output-dir`, `<turn>.vibe-export/` beside the stream. A close builds a Vibe session's transcript from the turn streams kept in the phase folder whose first entry carries the session id, so a session the person ran in Vibe's TUI has no transcript.
- **Never read:** a provider's credentials or configuration. phax reads session transcripts only; a headless Claude Code session leaves your user settings out through Claude Code's own launch option, not by phax reading them.
- **Session ids** outside letters, digits, `.`, `_` and `-` are refused before any path is built.

## Final Report Security Section

The `final-report.md` includes a **Security** section with:

- Run-level security mode
- Per-phase security posture table showing:
  - Mode, provider, sandbox status
  - Network profile and allowed domains
  - MCP mode and allowed servers
  - Downgrade status and marks
  - Providers skipped for security reasons
- A **Skill Edit Grants** table listing, per phase, the `.claude/skills/**` files granted by `--allow-skill-edits` (omitted when nothing was granted)

## Verification

Check which providers are installed and their security capabilities:

```bash
phax security status
```

This reports per-provider jail, network, and MCP capabilities from live probes.

## What phax does not take from the worktree

The agent can write the phase worktree, so phax does not trust what it finds there.

- **Hooks.** phax's git calls in a phase worktree (creating it, the phase commit, a stop's commit) run with hooks off (`core.hooksPath=/dev/null`) and `core.fsmonitor=false`.
- **The `.git` file.** Before each git call in a phase worktree, phax checks that `.git` still names the gitdir phax created, as registered in the main checkout. On a mismatch the phase fails, phax runs no git command there, and the error says what `.git` holds and what was expected. `phax reset-phase` recovers the phase; `phax resume` refuses again. Secure Vibe sessions cannot write the worktree's `.git`.
- **`.phax-context`.** phax uses it only as a real directory. A symbolic link, or any other entry, is refused and the phase fails. Remove the entry from the branch it came from, then run `phax reset-phase <run> <phase> --yes` and `phax resume <run> --yes`: `phax resume` alone reuses the worktree, which still holds it. Pulled brief records are decoded before they are recorded. It is ignored through `.git/info/exclude` in the main checkout, not your `.gitignore`, so a phase's diff no longer shows phax's ignore line. phax leaves one `/.phax-context` line in that file.
- **The review skill.** `phax review-code` follows `.claude/skills/phax-review/SKILL.md` as it was at the run's base, never the worktree copy, and warns when the run changed that file. A symlink or a missing file means the bundled skill.

**What a record written with `records.transcript: false` carries.** It holds no session stream, no gate or setup log, and no agent error log. It keeps `prompt.md`, the diff, the handoff, the gate reports and attribution, and the brief records. The toggle decides this, not the record's shape: with `records.transcript: true` a record carries every log as before, even a `skeleton` record whose session wrote no transcript. A phase record is built from an allowlist of phase-folder files, so a file the allowlist does not name is carried by neither shape. `security.json` and `status.json` keep their absolute paths.

Three residuals remain:

- Config planted in `.git/config` by gate code, described under "What the check does not resist".
- `phax enter-phase` on another project's run does not know that project's main checkout, so its git calls in that phase worktree run without the `.git` check, with hooks and with fsmonitor.
- phax takes the main checkout from the directory you run it in. A phax command run from inside a phase worktree takes that worktree for the main checkout, and its git calls there run unchecked. Run phax from the main checkout.

## Resuming a run

A run records its security mode and its provider priority when it starts, each with where it came from (`flag`, `config` or `model-routing`). A resume runs with the recorded values, and says so:

```
$ phax resume garden-sync --dry-run
Run "example.garden-sync" (state: rate_limited) — would resume from phase 3: phase-03
configuration: the run's snapshot of 2026-12-07T09:12:00.000Z
security: secure (recorded at start, from --security)
provider priority: claude-code → codex-cli (recorded for this run, from --provider-priority)
```

- **Drift is warned, the recorded value kept.** When the configuration a resume reloads with `--reload-config` gives a `security.profile` other than the run's snapshot gave, and other than the recorded mode, the resume prints `Warning: phax.local.json now says security.profile "unsafe"; this run keeps "secure", the mode it started with. Start a new run to change it.`, naming the file that sets the profile (`phax.json`, `phax.local.json` or the global overlay; `the configuration` when none does and the default applies), and resumes with the recorded mode. Nothing that has not changed is drift: a run started with `--security secure` over an `unsafe` phax.json resumes without a warning. A configuration now saying `isolated` is drift too: a run records only `secure` or `unsafe`, so a resume never runs isolated. A changed `model-routing.json` is warned the same way for a priority taken from it.
- **`phax resume` has no `--security` option.** The mode of a run does not change.
- **The banner on resume.** Resuming an `unsafe` run prints the unsafe banner below before anything else.
- **`--provider-priority` is recorded.** A priority given to a resume replaces the run's recorded priority, and every later resume keeps it without the flag. The resume prints `provider priority: codex-cli → claude-code (from --provider-priority, replaces claude-code → mistral-vibe recorded for this run)`. Pause hints are the plain `phax resume <run> --yes`.
- **A refused resume changes nothing.** The checks of the restarted phase (routing, provider confinement, the acceptance commit, the legacy check) run before the run leaves its state, so a refusal leaves the run, its lock and its files as they were.
- **`security.json` is rewritten.** Every session a resume starts rewrites its phase's `security.json` with the posture it ran under.
- **A run started by an earlier release is not resumed.** `phax resume`, `phax reset-phase` and `phax archive` refuse it with exit 2 (see [Upgrading](upgrading.md#release-by-release)).

## Unsafe Mode Warning

When running in `unsafe` mode, `phax run` prints a warning, and so does `phax resume` of an unsafe run:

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

When `secure` mode is active, providers that cannot satisfy strict security requirements are skipped during routing:

- Claude Code is the guaranteed strong baseline (never filtered)
- Codex CLI is strong and supported
- Mistral Vibe is strong (per-invocation confinement) and runs under strict secure mode

Skipped providers are recorded in `RoutingResolution.skippedForSecurity` and appear in the security artifact and final report.

## Supply-chain and distribution security

The controls above govern the *agent* PHAX runs. PHAX also hardens its own
distribution and dependency surface:

- **Verified binary installs.** The npm wrapper (`@lbdremy/phax`) downloads a
  prebuilt binary from the matching GitHub release on first run, into a private
  directory of its own under `~/.phax/bin/<version>/`. Before the binary is made
  executable or run, the installer fetches the published `<name>.sha256`
  sidecar, recomputes the download's SHA-256, and refuses to run — removing the
  private directory — on a fetch failure, malformed checksum, or mismatch. Only
  a verified binary reaches the cache path, by a single rename. Redirects are
  bounded to 5 and kept on https and GitHub hosts, and every request has a
  connect and an idle timeout. A tampered, corrupted, or misdirected release
  asset can never be executed silently (`npm/bin/phax`).
- **Reproducible release checksums.** `scripts/build-binaries.ts` writes a
  `sha256sum`-compatible `<name>.sha256` next to every release binary, and the
  release workflow publishes both. `scripts/security/release-audit.sh`
  re-verifies each binary against its sidecar.
- **npm provenance.** The release job publishes with `npm publish --provenance`,
  producing a signed build-provenance attestation that links the package to the
  workflow run and source commit.
- **No install-time code execution.** The npm wrapper defines no
  `install`/`postinstall` lifecycle scripts; nothing runs on `npm install`
  beyond fetching the verified binary on first invocation.
- **Argument-safe subprocess calls.** Every subprocess PHAX spawns (git, gh, the
  provider CLIs) uses `spawn`/`execFile` with an argv array — never a shell
  string — so there is no shell-interpolation surface. External input is decoded
  through an Effect Schema before it reaches the domain.

## Auditing the codebase (`pnpm audit:security`)

PHAX ships a reusable, dependency-free security-audit toolkit under
`scripts/security/`:

```bash
pnpm audit:security          # deps + secrets + code + release
pnpm audit:security code     # run a single check
```

Reports are written to `dist/security-audit/` (`report.md`, `findings.jsonl`,
and any per-tool output). The process exit code is gated by `FAIL_ON`
(`high` by default; `med` or `none` to widen/disable).

| Check     | What it inspects                                                                                     |
| --------- | ---------------------------------------------------------------------------------------------------- |
| `deps`    | `pnpm audit` (production advisories), lockfile hygiene, optional SBOM                                 |
| `secrets` | committed credentials — `gitleaks` if installed, else a built-in pattern scan                        |
| `code`    | injection / unsafe-exec / architecture-boundary patterns; optional `semgrep` deep pass               |
| `release` | npm publish surface, installer checksum verification, release-binary checksums, Actions pinning, provenance |

Each check uses a professional scanner when present and falls back to a built-in
check otherwise, so a fresh checkout can run the full audit with only `bash`,
`git`, and `pnpm`. `mise install` brings gitleaks and osv-scanner at the
versions `mise.toml` pins (see `CONTRIBUTING.md`, "Toolchain"); install the
other optional scanners yourself for deeper coverage:

```bash
brew install semgrep syft
```

A reviewed false-positive allowlist for the secret scan lives in `.gitleaks.toml`.
See `scripts/security/README.md` for the full toolkit reference.

## Keeping security high

- **Run the audit in CI.** The `security-audit` job of
  `.github/workflows/security.yml` runs `pnpm audit:security` on every push
  to `main` and every pull request, and daily, since a new advisory can flag
  a dependency that has not changed. It fails on a high finding
  (`FAIL_ON=high`, the script's default), and its report is uploaded as an
  artifact either way. Its `deps` check audits the production tree
  (`pnpm audit --prod`). mise installs gitleaks and osv-scanner in the job,
  so the secret and lockfile scans run at full depth there. semgrep's deep
  code pass runs only where semgrep is installed, which locally means
  `brew install semgrep`; it sends no telemetry (`--metrics=off`).
- **Scan with Semgrep in CI.** The `semgrep` job of the same workflow runs
  `semgrep ci` against the Semgrep AppSec Platform's rules (Pro and
  community) and its Supply Chain analysis. On a pull request it reports only
  what the pull request introduces; on `main`, daily and on demand, the whole
  tree. It fails on a finding from a rule the platform's policy sets to
  block. The token is the `SEMGREP_APP_TOKEN` secret, set twice: once among
  the Actions secrets and once among the Dependabot secrets, which
  Dependabot's pull requests read instead. A pull request from a fork gets no
  secret, so it scans with the public rules only (`p/default`), and says so.
  Either scan writes its findings as SARIF, which the job uploads to the
  repository's Security tab (code scanning, category `semgrep`); a fork's
  pull request, whose token is read-only, skips the upload.
- **Run the property tests deeper, daily.** The `property-tests` job of the
  same workflow runs `pnpm test:unit tests/unit/property` with 2,000 inputs per
  property from a fresh random seed per property file, each of which the log
  prints. It runs on the schedule and on demand, never on a pull request, where
  the same properties run 100 inputs from a fixed seed in the unit tier. A
  failed scheduled run is reported like the other scheduled jobs. See
  [`docs/property-tests.md`](property-tests.md) for how to replay a failure.
- **Keep dependencies fresh.** `.github/dependabot.yml` opens weekly pull
  requests for the pnpm tree and the workflows' actions: minor and patch
  updates grouped per ecosystem, each major alone. Dev/build tooling (esbuild,
  vite, vitest) is the largest advisory surface, and `pnpm audit:security deps`
  does not cover it: run `pnpm audit` over the whole tree when upgrading it.
- **Complete the tracked hardening follow-ups** in `docs/plans/2607020808-security-hardening-plan.md`:
  pin GitHub Actions to commit SHAs, add `--` separators / tighten
  `BranchNameSchema` in the git adapter, and convert `scripts/docs-cli.ts` to
  `execFileSync`.
- **Re-audit the release before publishing.** Run `pnpm deno:build-binaries`
  then `pnpm audit:security release` to confirm the shipped binaries match their
  checksums and the publish surface is clean.
- **Rotate optional-tool coverage.** Periodically run with `SCAN_HISTORY=1` so
  `gitleaks` sweeps the full git history, not just the working tree.

### Example CI job

The job `.github/workflows/security.yml` runs, blocking on a high finding (pin
each action to a full commit SHA, as the workflows do):

```yaml
  security-audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: pnpm/action-setup@v6
        with:
          cache: true
      - uses: jdx/mise-action@v5   # Node, gitleaks, osv-scanner from mise.toml/mise.lock
        with:
          version: "2026.11.1"
          cache: false
      - run: pnpm install
      - name: Security audit
        run: pnpm audit:security
```

The toolkit runs with only `bash`/`git`/`pnpm`, and auto-detects the scanners
on `PATH`: here mise provides gitleaks and osv-scanner, each checked against
its `mise.lock` checksum. The job leaves semgrep out: the workflow's `semgrep`
job scans with the platform's rules instead.

## Best Practices

1. **Default to secure**: The default `secure` mode provides the best available protection
2. **Review security artifacts**: Check `security.json` and the Security section in `final-report.md`
3. **Limit additional paths**: Only add necessary paths to `filesystem.allowRead`/`allowWrite`
4. **Use dev-allowlist sparingly**: Prefer `provider-only` network profile
5. **Verify provider capabilities**: Use `phax security status` to confirm your providers support the required controls
6. **Avoid unsafe mode**: Only use `unsafe` for debugging or trusted local development
7. **Audit before releasing**: Run `pnpm audit:security` (and the `release` check after building binaries) as part of the release checklist
