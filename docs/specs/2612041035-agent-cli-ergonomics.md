---
status: Draft
date: 2026-12-04
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
---
# Agent CLI ergonomics: asked-for previews, short help, project-scoped ls

## 1. Context

phax is driven most often by an agent, and already serves it well on the large things: every command takes `--json`, `--json-schema` prints each command's contract, and the exit codes are documented in the README and in docs/json-output.md. Three small things still cost an agent mistakes or context. The operator's notes (2026-12-04) confirm the brief's facts at 0.45.0, and the source read for this spec agrees.

Previews. Two commands act only when given `--yes` and otherwise preview and exit 0. `phax resume <run>` without `--yes` prints

    Run "example.garden-sync" (state: interrupted) — would resume from phase 3: phase-03
    configuration: the run's snapshot of 2026-12-01T10:00:00Z
    Pass --yes to proceed.

and answers the `preview` outcome with exit 0, taking no lock. `phax reset-phase <run> [phase]` answers its own `preview` ('Would reset phase … Pass --yes to proceed.') with exit 0. A run already in review is answered `already-in-review` whatever `--yes` says. `phax prune` is the one command that follows a different rule: it has `--dry-run`, asks on a terminal, and without a terminal refuses with exit 1 ('✗ prune refused: no TTY to confirm; pass --yes to proceed or --dry-run to preview only'). Under `--json` without `--yes` or `--dry-run` the runner refuses it with exit 64 before it runs, because it declares that it may prompt. `phax init --yes` means 'accept the detected defaults', not 'confirm an action'. `phax agent setup providers` reports by default and writes only with `--write`. phax's own retry hint for a pause already writes `phax resume <run> --yes`; the `provider-failures` hint that did not was the bug the brief cites.

Help. Each command's help is a summary, plus one long text written as its `long_help` in the usage spec (phax.usage.kdl) and regenerated into docs/cli/reference.md and the shell completions. `phax run --help` is 1,398 words and `phax resume --help` 1,357 (operator's count at 0.45.0). `phax run`'s text covers, in paragraphs, the gate reports, the acceptance step, the extraction cache, assignment bounds, interactive phases, `--hold`, protected paths, linked process-repository plans and the configuration snapshot. `phax help <command words>` already exists and prints the same help as `--help`.

Listing. `phax ls` reads the global registry under the configuration's state root (the phax home unless phax.json sets `state.root`). It lists every run of every project, each named `<namespace>.<short-name>`, filtered only by state flags (`--active`, `--failed`, `--review-open`, `--awaiting-review`, `--archived`). It needs a project: outside a git repository, or in one without a phax.json, it fails with exit 1 ('Config error: Not inside a git repository', or 'Config error: Could not find phax.json …'). This differs from the brief's 'outside a project it lists everything, as today'. Shell completion of run names calls `phax ls --complete`. `ls` is allowed inside a phase worktree; `resume`, `reset-phase` and `prune` are refused there.

Ground read:

