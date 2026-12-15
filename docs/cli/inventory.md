# CLI Surface Inventory

Commander surface as of phase-01. Used as authoritative source for authoring `phax.usage.kdl` in phase-02. The parity gate (phase-06) enforces that the KDL and this live tree stay in sync.

## Top-level commands

| Command | Args | Flags | Description |
|---|---|---|---|
| `validate` | — | `--config <path>` (default: `phax.json`), `--plan <path>` (default: `phax-plan.json`) | Validate phax.json and phax-plan.json without any side effects |
| `unlock` | `<short-name>` | `--force` | Remove a stale run lock |
| `enter` | `<short-name>` | — | Resume the final phase's agent session interactively |
| `enter-phase` | `<short-name> <phase-id>` | — | Resume a specific phase's agent session interactively |
| `session-info` | `<short-name>` | `--debug` | Print session diagnostics for a run |
| `shell` | `<short-name>` | — | Open a shell in the final worktree |
| `path` | `<short-name>` | — | Print the final worktree's path on one line, for scripts |
| `open` | `<short-name>` | — | Open the final worktree with the system's default opener |
| `ls` | — | `--active`, `--failed`, `--review-open`, `--archived`, `--all`, `--linked`, `--json` | List the current project's runs from the registry |
| `archive` | `<short-name>` | `--force` | Archive a completed or review_open run |
| `run` | `[short-name]` | `--plan <path>` (required), `--allow-dirty`, `--provider-priority <list>`, `--dry-run`, `--security <mode>` | Extract a plan from plan.md and run all phases, or preview with --dry-run |
| `review-handoff` | `<short-name>` | `--allow-partial` | Regenerate review-handoff.md and global file reconciliation for a review_open run |
| `publish-pr` | `<short-name>` | — | Push the final branch of a review_open run and create or reuse its GitHub PR |
| `init` | — | `--force` | Create a stamped phax.json in the current directory |
| `resume` | `<short-name>` | `--dry-run`, `-y, --yes`, `--verbose`, `--trace`, `--provider-priority <list>` | Resume a run from its next pending phase |
| `reset-phase` | `<short-name> [phase-id]` | `--dry-run`, `-y, --yes`, `--verbose`, `--trace` | Reset a stuck or failed phase so phax resume re-runs it from scratch |
| `agent` | — | — | Inspect and manage model routing and provider configuration (has subcommands) |
| `security` | — | — | Manage security configuration (has subcommands) |
| `skills` | — | — | Manage PHAX skills (has subcommands) |
| `schema` | — | — | Upgrade the configuration layers to the running phax (has subcommands) |
| `records` | — | — | Manage phax run records (has subcommands) |

Global options (on all commands): `--verbose`, `--trace`

## Nested command families

### `agent`

| Subcommand | Args | Flags | Description |
|---|---|---|---|
| `agent models` | — | — | Print the routing table and provider priority |
| `agent resolve` | — | `--model <id>` (required), `--effort <level>` (required), `--json` | Show how a model and effort request resolves to a provider and a concrete model |
| `agent probe` | — | — | Check which provider executables are available on PATH |
| `agent setup` | — | — | Set up provider integrations (has subcommands) |
| `agent setup providers` | — | `--dry-run`, `-y, --yes`, `--prune`, `--with-routing` | Write ~/.phax/providers.json from live executable probes; a first write enables the installed providers, an existing file keeps its flags |

### `security`

| Subcommand | Args | Flags | Description |
|---|---|---|---|
| `security status` | — | — | Show current security configuration and agent command allowlist |

### `skills`

| Subcommand | Args | Flags | Description |
|---|---|---|---|
| `skills install` | `<name>` | — | Install a named skill into `.claude/skills/` |

### `schema`

| Subcommand | Args | Flags | Description |
|---|---|---|---|
| `schema upgrade` | — | `--json` | Stamp phax.json, phax.local.json and the phax home's config.json with their published format when they are still in the 0.47 shape; changes only `$schema` and `version` |

### `plans`

| Subcommand | Args | Flags | Description |
|---|---|---|---|
| `plans lint` | `<plan>` | `--json` | Report a plan's mechanical defects without running it |

### `records`

| Subcommand | Args | Flags | Description |
|---|---|---|---|
| `records init` | — | `--force` | Configure records for this project: transcript, destination and auto-push |
| `records sync` | — | — | Bring the local records clone in line with its configured remote |
| `records status` | — | — | Show the pending records that are not pushed yet, by run and phase |
| `records list` | — | `--run <id>` | List records present: phase records by run and phase, authoring records by id and artifact |
| `records explain` | `<sha>` | `--prompt`, `--diff`, `--transcript`, `--gates` | Explain a commit from its record: prompt, diff, gates, handoff, transcript, usage — or a headless artifact commit's authoring record |

## Removed commands

The `*-last` commands (`shell-last`, `path-last`, `open-last`, `archive-last`) were removed before this plan. They do not appear in the runtime tree and must not appear in `phax.usage.kdl`.

## Intended Usage contract coverage

All 21 top-level commands above are intended for coverage in `phax.usage.kdl`. The nested families (`agent`, `security`, `skills`, `schema`) must be covered with their full subcommand trees. No command is intentionally omitted from the contract.

Commands that will be added in later phases (not yet in the runtime):
- `completions <shell>` — added in phase-05
