---
status: Completed
date: 2026-12-04
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-04
  baseline: 479d648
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

An agent calling phax gets three things. Every confirming command either acts on an explicit `--yes`, previews on an explicit `--dry-run`, or refuses with one exit code of its own that names both, with or without a terminal; it never asks, and it never exits 0 as if work it would do had been done. A short `--help` gives what is needed to make the call (usage, options, exit codes) and names the topics where the long explanation lives. `phax ls` answers for the project it runs in, adds the linked code repository only when asked with `--linked`, and gives the whole registry only when asked with `--all` or when there is no project. The three changes stay separable: the help change can ship apart from the other two.

> Exit 0 means the asked-for thing happened, and the default answer costs the caller only what this call needs.

## 4. Terminology

- **act** — What a confirming command does once confirmed: `phax resume` runs the run from its next phase, `phax reset-phase` archives the phase folder and removes its worktree and branch, `phax prune` deletes archived runs, `phax agent setup providers` writes the provider files in the phax home.
- **confirming command** — One of `phax resume`, `phax reset-phase`, `phax prune` and `phax agent setup providers`: a command that acts only on confirmation, given as `--yes`. It never asks a question.
- **preview** — What a confirming command prints and answers when asked for `--dry-run`: what it would do, with nothing changed, no lock taken, exit 0. Under `--json` it is the `preview` outcome for `resume` and `reset-phase`, the prune document with `dryRun: true` for `prune`, and the report for `agent setup providers`.
- **would act** — A call whose target was found and checked and which acts once confirmed. A call refused for another reason (unknown run, run not resumable, invalid configuration), or one that has nothing to do (a run already in review, nothing to prune), does not 'would act'.
- **confirmation required** — The refusal of a call that would act but was given neither `--yes` nor `--dry-run`: exit 15, nothing changed, with or without a terminal.
- **short help** — What `phax <command> --help` and `phax help <command>` print: the usage line, the summary, the arguments, the options, the exit codes the command declares, examples, and the names of its topics.
- **topic** — One named section of a command's long help, such as `hold` of `phax run`, printed by `phax help <command> <topic>`.
- **current project** — The project whose phax.json is the nearest one from the working directory up to its git root, identified by that phax.json's `name`, which is the namespace of its runs.
- **linked code repository** — The code repository a process repository's phax.json names in `code.root`; its namespace is the `name` of its own phax.json.
- **registry** — The index of runs under the state root (`runs/` in the phax home unless phax.json sets `state.root`), holding the runs of every project that shares that state root.

## 5. Functional requirements

### 5.1 Previewing is asked for

WHEN a confirming command is called with `--dry-run` THE system SHALL print and answer its preview, change nothing, take no lock, and exit 0.

### 5.2 --dry-run over --yes

IF a confirming command is called with both `--dry-run` and `--yes` THEN the system SHALL answer the preview and change nothing.

### 5.3 No preview without asking

IF a call to a confirming command would act and has neither `--yes` nor `--dry-run` THEN the system SHALL refuse it with exit 15 and a sentence naming `--yes` and `--dry-run`, with or without a terminal, changing nothing and writing nothing on stdout.

### 5.4 No confirmation prompt

The system shall never ask for confirmation or wait for input in a confirming command.

### 5.5 The --json refusal

IF a call to a confirming command under `--json` would act and has neither `--yes` nor `--dry-run` THEN the system SHALL refuse it with exit 15 as one `error` message line.

### 5.6 The refusal is in the contract

The system shall declare the confirmation-required refusal, with exit 15, in the `--json-schema` contract of each confirming command and in the README exit-code table.

### 5.7 Exit 15 means 'would act'

The system shall run a confirming command's own checks before the confirmation is required: a call those checks refuse keeps its own exit code, and a call with nothing to do answers as it does today.

### 5.8 Provider setup writes on --yes

WHEN `phax agent setup providers` is called with `--yes` and without `--dry-run` THE system SHALL write what it wrote on `--write`.

### 5.9 --write is removed

IF `phax agent setup providers` is called with `--write` THEN the system SHALL refuse the call with exit 64 and write nothing.

### 5.10 Printed commands act

The system shall write `--yes` into every command line of a confirming command that it prints for its caller to run next in order to act.

### 5.11 Short help

WHEN `phax <command> --help` or `phax help <command>` is called THE system SHALL print the command's short help: usage line, summary, arguments, options, the exit codes the command declares, examples, and the names of its topics with the command that prints one.