- `docs/briefs/agent-cli-ergonomics.md` — The brief: the three problems, the operator's direction of 2026-11-19, the questions for §9 and what is out of scope.
- `docs/json-output.md` — The `preview` outcome of `run`, `resume` and `reset-phase`; the exit-code rules (64 refused, 70 defect); line 137: `resume` and `reset-phase` without `--yes` answer their `preview` and exit 0, and `prune` refuses `--json` without `--yes` or `--dry-run`.
- `src/cli/definitions/resume.ts` — Without --yes: prints the would-resume lines and `Pass --yes to proceed.`, answers `preview`, takes no lock, exit 0. A run already in review answers `already-in-review` before the --yes check. RESUME_HELP is one long text that starts with 'Without --yes it prints where it would resume and exits 0, asking nothing'.
- `src/cli/definitions/resetPhase.ts` — Without --yes: answers `preview` ('Would reset phase … Pass --yes to proceed.'), exit 0, no lock. With --yes: archives the phase folder and removes its worktree and branch under the run lock.
- `src/cli/definitions/prune.ts` — Already has --dry-run. On a terminal without --yes it asks; it declines with exit 1; without a terminal it refuses with exit 1: '✗ prune refused: no TTY to confirm; pass --yes to proceed or --dry-run to preview only'. Declares `prompts`, so `--json` without --yes or --dry-run is refused by the runner with exit 64. --dry-run takes precedence over --yes.
- `src/domain/prune.ts` — confirmationMode: dry-run, then yes, then --json means missing, then a terminal on stdin means prompt, otherwise missing.
- `src/cli/definitions/init.ts` — `phax init --yes` means 'accept detected defaults', not 'confirm an action'; it declares `prompts` with `unprompted: "pass --yes"`.
- `src/cli/definitions/ls.ts` — Reads the whole registry under the configuration's state root and filters only on state. It needs a loaded configuration: outside a git repository or without a phax.json it fails with exit 1 ('Config error: …'). `--complete` answers `short-name:state` lines from the same list.
- `phax.usage.kdl` — Shell completion of run short names runs `phax ls --complete`. The --yes flags: prune ('required without a TTY'), resume, reset-phase, and init (accept defaults). `agent setup providers` is dry-run by default with --write.
- `src/app/loadConfig.ts` — The project is the nearest phax.json from the cwd up to the git root; its `name` is the namespace; `state.root` can move the state root away from the phax home. isInPhaseWorktree: a linked worktree whose root holds .phax-context/.
- `src/domain/security/phaseGuard.ts` — `ls` and `completions` are allowed inside a phase worktree; `resume`, `reset-phase` and `prune` are refused there.
- `src/cli/definitions/run.ts` — RUN_HELP is one text of about 1,400 words in paragraphs: gate reports, the acceptance step, the extraction cache, assignment bounds, acceptance preflight, interactive phases, --hold, protected paths, linked process-repository plans, the configuration snapshot.
- `src/cli/definitions/program.ts` — The program declares `helpCommand: true`: `phax help <command words>` already prints a command's help.
- `src/cli/commands/sessionFailureOutput.ts` — resumeRetryCommand already writes `phax resume <run> --yes`; the provider-failures retry hint without --yes was the bug the brief cites.
- `scripts/docs-cli.ts` — Regenerates docs/cli/reference.md (from the usage spec, long_help included) and the README CLI summary.
- `README.md` — The exit-code table: 0–14, 64, 70 and 130; 15 is free.
- `docs/upgrading.md` — One `### <release>` heading per release that asks for something, with before → after examples.
- `docs/briefs/format-stability-promise.md` — The CLI contract (command names, flags, exit codes, printed text, --json answers) changes only by the rules of change: an exit code or a default is contract.

## 2. Problem

A preview that exits 0 reads as success. An agent in text mode, or a script, sees exit 0 from `phax resume <run>` or `phax reset-phase <run>` and takes the work as done when nothing happened. phax's own hint once made exactly this mistake. Under `--json` the `preview` kind tells a careful caller apart, but a command line copied into a prompt or a script is not careful. The same situation, 'this would act and nobody confirmed', also has three different answers today: exit 0 with a preview (resume, reset-phase), exit 1 (prune without a terminal) and exit 64 (prune under `--json`). No caller can rely on one code.

The help costs context. An agent reads `--help` to call a command right, and `phax run --help` costs about 1,400 words each time. Most of that explains behaviour the caller does not need for the call at hand, such as holds, acceptance pairs and linked plans. `--json-schema` gives the shapes but not the meaning, so the agent has no shorter way in.

`phax ls` answers the wrong question by default. An agent working in one repository wants that repository's runs. It gets the runs of every demo and every other project, has to filter on `namespace` itself, and tab completion offers short names that do not resolve in the current project. Outside any project, the one place where the whole registry is the natural answer, `ls` refuses instead.

## 3. Product goal

An agent calling phax gets three things. Every command that can act either acts on an explicit `--yes`, previews on an explicit `--dry-run`, or refuses with one exit code of its own that names `--yes`; it never exits 0 having done nothing. A short `--help` gives what is needed to make the call (usage, options, exit codes) and names the topics where the long explanation lives. `phax ls` answers for the project it runs in, the whole registry only when asked or when there is no project. The three changes stay separable: the help change can ship, or split into a spec of its own, apart from the other two.

> Exit 0 means the asked-for thing happened, and the default answer costs the caller only what this call needs.

## 4. Terminology

- **act** — What a confirming command does once confirmed: `phax resume` runs the run from its next phase, `phax reset-phase` archives the phase folder and removes its worktree and branch, `phax prune` deletes archived runs.
- **confirming command** — One of `phax resume`, `phax reset-phase` and `phax prune`: a command that acts only on confirmation, given as `--yes` or (on a terminal) as an answer to its question.
- **preview** — What a confirming command prints and answers when asked for `--dry-run`: what it would do, with nothing changed, no lock taken, exit 0. Under `--json` it is the `preview` outcome for `resume` and `reset-phase`, and the prune document with `dryRun: true` for `prune`.
- **would act** — A call whose target was found and checked and which acts once confirmed. A call refused for another reason (unknown run, run not resumable, invalid configuration), or one that has nothing to do (a run already in review, nothing to prune), does not 'would act'.
- **confirmation required** — The refusal of a call that would act but was given neither `--yes` nor `--dry-run`, and cannot ask: exit 15, nothing changed.
- **terminal** — stdin is a TTY. A call under `--json` is treated as having no terminal: it never asks.
- **short help** — What `phax <command> --help` and `phax help <command>` print: the usage line, the summary, the arguments, the options, the exit codes the command declares, examples, and the names of its topics.
- **topic** — One named section of a command's long help, such as `hold` of `phax run`, printed by `phax help <command> <topic>`.
- **current project** — The project whose phax.json is the nearest one from the working directory up to its git root, identified by that phax.json's `name`, which is the namespace of its runs.
- **registry** — The index of runs under the state root (`runs/` in the phax home unless phax.json sets `state.root`), holding the runs of every project that shares that state root.

