# Gate profiles

A gate profile is an object in `phax.json` that a project names by its id. A project can define several profiles, and each plan names the one that verifies its whole run. This page is for an operator whose project defines more than one profile and who wants a plan to run under another than the first. It is also for an operator whose gate reads a baseline or a ratchet that the phases may pay down.

## A gate profile and a finish

A gate profile says what must be green before phax commits a phase. It does not say what phax does once the run's last gate is green, which is to run the compliance review, run the code review and publish the run. phax.json sets those steps for every run, and a [finish](finishes.md) changes them for one `phax run` or `phax do` call that names it with `--finish <id>`. The two never overlap, because a finish cannot hold a gate step, a protected path, the security mode or the agent's commands. So a run under a finish is gated exactly as it is without one.

## Define the profiles

`gateProfiles` maps an id to `{ "protectedPaths", "beforeGate", "steps" }`. `steps` is the gate itself. `protectedPaths` and `beforeGate` are covered in [Before-gate steps and protected writers](#before-gate-steps-and-protected-writers) below, and they are empty when a profile declares neither. In this example, `standard` is the full gate and `light` is for changes to the docs:

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "gateProfiles": {
    "standard": {
      "protectedPaths": [],
      "beforeGate": [],
      "steps": [
        { "command": "pnpm typecheck", "surface": "local", "firing": "every-phase" },
        { "command": "pnpm test", "surface": "local", "firing": "every-phase" },
        { "command": "pnpm build", "surface": "product", "firing": "terminal" }
      ]
    },
    "light": {
      "protectedPaths": [],
      "beforeGate": [],
      "steps": [
        { "command": "pnpm format:check", "surface": "local", "firing": "every-phase" },
        { "command": "pnpm site:build", "surface": "product", "firing": "terminal" }
      ]
    }
  }
}
```

A profile is defined when it has at least one entry in `steps`. All three keys are required, and a profile written as a bare array is refused with exit 2 (see [Upgrading](upgrading.md#0450)). A plan writes the id as one word, so an id that a plan can declare holds no space and no backtick. The order of the entries chooses nothing.

`phax.local.json` and `~/.phax/config.json` can add profiles. They can also replace a profile under the same id. A `workspaces` entry can hold its own `gateProfiles` too, and for that workspace they replace the top-level profiles under the same id. However, `phax run`, `phax plans lint` and `phax resume` select no workspace, so they read the top-level `gateProfiles`. Because no command selects a workspace, a workspace entry's profile holds gate steps only. A `protectedPaths` or `beforeGate` that is not empty there is refused at load time, whether it is in phax.json or in an overlay.

## Declare the profile in the plan

Every plan declares exactly one profile before its first phase, in a `## Gate profile` section:

```markdown
## Gate profile

`light`

## Required commands

- (none)
```

The id is written as a code span or as a bare word. phax reads the section itself and never asks a model for it. There is no default, and a phase cannot have a profile of its own. Instead, a phase's `### Verification` says what proves the phase beyond the profile. A headless planning session is given the defined profiles with their steps, and phax renders the profile that the session chose into the section.