### 5.12 Help budget

The system shall keep every command's short help to at most 300 words.

### 5.13 Long help by topic

WHEN `phax help <command> <topic>` is called with a topic the command declares THE system SHALL print that topic's text and exit 0.

### 5.14 Unknown topic

IF `phax help <command> <topic>` names a topic the command does not declare THEN the system SHALL refuse it with exit 64, listing the command's topics.

### 5.15 The reference keeps the long text

The system shall generate docs/cli/reference.md with each command's short help followed by every one of its topics in full.

### 5.16 Topics complete

WHERE phax's shell completions are installed THE system SHALL offer a command's topic names after `phax help <command>`.

### 5.17 The current project by default

WHILE `phax ls` runs inside a project without `--all` or `--linked` THE system SHALL list only the runs whose namespace is the current project's `name`.

### 5.18 Plain ls reads no other project

The system shall read no other project's phax.json when `phax ls` is called without `--linked`.

### 5.19 The linked code repository on request

WHEN `phax ls --linked` runs in a project whose phax.json links a code repository THE system SHALL list the runs of the current namespace and of the linked code repository's namespace.

### 5.20 A broken link fails --linked

IF `phax ls --linked` cannot read the linked code repository's phax.json or resolve the link THEN the system SHALL refuse the call with exit 1 and an error naming what is wrong with the link.

### 5.21 --linked needs a link

IF `phax ls --linked` runs where no phax.json links a code repository THEN the system SHALL refuse the call with exit 1 and an error saying there is no link.

### 5.22 The whole registry on request

WHEN `phax ls --all` runs inside a project THE system SHALL list every run of the registry under the project's state root.

### 5.23 Outside a project

WHILE `phax ls` runs without `--linked` outside a project (outside a git repository, or in one with no phax.json) THE system SHALL list every run of the registry in the phax home and exit 0.

### 5.24 A broken project is not 'outside'

IF `phax ls` finds a phax.json that does not load THEN the system SHALL refuse with exit 1 and its configuration error, as today.

### 5.25 Filters within the scope

The system shall apply `phax ls`'s state filters within the listed scope, whether that scope is the default, `--linked` or `--all`.

### 5.26 Completion follows the scope

The system shall answer `phax ls --complete` from the same scope as `phax ls`, so that run-name completion inside a project offers only that project's runs.

### 5.27 An empty project scope says so

WHEN `phax ls` without `--all` or `--linked` lists no run in a project that links no code repository THE system SHALL print, in text mode, a line naming the project and `phax ls --all`.

### 5.28 An empty process repository points to --linked

WHEN `phax ls` without `--all` or `--linked` lists no run in a project that links a code repository THE system SHALL print, in text mode, a line naming the project and `phax ls --linked`.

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

### cli: confirmation required (resume, reset-phase, prune, agent setup providers) — indicative

Summary: A command that would act and was given no `--yes` refuses with exit 15 and tells you to pass `--yes` or `--dry-run`.

before:

    $ phax resume garden-sync
    Run "example.garden-sync" (state: interrupted) — would resume from phase 3: phase-03
    Pass --yes to proceed.
    $? = 0

    $ phax prune old-idea < /dev/null
    ✗ prune refused: no TTY to confirm; pass --yes to proceed or --dry-run to preview only
    $? = 1

after:

    $ phax resume garden-sync
    ✗ resume refused: it would resume "example.garden-sync" from phase 3: phase-03; pass --yes to proceed or --dry-run to preview only
    $? = 15

    $ phax prune old-idea
    ✗ prune refused: it would delete old-idea; pass --yes to proceed or --dry-run to preview only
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

### cli: confirmation on a terminal — normative

Summary: On a terminal, a confirming command no longer asks y/N: without `--yes` it refuses with exit 15, and you retype it with `--yes`.

before:

    $ phax prune old-idea
    (the preview, then a y/N question)

after:

    $ phax prune old-idea
    ✗ prune refused: it would delete old-idea; pass --yes to proceed or --dry-run to preview only
    $? = 15

### cli: phax agent setup providers --yes — normative

Summary: `phax agent setup providers` previews with `--dry-run`, writes with `--yes` instead of `--write`, and refuses with exit 15 when it would write and was given neither.

before:

    $ phax agent setup providers          # report only, exit 0
    $ phax agent setup providers --write  # writes