## 5. Functional requirements

### 5.1 Previewing is asked for

WHEN a confirming command is called with `--dry-run` THE system SHALL print and answer its preview, change nothing, take no lock, and exit 0.

### 5.2 --dry-run over --yes

IF a confirming command is called with both `--dry-run` and `--yes` THEN the system SHALL answer the preview and change nothing.

### 5.3 No preview without asking

IF a call to a confirming command would act, has neither `--yes` nor `--dry-run`, and has no terminal THEN the system SHALL refuse it with exit 15 and a sentence naming `--yes` and `--dry-run`, changing nothing and writing nothing on stdout.

### 5.4 The --json refusal

IF a call to a confirming command under `--json` would act and has neither `--yes` nor `--dry-run` THEN the system SHALL refuse it with exit 15 as one `error` message line, whether or not a terminal is attached.

### 5.5 The refusal is in the contract

The system shall declare the confirmation-required refusal, with exit 15, in the `--json-schema` contract of each confirming command and in the README exit-code table.

### 5.6 Exit 15 means 'would act'

The system shall run a confirming command's own checks before the confirmation is required: a call those checks refuse keeps its own exit code, and a call with nothing to do answers as it does today.

### 5.7 A person is asked

WHILE a call to a confirming command has a terminal, is not under `--json`, and has neither `--yes` nor `--dry-run` THE system SHALL print what it would do and ask for confirmation before acting.

### 5.8 A declined confirmation

IF the person declines the confirmation THEN the system SHALL change nothing and exit 1.

### 5.9 Printed commands act

The system shall write `--yes` into every `phax resume` and `phax reset-phase` command line it prints for its caller to run next.

### 5.10 Short help

WHEN `phax <command> --help` or `phax help <command>` is called THE system SHALL print the command's short help: usage line, summary, arguments, options, the exit codes the command declares, examples, and the names of its topics with the command that prints one.

### 5.11 Help budget

The system shall keep every command's short help to at most 300 words.

### 5.12 Long help by topic

WHEN `phax help <command> <topic>` is called with a topic the command declares THE system SHALL print that topic's text and exit 0.

### 5.13 Unknown topic

IF `phax help <command> <topic>` names a topic the command does not declare THEN the system SHALL refuse it with exit 64, listing the command's topics.

### 5.14 The reference keeps the long text

The system shall generate docs/cli/reference.md with each command's short help followed by every one of its topics in full.

### 5.15 Topics complete

WHERE phax's shell completions are installed THE system SHALL offer a command's topic names after `phax help <command>`.

### 5.16 The current project by default

WHILE `phax ls` runs inside a project without `--all` THE system SHALL list only the runs whose namespace is the current project's `name`.

### 5.17 The whole registry on request

WHEN `phax ls --all` runs inside a project THE system SHALL list every run of the registry under the project's state root.

### 5.18 Outside a project

WHILE `phax ls` runs outside a project (outside a git repository, or in one with no phax.json) THE system SHALL list every run of the registry in the phax home and exit 0.

### 5.19 A broken project is not 'outside'

IF `phax ls` finds a phax.json that does not load THEN the system SHALL refuse with exit 1 and its configuration error, as today.

### 5.20 Filters within the scope

The system shall apply `phax ls`'s state filters within the listed scope, with or without `--all`.

### 5.21 Completion follows the scope

The system shall answer `phax ls --complete` from the same scope as `phax ls`, so that run-name completion inside a project offers only that project's runs.

### 5.22 An empty project scope says so

WHEN `phax ls` without `--all` lists no run in a project THE system SHALL print, in text mode, a line naming the project and `phax ls --all`.

## 6. Surface

### cli: phax resume --dry-run — normative

Summary: You ask `phax resume` for its preview with `--dry-run`; it changes nothing and exits 0.

before:

    $ phax resume garden-sync
    Run "example.garden-sync" (state: interrupted) — would resume from phase 3: phase-03
    configuration: the run's snapshot of 2026-12-01T10:00:00Z
    Pass --yes to proceed.
    $? = 0

