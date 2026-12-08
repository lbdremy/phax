Write the phax spec `run-state-truth`: security roadmap phase 2, "run state tells the truth". What a run was started
with stays what it runs with, and what phax records about a session's confinement is what the provider was actually
told. One run, with the two Small follow-ups that touch the same files.

## Why

The two security audits of 2026-11-23 (`docs/security/reports/`) found that a run's state can say one thing while
the run does another:

- **SEC-04.** `phax resume` ignores the mode a run was started with. `run-status.json` does not store it, so a resume
  falls back to the config's `security.profile`: a run started with `--security secure` over an `unsafe` config
  resumes unsafe, silently. The unsafe banner prints only from `phax run`, and a resumed phase does not rewrite
  `security.json`.
- **SEC-05.** Codex: phax records the MCP policy as enforced but passes nothing for it (`codexFlags.ts`, the code says
  so). Under the default `mcp.mode: "disabled"`, Codex still loads every `[mcp_servers]` entry of the user's Codex
  config, outside the workspace-write sandbox, while `security.json` says `mcp: disabled` with no mark.
- **SEC-36.** Vibe: `grep` gets no `outside_workdir` override although the docs say "per tool included";
  `mcp.mode: "local-only"` enables every server, remote ones included; `resolveReviewSecurityPolicy` grants a bare
  `["git"]` (unused today, every caller is read-only).
- **A run does not keep its `--provider-priority`.** A resume without the flag routes by `providers.json`: on
  2026-10-28 a Claude run resumed on Vibe. The hints repeat the flag; the run should remember it.
- **A refused `phax resume` should leave the run as it was.** It used to move the run to `running` before the start
  preflight re-checked it, so a refusal (exit 11) made the run `failed`. Part of this has since been fixed
  (`reentryReading` in `src/app/executePlan.ts`, `checkResume` in `src/app/resumeCheck.ts` from
  `agent-cli-ergonomics`): re-check what is left, refusal by refusal, before planning anything.

## The direction (the operator's, 2026-12-07)

1. **A run persists what it was started with and resumes with it.** The effective security mode and the provider
   priority are recorded in the run's state at start, required fields with no default. A resume uses them. A
   resume that would run differently (a flag or a config that now says otherwise) is refused or warned, and the spec
   decides which; it never downgrades silently. The unsafe banner prints on resume too. A resumed phase rewrites
   `security.json` for its session.
2. **`security.json` records what the provider was told, not what phax intended.** Where a policy is enforced, the
   flags that enforce it exist. Where it cannot be, the session carries a mark (`mcp-unenforced` and the like) and
   the capability table says `unsupported`. The docs table follows the code.
3. **Codex MCP is enforced where Codex allows it**: no MCP server in `disabled` and `secure`, only the allowlisted
   ones in allowlist mode (the audit names `-c mcp_servers={}`). Until a flag is proven to work, the session is
   marked `mcp-unenforced` and nothing claims otherwise.
4. **Vibe's gaps close**: `grep` gets its `outside_workdir` override like the other tools; `local-only` enables only
   local servers; the review policy names exactly the git subcommands it needs.
5. **A refused resume changes nothing**: the run's state, phase state and last error are as they were.

## Probes the spec needs (outside a phase)

A phase agent cannot verify a real provider's behaviour. Following the spike doctrine, the plan writes the probe and a
person runs it; the findings are pasted into the spec's evidence before approval or into the run's review:

- Does `codex exec -c mcp_servers={}` (the codex-cli version phax supports) start no MCP server from the user's Codex
  config? And does a worktree's `.codex/config.toml` load when the main repository is trusted (the audit's SEC-01-style
  path)?
- The probe reads only what it creates: a temporary `CODEX_HOME` with a made-up config and a made-up local MCP server,
  never the user's `~/.codex`, never `auth.json` or any credential.

## What exists (read it first)

- `docs/security/reports/2026-11-23-opus-high-5.5-security-report.md` (SEC-04, SEC-05, SEC-36) and the
  cross-validation report beside it; NEXT_STEPS.md §"Security roadmap", phase 2; `docs/security.md`.
- `src/schemas/status.ts` (run-status), `src/app/executePlan.ts`, `src/app/resumeCheck.ts`,
  `src/cli/definitions/resume.ts`, `src/cli/definitions/run.ts` (the unsafe banner).
- `src/domain/session/codexFlags.ts`, the Vibe flags beside it, `capabilities.ts`, `security.json`'s schema and writer.
- The routing layer's provider priority (`--provider-priority`, `providers.json`), the `model-routing` skill.

## Questions for the spec's §9

1. **A resume whose flags or config disagree with the persisted mode or priority**: refuse (exit 11, naming the
   difference and how to start a new run), warn and keep the persisted value, or let an explicit flag override it
   on the record. Recommendation first, each option framed by what it abandons; a downgrade to `unsafe` is never
   silent whichever is chosen.
2. **Runs started before the upgrade**: their `run-status.json` has no mode or priority. Read them by their own
   shape and resume with today's behaviour, marked as such, or refuse until reset. No back-compat shim in the new
   shape either way.
3. **Codex allowlist mode** if Codex can only disable all servers: unsupported (refused at start) or all-off with a
   mark.

## Persisted shapes

`run-status` gains required fields, so its current shape is frozen under `src/schemas/history/` with behaviour-corpus
cases in the same change; `security.json` may move too. Name every shape that moves. Freezing brings modules into the
schemas package closure, which `tests/unit/architecturalGuards.test.ts` checks exactly; that guard is the operator's,
lifted before the run with a `CLOSURE_SRC_PENDING` list: say which modules it names.

## Out of scope

SEC-34 (the environment passed to agents and gates), the OS sandbox (`secure-mode-sandbox`), security phases 3 and 6,
SEC-01 and SEC-03.