The declaration is part of the approved plan. When you change it, the plan counts as edited since its approval, so `phax run` refuses it until you approve it again. Editing the steps of a profile in `phax.json` does not have that effect. A run takes the steps that `phax.json` holds when the run starts, or at the last `--reload-config` (see [Resume keeps the configuration](#resume-keeps-the-configuration)).

## Check and run

`phax plans lint` checks the declaration. It also checks the plan's required commands against `security.agentCommands` and against the steps of the declared profile alone. A missing or doubled declaration is a `structure` error:

```text
error    structure     -  the plan declares no gate profile in `## Gate profile`
error    structure     -  the plan declares more than one gate profile in `## Gate profile`
```

`phax run` refuses such a plan before it calls any model, and its refusal names `phax plans lint`.

The dry run names the profile that would gate the run:

```bash
phax run --plan <plan> --dry-run
#   Gate profile: light
```

`phax run --plan <plan>` then gates every phase with the steps of `light`.

## Before-gate steps and protected writers

A gate step is meant to read, not to write. For example, `oxlint --max-warnings 0` fails until the code is clean, and the baseline that excuses today's debt is a file that an operator edits by hand. `beforeGate` gives a project a place for a step that is allowed to write. That step runs before the gate, so the gate can go back to only reading.

A gate profile is an object, `{ "protectedPaths": [], "beforeGate": [], "steps": [...] }`. Its `protectedPaths` adds to the global list of protected paths, for this profile alone. Its `beforeGate` holds the profile's own before-gate steps, and its `steps` holds what the profile's array held before. phax.json also has a required top-level `beforeGate`, which holds the steps that every profile runs. An attempt first runs the global `beforeGate` steps in order, and then the profile's own. Each step runs to its end before the next one starts, and only then does the gate run.

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "beforeGate": [{ "id": "fmt", "command": "npm run fmt" }],
  "gateProfiles": {
    "standard": {
      "protectedPaths": [],
      "beforeGate": [
        {
          "id": "prune-debt",
          "command": "node tools/prune-debt.mjs",
          "protectedWrites": ["debt-baseline.json"],
          "runsFrom": ["tools/prune-debt.mjs"]
        }
      ],
      "steps": [{ "command": "npm run lint", "surface": "local", "firing": "every-phase" }]
    }
  }
}
```

A before-gate step has an `id` and a `command`. The command may be one string or one [pipe](#pipes). It may also be a non-empty list of them, which runs in order within the one step and with that step's rights. A list stops at its first failing command, and an empty list is refused at load time. A step without `protectedWrites` is a plain step. A plain step may rewrite ordinary files, as a formatter does. It may not write a protected path, and when it does, the attempt fails and names the step.

**Protected writers.** A before-gate step becomes a protected writer when it declares both `protectedWrites` and `runsFrom`. `protectedWrites` lists the literal file paths that this step alone may change. `runsFrom` lists the globs of the files that the step's own command runs from, such as the script, its config and its tool. Both keys are accepted in phax.json only, and never in `phax.local.json` or `~/.phax/config.json`. A `protectedWrites` entry must be a literal path, and only one step may name it. No `runsFrom` glob may match it, and it may not be phax.json's own path. When a `runsFrom` glob matches no tracked file at the run's base, `phax run` or `phax resume` stops with exit 2 before any agent turn. The writer may also change any path that is not protected, for instance ordinary code that the agent left half-formatted.

**The writer-last rule.** A plain step may never come after a protected writer in the run's order, which is the global steps and then the profile's. phax refuses that configuration at load time and names both steps. A protected writer owns the format of what it writes. So a tool followed by its own formatter is written as the `command` list of one step, as in `["other-tool prune", "oxfmt other-baseline.json"]`, and not as two steps.

**Step commits.** When the gate passes, the phase commit holds the tree that the worktree held just before the first protected writer ran. When no writer ran, it holds the whole worktree. Then each protected writer that changed anything gets a commit of its own, in the order the writers ran. That commit holds everything the writer changed, on top of the tree it ran on, which includes the protected file and any ordinary file the writer changed alongside it. Its subject is `chore(phax): <step id> after <phase id>`, and its body names the paths. Its trailers are `Run-Id`, `Short-Name`, `Phase-Title`, `Phax-Before-Gate: <id>` and `Gate-Log`. They never include `Phase-Id`, so that a reader does not take the commit for the phase's own:

```
e4f5a6b chore(phax): prune-debt after p2
  Files written by the before-gate step prune-debt: debt-baseline.json, src/totals.ts
  ---
  Run-Id: 2612031200-totals
  Short-Name: totals
  Phase-Title: Print order totals
  Phax-Before-Gate: prune-debt
  Gate-Log: phases/p2/checks-attempt-02.log
```

**A failed commit resumes from the recorded trees.** Sometimes the gate passes beside a protected writer and a commit then fails, for instance because a pre-commit hook refuses it. In that case, `phax resume` makes the missing commits from the trees that the passing attempt recorded. It does not run the before-gate steps or the gate again. So the worktree must still hold what the gate checked. When anything was edited since the pause, whether an ordinary file or a protected one, a resume pauses again as a failed commit and names each path that differs. Put the paths back, or run `phax reset-phase <run> <phase> --yes` to run the phase again. A hook that refuses the agent's own files fails the same way at every resume, so it also needs `phax reset-phase`, or a fix to the hook. When the profile has no writer, a resume commits the worktree as it stands.

**A refused writer pauses for the operator.** When a writer changes a protected path outside its own `protectedWrites`, phax refuses the step. The worktree goes back to what it was just before the step ran. The phase then pauses with no fix prompt, and no fix attempt is counted. A resume re-enters at the agent check, the before-gate steps and the gate, with a fresh fix budget. A plain resume reads the run's configuration snapshot, not phax.json. So when the fix is to the step's declaration in phax.json, such as naming the path in its `protectedWrites`, resume with `phax resume <run> --yes --reload-config`. When the fix is to the step's own script, which is a `runsFrom` path, it must reach the run's base, or be followed by `phax reset-phase <run> <phase> --yes`. That is because a fix made in the phase worktree is taken by the next attempt's agent check for a protected change.

**A failed attempt's tightening is discarded.** A before-gate step fails when it is a plain step that writes a protected path, or when any step exits non-zero. The attempt then fails into the fix loop as a gate failure does, and names the step and its log. The worktree is put back to the tree it held just before the first protected writer ran. The same holds when the attempt ends in a fault of the run rather than a failure, such as a before-gate or gate command that cannot be spawned, or a git or file error. It also holds when a gate step is refused. The next attempt reruns every before-gate step from the base, so the agent's fix turn never sees a file that is already tightened.

**A gate only reads, beside a writer.** In a profile whose run order holds no protected writer, a gate step that writes to the worktree keeps working as before, and its write lands in the phase commit as it does today. Once a profile declares a protected writer, whether global or its own, a gate step that changes the worktree fails the attempt. The failure names the step and the paths it changed, and says to move the step to `beforeGate`.

**Closing a stop runs the gate steps only.** You close a declared interactive phase or a held one with `phax resume <run> --yes` on a run that is awaiting review. That close runs the profile's `steps` alone. No before-gate step runs, so nothing formats your corrections or prunes a baseline. Run the formatter and any prune yourself in the phase worktree before you close.

**Advice for a writer's command.** A protected writer's command belongs to the operator, and phax does not tell it which paths it may read as authoritative. A command may want to start from the committed content of a path it protects, rather than from whatever the worktree already holds. It can then read that content with `git show HEAD:<path>`, because `HEAD` is the phase base while the before-gate steps run.

### Pipes

Some tools read another tool's report on stdin, as in `oxlint -f json . | holdline oxlint prune`. phax runs step commands with no shell, so it takes the pipe as an object:

```text
{ "pipe": [producer, consumer], "exit": "last" | "first-failure" }
```

Both keys are required, and `exit` has no default. No other key is accepted. `pipe` holds exactly two command strings. phax spawns both commands and streams the producer's standard output into the consumer's standard input.

**Where a pipe is accepted.** A pipe is accepted as the `command` of a gate step, and as the `command` of a before-gate step, including a protected writer. It is also accepted as an element of a before-gate `command` list. There it runs in its place in the list, and it stops the list when it fails. A gate step still holds one command, either a string or a pipe, and never a list. A pipe takes no gate request, so a gate step whose command is a pipe and that declares `input: "gate-request"` is refused at load time.

Here is a protected writer that prunes a baseline from a piped report and then formats it:

```json
{
  "id": "prune-lint",
  "command": [
    { "pipe": ["oxlint -f json .", "holdline oxlint prune --base HEAD"], "exit": "last" },
    "pnpm exec oxfmt oxlint-baseline.json"
  ],
  "protectedWrites": ["oxlint-baseline.json"],
  "runsFrom": [".oxlintrc.json"]
}
```

Here is a gate step that checks a piped report:

```json
{
  "command": { "pipe": ["oxlint -f json .", "holdline oxlint check --base origin/main"], "exit": "last" },
  "surface": "local",
  "firing": "every-phase"
}
```

A pipe follows the layer rules of its step and adds no rule of its own. So it is accepted in `phax.local.json` and `~/.phax/config.json` wherever its step is. A protected writer's pipe is accepted in phax.json only, because `protectedWrites` and `runsFrom` are.

**There is no shell.** phax splits each command string on whitespace into words. It does no quoting, expansion or globbing, and it does not connect the producer's standard input. In a pipe, a word that is shell syntax is refused at load time. The shell syntax words are `|`, `||`, `&&`, `;`, `&`, `<`, `>`, `>>`, `2>` and `2>&1`. A placeholder such as `<name>` is refused the same way. The refusal names the step and the word:

```text
phax.json: before-gate step "prune-lint": "2>&1" is shell syntax, but phax runs a pipe with no shell
```

A plain string command is not checked this way. When it holds `|`, it is still split into words and spawned as it is, with `|` as an ordinary argument.

**Whose exit decides.**

- `last` makes the consumer's exit code the pipe's, whatever the producer returned. This is how a shell pipe behaves without `pipefail`. Use it when the producer exits non-zero whenever it has something to report.
- `first-failure` gives the pipe the exit of the first command, in pipe order, that exits non-zero. The pipe passes when both commands exit 0, and when both fail, the producer's exit wins. This differs from a shell's `pipefail`, which takes the rightmost failure.

Under either rule:

- A producer that is ended by SIGPIPE, because the consumer stopped reading, has not failed. However, many producers never die that way. A Node program, or a Rust binary that ignores SIGPIPE, may instead get an EPIPE write error and exit non-zero. Under `first-failure`, a consumer that stops reading early can then fail the step through the producer's exit. Under `last`, it cannot.
- A producer that is ended by any other signal fails the step with exit code 128 + the signal's number.
- A consumer that is ended by a signal gives the pipe 128 + the signal's number, unless the producer's own exit decides first.
- A command that cannot be spawned fails the step with exit code 127. When the consumer cannot be spawned, the producer is not run. When the producer cannot be spawned, the consumer runs on an empty input. Either way, this is a step failure that goes to the fix loop. It is not a fault of the run, as it is when a string command cannot be spawned.

127 and 128 + n can also be a tool's own exit codes, and the log tells them apart.

**The step's log.** A pipe's entry in the log names both commands on one line. It holds a copy of the producer's standard output, and it says how each command ended, whichever one failed. The `prune-lint` writer above logs:

```text
$ oxlint -f json . | holdline oxlint prune --base HEAD
[producer] oxlint -f json .
[producer stdout]
{"diagnostics": [ ... ]}

[producer] exit 1
[consumer] holdline oxlint prune --base HEAD
✓ pruned oxlint-baseline.json from HEAD: 3 lowered, 0 dropped
exit 0

$ pnpm exec oxfmt oxlint-baseline.json
exit 0
```

The copy is the producer's bytes as they are, followed by a line break. So a report that ends with a line break is followed by a blank line. The log is therefore as large as the report. When any step fails, the fix prompt quotes no more than the first 8 KiB and the last 24 KiB of its log. In place of what it leaves out, the prompt has a line that names the full log. When the producer wrote to standard error, that output follows a `[producer stderr]` line. The consumer's output is not prefixed, just as a plain command's is not. Each command ends with `exit N`, with `killed by SIGKILL`, which gives the signal's name, or with `could not be spawned: <message>`. The producer's line can also read `ended by SIGPIPE (not a failure)` or `not run`. When a pipe fails, the log adds a last line, `failed: <command>`, which names the command that gave the step its exit. The fix prompt names that command too.

**The agent's allowed commands.** The agent is allowed both command strings of a gate step's pipe, and of a plain before-gate step's pipe, just as it is allowed a string command. It is not allowed a protected writer's commands (see [Shell command execution](security.md#shell-command-execution)).

**What stays unprotected.**

- Nobody protects what runs from `node_modules`, and that holds for every gate and before-gate command.
- A writer's `runsFrom` names the tracked files that the project chooses. These can be a tool config, such as `.oxlintrc.json` above, or the lockfile if the project chooses it. phax requires nothing more of a writer because its command is a pipe.
- phax does not check what the producer printed. Under `last`, a producer can exit non-zero after it printed half a report, or none, and the step does not fail. Refusing an empty or truncated report is the consumer's job.

## A profile phax.json does not define

Say you rename `light` to `docs` in `phax.json`. The plan that declares `light` then no longer lints. The finding has the `gate-profile` check and names the profiles that exist, and lint exits 1. The required commands are not checked until the profile is fixed.

```text
error    gate-profile  -  gate profile "light" is not defined in phax.json (defined: standard, docs)
```

`phax run`, with or without `--dry-run`, exits 2 before any worktree, run branch or run folder exists:

```text
gate profile "light" is not defined in phax.json (defined: standard, docs)
  the plan declares it under ## Gate profile; no worktree was created
```

Restore the id in `phax.json`, or change the declaration and approve the plan again.

## Resume keeps the configuration

`phax run` never reads phax.json from the directory it is invoked from. Instead, it reads phax.json and phax.local.json from the repository's **main checkout**, which is the tree the operator works in and never a phase worktree. It then saves the resolved result as a **configuration snapshot**, which is `config-snapshot.json` in the run's folder. Only the place where the configuration is read moves. When you invoke `phax run` in a linked worktree, the run still acts on that worktree, which means its plan, and its HEAD as the run's base. The before-gate steps, the effective protected list and the gate profile's steps all come from that snapshot, and not from a file on disk.

Every `phax resume` reads the run's snapshot and resolves the run's configuration from it. It reads no phax.json, whatever directory it is invoked from. It also ignores what any phax.json on disk now says, whether in the main checkout or in a phase worktree. A run also records its gate profile when it starts. So resume gates the remaining phases with that profile, even if the plan now declares another or phax.json lists another first.

```text
phax resume totals --yes
  configuration: the run's snapshot of 2026-12-03T12:00:41Z
```

**`--reload-config` takes an edit explicitly.** `phax resume <run> --yes --reload-config` reads phax.json and phax.local.json from the main checkout again, and replaces the snapshot with the result. It also records the reload in the run's records, with its time and whether the configuration changed:

```text
phax resume totals --yes --reload-config
  configuration reloaded from /work/shop/phax.json and /work/shop/phax.local.json (changed)
  the reload is recorded in the run's records; protected paths and before-gate steps now come from it
```

When the main checkout's configuration does not load, the reload is refused with exit 1. When the reloaded configuration no longer defines the run's gate profile, it is refused with exit 2, the same way resume refuses it without `--reload-config`. Either way, the snapshot stays as it was.

**A run started before the snapshot existed** has no snapshot to read. So its first resume under this release takes one from the main checkout, saves it and says so, before it gates the remaining phases.

A run started by 0.42.0 or earlier cannot be resumed. Finish it with that release, or archive it with `phax archive <run> --force` and run its plan again.

## Records

The review handoff and the pull request description name the run's profile. So does each phase record. `phax records explain` prints the profile on a `profile` line above `gates`, and `--json` holds it as `gateProfile`. A record written before shows `(not recorded)`. Below the `profile` line, a `finish` line names the run's [finish](finishes.md#where-the-finish-is-recorded), or `none`.

`gate-attribution.json` records a [pipe](#pipes) as the `{ "pipe": [...], "exit": ... }` object that phax.json writes. It does so wherever it records a step's command, under the format's 0.46.0 stamp. For each attempt, `phax records explain` lists the before-gate steps above the gate steps. Each before-gate line gives `before-gate`, the step's id, its outcome and its command, and a command list is joined by `; `. A pipe, in either kind of step, is printed as `<producer> | <consumer>`. `--json` gives each command as the record holds it, so a pipe is its object, exit rule included:

```text
gates    committed after 1 attempt(s)   surfaces  local
  attempt 01   4.1 s
    before-gate  prune-lint  accepted  oxlint -f json . | holdline oxlint prune --base HEAD; pnpm exec oxfmt oxlint-baseline.json
    oxlint -f json . | holdline oxlint check --base origin/main    local        pass      4.1 s
```

## Older plans

A hand-written plan with no declaration gains one when you edit it. Add the section, then approve the plan again.

A plan with a JSON sidecar stamped 0.38.0 or earlier is migrated instead:

```bash
phax artifact migrate-documents --gate-profile standard
```

This command writes the id into the sidecar and renders `## Gate profile` into the plan's body. So approve an Approved plan again afterwards. One call applies the one id to every plan it migrates. Without the flag, such a plan is refused, and the refusal names the flag. An id that `phax.json` does not define is refused with exit 2.
