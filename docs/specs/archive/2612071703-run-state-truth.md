---
status: Completed
date: 2026-12-07
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-08
  baseline: adc31df
---
# Run state tells the truth

## 1. Context

A run's state lives in `run-status.json` (format `run-status`, current stamp 0.33.0, read by frozen 0.26.0, 0.17.0 and pre-schema readers). It records the hold, the gate profile, the skill edit consent and the plan path. It does not record the security mode or the provider priority the run was started with.

What is already true at 0.46.0, rechecked against the code:
- `phax resume` takes its configuration from the run's snapshot (`config-snapshot.json`), not from `phax.json`. Only `--reload-config` replaces it. So SEC-04's "a config edit between run and resume applies silently" is closed, except through `--reload-config`.
- The mode is still not the run's. `phax run` resolves `--security` over `security.profile`, but `phax resume` passes no mode, so the resume falls back to the snapshot's `security.profile`. A run started with `--security secure` over an `unsafe` profile resumes unsafe, with no banner. `isolated` is refused by `phax run` (exit 2) and accepted by `phax resume`.
- A resumed session rebuilds its policy and never rewrites the phase's `security.json`. Only a phase entered fresh writes it, and a close sets its `stop` section.
- `--provider-priority` lives in memory for one invocation, on `run` and on `resume`. A resume without it routes by `model-routing.json`. The pause and retry hints repeat the flag.
- Refused resume: since `agent-cli-ergonomics`, `checkResume` runs the resume preflight and the whole run preflight set before any lock or state change, read-only. That set covers MCP files, records sync, models, plan sections, assignment, interactive, acceptance, skill edit consent and `runsFrom`. Re-entry reads happen before `RunResumeRequested` and leave the state alone. Four refusals remain at the restarted phase's entry, after `RunResumeRequested` has moved the run to `running`. Each reaches the `RunFailed` guard:
  - a routing refusal for a phase entered fresh;
  - a provider confinement refusal while the session is built: no writable path, a Vibe `accept-edits.toml` agent profile, or a Vibe extra root holding `.vibe/` or `.agents/`;
  - a missing acceptance commit, which the `acceptance` help topic documents as failing the run;
  - the checks this spec adds.
- MCP, per provider:
  - **Claude Code, secure:** passes `--strict-mcp-config` for every mode but `provider-default`, and `--mcp-config` only under `allowlist`. So `local-only` loads no server.
  - **Codex:** passes nothing for MCP in any mode. Its capability says `supported`. The `mcp-unenforced` mark exists but is never set.
  - **Vibe:** turns MCP off under `disabled` and `allowlist`, the latter with no mark. Under `local-only` it loads every server, remote ones included. Its `grep` tool has no `outside_workdir` override.
  - **Unsafe sessions:** record the configured `mcp` mode, while the unsafe flags carry no MCP restriction.
- The review policy grants a bare `git`. The two reviews override it with their read-only git list, and authoring, decide and revise sessions are read-only.
- `security.json` is version 4, read by its own reader. It is not a `$schema` format and not in the schemas package.
- `docs/security.md` is out of step with the code in three places:
  - it says Codex MCP is `Supported`;
  - it says `local-only` allows local servers;
  - it shows an unsafe banner that is not the one the code prints.

Evidence: the Codex probe (codex-cli 0.172.0, 2026-12-08). Claude Code ran it for the operator in a scratch directory with its own `CODEX_HOME`, a made-up config and a fake MCP server that writes a marker file. No credential existed or was read, and `OPENAI_API_KEY` and `CODEX_API_KEY` were unset.
1. **`-c 'mcp_servers={}'` does not empty the table.** `codex mcp list` and `codex -c 'mcp_servers={}' mcp list` both list the user config's `fake_user`: a `-c` table override merges into the table rather than replacing it.
2. **Servers start even with the override.** `codex exec 'say ok'` started the user's server before failing on the missing credential (marker: `started user`). `codex exec -c 'mcp_servers={}' 'say ok'` did the same (marker: `started user`). So `-c mcp_servers={}` does not stop servers from loading. The baseline was conclusive: servers start before authentication.
3. **A `-c` server is added on top of the user's.** `codex -c "mcp_servers={fake_allowed={...}}" mcp list` lists both `fake_allowed` and `fake_user`.
4. **A worktree's project config loads under a trusted main repository.** With the main repository trusted in the user config, `codex mcp list` in the worktree lists `fake_worktree`, and `-c 'mcp_servers={}'` still lists it. `codex exec -c 'mcp_servers={}'` started both servers (`started worktree`, `started user`).
5. **`--ignore-user-config` starts no server.** `codex exec --ignore-user-config` ("Do not load `$CODEX_HOME/config.toml`; auth still uses `CODEX_HOME`") left no marker: not in the repository, not in the trusted worktree, and not with `-c 'mcp_servers={}'` added. Trust lives in the user config, so the worktree's project config is not loaded either.
6. **`--ignore-user-config` plus one `-c` server starts exactly that server.** In the worktree, `codex exec --ignore-user-config -c "mcp_servers.fake_allowed={command='…',args=['allowed'],env={MARK='…'}}"` started `fake_allowed` (marker: `started allowed`) and neither the user's nor the worktree's server.

So the audit's fix, `-c mcp_servers={}`, does not work. `--ignore-user-config` loads no server (5), and with one `-c mcp_servers.<name>` entry per server it loads exactly the chosen ones (6). It also leaves out every other key of the user's `$CODEX_HOME/config.toml` (profiles, model providers, any other setting), while authentication still uses `CODEX_HOME`. Finding 4 still holds whenever the user config loads, that is under `mcp.mode: "provider-default"`.

Ground read:

- `docs/briefs/run-state-truth.md` — The brief: the operator's direction (not reopened), the Codex probe, the three §9 questions, the persisted shapes and the guard's CLOSURE_SRC_PENDING.
- `docs/security/reports/2026-11-23-opus-high-5.5-security-report.md` — SEC-04 (resume ignores the run's mode, stale security.json, no banner, isolated accepted by resume), SEC-05 (Codex MCP recorded as enforced, nothing passed), SEC-36 (Vibe grep, local-only, bare git).
- `docs/security/reports/2026-11-23-mistral-large-4-0-high-cross-validation.md` — Confirms SEC-04 and SEC-05 against the code and ranks them 9 and 10.
- `NEXT_STEPS.md` — Security roadmap phase 2; the Small follow-ups 'a run does not keep its --provider-priority' and 'a refused phax resume should leave the run as it was'.
- `src/schemas/status.ts` — run-status fields today: hold, gateProfileId, allowSkillEdits, planRepoRelPath; no security mode, no provider priority.
- `src/schemas/release.ts` — run-status's current stamp is 0.33.0; PHAX_RELEASE is 0.47.0.
- `src/schemas/persisted.ts` — readRunStatusFile: frozen 0.26.0 and 0.17.0 readers and the pre-schema one; no frozen 0.33.0 module yet.
- `src/app/dispatcher.ts` — Persists run-status.json for every run transition; used by executePlan, fixLoop, resetPhase, handoffGeneration, commit, closeStop, archive, interactiveStop, cleanup and finalReview: the run-status writers.
- `src/app/gates.ts` — recordGateProfileInRunStatus: the other run-status.json writer outside the dispatcher.
- `src/app/archive.ts` — phax archive moves the run through the dispatcher, which writes run-status.json.
- `src/cli/definitions/run.ts` — resolveSecurityMode (flag over security.profile), isolated refused with exit 2, UNSAFE_WARNING printed only here; --provider-priority parsed in memory.
- `src/cli/definitions/resume.ts` — Resume passes no securityMode to executePlan; reads the run's config snapshot (or --reload-config); --provider-priority in memory only; retry hints repeat it.
- `src/app/resumeCheck.ts` — checkResume: the resume preflight and the whole run preflight set, read-only and lock-free, before any lock or state change.
- `src/app/resumePreflight.ts` — The refusals checkResume answers, with their exits; clearResumedRun runs runPreflights with the recorded gate profile.
- `src/app/executePlan.ts` — securityMode falls back to config.security.profile; reentryReading leaves state on re-entry reads; RunResumeRequested then RunFailed on a later refusal; resolvePhaseAgent writes security.json only for a phase entered fresh; the resumed path rebuilds the policy without rewriting it.
- `src/domain/session/codexFlags.ts` — buildCodexSecurityFlags emits sandbox, approval, writable roots and network; the comment admits no MCP flag.
- `src/domain/session/vibeFlags.ts` — grep gets no outside_workdir; VIBE_ENABLE_MCP=false only for disabled and allowlist, so local-only loads every server.
- `src/domain/session/claudePermissionFlags.ts` — Secure Claude Code passes --strict-mcp-config for every mode but provider-default, --mcp-config only under allowlist: local-only loads none.
- `src/domain/security/capabilities.ts` — codex-cli mcpAllowlist 'supported'; evaluateProviderSecurity only ever sets partial-filesystem; mcp-unenforced never set.
- `src/domain/security/resolveReviewPolicy.ts` — agentCommands: ['git']; reviewCode and reviewCompliance override it with CODE_REVIEW_AGENT_COMMANDS.
- `src/domain/security/agentCommands.ts` — CODE_REVIEW_AGENT_COMMANDS: git log, diff, show, status, ls-files, blame.
- `src/schemas/securityPosture.ts` — security.json version 4 with its own reader lifting 1–3; marks partial-filesystem, mcp-unenforced, command-precision. Not a $schema format, not in the schemas package.
- `tests/unit/architecturalGuards.test.ts` — CLOSURE_SRC_ALLOWLIST lists status.ts and the frozen run-status 0.17.0, 0.26.0 and pre-schema modules.
- `docs/security.md` — Capability table says Codex MCP 'Supported'; MCP modes say local-only allows local servers; the unsafe banner block differs from the code's.
- `docs/model-routing.md` — --provider-priority overrides for 'that single invocation without writing any file'.
- `docs/json-output.md` — resume's preview outcome fields; notes and error lines; exit codes; a command's own refusals come before exit 15.
- `docs/upgrading.md` — 0.47.0 is the open release section; the 'Release by release' preamble is where a rule for every release lives.

## 2. Problem

The run's own state can say one thing while the run does another.

A run started secure can resume unsafe. That happens silently, with a `security.json` that still says `secure`. A resume without `--provider-priority` can move a Claude run to Vibe, as it did on 2026-10-28.

Codex sessions run every MCP server of the user's Codex config, outside its sandbox, while `security.json` says `mcp: disabled` with no mark. Vibe under `local-only` starts remote servers, and the docs promise a `grep` confinement that is not set.

A resume refused at the restarted phase's entry leaves the run `failed`, which every later resume refuses until `phax reset-phase`.

An operator, a reviewer or an auditor reading `run-status.json`, `security.json` or `docs/security.md` cannot trust what they read. That defeats the purpose of recording a posture at all.

## 3. Product goal

A run runs with what it was started with: its security mode and provider priority are recorded at start and every resume uses them. Changing them takes an explicit, visible act, and a run is never downgraded silently. What phax records about a session's confinement is what the provider was actually told: where phax cannot enforce a policy, the record and the docs say so. A refused resume leaves the run exactly as it was.

> Every claim phax writes about a run or a session holds for the process that actually ran.

## 4. Terminology

- **recorded mode** — The security mode (`secure` or `unsafe`) written into run-status.json when the run is created, with its source: `flag` (`phax run --security`) or `config` (the configuration's `security.profile`).
- **recorded priority** — The provider priority written into run-status.json when the run is created, with its source: `flag` (`--provider-priority`, on `phax run` or on a later `phax resume`) or `model-routing` (the `providerPriority` of the phax home's model-routing.json at that moment).
- **drift** — A difference between a recorded value and what a resume would otherwise read: the run's configuration (snapshot or reloaded) says another `security.profile`, `isolated` included, or model-routing.json now lists another priority than a `model-routing`-sourced recorded priority.
- **told** — What a provider session receives: its argument vector and the environment phax adds. A policy is enforced only when what it was told carries the flags or variables that enforce it.
- **mcp-unenforced** — The security.json mark of a session whose MCP policy is not `provider-default` and whose provider was told nothing that enforces it.
- **mcp-narrowed** — The new security.json mark of a session whose provider was told to load fewer MCP servers than the policy allows: none under `local-only`, or none under `allowlist` where the provider cannot load only the listed ones.
- **restarted phase** — The phase a resume starts at: the next pending phase the resume decision names.
- **legacy run** — A run whose run-status.json was written by a release before this change (stamp 0.33.0, 0.26.0, 0.17.0 or pre-schema), so it records neither a mode nor a priority. This release reads it by its frozen shape and never writes it.
- **writer** — A command that would write a run's run-status.json: `phax resume`, `phax reset-phase`, `phax archive`, and every other command whose use case moves the run through a state transition or records into run-status.json.
- **legacy refusal** — A writer's answer for a legacy run, given before it takes a lock or writes anything: exit 2 and a sentence that names the run, says it was started by an earlier phax whose run state this release does not write, and says to finish or archive it with that release (the last release before this one) or to start the plan again.

## 5. Functional requirements

### 5.1 A run records its security mode

WHEN `phax run` creates a run THE system SHALL record in run-status.json the effective security mode and its source (`flag` or `config`).

### 5.2 A run records its provider priority

WHEN `phax run` creates a run THE system SHALL record in run-status.json the effective provider priority and its source (`flag` or `model-routing`).

### 5.3 A resume runs with the recorded values

WHILE a run records a mode and a priority THE system SHALL run every phase, fix turn, handoff turn and run-end review a resume starts with the recorded mode and the recorded priority, whatever the configuration's `security.profile` or model-routing.json's `providerPriority` say.

### 5.4 A resume says what it resumes with

WHEN `phax resume` answers a preview (`--dry-run`) or resumes (`--yes`) THE system SHALL print the security mode and provider priority it resumes with, each with its source, and carry both in the preview answer.

### 5.5 Drift is warned, the recorded value kept

IF a resume finds drift THEN the system SHALL keep the recorded value and print a warning naming the recorded value, the current one and that a new run is how to change it.

### 5.6 An explicit priority replaces the recorded one

WHEN `phax resume --yes` is given a `--provider-priority` that differs from the recorded priority THE system SHALL resume with it, record it as the run's priority with source `flag` before the restarted phase starts, and print the change.

### 5.7 A resume never changes the mode

The system SHALL offer no way for `phax resume` to change a run's recorded mode: `phax resume` has no `--security` option.

### 5.8 The unsafe banner on resume

WHILE a resume would run in `unsafe` mode THE system SHALL print the unsafe banner on stderr (a note under `--json`) before the restarted phase starts, on `--dry-run` and on `--yes`.

### 5.9 A resume never runs isolated

The system SHALL never start a resumed session in `isolated` mode: a run records only `secure` or `unsafe`, and a configuration that says `isolated` at resume is drift, warned under `drift-warned` while the recorded mode is kept.

### 5.10 Resume refuses a legacy run

IF `phax resume` names a legacy run THEN the system SHALL answer the legacy refusal, with `--dry-run`, with `--yes` and with neither, before any lock, write or session.

### 5.11 Reset-phase refuses a legacy run

IF `phax reset-phase` names a legacy run THEN the system SHALL answer the legacy refusal, with `--dry-run`, with `--yes` and with neither, before any lock, write, branch or worktree change.

### 5.12 Archive refuses a legacy run

IF `phax archive` names a legacy run THEN the system SHALL answer the legacy refusal before moving, writing or registering anything.

### 5.13 Every other writer refuses a legacy run

IF any other writer would write a legacy run's run-status.json THEN the system SHALL answer the legacy refusal before it writes any file of the run.

### 5.14 Reading commands still read a legacy run

The system SHALL let every command that only reads run-status.json (`phax ls`, `phax session-info`, the status and records commands among them) read a legacy run by its own frozen shape, answer as it does for any run, and leave the file as it was.

### 5.15 Prune still deletes a legacy run

WHEN `phax prune` selects a legacy run THE system SHALL delete it as it deletes any other run, without the legacy refusal and without rewriting its run-status.json first.

### 5.16 A resumed session rewrites security.json

WHEN a resume starts an agent session for a phase that already has a security.json THE system SHALL rewrite that phase's security.json with the posture that session was given, keeping its `stop` section as it was.

### 5.17 Hints name the plain resume

The system SHALL name the resume command in pause outcomes, retry hints and resume-instructions.md as `phax resume <run> --yes`, without `--provider-priority`.

### 5.18 A refused resume changes nothing

IF `phax resume` is refused before the restarted phase's first agent session starts THEN the system SHALL leave the run's run-status.json (state, stoppedReason, lastError, updatedAt), every phase's status.json and security.json as they were. This covers a routing refusal, a provider confinement refusal, a missing acceptance commit and the refusals this spec adds.

### 5.19 MCP is enforced or marked

IF a session's MCP mode is not `provider-default` and its provider was told nothing that enforces it THEN the system SHALL mark the session `mcp-unenforced` in security.json, in secure and unsafe mode alike.

### 5.20 A narrowed MCP set is marked

WHEN a session's provider is told to load fewer MCP servers than the policy allows THE system SHALL mark the session `mcp-narrowed` in security.json.

### 5.21 Codex starts no MCP server under disabled and local-only

WHERE a Codex session's MCP mode is `disabled` or `local-only` THE system SHALL start every such Codex session it starts with `--ignore-user-config` and no `-c mcp_servers` entry, so that no MCP server loads, neither the user's nor a project's.

### 5.22 Codex's MCP capability follows the flags

The system SHALL record Codex's MCP capability as supported for `disabled`, `local-only` (narrowed) and `allowlist`, and SHALL derive each Codex session's MCP marks from the arguments that session was actually given, never from the configured mode alone.

### 5.23 Codex under allowlist

WHERE a Codex session's MCP mode is `allowlist` THE system SHALL start it with `--ignore-user-config` plus one `-c mcp_servers.<name>={…}` per allowlisted server. Each entry is translated from the files `mcp.allow` names, never from the user's Codex config, so Codex loads exactly the allowlisted servers.

### 5.24 An allowlist entry Codex cannot take is refused

IF a phase still to run routes to codex-cli under `allowlist` and an `mcp.allow` file declares a server phax cannot express as a Codex server definition (any server that is not a local command with its arguments and environment) THEN the system SHALL refuse the run, or the resume, with exit 11 before any phase starts, naming the file and the server.

### 5.25 Codex sessions carry phax's settings only

WHILE a Codex session runs with `--ignore-user-config` THE system SHALL give it, on its command line, every setting phax relies on (model, reasoning effort, sandbox mode, approval policy, writable roots, network access) and no key of the user's `$CODEX_HOME/config.toml`, leaving `CODEX_HOME` as it is for authentication.

### 5.26 The capability table follows the code

The system SHALL report, in `phax security status` and in docs/security.md's capability table, for each provider and MCP mode exactly what the provider is told (`enforced`, `narrowed` (none loaded) or `unsupported`), and docs/security.md SHALL say that a Codex session under `disabled`, `local-only` or `allowlist` leaves out the user's other Codex settings.

### 5.27 Vibe grep stays in the working directories

The system SHALL give the `grep` tool of every secure or read-only Vibe session `outside_workdir: "deny"`, as it does the other tools it names.

### 5.28 Vibe local-only loads no remote server

WHERE a Vibe session's MCP mode is `local-only` THE system SHALL turn MCP servers and connectors off (`VIBE_ENABLE_MCP=false`, `VIBE_ENABLE_CONNECTORS=false`) and check them in the turn's exported config.

### 5.29 The review policy names its git subcommands

The system SHALL grant review, authoring, decide and revise sessions, when they are granted git at all, exactly `git log`, `git diff`, `git show`, `git status`, `git ls-files` and `git blame`, and never a bare `git`.

## 6. Surface

### file: run-status.json — normative

Summary: A run's status now names the security mode and provider priority it was started with, and where each came from.

before:

    {
      "$schema": "https://docs.phax.run/schemas/run-status/0.33.0.json",
      "namespace": "example",
      "shortName": "garden-sync",
      "runId": "r-20261207-0912",
      "state": "rate_limited",
      "createdAt": "2026-12-07T09:12:00.000Z",
      "updatedAt": "2026-12-07T10:40:00.000Z",
      "phasesCount": 4,
      "currentPhaseIndex": 2,
      "gateProfileId": "standard",
      "stoppedReason": "rate_limited",
      "hold": { "selection": "none" }
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/run-status/0.47.0.json",
      "namespace": "example",
      "shortName": "garden-sync",
      "runId": "r-20261207-0912",
      "state": "rate_limited",
      "createdAt": "2026-12-07T09:12:00.000Z",
      "updatedAt": "2026-12-07T10:40:00.000Z",
      "phasesCount": 4,
      "currentPhaseIndex": 2,
      "gateProfileId": "standard",
      "stoppedReason": "rate_limited",
      "hold": { "selection": "none" },
      "security": { "mode": "secure", "source": "flag" },
      "providerPriority": { "providers": ["claude-code", "codex-cli"], "source": "flag" }
    }

    security.mode: "secure" | "unsafe"
    security.source: "flag" | "config"
    providerPriority.source: "flag" | "model-routing"

### cli: phax resume --dry-run — indicative

Summary: A resume preview shows the security mode and provider priority the run resumes with, and where each came from.

before:

    $ phax resume garden-sync --dry-run
    Run "example.garden-sync" (state: rate_limited) — would resume from phase 3: phase-03
    configuration: the run's snapshot of 2026-12-07T09:12:00.000Z

after:

    $ phax resume garden-sync --dry-run
    Run "example.garden-sync" (state: rate_limited) — would resume from phase 3: phase-03
    configuration: the run's snapshot of 2026-12-07T09:12:00.000Z
    security: secure (recorded at start, from --security)
    provider priority: claude-code → codex-cli (recorded at start, from --provider-priority)

### cli: phax resume drift warning — indicative

Summary: When the configuration or model-routing.json now says otherwise, the resume keeps what the run started with and says so.

before:

    $ phax resume garden-sync --yes --reload-config
    configuration reloaded from /repo/phax.json (changed)
    # the run silently continues under the reloaded security.profile

after:

    $ phax resume garden-sync --yes --reload-config
    configuration reloaded from /repo/phax.json (changed)
    Warning: phax.json now says security.profile "unsafe"; this run keeps "secure", the mode it started with. Start a new run to change it.
    security: secure (recorded at start, from --security)

### cli: phax resume --provider-priority — indicative

Summary: A priority given to a resume now replaces the run's recorded priority, and every later resume keeps it without the flag.

before:

    $ phax resume garden-sync --yes --provider-priority codex-cli,claude-code
    # this invocation only; the next plain resume routes by model-routing.json

after:

    $ phax resume garden-sync --yes --provider-priority codex-cli,claude-code
    provider priority: codex-cli → claude-code (from --provider-priority, replaces claude-code → mistral-vibe recorded at start)

### cli: phax resume in unsafe mode — normative

Summary: Resuming an unsafe run prints the same unsafe banner as starting one.

before:

    $ phax resume garden-sync --yes
    Run "example.garden-sync" (state: interrupted) — would resume from phase 2: phase-02

after:

    $ phax resume garden-sync --yes
    ┌─────────────────────────────────────────────────────────────┐
    │  ⚠️  UNSAFE MODE — HOST UNRESTRICTED                               │
    │  …the banner phax run prints, unchanged…                       │
    └─────────────────────────────────────────────────────────────┘
    Run "example.garden-sync" (state: interrupted) — would resume from phase 2: phase-02
    security: unsafe (recorded at start, from phax.json security.profile)

### cli: phax resume refusals — normative

Summary: A resume never runs isolated, and a resume given --security is refused and leaves the run as it was.

before:

    $ phax resume garden-sync --yes          # run's configuration says "isolated"
    # resumed under isolated, treated as secure
    $ phax resume garden-sync --yes --security unsafe
    error: unknown option '--security'       # exit 64

after:

    $ phax resume garden-sync --yes --reload-config   # phax.json now says "isolated"
    Warning: phax.json now says security.profile "isolated"; this run keeps "secure", the mode it started with. Start a new run to change it.
    security: secure (recorded at start, from --security)
    $ phax resume garden-sync --yes --security unsafe
    error: unknown option '--security'
    $? = 64

### cli: commands that would write a run started by an earlier release — indicative

Summary: A run started before the upgrade is refused by every command that would write its state, still shown by the commands that read it, and still deleted by prune.

before:

    $ phax resume garden-sync --yes
    # a run started by phax 0.46.0 resumes under this release

after:

    $ phax resume garden-sync --yes
    Run "example.garden-sync" was started by an earlier phax (run-status 0.33.0), whose run state phax 0.47.0 does not write. Finish or archive it with phax 0.46, the last release before this one, or start the plan again.
    $? = 2   # nothing written, no lock taken
    $ phax reset-phase garden-sync phase-03 --yes
    Run "example.garden-sync" was started by an earlier phax (run-status 0.33.0), whose run state phax 0.47.0 does not write. Finish or archive it with phax 0.46, the last release before this one, or start the plan again.
    $? = 2
    $ phax archive garden-sync
    Run "example.garden-sync" was started by an earlier phax (run-status 0.33.0), whose run state phax 0.47.0 does not write. Finish or archive it with phax 0.46, the last release before this one, or start the plan again.
    $? = 2
    $ phax ls
    example.garden-sync   rate_limited   phase 3/4   …   # read by its frozen shape, unchanged
    $ phax prune --yes
    # deletes it as any other prunable run

### api: phax resume --dry-run --json — normative

Summary: The resume preview answer now carries the security mode and provider priority the run resumes with.

before:

    {"qualifiedName":"example.garden-sync","crossProject":false,"outcome":{"kind":"preview","fromState":"rate_limited","nextPhaseId":"phase-03","nextPhaseIndex":2,"skippedPhaseIds":[],"owedStep":"none","skipAcceptance":false}}

after:

    {"qualifiedName":"example.garden-sync","crossProject":false,"outcome":{"kind":"preview","fromState":"rate_limited","nextPhaseId":"phase-03","nextPhaseIndex":2,"skippedPhaseIds":[],"owedStep":"none","skipAcceptance":false,"security":{"mode":"secure","source":"flag"},"providerPriority":{"providers":["claude-code","codex-cli"],"source":"flag"}}}

### api: phax run and phax resume pause outcome — indicative

Summary: A paused run's resume command no longer repeats --provider-priority, because the run remembers it.

before:

    "resumeCommand": "phax resume garden-sync --yes --provider-priority claude-code"

after:

    "resumeCommand": "phax resume garden-sync --yes"

### file: <run>/<phase>/security.json — normative

Summary: A phase's security record now marks MCP that was not enforced or was narrowed, and a resumed session rewrites it with what that session was told.

before:

    {
      "version": 4,
      "mode": "secure",
      "provider": "codex-cli",
      "mcp": { "mode": "local-only", "allow": [] },
      "downgraded": false,
      "marks": [],
      "stop": null
    }

after:

    {
      "version": 5,
      "mode": "secure",
      "provider": "codex-cli",
      "mcp": { "mode": "local-only", "allow": [] },
      "downgraded": false,
      "marks": ["mcp-narrowed"],
      "stop": null
    }

    marks: "partial-filesystem" | "mcp-unenforced" | "mcp-narrowed" | "command-precision"

### internal: codex session arguments — normative

Summary: A Codex session phax starts under MCP mode disabled, local-only or allowlist loads none of the user's or a project's MCP servers, only the allowlisted ones it is given.

before:

    codex exec -c sandbox_mode="workspace-write" -c approval_policy="never" -c sandbox_workspace_write.writable_roots=["/wt"] -c sandbox_workspace_write.network_access=false …

after:

    # disabled, local-only
    codex exec --ignore-user-config -c sandbox_mode="workspace-write" -c approval_policy="never" -c sandbox_workspace_write.writable_roots=["/wt"] -c sandbox_workspace_write.network_access=false …
    # allowlist, one local server "nx" declared in an mcp.allow file
    codex exec --ignore-user-config -c sandbox_mode="workspace-write" … -c mcp_servers.nx={command="npx",args=["-y","nx-mcp"],env={}} …

### cli: phax run refusal of an allowlist entry Codex cannot take — indicative

Summary: A run or resume whose Codex phase would need an allowlisted server Codex cannot load is refused before any phase starts, naming the server.

    $ phax run --plan docs/plans/2612081000-garden-sync-plan.md
    Security preflight failed: phase-02 routes to codex-cli under mcp.mode "allowlist", and server "remote" of /home/me/mcp/remote.json is not a local command Codex can be given (only command, args and env are passed to Codex).
    $? = 11   # no worktree, no run folder

### internal: Vibe session environment — normative

Summary: A secure or read-only Vibe session's grep cannot reach outside the working directories, and local-only turns MCP off.

before:

    VIBE_TOOLS={…,"grep":{"allowlist":[]}}
    # local-only: no VIBE_ENABLE_MCP, every server loads

after:

    VIBE_TOOLS={…,"grep":{"allowlist":[],"outside_workdir":"deny"}}
    # local-only:
    VIBE_ENABLE_MCP=false
    VIBE_ENABLE_CONNECTORS=false

### file: docs/security.md capability table — indicative

Summary: The provider capability table says, per MCP mode, what each provider is actually told.

before:

    | Provider       | Filesystem Jail | Network control | MCP Allowlist         |
    | `claude-code`  | Strong, …       | None enforced   | Supported             |
    | `codex-cli`    | Strong, OS sandbox | On/off       | Supported             |
    | `mistral-vibe` | Strong, …       | None            | Unsupported (MCP off) |

after:

    | Provider       | MCP `disabled` | MCP `local-only`   | MCP `allowlist`      |
    | `claude-code`  | enforced       | narrowed (none)    | enforced             |
    | `codex-cli`    | enforced       | narrowed (none)    | enforced             |
    | `mistral-vibe` | enforced       | narrowed (none)    | narrowed (none)      |

    (codex-cli is enforced with --ignore-user-config, which also leaves out the rest of your $CODEX_HOME/config.toml: profiles, model providers and every other setting; sign-in still uses CODEX_HOME. Unsafe sessions read `unsupported` wherever their flags carry no MCP restriction.)

### file: docs/upgrading.md — indicative

Summary: The upgrade guide states once that a run is finished with the release that started it, and says which runs 0.47.0 will not continue.

before:

    ## Release by release

    Only the releases that ask for something are listed. phax never asks for a step silently: a command that needs one refuses with exit 12 and names it.

after:

    ## Release by release

    Only the releases that ask for something are listed. phax never asks for a step silently: a command that needs one refuses with exit 12 and names it.

    A run is finished with the phax release that started it. When a release changes what a run's state must hold, it does not write the state of a run started by an earlier release: every command that would (`phax resume`, `phax reset-phase`, `phax archive`, …) refuses with exit 2 and names the run, while `phax ls` and the other reading commands still show it and `phax prune` still deletes it. Finish or archive such a run with the last release before the upgrade, or start its plan again. The release's section says when this applies.

    ### 0.47.0

    - **Finish paused runs with 0.46.** A run now records its security mode and provider priority. A run started before 0.47.0 is finished or archived with phax 0.46, or its plan is started again: 0.47.0 refuses to resume, reset or archive it (exit 2).

## 7. Non-goals

- SEC-34 (the environment passed to agents and gates), the OS sandbox (`secure-mode-sandbox`), security phases 3 and 6, SEC-01 and SEC-03. The Codex probe's finding 4 goes to SEC-01 in NEXT_STEPS, not to this run: a worktree's `.codex/config.toml` loads under a trusted main repository whenever the user config loads, that is under `mcp.mode: "provider-default"`.
- The `isolated` mode itself: it stays refused by `phax run`.
- A `--security` option on `phax resume`, or any other way to change a running run's mode.
- Recording the whole security policy in run-status.json: the run's configuration snapshot already pins `allowWrite`, `agentCommands` and `mcp`, and `--reload-config` stays the explicit way to change them.
- Reading any provider's user configuration (`~/.codex`, `~/.vibe`, `~/.claude`) to find which MCP servers are local, or to carry any of its settings into a session: phax never reads a provider's configuration.
- Rewriting security.json files of phases that are not resumed.
- Migrating, lifting or rewriting a legacy run's run-status.json in any way, or an option that forces it: a legacy run is finished with the release that started it.
- Showing the recorded mode and priority in `phax ls` or `phax session-info`.
- The `git diff --output` write residual of allowed shell commands on Claude Code and Vibe (secure-mode-sandbox).

## 8. Acceptance criteria

### A secure run over an unsafe config resumes secure

Given phax.json says `security.profile: "unsafe"`, and a run started with `phax run --security secure` paused on a rate limit at phase-02, when `phax resume <run> --yes` runs, then run-status.json holds `"security": { "mode": "secure", "source": "flag" }`, every session it starts is given the secure flags (no `--dangerously-bypass-approvals-and-sandbox`, no `bypassPermissions`), each resumed phase's security.json says `"mode": "secure"`, and no unsafe banner is printed. (refs §5.1, §5.3)

### A run keeps its provider priority

Given model-routing.json lists `mistral-vibe` first, and a run started with `--provider-priority claude-code` paused before phase-02, when `phax resume <run> --yes` runs without `--provider-priority`, then phase-02 routes to claude-code, and run-status.json holds `"providerPriority": { "providers": ["claude-code"], "source": "flag" }`. (refs §5.2, §5.3)

### A run without flags records its config sources

Given a phax home whose model-routing.json lists `["codex-cli", "claude-code"]` and a phax.json whose `security.profile` is `secure`, when `phax run --plan <plan>` creates the run, then run-status.json holds `"security": { "mode": "secure", "source": "config" }` and `"providerPriority": { "providers": ["codex-cli", "claude-code"], "source": "model-routing" }`. (refs §5.1, §5.2)

### The preview names mode and priority

Given a paused run that recorded secure from `flag` and `claude-code, codex-cli` from `flag`, when `phax resume <run> --dry-run` runs, then `phax resume <run> --dry-run --json`, then the text preview prints a `security: secure` line and a `provider priority: claude-code → codex-cli` line, each naming its source, and the JSON preview outcome carries `"security": {"mode":"secure","source":"flag"}` and `"providerPriority": {"providers":["claude-code","codex-cli"],"source":"flag"}`. (refs §5.4)

### A reloaded unsafe profile is warned and ignored

Given a run that recorded `secure` from `config`, whose main checkout's phax.json now says `security.profile: "unsafe"`, when `phax resume <run> --yes --reload-config` runs, then a warning on stderr names `secure` and `unsafe` and says a new run is how to change it, the resumed sessions are given the secure flags, and run-status.json's `security` is unchanged. (refs §5.5, §5.3)

### A changed model-routing.json is warned and ignored

Given a run that recorded its priority from `model-routing`, and model-routing.json's `providerPriority` edited since, when `phax resume <run> --yes` runs, then a warning names both lists, and the restarted phase routes by the recorded list. (refs §5.5)

### A resume's priority flag is recorded

Given a run that recorded `claude-code → mistral-vibe`, when `phax resume <run> --yes --provider-priority codex-cli,claude-code` runs and the run pauses again, then a line names the new and the replaced priority, the restarted phase routes to codex-cli, and run-status.json holds `"providerPriority": { "providers": ["codex-cli", "claude-code"], "source": "flag" }` before the phase's session starts. A later plain `phax resume <run> --yes` routes by that list. (refs §5.6)

### Resume has no --security

Given a paused run, when `phax resume <run> --yes --security unsafe` runs, then it exits 64 with `error: unknown option '--security'` (a `refused` line under `--json`), and run-status.json is byte-identical. (refs §5.7)

### The unsafe banner prints on resume

Given a paused run that recorded `unsafe`, when `phax resume <run> --dry-run` runs, then `phax resume <run> --yes --json`, then `phax resume <run>` alone, then the first two print the unsafe banner `phax run` prints on stderr (as `note` lines under `--json`) before the restarted phase starts, and the third exits 15 with nothing else printed. (refs §5.8)

### A reloaded isolated profile never runs isolated

Given a run that recorded `secure` from `flag`, whose main checkout's phax.json now says `security.profile: "isolated"`, when `phax resume <run> --yes --reload-config` runs, then a warning names `secure` and `isolated` and says a new run is how to change it, every session it starts is given the secure flags, and run-status.json's `security` is unchanged. (refs §5.9, §5.5)

### Resume refuses a legacy run

Given a run-status.json stamped 0.33.0, paused as `rate_limited`, with no `security` and no `providerPriority`, in a temporary PHAX_HOME, when `phax resume <run> --yes`, `phax resume <run> --dry-run`, `phax resume <run>` alone and `phax resume <run> --yes --json` run, then each exits 2 with the sentence naming the run, saying an earlier phax started it and this release does not write its run state, and saying to finish or archive it with the last release before this one or to start the plan again (one `error` line and nothing on stdout under `--json`); no lock is left, and run-status.json, every status.json and every security.json are byte-identical. (refs §5.10, §5.18)

### Reset-phase refuses a legacy run

Given the same legacy run, with its phase-03 worktree and branch, when `phax reset-phase <run> phase-03 --yes` and `phax reset-phase <run> phase-03 --dry-run` run, then each exits 2 with the legacy sentence, and the run's files, its worktree and its branch are as they were. (refs §5.11)

### Archive refuses a legacy run

Given the same legacy run, when `phax archive <run>` runs, then it exits 2 with the legacy sentence, the run folder stays where it was with byte-identical files, and the registry is unchanged. (refs §5.12)

### Every other writer refuses a legacy run

Given the same legacy run, and the list of writers the plan takes from the code (every use case that dispatches a run transition or records into run-status.json), when each writer not covered above runs against it, then each exits 2 with the legacy sentence before writing any file of the run, and run-status.json is byte-identical. (refs §5.13)

### Reading commands still read a legacy run

Given legacy runs stamped 0.33.0, 0.26.0, 0.17.0 and pre-schema, from the behaviour corpus, in a temporary PHAX_HOME, when `phax ls`, `phax session-info <run> --json` and the other commands that only read run-status.json run, then each answers for the run as it does for any run, decoded by the run's frozen shape, exits as it does for a current run, and leaves every run-status.json byte-identical. (refs §5.14)

### Prune still deletes a legacy run

Given a legacy run that `phax prune` would select, when `phax prune --yes` runs, then the run is deleted as any other selected run is, with no legacy refusal and no write to its run-status.json before the deletion. (refs §5.15)

### A resumed session rewrites security.json

Given a phase paused as gates_exhausted whose security.json was written at its start, and a configuration reloaded with an extra `allowWrite` path, when `phax resume <run> --yes --reload-config` starts the phase's fix session, then the phase's security.json lists the extra path in `filesystem.allowWrite`, names the session's provider, and keeps its `stop` section as it was. (refs §5.16)

### Pause hints name the plain resume

Given a run started with `--provider-priority claude-code`, when it pauses on a rate limit, and `phax run --json` answers its `paused` outcome, then the outcome's `resumeCommand` is `phax resume <run> --yes`, and so is the command in resume-instructions.md, both without `--provider-priority`. (refs §5.17)

### A refusal at the restarted phase leaves the run as it was

Given a run paused as `rate_limited` at phase-03, and in turn: providers.json disabling the only provider that serves phase-03 (routing refusal); a `$VIBE_HOME/agents/accept-edits.toml` in a temporary VIBE_HOME with phase-03 routed to Vibe (confinement refusal); and a passing phase whose acceptance phase noted no commit, when `phax resume <run> --yes` runs in each case, then each exits with its refusal's code, and run-status.json (state `rate_limited`, stoppedReason, lastError, updatedAt), every status.json and every security.json are byte-identical to before. Once the cause is removed, `phax resume <run> --yes` resumes from phase-03. (refs §5.18)

### Codex is told to load no MCP server

Given a secure run whose phase routes to codex-cli with `mcp.mode` `disabled`, then `local-only`, and a temporary CODEX_HOME whose config.toml declares an `[mcp_servers]` entry, when the phase's session starts (a fake codex records its argv), then the argument vector carries `--ignore-user-config` and no `-c mcp_servers` entry, and security.json's `marks` holds no `mcp-unenforced` (and `mcp-narrowed` under `local-only`). (refs §5.21, §5.19, §5.20)

### Codex marks follow the arguments given

Given the capability record phax holds, and a Codex session under `mcp.mode: "disabled"` whose argument vector, as phax built it, lacks `--ignore-user-config`, when `phax security status --json` runs, and that session's security.json is written, then the status report gives codex-cli's MCP support as enforced for `disabled` and `allowlist` and narrowed for `local-only`, and that session's `marks` holds `mcp-unenforced`. (refs §5.22, §5.19, §5.26)

### Unsafe sessions mark unenforced MCP

Given an unsafe run with `mcp.mode: "disabled"` on claude-code, whose unsafe flags carry no MCP restriction, when a phase session starts, then its security.json's `marks` holds `mcp-unenforced`. (refs §5.19)

### Codex allowlist loads exactly the allowlisted servers

Given a Codex phase with `mcp.mode: "allowlist"` and one `mcp.allow` file declaring a local server `nx` with its command, arguments and environment, and a temporary CODEX_HOME whose config.toml declares another server, when the session starts (a fake codex records its argv), then its argument vector carries `--ignore-user-config` and exactly one `-c mcp_servers.nx={command=…,args=[…],env={…}}` built from that file, nothing from the CODEX_HOME config, and its security.json's `marks` holds neither `mcp-unenforced` nor `mcp-narrowed`. (refs §5.23, §5.19)

### An allowlist entry Codex cannot take is refused

Given a plan whose phase-02 routes to codex-cli under `mcp.mode: "allowlist"`, with an `mcp.allow` file declaring `{"mcpServers":{"remote":{"type":"http","url":"https://mcp.example/"}}}`, when `phax run --plan <plan>` runs, then, for a paused run with the same allowlist, `phax resume <run> --yes`, then each exits 11 naming the file and `remote`, the run creates no worktree and no run folder, and the resumed run's run-status.json, status.json and security.json are byte-identical. (refs §5.24, §5.18)

### A Codex session carries phax's settings only

Given a temporary CODEX_HOME whose config.toml sets a `profile`, a `model_provider` and an `[mcp_servers]` entry, and a Codex phase under `mcp.mode: "disabled"`, when the session starts (a fake codex records its argv and environment), then the argument vector carries `--ignore-user-config`, the model, the reasoning effort, the sandbox mode, the approval policy, the writable roots and the network access, and no value from that config.toml; `CODEX_HOME` reaches the session unchanged. (refs §5.25)

### Vibe allowlist is marked narrowed

Given a secure Vibe phase with `mcp.mode: "allowlist"`, when the session starts, then its environment carries `VIBE_ENABLE_MCP=false` and its security.json's `marks` holds `mcp-narrowed`. (refs §5.20)

### The docs table matches the code

Given the capability record phax holds per provider and MCP mode, when the docs test compares docs/security.md's capability table with it, then every cell matches the `enforced`, `narrowed` or `unsupported` the code reports, the page says that a Codex session under `disabled`, `local-only` or `allowlist` leaves out the user's other Codex settings, and docs/security.md's unsafe banner block is the one `phax run` prints. (refs §5.26)

### Vibe grep denies outside the working directories

Given a secure Vibe phase session, and a read-only Vibe closing turn, when each starts (a fake vibe records its environment), then `VIBE_TOOLS`'s `grep` entry is `{"allowlist":[],"outside_workdir":"deny"}`, and a turn whose exported config gives grep another `outside_workdir` is refused, naming `tools.grep.outside_workdir`. (refs §5.27)

### Vibe local-only loads no server

Given a secure Vibe phase with `mcp.mode: "local-only"`, when the session starts, then its environment carries `VIBE_ENABLE_MCP=false` and `VIBE_ENABLE_CONNECTORS=false`, its security.json's `marks` holds `mcp-narrowed`, and a turn whose exported config has `enable_mcp: true` is refused. (refs §5.28, §5.20)

### No session is granted a bare git

Given a code review, a compliance review, an authoring, a decide and a revise session on each provider, when each session starts, then no agent-command allowlist it is given holds `git` alone, and any git it is granted is exactly `git log`, `git diff`, `git show`, `git status`, `git ls-files` and `git blame`. (refs §5.29)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-drift — A resume whose flags or configuration disagree with the recorded mode or priority: refuse it, warn and keep the recorded value, or let an explicit flag override it on the record?

- flag-overrides — Configuration or model-routing.json drift is warned and the recorded value kept; an explicit `--provider-priority` replaces the recorded priority on the record; the mode has no resume flag — abandons: A run's routing fixed at start: one explicit flag on a resume moves the rest of the run to other providers (recorded, printed, never silent).
- refuse — Any disagreement, flag or configuration, is refused with exit 11, naming the difference and `phax run` as the way to change it — abandons: Switching provider on a paused run: a Claude run held by a usage limit cannot continue on Codex without starting over, the very use the retry hints serve today.
- warn-keep — Every disagreement is warned and the recorded value always wins, `--provider-priority` included — abandons: The meaning of a flag the person typed: an explicit `--provider-priority` is accepted and then ignored.

Recommendation: flag-overrides — The incident (a Claude run resumed on Vibe) came from an absent flag, not a present one: recording the priority fixes it. Moving a paused run to another provider is a real need, and an explicit flag that is recorded and printed is a visible act, not a silent one. The mode gets no flag, so a downgrade to unsafe on resume cannot happen at all. §5 is written to this option.

Decision: flag-overrides — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07. Advocate: The strongest case for refuse: any disagreement refused with exit 11 makes a run's start the single source of truth, so no flag can quietly move the rest of a run to other providers. Principles: S1, C1. Reversibility: cheap. Revised: none.

### q-legacy — Runs started before the upgrade (their run-status.json records no mode or priority): resume them with today's sources, marked, or refuse them?

- lift-marked — Read them by their frozen shape, resume with the configuration's `security.profile` and model-routing.json's priority (or a given flag), print a note, and record source `unrecorded` — abandons: The guarantee for runs in flight at the upgrade: one started with `--security` over a different profile still resumes under the profile, once, with a note saying so.
- refuse-legacy — Refuse them with exit 2: finish them with the release that started them, or archive and run the plan again — abandons: Every in-flight run's completed phases: a paused run must be finished with an older phax install or redone from scratch.

Recommendation: lift-marked — The lifted resume reproduces SEC-04 only for a run started with a `--security` that contradicts its own configuration, which is rare. The note and the `unrecorded` source make that case visible on screen and on the record. `isolated` stays refused either way. Refusing costs every operator their paused runs at the upgrade. Neither option adds a shim: `unrecorded` is an explicit variant of a required field.

Decision: refuse-legacy — by operator (Rémy Loubradou), 2026-12-08
Why: Re-decided by the operator on 2026-12-08: a run is finished with the release that started it; a release refuses an older run only where the run-state contract changed, at every writer, naming the release to finish it with. Replaces lift-marked. Advocate: The strongest case for lift-marked: operators keep the completed phases of every run in flight at the upgrade, and the one case it leaves open (a `--security` that contradicts its own profile) resumes once, visibly, with a note and an `unrecorded` source. Principles: S2, S3, E0. Reversibility: cheap. Revised: terminology, requirements, surface, acceptanceCriteria, nonGoals, planningNote.
Earlier decision: lift-marked — by operator (Rémy Loubradou), 2026-12-07

### q-codex-allowlist — Codex under `mcp.mode: "allowlist"` if the probe shows Codex can only drop every server, not load chosen ones: refuse it at start, or run with no server and a mark?

- all-off-marked — Tell Codex to load no server (`-c mcp_servers={}`) and mark the session `mcp-narrowed`, as Vibe already runs allowlist with none — abandons: The allowlisted servers on Codex: a phase that needs one runs without it, recorded but not refused.
- refuse-at-start — Record Codex's allowlist as unsupported and refuse, before the run starts, a phase that routes to Codex under allowlist — abandons: Running Codex at all under an allowlist: a secure run whose only serving provider is Codex cannot run until the allowlist is removed.

Recommendation: all-off-marked — Loading nothing is the safe side of an allowlist. It keeps one behaviour across Codex and Vibe, and the mark makes the narrowing visible in security.json and the final report. A refusal would make an allowlist, a security setting, cost the operator a provider.

Decision: all-off-marked — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07. Advocate: The strongest case for refuse-at-start: an allowlist that loads nothing is not the allowlist the operator wrote, so refusing says so before the run starts instead of running a phase without its servers. Principles: S1, C1. Reversibility: cheap. Revised: none.

### q-local-only — Direction 4 asks that `local-only` enable only local servers. Telling a local server from a remote one needs the user's provider config, which phax never reads. What does `local-only` do on Vibe and Codex?

- none-marked — Load no server and mark `mcp-narrowed`, as Claude Code already does under `local-only` — abandons: Local MCP servers under `local-only` on every provider: the mode becomes 'no remote server' by loading none.
- read-provider-config — Read the user's Vibe or Codex config, keep its local (stdio) servers and pass only those — abandons: phax's promise that it never reads a provider's configuration (docs/security.md), and the probe rule that tests never read ~/.vibe or ~/.codex.
- load-all-marked — Load every server, marked `mcp-unenforced` — abandons: The no-remote guarantee `local-only` exists for: remote servers start, only the record says so.

Recommendation: none-marked — It keeps the part of the direction that matters, that no remote server starts, and it keeps the never-read-provider-config promise. Claude Code already behaves this way, so all three providers agree, and the mark plus the capability table tell the operator that local servers do not load. §5 (`vibe-local-only`, `codex-mcp-off`) is written to this option.

Decision: none-marked — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07. Advocate: The strongest case for read-provider-config: it is the only option that honours `local-only` as written, keeping local servers while excluding remote ones. Principles: S1, C1. Reversibility: cheap. Revised: none.

### q-codex-user-settings — `--ignore-user-config` drops every other key of the user's `$CODEX_HOME/config.toml` from phax's Codex sessions under `disabled`, `local-only` and `allowlist`: profiles, model providers (a gateway, Azure or a local endpoint), and any other setting. Authentication is unaffected. Is that loss accepted, or does phax carry some settings over?

- documented-loss — Accept it: phax passes only its own settings (model, effort, sandbox, approval, writable roots, network), and docs/security.md and docs/upgrading.md say what is left out and that `provider-default` keeps the user config — abandons: A Codex set up through config.toml with a custom model provider or profile: under `disabled`, `local-only` or `allowlist` its sessions run against Codex's defaults, or fail, until the operator switches that run to `provider-default` (with its MCP servers) or moves the setting elsewhere.
- declared-overrides — Let the codex-cli entry of providers.json list `-c` settings phax passes to every Codex session, refusing any key under `mcp_servers` or `projects` — abandons: A bounded run: a new config key to design, validate and document, and a second route by which a setting can reach a confined session, which this spec would have to keep honest.
- read-and-carry — Read the user's config.toml and carry its non-MCP keys over with `-c` — abandons: phax's promise that it never reads a provider's configuration, and the rule that tests never read ~/.codex.

Recommendation: documented-loss — phax already passes every setting its sessions rely on, so the loss falls only on setups that route Codex through a custom provider in config.toml. Those setups keep `provider-default` as a stated way out. Carrying settings over would either break the never-read promise or open a new surface this run does not need. A declared-overrides key can follow as its own change if the records show operators need it. §5 (`codex-own-settings`, `capability-truth`) is written to this option.

Decision: documented-loss — by operator (Rémy Loubradou), 2026-12-08
Why: Decided by the operator on 2026-12-08. Probe of the same day (codex-cli 0.172.0, same scratch CODEX_HOME, no credential): `codex exec resume --help` lists `--ignore-user-config`; `codex exec resume --last --ignore-user-config 'say ok'` started no MCP server (no marker), while `codex exec resume --last 'say ok'` without it started the user's (`started user`). So the fix and handoff turns that resume a Codex session take the flag too; §10's open item on `codex exec resume` is settled: they are told, not marked. Advocate: The strongest case for declared-overrides: a Codex set up through a custom model provider or profile keeps working under every MCP mode, through a setting the operator declares in providers.json, instead of being sent back to provider-default with its MCP servers. Principles: S1, C1, E0. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- The operator's direction of 2026-12-07 (the brief's five points) is not reopened. §5 is written to each question's verdict, and a different verdict reshapes only the requirements that question names.
- q-legacy: the operator's amendment of 2026-12-08 changes its decision from `lift-marked` to `refuse-legacy`, under the general rule in the constraints below. §5 is written to the refusal: there is no lift, no `unrecorded` source, no legacy note and no in-memory legacy variant, and the refusal reaches every writer, not only `phax resume`. The decision log keeps the first verdict and records the amendment as its revision: `phax artifact decide` writes the new verdict and moves the `lift-marked` one to q-legacy's history (this revision leaves the question's record as it was, as a revision must).
- The Codex probe ran on 2026-12-08 (codex-cli 0.172.0); its evidence is in §1. `-c mcp_servers={}` does not stop servers from loading, and `--ignore-user-config` is the means. q-codex-allowlist's condition ("if Codex can only drop every server") turned out false, so under `allowlist` Codex loads exactly the allowlisted servers, as the direction asks. Its decision stands as recorded.
- Bound for NEXT_STEPS, not this run's work: the probe's finding 4. A worktree's `.codex/config.toml` loads under a trusted main repository whenever the user config loads, that is under `mcp.mode: "provider-default"`. It joins SEC-01.
- run-status moves. Its current shape (stamp 0.33.0) is frozen as `src/schemas/history/run-status/0.33.0.ts`, with behaviour-corpus cases in the same change. The new shape adds the required `security` and `providerPriority` fields, with no default and nothing optional, and their sources hold only what a new run produces (`flag` | `config`, `flag` | `model-routing`). Older files (0.33.0, 0.26.0, 0.17.0 and pre-schema) are read by their own frozen shapes, for the reading commands only: the reader answers the current shape or the older one as its own frozen type, never an older file lifted into the current type, and every writer answers the legacy refusal on the latter.
- The guard's CLOSURE_SRC_PENDING names exactly one module: `src/schemas/history/run-status/0.33.0.ts`. That holds only if status.ts's new fields import nothing outside the current closure. ProviderIdSchema in providerId.ts is in it; securityConfig.ts and securityPosture.ts are not, so the mode literal is declared inside the closure.
- security.json moves to version 5, read by its own reader: version 4 is lifted unchanged and versions 1 to 3 as today. The only change is the `mcp-narrowed` mark. It is not a `$schema` format and not in the schemas package, so the closure does not change. phase-status does not move.
- Exit codes keep their labels:
  - A legacy run on any writer is 2 ('Plan or config validation'), and comes before 15: `phax resume` or `phax reset-phase` without `--yes` or `--dry-run` answers 2, not 15.
  - `--security` on resume is 64 (refused).
  - An `mcp.allow` entry Codex cannot take is 11 ('Security or preflight refusal'), like the existing `mcp.allow` preflight.
  - The refusals that now leave the run unchanged keep their codes: 1, 2, 7, 11 or 15.
  - Under q-drift's `refuse` option, drift would be 11.
- Docs, by file:
  - docs/upgrading.md: the general rule, once, in the 'Release by release' preamble (a run is finished with the release that started it; a release that changes a run's state contract refuses to write an older run's state with exit 2, still reads it, and still prunes it), told apart from the exit-12 upgrade steps the preamble already names. The open release section: a run paused at the upgrade is finished or archived with the release that started it (the last release before 0.47.0), or its plan is started again; run-status's new fields and stamp; `--provider-priority` on resume now recorded; the pause hints dropping the flag; Codex sessions under `disabled`, `local-only` and `allowlist` started with `--ignore-user-config`, which leaves out the rest of the user's Codex config (profiles, model providers, any other key) while sign-in still uses `CODEX_HOME`; allowlisted servers passed to Codex one by one, and an entry Codex cannot take refused; Vibe `local-only` loading none; security.json version 5 with `mcp-narrowed`; a refused resume no longer failing the run.
  - docs/security.md: the capability table per MCP mode; the MCP modes list (`local-only` loads none); the Codex section (`--ignore-user-config`, its consequence for the user's other settings, `provider-default` as the mode that keeps them); the resume behaviour (recorded mode, banner, drift warning, `isolated` as drift, rewritten security.json); and the unsafe banner block replaced by the code's.
  - docs/json-output.md: the preview's `security` and `providerPriority`; the banner and drift warnings as `note` lines; the legacy refusal as an `error` line, exit 2, on every writer.
  - docs/model-routing.md: `--provider-priority` is recorded with the run.
  - The `phax help resume` topics `configuration` and `acceptance`: a missing acceptance commit no longer fails the run.

Left open:

- Whether `codex exec resume` (the fix and handoff turns that continue a Codex session) accepts `--ignore-user-config`. The probe exercised `codex exec` only, and `codex exec resume` rejected `--sandbox` at 0.136.0. The plan's probe script adds that check and a person runs it before the Codex phase. If the flag is refused, those turns are marked `mcp-unenforced` under `told-or-marked`, and the capability table says so.
- The exact list of writers, taken from the code: the CLI commands whose use cases reach the dispatcher (executePlan, fixLoop, resetPhase, handoffGeneration, commit, closeStop, archive, interactiveStop, cleanup, finalReview) or recordGateProfileInRunStatus, and whether `phax prune`'s path through cleanup writes run-status.json before deleting. The observable rules are the `legacy-*` requirements: every writer refuses before writing, prune deletes.
- Where the legacy check sits (one read-for-write entry that every writer goes through, or a check per command) and the failure's tag. The observable rule is the legacy refusal's exit and sentence.
- The exact translation of an `mcp.allow` file's local server into `-c mcp_servers.<name>={…}`: TOML quoting of the command, arguments and environment, and a server name Codex accepts as a key. The observable rule is `codex-allowlist` and `codex-allowlist-refused`.
- How the restarted phase's late refusals leave the run unchanged: moved before `RunResumeRequested`, or the transition undone. The observable rule is `refused-resume-unchanged`.
- The final wording of the indicative lines (preview, drift warning, override line, legacy refusal sentence, allowlist refusal).

Constraints:

- A run is finished with the phax release that started it. A release that changes the contract of a run's state (a required field added to run-status, a changed meaning of one) refuses, in every command that would write the state of a run started by an earlier release, before writing anything, with exit 2 and a sentence that names the run, says an earlier phax started it and this release does not write its run state, and says to finish or archive it with the last release before this one or to start the plan again. Commands that only read that state read it by its frozen shape, and `phax prune` still deletes it. No release lifts, migrates or rewrites an older run's state, and none adds an in-memory variant of the current state for it. A release that does not change the contract writes older runs as before. This spec is the first to apply the rule; docs/upgrading.md's preamble states it for users.
- One run, ordered from core to surface:
  1. the persisted shapes: the run-status freeze, the corpus cases, the frozen-shape read for reading commands and security.json version 5;
  2. `phax run` recording, and the resume use case: recorded values, drift (`isolated` included), the legacy refusal on every writer, unchanged refusals, security.json rewrite;
  3. the provider flags and marks: Codex `--ignore-user-config` with the allowlist translation and its refusal, Vibe grep and local-only, the review policy's git, the capability record and `phax security status`;
  4. the CLI lines, the JSON answers, the hints and the docs.
  If it must split, it splits after step 2: steps 3 and 4 follow as a second run, without changing steps 1 and 2.
- No back-compat shims: the new run-status fields are required, older files are read only by their frozen shapes, and only by commands that do not write them.
- Tests never read ~/.phax, ~/.claude, ~/.codex or ~/.vibe. They use a temporary PHAX_HOME, CODEX_HOME and VIBE_HOME, and fake provider binaries that record their argument vector and environment.
- The Codex probe is kept as the plan's script and is rerun by a person, outside any phase, whenever the supported codex-cli moves. The last run used codex-cli 0.172.0, on 2026-12-08. It reads only what it creates: never ~/.codex, never auth.json, never a credential, with `OPENAI_API_KEY` and `CODEX_API_KEY` unset. Steps 1–4 below are the ones recorded in §1's evidence 1–4. The script adds the `--ignore-user-config` runs (evidence 5 and 6) and an argument-acceptance check of `codex exec resume --ignore-user-config`.

  ```sh
  P=$(mktemp -d) && export CODEX_HOME="$P/codex-home" && mkdir -p "$CODEX_HOME"
  codex --version
  cat > "$P/fake-mcp.sh" <<'EOF'
  #!/bin/sh
  echo "started $1" >> "$MARK"
  exit 0
  EOF
  chmod +x "$P/fake-mcp.sh"
  cat > "$CODEX_HOME/config.toml" <<EOF
  [mcp_servers.fake_user]
  command = "$P/fake-mcp.sh"
  args = ["user"]
  env = { MARK = "$P/marker" }
  EOF
  # 1. resolution: the override empties the table
  codex mcp list
  codex -c 'mcp_servers={}' mcp list
  # 2. spawn (no credential exists in CODEX_HOME)
  git init -q "$P/repo" && git -C "$P/repo" commit -q --allow-empty -m init
  (cd "$P/repo" && codex exec 'say ok'); cat "$P/marker"; rm -f "$P/marker"
  (cd "$P/repo" && codex exec -c 'mcp_servers={}' 'say ok'); cat "$P/marker"; rm -f "$P/marker"
  # 3. one chosen server by override
  S="$P/fake-mcp.sh"
  codex -c "mcp_servers={fake_allowed={command='$S',args=['allowed']}}" mcp list
  # 4. a worktree's .codex/config.toml when the main repository is trusted
  cat >> "$CODEX_HOME/config.toml" <<EOF
  [projects."$P/repo"]
  trust_level = "trusted"
  EOF
  git -C "$P/repo" worktree add -q "$P/wt" -b probe && mkdir "$P/wt/.codex"
  cat > "$P/wt/.codex/config.toml" <<EOF
  [mcp_servers.fake_worktree]
  command = "$P/fake-mcp.sh"
  args = ["worktree"]
  env = { MARK = "$P/marker" }
  EOF
  (cd "$P/wt" && codex mcp list)
  (cd "$P/wt" && codex -c 'mcp_servers={}' mcp list)
  (cd "$P/wt" && codex exec -c 'mcp_servers={}' 'say ok'); cat "$P/marker"
  ```

## 11. Docs page

Page: docs/security.md

Reader: An operator who resumes a paused run, or reads a phase's security.json, and needs to know which mode, priority and MCP confinement actually applied.

Example: $ phax resume garden-sync --dry-run
Run "example.garden-sync" (state: rate_limited) — would resume from phase 3: phase-03
configuration: the run's snapshot of 2026-12-07T09:12:00.000Z
security: secure (recorded at start, from --security)
provider priority: claude-code → codex-cli (recorded at start, from --provider-priority)

## 12. Decision log

- 2026-12-07 q-drift decided flag-overrides — operator (Rémy Loubradou)
- 2026-12-07 q-legacy decided lift-marked — operator (Rémy Loubradou)
- 2026-12-07 q-codex-allowlist decided all-off-marked — operator (Rémy Loubradou)
- 2026-12-07 q-local-only decided none-marked — operator (Rémy Loubradou)
- 2026-12-08 q-legacy decided refuse-legacy — operator (Rémy Loubradou) — revised 6 sections
- 2026-12-08 q-codex-user-settings decided documented-loss — operator (Rémy Loubradou)