after:

    $ phax agent setup providers --dry-run  # report only, exit 0
    $ phax agent setup providers --yes      # writes
    $ phax agent setup providers            # would write: refused, exit 15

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

### cli: phax ls --linked — normative

Summary: From a process repository, `phax ls --linked` lists its runs together with those of the code repository it links.

    $ cd ~/process/garden && phax ls --linked
    NAME                   STATE        BRANCH ...
    garden-process.notes   review_open  phax/notes ...
    garden.sync            running      phax/sync ...

    $ cd ~/code/demo && phax ls --linked
    ✗ ls refused: phax.json links no code repository
    $? = 1

### cli: phax ls (empty project) — indicative

Summary: When the current project has no run to list, `phax ls` says so and points to `phax ls --all`, or to `phax ls --linked` in a process repository.

before:

    $ phax ls --failed
    (no runs)

after:

    $ phax ls --failed
    (no runs in garden; phax ls --all lists every project)

    $ cd ~/process/garden && phax ls --failed
    (no runs in garden-process; phax ls --linked adds the linked code repository)

### file: docs/upgrading.md — indicative

Summary: The upgrade page tells script and agent authors what to change for confirmations, provider setup, `phax ls` and `--help`.

    ### 0.46.0

    - **A preview is asked for with --dry-run.** `phax resume <run>` and `phax reset-phase <run>` without `--yes` no longer preview and exit 0: they refuse with exit 15 and change nothing.

      Before: phax resume garden-sync            # preview, exit 0
      After:  phax resume garden-sync --dry-run  # preview, exit 0
              phax resume garden-sync --yes      # resumes

    - **phax prune no longer asks.** Without `--yes` or `--dry-run` it refuses with 15, on a terminal too, where it asked y/N; it exited 1 without a terminal and 64 under `--json`.
    - **phax agent setup providers writes with --yes.** `--write` is gone. The report is `--dry-run`; a call that would write and has neither refuses with 15.
    - **phax ls lists the current project's runs.** `phax ls --all` lists the whole registry, as `phax ls` did; `phax ls --linked` adds the linked code repository. Outside a project `phax ls` lists the whole registry, where it refused before.
    - **--help is short.** The long text is in topics: `phax help run` names them, `phax help run hold` prints one.

### file: docs/json-output.md — indicative

Summary: The machine-answers page says a preview comes only from `--dry-run` and documents exit 15.

before:

    `phax resume` and `phax reset-phase` never wait on a person: without `--yes` they answer their `preview` and exit 0.

after:

    `phax resume`, `phax reset-phase`, `phax prune` and `phax agent setup providers` never wait on a person, and answer their preview only with `--dry-run`. Without `--yes` or `--dry-run`, a call that would act exits 15; under `--json` it writes one `error` line and nothing on stdout.

    - **15** is 'confirmation required': the command would act; pass `--yes` to proceed or `--dry-run` to preview.

## 7. Non-goals

- The next command as data on refusals and outcomes (docs/briefs/next-steps-as-data.md): the confirmation-required refusal carries a sentence, not a structured next command.
- One call for what waits (docs/briefs/inbox.md) and detaching a run (docs/briefs/run-detach.md).
- No switch, environment variable or config key that brings back the previewing exit 0, the y/N prompt or `--write`: the old behaviour is removed, not kept behind an option.
- No rename or reshape of the `preview` outcome of `resume` and `reset-phase`, nor of `phax run --dry-run`'s `dry-run` outcome.
- `phax init --yes` (accept detected defaults), `phax archive --force`, `phax unlock --force` and `phax plans status --apply` keep their behaviour, as do the prompts of commands that are not confirming commands.
- No change to what `phax agent setup providers` reports or writes, nor to its `--prune` and `--with-routing` options; only how a write is confirmed.
- No change to the run-list document's shape and no new `phax ls` column; only which runs it lists.
- No scoping of `phax ls` by repository path or workspace; the only link followed is `code.root`, and only on `--linked`.
- No rewrite of what the long help says: its text is moved into topics, not cut or corrected beyond what the split and this spec's changes need.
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

### A terminal gets the same refusal

Given an interrupted run, an archived run old-idea and a terminal on stdin, when `phax resume garden-sync` and `phax prune old-idea` run in text mode, then each exits 15 naming `--yes` and `--dry-run`, asks no question, reads no input and changes nothing. (refs §5.3, §5.4)

### --json without --yes is an error line with exit 15