after:

    $ phax resume garden-sync --dry-run
    Run "example.garden-sync" (state: interrupted) — would resume from phase 3: phase-03
    configuration: the run's snapshot of 2026-12-01T10:00:00Z
    $? = 0

### cli: phax reset-phase --dry-run — normative

Summary: You ask `phax reset-phase` for its preview with `--dry-run`; it changes nothing and exits 0.

before:

    $ phax reset-phase garden-sync phase-02
    Would reset phase "phase-02" of run "example.garden-sync". This archives the phase folder and removes its worktree and branch. Pass --yes to proceed.
    $? = 0

after:

    $ phax reset-phase garden-sync phase-02 --dry-run
    Would reset phase "phase-02" of run "example.garden-sync". This archives the phase folder and removes its worktree and branch.
    $? = 0

### cli: confirmation required (resume, reset-phase, prune) — indicative

Summary: Without a terminal, a command that would act and was given no `--yes` refuses with exit 15 and tells you to pass `--yes` or `--dry-run`.

before:

    $ phax resume garden-sync < /dev/null
    Run "example.garden-sync" (state: interrupted) — would resume from phase 3: phase-03
    Pass --yes to proceed.
    $? = 0

    $ phax prune old-idea < /dev/null
    ✗ prune refused: no TTY to confirm; pass --yes to proceed or --dry-run to preview only
    $? = 1

after:

    $ phax resume garden-sync < /dev/null
    ✗ resume refused: it would resume "example.garden-sync" from phase 3: phase-03; pass --yes to proceed or --dry-run to preview only
    $? = 15

    $ phax prune old-idea < /dev/null
    ✗ prune refused: no TTY to confirm; pass --yes to proceed or --dry-run to preview only
    $? = 15

### api: confirmation-required error line — indicative

Summary: Under `--json`, a command that would act without `--yes` writes one `error` line with exit 15 and nothing on stdout.

before:

    $ phax resume garden-sync --json
    { "qualifiedName": "example.garden-sync", "crossProject": false, "outcome": { "kind": "preview", "fromState": "interrupted", "nextPhaseId": "phase-03", … } }
    $? = 0

    $ phax prune old-idea --json
    {"kind":"refused","source":"command",…,"exit":64}

after:

    $ phax resume garden-sync --json
    {"kind":"error","error":"ConfirmationRequiredError","exit":15,"fields":{"message":"resume refused: it would resume \"example.garden-sync\" from phase 3: phase-03; pass --yes to proceed or --dry-run to preview only"},"written":[]}
    $? = 15

### cli: confirmation on a terminal — indicative

Summary: On a terminal, `phax resume` and `phax reset-phase` without `--yes` show what they would do and ask, as `phax prune` already does.

before:

    $ phax resume garden-sync
    Run "example.garden-sync" (state: interrupted) — would resume from phase 3: phase-03
    configuration: the run's snapshot of 2026-12-01T10:00:00Z
    Pass --yes to proceed.
    $? = 0

after:

    $ phax resume garden-sync
    Run "example.garden-sync" (state: interrupted) — would resume from phase 3: phase-03
    configuration: the run's snapshot of 2026-12-01T10:00:00Z
    ◆ Resume example.garden-sync now? (y/N) n
    ✗ resume declined: nothing changed.
    $? = 1

### file: README.md exit codes — normative

Summary: The exit-code table has a code for 'this would act; pass --yes'.

before:

    | 14   | Provider unreachable: network failure (resumable)                            |
    | 64   | Refused call: unknown command or option, or an argument that does not decode |

after:

    | 14   | Provider unreachable: network failure (resumable)                            |
    | 15   | Confirmation required: the command would act; pass --yes, or --dry-run to preview |
    | 64   | Refused call: unknown command or option, or an argument that does not decode |

### cli: phax run --help — indicative

Summary: `phax run --help` fits on a screen: usage, options, exit codes, and the topics that hold the long explanation.

before:

    $ phax run --help
    Usage: phax run [options] [short-name]

    Extract a plan from plan.md and run all phases, or preview with --dry-run

    Extracts a plan from the plan.md given by --plan, creates a run entry in the registry, and executes each phase sequentially in its own Git worktree … (1,398 words in all)

