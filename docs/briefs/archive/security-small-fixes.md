Write the phax spec `security-small-fixes`: phase 6 of the security roadmap ("lock, hygiene, audit toolkit"),
together with a few residuals and new findings that are just as small. Each item already names its fix in an audit
report, in NEXT_STEPS or in the triage of 2026-12-22. The spec turns each one into requirements and acceptance
criteria. It asks a question in §9 only when two fixes are both viable.

## Why

The operator plans to run a series of runs over the 2026-12-23 to 2027-01-04 holidays without watching them, and
these fixes need no decision of theirs. The findings come from three sources:

- `docs/security/reports/2026-11-23-opus-high-5.5-security-report.md`, ranked by
  `docs/security/reports/2026-11-23-mistral-large-4-0-high-cross-validation.md`;
- a static review of main at `a7271e26` (2026-12-21), whose 34 findings were checked against main at `7c6c59b7` on
  2026-12-22. That triage confirmed most of them, mapped them to the SEC ids above, found three new ones and
  corrected two of this brief's own fixes. Its numbers appear below as "review #N".

Before writing a requirement, check each finding against the current code, because lines move. Drop a finding that
is already fixed and say so in the spec.

## The fixes

1. **SEC-12, a live process's run lock is taken over after 30 minutes** (review #28). `classifyLock`
   (`src/infra/lock.ts`) treats a lock as stale on its age alone, even when its pid is still running. Also,
   `release` deletes whatever lock is there without checking who owns it, and `renew` is never called. When a turn
   or gate runs longer than 30 minutes, `phax reset-phase` or `resume` can then take the lock and remove the
   worktree that the live agent is still writing to. A lock whose process lives is never stale, and `release`
   checks an owner token before it deletes the lock. Because the lock file stores only a pid and timestamps, a pid
   that the system reuses for another process would then hold a dead run's lock for ever. So the lock must also
   record something that identifies the process, such as its start time, or the spec must name how the operator
   clears it. `isPidRunning` also reads `EPERM` as a dead process, which is wrong. The spec decides whether `renew`
   is removed or used.
2. **SEC-15, the skill-edit hook relies on Claude Code's `if` field alone.** Each handler in
   `src/infra/providers/claudeSkillEditSettings.ts` is a constant `echo '<allow>'` under
   `matcher: "Edit|Write|MultiEdit"`. A Claude Code build that ignored `if` would therefore approve every edit in a
   run with `--allow-skill-edits`. The hook should read `tool_input.file_path` itself and fail closed. A declared
   path that is a directory should not grant every file under it. The review's case-variant findings (#20, #21)
   were refuted, because a path like `.Claude/skills/…` gets no grant at all.