Given an interrupted run and a terminal attached to stdin, when `phax resume garden-sync --json` runs, then stderr holds exactly one `error` line with `exit` 15, stdout is empty, and the call exits 15. (refs §5.5)

### prune --json without --yes is exit 15, not a refused call

Given an archived run old-idea, when `phax prune old-idea --json` runs, then stderr holds one `error` line with `exit` 15 (not a `refused` line with 64), and the run is not deleted. (refs §5.5)

### The contract declares the refusal

Given phax at this release, when `phax resume --json-schema`, `phax reset-phase --json-schema`, `phax prune --json-schema` and `phax agent setup providers --json-schema` run, then each `errors` list has an entry with `exit` 15, and the README exit-code table has a row for 15. (refs §5.6)

### Other refusals keep their codes

Given no run named nope, and a run already in review named done, when `phax resume nope` and `phax resume done` run without `--yes`, then the first exits 1 with its unknown-run sentence, and the second answers `already-in-review` with exit 0; neither exits 15. (refs §5.7)

### Provider setup previews on --dry-run

Given a phax home with no providers.json, when `phax agent setup providers --dry-run` runs, then it prints the report, exits 0 and writes no file. (refs §5.1)

### Provider setup refuses an unconfirmed write

Given a phax home with no providers.json, when `phax agent setup providers` runs, then it exits 15 naming `--yes` and `--dry-run`, and writes no file. (refs §5.3)

### Provider setup writes on --yes

Given a phax home with no providers.json, when `phax agent setup providers --yes` runs, then it exits 0 and providers.json is written as `--write` wrote it. (refs §5.8)

### --write is refused

Given phax at this release, when `phax agent setup providers --write` runs, then it exits 64 and writes no file. (refs §5.9)

### Every printed command that acts carries --yes

Given runs that paused on a rate limit, a network failure, exhausted gates and an acceptance step, a run stopped at a held phase, a phase just reset, and any phax message that tells its reader to write the provider files, when phax prints its next-step lines for each, then every `phax resume`, `phax reset-phase`, `phax prune` and `phax agent setup providers` command line meant to act includes `--yes`, and none includes `--write`. (refs §5.10)

### phax run --help is short

Given phax at this release, when `phax run --help` runs, then it prints the usage line, the options, an `Exit codes` section listing the codes `run` declares, and the topic names with `phax help run <topic>`, in at most 300 words. (refs §5.11, §5.12)

### Every command's help is in budget

Given every command in phax's contract catalogue, when `phax <command> --help` runs for each, then each prints at most 300 words and the same text as `phax help <command>`. (refs §5.12, §5.11)

### A topic prints its text

Given `phax run` declares the topic hold, when `phax help run hold` runs, then it exits 0 and prints the text about `--hold [selection]`, and none of the other topics' text. (refs §5.13)

### An unknown topic is refused

Given `phax run` has no topic named holds, when `phax help run holds` runs, then it exits 64 and lists the topics of `phax run`. (refs §5.14)

### The reference keeps every topic

Given the regenerated docs/cli/reference.md, when it is read under `phax run`, then it holds the short help, then each of `phax run`'s topics in full, the same text `phax help run <topic>` prints. (refs §5.15)

### Topics complete in the shell

Given the regenerated usage spec, when completion is asked for after `phax help run `, then it offers gates, acceptance, hold, protected-paths, linked-plans and configuration. (refs §5.16)

### ls lists the current project

Given a registry with runs of the namespaces garden, demo and refunds, and a working directory in the garden project, when `phax ls --json` runs, then every run in the answer has namespace garden, and every garden run is there. (refs §5.17)

### ls in a phase worktree is the run's project

Given the same registry and a working directory inside a phase worktree of a garden run, when `phax ls` runs, then it lists only garden's runs and exits 0. (refs §5.17)

### Plain ls ignores the linked repository

Given a process repository whose `code.root` names a repository with an invalid phax.json, when `phax ls` runs there, then it exits 0 and lists only the process repository's runs. (refs §5.18, §5.17)

### ls --linked lists both namespaces

Given a process repository garden-process linking the code repository garden, and runs of garden-process, garden and demo in the registry, when `phax ls --linked --json` runs in the process repository, then the answer holds the runs of garden-process and garden, and none of demo. (refs §5.19)

### A broken link fails only --linked

Given a process repository whose `code.root` names a repository with an invalid phax.json, when `phax ls --linked` runs there, then it exits 1 with an error naming what is wrong with the link, and lists nothing. (refs §5.20)