after:

    $ phax run --help
    Usage: phax run [options] [short-name]

    Extract a plan from plan.md and run all phases, or preview with --dry-run.

    Options:
      --plan <path>        Path to the plan.md file to extract from (required)
      --dry-run            Preview only: extracts the plan, performs no run actions
      --hold [selection]   Stop for review once these headless phases commit
      …
    Exit codes:
      0 in review   1 refused   2 plan or config invalid   3 unsafe git state
      4 gates exhausted   5 agent error   7 lock held   8 rate limit   9 no changes
      11 preflight refused   13 awaiting review   14 network   130 interrupted
    Topics (phax help run <topic>):
      gates  acceptance  hold  protected-paths  linked-plans  configuration

### cli: phax help <command> <topic> — indicative

Summary: `phax help run hold` prints only the long explanation of holds, and an unknown topic lists the ones that exist.

before:

    $ phax help run hold
    error: too many arguments for 'help'
    $? = 64

after:

    $ phax help run hold
    phax run — hold

    --hold [selection] stops the run for review at headless phases too: no value holds every headless phase but the final one, …
    $? = 0

    $ phax help run holds
    error: phax run has no topic 'holds'; topics: gates, acceptance, hold, protected-paths, linked-plans, configuration
    $? = 64

### cli: phax ls --all — normative

Summary: `phax ls` lists the runs of the project you are in; `phax ls --all` lists every project's, and outside a project `phax ls` lists them all.

before:

    $ cd ~/code/garden && phax ls
    NAME                 STATE        BRANCH ...
    garden.sync          review_open  phax/sync ...
    demo.usage-cli       failed       phax/usage-cli ...
    refunds.ledger       running      phax/ledger ...

    $ cd /tmp && phax ls
    Config error: Not inside a git repository
    $? = 1

after:

    $ cd ~/code/garden && phax ls
    NAME                 STATE        BRANCH ...
    garden.sync          review_open  phax/sync ...

    $ phax ls --all
    NAME                 STATE        BRANCH ...
    garden.sync          review_open  phax/sync ...
    demo.usage-cli       failed       phax/usage-cli ...
    refunds.ledger       running      phax/ledger ...

    $ cd /tmp && phax ls
    (the same three runs)
    $? = 0

### cli: phax ls (empty project) — indicative

Summary: When the current project has no run to list, `phax ls` says so and points to `phax ls --all`.

before:

    $ phax ls --failed
    (no runs)

after:

    $ phax ls --failed
    (no runs in garden; phax ls --all lists every project)

### file: docs/upgrading.md — indicative

Summary: The upgrade page tells script and agent authors what to change for confirmations, `phax ls` and `--help`.

    ### 0.46.0

    - **A preview is asked for with --dry-run.** `phax resume <run>` and `phax reset-phase <run>` without `--yes` no longer preview and exit 0. Without a terminal, or under `--json`, they refuse with exit 15 and change nothing; on a terminal they ask. `phax prune` refuses the same way, with 15 where it exited 1 (no terminal) or 64 (`--json`).

      Before: phax resume garden-sync            # preview, exit 0
      After:  phax resume garden-sync --dry-run  # preview, exit 0
              phax resume garden-sync --yes      # resumes

    - **phax ls lists the current project's runs.** `phax ls --all` lists the whole registry, as `phax ls` did. Outside a project `phax ls` lists the whole registry, where it refused before.
    - **--help is short.** The long text is in topics: `phax help run` names them, `phax help run hold` prints one.

### file: docs/json-output.md — indicative

Summary: The machine-answers page says a `preview` outcome comes only from `--dry-run` and documents exit 15.

before:

    `phax resume` and `phax reset-phase` never wait on a person: without `--yes` they answer their `preview` and exit 0.

after:

    `phax resume`, `phax reset-phase` and `phax prune` answer their preview only with `--dry-run`. Under `--json` without `--yes` or `--dry-run`, a call that would act writes one `error` line with exit 15 and nothing on stdout.

    - **15** is 'confirmation required': the command would act; pass `--yes` to proceed or `--dry-run` to preview.

## 7. Non-goals

- The next command as data on refusals and outcomes (docs/briefs/next-steps-as-data.md): the confirmation-required refusal carries a sentence, not a structured next command.
- One call for what waits (docs/briefs/inbox.md) and detaching a run (docs/briefs/run-detach.md).
- No switch, environment variable or config key that brings back the previewing exit 0: the old default is removed, not kept behind an option.
- No rename or reshape of the `preview` outcome of `resume` and `reset-phase`, nor of `phax run --dry-run`'s `dry-run` outcome.
- `phax init --yes` (accept detected defaults), `phax archive --force`, `phax unlock --force`, `phax plans status --apply` and `phax agent setup providers --write` keep their behaviour.
- No change to the run-list document's shape and no new `phax ls` column; only which runs it lists.
- No scoping of `phax ls` by repository path, workspace or linked repository: the scope is one namespace.
- No rewrite of what the long help says: its text is moved into topics, not cut or corrected beyond what the split needs.
- No `--help=<topic>` form, man pages, or documentation-site changes beyond the regenerated reference.

