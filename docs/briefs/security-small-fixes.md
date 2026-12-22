Write the phax spec `security-small-fixes`: phase 6 of the security roadmap ("lock, hygiene, audit toolkit"),
together with three residuals of earlier phases that are just as small. Each item already names its fix in the
2026-11-23 audit reports or in NEXT_STEPS. The spec turns each one into requirements and acceptance criteria. It
asks a question in §9 only when two fixes are both viable.

## Why

The operator plans to run a series of runs over the 2026-12-23 to 2027-01-04 holidays without watching them, and
these fixes need no decision of theirs. The findings come from
`docs/security/reports/2026-11-23-opus-high-5.5-security-report.md`, and their ranking comes from
`docs/security/reports/2026-11-23-mistral-large-4-0-high-cross-validation.md`. Before writing a requirement, check
each finding against the current code, because some lines have moved since the audit. Drop a finding that is
already fixed and say so in the spec.

## The fixes

1. **SEC-12, a live process's run lock is taken over after 30 minutes.** `classifyLock` (`src/infra/lock.ts`)
   treats a lock as stale on its age alone, even when its pid is still running. Also, `release` deletes whatever
   lock is there without checking who owns it, and `renew` is never called. When a turn or gate runs longer than
   30 minutes, `phax reset-phase` or `resume` can then take the lock and remove the worktree that the live agent is
   still writing to. A lock whose pid lives is never stale, and `release` checks an owner token before it deletes
   the lock. The spec also decides whether `renew` is removed or used.
2. **SEC-15, the skill-edit hook relies on Claude Code's `if` field alone.** Each handler in
   `src/infra/providers/claudeSkillEditSettings.ts` is a constant `echo '<allow>'` under
   `matcher: "Edit|Write|MultiEdit"`. A Claude Code build that ignored `if` would therefore approve every edit in a
   run with `--allow-skill-edits`. The hook should read `tool_input.file_path` itself and fail closed. A declared
   path that is a directory should not grant every file under it.
3. **SEC-16, run state is world-readable.** Transcripts, prompts and gate logs are created `0644` in `0755`
   directories, and only `interactive-transcripts/` gets `0600` and `0700`. The state root and its directories
   should be created `0700`, and the streams opened with mode `0600`. The audit also notes that Vibe receives the
   whole prompt in argv, where `ps` shows it. The spec says whether giving the prompt through a file or stdin
   belongs here, depending on what the installed Vibe accepts.
4. **SEC-17, terminal escape injection.** Agent text that contains ESC or OSC sequences is printed raw, because
   `NonEmptyString` accepts it. An OSC 52 sequence can then write to the clipboard, and cursor sequences can fake a
   severity or a fate, as `renderFindingList` showed. The text renderer should strip C0, C1 and bidi control
   characters, except `\n` and `\t`.
5. **SEC-24, quadratic regexes on agent text.** `/\s*[\r\n]+\s*/g` and its variants take 2.9 s on 80k spaces and
   minutes on 1 MB, and they are reachable from finding messages, briefs and authored specs. Use
   `/[^\S\r\n]*[\r\n]+[^\S\r\n]*/g` and its equivalents, and cap the field lengths. SEC-25, which bounds the
   buffering of provider and gate output, is larger and stays out.
6. **SEC-19, the repository's audit toolkit fails open.** The fallback secret scan reads `-----BEGIN…` as an
   option. The release audit's redirect check is suppressed by its own exclusion. `run-audit.sh` ignores a crashed
   check's exit code, and osv-scanner and semgrep failures pass as clean. The dependency audit covers `--prod`
   only, the code scan skips `npm/bin/phax` and `*.mts`, and the "working tree" gitleaks mode scans commits. Use
   `grep -e`, propagate the exit codes and treat a tool error as a finding. These are scripts only.
7. **Sealed Codex completions carry no MCP mode.** `buildCodexCompletionArgs` builds the arguments for plan
   extraction and the other sealed structured calls, and it has no security policy. A sealed Codex completion
   therefore still loads the user's MCP servers. This residual of `run-state-truth` sits beside SEC-01. Give
   completions the policy's MCP mode and `--ignore-user-config`, as Codex sessions already have.
8. **A Vibe `accept-edits` profile reached through `agent_paths` is caught only after the turn.** #170 refuses
   `$VIBE_HOME/agents/accept-edits.toml` before Vibe starts, but a profile in a directory that Vibe's `agent_paths`
   setting names is caught only by the check after the turn, once the turn has run. phax should read `agent_paths`
   from the config it already decodes and refuse the same way.
9. **A `**/` protected glob does not see inside a submodule, and nothing says so.** When a submodule is declared,
   `phax validate` refuses `vendor/lint-rules/allow.json` but accepts `**/allow.json` and
   `vendor/**/allow.json`, which never match the submodule's files, as spec `protected-paths` §5.4 intends. An
   operator may think that the submodule's copy is covered. The validate line should list the submodules that a
   `**/` glob skips.

## What the spec must cover

- The surface each fix shows at (a refusal, a file mode, the `phax validate` line, an exit code of an audit
  script), so that the plan can write the tests first. A test never reads a real `~/.claude`, `~/.codex` or
  `~/.vibe`.
- For fix 3, what an existing state root gets on upgrade, and the line in `docs/upgrading.md`.
- The update to NEXT_STEPS §"Security roadmap" is the operator's session's, not the run's.

## Out of scope

- SEC-25 (bounded output buffering), report A's L1, and routing the four direct `child_process` uses behind ports.
- SEC-01, SEC-03 and the larger phases of the roadmap.