3. **SEC-16, run state is world-readable** (review #29 to #34). Transcripts, prompts, gate logs and agent error
   logs are created `0644` in `0755` directories, and only `interactive-transcripts/` gets `0600` and `0700`. The
   state root and every directory phax creates in it should be `0700`, and every file `0600`. The triage found
   directories created without a mode in `runFolder.ts`, `phaseFolder.ts` and Vibe's export directory
   (`mistralVibe.ts`), and an error log (`agentErrorLog.ts`) that writes the whole Vibe prompt to disk. Vibe also
   receives the whole prompt in argv, where `ps` shows it, through two builders: one for sessions and one for
   completions. The spec says whether giving the prompt through a file or stdin belongs here, depending on what
   the installed Vibe accepts.
4. **SEC-17, terminal escape injection** (review #22). Agent text that contains ESC or OSC sequences is printed raw,
   because `NonEmptyString` accepts it. An OSC 52 sequence can then write to the clipboard, and cursor sequences can
   fake a severity or a fate, as `renderFindingList` showed. phax prints no colour of its own, so the fix belongs in
   the text output of `processIo`, which strips C0, C1 and bidi control characters except `\n` and `\t`. Two writes
   bypass `processIo` today, in `costLedger.ts` and `main.ts`, and must go through it.
5. **SEC-24, quadratic regexes on agent text** (review #26). `/\s*[\r\n]+\s*/g` and its variants take seconds on a
   long run of spaces, and they are reachable from finding messages, briefs and authored specs. The replacement that
   the audit proposed, `/[^\S\r\n]*[\r\n]+[^\S\r\n]*/g`, is still quadratic: it took 5 s on 100k spaces in the
   triage. So the spec asks for a property: each function that runs a regex over agent text handles a long input,
   such as 100k spaces with or without a newline, in linear time, and a test measures it. The triage found four
   more sites, in `agentErrorLog.ts`, `revise/revision.ts`, `interactive/handoff.ts` and `plan/finalize.ts`, beside
   those the audit named. Field lengths are capped too. SEC-25, which bounds the buffering of provider and gate
   output, is larger and stays out.
6. **SEC-19, the repository's audit toolkit fails open** (review #13 to #18). The fallback secret scan reads
   `-----BEGIN…` as an option. The release audit's redirect check is suppressed by its own exclusion. osv-scanner
   and semgrep failures pass as clean. The dependency audit covers `--prod` only, the code scan skips `npm/bin/phax`
   and `*.mts`, and the "working tree" gitleaks mode scans commits. In `run-audit.sh`, a check exits 1 for a medium
   finding and 2 for a high one, but the script ignores any other exit code, so a crashed check passes. It also
   skips an unknown check name and exits 0. Because `AUDIT_OUT_DIR` is never cleared, a semgrep run that fails
   before writing reads the previous run's `semgrep.json`. Use `grep -e`, treat any other exit code and any tool
   error as a high finding, clear the output directory, and either read `npm-pack.json` or stop writing it. The
   release audit also takes a sidecar file name without checking it (review #16), and a one-line check fits here.
   These are scripts only.
7. **SEC-10, publish adopts any pull request whose head branch has the run's name** (review #5).
   `findPullRequestForBranch` (`src/infra/github.ts`) asks for `--head <branch> --state all` and returns only the
   URL, and `publishRun.ts` adopts that pull request with no check. On a public repository the branch name
   `phax/<shortName>--phase-NN` can be guessed from the committed plan, so anyone can open a pull request from a
   fork under that name before the operator publishes. phax should ask for `isCrossRepository`,
   `headRepositoryOwner`, `state` and `headRefOid`, and adopt only an open pull request from the same repository
   whose head is the commit it pushed. Otherwise it creates a new pull request.
8. **`phax finding post` pushes from the run's worktree without the worktree's git guard** (review #7, new).
   `src/cli/definitions/finding.ts` provides the plain `NodeGitLayer` to `finding post`, so its push runs in the
   final worktree without `CurrentWorktreeGuard`, `core.hooksPath=/dev/null` or `core.fsmonitor=false`. `finding
   fix` and the settle step are rooted. This call site was missed by #265's hardening (SEC-06, SEC-07, SEC-09).
   Give `finding post` the rooted layer and test it. While doing so, check the other unrooted call sites the
   triage did not trace one by one, which are `finding list` and the `records` subcommands.
9. **A relative `mcp.allow` path can load the agent's copy** (a new variant of review #10). phax resolves the
   `security.filesystem` paths but never `mcp.allow`. The preflight and Codex read a relative entry such as
   `./mcp.json` from the main checkout, while Claude receives the raw string as `--mcp-config ./mcp.json` and runs
   in the phase worktree, where the agent can write that file. Resolve `mcp.allow` like the filesystem paths,
   against the main checkout's root. The spec checks how Claude Code resolves a relative `--mcp-config`.
10. **A mention survives `withoutMentions` next to a backtick** (review #25, a refinement of SEC-11). In
    `src/domain/publish/markdownSafe.ts`, inputs such as ``"`` @victim `"`` and ``"see `@victim"`` come back
    unchanged, so GitHub may render `@victim` as a live mention in a pull request body or comment. Pair only
    backtick runs of equal length, as CommonMark does, and stop skipping an `@` that follows a backtick.
11. **Security-relevant routing can skip the provider filter** (review #23, #24). The review commands in
    `src/cli/definitions/review.ts` pass an allow-all filter to model resolution, as does `artifactNew.ts`, and
    `reviseArtifact.ts`, `decide/model.ts` and `agent.ts` pass none. Nothing changes today, because every provider
    has a strong jail, but a provider without one would be chosen silently. Make the filter a required parameter of
    `resolveModel`, so that every call site passes `securityFilterFor(policy)` or states why it does not.
12. **Sealed Codex completions carry no MCP mode.** `buildCodexCompletionArgs` builds the arguments for plan
    extraction and the other sealed structured calls, and it has no security policy. A sealed Codex completion
    therefore still loads the user's MCP servers. This residual of `run-state-truth` sits beside SEC-01. Give
    completions the policy's MCP mode and `--ignore-user-config`, as Codex sessions already have.
13. **A Vibe `accept-edits` profile reached through `agent_paths` is caught only after the turn.** #170 refuses
    `$VIBE_HOME/agents/accept-edits.toml` before Vibe starts. A profile in a directory that Vibe's `agent_paths`
    setting names is caught only by the check after the turn, once the turn has run. phax should read `agent_paths`
    from the config it already decodes and refuse the same way.
14. **A `**/` protected glob does not see inside a submodule, and nothing says so.** When a submodule is declared,
    `phax validate` refuses `vendor/lint-rules/allow.json` but accepts `**/allow.json` and
    `vendor/**/allow.json`, which never match the submodule's files, as spec `protected-paths` §5.4 intends. An
    operator may think that the submodule's copy is covered. The validate line should list the submodules that a
    `**/` glob skips.
15. **Two statements in the documentation.** First, `docs/security.md` and `SECURITY.md` never say that a
    repository's `phax.json`, with its setup, cleanup and gate commands, runs with the user's rights. Running phax
    on a cloned repository is therefore as trusted as running its build, which report A's H1 asked to state.
    Second, `docs/security.md` and a comment in `npm/bin/phax` claim that a tampered release asset can never run
    silently. Under SEC-13 that holds only when one file is swapped, not when the binary and its `.sha256` are
    swapped together. Correct both, following the `write-docs` skill.

## What the spec must cover

- The surface where each fix shows (a refusal, a file mode, the `phax validate` line, an audit script's exit code,
  the pull request publish adopts), so that the plan can write the tests first. A test never reads a real
  `~/.claude`, `~/.codex` or `~/.vibe`.
- For fix 3, what an existing state root gets on upgrade, and the line in `docs/upgrading.md`.
- The update to NEXT_STEPS §"Security roadmap" is the operator's session's, not the run's.

## Out of scope

- The trust in a repository's committed `phax.json` (review #1, #2, #3, #8, #9 and #10's author case), which is
  phase 5's trust gate, and confining setup and gate commands, which is `secure-mode-sandbox`.
- SEC-01 (review #11) and SEC-03 (review #4), the rest of phase 1.
- SEC-21, `phax report` (review #6), whose direction needs a decision.
- SEC-13 (review #12) and the release split of phase 4, apart from fix 15's correction of the documentation.
- SEC-25 (bounded output buffering), report A's L1, routing the four direct `child_process` uses behind ports, and
  SEC-31 (review #19).