## 8. Acceptance criteria

### resume previews on --dry-run

Given an interrupted run garden-sync whose next phase is phase-03, when `phax resume garden-sync --dry-run --json` runs, then it exits 0, stdout holds the `preview` outcome naming phase-03, and the run's state, files and lock are unchanged. (refs §5.1)

### reset-phase previews on --dry-run

Given a run with a failed phase-02 and its worktree, when `phax reset-phase garden-sync phase-02 --dry-run` runs, then it exits 0, prints the would-reset lines, and the phase folder, worktree and branch all still exist. (refs §5.1)

### --dry-run wins over --yes

Given a run with a failed phase-02, when `phax reset-phase garden-sync phase-02 --dry-run --yes` runs, then it answers the preview with exit 0 and the worktree and branch still exist. (refs §5.2)

### resume without --yes and without a terminal refuses

Given an interrupted run and stdin that is not a terminal, when `phax resume garden-sync` runs, then it exits 15, stdout is empty, stderr names `--yes` and `--dry-run`, and the run's state is unchanged. (refs §5.3)

### reset-phase without --yes and without a terminal refuses

Given a run with a failed phase-02 and stdin that is not a terminal, when `phax reset-phase garden-sync phase-02` runs, then it exits 15, naming `--yes`, and the phase folder, worktree and branch are unchanged. (refs §5.3)

### prune without a terminal refuses with 15

Given an archived run old-idea and stdin that is not a terminal, when `phax prune old-idea` runs, then it exits 15 instead of 1, and the run is not deleted. (refs §5.3)

### --json without --yes is an error line with exit 15

Given an interrupted run and a terminal attached to stdin, when `phax resume garden-sync --json` runs, then stderr holds exactly one `error` line with `exit` 15, stdout is empty, and the call exits 15. (refs §5.4)

### prune --json without --yes is exit 15, not a refused call

Given an archived run old-idea, when `phax prune old-idea --json` runs, then stderr holds one `error` line with `exit` 15 (not a `refused` line with 64), and the run is not deleted. (refs §5.4)

### The contract declares the refusal

Given phax at this release, when `phax resume --json-schema`, `phax reset-phase --json-schema` and `phax prune --json-schema` run, then each `errors` list has an entry with `exit` 15, and the README exit-code table has a row for 15. (refs §5.5)

### Other refusals keep their codes

Given no run named nope, and a run already in review named done, when `phax resume nope` and `phax resume done` run without `--yes` and without a terminal, then the first exits 1 with its unknown-run sentence, and the second answers `already-in-review` with exit 0; neither exits 15. (refs §5.6)

### A person on a terminal is asked

Given an interrupted run and a terminal on stdin, when `phax resume garden-sync` runs in text mode and the person answers no, then runs it again and answers yes, then the first call prints the would-resume lines, asks, changes nothing and exits 1; the second resumes the run from phase-03. (refs §5.7, §5.8)

### Every printed resume or reset command carries --yes

Given runs that paused on a rate limit, a network failure, exhausted gates and an acceptance step, a run stopped at a held phase, and a phase just reset, when phax prints its next-step lines for each, then every `phax resume` and `phax reset-phase` command line in them includes `--yes`. (refs §5.9)

### phax run --help is short

Given phax at this release, when `phax run --help` runs, then it prints the usage line, the options, an `Exit codes` section listing the codes `run` declares, and the topic names with `phax help run <topic>`, in at most 300 words. (refs §5.10, §5.11)

### Every command's help is in budget

Given every command in phax's contract catalogue, when `phax <command> --help` runs for each, then each prints at most 300 words and the same text as `phax help <command>`. (refs §5.11, §5.10)

### A topic prints its text

Given `phax run` declares the topic hold, when `phax help run hold` runs, then it exits 0 and prints the text about `--hold [selection]`, and none of the other topics' text. (refs §5.12)

### An unknown topic is refused

Given `phax run` has no topic named holds, when `phax help run holds` runs, then it exits 64 and lists the topics of `phax run`. (refs §5.13)

### The reference keeps every topic

Given the regenerated docs/cli/reference.md, when it is read under `phax run`, then it holds the short help, then each of `phax run`'s topics in full, the same text `phax help run <topic>` prints. (refs §5.14)

### Topics complete in the shell

Given the regenerated usage spec, when completion is asked for after `phax help run `, then it offers gates, acceptance, hold, protected-paths, linked-plans and configuration. (refs §5.15)

### ls lists the current project