### --linked without a link is refused

Given a project whose phax.json has no `code.root`, when `phax ls --linked` runs, then it exits 1 saying there is no link, and lists nothing. (refs §5.21)

### ls --all lists the registry

Given a registry with runs of garden, demo and refunds, inside the garden project, when `phax ls --all --json` runs, then the answer holds the runs of garden, demo and refunds. (refs §5.22)

### ls outside a project lists everything

Given a registry in the phax home with runs of garden, demo and refunds, and a working directory outside any git repository, when `phax ls` runs, then it lists the runs of all three namespaces and exits 0, where it exited 1 before. (refs §5.23)

### A broken phax.json still refuses

Given a git repository whose phax.json is not valid JSON, when `phax ls` runs there, then it exits 1 with its configuration error and lists nothing. (refs §5.24)

### Filters apply within the scope

Given a failed run in garden and a failed run in demo, inside the garden project, when `phax ls --failed` and then `phax ls --failed --all` run, then the first lists only garden's failed run and the second lists both. (refs §5.25)

### Completion offers the project's runs

Given a registry with runs of garden, demo and refunds, inside the garden project, when `phax ls --complete` runs, then it prints `short-name:state` lines for garden's runs only. (refs §5.26)

### An empty project list points to --all

Given a project named garden that links no code repository, with no failed run, and failed runs in demo, when `phax ls --failed` runs in text mode, then it prints a line naming garden and `phax ls --all`, and exits 0. (refs §5.27)

### An empty process repository list points to --linked

Given a process repository garden-process that links a code repository, with no failed run of its own, when `phax ls --failed` runs there in text mode, then it prints a line naming garden-process and `phax ls --linked`, not `phax ls --all`, and exits 0. (refs §5.28)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-commands — Which commands follow the confirmation convention: only the two that preview today, those two and `phax prune`, or also `phax agent setup providers`, which reports by default and writes on `--write`?

