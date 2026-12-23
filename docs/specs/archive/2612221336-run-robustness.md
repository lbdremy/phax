---
status: Completed
date: 2026-12-22
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-22
  baseline: d482ea9
---
# Run robustness: stop where it should, say why

## 1. Context

A phax run drives a phase agent through a turn in its own worktree, runs the gate, commits, runs a handoff turn and cleans the worktree up before the next phase. Six of the seven follow-ups listed in NEXT_STEPS §"Small follow-ups" still hold against the code on main (0.52.0 open):

1. No changes. When the worktree is clean after the turn, phax dispatches PhaseHadNoChanges whatever the plan listed: the run becomes interrupted, the phase skipped, `phax run` exits 9 ("Phase produced no changes (resumable)"), and the next steps print `phax resume <run> --yes` to "Continue with the next phase". The resume then bypasses the phase ("Skipping phase-02 (produced no changes)."). `phax reset-phase` rejects a skipped phase ("cannot reset phase while it is skipped"), because an interrupted run is reset only at gates_exhausted.
2. Commands. The lint's commands check compares only the plan's `## Required commands` list with `security.agentCommands` and the gate profile's commands. A command a phase's Detailed instructions name in backticks is never compared.
3. Protected paths. The lint's files check verifies that edited files exist and created ones do not. It never compares a planned path with `protectedPaths` or the loaded phax.json, so the conflict shows at the gate, after the turn.
4. Approve. `phax artifact approve` on a plan checks the artifact, its sidecar, its source spec's approval record and the document formats. It never runs the lint, so a plan with a slug different from its spec's, or a malformed test line, is approved, and `phax run` and `phax plans status` refuse it later.
5. Phax's ignore line. Already fixed. phax now writes `/.phax-context` to the repository's `info/exclude`, and no tracked file changes, so the agent has nothing of phax's to commit. This spec drops it.
6. Dirty worktree at cleanup. Cleanup refuses a dirty worktree with "the worktree has uncommitted changes, so cleanup cannot run", the worktree path and "help: commit or stash the changes in the worktree". It does not name the dirty paths, and its help points at a commit that would land ungated work on the run branch.
7. `sed -i -E`. The phase prompt's Execution rules say nothing about how to edit files. On macOS, BSD `sed` reads `-E` after `-i` as a backup suffix and writes `<file>-E`.

Ground read:

- `NEXT_STEPS.md` — §"Small follow-ups": the seven items this spec turns into requirements (blocked phase skipped, commands named only in instructions, protected planned edit, approve vs lint, phax's .gitignore line, dirty worktree at cleanup, sed -i -E backups).
- `src/app/commit.ts` — failNoChanges: a clean worktree after the turn dispatches PhaseHadNoChanges whatever the phase planned, on both the plain commit and the commit-sequence path.
- `src/domain/reducer.ts` — PhaseHadNoChanges moves the run to interrupted and the phase to skipped; PhaseResetRequested accepts a failed run, and an interrupted run only at gates_exhausted, so a skipped phase is rejected ("cannot reset phase while it is skipped").
- `src/domain/resetPhaseRefusal.ts` — The reset-phase refusals: not at stop, blocked by passing phase, blocked by a later committed phase, not resettable.
- `src/app/resume.ts` — A failed run is refused with help naming `phax reset-phase`; skipped phases before the next one are bypassed and announced.
- `src/domain/whatsNext.ts` — phase_no_changes suggests `phax resume <run> --yes` to continue with the next phase.
- `src/cli/commands/runLayers.ts` — Exit 9 is "Phase produced no changes (resumable)"; exit 12 is an artifact lifecycle refusal.
- `src/app/lintPlan.ts` — The lint's checks: structure (with slug lineage), interactive, acceptance (one error depends on a configured acceptance provider), tests, files (probes the working tree), gate-profile and commands (read phax.json), models and bounds (read the phax home), advisory (spawns the plan auditor).
- `src/domain/plan/lint.ts` — commandFindings reads only the Required commands list; filePlanFindings checks existence and create/edit collisions, never protectedPaths.
- `src/schemas/planLint.ts` — The plan-lint document: severity error|warning, check among structure, files, commands, gate-profile, models, interactive, acceptance, tests, advisory.
- `src/domain/security/agentCommands.ts` — checkRequiredCommands: a command is covered by an exact match or a broad token prefix from security.agentCommands or the gate profile's commands.
- `src/cli/definitions/artifactTransitions.ts` — `phax artifact approve` help: its refusals (sidecar, source spec unrecorded, document format) say nothing about lint.
- `src/app/worktree.ts` — preparePhaxContext writes `/.phax-context` into the repository's info/exclude, so no tracked file changes: fix 5 is already done.
- `src/app/cleanup.ts` — A dirty worktree at cleanup fails with "the worktree has uncommitted changes, so cleanup cannot run" and help "commit or stash the changes in the worktree", naming no path.
- `src/app/resumeInstructions.ts` — The cleanup-failed resume instructions say the commit is safe and only the cleanup needs re-running.
- `src/app/promptGeneration.ts` — The phase prompt's Execution rules: no line about how to edit files.
- `docs/briefs/protected-path-exceptions.md` — Item 4 asks for the same protected-path lint finding: phase, path and glob, the loaded phax.json included, a warning; the lint grants nothing.
- `docs/upgrading.md` — Release-by-release entries; 0.51.0 is the latest, 0.52.0 is open.

## 2. Problem

The operator plans unattended runs from 2026-12-23 to 2027-01-04. Each of these gaps cost a past run a restart, a manual recovery or a false deviation:

- A phase that was meant to change files but could not (its agent stopped on an ungranted `git rm`) is treated like a phase that had nothing to do. The next steps suggest skipping it, `phax resume --yes` does skip it, and `phax reset-phase` cannot bring it back. The run is lost to archive, prune and restart.
- The lint passes a plan whose instructions tell the agent to run commands it will not be granted, and a plan that edits a protected file. Both fail only after an agent turn has been spent.
- `phax artifact approve` approves a plan that `phax plans lint` refuses, so the error shows at `phax run`, after the operator thinks the plan is ready.
- A stray change made after the phase commit stops cleanup with a message that hides which paths are dirty and suggests a commit that would put ungated work on the branch.
- Agents on macOS commit `-E` backup files, and the agent's attempt to clean them up after the commit is what left the worktree dirty.

## 3. Product goal

A run stops only where an operator's decision is needed. When it stops, the stop says what happened and what to type next. A mistake phax can see in the plan is reported by `phax plans lint` and refused by `phax artifact approve` before any agent turn is spent. Concretely: a phase that planned file changes and made none fails and can be reset. The lint warns about instruction commands nobody grants and about planned edits of protected paths. Approval refuses what the lint reports as an error in the plan itself. A dirty worktree at cleanup is named path by path with a recovery. Phase agents are told not to edit files in place with `sed -i`.

> phax never moves past a phase it could not judge, and never lets an agent spend a turn on a plan mistake phax could have read.

## 4. Terminology

- **planned file change** — A path listed under a phase's "Planned files to create" or "Planned files to edit". Paths listed under optional files to edit are not planned file changes.
- **no-change phase** — A phase whose worktree is clean after its turn, with no phase commit made since the phase base.
- **skipped phase** — A phase in the `skipped` state: today, a no-change phase that `phax resume --yes` bypassed.
- **command span** — An inline code span in a phase's Detailed instructions that has at least two whitespace-separated words, and whose first word is a bare program name: lowercase letters, digits, `-`, `_` and `.`, with no `/`, `:`, `(`, `=` or `$`. Examples: `git rm -r`, `git mv`, `pnpm exec tsx scripts/x.ts`. Not command spans: `src/a.ts`, `phax.json`, `Effect.gen(function* () {})`.
- **allowed command** — A command covered, by the run preflight's coverage rule (an exact match, or a broad entry that is a token prefix), by an entry of the plan's Required commands, of `security.agentCommands`, or of the declared gate profile's commands.
- **plan-intrinsic lint error** — An error that `phax plans lint` reports from the plan and its source spec alone. These are errors of the `structure` check (slug lineage included), the `tests` check, the `interactive` check, and the `acceptance` check, except the error that no acceptance provider is configured. Errors of the `files`, `commands`, `gate-profile` and `models` checks, and that acceptance-provider error, read the working tree, phax.json or the phax home, so they are not plan-intrinsic.
- **dirty path** — A path at which the phase worktree differs from its HEAD (modified, deleted, staged, or untracked and not ignored) when cleanup checks it.

## 5. Functional requirements

### 5.1 A no-change phase with planned file changes fails

IF a no-change phase has at least one planned file change THEN the system SHALL fail the phase and the run, without marking the phase skipped and without pausing the run as resumable.

### 5.2 The failure names the planned files and the recovery

WHEN a run fails because a no-change phase had planned file changes THE system SHALL print that the phase planned file changes and made none, list the planned file changes, and name `phax reset-phase <run> <phase> --yes` followed by `phax resume <run> --yes` as the recovery, in the command's output and in the run's resume instructions.

### 5.3 A no-change phase without planned file changes still pauses

WHILE a no-change phase has no planned file change THE system SHALL keep today's behavior: the run pauses with exit 9 and `phax resume <run> --yes` bypasses the phase as skipped.

### 5.4 Resume never skips the failed phase

WHEN `phax resume` runs on a run failed because a no-change phase had planned file changes THE system SHALL refuse it, leaving the phase unskipped and naming `phax reset-phase`.

### 5.5 reset-phase takes a skipped phase

WHEN `phax reset-phase <run> <phase>` names a skipped phase and no later phase has left `pending` THE system SHALL return the phase to `pending`, so that the next `phax resume <run> --yes` restarts the run at that phase.

### 5.6 A skipped phase is not reset under a later started phase

IF `phax reset-phase` names a skipped phase while a later phase has left `pending` THEN the system SHALL refuse the reset, naming the later phase and its state. When that later phase is not committed, the refusal also names its own reset as the first step.

### 5.7 The upgrading guide states the behavior changes

The system's upgrading guide SHALL carry, under the release that ships this spec, an entry stating three changes: a no-change phase with planned file changes now fails the run instead of pausing it, together with the recovery; `phax reset-phase` now takes a skipped phase; and `phax artifact approve` now refuses a plan with plan-intrinsic lint errors.

### 5.8 The lint warns about unallowed command spans

WHEN `phax plans lint` reads a phase whose Detailed instructions hold a command span that is not an allowed command THE system SHALL report one `commands` warning for that phase and command, naming the phase and the command, and leave the exit code unchanged.

### 5.9 The lint warns about a planned edit of a protected path

WHEN `phax plans lint` reads a phase whose planned file changes or optional files to edit include a path that the run's protected-path check would protect (a `protectedPaths` glob, or the loaded phax.json) THE system SHALL report one `files` warning for that phase and path, naming the phase, the path and the glob or phax.json that protects it, and leave the exit code unchanged.

### 5.10 Approval refuses a plan with plan-intrinsic lint errors

IF `phax artifact approve` is asked to approve a plan that has at least one plan-intrinsic lint error THEN the system SHALL refuse with exit code 12, before writing anything, listing each such error as `phax plans lint` words it and naming `phax plans lint <plan>` as the check to rerun.

### 5.11 Approval checks only plan-intrinsic lint errors

The system SHALL make the outcome of a plan's `phax artifact approve` independent of lint warnings, of lint errors that are not plan-intrinsic, and of any registered plan auditor, which approval never spawns.

### 5.12 A dirty worktree at cleanup is named path by path

IF cleanup finds the phase worktree dirty after the phase commit THEN the system SHALL fail the cleanup naming the worktree and each dirty path with its kind (modified, deleted, staged or untracked), in the command's output and in the run's resume instructions.

### 5.13 The cleanup failure gives the restore-then-resume recovery

WHEN cleanup fails on a dirty worktree THE system SHALL name, as the recovery, putting the worktree back to the phase commit with git (checking out the tracked paths, and cleaning when there are untracked paths), then `phax resume <run> --yes`. The help SHALL NOT suggest committing or stashing the changes.

### 5.14 Phase agents are told to edit with their file tools

The system SHALL include, in every phase prompt's execution rules, a rule telling the agent to edit files with its file tools rather than in-place stream editors such as `sed -i`. The rule SHALL name the `<file>-E` backup that `sed -i -E` leaves on macOS.

## 6. Surface

### cli: phax run / phax resume — a phase that planned file changes and made none — indicative

Summary: A phase that was meant to change files and changed none now fails the run with the planned files and the reset-then-resume recovery, instead of offering to skip it.

before:

    $ phax run docs/plans/2611101200-remove-tooling-plan.md
    run `remove-tooling` paused, because phase `phase-02` produced no changes
    The phase produced no changes.
      Continue with the next phase: phax resume remove-tooling --yes
      Inspect the phase: phax enter-phase remove-tooling phase-02
    $? = 9

after:

    $ phax run docs/plans/2611101200-remove-tooling-plan.md
    run `remove-tooling` failed, because phase `phase-02` planned file changes and made none
      planned: scripts/migrate-effect4.ts, scripts/codemods/ (2 more)
    The agent may have stopped on a command it was not granted; its transcript is in the phase folder.
      Inspect the phase: phax enter-phase remove-tooling phase-02
      Restart the phase: phax reset-phase remove-tooling phase-02 --yes
      Then resume: phax resume remove-tooling --yes
    $? = 1

### cli: phax reset-phase — a skipped phase — indicative

Summary: `phax reset-phase` now resets a skipped phase so the next resume restarts at it, and refuses only while a later phase has already started.

before:

    $ phax reset-phase remove-tooling phase-02 --yes
    phase `phase-02` of run `remove-tooling` cannot be reset
      cannot reset phase while it is skipped
    $? = 1

after:

    $ phax reset-phase remove-tooling phase-02 --yes
    phase `phase-02` of run `remove-tooling` is reset to pending
      next: phax resume remove-tooling --yes
    $? = 0

    $ phax reset-phase remove-tooling phase-02 --yes   # phase-03 has started
    `phase-02` of run `remove-tooling` cannot be reset
      the later phase `phase-03` is gates_exhausted
    help: reset `phase-03` first with `phax reset-phase remove-tooling phase-03 --yes`
    $? = 1

### cli: phax plans lint — commands named in a phase's instructions — normative

Summary: `phax plans lint` now warns when a phase's instructions tell the agent to run a command that no Required command, agent command or gate step allows.

before:

    $ phax plans lint docs/plans/2611101200-remove-tooling-plan.md
    docs/plans/2611101200-remove-tooling-plan.md: no findings

after:

    $ phax plans lint docs/plans/2611101200-remove-tooling-plan.md
    docs/plans/2611101200-remove-tooling-plan.md: 0 errors, 2 warnings
    warning  commands      phase-02  the instructions name `git rm -r`, which neither Required commands, `security.agentCommands` nor the gate profile allows
    warning  commands      phase-03  the instructions name `git mv`, which neither Required commands, `security.agentCommands` nor the gate profile allows
    $? = 0

### cli: phax plans lint — a planned edit of a protected path — normative

Summary: `phax plans lint` now warns when a phase plans to change a protected file, naming the phase, the file and the glob that protects it.

before:

    $ phax plans lint docs/plans/2612011000-lint-debt-plan.md
    docs/plans/2612011000-lint-debt-plan.md: no findings

after:

    $ phax plans lint docs/plans/2612011000-lint-debt-plan.md
    docs/plans/2612011000-lint-debt-plan.md: 0 errors, 1 warning
    warning  files         phase-01  `knip.json` is planned but protected by `knip.json` in protectedPaths, so the phase will fail its gate unless the change is made on the base branch first
    $? = 0

### file: plan-lint document (`phax plans lint --json`) — normative

Summary: The JSON lint report carries the two new warnings under the existing `commands` and `files` checks, with no change to the document's shape.

before:

    {
      "$schema": "https://docs.phax.run/schemas/plan-lint/0.43.0.json",
      "plan": "docs/plans/2611101200-remove-tooling-plan.md",
      "findings": []
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/plan-lint/0.43.0.json",
      "plan": "docs/plans/2611101200-remove-tooling-plan.md",
      "findings": [
        { "severity": "warning", "check": "commands", "phase": "phase-02", "message": "the instructions name `git rm -r`, which neither Required commands, `security.agentCommands` nor the gate profile allows" },
        { "severity": "warning", "check": "files", "phase": "phase-01", "message": "`knip.json` is planned but protected by `knip.json` in protectedPaths, so the phase will fail its gate unless the change is made on the base branch first" }
      ]
    }

### cli: phax artifact approve — a plan the lint refuses — normative

Summary: `phax artifact approve` now refuses a plan that `phax plans lint` reports a structure, tests, interactive or acceptance error in, listing each error.

before:

    $ phax artifact approve docs/plans/2610251200-tally-plan.md --by operator
    Approved: docs/plans/2610251200-tally-plan.md
    $? = 0

after:

    $ phax artifact approve docs/plans/2610251200-tally-plan.md --by operator
    docs/plans/2610251200-tally-plan.md is not approved, because `phax plans lint` reports 1 error in it
      error  structure  -  the slug `tally` differs from the source spec's slug `tally-counter`
    help: fix the plan, check it with `phax plans lint docs/plans/2610251200-tally-plan.md`, then approve it again
    $? = 12

### cli: phax run / phax resume — cleanup of a dirty worktree — indicative

Summary: When cleanup finds changes left after the phase commit, the stop lists each dirty path and says how to put the worktree back and resume.

before:

    the cleanup step of phase `phase-01` failed: the worktree has uncommitted changes, so cleanup cannot run
      at: ~/.phax/worktrees/headless-code-review/phase-01
    help: commit or stash the changes in the worktree

after:

    the cleanup step of phase `phase-01` failed: the worktree has changes after the phase commit, so cleanup cannot run
      at: ~/.phax/worktrees/headless-code-review/phase-01
      deleted:    src/app/codeReview.ts-E
      untracked:  notes.txt
    help: put the worktree back to the phase commit, then resume:
      git -C ~/.phax/worktrees/headless-code-review/phase-01 checkout -- .
      git -C ~/.phax/worktrees/headless-code-review/phase-01 clean -fd
      phax resume headless-code-review --yes

### internal: phase prompt — execution rules — indicative

Summary: Phase agents are told to edit files with their file tools, and why `sed -i -E` leaves stray files on macOS.

before:

    ## Execution rules

    - Respect the current phase scope.
    - …
    - Every deviation from the planned file lists (…) is justified after the gates, in the handoff turn.

after:

    ## Execution rules

    - Respect the current phase scope.
    - …
    - Edit files with your file tools, never with an in-place stream editor such as `sed -i`: on macOS, `sed -i -E` writes a `<file>-E` backup beside each file it edits.
    - Every deviation from the planned file lists (…) is justified after the gates, in the handoff turn.

### file: docs/upgrading.md — 0.52.0 — indicative

Summary: Operators upgrading to 0.52.0 learn that a phase that planned changes and made none now fails the run, that reset-phase takes a skipped phase, and that approve refuses plans the lint refuses.

before:

    ### 0.51.0

    - …

after:

    ### 0.52.0

    - A phase whose plan lists files to create or edit, and that changes none of them, now fails the run. It used to pause the run, and `phax resume --yes` skipped the phase. `phax resume` refuses the failed run: run `phax reset-phase <run> <phase> --yes`, then `phax resume <run> --yes`. A phase that plans no file changes still pauses, and the resume skips it as before.
    - `phax reset-phase` now takes a skipped phase.
    - `phax artifact approve` now refuses a plan in which `phax plans lint` reports a structure, tests, interactive or acceptance error. Run `phax plans lint` on a plan before approving it.

    ### 0.51.0

## 7. Non-goals

- Fix 5, phax's own `.gitignore` line: already fixed. phax writes `/.phax-context` to the repository's `info/exclude`, and no tracked file changes.
- `protected-path-exceptions` and `watched-paths`: the protected-path lint finding only warns, and it grants nothing.
- Any change to what the gate runs, or to the protected-path checks at the gate, at the commit and after the handoff turn.
- Reading commands from fenced code blocks, from sections other than a phase's Detailed instructions, or from code spans that are not command spans.
- Granting commands: the commands warning names a missing grant, and the plan or `security.agentCommands` still has to add it.
- Running the lint on specs, or making `phax artifact approve` read phax.json beyond the `code` key it reads today, or the phax home.
- Changing the exit code or the next steps of a no-change phase that has no planned file changes.
- Detecting why an agent made no changes (for example, parsing its transcript for an approval request).

## 8. Acceptance criteria

### A phase with planned files and no changes fails the run

Given a plan whose phase-02 lists `src/a.ts` under Planned files to edit, and an agent turn that leaves the worktree clean, when `phax run` reaches phase-02, then the run and phase-02 are `failed`, phase-02 is not `skipped`, and the command exits with a code other than 0 and 9. (refs §5.1)

### The commit-only resume path fails the same way

Given a run resumed to commit a passing phase-02 that lists planned file changes, with a clean worktree and no phase commit since the phase base, when `phax resume <run> --yes` reaches the commit, then the run and phase-02 are `failed`, and phase-02 is not `skipped`. (refs §5.1)

### The failure lists the planned files and the recovery

Given a run failed because phase-02 planned file changes and made none, when the operator reads the command's output and the run's resume instructions, then both say that phase-02 planned file changes and made none, list its planned file changes, and name `phax reset-phase <run> phase-02 --yes` and then `phax resume <run> --yes`, and neither suggests continuing with the next phase. (refs §5.2)

### A phase with nothing planned still pauses and is skipped

Given a plan whose phase-02 lists no Planned files to create or edit (optional files only), and a turn that leaves the worktree clean, when `phax run` reaches phase-02, then `phax resume <run> --yes` runs, then the run exits 9 paused, and the resume prints that it skips phase-02 and starts phase-03. (refs §5.3)

### Resume refuses and does not skip

Given a run failed because phase-02 planned file changes and made none, when `phax resume <run> --yes` runs, then it refuses, naming `phax reset-phase`, phase-02 stays `failed` and not `skipped`, and phase-03 does not start. (refs §5.4)

### Reset then resume restarts the failed phase

Given a run failed because phase-02 planned file changes and made none, when `phax reset-phase <run> phase-02 --yes` runs, then `phax resume <run> --yes`, then the reset succeeds, and the resume starts a fresh turn of phase-02. (refs §5.2, §5.4)

### A skipped phase is reset

Given a run paused at a no-change phase-02 that is `skipped`, with phase-03 still `pending`, when `phax reset-phase <run> phase-02 --yes` runs, then `phax resume <run> --yes`, then the reset exits 0 with phase-02 `pending`, and the resume restarts at phase-02 without printing that it skips it. (refs §5.5)

### A skipped phase under a started later phase is refused

Given a run whose phase-02 is `skipped` and whose phase-03 is `gates_exhausted`, when `phax reset-phase <run> phase-02 --yes` runs, then it refuses, naming `phase-03`, its state and `phax reset-phase <run> phase-03 --yes` as the first step, and phase-02 stays `skipped`. (refs §5.6)

### A skipped phase under a committed later phase is refused

Given a run whose phase-02 is `skipped` and whose phase-03 is `committed`, when `phax reset-phase <run> phase-02 --yes` runs, then it refuses, naming `phase-03` as already committed, and phase-02 stays `skipped`. (refs §5.6)

### The upgrading guide names the three changes

Given the release that ships this spec, when the operator reads its entry in `docs/upgrading.md`, then the entry states that a no-change phase with planned file changes fails the run and gives the reset-then-resume recovery, that `phax reset-phase` takes a skipped phase, and that `phax artifact approve` refuses a plan with plan-intrinsic lint errors. (refs §5.7)

### An unallowed command span is warned about

Given a plan whose Required commands list only `pnpm exec tsx`, whose `security.agentCommands` and gate profile do not cover `git rm`, and whose phase-02 Detailed instructions name `git rm -r`, when `phax plans lint <plan>` runs, then it reports `warning  commands  phase-02` with a message naming `git rm -r` and saying that neither Required commands, `security.agentCommands` nor the gate profile allows it, and it exits 0 when there are no errors. (refs §5.8)

### Allowed commands and non-command spans are not warned about

Given a phase whose Detailed instructions name `pnpm exec tsx scripts/a.ts` (covered by Required commands `pnpm exec tsx`), a span covered by the gate profile, and the spans `src/a.ts`, `phax.json` and `Effect.gen(function* () {})`, when `phax plans lint <plan>` runs, then it reports no `commands` finding for that phase. (refs §5.8)

### The JSON report carries the commands warning

Given the plan of the unallowed-command criterion, when `phax plans lint <plan> --json` runs, then the findings hold `{ "severity": "warning", "check": "commands", "phase": "phase-02" }` with a message naming `git rm -r`, and the document decodes against the current plan-lint schema. (refs §5.8)

### A planned protected path is warned about

Given a phax.json whose `protectedPaths` holds `knip.json`, and a plan whose phase-01 lists `knip.json` under Planned files to edit, when `phax plans lint <plan>` runs, then it reports `warning  files  phase-01` with a message naming `knip.json` and the glob `knip.json` that protects it, and it exits 0 when there are no errors. (refs §5.9)

### A planned edit of the loaded phax.json is warned about

Given a plan whose phase-01 lists `phax.json` under optional files to edit, with an empty `protectedPaths`, when `phax plans lint <plan>` runs, then it reports a `files` warning for phase-01 naming `phax.json` as protected because it is the loaded phax.json. (refs §5.9)

### Approve refuses a plan whose slug differs from its spec's

Given a Draft plan `docs/plans/<stamp>-tally-plan.md` whose source spec is `<stamp>-tally-counter.md`, when `phax artifact approve <plan> --by operator` runs, then it exits 12, lists the `structure` error about the slug in the wording `phax plans lint` uses, names `phax plans lint <plan>`, and leaves the plan's status, frontmatter and approval record unwritten. (refs §5.10)

### Approve refuses a plan with a malformed test line

Given a Draft plan with a test line that departs from the format, which `phax plans lint` reports as a `tests` error, when `phax artifact approve <plan> --by operator` runs, then it exits 12 and lists that `tests` error, and nothing is written. (refs §5.10)

### Warnings and environment checks do not block approval

Given a Draft plan with no plan-intrinsic lint error, but with a `commands` warning, a `files` protected-path warning, an unallowed Required command (a `commands` error) and a model the phax home does not route (a `models` error), and a registered plan auditor, when `phax artifact approve <plan> --by operator` runs, then the plan is Approved, and the plan auditor is not spawned. (refs §5.11)

### Cleanup names each dirty path

Given a non-final phase whose agent deleted a committed file and created an untracked one after the phase commit, when the cleanup step runs, then the run pauses, and the output and the resume instructions name the worktree, the deleted path marked deleted, and the untracked path marked untracked. (refs §5.12)

### Cleanup gives the restore-then-resume recovery

Given the paused run of the cleanup-dirty-paths criterion, when the operator runs the git commands the help names in the worktree, then `phax resume <run> --yes`, then the cleanup completes and the next phase starts, and the help never mentions commit or stash. (refs §5.13)

### The phase prompt carries the file-tools rule

Given any plan, when phax builds a phase prompt, then its execution rules include a rule naming `sed -i` and the `<file>-E` backup, and telling the agent to edit files with its file tools. (refs §5.14)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-approve-scope — Which lint errors does `phax artifact approve` refuse a plan on?

- intrinsic — Plan-intrinsic errors only: structure, tests, interactive, and acceptance pairing — abandons: catching at approval an unallowed Required command, an undefined gate profile, an unroutable model or a missing planned file. Those stay with `phax plans lint` and the run preflight.
- all-errors — Every lint error except the advisory auditor — abandons: approval that depends only on the plan: an approval would then read phax.json and the phax home of the machine it runs on, so a plan approved on one machine could be refused on another, or refused for a file a not-yet-merged run creates

Recommendation: intrinsic — Both reported cases (slug lineage, malformed test line) are plan-intrinsic. The checks left out depend on the machine or on the working tree at the time of approval, and the run preflight already refuses on them before any turn. Keeping approval tied to the plan's text matches what an approval records: a plan against a spec baseline.

Decision: intrinsic — by operator (Rémy Loubradou), 2026-12-22
Why: Both reported cases (slug lineage, malformed test line) are plan-intrinsic. The checks left out depend on the machine or on the working tree at the time of approval, and the run preflight already refuses on them before any turn. Keeping approval tied to the plan's text matches what an approval records: a plan against a spec baseline. Advocate: The strongest case for all-errors: an approval that passes while the plan has an unallowed Required command or an unroutable model sends the operator to a refusal at `phax run`, the very late surprise this spec exists to remove, so approval should refuse every error the lint reports. Principles: S1, S3. Reversibility: cheap. Revised: none.

### q-dirty-after-commit — What happens to changes the agent makes after the phase commit, found at cleanup?

- name-and-stop — Stop the run, naming each dirty path and the restore-then-resume recovery — abandons: unattended progress: a stray post-commit change pauses an unattended run until the operator restores the worktree
- restore-and-record — After the handoff turn (and its protected-path check), restore the worktree to the phase commit, record the discarded paths in the phase records and the PR body, and continue — abandons: the operator's say over agent work: phax discards changes silently mid-run, and an agent's deliberate fix-up made after the commit is lost without a person seeing it first

Recommendation: name-and-stop — The guiding rule is to stop where a decision is needed and say why. A change after the commit is ungated and unexpected, and the protected-path check after the handoff turn already pauses rather than restores. The stop is rare, and once it names the paths and the two git commands, recovery takes a minute. Restoring would make phax a second writer in the agent's worktree for a case seen once.

Decision: name-and-stop — by operator (Rémy Loubradou), 2026-12-22
Why: The guiding rule is to stop where a decision is needed and say why. A change after the commit is ungated and unexpected, and the protected-path check after the handoff turn already pauses rather than restores. The stop is rare, and once it names the paths and the two git commands, recovery takes a minute. Restoring would make phax a second writer in the agent's worktree for a case seen once. Advocate: The strongest case for restore-and-record: the run is meant to go unattended over the holidays, and one stray deleted backup file should not hold it for days when phax can restore the worktree itself and record exactly what it discarded for the reviewer. Principles: S1, S7. Reversibility: cheap. Revised: none.

### q-sed-backups — How does phax keep `sed -i -E` backups out of a phase commit?

- prompt-rule — A rule in the phase prompt's execution rules telling agents to edit with their file tools — abandons: enforcement: an agent can ignore the rule, and a `<file>-E` file can still be committed, then shown only as an unplanned created file in the PR body
- refuse-at-commit — Refuse to commit a phase whose tree adds a `<path>-E` beside an existing `<path>`, pausing the run and naming the files — abandons: unattended progress and generality: a stray backup stops the run, and the rule matches one tool's suffix (and could hit a legitimately named file) without covering other backup patterns

Recommendation: prompt-rule — The PR body already lists such a file as an unplanned creation, so a slip is visible at review. Preventing it costs one line, while a refusal adds a new stop for unattended runs and a heuristic over file names. In headless-code-review, the damage came from the agent's cleanup after the commit, and the cleanup requirements now cover that.

Decision: prompt-rule — by operator (Rémy Loubradou), 2026-12-22
Why: The PR body already lists such a file as an unplanned creation, so a slip is visible at review. Preventing it costs one line, while a refusal adds a new stop for unattended runs and a heuristic over file names. In headless-code-review, the damage came from the agent's cleanup after the commit, and the cleanup requirements now cover that. Advocate: The strongest case for refuse-at-commit: a prompt rule is advice an agent can ignore, while a refusal at commit makes a committed `-E` backup structurally impossible, so no stray file ever reaches the branch. Principles: S1, S5. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- A no-change phase with planned file changes fails both the phase and the run. Today's `failed` run already refuses `phax resume` and names `phax reset-phase`, and reset of a failed run is already accepted, so the recovery reuses existing paths.
- Only Planned files to create and Planned files to edit count as planned file changes. Optional files to edit do not.
- Exit 9 and its next steps stay as they are for a no-change phase without planned file changes.
- Both new lint findings are warnings under the existing `commands` and `files` checks. The plan-lint document's shape and `$schema` do not change.
- The protected-path lint finding matches by the same rule as the run's protected-path check, including the loaded phax.json. It grants nothing.
- Approval runs no plan auditor and reads no phax home.
- Fix 5 is already done (info/exclude), and no work is planned for it.

Left open:

- The three §9 questions: approval's lint scope, what happens to a dirty worktree after the commit, and how `sed -i -E` backups are kept out.

Constraints:

- The no-change rule applies on both commit paths: the plain phase commit and the commit-sequence (commit-only resume) path.
- State changes go through the state-machine transitions: a reset of a skipped phase and the new failure are new reducer cases, not direct writes.
- The commands warning uses the same coverage rule as the run's required-commands preflight, so a span the preflight would accept is never warned about.
- Approval's lint refusal happens before anything is written, alongside approve's other refusals (exit 12), and its help and the `phax artifact approve` help text follow the write-docs skill.
- The `phax plans lint` help text describes the two new warnings, and the `phax reset-phase` help says it takes a skipped phase.
- No gate step is added or changed.

## 11. Docs page

Page: docs/upgrading.md

Reader: An operator upgrading to 0.52.0 whose runs, recovery habits or approval scripts rely on a no-change phase pausing and being skipped, or on `phax artifact approve` accepting any well-formed plan.

Example: ### 0.52.0

- A phase whose plan lists files to create or edit, and that changes none of them, now fails the run. `phax resume` refuses it: run `phax reset-phase <run> <phase> --yes`, then `phax resume <run> --yes`.
- `phax reset-phase` now takes a skipped phase.
- `phax artifact approve` now refuses a plan in which `phax plans lint` reports a structure, tests, interactive or acceptance error.

## 12. Decision log

- 2026-12-22 q-approve-scope decided intrinsic — operator (Rémy Loubradou)
- 2026-12-22 q-dirty-after-commit decided name-and-stop — operator (Rémy Loubradou)
- 2026-12-22 q-sed-backups decided prompt-rule — operator (Rémy Loubradou)
