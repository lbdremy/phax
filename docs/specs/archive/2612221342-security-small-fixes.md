---
status: Completed
date: 2026-12-22
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-22
  baseline: d64a2cd
---
# Security small fixes: lock, hygiene, audit toolkit and residuals

## 1. Context

This spec is phase 6 of the security roadmap ("lock, hygiene, audit toolkit"), plus small residuals and new findings. Every item already has a named fix in report A (docs/security/reports/2026-11-23-opus-high-5.5-security-report.md, ranked by its Mistral cross-validation), in NEXT_STEPS, or in the 2026-12-22 triage of a static review of main at a7271e26 (referenced as "review #N"). Each finding was checked again against the current tree on 2026-12-22. None of the fifteen is fixed yet.

- Run lock (SEC-12, review #28). A lock file holds { runKey, pid, status, createdAt, updatedAt }. A lock older than 30 minutes counts as stale and is taken over even while its pid runs. Any error from a signal-0 probe, EPERM included, counts as a dead process. release deletes the file without checking who owns it, and renew is never called.
- Skill-edit hook (SEC-15). Under --allow-skill-edits, the inline Claude settings register one PermissionRequest handler per granted file and edit tool. Each handler is `echo '{"hookSpecificOutput":…"allow"}'`, and only Claude Code's handler `if` field scopes it. The case-variant findings (review #20, #21) were refuted, because a path such as .Claude/skills/… gets no grant.
- State-root modes (SEC-16, review #29–#34). Only interactive-transcripts/ is 0700 with 0600 files. Run folders, phase folders, Vibe's export directory, transcripts, prompts, gate logs and agent error logs get the process umask, typically 0755 and 0644. The agent error log records the whole Vibe prompt, and both Vibe argv builders put the whole prompt after -p.
- Terminal output (SEC-17, review #22). Agent text reaches the terminal unfiltered. Most writes go through processIo, but costLedger and main's defect line write to process.stderr directly.
- Regexes over agent text (SEC-24, review #26). `\s*[\r\n]+\s*` and `\s*(?:\r\n?|\n)\s*` appear in reportText, authoring/markdown, every renderPlan*/renderSpec* version, interactive/handoff, interactive/reviewedPhases and agentErrorLog, and revise/revision trims with `\s+$`.
- Audit scripts (SEC-19, review #13–#18). See problem.
- Publish adoption (SEC-10, review #5). publish asks gh for the first pull request with --head <branch> --state all and adopts its URL.
- finding post (review #7). It pushes from the final worktree through the plain git layer. finding list and several records subcommands use the same plain layer.
- mcp.allow (a variant of review #10). Entries are passed through unresolved. The preflight and Codex read them from the main checkout, while Claude receives the raw string as --mcp-config and runs in the phase worktree.
- markdownSafe (review #25). withoutMentions pairs backtick runs of unequal length and skips an @ that follows a backtick.
- Routing filter (review #23, #24). The filter is optional in resolveModel. Review commands and artifact new pass allow-all, and revise, decide, agent and the routing preflight pass none.
- Codex completions. They set a read-only sandbox but neither --ignore-user-config nor an MCP mode.
- Vibe profile. The accept-edits refusal checks only <vibe home>/agents/accept-edits.toml.
- Protected globs. A `**/` glob is silently blind to declared submodules.
- Docs. docs/security.md says a tampered asset "can never be executed silently".

Ground read:

- `src/infra/lock.ts` — classifyLock marks a lock stale on age alone (30 min) even with a live pid; isPidRunning treats every kill error, EPERM included, as dead; release removes the file without an owner check; renew exists but has no caller in src/ (only the port and the fake).
- `src/infra/providers/claudeSkillEditSettings.ts` — Each PermissionRequest handler is a constant `echo '<allow>'` under matcher Edit|Write|MultiEdit; only the handler's `if` field scopes the grant.
- `src/cli/commandLibrary/commander/processIo.ts` — The text output writer; process.stdout/stderr writes also exist in src/app/costLedger.ts:162 and src/cli/main.ts:29 (plus src/cli/commands/usage.ts).
- `src/domain/reportText.ts` — `/\s*[\r\n]+\s*/g` over agent text; the same shape is in authoring/markdown.ts, the renderPlan*/renderSpec* files, interactive/handoff.ts, interactive/reviewedPhases.ts and infra/providers/agentErrorLog.ts; revise/revision.ts:227 uses `/\s+$/`.
- `scripts/security/run-audit.sh` — `worst` is computed from each check's exit code but never used; the exit depends only on counted high/med findings; an unknown check is logged and skipped; AUDIT_OUT_DIR is created, never cleared.
- `src/infra/github.ts` — findPullRequestForBranch runs `gh pr list --head <branch> --state all --json url -q .[0].url`; publishRun.ts:607 adopts the result unchecked.
- `src/cli/definitions/finding.ts` — `finding post` (line 775) and `finding list` (line 162) provide the plain NodeGitLayer; `finding fix` uses makeNodeGitLayer({ repoRoot }).
- `src/cli/definitions/records.ts` — Several records subcommands provide the plain NodeGitLayer (lines 189, 363, 508, 695); recordsExplain.ts:971 too.
- `src/app/runPreflight.ts` — mcpAllowlistPreflight reads mcp.allow entries as given; resolvePolicy.ts passes config.mcp.allow through unresolved, so Claude receives the raw string as --mcp-config.
- `src/domain/publish/markdownSafe.ts` — withoutMentions splits on /(`+[^`]*?`+)/ (unequal fence lengths pair) and skips an @ preceded by a backtick.
- `src/domain/routing/resolve.ts` — resolveModel's security filter is optional; reviseArtifact.ts, decide/model.ts, agent.ts and routing/preflight.ts call it without one; review.ts and artifactNew.ts pass an allow-all filter.
- `src/infra/providers/codexCli.ts` — buildCodexCompletionArgs emits read-only sandbox and approval never, but no --ignore-user-config and no MCP mode.
- `src/domain/session/storeRoots.ts` — The Vibe accept-edits override is checked only at <vibe home>/agents/accept-edits.toml; agent_paths is not read anywhere in src/.
- `src/infra/providers/mistralVibe.ts` — Both the session builder (buildVibeArgs, line 199) and the completion builder (line 458) pass the whole prompt after -p in argv.
- `src/domain/security/protectedPaths.ts` — submoduleConflict refuses a literal-prefix glob reaching a submodule; `**/` globs are accepted silently. validate.ts prints `  protected paths: <glob> (<origin>), …`.
- `docs/security.md` — Line 443 states a tampered, corrupted or misdirected release asset can never be executed silently; nothing states that a repository's phax.json commands run with the user's rights.

## 2. Problem

Each item is a place where phax, or its own audit toolkit, fails open or exposes data. The operator wants to run them unattended over 2026-12-23 to 2027-01-04, so every fix has to be decided here rather than in the run.

1. A live run loses its lock after 30 minutes. A long turn or gate lets reset-phase or resume take the lock and remove a worktree the agent is still writing to. release can delete another process's lock. EPERM makes a live process owned by another user look dead.
2. A Claude Code build that ignored `if` would approve every Edit/Write/MultiEdit in a --allow-skill-edits run.
3. Transcripts, prompts and logs are readable by every local user. Vibe's prompt is visible in `ps`.
4. Agent text can carry ESC/OSC sequences that write the clipboard (OSC 52) or redraw a finding's severity or fate.
5. A long run of spaces in a finding message, a brief or a spec makes several helpers take seconds. The audit's proposed replacement `[^\S\r\n]*[\r\n]+[^\S\r\n]*` is still quadratic (5 s on 100k spaces).
6. The audit toolkit reports clean when it is broken. The fallback secret scan reads `-----BEGIN…` as a grep option. The release redirect check is suppressed by its own exclusion. osv-scanner and semgrep failures pass. deps covers --prod only. The code scan skips npm/bin/phax and *.mts. The "working tree" gitleaks mode scans commits. A crashed check, or an unknown check name, exits 0. A stale semgrep.json from an earlier run is read. npm-pack.json is written and never read. A sidecar file name is used unchecked.
7. Anyone can pre-open a fork pull request on the guessable head branch `phax/<shortName>--phase-NN`, and publish adopts it.
8. finding post pushes from the agent-writable worktree with the agent's hooks and fsmonitor active.
9. A relative mcp.allow entry gives Claude the copy in the worktree, which the agent can write, while the preflight checked the main checkout's copy.
10. A `@victim` next to a backtick survives withoutMentions and pings a GitHub user.
11. A future provider without a strong jail would be routed silently for security-relevant work.
12. A sealed Codex completion loads the user's MCP servers.
13. A Vibe accept-edits profile reached through agent_paths is caught only after the turn has run.
14. An operator may think `**/allow.json` protects a submodule's copy.
15. The docs omit that a repository's phax.json runs with the user's rights, and they overstate what the release checksum guarantees.

## 3. Product goal

Close each of these fail-open or exposure points with the fix already named for it. Each fix must be observable as a refusal, a file mode, a validate line, an exit code or a pull-request choice, so a test can pin it before the code changes and the series can run unattended.

> When phax cannot prove a security condition holds, it acts as if it does not: refuse, keep private, or treat as a finding.

## 4. Terminology

- **run lock** — The file under <state root>/locks/<key>.lock that one phax process holds while it mutates a run.
- **owner token** — A random value a process writes into the run lock when it acquires it. Only the holder of that value may release the lock.
- **process identity** — The pid together with the process start time the OS reports for it. Two processes with the same pid but different start times are different processes.
- **state root** — The directory where phax keeps run folders, locks and transcripts for a repository.
- **control character** — A C0 character (U+0000–U+001F) other than \n and \t, DEL (U+007F), a C1 character (U+0080–U+009F), or a Unicode bidi control (U+061C, U+200E, U+200F, U+202A–U+202E, U+2066–U+2069).
- **agent text** — Any string that originates from a model or from a repository file: finding messages, briefs, authored specs and plans, amendments, provider error output.
- **high finding** — An audit finding with severity high; with the default FAIL_ON=high it makes run-audit.sh exit 1.
- **rooted git layer** — The git access phax uses for a worktree. It carries CurrentWorktreeGuard, core.hooksPath=/dev/null and core.fsmonitor=false.
- **security filter** — The provider filter derived from the effective security policy (securityFilterFor(policy)), which drops providers that cannot enforce that policy.

## 5. Functional requirements

### 5.1 A live lock is never stale

IF the process identity recorded in a run lock matches a running process THEN the system SHALL treat the lock as active, whatever its age.

### 5.2 Lock records process identity

WHEN phax acquires a run lock THE system SHALL record its pid, its process start time and an owner token in the lock file.

### 5.3 Reused pid does not hold a dead lock

IF a run lock's pid is running but its start time differs from the recorded one THEN the system SHALL treat the lock as stale.

### 5.4 EPERM means alive

IF probing a lock's pid fails with EPERM THEN the system SHALL treat the process as running.

### 5.5 Release checks the owner

IF the run lock on disk carries an owner token other than the releasing process's THEN the system SHALL leave the lock file in place.

### 5.6 No unused renew

The system shall expose no lock renewal operation, because liveness is decided by process identity rather than by the lock's age.

### 5.7 Old-format lock on upgrade

IF a run lock lacks the process start time or the owner token THEN the system SHALL refuse to take it over while its pid runs, and SHALL name the lock file and `phax unlock`-free remedy of deleting it once that process has exited.

### 5.8 Skill-edit hook checks the path itself

WHEN a skill-edit permission hook runs THE system SHALL allow the edit only if the tool_input.file_path it reads from its input equals one granted file exactly.

### 5.9 Skill-edit hook fails closed

IF the hook input cannot be parsed, has no file_path, or names a path that is not granted THEN the hook SHALL emit no allow decision.

### 5.10 A directory grants nothing beneath it

IF a granted skill-edit path is a directory THEN the system SHALL grant no file under it.

### 5.11 Private state root

The system shall create the state root and every directory beneath it with mode 0700, and every file it writes there with mode 0600.

### 5.12 Existing state root tightened

WHEN phax opens a run folder whose own mode grants group or other access THE system SHALL tighten the state root, that run folder and their entries to 0700 for directories and 0600 for files.

### 5.13 Error log does not store the prompt

The system shall write no agent prompt text into the agent error log.

### 5.14 Vibe prompt out of argv

WHERE the installed Vibe accepts the prompt on stdin or from a file THE system SHALL give Vibe session and completion prompts that way rather than in argv.

### 5.15 Control characters stripped from text output

The system shall remove every control character from text it writes to stdout or stderr in text mode.

### 5.16 One output path

The system shall route the cost-ledger warning and the defect line through the same text output that strips control characters.

### 5.17 Linear-time whitespace handling

The system shall process agent text of 100k spaces, with and without an embedded newline, in each whitespace-collapsing or trimming function in time linear in the input length.

### 5.18 Agent text fields are capped

IF a decoded agent text field such as a finding message exceeds its declared maximum length THEN the system SHALL reject it at decode with a message naming the field and the limit.

### 5.19 Crashed or erroring checks are high findings

IF an audit check exits with a code other than 0, 1 or 2, or a tool it runs reports an error rather than findings THEN run-audit.sh SHALL record a high finding naming the check and the code.

### 5.20 Unknown check name fails

IF run-audit.sh is given a check name it does not know THEN it SHALL exit non-zero before running any check.

### 5.21 Fresh output directory

WHEN run-audit.sh starts THE system SHALL empty AUDIT_OUT_DIR so that no check reads an earlier run's output.

### 5.22 Audit covers what it claims

The audit toolkit shall match secret patterns that begin with `-`, keep its redirect check unsuppressed, audit dev dependencies as well as production ones, scan npm/bin/phax and *.mts files, scan the working tree in gitleaks working-tree mode, either read or stop writing npm-pack.json, and refuse a sidecar file name that is not the binary's own name plus .sha256.

### 5.23 Publish adopts only its own pull request

WHEN publish finds a pull request on the run's head branch THE system SHALL adopt it only if it is open, not cross-repository, and its head commit is the commit phax pushed, and SHALL otherwise create a new pull request.

### 5.24 Worktree git calls are rooted

The system shall run every git command of `phax finding post`, `phax finding list` and the `phax records` subcommands that touches a run worktree through the rooted git layer.

### 5.25 mcp.allow resolved against the main checkout

The system shall resolve each relative mcp.allow entry against the main checkout's root, and give every provider and the preflight that same absolute path.

### 5.26 Mentions next to backticks are neutralised

The system shall treat as code spans only backtick runs closed by a run of equal length, and shall neutralise any `@name` outside such a span, including one directly after a backtick.

### 5.27 Routing filter required

The system shall require every model resolution to name its security filter, either securityFilterFor(policy) or an explicit, named unfiltered choice that states its reason.

### 5.28 Codex completions honour MCP mode

WHEN phax runs a sealed Codex completion THE system SHALL pass --ignore-user-config and the policy's MCP mode, as it does for Codex sessions.

### 5.29 Vibe agent_paths profile refused before start

IF a directory named by Vibe's agent_paths setting holds an accept-edits profile THEN the system SHALL refuse the confined Vibe session before Vibe starts, with the same refusal as for <vibe home>/agents/accept-edits.toml.

### 5.30 Validate names submodules a ** glob skips

WHEN `phax validate` reports a protected glob containing `**/` and the repository declares submodules THE system SHALL list, on that line, the submodules the glob does not reach.

### 5.31 Docs state phax.json trust

The documentation shall state, in docs/security.md and SECURITY.md, that a repository's phax.json setup, cleanup and gate commands run with the user's rights, so running phax on a cloned repository is as trusted as running its build.

### 5.32 Docs state checksum limit

The documentation and the npm/bin/phax comment shall state that the release checksum detects a single swapped or corrupted asset but not a binary and its .sha256 replaced together.

## 6. Surface

### file: <state root>/locks/<key>.lock — indicative

Summary: A run lock now records its holder's process start time and an owner token, so a live run keeps its lock however long it runs.

before:

    {
      "runKey": "gate-retry",
      "pid": 41872,
      "status": "active",
      "createdAt": "2026-12-22T09:00:00.000Z",
      "updatedAt": "2026-12-22T09:00:00.000Z"
    }

after:

    {
      "runKey": "gate-retry",
      "pid": 41872,
      "pidStartedAt": "2026-12-22T08:59:58.000Z",
      "owner": "6f1c2a9e-0d4b-4f8e-9a51-3c7d2e8b4a10",
      "status": "active",
      "createdAt": "2026-12-22T09:00:00.000Z",
      "updatedAt": "2026-12-22T09:00:00.000Z"
    }

### cli: phax reset-phase / phax resume against a live run — normative

Summary: Resetting or resuming a run whose process is still alive is refused, even after 30 minutes.

before:

    $ phax reset-phase gate-retry phase-02   # lock 31 min old, pid alive
    (lock taken over, worktree removed)

after:

    $ phax reset-phase gate-retry phase-02
    Error: run `gate-retry` is locked by process 41872, which is still running
    $? = 1

### cli: phax resume with an old-format lock — indicative

Summary: A lock written before this release is not taken over while its pid runs, and the refusal says how to clear it.

    $ phax resume gate-retry
    Error: run `gate-retry` is locked by process 41872, which is running, and its lock predates process tracking.
    If that process is not phax, delete .phax/locks/gate-retry.lock and retry.
    $? = 1

### internal: skill-edit PermissionRequest hook — indicative

Summary: Under --allow-skill-edits the hook itself checks the edited path, so an edit outside the granted files is never approved.

before:

    { "type": "command", "if": "Edit(//repo/.claude/skills/x/SKILL.md)",
      "command": "echo '{\"hookSpecificOutput\":{…\"allow\"}}'" }

after:

    { "type": "command", "if": "Edit(//repo/.claude/skills/x/SKILL.md)",
      "command": "<reads stdin JSON; prints allow only when tool_input.file_path == /repo/.claude/skills/x/SKILL.md; prints nothing otherwise>" }

### file: <state root> modes — normative

Summary: Run state is private to the user: directories are 0700 and files 0600.

before:

    drwxr-xr-x  .phax/runs/gate-retry/
    -rw-r--r--  .phax/runs/gate-retry/phase-01/transcript.jsonl
    -rw-r--r--  .phax/runs/gate-retry/phase-01/gate.log

after:

    drwx------  .phax/runs/gate-retry/
    -rw-------  .phax/runs/gate-retry/phase-01/transcript.jsonl
    -rw-------  .phax/runs/gate-retry/phase-01/gate.log

### file: docs/upgrading.md — indicative

Summary: The upgrade notes say that existing run state is tightened to owner-only the first time phax opens each run.

    Run state is now private. phax creates the state root and its folders with mode 0700 and its files with 0600. It tightens an existing run's folder the first time it opens that run. To tighten every run at once, run `chmod -R go-rwx .phax`.

### cli: text output of any command — normative

Summary: Text printed from agent output can no longer move the cursor, recolour a line or write to the clipboard.

before:

    F2  [1Ahigh  dismissed]52;c;ZXZpbA==

after:

    F2  [1Ahigh  dismissed]52;c;ZXZpbA==

### cli: scripts/security/run-audit.sh — normative

Summary: The audit now fails when a check crashes, a tool errors or a check name is unknown, rather than reporting clean.

before:

    $ scripts/security/run-audit.sh secretz
    unknown check: secretz (valid: deps secrets code release)
    $? = 0

after:

    $ scripts/security/run-audit.sh secretz
    unknown check: secretz (valid: deps secrets code release)
    $? = 2

    $ scripts/security/run-audit.sh code   # semgrep crashes
    - [code] check exited 3 — treated as high
    $? = 1

### api: gh pr list query used by publish — indicative

Summary: Publish adopts an existing pull request only when it is open, from this repository and carries the commit phax pushed, and otherwise opens its own.

before:

    gh pr list --head phax/gate-retry--phase-03 --state all --json url -q '.[0].url'

after:

    gh pr list --head phax/gate-retry--phase-03 --state all \
      --json url,state,isCrossRepository,headRepositoryOwner,headRefOid

### config: security.mcp.allow — normative

Summary: A relative mcp.allow entry always means the file in the main checkout, for every provider.

before:

    "mcp": { "mode": "allowlist", "allow": ["./mcp.json"] }
    → claude: --mcp-config ./mcp.json   (cwd = phase worktree)

after:

    "mcp": { "mode": "allowlist", "allow": ["./mcp.json"] }
    → claude: --mcp-config /home/me/repo/mcp.json

### cli: confined Vibe session refusal — indicative

Summary: A Vibe accept-edits profile in a directory named by agent_paths now stops a confined session before it starts.

before:

    (session runs; post-turn check fails the phase)

after:

    Error: /home/me/vibe-agents/accept-edits.toml replaces Vibe's built-in accept-edits agent, which phax's secure and read-only Vibe sessions run under, so phax cannot vouch for their confinement. Rename it (for example to my-accept-edits.toml) and pick it with --agent my-accept-edits in your own sessions.
    $? = 1

### cli: phax validate — indicative

Summary: The protected-paths line names the submodules that a `**/` glob does not reach.

before:

      protected paths: **/allow.json (config), vendor/**/allow.json (config)

after:

      protected paths: **/allow.json (config; skips submodule vendor/lint-rules), vendor/**/allow.json (config; skips submodule vendor/lint-rules)

### file: docs/security.md — indicative

Summary: The security page says that a repository's phax.json runs with your rights, and states exactly what the release checksum protects against.

before:

    So a release asset that is tampered with, corrupted or misdirected can never be executed silently (`npm/bin/phax`).

after:

    So a single release asset that is corrupted, misdirected or swapped on its own is never executed. An attacker who can replace both the binary and its `.sha256` on the release defeats this check (`npm/bin/phax`).

## 7. Non-goals

- Trust in a repository's committed phax.json (review #1, #2, #3, #8, #9 and the author case of #10). That is phase 5's trust gate.
- Confining setup and gate commands, which belongs to secure-mode-sandbox.
- SEC-01 (review #11) and SEC-03 (review #4), the rest of phase 1. Fix 12 touches only completion args.
- SEC-21 / phax report (review #6).
- SEC-13 (review #12) and the phase 4 release split. Only the documentation correction of fix 15 is in scope.
- SEC-25 (bounded buffering of provider and gate output), report A's L1, moving the four direct child_process uses behind ports, and SEC-31 (review #19).
- Case-variant skill paths (review #20, #21), which the triage refuted.
- Updating NEXT_STEPS §"Security roadmap". The operator's session does that, not the run.
- Stripping control characters from --json output, which stays faithful JSON. Only text-mode output is stripped.

## 8. Acceptance criteria

### Old live lock stays active

Given a run lock 31 minutes old whose pid and start time match a running process, when `phax reset-phase` or `phax resume` tries to acquire it, then acquisition fails with a lock-held refusal naming the pid, and the lock file and worktree are unchanged. (refs §5.1, §5.2)

### Reused pid is stale

Given a run lock whose pid is running but whose recorded start time differs from that process's, when phax acquires the lock, then the old lock is replaced by one carrying the new pid, start time and owner token. (refs §5.3, §5.2)

### EPERM is alive

Given a lock whose pid probe fails with EPERM (faked), when its status is classified, then the status is active. (refs §5.4)

### Release keeps a foreign lock

Given a lock file written by another owner token, when the current process releases that key, then the lock file still exists with its original content. (refs §5.5)

### No renew operation

Given the lock port, when the type tests compile, then the port has acquire, release and status but no renew. (refs §5.6)

### Old-format lock refused while pid runs

Given a lock file with only pid and timestamps whose pid is running, when `phax resume` runs, then it exits 1, names the lock file path and tells the operator to delete it if that process is not phax. (refs §5.7)

### Hook allows the granted file

Given a skill-edit grant for .claude/skills/x/SKILL.md, when the generated hook command runs with stdin {"tool_input":{"file_path":"<root>/.claude/skills/x/SKILL.md"}}, then it prints the allow decision. (refs §5.8)

### Hook denies other paths and bad input

Given the same grant, when the hook runs with a different file_path, with no file_path, or with non-JSON stdin, then it prints no allow decision. (refs §5.9)

### Directory grant grants nothing

Given a grant naming the directory .claude/skills/x, when the hook runs with file_path <root>/.claude/skills/x/SKILL.md, then it prints no allow decision. (refs §5.10)

### New run state is private

Given a fresh state root in a temp directory and umask 022, when a faked run writes its run folder, phase folder, prompt, transcript, gate log, agent error log and Vibe export directory, then every directory created is 0700 and every file 0600. (refs §5.11)

### Existing run folder tightened

Given a run folder at 0755 holding a 0644 gate log, when phax opens that run, then the run folder is 0700 and the log 0600. (refs §5.12)

### Upgrade note present

Given docs/upgrading.md, when read after the change, then it has an entry for this release that states the 0700/0600 modes, says when existing runs are tightened, and gives `chmod -R go-rwx .phax`. (refs §5.12)

### Error log omits prompt

Given a Vibe session failure whose prompt contains a marker string, when the agent error log is written, then the log does not contain the marker. (refs §5.13)

### Vibe prompt not in argv

Given a Vibe version that accepts the prompt on stdin or from a file (as recorded by the plan's probe), when phax builds the Vibe session args and the completion args, then neither argv contains the prompt text. (refs §5.14)

### Escapes stripped from text output

Given a finding message containing ESC [1A, an OSC 52 sequence, a C1 byte, U+202E, \t and \n, when it is printed in text mode, then stdout contains the \t and \n but none of the control characters. (refs §5.15)

### Ledger warning and defect line are stripped

Given a cost-ledger warning and a defect message each containing ESC, when they are written, then the output contains no ESC, and src/ contains no direct process.stdout/stderr write outside processIo and usage. (refs §5.16)

### Whitespace functions are linear

Given inputs of 100k and 200k spaces, each with and without one embedded newline, when each whitespace-collapsing or trimming function over agent text runs on them, then each call on 200k completes in under 100 ms and in no more than about three times its 100k duration. (refs §5.17)

### Over-long field rejected

Given a finding whose message exceeds its declared maximum, when it is decoded, then decoding fails naming the field and the limit. (refs §5.18)

### Crashed check is high

Given a stub check script that exits 3, and a stub semgrep that exits with an error, when run-audit.sh runs them, then findings.jsonl holds a high finding naming each and the script exits 1. (refs §5.19)

### Unknown check exits non-zero

Given no other arguments, when `scripts/security/run-audit.sh secretz` runs, then it exits non-zero and runs no check. (refs §5.20)

### Stale output not read

Given AUDIT_OUT_DIR containing a semgrep.json from an earlier run and a semgrep stub that fails before writing, when run-audit.sh code runs, then the old semgrep.json is gone and the failure is a high finding. (refs §5.21, §5.19)

### Toolkit coverage fixes

Given fixtures: a file with `-----BEGIN RSA PRIVATE KEY-----` and no gitleaks, an uncommitted secret in working-tree mode, a pattern hit in npm/bin/phax and in a .mts file, a redirect hit, and a sidecar named ../x.sha256, when the respective checks run, then each produces a finding (the sidecar one a refusal), deps-audit runs without --prod, and npm-pack.json is either read by a check or no longer written. (refs §5.22)

### Publish adopts only its own pull request

Given a fake GitHub that returns, for the head branch, (a) an open same-repo pull request at the pushed commit, (b) a cross-repository one, (c) a closed one, (d) one at another commit, when `phax publish-pr` runs, then it adopts (a) and creates a new pull request in cases b, c and d. (refs §5.23)

### finding post pushes through the rooted layer

Given a run with a settled fixed finding on an open pull request, and a worktree whose .git/hooks/pre-push writes a marker file, when `phax finding post <run> <id>` runs, then the push happens and the marker file is not created; finding list and each records subcommand that reads a worktree run through the same rooted layer. (refs §5.24)

### Relative mcp.allow resolved to main checkout

Given security.mcp.allow ["./mcp.json"] with mode allowlist and a Claude phase, when the session args are built, then --mcp-config carries <main checkout root>/mcp.json, and the preflight and Codex read the same absolute path. (refs §5.25)

### Mentions beside backticks neutralised

Given the inputs "`` @victim `", "see `@victim" and "`a` @victim", when withoutMentions runs, then no output contains @victim outside a code span closed by a run of equal length. (refs §5.26)

### Every resolveModel call names its filter

Given the source tree, when the type tests compile, then a resolveModel call without a filter argument fails to compile, and review, artifact new/revise, decide and agent pass securityFilterFor(policy) or the named unfiltered choice. (refs §5.27)

### Codex completion carries MCP mode

Given a sealed completion under a policy with mcp.mode disabled, when buildCodexCompletionArgs runs, then the args include --ignore-user-config and no mcp_servers override. (refs §5.28)

### agent_paths profile refused before start

Given a fake Vibe home (never the real ~/.vibe) whose config sets agent_paths to a temp directory holding accept-edits.toml, when a confined Vibe session starts, then it is refused before the Vibe process spawns, naming that file. (refs §5.29)

### Validate names skipped submodules

Given a .gitmodules declaring vendor/lint-rules and protected globs **/allow.json and vendor/**/allow.json, when `phax validate` runs, then the protected paths line marks each glob with `skips submodule vendor/lint-rules`. (refs §5.30)

### Docs corrected

Given docs/security.md, SECURITY.md and npm/bin/phax, when read after the change, then both docs state that phax.json commands run with the user's rights, and no text claims a tampered asset can never run silently; the narrowed checksum statement is present in docs/security.md and the npm/bin/phax comment. (refs §5.31, §5.32)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-lock-identity — How does a lock identify its process so that a reused pid does not hold a dead run's lock forever?

- start-time — Record the process start time (ps -o lstart= / /proc/<pid>/stat) and compare it — abandons: Simplicity: it needs a per-OS start-time probe behind a port, and must define what to do when the probe fails.
- operator-clears — Record only pid and owner token; a reused pid holds the lock until the operator deletes the file, as the refusal names — abandons: Unattended recovery: after a crash and pid reuse, the run stays blocked until a human acts.

Recommendation: start-time — The series runs unattended over the holidays, so a run blocked until a human acts is the worse loss. The probe is small and testable with a fake. If the probe fails, the lock is treated as active, which fails closed and falls back to the operator-clears refusal.

Decision: start-time — by operator (Rémy Loubradou), 2026-12-22
Why: The series runs unattended over the holidays, so a run blocked until a human acts is the worse loss. The probe is small and testable with a fake. If the probe fails, the lock is treated as active, which fails closed and falls back to the operator-clears refusal. Advocate: The strongest case for operator-clears: it needs no per-OS start-time probe, so there is nothing to get wrong or to fake in tests, and a human clearing a rare reused-pid lock is a cheap, explicit gesture. Principles: S1, C4. Reversibility: cheap. Revised: none.

### q-vibe-prompt — Does moving Vibe's prompt out of argv (via stdin or a file) belong in this spec?

- in-scope-if-supported — In scope, conditional on the installed Vibe accepting stdin or a prompt file. The plan probes the installed Vibe first and keeps argv if it accepts neither — abandons: A fixed scope: the run must probe Vibe first and may end up with nothing to change.
- defer — Defer to a later spec. Here only the error log stops storing the prompt — abandons: Closing the `ps` exposure now: the whole prompt stays visible to local users until a later spec.

Recommendation: in-scope-if-supported — The probe is cheap and the requirement is written as optional (WHERE). If Vibe supports neither, the run records that and changes nothing, so this option costs little.

Decision: in-scope-if-supported — by operator (Rémy Loubradou), 2026-12-22
Why: Read on 2026-12-22: the installed Vibe 3.2.7 accepts --prompt-file <PATH> and a prompt on stdin, so the prompt leaves argv in this run. Advocate: The strongest case for defer: the spec stays a fixed, small scope with no dependence on what the installed Vibe happens to accept, and the argv change can be designed on its own. Principles: S1, C3. Reversibility: cheap. Revised: none.

### q-state-upgrade — When does an existing state root get tightened?

- on-open — Tighten the state root and each run folder the first time phax opens that run after upgrading — abandons: Immediate coverage: runs that are never opened again stay world-readable until the operator runs chmod.
- whole-root — Tighten the whole state root recursively on the first command after upgrading — abandons: Bounded startup cost: one command walks every old run, which can be large, and touches runs it was not asked about.

Recommendation: on-open — Its cost is bounded and it touches only what the command was asked to handle. docs/upgrading.md gives the one-line chmod for anyone who wants every run covered at once.

Decision: on-open — by operator (Rémy Loubradou), 2026-12-22
Why: Its cost is bounded and it touches only what the command was asked to handle. docs/upgrading.md gives the one-line chmod for anyone who wants every run covered at once. Advocate: The strongest case for whole-root: every old run becomes private at once, so no run stays world-readable merely because nobody opens it again. Principles: S1, S7. Reversibility: cheap. Revised: none.

### q-mcp-claude-relative — If the check shows that Claude Code resolves a relative --mcp-config against something other than cwd, does that change the fix?

- always-absolute — Always pass the absolute path resolved against the main checkout, however Claude resolves relative paths — abandons: Nothing material: a user who wanted a worktree-relative MCP file loses that, but phax treats such a file as untrusted anyway.
- match-claude — Resolve relative paths the way Claude does and check that copy — abandons: A single source of truth: the preflight would check a file the agent may be able to write.

Recommendation: always-absolute — An absolute path makes the question of how Claude resolves relative paths moot. The plan still records the observed behaviour in a test comment.

Decision: always-absolute — by operator (Rémy Loubradou), 2026-12-22
Why: An absolute path makes the question of how Claude resolves relative paths moot. The plan still records the observed behaviour in a test comment. Advocate: The strongest case for match-claude: it keeps each provider's own relative-path semantics, so a user whose MCP file lives beside the phase worktree is not surprised by a different resolution. Principles: S1, S4. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- Every one of the 15 findings was confirmed still present on 2026-12-22, and none is dropped.
- renew is removed from the lock port (lock-renew-removed). Liveness is decided by process identity, not by age.
- The control-character filter applies to text mode only. --json output stays byte-faithful.
- run-audit.sh exit codes: 0 means clean, 1 means a finding at or above FAIL_ON, and 2 means usage (an unknown check). A crashed check or a tool error becomes a high finding.
- Publish adoption requires state OPEN, isCrossRepository false, and headRefOid equal to the pushed commit.
- A relative mcp.allow entry resolves against the main checkout's root for every consumer.

Left open:

- The process start-time probe per OS, and the field names in the lock file (the surface is indicative).
- How the skill-edit hook reads stdin and compares paths. It may use a small embedded script, but it must not depend on tools absent from a default macOS or Linux install.
- The maximum length of each agent text field.
- Whether npm-pack.json is read by a check or dropped.
- The exact refusal wording for an old-format lock and for the agent_paths profile.

Constraints:

- Tests never read a real ~/.claude, ~/.codex or ~/.vibe. Use temp homes and fakes.
- Audit-script changes stay in scripts/security/. Test them with stub tools on PATH.
- Each linear-time test measures the real function at 100k and 200k inputs, with and without a newline, and asserts a near-linear ratio and an absolute ceiling.
- The file-mode and lock changes go through the existing fs and lock ports, with no fs calls in app/domain/cli.
- The documentation edits follow the write-docs skill. A touched paragraph is rewritten whole.
- The lock file format changes without a back-compat shim. An old-format lock is handled only by the lock-legacy refusal.
- Do not edit NEXT_STEPS; the operator updates the security roadmap.

## 11. Docs page

Page: docs/security.md

Reader: An operator deciding whether to run phax on a repository, and what phax protects their machine and their GitHub account from.

Example: A repository's phax.json runs with your rights. Its setup, cleanup and gate commands run as you, so running phax on a repository you cloned is as trusted as running that repository's build. Run state under .phax is private to you: its folders have mode 0700 and its files 0600.

## 12. Decision log

- 2026-12-22 q-lock-identity decided start-time — operator (Rémy Loubradou)
- 2026-12-22 q-vibe-prompt decided in-scope-if-supported — operator (Rémy Loubradou)
- 2026-12-22 q-state-upgrade decided on-open — operator (Rémy Loubradou)
- 2026-12-22 q-mcp-claude-relative decided always-absolute — operator (Rémy Loubradou)