- resume-reset — `phax resume` and `phax reset-phase` only — abandons: One code for one situation: `phax prune` keeps exit 1 without a terminal and 64 under `--json` for the same 'would act, not confirmed'.
- with-prune — `resume`, `reset-phase` and `prune` (prune's 1 and 64 become 15) — abandons: prune's documented exit 1 (no terminal) and 64 (`--json`), which a script may check: both change code.
- with-providers — Also `phax agent setup providers`: its report becomes `--dry-run` and writing needs `--yes` — abandons: The provider probe's read-only default and its `--write` flag, which the operator uses as a safe check; a working command line changes for little gain, since its default never pretends to have written.

Recommendation: with-prune — The point of the convention is that one situation has one exit code. Leaving prune on 1 and 64 keeps exactly the inconsistency an agent trips on. Its scripts change code once, and the upgrade note says so. `agent setup providers` does not have the bug: its default output says it is a dry run, and acting takes a differently named flag, not a missing `--yes`.

Decision: with-providers — by operator (Rémy Loubradou), 2026-12-04
Why: Decided by the operator on 2026-12-04: every command that can act follows the one convention, `phax agent setup providers` included (its report becomes `--dry-run`, and writing needs `--yes` in place of `--write`); prune's exit 1 and 64 for an unconfirmed call become 15. docs/upgrading.md names each change. Advocate: The strongest case for with-prune: provider setup's default already says it is a dry run and writing takes its own flag, so changing it breaks a working, safe command line without fixing any false success. Principles: S2, S4, C3. Reversibility: costly. Revised: productGoal, terminology, requirements, surface, nonGoals, acceptanceCriteria, planningNote.

### q-exit-code — Which exit code means 'confirmation required: the command would act; pass --yes'?

- exit-15 — 15, the next code in phax's own range — abandons: Any meaning outside phax: 15 is a code only phax's table explains.
- exit-77 — 77, sysexits' EX_NOPERM, beside the 64 and 70 phax already borrows — abandons: Accuracy: EX_NOPERM means 'insufficient permission', not 'not confirmed', and the 64–78 range is where phax keeps runner-level codes, not a command's verdicts.

Recommendation: exit-15 — phax's codes 1–14 are command verdicts and 64/70 are what the runner says before or around a command. This refusal is a command's verdict, made after its own checks, so it belongs in the 1–14 range. A borrowed sysexits code would mean something else to the people who know sysexits.

Decision: exit-15 — by operator (Rémy Loubradou), 2026-12-04
Why: Decided by the operator on 2026-12-04. Advocate: The strongest case for exit-77: a caller that knows sysexits could read it as 'not allowed to proceed' without phax's table, next to the 64 and 70 phax already borrows. Principles: S1, C1. Reversibility: costly. Revised: none.

### q-terminal — In text mode with a terminal and without `--yes`, does a confirming command ask, as `phax prune` does today, or refuse with 15 as it does without a terminal?

- ask — Show what it would do and ask (y/N); a no exits 1 — abandons: One outcome for one call: the same command line asks or refuses depending on whether a terminal is attached.
- refuse-always — Refuse with 15 everywhere; a person retypes with `--yes` — abandons: The person's one-keystroke confirmation after reading the preview, including prune's prompt, which people use today.

Recommendation: ask — An agent never has a terminal (and `--json` never asks), so it always gets the 15 refusal: the agent problem is solved either way. Refusing everywhere would only cost people: they lose the prompt prune already gives them, and resume and reset-phase would become worse for a person than they are today.

Decision: refuse-always — by operator (Rémy Loubradou), 2026-12-04
Why: Decided by the operator on 2026-12-04: one outcome per command line, terminal or not. Without `--yes`, a command that would act refuses with 15 everywhere, naming `--yes` and `--dry-run`; prune's y/N prompt goes, and a person retypes with `--yes`. Advocate: The strongest case for ask: a person who has just read what would happen confirms with one key, and prune users keep the prompt they rely on, while agents still get 15. Principles: S2, C2, S3. Reversibility: cheap. Revised: productGoal, terminology, requirements, surface, nonGoals, acceptanceCriteria, planningNote.

### q-help-reach — How is a command's long text reached once `--help` is short?

- help-command — `phax help <command> <topic>`, extending the existing `phax help <command>` — abandons: Reaching the long text from the flag the caller already typed: `--help` alone never shows it.
- help-flag-value — `--help=<topic>` on the command itself — abandons: `--help` as a plain switch: an optional value has the parsing trap `--hold` has (a bare `--help` takes the next word as its topic), and the command library's help handling must change.
- docs-only — The documentation site only — abandons: Offline help that matches the installed release: an agent must fetch a page, which may describe another version.

Recommendation: help-command — `phax help <command words>` exists already and only gains one trailing word. A topic name cannot collide with a subcommand, because topics live only on leaf commands. Completions and the reference follow naturally from the usage spec. The short help names the exact command to type, so the extra word costs nothing. If this question is not settled with the others, the help part splits into a spec of its own (see §10).

Decision: help-command — by operator (Rémy Loubradou), 2026-12-04
Why: Decided by the operator on 2026-12-04. Advocate: The strongest case for help-flag-value: the caller reaches the long text from the `--help` they already typed, without rearranging the command line. Principles: S1, C1. Reversibility: cheap. Revised: none.

### q-ls-linked — Run from a process repository whose phax.json links a code repository (`code.root`), does `phax ls` list only the process repository's namespace, or also the linked code repository's, where its plans run?

- own-namespace — Only the current project's namespace — abandons: The process-repository caller's view of its own plans' runs: it gets the empty line pointing to `--all` and has to pass `--all` or change directory.
- with-linked — The current namespace and the linked code repository's — abandons: A current project that means one namespace: `ls` must also read and validate the code repository's phax.json, and a broken link becomes a new way for `ls` to fail.

Recommendation: own-namespace — One namespace is the rule a reader and a test can hold to, and it matches what `phax resume` and `phax reset-phase` resolve without qualification. The process-repository case is rare and gets a printed pointer to `--all`. Following links would make the plain listing command depend on a second repository's configuration.

Decision: other — by operator (Rémy Loubradou), 2026-12-04
Why: Decided by the operator on 2026-12-04: own-namespace by default, plus a `--linked` flag. Plain `phax ls` lists only the current project's namespace and never reads another phax.json. `phax ls --linked` lists the current namespace and the linked code repository's (`code.root`); only it reads the code repository's phax.json, so a broken link fails that call alone, with a clear error. In a repository with no link, `--linked` is refused. The empty-listing line in a process repository points to `phax ls --linked`, not `--all`. Advocate: The strongest case for own-namespace alone: no new flag and no new failure path, with `--all` already giving a process-repository caller everything. Principles: S3, S5, C2. Reversibility: costly. Revised: productGoal, terminology, requirements, surface, nonGoals, acceptanceCriteria, planningNote.

## 10. Implementation-planning note

Settled:

- The direction is the operator's: `--dry-run` asks for a preview; a call that would act without `--yes` refuses with an exit code of its own naming `--yes`; `--help` is short by default with the long text by topic; `phax ls` is scoped to the current project, with `--all` for the registry, and lists everything outside a project.
- Decided on 2026-12-04: the confirming commands are `resume`, `reset-phase`, `prune` and `agent setup providers` (`--yes` replaces `--write`); the code is 15; the refusal is the same with or without a terminal and prune's y/N prompt goes; topics are reached by `phax help <command> <topic>`; `ls` scopes to the current namespace, and `--linked` adds the linked code repository's.
- The three parts are separable: the confirmation convention, `ls` scoping, and the help split. The help split touches most of the command definitions, the generated usage spec, docs/cli/reference.md and the completions. It goes in phases of its own after the other two.
- Contract changes and their docs. docs/upgrading.md gets the release's entry shown in §6 and names each change: previews need `--dry-run`, exit 15, prune's prompt removed and its 1 and 64 for an unconfirmed call → 15, `agent setup providers` `--write` → `--yes` and its report → `--dry-run`, `ls` scope with `--all` and `--linked`, `ls` outside a project, short help and topics. docs/json-output.md: the `preview` outcome of `resume` and `reset-phase` only on `--dry-run` (`run`'s answer keeps `dry-run`), the line-137 sentence rewritten, a bullet for exit 15 under Exit codes, and prune dropped from the commands that refuse `--json` in their prompting mode. The README exit-code table gains 15.

Left open:

- The topic names and boundaries per command. `run`'s list in §6 is indicative: the brief names gates, acceptance, hold, protected paths and linked plans, and the configuration snapshot needs a home too. Which other commands need topics at all (`resume` certainly) is for the plan, held to the 300-word budget.
- The wording of the confirmation-required sentences and of the `ls --linked` errors, and the error tag (`ConfirmationRequiredError` is indicative).
- The layout of the short help's exit-code section, as long as it lists the codes the command declares.
- What counts as nothing to do for `agent setup providers`, read from what it writes today: such a call does not exit 15.
- `ls --linked` when the two projects set different `state.root` values, and `--linked` combined with `--all`: neither was part of the decision, so the plan raises them with the operator if they need a rule.

Constraints:

- No back-compat shim: the previewing exit 0, prune's prompt and `--write` are removed, not kept behind a flag, variable or config key.
- Exit 15 is returned only for a call that would act. The command's own checks (run reference, resumability, configuration) run first and keep their codes; a lock is never taken before the confirmation.
- A confirming command never asks; the confirmation-required refusal is a declared error (an `error` line under `--json`), not a runner `refused` line.
- The would-act decision and the preview content come from the app and domain layers; the command definitions only choose between preview, refuse and act (no business logic in src/cli).
- Only `ls --linked` reads the linked code repository's phax.json.
- The run-list document keeps its shape; `--complete` follows the same scope as the listing.
- The long help is moved into topics, not cut. The generated reference carries every topic in full, and `pnpm gen:usage-spec` and `pnpm docs:cli` are re-run so the usage spec, reference and completions stay in step.
- Every command line of a confirming command that phax prints as a next step is checked for `--yes`, including the interactive-stop, held-stop, acceptance-pause and reset-phase outputs, and any mention of `--write`.

## 11. Docs page

Page: docs/json-output.md

Reader: An agent author or script writer who drives phax and needs to tell a preview from work done, and a refusal from a failure, without parsing text.

Example: phax resume garden-sync --dry-run --json   # the preview outcome, exit 0
phax resume garden-sync --json < /dev/null  # {"kind":"error","error":"ConfirmationRequiredError","exit":15,…}, exit 15
phax resume garden-sync --yes --json       # resumes

## 12. Decision log

- 2026-12-04 q-commands decided with-providers — operator (Rémy Loubradou) — revised 7 sections
- 2026-12-04 q-exit-code decided exit-15 — operator (Rémy Loubradou)
- 2026-12-04 q-terminal decided refuse-always — operator (Rémy Loubradou) — revised 7 sections
- 2026-12-04 q-help-reach decided help-command — operator (Rémy Loubradou)
- 2026-12-04 q-ls-linked decided other — operator (Rémy Loubradou) — revised 7 sections
