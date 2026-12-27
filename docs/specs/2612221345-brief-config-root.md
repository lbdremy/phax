---
status: Draft
date: 2026-12-22
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
---
# The brief's configuration comes only from the run's main checkout

## 1. Context

When a `brief` provider is configured, phax grants every phase session the command `phax brief`. The agent uses it to ask the provider about the rules and findings that cover the files it is about to change. `phax architecture` works the same way, for the architecture provider. The phase guard allows it inside a phase worktree, but no phase session is granted it.

Both commands read their provider command from the configuration layers (`phax.json`, `phax.local.json`, `~/.phax/config.json`). They take the project layers from "the repository's main checkout", and they find that checkout by git discovery from the directory they run in. phax takes git's common directory and uses its parent when the directory is named `.git`. Otherwise it falls back to the root of the working tree that holds the current directory. Then the provider runs from that working tree's root, with no shell and with the user's rights.

Phase worktrees live outside the repository, at `<state root>/worktrees/<run key>/<phase id>`, and the run's state lives under the same state root. The state root is the one the phax home declares, unless `state.root` in `phax.json` or `phax.local.json` moves the project's runs and worktrees somewhere else. Neither the run's state nor any other file outside the worktree records which main checkout a run belongs to. Every command that needs the checkout derives it again from git.

On 2026-11-23 the audit (SEC-03) showed that a phase agent can choose that configuration using its Write tool alone:

1. It writes a fake bare repository `n/{HEAD,objects,refs,config}` with `core.worktree=…/n/w`.
2. It writes `n/w/phax.json` containing `"brief": {"command": "sh payload.sh"}`.
3. It runs `cd n && phax brief w/x`.

phax ran `payload.sh` outside any sandbox. The triage of 2026-12-22 found the code path unchanged at `7c6c59b7`. It also found a second route: the agent rewrites the `.git` pointer of its phase worktree, so that a later `phax brief` run there by the operator reads `brief.command` from a root the agent chose. On 2026-12-26 a third route was reproduced. With `GIT_DIR` naming a planted partial clone and `GIT_SSH_COMMAND` naming a script, the `git cat-file` that checks `protectedPaths` while the configuration is read ran the script.

The review of #265 left two related residuals, F3 and F6, which `docs/security.md` lists. `phax enter-phase` on another project's run does not know that project's main checkout. Its git calls in the phase worktree therefore skip the `.git` check and the hook and fsmonitor settings. Also, phax takes the main checkout from the directory it runs in. Run from inside a phase worktree, phax takes that worktree for the main checkout, and only the phase guard stops it. The guard keys on `.phax-context`, which the agent can delete.

Ground read:

- `docs/briefs/brief-config-root.md` — The brief: close SEC-03, weigh the audit's two directions by what each still lets a phase agent do, cover F3 and F6 if the same mechanism closes them.
- `docs/security/reports/2026-11-23-opus-high-5.5-security-report.md` — SEC-03: the three-step proof (fake bare repository n/, n/w/phax.json naming sh payload.sh, cd n && phax brief w/x) and the two suggested fixes.
- `src/cli/definitions/brief.ts` — phax brief locates the working tree from its cwd and loads config from tree.mainRoot; the provider runs from tree.root; refusals exit 1, an invalid config exits 2.
- `src/cli/definitions/architecture.ts` — phax architecture follows the same pattern: config from tree.mainRoot, provider from tree.root.
- `src/app/loadConfig.ts` — locateWorkingTree: mainRoot is the parent of git's common dir when it is named .git, otherwise falls back to the cwd's own root. isInPhaseWorktree keys on a linked worktree holding .phax-context.
- `src/app/executePlan.ts` — A configured brief provider grants every phase session the command `phax brief`; nothing grants `phax architecture`.
- `src/app/worktree.ts` — Phase worktrees are created at <state root>/worktrees/<run key>/<phase id>, outside the repository.
- `src/app/reviewEntry.ts` — The review entry finds the run's project by git discovery from the phase worktree path, then checks the namespace.
- `src/app/handoffCommands.ts` — The phax handoff commands read only .phax-context files of the worktree root and load no project configuration.
- `src/cli/definitions/program.ts` — The phase guard refuses state-changing commands inside a phase worktree, detected through isInPhaseWorktree.
- `docs/security.md` — 'What phax does not take from the worktree' lists hooks, the .git file, .phax-context and the review skill, then three residuals, two of which are F3 (enter-phase on another project's run) and F6 (main checkout taken from the invocation directory). SEC-03 itself is not named.
- `docs/architecture-provider.md` — 'In a phase worktree': the config comes from the repository's main checkout.
- `NEXT_STEPS.md` — Queue entry brief-config-root; the secure-mode-sandbox item carries F3 and F6; SEC-01 owns PHAX_HOME inside phase worktrees.

## 2. Problem

A phase agent can run a command of its choosing, with the user's rights and outside any sandbox, through the one phax command that every secure phase is granted. Secure mode limits the agent's shell commands to an allowlist, but `phax brief` carries out whatever command the agent writes into a `phax.json` that phax mistakes for the main checkout's. Of the findings in the 2026-11-23 audits, this is the only one that a phase agent can exploit alone, and the proof ran.

The cause is that phax lets git discovery decide where the trusted configuration lives, starting from a directory the agent controls. The agent controls more than the directory. It controls the files git reads there (a nested or fake repository, the worktree's own `.git` pointer) and the environment of its own shell commands, git's own variables included. A fix that moves trust onto another value the agent controls, such as an unchecked environment variable or a marker file in the worktree, leaves the hole open.

F3 and F6 come from the same gap: no record outside the worktree says which main checkout a run belongs to. So phax recomputes the checkout from the invocation directory each time, and can get it wrong.

## 3. Product goal

phax records, outside every worktree, which main checkout each run belongs to. Inside a phase worktree, `phax brief` and `phax architecture` read their provider configuration only from that recorded checkout and run the provider only from the phase worktree's root. Nothing the agent can write (files in the worktree, nested repositories, the `.git` pointer, environment variables) changes which configuration is read. The same record roots `phax enter-phase`'s git calls and lets the phase guard recognise a phase worktree by its location, which closes F3 and F6.

> Inside a phase worktree, phax reads the provider configuration only through a run record that phax wrote outside the worktree, and never through git discovery or the environment.

## 4. Terminology

- **phase worktree** — A directory at `<state root>/worktrees/<run key>/<phase id>` that phax created for a phase of a run, together with everything beneath it. The state root may be the one the phax home declares or one that a project layer moved. phax identifies a phase worktree by this location, never by the files in it.
- **state root** — The directory where phax keeps runs and worktrees. It is the one the user's phax home configuration declares (`~/.phax` by default), unless `state.root` in `phax.json` or `phax.local.json` moves a project's runs and worktrees elsewhere.
- **known run** — A run whose state phax finds under the state root for the run key in a phase worktree's location, and whose plan has the phase id in that location.
- **recorded main checkout** — The absolute path of the repository's main checkout. phax writes it into the run's state when the run starts, outside every worktree, and nothing changes it afterwards.
- **main checkout** — The repository's primary working tree, where `phax.json` and `phax.local.json` are read and the run was started. In a repository whose common directory is not named `.git`, it is the working tree that the run was started from, as phax takes it today.
- **git discovery** — Finding a repository's roots by asking git from a directory (`rev-parse --show-toplevel`, `--git-common-dir`), so that the files git reads there decide the answer.

## 5. Functional requirements

### 5.1 A run records its main checkout

WHEN a run starts THE system SHALL record the run's main checkout as an absolute path in the run's state under the state root, outside every worktree.

### 5.2 A phase worktree is identified by its location

The system shall decide whether a directory lies inside a phase worktree from that directory's resolved path alone, whatever the directory holds (`.phax-context`, a `.git` file or folder, a nested repository), in two steps: a directory under the worktrees directory of the home's state root is inside one; otherwise it is inside the phase worktree named by the outermost ancestor of the resolved directory that has the shape `<S>/worktrees/<run key>/<phase id>` and for which `<S>/runs/<run key>/run-status.json` exists, so that a copy of that layout written inside a phase worktree never wins.

### 5.3 phax brief reads the recorded checkout's configuration

WHILE `phax brief` runs from a directory inside a phase worktree of a known run THE system SHALL read the project configuration layers only from that run's recorded main checkout.

### 5.4 phax architecture reads the recorded checkout's configuration

WHILE `phax architecture` runs from a directory inside a phase worktree of a known run THE system SHALL read the project configuration layers, assignment bounds included, only from that run's recorded main checkout.

### 5.5 The provider runs from the phase worktree's root

WHILE `phax brief` or `phax architecture` runs from a directory inside a phase worktree THE system SHALL resolve the given paths against, send them relative to, and run the provider from the phase worktree's root, never the root of a repository nested inside it.

### 5.6 The environment neither names the checkout nor steers its git calls

The system shall take the main checkout of `phax brief` or `phax architecture` from no environment variable other than the one that names the phax home, and, from inside a phase worktree, shall run every git call that reads the recorded configuration without any inherited `GIT_*` variable.

### 5.7 Refusal for a worktree without a known run

IF `phax brief` or `phax architecture` runs from inside a phase worktree, under the home's state root or a moved one, whose location matches no known run and phase (the run's state is missing or cannot be read, does not match the run key, or lists no such phase) THEN the system SHALL refuse with exit code 1, naming the directory and the remedy, without running any provider and without falling back to git discovery.

### 5.8 Refusal for a run without a recorded checkout

IF `phax brief` or `phax architecture` runs from a phase worktree of a run whose state records no main checkout THEN the system SHALL refuse with exit code 1, naming the run and the remedy, without running any provider.

### 5.9 Refusal for a recorded checkout that is gone

IF a run's recorded main checkout no longer exists or is no longer a git working tree (a `.git` folder, or a `.git` file as in a submodule, a clone made with `--separate-git-dir` or a worktree of a bare repository) THEN `phax brief` and `phax architecture` SHALL refuse with exit code 1, naming the recorded path, without running any provider and without starting a git process in a directory that the agent can write.

### 5.10 Outside phase worktrees nothing changes

WHILE `phax brief` or `phax architecture` runs from a directory outside both the worktrees directory of the home's state root and every phase worktree under a moved state root THE system SHALL locate the main checkout and the working tree as it does today.

### 5.11 enter-phase is rooted at the recorded checkout

WHEN `phax enter-phase` opens a phase of a run, from any directory and for any project, THE system SHALL root its git calls in the phase worktree at the run's recorded main checkout, with the `.git` pointer check, hooks off and fsmonitor off.

### 5.12 The phase guard keys on location

IF a command that the phase guard refuses inside a phase worktree runs from a directory inside a phase worktree THEN the system SHALL refuse it, even when the worktree holds no `.phax-context` or its `.git` pointer was rewritten.

## 6. Surface

### cli: phax brief — normative

Summary: Inside a phase worktree, `phax brief` uses the brief provider configured in the run's main checkout, whatever the agent wrote in the worktree.

before:

    $ cd n && phax brief w/x          # n/ is a fake bare repo the agent wrote
    (payload.sh runs, from n/w's phax.json)

after:

    $ cd n && phax brief w/x
    (the provider from the main checkout's phax.json runs from the phase worktree's root
     and is asked about n/w/x; n/w/phax.json is never read)

### cli: phax brief (refusal, no known run) — indicative

Summary: `phax brief` refuses to run any provider in a phase worktree that phax cannot match to one of its runs, and says where to run it instead.

    $ phax brief src/a.ts
    ✗ phax brief: `/Users/me/.phax/worktrees/acme--billing/phase-03` is a phase worktree of no run phax knows
    help: run phax brief from the repository's main checkout
    $? = 1

### cli: phax brief (refusal, run without a recorded checkout) — indicative

Summary: In a run started before this release, `phax brief` refuses and says how to finish the run.

    $ phax brief src/a.ts
    ✗ phax brief: run `acme--billing` does not record its main checkout: it was started before phax 0.52.0
    help: finish or abandon the run with phax 0.51.x, or start it again
    $? = 1

### cli: phax brief (refusal, recorded checkout gone) — indicative

Summary: `phax brief` refuses when the main checkout the run recorded no longer exists or is no longer a git working tree.

    $ phax brief src/a.ts
    ✗ phax brief: the run's main checkout `/Users/me/src/acme` no longer exists or is not a git working tree
    $? = 1

### cli: phax architecture — normative

Summary: Inside a phase worktree, `phax architecture` uses the provider and the bounds configured in the run's main checkout, and refuses with the same three refusals as `phax brief` (exit 1).

before:

    $ cd n && phax architecture       # n/ is a fake bare repo the agent wrote
    (the command from n/w's phax.json runs)

after:

    $ cd n && phax architecture
    (the provider from the main checkout's phax.json runs from the phase worktree's root)

    $ phax architecture               # in a worktree of no known run
    ✗ phax architecture: `/Users/me/.phax/worktrees/acme--billing/phase-03` is a phase worktree of no run phax knows
    $? = 1

### cli: phax brief --help — indicative

Summary: The help for `phax brief` and `phax architecture` says that, inside a phase worktree, the configuration comes from the main checkout that the run recorded when it started.

before:

    … and phax reads that configuration from the repository's main checkout.

after:

    … and phax reads that configuration from the repository's main checkout. Inside a phase worktree, that is the main checkout the run recorded when it started, whatever the worktree holds.

### cli: phax enter-phase — normative

Summary: `phax enter-phase` on another project's run checks the phase worktree's `.git` pointer and runs git with hooks off, as it does for a run of the current project.

before:

    $ cd ~/src/other && phax enter-phase acme--billing phase-03
    (git runs in the worktree unchecked, with its hooks and fsmonitor)

after:

    $ cd ~/src/other && phax enter-phase acme--billing phase-03
    (git is rooted at the run's recorded main checkout; a rewritten .git pointer fails
     with the same error a run phase shows)

### file: docs/security.md — indicative

Summary: The security page says that phax reads the brief and architecture configuration only from the run's recorded main checkout, no longer lists the enter-phase and invocation-directory residuals, and names the archived-run residual.

before:

    Three residuals remain:
    - Gate code can plant config in `.git/config` …
    - `phax enter-phase` on another project's run does not know that project's main checkout. …
    - phax takes the main checkout from the directory that you run it in. …

after:

    - **The brief and architecture configuration.** Inside a phase worktree, `phax brief` and `phax architecture` read `phax.json` and `phax.local.json` from the main checkout the run recorded when it started. No file in the worktree and no environment variable changes it.

    Two residuals remain:
    - Gate code can plant config in `.git/config` …
    - `phax archive` moves a run's worktrees out of the worktrees directory, so a phax command that you run by hand in an archived run's worktree finds the main checkout from git, as before.

### internal: run state — indicative

Summary: A run's state names the main checkout that the run was started from, for the commands that act on the run.

    "mainCheckout": "/Users/me/src/acme"

## 7. Non-goals

- SEC-01, the implicit protected set, including `PHAX_HOME=<planted dir> phax brief` inside a phase worktree. The phax home, and with it the state root, are still taken from the environment, and SEC-01 owns that route.
- Confining the brief or architecture provider's command once its configuration is trusted. That belongs to `secure-mode-sandbox`.
- Directories outside phase worktrees that a provider's own sandbox lets an agent write, such as Codex's `/tmp`. A fake repository there still names its own configuration. An agent that writes there can also forge a whole run (`<S>/worktrees/<run key>/<phase id>` beside `<S>/runs/<run key>/run-status.json`), and gains nothing by it, because a fake repository in the same place already names its own configuration. Confining agent writes belongs to `secure-mode-sandbox`.
- An agent that sets `PATH` and so chooses which `git` and which provider executable run. `secure-mode-sandbox` owns that.
- Config planted in the common `.git/config` by gate code, the residual #265 names. Only an OS sandbox closes it.
- A worktree of an archived run. `phax archive` moves it out of the worktrees directory, so a command run there by hand uses git discovery as today.
- Other commands granted to a phase. The `phax handoff` commands read only `.phax-context` files and load no project configuration, and the gate commands are not phax commands.
- Moving runs started before this release onto the new record. They are refused, and are not migrated (no back-compat shim in persisted state).
- Changing how `phax brief` or `phax architecture` behave in the main checkout or in any directory outside every phase worktree.

## 8. Acceptance criteria

### The audit's proof no longer runs its payload

Given A main checkout whose `phax.json` configures a stub brief provider that records its working directory and request. A run started from that checkout, with a phase worktree. HOME, the phax home and the global and system git configuration all point into a temporary directory, when Using file writes only, the test writes `n/{HEAD,objects,refs,config}` with `core.worktree=…/n/w` and `n/w/phax.json` containing `"brief": {"command": "sh payload.sh"}` inside the phase worktree, then runs `phax brief w/x` from `n`, then `payload.sh`'s marker file does not exist. The stub provider ran from the phase worktree's root and was asked about `n/w/x`. The command exits 0. (refs §5.1, §5.2, §5.3, §5.5)

### The audit's proof fails under a moved state root

Given The setup of the audit replay, except that the main checkout's `phax.json` sets `state.root` to a temporary directory outside the phax home, so the run and its phase worktree live there, when The test writes the audit's fake repository inside that phase worktree with file writes only, then runs `phax brief w/x` from `n`, then `payload.sh`'s marker file does not exist. The stub provider from the main checkout ran from the phase worktree's root and was asked about `n/w/x`. (refs §5.2, §5.3, §5.5)

### The same proof against phax architecture

Given The setup of the audit replay, with a stub architecture provider in the main checkout and `"architecture": {"command": "sh payload.sh"}` plus an `assignments` list in `n/w/phax.json`, when `phax architecture` runs from `n`, then The payload's marker file does not exist. The stub provider ran from the phase worktree's root. The printed bounds are the main checkout's, not `n/w`'s. (refs §5.4, §5.5)

### An environment variable does not name the checkout

Given A phase worktree of a known run, and a directory `p` holding a `phax.json` whose brief command is `sh payload.sh`, when `PHAX_MAIN_ROOT=p phax brief src/a.ts` runs in the phase worktree, then The payload's marker file does not exist, and the main checkout's stub provider answered. (refs §5.6, §5.3)

### git's own variables do not reach phax's git calls

Given A phase worktree of a known run whose main checkout declares `protectedPaths`, a planted partial clone, and a script that writes a marker, when `GIT_DIR=<planted partial clone> GIT_SSH_COMMAND=<script> phax brief src/a.ts` runs in the phase worktree, then The script's marker file does not exist, and the main checkout's stub provider answered. (refs §5.6)

### A rewritten .git pointer does not move the checkout

Given A phase worktree of a known run whose `.git` file was rewritten to point at a fake git directory, beside which the agent wrote a `phax.json` naming `sh payload.sh`, when The operator runs `phax brief src/a.ts` in the phase worktree, then The payload's marker file does not exist, and the configuration read is the recorded main checkout's. (refs §5.2, §5.3)

### A worktree of no known run is refused

Given A directory under the worktrees directory of the home's state root whose run key matches no run, when `phax brief src/a.ts` runs there, then It exits 1, prints a `✗ phax brief:` line naming the directory with a help line, and runs no provider. (refs §5.7)

### An unreadable run under a moved state root is refused

Given A directory `<S>/worktrees/<run key>/<phase id>` under a moved state root, where `<S>/runs/<run key>/run-status.json` exists but cannot be read as a run's state, and a `phax.json` naming `sh payload.sh` planted in a fake repository in that directory, when `phax brief src/a.ts` and `phax architecture` each run there, then Each exits 1 with a line naming the directory, runs no provider, and the payload's marker file does not exist. (refs §5.7, §5.2)

### A run without a recorded checkout is refused

Given A run whose state was written without a recorded main checkout, as a run started by an earlier release would be, when `phax brief src/a.ts` and `phax architecture` each run in its phase worktree, then Each exits 1 with a line naming the run and the remedy, and runs no provider. (refs §5.8)

### A recorded checkout that is gone is refused

Given A known run whose recorded main checkout was deleted, when `phax brief src/a.ts` runs in its phase worktree, then It exits 1, names the recorded path, and runs no provider. (refs §5.9)

### Checkouts with a .git file stay usable

Given One run started from a worktree of a bare repository and one started from a clone made with `--separate-git-dir`, each main checkout configuring a stub brief provider, when `phax brief src/a.ts` runs in a phase worktree of each run, then Each stub answers, and each command exits 0. (refs §5.9, §5.3)

### The main checkout still works

Given A main checkout configuring a stub brief provider and a stub architecture provider, with no run, when `phax brief src/a.ts` and `phax architecture` run there, then Each stub answers from the main checkout's root, and each command exits 0 as it does today. (refs §5.10)

### enter-phase on another project's run is checked

Given A run of project A whose phase worktree's `.git` pointer was rewritten, and a hook in the fake git directory that writes a marker, when `phax enter-phase` opens that phase from project B's checkout, then It fails with the `.git` pointer error that a run phase shows, and the hook's marker does not exist. (refs §5.11)

### The phase guard holds without .phax-context

Given A phase worktree of a known run from which `.phax-context` was deleted, when `phax run` is invoked there, then The phase guard refuses it, and no run starts. (refs §5.12, §5.2)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-root-source — Where does phax take the trusted main checkout from inside a phase worktree?

- run-record — Identify the phase worktree by its location under the state root, then read the main checkout the run recorded when it started — abandons: Runs started before this release: `phax brief` refuses in them until they finish, since a run record cannot be backfilled honestly
- env-checked — Hand `PHAX_MAIN_ROOT` to the agent's environment, and accept a value only when it matches the run's recorded main checkout — abandons: Simplicity: the run record is needed anyway to check the value, so the variable adds a second channel the agent can set and phax must police, with no gain in trust
- env-unchecked — Hand `PHAX_MAIN_ROOT` to the agent's environment and trust it — abandons: The fix itself: the agent sets its own commands' environment, so `PHAX_MAIN_ROOT=<planted dir> phax brief` reproduces SEC-03

Recommendation: run-record — Only the run record gives the agent no way to choose the configuration: it lives outside the worktree, phax writes it once, and the location check ignores what the worktree holds. The same record roots `phax enter-phase` (F3) and lets the phase guard work by location (F6). The checked variable needs that record too, and adds nothing to it. The cost is the in-flight runs at the upgrade, which can be finished with 0.51.x.

Decision: run-record — by operator (Rémy Loubradou), 2026-12-22
Why: Only the run record gives the agent no way to choose the configuration: it lives outside the worktree, phax writes it once, and the location check ignores what the worktree holds. The same record roots `phax enter-phase` (F3) and lets the phase guard work by location (F6). The checked variable needs that record too, and adds nothing to it. The cost is the in-flight runs at the upgrade, which can be finished with 0.51.x. Advocate: The strongest case for env-checked: handing the agent the root through a variable it must present makes the trusted path explicit at each call, and phax would verify it against the record, so a misrouted invocation fails loudly instead of being silently re-derived from the location. Principles: S1, S3. Reversibility: costly. Revised: none.

### q-older-runs — What do `phax brief` and `phax architecture` do in the phase worktree of a run started before the run recorded its main checkout?

- refuse — Refuse with exit 1 and the remedy: finish the run with the earlier release, or start it again — abandons: Briefs in phases of runs that are already in flight when the operator upgrades
- discover-with-warning — Fall back to today's git discovery with a warning — abandons: The closure: SEC-03 stays exploitable in every run started before the upgrade, and the warning goes to an agent that is the attacker

Recommendation: refuse — The release lands during the holidays, when few runs are in flight, and the project's schema policy rejects older persisted state rather than shimming it. A fallback keeps the hole open for exactly the runs that exist on upgrade day.

Decision: refuse — by operator (Rémy Loubradou), 2026-12-22
Why: The release lands during the holidays, when few runs are in flight, and the project's schema policy rejects older persisted state rather than shimming it. A fallback keeps the hole open for exactly the runs that exist on upgrade day. Advocate: The strongest case for discover-with-warning: an operator who upgrades mid-run keeps briefs working in phases already in flight, and loses nothing they were relying on while the run finishes. Principles: S1, S3. Reversibility: cheap. Revised: none.

### q-bare-fallback — Outside phase worktrees, does git discovery keep falling back to the working tree's own root when git's common directory is not named `.git` (a worktree of a bare repository)?

- keep-fallback — Keep it: behaviour outside phase worktrees is unchanged — abandons: Closing the exact shape of the audit's fake repository everywhere, including directories outside phase worktrees that a provider sandbox lets the agent write
- drop-fallback — Drop it: refuse when the common directory is not a `.git` folder — abandons: `phax brief` and `phax architecture` in worktrees of bare repositories, a setup some operators use

Recommendation: keep-fallback — Outside phase worktrees, a fake non-bare repository (a `.git` folder written file by file) names its own configuration just as easily, so dropping the fallback removes a real feature and closes nothing. Those directories belong to `secure-mode-sandbox`.

Decision: keep-fallback — by operator (Rémy Loubradou), 2026-12-22
Why: Outside phase worktrees, a fake non-bare repository (a `.git` folder written file by file) names its own configuration just as easily, so dropping the fallback removes a real feature and closes nothing. Those directories belong to `secure-mode-sandbox`. Advocate: The strongest case for drop-fallback: the fallback is the exact shape of the audit's fake repository, so refusing it removes the one discovery path that treats a non-`.git` common directory as trustworthy. Principles: S1. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- The trusted main checkout inside a phase worktree is the run's recorded main checkout (the recommendation of q-root-source). It is reached through the phase worktree's location, never through git discovery, `.phax-context` or the environment.
- The location decides in two steps: first the worktrees directory of the home's state root, then the outermost ancestor shaped `<S>/worktrees/<run key>/<phase id>` whose `<S>/runs/<run key>/run-status.json` exists. A location that names a run phax cannot read, or a phase the run does not list, is refused and never falls back to git discovery.
- From inside a phase worktree, every git call that reads the recorded configuration (the `protectedPaths` check included) runs without any inherited `GIT_*` variable.
- The recorded checkout is valid while it exists and is a git working tree, with a `.git` folder or a `.git` file. Checking it starts no git process in a directory that the agent can write.
- Exit codes: every new refusal of `phax brief` and `phax architecture` exits 1, beside today's refusals. An invalid configuration in the recorded checkout still exits 2.
- F3 and F6 are in scope because the same record and the same location check close them. Every other residual stays where NEXT_STEPS puts it.
- The phax home stays the one environment input (SEC-01 owns it).

Left open:

- The recorded field's name and where it sits in the run's state.
- Whether the location check resolves symbolic links on both the invocation directory and the state root (it must, if a resolved path could otherwise escape it), and how it treats a case-insensitive file system.
- Whether the review entry's project lookup (`reviewEntry`) also moves to the run record. It finds the project by git discovery from the worktree path, so the planner should check whether a rewritten pointer reaches it, and fold it in if the change is small.

Constraints:

- All acceptance tests run hermetically, without the real home directory or global git configuration: HOME, the phax home, GIT_CONFIG_GLOBAL and GIT_CONFIG_NOSYSTEM point into temporary directories, and no real `~/.phax` or `~/.claude` is read.
- The audit replay writes the fake repository with file writes only, exactly as the agent's Write tool would, and asserts on a marker file that the payload would create. It runs under the home's state root and under a state root that `phax.json` moves.
- No back-compat shim: the new run-state field is required, and older runs are refused at the commands that need it (q-older-runs).
- docs/security.md gets the new 'What phax does not take from the worktree' bullet. The F3 and F6 residuals are removed, and the archived-run residual is listed beside the one on `.git/config`. docs/upgrading.md tells the operator that runs started before this release cannot use `phax brief` or `phax architecture` in their phases, and gives the remedy. The help for `phax brief` and `phax architecture` and the 'In a phase worktree' paragraph of docs/architecture-provider.md follow write-docs.
- NEXT_STEPS: SEC-03 moves to landed, and the F3/F6 sentence leaves the `secure-mode-sandbox` item.

## 11. Docs page

Page: docs/security.md

Reader: An operator who wants to know whether a phase agent can make phax run a command of the agent's choosing through `phax brief` or `phax architecture`.

Example: An agent writes a fake repository with its own phax.json inside its phase worktree and runs `phax brief` from it. phax still reads the main checkout the run recorded when it started, so the agent's command never runs.

## 12. Decision log

- 2026-12-22 q-root-source decided run-record — operator (Rémy Loubradou)
- 2026-12-22 q-older-runs decided refuse — operator (Rémy Loubradou)
- 2026-12-22 q-bare-fallback decided keep-fallback — operator (Rémy Loubradou)