Given a registry with runs of the namespaces garden, demo and refunds, and a working directory in the garden project, when `phax ls --json` runs, then every run in the answer has namespace garden, and every garden run is there. (refs §5.16)

### ls in a phase worktree is the run's project

Given the same registry and a working directory inside a phase worktree of a garden run, when `phax ls` runs, then it lists only garden's runs and exits 0. (refs §5.16)

### ls --all lists the registry

Given the same registry, inside the garden project, when `phax ls --all --json` runs, then the answer holds the runs of garden, demo and refunds. (refs §5.17)

### ls outside a project lists everything

Given the same registry in the phax home and a working directory outside any git repository, when `phax ls` runs, then it lists the runs of all three namespaces and exits 0, where it exited 1 before. (refs §5.18)

### A broken phax.json still refuses

Given a git repository whose phax.json is not valid JSON, when `phax ls` runs there, then it exits 1 with its configuration error and lists nothing. (refs §5.19)

### Filters apply within the scope

Given a failed run in garden and a failed run in demo, inside the garden project, when `phax ls --failed` and then `phax ls --failed --all` run, then the first lists only garden's failed run and the second lists both. (refs §5.20)

### Completion offers the project's runs

Given the same registry, inside the garden project, when `phax ls --complete` runs, then it prints `short-name:state` lines for garden's runs only. (refs §5.21)

### An empty project list points to --all

Given a project named garden with no failed run, and failed runs in demo, when `phax ls --failed` runs in text mode, then it prints a line naming garden and `phax ls --all`, and exits 0. (refs §5.22)

## 9. Open questions

### q-commands — Which commands follow the confirmation convention: only the two that preview today, those two and `phax prune`, or also `phax agent setup providers`, which reports by default and writes on `--write`?

- resume-reset — `phax resume` and `phax reset-phase` only — abandons: One code for one situation: `phax prune` keeps exit 1 without a terminal and 64 under `--json` for the same 'would act, not confirmed'.
- with-prune — `resume`, `reset-phase` and `prune` (prune's 1 and 64 become 15) — abandons: prune's documented exit 1 (no terminal) and 64 (`--json`), which a script may check: both change code.
- with-providers — Also `phax agent setup providers`: its report becomes `--dry-run` and writing needs `--yes` — abandons: The provider probe's read-only default and its `--write` flag, which the operator uses as a safe check; a working command line changes for little gain, since its default never pretends to have written.

Recommendation: with-prune — The point of the convention is that one situation has one exit code. Leaving prune on 1 and 64 keeps exactly the inconsistency an agent trips on. Its scripts change code once, and the upgrade note says so. `agent setup providers` does not have the bug: its default output says it is a dry run, and acting takes a differently named flag, not a missing `--yes`.

### q-exit-code — Which exit code means 'confirmation required: the command would act; pass --yes'?

- exit-15 — 15, the next code in phax's own range — abandons: Any meaning outside phax: 15 is a code only phax's table explains.
- exit-77 — 77, sysexits' EX_NOPERM, beside the 64 and 70 phax already borrows — abandons: Accuracy: EX_NOPERM means 'insufficient permission', not 'not confirmed', and the 64–78 range is where phax keeps runner-level codes, not a command's verdicts.

Recommendation: exit-15 — phax's codes 1–14 are command verdicts and 64/70 are what the runner says before or around a command. This refusal is a command's verdict, made after its own checks, so it belongs in the 1–14 range. A borrowed sysexits code would mean something else to the people who know sysexits.

### q-terminal — In text mode with a terminal and without `--yes`, does a confirming command ask, as `phax prune` does today, or refuse with 15 as it does without a terminal?

- ask — Show what it would do and ask (y/N); a no exits 1 — abandons: One outcome for one call: the same command line asks or refuses depending on whether a terminal is attached.
- refuse-always — Refuse with 15 everywhere; a person retypes with `--yes` — abandons: The person's one-keystroke confirmation after reading the preview, including prune's prompt, which people use today.

Recommendation: ask — An agent never has a terminal (and `--json` never asks), so it always gets the 15 refusal: the agent problem is solved either way. Refusing everywhere would only cost people: they lose the prompt prune already gives them, and resume and reset-phase would become worse for a person than they are today.

### q-help-reach — How is a command's long text reached once `--help` is short?

- help-command — `phax help <command> <topic>`, extending the existing `phax help <command>` — abandons: Reaching the long text from the flag the caller already typed: `--help` alone never shows it.
- help-flag-value — `--help=<topic>` on the command itself — abandons: `--help` as a plain switch: an optional value has the parsing trap `--hold` has (a bare `--help` takes the next word as its topic), and the command library's help handling must change.
- docs-only — The documentation site only — abandons: Offline help that matches the installed release: an agent must fetch a page, which may describe another version.

Recommendation: help-command — `phax help <command words>` exists already and only gains one trailing word. A topic name cannot collide with a subcommand, because topics live only on leaf commands. Completions and the reference follow naturally from the usage spec. The short help names the exact command to type, so the extra word costs nothing. If this question is not settled with the others, the help part splits into a spec of its own (see §10).

### q-ls-linked — Run from a process repository whose phax.json links a code repository (`code.root`), does `phax ls` list only the process repository's namespace, or also the linked code repository's, where its plans run?

- own-namespace — Only the current project's namespace — abandons: The process-repository caller's view of its own plans' runs: it gets the empty line pointing to `--all` and has to pass `--all` or change directory.
- with-linked — The current namespace and the linked code repository's — abandons: A current project that means one namespace: `ls` must also read and validate the code repository's phax.json, and a broken link becomes a new way for `ls` to fail.

Recommendation: own-namespace — One namespace is the rule a reader and a test can hold to, and it matches what `phax resume` and `phax reset-phase` resolve without qualification. The process-repository case is rare and gets a printed pointer to `--all`. Following links would make the plain listing command depend on a second repository's configuration.

## 9b. Arbitrated questions

None.

## 10. Implementation-planning note

Settled:

- The direction is the operator's: `--dry-run` asks for a preview; without a terminal and without `--yes`, a call that would act refuses with an exit code of its own naming `--yes`; `--help` is short by default with the long text by topic; `phax ls` is scoped to the current project, with `--all` for the registry, and lists everything outside a project.
- §5 is written to the recommended default of each §9 question: `prune` joins the convention, the code is 15, a terminal is asked, topics are reached by `phax help <command> <topic>`, and `ls` scopes to one namespace. A different decision changes the matching requirements and criteria, not the spec's shape.
- The three parts are separable: the confirmation convention, `ls` scoping, and the help split. The help split touches most of the command definitions, the generated usage spec, docs/cli/reference.md and the completions. It goes in phases of its own after the other two. If q-help-reach is not decided with the other questions, the help part becomes its own spec (`help-topics`), and this spec ships the first two parts with the help requirements and criteria removed.
- Contract changes and their docs. docs/upgrading.md gets the release's entry shown in §6: previews need `--dry-run`, exit 15, prune's 1/64 → 15, `ls` scope and `--all`, `ls` outside a project, short help and topics. docs/json-output.md: the `preview` outcome of `resume` and `reset-phase` only on `--dry-run` (`run`'s answer keeps `dry-run`), the line-137 sentence rewritten, a bullet for exit 15 under Exit codes, and prune dropped from the commands that refuse `--json` in their prompting mode. The README exit-code table gains 15.

Left open:

- The topic names and boundaries per command. `run`'s list in §6 is indicative: the brief names gates, acceptance, hold, protected paths and linked plans, and the configuration snapshot needs a home too. Which other commands need topics at all (`resume` certainly) is for the plan, held to the 300-word budget.
- The wording of the confirmation-required sentence and of the terminal question, and the error tag (`ConfirmationRequiredError` is indicative).
- The layout of the short help's exit-code section, as long as it lists the codes the command declares.

Constraints:

- No back-compat shim: the previewing exit 0 is removed, not kept behind a flag, variable or config key.
- Exit 15 is returned only for a call that would act. The command's own checks (run reference, resumability, configuration) run first and keep their codes; a lock is never taken before the confirmation.
- Under `--json`, a confirming command never asks; the confirmation-required refusal is a declared error (an `error` line), not a runner `refused` line.
- The would-act decision and the preview content come from the existing app-layer preflights; the command definitions only choose between preview, ask, refuse and act (no business logic in src/cli).
- The run-list document keeps its shape; `--complete` follows the same scope as the listing.
- The long help is moved into topics, not cut. The generated reference carries every topic in full, and `pnpm gen:usage-spec` and `pnpm docs:cli` are re-run so the usage spec, reference and completions stay in step.
- Every `phax resume` and `phax reset-phase` command line phax prints as a next step is checked for `--yes`, including the interactive-stop, held-stop, acceptance-pause and reset-phase outputs.

## 11. Docs page

Page: docs/json-output.md

Reader: An agent author or script writer who drives phax and needs to tell a preview from work done, and a refusal from a failure, without parsing text.

Example: phax resume garden-sync --dry-run --json   # the preview outcome, exit 0
phax resume garden-sync --json < /dev/null  # {"kind":"error","error":"ConfirmationRequiredError","exit":15,…}, exit 15
phax resume garden-sync --yes --json       # resumes
